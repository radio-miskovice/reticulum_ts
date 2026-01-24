# Reticulum Interfaces System - Overview

## Overview

The Reticulum Interfaces system provides the communication layer for sending and receiving packets across various network transport mechanisms. Each interface type adapts Reticulum's packet protocol to a specific physical or virtual transport, enabling Reticulum networks to operate over diverse connectivity options from serial ports to I2P.

Interfaces are organized into several categories based on their transport mechanism and use case:

### Core Architecture

All interfaces inherit from the base `Interface` class which provides:
- Packet ingress/egress control
- Announce rate limiting and queuing  
- MTU optimization based on bitrate
- Interface authentication (IFAC)
- Network state management

### Interface Categories

#### Network Interfaces
High-level network transports operating at Layer 3/4:
- **[TCPInterface](Interface_TCP_Summary.md)** - TCP client and server connections
- **[UDPInterface](Interface_UDP_Summary.md)** - UDP unicast and broadcast
- **[I2PInterface](Interface_I2P_Summary.md)** - Anonymous routing via I2P network
- **[BackboneInterface](Interface_Backbone_Summary.md)** - High-capacity TCP backbone links

#### Local/IPC Interfaces
Inter-process communication for local Reticulum instances:
- **[LocalInterface](Interface_Local_Summary.md)** - Unix socket / named pipe communication

#### Serial and Radio Interfaces
Physical layer communications over serial connections:
- **[SerialInterface](Interface_Serial_Summary.md)** - Raw serial port communication
- **[KISSInterface](Interface_KISS_Summary.md)** - KISS TNC protocol for radio modems
- **[AX25KISSInterface](Interface_AX25KISS_Summary.md)** - AX.25 with KISS framing
- **[RNodeInterface](Interface_RNode_Summary.md)** - RNode radio hardware (single, multi, sub-interfaces)

#### Auto-Discovery Interfaces
Self-organizing mesh networks:
- **[AutoInterface](Interface_Auto_Summary.md)** - Automatic peer discovery via multicast/broadcast

#### Utility Interfaces
Support and specialized interfaces:
- **[PipeInterface](Interface_Pipe_Summary.md)** - Named pipes for process integration
- **[PhysicalConnection](Interface_PhysicalConnection_Summary.md)** - Physical connection management and tracking

## Interface Lifecycle

```
CREATED → INITIALIZING → ONLINE ↔ OFFLINE → FAILED
   ↑                                           ↓
   └─────────────── (restart) ────────────────┘
```

All interfaces follow a standard lifecycle:

1. **CREATED** - Constructor completed, object instantiated
2. **INITIALIZING** - Async setup (opening ports, establishing connections)
3. **ONLINE** - Ready to send and receive packets
4. **OFFLINE** - Temporarily unavailable (may recover)
5. **FAILED** - Initialization or operation failed permanently

## Interface Modes

Interfaces operate in different modes depending on network topology:

| Mode | Purpose | Routing | Typical Use Case |
|------|---------|---------|------------------|
| FULL | Full mesh participant | Yes | Backbone routers, infrastructure nodes |
| POINT_TO_POINT | Direct node-to-node link | Limited | Serial connections, dedicated links |
| ACCESS_POINT | Network access provider | Yes | Wi-Fi APs, base stations |
| ROAMING | Mobile client | No | Laptops, mobile devices |
| BOUNDARY | Network edge marker | Limited | Firewall interfaces, edge gateways |
| GATEWAY | Inter-network bridge | Yes | Protocol translators, network bridges |

## Common Features

### Ingress Control

All interfaces implement ingress control to prevent network flooding:

- **Burst Detection** - Monitors incoming announce frequency
- **Announce Holding** - Queues announces during burst periods
- **Selective Release** - Releases held announces based on hop count
- **Rate Limiting** - Enforces maximum announce frequency

### Announce Queuing

Outbound announces are queued and rate-limited:

- **CAP-based Limiting** - Respects announced channel capacity
- **Queue Management** - FIFO with expiration for stale announces
- **Adaptive Timing** - Adjusts transmission timing based on network conditions

### MTU Optimization

Interfaces automatically optimize MTU based on bitrate:

| Bitrate | MTU | Typical Transport |
|---------|-----|-------------------|
| ≥1 Gbps | 524,288 | High-speed backbone |
| 750 Mbps - 1 Gbps | 262,144 | Fast Ethernet |
| 400-750 Mbps | 131,072 | Medium Ethernet |
| 200-400 Mbps | 65,536 | Wi-Fi, fast radio |
| 100-200 Mbps | 32,768 | Standard Wi-Fi |
| 10-100 Mbps | 16,384 | Slow Wi-Fi, fast radio |
| 5-10 Mbps | 8,192 | Basic radio links |
| 2-5 Mbps | 4,096 | Low-speed radio |
| 1-2 Mbps | 2,048 | Very low-speed radio |
| 62.5 Kbps - 1 Mbps | 1,024 | LoRa, packet radio |

### Interface Authentication (IFAC)

Interfaces can require authentication for access:

- **Network Key** - Shared secret for network membership
- **Identity Signing** - Cryptographic identity verification
- **Signature Validation** - Proof of authorized access

## HDLC Framing

Serial-oriented interfaces use HDLC byte-stuffing protocol:

- **Frame Delimiter** - 0x7E marks frame boundaries
- **Escape Character** - 0x7D with XOR 0x20 escape mask
- **Byte Stuffing** - Escapes FLAG and ESC bytes in data

## Performance Characteristics

