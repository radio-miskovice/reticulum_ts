# KISS Interface - Summary

## Overview

The KISS Interface provides communication with KISS-compatible Terminal Node Controllers (TNCs) and radio modems over serial or TCP connections. KISS (Keep It Simple, Stupid) is a widely-adopted framing protocol that creates a minimal wrapper around data frames with synchronization markers and escape sequences, enabling simple interfacing between computers and radio modems without complex command interpretation.

The KISSInterface class manages the complete lifecycle of KISS device communication including connection establishment (serial USB/UART or TCP network), device configuration via KISS commands, bidirectional frame encoding/decoding, flow control for efficient transmission coordination, optional beacon transmission for identification, and automatic reconnection on connection failures. It provides a clean abstraction over KISS hardware, presenting a standard interface to Reticulum's Transport layer.

KISS protocol encapsulates data frames with FEND (Frame End, 0xC0) delimiters and uses escape sequences (FESC 0xDB, TFEND 0xDC, TFESC 0xDD) for byte-stuffing. The protocol supports configuration commands for radio parameters (preamble time, tail time, persistence, slot time) and flow control signaling. The interface automatically detects carrier type (serial vs TCP) from configuration, opens appropriate connections, configures devices with optimal parameters, and maintains reliable bidirectional communication.

## Architecture

![KISS Interface Architecture](Interfaces/kiss_architecture.png)

The KISS Interface implements a layered architecture separating protocol concerns from physical connectivity:

```
        Reticulum Transport Layer
                  ↕
┌─────────────────────────────────────────┐
│      KISSInterface Class                │
│  ┌───────────────────────────────────┐  │
│  │  Frame Processing                 │  │
│  │  - processOutgoing(data)          │  │
│  │  - processIncoming(data)          │  │
│  │  - Transport integration          │  │
│  └───────────────────────────────────┘  │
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
│  │  - openPort() (serial or TCP)     │  │
│  │  - Reconnection                   │  │
│  └───────────────────────────────────┘  │
└─────────────────────────────────────────┘
                  ↕
┌─────────────────────────────────────────┐
│   PhysicalConnection (Abstract)         │
│      ↙               ↘                  │
│  SerialConnection   TCPConnection       │
│  - USB/UART         - Network socket    │
│  - Baud rate config - Host/port         │
└─────────────────────────────────────────┘
                  ↕
            KISS TNC Device
              (Radio Modem)
```

### Component Responsibilities

- **KISSInterface Class**: Main interface managing complete KISS protocol lifecycle including initialization, configuration, data flow, and error recovery. Supports both serial and TCP carrier types with automatic detection.

- **KISS Protocol Layer**: Handles frame encoding/decoding with FEND delimiters and escape sequences. Processes KISS commands (CMD_DATA for frames, CMD_READY for flow control, CMD_TXDELAY/TXTAIL/P/SLOTTIME for configuration).

- **Flow Control Manager**: Coordinates transmission timing with TNC device using CMD_READY signaling. Queues packets when device busy, releases on ready signal, implements timeout fallback for non-compliant devices.

- **Device Configuration**: Sends KISS configuration commands during initialization to set optimal radio parameters: preamble time (TXDELAY), tail time (TXTAIL), carrier sense persistence (P), slot time (SLOTTIME), and flow control enablement.

- **Connection Manager**: Abstracts physical connectivity (serial or TCP), handles carrier type detection from configuration, opens appropriate connection type, monitors connection health, implements automatic reconnection with backoff.

- **Beacon Scheduler**: Optional periodic beacon transmission for identification or network presence announcement. Configurable interval and callsign data, integrated with flow control and transmission queue.

## Key Classes

### KISSInterface

**Purpose**: Provides KISS protocol communication with TNCs and radio modems over serial or TCP connections.

**Responsibilities**:
- Detect carrier type (serial or TCP) from configuration
- Open and configure physical connections (serial ports or TCP sockets)
- Encode outgoing data with KISS framing and escape sequences
- Decode incoming KISS frames extracting data and commands
- Configure TNC devices with radio parameters via KISS commands
- Manage flow control for coordinated transmission
- Schedule and transmit optional identification beacons
- Monitor connection health and automatically reconnect on failures
- Integrate with Reticulum Transport layer for bidirectional data flow

**Key Methods**:
- `constructor(config, panicOnInterfaceError)`: Create interface with validated configuration
- `performInitialization()`: Async initialization opening connection
- `detectCarrierType(config)`: Determine serial vs TCP from configuration
- `openPort()`: Establish physical connection based on carrier type
- `openSerialConnection()`: Open serial port with specified parameters
- `openTCPConnection()`: Open TCP socket to remote TNC
- `configureDevice()`: Send KISS configuration commands to TNC
- `setPreamble(ms)`, `setTxTail(ms)`, `setPersistence(val)`, `setSlotTime(ms)`: Configure radio parameters
- `setFlowControl(enabled)`: Enable/disable flow control
- `processOutgoing(data)`: Encode and transmit data with KISS framing
- `processIncoming(data)`: Forward decoded data to Transport layer
- `queue(data)`: Queue packet for later transmission
- `processQueue()`: Dequeue and transmit next packet
- `reconnectPort()`: Attempt automatic reconnection
- `detach()`: Gracefully close connection and cleanup resources

