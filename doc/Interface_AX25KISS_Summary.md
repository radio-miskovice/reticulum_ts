# AX25KISS Interface - Summary

## Overview

The AX25KISS Interface provides communication with AX.25 packet radio TNCs (Terminal Node Controllers) using the KISS protocol encapsulation. AX.25 is the amateur radio packet protocol widely used for packet radio networks including APRS (Automatic Packet Reporting System), connected mode packet, and mesh networking applications. The interface combines AX.25 frame formatting with KISS protocol framing to enable reliable packet radio communication.

The AX25KISSInterface class manages the complete lifecycle of AX.25 packet radio communication including connection establishment (serial USB/UART or TCP network), AX.25 frame construction with callsign encoding, KISS protocol encapsulation, bidirectional frame encoding/decoding, flow control for transmission coordination, and automatic reconnection on connection failures. It handles the complexities of AX.25 addressing (callsigns and SSIDs) and frame formatting, presenting a simple interface to Reticulum's Transport layer.

AX.25 protocol provides a complete link layer with addressing via amateur radio callsigns, SSIDs (Secondary Station Identifiers) for multiple stations per callsign, and control/protocol fields for frame type specification. The interface constructs proper AX.25 UI (Unnumbered Information) frames with source/destination addresses, encapsulates them in KISS frames, and extracts payloads from received frames after validation. This enables Reticulum networks to leverage the established amateur radio packet infrastructure.

## Architecture

![AX25KISS Interface Architecture](Interfaces/ax25_architecture.png)

The AX25KISS Interface implements a multi-layer architecture combining AX.25 protocol handling with KISS framing:

```
        Reticulum Transport Layer
                  ↕
┌─────────────────────────────────────────┐
│    AX25KISSInterface Class              │
│  ┌───────────────────────────────────┐  │
│  │  Frame Processing                 │  │
│  │  - processOutgoing(data)          │  │
│  │  - processIncoming(data)          │  │
│  │  - Transport integration          │  │
│  └───────────────────────────────────┘  │
│              ↕          ↕                │
│  ┌─────────────────┐  ┌──────────────┐  │
│  │  AX.25 Frame    │  │  AX.25 Frame │  │
│  │  Builder        │  │  Parser      │  │
│  │  - Callsigns    │  │  - Validate  │  │
│  │  - SSID encode  │  │  - Extract   │  │
│  │  - Headers      │  │  - Headers   │  │
│  └─────────────────┘  └──────────────┘  │
│              ↕          ↕                │
│  ┌─────────────────┐  ┌──────────────┐  │
│  │  KISS Encoder   │  │  KISS Parser │  │
│  │  - escape()     │  │  - State     │  │
│  │  - Commands     │  │    Machine   │  │
│  └─────────────────┘  └──────────────┘  │
│              ↕          ↕                │
│  ┌───────────────────────────────────┐  │
│  │  Flow Control & Queue Manager     │  │
│  │  - Packet queue                   │  │
│  │  - Ready signaling                │  │
│  │  - Timeout handling               │  │
│  └───────────────────────────────────┘  │
│              ↕                           │
│  ┌───────────────────────────────────┐  │
│  │  Device Configuration             │  │
│  │  - TXDELAY, TXTAIL, P, SLOTTIME   │  │
│  │  - Flow control setup             │  │
│  └───────────────────────────────────┘  │
│              ↕                           │
│  ┌───────────────────────────────────┐  │
│  │  Connection Management            │  │
│  │  - Carrier detection              │  │
│  │  - openConnection() (serial/TCP)  │  │
│  │  - Reconnection                   │  │
│  └───────────────────────────────────┘  │
└─────────────────────────────────────────┘
                  ↕
┌─────────────────────────────────────────┐
│   PhysicalConnection (Abstract)         │
│      ↙               ↘                  │
│  SerialConnection   TCPConnection       │
│  - USB/UART         - Network socket    │
└─────────────────────────────────────────┘
                  ↕
            AX.25 TNC Device
         (Packet Radio Controller)
```

### Component Responsibilities

- **AX25KISSInterface Class**: Main interface managing AX.25 packet radio communication lifecycle including initialization, frame construction, KISS encapsulation, flow control, and error recovery.

- **AX.25 Frame Builder**: Constructs proper AX.25 frames with encoded callsigns, SSIDs, control field (UI frame 0x03), protocol ID (no layer 3, 0xF0), and data payload. Handles callsign padding and bit-shifting encoding per AX.25 specification.

- **AX.25 Frame Parser**: Validates received AX.25 frames, checks minimum header size (16 bytes), extracts payload data by skipping header fields, and forwards to Transport layer.

- **KISS Protocol Layer**: Encapsulates AX.25 frames in KISS framing (FEND delimiters, CMD_DATA, escape sequences). Decodes incoming KISS frames extracting commands (CMD_DATA, CMD_READY) and frame data.

- **Flow Control Manager**: Coordinates transmission timing with TNC using CMD_READY signaling, queues packets when device busy, releases on ready signal, implements timeout fallback for reliability.

- **Device Configuration**: Sends KISS configuration commands during initialization setting radio parameters (preamble, tail, persistence, slot time) and flow control enablement.

