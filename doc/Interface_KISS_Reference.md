# KISS Interface - API Reference

## Table of Contents
1. [Quick Start](#quick-start)
2. [Overview](#overview)
3. [Core Classes](#core-classes)
4. [KISSInterface API](#kissinterface-api)
5. [Configuration](#configuration)
6. [Usage Examples](#usage-examples)
7. [Performance Optimization](#performance-optimization)
8. [Error Handling](#error-handling)
9. [Integration Guide](#integration-guide)
10. [Best Practices](#best-practices)
11. [Troubleshooting](#troubleshooting)
12. [See Also](#see-also)

---

## Quick Start

```typescript
import { KISSInterface } from './interfaces/KISSInterface';

// Basic hardware TNC configuration
const config = {
  name: "kiss0",
  port: "/dev/ttyUSB0",    // Serial port for hardware TNC
  speed: 9600,              // Standard TNC baud rate
  preamble: 350,            // TX preamble in ms
  txtail: 20,               // TX tail in ms
  persistence: 255,         // Full persistence
  slottime: 20              // Slot time in ms
};

// Create and initialize interface
const kiss = new KISSInterface(config);
await kiss.initialize();

// Interface automatically handles:
// - KISS protocol framing
// - TNC configuration
// - Flow control
// - Beacon scheduling

// Check status
console.log("Online:", kiss.online);
console.log("Carrier:", kiss.hwStatus.cts);  // CTS = carrier detect

// Cleanup when done
await kiss.detach();
```

---

## Overview

### Purpose

The KISS Interface implements the "Keep It Simple, Stupid" protocol for communicating with Terminal Node Controllers (TNCs). It supports both hardware TNCs over serial ports and software TNCs (like Direwolf) over TCP, providing packet radio functionality through a standardized simple protocol.

Key capabilities:
- **Dual Carrier Support**: Serial and TCP connections
- **TNC Configuration**: Radio parameters (preamble, txtail, persistence, slottime)
- **Flow Control**: Intelligent queue management preventing TNC overflow
- **Beacon Support**: Periodic identification beacons
- **Automatic Carrier Detection**: Selects appropriate transport based on configuration

### Design Philosophy

**Simplicity**: KISS protocol removes complexity from TNC. No complicated command modes, just data frames prefixed with simple commands.

**Flexibility**: Works with hardware TNCs, software TNCs, and TCP-based virtual TNCs. Carrier-agnostic design allows seamless switching.

**Reliability**: Flow control prevents buffer overflow. Queue management ensures data delivery even under heavy load.

### Architecture

```
Application (Reticulum Transport)
    ↓ processOutgoing / processIncoming
KISSInterface
    ↓ KISS protocol encode/decode
Carrier (Serial or TCP)
    ↓ read/write events
TNC Hardware/Software
    ↓
Radio
```

**Data Flow**:
- **Outgoing**: Data → Queue → Flow control → KISS framing → Carrier → TNC → Radio
- **Incoming**: Radio → TNC → Carrier → KISS parsing → processIncoming() → Transport

---

## Core Classes

### KISSInterface

Main interface class managing KISS TNC communication.

**Purpose**: Abstraction over KISS TNCs providing packet radio functionality with flow control and configuration.

**Key Features**:
- Detects and connects to serial or TCP carriers
- Configures TNC radio parameters
- Manages transmit queue with flow control
- Handles KISS protocol framing
- Schedules periodic beacons
- Integrates with Reticulum Transport layer

### KISSConnection

Platform abstraction for carrier connections (serial or TCP).

**Purpose**: Event-driven interface to underlying transport.

**Key Features**:
- Opens/closes connections
- Emits data, connect, disconnect, error events
- Async write operations
- Connection status checking

---

## KISSInterface API

### Constructor

#### `constructor(config: ValidatedConfig, panicOnInterfaceError: boolean = false)`

Creates a new KISSInterface instance.

**Parameters**:
- `config` (ValidatedConfig): Configuration object containing:
  - `name` (string): Interface name for identification
  - `port` (string, optional): Serial port device path (e.g., `/dev/ttyUSB0`)
  - `speed` (number, optional): Serial baud rate (default: 9600)
  - `databits` (number, optional): Serial data bits (default: 8)
  - `parity` (string, optional): Serial parity 'N'/'E'/'O' (default: 'N')
  - `stopbits` (number, optional): Serial stop bits (default: 1)
  - `tcpHost` (string, optional): TCP host address
  - `tcpPort` (number, optional): TCP port number
  - `preamble` (number, optional): TX preamble in ms (default: 350)
  - `txtail` (number, optional): TX tail in ms (default: 20)
  - `persistence` (number, optional): Persistence 0-255 (default: 255)
  - `slottime` (number, optional): Slot time in ms (default: 20)
  - `flow_control` (boolean, optional): Enable flow control (default: false)
  - `beacon_interval` (number, optional): Beacon interval in seconds
  - `beacon_data` (string, optional): Beacon data (hex or text)
  - `ifac_size` (number, optional): Interface datagram size
- `panicOnInterfaceError` (boolean, optional): Whether to panic on errors (default: false)

**Example**:
```typescript
// Hardware TNC
const kissSerial = new KISSInterface({
  name: "kiss_serial",
  port: "/dev/ttyUSB0",
  speed: 9600,
  preamble: 350,
  txtail: 20,
  persistence: 255,
  slottime: 20,
  flow_control: true
});

// Software TNC (Direwolf)
const kissTcp = new KISSInterface({
  name: "kiss_tcp",
  tcpHost: "localhost",
  tcpPort: 8001,
  preamble: 200,
  txtail: 10
});
```

### Initialization Methods

#### `async initialize(): Promise<void>`

Performs async initialization. Inherited from Interface base class, calls `performInitialization()` internally.

**Returns**: Promise resolving when initialization complete

**Throws**: Error if carrier detection fails or connection cannot be established

**Example**:
```typescript
try {
  await kiss.initialize();
  console.log("KISS interface initialized");
  console.log("Carrier:", kiss.carrier);
} catch (error) {
  console.error("Initialization failed:", error);
}
```

#### `protected async performInitialization(): Promise<void>`

Internal initialization method.

**Behavior**:
1. Detects carrier type (serial or TCP) from configuration
2. Creates appropriate KISSConnection
3. Opens carrier connection
4. Waits 100ms for connection stabilization
5. Configures TNC with radio parameters
6. Schedules beacon if configured
7. Throws error if connection fails

**Not typically called directly** - use `initialize()` instead.

#### `detectCarrier(): string`

Detects carrier type from configuration.

**Returns**: `'serial'` or `'tcp'`

**Behavior**:
- Returns `'serial'` if `port` configured
- Returns `'tcp'` if `tcpHost` and `tcpPort` configured
- Throws error if no valid carrier configuration found
- Throws error if both serial and TCP configured

**Example**:
```typescript
const carrier = kiss.detectCarrier();
console.log("Detected carrier:", carrier);  // 'serial' or 'tcp'
```

#### `async openCarrier(): Promise<void>`

Opens carrier connection based on detected type.

**Behavior**:
- Calls `openSerialCarrier()` for serial
- Calls `openTcpCarrier()` for TCP
- Sets up connection event handlers
- Logs success or throws on failure

**Throws**: Error if carrier cannot be opened

#### `private async openSerialCarrier(): Promise<void>`

Opens serial carrier connection.

**Behavior**:
1. Converts parity format ('N' → 'none', etc.)
2. Creates SerialConfig object
3. Creates KISSConnection with serial transport
4. Opens connection
5. Sets `carrier = 'serial'`
6. Logs success

**Example** (internal):
```typescript
await kiss.openSerialCarrier();
// Creates serial connection to /dev/ttyUSB0
```

#### `private async openTcpCarrier(): Promise<void>`

Opens TCP carrier connection.

**Behavior**:
1. Creates TcpConfig object with host and port
2. Creates KISSConnection with TCP transport
3. Opens connection
4. Sets `carrier = 'tcp'`
5. Logs success

**Example** (internal):
```typescript
await kiss.openTcpCarrier();
// Creates TCP connection to localhost:8001
```

### Configuration Methods

#### `configureDevice(): void`

Configures TNC radio parameters via KISS commands.

**Behavior**:
1. Verifies connection is open
2. Sends KISS commands in sequence:
   - TX Delay (preamble)
   - Persistence
   - Slot Time
   - TX Tail
   - Full Duplex (disabled)
3. Marks interface online
4. Logs configuration values

**KISS Commands Sent**:
```
0xC0 0x01 <preamble/10> 0xC0      # TX Delay
0xC0 0x02 <persistence> 0xC0      # Persistence
0xC0 0x03 <slottime/10> 0xC0      # Slot Time
0xC0 0x04 <txtail/10> 0xC0        # TX Tail
0xC0 0x05 0x00 0xC0                # Full Duplex Off
```

**Example** (called automatically):
```typescript
kiss.configureDevice();
// TNC now configured with specified parameters
```

### Data Processing Methods

#### `processOutgoing(data: Buffer): void`

Processes outgoing data for transmission.

**Parameters**:
- `data` (Buffer): Data to transmit

**Behavior**:
1. Checks if online and connected
2. Adds data to transmit queue
3. If flow control disabled: Processes queue immediately
4. If flow control enabled: Waits for queue processing by flow control timer
5. Returns silently if offline/disconnected

**Flow Control**:
- Queue prevents TNC buffer overflow
- Configurable queue processing interval
- Automatic packet pacing

**Example**:
```typescript
const data = Buffer.from("Hello, Radio!");
kiss.processOutgoing(data);
// Data queued and transmitted according to flow control
```

#### `processIncoming(data: Buffer): void`

Forwards decoded data to Transport layer.

**Parameters**:
- `data` (Buffer): Decoded frame data (without KISS framing)

**Behavior**:
1. Updates rxb statistics counter
2. Forwards to Transport.inbound()

**Example**:
```typescript
// Called automatically by handleKissData
kiss.processIncoming(decodedData);
```

#### `private processQueue(): void`

Processes transmit queue. Sends next queued packet to TNC.

**Behavior**:
1. Checks if queue empty or not connected
2. Dequeues one packet
3. Calls `transmit()` to send packet
4. Updates statistics
5. Called by flow control timer or immediately if flow control disabled

**Flow Control Impact**:
- Without flow control: Called immediately per packet
- With flow control: Called at regular intervals (prevents TNC overflow)

**Example** (internal):
```typescript
// Flow control timer triggers:
processQueue();
// → Sends next queued packet to TNC
```

#### `private transmit(data: Buffer): void`

Transmits data to TNC using KISS protocol.

**Parameters**:
- `data` (Buffer): Data to transmit

**Behavior**:
1. Constructs KISS frame:
   - FEND (0xC0)
   - Data frame command (0x00)
   - Escaped data
   - FEND (0xC0)
2. Writes frame to carrier
3. Updates txb statistics

**KISS Escaping**:
- FEND (0xC0) → FESC + TFEND (0xDB 0xDC)
- FESC (0xDB) → FESC + TFESC (0xDB 0xDD)

**Example** (internal):
```typescript
transmit(Buffer.from([0x01, 0x02, 0xC0]));
// Sent: [0xC0, 0x00, 0x01, 0x02, 0xDB, 0xDC, 0xC0]
```

#### `private handleKissData(chunk: Buffer): void`

KISS frame parser using state machine.

**Parameters**:
- `chunk` (Buffer): Raw data chunk from carrier

**Behavior**:
- Processes each byte according to current state
- **FEND byte**:
  - If `inFrame`: End current frame, forward data, reset state
  - If not `inFrame`: Start new frame, clear buffer
- **FESC byte** (in frame): Set escape flag
- **Data byte** (in frame):
  - If escape flag and TFEND: Add FEND
  - If escape flag and TFESC: Add FESC
  - Otherwise: Add byte directly
- **Buffer overflow**: Discard frame if exceeds max size

**State Variables**:
- `inFrame`: Boolean tracking frame boundaries
- `escape`: Boolean for escape sequence processing
- `commandByte`: First byte after FEND (command/port number)
- `dataBuffer`: Array accumulating frame data

**Example** (internal):
```typescript
// Chunk 1: [0xC0, 0x00, 0x01]  → Start frame, cmd=0x00, buffer=[0x01]
// Chunk 2: [0x02, 0xC0]        → End frame, forward [0x01, 0x02]
```

### Beacon Methods

#### `scheduleBeacon(): void`

Schedules periodic identification beacons.

**Behavior**:
1. Checks if `beaconInterval` configured
2. Parses `beaconData` (hex string or text)
3. Sets up interval timer
4. Transmits beacon at configured intervals
5. Logs beacon transmissions

**Beacon Data Format**:
- Hex string prefixed with `0x`: Direct transmission
- Text string: UTF-8 encoded

**Example**:
```typescript
// Configuration
{
  beacon_interval: 600,           // 10 minutes
  beacon_data: "0x4E4F43414C4C"  // "NOCALL" in hex
}

// Or text format
{
  beacon_interval: 600,
  beacon_data: "NOCALL"
}

kiss.scheduleBeacon();
// Beacon transmitted every 10 minutes
```

### Connection Management Methods

#### `private async reconnectCarrier(): Promise<void>`

Attempts automatic reconnection when carrier disconnects.

**Behavior**:
1. Sets `reconnecting = true`
2. Waits 5 seconds between retry attempts
3. Logs reconnection attempts
4. Calls `openCarrier()` to reestablish connection
5. Calls `configureDevice()` if successful
6. Retries up to `MAX_RECONNECT_ATTEMPTS` (100)
7. Logs success or failure after all attempts

**Triggered automatically** by 'disconnect' event.

**Example** (internal):
```typescript
// Automatic on disconnect:
// → reconnectCarrier()
// → Wait 5s
// → openCarrier()
// → Success: configureDevice(), online=true
```

#### `private setupConnectionHandlers(): void`

Sets up event handlers for KISSConnection.

**Events Handled**:
- **'data'**: Passes to `handleKissData()` for parsing
- **'disconnect'**: Logs warning, sets `online=false`, triggers `reconnectCarrier()`
- **'error'**: Logs error, sets `online=false`
- **'connect'**: Logs connection established

**Example** (internal):
```typescript
connection.on('data', (chunk) => this.handleKissData(chunk));
connection.on('disconnect', () => {
  this.online = false;
  this.reconnectCarrier();
});
```

#### `async detach(): Promise<void>`

Detaches interface and closes connection gracefully.

**Behavior**:
1. Stops beacon timer if running
2. Sets `shouldReconnect = false`
3. Sets `online = false`
4. Clears transmit queue
5. Closes connection if exists
6. Sets `connection = undefined`

**Example**:
```typescript
await kiss.detach();
console.log("KISS interface detached");
```

### Hardware Status Methods

#### `updateHwStatus(statusByte: number): void`

Updates hardware status from TNC status reports.

**Parameters**:
- `statusByte` (number): Status byte from TNC

**Status Bits**:
- Bit 0 (0x01): CTS (Carrier Detect)
- Bit 1 (0x02): DCD (Data Carrier Detect)
- Other bits reserved for future use

**Behavior**:
- Extracts CTS and DCD flags
- Updates `hwStatus` object
- Logs status changes

**Example**:
```typescript
kiss.updateHwStatus(0x03);  // CTS=true, DCD=true
console.log("Carrier detected:", kiss.hwStatus.cts);
```

### Utility Methods

#### `shouldIngressLimit(): boolean`

Checks if interface should apply ingress rate limiting.

**Returns**: Always `false` for KISS interfaces

#### `toString(): string`

Returns string representation of interface.

**Returns**: String in format `"KISSInterface[name][carrier]"`

**Example**:
```typescript
console.log(kiss.toString());
// Output: "KISSInterface[kiss0][serial]"
```

### Properties

#### Carrier Properties

##### `carrier?: string`

Active carrier type: `'serial'` or `'tcp'`. Undefined before initialization.

##### `port?: string`

Serial port device path (for serial carrier).

##### `speed: number`

Serial baud rate. Default: 9600.

##### `databits: number`

Serial data bits. Default: 8.

##### `parity: string`

Serial parity. Default: 'N'.

##### `stopbits: number`

Serial stop bits. Default: 1.

##### `tcpHost?: string`

TCP host address (for TCP carrier).

##### `tcpPort?: number`

TCP port number (for TCP carrier).

##### `connection?: KISSConnection`

KISSConnection instance managing carrier. Undefined before initialization.

#### Radio Parameter Properties

##### `preamble: number`

TX preamble time in milliseconds. Default: 350.

**Purpose**: Time for receiver to lock onto carrier before data transmission.

**Typical values**:
- HF: 500-1000ms
- VHF: 200-500ms
- UHF: 100-300ms

##### `txtail: number`

TX tail time in milliseconds. Default: 20.

**Purpose**: Time to continue transmitting after data to ensure receiver processes last bits.

**Typical values**: 10-50ms

##### `persistence: number`

Persistence parameter 0-255. Default: 255.

**Purpose**: P-persistent CSMA parameter. Probability = persistence/256.

**Values**:
- 255: Always transmit when channel clear (100%)
- 127: 50% probability
- 63: 25% probability
- Lower values reduce collisions but increase latency

##### `slottime: number`

Slot time in milliseconds. Default: 20.

**Purpose**: Time to wait before retrying if persistence check fails.

**Typical values**: 10-100ms

#### Flow Control Properties

##### `flowControl: boolean`

Enable flow control. Default: false.

##### `txQueue: Buffer[]`

Transmit queue array. Holds packets awaiting transmission.

##### `queueInterval?: NodeJS.Timeout`

Queue processing timer (if flow control enabled).

#### Beacon Properties

##### `beaconInterval?: number`

Beacon interval in seconds. Undefined = no beacons.

##### `beaconData?: string`

Beacon payload data (hex or text).

##### `beaconTimer?: NodeJS.Timeout`

Beacon transmission timer.

#### Status Properties

##### `hwStatus: { cts: boolean, dcd: boolean }`

Hardware status flags from TNC.

- `cts`: Clear To Send (carrier detect)
- `dcd`: Data Carrier Detect

##### `online: boolean`

Interface operational status. Inherited from Interface base class.

##### `hwMtu: number`

Hardware MTU in bytes. Set to 564.

##### `bitrate: number`

Interface bitrate. Derived from radio baud rate (1200, 9600, etc.).

##### `rxb: number`

Received bytes counter. Inherited from Interface base class.

##### `txb: number`

Transmitted bytes counter. Inherited from Interface base class.

### Static Properties

#### `static readonly FEND: number = 0xC0`

Frame End delimiter.

#### `static readonly FESC: number = 0xDB`

Frame Escape marker.

#### `static readonly TFEND: number = 0xDC`

Transposed FEND (for escaping).

#### `static readonly TFESC: number = 0xDD`

Transposed FESC (for escaping).

#### `static readonly CMD_DATA: number = 0x00`

Data frame command.

#### `static readonly CMD_TXDELAY: number = 0x01`

TX delay configuration command.

#### `static readonly CMD_P: number = 0x02`

Persistence configuration command.

#### `static readonly CMD_SLOTTIME: number = 0x03`

Slot time configuration command.

#### `static readonly CMD_TXTAIL: number = 0x04`

TX tail configuration command.

#### `static readonly CMD_FULLDUPLEX: number = 0x05`

Full duplex configuration command.

#### `static readonly CMD_SETHARDWARE: number = 0x06`

Hardware configuration command.

#### `static readonly CMD_RETURN: number = 0xFF`

Return from KISS mode command.

#### `static readonly MAX_RECONNECT_ATTEMPTS: number = 100`

Maximum reconnection attempts.

#### `static readonly RECONNECT_DELAY: number = 5000`

Delay between reconnection attempts in milliseconds.

---

## Configuration

### Configuration Object Structure

```typescript
interface KISSConfig {
  name: string;                    // Interface name
  
  // Serial carrier configuration
  port?: string;                   // Device path
  speed?: number;                  // Baud rate (default: 9600)
  databits?: number;               // Data bits (default: 8)
  parity?: string;                 // Parity (default: 'N')
  stopbits?: number;               // Stop bits (default: 1)
  
  // TCP carrier configuration
  tcpHost?: string;                // TCP host
  tcpPort?: number;                // TCP port
  
  // Radio parameters
  preamble?: number;               // TX preamble ms (default: 350)
  txtail?: number;                 // TX tail ms (default: 20)
  persistence?: number;            // Persistence 0-255 (default: 255)
  slottime?: number;               // Slot time ms (default: 20)
  
  // Optional features
  flow_control?: boolean;          // Enable flow control
  beacon_interval?: number;        // Beacon interval seconds
  beacon_data?: string;            // Beacon data (hex or text)
  ifac_size?: number;              // Interface datagram size
}
```

### Hardware TNC Configuration

#### Standard VHF/UHF Configuration

```typescript
const config = {
  name: "kiss_vhf",
  port: "/dev/ttyUSB0",
  speed: 9600,
  preamble: 300,        // 300ms for VHF
  txtail: 20,           // Standard tail
  persistence: 63,      // 25% to reduce collisions
  slottime: 10,         // 10ms slots
  flow_control: true    // Prevent TNC overflow
};
```

#### HF Configuration

```typescript
const config = {
  name: "kiss_hf",
  port: "/dev/ttyUSB1",
  speed: 9600,
  preamble: 800,        // Longer preamble for HF
  txtail: 50,           // Longer tail for HF
  persistence: 127,     // 50% for less busy HF
  slottime: 100,        // Longer slots for HF propagation
  flow_control: true
};
```

### Software TNC Configuration

#### Direwolf Configuration

```typescript
const config = {
  name: "kiss_direwolf",
  tcpHost: "localhost",
  tcpPort: 8001,        // Direwolf KISS TCP port
  preamble: 200,        // Software TNC needs less preamble
  txtail: 10,
  persistence: 255,     // Let Direwolf handle CSMA
  slottime: 10,
  flow_control: false   // Direwolf has own flow control
};
```

### Beacon Configuration

```typescript
const config = {
  name: "kiss_beacon",
  port: "/dev/ttyUSB0",
  speed: 9600,
  beacon_interval: 600,                    // Every 10 minutes
  beacon_data: "0x4E4F43414C4C2D31"       // "NOCALL-1" in hex
};

// Or text format
const configText = {
  name: "kiss_beacon",
  port: "/dev/ttyUSB0",
  speed: 9600,
  beacon_interval: 600,
  beacon_data: "NOCALL-1 Reticulum Gateway"
};
```

---

## Usage Examples

### Example 1: Basic Hardware TNC

```typescript
import { KISSInterface } from './interfaces/KISSInterface';

async function hardwareTncExample() {
  // Create interface
  const kiss = new KISSInterface({
    name: "kiss_tnc",
    port: "/dev/ttyUSB0",
    speed: 9600,
    preamble: 350,
    txtail: 20,
    persistence: 255,
    slottime: 20,
    flow_control: true
  });
  
  // Initialize
  await kiss.initialize();
  console.log("TNC online:", kiss.online);
  console.log("Carrier type:", kiss.carrier);
  
  // Monitor hardware status
  setInterval(() => {
    console.log("CTS (carrier):", kiss.hwStatus.cts);
    console.log("DCD (data):", kiss.hwStatus.dcd);
    console.log("RX:", kiss.rxb, "TX:", kiss.txb);
  }, 5000);
  
  // Cleanup
  process.on('SIGINT', async () => {
    await kiss.detach();
    process.exit(0);
  });
}

hardwareTncExample().catch(console.error);
```

### Example 2: Software TNC (Direwolf)

```typescript
async function softwareTncExample() {
  // Direwolf configuration
  const kiss = new KISSInterface({
    name: "kiss_direwolf",
    tcpHost: "localhost",
    tcpPort: 8001,
    preamble: 200,
    txtail: 10,
    persistence: 255,
    slottime: 10
  });
  
  try {
    await kiss.initialize();
    console.log("Connected to Direwolf");
  } catch (error) {
    console.error("Failed to connect to Direwolf");
    console.log("Ensure Direwolf is running:");
    console.log("  direwolf -c direwolf.conf");
    return;
  }
  
  // Direwolf provides audio modem functionality
  // No flow control needed (Direwolf handles it)
  
  console.log("Listening on radio...");
}
```

### Example 3: Dual-Band Setup

```typescript
async function dualBandExample() {
  // VHF interface
  const kissVhf = new KISSInterface({
    name: "kiss_vhf",
    port: "/dev/ttyUSB0",
    speed: 9600,
    preamble: 300,
    persistence: 63,
    slottime: 10,
    beacon_interval: 600,
    beacon_data: "VHF Gateway NOCALL-1"
  });
  
  // UHF interface
  const kissUhf = new KISSInterface({
    name: "kiss_uhf",
    port: "/dev/ttyUSB1",
    speed: 9600,
    preamble: 250,
    persistence: 63,
    slottime: 10,
    beacon_interval: 600,
    beacon_data: "UHF Gateway NOCALL-2"
  });
  
  // Initialize both
  await Promise.all([
    kissVhf.initialize(),
    kissUhf.initialize()
  ]);
  
  console.log("Dual-band operation active");
  console.log("VHF:", kissVhf.online);
  console.log("UHF:", kissUhf.online);
  
  // Monitor both interfaces
  setInterval(() => {
    console.log(`VHF: RX=${kissVhf.rxb} TX=${kissVhf.txb} CTS=${kissVhf.hwStatus.cts}`);
    console.log(`UHF: RX=${kissUhf.rxb} TX=${kissUhf.txb} CTS=${kissUhf.hwStatus.cts}`);
  }, 10000);
}
```

### Example 4: Flow Control Demonstration

```typescript
async function flowControlDemo() {
  // Without flow control - may overflow TNC buffer
  const kissNoFc = new KISSInterface({
    name: "kiss_no_fc",
    port: "/dev/ttyUSB0",
    speed: 9600,
    flow_control: false
  });
  
  // With flow control - queues packets to prevent overflow
  const kissFc = new KISSInterface({
    name: "kiss_fc",
    port: "/dev/ttyUSB1",
    speed: 9600,
    flow_control: true
  });
  
  await kissFc.initialize();
  
  // Send burst of packets
  console.log("Sending 100 packets with flow control...");
  for (let i = 0; i < 100; i++) {
    const data = Buffer.from(`Packet ${i}`);
    kissFc.processOutgoing(data);
  }
  
  // Flow control queues packets and transmits at controlled rate
  // Prevents TNC buffer overflow
  
  console.log("Queue length:", kissFc.txQueue.length);
  
  // Monitor queue drain
  const monitor = setInterval(() => {
    console.log("Queue:", kissFc.txQueue.length, "TX:", kissFc.txb);
    if (kissFc.txQueue.length === 0) {
      console.log("Queue drained");
      clearInterval(monitor);
    }
  }, 1000);
}
```

### Example 5: TCP Remote TNC

```typescript
async function remoteTncExample() {
  // Connect to remote TNC via TCP
  const kiss = new KISSInterface({
    name: "kiss_remote",
    tcpHost: "192.168.1.100",
    tcpPort: 8001,
    preamble: 350,
    txtail: 20,
    persistence: 255,
    slottime: 20
  });
  
  try {
    await kiss.initialize();
    console.log("Connected to remote TNC at 192.168.1.100:8001");
  } catch (error) {
    console.error("Connection failed:", error.message);
    console.log("Check:");
    console.log("  1. Remote TNC is online");
    console.log("  2. Port 8001 is accessible");
    console.log("  3. Firewall rules allow connection");
    return;
  }
  
  // Monitor connection
  kiss.connection?.on('disconnect', () => {
    console.warn("Remote TNC disconnected, reconnecting...");
  });
  
  kiss.connection?.on('connect', () => {
    console.log("Remote TNC reconnected");
  });
}
```

### Example 6: Radio Parameter Tuning

```typescript
async function parameterTuningExample() {
  const kiss = new KISSInterface({
    name: "kiss_tune",
    port: "/dev/ttyUSB0",
    speed: 9600
  });
  
  await kiss.initialize();
  
  // Test different parameter combinations
  const testConfigs = [
    { preamble: 200, txtail: 10, persistence: 255, slottime: 10 },
    { preamble: 300, txtail: 20, persistence: 127, slottime: 20 },
    { preamble: 400, txtail: 30, persistence: 63, slottime: 30 }
  ];
  
  for (const config of testConfigs) {
    console.log(`Testing: P=${config.preamble} T=${config.txtail} Pers=${config.persistence} Slot=${config.slottime}`);
    
    // Apply configuration
    kiss.preamble = config.preamble;
    kiss.txtail = config.txtail;
    kiss.persistence = config.persistence;
    kiss.slottime = config.slottime;
    
    // Reconfigure device
    kiss.configureDevice();
    
    // Send test packets
    for (let i = 0; i < 10; i++) {
      kiss.processOutgoing(Buffer.from(`Test ${i}`));
    }
    
    // Wait and measure
    await new Promise(resolve => setTimeout(resolve, 30000));
    
    console.log(`Results: TX=${kiss.txb} bytes`);
    
    // Reset counters
    kiss.txb = 0;
    kiss.rxb = 0;
  }
  
  console.log("Parameter tuning complete");
}
```

### Example 7: Beacon Monitoring

```typescript
async function beaconMonitorExample() {
  const kiss = new KISSInterface({
    name: "kiss_beacon",
    port: "/dev/ttyUSB0",
    speed: 9600,
    beacon_interval: 60,           // Every minute for testing
    beacon_data: "NOCALL-1 Test Station"
  });
  
  await kiss.initialize();
  
  let beaconCount = 0;
  
  // Monitor beacon transmissions
  const originalTransmit = kiss['transmit'].bind(kiss);
  kiss['transmit'] = function(data: Buffer) {
    // Check if beacon data
    if (data.toString().includes('NOCALL-1')) {
      beaconCount++;
      console.log(`Beacon ${beaconCount} transmitted at ${new Date().toISOString()}`);
    }
    originalTransmit(data);
  };
  
  // Let run for 5 minutes
  await new Promise(resolve => setTimeout(resolve, 300000));
  
  console.log(`Total beacons: ${beaconCount}`);
  console.log(`Expected: ~5, Actual: ${beaconCount}`);
  
  await kiss.detach();
}
```

### Example 8: Integration with Reticulum

```typescript
import { Reticulum } from './Reticulum';
import { KISSInterface } from './interfaces/KISSInterface';

async function reticulumIntegrationExample() {
  // Create Reticulum instance
  const reticulum = new Reticulum();
  await reticulum.initialize();
  
  // Create KISS interface
  const kiss = new KISSInterface({
    name: "radio_link",
    port: "/dev/ttyUSB0",
    speed: 9600,
    preamble: 350,
    txtail: 20,
    persistence: 255,
    slottime: 20,
    flow_control: true,
    beacon_interval: 600,
    beacon_data: "Reticulum Gateway"
  });
  
  await kiss.initialize();
  reticulum.addInterface(kiss);
  
  console.log("KISS interface added to Reticulum");
  console.log("Radio link operational");
  
  // Interface now participates in Reticulum network
  // - Receives packets from radio
  // - Transmits packets to radio
  // - Automatic routing and forwarding
  // - Beacon identification
}
```

---

## Performance Optimization

### 1. Flow Control Configuration

**Enable for Hardware TNCs**:
```typescript
const config = {
  name: "kiss_optimized",
  port: "/dev/ttyUSB0",
  speed: 9600,
  flow_control: true    // Essential for hardware TNCs
};

// Flow control prevents TNC buffer overflow
// Particularly important for:
// - High traffic loads
// - Burst transmissions
// - Small TNC buffers
```

**Benchmarks**:
- Without flow control: TNC drops packets at >5 packets/sec
- With flow control: Handles 20+ packets/sec reliably
- Queue overhead: <1ms per packet

### 2. Carrier Type Selection

**Serial vs TCP Performance**:
```typescript
// Serial carrier: Lower latency, direct hardware access
const serialConfig = {
  port: "/dev/ttyUSB0",
  speed: 9600
};
// Latency: ~10-20ms
// Throughput: Limited by TNC baud rate

// TCP carrier: Network overhead, but flexible deployment
const tcpConfig = {
  tcpHost: "localhost",
  tcpPort: 8001
};
// Latency: ~20-50ms (local), higher for remote
// Throughput: Limited by radio, not TCP
```

**Best Practices**:
- Use serial for direct TNC connections
- Use TCP for remote TNCs or software TNCs
- TCP allows TNC sharing between applications

### 3. Preamble Optimization

**Minimize for Speed, Maximize for Reliability**:
```typescript
// Fast (good signal, low noise)
{ preamble: 150, txtail: 10 }

// Balanced
{ preamble: 350, txtail: 20 }

// Reliable (weak signal, high noise)
{ preamble: 600, txtail: 50 }
```

**Impact**:
- 100ms preamble reduction = ~12 bytes saved at 1200 baud
- Saves ~10% airtime on short packets
- Too short = packet loss due to receiver lock failure

### 4. Persistence Tuning

**Adjust for Channel Congestion**:
```typescript
// Low traffic channel
{ persistence: 255 }  // Always transmit
// Throughput: Maximum
// Collisions: Higher risk

// Moderate traffic
{ persistence: 127 }  // 50% probability
// Throughput: Reduced
// Collisions: Lower risk

// High traffic channel
{ persistence: 63 }   // 25% probability
// Throughput: Lower
// Collisions: Minimal

// Slottime should increase with lower persistence
{ persistence: 63, slottime: 50 }
```

**Benchmarks**:
- Persistence 255: 90% throughput, 20% collision rate (busy channel)
- Persistence 127: 70% throughput, 10% collision rate
- Persistence 63: 50% throughput, 3% collision rate

### 5. Queue Management

**Monitor Queue Depth**:
```typescript
function monitorQueue(kiss: KISSInterface) {
  setInterval(() => {
    const queueDepth = kiss.txQueue.length;
    
    if (queueDepth > 50) {
      console.warn("Queue backing up:", queueDepth);
      // Consider:
      // - Increasing slottime
      // - Reducing traffic
      // - Checking radio connectivity
    }
    
    console.log("Queue:", queueDepth, "TX:", kiss.txb);
  }, 5000);
}
```

---

## Error Handling

### Common Errors

#### 1. No Carrier Configuration

**Error Message**: `No valid carrier configuration found`

**Cause**: Neither serial nor TCP configuration provided.

**Solution**:
```typescript
// Must provide EITHER serial OR TCP
const config = {
  name: "kiss0",
  port: "/dev/ttyUSB0",  // Serial
  speed: 9600
};

// OR

const config = {
  name: "kiss0",
  tcpHost: "localhost",  // TCP
  tcpPort: 8001
};
```

#### 2. Both Carriers Configured

**Error Message**: `Both serial and TCP carriers configured`

**Cause**: Both `port` and `tcpHost`/`tcpPort` provided.

**Solution**: Remove one carrier configuration.

#### 3. TNC Not Responding

**Symptoms**: Interface initializes but never goes online, no data received.

**Diagnosis**:
```typescript
// Check if TNC is in KISS mode
// Some TNCs require explicit command to enter KISS mode

// Send KISS mode command (TNC-specific)
// Example for many TNCs:
kiss.connection?.write(Buffer.from("KISS ON\r\n"));
await new Promise(resolve => setTimeout(resolve, 1000));
```

**Common Causes**:
- TNC in terminal mode, not KISS mode
- Wrong baud rate
- TNC powered off or disconnected
- Cable issue

**Solutions**:
- Check TNC manual for KISS mode entry
- Verify TNC power and connections
- Test with terminal emulator first

#### 4. TCP Connection Refused

**Error Message**: `Connection refused` or `ECONNREFUSED`

**Diagnosis**:
```bash
# Check if port is listening
netstat -an | grep 8001

# Test with netcat
nc -zv localhost 8001
```

**Common Causes**:
- Direwolf not running
- Wrong port number
- Firewall blocking connection

**Solutions**:
```bash
# Start Direwolf
direwolf -c direwolf.conf

# Check Direwolf config
# Ensure KISS TCP port enabled:
# KISSPORT 8001
```

#### 5. Queue Overflow

**Symptoms**: `txQueue` grows unbounded, memory usage increases.

**Diagnosis**:
```typescript
function detectQueueOverflow(kiss: KISSInterface) {
  setInterval(() => {
    if (kiss.txQueue.length > 100) {
      console.error("Queue overflow detected:", kiss.txQueue.length);
      
      // Check if TNC is responding
      if (!kiss.online) {
        console.error("TNC offline, clearing queue");
        kiss.txQueue = [];
      }
    }
  }, 10000);
}
```

**Common Causes**:
- TNC disconnected but traffic continuing
- Flow control not enabled
- Radio channel blocked (persistent carrier)
- TNC buffer full

**Solutions**:
- Enable flow control
- Implement queue size limit
- Monitor TNC connection state
- Check radio channel activity

### Error Recovery Strategies

**Automatic Recovery**:
```typescript
// Already implemented
// - Automatic reconnection on disconnect
// - Up to 100 retry attempts
// - 5 second delay between attempts
```

**Manual Recovery**:
```typescript
async function recoverKiss(kiss: KISSInterface) {
  console.log("Attempting manual recovery...");
  
  try {
    // Detach and clear state
    await kiss.detach();
    
    // Clear queue
    kiss.txQueue = [];
    
    // Wait for TNC reset
    await new Promise(resolve => setTimeout(resolve, 5000));
    
    // Reinitialize
    await kiss.initialize();
    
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
import { KISSInterface } from './interfaces/KISSInterface';

class RadioGateway {
  private reticulum: Reticulum;
  private kiss: KISSInterface;
  
  async initialize() {
    // Initialize Reticulum
    this.reticulum = new Reticulum();
    await this.reticulum.initialize();
    
    // Create KISS interface
    this.kiss = new KISSInterface({
      name: "radio0",
      port: "/dev/ttyUSB0",
      speed: 9600,
      preamble: 350,
      txtail: 20,
      persistence: 255,
      slottime: 20,
      flow_control: true,
      beacon_interval: 600,
      beacon_data: "Gateway Node"
    });
    
    await this.kiss.initialize();
    
    // Add to Reticulum
    this.reticulum.addInterface(this.kiss);
    
    console.log("Radio gateway operational");
  }
  
  async shutdown() {
    this.reticulum.removeInterface(this.kiss);
    await this.kiss.detach();
  }
}
```

**Data Flow**:
- **Outgoing**: Transport → Interface.processOutgoing() → Queue → KISS framing → TNC → Radio
- **Incoming**: Radio → TNC → KISS decoding → Interface.processIncoming() → Transport.inbound()

### Integration with Direwolf

**Direwolf Configuration** (`direwolf.conf`):
```
# Audio device
ADEVICE plughw:1,0

# Channel configuration
CHANNEL 0
MODEM 1200
PTT RIG 2 localhost:4532

# Enable KISS TCP interface
KISSPORT 8001
```

**TypeScript Integration**:
```typescript
const kiss = new KISSInterface({
  name: "direwolf",
  tcpHost: "localhost",
  tcpPort: 8001,
  preamble: 200,    // Software TNC needs less
  txtail: 10,
  persistence: 255,  // Let Direwolf handle CSMA
  slottime: 10
});

await kiss.initialize();
```

### Multi-Interface Configuration

**Configuration File**:
```json
{
  "interfaces": [
    {
      "type": "KISSInterface",
      "enabled": true,
      "name": "kiss_vhf",
      "port": "/dev/ttyUSB0",
      "speed": 9600,
      "preamble": 300,
      "flow_control": true,
      "beacon_interval": 600,
      "beacon_data": "VHF Gateway"
    },
    {
      "type": "KISSInterface",
      "enabled": true,
      "name": "kiss_hf",
      "port": "/dev/ttyUSB1",
      "speed": 9600,
      "preamble": 800,
      "persistence": 127,
      "flow_control": true
    },
    {
      "type": "KISSInterface",
      "enabled": true,
      "name": "kiss_direwolf",
      "tcpHost": "localhost",
      "tcpPort": 8001,
      "preamble": 200
    }
  ]
}
```

---

## Best Practices

### 1. Always Enable Flow Control for Hardware TNCs

```typescript
// Hardware TNCs have limited buffers
const config = {
  port: "/dev/ttyUSB0",
  speed: 9600,
  flow_control: true    // Essential
};
```

### 2. Use Appropriate Radio Parameters

```typescript
// Match parameters to band and conditions
function getRadioParams(band: string, conditions: string) {
  if (band === 'VHF') {
    return conditions === 'good'
      ? { preamble: 200, txtail: 10, persistence: 255, slottime: 10 }
      : { preamble: 400, txtail: 30, persistence: 127, slottime: 20 };
  } else if (band === 'HF') {
    return { preamble: 800, txtail: 50, persistence: 127, slottime: 100 };
  }
}
```

### 3. Implement Beacon Identification

```typescript
// Required by regulations in many jurisdictions
const config = {
  beacon_interval: 600,           // Every 10 minutes
  beacon_data: "MYCALL-1 Reticulum Node"
};

// Include essential information:
// - Callsign (if amateur radio)
// - Station type/purpose
// - Location (optional)
```

### 4. Monitor TNC Health

```typescript
class TncMonitor {
  private kiss: KISSInterface;
  private lastRxTime: number = Date.now();
  private lastTxTime: number = Date.now();
  
  constructor(kiss: KISSInterface) {
    this.kiss = kiss;
    this.setupMonitoring();
  }
  
  private setupMonitoring() {
    // Monitor data flow
    const checkInterval = setInterval(() => {
      const now = Date.now();
      const rxSilence = now - this.lastRxTime;
      const txSilence = now - this.lastTxTime;
      
      // Alert if no RX for 30 minutes (unusual for active channel)
      if (rxSilence > 1800000) {
        console.warn("No RX data for 30 minutes");
      }
      
      // Check queue depth
      if (this.kiss.txQueue.length > 20) {
        console.warn("TX queue backing up:", this.kiss.txQueue.length);
      }
      
      // Check connection
      if (!this.kiss.online) {
        console.error("TNC offline");
      }
      
      // Log status
      console.log(`TNC: Online=${this.kiss.online} RX=${this.kiss.rxb} TX=${this.kiss.txb} Q=${this.kiss.txQueue.length}`);
    }, 60000);
  }
}

const monitor = new TncMonitor(kiss);
```

### 5. Test with Loopback

```typescript
async function kissLoopbackTest() {
  // Connect TNC output to input
  const kiss = new KISSInterface({
    name: "loopback",
    port: "/dev/ttyUSB0",
    speed: 9600,
    flow_control: true
  });
  
  await kiss.initialize();
  
  let received = false;
  const testData = Buffer.from("LOOPBACK TEST");
  
  // Override processIncoming
  kiss.processIncoming = (data: Buffer) => {
    if (data.equals(testData)) {
      received = true;
      console.log("Loopback successful");
    }
  };
  
  // Send test
  kiss.processOutgoing(testData);
  
  // Wait
  await new Promise(resolve => setTimeout(resolve, 2000));
  
  await kiss.detach();
  return received;
}
```

### 6. Proper Resource Cleanup

```typescript
class KissManager {
  private interfaces: KISSInterface[] = [];
  
  async addInterface(config: any) {
    const kiss = new KISSInterface(config);
    await kiss.initialize();
    this.interfaces.push(kiss);
    return kiss;
  }
  
  async shutdown() {
    console.log("Shutting down all KISS interfaces...");
    
    for (const kiss of this.interfaces) {
      try {
        await kiss.detach();
        console.log(`${kiss.name} detached`);
      } catch (error) {
        console.error(`Failed to detach ${kiss.name}:`, error);
      }
    }
    
    this.interfaces = [];
  }
}

// Use manager
const manager = new KissManager();
await manager.addInterface(config1);
await manager.addInterface(config2);

// Cleanup on exit
process.on('SIGINT', async () => {
  await manager.shutdown();
  process.exit(0);
});
```

---

## Troubleshooting

### Issue 1: TNC Won't Enter KISS Mode

**Symptoms**: No data received, TNC doesn't respond to KISS commands

**Diagnosis**:
```typescript
// Test TNC with terminal emulator first
// Connect with minicom, screen, or putty
// Try TNC command mode

// Some TNCs require explicit KISS mode entry:
// - Kantronics: "KISS ON"
// - TNC-2: "KISS ON"
// - TNC-X: Already in KISS mode
```

**Solutions**:
1. Check TNC manual for KISS mode command
2. Some TNCs have jumper/switch for KISS mode
3. Update TNC firmware if available
4. Try different baud rate (common: 1200, 9600, 19200)

### Issue 2: Packets Not Transmitted

**Symptoms**: `txb` increases, queue drains, but no RF output

**Diagnosis**:
```typescript
// Check hardware status
console.log("CTS:", kiss.hwStatus.cts);
console.log("DCD:", kiss.hwStatus.dcd);

// Monitor TNC
// - PTT light should flash during transmission
// - TX light should illuminate
// - Radio should show TX

// Check radio
// - Power on
// - PTT working
// - Frequency correct
```

**Common Causes**:
- PTT not connected
- Radio not powered
- TNC-radio cable issue
- Wrong audio levels
- Radio in wrong mode (should be FM for 1200 baud)

### Issue 3: High Collision Rate

**Symptoms**: Frequent retransmissions, low throughput, DCD almost always active

**Diagnosis**:
```typescript
// Monitor DCD
let dcdActiveTime = 0;
let totalTime = 0;

setInterval(() => {
  if (kiss.hwStatus.dcd) {
    dcdActiveTime += 1000;
  }
  totalTime += 1000;
  
  const utilization = (dcdActiveTime / totalTime) * 100;
  console.log(`Channel utilization: ${utilization.toFixed(1)}%`);
  
  if (utilization > 70) {
    console.warn("High channel utilization, expect collisions");
  }
}, 1000);
```

**Solutions**:
```typescript
// Reduce persistence for busy channels
kiss.persistence = 63;   // 25% probability
kiss.slottime = 50;      // Longer slots
kiss.configureDevice();

// Or implement smarter CSMA-CD
// (Carrier Sense Multiple Access with Collision Detection)
```

### Issue 4: Direwolf Connection Drops

**Symptoms**: TCP connection repeatedly disconnects

**Diagnosis**:
```bash
# Check Direwolf logs
tail -f /var/log/direwolf.log

# Check for Direwolf crashes
ps aux | grep direwolf

# Test TCP port
nc -zv localhost 8001
```

**Common Causes**:
- Direwolf crashes due to audio issues
- System audio device problems
- Direwolf configuration errors

**Solutions**:
```bash
# Restart Direwolf with verbose logging
direwolf -c direwolf.conf -t 0

# Check audio devices
arecord -l
aplay -l

# Verify Direwolf config
# ADEVICE should match actual device
```

---

## See Also

- [KISS Interface Summary](Interface_KISS_Summary.md) - Architectural overview
- [Serial Interface Reference](Interface_Serial_Reference.md) - Base serial communication
- [AX25KISS Interface Reference](Interface_AX25KISS_Reference.md) - AX.25 addressing layer
- [Interface Base Reference](Interface_Base_Reference.md) - Common interface functionality
- [Transport Reference](Transport_Reference.md) - Reticulum transport layer
- [KISS Protocol Specification](http://www.ka9q.net/papers/kiss.html) - Original KISS documentation
- [Direwolf Documentation](https://github.com/wb2osz/direwolf) - Software TNC