**Key Properties**:
- `carrier`: Carrier type ('serial' or 'tcp')
- `serialport`: Serial port device path (serial carrier)
- `speed`, `databits`, `parity`, `stopbits`: Serial configuration (serial carrier)
- `host`, `port`: Network address (TCP carrier)
- `connection`: PhysicalConnection instance (SerialConnection or TCPConnection)
- `online`: Boolean indicating interface operational status
- `interfaceReady`: Boolean indicating TNC ready to accept transmission
- `flowControl`: Boolean enabling flow control
- `packetQueue`: Array of queued packets awaiting transmission
- `preamble`, `txtail`, `persistence`, `slottime`: Radio parameter values
- `beaconInterval`, `beaconData`: Optional beacon configuration
- `hwMtu`: Hardware MTU in bytes (564)
- `bitrate`: Estimated bitrate (default: 1200 for radio modems)

**Lifecycle**: Created → Carrier Detected → Port Opened → Device Configured → Interface Ready → Processing Data → Disconnected (Auto-reconnect) → Detached

### KISS (Protocol Constants)

**Purpose**: Defines KISS protocol constants for frame delimiting, escaping, and commands.

**Frame Delimiters**:
- `FEND` (0xC0): Frame End marker (start and end of frame)
- `FESC` (0xDB): Frame Escape marker
- `TFEND` (0xDC): Transposed FEND (escaped form of 0xC0)
- `TFESC` (0xDD): Transposed FESC (escaped form of 0xDB)

**Command Bytes**:
- `CMD_DATA` (0x00): Data frame command
- `CMD_TXDELAY` (0x01): Set transmitter keyup delay (preamble)
- `CMD_P` (0x02): Set persistence parameter
- `CMD_SLOTTIME` (0x03): Set slot time
- `CMD_TXTAIL` (0x04): Set transmitter tail time
- `CMD_FULLDUPLEX` (0x05): Set full duplex mode
- `CMD_SETHARDWARE` (0x06): Set hardware-specific parameters
- `CMD_READY` (0x0F): Flow control ready signal
- `CMD_UNKNOWN` (0xFE): Unknown/uninitialized command

**Escape Processing**:
```typescript
// KISS.escape() function
// FEND (0xC0) → FESC + TFEND (0xDB 0xDC)
// FESC (0xDB) → FESC + TFESC (0xDB 0xDD)
```

### PhysicalConnection (Abstract)

**Purpose**: Abstract base class for physical connection types (serial and TCP).

**Implementations**:
- **SerialConnection**: USB/UART serial port connections
- **TCPConnection**: TCP/IP network socket connections

**Common Interface**:
- `open()`: Establish connection
- `close()`: Close connection
- `write(data)`: Send data
- `isConnected()`: Check connection status
- `on(event, handler)`: Register event handlers
- `removeAllListeners()`: Clean up handlers

**Events**:
- `'connect'`: Connection established
- `'disconnect'`: Connection lost
- `'data'`: Data received
- `'error'`: Error occurred

## Data Flow

### KISS Protocol Overview

![KISS Protocol](Interfaces/kiss_protocol.png)

KISS protocol frames consist of FEND delimiters, command byte, and escaped data payload:

```
┌──────┬─────────┬────────────────────────┬──────┐
│ FEND │ Command │  Escaped Payload Data  │ FEND │
│ 0xC0 │ 0x00    │   (variable length)    │ 0xC0 │
└──────┴─────────┴────────────────────────┴──────┘
```

**KISS Command Frame Structure**:
```
┌──────┬─────────┬───────┬──────┐
│ FEND │ Command │ Value │ FEND │
│ 0xC0 │ 0x01-FF │ 0-255 │ 0xC0 │
└──────┴─────────┴───────┴──────┘
```

**Byte-Stuffing Rules**:
- FEND (0xC0) in payload → FESC + TFEND (0xDB 0xDC)
- FESC (0xDB) in payload → FESC + TFESC (0xDB 0xDD)
- All other bytes transmitted unchanged

**Example Data Frame**:
```
Original:  [0x01, 0xC0, 0x02, 0xDB, 0x03]
Escaped:   [0x01, 0xDB, 0xDC, 0x02, 0xDB, 0xDD, 0x03]
Frame:     [0xC0, 0x00, 0x01, 0xDB, 0xDC, 0x02, 0xDB, 0xDD, 0x03, 0xC0]
           FEND  CMD   data  escaped FEND    escaped FESC     FEND
```

### Configuration Command Sequence

![KISS Command Sequence](Interfaces/kiss_command_sequence.png)

**Initialization Command Sequence**:

1. **Set TX Delay (Preamble)**: Time TNC keys transmitter before sending
   ```
   FEND + CMD_TXDELAY + (preamble_ms / 10) + FEND
   ```