- **Connection Manager**: Abstracts physical connectivity (serial or TCP), handles carrier type detection, opens appropriate connection type, monitors connection health, implements automatic reconnection.

## Key Classes

### AX25KISSInterface

**Purpose**: Provides AX.25 packet radio communication with TNCs over KISS protocol using serial or TCP connections.

**Responsibilities**:
- Construct AX.25 frames with proper callsign encoding and header fields
- Encode source and destination callsigns with SSIDs per AX.25 specification
- Encapsulate AX.25 frames in KISS protocol framing
- Decode received KISS frames and extract AX.25 payloads
- Validate AX.25 frame structure (minimum header size, field format)
- Configure TNC devices with radio parameters via KISS commands
- Manage flow control for coordinated packet transmission
- Monitor connection health and automatically reconnect on failures
- Support both serial (USB/UART) and TCP network connections

**Key Methods**:
- `constructor(config)`: Create interface with validated configuration
- `performInitialization()`: Async initialization opening connection
- `detectCarrierType(explicitCarrier)`: Determine serial vs TCP from configuration
- `openConnection()`: Establish physical connection based on carrier type
- `openSerialConnection()`: Open serial port to TNC hardware
- `openTCPConnection()`: Open TCP socket to remote TNC
- `configureDevice()`: Send KISS configuration commands to TNC
- `setPreamble(ms)`, `setTxTail(ms)`, `setPersistence(val)`, `setSlotTime(ms)`: Configure radio parameters
- `setFlowControl(enabled)`: Enable flow control
- `processOutgoing(data)`: Build AX.25 frame, encode with KISS, transmit
- `processIncoming(data)`: Parse AX.25 frame, extract payload, forward to Transport
- `handleKissData(chunk)`: KISS protocol state machine parser
- `escapeKissData(data)`: Apply KISS byte-stuffing escape sequences
- `queue(data)`: Queue packet for later transmission
- `processQueue()`: Dequeue and transmit next packet
- `reconnect()`: Attempt automatic reconnection with backoff
- `detach()`: Gracefully close connection and cleanup resources

**Key Properties**:
- `carrierType`: Connection type ('serial' or 'tcp')
- `serialPort`: Serial device path (serial carrier)
- `serialSpeed`: Baud rate (serial carrier)
- `host`, `port`: Network address (TCP carrier)
- `connection`: PhysicalConnection instance (SerialConnection or TCPConnection)
- `srcCall`: Source callsign (Buffer)
- `srcSsid`: Source SSID (0-15)
- `dstCall`: Destination callsign (Buffer, default: 'APZRNS')
- `dstSsid`: Destination SSID (0-15, default: 0)
- `online`: Boolean indicating interface operational status
- `interfaceReady`: Boolean indicating TNC ready for transmission
- `flowControl`: Boolean enabling flow control
- `packetQueue`: Array of queued packets
- `preamble`, `txtail`, `persistence`, `slottime`: Radio parameters
- `kissState`: KISS parser state machine
- `hwMtu`: Hardware MTU (564 bytes)
- `bitrate`: Estimated bitrate (1200 default)

**Lifecycle**: Created → Carrier Detected → Connection Opened → Device Configured → Interface Ready → Processing Frames → Disconnected (Auto-reconnect) → Detached

### AX25 (Protocol Constants)

**Purpose**: Defines AX.25 protocol constants for frame construction and validation.

**Frame Constants**:
- `PID_NOLAYER3` (0xF0): Protocol ID indicating no layer 3 protocol
- `CTRL_UI` (0x03): Control field for Unnumbered Information frames
- `HEADER_SIZE` (16 bytes): AX.25 header size (7 dest + 7 src + 1 ctrl + 1 pid)
- `CRC_CORRECT`: Correct CRC value (not used in this implementation)

**Frame Structure**:
```
┌────────────────┬────────────────┬──────┬──────┬─────────┐
│ Destination    │ Source         │ CTRL │ PID  │ Data    │
│ Address (7B)   │ Address (7B)   │ (1B) │ (1B) │ (var)   │
└────────────────┴────────────────┴──────┴──────┴─────────┘
```

**Address Field Encoding**:
- 6 bytes: Callsign (ASCII left-shifted by 1 bit, padded with 0x20)
- 1 byte: SSID (0x60 | (SSID << 1) | address_end_bit)

### KISS (Protocol Constants)

**Purpose**: Defines KISS protocol constants for frame delimiting and commands (same as KISSInterface).

**Frame Delimiters**:
- `FEND` (0xC0): Frame End marker
- `FESC` (0xDB): Frame Escape marker
- `TFEND` (0xDC): Transposed FEND
- `TFESC` (0xDD): Transposed FESC

**Commands**:
- `CMD_DATA` (0x00): Data frame
- `CMD_TXDELAY` (0x01): Set preamble time
- `CMD_P` (0x02): Set persistence
- `CMD_SLOTTIME` (0x03): Set slot time
- `CMD_TXTAIL` (0x04): Set tail time
- `CMD_READY` (0x0F): Flow control ready signal

## Data Flow

### AX.25 Frame Format

![AX.25 Frame Format](Interfaces/ax25_frame_format.png)

Complete AX.25 UI frame structure with callsign encoding:

**Destination Address (7 bytes)**:
1. Callsign bytes 1-6: ASCII characters left-shifted by 1 bit
2. Padding: Space (0x20) left-shifted if callsign < 6 chars
3. SSID byte: `0x60 | (SSID << 1)` where SSID is 0-15

**Source Address (7 bytes)**:
1. Callsign bytes 1-6: ASCII characters left-shifted by 1 bit
2. Padding: Space (0x20) left-shifted if callsign < 6 chars
3. SSID byte: `0x60 | (SSID << 1) | 0x01` (address-end bit set)

**Control Field (1 byte)**:
- `0x03`: UI (Unnumbered Information) frame type

**Protocol ID (1 byte)**:
- `0xF0`: No layer 3 protocol

**Data Payload (variable)**:
- User data up to 564 bytes (hwMtu)

**Example Callsign Encoding**:
```
Callsign: "N0CALL"
SSID: 5

Encoded bytes:
'N' (0x4E) << 1 = 0x9C
'0' (0x30) << 1 = 0x60
'C' (0x43) << 1 = 0x86
'A' (0x41) << 1 = 0x82
'L' (0x4C) << 1 = 0x98
'L' (0x4C) << 1 = 0x98
SSID: 0x60 | (5 << 1) = 0x6A (destination)
      0x60 | (5 << 1) | 0x01 = 0x6B (source with end bit)
```

**Short Callsign Padding**:
```
Callsign: "KE0"
SSID: 0

Encoded bytes:
'K' (0x4B) << 1 = 0x96
'E' (0x45) << 1 = 0x8A
'0' (0x30) << 1 = 0x60
' ' (0x20) << 1 = 0x40  (padding)
' ' (0x20) << 1 = 0x40  (padding)
' ' (0x20) << 1 = 0x40  (padding)
SSID: 0x60 | (0 << 1) = 0x60
```

### Complete Frame Construction

![AX.25 Data Flow](Interfaces/ax25_data_flow.png)

**Outbound Data Path**:

1. **Data Reception**: Transport calls `processOutgoing(data)` with packet
2. **Interface Ready Check**: Check `interfaceReady` flag
   - If ready: Proceed to frame construction
   - If not ready: Queue packet, wait for CMD_READY

3. **AX.25 Frame Building**:
   - Encode destination callsign (6 bytes + 1 SSID byte)
   - Encode source callsign (6 bytes + 1 SSID byte with end bit)
   - Add control field: 0x03 (UI frame)
   - Add protocol ID: 0xF0 (no layer 3)
   - Append data payload
   - Complete frame: 16 byte header + data

4. **KISS Encapsulation**:
   - Apply KISS escape sequences to AX.25 frame
   - Wrap with KISS frame markers: FEND + CMD_DATA + escaped_frame + FEND

5. **Transmission**:
   - Write KISS frame to connection (serial or TCP)
   - Update statistics counter (txb)
   - Lock interface if flow control enabled

6. **Flow Control** (if enabled):
   - Wait for CMD_READY from TNC
   - On ready: Process queued packets
   - On timeout: Force unlock after 5 seconds

**Inbound Data Path**:

1. **Connection Event**: PhysicalConnection emits `'data'` with raw bytes
2. **KISS Parser**: State machine processes each byte
   - FEND: Mark frame start/end
   - FESC: Set escape flag
   - Data: Accumulate in buffer with unescaping

3. **Frame Complete**: When FEND received in frame
   - Check command byte
   - CMD_DATA: Extract AX.25 frame
   - CMD_READY: Call processQueue()

4. **AX.25 Frame Validation**:
   - Verify minimum header size (16 bytes)
   - Parse destination address (7 bytes)
   - Parse source address (7 bytes)
   - Read control field (1 byte)
   - Read protocol ID (1 byte)

5. **Payload Extraction**:
   - Skip 16 byte header
   - Extract remaining data as payload
   - Forward to Transport layer via `processIncoming()`

**State Machine**:
- `kissState.inFrame`: Inside KISS frame boundaries
- `kissState.escape`: Next byte should be unescaped
- `kissState.command`: Current frame command type
- `kissState.dataBuffer`: Accumulated frame data
- `kissState.lastReadMs`: Timestamp for timeout detection

## Lifecycle

### Initialization Phase

**Step 1: Construction**
```typescript
const config = {
  name: "ax25_vhf",
  carrier: "serial",          // or "tcp", or auto-detected
  serialport: "/dev/ttyUSB0", // for serial
  speed: 9600,
  // OR
  host: "localhost",          // for TCP
  port: 8001,
  // AX.25 parameters
  callsign: "N0CALL",         // Source callsign
  ssid: 5,                    // Source SSID (0-15)
  // Radio parameters
  flow_control: true,
  preamble: 350,
  txtail: 20,
  persistence: 64,
  slottime: 20
};
const ax25 = new AX25KISSInterface(config);
```
- Validates configuration parameters
- Validates callsign format (3-6 characters)
- Validates SSID range (0-15)
- Initializes source/destination addresses
- Sets default destination: APZRNS SSID 0
- Initializes KISS state machine
- Sets radio parameters

