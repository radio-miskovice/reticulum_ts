# TCP Interface - Summary

## Overview

The TCP Interface provides reliable network connectivity for Reticulum over TCP/IP networks. It consists of two complementary classes: **TCPClientInterface** for initiating connections to remote servers, and **TCPServerInterface** for accepting incoming connections from remote clients.

The TCP Interface enables Reticulum networks to extend across the Internet, LANs, and WANs with reliable, ordered delivery of packets. It uses HDLC (High-Level Data Link Control) framing to ensure proper packet delimiting over the stream-based TCP protocol, making it suitable for creating robust backbone links between geographically distributed Reticulum networks.

Key advantages include automatic reconnection on connection loss, configurable connection parameters, support for both IPv4 and IPv6, and efficient handling of multiple simultaneous connections. The TCP Interface is ideal for scenarios requiring reliable delivery, such as critical infrastructure links, Internet-based mesh connections, and persistent peer-to-peer links.

## Architecture

![TCP Interface Architecture](Interfaces/tcp_architecture.png)

The TCP Interface architecture follows a client-server model:

```
                    Internet / LAN / WAN
                           ↕
        ┌──────────────────────────────────────┐
        │     TCP Client Interface             │
        │  ┌────────────────────────────────┐  │
        │  │  Connection Management         │  │
        │  │  - Auto-reconnect              │  │
        │  │  - Keep-alive                  │  │
        │  │  - Connection state            │  │
        │  └────────────────────────────────┘  │
        │  ┌────────────────────────────────┐  │
        │  │  HDLC Frame Processing         │  │
        │  │  - Frame detection             │  │
        │  │  - Escape/unescape             │  │
        │  │  - Buffer management           │  │
        │  └────────────────────────────────┘  │
        │  ┌────────────────────────────────┐  │
        │  │  TCPConnection (Socket)        │  │
        │  └────────────────────────────────┘  │
        └──────────────────────────────────────┘
                           ↕
        ┌──────────────────────────────────────┐
        │     TCP Server Interface             │
        │  ┌────────────────────────────────┐  │
        │  │  Server Management             │  │
        │  │  - Listen on port              │  │
        │  │  - Accept connections          │  │
        │  │  - Client tracking             │  │
        │  └────────────────────────────────┘  │
        │  ┌────────────────────────────────┐  │
        │  │  Spawned Client Interfaces     │  │
        │  │  - One per connection          │  │
        │  │  - Independent lifecycle       │  │
        │  │  - Shared transport layer      │  │
        │  └────────────────────────────────┘  │
        └──────────────────────────────────────┘
                           ↕
                  Reticulum Transport
```

### Component Interaction

- **TCPClientInterface**: Initiates connections to remote TCP servers, manages reconnection logic, and handles bidirectional data flow through HDLC framing.
- **TCPServerInterface**: Listens for incoming connections, spawns TCPClientInterface instances for each accepted connection, and manages the lifecycle of all client connections.
- **TCPConnection**: Underlying socket wrapper that provides common TCP functionality with configurable timeouts, keep-alive, and event-driven I/O.
- **HDLC Processor**: Handles frame delimiting with flag bytes (0x7E), escape sequences, and buffer management to ensure reliable packet boundaries over TCP streams.

## Key Classes

### TCPClientInterface

**Purpose**: Provides client-side TCP connectivity with automatic reconnection and reliable packet delivery.

**Responsibilities**:
- Establish and maintain TCP connections to remote servers
- Encode outgoing packets with HDLC framing
- Decode incoming HDLC frames and forward to Transport layer
- Automatically reconnect on connection loss with exponential backoff
- Monitor connection health with keep-alive mechanism
- Handle connection errors and report status changes

**Key Methods**:
- `constructor(config, connectedSocket?)`: Initialize client interface with configuration or existing socket
- `initialize()`: Perform async initialization and establish connection
- `processOutgoing(data)`: Send data with HDLC framing over TCP connection
- `detach()`: Gracefully close connection and cleanup resources

