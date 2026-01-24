# Serial Interface - Summary

## Overview

The Serial Interface provides reliable serial port communication for Reticulum networks using HDLC (High-Level Data Link Control) frame encoding. It enables connectivity over standard serial ports including USB-to-serial converters, direct UART connections, and virtual COM ports. The interface handles byte-level framing with flag delimiters and escape sequences to ensure reliable packet boundaries over raw serial data streams.

The SerialInterface class abstracts serial port hardware, providing a consistent interface to Reticulum's Transport layer regardless of the underlying device type. It supports configurable serial parameters (baud rate, data bits, parity, stop bits), automatic connection monitoring with reconnection on failure, and HDLC frame parsing with state machine persistence across data chunks. This interface is ideal for direct connections to microcontrollers, embedded systems, legacy equipment, and any device that accepts raw serial data without protocol-specific requirements.

HDLC framing provides robust packet delimiting through flag bytes (0x7E) and byte-stuffing escape sequences. When FLAG or ESC bytes appear in payload data, they are escaped to prevent false frame boundaries, ensuring data integrity. The interface maintains a persistent state machine that correctly handles frames split across multiple serial read operations, with protection against buffer overflow through configurable limits.

## Architecture

![Serial Interface Architecture](Interfaces/serial_architecture.png)

The Serial Interface implements a layered architecture separating transport concerns from hardware access:

```
        Reticulum Transport Layer
                  ↕
┌─────────────────────────────────────────┐
│      SerialInterface Class              │
│  ┌───────────────────────────────────┐  │
│  │  Frame Processing                 │  │
│  │  - processOutgoing(data)          │  │
│  │  - processIncoming(data)          │  │
│  │  - Transport integration          │  │
│  └───────────────────────────────────┘  │
│              ↕          ↕                │
│  ┌─────────────────┐  ┌──────────────┐  │
│  │  HDLC Encoder   │  │  HDLC Parser │  │
│  │  - escape()     │  │  - State     │  │
│  │  - Add FLAGs    │  │    Machine   │  │
│  └─────────────────┘  └──────────────┘  │
│              ↕          ↕                │
│  ┌───────────────────────────────────┐  │
│  │  Connection Management            │  │
│  │  - openPort()                     │  │
│  │  - reconnectPort()                │  │
│  │  - Event handlers                 │  │
│  └───────────────────────────────────┘  │
└─────────────────────────────────────────┘
                  ↕
┌─────────────────────────────────────────┐
│      SerialConnection                   │
│  - Read/write operations                │
│  - Event emission                       │
│  - Connection state                     │
└─────────────────────────────────────────┘
                  ↕
        Serial Port Hardware
      (USB/UART/Virtual COM)
```

### Component Responsibilities

- **SerialInterface Class**: Main interface managing the complete lifecycle including initialization, data processing, reconnection, and cleanup. Integrates with Transport layer through `processOutgoing()` and `processIncoming()` methods.

- **HDLC Frame Handler**: Encodes outgoing data by adding FLAG delimiters (0x7E) and escaping special bytes. Decodes incoming data using a persistent state machine that tracks frame boundaries, escape sequences, and partial frames across multiple reads.

- **Connection Manager**: Handles physical serial port operations including opening connections with configured parameters, monitoring connection health, automatic reconnection with exponential backoff, and graceful shutdown.

- **SerialConnection**: Low-level abstraction over platform serial port APIs, providing event-driven interface for data reception, connection state changes, and error conditions.

## Key Classes

### SerialInterface

**Purpose**: Provides serial port communication with HDLC framing for reliable packet transmission over raw serial connections.

**Responsibilities**:
- Open and configure serial ports with specified parameters
- Encode outgoing data with HDLC framing (FLAG delimiters and escape sequences)
- Decode incoming HDLC frames using persistent state machine
- Monitor connection health and automatically reconnect on failures
- Integrate with Reticulum Transport layer for bidirectional data flow