**Step 2: Carrier Detection**
```typescript
detectCarrierType(explicitCarrier): 'tcp' | 'serial' {
  // Check explicit specification
  if (explicitCarrier) validate and return
  
  // Check for serial configuration
  if (serialPort or serialSpeed) return 'serial'
  
  // Check for TCP configuration
  if (host or numeric port) return 'tcp'
  
  // Detect ambiguous configuration
  if (both serial and TCP) throw error
  
  // Default to TCP if unclear
  return 'tcp'
}
```

**Step 3: Async Initialization**
```typescript
await ax25.initialize();  // Calls performInitialization()
```
- Calls `openConnection()` based on carrier type
- **Serial**: `openSerialConnection()` creates SerialConnection
- **TCP**: `openTCPConnection()` creates TCPConnection
- Sets up event handlers for data, disconnect, errors
- Calls `configureDevice()` to initialize TNC

**Step 4: Device Configuration**
```typescript
async configureDevice(): Promise<void> {
  await sleep(2000);  // Allow TNC boot time
  this.online = true;
  
  // Send KISS configuration commands with delays
  await this.setPreamble(this.preamble);
  await sleep(10);
  await this.setTxTail(this.txtail);
  await sleep(10);
  await this.setPersistence(this.persistence);
  await sleep(10);
  await this.setSlotTime(this.slottime);
  await sleep(10);
  await this.setFlowControl(this.flowControl);
  
  this.interfaceReady = true;
}
```
- Wait 2 seconds for TNC initialization
- Mark interface online
- Send configuration commands sequentially with delays
- Set interface ready for transmission

### Operation Phase

**Normal Frame Processing**:
- Transport calls `processOutgoing()` for transmissions
- AX.25 frame constructed with callsign headers
- KISS encapsulation applied
- Flow control coordinates transmission timing
- PhysicalConnection emits `'data'` events for reception
- KISS parser extracts frames
- AX.25 headers validated and stripped
- Payloads forwarded to Transport

**AX.25 Frame Construction**:
```typescript
processOutgoing(data: Buffer): void {
  if (!this.online || !this.interfaceReady) {
    this.queue(data);
    return;
  }
  
  // Build destination address (7 bytes)
  const dstAddr = [];
  for (let i = 0; i < 6; i++) {
    dstAddr.push((this.dstCall[i] || 0x20) << 1);
  }
  dstAddr.push(0x60 | (this.dstSsid << 1));
  
  // Build source address (7 bytes)
  const srcAddr = [];
  for (let i = 0; i < 6; i++) {
    srcAddr.push((this.srcCall[i] || 0x20) << 1);
  }
  srcAddr.push(0x60 | (this.srcSsid << 1) | 0x01);  // End bit
  
  // Complete AX.25 frame
  const ax25Frame = Buffer.concat([
    Buffer.from(dstAddr),
    Buffer.from(srcAddr),
    Buffer.from([AX25.CTRL_UI]),
    Buffer.from([AX25.PID_NOLAYER3]),
    data
  ]);
  
  // KISS encapsulation
  const kissFrame = Buffer.concat([
    Buffer.from([KISS.FEND, 0x00]),
    this.escapeKissData(ax25Frame),
    Buffer.from([KISS.FEND])
  ]);
  
  this.connection.write(kissFrame);
  this.txb += data.length;
}
```

**Frame Reception and Parsing**:
```typescript
handleKissData(chunk: Buffer): void {
  for (const byte of chunk) {
    if (byte === KISS.FEND) {
      if (this.kissState.inFrame && this.kissState.command === KISS.CMD_DATA) {
        // Frame complete - process AX.25 frame
        const frame = Buffer.from(this.kissState.dataBuffer);
        if (frame.length > AX25.HEADER_SIZE) {
          const payload = frame.subarray(AX25.HEADER_SIZE);
          this.processIncoming(payload);
        }
      }
      // Start new frame
      this.kissState.inFrame = true;
      this.kissState.dataBuffer = [];
      this.kissState.command = KISS.CMD_UNKNOWN;
    } else if (this.kissState.inFrame) {
      if (this.kissState.dataBuffer.length === 0) {
        this.kissState.command = byte & 0x0F;
      } else if (this.kissState.command === KISS.CMD_DATA) {
        // Handle escaping and add to buffer
        // ... escape processing ...
      }
    }
  }
}
```

**Error Handling**:
- Connection errors: Set `online=false`, trigger reconnection
- Parse errors: Reset state machine, continue processing
- Invalid frames: Discard, log warning
- Timeout: Clear stale partial frames

### Cleanup Phase

**Detachment Process**:
```typescript
await ax25.detach();
```

**Step 1: Stop Operations**
- Set `online=false` to stop processing
- Set `interfaceReady=false` to prevent transmission

**Step 2: Close Connection**
- Remove all event handlers
- Call `connection.close()`
- Handle any errors during closure
- Set `connection=undefined`

**Step 3: Cleanup State**
- Clear packet queue
- Reset KISS state machine
- Clear partial frame buffers
- Release resources

## Key Features

### Feature 1: AX.25 Callsign Addressing

**Description**: Proper AX.25 callsign encoding with SSID support enables compatibility with amateur radio packet networks and compliance with addressing standards.