**Key Properties**:
- `targetHost`: Remote hostname or IP address to connect to
- `targetPort`: Remote TCP port number
- `online`: Current connection status (boolean)
- `connection`: Underlying TCPConnection instance
- `hwMtu`: Hardware MTU (262,144 bytes)
- `bitrate`: Estimated bitrate (10 Mbps)

**Lifecycle**: Created → Connecting → Connected → Active → Reconnecting (on disconnect) → Detached

### TCPServerInterface

**Purpose**: Provides server-side TCP connectivity by accepting incoming connections and managing multiple client interfaces.

**Responsibilities**:
- Listen on a specified TCP port for incoming connections
- Accept new client connections and create TCPClientInterface instances
- Track all active client connections
- Manage lifecycle of spawned client interfaces
- Forward client connection events to Transport layer
- Handle server errors and maintain server availability

**Key Methods**:
- `constructor(config)`: Initialize server with bind address and port
- `finalInit()`: Start the TCP server after Transport registration
- `clientCount()`: Return the number of currently connected clients
- `detach()`: Stop server and close all client connections

**Key Properties**:
- `bindAddress`: Local IP address to bind to (default: 0.0.0.0)
- `bindPort`: Local TCP port to listen on
- `server`: Node.js TCP server instance
- `spawnedInterfaces`: Map of client addresses to TCPClientInterface instances
- `online`: Server operational status

**Lifecycle**: Created → Initialized → Listening → Accepting Connections → Detached

### TCPConnection

**Purpose**: Low-level TCP socket wrapper providing connection management and event-driven I/O.

**Responsibilities**:
- Wrap Node.js net.Socket with Promise-based API
- Configure TCP options (keep-alive, timeouts, no-delay)
- Emit events for connection lifecycle (connect, data, disconnect, error)
- Provide write operation with error handling
- Support both client-initiated and server-accepted sockets

**Key Events**:
- `connect`: Emitted when connection is established
- `data`: Emitted when data is received (Buffer)
- `disconnect`: Emitted when connection closes
- `error`: Emitted on socket errors

**Usage**: Internal to TCP interface classes, not directly used by applications.

## Data Flow

### Client Connection Flow

![TCP Connection Flow](Interfaces/tcp_connection_flow.png)

```
1. Initialization
   Application creates TCPClientInterface
        ↓
   Constructor stores host/port configuration
        ↓
   initialize() method called by Reticulum
        ↓
   connectAsync() establishes TCP connection

2. Connection Establishment
   Create TCPConnection with config
        ↓
   Setup event handlers (data, disconnect, error, connect)
        ↓
   Open socket connection
        ↓
   On success: set online = true
        ↓
   On failure: throw error and trigger reconnect

3. Active Data Exchange
   Outgoing: processOutgoing(data)
        ↓
   HDLC.escape(data) → add FLAG bytes
        ↓
   Write framed data to socket
        ↓
   Track transmitted bytes (txb)

   Incoming: socket.on('data')
        ↓
   Append to framebuffer
        ↓
   processFrames() extracts complete frames
        ↓
   HDLC.unescape() removes framing
        ↓
   transport.inbound(data, this)

4. Disconnection
   Socket close event
        ↓
   Set online = false
        ↓
   Trigger reconnect() if shouldReconnect
        ↓
   Attempt reconnection with exponential backoff
        ↓
   Maximum 100 attempts with 5-second intervals

5. Detachment
   detach() called
        ↓
   Set shouldReconnect = false
        ↓
   Remove event handlers
        ↓
   Close connection
        ↓
   Clear connection reference
```

### Server Connection Flow

![TCP Server Management](Interfaces/tcp_server_management.png)

```
1. Server Initialization
   Application creates TCPServerInterface
        ↓
   Constructor stores bind address/port
        ↓
   finalInit() called after Transport registration
        ↓
   startServer() creates net.Server

2. Listening
   server.listen(bindPort, bindAddress)
        ↓
   Register 'error' event handler
        ↓
   On success: set online = true
        ↓
   On error: log error and set online = false

3. Client Connection
   Server receives new connection
        ↓
   handleClientConnection(socket) called
        ↓
   Create TCPClientInterface with socket
        ↓
   Set transport reference on client interface
        ↓
   Add to spawnedInterfaces map
        ↓
   Client interface becomes active

4. Client Lifecycle
   Client sends/receives data independently
        ↓
   Uses same HDLC frame processing as regular client
        ↓
   On client disconnect: remove from map
        ↓
   Client interface cleaned up automatically

5. Server Shutdown
   detach() called
        ↓
   Detach all spawned client interfaces
        ↓
   Close server socket
        ↓
   Clear spawnedInterfaces map
        ↓
   Set online = false
```