2. **Set TX Tail**: Time TNC waits after transmission before unkeying
   ```
   FEND + CMD_TXTAIL + (txtail_ms / 10) + FEND
   ```

3. **Set Persistence**: CSMA persistence parameter (0-255)
   ```
   FEND + CMD_P + persistence_value + FEND
   ```

4. **Set Slot Time**: CSMA slot time interval
   ```
   FEND + CMD_SLOTTIME + (slottime_ms / 10) + FEND
   ```

5. **Enable Flow Control**: Request ready signals from TNC
   ```
   FEND + CMD_READY + 0x01 + FEND
   ```

**Command Values**:
- Time values: Specified in units of 10ms (value * 10 = milliseconds)
- Persistence: 0-255 (255 = always transmit, lower = more conservative)
- All values clamped to 0-255 range

### Transmission Flow with Flow Control

![KISS Data Flow](Interfaces/kiss_data_flow.png)

**Outbound Data Path with Flow Control**:

1. **Data Reception**: Transport calls `processOutgoing(data)`
2. **Ready Check**: Check `interfaceReady` flag
   - **If Ready**: Proceed to transmission
   - **If Not Ready**: Queue packet with `queue(data)`, wait for CMD_READY

3. **Lock Interface** (if flow control enabled):
   - Set `interfaceReady = false`
   - Record `flowControlLocked` timestamp
   - Start flow control timeout (5 seconds)

4. **KISS Encoding**:
   - Apply KISS escape sequences: `KISS.escape(data)`
   - Add frame markers: FEND + CMD_DATA + escaped_data + FEND
   - Write complete frame to connection

5. **Wait for Ready**:
   - TNC transmits data via radio
   - TNC sends CMD_READY frame when ready for next packet
   - On CMD_READY received: `processQueue()` called
   - On timeout: Force unlock and log warning

6. **Process Queue**:
   - If queue not empty: Dequeue next packet, return to step 3
   - If queue empty: Set `interfaceReady = true`, remain idle

**Outbound without Flow Control**:
- Skip ready check and locking steps
- Transmit immediately without coordination
- Risk overrunning TNC buffer capacity

**Inbound Data Path**:

1. **Connection Event**: PhysicalConnection emits `'data'` with raw bytes
2. **KISS Parser**: State machine processes each byte
   - **FEND**: Start new frame or end current frame
   - **FESC**: Set escape flag for next byte
   - **Data**: Add to buffer (unescape if flag set)
   
3. **Frame Complete**: When FEND received in frame
   - Check command byte
   - **CMD_DATA**: Call `processIncoming()` → Transport.inbound()
   - **CMD_READY**: Call `processQueue()` to unlock flow control

4. **Frame Timeout**: Clear stale incomplete frames after timeout period

**State Machine Variables**:
- `inFrame`: Boolean tracking whether inside frame boundaries
- `escape`: Boolean indicating next byte should be unescaped
- `command`: Number storing frame command byte
- `dataBuffer`: Buffer accumulating frame data

### Beacon Transmission

**Beacon Scheduling**:

1. **Configuration**: Set `beaconInterval` (seconds) and `beaconData` (callsign)
2. **Trigger**: First non-beacon transmission sets `firstTx` timestamp
3. **Schedule**: After `beaconInterval` seconds, transmit beacon
4. **Transmission**: Beacon sent via normal `processOutgoing()` flow
5. **Repeat**: Reschedule next beacon after transmission

**Beacon Frame**:
```typescript
// Minimum 15 bytes, padded with zeros
const beaconFrame = Buffer.alloc(Math.max(beaconData.length, 15));
beaconData.copy(beaconFrame);
processOutgoing(beaconFrame);  // Normal KISS framing applied
```

**Purpose**:
- Station identification (amateur radio regulations)
- Network presence announcement
- Link quality monitoring

## Lifecycle

### Initialization Phase

**Step 1: Construction**
```typescript
const config = {
  name: "kiss0",
  carrier: "serial",          // or "tcp", or auto-detected
  serialport: "/dev/ttyUSB0", // for serial
  speed: 115200,
  // OR
  host: "localhost",          // for TCP
  port: 8001,
  // Common options
  flowControl: true,
  preamble: 350,
  txtail: 20,
  persistence: 64,
  slottime: 20,
  idInterval: 600,            // beacon every 10 minutes
  idCallsign: "N0CALL"
};
const kiss = new KISSInterface(config);
```
- Detects carrier type from configuration
- Validates carrier-specific parameters
- Initializes flow control and queue
- Sets radio parameters
- Configures beacon if specified

**Step 2: Carrier Detection**
```typescript
detectCarrierType(config): string {
  // Check explicit carrier
  if (config.carrier) return config.carrier;
  
  // Check for serial indicators
  if (config.serialport || config.speed) return 'serial';
  
  // Check for TCP indicators
  if (config.host) return 'tcp';
  
  // Detect from port format
  if (port includes '/' or 'COM') return 'serial';
  if (port is numeric) return 'tcp';
  
  throw new Error("Cannot auto-detect carrier type");
}
```