**How It Works**:
- Callsigns stored as ASCII strings (3-6 characters)
- SSIDs provide multiple addresses per callsign (0-15)
- Encoding: ASCII left-shifted 1 bit, padded with spaces
- SSID byte: `0x60 | (SSID << 1)` with address-end bit
- Source address marked with 0x01 end bit
- Destination defaults to APZRNS (Reticulum application ID)

**Benefits**:
- Standard AX.25 addressing format
- Compatible with packet radio infrastructure
- Multiple stations per callsign (via SSID)
- Recognizable by amateur radio software
- Proper digipeater path support (future)

**Example**:
```typescript
const ax25 = new AX25KISSInterface({
  name: "packet_vhf",
  callsign: "N0CALL",     // Source callsign
  ssid: 5,                 // Source SSID
  serialport: "/dev/ttyUSB0",
  speed: 9600
});

// Frames transmitted with:
// Source: N0CALL-5
// Destination: APZRNS-0 (default Reticulum identifier)

// Encoding:
// N0CALL-5: [0x9C, 0x60, 0x86, 0x82, 0x98, 0x98, 0x6B]
// APZRNS-0: [0x82, 0xA0, 0xB4, 0xA4, 0x9C, 0xA6, 0x60]
```

### Feature 2: Complete AX.25 Frame Construction

**Description**: Builds proper AX.25 UI frames with complete headers including destination address, source address, control field, and protocol ID for compatibility with packet radio standards.

**Frame Components**:
- **Destination Address**: 7 bytes (callsign + SSID)
- **Source Address**: 7 bytes (callsign + SSID + end bit)
- **Control Field**: 0x03 (UI frame - connectionless)
- **Protocol ID**: 0xF0 (no layer 3 protocol)
- **Data**: Variable length payload

**How It Works**:
- Encode destination callsign with SSID
- Encode source callsign with SSID and address-end bit
- Add UI control field for connectionless operation
- Add PID indicating no layer 3 protocol
- Append user data payload
- Total header: 16 bytes before payload

**Benefits**:
- Standard AX.25 frame format
- Compatible with packet radio decoders
- Recognizable by protocol analyzers
- Supports future extensions (digipeaters)
- Proper connectionless operation

**Example**:
```typescript
// Frame construction for "Hello, Packet!"
// 
// Destination: APZRNS-0 (7 bytes)
// Source: N0CALL-5 (7 bytes)
// Control: 0x03 (1 byte)
// PID: 0xF0 (1 byte)
// Data: "Hello, Packet!" (15 bytes)
// 
// Total: 30 bytes (16 header + 14 data)
//
// Frame breakdown:
// [0x82, 0xA0, 0xB4, 0xA4, 0x9C, 0xA6, 0x60] - Destination APZRNS-0
// [0x9C, 0x60, 0x86, 0x82, 0x98, 0x98, 0x6B] - Source N0CALL-5
// [0x03]                                      - Control (UI)
// [0xF0]                                      - PID (No Layer 3)
// [0x48, 0x65, 0x6C, 0x6C, 0x6F, ...]       - "Hello, Packet!"
```

### Feature 3: KISS Protocol Integration

**Description**: Encapsulates AX.25 frames in KISS protocol framing with proper escape sequences, enabling communication with KISS TNCs while maintaining AX.25 frame structure.

**How It Works**:
- Build AX.25 frame (16 byte header + data)
- Apply KISS escape sequences to entire frame
- Wrap with KISS frame markers (FEND + CMD_DATA + data + FEND)
- TNC receives KISS frame and transmits AX.25 over radio
- Received AX.25 frames delivered via KISS protocol
- Parse KISS frame, extract AX.25, strip header, forward payload

**Benefits**:
- Standard KISS TNC compatibility
- Byte-stuffing prevents false frame boundaries
- Simple TNC interface protocol
- Works with hardware and software TNCs
- Minimal protocol overhead

**Example**:
```typescript
// AX.25 frame: [header(16) + data(N)]
// KISS escaping: Replace 0xC0 and 0xDB
// KISS frame: [0xC0, 0x00, escaped_ax25_frame, 0xC0]
//              FEND  DATA  frame                FEND
//
// If AX.25 frame contains 0xC0:
// [... 0x01, 0xC0, 0x02 ...] → [... 0x01, 0xDB, 0xDC, 0x02 ...]
//                                        FESC  TFEND
```

### Feature 4: Frame Validation and Header Extraction

**Description**: Validates received AX.25 frames for proper structure and extracts payloads by stripping 16-byte headers, ensuring only valid data reaches Transport layer.

**How It Works**:
- Receive complete KISS frame from parser
- Extract command (must be CMD_DATA)
- Check frame length (minimum 16 bytes for header)
- Validate frame structure (future: CRC, address validation)
- Extract payload by skipping first 16 bytes
- Forward payload to Transport layer

**Benefits**:
- Filters malformed frames
- Prevents Transport layer corruption
- Automatic header stripping
- Correct payload extraction
- Protection against protocol errors

**Example**:
```typescript
handleKissData(chunk: Buffer): void {
  // ... KISS parsing ...
  
  if (command === KISS.CMD_DATA && frame.length > AX25.HEADER_SIZE) {
    // Frame: [dst(7) + src(7) + ctrl(1) + pid(1) + data(N)]
    // Extract: data(N) only
    const payload = frame.subarray(AX25.HEADER_SIZE);
    this.processIncoming(payload);  // Forward to Transport
  } else if (frame.length <= AX25.HEADER_SIZE) {
    // Discard undersized frame (no payload)
    rnsLog("AX.25 frame too short", LogLevel.WARNING);
  }
}
```