### Data Transmission Flow

![TCP Data Flow](Interfaces/tcp_data_flow.png)

```
Outgoing Path:
Transport.outbound(packet, interface)
        ↓
TCPClientInterface.processOutgoing(data)
        ↓
Check online status and connection
        ↓
HDLC.escape(data)  [0x7E → 0x7D 0x5E, 0x7D → 0x7D 0x5D]
        ↓
Prepend FLAG (0x7E)
        ↓
Append FLAG (0x7E)
        ↓
TCPConnection.write(framed)
        ↓
Socket transmit
        ↓
Update txb counter

Incoming Path:
Socket receives bytes
        ↓
TCPConnection emits 'data' event
        ↓
handleData(buffer) appends to framebuffer
        ↓
processFrames() scans for FLAG bytes
        ↓
Extract frame between FLAGS
        ↓
HDLC.unescape(frame)  [0x7D 0x5E → 0x7E, 0x7D 0x5D → 0x7D]
        ↓
processIncoming(data)
        ↓
Update rxb counter
        ↓
transport.inbound(data, interface)
        ↓
Transport layer processes packet
```

## Lifecycle

### Client Lifecycle Phases

#### Initialization Phase

1. **Creation**: TCPClientInterface instance constructed
   - Store target host and port from configuration
   - Set mode to IFMode.FULL
   - Configure hardware MTU (262,144 bytes) and bitrate estimate (10 Mbps)
   - Initialize empty framebuffer for HDLC processing
   - Set initial state flags (shouldReconnect=true, online=false)

2. **Initialization**: Async connection establishment
   - `initialize()` method called by Reticulum framework
   - `performInitialization()` invokes `connectAsync()`
   - Create TCPConnection with host, port, timeout, and keep-alive config
   - Setup event handlers for data, disconnect, error, and connect events
   - Attempt to open TCP connection
   - On success: set `online=true`, reset reconnect counter
   - On failure: throw error to trigger reconnect logic

3. **Handler Setup**: Event-driven communication
   - Register 'data' handler for incoming bytes
   - Register 'disconnect' handler to trigger reconnection
   - Register 'error' handler for socket errors
   - Register 'connect' handler for connection confirmation
   - Set `handlersSetup=true` to prevent duplicate registration

#### Operation Phase

1. **Active Communication**: Normal data flow
   - Process incoming data through HDLC frame detection
   - Send outgoing data with HDLC framing
   - Monitor connection health via socket events
   - Track transmitted (txb) and received (rxb) byte counts
   - Maintain online status based on socket state

2. **HDLC Frame Processing**: Reliable packet delimiting
   - Incoming bytes appended to framebuffer array
   - Scan for FLAG bytes (0x7E) marking frame boundaries
   - Extract complete frames between FLAGS
   - Unescape special sequences (0x7D 0x5E → 0x7E, 0x7D 0x5D → 0x7D)
   - Forward complete frames to Transport layer
   - Enforce 1 MB buffer limit to prevent memory exhaustion

3. **Connection Monitoring**: Health checks
   - Socket emits periodic keep-alive probes
   - Error events logged and trigger status updates
   - Disconnect events immediately set online=false
   - Reconnection logic activated on unexpected disconnect

#### Reconnection Phase

1. **Disconnect Detection**: Automatic recovery initiation
   - Socket 'close' event received
   - Set `online=false` immediately
   - Check if spawned from server (no reconnect for server clients)
   - Check `shouldReconnect` flag
   - If reconnection enabled, call `reconnect()`

2. **Reconnection Loop**: Exponential backoff attempts
   - Set `reconnecting=true` to prevent duplicate attempts
   - Increment `reconnectAttempts` counter
   - Wait 5 seconds between attempts (RECONNECT_WAIT)
   - Attempt to reopen existing connection
   - On success: set online=true, reset counter to 0
   - On failure: log error and continue loop
   - Maximum 100 attempts (MAX_RECONNECT_ATTEMPTS)