**Key Methods**:
- `constructor(config, panicOnInterfaceError)`: Create interface with validated configuration
- `performInitialization()`: Async initialization opening serial port
- `processOutgoing(data)`: Encode and transmit data with HDLC framing
- `processIncoming(data)`: Forward decoded data to Transport layer
- `openPort()`: Establish serial connection with configured parameters
- `handleHdlcData(chunk)`: Parse HDLC frames from raw serial data
- `reconnectPort()`: Attempt automatic reconnection on connection loss
- `detach()`: Gracefully close connection and cleanup resources

**Key Properties**:
- `port`: Serial port device path (e.g., `/dev/ttyUSB0`, `COM3`)
- `speed`: Baud rate (default: 9600)
- `databits`: Number of data bits (5-8, default: 8)
- `parity`: Parity checking ('N'one, 'E'ven, 'O'dd, default: 'N')
- `stopbits`: Number of stop bits (1-2, default: 1)
- `connection`: SerialConnection instance managing physical port
- `online`: Boolean indicating interface operational status
- `hwMtu`: Hardware MTU in bytes (564)
- `bitrate`: Interface bitrate (matches baud rate)

**Lifecycle**: Created → Port Opened → Device Configured → Online → Processing Data → Disconnected (Auto-reconnect) → Detached

### HDLC (Static Utility)

**Purpose**: Provides HDLC frame encoding with byte-stuffing escape sequences.

**Static Properties**:
- `FLAG` (0x7E): Frame delimiter byte
- `ESC` (0x7D): Escape sequence marker
- `ESC_MASK` (0x20): XOR mask for escaped bytes
- `TFLAG` (0x5E): Escaped FLAG byte (FLAG ^ ESC_MASK)
- `TESC` (0x5D): Escaped ESC byte (ESC ^ ESC_MASK)

**Static Methods**:
- `escape(data: Buffer): Buffer`: Apply byte-stuffing to payload data, replacing FLAG and ESC bytes with escape sequences

**Usage**: HDLC frame encoding ensures special bytes in payload don't create false frame boundaries. FLAG bytes become ESC+TFLAG sequences, ESC bytes become ESC+TESC sequences.

### SerialConnection

**Purpose**: Platform-specific serial port abstraction providing event-driven interface to hardware.

**Responsibilities**:
- Open/close serial port connections with specified configuration
- Emit events for data reception, connection state changes, and errors
- Provide async write interface for data transmission
- Monitor connection health and detect disconnections

**Key Methods**:
- `open()`: Open serial port with configuration
- `close()`: Close serial port connection
- `write(data)`: Asynchronously write data to port
- `isConnected()`: Check connection status
- `removeAllListeners()`: Clean up event handlers

**Events**:
- `'data'`: Emitted when data received from serial port
- `'connect'`: Emitted when connection established
- `'disconnect'`: Emitted when connection lost
- `'error'`: Emitted on serial port errors

**Configuration**:
- `path`: Device path
- `baudRate`: Baud rate
- `dataBits`: 5, 6, 7, or 8 bits
- `parity`: 'none', 'even', or 'odd'
- `stopBits`: 1 or 2 bits

## Data Flow

### HDLC Frame Structure

![HDLC Framing Protocol](Interfaces/serial_hdlc_framing.png)

HDLC frames consist of FLAG delimiters surrounding escaped payload data:

```
┌──────┬────────────────────────┬──────┐
│ FLAG │  Escaped Payload Data  │ FLAG │
│ 0x7E │   (variable length)    │ 0x7E │
└──────┴────────────────────────┴──────┘
```

**Byte-Stuffing Rules**:
- FLAG (0x7E) in payload → ESC + TFLAG (0x7D 0x5E)
- ESC (0x7D) in payload → ESC + TESC (0x7D 0x5D)
- All other bytes transmitted unchanged

**Example Encoding**:
```
Original:  [0x01, 0x7E, 0x02, 0x7D, 0x03]
Escaped:   [0x01, 0x7D, 0x5E, 0x02, 0x7D, 0x5D, 0x03]
Frame:     [0x7E, 0x01, 0x7D, 0x5E, 0x02, 0x7D, 0x5D, 0x03, 0x7E]
```

### Outgoing Data Path

![Serial Data Flow](Interfaces/serial_data_flow.png)