**Step 3: Async Initialization**
```typescript
await kiss.initialize();  // Calls performInitialization()
```
- Calls `openPort()` which delegates to carrier-specific method
- **Serial**: `openSerialConnection()` creates SerialConnection
- **TCP**: `openTCPConnection()` creates TCPConnection
- Sets up event handlers for data, disconnect, errors
- Calls `configureDevice()` to initialize TNC

**Step 4: Device Configuration**
```typescript
async configureDevice(): Promise<void> {
  await sleep(2);  // Allow TNC to initialize
  this.online = true;
  
  // Send configuration commands
  this.setPreamble(this.preamble);
  this.setTxTail(this.txtail);
  this.setPersistence(this.persistence);
  this.setSlotTime(this.slottime);
  this.setFlowControl(this.flowControl);
  
  this.interfaceReady = true;
}
```
- Wait brief period for TNC boot
- Mark interface online
- Send KISS configuration commands
- Set interface ready for transmission

### Operation Phase

**Normal Data Flow**:
- Transport layer calls `processOutgoing()` for transmissions
- Flow control coordinates timing with TNC
- Queued packets transmitted when TNC signals ready
- PhysicalConnection emits `'data'` events for reception
- KISS parser decodes frames and forwards to Transport
- Beacons transmitted at configured intervals

**Flow Control Operation**:
```typescript
processOutgoing(data: Buffer): void {
  if (!this.online) return;
  
  if (this.interfaceReady) {
    if (this.flowControl) {
      this.interfaceReady = false;
      this.flowControlLocked = Date.now() / 1000;
      // Set timeout to force unlock after 5 seconds
    }
    
    // Encode and transmit KISS frame
    const frame = KISS.escape(data);
    const kissFrame = [FEND, CMD_DATA, ...frame, FEND];
    this.connection.write(kissFrame);
    this.txb += data.length;
  } else {
    // Interface busy, queue for later
    this.queue(data);
  }
}
```

**Ready Signal Handling**:
```typescript
// In KISS parser
if (command === KISS.CMD_READY) {
  this.processQueue();  // Unlock interface, transmit queued packet
}
```

**State Management**:
- `online`: Interface operational and connected
- `interfaceReady`: TNC ready to accept transmission
- `flowControl`: Flow control enabled
- `flowControlLocked`: Timestamp of last lock
- `packetQueue`: Packets awaiting transmission

**Error Handling**:
- Connection errors: Set `online=false`, trigger reconnection
- Parse errors: Reset state, log warning, continue
- Timeout: Force unlock flow control, log warning
- Write failures: Log error, set `online=false`

### Cleanup Phase

**Detachment Process**:
```typescript
await kiss.detach();
```

**Step 1: Stop Operations**
- Set `detached=true` to prevent reconnection
- Set `online=false` to stop processing
- Set `reconnecting=false` to cancel pending reconnects

**Step 2: Clear Timeouts**
- Clear frame timeout handle
- Clear flow control timeout handle
- Clear beacon timeout handle
- Clear reconnect timeout handle

**Step 3: Close Connection**
- Call `connection.close()` to close port/socket
- Handle any errors during closure
- Set `connection=undefined`

**Step 4: Final Cleanup**
- Clear packet queue
- Reset state machine
- Remove event listeners
- Release hardware resources

## Key Features

### Feature 1: Automatic Carrier Detection

**Description**: Automatically detects whether to use serial or TCP connection based on configuration parameters, simplifying setup and preventing configuration errors.

**How It Works**:
- Check for explicit `carrier` specification first
- Detect serial: `serialport`, `speed`, device path in `port`
- Detect TCP: `host`, numeric `port`
- Validate configuration consistency
- Throw error if ambiguous or incomplete

**Benefits**:
- Simplified configuration (no explicit carrier needed in most cases)
- Prevents ambiguous configurations
- Clear error messages for invalid setups
- Supports both connection types with single codebase

**Example**:
```typescript
// Automatic detection from serial parameters
const serial = new KISSInterface({
  name: "kiss_serial",
  serialport: "/dev/ttyUSB0",  // Serial detected
  speed: 115200
});

// Automatic detection from TCP parameters
const tcp = new KISSInterface({
  name: "kiss_tcp",
  host: "localhost",  // TCP detected
  port: 8001
});

// Explicit carrier (overrides detection)
const explicit = new KISSInterface({
  name: "kiss_explicit",
  carrier: "tcp",
  port: 8001  // Treat as TCP port even without host
});
```

### Feature 2: Flow Control with Queue Management

**Description**: Coordinates transmission timing with TNC using CMD_READY signaling, preventing buffer overruns and ensuring reliable frame delivery through automatic packet queuing.

**How It Works**:
- Lock interface before transmission (`interfaceReady=false`)
- TNC transmits packet via radio
- TNC sends CMD_READY when buffer available
- Interface unlocks and transmits queued packet
- Timeout fallback (5s) for non-compliant TNCs
- Queue depth limited only by available memory

