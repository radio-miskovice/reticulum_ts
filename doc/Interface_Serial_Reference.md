# Serial Interface - API Reference

## Table of Contents
1. [Quick Start](#quick-start)
2. [Overview](#overview)
3. [Core Classes](#core-classes)
4. [SerialInterface API](#serialinterface-api)
5. [HDLC API](#hdlc-api)
6. [SerialConnection API](#serialconnection-api)
7. [Configuration](#configuration)
8. [Usage Examples](#usage-examples)
9. [Performance Optimization](#performance-optimization)
10. [Error Handling](#error-handling)
11. [Integration Guide](#integration-guide)
12. [Best Practices](#best-practices)
13. [Troubleshooting](#troubleshooting)
14. [See Also](#see-also)

---

## Quick Start

```typescript
import { SerialInterface } from './interfaces/SerialInterface';

// Basic configuration
const config = {
  name: "serial0",
  port: "/dev/ttyUSB0",    // Or "COM3" on Windows
  speed: 115200,            // Baud rate
  databits: 8,
  parity: 'N',              // None, Even, or Odd
  stopbits: 1
};

// Create and initialize interface
const serial = new SerialInterface(config);
await serial.initialize();

// Interface automatically handles:
// - HDLC frame encoding/decoding
// - Connection monitoring
// - Automatic reconnection

// Check status
console.log("Online:", serial.online);
console.log("RX bytes:", serial.rxb);
console.log("TX bytes:", serial.txb);

// Cleanup when done
await serial.detach();
```

---

## Overview

### Purpose

The Serial Interface provides reliable serial port communication for Reticulum networks using HDLC (High-Level Data Link Control) framing protocol. It handles raw serial data streams from USB-to-serial converters, direct UART connections, and virtual COM ports with automatic frame delimiting, byte-stuffing escape sequences, and connection resilience.

Key capabilities:
- **HDLC Framing**: Reliable packet boundaries with FLAG delimiters and escape sequences
- **State Machine Parsing**: Persistent frame parsing across arbitrary read boundaries
- **Automatic Reconnection**: Resilient operation with unstable connections
- **Configurable Parameters**: Full serial port configuration (baud, databits, parity, stopbits)

### Design Philosophy

**Simplicity**: Generic serial interface requires no device-specific commands. Opens port, marks online, processes data.

**Reliability**: HDLC framing provides self-synchronizing protocol with automatic recovery from errors. State machine handles partial frames gracefully.

**Flexibility**: Supports any serial device and parameters. Compatible with diverse hardware from legacy equipment to modern USB devices.

### Architecture

```
Application (Reticulum Transport)
    ↓ processOutgoing / processIncoming
SerialInterface
    ↓ HDLC encode/decode
SerialConnection
    ↓ read/write events
Serial Port Hardware
```

**Data Flow**:
- **Outgoing**: Data → HDLC.escape() → FLAG+data+FLAG → Serial port
- **Incoming**: Serial port → handleHdlcData() → State machine → processIncoming() → Transport

---

## Core Classes

### SerialInterface

Main interface class managing serial port communication with HDLC framing.

**Purpose**: Abstraction over serial ports providing reliable packet framing and connection management.

**Key Features**:
- Opens and configures serial ports
- Encodes outgoing data with HDLC framing
- Decodes incoming HDLC frames
- Monitors connection and reconnects automatically
- Integrates with Reticulum Transport layer

### HDLC

Static utility class providing HDLC frame encoding.

**Purpose**: Implements byte-stuffing escape sequences for HDLC protocol.

**Key Features**:
- Escapes FLAG and ESC bytes in payload
- Provides protocol constants

### SerialConnection

Platform abstraction for serial port operations.

**Purpose**: Event-driven interface to underlying serial port hardware.

**Key Features**:
- Opens/closes serial ports
- Emits data, connect, disconnect, error events
- Async write operations
- Connection status checking

---

## SerialInterface API

### Constructor

#### `constructor(config: ValidatedConfig, panicOnInterfaceError: boolean = false)`

Creates a new SerialInterface instance.

**Parameters**:
- `config` (ValidatedConfig): Configuration object containing:
  - `name` (string): Interface name for identification
  - `port` (string): Serial port device path (e.g., `/dev/ttyUSB0`, `COM3`)
  - `speed` (number, optional): Baud rate (default: 9600)
  - `databits` (number, optional): Data bits 5-8 (default: 8)
  - `parity` (string, optional): Parity 'N'/'E'/'O' (default: 'N')
  - `stopbits` (number, optional): Stop bits 1-2 (default: 1)
  - `ifac_size` (number, optional): Interface datagram size
- `panicOnInterfaceError` (boolean, optional): Whether to panic on errors (default: false)

**Example**:
```typescript
const serial = new SerialInterface({
  name: "serial0",
  port: "/dev/ttyUSB0",
  speed: 115200,
  databits: 8,
  parity: 'N',
  stopbits: 1
}, false);
```

### Initialization Methods

#### `async initialize(): Promise<void>`

Performs async initialization by opening serial port and configuring device. Inherited from Interface base class, calls `performInitialization()` internally.

**Returns**: Promise resolving when initialization complete

**Throws**: Error if port cannot be opened or configuration fails

**Example**:
```typescript
try {
  await serial.initialize();
  console.log("Serial interface initialized");
} catch (error) {
  console.error("Initialization failed:", error);
}
```

#### `protected async performInitialization(): Promise<void>`

Internal initialization method. Opens port, waits for connection, configures device.

**Behavior**:
1. Calls `openPort()` to establish connection
2. Waits 100ms for connection stabilization
3. Checks connection status
4. Calls `configureDevice()` if connected
5. Throws error if connection fails

**Not typically called directly** - use `initialize()` instead.

#### `async openPort(): Promise<void>`

Opens serial port using SerialConnection with configured parameters.

**Behavior**:
1. Converts parity character to serialport format ('N' → 'none', 'E' → 'even', 'O' → 'odd')
2. Creates SerialConfig object with port parameters
3. Creates SerialConnection instance
4. Sets up connection event handlers
5. Opens connection
6. Logs success or throws on failure

**Throws**: Error if port cannot be opened

**Example**:
```typescript
await serial.openPort();
```

### Configuration Methods

#### `configureDevice(): void`

Marks interface as online after connection established. Generic serial interfaces don't require device-specific configuration.

**Behavior**:
- Verifies connection is open
- Sets `online = true`
- Logs status message

**Throws**: Logs error if connection not open (doesn't throw)

**Example**:
```typescript
serial.configureDevice();  // Called automatically during initialization
```

### Data Processing Methods

#### `processOutgoing(data: Buffer): void`

Processes outgoing data for transmission. Encodes with HDLC framing and writes to serial port.

**Parameters**:
- `data` (Buffer): Data to transmit

**Behavior**:
1. Checks if online and connected
2. Constructs HDLC frame: FLAG + HDLC.escape(data) + FLAG
3. Writes frame to serial port
4. Updates txb statistics counter
5. Returns silently if offline/disconnected

**Example**:
```typescript
const data = Buffer.from("Hello, Serial!");
serial.processOutgoing(data);
// Transmitted: [0x7E, escaped_data, 0x7E]
```

#### `processIncoming(data: Buffer): void`

Forwards decoded data to Transport layer. Called by HDLC parser when complete frame received.

**Parameters**:
- `data` (Buffer): Decoded frame data (without HDLC framing)

**Behavior**:
1. Updates rxb statistics counter
2. Forwards to Transport.inbound()

**Example**:
```typescript
// Called automatically by handleHdlcData
serial.processIncoming(decodedData);
```

#### `private handleHdlcData(chunk: Buffer): void`

HDLC frame parser using persistent state machine. Processes incoming data byte-by-byte.

**Parameters**:
- `chunk` (Buffer): Raw data chunk from serial port

**Behavior**:
- Processes each byte according to current state
- **FLAG byte**:
  - If `inFrame`: End current frame, forward data, reset state
  - If not `inFrame`: Start new frame, clear buffer
- **ESC byte** (in frame): Set escape flag
- **Data byte** (in frame):
  - If escape flag: Unescape (0x5E → FLAG, 0x5D → ESC)
  - Otherwise: Add to buffer directly
- **Buffer overflow**: Discard frame if exceeds `HDLC_BUFFER_MAX`

**State Variables**:
- `inFrame`: Boolean tracking frame boundaries
- `escape`: Boolean for escape sequence processing
- `dataBuffer`: Array accumulating frame data

**Example** (internal):
```typescript
// Chunk 1: [0x7E, 0x01, 0x02]  → Start frame, buffer: [0x01, 0x02]
// Chunk 2: [0x03, 0x7E]        → End frame, forward [0x01, 0x02, 0x03]
```

### Connection Management Methods

#### `private async reconnectPort(): Promise<void>`

Attempts automatic reconnection when serial port disconnects.

**Behavior**:
1. Sets `reconnecting = true` to prevent concurrent attempts
2. Waits 5 seconds between retry attempts
3. Logs reconnection attempts with counter
4. Calls `openPort()` to reestablish connection
5. Calls `configureDevice()` if successful
6. Retries up to `MAX_RECONNECT_ATTEMPTS` (100)
7. Logs success or failure after all attempts

**Triggered automatically** by 'disconnect' event from SerialConnection.

**Example** (internal):
```typescript
// Automatic on disconnect:
// → reconnectPort()
// → Wait 5s
// → openPort()
// → Success: online=true
// → Failure: Wait 5s, retry (up to 100 times)
```

#### `private setupConnectionHandlers(): void`

Sets up event handlers for SerialConnection. Prevents duplicate registration.

**Events Handled**:
- **'data'**: Passes to `handleHdlcData()` for parsing
- **'disconnect'**: Logs warning, sets `online=false`, triggers `reconnectPort()`
- **'error'**: Logs error, sets `online=false`
- **'connect'**: Logs connection established

**Example** (internal):
```typescript
connection.on('data', (chunk) => this.handleHdlcData(chunk));
connection.on('disconnect', () => {
  this.online = false;
  if (this.shouldReconnect) this.reconnectPort();
});
```

#### `async detach(): Promise<void>`

Detaches interface and closes connection gracefully.

**Behavior**:
1. Sets `shouldReconnect = false` to prevent reconnection
2. Sets `online = false` to stop processing
3. Closes connection if exists
4. Sets `connection = undefined`
5. Handles any errors during closure

**Example**:
```typescript
await serial.detach();
console.log("Serial interface detached");
```

### Utility Methods

#### `shouldIngressLimit(): boolean`

Checks if interface should apply ingress rate limiting.

**Returns**: Always `false` for serial interfaces

**Example**:
```typescript
if (serial.shouldIngressLimit()) {
  // Never executed for SerialInterface
}
```

#### `toString(): string`

Returns string representation of interface.

**Returns**: String in format `"SerialInterface[name]"`

**Example**:
```typescript
console.log(serial.toString());
// Output: "SerialInterface[serial0]"
```

### Properties

#### `port: string`

Serial port device path.

**Examples**: `/dev/ttyUSB0`, `/dev/ttyACM0`, `COM3`, `COM4`

#### `speed: number`

Baud rate. Default: 9600.

**Common values**: 9600, 19200, 38400, 57600, 115200, 230400, 460800, 921600

#### `databits: number`

Number of data bits per byte. Default: 8.

**Valid values**: 5, 6, 7, 8

#### `parity: string`

Parity checking mode. Default: 'N'.

**Valid values**: 'N' (none), 'E' (even), 'O' (odd)

#### `stopbits: number`

Number of stop bits. Default: 1.

**Valid values**: 1, 2

#### `timeout: number`

Serial read timeout in milliseconds. Default: 100.

#### `connection?: SerialConnection`

SerialConnection instance managing physical port. Undefined before initialization.

#### `bitrate: number`

Interface bitrate (matches speed/baud rate).

#### `online: boolean`

Boolean indicating interface operational status. Inherited from Interface base class.

#### `hwMtu: number`

Hardware MTU in bytes. Set to 564.

#### `rxb: number`

Received bytes counter. Inherited from Interface base class.

#### `txb: number`

Transmitted bytes counter. Inherited from Interface base class.

### Static Properties

#### `static readonly MAX_CHUNK: number = 32768`

Maximum chunk size for data operations.

#### `static readonly DEFAULT_IFAC_SIZE: number = 8`

Default interface datagram size.

#### `static readonly HDLC_BUFFER_MAX: number = 1048576`

Maximum HDLC frame buffer size (1MB). Hard limit to prevent memory exhaustion.

---

## HDLC API

Static utility class for HDLC frame encoding.

### Static Properties

#### `static readonly FLAG: number = 0x7E`

Frame delimiter byte.

#### `static readonly ESC: number = 0x7D`

Escape sequence marker byte.

#### `static readonly ESC_MASK: number = 0x20`

XOR mask for escaped bytes.

#### `static readonly TFLAG: number = 0x5E`

Transposed FLAG (FLAG ^ ESC_MASK). Escaped form of 0x7E.

#### `static readonly TESC: number = 0x5D`

Transposed ESC (ESC ^ ESC_MASK). Escaped form of 0x7D.

### Static Methods

#### `static escape(data: Buffer): Buffer`

Applies HDLC byte-stuffing escape sequences to data.

**Parameters**:
- `data` (Buffer): Data to escape

**Returns**: Buffer with FLAG and ESC bytes replaced with escape sequences

**Behavior**:
- FLAG (0x7E) → ESC + TFLAG (0x7D 0x5E)
- ESC (0x7D) → ESC + TESC (0x7D 0x5D)
- All other bytes unchanged

**Example**:
```typescript
const original = Buffer.from([0x01, 0x7E, 0x02, 0x7D, 0x03]);
const escaped = HDLC.escape(original);
// Result: [0x01, 0x7D, 0x5E, 0x02, 0x7D, 0x5D, 0x03]
```

---

## SerialConnection API

Platform abstraction for serial port operations. Provides event-driven interface.

### Constructor

#### `constructor(config: SerialConfig)`

Creates SerialConnection instance.

**Parameters**:
- `config` (SerialConfig): Configuration object
  - `path` (string): Device path
  - `baudRate` (number): Baud rate
  - `dataBits` (5|6|7|8): Data bits
  - `parity` ('none'|'even'|'odd'): Parity mode
  - `stopBits` (1|2): Stop bits

### Methods

#### `async open(): Promise<void>`

Opens serial port connection.

**Returns**: Promise resolving when port opened

**Throws**: Error if port cannot be opened

#### `async close(): Promise<void>`

Closes serial port connection.

**Returns**: Promise resolving when port closed

#### `async write(data: Buffer): Promise<void>`

Writes data to serial port.

**Parameters**:
- `data` (Buffer): Data to write

**Returns**: Promise resolving when write complete

#### `isConnected(): boolean`

Checks if port is connected.

**Returns**: true if connected, false otherwise

#### `on(event: string, handler: Function): void`

Registers event handler.

**Events**:
- `'connect'`: Emitted when connection established
- `'disconnect'`: Emitted when connection lost
- `'data'`: Emitted when data received (handler receives Buffer)
- `'error'`: Emitted on errors (handler receives Error)

#### `removeAllListeners(): void`

Removes all event listeners.

---

## Configuration

### Configuration Object Structure

```typescript
interface SerialConfig {
  name: string;           // Interface name
  port: string;           // Device path
  speed?: number;         // Baud rate (default: 9600)
  databits?: number;      // Data bits (default: 8)
  parity?: string;        // Parity (default: 'N')
  stopbits?: number;      // Stop bits (default: 1)
  ifac_size?: number;     // Interface datagram size (optional)
}
```

### Platform-Specific Port Names

**Linux**:
- USB-serial: `/dev/ttyUSB0`, `/dev/ttyUSB1`, ...
- ACM devices: `/dev/ttyACM0`, `/dev/ttyACM1`, ...
- Native serial: `/dev/ttyS0`, `/dev/ttyS1`, ...

**macOS**:
- USB-serial: `/dev/cu.usbserial-*`
- USB-modem: `/dev/cu.usbmodem*`

**Windows**:
- COM ports: `COM1`, `COM2`, `COM3`, ...

### Common Baud Rates

Standard rates: 9600, 19200, 38400, 57600, 115200, 230400, 460800, 921600

### Configuration Examples

#### Modern High-Speed USB Device

```typescript
const config = {
  name: "usb_fast",
  port: "/dev/ttyUSB0",
  speed: 115200,
  databits: 8,
  parity: 'N',
  stopbits: 1
};
```

#### Legacy Equipment

```typescript
const config = {
  name: "legacy",
  port: "COM1",
  speed: 9600,
  databits: 7,
  parity: 'E',
  stopbits: 2
};
```

---

## Usage Examples

### Example 1: Basic Usage

```typescript
import { SerialInterface } from './interfaces/SerialInterface';

async function basicExample() {
  // Create interface
  const serial = new SerialInterface({
    name: "basic",
    port: "/dev/ttyUSB0",
    speed: 115200
  });
  
  // Initialize
  await serial.initialize();
  console.log("Interface online:", serial.online);
  
  // Transmit data (via Transport layer in real use)
  const data = Buffer.from("Hello, Serial!");
  serial.processOutgoing(data);
  
  // Monitor statistics
  setInterval(() => {
    console.log(`RX: ${serial.rxb} bytes, TX: ${serial.txb} bytes`);
  }, 10000);
  
  // Cleanup on exit
  process.on('SIGINT', async () => {
    await serial.detach();
    process.exit(0);
  });
}

basicExample().catch(console.error);
```

### Example 2: Error Handling

```typescript
async function robustExample() {
  const serial = new SerialInterface({
    name: "robust",
    port: "/dev/ttyUSB0",
    speed: 115200
  });
  
  try {
    await serial.initialize();
  } catch (error) {
    console.error("Failed to initialize:", error.message);
    
    // Check common issues
    if (error.message.includes("Permission denied")) {
      console.log("Solution: Add user to dialout group");
      console.log("  sudo usermod -a -G dialout $USER");
    } else if (error.message.includes("No such file")) {
      console.log("Solution: Check device path");
      console.log("  ls /dev/tty*");
    } else if (error.message.includes("in use")) {
      console.log("Solution: Close other programs using port");
      console.log("  lsof | grep ttyUSB");
    }
    
    return;
  }
  
  // Monitor connection state
  serial.connection?.on('disconnect', () => {
    console.warn("Port disconnected, auto-reconnecting...");
  });
  
  serial.connection?.on('connect', () => {
    console.log("Port reconnected");
  });
  
  serial.connection?.on('error', (err) => {
    console.error("Serial error:", err.message);
  });
}
```

### Example 3: Multi-Interface Setup

```typescript
async function multiInterfaceExample() {
  // Create multiple interfaces
  const interfaces = [
    { name: "serial0", port: "/dev/ttyUSB0", speed: 115200 },
    { name: "serial1", port: "/dev/ttyUSB1", speed: 57600 },
    { name: "serial2", port: "COM3", speed: 9600 }
  ];
  
  const serials = [];
  
  // Initialize all
  for (const config of interfaces) {
    try {
      const serial = new SerialInterface(config);
      await serial.initialize();
      serials.push(serial);
      console.log(`${config.name} online`);
    } catch (error) {
      console.error(`${config.name} failed:`, error.message);
    }
  }
  
  // Monitor all interfaces
  setInterval(() => {
    for (const serial of serials) {
      console.log(`${serial.name}: Online=${serial.online}, RX=${serial.rxb}, TX=${serial.txb}`);
    }
  }, 10000);
  
  // Cleanup all
  process.on('SIGINT', async () => {
    for (const serial of serials) {
      await serial.detach();
    }
    process.exit(0);
  });
}
```

### Example 4: Platform-Adaptive Configuration

```typescript
import * as os from 'os';

function getPlatformPort(): string {
  const platform = os.platform();
  
  if (platform === 'win32') {
    return 'COM3';
  } else if (platform === 'darwin') {
    return '/dev/cu.usbserial-A1B2C3D4';
  } else {
    // Linux and others
    return '/dev/ttyUSB0';
  }
}

async function platformAdaptiveExample() {
  const serial = new SerialInterface({
    name: "cross_platform",
    port: getPlatformPort(),
    speed: 115200
  });
  
  await serial.initialize();
  console.log(`Platform: ${os.platform()}`);
  console.log(`Port: ${serial.port}`);
}
```

### Example 5: Loopback Testing

```typescript
async function loopbackTest() {
  // Connect TX to RX for testing
  const serial = new SerialInterface({
    name: "loopback",
    port: "/dev/ttyUSB0",
    speed: 115200
  });
  
  await serial.initialize();
  
  // Override processIncoming to capture received data
  const originalProcessIncoming = serial.processIncoming.bind(serial);
  serial.processIncoming = (data: Buffer) => {
    console.log("Received:", data.toString('hex'));
    originalProcessIncoming(data);
  };
  
  // Send test data
  const testData = Buffer.from("Loopback Test");
  console.log("Sending:", testData.toString('hex'));
  serial.processOutgoing(testData);
  
  // Should receive same data back
  await new Promise(resolve => setTimeout(resolve, 1000));
  
  await serial.detach();
}
```

### Example 6: Auto-Discovery

```typescript
import { SerialPort } from 'serialport';

async function autoDiscoveryExample() {
  // List available ports
  const ports = await SerialPort.list();
  console.log("Available serial ports:");
  
  for (const port of ports) {
    console.log(`  ${port.path}`);
    console.log(`    Manufacturer: ${port.manufacturer || 'Unknown'}`);
    console.log(`    Vendor ID: ${port.vendorId || 'Unknown'}`);
    console.log(`    Product ID: ${port.productId || 'Unknown'}`);
  }
  
  // Find FTDI device
  const ftdiPort = ports.find(p => 
    p.manufacturer?.includes('FTDI') ||
    p.vendorId === '0403'
  );
  
  if (ftdiPort) {
    console.log(`Found FTDI device: ${ftdiPort.path}`);
    
    const serial = new SerialInterface({
      name: "auto_discovered",
      port: ftdiPort.path,
      speed: 115200
    });
    
    await serial.initialize();
  } else {
    console.log("No FTDI device found");
  }
}
```

### Example 7: Statistics Monitoring

```typescript
async function statisticsExample() {
  const serial = new SerialInterface({
    name: "stats",
    port: "/dev/ttyUSB0",
    speed: 115200
  });
  
  await serial.initialize();
  
  let lastRxb = 0;
  let lastTxb = 0;
  let lastTime = Date.now();
  
  setInterval(() => {
    const now = Date.now();
    const elapsed = (now - lastTime) / 1000;
    
    const rxDelta = serial.rxb - lastRxb;
    const txDelta = serial.txb - lastTxb;
    
    const rxRate = rxDelta / elapsed;
    const txRate = txDelta / elapsed;
    
    console.log(`RX: ${serial.rxb} bytes (${rxRate.toFixed(0)} B/s)`);
    console.log(`TX: ${serial.txb} bytes (${txRate.toFixed(0)} B/s)`);
    console.log(`Online: ${serial.online}`);
    console.log('---');
    
    lastRxb = serial.rxb;
    lastTxb = serial.txb;
    lastTime = now;
  }, 5000);
}
```

### Example 8: Integration with Reticulum

```typescript
import { Reticulum } from './Reticulum';
import { SerialInterface } from './interfaces/SerialInterface';

async function reticulumIntegrationExample() {
  // Create Reticulum instance
  const reticulum = new Reticulum();
  await reticulum.initialize();
  
  // Create and add serial interface
  const serial = new SerialInterface({
    name: "serial_link",
    port: "/dev/ttyUSB0",
    speed: 115200
  });
  
  await serial.initialize();
  reticulum.addInterface(serial);
  
  console.log("Serial interface added to Reticulum");
  console.log("Transport:", reticulum.transport);
  
  // Interface now participates in Reticulum network
  // - Receives packets via processIncoming
  // - Transmits packets via processOutgoing
  // - Automatic routing and forwarding
}
```

---

## Performance Optimization

### 1. Baud Rate Selection

**Choose Optimal Baud Rate**:
```typescript
// Test different rates to find optimal for your hardware
const rates = [9600, 19200, 38400, 57600, 115200, 230400];

async function testBaudRate(rate: number): Promise<boolean> {
  const serial = new SerialInterface({
    name: "test",
    port: "/dev/ttyUSB0",
    speed: rate
  });
  
  try {
    await serial.initialize();
    
    // Send test data and verify
    const testData = Buffer.alloc(1000);
    const startTime = Date.now();
    serial.processOutgoing(testData);
    const elapsed = Date.now() - startTime;
    
    await serial.detach();
    
    console.log(`${rate} baud: ${elapsed}ms`);
    return true;
  } catch (error) {
    console.log(`${rate} baud: Failed`);
    return false;
  }
}

// Test all rates
for (const rate of rates) {
  await testBaudRate(rate);
}
```

**Benchmarks**:
- 9600 baud: ~960 B/s theoretical, ~940 B/s practical
- 115200 baud: ~11,520 B/s theoretical, ~11,300 B/s practical
- 921600 baud: ~92,160 B/s theoretical (hardware dependent)

### 2. Frame Size Optimization

**Larger Frames Reduce Overhead**:
```typescript
// HDLC overhead: 2 bytes (FLAGS) per frame
// Small frames: High overhead percentage
// Large frames: Low overhead percentage

// Example:
// 10 byte payload: 2/12 = 16.7% overhead
// 100 byte payload: 2/102 = 2.0% overhead
// 564 byte payload: 2/566 = 0.35% overhead (optimal)

// Use hwMtu for optimal efficiency
const optimalSize = serial.hwMtu;  // 564 bytes
```

### 3. CPU Optimization

**Minimize State Machine Overhead**:
```typescript
// State machine already optimized:
// - O(1) per byte
// - No complex operations
// - Efficient buffer management

// Additional optimization:
// - Avoid logging in hot path
// - Use Buffer operations (native C++)
// - Minimize allocations
```

**Efficient Buffer Handling**:
```typescript
// Good: Reuse buffers
const buffer = Buffer.allocUnsafe(serial.hwMtu);

// Bad: Allocate per operation
for (let i = 0; i < 1000; i++) {
  const buffer = Buffer.alloc(100);  // Expensive
}
```

### 4. Memory Optimization

**Control Buffer Growth**:
```typescript
// HDLC_BUFFER_MAX prevents unbounded growth
// Monitor buffer size in production:

function monitorMemory() {
  const used = process.memoryUsage();
  console.log('Memory usage:');
  console.log(`  RSS: ${(used.rss / 1024 / 1024).toFixed(2)} MB`);
  console.log(`  Heap Used: ${(used.heapUsed / 1024 / 1024).toFixed(2)} MB`);
}

setInterval(monitorMemory, 10000);
```

---

## Error Handling

### Common Errors

#### 1. Permission Denied

**Error Message**: `Error: Permission denied, cannot open /dev/ttyUSB0`

**Cause**: User lacks permissions to access serial port device.

**Solution (Linux)**:
```bash
# Add user to dialout group
sudo usermod -a -G dialout $USER

# Log out and back in, or:
newgrp dialout

# Verify group membership
groups

# Check device permissions
ls -l /dev/ttyUSB0
# Should show group 'dialout' with rw permissions
```

**Solution (Windows)**:
- Run as Administrator
- Check Device Manager for port conflicts

#### 2. Port Not Found

**Error Message**: `Error: No such file or directory, cannot open /dev/ttyUSB0`

**Diagnosis**:
```bash
# List available ports
ls /dev/tty*

# Check USB devices
lsusb

# Check kernel messages
dmesg | tail
```

**Common Causes**:
- Device not plugged in
- Wrong device path
- Driver not loaded
- Cable/hardware failure

**Solution**:
```typescript
// Auto-discover correct port
import { SerialPort } from 'serialport';

const ports = await SerialPort.list();
console.log("Available ports:", ports.map(p => p.path));
```

#### 3. Port Already in Use

**Error Message**: `Error: Port is already open`

**Diagnosis**:
```bash
# Linux: Find process using port
lsof | grep ttyUSB0
fuser /dev/ttyUSB0

# Kill process if needed
sudo fuser -k /dev/ttyUSB0
```

**Solution**:
- Close other programs using port (minicom, screen, etc.)
- Ensure previous SerialInterface was detached
- Check for orphaned processes

#### 4. Buffer Overflow

**Error Message**: `Discarding oversized HDLC frame (1048577 bytes)`

**Cause**: Incoming frame exceeds HDLC_BUFFER_MAX (1MB).

**Diagnosis**:
```typescript
// Add logging to detect pattern
serial.connection?.on('data', (chunk) => {
  if (chunk.includes(HDLC.FLAG)) {
    console.log("FLAG detected, potential frame boundary");
  }
});
```

**Solution**:
- Check for corrupted data source
- Verify HDLC framing at sender
- Increase HDLC_BUFFER_MAX if legitimate (not recommended)
- Implement frame size negotiation at higher layer

### Error Recovery Strategies

**Automatic Reconnection**:
```typescript
// Already implemented in SerialInterface
// Monitors 'disconnect' event and retries
// Up to 100 attempts with 5s delays
```

**Manual Recovery**:
```typescript
async function manualRecovery(serial: SerialInterface) {
  console.log("Attempting manual recovery...");
  
  try {
    // Detach current connection
    await serial.detach();
    
    // Wait for hardware reset
    await new Promise(resolve => setTimeout(resolve, 2000));
    
    // Reinitialize
    await serial.initialize();
    
    console.log("Recovery successful");
    return true;
  } catch (error) {
    console.error("Recovery failed:", error);
    return false;
  }
}
```

---

## Integration Guide

### Integration with Reticulum Transport

**Standard Integration**:
```typescript
import { Reticulum } from './Reticulum';
import { SerialInterface } from './interfaces/SerialInterface';

class ReticulumApp {
  private reticulum: Reticulum;
  private serial: SerialInterface;
  
  async initialize() {
    // Initialize Reticulum
    this.reticulum = new Reticulum();
    await this.reticulum.initialize();
    
    // Create and initialize serial interface
    this.serial = new SerialInterface({
      name: "serial0",
      port: "/dev/ttyUSB0",
      speed: 115200
    });
    
    await this.serial.initialize();
    
    // Add to Reticulum
    this.reticulum.addInterface(this.serial);
    
    console.log("Integration complete");
  }
  
  async shutdown() {
    // Remove from Reticulum
    this.reticulum.removeInterface(this.serial);
    
    // Detach interface
    await this.serial.detach();
    
    console.log("Shutdown complete");
  }
}
```

**Data Flow**:
- **Outgoing**: Transport → Interface.processOutgoing() → HDLC encoding → Serial port
- **Incoming**: Serial port → HDLC decoding → Interface.processIncoming() → Transport.inbound()

### Integration with Configuration System

**Configuration File Example**:
```json
{
  "interfaces": [
    {
      "type": "SerialInterface",
      "enabled": true,
      "name": "serial0",
      "port": "/dev/ttyUSB0",
      "speed": 115200,
      "databits": 8,
      "parity": "N",
      "stopbits": 1
    }
  ]
}
```

**Configuration Loader**:
```typescript
import { readFileSync } from 'fs';
import { SerialInterface } from './interfaces/SerialInterface';

async function loadInterfacesFromConfig(path: string) {
  const config = JSON.parse(readFileSync(path, 'utf-8'));
  const interfaces = [];
  
  for (const ifaceConfig of config.interfaces) {
    if (ifaceConfig.type === 'SerialInterface' && ifaceConfig.enabled) {
      const serial = new SerialInterface(ifaceConfig);
      await serial.initialize();
      interfaces.push(serial);
    }
  }
  
  return interfaces;
}
```

---

## Best Practices

### 1. Always Clean Up Resources

```typescript
// Use try-finally
async function properUsage() {
  const serial = new SerialInterface(config);
  
  try {
    await serial.initialize();
    // ... use serial interface
  } finally {
    await serial.detach();
  }
}

// Handle process signals
process.on('SIGINT', async () => {
  await serial.detach();
  process.exit(0);
});

process.on('SIGTERM', async () => {
  await serial.detach();
  process.exit(0);
});
```

### 2. Verify Configuration Before Initialization

```typescript
function validateConfig(config: any): boolean {
  // Check required fields
  if (!config.name) {
    console.error("name is required");
    return false;
  }
  
  if (!config.port) {
    console.error("port is required");
    return false;
  }
  
  // Validate baud rate
  const validRates = [9600, 19200, 38400, 57600, 115200];
  if (config.speed && !validRates.includes(config.speed)) {
    console.warn(`Unusual baud rate: ${config.speed}`);
  }
  
  // Validate databits
  if (config.databits && ![5, 6, 7, 8].includes(config.databits)) {
    console.error(`Invalid databits: ${config.databits}`);
    return false;
  }
  
  // Validate parity
  if (config.parity && !['N', 'E', 'O'].includes(config.parity.toUpperCase())) {
    console.error(`Invalid parity: ${config.parity}`);
    return false;
  }
  
  // Validate stopbits
  if (config.stopbits && ![1, 2].includes(config.stopbits)) {
    console.error(`Invalid stopbits: ${config.stopbits}`);
    return false;
  }
  
  return true;
}

// Use validation
if (validateConfig(config)) {
  const serial = new SerialInterface(config);
  await serial.initialize();
}
```

### 3. Monitor Connection Health

```typescript
class SerialMonitor {
  private serial: SerialInterface;
  private reconnectCount: number = 0;
  private lastRxTime: number = Date.now();
  
  constructor(serial: SerialInterface) {
    this.serial = serial;
    this.setupMonitoring();
  }
  
  private setupMonitoring() {
    // Monitor disconnects
    this.serial.connection?.on('disconnect', () => {
      this.reconnectCount++;
      console.warn(`Disconnect #${this.reconnectCount}`);
      
      if (this.reconnectCount > 10) {
        console.error("Too many disconnects, check hardware");
      }
    });
    
    // Monitor data reception
    this.serial.connection?.on('data', () => {
      this.lastRxTime = Date.now();
    });
    
    // Check for data timeout
    setInterval(() => {
      const silence = Date.now() - this.lastRxTime;
      if (silence > 60000) {
        console.warn(`No data received for ${silence/1000}s`);
      }
    }, 30000);
    
    // Reset counters on successful operation
    setInterval(() => {
      if (this.serial.online) {
        this.reconnectCount = 0;
      }
    }, 300000);  // 5 minutes
  }
}

const monitor = new SerialMonitor(serial);
```

### 4. Use Appropriate Baud Rates

```typescript
// Match device capabilities
const deviceConfigs = {
  'arduino': { speed: 9600, databits: 8, parity: 'N', stopbits: 1 },
  'esp32': { speed: 115200, databits: 8, parity: 'N', stopbits: 1 },
  'stm32': { speed: 115200, databits: 8, parity: 'N', stopbits: 1 },
  'legacy': { speed: 9600, databits: 7, parity: 'E', stopbits: 2 }
};

function createSerialForDevice(name: string, port: string, device: string) {
  const deviceConfig = deviceConfigs[device];
  if (!deviceConfig) {
    throw new Error(`Unknown device type: ${device}`);
  }
  
  return new SerialInterface({
    name,
    port,
    ...deviceConfig
  });
}
```

### 5. Test with Loopback

```typescript
async function loopbackTest(port: string): Promise<boolean> {
  console.log("Loopback test - connect TX to RX");
  
  const serial = new SerialInterface({
    name: "loopback_test",
    port,
    speed: 115200
  });
  
  try {
    await serial.initialize();
    
    let received = false;
    const testData = Buffer.from("TEST");
    
    // Override processIncoming
    serial.processIncoming = (data: Buffer) => {
      if (data.equals(testData)) {
        received = true;
        console.log("Loopback successful");
      }
    };
    
    // Send test data
    serial.processOutgoing(testData);
    
    // Wait for response
    await new Promise(resolve => setTimeout(resolve, 1000));
    
    await serial.detach();
    return received;
  } catch (error) {
    console.error("Loopback test failed:", error);
    return false;
  }
}
```

---

## Troubleshooting

### Issue 1: Interface Won't Initialize

**Symptoms**: `initialize()` throws error, interface never goes online

**Diagnosis**:
```typescript
// Check port existence
import { existsSync } from 'fs';
if (!existsSync(config.port)) {
  console.error("Port does not exist:", config.port);
}

// Check permissions
import { accessSync, constants } from 'fs';
try {
  accessSync(config.port, constants.R_OK | constants.W_OK);
  console.log("Permissions OK");
} catch (error) {
  console.error("Permission denied");
}

// List available ports
import { SerialPort } from 'serialport';
const ports = await SerialPort.list();
console.log("Available:", ports.map(p => p.path));
```

**Solutions**:
1. Verify device is connected: `lsusb` (Linux), Device Manager (Windows)
2. Check permissions: Add to dialout group (Linux)
3. Verify driver installed: Check `dmesg` for USB events
4. Try different USB port/cable
5. Verify device is not already open

### Issue 2: Data Not Received

**Symptoms**: `txb` increases but `rxb` stays at 0

**Diagnosis**:
```typescript
// Check if data reaching port
serial.connection?.on('data', (chunk) => {
  console.log("Raw data:", chunk.toString('hex'));
  console.log("Length:", chunk.length);
  console.log("Contains FLAG:", chunk.includes(HDLC.FLAG));
});

// Monitor HDLC state
let frameCount = 0;
const originalProcess = serial.processIncoming.bind(serial);
serial.processIncoming = (data: Buffer) => {
  frameCount++;
  console.log(`Frame ${frameCount}:`, data.length, "bytes");
  originalProcess(data);
};
```

**Common Causes**:
1. **Wrong baud rate**: Sender/receiver mismatch
2. **Wrong parity/databits**: Garbled data, no valid frames
3. **Cable issue**: RX line disconnected
4. **Loopback not connected**: In test setups
5. **Device not sending**: Check device firmware/config

**Solutions**:
- Verify matching configuration on both ends
- Test with known-good cable
- Use oscilloscope/logic analyzer to verify signal
- Check device documentation for correct parameters

### Issue 3: Frequent Disconnections

**Symptoms**: Interface repeatedly disconnects and reconnects

**Diagnosis**:
```typescript
// Log disconnect patterns
let disconnectTimes: number[] = [];

serial.connection?.on('disconnect', () => {
  const now = Date.now();
  disconnectTimes.push(now);
  
  if (disconnectTimes.length > 5) {
    const intervals = [];
    for (let i = 1; i < disconnectTimes.length; i++) {
      intervals.push(disconnectTimes[i] - disconnectTimes[i-1]);
    }
    console.log("Disconnect intervals:", intervals);
  }
});
```

**Common Causes**:
1. **Loose cable**: Intermittent connection
2. **Power issue**: USB power insufficient
3. **Driver problem**: Buggy driver causing resets
4. **Hardware fault**: Failing device/adapter
5. **EMI**: Electrical interference

**Solutions**:
- Replace cable with high-quality shielded cable
- Use powered USB hub
- Update drivers
- Try different USB port
- Check device power requirements
- Add ferrite core to cable

### Issue 4: Buffer Overflow Warnings

**Symptoms**: Log shows "Discarding oversized HDLC frame"

**Diagnosis**:
```typescript
// Monitor frame sizes
let frameSizes: number[] = [];

const originalHandle = serial['handleHdlcData'].bind(serial);
serial['handleHdlcData'] = function(chunk: Buffer) {
  if (this.dataBuffer) {
    frameSizes.push(this.dataBuffer.length);
    if (this.dataBuffer.length > 10000) {
      console.warn("Large buffer:", this.dataBuffer.length);
    }
  }
  originalHandle(chunk);
};

// Log statistics
setInterval(() => {
  if (frameSizes.length > 0) {
    console.log("Avg frame size:", frameSizes.reduce((a,b)=>a+b)/frameSizes.length);
    console.log("Max frame size:", Math.max(...frameSizes));
    frameSizes = [];
  }
}, 10000);
```

**Common Causes**:
1. **No FLAG bytes**: Data stream has no frame delimiters
2. **Corrupted data**: Random bytes look like valid frames
3. **Wrong protocol**: Not HDLC-framed data
4. **Buffer not cleared**: Bug in state machine

**Solutions**:
- Verify sender is using HDLC framing
- Check for data corruption (bad cable, EMI)
- Ensure sender and receiver use same protocol
- Reset interface if persistent

---

## See Also

- [Serial Interface Summary](Interface_Serial_Summary.md) - Architectural overview and concepts
- [KISS Interface Reference](Interface_KISS_Reference.md) - KISS protocol variation
- [AX25KISS Interface Reference](Interface_AX25KISS_Reference.md) - AX.25 over KISS
- [Interface Base Reference](Interface_Base_Reference.md) - Common interface functionality
- [Transport Reference](Transport_Reference.md) - Reticulum transport layer
- [HDLC Protocol Specification](https://en.wikipedia.org/wiki/High-Level_Data_Link_Control) - HDLC protocol details