**Transmission Flow**:

1. **Data Reception**: Transport calls `processOutgoing(data)` with packet to transmit
2. **HDLC Encoding**: Data passed to `HDLC.escape()` for byte-stuffing
3. **Frame Construction**: Add FLAG delimiter before and after escaped data
4. **Transmission**: Complete frame written to serial port via `connection.write()`
5. **Byte Counting**: Update `txb` statistics counter with original data length

```typescript
// Outgoing data processing
processOutgoing(data: Buffer): void {
  if (!this.online || !this.connection?.isConnected()) return;

  const frameData = Buffer.concat([
    Buffer.from([HDLC.FLAG]),      // Start delimiter
    HDLC.escape(data),              // Escaped payload
    Buffer.from([HDLC.FLAG])        // End delimiter
  ]);

  this.connection.write(frameData);
  this.txb += data.length;
}
```

### Incoming Data Path

**Reception Flow**:

1. **Serial Reception**: `SerialConnection` emits `'data'` event with raw bytes
2. **State Machine Processing**: `handleHdlcData()` processes each byte through state machine
3. **Frame Detection**: FLAG bytes mark frame start/end boundaries
4. **Escape Handling**: ESC bytes trigger special processing of next byte
5. **Buffer Management**: Data accumulated in `dataBuffer` until frame complete
6. **Frame Forwarding**: Complete frames passed to `processIncoming()` → Transport
7. **State Persistence**: State maintained across multiple data chunks

**State Machine Variables**:
- `inFrame`: Boolean tracking whether currently inside frame boundaries
- `escape`: Boolean indicating next byte should be unescaped
- `dataBuffer`: Array accumulating frame data bytes

**State Transitions**:
```
Idle State → FLAG received → Start Frame → inFrame=true, clear buffer
Frame State → FLAG received → End Frame → Forward to Transport, reset state
Frame State → ESC received → Set escape=true
Frame State → Data byte (escape=true) → Unescape and add to buffer, escape=false
Frame State → Data byte (escape=false) → Add to buffer directly
```

**Buffer Protection**:
- Check buffer size against `HDLC_BUFFER_MAX` (1MB) on each byte
- Discard oversized frames exceeding limit to prevent memory exhaustion
- Accept frames slightly over MTU due to escape expansion
- Reset state machine on errors to recover synchronization

### Reconnection Flow

**Automatic Reconnection**:

1. **Disconnection Detection**: `SerialConnection` emits `'disconnect'` event
2. **Reconnect Initiation**: `reconnectPort()` called if `shouldReconnect=true`
3. **Backoff Delay**: Wait 5 seconds before retry attempt
4. **Connection Attempt**: Call `openPort()` to reestablish connection
5. **Device Configuration**: Run `configureDevice()` if successful
6. **Retry Loop**: Continue attempts up to `MAX_RECONNECT_ATTEMPTS` (100)
7. **State Updates**: Set `online=true` on success, log failures

**Reconnection States**:
- `reconnecting`: Boolean preventing concurrent reconnection attempts
- `shouldReconnect`: Boolean controlling reconnection behavior (false when detached)
- `reconnectAttempts`: Counter tracking retry attempts

## Lifecycle

### Initialization Phase

**Step 1: Construction**
```typescript
const config = {
  name: "serial0",
  port: "/dev/ttyUSB0",
  speed: 115200,
  databits: 8,
  parity: 'N',
  stopbits: 1
};
const serial = new SerialInterface(config);
```
- Validates configuration parameters
- Sets interface properties (port, speed, databits, parity, stopbits)
- Initializes state (`online=false`, `hwMtu=564`)
- Prepares reconnection state

**Step 2: Async Initialization**
```typescript
await serial.initialize();  // Calls performInitialization()
```
- Opens serial port via `openPort()`
- Creates `SerialConnection` with configuration
- Sets up event handlers for data, disconnect, errors
- Waits for connection establishment (100ms)
- Calls `configureDevice()` to mark interface online
- Throws error if connection fails