**Benefits**:
- Prevents TNC buffer overflow
- Optimal throughput without packet loss
- Works with compliant and non-compliant TNCs (timeout fallback)
- Automatic queue management
- No application-level coordination required

**Example**:
```typescript
// Enable flow control in configuration
const kiss = new KISSInterface({
  name: "kiss0",
  serialport: "/dev/ttyUSB0",
  speed: 115200,
  flowControl: true,  // Enable flow control
  flowControlTimeout: 5  // Timeout in seconds
});

// Automatic queue management
kiss.processOutgoing(packet1);  // Transmits immediately
kiss.processOutgoing(packet2);  // Queued (interface locked)
kiss.processOutgoing(packet3);  // Queued
// TNC sends CMD_READY → packet2 transmitted
// TNC sends CMD_READY → packet3 transmitted
```

### Feature 3: Comprehensive Device Configuration

**Description**: Configures TNC radio parameters via KISS commands for optimal performance including preamble time, tail time, carrier sense persistence, and slot time.

**Configuration Parameters**:

**Preamble (TX Delay)**: Time TNC keys transmitter before sending data
- Purpose: Allow receiver to lock on signal
- Typical values: 200-500ms
- Too short: Receivers miss frame start
- Too long: Reduced efficiency

**TX Tail**: Time TNC waits after transmission before unkeying
- Purpose: Ensure complete transmission
- Typical values: 10-50ms
- Too short: Frame truncation
- Too long: Channel hold time increased

**Persistence**: CSMA carrier sense probability (0-255)
- Purpose: Collision avoidance in shared channels
- 255: Always transmit (no backing off)
- 64: 25% probability per slot
- Lower values: More conservative, higher latency

**Slot Time**: CSMA time slot duration
- Purpose: Discrete time intervals for carrier sense
- Typical values: 10-100ms
- Coordination with persistence for collision avoidance

**How It Works**:
- Values specified in configuration
- Commands sent during `configureDevice()`
- TNC applies settings to radio hardware
- Settings persist until reconfigured or power cycle

**Benefits**:
- Optimized for specific radio characteristics
- Tuned for shared vs dedicated channels
- Configurable collision avoidance
- Improved efficiency and reliability

**Example**:
```typescript
const kiss = new KISSInterface({
  name: "kiss0",
  serialport: "/dev/ttyUSB0",
  speed: 115200,
  preamble: 350,      // 350ms TX delay
  txtail: 20,         // 20ms tail time
  persistence: 64,    // 25% probability
  slottime: 20        // 20ms slot time
});

// Values sent as KISS commands during initialization:
// FEND + CMD_TXDELAY + 35 + FEND   (350ms / 10)
// FEND + CMD_TXTAIL + 2 + FEND     (20ms / 10)
// FEND + CMD_P + 64 + FEND
// FEND + CMD_SLOTTIME + 2 + FEND   (20ms / 10)
```

### Feature 4: Beacon Transmission for Identification

**Description**: Optional periodic beacon transmission for station identification, network presence announcement, or compliance with amateur radio regulations requiring regular identification.

**How It Works**:
- Configure `beaconInterval` (seconds between beacons)
- Configure `beaconData` (identification string/callsign)
- First non-beacon transmission triggers beacon timer
- After interval, beacon frame transmitted
- Beacon integrated with normal flow control
- Next beacon scheduled after transmission

**Benefits**:
- Regulatory compliance (amateur radio identification)
- Network presence announcement
- Link quality monitoring
- Automatic scheduling
- No manual intervention

**Example**:
```typescript
const kiss = new KISSInterface({
  name: "kiss0",
  serialport: "/dev/ttyUSB0",
  speed: 115200,
  idInterval: 600,      // Beacon every 10 minutes
  idCallsign: "N0CALL"  // Station callsign
});

// Beacon automatically transmitted:
// - After first data transmission
// - Every 600 seconds thereafter
// - Padded to minimum 15 bytes
// - Normal KISS framing applied
```

### Feature 5: Dual Carrier Support (Serial and TCP)

**Description**: Supports both serial (USB/UART) and TCP/IP connections to KISS TNCs, enabling flexible deployment with local hardware or remote network-connected devices.

**Serial Carrier**:
- Direct USB/UART connection to TNC hardware
- Configurable baud rate, data bits, parity, stop bits
- Platform-specific device paths
- Low latency, no network overhead

**TCP Carrier**:
- Network connection to remote TNC
- Host/port configuration
- TCP keepalive for connection monitoring
- Remote access and centralized hardware

**How It Works**:
- Carrier type detected from configuration
- PhysicalConnection abstraction hides carrier differences
- Identical protocol handling for both carriers
- Connection events unified (connect, disconnect, data, error)
- Same frame encoding/decoding logic

**Benefits**:
- Flexible deployment options
- Local or remote TNCs
- Network-based TNC sharing
- Virtual TNC support (software TNCs over TCP)
- Consistent interface regardless of carrier

