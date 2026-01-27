# RNode Interface - Summary

## Overview

The RNode Interface provides long-range, low-power wireless connectivity for Reticulum over LoRa (Long Range) radio hardware. It consists of three complementary classes: **RNodeInterface** for single-channel operation, **RNodeMultiInterface** for managing multiple logical channels on multi-radio hardware, and **RNodeSubInterface** representing individual channels within a multi-channel configuration.

The RNode Interface enables Reticulum networks to operate over extreme distances (up to 100+ km line-of-sight) with minimal power consumption, making it ideal for off-grid communications, remote monitoring, emergency networks, and mesh networking applications. It uses an extended KISS (Keep It Simple, Stupid) protocol over USB serial, TCP/IP, or Bluetooth Low Energy connections to configure and communicate with RNode hardware devices.

RNode is an open-source LoRa transceiver platform based on Semtech SX127x/SX126x chips, providing ultra-long range wireless communication with configurable frequency (137 MHz to 3 GHz), bandwidth (125/250/500 kHz), spreading factor (SF7-SF12), coding rate (4/5 to 4/8), and transmit power (1-30 dBm hardware dependent). The interface handles device detection, configuration, carrier sense, packet framing, and automatic reconnection, presenting a unified interface to Reticulum's Transport layer.

## Architecture

![RNode Interface Architecture](Interfaces/rnode_architecture.png)

The RNode Interface architecture implements a three-tier hierarchy for flexible hardware management:

```
                    Application Layer
                  (Reticulum Transport)
                           ↕
        ┌──────────────────────────────────────┐
        │     RNode Interface Layer            │
        │  ┌────────────────────────────────┐  │
        │  │   RNodeInterface               │  │  Single Channel
        │  │   - Single radio device        │  │
        │  │   - Direct serial/TCP/BLE      │  │
        │  │   - Independent operation      │  │
        │  └────────────────────────────────┘  │
        │                 OR                    │
        │  ┌────────────────────────────────┐  │
        │  │  RNodeMultiInterface           │  │  Multi-Channel
        │  │  - Shared physical connection  │  │
        │  │  - Channel multiplexing        │  │
        │  │  - Sub-interface management    │  │
        │  │    ┌──────────────────────┐    │  │
        │  │    │ RNodeSubInterface 0  │    │  │
        │  │    │ RNodeSubInterface 1  │    │  │
        │  │    │ RNodeSubInterface 2  │    │  │
        │  │    └──────────────────────┘    │  │
        │  └────────────────────────────────┘  │
        └──────────────────────────────────────┘
                           ↕
        ┌──────────────────────────────────────┐
        │   KISS Protocol Layer                │
        │  - Frame encoding/decoding           │
        │  - Command processing                │
        │  - Escape sequences                  │
        │  - Channel multiplexing (multi)      │
        └──────────────────────────────────────┘
                           ↕
        ┌──────────────────────────────────────┐
        │   Physical Connection Layer          │
        │  ┌────────────────────────────────┐  │
        │  │  SerialConnection (USB/UART)   │  │
        │  │  TCPConnection (Network)       │  │
        │  │  BLEConnection (Bluetooth LE)  │  │
        │  └────────────────────────────────┘  │
        └──────────────────────────────────────┘
                           ↕
                    RNode Hardware
                  (LoRa Radio Module)
```

### Component Interaction

- **RNodeInterface**: Manages a single LoRa radio channel with direct connection to hardware. Handles KISS protocol framing, configuration commands, and bidirectional data flow. Suitable for most use cases with one radio device per interface.

- **RNodeMultiInterface**: Manages multiple logical radio channels on a single physical device (dual-radio hardware or TDMA-capable). Multiplexes/demultiplexes KISS frames based on sub-interface index, distributes configuration commands, and coordinates transmission scheduling across channels.

- **RNodeSubInterface**: Represents an individual logical channel within a multi-interface configuration. Operates independently with its own frequency, spreading factor, bandwidth, and power settings, but routes all I/O through the parent's shared connection.

- **PhysicalConnection**: Abstraction layer supporting three connection types:
  - **Serial**: Direct USB/UART connection (e.g., `/dev/ttyUSB0`, `COM3`)
  - **TCP**: Network connection to remote RNode or gateway (e.g., `tcp://192.168.1.100:4242`)
  - **BLE**: Bluetooth Low Energy wireless connection (e.g., `ble://RNode-A1B2`)

- **KISS Protocol**: Extended Keep It Simple Stupid protocol for radio modem communication. Provides frame delimiting (FEND), escape sequences (FESC/TFEND/TFESC), configuration commands (frequency, bandwidth, power, SF, CR), and sub-interface selection for multi-channel operation.

## Key Classes

### RNodeInterface

**Purpose**: Provides single-channel LoRa radio interface with complete device management and KISS protocol handling.