Interface performance varies by transport type:

| Category | Latency | Throughput | Reliability | Power |
|----------|---------|------------|-------------|-------|
| TCP/UDP | Low (1-50ms) | High (Mbps-Gbps) | High | Medium |
| Serial/Radio | Medium (10-500ms) | Low (Kbps-Mbps) | Medium | Low-High |
| I2P | High (1-10s) | Low (Kbps) | Medium | Medium |
| Local IPC | Very Low (<1ms) | Very High | Very High | Low |

## Configuration

Interfaces are configured via the Reticulum configuration file. Common parameters:

```ini
[[Interface Name]]
  type = <InterfaceType>
  enabled = true/false
  
  # Transport-specific settings
  port = <port_number>
  device = <device_path>
  
  # Common interface settings  
  mode = FULL | POINT_TO_POINT | ACCESS_POINT | ROAMING | BOUNDARY | GATEWAY
  bitrate = <bits_per_second>
  outgoing = true/false
  incoming = true/false
  forward = true/false
  
  # IFAC authentication
  ifac_size = <bytes>
  ifac_netname = <network_name>
  ifac_netkey = <hex_key>
  
  # Rate control
  announce_rate_target = <announces_per_hour>
  announce_rate_grace = <announces>
  announce_rate_penalty = <announces>
```

## Best Practices

### Interface Selection

✓ **Use Local Interfaces** for IPC between local processes  
✓ **Use TCP/UDP** for reliable high-speed networks  
✓ **Use AutoInterface** for automatic mesh discovery  
✓ **Use RNode/KISS** for radio/LoRa hardware  
✓ **Use I2P** for anonymous routing requirements  

✗ Avoid mixing modes inappropriately (e.g., ROAMING with forwarding enabled)  
✗ Don't use high MTUs on low-bitrate interfaces  
✗ Avoid disabling ingress control on public-facing interfaces  

### Rate Limiting

✓ **Configure announce rates** based on channel capacity  
✓ **Use burst protection** on shared medium interfaces  
✓ **Enable ingress control** to prevent flooding  
✓ **Monitor held announce counts** to detect issues  

✗ Don't disable rate limiting on resource-constrained devices  
✗ Avoid overly aggressive rate limits that starve the network  

### Security

✓ **Enable IFAC** on public or semi-public interfaces  
✓ **Use strong network keys** (256-bit entropy minimum)  
✓ **Separate networks** with different IFAC credentials  
✓ **Monitor authentication failures** for intrusion attempts  

✗ Never share IFAC keys over insecure channels  
✗ Don't reuse network keys across different networks  

### Performance Tuning

✓ **Set appropriate bitrates** for MTU optimization  
✓ **Use fixed MTU** when bitrate varies unpredictably  
✓ **Enable AUTOCONFIGURE_MTU** for dynamic conditions  
✓ **Monitor txb/rxb** statistics for bottleneck detection  

✗ Avoid setting MTU larger than transport can handle  
✗ Don't disable MTU autoconfiguration without good reason  

## Visual Reference

Interface architecture and relationships:

![Interfaces Architecture](Interfaces/architecture.png)

Interface lifecycle state machine:

![Interface Lifecycle](Interfaces/lifecycle.png)

Ingress control and announce handling:

![Ingress Control Flow](Interfaces/ingress_control.png)

## See Also

- [Reticulum_Reference](Reticulum_Reference.md) - Core system
- [Transport_Summary](Transport_Summary.md) - Packet routing
- [Packet_Summary](Packet_Summary.md) - Packet structure
- [Configuration Guide](config.md) - Interface configuration details

## Individual Interface Documentation

### Network Interfaces
- [TCP Interface Summary](Interface_TCP_Summary.md) | [TCP Interface Reference](Interface_TCP_Reference.md)
- [UDP Interface Summary](Interface_UDP_Summary.md) | [UDP Interface Reference](Interface_UDP_Reference.md)
- [I2P Interface Summary](Interface_I2P_Summary.md) | [I2P Interface Reference](Interface_I2P_Reference.md)
- [Backbone Interface Summary](Interface_Backbone_Summary.md) | [Backbone Interface Reference](Interface_Backbone_Reference.md)

### Local/IPC Interfaces
- [Local Interface Summary](Interface_Local_Summary.md) | [Local Interface Reference](Interface_Local_Reference.md)

### Serial and Radio Interfaces
- [Serial Interface Summary](Interface_Serial_Summary.md) | [Serial Interface Reference](Interface_Serial_Reference.md)
- [KISS Interface Summary](Interface_KISS_Summary.md) | [KISS Interface Reference](Interface_KISS_Reference.md)
- [AX25KISS Interface Summary](Interface_AX25KISS_Summary.md) | [AX25KISS Interface Reference](Interface_AX25KISS_Reference.md)
- [RNode Interface Summary](Interface_RNode_Summary.md) | [RNode Interface Reference](Interface_RNode_Reference.md)

### Auto-Discovery Interfaces
- [Auto Interface Summary](Interface_Auto_Summary.md) | [Auto Interface Reference](Interface_Auto_Reference.md)

### Utility Interfaces
- [Pipe Interface Summary](Interface_Pipe_Summary.md) | [Pipe Interface Reference](Interface_Pipe_Reference.md)
- [PhysicalConnection Summary](Interface_PhysicalConnection_Summary.md) | [PhysicalConnection Reference](Interface_PhysicalConnection_Reference.md)

### Base Interface
- [Base Interface Reference](Interface_Base_Reference.md) - Complete API reference for Interface base class