3. **Recovery or Failure**: Final outcome
   - If successful: log reconnection and resume normal operation
   - If max attempts reached: log error and stop trying
   - User may call `detach()` to stop reconnection attempts
   - Interface remains registered but inactive until manual restart

#### Cleanup Phase

1. **Detachment Initiated**: Graceful shutdown
   - `detach()` method called by application or Reticulum
   - Set `shouldReconnect=false` to disable auto-reconnect
   - Set `online=false` to stop data processing

2. **Handler Cleanup**: Remove event listeners
   - Check `handlersSetup` flag
   - Call `connection.removeAllListeners()` to prevent memory leaks
   - Set `handlersSetup=false`

3. **Connection Closure**: Release resources
   - Call `connection.close()` to close socket
   - Wait for close operation to complete
   - Clear `connection` reference
   - Log any errors during closure for debugging

### Server Lifecycle Phases

#### Initialization Phase

1. **Creation**: TCPServerInterface instance constructed
   - Store bind address (default 0.0.0.0) and port from configuration
   - Set mode to IFMode.FULL
   - Configure hardware MTU and bitrate estimate
   - Initialize empty `spawnedInterfaces` map
   - Server not started yet to avoid race conditions

2. **Registration**: Interface added to Transport
   - Reticulum registers interface with Transport layer
   - Interface receives transport reference
   - Ready to create spawned client interfaces with shared transport

3. **Server Start**: Begin listening for connections
   - `finalInit()` called after Transport registration
   - `startServer()` creates Node.js net.Server
   - Register 'error' handler before listen() to catch immediate errors
   - Call `server.listen(bindPort, bindAddress)`
   - On success: set `online=true` and log listening message
   - On error: log error and set `online=false`

#### Operation Phase

1. **Accepting Connections**: Client arrival
   - Server receives new connection event
   - `handleClientConnection(socket)` invoked with client socket
   - Extract client address: `remoteAddress:remotePort`
   - Create minimal ValidatedConfig for spawned interface
   - Construct TCPClientInterface with existing socket
   - Set transport reference on spawned interface
   - Add to `spawnedInterfaces` map with client address as key

2. **Client Management**: Independent lifecycle
   - Each spawned interface operates independently
   - Shares Transport reference with server
   - Processes HDLC frames like regular client interface
   - Maintains own framebuffer and state
   - No automatic reconnection (spawned from server)

3. **Client Tracking**: Connection monitoring
   - Register socket 'close' event handler
   - On client disconnect: remove from spawnedInterfaces map
   - Log disconnect event
   - Spawned interface cleaned up automatically
   - Server continues accepting new connections

#### Cleanup Phase

1. **Shutdown Initiated**: Graceful termination
   - `detach()` method called
   - Set `online=false` immediately

2. **Client Cleanup**: Close all spawned interfaces
   - Iterate through `spawnedInterfaces` map
   - Call `detach()` on each spawned TCPClientInterface
   - Log any errors during client detachment
   - Clear `spawnedInterfaces` map

3. **Server Closure**: Stop listening
   - Call `server.close()` to stop accepting new connections
   - Wait for close callback
   - Clear `server` reference
   - Log any errors during server closure

## Key Features

### Feature 1: Automatic Reconnection

**Description**: TCPClientInterface automatically attempts to reconnect when the connection is lost, ensuring resilient long-term connectivity without manual intervention.

**How It Works**:
- Connection loss detected via socket 'close' event
- Reconnection loop initiated with 5-second interval between attempts
- Maximum 100 attempts before giving up (500 seconds total)
- Reconnection counter reset to 0 on successful connection
- Can be disabled by setting `shouldReconnect=false` before detachment

**Benefits**:
- Maintains persistent links across temporary network outages
- Reduces manual intervention for intermittent connectivity issues
- Configurable retry behavior for different network environments
- Automatic recovery from server restarts or network disruptions