**Step 3: Configuration**
```typescript
configureDevice(): void {
  if (!this.connection?.isConnected()) {
    throw new Error('Cannot configure device: connection not open');
  }
  this.online = true;
  // SerialInterface doesn't require device-specific configuration
}
```
- Verifies connection established
- Sets `online=true` to enable data processing
- Generic serial interfaces ready immediately (no special commands)

### Operation Phase

**Normal Data Flow**:
- Transport layer calls `processOutgoing()` for transmissions
- Serial port emits data events processed by `handleHdlcData()`
- Complete HDLC frames forwarded to Transport via `processIncoming()`
- Statistics updated (`rxb`, `txb` counters)
- Connection monitoring continues in background

**State Management**:
- `online` flag controls data processing
- State machine (`inFrame`, `escape`, `dataBuffer`) persists across chunks
- Buffer overflow protection prevents memory exhaustion
- Frame synchronization recovered after errors

**Error Handling**:
- Connection errors: Set `online=false`, trigger reconnection
- Parse errors: Reset state machine, log warning, continue
- Oversized frames: Discard and reset state
- Write failures: Log error, set `online=false`

### Cleanup Phase

**Detachment Process**:
```typescript
await serial.detach();
```

**Step 1: Disable Reconnection**
- Set `shouldReconnect=false` to prevent reconnection attempts
- Set `online=false` to stop data processing

**Step 2: Close Connection**
- Call `connection.close()` to close serial port
- Handle any errors during closure
- Set `connection=undefined`

**Step 3: State Cleanup**
- Clear data buffers
- Reset state machine variables
- Remove event listeners
- Release hardware resources

## Key Features

### Feature 1: HDLC Frame Encoding

**Description**: Reliable packet framing using HDLC protocol with FLAG delimiters and byte-stuffing escape sequences ensures clear packet boundaries over raw serial data streams.

**How It Works**:
- FLAG bytes (0x7E) mark frame boundaries
- Special bytes in payload escaped to prevent false boundaries
- ESC (0x7D) marks escape sequences
- FLAG in payload becomes ESC+TFLAG (0x7D 0x5E)
- ESC in payload becomes ESC+TESC (0x7D 0x5D)
- Receiver state machine reconstructs original data

**Benefits**:
- Reliable packet delimiting without length headers
- Self-synchronizing protocol recovers after errors
- Minimal overhead for most data patterns
- Compatible with 8N1 serial configurations
- Works with any serial hardware

**Example**:
```typescript
// Automatic HDLC encoding
const data = Buffer.from([0x01, 0x7E, 0x02]);  // Contains FLAG
serial.processOutgoing(data);
// Transmitted: [0x7E, 0x01, 0x7D, 0x5E, 0x02, 0x7E]
//               FLAG  data  ESC   TFLAG data  FLAG
```

### Feature 2: Persistent State Machine

**Description**: HDLC parser maintains state across multiple serial read operations, correctly handling frames split across chunk boundaries without loss or corruption.

**How It Works**:
- State variables (`inFrame`, `escape`, `dataBuffer`) persist between data events
- Process each byte according to current state
- Accumulate data until complete frame received
- Handle arbitrary chunk boundaries without frame loss
- Protect against buffer overflow with size limits

**Benefits**:
- Robust handling of serial read timing variations
- No assumptions about chunk sizes or boundaries
- Correct parsing regardless of serial latency
- Memory protection with buffer limits
- Recovery from parse errors

**Example**:
```typescript
// Frame split across multiple reads
// Chunk 1: [0x7E, 0x01, 0x02]  → Start frame, buffer: [0x01, 0x02]
// Chunk 2: [0x03, 0x04, 0x7E]  → Complete frame, forward [0x01, 0x02, 0x03, 0x04]
```

### Feature 3: Automatic Reconnection

**Description**: Monitors connection health and automatically attempts reconnection when serial port disconnects, ensuring resilient operation with unstable connections or removable devices.

**How It Works**:
- SerialConnection emits 'disconnect' events when connection lost
- `reconnectPort()` triggered automatically if `shouldReconnect=true`
- Exponential backoff with 5-second delay between attempts
- Retry up to MAX_RECONNECT_ATTEMPTS (100) before giving up
- Re-run device configuration after successful reconnection
- Log reconnection progress and outcomes