**Example**:
```typescript
// Serial carrier - direct hardware connection
const kissSerial = new KISSInterface({
  name: "kiss_serial",
  serialport: "/dev/ttyUSB0",
  speed: 115200,
  databits: 8,
  parity: 'N',
  stopbits: 1
});

// TCP carrier - remote TNC
const kissTCP = new KISSInterface({
  name: "kiss_tcp",
  host: "192.168.1.100",
  port: 8001
});

// TCP carrier - software TNC (direwolf, etc.)
const direwolf = new KISSInterface({
  name: "direwolf",
  host: "localhost",
  port: 8001  // direwolf KISS TCP port
});
```

### Feature 6: Robust State Machine with Frame Timeout

**Description**: KISS frame parser maintains state across data chunks with timeout protection, correctly handling frames split across reads and recovering from incomplete frames.

**How It Works**:
- State variables persist between data events
- Frame timeout timer started when partial frame buffered
- Timeout (default 100ms) clears stale incomplete frames
- State machine continues processing subsequent data
- Prevents memory accumulation from abandoned frames

**Benefits**:
- Handles arbitrary chunk boundaries
- No loss from timing variations
- Automatic recovery from interruptions
- Protection against malformed data
- Memory leak prevention

**Example**:
```typescript
// Frame split across multiple TCP packets:
// Packet 1: [0xC0, 0x00, 0x01, 0x02]  → inFrame=true, buffer=[0x01, 0x02]
// [100ms delay - no timeout]
// Packet 2: [0x03, 0x04, 0xC0]        → Complete frame, forward [0x01,0x02,0x03,0x04]

// Incomplete frame timeout:
// Packet 1: [0xC0, 0x00, 0x01, 0x02]  → inFrame=true, buffer=[0x01, 0x02]
// [150ms delay - exceeds timeout]
// Timeout: Clear buffer, reset state
// Packet 2: [0xC0, 0x00, 0x05, 0xC0] → New frame starts fresh
```

## Performance Characteristics

### Throughput

**Theoretical Maximum**:
- Limited by radio link speed (typically 1200-9600 baud)
- Serial/TCP carrier rarely bottleneck
- Radio modulation: 1200 baud AFSK typical
- 1200 baud: ~120 bytes/sec (~960 bps)

**Practical Throughput**:
- KISS overhead: ~3 bytes per frame (2 FEND + 1 CMD)
- Escape overhead: ~1-2% (depends on data)
- CSMA delays: variable (depends on channel activity)
- Preamble/tail overhead per frame
- Effective: ~80-90% of theoretical maximum

**Flow Control Impact**:
- With flow control: Slight latency increase, no loss
- Without flow control: Risk of buffer overrun, packet loss
- Recommendation: Enable flow control for reliability

### Latency

**Frame Latency Components**:
- Queue wait time: 0-N frames (flow control dependent)
- Preamble time: 200-500ms typical
- Transmission time: frame_size / bitrate
- Tail time: 10-50ms typical
- Total: Dominated by preamble and transmission

**Example (1200 baud, 100 byte frame)**:
- Preamble: 350ms
- Transmission: 833ms (100 bytes * 10 bits / 1200)
- Tail: 20ms
- Total: ~1.2 seconds

**Processing Latency**:
- KISS encoding: < 1ms
- State machine: < 1ms per frame
- Queue operations: < 1ms
- Total processing: Negligible vs radio latency

### CPU Usage

**Encoding/Decoding**:
- Linear with data size: O(n)
- Minimal allocations
- Escape overhead: ~1-2% of bytes

**State Machine**:
- Constant time per byte: O(1)
- No complex algorithms
- Event-driven: idle when no data

**Overall**:
- Very low CPU usage (< 0.5% typical)
- Suitable for embedded systems
- Radio timing dominates processing

### Memory Usage

**Static Allocation**:
- KISSInterface instance: ~2KB
- PhysicalConnection: ~2-3KB
- State machine: ~100 bytes
- Total static: ~5KB

**Dynamic Allocation**:
- KISS data buffer: 0 - HW_MTU (~564 bytes)
- Packet queue: N packets (configurable depth)
- Frame buffers: transient, GC'd after processing

**Typical Memory**:
- Idle: ~5KB
- Active (10 queued packets): ~10KB
- Peak: Bounded by queue depth

## Use Cases

### Hardware TNC Connection

Connect to physical KISS TNC devices for packet radio communication.

**Supported TNCs**:
- Kantronics KPC-3, KPC-9612
- MFJ-1270, MFJ-1278
- AEA PK-88, PK-232
- Timewave PK-96
- Tracker DSP-4
- OpenTracker, TinyTrak
- Any KISS-compatible TNC

**Configuration**:
```typescript
const tnc = new KISSInterface({
  name: "tnc_vhf",
  serialport: "/dev/ttyUSB0",
  speed: 9600,          // Common TNC baud rate
  databits: 8,
  parity: 'N',
  stopbits: 1,
  flowControl: true,
  preamble: 350,
  txtail: 20,
  persistence: 64,
  slottime: 20,
  idInterval: 600,      // 10 minute beacon
  idCallsign: "N0CALL"
});
```