### Feature 5: Flow Control with AX.25 Integration

**Description**: Coordinates transmission timing with TNC using KISS flow control while properly handling AX.25 frame construction and queuing.

**How It Works**:
- Check interface ready before frame construction
- If not ready: Queue raw payload (not AX.25 frame)
- When ready signal received: Dequeue, build AX.25 frame, transmit
- Avoids duplicate frame construction for queued packets
- Timeout fallback ensures progress

**Benefits**:
- Efficient queue management (raw data, not frames)
- Proper AX.25 headers on all transmissions
- No buffer overruns
- Coordinated with TNC capabilities
- Automatic retry on timeout

**Example**:
```typescript
processOutgoing(data: Buffer): void {
  if (this.interfaceReady) {
    // Build AX.25 frame, encode KISS, transmit
    const ax25Frame = this.buildAX25Frame(data);
    const kissFrame = this.encodeKISS(ax25Frame);
    this.connection.write(kissFrame);
    
    if (this.flowControl) {
      this.interfaceReady = false;
      // Wait for CMD_READY
    }
  } else {
    // Queue raw data (not frame)
    this.queue(data);
  }
}

processQueue(): void {
  if (this.packetQueue.length > 0) {
    const data = this.packetQueue.shift();
    this.interfaceReady = true;
    this.processOutgoing(data);  // Builds fresh AX.25 frame
  } else {
    this.interfaceReady = true;
  }
}
```

### Feature 6: Automatic Carrier Detection

**Description**: Detects serial vs TCP connection from configuration parameters, validating consistency and providing clear error messages for ambiguous configurations.

**How It Works**:
- Check explicit `carrier` parameter first
- Detect serial: `serialport`, `serialSpeed` present
- Detect TCP: `host` present or numeric port
- Validate no conflicting parameters (serial + TCP)
- Default to TCP if unclear
- Throw descriptive errors for ambiguities

**Benefits**:
- Simplified configuration
- Prevents configuration errors
- Clear error messages
- Flexible deployment
- Supports both connection types

**Example**:
```typescript
// Serial auto-detected
const serial = new AX25KISSInterface({
  name: "ax25_serial",
  callsign: "N0CALL",
  ssid: 0,
  serialport: "/dev/ttyUSB0",  // Serial detected
  speed: 9600
});

// TCP auto-detected
const tcp = new AX25KISSInterface({
  name: "ax25_tcp",
  callsign: "N0CALL",
  ssid: 0,
  host: "localhost",  // TCP detected
  port: 8001
});

// Ambiguous - throws error
const ambiguous = new AX25KISSInterface({
  name: "ax25_error",
  callsign: "N0CALL",
  ssid: 0,
  serialport: "/dev/ttyUSB0",  // Serial indicator
  host: "localhost"             // TCP indicator
  // Error: Ambiguous configuration
});
```

## Performance Characteristics

### Throughput

**Theoretical Maximum**:
- Limited by radio link (typically 1200-9600 baud packet radio)
- 1200 baud AFSK: ~120 bytes/sec
- 9600 baud FSK: ~960 bytes/sec

**AX.25 Overhead**:
- Header: 16 bytes per frame
- Control + PID: 2 bytes
- Addresses: 14 bytes (2 × 7 byte addresses)
- Percentage: 16/(16+data) overhead
- At 100 byte payload: 13.8% overhead
- At 564 byte payload (MTU): 2.8% overhead

**KISS Overhead**:
- Frame markers: 2 bytes (FEND)
- Command: 1 byte
- Escape overhead: ~1-2% average
- Combined: ~3-5 bytes per frame

**Effective Throughput**:
- 1200 baud, 100 byte frames: ~85 bytes/sec effective (~680 bps)
- 1200 baud, 564 byte frames: ~110 bytes/sec effective (~880 bps)
- Larger frames significantly more efficient

### Latency

**Frame Latency Components**:
- Queue wait: Variable (flow control dependent)
- Preamble: 200-500ms (TNC key-up time)
- Header transmission: 133ms @ 1200 baud (16 bytes)
- Data transmission: Variable (data_size / bitrate)
- Tail time: 10-50ms

**Example (1200 baud, 100 byte payload)**:
- Preamble: 350ms
- Header: 133ms (16 bytes)
- Data: 833ms (100 bytes)
- Tail: 20ms
- Total: ~1.34 seconds per frame

**Processing Latency**:
- AX.25 frame construction: < 1ms
- KISS encoding: < 1ms
- Frame parsing: < 1ms per frame
- Total processing: Negligible vs radio latency

### CPU Usage

**Frame Construction**:
- Callsign encoding: O(1) (fixed 6 bytes)
- Address building: O(1) (fixed 14 bytes)
- Buffer concatenation: O(n) (data size)
- Overall: Linear with payload size

**Frame Parsing**:
- KISS state machine: O(1) per byte
- Header validation: O(1)
- Payload extraction: O(1) (slice operation)
- Overall: Linear with frame size