**Benefits**:
- Resilient to USB cable disconnections
- Handles device power cycles
- Survives system suspend/resume
- No manual intervention required
- Configurable retry limits

**Example**:
```typescript
// Automatic reconnection on disconnect
// SerialConnection emits 'disconnect'
// → reconnectPort() called
// → Wait 5s
// → Attempt openPort()
// → Success: configureDevice(), online=true
// → Failure: Wait 5s, retry (up to 100 times)
```

### Feature 4: Configurable Serial Parameters

**Description**: Supports full range of serial port configuration options including baud rate, data bits, parity, and stop bits for compatibility with diverse serial hardware.

**Configuration Options**:
- **Baud Rate**: Any rate supported by hardware (common: 9600, 19200, 38400, 57600, 115200)
- **Data Bits**: 5, 6, 7, or 8 bits per byte (default: 8)
- **Parity**: None, Even, or Odd parity checking (default: None)
- **Stop Bits**: 1 or 2 stop bits (default: 1)

**Benefits**:
- Compatible with legacy equipment requiring specific parameters
- Optimal throughput with modern high-speed devices
- Interoperability with various serial standards
- Flexible matching to hardware capabilities

**Example**:
```typescript
// Modern high-speed device
const modern = new SerialInterface({
  name: "modern",
  port: "/dev/ttyUSB0",
  speed: 115200,
  databits: 8,
  parity: 'N',
  stopbits: 1
});

// Legacy equipment
const legacy = new SerialInterface({
  name: "legacy",
  port: "COM1",
  speed: 9600,
  databits: 7,
  parity: 'E',
  stopbits: 2
});
```

### Feature 5: Buffer Overflow Protection

**Description**: Enforces maximum buffer size limits to prevent memory exhaustion from malformed or excessively large frames, ensuring stable operation under adverse conditions.

**How It Works**:
- Check buffer size on each byte added
- `HDLC_BUFFER_MAX` hard limit (1MB) prevents unbounded growth
- Allow frames slightly over MTU for escape expansion
- Discard oversized frames with warning log
- Reset state machine after overflow
- Continue processing subsequent frames

**Benefits**:
- Protection against malicious or corrupted data
- Prevents memory exhaustion attacks
- Graceful handling of protocol errors
- Maintains operation despite invalid frames
- Automatic recovery after overflow

**Example**:
```typescript
// Buffer overflow protection
private handleHdlcData(chunk: Buffer): void {
  for (const byte of chunk) {
    if (this.inFrame && byte !== HDLC.FLAG) {
      if (this.dataBuffer.length >= SerialInterface.HDLC_BUFFER_MAX) {
        rnsLog(`Discarding oversized HDLC frame (${this.dataBuffer.length} bytes)`, LogLevel.WARNING);
        this.inFrame = false;
        this.dataBuffer = [];
        this.escape = false;
        continue;
      }
      // Normal processing...
    }
  }
}
```

## Performance Characteristics

### Throughput

**Theoretical Maximum**:
- Bounded by baud rate: `bitrate / 10` bytes per second (8N1 serial)
- 9600 baud: ~960 bytes/sec (~7.7 Kbps)
- 115200 baud: ~11,520 bytes/sec (~92 Kbps)

**Practical Throughput**:
- Reduced by HDLC overhead: FLAG bytes and escape sequences
- Overhead: 2 bytes per frame (start/end FLAGS)
- Escape overhead: ~2% average (depends on data pattern)
- Effective: ~95-98% of theoretical maximum

**Frame Size Impact**:
- Larger frames more efficient (overhead amortized)
- MTU: 564 bytes balances efficiency and latency
- Minimum overhead: 2 bytes (0.35% at MTU)

### Latency

**Frame Latency**:
- Transmission time: `frame_size * 10 / baud_rate` seconds
- 564 bytes @ 115200: ~49ms
- 564 bytes @ 9600: ~587ms

**Processing Latency**:
- HDLC encoding: < 1ms (byte-by-byte processing)
- State machine parsing: < 1ms per frame
- Event loop overhead: minimal (event-driven)