**Example**:
```typescript
// Automatic reconnection is enabled by default
const client = new TCPClientInterface({
    name: "backbone_link",
    host: "remote.example.com",
    port: 4242
});

// Connection will automatically reconnect on disconnect
// Up to 100 attempts with 5 seconds between each attempt

// To disable reconnection before detaching:
await client.detach(); // Sets shouldReconnect=false
```

### Feature 2: HDLC Frame Delimiting

**Description**: Uses High-Level Data Link Control (HDLC) framing with flag bytes and escape sequences to ensure reliable packet boundaries over the stream-based TCP protocol.

**How It Works**:
- FLAG byte (0x7E) marks start and end of each frame
- Special bytes escaped: 0x7E → 0x7D 0x5E, 0x7D → 0x7D 0x5D
- Framebuffer accumulates incoming bytes until complete frame detected
- Frames extracted between FLAG bytes and unescaped
- Buffer size limited to 1 MB to prevent memory exhaustion

**Benefits**:
- Clear packet boundaries in stream-based protocol
- Protection against TCP stream fragmentation
- Robust error detection and recovery
- Compatible with binary data containing any byte values

**Example**:
```typescript
// HDLC framing is automatic and transparent
// When sending data:
interface.processOutgoing(Buffer.from([0x01, 0x02, 0x7E, 0x03]));
// Transmitted as: 0x7E 0x01 0x02 0x7D 0x5E 0x03 0x7E

// When receiving data:
// Incoming: 0x7E 0x01 0x7D 0x5E 0x02 0x7E
// Delivered to Transport: [0x01, 0x7E, 0x02]
```

### Feature 3: Multiple Client Management

**Description**: TCPServerInterface spawns independent TCPClientInterface instances for each accepted connection, enabling one server to handle many simultaneous clients efficiently.

**How It Works**:
- Server listens on configured bind address and port
- Each accepted connection wrapped in new TCPClientInterface
- Spawned interfaces stored in map keyed by client address
- Each client has independent framebuffer and state
- Clients automatically removed from map on disconnect

**Benefits**:
- Scalable architecture for multiple concurrent connections
- Independent lifecycle management per client
- Shared Transport layer reference for efficient routing
- Automatic cleanup of disconnected clients

**Example**:
```typescript
const server = new TCPServerInterface({
    name: "hub_server",
    address: "0.0.0.0",
    port: 4242
});

// Server spawns client interfaces automatically
// Check number of connected clients:
console.log(`Connected clients: ${server.clientCount()}`);

// Each client operates independently
// No manual management required
```

### Feature 4: Keep-Alive Mechanism

**Description**: TCP keep-alive probes ensure idle connections remain active and detect broken connections before they cause data loss.

**How It Works**:
- TCPConnection configures socket with `keepAlive: true`
- Operating system sends periodic keep-alive probes
- Failed probes trigger socket close event
- Interface receives disconnect notification and initiates reconnection

**Benefits**:
- Detects broken connections without data transmission
- Prevents firewall/NAT timeouts on idle connections
- Maintains persistent links over long periods of inactivity
- Earlier detection of network issues than application-level timeouts

**Example**:
```typescript
// Keep-alive is enabled by default in TCPConnection
const client = new TCPClientInterface({
    name: "persistent_link",
    host: "remote.example.com",
    port: 4242
});

// Keep-alive probes sent automatically
// Connection verified even when idle
// Broken connections detected and reconnected
```

### Feature 5: High Hardware MTU

**Description**: Supports large Maximum Transmission Unit (262,144 bytes) for efficient bulk data transfer with minimal overhead.

**How It Works**:
- HW_MTU set to 262,144 bytes (256 KB)
- Transport layer can send large packets in single write
- Reduces framing overhead for large data transfers
- Suitable for high-bandwidth, low-latency networks

**Benefits**:
- Improved throughput for bulk data transfers
- Reduced CPU overhead from fewer system calls
- Better utilization of high-speed network links
- Lower latency for large message transmission

**Example**:
```typescript
// Large MTU is automatic
const client = new TCPClientInterface({
    name: "high_bandwidth",
    host: "server.example.com",
    port: 4242
});

console.log(`MTU: ${client.hwMtu} bytes`); // 262144

// Can send large packets efficiently:
// Single 100 KB packet vs. many small packets
```

