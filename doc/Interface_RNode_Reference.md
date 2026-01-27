# RNode Interface - API Reference

## Table of Contents
1. [Quick Start](#quick-start)
2. [Overview](#overview)
3. [Core Classes](#core-classes)
4. [KISS Protocol](#kiss-protocol)
5. [RNodeInterface API](#rnodeinterface-api)
6. [RNodeMultiInterface API](#rnodemultiinterface-api)
7. [RNodeSubInterface API](#rnodesubinterface-api)
8. [PhysicalConnection API](#physicalconnection-api)
9. [Constants and Enumerations](#constants-and-enumerations)
10. [Usage Examples](#usage-examples)
11. [Performance Optimization](#performance-optimization)
12. [Error Handling](#error-handling)
13. [Integration Guide](#integration-guide)
14. [Best Practices](#best-practices)
15. [Troubleshooting](#troubleshooting)
16. [Advanced Topics](#advanced-topics)
17. [See Also](#see-also)

---

## Quick Start

```typescript
import { RNodeInterface } from './interfaces/RNodeInterface';
import { Reticulum } from './Reticulum';

// Initialize Reticulum
const reticulum = await Reticulum.createInstance();

// Create single-channel RNode interface
const rnode = new RNodeInterface({
  name: 'rnode0',
  port: '/dev/ttyUSB0',        // Serial port path
  frequency: 868_000_000,      // 868 MHz (EU ISM band)
  bandwidth: 125_000,          // 125 kHz bandwidth
  txpower: 14,                 // 14 dBm (~25mW)
  sf: 9,                       // Spreading factor 9
  cr: 5                        // Coding rate 4/5
});

// Initialize interface (async)
await rnode.initialize();

// Interface is now online and handling packets automatically
console.log(`RNode online: ${rnode.online}`);

// Transmit data (called by Transport layer)
const data = Buffer.from('Hello, LoRa world!');
rnode.processOutgoing(data);

// Receive data (forwarded to Transport automatically)
// rnode.processIncoming() called internally when packets arrive

// Cleanup when done
await rnode.detach();
```

---

## Overview

### Purpose

The RNode Interface provides Reticulum with long-range, low-power wireless connectivity over LoRa (Long Range) radio hardware. It enables communication across extreme distances (up to 100+ km line-of-sight) with minimal power consumption, making it ideal for off-grid networks, remote monitoring, emergency communications, and mesh networking applications.

Key capabilities:
- **Long-Range Communication**: 1-200 km depending on configuration and environment
- **Low Power Consumption**: Milliwatts of power, suitable for battery operation
- **Flexible Connectivity**: Serial/USB, TCP/IP, or Bluetooth Low Energy connections
- **Multi-Channel Support**: Multiple logical radios on single hardware device
- **Automatic Management**: Device detection, configuration, and reconnection
- **Protocol Abstraction**: KISS protocol handling transparent to applications
- **Carrier Sense**: Listen-before-talk collision avoidance
- **Signal Quality Monitoring**: RSSI and SNR reporting

### Design Philosophy

**Transparency**: The interface handles all LoRa-specific details (modulation parameters, KISS protocol, carrier sense) transparently, presenting a simple packet-based API to Reticulum's Transport layer.

**Flexibility**: Supports three connection types (serial, TCP, BLE) through a unified API, allowing deployment in diverse scenarios from direct USB connections to remote network-attached radios.

**Resilience**: Automatic reconnection, comprehensive error handling, and robust KISS frame parsing ensure reliable operation even with unstable connections or hardware issues.

**Configurability**: Extensive LoRa parameter configuration (frequency, bandwidth, spreading factor, coding rate, power) allows optimization for specific range, speed, and power requirements.

### Architecture

```
Application Layer
    ↓ uses Reticulum
┌──────────────────────────────────────┐
│  Reticulum Transport Layer           │  ← High-level packet routing
│  - Packet forwarding                 │
│  - Interface management              │
│  - Announce handling                 │
└──────────────────────────────────────┘
    ↓ processOutgoing / processIncoming
┌──────────────────────────────────────┐
│  RNode Interface Layer               │  ← LoRa interface abstraction
│  ┌────────────────────────────────┐  │
│  │ RNodeInterface (single)        │  │  OR
│  │ - Single radio channel         │  │
│  │ - Direct connection            │  │
│  └────────────────────────────────┘  │
│           OR                          │
│  ┌────────────────────────────────┐  │
│  │ RNodeMultiInterface (multi)    │  │
│  │ - Multiple logical channels    │  │
│  │ - Channel multiplexing         │  │
│  │   ┌────────────────────────┐   │  │
│  │   │ RNodeSubInterface 0    │   │  │
│  │   │ RNodeSubInterface 1    │   │  │
│  │   │ RNodeSubInterface N    │   │  │
│  │   └────────────────────────┘   │  │
│  └────────────────────────────────┘  │
└──────────────────────────────────────┘
    ↓ KISS protocol
┌──────────────────────────────────────┐
│  KISS Protocol Layer                 │  ← Frame encoding/decoding
│  - Frame delimiting (FEND)           │
│  - Escape sequences (FESC)           │
│  - Configuration commands            │
│  - Sub-interface multiplexing        │
└──────────────────────────────────────┘
    ↓ serial/network/BLE
┌──────────────────────────────────────┐
│  PhysicalConnection Layer            │  ← Connection abstraction
│  - SerialConnection (USB/UART)       │
│  - TCPConnection (Network)           │
│  - BLEConnection (Bluetooth LE)      │
└──────────────────────────────────────┘
    ↓ hardware
┌──────────────────────────────────────┐
│  RNode Hardware Device               │  ← LoRa transceiver
│  - SX127x/SX126x radio               │
│  - Firmware configuration            │
│  - CSMA/CA carrier sense             │
│  - LoRa modulation/demodulation      │
└──────────────────────────────────────┘
```

---

## Core Classes

### RNodeInterface

Single-channel LoRa interface for direct RNode device communication.

**Purpose**: Provides a complete LoRa radio interface with automatic device configuration, KISS protocol handling, and connection management.

**Key Features**:
- Supports serial, TCP, and BLE connections
- Automatic device detection and configuration
- KISS frame encoding/decoding
- Automatic reconnection on connection loss
- Signal quality monitoring (RSSI, SNR)
- Configurable LoRa parameters

**When to Use**:
- Single radio device per interface
- Direct USB/serial connection
- Remote radio via TCP gateway
- Wireless connection via Bluetooth LE
- Most common use case

### RNodeMultiInterface

Multi-channel interface managing multiple logical radios on single hardware device.

**Purpose**: Manages multiple independent LoRa channels on dual-radio or TDMA-capable RNode hardware, with frame multiplexing and sub-interface coordination.

**Key Features**:
- Multiple logical channels (up to 11)
- Shared physical connection
- KISS frame multiplexing/demultiplexing
- Independent configuration per channel
- Coordinated transmission scheduling

**When to Use**:
- Dual-radio RNode hardware
- Multi-frequency operation
- Different data rates for different traffic
- Frequency diversity for reliability
- Gateway operation with multiple uplinks

### RNodeSubInterface

Individual logical channel within a multi-interface configuration.

**Purpose**: Represents a single LoRa channel with independent configuration, routing all I/O through parent multi-interface.

**Key Features**:
- Independent LoRa parameters
- Unique channel index for multiplexing
- Routes data through parent connection
- Appears as separate interface to Transport

**When to Use**:
- Created automatically by RNodeMultiInterface
- Not directly instantiated by applications
- Represents logical channel in multi-radio setup

---

## KISS Protocol

### Overview

KISS (Keep It Simple, Stupid) is a protocol for communicating with packet radio TNCs and modems. RNode uses an extended KISS protocol for both configuration and data transfer.

**Protocol Structure**:
```
Frame Format:
┌──────┬─────────┬──────────────┬──────┐
│ FEND │ Command │ Data (escaped)│ FEND │
│ 0xC0 │ 1 byte  │ N bytes      │ 0xC0 │
└──────┴─────────┴──────────────┴──────┘
```

**Escape Sequences** (applied to data only):
```
Original Byte → Escaped Sequence
──────────────────────────────────
0xC0 (FEND)  → 0xDB 0xDC (FESC + TFEND)
0xDB (FESC)  → 0xDB 0xDD (FESC + TFESC)
```

This ensures frame delimiters never appear in payload data, maintaining proper frame boundaries.

### KISS Class

Static class providing KISS protocol constants and utilities.

#### Constants

**Frame Delimiters**:
- `KISS.FEND` (0xC0): Frame End - marks start and end of frames
- `KISS.FESC` (0xDB): Frame Escape - indicates next byte is escaped

**Escape Codes**:
- `KISS.TFEND` (0xDC): Transposed FEND - escaped representation of FEND
- `KISS.TFESC` (0xDD): Transposed FESC - escaped representation of FESC

**Command Bytes**:
- `KISS.CMD_DATA` (0x00): Data frame for transmission/reception
- `KISS.CMD_FREQUENCY` (0x01): Set operating frequency
- `KISS.CMD_BANDWIDTH` (0x02): Set channel bandwidth
- `KISS.CMD_TXPOWER` (0x03): Set transmit power
- `KISS.CMD_SF` (0x04): Set spreading factor
- `KISS.CMD_CR` (0x05): Set coding rate
- `KISS.CMD_RADIO_STATE` (0x09): Turn radio on/off
- `KISS.CMD_READY` (0x0F): Device ready signal
- `KISS.CMD_SEL_INT` (0x10): Select sub-interface (multi-interface mode)
- `KISS.CMD_UNKNOWN` (0xFE): Unknown command response

**Radio State Values**:
- `KISS.RADIO_STATE_OFF` (0x00): Radio disabled
- `KISS.RADIO_STATE_ON` (0x01): Radio enabled

#### Static Methods

##### escape(data: Buffer): Buffer

Escapes special KISS bytes in data for transmission.

**Parameters**:
- `data` (Buffer): Raw data to escape

**Returns**: Buffer with escaped data

**Escape Rules**:
- FESC (0xDB) → FESC + TFESC (0xDB 0xDD)
- FEND (0xC0) → FESC + TFEND (0xDB 0xDC)

**Example**:
```typescript
const raw = Buffer.from([0x01, 0xC0, 0x02, 0xDB, 0x03]);
const escaped = KISS.escape(raw);
// Result: [0x01, 0xDB, 0xDC, 0x02, 0xDB, 0xDD, 0x03]
```

### KISS Frame Format Examples

**Data Frame**:
```
Transmission: "Hello"
Raw:     [0x48, 0x65, 0x6C, 0x6C, 0x6F]
Escaped: [0x48, 0x65, 0x6C, 0x6C, 0x6F] (no special bytes)
Frame:   [0xC0, 0x00, 0x48, 0x65, 0x6C, 0x6C, 0x6F, 0xC0]
         └─FEND └─CMD_DATA         └─payload        └─FEND
```

**Configuration Command** (Set Frequency to 868 MHz):
```
Frequency: 868000000 = 0x33C3F480
Big-endian bytes: [0x33, 0xC3, 0xF4, 0x80]
Escaped: [0x33, 0xDB, 0xDC, 0xF4, 0x80]  (0xC3 escaped)
         └───────────────┴──────────┘
Frame: [0xC0, 0x01, 0x33, 0xDB, 0xDC, 0xF4, 0x80, 0xC0]
       └─FEND └─CMD_FREQ └─────escaped data──────┘ └─FEND
```

**Multi-Interface Frame** (Sub-interface 2):
```
Sub-interface index: 2
Command byte: CMD_DATA | index = 0x00 | 0x02 = 0x02
Frame: [0xC0, 0x10, 0x02, 0xC0,  0xC0, 0x02, ...data..., 0xC0]
       └─FEND └─CMD_SEL_INT └─idx └─FEND  └─FEND └─cmd └─data └─FEND
```

---

## RNodeInterface API

### Constructor

#### constructor(config: ValidatedConfig)

Creates an RNodeInterface instance with validated configuration.

**Parameters**:
- `config` (ValidatedConfig): Validated configuration object
  - `config.name` (string): Unique interface identifier
  - `config.port` (string): Connection string (see Connection Types below)
  - `config.frequency` (number): Operating frequency in Hz (default: 867000000)
  - `config.bandwidth` (number): Channel bandwidth in Hz (default: 125000)
  - `config.txpower` (number): Transmit power in dBm (default: 14)
  - `config.sf` (number): Spreading factor 7-12 (default: 7)
  - `config.cr` (number): Coding rate denominator 5-8 (default: 5)

**Connection Types**:
- **Serial/USB**: Plain path (e.g., `/dev/ttyUSB0`, `COM3`, `/dev/cu.usbserial-*`)
- **TCP/IP**: `tcp://hostname:port` (e.g., `tcp://192.168.1.100:4242`)
- **Bluetooth LE**: `ble://name` or `ble://address` (e.g., `ble://RNode-A1B2`, `ble://00:11:22:33:44:55`)

**Example**:
```typescript
const rnode = new RNodeInterface({
  name: 'rnode0',
  port: '/dev/ttyUSB0',
  frequency: 868_000_000,   // 868 MHz
  bandwidth: 125_000,       // 125 kHz
  txpower: 14,              // 14 dBm
  sf: 9,                    // SF9
  cr: 5                     // 4/5 coding rate
});
```

**Throws**:
- Error if configuration validation fails
- Error if frequency out of range (137 MHz - 3 GHz)
- Error if spreading factor invalid (must be 7-12)
- Error if coding rate invalid (must be 5-8)

**Notes**:
- Constructor is synchronous; connection opened during `initialize()`
- Carrier type (serial/TCP/BLE) detected automatically from port string
- Configuration parameters stored for device configuration after connection

### Initialization

#### protected async performInitialization(): Promise<void>

Performs asynchronous initialization: opens connection, configures device, waits for ready.

**Returns**: Promise<void> - Resolves when interface is online and ready

**Process**:
1. Call `openPort()` which:
   - Detects carrier type from port string
   - Opens appropriate PhysicalConnection (Serial/TCP/BLE)
   - Sets up event handlers (data, disconnect, error, connect)
2. Calls `initRadio()` which:
   - Detects device and validates firmware version
   - Sends KISS configuration commands:
     - Set frequency (4 bytes, big-endian)
     - Set bandwidth (4 bytes, big-endian)
     - Set TX power (1 byte)
     - Set spreading factor (1 byte)
     - Set coding rate (1 byte)
     - Enable radio (CMD_RADIO_STATE with 0x01)
   - Validates configuration
   - Starts frame timeout and heartbeat monitoring
   - Sets `online = true` and `interfaceReady = true`

**Example**:
```typescript
const rnode = new RNodeInterface({ name: 'rnode0', port: '/dev/ttyUSB0', ... });
// Base class calls performInitialization() via initialize()
try {
  await rnode.initialize();  // Base class method
  console.log('RNode initialized successfully');
} catch (error) {
  console.error('Initialization failed:', error);
}
```

**Throws**:
- Error if connection cannot be opened
- Error if device does not respond to detection sequence
- Error if firmware version incompatible (< 1.52)
- Error if device configuration fails
- Error if device not found or wrong port

**Notes**:
- Protected method called by base Interface class `initialize()`
- Must complete before interface can transmit/receive
- Implements abstract method from Interface base class
- Constructor is synchronous; all async work happens here

### Data Processing

#### processOutgoing(data: Buffer): void

Processes outgoing data for transmission via LoRa radio.

**Parameters**:
- `data` (Buffer): Packet data to transmit

**Process**:
1. Verify interface is online and connection available
2. Escape special KISS bytes in data
3. Build KISS frame: `FEND + CMD_DATA + escaped_data + FEND`
4. Write frame to PhysicalConnection
5. Update transmit byte counter (`txb`)

**Example**:
```typescript
const packet = Buffer.from('Hello LoRa!');
rnode.processOutgoing(packet);
```

**Notes**:
- Called by Transport layer for packet transmission
- Returns immediately; transmission is asynchronous
- Sets `online = false` on write errors
- Includes automatic KISS framing and escaping
- Does not wait for transmission completion

**Error Handling**:
- Logs error and sets offline on connection write failure
- No-op if interface is offline
- No-op if connection is unavailable

#### processIncoming(data: Buffer): void

Processes incoming data received from LoRa radio.

**Parameters**:
- `data` (Buffer): Received packet data (already decoded from KISS)

**Process**:
1. Update receive byte counter (`rxb`)
2. Forward packet to Transport layer via `transport.inbound(data, this)`

**Example**:
```typescript
// Called internally when KISS data frame received
// Not typically called by application code
rnode.processIncoming(receivedData);
```

**Notes**:
- Called internally by `processKISSFrame()` when CMD_DATA received
- Data is already KISS-decoded (no FEND/escape sequences)
- Forwarded to Transport layer automatically
- Interface reference (`this`) passed to Transport for routing

### Connection Management

#### async detach(): Promise<void>

Detaches interface and closes connection gracefully with proper hardware shutdown.

**Returns**: Promise<void> - Resolves when connection closed

**Process**:
1. Set `shouldReconnect = false` to disable auto-reconnect
2. Set `online = false`
3. Stop all monitoring timers (timeout, heartbeat, display, ID beacon)
4. Clear all timeout handles
5. **Disable radio transceiver**:
   - Send CMD_RADIO_STATE with 0x00 (OFF)
   - Wait up to 3 seconds for radio state confirmation
   - Validate radio state is 0x00 (offline)
   - Log error if radio fails to disable but continue
6. Send leave command to notify device of disconnect
7. Close PhysicalConnection with 10-second timeout
8. Clear connection reference

**Example**:
```typescript
// Shutdown interface when no longer needed
await rnode.detach();
console.log('RNode detached, radio transceiver disabled');
```

**Notes**:
- Should be called before removing interface or shutting down
- **Radio transceiver is properly disabled** before disconnect (new in current version)
- Prevents automatic reconnection attempts
- Closes underlying serial/TCP/BLE connection
- Safe to call multiple times
- Continues with cleanup even if radio disable fails or times out

#### private async reconnect(): Promise<void>

Attempts to reconnect after connection loss (internal method).

**Process**:
1. Check if reconnection already in progress
2. Wait 5 seconds between attempts
3. Attempt to reopen connection
4. If successful, reconfigure device
5. Repeat up to 100 times or until successful

**Notes**:
- Called automatically on disconnect event
- Only runs if `shouldReconnect = true`
- Uses exponential backoff (5 second delay)
- Logs reconnection attempts and results
- Not callable by application code

### KISS Protocol Methods

#### private parseKISSData(data: Buffer): void

Parses incoming serial data using KISS protocol state machine (internal method).

**Parameters**:
- `data` (Buffer): Raw data chunk from PhysicalConnection

**State Machine**:
1. **Wait for FEND**: Frame start delimiter
2. **Accumulate bytes**: Build frame buffer, handle escape sequences
3. **On FEND**: Process complete frame, reset buffer

**Escape Handling**:
- FESC followed by TFEND → Store FEND
- FESC followed by TFESC → Store FESC
- Invalid sequences logged and skipped

**Example Data Flow**:
```
Received: [0xC0, 0x00, 0x48, 0x65, 0xDB, 0xDC, 0x6F, 0xC0]
          └─FEND └─CMD └──'H'──'e'──FESC─TFEND─'o'─┘ └─FEND
Unescaped frame: [0x00, 0x48, 0x65, 0xC0, 0x6F]
Command: 0x00 (CMD_DATA)
Payload: [0x48, 0x65, 0xC0, 0x6F] = "HeÀo"
```

**Notes**:
- Maintains state across multiple data chunks
- Handles partial frames across buffer boundaries
- Robust against malformed data
- Internal method, not exposed in API

#### private processKISSFrame(frame: Buffer): void

Processes a complete KISS frame (internal method).

**Parameters**:
- `frame` (Buffer): Complete KISS frame (without FEND delimiters)

**Frame Structure**:
```
[command_byte, ...payload]
```

**Command Handling**:
- `CMD_DATA`: Forward payload to `processIncoming()`
- `CMD_READY`: Set `online = true`, log ready status
- `CMD_UNKNOWN`: Log warning about unknown command
- Other commands: Log response for debugging

**Example**:
```typescript
// Frame: [0x00, 0x48, 0x65, 0x6C, 0x6C, 0x6F]
// Command: 0x00 (CMD_DATA)
// Payload: [0x48, 0x65, 0x6C, 0x6C, 0x6F] = "Hello"
// Result: processIncoming(Buffer.from("Hello"))
```

**Notes**:
- Called by `parseKISSData()` when complete frame received
- Routes frame based on command byte
- Payload already unescaped by `parseKISSData()`
- Internal method, not exposed in API

#### private escapeKISS(data: Buffer): Buffer

Escapes special KISS bytes in data (internal method).

**Parameters**:
- `data` (Buffer): Raw data to escape

**Returns**: Buffer with escaped data

**Escape Rules**:
- FEND (0xC0) → FESC + TFEND (0xDB 0xDC)
- FESC (0xDB) → FESC + TFESC (0xDB 0xDD)

**Example**:
```typescript
const raw = Buffer.from([0x01, 0xC0, 0xDB, 0x02]);
const escaped = this.escapeKISS(raw);
// Result: [0x01, 0xDB, 0xDC, 0xDB, 0xDD, 0x02]
```

**Notes**:
- Used by `processOutgoing()` before framing
- Ensures frame delimiters never appear in data
- Internal method, use `KISS.escape()` for external access

#### private sendKISSCommand(command: number, data: Buffer): void

Sends a KISS command to the RNode device (internal method).

**Parameters**:
- `command` (number): KISS command byte
- `data` (Buffer): Command data (will be escaped)

**Frame Built**:
```
FEND + command + escaped_data + FEND
```

**Example**:
```typescript
// Set frequency to 868 MHz
const freqBytes = Buffer.alloc(4);
freqBytes.writeUInt32BE(868_000_000, 0);
this.sendKISSCommand(KISS.CMD_FREQUENCY, freqBytes);
// Sends: [0xC0, 0x01, 0x33, 0xDB, 0xDC, 0xF4, 0x80, 0xC0]
```

**Notes**:
- Used during device configuration  
- Automatically escapes data before framing
- Writes to PhysicalConnection
- No response waiting or validation
- Internal method used by `initRadio()`

### Device Configuration

#### private async initRadio(): Promise<void>

Initializes and configures RNode device with LoRa parameters (internal method).

**Configuration Sequence**:
1. **detectDevice()**: Send detect sequence, wait for response
2. **checkFirmwareVersion()**: Validate firmware >= 1.52
3. **setRadioParameters()**: Configure radio:
   - Send frequency (4 bytes, big-endian, Hz)
   - Send bandwidth (4 bytes, big-endian, Hz)
   - Send TX power (1 byte, dBm)
   - Send spreading factor (1 byte, 7-12)
   - Send coding rate (1 byte, 5-8)
4. **enableRadio()**: Turn on radio (CMD_RADIO_STATE with 0x01)
5. **validateConfiguration()**: Check device accepted parameters
6. **updateBitrate()**: Calculate effective bitrate
7. **startFrameTimeoutMonitoring()**: Begin frame timeout checks
8. **startHeartbeatMonitoring()**: Begin heartbeat monitoring
9. Set `online = true` and `interfaceReady = true`

**Timing**:
- 10ms delay between commands
- Allows device to process each configuration

**Example Configuration**:
```
Frequency: 868000000 Hz (868 MHz)
  → CMD: 0x01, Data: [0x33, 0xC3, 0xF4, 0x80]
Bandwidth: 125000 Hz (125 kHz)
  → CMD: 0x02, Data: [0x00, 0x01, 0xE8, 0x48]
TX Power: 14 dBm
  → CMD: 0x03, Data: [0x0E]
Spreading Factor: 9
  → CMD: 0x04, Data: [0x09]
Coding Rate: 5 (4/5)
  → CMD: 0x05, Data: [0x05]
Radio State: ON
  → CMD: 0x06, Data: [0x01]
```

**Notes**:
- Called automatically by `performInitialization()` after connection opened
- Multi-byte values sent in big-endian byte order
- Sets `online = false` on error
- Throws error on failure (firmware incompatible, device not responding, etc.)
- Internal method called by `openPort()` sequence

#### private detectCarrierType(): void

Detects connection type from port string (internal method).

**Port String Formats**:
- `tcp://hostname:port` → TCP connection
- `ble://name` or `ble://address` → BLE connection
- Everything else → Serial connection

**Detection Logic**:
```typescript
if (port.startsWith('tcp://')) {
  carrierType = 'tcp';
  parsedPort = port.substring(6);  // Remove 'tcp://'
} else if (port.startsWith('ble://')) {
  carrierType = 'ble';
  parsedPort = port.substring(6);  // Remove 'ble://'
} else {
  carrierType = 'serial';
  parsedPort = port;  // Use as-is
}
```

**Example**:
```typescript
// Port: 'tcp://192.168.1.100:4242'
// Result: carrierType = 'tcp', parsedPort = '192.168.1.100:4242'

// Port: '/dev/ttyUSB0'
// Result: carrierType = 'serial', parsedPort = '/dev/ttyUSB0'
```

**Notes**:
- Called in constructor
- Case-insensitive prefix matching
- Sets `carrierType` and `parsedPort` properties
- Used by `openPort()` to create appropriate connection

### Connection Opening

#### private async openPort(): Promise<void>

Opens physical connection based on detected carrier type (internal method).

**Process**:
1. Switch on `carrierType`
2. Call appropriate connection method:
   - `openSerialConnection()` for serial
   - `openTCPConnection()` for TCP
   - `openBLEConnection()` for BLE
3. On success: setup handlers, configure device
4. On error: set offline, throw

**Example**:
```typescript
// Automatically called during initialize()
await this.openPort();
```

**Notes**:
- Called by `performInitialization()`
- Delegates to type-specific open methods
- Sets `online = false` on error
- Internal method, not directly callable

#### private async openSerialConnection(): Promise<void>

Opens serial port connection (internal method).

**Configuration**:
- Baud rate: 115200 (RNode standard)
- Data bits: 8
- Parity: None
- Stop bits: 1

**Process**:
1. Create SerialConnection with config
2. Setup event handlers
3. Open connection
4. Wait 100ms for port to stabilize
5. Configure device

**Example**:
```typescript
// Port: '/dev/ttyUSB0'
// Creates: SerialConnection with 115200 8N1
```

**Throws**:
- Error if port cannot be opened
- Error if port doesn't exist
- Error if insufficient permissions

**Notes**:
- Most common connection type
- Requires serial port permissions on Linux
- 100ms stabilization delay before configuration

#### private async openTCPConnection(): Promise<void>

Opens TCP network connection (internal method).

**Configuration**:
- Default port: 4242 (RNode TCP standard)
- Timeout: 5000ms
- Keep-alive: Enabled

**Process**:
1. Parse hostname and port from `parsedPort`
2. Create TCPConnection with config
3. Setup event handlers
4. Open connection
5. Wait 200ms for connection to stabilize
6. Configure device

**Example**:
```typescript
// Port: 'tcp://gateway.example.com:4242'
// Creates: TCPConnection to gateway.example.com:4242
```

**Throws**:
- Error if connection cannot be established
- Error if hostname doesn't resolve
- Error if firewall blocks connection

**Notes**:
- Longer stabilization delay (200ms) for network
- Allows remote radio access
- Keep-alive prevents idle disconnection

#### private async openBLEConnection(): Promise<void>

Opens Bluetooth Low Energy connection (internal method).

**Configuration**:
- Service: Nordic UART Service (default in BLEConnection)
- Timeout: 5000ms

**Process**:
1. Determine if parsedPort is device name or MAC address
2. Create BLEConnection with config
3. Setup event handlers
4. Open connection
5. Wait 200ms for BLE to stabilize
6. Configure device

**Example**:
```typescript
// Port: 'ble://RNode-A1B2' (device name)
// Creates: BLEConnection to device named "RNode-A1B2"

// Port: 'ble://00:11:22:33:44:55' (MAC address)
// Creates: BLEConnection to device at address
```

**Throws**:
- Error if Bluetooth not available
- Error if device not found or out of range
- Error if Noble/Noble-mac not installed

**Notes**:
- Requires noble or noble-mac package
- Longer stabilization delay for BLE (200ms)
- Eliminates cables but adds latency

#### private setupConnectionHandlers(): void

Sets up event handlers for PhysicalConnection (internal method).

**Registered Handlers**:
- `data`: Parse incoming KISS data
- `disconnect`: Trigger reconnection if enabled
- `error`: Log error and set offline
- `connect`: Log successful connection

**Example**:
```typescript
connection.on('data', (data: Buffer) => {
  this.parseKISSData(data);
});

connection.on('disconnect', () => {
  this.online = false;
  if (this.shouldReconnect) {
    this.reconnect();
  }
});
```

**Notes**:
- Removes existing handlers before registering new ones
- Prevents duplicate handlers on reconnection
- Reconnection only if `shouldReconnect = true`
- Internal method called during connection opening

### Properties

#### port: string

Connection string for RNode device.

**Format**:
- Serial: `/dev/ttyUSB0`, `COM3`, `/dev/cu.usbserial-*`
- TCP: `tcp://hostname:port`
- BLE: `ble://name` or `ble://address`

**Example**:
```typescript
console.log(`Connected to ${rnode.port}`);
// Output: "Connected to /dev/ttyUSB0"
```

#### frequency: number

LoRa operating frequency in Hz.

**Range**: 137,000,000 to 3,000,000,000 Hz (137 MHz to 3 GHz)

**Common Values**:
- 433 MHz: 433_000_000
- 868 MHz: 868_000_000 (EU ISM band)
- 915 MHz: 915_000_000 (US ISM band)
- 2.4 GHz: 2_400_000_000

**Example**:
```typescript
rnode.frequency = 868_000_000;  // Set to 868 MHz
```

**Notes**:
- Must match hardware capabilities
- Must match all nodes in network
- Set during construction, configured during initialization

#### bandwidth: number

LoRa channel bandwidth in Hz.

**Valid Values**:
- 125,000 Hz (125 kHz) - Longest range, slowest speed
- 250,000 Hz (250 kHz) - Medium range and speed
- 500,000 Hz (500 kHz) - Shortest range, fastest speed

**Example**:
```typescript
rnode.bandwidth = 125_000;  // 125 kHz for maximum range
```

**Notes**:
- Affects data rate and range
- Must match all nodes in network
- Lower bandwidth = longer range, slower speed

#### txpower: number

Transmit power in dBm.

**Range**: 1 to 30 dBm (hardware and regulatory dependent)

**Typical Values**:
- 10 dBm: ~10mW, low power
- 14 dBm: ~25mW, standard (default)
- 17 dBm: ~50mW, high power
- 20 dBm: ~100mW, maximum for many devices

**Power Conversion**:
- 0 dBm = 1 mW
- 10 dBm = 10 mW
- 14 dBm ≈ 25 mW
- 17 dBm ≈ 50 mW
- 20 dBm = 100 mW
- 30 dBm = 1 W

**Example**:
```typescript
rnode.txpower = 17;  // 50mW for extended range
```

**Notes**:
- Higher power = longer range, more battery drain
- Regulatory limits vary by region (typically 25-100mW EIRP)
- Hardware limits vary (check device specifications)

#### sf: number

LoRa spreading factor.

**Range**: 7 to 12

**Characteristics**:
- SF7: Fastest (5.5 kbps @ 125kHz), shortest range
- SF8: 3.1 kbps @ 125kHz
- SF9: 1.8 kbps @ 125kHz
- SF10: 980 bps @ 125kHz
- SF11: 440 bps @ 125kHz
- SF12: Slowest (293 bps @ 125kHz), longest range

**Trade-offs**:
- Higher SF: Longer range, more robust, slower speed, longer time-on-air
- Lower SF: Shorter range, less robust, faster speed, shorter time-on-air

**Example**:
```typescript
rnode.sf = 9;  // Balanced range and speed
```

**Notes**:
- Each SF unit doubles time-on-air
- Must match all nodes in network (different SFs don't communicate)
- SF12 can achieve 100+ km range with good conditions

#### cr: number

LoRa coding rate denominator.

**Range**: 5 to 8 (representing 4/5 to 4/8)

**Coding Rates**:
- 5: 4/5 = 1.25x overhead, least error correction
- 6: 4/6 = 1.5x overhead, light error correction
- 7: 4/7 = 1.75x overhead, medium error correction
- 8: 4/8 = 2.0x overhead, most error correction

**Example**:
```typescript
rnode.cr = 6;  // 4/6 coding rate for moderate error correction
```

**Notes**:
- Higher CR: More error correction, slower speed
- Lower CR: Less error correction, faster speed
- Use higher CR in noisy/interference environments

#### connection?: PhysicalConnection

Active physical connection instance (Serial/TCP/BLE).

**Type**: SerialConnection | TCPConnection | BLEConnection | undefined

**Example**:
```typescript
if (rnode.connection?.isConnected()) {
  console.log('Connection active');
}
```

**Notes**:
- Undefined until `initialize()` called
- Type determined by carrier detection
- Provides low-level connection access

#### online: boolean

Current operational status of interface.

**Values**:
- `true`: Interface configured and ready for transmission
- `false`: Interface offline (not initialized, connection lost, or error)

**Example**:
```typescript
if (rnode.online) {
  rnode.processOutgoing(data);
} else {
  console.warn('Interface offline, cannot transmit');
}
```

**Notes**:
- Set `true` when CMD_READY received from device
- Set `false` on connection errors or during initialization
- Checked before transmission attempts

#### hwMtu: number

Hardware maximum transmission unit in bytes.

**Value**: 508 bytes (RNodeInterface.HW_MTU)

**Example**:
```typescript
console.log(`Maximum packet size: ${rnode.hwMtu} bytes`);
// Output: "Maximum packet size: 508 bytes"
```

**Notes**:
- Includes overhead and framing
- Packets larger than MTU should be fragmented
- Set by RNodeInterface.HW_MTU constant

#### bitrate: number

Estimated bitrate in bits per second.

**Default**: 4800 bps (RNodeInterface.BITRATE_GUESS)

**Actual Bitrate** (depends on SF and BW):
- SF7 @ 125kHz: ~5500 bps
- SF9 @ 125kHz: ~1800 bps
- SF12 @ 125kHz: ~293 bps

**Example**:
```typescript
console.log(`Estimated bitrate: ${rnode.bitrate} bps`);
// Output: "Estimated bitrate: 4800 bps"
```

**Notes**:
- Rough estimate, actual depends on configuration
- Used for throughput calculations
- Set by RNodeInterface.BITRATE_GUESS constant

### Static Constants

#### RNodeInterface.HW_MTU: number = 508

Maximum transmission unit for LoRa packets in bytes.

#### RNodeInterface.MAX_CHUNK: number = 32768

Maximum data chunk size for transmission in bytes (32KB).

#### RNodeInterface.DEFAULT_IFAC_SIZE: number = 8

Default interface datagram size in bytes.

#### RNodeInterface.FREQ_MIN: number = 137_000_000

Minimum supported LoRa frequency (137 MHz, lower UHF band).

#### RNodeInterface.FREQ_MAX: number = 3_000_000_000

Maximum supported LoRa frequency (3 GHz, upper microwave band).

#### RNodeInterface.BITRATE_GUESS: number = 4800

Estimated bitrate at default settings (4.8 kbps).

#### RNodeInterface.REQUIRED_FW_VER_MAJ: number = 1

Required RNode firmware major version (1.x.x).

#### RNodeInterface.REQUIRED_FW_VER_MIN: number = 52

Required minimum firmware minor version (x.52 or higher).

#### RNodeInterface.RSSI_OFFSET: number = 157

RSSI offset value for dBm calculation (hardware-specific calibration).

#### RNodeInterface.Q_SNR_MIN_BASE: number = -9

Minimum base SNR for link quality calculation (-9 dB).

#### RNodeInterface.Q_SNR_MAX: number = 6

Maximum SNR for link quality calculation (6 dB).

#### RNodeInterface.Q_SNR_STEP: number = 2

SNR step size for quality discretization (2 dB steps).

### Methods

#### toString(): string

Returns string representation of interface for logging.

**Returns**: String in format `"RNodeInterface[name:port]"`

**Example**:
```typescript
console.log(rnode.toString());
// Output: "RNodeInterface[rnode0:/dev/ttyUSB0]"
```

---

## RNodeMultiInterface API

### Constructor

#### constructor(config: ValidatedConfig)

Creates multi-interface with multiple sub-interfaces.

**Parameters**:
- `config` (ValidatedConfig): Configuration object
  - `config.name` (string): Unique multi-interface identifier
  - `config.port` (string): Shared connection string
  - `config.subinterfaces` (array): Array of sub-interface configurations
    - `name` (string): Sub-interface name
    - `frequency` (number): Frequency in Hz
    - `bandwidth` (number): Bandwidth in Hz
    - `txpower` (number): TX power in dBm
    - `sf` (number): Spreading factor 7-12
    - `cr` (number): Coding rate 5-8

**Example**:
```typescript
const multiRnode = new RNodeMultiInterface({
  name: 'multi_rnode',
  port: '/dev/ttyUSB0',
  subinterfaces: [
    {
      name: 'fast_868',
      frequency: 868_000_000,
      bandwidth: 250_000,
      txpower: 14,
      sf: 7,
      cr: 5
    },
    {
      name: 'long_433',
      frequency: 433_000_000,
      bandwidth: 125_000,
      txpower: 17,
      sf: 12,
      cr: 5
    }
  ]
});
```

**Throws**:
- Error if sub-interface count exceeds MAX_SUBINTERFACES (11)
- Error if sub-interface configuration invalid

**Notes**:
- Creates RNodeSubInterface instances for each sub-config
- Sub-interfaces numbered 0 to N-1
- Shared connection opened during initialization

### Data Processing

#### processIncoming(data: Buffer): void

Demultiplexes incoming KISS frame and routes to correct sub-interface.

**Parameters**:
- `data` (Buffer): Complete KISS frame from device

**Frame Format**:
```
[FEND, CMD_DATA|index, ...payload, FEND]
```

**Process**:
1. Validate frame has FEND header
2. Extract command byte (second byte)
3. Extract sub-interface index from lower 4 bits
4. Validate index is within range
5. Extract payload (between command byte and final FEND)
6. Route to `subinterfaces[index].processIncoming(payload)`

**Example**:
```typescript
// Received frame for sub-interface 2:
// [0xC0, 0x02, 0x48, 0x65, 0x6C, 0x6C, 0x6F, 0xC0]
// Command: 0x02 (CMD_DATA | 2)
// Payload: "Hello"
// Routes to: subinterfaces[2].processIncoming(Buffer.from("Hello"))
```

**Notes**:
- Automatically updates `rxb` counter
- Logs warnings for invalid frames or indices
- Called internally by KISS parser
- Not typically called by application code

#### processOutgoing(data: Buffer, sourceSubInterface?: RNodeSubInterface): void

Multiplexes outgoing data from sub-interface with index encoding.

**Parameters**:
- `data` (Buffer): Packet data to transmit
- `sourceSubInterface` (RNodeSubInterface): Source sub-interface

**Process**:
1. Verify source sub-interface provided and belongs to this parent
2. Check interface is online
3. Build command byte: `CMD_DATA | (source.index & 0x0F)`
4. Escape payload data
5. Build frame: `FEND + CMD_SEL_INT + index + FEND + FEND + command + escaped_data + FEND`
6. Write to shared connection
7. Update `txb` counter

**Example**:
```typescript
// Sub-interface 1 transmits "Hello"
// Command byte: 0x00 | 0x01 = 0x01
// Frame: [0xC0, 0x10, 0x01, 0xC0,  0xC0, 0x01, 0x48, 0x65, 0x6C, 0x6C, 0x6F, 0xC0]
//        └─FEND └─SEL_INT └─idx└─FEND  └─FEND └─cmd └───────"Hello"────────┘ └─FEND
```

**Notes**:
- Called by RNodeSubInterface.processOutgoing()
- Requires source sub-interface reference for routing
- Uses CMD_SEL_INT to select interface before sending
- Sets `online = false` on write errors

### Sub-Interface Management

#### clientCount(): number

Returns count of active sub-interfaces.

**Returns**: Number of sub-interfaces (0 to MAX_SUBINTERFACES)

**Example**:
```typescript
console.log(`Active channels: ${multiRnode.clientCount()}`);
// Output: "Active channels: 3"
```

**Notes**:
- Returns `clientsConnected` property value
- All sub-interfaces count (not filtered by online status)

### Properties

#### port: string

Shared physical connection string for all sub-interfaces.

**Example**:
```typescript
console.log(`Multi-interface port: ${multiRnode.port}`);
// Output: "Multi-interface port: /dev/ttyUSB0"
```

#### subinterfaces: RNodeSubInterface[]

Array of managed sub-interface instances.

**Example**:
```typescript
for (const sub of multiRnode.subinterfaces) {
  console.log(`${sub.name}: ${sub.frequency} Hz, SF${sub.sf}`);
}
// Output:
// "fast_868: 868000000 Hz, SF7"
// "long_433: 433000000 Hz, SF12"
```

#### clientsConnected: number

Count of active sub-interfaces.

**Example**:
```typescript
console.log(`Sub-interfaces: ${multiRnode.clientsConnected}`);
// Output: "Sub-interfaces: 3"
```

#### connection?: PhysicalConnection

Shared physical connection for all sub-interfaces.

**Example**:
```typescript
if (multiRnode.connection?.isConnected()) {
  console.log('Multi-interface connection active');
}
```

### Static Constants

#### RNodeMultiInterface.MAX_SUBINTERFACES: number = 11

Maximum number of sub-interfaces per device (hardware/firmware limit).

#### RNodeMultiInterface.HW_MTU: number = 508

Hardware MTU per sub-interface (508 bytes).

#### RNodeMultiInterface.MAX_CHUNK: number = 32768

Maximum data chunk size (32KB).

#### RNodeMultiInterface.DEFAULT_IFAC_SIZE: number = 8

Default interface datagram size.

### Methods

#### toString(): string

Returns string representation for logging.

**Returns**: String in format `"RNodeMultiInterface[name:port]"`

**Example**:
```typescript
console.log(multiRnode.toString());
// Output: "RNodeMultiInterface[multi_rnode:/dev/ttyUSB0]"
```

---

## RNodeSubInterface API

### Constructor

#### constructor(parent, name, index, frequency, bandwidth, txpower, sf, cr)

Creates a sub-interface representing one logical channel.

**Parameters**:
- `parent` (RNodeMultiInterface): Parent multi-interface managing this sub
- `name` (string): Unique sub-interface identifier
- `index` (number): Sub-interface index (0-11) for multiplexing
- `frequency` (number): Operating frequency in Hz
- `bandwidth` (number): Channel bandwidth in Hz
- `txpower` (number): Transmit power in dBm
- `sf` (number): Spreading factor 7-12
- `cr` (number): Coding rate denominator 5-8

**Example**:
```typescript
// Typically created by RNodeMultiInterface, not directly
const sub = new RNodeSubInterface(
  parentInterface,
  'rnode_868_sf7',
  0,               // Index 0
  868_000_000,     // 868 MHz
  125_000,         // 125 kHz
  14,              // 14 dBm
  7,               // SF7
  5                // 4/5 CR
);
```

**Notes**:
- Created automatically by RNodeMultiInterface
- Index must be unique within parent (0-11)
- Independent LoRa parameters per sub-interface
- Shares parent's physical connection

### Data Processing

#### processIncoming(data: Buffer): void

Processes incoming data for this sub-interface's channel.

**Parameters**:
- `data` (Buffer): Received packet data (already demultiplexed)

**Process**:
1. Update receive byte counter (`rxb`)
2. Forward to Transport: `parent.transport.inbound(data, this)`

**Example**:
```typescript
// Called internally by parent after demultiplexing
// Not typically called by application code
sub.processIncoming(receivedData);
```

**Notes**:
- Data already KISS-decoded and routed by parent
- Uses parent's Transport reference
- Sub-interface passed as source to Transport

#### processOutgoing(data: Buffer): void

Processes outgoing data for transmission on this channel.

**Parameters**:
- `data` (Buffer): Packet data to transmit

**Process**:
1. Delegate to parent: `parent.processOutgoing(data, this)`
2. Update transmit byte counter (`txb`)

**Example**:
```typescript
// Called by Transport for this sub-interface
sub.processOutgoing(Buffer.from('Hello from sub 0'));
```

**Notes**:
- Parent handles multiplexing with sub-interface index
- Returns immediately; transmission is asynchronous
- Updates statistics locally

### Properties

#### parent: RNodeMultiInterface

Reference to managing parent multi-interface.

**Example**:
```typescript
console.log(`Parent: ${sub.parent.name}`);
// Output: "Parent: multi_rnode"
```

#### index: number

Sub-interface index for frame multiplexing (0-11).

**Example**:
```typescript
console.log(`Sub-interface index: ${sub.index}`);
// Output: "Sub-interface index: 2"
```

**Notes**:
- Encoded in KISS command byte
- Must be unique within parent
- Used for routing by parent

#### frequency: number

Channel-specific operating frequency in Hz.

**Example**:
```typescript
console.log(`Operating on ${sub.frequency / 1_000_000} MHz`);
// Output: "Operating on 868 MHz"
```

#### bandwidth: number

Channel-specific bandwidth in Hz.

**Example**:
```typescript
console.log(`Bandwidth: ${sub.bandwidth / 1000} kHz`);
// Output: "Bandwidth: 125 kHz"
```

#### txpower: number

Channel-specific transmit power in dBm.

**Example**:
```typescript
console.log(`TX power: ${sub.txpower} dBm`);
// Output: "TX power: 14 dBm"
```

#### sf: number

Channel-specific spreading factor (7-12).

**Example**:
```typescript
console.log(`Spreading Factor: SF${sub.sf}`);
// Output: "Spreading Factor: SF9"
```

#### cr: number

Channel-specific coding rate denominator (5-8).

**Example**:
```typescript
console.log(`Coding Rate: 4/${sub.cr}`);
// Output: "Coding Rate: 4/5"
```

### Methods

#### toString(): string

Returns string representation for logging.

**Returns**: String in format `"RNodeSub[name:index]"`

**Example**:
```typescript
console.log(sub.toString());
// Output: "RNodeSub[rnode_868_sf7:0]"
```

---

## PhysicalConnection API

The RNode Interface uses PhysicalConnection abstractions for serial, TCP, and BLE connectivity. These are provided by the interface system and not typically accessed directly.

### SerialConnection

USB/UART serial port connection.

**Configuration**:
```typescript
interface SerialConfig {
  path: string;          // Port path (e.g., '/dev/ttyUSB0')
  baudRate: number;      // Baud rate (115200 for RNode)
  dataBits: 8;           // Data bits
  parity: 'none';        // Parity
  stopBits: 1;           // Stop bits
}
```

**Standard RNode Config**:
- Baud rate: 115200
- Data bits: 8
- Parity: None
- Stop bits: 1

### TCPConnection

TCP/IP network connection.

**Configuration**:
```typescript
interface TCPConfig {
  host: string;          // Hostname or IP address
  port: number;          // Port number (4242 for RNode)
  timeout: number;       // Connection timeout (ms)
  keepAlive: boolean;    // Enable TCP keep-alive
}
```

**Standard RNode Config**:
- Port: 4242 (RNode TCP standard)
- Timeout: 5000ms
- Keep-alive: Enabled

### BLEConnection

Bluetooth Low Energy connection.

**Configuration**:
```typescript
interface BLEConfig {
  name?: string;         // Device name (e.g., 'RNode-A1B2')
  address?: string;      // MAC address (e.g., '00:11:22:33:44:55')
  timeout: number;       // Connection timeout (ms)
}
```

**Standard RNode Config**:
- Service: Nordic UART Service (NUS)
- Timeout: 5000ms

### Common Methods

All PhysicalConnection types provide:

#### open(): Promise<void>

Opens the connection.

#### close(): Promise<void>

Closes the connection.

#### write(data: Buffer): Promise<void>

Writes data to the connection.

#### isConnected(): boolean

Returns connection status.

### Common Events

All PhysicalConnection types emit:

#### 'data' (data: Buffer)

Fired when data received.

#### 'disconnect' ()

Fired when connection lost.

#### 'error' (error: Error)

Fired on connection errors.

#### 'connect' ()

Fired when connection established.

---

## Constants and Enumerations

### KISS Protocol Constants

See [KISS Protocol](#kiss-protocol) section for complete list.

**Most Commonly Used**:
- `KISS.FEND` (0xC0): Frame delimiter
- `KISS.CMD_DATA` (0x00): Data frame
- `KISS.CMD_READY` (0x0F): Device ready signal

### LoRa Parameter Ranges

**Frequency**:
- Minimum: 137,000,000 Hz (137 MHz)
- Maximum: 3,000,000,000 Hz (3 GHz)
- Common: 433/868/915 MHz (ISM bands)

**Bandwidth**:
- 125,000 Hz (125 kHz)
- 250,000 Hz (250 kHz)
- 500,000 Hz (500 kHz)

**Spreading Factor**:
- Minimum: 7 (fastest)
- Maximum: 12 (longest range)

**Coding Rate**:
- Minimum: 5 (4/5, least redundancy)
- Maximum: 8 (4/8, most redundancy)

**TX Power**:
- Minimum: 1 dBm (~1.3 mW)
- Typical: 14 dBm (~25 mW)
- Maximum: 20-30 dBm (hardware dependent)

---

## Usage Examples

### Example 1: Basic Single-Channel RNode

```typescript
import { RNodeInterface } from './interfaces/RNodeInterface';
import { Reticulum } from './Reticulum';

async function basicRNode() {
  // Initialize Reticulum
  const reticulum = await Reticulum.createInstance();
  
  // Create RNode interface with balanced settings
  const rnode = new RNodeInterface({
    name: 'rnode0',
    port: '/dev/ttyUSB0',
    frequency: 868_000_000,   // EU ISM band
    bandwidth: 125_000,       // Good range
    txpower: 14,              // Standard power
    sf: 9,                    // Balanced speed/range
    cr: 5                     // Minimal overhead
  });
  
  // Initialize interface
  console.log('Initializing RNode...');
  await rnode.initialize();
  console.log('RNode online:', rnode.online);
  
  // Interface now handles packets automatically via Transport
  // Monitor connection status
  rnode.connection?.on('disconnect', () => {
    console.warn('RNode disconnected');
  });
  
  rnode.connection?.on('error', (err) => {
    console.error('RNode error:', err);
  });
  
  // Keep running...
  await new Promise(() => {});
}

basicRNode().catch(console.error);
```

### Example 2: Long-Range Configuration

```typescript
import { RNodeInterface } from './interfaces/RNodeInterface';

async function longRangeRNode() {
  const rnode = new RNodeInterface({
    name: 'long_range',
    port: '/dev/ttyUSB0',
    frequency: 433_000_000,   // Lower frequency for better penetration
    bandwidth: 125_000,       // Narrowest bandwidth for maximum range
    txpower: 17,              // High power (50mW)
    sf: 11,                   // Very high SF for extended range
    cr: 7                     // High error correction for reliability
  });
  
  await rnode.initialize();
  
  console.log('Long-range RNode configuration:');
  console.log(`- Frequency: ${rnode.frequency / 1_000_000} MHz`);
  console.log(`- Bandwidth: ${rnode.bandwidth / 1000} kHz`);
  console.log(`- TX Power: ${rnode.txpower} dBm`);
  console.log(`- Spreading Factor: SF${rnode.sf}`);
  console.log(`- Coding Rate: 4/${rnode.cr}`);
  console.log(`- Estimated range: 30-50 km (conditions dependent)`);
  console.log(`- Estimated bitrate: ~440 bps`);
}
```

### Example 3: Fast Local Network

```typescript
import { RNodeInterface } from './interfaces/RNodeInterface';

async function fastLocalRNode() {
  const rnode = new RNodeInterface({
    name: 'fast_local',
    port: '/dev/ttyUSB0',
    frequency: 868_000_000,   // EU ISM band
    bandwidth: 500_000,       // Widest bandwidth for speed
    txpower: 10,              // Low power sufficient for local
    sf: 7,                    // Lowest SF for maximum speed
    cr: 5                     // Minimal overhead for speed
  });
  
  await rnode.initialize();
  
  console.log('Fast local RNode configuration:');
  console.log(`- Frequency: ${rnode.frequency / 1_000_000} MHz`);
  console.log(`- Bandwidth: ${rnode.bandwidth / 1000} kHz`);
  console.log(`- TX Power: ${rnode.txpower} dBm`);
  console.log(`- Spreading Factor: SF${rnode.sf}`);
  console.log(`- Coding Rate: 4/${rnode.cr}`);
  console.log(`- Estimated range: 1-3 km`);
  console.log(`- Estimated bitrate: ~21.9 kbps`);
}
```

### Example 4: Multi-Interface Configuration

```typescript
import { RNodeMultiInterface } from './interfaces/RNodeInterface';

async function multiInterfaceRNode() {
  const multiRnode = new RNodeMultiInterface({
    name: 'multi_gateway',
    port: '/dev/ttyUSB0',
    subinterfaces: [
      {
        name: 'fast_channel',
        frequency: 868_100_000,
        bandwidth: 250_000,
        txpower: 14,
        sf: 7,
        cr: 5
      },
      {
        name: 'medium_channel',
        frequency: 868_300_000,
        bandwidth: 125_000,
        txpower: 14,
        sf: 9,
        cr: 5
      },
      {
        name: 'long_channel',
        frequency: 868_500_000,
        bandwidth: 125_000,
        txpower: 17,
        sf: 12,
        cr: 7
      }
    ]
  });
  
  await multiRnode.initialize();
  
  console.log(`Multi-interface active with ${multiRnode.clientCount()} channels:`);
  for (const sub of multiRnode.subinterfaces) {
    console.log(`- ${sub.name}: ${sub.frequency / 1_000_000} MHz, SF${sub.sf}`);
  }
}
```

### Example 5: TCP Gateway Connection

```typescript
import { RNodeInterface } from './interfaces/RNodeInterface';

async function tcpGatewayRNode() {
  const rnode = new RNodeInterface({
    name: 'tcp_gateway',
    port: 'tcp://gateway.example.com:4242',  // TCP connection
    frequency: 868_000_000,
    bandwidth: 125_000,
    txpower: 14,
    sf: 9,
    cr: 5
  });
  
  await rnode.initialize();
  
  console.log('Connected to remote RNode gateway');
  console.log(`Gateway: ${rnode.port}`);
  console.log('Packets will be transmitted via network connection');
}
```

### Example 6: Bluetooth LE Connection

```typescript
import { RNodeInterface } from './interfaces/RNodeInterface';

async function bleRNode() {
  // Connect by device name
  const rnodeName = new RNodeInterface({
    name: 'ble_by_name',
    port: 'ble://RNode-A1B2',  // Device name
    frequency: 868_000_000,
    bandwidth: 125_000,
    txpower: 14,
    sf: 9,
    cr: 5
  });
  
  await rnodeName.initialize();
  console.log('Connected to RNode via BLE (by name)');
  
  // Or connect by MAC address
  const rnodeAddr = new RNodeInterface({
    name: 'ble_by_addr',
    port: 'ble://00:11:22:33:44:55',  // MAC address
    frequency: 868_000_000,
    bandwidth: 125_000,
    txpower: 14,
    sf: 9,
    cr: 5
  });
  
  await rnodeAddr.initialize();
  console.log('Connected to RNode via BLE (by address)');
}
```

### Example 7: Comprehensive Error Handling

```typescript
import { RNodeInterface } from './interfaces/RNodeInterface';
import { Reticulum } from './Reticulum';

async function robustRNode() {
  let rnode: RNodeInterface | null = null;
  
  try {
    // Initialize Reticulum
    const reticulum = await Reticulum.createInstance();
    
    // Create interface with validation
    rnode = new RNodeInterface({
      name: 'robust_rnode',
      port: '/dev/ttyUSB0',
      frequency: 868_000_000,
      bandwidth: 125_000,
      txpower: 14,
      sf: 9,
      cr: 5
    });
    
    // Attempt initialization with timeout
    const initTimeout = setTimeout(() => {
      throw new Error('Initialization timeout after 10 seconds');
    }, 10000);
    
    await rnode.initialize();
    clearTimeout(initTimeout);
    
    console.log('RNode initialized successfully');
    
    // Setup comprehensive event handlers
    if (rnode.connection) {
      rnode.connection.on('disconnect', async () => {
        console.warn('RNode disconnected, automatic reconnection will be attempted');
      });
      
      rnode.connection.on('error', (err) => {
        console.error('RNode connection error:', err.message);
        
        // Check specific error types
        if (err.message.includes('ENOENT')) {
          console.error('Serial port not found - check device path');
        } else if (err.message.includes('EACCES')) {
          console.error('Permission denied - add user to dialout group');
        } else if (err.message.includes('EBUSY')) {
          console.error('Port already in use - close other applications');
        }
      });
      
      rnode.connection.on('connect', () => {
        console.log('RNode connected');
      });
    }
    
    // Monitor online status
    const statusInterval = setInterval(() => {
      console.log(`RNode status: ${rnode?.online ? 'ONLINE' : 'OFFLINE'}`);
      console.log(`TX: ${rnode?.txb} bytes, RX: ${rnode?.rxb} bytes`);
    }, 10000);
    
    // Graceful shutdown handler
    process.on('SIGINT', async () => {
      console.log('Shutting down...');
      clearInterval(statusInterval);
      if (rnode) {
        await rnode.detach();
        console.log('RNode detached');
      }
      process.exit(0);
    });
    
  } catch (error) {
    console.error('Fatal error:', error);
    
    if (error instanceof Error) {
      if (error.message.includes('Cannot find module')) {
        console.error('Missing dependency - run: npm install');
      } else if (error.message.includes('firmware')) {
        console.error('Incompatible firmware version - update RNode firmware');
      }
    }
    
    if (rnode) {
      await rnode.detach();
    }
    process.exit(1);
  }
}

robustRNode().catch(console.error);
```

### Example 8: Performance Monitoring and Tuning

```typescript
import { RNodeInterface } from './interfaces/RNodeInterface';

async function monitoredRNode() {
  const rnode = new RNodeInterface({
    name: 'monitored_rnode',
    port: '/dev/ttyUSB0',
    frequency: 868_000_000,
    bandwidth: 125_000,
    txpower: 14,
    sf: 9,
    cr: 5
  });
  
  await rnode.initialize();
  
  // Performance monitoring
  const stats = {
    startTime: Date.now(),
    lastTxBytes: 0,
    lastRxBytes: 0,
    txPackets: 0,
    rxPackets: 0
  };
  
  // Monitor throughput every 10 seconds
  setInterval(() => {
    const elapsed = (Date.now() - stats.startTime) / 1000;
    
    const txDelta = rnode.txb - stats.lastTxBytes;
    const rxDelta = rnode.rxb - stats.lastRxBytes;
    
    const txThroughput = (txDelta * 8) / 10;  // bps over 10 seconds
    const rxThroughput = (rxDelta * 8) / 10;  // bps over 10 seconds
    
    console.log('=== RNode Performance ===');
    console.log(`Uptime: ${elapsed.toFixed(0)}s`);
    console.log(`TX: ${rnode.txb} bytes (${txThroughput.toFixed(0)} bps avg)`);
    console.log(`RX: ${rnode.rxb} bytes (${rxThroughput.toFixed(0)} bps avg)`);
    console.log(`Online: ${rnode.online}`);
    
    // Recommend parameter adjustments if needed
    if (txThroughput < 100 && rnode.sf > 7) {
      console.log('💡 Tip: Consider reducing SF for higher throughput');
    } else if (txThroughput > 5000 && rnode.sf < 12) {
      console.log('💡 Tip: Link quality good, could increase range with higher SF');
    }
    
    stats.lastTxBytes = rnode.txb;
    stats.lastRxBytes = rnode.rxb;
  }, 10000);
  
  // Test different configurations
  async function testConfiguration(sf: number, bw: number) {
    console.log(`\nTesting SF${sf} @ ${bw/1000}kHz...`);
    
    // Note: Would need to reinitialize with new config
    // This is for illustration
    console.log(`Expected bitrate: ${estimateBitrate(sf, bw)} bps`);
    console.log(`Expected range: ${estimateRange(sf)} km`);
  }
  
  function estimateBitrate(sf: number, bw: number): number {
    // Simplified bitrate estimation
    const symbolRate = bw / Math.pow(2, sf);
    const bitrate = symbolRate * sf * (4 / 5);  // Assuming CR 4/5
    return Math.round(bitrate);
  }
  
  function estimateRange(sf: number): string {
    const ranges: Record<number, string> = {
      7: '1-5',
      8: '2-8',
      9: '3-12',
      10: '5-18',
      11: '8-30',
      12: '10-50'
    };
    return ranges[sf] || 'unknown';
  }
}
```

### Example 9: Advanced Multi-Band Gateway

```typescript
import { RNodeMultiInterface, RNodeSubInterface } from './interfaces/RNodeInterface';
import { Reticulum } from './Reticulum';

async function advancedGateway() {
  const reticulum = await Reticulum.createInstance();
  
  // Configure multi-band gateway with different purposes
  const gateway = new RNodeMultiInterface({
    name: 'advanced_gateway',
    port: '/dev/ttyUSB0',
    subinterfaces: [
      {
        name: 'local_fast',        // Fast local network
        frequency: 868_100_000,
        bandwidth: 500_000,
        txpower: 10,
        sf: 7,
        cr: 5
      },
      {
        name: 'regional_medium',   // Regional coverage
        frequency: 868_300_000,
        bandwidth: 125_000,
        txpower: 17,
        sf: 9,
        cr: 6
      },
      {
        name: 'long_range',        // Long-range backbone
        frequency: 433_000_000,
        bandwidth: 125_000,
        txpower: 17,
        sf: 12,
        cr: 7
      },
      {
        name: 'backup',            // Backup frequency
        frequency: 868_500_000,
        bandwidth: 125_000,
        txpower: 14,
        sf: 9,
        cr: 5
      }
    ]
  });
  
  await gateway.initialize();
  
  console.log('Advanced multi-band gateway online');
  console.log(`Total channels: ${gateway.clientCount()}`);
  
  // Monitor each sub-interface
  for (let i = 0; i < gateway.subinterfaces.length; i++) {
    const sub = gateway.subinterfaces[i];
    
    console.log(`\nChannel ${i}: ${sub.name}`);
    console.log(`  Frequency: ${sub.frequency / 1_000_000} MHz`);
    console.log(`  SF: ${sub.sf}, BW: ${sub.bandwidth / 1000} kHz`);
    console.log(`  TX Power: ${sub.txpower} dBm`);
    console.log(`  Purpose: ${getChannelPurpose(sub)}`);
  }
  
  function getChannelPurpose(sub: RNodeSubInterface): string {
    if (sub.sf <= 7) return 'High-speed local communications';
    if (sub.sf <= 9) return 'Regional medium-range links';
    if (sub.sf >= 11) return 'Long-range backbone connections';
    return 'General purpose';
  }
  
  // Statistics per channel
  setInterval(() => {
    console.log('\n=== Gateway Channel Statistics ===');
    for (const sub of gateway.subinterfaces) {
      console.log(`${sub.name}: TX ${sub.txb}B, RX ${sub.rxb}B`);
    }
  }, 30000);
}
```

### Example 10: Frequency Hopping Network

```typescript
import { RNodeMultiInterface } from './interfaces/RNodeInterface';

async function frequencyHoppingNetwork() {
  // Create multi-interface with staggered frequencies for diversity
  const hopper = new RNodeMultiInterface({
    name: 'freq_hopper',
    port: '/dev/ttyUSB0',
    subinterfaces: [
      {
        name: 'ch1',
        frequency: 868_100_000,  // Channel 1: 868.1 MHz
        bandwidth: 125_000,
        txpower: 14,
        sf: 9,
        cr: 5
      },
      {
        name: 'ch2',
        frequency: 868_300_000,  // Channel 2: 868.3 MHz
        bandwidth: 125_000,
        txpower: 14,
        sf: 9,
        cr: 5
      },
      {
        name: 'ch3',
        frequency: 868_500_000,  // Channel 3: 868.5 MHz
        bandwidth: 125_000,
        txpower: 14,
        sf: 9,
        cr: 5
      }
    ]
  });
  
  await hopper.initialize();
  
  console.log('Frequency hopping network active');
  console.log('Channels:');
  for (const sub of hopper.subinterfaces) {
    console.log(`  ${sub.name}: ${sub.frequency / 1_000_000} MHz`);
  }
  
  console.log('\nBenefits:');
  console.log('- Reduced interference from narrow-band sources');
  console.log('- Improved reliability through frequency diversity');
  console.log('- Better utilization of ISM band');
  console.log('- Transport automatically load-balances across channels');
}
```

---

## Performance Optimization

### Choosing Optimal LoRa Parameters

#### For Maximum Range

```typescript
{
  frequency: 433_000_000,  // Lower frequency penetrates obstacles better
  bandwidth: 125_000,      // Narrowest bandwidth for best sensitivity
  txpower: 17,             // High power (hardware/regulatory limit)
  sf: 12,                  // Maximum spreading factor
  cr: 7                    // High error correction
}
// Expected: 30-100+ km, 293 bps
```

#### For Maximum Speed

```typescript
{
  frequency: 868_000_000,  // Standard frequency
  bandwidth: 500_000,      // Widest bandwidth
  txpower: 10,             // Lower power sufficient for short range
  sf: 7,                   // Minimum spreading factor
  cr: 5                    // Minimum overhead
}
// Expected: 1-5 km, 21.9 kbps
```

#### For Balanced Performance

```typescript
{
  frequency: 868_000_000,  // Standard frequency
  bandwidth: 125_000,      // Good sensitivity
  txpower: 14,             // Standard power
  sf: 9,                   // Balanced range/speed
  cr: 6                    // Moderate error correction
}
// Expected: 5-15 km, 1.8 kbps
```

### Link Budget Optimization

**Link Budget Formula**:
```
Link Budget (dB) = TX Power - Path Loss + Antenna Gains - Margins
```

**LoRa Sensitivity** (approximate, at 125 kHz BW):
- SF7: -123 dBm
- SF9: -129 dBm
- SF12: -137 dBm

**Example Calculation**:
```
TX Power: 14 dBm (25 mW)
TX Antenna Gain: 2 dBi (whip antenna)
RX Antenna Gain: 2 dBi (whip antenna)
RX Sensitivity (SF9): -129 dBm
Fade Margin: 10 dB (safety margin)

Link Budget = 14 + 2 + 2 - (-129) - 10 = 137 dB
```

**Free Space Path Loss** (2.4 GHz example):
```
FSPL (dB) = 20 log10(d) + 20 log10(f) + 32.44
where d = distance in km, f = frequency in MHz

At 868 MHz, 10 km:
FSPL = 20 log10(10) + 20 log10(868) + 32.44 = 111 dB

Link closes with 26 dB margin (137 - 111 = 26 dB)
```

### Antenna Selection and Placement

**Antenna Gain vs Pattern**:
- **0 dBi (isotropic)**: Omnidirectional sphere, theoretical reference
- **2 dBi (whip/dipole)**: Omnidirectional donut, standard mobile
- **5 dBi (collinear)**: Omnidirectional pancake, base station
- **10 dBi (yagi)**: Directional beam, point-to-point links

**Placement Guidelines**:
1. **Height**: Elevate as high as practical (height is might)
2. **Clear Line-of-Sight**: Minimize obstacles between nodes
3. **Polarization**: Match antenna orientations (vertical/vertical)
4. **Separation**: Keep antennas away from metal/interferers
5. **Cable Loss**: Minimize coax runs (or use low-loss cable)

**Antenna Height Impact**:
```
Horizon Distance (km) ≈ 3.57 × √(height in meters)

Height   Horizon
5m       8 km
10m      11 km
20m      16 km
50m      25 km
100m     36 km
```

### Duty Cycle Management

**EU ISM Band Regulations** (868 MHz):
- Duty cycle limit: 1% or 10% depending on sub-band
- 1% duty cycle: 36 seconds per hour
- 10% duty cycle: 6 minutes per hour

**Calculating Duty Cycle**:
```
Time on Air = (Preamble + Header + Payload) / Bitrate

50 byte packet at SF9, 125 kHz BW:
Time on Air ≈ 200-300 ms

Max packets per hour (1% duty cycle):
3600s * 0.01 / 0.25s = 144 packets

Max packets per hour (10% duty cycle):
3600s * 0.10 / 0.25s = 1440 packets
```

**Optimization Strategies**:
1. Use lower SF when possible (shorter time-on-air)
2. Minimize packet size (less transmission time)
3. Use multi-channel to distribute load
4. Implement back-off algorithms for congestion
5. Cache and aggregate data before transmission

### Multi-Channel Load Balancing

With RNodeMultiInterface, Transport automatically load-balances across channels:

```typescript
const balanced = new RNodeMultiInterface({
  name: 'load_balanced',
  port: '/dev/ttyUSB0',
  subinterfaces: [
    { name: 'ch1', frequency: 868_100_000, ... },
    { name: 'ch2', frequency: 868_300_000, ... },
    { name: 'ch3', frequency: 868_500_000, ... }
  ]
});
```

**Benefits**:
- Distributes traffic across multiple frequencies
- Reduces per-channel duty cycle utilization
- Improves overall network capacity
- Provides frequency diversity against interference

---

## Error Handling

### Connection Errors

**Serial Port Not Found**:
```typescript
try {
  await rnode.initialize();
} catch (error) {
  if (error.message.includes('ENOENT')) {
    console.error('Serial port not found');
    console.error('Check device path with: ls /dev/tty*');
    console.error('Verify device is connected');
  }
}
```

**Permission Denied**:
```typescript
try {
  await rnode.initialize();
} catch (error) {
  if (error.message.includes('EACCES') || error.message.includes('Permission denied')) {
    console.error('Permission denied accessing serial port');
    console.error('Add user to dialout group: sudo usermod -a -G dialout $USER');
    console.error('Then logout/login for changes to take effect');
  }
}
```

**Port Already in Use**:
```typescript
try {
  await rnode.initialize();
} catch (error) {
  if (error.message.includes('EBUSY') || error.message.includes('Resource busy')) {
    console.error('Serial port already in use');
    console.error('Close other applications using the port');
    console.error('Check with: lsof | grep ttyUSB');
  }
}
```

### Configuration Errors

**Invalid Frequency**:
```typescript
try {
  const rnode = new RNodeInterface({
    name: 'invalid',
    port: '/dev/ttyUSB0',
    frequency: 100_000_000,  // Too low (< 137 MHz min)
    ...
  });
} catch (error) {
  console.error('Invalid frequency:', error.message);
  console.error(`Valid range: ${RNodeInterface.FREQ_MIN} - ${RNodeInterface.FREQ_MAX} Hz`);
}
```

**Invalid Spreading Factor**:
```typescript
try {
  const rnode = new RNodeInterface({
    name: 'invalid',
    port: '/dev/ttyUSB0',
    sf: 15,  // Invalid (must be 7-12)
    ...
  });
} catch (error) {
  console.error('Invalid spreading factor:', error.message);
  console.error('Valid range: 7-12');
}
```

**Firmware Version Mismatch**:
```typescript
// RNode firmware version check (if implemented)
try {
  await rnode.initialize();
} catch (error) {
  if (error.message.includes('firmware')) {
    console.error('Incompatible RNode firmware version');
    console.error(`Required: ${RNodeInterface.REQUIRED_FW_VER_MAJ}.${RNodeInterface.REQUIRED_FW_VER_MIN} or higher`);
    console.error('Update firmware: https://github.com/markqvist/RNode_Firmware');
  }
}
```

### Runtime Errors

**Connection Loss During Operation**:
```typescript
rnode.connection?.on('disconnect', () => {
  console.warn('Connection lost');
  
  if (rnode.shouldReconnect) {
    console.log('Automatic reconnection enabled, waiting for connection...');
  } else {
    console.error('Interface detached, reconnection disabled');
  }
});

rnode.connection?.on('connect', () => {
  console.log('Reconnected successfully');
});
```

**Transmission Errors**:
```typescript
// processOutgoing sets online=false on write errors
const originalOnline = rnode.online;

rnode.processOutgoing(data);

if (!rnode.online && originalOnline) {
  console.error('Transmission failed, interface now offline');
  // Wait for automatic reconnection
}
```

**KISS Protocol Errors**:
```typescript
// Malformed frames logged internally
rnode.connection?.on('data', (data) => {
  // parseKISSData handles malformed frames
  // Logs warnings for invalid escape sequences
  // Discards invalid frames
});
```

### Error Recovery Strategies

**Retry with Exponential Backoff**:
```typescript
async function initializeWithRetry(rnode: RNodeInterface, maxAttempts = 5) {
  let attempts = 0;
  let delay = 1000;  // Start with 1 second
  
  while (attempts < maxAttempts) {
    try {
      await rnode.initialize();
      console.log('Initialization successful');
      return;
    } catch (error) {
      attempts++;
      console.error(`Initialization attempt ${attempts} failed:`, error.message);
      
      if (attempts < maxAttempts) {
        console.log(`Retrying in ${delay}ms...`);
        await new Promise(resolve => setTimeout(resolve, delay));
        delay *= 2;  // Exponential backoff
      }
    }
  }
  
  throw new Error(`Failed to initialize after ${maxAttempts} attempts`);
}
```

**Connection Health Monitoring**:
```typescript
function monitorConnection(rnode: RNodeInterface) {
  const healthCheck = setInterval(() => {
    if (!rnode.online) {
      console.warn('Interface offline');
    }
    
    // Check if data flowing
    const lastRxb = rnode.rxb;
    setTimeout(() => {
      if (rnode.rxb === lastRxb && rnode.online) {
        console.warn('No data received in last 60s, connection may be stale');
      }
    }, 60000);
  }, 10000);
  
  return () => clearInterval(healthCheck);
}
```

**Graceful Degradation**:
```typescript
const interfaces: RNodeInterface[] = [];

// Try multiple devices
for (const port of ['/dev/ttyUSB0', '/dev/ttyUSB1', '/dev/ttyACM0']) {
  try {
    const rnode = new RNodeInterface({
      name: `rnode_${port}`,
      port,
      ...config
    });
    await rnode.initialize();
    interfaces.push(rnode);
    console.log(`Using ${port}`);
    break;  // Success, use this one
  } catch (error) {
    console.warn(`Failed to use ${port}, trying next...`);
  }
}

if (interfaces.length === 0) {
  throw new Error('No RNode devices available');
}
```

---

## Integration Guide

### Integrating with Reticulum

RNode interfaces integrate seamlessly with Reticulum's Transport layer:

```typescript
import { Reticulum } from './Reticulum';
import { RNodeInterface } from './interfaces/RNodeInterface';

// Create Reticulum instance
const reticulum = await Reticulum.createInstance();

// Create RNode interface
const rnode = new RNodeInterface({
  name: 'rnode0',
  port: '/dev/ttyUSB0',
  frequency: 868_000_000,
  bandwidth: 125_000,
  txpower: 14,
  sf: 9,
  cr: 5
});

// Initialize interface (registers with Transport automatically)
await rnode.initialize();

// Interface now part of Reticulum network
// Transport automatically routes packets via this interface
```

### Using with Destinations

```typescript
import { Destination, Direction } from './Destination';

// Create destination on RNode interface
const destination = new Destination(
  null,  // Identity (or provide existing)
  Direction.IN,
  'app',
  'service'
);

// Announce destination (will be transmitted via RNode)
destination.announce();

// Destination packets automatically routed via appropriate interfaces
```

### Using with Links

```typescript
import { Link } from './Link';

// Establish link over RNode interface
const link = new Link(destinationHash, onEstablished);

// Link automatically uses available interfaces including RNode
// LoRa provides reliable long-range link layer
```

### Multi-Interface Scenarios

**Scenario 1: Multiple Independent RNodes**:
```typescript
// Different frequencies or locations
const rnode868 = new RNodeInterface({
  name: 'rnode_868',
  port: '/dev/ttyUSB0',
  frequency: 868_000_000,
  sf: 9
});

const rnode433 = new RNodeInterface({
  name: 'rnode_433',
  port: '/dev/ttyUSB1',
  frequency: 433_000_000,
  sf: 10
});

await rnode868.initialize();
await rnode433.initialize();

// Transport sees both interfaces
// Packets routed based on Transport's routing table
```

**Scenario 2: Single Multi-Channel RNode**:
```typescript
// One device, multiple logical channels
const multiRnode = new RNodeMultiInterface({
  name: 'multi_rnode',
  port: '/dev/ttyUSB0',
  subinterfaces: [
    { name: 'fast', frequency: 868_100_000, sf: 7, ... },
    { name: 'long', frequency: 433_000_000, sf: 12, ... }
  ]
});

await multiRnode.initialize();

// Transport sees multiple interfaces (one per sub-interface)
// Automatic load balancing across channels
```

### Custom Packet Handling

For advanced use cases requiring direct packet access:

```typescript
// Custom incoming handler (not recommended, breaks Transport)
// Only for specialized applications
class CustomRNode extends RNodeInterface {
  processIncoming(data: Buffer): void {
    // Custom processing
    console.log('Received packet:', data.toString('hex'));
    
    // Optional: forward to Transport
    super.processIncoming(data);
  }
  
  processOutgoing(data: Buffer): void {
    // Custom pre-processing
    console.log('Transmitting packet:', data.toString('hex'));
    
    // Forward to radio
    super.processOutgoing(data);
  }
}
```

**Note**: Modifying packet handling breaks Reticulum's routing and encryption. Only use for specialized applications outside standard Reticulum operation.

---

## Best Practices

### Configuration Management

**Use Environment Variables**:
```typescript
const rnode = new RNodeInterface({
  name: process.env.RNODE_NAME || 'rnode0',
  port: process.env.RNODE_PORT || '/dev/ttyUSB0',
  frequency: parseInt(process.env.RNODE_FREQ || '868000000'),
  bandwidth: parseInt(process.env.RNODE_BW || '125000'),
  txpower: parseInt(process.env.RNODE_POWER || '14'),
  sf: parseInt(process.env.RNODE_SF || '9'),
  cr: parseInt(process.env.RNODE_CR || '5')
});
```

**Configuration Files**:
```typescript
import fs from 'fs';

interface RNodeConfig {
  interfaces: Array<{
    name: string;
    port: string;
    frequency: number;
    bandwidth: number;
    txpower: number;
    sf: number;
    cr: number;
  }>;
}

// Load from JSON
const config: RNodeConfig = JSON.parse(
  fs.readFileSync('rnode_config.json', 'utf-8')
);

// Create interfaces from config
const interfaces = config.interfaces.map(cfg =>
  new RNodeInterface(cfg)
);
```

### Security Considerations

**Physical Security**:
- Secure RNode hardware from tampering
- Protect antenna systems from damage/interference
- Restrict physical access to gateways

**Network Security**:
- Reticulum provides end-to-end encryption
- RNode interface is transport layer only (no encryption)
- Use Reticulum's Identity and encryption for security
- Don't transmit sensitive data without Reticulum encryption

**Regulatory Compliance**:
- Use appropriate frequency for your region
- Respect power limits and duty cycles
- Obtain amateur radio license if needed for higher power
- Document compliance for regulatory inquiries

### Testing and Validation

**Basic Connectivity Test**:
```typescript
async function testRNode() {
  const rnode = new RNodeInterface({
    name: 'test',
    port: '/dev/ttyUSB0',
    frequency: 868_000_000,
    bandwidth: 125_000,
    txpower: 10,
    sf: 7,
    cr: 5
  });
  
  console.log('Testing RNode connectivity...');
  
  try {
    await rnode.initialize();
    console.log('✓ Initialization successful');
    console.log('✓ Connection established');
    console.log('✓ Device configured');
    console.log(`✓ Interface online: ${rnode.online}`);
    
    await rnode.detach();
    console.log('✓ Detachment successful');
    
    console.log('\nAll tests passed!');
  } catch (error) {
    console.error('✗ Test failed:', error);
  }
}
```

**Range Test**:
```typescript
async function rangeTest() {
  // Node A: Transmitter (leave in one location)
  const transmitter = new RNodeInterface({
    name: 'transmitter',
    port: '/dev/ttyUSB0',
    frequency: 868_000_000,
    bandwidth: 125_000,
    txpower: 14,
    sf: 9,
    cr: 5
  });
  
  await transmitter.initialize();
  
  // Transmit test packets periodically
  setInterval(() => {
    const packet = Buffer.from(`TEST:${Date.now()}`);
    transmitter.processOutgoing(packet);
    console.log('Transmitted test packet');
  }, 5000);
  
  // Node B: Receiver (move to different distances)
  // Monitor reception and RSSI/SNR
  // Document maximum distance with reliable reception
}
```

**Interference Test**:
```typescript
async function interferenceTest() {
  const rnode = new RNodeInterface({
    name: 'interference_test',
    port: '/dev/ttyUSB0',
    frequency: 868_000_000,
    bandwidth: 125_000,
    txpower: 14,
    sf: 9,
    cr: 7  // High error correction for interference
  });
  
  await rnode.initialize();
  
  // Monitor packet loss over time
  let transmitted = 0;
  let received = 0;
  
  // Track success rate
  setInterval(() => {
    const successRate = received / transmitted * 100;
    console.log(`Success rate: ${successRate.toFixed(1)}%`);
    
    if (successRate < 80) {
      console.warn('High packet loss - check for interference');
    }
  }, 60000);
}
```

### Logging and Monitoring

**Structured Logging**:
```typescript
function logRNodeStatus(rnode: RNodeInterface) {
  console.log({
    timestamp: new Date().toISOString(),
    interface: rnode.name,
    online: rnode.online,
    port: rnode.port,
    frequency_mhz: rnode.frequency / 1_000_000,
    spreading_factor: rnode.sf,
    tx_bytes: rnode.txb,
    rx_bytes: rnode.rxb
  });
}
```

**Performance Metrics**:
```typescript
class RNodeMetrics {
  private startTime = Date.now();
  private txCount = 0;
  private rxCount = 0;
  
  recordTx(bytes: number) {
    this.txCount += bytes;
  }
  
  recordRx(bytes: number) {
    this.rxCount += bytes;
  }
  
  getReport() {
    const uptime = (Date.now() - this.startTime) / 1000;
    return {
      uptime_seconds: uptime,
      tx_total_bytes: this.txCount,
      rx_total_bytes: this.rxCount,
      tx_rate_bps: (this.txCount * 8) / uptime,
      rx_rate_bps: (this.rxCount * 8) / uptime
    };
  }
}
```

### Deployment Guidelines

**Production Checklist**:
- [ ] Hardware secured and weatherproofed (if outdoor)
- [ ] Antennas properly installed and grounded
- [ ] Frequency and power comply with regulations
- [ ] Configuration documented and backed up
- [ ] Monitoring and alerting configured
- [ ] Automatic restart on failure configured
- [ ] Remote access for troubleshooting available
- [ ] Contact information for maintenance documented

**High Availability Configuration**:
```typescript
// Multiple redundant RNodes
const primary = new RNodeInterface({
  name: 'primary',
  port: '/dev/ttyUSB0',
  ...config
});

const backup = new RNodeInterface({
  name: 'backup',
  port: '/dev/ttyUSB1',
  ...config
});

// Initialize both
await Promise.all([
  primary.initialize(),
  backup.initialize()
]);

// Transport automatically uses both for redundancy
// If primary fails, backup continues operation
```

---

## Troubleshooting

### Common Issues

#### Issue: Interface fails to initialize

**Symptoms**: Error during `initialize()`, interface never comes online

**Possible Causes**:
1. Serial port doesn't exist or wrong path
2. Insufficient permissions
3. Port already in use by another application
4. Wrong baud rate or port settings
5. Defective hardware or cable

**Solutions**:
```bash
# Linux: Check available ports
ls -l /dev/tty*

# Check permissions
ls -l /dev/ttyUSB0
# Should show: crw-rw---- 1 root dialout

# Add user to dialout group
sudo usermod -a -G dialout $USER
# Logout/login for changes to take effect

# Check if port is in use
lsof | grep ttyUSB

# Test port with screen
screen /dev/ttyUSB0 115200
# Should connect to device (Ctrl-A K to exit)
```

**Windows**:
```powershell
# Check COM ports in Device Manager
# Or use PowerShell:
[System.IO.Ports.SerialPort]::getportnames()

# Check if port accessible
mode COM3
```

#### Issue: Configuration commands not working

**Symptoms**: Device doesn't respond to configuration, remains in unconfigured state

**Possible Causes**:
1. Firmware version incompatible
2. Device in bootloader mode
3. Incorrect KISS protocol implementation
4. Hardware malfunction

**Solutions**:
```typescript
// Check firmware version (if implemented)
// Update to latest RNode firmware
// https://github.com/markqvist/RNode_Firmware

// Try power cycling device
await rnode.detach();
// Physically disconnect/reconnect USB
await new Promise(resolve => setTimeout(resolve, 2000));
await rnode.initialize();
```

#### Issue: No packets received

**Symptoms**: Interface online but `rxb` never increases, no packets forwarded

**Possible Causes**:
1. Frequency mismatch between nodes
2. Spreading factor mismatch
3. Bandwidth mismatch
4. Out of range
5. Antenna not connected or wrong type
6. Interference blocking reception

**Solutions**:
```typescript
// Verify all parameters match between nodes
console.log('Local config:');
console.log(`  Frequency: ${rnode.frequency} Hz`);
console.log(`  Bandwidth: ${rnode.bandwidth} Hz`);
console.log(`  SF: ${rnode.sf}`);
console.log(`  CR: ${rnode.cr}`);

// Test with maximum range settings
const testConfig = {
  name: 'range_test',
  port: '/dev/ttyUSB0',
  frequency: 868_000_000,
  bandwidth: 125_000,
  txpower: 17,
  sf: 12,  // Maximum range
  cr: 7
};

// Check antenna
// - Verify antenna connected
// - Verify antenna matches frequency (e.g., 868 MHz antenna for 868 MHz operation)
// - Check antenna cable and connectors

// Test in close range first
// Move nodes within 1-2 meters
// If working, gradually increase distance
```

#### Issue: Packet loss or corruption

**Symptoms**: High packet loss, corrupted data, intermittent connectivity

**Possible Causes**:
1. Weak signal (out of range)
2. Interference from other devices
3. Multipath fading
4. Insufficient error correction
5. Duty cycle overload

**Solutions**:
```typescript
// Increase spreading factor
rnode.sf = 11;  // More robust

// Increase error correction
rnode.cr = 7;  // 4/7 coding rate

// Reduce data rate to respect duty cycle
// Calculate time-on-air and ensure < 1% or 10% depending on regulation

// Use multiple channels for frequency diversity
const multiRnode = new RNodeMultiInterface({
  name: 'diversity',
  port: '/dev/ttyUSB0',
  subinterfaces: [
    { name: 'ch1', frequency: 868_100_000, ... },
    { name: 'ch2', frequency: 868_300_000, ... }
  ]
});

// Improve antenna positioning
// - Elevate antennas
// - Ensure line-of-sight
// - Orient antennas vertically (same polarization)
```

#### Issue: Connection drops randomly

**Symptoms**: Interface goes offline unpredictably, requires restart

**Possible Causes**:
1. USB cable issue
2. Power supply instability
3. Driver problems
4. Hardware overheating
5. Software bug

**Solutions**:
```typescript
// Enable detailed logging
import { rnsLog, LogLevel } from './RNS';

// Monitor for patterns
rnode.connection?.on('disconnect', () => {
  console.error('Disconnect at:', new Date().toISOString());
  console.error('Uptime:', Date.now() - startTime);
  console.error('TX bytes:', rnode.txb);
  console.error('RX bytes:', rnode.rxb);
});

// Try different USB port/cable
// Check dmesg for USB errors (Linux):
// dmesg | grep ttyUSB

// Monitor device temperature
// Add cooling if overheating at high power

// Use external powered USB hub for stable power
```

### Debug Mode

Enable verbose logging to troubleshoot issues:

```typescript
// Set log level to DEBUG or VERBOSE
import { setLogLevel, LogLevel } from './RNS';

setLogLevel(LogLevel.DEBUG);  // or LogLevel.VERBOSE

// Now all RNode operations will be logged in detail
const rnode = new RNodeInterface({...});
await rnode.initialize();
```

**Log Output Examples**:
```
[DEBUG] Detected carrier type: serial for RNode rnode0
[VERBOSE] Opening RNode on serial port /dev/ttyUSB0...
[VERBOSE] RNode serial port /dev/ttyUSB0 opened
[DEBUG] Configuring RNode parameters...
[DEBUG] RNode response: cmd=0x01 len=0  (frequency ACK)
[DEBUG] RNode response: cmd=0x02 len=0  (bandwidth ACK)
[INFO] RNode device ready on /dev/ttyUSB0
```

### Diagnostic Commands

```typescript
// Connection test
async function diagnoseConnection(rnode: RNodeInterface) {
  console.log('=== RNode Diagnostics ===');
  console.log(`Name: ${rnode.name}`);
  console.log(`Port: ${rnode.port}`);
  console.log(`Online: ${rnode.online}`);
  console.log(`Connection: ${rnode.connection?.isConnected() ? 'Connected' : 'Disconnected'}`);
  
  console.log('\nConfiguration:');
  console.log(`  Frequency: ${rnode.frequency / 1_000_000} MHz`);
  console.log(`  Bandwidth: ${rnode.bandwidth / 1000} kHz`);
  console.log(`  TX Power: ${rnode.txpower} dBm`);
  console.log(`  Spreading Factor: SF${rnode.sf}`);
  console.log(`  Coding Rate: 4/${rnode.cr}`);
  
  console.log('\nStatistics:');
  console.log(`  TX Bytes: ${rnode.txb}`);
  console.log(`  RX Bytes: ${rnode.rxb}`);
  
  console.log('\nHardware:');
  console.log(`  MTU: ${rnode.hwMtu} bytes`);
  console.log(`  Estimated Bitrate: ${rnode.bitrate} bps`);
}
```

---

## Advanced Topics

### Custom KISS Commands

For advanced users needing to send custom KISS commands:

```typescript
class ExtendedRNode extends RNodeInterface {
  // Example: Read device statistics (if RNode firmware supports)
  async readDeviceStats(): Promise<void> {
    // Hypothetical custom command
    const CMD_READ_STATS = 0x20;
    
    // Send command
    this.sendKISSCommand(CMD_READ_STATS, Buffer.alloc(0));
    
    // Response would be received in processKISSFrame
  }
  
  protected processKISSFrame(frame: Buffer): void {
    const command = frame[0];
    const payload = frame.slice(1);
    
    // Handle custom command responses
    if (command === 0x20) {
      // Parse statistics from payload
      console.log('Device stats:', payload);
      return;
    }
    
    // Delegate to parent for standard commands
    super.processKISSFrame(frame);
  }
}
```

### Hardware-Specific Optimizations

Different RNode hardware may have specific capabilities:

```typescript
// Detect hardware capabilities
interface RNodeCapabilities {
  maxTxPower: number;
  minFrequency: number;
  maxFrequency: number;
  supportedBandwidths: number[];
  dualRadio: boolean;
}

// Configure based on hardware
function configureForHardware(capabilities: RNodeCapabilities) {
  const config = {
    name: 'optimized_rnode',
    port: '/dev/ttyUSB0',
    frequency: Math.min(868_000_000, capabilities.maxFrequency),
    bandwidth: capabilities.supportedBandwidths.includes(125_000) ? 125_000 : capabilities.supportedBandwidths[0],
    txpower: Math.min(17, capabilities.maxTxPower),
    sf: 9,
    cr: 5
  };
  
  return new RNodeInterface(config);
}
```

### Firmware Updates

Updating RNode firmware (outside Reticulum-TS scope):

```bash
# Install RNode Configuration Utility
pip install rnode

# Update firmware
rnodeconf /dev/ttyUSB0 --firmware-update

# Or download from GitHub and flash manually
# https://github.com/markqvist/RNode_Firmware
```

### Protocol Extensions

For experimental protocol extensions:

```typescript
// Extended KISS protocol with custom framing
class ExperimentalRNode extends RNodeInterface {
  private readonly CUSTOM_FEND = 0xAA;  // Custom frame delimiter
  
  protected parseKISSData(data: Buffer): void {
    // Custom framing logic for experimental protocols
    // Warning: Breaks compatibility with standard RNodes
    
    for (const byte of data) {
      if (byte === this.CUSTOM_FEND) {
        // Custom frame handling
      }
    }
    
    // Or delegate to standard KISS parsing
    super.parseKISSData(data);
  }
}
```

**Warning**: Protocol extensions break compatibility with standard Reticulum networks. Only use for isolated experimental networks.

---

## See Also

- [Interface Base Reference](Interface_Base_Reference.md) - Base interface class and common functionality
- [Transport Reference](Transport_Reference.md) - Packet routing and forwarding
- [Reticulum Reference](RNS_Reference.md) - Core Reticulum functionality
- [TCP Interface Reference](Interface_TCP_Reference.md) - Network interfaces for comparison
- [UDP Interface Reference](Interface_UDP_Reference.md) - Datagram interfaces
- [RNode Summary](Interface_RNode_Summary.md) - High-level overview and architecture
- [RNode Firmware Repository](https://github.com/markqvist/RNode_Firmware) - Official RNode firmware
- [Reticulum Network Stack](https://reticulum.network/) - Reticulum project homepage
- [LoRa Technology](https://lora-developers.semtech.com/) - Semtech LoRa documentation
- [KISS Protocol Specification](http://www.ax25.net/kiss.aspx) - Original KISS protocol

---

**Document Version**: 1.0
**Last Updated**: January 2026
**Author**: Documentation generated from RNodeInterface.ts source code
**License**: See Reticulum license in source files