**Total Latency**:
- Dominated by serial transmission time
- Processing overhead negligible vs transmission

### CPU Usage

**Encoding**:
- Linear with data size: O(n) byte iteration
- Minimal allocations (Buffer.concat)
- Escape overhead proportional to special byte frequency

**Decoding**:
- Linear with chunk size: O(n) byte iteration
- State machine: constant time per byte
- Zero-copy buffer accumulation (array push)

**Overall**:
- Low CPU utilization (< 1% typical)
- Event-driven architecture minimizes busy-waiting
- Efficient for embedded/low-power platforms

### Memory Usage

**Static Allocation**:
- SerialInterface instance: ~1KB
- SerialConnection: ~2KB
- State machine: ~100 bytes

**Dynamic Allocation**:
- HDLC data buffer: 0 - HDLC_BUFFER_MAX (1MB limit)
- Typical: < 1KB (single frame)
- Frame buffers: transient, GC'd after processing

**Peak Memory**:
- Bounded by HDLC_BUFFER_MAX (1MB hard limit)
- Typical operation: < 10KB total

## Use Cases

### Direct Microcontroller Communication

Connect to embedded systems, Arduino, ESP32, STM32, or other microcontrollers over USB-serial or UART interfaces.

**Configuration**:
```typescript
const mcu = new SerialInterface({
  name: "mcu_link",
  port: "/dev/ttyUSB0",        // Linux: /dev/ttyUSBx, /dev/ttyACMx
                                // macOS: /dev/cu.usbserial-*
                                // Windows: COM3, COM4, etc.
  speed: 115200,                // Match MCU configuration
  databits: 8,
  parity: 'N',
  stopbits: 1
});

await mcu.initialize();
```

**Benefits**:
- Direct hardware communication without network stack
- Low latency for real-time control
- Minimal overhead on resource-constrained devices
- HDLC framing provides reliability without CRC implementation

### Legacy Equipment Integration

Interface with older hardware, industrial equipment, or specialized devices using standard serial protocols.

**Configuration**:
```typescript
const legacy = new SerialInterface({
  name: "legacy_device",
  port: "COM1",
  speed: 9600,                  // Common legacy rate
  databits: 7,                  // 7-bit ASCII common in older systems
  parity: 'E',                  // Even parity for error detection
  stopbits: 2                   // Extra stop bit for reliability
});
```

**Applications**:
- Industrial automation systems
- Scientific instruments
- Test equipment
- PLC (Programmable Logic Controller) interfaces

### USB-to-Serial Converters

Use USB-to-serial adapters to extend Reticulum networks over serial infrastructure.

**Supported Adapters**:
- FTDI FT232, FT2232, FT4232 series
- Prolific PL2303
- Silicon Labs CP210x
- CH340/CH341
- Native USB-CDC devices

**Configuration**:
```typescript
const usb = new SerialInterface({
  name: "usb_serial",
  port: "/dev/ttyUSB0",         // Auto-assigned by OS
  speed: 115200,                // High speed for USB
  databits: 8,
  parity: 'N',
  stopbits: 1
});
```

### Remote Serial Devices

Access serial ports over virtual COM ports, serial-over-IP, or USB-over-network solutions.

**Virtual Port Types**:
- **pty/tty pairs**: Unix pseudo-terminals
- **socat tunnels**: Serial-over-TCP
- **ser2net**: Network serial port server
- **USB/IP**: USB device sharing over network

**Example (ser2net)**:
```typescript
// Access remote serial device via ser2net
const remote = new SerialInterface({
  name: "remote_serial",
  port: "/dev/ttyVirtualCOM0",  // Virtual port created by ser2net client
  speed: 115200,
  databits: 8,
  parity: 'N',
  stopbits: 1
});
```

### Multi-Drop Serial Networks

Create multi-node networks over RS-485 or other multi-drop serial topologies.

**Network Topology**:
```
Master Node ←→ RS-485 Bus ←→ Multiple Slave Nodes
```

