# Backbone Interface Summary

## Overview

**BackboneInterface** provides high-capacity TCP-based infrastructure links for Reticulum networks. It serves as an alias for TCPServerInterface, optimized for backbone connections between network nodes. In the Python implementation, BackboneInterface uses Linux-specific epoll for high-performance I/O multiplexing, but the TypeScript implementation leverages Node.js's libuv, which automatically provides efficient event-driven I/O across all platforms (epoll on Linux, kqueue on macOS, IOCP on Windows).

BackboneInterface and BackboneClientInterface maintain API compatibility with Python Reticulum while delivering equivalent performance through Node.js's native async I/O capabilities.

## Key Features

- **High-Capacity**: Designed for backbone-level network throughput
- **Cross-Platform**: Efficient I/O on Linux, macOS, and Windows
- **Infrastructure-Grade**: Suitable for permanent network infrastructure
- **API Compatible**: Drop-in replacement for Python BackboneInterface
- **Built on TCP**: Leverages reliable TCP transport with TCPServerInterface
- **Zero Additional Overhead**: No performance penalty vs direct TCP usage

## Architecture

![Backbone Interface Architecture](Interfaces/backbone_architecture.png)

### Component Hierarchy

```
BackboneInterface extends TCPServerInterface
    ↓
TCPServerInterface extends Interface
    ↓
Uses Node.js libuv for async I/O
    ↓
Platform-specific I/O multiplexing:
    - Linux: epoll
    - macOS: kqueue
    - Windows: IOCP
```

### Design Philosophy

The TypeScript implementation simplifies the architecture by recognizing that Node.js already provides optimal I/O performance:

**Python Implementation**:
- Explicit epoll usage (Linux-only)
- Manual event loop integration
- Platform-specific code paths

**TypeScript Implementation**:
- Node.js libuv (cross-platform)
- Automatic optimization
- Single unified code path

This design reduces complexity while maintaining full performance and API compatibility.

## Core Classes

### BackboneInterface

High-capacity server interface for infrastructure links. Extends TCPServerInterface with backbone-specific semantics.

**Key Properties**:
- Inherits all TCPServerInterface properties
- Automatically uses optimal I/O multiplexing per platform
- Maintains API compatibility with Python version

**Key Methods**:
- `constructor(config)`: Initialize backbone server interface
- All TCPServerInterface methods available
- `toString()`: Returns backbone-specific string representation

**Usage**:
```typescript
const backbone = new BackboneInterface({
  name: 'backbone_server',
  enabled: true,
  listen_ip: '0.0.0.0',
  listen_port: 4242
});
```

### BackboneClientInterface

Client counterpart for connecting to backbone servers. Extends TCPClientInterface.

**Key Properties**:
- Inherits all TCPClientInterface properties
- Maintains persistent connection to backbone server
- Automatic reconnection on disconnect

**Key Methods**:
- `constructor(config, socket?)`: Initialize backbone client
- All TCPClientInterface methods available
- `toString()`: Returns backbone-specific string representation

**Usage**:
```typescript
const backboneClient = new BackboneClientInterface({
  name: 'backbone_client',
  enabled: true,
  target_host: 'backbone.reticulum.network',
  target_port: 4242
});
```

### BackboneInterfaceHelpers

Static helper methods for compatibility with Python API. These are no-ops in the TypeScript implementation since Node.js handles I/O automatically.

**Methods**:
- `addListener()`: No-op (Node.js handles listening)
- `addClientSocket()`: No-op (Node.js handles socket events)
- `txReady()`: No-op (Node.js handles write readiness)

These exist purely for API compatibility and can be safely ignored.

## Use Cases

### 1. Regional Network Hubs

Connect Reticulum network regions via backbone links:

```typescript
// Regional hub server
const hub = new BackboneInterface({
  name: 'regional_hub',
  listen_ip: '0.0.0.0',
  listen_port: 4242
});

// Connect to hub from remote location
const remoteClient = new BackboneClientInterface({
  name: 'remote_site',
  target_host: 'hub.region.example.com',
  target_port: 4242
});
```

### 2. Internet Backbone Links

Provide high-capacity internet connectivity for Reticulum networks:

```typescript
const internetBackbone = new BackboneInterface({
  name: 'internet_backbone',
  listen_ip: '0.0.0.0',
  listen_port: 4242,
  ifac_size: 16  // Higher capacity
});
```

### 3. Data Center Interconnects

Link multiple data center locations:

```typescript
// Primary data center
const dcPrimary = new BackboneInterface({
  name: 'dc_primary',
  listen_ip: '10.0.1.10',
  listen_port: 4242
});

// Secondary data center connects to primary
const dcSecondary = new BackboneClientInterface({
  name: 'dc_secondary',
  target_host: '10.0.1.10',
  target_port: 4242
});
```

### 4. Mesh Network Aggregation

Aggregate multiple local mesh networks:

```typescript
// Aggregation point
const aggregator = new BackboneInterface({
  name: 'mesh_aggregator',
  listen_ip: '0.0.0.0',
  listen_port: 4242
});

// Multiple mesh networks connect
const mesh1 = new BackboneClientInterface({
  name: 'mesh_north',
  target_host: 'aggregator.example.com',
  target_port: 4242
});

const mesh2 = new BackboneClientInterface({
  name: 'mesh_south',
  target_host: 'aggregator.example.com',
  target_port: 4242
});
```

### 5. Permanent Infrastructure Links

Establish permanent infrastructure connections:

```typescript
const infrastructure = new BackboneInterface({
  name: 'infrastructure_backbone',
  listen_ip: '0.0.0.0',
  listen_port: 4242,
  ifac_size: 16,     // High capacity
  outgoing: true     // Allow routing
});
```

## Data Flow

![Backbone Data Flow](Interfaces/backbone_data_flow.png)

### Server-Side Flow

```
Client Connect → BackboneInterface.handleClient()
    ↓
Spawn BackboneClientInterface for client
    ↓
Client sends data → BackboneClientInterface.processIncoming()
    ↓
Transport.inbound() → Route to destinations
    ↓
Transport.outbound() → BackboneClientInterface.processOutgoing()
    ↓
Send to client
```

### Client-Side Flow

```
BackboneClientInterface.connect()
    ↓
TCP connection to server
    ↓
Send data → processOutgoing() → TCP socket
    ↓
Receive data → TCP socket → processIncoming()
    ↓
Transport.inbound() → Local delivery
```

## Performance Characteristics

### Throughput

- **Theoretical Maximum**: Limited by network bandwidth and TCP performance
- **Typical LAN**: 100 Mbps - 1 Gbps
- **Typical WAN**: Varies by connection (1 Mbps - 100 Mbps+)
- **Localhost**: Multi-gigabit (limited by CPU, not network)

### Latency

- **LAN**: <1 ms typical
- **WAN**: 10-100+ ms depending on distance
- **Processing Overhead**: <0.1 ms per packet

### Scalability

- **Maximum Connections**: Thousands (limited by system resources)
- **CPU Usage**: <1% per connection during idle
- **Memory**: ~1-2 MB per active connection
- **File Descriptors**: 1 per connection

### Efficiency

Node.js libuv provides automatic optimization:

| Platform | I/O Mechanism | Efficiency |
|----------|--------------|------------|
| Linux | epoll | Excellent (O(1) per event) |
| macOS | kqueue | Excellent (O(1) per event) |
| Windows | IOCP | Excellent (O(1) per event) |

No manual optimization required - Node.js handles it automatically.

## Configuration

BackboneInterface uses the same configuration as TCPServerInterface:

```typescript
interface BackboneConfig {
  name: string;              // Interface name (required)
  enabled?: boolean;         // Enable interface (default: true)
  listen_ip?: string;        // IP to bind (default: '127.0.0.1')
  listen_port?: number;      // Port to bind (default: 4242)
  ifac_size?: number;        // Interface size (default: 16 for backbone)
  outgoing?: boolean;        // Allow outgoing (default: true)
  target_ip?: string;        // Client mode: target IP
  target_port?: number;      // Client mode: target port
}
```

### Server Configuration Example

```typescript
const config = {
  name: 'backbone_server',
  enabled: true,
  listen_ip: '0.0.0.0',      // Listen on all interfaces
  listen_port: 4242,          // Standard Reticulum port
  ifac_size: 16,              // High capacity
  outgoing: true              // Allow routing
};

const backbone = new BackboneInterface(config);
```

### Client Configuration Example

```typescript
const config = {
  name: 'backbone_client',
  enabled: true,
  target_host: 'backbone.example.com',
  target_port: 4242,
  ifac_size: 16
};

const client = new BackboneClientInterface(config);
```

## Comparison with TCPServerInterface

BackboneInterface is essentially an alias for TCPServerInterface with:

1. **Naming**: Clarifies intent (backbone vs general TCP)
2. **Defaults**: May have different default values (e.g., ifac_size)
3. **Semantics**: Indicates high-capacity infrastructure use
4. **API Compatibility**: Maintains Python Reticulum compatibility

**Functional Equivalence**:
```typescript
// These are functionally identical
const backbone = new BackboneInterface(config);
const tcp = new TCPServerInterface(config);
```