### Feature 6: IPv4 and IPv6 Support

**Description**: Supports both IPv4 and IPv6 addresses for maximum compatibility with modern and legacy network infrastructure.

**How It Works**:
- Node.js net module automatically handles both address families
- DNS resolution returns appropriate address type
- Dual-stack systems prefer IPv6 when available
- Explicit IPv4 or IPv6 addresses work directly

**Benefits**:
- Future-proof IPv6 support
- Backward compatibility with IPv4 networks
- Automatic address family selection
- Interoperability with diverse network environments

**Example**:
```typescript
// IPv4 address
const client4 = new TCPClientInterface({
    name: "ipv4_link",
    host: "192.0.2.1",
    port: 4242
});

// IPv6 address
const client6 = new TCPClientInterface({
    name: "ipv6_link",
    host: "2001:db8::1",
    port: 4242
});

// DNS hostname (resolves to IPv4 or IPv6)
const clientDns = new TCPClientInterface({
    name: "dns_link",
    host: "server.example.com",
    port: 4242
});
```

### Feature 7: Error Handling and Recovery

**Description**: Comprehensive error handling with detailed logging and automatic recovery mechanisms for robust operation in unreliable network conditions.

**How It Works**:
- Connection errors caught and logged with context
- Socket errors trigger online status update
- HDLC buffer overflow protection (1 MB limit)
- Failed write operations logged and tracked
- Reconnection logic handles transient failures

**Benefits**:
- Graceful degradation on network issues
- Detailed error information for troubleshooting
- Protection against resource exhaustion
- Automatic recovery without manual intervention

**Example**:
```typescript
const client = new TCPClientInterface({
    name: "resilient_link",
    host: "unreliable.example.com",
    port: 4242
});

// Errors are logged automatically:
// "Failed to connect: ECONNREFUSED"
// "Socket error: ETIMEDOUT"
// "Attempting to reconnect (attempt 1/100)..."

// Application can monitor status:
if (client.online) {
    console.log("Connection active");
} else {
    console.log("Connection down, reconnecting...");
}
```

### Feature 8: Connection Status Monitoring

**Description**: Real-time connection status tracking with boolean `online` property and event-driven state updates.

**How It Works**:
- `online` property reflects current connection state
- Updated immediately on connection/disconnection events
- Outgoing data only processed when online=true
- Applications can poll or react to status changes

**Benefits**:
- Simple boolean check for connection status
- Prevents data loss to disconnected interfaces
- Enables application-level connection monitoring
- Foundation for health check and monitoring systems

**Example**:
```typescript
const client = new TCPClientInterface({
    name: "monitored_link",
    host: "server.example.com",
    port: 4242
});

// Check status before critical operations
if (client.online) {
    // Safe to send data
    client.processOutgoing(importantData);
} else {
    // Queue or defer data
    console.log("Connection offline, deferring send");
}

// Status updates automatically on connection state changes
```

## Performance Characteristics

### Throughput

- **Estimated Bitrate**: 10 Mbps (10,000,000 bits per second)
- **Actual Performance**: Depends on network conditions, latency, and congestion
- **MTU Impact**: Large MTU (262 KB) enables efficient bulk transfers
- **Overhead**: HDLC framing adds minimal overhead (~0.8% for typical packets)

### Latency

- **Connection Establishment**: Typically 10-100ms depending on network distance
- **Packet Latency**: Dominated by network RTT, minimal interface overhead
- **Reconnection Delay**: 5 seconds between reconnection attempts
- **Keep-Alive Interval**: Operating system default (typically 2 hours idle + 75 seconds of probes)

### Resource Usage

- **Memory**: ~1 MB framebuffer per connection maximum
- **CPU**: Low overhead with event-driven I/O
- **File Descriptors**: One socket per client connection
- **Scaling**: Handles hundreds of simultaneous connections on typical hardware

### Reliability

- **Delivery Guarantee**: TCP provides ordered, reliable delivery
- **Packet Loss Recovery**: Automatic TCP retransmission
- **Connection Recovery**: Automatic reconnection up to 100 attempts
- **Data Integrity**: TCP checksums ensure error-free delivery