**Configuration**:
```typescript
const rs485 = new SerialInterface({
  name: "rs485_network",
  port: "/dev/ttyRS485",        // RS-485 adapter port
  speed: 38400,                 // Balanced speed for bus
  databits: 8,
  parity: 'N',
  stopbits: 1
});
```

**Considerations**:
- HDLC framing provides collision detection/recovery
- Higher-layer protocols (Reticulum) handle addressing
- Physical layer handles bus arbitration
- Configure appropriate TX enable timing in adapter

## Best Practices

### Port Configuration

**Choose Appropriate Baud Rate**:
- Match device capabilities (query documentation)
- Higher rates reduce latency but may be unstable
- USB-serial: 115200+ typically stable
- Direct UART: Consider cable length and noise
- Legacy equipment: Often requires specific rates

**Verify Serial Parameters**:
```typescript
// Ensure parameters match connected device
const config = {
  name: "device",
  port: "/dev/ttyUSB0",
  speed: 115200,      // Must match device
  databits: 8,        // Usually 8 for binary data
  parity: 'N',        // None for HDLC (has own error detection)
  stopbits: 1         // 1 sufficient for modern hardware
};
```

**Platform-Specific Port Names**:
- **Linux**: `/dev/ttyUSB*`, `/dev/ttyACM*`, `/dev/ttyS*`
- **macOS**: `/dev/cu.usbserial-*`, `/dev/cu.usbmodem*`
- **Windows**: `COM1`, `COM2`, ..., `COM256`

### Connection Management

**Handle Disconnections Gracefully**:
```typescript
// Rely on automatic reconnection
const serial = new SerialInterface(config);
await serial.initialize();

// Interface automatically reconnects on disconnect
// Monitor serial.online to track connection state
```

**Disable Reconnection When Appropriate**:
```typescript
// For temporary interfaces or testing
serial.shouldReconnect = false;  // Disable before detach
await serial.detach();           // Clean shutdown
```

**Monitor Connection State**:
```typescript
// Check online status before critical operations
if (!serial.online) {
  console.warn("Serial interface offline, waiting for reconnection...");
}

// Or implement custom connection monitoring
serial.connection?.on('disconnect', () => {
  console.warn("Serial port disconnected, auto-reconnecting...");
});
```

### Data Handling

**Respect MTU Limits**:
```typescript
// SerialInterface.hwMtu = 564 bytes
const maxPayload = 564;
if (data.length > maxPayload) {
  // Fragment at higher layer (Transport handles this)
  console.warn("Payload exceeds MTU, will be fragmented");
}
```

**Handle Partial Frames**:
- Interface handles frame splitting automatically
- No application action required
- State machine persists across chunks

**Monitor Statistics**:
```typescript
// Track throughput and health
setInterval(() => {
  console.log(`RX: ${serial.rxb} bytes, TX: ${serial.txb} bytes`);
  console.log(`Online: ${serial.online}`);
}, 10000);
```

### Error Recovery

**Trust State Machine Recovery**:
- State machine automatically recovers from parse errors
- No manual intervention required
- Oversized frames automatically discarded

**Log and Monitor Errors**:
```typescript
// Connection errors logged automatically
// Monitor logs for patterns indicating hardware issues

// Check for frequent reconnections
let reconnectCount = 0;
serial.connection?.on('disconnect', () => {
  reconnectCount++;
  if (reconnectCount > 10) {
    console.error("Frequent reconnections, check hardware");
  }
});
```

**Handle Initialization Failures**:
```typescript
try {
  await serial.initialize();
} catch (error) {
  console.error("Failed to initialize serial interface:", error);
  // Check port name, permissions, hardware connection
  // Verify device not already open by another process
}
```

### Performance Optimization

**Optimize Baud Rate**:
```typescript
// Higher rates reduce latency
const highSpeed = new SerialInterface({
  name: "fast",
  port: "/dev/ttyUSB0",
  speed: 921600,    // Very high speed (if supported)
  databits: 8,
  parity: 'N',
  stopbits: 1
});

// Test stability at higher rates:
// - Monitor for frame errors
// - Check reconnection frequency
// - Verify data integrity
// - Reduce rate if issues occur
```

