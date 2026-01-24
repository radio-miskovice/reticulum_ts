# Reticulum Interfaces API Reference

Complete API reference documentation for all Reticulum interface types.

## Reference Organization

This reference is organized into individual documents for each interface type. All interfaces inherit from the base `Interface` class, which provides core functionality for packet handling, rate limiting, and network management.

## Base Interface Class

The foundation for all interface types:

- **[Interface Base Reference](Interface_Base_Reference.md)** - Complete API reference for the base Interface class, including:
  - Constructor and lifecycle management
  - Packet transmission and reception methods
  - Ingress control and announce rate limiting
  - MTU optimization and configuration
  - HDLC framing utilities
  - Interface authentication (IFAC)
  - Statistics and monitoring

## Network Interface References

High-level network transports operating at Layer 3/4:

### TCP Interface
- **[TCP Interface Reference](Interface_TCP_Reference.md)**
- Classes: `TCPClientInterface`, `TCPServerInterface`
- Transport: TCP/IP client-server connections
- Use Cases: Internet connectivity, LANs, reliable point-to-point links

### UDP Interface
- **[UDP Interface Reference](Interface_UDP_Reference.md)**
- Class: `UDPInterface`
- Transport: UDP unicast and broadcast
- Use Cases: Local networks, broadcast discovery, low-latency links

### I2P Interface
- **[I2P Interface Reference](Interface_I2P_Reference.md)**
- Classes: `I2PInterface`, `I2PInterfacePeer`
- Transport: I2P anonymous routing network
- Use Cases: Privacy-focused networks, censorship resistance, anonymous routing

### Backbone Interface
- **[Backbone Interface Reference](Interface_Backbone_Reference.md)**
- Classes: `BackboneInterface`, `BackboneClientInterface`
- Transport: High-capacity TCP backbone connections
- Use Cases: Network infrastructure, high-throughput links, mesh backbones

## Local/IPC Interface References

Inter-process communication for local Reticulum instances:

### Local Interface
- **[Local Interface Reference](Interface_Local_Reference.md)**
- Classes: `LocalClientInterface`, `LocalServerInterface`
- Transport: Unix sockets (Linux/Mac), Named pipes (Windows)
- Use Cases: Multi-process applications, service integration, local routing

## Serial and Radio Interface References

Physical layer communications over serial connections:

### Serial Interface
- **[Serial Interface Reference](Interface_Serial_Reference.md)**
- Class: `SerialInterface`
- Transport: Raw serial port (RS-232, USB-Serial)
- Use Cases: Direct serial connections, custom protocols, embedded systems

### KISS Interface
- **[KISS Interface Reference](Interface_KISS_Reference.md)**
- Class: `KISSInterface`
- Transport: KISS TNC protocol over serial
- Use Cases: Radio modems, TNC devices, packet radio

### AX25KISS Interface
- **[AX25KISS Interface Reference](Interface_AX25KISS_Reference.md)**
- Class: `AX25KISSInterface`
- Transport: AX.25 protocol with KISS framing
- Use Cases: Amateur radio APRS, AX.25 networks, ham radio

### RNode Interface
- **[RNode Interface Reference](Interface_RNode_Reference.md)**
- Classes: `RNodeInterface`, `RNodeMultiInterface`, `RNodeSubInterface`
- Transport: RNode LoRa radio hardware
- Use Cases: LoRa networks, long-range radio, off-grid communication

## Auto-Discovery Interface References

Self-organizing mesh networks:

### Auto Interface
- **[Auto Interface Reference](Interface_Auto_Reference.md)**
- Classes: `AutoInterface`, `AutoInterfacePeer`
- Transport: Automatic peer discovery via multicast/broadcast
- Use Cases: Zero-configuration networks, mesh topologies, peer discovery

## Utility Interface References

Support and specialized interfaces:

### Pipe Interface
- **[Pipe Interface Reference](Interface_Pipe_Reference.md)**
- Class: `PipeInterface`
- Transport: Named pipes for process integration
- Use Cases: Process piping, command-line tools, stream processing

### Physical Connection
- **[PhysicalConnection Reference](Interface_PhysicalConnection_Reference.md)**
- Class: `PhysicalConnection`
- Transport: Physical connection management layer
- Use Cases: Connection tracking, physical layer abstraction, multi-connection management

## Quick Reference Matrix