## Use Cases

### Internet Backbone Links

**Scenario**: Connect geographically distributed Reticulum networks across the Internet for global mesh connectivity.

**Configuration**:
```typescript
// Public server for backbone hub
const server = new TCPServerInterface({
    name: "backbone_hub",
    address: "0.0.0.0",
    port: 4242
});

// Clients connect to hub from various locations
const client = new TCPClientInterface({
    name: "branch_office",
    host: "hub.example.com",
    port: 4242
});
```

**Benefits**:
- Reliable delivery over unreliable Internet paths
- Automatic reconnection on network disruptions
- Scales to many simultaneous connections
- Works through NAT with port forwarding

### Local Area Network (LAN) Mesh

**Scenario**: High-performance connectivity between nodes on the same local network for minimal latency and maximum throughput.

**Configuration**:
```typescript
// Server on main node
const server = new TCPServerInterface({
    name: "lan_hub",
    address: "192.168.1.100",
    port: 4242
});

// Clients on other LAN nodes
const client = new TCPClientInterface({
    name: "workstation",
    host: "192.168.1.100",
    port: 4242
});
```

**Benefits**:
- Low latency within local network
- High bandwidth utilization (near wire speed)
- Reliable delivery without Internet dependency
- Simple configuration with static IP addresses

### Point-to-Point Links

**Scenario**: Dedicated link between two Reticulum nodes for private, high-priority communication channel.

**Configuration**:
```typescript
// Node A - server
const nodeA = new TCPServerInterface({
    name: "node_a_server",
    address: "0.0.0.0",
    port: 4243
});

// Node B - client
const nodeB = new TCPClientInterface({
    name: "node_b_client",
    host: "node-a.example.com",
    port: 4243
});
```

**Benefits**:
- Dedicated bandwidth for critical traffic
- Simple topology with clear directionality
- Easy to monitor and troubleshoot
- Predictable performance characteristics

### Cloud-to-Edge Connectivity

**Scenario**: Connect edge devices to cloud-hosted Reticulum infrastructure for hybrid deployments.

**Configuration**:
```typescript
// Cloud server with public IP
const cloudServer = new TCPServerInterface({
    name: "cloud_gateway",
    address: "0.0.0.0",
    port: 4242
});

// Edge device clients
const edgeDevice = new TCPClientInterface({
    name: "edge_sensor",
    host: "cloud.example.com",
    port: 4242
});
```

**Benefits**:
- Centralized cloud infrastructure
- Edge devices behind NAT can connect
- Automatic reconnection on network changes
- Scalable to many edge devices

### Multi-Tenant Server

**Scenario**: Single server hosting connections for multiple independent Reticulum networks or tenants.

**Configuration**:
```typescript
// Separate servers on different ports
const tenant1 = new TCPServerInterface({
    name: "tenant1_server",
    address: "0.0.0.0",
    port: 4242
});

const tenant2 = new TCPServerInterface({
    name: "tenant2_server",
    address: "0.0.0.0",
    port: 4243
});
```

**Benefits**:
- Isolation between tenants via separate ports
- Shared infrastructure for cost efficiency
- Independent scaling per tenant
- Simple access control with firewall rules

## Best Practices

### Connection Configuration

1. **Choose Appropriate Bind Address**:
   - Use `0.0.0.0` to listen on all interfaces
   - Use specific IP for single-interface binding
   - Use `127.0.0.1` for local-only connections
   - Consider IPv6 `::` for dual-stack servers

2. **Select Unused Ports**:
   - Avoid well-known ports (0-1023) without root privileges
   - Check port availability before starting server
   - Use registered or dynamic port range (1024-65535)
   - Document port assignments for network management

3. **Configure Firewall Rules**:
   - Allow incoming TCP connections on server port
   - Consider rate limiting for public servers
   - Use connection tracking for stateful filtering
   - Block unwanted source addresses at firewall level

### Reliability and Recovery

1. **Enable Automatic Reconnection**:
   - Default behavior for TCPClientInterface
   - Ensures persistent links across network disruptions
   - Monitor reconnection attempts in production
   - Consider exponential backoff for frequent failures