### Software TNC (Direwolf, etc.)

Connect to software TNCs running on same or remote systems.

**Software TNCs**:
- **Direwolf**: Popular open-source soundcard TNC
- **UZ7HO**: Windows soundcard TNC
- **QtSoundModem**: Cross-platform soundcard TNC
- **multimon-ng**: Decoder-only (receive)

**Direwolf TCP Configuration**:
```typescript
const direwolf = new KISSInterface({
  name: "direwolf_vhf",
  host: "localhost",
  port: 8001,           // Direwolf KISS TCP port
  flowControl: false,   // Software TNCs often don't support
  preamble: 200,        // Shorter for software TNCs
  txtail: 10,
  persistence: 255,     // No CSMA needed (direwolf handles)
  slottime: 10
});
```

### Radio Modem Integration

Interface with dedicated radio modems for data communication.

**Modem Types**:
- FSK/AFSK modems
- PSK modems
- GMSK modems
- LoRa modems with KISS support
- Custom radio hardware

**Example (FSK Modem)**:
```typescript
const modem = new KISSInterface({
  name: "fsk_modem",
  serialport: "/dev/ttyUSB1",
  speed: 57600,         // High speed serial to modem
  flowControl: true,
  preamble: 500,        // Longer for FSK acquisition
  txtail: 30,
  persistence: 128,     // 50% probability
  slottime: 50
});
```

### Remote TNC Access

Access TNCs over network for centralized hardware or remote operation.

**Scenarios**:
- Central radio site with network backhaul
- Remote mountaintop repeater
- Shared TNC in multi-user environment
- Cloud-based radio infrastructure

**Configuration**:
```typescript
const remoteTNC = new KISSInterface({
  name: "remote_site",
  host: "radio.example.com",
  port: 8001,
  flowControl: true,
  preamble: 350,
  txtail: 20,
  persistence: 64,
  slottime: 20
});
```

### Multi-Interface Configurations

Deploy multiple KISS interfaces for multi-band or redundant connectivity.

**Example (Dual-Band Setup)**:
```typescript
// VHF interface
const vhf = new KISSInterface({
  name: "kiss_vhf",
  serialport: "/dev/ttyUSB0",
  speed: 9600,
  idInterval: 600,
  idCallsign: "N0CALL VHF"
});

// UHF interface
const uhf = new KISSInterface({
  name: "kiss_uhf",
  serialport: "/dev/ttyUSB1",
  speed: 9600,
  idInterval: 600,
  idCallsign: "N0CALL UHF"
});

// Reticulum automatically routes over both interfaces
```

## Best Practices

### Carrier Selection

**Choose Appropriate Carrier**:
- **Serial**: Direct hardware TNCs, USB devices, local modems
- **TCP**: Remote TNCs, software TNCs, shared hardware

**Explicit vs Auto-Detection**:
```typescript
// Prefer explicit carrier for clarity
const explicit = new KISSInterface({
  name: "kiss0",
  carrier: "serial",  // Clear intention
  serialport: "/dev/ttyUSB0",
  speed: 9600
});

// Auto-detection works but less explicit
const auto = new KISSInterface({
  name: "kiss0",
  serialport: "/dev/ttyUSB0",  // Serial auto-detected
  speed: 9600
});
```

### Configuration Tuning

**Preamble Time (TX Delay)**:
- Purpose: Receiver synchronization
- FSK: 200-300ms
- AFSK: 300-500ms
- SSB: 500-800ms
- Test and adjust based on frame success rate

**TX Tail**:
- Purpose: Complete transmission before unkey
- Typical: 10-30ms
- Too short: Frame truncation
- Too long: Inefficient channel use

**Persistence and Slot Time**:
- Purpose: CSMA collision avoidance
- Busy channels: Lower persistence (32-64), longer slot (50-100ms)
- Quiet channels: Higher persistence (128-255), shorter slot (10-20ms)
- Balance throughput vs collision probability

**Flow Control**:
```typescript
// Enable for hardware TNCs with buffer limits
flowControl: true,
flowControlTimeout: 5  // Timeout for non-compliant TNCs

// Disable for software TNCs (often don't support)
flowControl: false
```

### Connection Management

**Monitor Connection State**:
```typescript
// Check online status
if (!kiss.online) {
  console.warn("KISS interface offline");
}

// Handle reconnection events
kiss.connection?.on('connect', () => {
  console.log("KISS TNC connected");
});

kiss.connection?.on('disconnect', () => {
  console.warn("KISS TNC disconnected, will auto-reconnect");
});
```

**Handle Initialization Failures**:
```typescript
try {
  await kiss.initialize();
} catch (error) {
  console.error("KISS initialization failed:", error);
  // Check: port name, permissions, TNC power, cable connection
}
```

### Beacon Configuration