**Minimize Escape Overhead**:
- HDLC escape overhead depends on data content
- Random data: ~0.8% escape rate (2/256 bytes)
- Structured data: varies by format
- Consider data encoding at application layer if overhead critical

**Batch Operations**:
```typescript
// Transport layer handles batching
// Serial interface processes frames as received
// No application-level batching needed
```

### Security Considerations

**Physical Access Required**:
- Serial interfaces require physical device access
- Consider physical security of serial ports
- Lock down exposed serial connectors

**No Built-In Authentication**:
- HDLC provides framing only, no security
- Implement authentication at application layer
- Use Reticulum's built-in cryptographic identity

**Device Permissions**:
```bash
# Linux: Grant user access to serial port
sudo usermod -a -G dialout $USER
# Or use udev rules for specific devices

# Check permissions
ls -l /dev/ttyUSB0
# Should show group 'dialout' with rw permissions
```

### Testing and Debugging

**Test with Serial Loopback**:
```typescript
// Connect TX to RX (pins 2-3 on DB9)
// Data transmitted should be received back
const loopback = new SerialInterface({
  name: "loopback",
  port: "/dev/ttyUSB0",
  speed: 115200,
  databits: 8,
  parity: 'N',
  stopbits: 1
});

await loopback.initialize();
const testData = Buffer.from("Hello, Serial!");
loopback.processOutgoing(testData);
// Should receive same data back via processIncoming
```

**Monitor HDLC Frames**:
```bash
# Use serial monitor to view raw frames
# Should see FLAG (0x7E) delimiters
screen /dev/ttyUSB0 115200

# Or use minicom
minicom -D /dev/ttyUSB0 -b 115200

# Or intercept with socat
socat -x /dev/ttyUSB0,raw,b115200 SYSTEM:'tee raw.log'
```

**Debug State Machine**:
```typescript
// Add logging to handleHdlcData for debugging
private handleHdlcData(chunk: Buffer): void {
  console.log("Received chunk:", chunk.length, "bytes");
  console.log("State: inFrame=", this.inFrame, "escape=", this.escape);
  // ... existing processing
}
```

### Deployment

**Document Serial Configuration**:
```typescript
// Maintain configuration documentation
/*
 * Serial Interface Configuration
 * 
 * Device: XYZ-1000 Data Logger
 * Port: /dev/ttyUSB0 (Linux), COM3 (Windows)
 * Baud: 115200 (factory default)
 * Format: 8N1 (8 data, no parity, 1 stop)
 * 
 * Notes:
 * - Requires FTDI driver version 2.12.36+
 * - Hardware flow control disabled
 * - Auto-reconnection enabled
 */
```

**Automate Port Detection**:
```typescript
// Detect available serial ports programmatically
import { SerialPort } from 'serialport';

async function findDevice(): Promise<string> {
  const ports = await SerialPort.list();
  const device = ports.find(p => 
    p.manufacturer?.includes('FTDI') ||
    p.vendorId === '0403'  // FTDI vendor ID
  );
  return device?.path || '/dev/ttyUSB0';
}

const port = await findDevice();
const serial = new SerialInterface({ name: "auto", port, speed: 115200 });
```

**Handle Platform Differences**:
```typescript
import * as os from 'os';

function getPlatformPort(): string {
  const platform = os.platform();
  if (platform === 'win32') return 'COM3';
  if (platform === 'darwin') return '/dev/cu.usbserial-A1B2C3D4';
  return '/dev/ttyUSB0';  // Linux and others
}

const serial = new SerialInterface({
  name: "cross_platform",
  port: getPlatformPort(),
  speed: 115200
});
```

## See Also

- [Serial Interface Reference](Interface_Serial_Reference.md) - Complete API documentation
- [KISS Interface Summary](Interface_KISS_Summary.md) - KISS TNC protocol interface
- [AX25KISS Interface Summary](Interface_AX25KISS_Summary.md) - AX.25 packet radio interface
- [Interface Base Reference](Interface_Base_Reference.md) - Common interface functionality
- [Transport Summary](Transport_Summary.md) - Reticulum routing and transport layer