2. **Monitor Connection Status**:
   - Check `online` property before critical operations
   - Log connection state changes for troubleshooting
   - Implement application-level health checks
   - Alert on prolonged disconnection periods

3. **Handle Connection Errors**:
   - Log errors with sufficient context (host, port, timestamp)
   - Don't retry immediately on permanent failures (ECONNREFUSED)
   - Implement circuit breaker pattern for failing endpoints
   - Provide fallback mechanisms for critical paths

### Performance Optimization

1. **Batch Small Messages**:
   - Combine multiple small packets when possible
   - Reduces HDLC framing overhead
   - Improves network efficiency
   - Lower CPU usage from fewer system calls

2. **Monitor Buffer Usage**:
   - Track framebuffer size in production
   - Alert on approaching 1 MB limit
   - Investigate causes of buffer growth
   - Consider increasing limit for high-throughput scenarios

3. **Use Appropriate MTU**:
   - Default 262 KB MTU suitable for most scenarios
   - Consider smaller MTU for high-latency networks
   - Larger messages reduce relative overhead
   - Balance between latency and throughput

### Security Considerations

1. **Use Encryption**:
   - TCP interface provides no encryption
   - Reticulum's cryptography layer handles encryption
   - Consider SSH tunnels or VPN for additional security
   - Use TLS wrapper for defense-in-depth

2. **Implement Access Control**:
   - Firewall rules for source IP filtering
   - Authentication at Reticulum protocol level
   - Rate limiting to prevent abuse
   - Connection limits to prevent resource exhaustion

3. **Monitor for Anomalies**:
   - Track connection patterns and frequencies
   - Alert on unusual traffic volumes
   - Log source addresses for security auditing
   - Implement intrusion detection at network level

### Resource Management

1. **Limit Concurrent Connections**:
   - Set maximum client count for servers
   - Reject connections beyond capacity
   - Implement connection queuing if needed
   - Monitor file descriptor usage

2. **Clean Up Resources**:
   - Always call `detach()` when shutting down
   - Ensure event handlers are removed
   - Close sockets properly to avoid TIME_WAIT
   - Free buffers and clear references

3. **Monitor Memory Usage**:
   - Track framebuffer allocations
   - Profile memory growth over time
   - Implement memory limits at system level
   - Use memory profiling tools for leaks

### Operational Excellence

1. **Implement Comprehensive Logging**:
   - Log connection attempts and results
   - Track reconnection attempts and outcomes
   - Record error conditions with full context
   - Use structured logging for analysis

2. **Monitor Key Metrics**:
   - Connection count and status
   - Bytes transmitted (txb) and received (rxb)
   - Reconnection frequency and success rate
   - Error rates and types

3. **Plan for Failures**:
   - Design for automatic recovery
   - Implement health checks and monitoring
   - Have manual intervention procedures
   - Test failure scenarios regularly

4. **Document Configuration**:
   - Record all interface configurations
   - Document network topology
   - Maintain port assignment registry
   - Keep firewall rules documented

### Testing and Validation

1. **Test Connection Scenarios**:
   - Normal connection and data flow
   - Connection refused (server not listening)
   - Network unreachable
   - Firewall blocking
   - Connection timeout

2. **Test Reconnection Logic**:
   - Temporary network outage
   - Server restart
   - Long disconnection periods
   - Maximum reconnection attempts reached

3. **Test Multiple Clients**:
   - Concurrent connections to server
   - Client connection/disconnection cycles
   - High connection rates
   - Resource limits

4. **Test Data Integrity**:
   - Large packet transmission
   - Packets with special characters (0x7E, 0x7D)
   - Sustained high-throughput transfers
   - Interleaved bidirectional traffic

## See Also

- [Interface_TCP_Reference.md](Interface_TCP_Reference.md) - Complete API reference and examples
- [Interfaces_Reference.md](Interfaces_Reference.md) - Overview of all interface types
- [Transport_Summary.md](Transport_Summary.md) - Transport layer architecture
- [Link_Summary.md](Link_Summary.md) - Link establishment over interfaces
- [Packet_Summary.md](Packet_Summary.md) - Packet structure and handling