**CPU Load**:
- Very low (< 1% typical)
- Event-driven architecture
- Efficient buffer operations
- Suitable for embedded systems

### Memory Usage

**Static Allocation**:
- AX25KISSInterface instance: ~3KB
- PhysicalConnection: ~2-3KB
- State machine: ~200 bytes
- Total: ~6KB

**Dynamic Allocation**:
- KISS data buffer: 0 - (HW_MTU + HEADER_SIZE) bytes
- Packet queue: N packets (configurable)
- Frame buffers: Transient, GC'd quickly

**Typical Memory**:
- Idle: ~6KB
- Active (10 queued packets): ~12KB
- Peak: Bounded by queue depth

## Use Cases

### Amateur Radio Packet Networks

Connect to existing amateur radio packet infrastructure.

**Configuration**:
```typescript
const packetRadio = new AX25KISSInterface({
  name: "packet_vhf",
  callsign: "N0CALL",           // Your amateur radio callsign
  ssid: 5,                       // Node SSID
  serialport: "/dev/ttyUSB0",
  speed: 9600,
  flow_control: true,
  preamble: 350,                 // Standard for 1200 baud AFSK
  txtail: 20,
  persistence: 64,               // CSMA for shared channel
  slottime: 20
});

// Integrates with existing packet BBS, mailbox systems, etc.
```

### APRS Network Integration

Interface with APRS (Automatic Packet Reporting System) infrastructure.

**Considerations**:
- APRS uses AX.25 UI frames (supported)
- Typical destination: APRS (or specific application IDs)
- Beacons important for network presence
- Standard APRS frequencies (144.390 MHz North America)

**Configuration**:
```typescript
const aprs = new AX25KISSInterface({
  name: "aprs_node",
  callsign: "N0CALL",
  ssid: 10,                      // SSID 10 common for internet gateways
  serialport: "/dev/ttyUSB0",
  speed: 9600
});

// Reticulum frames appear as standard packet traffic
// Compatible with APRS digipeaters and gateways
```

### Cross-Band Packet Repeaters

Connect multiple bands or frequencies through Reticulum.

**Topology**:
```
VHF Radio (144 MHz) ←→ AX25KISS ←→ Reticulum ←→ AX25KISS ←→ UHF Radio (440 MHz)
```

**Configuration**:
```typescript
// VHF interface
const vhf = new AX25KISSInterface({
  name: "repeater_vhf",
  callsign: "N0CALL",
  ssid: 1,
  serialport: "/dev/ttyUSB0",
  speed: 9600
});

// UHF interface
const uhf = new AX25KISSInterface({
  name: "repeater_uhf",
  callsign: "N0CALL",
  ssid: 2,
  serialport: "/dev/ttyUSB1",
  speed: 9600
});

// Reticulum automatically bridges between interfaces
```

### Emergency Communications Networks

Deploy resilient networks for emergency response.

**Features**:
- AX.25 widely known in emergency comms
- Works with existing amateur radio equipment
- No internet dependency
- Long range with proper antennas
- Can integrate with ARES/RACES infrastructure

**Configuration**:
```typescript
const emergency = new AX25KISSInterface({
  name: "emcomm",
  callsign: "N0CALL",
  ssid: 7,                       // SSID 7 for portable/emergency
  serialport: "/dev/ttyUSB0",
  speed: 1200,                   // Robust 1200 baud for difficult conditions
  flow_control: true,
  preamble: 500,                 // Longer for marginal conditions
  txtail: 30,
  persistence: 64,
  slottime: 30
});
```

### Software TNC Integration

Use with software TNCs for soundcard-based packet radio.

**Software TNCs**:
- **Direwolf**: Popular for Raspberry Pi and Linux
- **UZ7HO**: Windows soundcard modem
- **AGWPE**: Windows packet engine

**Direwolf Configuration**:
```typescript
const direwolf = new AX25KISSInterface({
  name: "direwolf_vhf",
  callsign: "N0CALL",
  ssid: 0,
  host: "localhost",
  port: 8001,                    // Direwolf KISS TCP port
  flow_control: false,           // Direwolf typically doesn't use
  preamble: 200,                 // Software TNCs need less
  txtail: 10,
  persistence: 255,              // Let direwolf handle CSMA
  slottime: 10
});
```

## Best Practices

### Callsign Configuration

**Use Valid Amateur Radio Callsigns**:
```typescript
// Valid callsigns (3-6 characters)
callsign: "KE0XYZ"    // ✓ Valid
callsign: "N0C"       // ✓ Valid (3 chars minimum)
callsign: "W1AW"      // ✓ Valid
callsign: "AB"        // ✗ Invalid (too short)
callsign: "TOOLONG"   // ✗ Invalid (too long)
```

**SSID Usage**:
```typescript
// SSID conventions (not enforced, but standard practice)
ssid: 0,    // Primary station
ssid: 1,    // Packet node
ssid: 2,    // Packet node
ssid: 5,    // Packet node, alternate
ssid: 7,    // Portable/emergency
ssid: 8,    // Mobile station
ssid: 9,    // Mobile station
ssid: 10,   // Internet gateway
ssid: 15,   // Generic additional station
```