**Responsibilities**:
- Detect and open physical connection (serial/TCP/BLE)
- Configure RNode hardware parameters via KISS commands
- Encode outgoing packets with KISS framing and escape sequences
- Decode incoming KISS frames and extract payloads
- Monitor connection health and automatically reconnect on failure
- Report signal quality metrics (RSSI, SNR)
- Manage radio state (on/off) and carrier sense

**Key Methods**:
- `constructor(config)`: Create interface with validated configuration
- `initialize()`: Open connection and configure device (base class method)
- `performInitialization()`: Protected async method for actual initialization work
- `processOutgoing(data)`: Frame and transmit data via LoRa
- `processIncoming(data)`: Receive and forward decoded packets
- `detectCarrierType()`: Parse port string to determine connection type
- `openPort()`: Establish physical connection based on carrier type
- `initRadio()`: Configure RNode device via KISS commands
- `processKISSData()`: Process incoming bytes using KISS state machine
- `detach()`: Disable radio transceiver, send leave, close connection
- `disableRadio()`: Send CMD_RADIO_STATE (0x00) to turn off radio
- `leave()`: Send leave command before disconnect

**Key Properties**:
- `port`: Connection string (serial path, tcp://host:port, ble://name)
- `frequency`: LoRa operating frequency in Hz (default: 867 MHz)
- `bandwidth`: Channel bandwidth in Hz (default: 125 kHz)
- `txpower`: Transmit power in dBm (default: 14)
- `sf`: Spreading factor 7-12 (default: 7)
- `cr`: Coding rate denominator 5-8 (default: 5)
- `connection`: Active PhysicalConnection instance
- `online`: Current operational status
- `hwMtu`: Hardware MTU (508 bytes)

**Lifecycle**: Created → Initialized → Configuring → Online → Active → [Reconnecting on failure] → Detached

### RNodeMultiInterface

**Purpose**: Manages multiple logical LoRa channels on a single multi-radio hardware device with frame multiplexing.

**Responsibilities**:
- Create and manage RNodeSubInterface instances for each channel
- Open shared physical connection to multi-channel device
- Multiplex outgoing frames with sub-interface index encoding
- Demultiplex incoming frames and route to correct sub-interface
- Send sub-interface-specific configuration commands
- Coordinate transmission scheduling across channels
- Track active sub-interface count
- Handle shared connection lifecycle

**Key Methods**:
- `constructor(config)`: Create multi-interface with sub-interface definitions
- `processIncoming(data)`: Demultiplex KISS frame by index and route to sub
- `processOutgoing(data, sourceSubInterface)`: Multiplex frame with index
- `clientCount()`: Return number of active sub-interfaces

**Key Properties**:
- `port`: Physical connection string (shared by all sub-interfaces)
- `subinterfaces`: Array of RNodeSubInterface instances
- `clientsConnected`: Count of active sub-interfaces
- `connection`: Shared PhysicalConnection instance

**Constants**:
- `MAX_SUBINTERFACES`: Maximum 11 sub-interfaces per device

**Lifecycle**: Created → Sub-interfaces created → Connection opened → All subs configured → Active → Detached

### RNodeSubInterface

**Purpose**: Represents a single logical channel within a multi-channel RNode device with independent radio parameters.

**Responsibilities**:
- Maintain independent LoRa configuration (frequency, SF, BW, power)
- Process incoming packets for this specific channel
- Process outgoing packets and delegate to parent for transmission
- Track per-channel statistics (TX/RX byte counts)
- Appear as independent Interface to Transport layer

**Key Methods**:
- `constructor(parent, name, index, frequency, bandwidth, txpower, sf, cr)`: Create sub-interface
- `processIncoming(data)`: Forward received packet to Transport
- `processOutgoing(data)`: Send packet via parent with channel routing

**Key Properties**:
- `parent`: Reference to managing RNodeMultiInterface
- `index`: Sub-interface index (0-11) for frame multiplexing
- `frequency`: Channel-specific frequency in Hz
- `bandwidth`: Channel-specific bandwidth in Hz
- `txpower`: Channel-specific transmit power in dBm
- `sf`: Channel-specific spreading factor
- `cr`: Channel-specific coding rate

**Usage**: Created by RNodeMultiInterface during initialization, not directly instantiated by applications.

### KISS Protocol Class

**Purpose**: Provides KISS protocol constants and utility functions for frame encoding.

**Static Constants**:
- `FEND` (0xC0): Frame End delimiter
- `FESC` (0xDB): Frame Escape indicator
- `TFEND` (0xDC): Transposed FEND (escaped representation)
- `TFESC` (0xDD): Transposed FESC (escaped representation)
- `CMD_DATA` (0x00): Data frame command
- `CMD_FREQUENCY` (0x01): Set frequency command
- `CMD_BANDWIDTH` (0x02): Set bandwidth command
- `CMD_TXPOWER` (0x03): Set TX power command
- `CMD_SF` (0x04): Set spreading factor command
- `CMD_CR` (0x05): Set coding rate command
- `CMD_RADIO_STATE` (0x09): Radio on/off command
- `CMD_READY` (0x0F): Device ready signal
- `CMD_SEL_INT` (0x10): Select sub-interface command

**Static Methods**:
- `escape(data)`: Escape special KISS bytes in payload data

## Data Flow

### Initialization Flow

![RNode Initialization Sequence](Interfaces/rnode_initialization.png)

The initialization sequence configures the RNode hardware through a series of KISS commands:

```
Application
    ↓
Create RNodeInterface(config)
    ↓
detectCarrierType() - Parse port string  
    ↓
Call initialize() (base class)
    ↓
Calls performInitialization()
    ↓
openPort() - Create PhysicalConnection
    ↓
Open serial/TCP/BLE connection
    ↓
setupConnectionHandlers() - Register event handlers
    ↓
initRadio() - Detect device and configure:
    ├─ detectDevice() - Send detect sequence
    ├─ checkFirmwareVersion() - Validate firmware >= 1.52
    ├─ setRadioParameters():
    │   ├─ CMD_FREQUENCY (4 bytes, big-endian)
    │   ├─ CMD_BANDWIDTH (4 bytes, big-endian)
    │   ├─ CMD_TXPOWER (1 byte)
    │   ├─ CMD_SF (1 byte)
    │   └─ CMD_CR (1 byte)
    ├─ enableRadio() - CMD_RADIO_STATE (0x01)
    ├─ validateConfiguration()
    ├─ startFrameTimeoutMonitoring()
    └─ startHeartbeatMonitoring()
    ↓
Set online = true, interfaceReady = true
    ↓
Ready for packet transmission
```

### Shutdown Flow

The shutdown sequence properly disables the radio transceiver before closing the connection:

```
Application calls detach()
    ↓
Set shouldReconnect = false, online = false
    ↓
Stop all monitoring timers:
    ├─ stopTimeoutMonitoring()
    ├─ stopDisplayUpdates()
    └─ stopIdBeacon()
    ↓
Clear timeout handles
    ↓
Disable radio transceiver:
    ├─ disableRadio() - Send CMD_RADIO_STATE (0x00)
    ├─ Wait up to 3 seconds for response
    ├─ Verify rState === 0x00 (radio OFF)
    └─ Log error if radio fails to disable, but continue
    ↓
Send leave command:
    └─ leave() - Notify device of disconnect
    ↓
Close connection with 10-second timeout
    ↓
Clear connection reference
    ↓
Interface detached, radio powered down
```

**Important**: Radio transceiver is properly disabled (powered off) during shutdown to prevent the device from continuing to transmit after the interface is closed. This was added to address hardware remaining on-air after detachment.

### Outbound Data Flow (Transmission)

![RNode Data Flow](Interfaces/rnode_data_flow.png)

The outbound data flow encapsulates packets with KISS framing for LoRa transmission:

```
Transport Layer
    ↓
processOutgoing(data)
    ↓
Escape special bytes:
  - FEND (0xC0) → FESC (0xDB) + TFEND (0xDC)
  - FESC (0xDB) → FESC (0xDB) + TFESC (0xDD)
    ↓
Build KISS frame:
  FEND + CMD_DATA + escaped_payload + FEND
    ↓
Write frame to PhysicalConnection
    ↓
Send via Serial/TCP/BLE
    ↓
RNode Hardware
    ↓
LoRa Modulation with configured parameters:
  - Frequency (e.g., 867 MHz)
  - Bandwidth (e.g., 125 kHz)
  - Spreading Factor (e.g., SF7)
  - Coding Rate (e.g., 4/5)
  - TX Power (e.g., 14 dBm)
    ↓
RF Transmission over LoRa
```

### Inbound Data Flow (Reception)

The inbound data flow extracts payloads from received KISS frames:

```
RF Reception on LoRa frequency
    ↓
LoRa Demodulation in RNode hardware
    ↓
Encode as KISS frame
    ↓
Send to PhysicalConnection
    ↓
Data event received
    ↓
parseKISSData(data) - State machine:
  - Wait for FEND (frame start)
  - Accumulate frame bytes
  - Unescape special sequences:
    * FESC + TFEND → FEND
    * FESC + TFESC → FESC
  - On FEND (frame end), process frame
    ↓
processKISSFrame(frame)
    ↓
Extract command byte and payload
    ↓
If CMD_DATA: processIncoming(payload)
    ↓
Forward to Transport Layer
```

### Multi-Interface Data Flow

![RNode Multi-Interface Management](Interfaces/rnode_multi_interface.png)

Multi-interface operation adds multiplexing/demultiplexing layer:

```
Outbound (per sub-interface):
SubInterface.processOutgoing(data)
    ↓
Parent.processOutgoing(data, subInterface)
    ↓
Build command byte: CMD_DATA | subInterface.index
    ↓
Frame: FEND + CMD_SEL_INT + index + FEND +
       FEND + (CMD_DATA|index) + payload + FEND
    ↓
Transmit via shared connection

Inbound:
Receive KISS frame from hardware
    ↓
Parent.processIncoming(data)
    ↓
Extract sub-interface index from command byte
    ↓
Route to SubInterface[index].processIncoming(payload)
    ↓
Forward to Transport Layer with sub-interface as source
```

## Key Features

### LoRa Modulation Parameters

**Frequency**: Operating frequency in Hz, must match all nodes in network. Common ISM bands:
- 433 MHz: Longer range, better obstacle penetration, larger antennas
- 868 MHz: EU ISM band, good balance of range and antenna size
- 915 MHz: US/Americas ISM band
- 2.4 GHz: Shorter range, smaller antennas, higher bandwidth

**Bandwidth**: Channel bandwidth determining data rate and receiver selectivity:
- 125 kHz: Longest range, lowest data rate (~5.5 kbps at SF7)
- 250 kHz: Medium range, medium data rate
- 500 kHz: Shortest range, highest data rate (~21.9 kbps at SF7)

**Spreading Factor (SF)**: LoRa chirp spreading factor affecting range vs data rate:
- SF7: Fastest (5.5 kbps @ 125 kHz), shortest range, least resistant to interference
- SF8-SF11: Increasing range and interference resistance, decreasing speed
- SF12: Slowest (300 bps @ 125 kHz), longest range (100+ km LOS), most robust

**Coding Rate (CR)**: Forward error correction overhead:
- 4/5: Least redundancy, fastest speed, least error correction
- 4/6: Light error correction
- 4/7: Medium error correction
- 4/8: Most redundancy, slowest speed, most error correction

**TX Power**: Transmit power in dBm (hardware and regulatory dependent):
- 1-10 dBm: Low power for short range or power-constrained devices
- 14 dBm: Default, ~25mW, regulatory compliant in many regions
- 17-20 dBm: High power for maximum range (hardware and regulatory dependent)

### KISS Protocol

The RNode Interface uses an extended KISS protocol for configuration and data transfer:

**Frame Structure**:
```
FEND (0xC0) + command_byte + data_bytes + FEND (0xC0)
```

**Escape Sequences** (applied to data_bytes only):
```
FEND in data  → FESC + TFEND (0xDB 0xDC)
FESC in data  → FESC + TFESC (0xDB 0xDD)
```

**Configuration Commands**:
- `CMD_FREQUENCY`: Set operating frequency (4 bytes, big-endian, Hz)
- `CMD_BANDWIDTH`: Set channel bandwidth (4 bytes, big-endian, Hz)
- `CMD_TXPOWER`: Set transmit power (1 byte, dBm)
- `CMD_SF`: Set spreading factor (1 byte, 7-12)
- `CMD_CR`: Set coding rate (1 byte, 5-8 representing 4/5 to 4/8)
- `CMD_RADIO_STATE`: Turn radio on (0x01) or off (0x00)

**Data Transfer**:
- `CMD_DATA`: Transmit or receive packet data
- `CMD_READY`: Device initialization complete and ready

**Multi-Interface Commands**:
- `CMD_SEL_INT`: Select sub-interface for subsequent commands (1 byte index)

### Carrier Sense and Collision Avoidance

![RNode Carrier Detection Logic](Interfaces/rnode_carrier_detection.png)

The RNode hardware implements listen-before-talk (LBT) carrier sense multiple access with collision avoidance (CSMA/CA):

**Pre-Transmission Checks**:
1. Verify interface is online and connection is available
2. Build KISS frame with escaped payload
3. Validate frame structure

**Hardware CSMA/CA** (performed by RNode firmware):
1. Check if channel is currently busy (another transmission detected)
2. If busy: Random backoff period, then re-check
3. If clear: Begin LoRa modulation and RF transmission
4. Monitor for transmission completion or collision

**Post-Transmission**:
1. Update TX byte statistics
2. On error: Set interface offline, trigger reconnection if enabled

This ensures compliance with regulatory requirements for ISM band operation and reduces packet collisions in shared spectrum.

### Connection Types

**Serial/USB Connection** (default):
- Direct connection via USB-to-serial or hardware UART
- Port format: `/dev/ttyUSB0` (Linux), `COM3` (Windows), `/dev/cu.usbserial-*` (macOS)
- Baud rate: 115200 (RNode standard)
- Configuration: 8N1 (8 data bits, no parity, 1 stop bit)
- Most common and reliable connection method

**TCP/IP Connection**:
- Network connection to remote RNode or gateway
- Port format: `tcp://hostname:port` (e.g., `tcp://192.168.1.100:4242`)
- Useful for accessing remote radios over LAN/Internet
- Allows multiple clients to share one RNode device
- Adds network latency to radio latency

**Bluetooth Low Energy (BLE) Connection**:
- Wireless connection to BLE-enabled RNode devices
- Port format: `ble://device_name` or `ble://MAC_address`
- Examples: `ble://RNode-A1B2`, `ble://00:11:22:33:44:55`
- Uses Nordic UART Service for transparent serial emulation
- Eliminates cables but adds BLE latency and complexity

### Automatic Reconnection

The RNodeInterface automatically attempts reconnection on connection loss:

**Reconnection Logic**:
1. Detect disconnect event from PhysicalConnection
2. Check `shouldReconnect` flag (disabled during intentional detach)
3. Enter reconnection loop with 5-second delay between attempts
4. Limit to 100 attempts before giving up
5. On successful reconnection, reconfigure device and resume operation

**Reconnection Scenarios**:
- USB cable temporarily disconnected/reconnected
- Serial device power cycled
- TCP connection dropped due to network issues
- BLE connection lost due to range or interference

The interface remains registered with Transport during reconnection, and resumes operation seamlessly once connection is restored.

## Performance Characteristics

### Throughput and Latency

**Data Rate** (at 125 kHz bandwidth):
- SF7: ~5.5 kbps (fastest)
- SF8: ~3.1 kbps
- SF9: ~1.8 kbps
- SF10: ~980 bps
- SF11: ~440 bps
- SF12: ~293 bps (longest range)

**Latency Components**:
- KISS framing overhead: < 1 ms
- Serial/connection transmission: 1-10 ms
- LoRa time-on-air (SF7, 50 byte packet, 125 kHz): ~50-80 ms
- LoRa time-on-air (SF12, 50 byte packet, 125 kHz): ~1500-2500 ms
- Carrier sense delay: 0-100 ms (if channel busy)

**Hardware MTU**: 508 bytes (including overhead)

### Range Characteristics

**Typical Ranges** (dependent on environment, antennas, and line-of-sight):

SF7 (shortest range, fastest):
- Urban: 1-2 km
- Suburban: 3-5 km
- Rural: 8-15 km
- Line-of-sight: 15-25 km

SF12 (longest range, slowest):
- Urban: 5-8 km
- Suburban: 10-20 km
- Rural: 30-50 km
- Line-of-sight: 100-200 km (record: 702 km)

**Range Factors**:
- Spreading factor: Higher SF = longer range
- TX power: Higher power = longer range (regulatory and hardware limited)
- Antenna gain: Better antennas significantly extend range
- Frequency: Lower frequencies penetrate obstacles better
- Environment: Buildings, foliage, and terrain reduce range
- Interference: Noise floor and other transmitters affect sensitivity

### Power Consumption

**Typical Current Draw** (3.3V operation):
- Sleep mode: < 1 µA
- Idle (radio off): ~15 mA
- Receive mode: ~12-15 mA
- Transmit (14 dBm): ~40-50 mA
- Transmit (20 dBm): ~120-150 mA

**Battery Life Estimates** (2000 mAh battery, 1% duty cycle):
- Low power (14 dBm TX): ~2-4 weeks
- High power (20 dBm TX): ~1-2 weeks
- Receive-mostly: ~3-6 weeks

LoRa's low data rate and efficient modulation make it ideal for battery-powered remote sensors and monitoring applications.

## Use Cases

### Off-Grid Communications

**Scenario**: Emergency communication network after natural disaster

**Configuration**:
```typescript
const emergency = new RNodeInterface({
  name: 'emergency_radio',
  port: '/dev/ttyUSB0',
  frequency: 868_000_000,  // EU ISM band
  bandwidth: 125_000,      // Maximum range
  txpower: 17,             // High power
  sf: 10,                  // Long range, robust
  cr: 7                    // High error correction
});
```

**Benefits**: No infrastructure required, 20-30 km range, works without power grid or cellular networks, resilient to interference.

### Long-Range IoT Monitoring

**Scenario**: Remote environmental sensors spread across 50 km area

**Configuration**:
```typescript
const sensor = new RNodeInterface({
  name: 'remote_sensor',
  port: '/dev/ttyUSB0',
  frequency: 433_000_000,  // Better obstacle penetration
  bandwidth: 125_000,      // Maximum range
  txpower: 14,             // Standard power (battery friendly)
  sf: 12,                  // Maximum range
  cr: 5                    // Minimum overhead (energy efficient)
});
```

**Benefits**: Extreme range (50-100+ km), low power consumption (months on battery), penetrates foliage and terrain.

### Multi-Band Gateway

**Scenario**: Gateway bridging different frequency bands and data rates

**Configuration**:
```typescript
const gateway = new RNodeMultiInterface({
  name: 'multi_gateway',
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
    },
    {
      name: 'medium_915',
      frequency: 915_000_000,
      bandwidth: 125_000,
      txpower: 14,
      sf: 9,
      cr: 5
    }
  ]
});
```

**Benefits**: Simultaneous operation on multiple bands, different speed/range tradeoffs per channel, connects devices with varying requirements.

### Mesh Networking

**Scenario**: Distributed mesh network across rural community

**Configuration**:
```typescript
const meshNode = new RNodeInterface({
  name: 'mesh_node',
  port: '/dev/ttyUSB0',
  frequency: 868_000_000,
  bandwidth: 125_000,
  txpower: 14,
  sf: 8,                   // Balance of range and speed
  cr: 6                    // Good error correction for multi-hop
});
```

**Benefits**: Each node extends network coverage, self-healing topology, no single point of failure, scales to many nodes.

### Remote Gateway via TCP

**Scenario**: Access remote RNode device over Internet/LAN

**Configuration**:
```typescript
const remote = new RNodeInterface({
  name: 'remote_gateway',
  port: 'tcp://gateway.example.com:4242',
  frequency: 868_000_000,
  bandwidth: 125_000,
  txpower: 14,
  sf: 9,
  cr: 5
});
```

**Benefits**: Share one radio among multiple clients, access remote radio installations, centralized monitoring, no physical connection required.

## Hardware Configuration

### Supported RNode Devices

**Official RNode Hardware**:
- RNode (Mark Qvist design): SX1276/SX1278 based, 433/868/915 MHz variants
- T-Beam: ESP32 + SX127x + GPS
- LilyGO LoRa32: ESP32 + SX127x
- Heltec LoRa32: ESP32 + SX127x + OLED display

**Firmware Requirements**:
- Minimum version: 1.52 or higher
- Open-source RNode firmware from github.com/markqvist/RNode_Firmware

### Connection Setup

**Serial/USB Setup**:
1. Connect RNode device via USB cable
2. Identify serial port: `ls /dev/tty*` (Linux/macOS) or Device Manager (Windows)
3. Ensure user has serial port permissions: `sudo usermod -a -G dialout $USER` (Linux)
4. Configure interface with port path

**TCP Gateway Setup**:
1. Run RNode gateway software on server with physical radio
2. Configure gateway to listen on TCP port (default 4242)
3. Ensure firewall allows connections
4. Configure interface with `tcp://hostname:port`

**BLE Setup**:
1. Ensure RNode firmware has BLE support enabled
2. Pair device with operating system Bluetooth settings
3. Identify device name or MAC address
4. Configure interface with `ble://name` or `ble://address`

### Antenna Selection

**Frequency-Specific Antennas** (must match operating frequency):
- 433 MHz: ~17 cm quarter-wave, ~65 cm half-wave
- 868 MHz: ~8.6 cm quarter-wave, ~34 cm half-wave
- 915 MHz: ~8.2 cm quarter-wave, ~32 cm half-wave

**Antenna Types**:
- **Whip/Wire**: Omnidirectional, easy to deploy, 2-3 dBi gain
- **Dipole**: Omnidirectional, better performance, 2-5 dBi gain
- **Yagi**: Directional, high gain (8-15 dBi), point-to-point links
- **Collinear**: Omnidirectional, high gain (5-10 dBi), base stations

**Installation Tips**:
- Elevate antenna as high as possible (line-of-sight matters)
- Avoid obstructions (buildings, trees, metal)
- Use quality coaxial cable for long runs (minimize loss)
- Ground properly for lightning protection
- Consider weatherproofing for outdoor installations

### Regulatory Considerations

**ISM Band Compliance**:
- Use appropriate frequency for your region (433/868/915 MHz)
- Respect duty cycle limits (EU: 1% or 10% depending on sub-band)
- Stay within power limits (typically 25-100 mW EIRP)
- RNode firmware may enforce regulatory restrictions

**Amateur Radio Licensing**:
- Licensed amateur radio operators may use wider frequencies and higher power
- Requires appropriate license (Technician/General/Extra in US, Foundation/Intermediate/Full in UK)
- Check local regulations before transmitting

## Best Practices

### Frequency and Spreading Factor Selection

**Choose Frequency Based On**:
- Regional regulations (EU: 868 MHz, US: 915 MHz, etc.)
- Antenna availability and size constraints
- Desired range (lower frequencies penetrate obstacles better)
- Local interference levels

**Choose Spreading Factor Based On**:
- Required range (higher SF = longer range)
- Data rate requirements (lower SF = faster speed)
- Network topology (mesh networks benefit from balanced SF)
- Link budget and interference environment

**Adaptive Strategy**:
```typescript
// Start with balanced settings
sf: 9,  // Good range and reasonable speed

// For critical links, increase SF:
sf: 11,  // More robust, longer range

// For high-throughput local links:
sf: 7,   // Maximum speed, shorter range
```

### Power Management

**Battery-Powered Nodes**:
- Use minimum necessary TX power for link budget
- Consider SF12 with low power instead of SF7 with high power
- Implement sleep mode when not transmitting/receiving
- Choose efficient spreading factor for required range

**Mains-Powered Gateways**:
- Use higher power for extended coverage
- Support multiple channels for diverse network needs
- Provide reliable always-on connectivity

### Network Architecture

**Star Topology** (single gateway, multiple endpoints):
```
        [Gateway with high-power, good antenna]
              /        |        \
        [Sensor]   [Sensor]   [Sensor]
```
- Simple management
- Gateway single point of failure
- Limited by gateway range

**Mesh Topology** (multi-hop routing):
```
    [Node] --- [Node] --- [Node]
       |          |          |
    [Node] --- [Node] --- [Node]
```
- Extended coverage through multi-hop
- Self-healing network
- More complex but resilient
- Reticulum Transport handles routing automatically

**Hybrid** (gateways + mesh):
```
    [Gateway 1] ~~~~~~ [Gateway 2]
         |                  |
      [Mesh]             [Mesh]
```
- Combines benefits of both approaches
- Gateways provide backbone connectivity
- Mesh extends local coverage

### Error Handling

**Connection Failures**:
```typescript
try {
  await rnode.initialize();
} catch (error) {
  console.error('Failed to initialize RNode:', error);
  // Check port path, permissions, firmware version
}
```

**Configuration Validation**:
```typescript
// Validate frequency is within hardware range
if (frequency < 137_000_000 || frequency > 3_000_000_000) {
  throw new Error('Frequency out of range');
}

// Validate spreading factor
if (sf < 7 || sf > 12) {
  throw new Error('Invalid spreading factor');
}
```

**Monitoring Connection Health**:
```typescript
rnode.connection?.on('disconnect', () => {
  console.warn('RNode disconnected, automatic reconnection will be attempted');
});

rnode.connection?.on('error', (err) => {
  console.error('RNode connection error:', err);
});
```

### Testing and Validation

**Link Quality Testing**:
1. Start with maximum SF and low power
2. Gradually reduce SF or increase distance
3. Monitor packet success rate
4. Note RSSI and SNR values
5. Choose SF with margin for reliability

**Range Testing**:
1. Use SF12 for maximum range tests
2. Transmit packets at regular intervals
3. Monitor reception at increasing distances
4. Document actual range vs theoretical
5. Note environmental factors affecting range

**Interference Testing**:
1. Monitor background noise with spectrum analyzer
2. Test in different locations and times of day
3. Use coding rate 7 or 8 if high interference
4. Consider frequency changes if persistent issues

## Integration with Reticulum

### Transport Layer Integration

RNode interfaces register with Reticulum Transport and handle packet routing automatically:

```typescript
import { Reticulum } from './Reticulum';
import { RNodeInterface } from './interfaces/RNodeInterface';

// Create Reticulum instance
const reticulum = await Reticulum.createInstance();

// Create and initialize RNode interface
const rnode = new RNodeInterface({
  name: 'rnode0',
  port: '/dev/ttyUSB0',
  frequency: 868_000_000,
  bandwidth: 125_000,
  txpower: 14,
  sf: 9,
  cr: 5
});

await rnode.initialize();

// Register interface with Transport (automatic in initialize)
// Transport layer now routes packets via this interface
```

### Packet Forwarding

The interface transparently handles bidirectional packet flow:

**Outbound** (Transport → LoRa):
```
Transport.outbound(packet, interface)
    ↓
RNodeInterface.processOutgoing(data)
    ↓
KISS frame encoding
    ↓
Serial/TCP/BLE transmission
    ↓
LoRa RF transmission
```

**Inbound** (LoRa → Transport):
```
LoRa RF reception
    ↓
KISS frame received
    ↓
RNodeInterface.parseKISSData()
    ↓
RNodeInterface.processIncoming(data)
    ↓
Transport.inbound(data, interface)
    ↓
Packet routing and processing
```

### Multi-Interface Scenarios

**Multiple Independent Radios**:
```typescript
// Separate interfaces on different frequencies
const radio868 = new RNodeInterface({
  name: 'rnode_868',
  port: '/dev/ttyUSB0',
  frequency: 868_000_000,
  sf: 7
});

const radio433 = new RNodeInterface({
  name: 'rnode_433',
  port: '/dev/ttyUSB1',
  frequency: 433_000_000,
  sf: 10
});

// Transport uses both for redundancy and diversity
```

**Single Multi-Channel Radio**:
```typescript
// One device with multiple logical channels
const multiRadio = new RNodeMultiInterface({
  name: 'multi_rnode',
  port: '/dev/ttyUSB0',
  subinterfaces: [
    { name: 'fast', frequency: 868_000_000, sf: 7, ... },
    { name: 'long', frequency: 868_000_000, sf: 12, ... },
  ]
});

// Transport sees each sub-interface independently
```

## Common Patterns

### Reliable Long-Range Configuration

```typescript
const longRange = new RNodeInterface({
  name: 'long_range',
  port: '/dev/ttyUSB0',
  frequency: 433_000_000,   // Best obstacle penetration
  bandwidth: 125_000,       // Narrowest (longest range)
  txpower: 17,              // High power
  sf: 11,                   // Very long range
  cr: 7                     // High error correction
});
```

### Fast Local Configuration

```typescript
const fastLocal = new RNodeInterface({
  name: 'fast_local',
  port: '/dev/ttyUSB0',
  frequency: 868_000_000,   // EU ISM band
  bandwidth: 500_000,       // Widest (fastest speed)
  txpower: 10,              // Low power sufficient
  sf: 7,                    // Fastest speed
  cr: 5                     // Minimum overhead
});
```

### Balanced General-Purpose Configuration

```typescript
const balanced = new RNodeInterface({
  name: 'balanced',
  port: '/dev/ttyUSB0',
  frequency: 868_000_000,   // EU ISM band
  bandwidth: 125_000,       // Good range
  txpower: 14,              // Standard power
  sf: 9,                    // Balanced speed/range
  cr: 6                     // Moderate error correction
});
```

### Frequency Diversity Configuration

```typescript
const diversity = new RNodeMultiInterface({
  name: 'diversity',
  port: '/dev/ttyUSB0',
  subinterfaces: [
    {
      name: 'primary',
      frequency: 868_100_000,
      bandwidth: 125_000,
      txpower: 14,
      sf: 9,
      cr: 5
    },
    {
      name: 'secondary',
      frequency: 868_300_000,  // Different frequency
      bandwidth: 125_000,
      txpower: 14,
      sf: 9,
      cr: 5
    }
  ]
});
```

## Troubleshooting

### Connection Issues

**Problem**: Interface fails to initialize
- **Check**: Serial port path is correct
- **Check**: User has permission to access serial port
- **Check**: Device is powered and connected
- **Check**: No other application is using the port
- **Solution**: Verify with `ls -l /dev/ttyUSB*` and `sudo usermod -a -G dialout $USER`

**Problem**: TCP connection fails
- **Check**: Gateway is running and listening on correct port
- **Check**: Firewall allows connections
- **Check**: Hostname resolves correctly
- **Solution**: Test with `telnet hostname port` or `nc hostname port`

**Problem**: BLE connection fails
- **Check**: Device is advertising and within range
- **Check**: Bluetooth is enabled on host
- **Check**: Noble/Noble-mac package is installed
- **Solution**: Scan for devices with `sudo hcitool lescan` (Linux)

### Configuration Issues

**Problem**: Device doesn't respond to configuration
- **Check**: Firmware version is 1.52 or higher
- **Check**: Device is in correct mode (not in bootloader)
- **Check**: Baud rate matches device (115200 standard)
- **Solution**: Power cycle device, update firmware if needed

**Problem**: Invalid frequency or parameters
- **Check**: Frequency is within hardware range (check device specs)
- **Check**: Spreading factor is 7-12
- **Check**: Coding rate is 5-8
- **Solution**: Consult RNode hardware documentation for supported ranges

### Communication Issues

**Problem**: Packets not received
- **Check**: Both ends using same frequency, bandwidth, SF, CR
- **Check**: Devices are within range (test with maximum SF)
- **Check**: Antennas are properly connected and appropriate for frequency
- **Solution**: Start with SF12 for testing, reduce when link confirmed

**Problem**: High packet loss
- **Check**: RSSI and SNR values (check RNode logs)
- **Check**: Interference from other devices
- **Check**: Antenna quality and positioning
- **Solution**: Increase SF, increase power, improve antennas, reduce distance

**Problem**: Slow performance
- **Check**: Spreading factor (higher SF = slower speed)
- **Check**: Bandwidth (narrower = slower speed)
- **Check**: Coding rate (higher CR = more overhead)
- **Solution**: Reduce SF if range permits, increase bandwidth if available

### Hardware Issues

**Problem**: Device disconnects randomly
- **Check**: USB cable quality and connections
- **Check**: Power supply stability
- **Check**: Device temperature (may be overheating at high power)
- **Solution**: Replace cable, add cooling, reduce TX power

**Problem**: Poor range performance
- **Check**: Antenna is appropriate for frequency
- **Check**: Antenna connections are secure
- **Check**: Line-of-sight path exists
- **Solution**: Elevate antennas, use higher gain antennas, increase SF/power

## See Also

- [Interface Base Reference](Interface_Base_Reference.md) - Base interface functionality
- [Transport Summary](Transport_Summary.md) - Packet routing and forwarding
- [Reticulum Summary](Reticulum_Summary.md) - Overall system architecture
- [TCP Interface Summary](Interface_TCP_Summary.md) - Network interfaces for comparison
- [UDP Interface Summary](Interface_UDP_Summary.md) - Datagram interfaces for comparison
- [RNode Reference](Interface_RNode_Reference.md) - Detailed API documentation
- [RNode Firmware](https://github.com/markqvist/RNode_Firmware) - RNode device firmware
- [LoRa Basics](https://lora-developers.semtech.com/) - LoRa technology documentation