**When to use BackboneInterface**:
- Infrastructure links between network nodes
- High-capacity permanent connections
- Backbone network topology
- Python Reticulum compatibility

**When to use TCPServerInterface**:
- General TCP server functionality
- Application-level servers
- Testing and development
- When "backbone" semantics don't apply

## Platform Differences

### Python Implementation (Linux)

```python
# Uses explicit epoll (Linux-only)
import select

epoll = select.epoll()
epoll.register(socket.fileno(), select.EPOLLIN | select.EPOLLOUT)

# Manual event loop
events = epoll.poll(timeout=1)
for fileno, event in events:
    # Handle event
```

### TypeScript Implementation (Cross-Platform)

```typescript
// Uses Node.js libuv (automatic, cross-platform)
const server = net.createServer((socket) => {
  // Node.js automatically uses optimal I/O multiplexing
  socket.on('data', (data) => handleData(data));
  socket.on('error', (err) => handleError(err));
});

server.listen(4242);
// libuv automatically selects: epoll (Linux), kqueue (macOS), IOCP (Windows)
```

**Result**: Same performance, simpler code, broader platform support.

## Best Practices

### 1. Use Appropriate Interface Size

```typescript
// Backbone links typically use larger ifac_size
const backbone = new BackboneInterface({
  name: 'backbone',
  listen_port: 4242,
  ifac_size: 16  // Higher capacity than default
});
```

### 2. Configure Firewall Rules

```bash
# Linux iptables
sudo iptables -A INPUT -p tcp --dport 4242 -j ACCEPT

# Ubuntu ufw
sudo ufw allow 4242/tcp
```

### 3. Monitor Connection Health

```typescript
const backbone = new BackboneInterface(config);

// Monitor client connections
backbone.on('clientConnected', (clientId) => {
  console.log(`Backbone client connected: ${clientId}`);
});

backbone.on('clientDisconnected', (clientId) => {
  console.log(`Backbone client disconnected: ${clientId}`);
});
```

### 4. Implement Redundancy

```typescript
// Primary backbone
const primary = new BackboneClientInterface({
  name: 'backbone_primary',
  target_host: 'backbone1.example.com',
  target_port: 4242
});

// Fallback backbone
const fallback = new BackboneClientInterface({
  name: 'backbone_fallback',
  target_host: 'backbone2.example.com',
  target_port: 4242
});

// Both interfaces provide redundant paths
```

### 5. Use TLS for Internet Backbones

For internet-facing backbones, consider wrapping in TLS:

```typescript
import * as tls from 'tls';
import * as fs from 'fs';

const options = {
  key: fs.readFileSync('server-key.pem'),
  cert: fs.readFileSync('server-cert.pem')
};

const tlsServer = tls.createServer(options, (socket) => {
  // Wrap in BackboneInterface
  const backbone = new BackboneClientInterface(config, socket);
});

tlsServer.listen(4243);  // TLS backbone port
```

## Troubleshooting

### Port Already in Use

**Error**: `Error: EADDRINUSE: address already in use`

**Solution**:
```bash
# Find process using port
netstat -an | grep 4242
lsof -i :4242

# Kill process or use different port
```

### Connection Refused

**Error**: `Error: ECONNREFUSED`

**Solution**:
1. Verify server is running
2. Check firewall rules
3. Verify correct IP/port
4. Check network connectivity

### High Memory Usage

**Symptom**: Memory usage grows with connections

**Solution**:
```typescript
// Limit maximum connections
const backbone = new BackboneInterface(config);

let connectionCount = 0;
const MAX_CONNECTIONS = 1000;

backbone.on('connection', (socket) => {
  if (connectionCount >= MAX_CONNECTIONS) {
    socket.end('Server full\n');
    socket.destroy();
    return;
  }
  connectionCount++;
  
  socket.on('close', () => {
    connectionCount--;
  });
});
```

## See Also

- [TCP Interface Reference](Interface_TCP_Reference.md) - Base TCP functionality
- [TCPServerInterface](Interface_TCP_Summary.md) - TCP server details
- [Transport Layer](Transport_Reference.md) - Routing and transport
- [Interface Base Reference](Interface_Base_Reference.md) - Interface fundamentals

## References

- Source Code: [BackboneInterface.ts](../src/interfaces/BackboneInterface.ts)
- TCP Interface: [TCPInterface.ts](../src/interfaces/TCPInterface.ts)
- Node.js Net Module: [https://nodejs.org/api/net.html](https://nodejs.org/api/net.html)
- libuv Documentation: [https://libuv.org/](https://libuv.org/)