**Regulatory Compliance**:
- Use your assigned amateur radio callsign
- Comply with identification requirements
- Follow band plan restrictions
- Observe power limits
- Encryption prohibited on amateur bands (varies by country)

### Frame Size Optimization

**Prefer Larger Frames**:
```typescript
// AX.25 overhead: 16 bytes per frame
// Small frames: High overhead percentage
// Large frames: Low overhead percentage

// Example overhead:
// 50 byte payload:  16/66 = 24.2% overhead
// 200 byte payload: 16/216 = 7.4% overhead
// 564 byte payload: 16/580 = 2.8% overhead (optimal)

// Let Reticulum handle fragmentation at hwMtu (564)
// Don't manually split into smaller frames
```

### Radio Parameter Tuning

**Preamble Time**:
```typescript
// Tune based on modulation and conditions
preamble: 200,   // Minimum for good conditions
preamble: 350,   // Standard for 1200 baud AFSK
preamble: 500,   // Marginal conditions, SSB
preamble: 800,   // Very poor conditions

// Test: Monitor frame success rate
// Increase if many frames not decoded at receiver
// Decrease to improve efficiency if conditions good
```

**TX Tail**:
```typescript
// Ensure complete transmission
txtail: 10,   // Minimum
txtail: 20,   // Standard
txtail: 30,   // Conservative

// Too short: Frame truncation
// Too long: Holds channel unnecessarily
```

**CSMA Parameters**:
```typescript
// Busy shared channel (many stations)
persistence: 32,   // Very conservative
slottime: 100,     // Longer backoff

// Moderate traffic
persistence: 64,   // Standard
slottime: 20,      // Standard

// Light traffic or point-to-point
persistence: 255,  // Always transmit
slottime: 10,      // Minimal delay
```

### Flow Control

**Enable for Hardware TNCs**:
```typescript
flow_control: true,           // Recommended for hardware TNCs
flowControlTimeout: 5          // Timeout fallback

// Benefits:
// - Prevents buffer overruns
// - Optimal throughput
// - No packet loss
```

**Disable for Software TNCs**:
```typescript
flow_control: false            // Typical for software TNCs

// Software TNCs often don't implement CMD_READY
// Will work but may timeout frequently if enabled
```

### Connection Management

**Monitor Connection State**:
```typescript
ax25.connection?.on('connect', () => {
  console.log("AX.25 TNC connected");
});

ax25.connection?.on('disconnect', () => {
  console.warn("TNC disconnected, auto-reconnecting...");
});

// Check online status
if (!ax25.online) {
  console.warn("AX.25 interface offline");
}
```

**Handle Initialization Failures**:
```typescript
try {
  await ax25.initialize();
} catch (error) {
  console.error("AX.25 initialization failed:", error);
  // Check:
  // - Callsign valid (3-6 chars)
  // - SSID in range (0-15)
  // - Port name correct
  // - TNC powered and connected
  // - Permissions (Linux: dialout group)
}
```

### Testing and Debugging

**Verify Callsign Encoding**:
```typescript
// Enable debug logging to see encoded addresses
// Should match AX.25 spec:
// - ASCII left-shifted 1 bit
// - Padded with spaces (0x20 << 1 = 0x40)
// - SSID byte: 0x60 | (SSID << 1)
```

**Monitor Frame Structure**:
```bash
# Use packet sniffer to verify frames
# Should see:
# - 7 byte destination address
# - 7 byte source address
# - 0x03 control (UI)
# - 0xF0 PID (no layer 3)
# - Data payload
```

**Test with Standard Packet Software**:
```
# Verify compatibility with:
# - APRS clients (Xastir, APRSIS32)
# - Packet BBS systems
# - Terminal programs (Outpost, Packet)

# Your frames should decode properly in these tools
```

### Deployment Considerations

**Document Station Configuration**:
```typescript
/**
 * AX.25 Packet Station Configuration
 * 
 * Station: N0CALL-5
 * Frequency: 145.710 MHz
 * Modulation: 1200 baud AFSK
 * Radio: Kenwood TM-281A
 * TNC: Kantronics KPC-3 Plus
 * 
 * Settings optimized for:
 * - Shared channel operation
 * - Moderate traffic
 * - Good signal conditions
 * 
 * Tested: 2026-01-24
 */
```

**Frequency Coordination**:
- Use designated packet frequencies
- Check local band plan
- Coordinate with frequency coordinator
- Avoid interference with repeaters
- Monitor before transmitting

**Power and Antenna**:
- Use minimum necessary power
- Proper antenna reduces needed power
- Consider local noise environment
- Test range before deployment

## See Also

- [AX25KISS Interface Reference](Interface_AX25KISS_Reference.md) - Complete API documentation
- [KISS Interface Summary](Interface_KISS_Summary.md) - KISS protocol without AX.25
- [Serial Interface Summary](Interface_Serial_Summary.md) - Raw serial with HDLC framing
- [Interface Base Reference](Interface_Base_Reference.md) - Common interface functionality
- [Transport Summary](Transport_Summary.md) - Reticulum routing and transport layer
- AX.25 Protocol Specification: [AX25.2.2](http://www.ax25.net/AX25.2.2-Jul%2098-2.pdf)
- KISS Protocol Specification: [KISS TNC](http://www.ax25.net/kiss.aspx)