**Set Appropriate Interval**:
```typescript
// Amateur radio: 10 minutes typical (FCC requires <10 min)
idInterval: 600,  // seconds

// Network monitoring: More frequent
idInterval: 60,   // 1 minute

// Disable beacons: omit or set to undefined
idInterval: undefined
```

**Format Beacon Data**:
```typescript
// Amateur radio callsign
idCallsign: "N0CALL"

// Extended format
idCallsign: "N0CALL-5 Reticulum Node"

// Network identifier
idCallsign: "RNS_NODE_01"
```

### Queue Management

**Monitor Queue Depth**:
```typescript
// Check queue size periodically
console.log("Queued packets:", kiss.packetQueue.length);

// Large queue indicates:
// - Slow radio link
// - High traffic
// - Flow control issues
// - TNC problems

if (kiss.packetQueue.length > 10) {
  console.warn("Large packet queue, potential bottleneck");
}
```

**Queue Limits**:
- No hard limit (memory constrained)
- Consider implementing application-level limits for long-term stability
- Monitor memory usage in constrained environments

### Error Recovery

**Trust Automatic Reconnection**:
```typescript
// Interface automatically reconnects on disconnect
// No manual intervention required
// Monitor logs for reconnection events
```

**Detect Persistent Problems**:
```typescript
let reconnectCount = 0;
kiss.connection?.on('disconnect', () => {
  reconnectCount++;
  if (reconnectCount > 5) {
    console.error("Frequent disconnects, check hardware");
  }
});

// Reset counter on successful operation
setInterval(() => {
  if (kiss.online) {
    reconnectCount = 0;
  }
}, 60000);
```

**Flow Control Timeout Warnings**:
```
// Log indicates TNC not sending CMD_READY
"Interface [name] is unlocking flow control due to time-out"

// Possible causes:
// - TNC doesn't support flow control
// - TNC firmware issue
// - Communication problem

// Solution:
flowControl: false  // Disable flow control
```

### Testing and Debugging

**Loopback Testing**:
```bash
# Create virtual serial port pair
socat -d -d pty,raw,echo=0 pty,raw,echo=0
# Use one end for KISSInterface, other for testing
```

**Monitor KISS Frames**:
```typescript
// Add logging to connection events
kiss.connection?.on('data', (data) => {
  console.log("RX:", data.toString('hex'));
});

// Look for KISS frame markers (C0)
// Verify escape sequences (DB DC, DB DD)
// Check command bytes (00, 0F)
```

**Test Configuration Commands**:
```typescript
// Manually send configuration commands
const cmd = Buffer.from([0xC0, 0x01, 0x23, 0xC0]);  // TXDELAY = 0x23
kiss.connection?.write(cmd);

// Monitor TNC response (some TNCs echo commands)
```

### Security Considerations

**Physical/Network Access**:
- Serial: Requires physical device access
- TCP: Requires network access (consider firewall rules)
- No built-in authentication in KISS protocol
- Implement security at application layer (Reticulum provides crypto identity)

**Amateur Radio Regulations**:
- Encryption prohibited on amateur bands (varies by country)
- Identification required (beacon feature)
- Control operator responsibility
- Consult local regulations

### Deployment

**Document Configuration**:
```typescript
/**
 * KISS Interface Configuration
 * 
 * Device: Kantronics KPC-3 Plus
 * Radio: Yaesu FT-817 on 145.710 MHz
 * Modulation: 1200 baud AFSK
 * Connection: USB-serial adapter (FTDI)
 * 
 * Settings optimized for:
 * - Moderate traffic
 * - Good signal conditions
 * - Flow control enabled
 * 
 * Last tuned: 2026-01-24
 */
const config = {
  name: "vhf_packet",
  serialport: "/dev/ttyUSB0",
  speed: 9600,
  flowControl: true,
  preamble: 350,
  txtail: 20,
  persistence: 64,
  slottime: 20,
  idInterval: 600,
  idCallsign: "N0CALL"
};
```

**Platform-Specific Considerations**:
```typescript
import * as os from 'os';

function getKISSConfig() {
  const platform = os.platform();
  
  if (platform === 'win32') {
    return {
      name: "kiss_windows",
      serialport: "COM3",
      speed: 9600
    };
  } else if (platform === 'darwin') {
    return {
      name: "kiss_mac",
      serialport: "/dev/cu.usbserial-A1B2C3D4",
      speed: 9600
    };
  } else {
    return {
      name: "kiss_linux",
      serialport: "/dev/ttyUSB0",
      speed: 9600
    };
  }
}
```

## See Also

- [KISS Interface Reference](Interface_KISS_Reference.md) - Complete API documentation
- [Serial Interface Summary](Interface_Serial_Summary.md) - Raw serial with HDLC framing
- [AX25KISS Interface Summary](Interface_AX25KISS_Summary.md) - AX.25 protocol over KISS
- [Interface Base Reference](Interface_Base_Reference.md) - Common interface functionality
- [Transport Summary](Transport_Summary.md) - Reticulum routing and transport layer