| Interface | Primary Transport | Typical Bitrate | MTU Range | Latency | Reliability |
|-----------|-------------------|-----------------|-----------|---------|-------------|
| **TCPClientInterface** | TCP/IP | 1 Mbps - 10 Gbps | 1,024 - 524,288 | Low (1-50ms) | High |
| **TCPServerInterface** | TCP/IP | 1 Mbps - 10 Gbps | 1,024 - 524,288 | Low (1-50ms) | High |
| **UDPInterface** | UDP | 1 Mbps - 1 Gbps | 1,024 - 65,536 | Very Low (<1-10ms) | Medium |
| **I2PInterface** | I2P Network | 10 Kbps - 1 Mbps | 500 - 4,096 | High (1-10s) | Medium |
| **BackboneInterface** | TCP/IP | 10 Mbps - 10 Gbps | 16,384 - 524,288 | Low (1-20ms) | High |
| **LocalClientInterface** | Unix Socket / Named Pipe | Virtual (unlimited) | 524,288+ | Very Low (<1ms) | Very High |
| **LocalServerInterface** | Unix Socket / Named Pipe | Virtual (unlimited) | 524,288+ | Very Low (<1ms) | Very High |
| **SerialInterface** | RS-232 / USB-Serial | 9,600 bps - 115 Kbps | 256 - 1,024 | Medium (10-100ms) | High |
| **KISSInterface** | Serial + KISS Protocol | 1,200 bps - 115 Kbps | 256 - 1,024 | Medium (50-500ms) | Medium |
| **AX25KISSInterface** | Serial + AX.25 + KISS | 1,200 bps - 19.2 Kbps | 256 - 512 | High (100-1000ms) | Medium |
| **RNodeInterface** | LoRa Radio | 250 bps - 300 Kbps | 256 - 1,024 | High (100-2000ms) | Medium |
| **RNodeMultiInterface** | Multiple LoRa Radios | 250 bps - 300 Kbps | 256 - 1,024 | High (100-2000ms) | Medium |
| **AutoInterface** | UDP Multicast/Broadcast | 1 Mbps - 1 Gbps | 1,024 - 16,384 | Low (1-10ms) | Medium |
| **PipeInterface** | Named Pipe / FIFO | Variable | 1,024 - 65,536 | Low (1-50ms) | Medium |

## Common API Patterns

### Interface Initialization

All interfaces follow a common initialization pattern:

```typescript
// Synchronous construction
const iface = new SomeInterface(config);

// Async initialization
await iface.initialize();

// Check state
if (iface.state === InterfaceState.ONLINE) {
  // Interface ready
}
```

### Packet Transmission

```typescript
// Send packet data
iface.processOutgoing(packetData);

// Check if interface can send
if (iface.OUT && iface.online) {
  // Interface is ready for transmission
}
```

### Configuration Methods

All interfaces support configuration inspection:

```typescript
// Get interface name
const name = iface.toString();

// Get interface hash
const hash = iface.getHash();

// Check connectivity
const isOnline = iface.online;
const state = iface.state; // InterfaceState enum
```

### Statistics

```typescript
// Transmitted bytes
const sent = iface.txb;

// Received bytes
const received = iface.rxb;

// Interface age
const age = iface.age(); // seconds since creation

// Client count (server interfaces)
const clients = iface.clientCount();
```

## Interface State Management

All interfaces use the `InterfaceState` enum:

```typescript
enum InterfaceState {
  CREATED = 0,      // Constructor completed
  INITIALIZING = 1, // Async initialization in progress
  ONLINE = 2,       // Ready to send/receive
  OFFLINE = 3,      // Temporarily unavailable
  FAILED = 4        // Initialization failed
}
```

## Interface Modes

All interfaces support mode configuration via `IFMode` enum:

```typescript
enum IFMode {
  FULL = 0x01,          // Full mesh routing
  POINT_TO_POINT = 0x02, // Direct connection
  ACCESS_POINT = 0x03,   // Network access provider
  ROAMING = 0x04,        // Mobile client
  BOUNDARY = 0x05,       // Network edge
  GATEWAY = 0x06         // Inter-network bridge
}
```

## HDLC Framing

Serial interfaces use HDLC utilities from the base Interface module:

```typescript
import { HDLC } from './interfaces/Interface';

// Escape data for framing
const escaped = HDLC.escape(data);

// Unescape received frame data
const unescaped = HDLC.unescape(frameData);

// Frame constants
HDLC.FLAG     // 0x7E - Frame delimiter
HDLC.ESC      // 0x7D - Escape character
HDLC.ESC_MASK // 0x20 - XOR mask for escaping
```

## Common Configuration Options

Most interfaces support these configuration parameters:

```typescript
interface InterfaceConfig {
  // Identity
  name?: string;
  
  // Mode and capabilities
  mode?: IFMode;
  enabled?: boolean;
  
  // Traffic direction
  outgoing?: boolean; // OUT - can send
  incoming?: boolean; // IN - can receive
  forward?: boolean;  // FWD - can forward
  
  // Interface Authentication (IFAC)
  ifac_size?: number;
  ifac_netname?: string;
  ifac_netkey?: string;
  
  // Performance
  bitrate?: number;
  
  // Rate control
  announce_rate_target?: number;
  announce_rate_grace?: number;
  announce_rate_penalty?: number;
}
```

## See Also

- [Interfaces_Summary](Interfaces_Summary.md) - Interfaces overview
- [Reticulum_Reference](Reticulum_Reference.md) - Core system API
- [Transport_Reference](Transport_Reference.md) - Routing and transport
- [Packet_Reference](Packet_Reference.md) - Packet structure and handling
- [Configuration Guide](config.md) - Detailed configuration examples
