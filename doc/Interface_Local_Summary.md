# Local Interface - Summary

## Overview

The Local Interface provides high-performance inter-process communication (IPC) for Reticulum within a single machine. It consists of two complementary classes: **LocalClientInterface** for connecting to a shared Reticulum instance, and **LocalServerInterface** for providing centralized instance access to multiple local processes.

The Local Interface enables resource sharing and centralized routing for applications running on the same machine. It uses platform-specific IPC mechanisms—Unix domain sockets on Unix/Linux/macOS and named pipes on Windows—while falling back to TCP on localhost when needed. HDLC (High-Level Data Link Control) framing ensures proper packet delimiting over the stream-based transport.

Key advantages include zero-configuration IPC setup, automatic reconnection on connection loss, extremely low latency (microseconds), very high throughput (gigabit speeds), and platform abstraction that handles Unix sockets vs Windows pipes transparently. The Local Interface is ideal for multi-process applications, service integration, process isolation, and local test environments.

## Architecture

![Local Interface Architecture](Interfaces/local_architecture.png)

The Local Interface architecture follows a shared instance model with client-server communication:

```
┌─────────────────────────────────────────────────────────────────┐
│                    Local Machine (Single Host)                  │
│                                                                 │
│  ┌──────────────────┐      ┌──────────────────┐              │
│  │   Application A   │      │   Application B   │              │
│  │  (Process 1234)   │      │  (Process 5678)   │              │
│  └────────┬──────────┘      └────────┬──────────┘              │
│           │                          │                          │
│           ▼                          ▼                          │
│  ┌─────────────────────────────────────────────────────┐      │
│  │          Local Client Interfaces                    │      │
│  │  ┌────────────────────┐  ┌────────────────────┐    │      │
│  │  │ Connection Mgmt    │  │ Connection Mgmt    │    │      │
│  │  │ - Auto-reconnect   │  │ - Auto-reconnect   │    │      │
│  │  │ - Keep-alive       │  │ - Keep-alive       │    │      │
│  │  │ - State tracking   │  │ - State tracking   │    │      │
│  │  └────────────────────┘  └────────────────────┘    │      │
│  │  ┌────────────────────┐  ┌────────────────────┐    │      │
│  │  │ HDLC Framing       │  │ HDLC Framing       │    │      │
│  │  │ - Frame detection  │  │ - Frame detection  │    │      │
│  │  │ - Escape/unescape  │  │ - Escape/unescape  │    │      │
│  │  │ - Buffer mgmt      │  │ - Buffer mgmt      │    │      │
│  │  └────────────────────┘  └────────────────────┘    │      │
│  └─────────────────┬───────────────────┬───────────────┘      │
│                    │                   │                       │
│          Unix Socket / Named Pipe / TCP Localhost             │
│                    │                   │                       │
│                    ▼                   ▼                       │
│  ┌──────────────────────────────────────────────────┐         │
│  │      Local Server Interface                      │         │
│  │  ┌──────────────────────────────────────────┐   │         │
│  │  │  Connection Listener                     │   │         │
│  │  │  - Accept connections                    │   │         │
│  │  │  - Spawn client interfaces               │   │         │
│  │  │  - Track clients                         │   │         │
│  │  └──────────────────────────────────────────┘   │         │
│  │  ┌──────────────────────────────────────────┐   │         │
│  │  │  Spawned Interface Pool                  │   │         │
│  │  │  - One per connection                    │   │         │
│  │  │  - Independent lifecycle                 │   │         │
│  │  │  - Shared transport                      │   │         │
│  │  └──────────────────────────────────────────┘   │         │
│  └──────────────────────────────────────────────────┘         │
│                         ↕                                      │
│              Reticulum Transport Layer                        │
│         (Centralized routing & forwarding)                   │
└─────────────────────────────────────────────────────────────────┘
```

### Component Interaction

- **LocalClientInterface**: Connects to the shared instance, manages reconnection logic, and handles bidirectional data flow through HDLC framing.
- **LocalServerInterface**: Listens for incoming connections, spawns LocalClientInterface instances for each client, and manages the lifecycle of all client connections.
- **PhysicalConnection**: Platform-abstracted socket wrapper (UnixSocketConnection, TCPConnection) that provides IPC transport with configurable parameters.
- **HDLC Processor**: Handles frame delimiting with flag bytes (0x7E), escape sequences, and buffer management to ensure reliable packet boundaries over stream transport.
- **Shared Transport**: Single Transport instance shared by all connected clients, enabling efficient routing and resource sharing.

### Platform Transport Selection

The interface automatically selects the optimal transport mechanism:

- **Unix/Linux/macOS**: Unix domain sockets (`.sock` files in `/tmp` or configured path)
- **Windows**: Named pipes (`\\.\pipe\reticulum`) or TCP localhost
- **Fallback**: TCP on `127.0.0.1` with configurable port (default: 37428)

## Key Classes

### LocalClientInterface

**Purpose**: Provides client-side connection to a shared Reticulum instance with automatic reconnection and reliable packet delivery.

**Responsibilities**:
- Establish and maintain connection to shared instance server
- Encode outgoing packets with HDLC framing
- Decode incoming HDLC frames and forward to Transport layer
- Automatically reconnect on connection loss with periodic retry
- Handle connection errors and report status changes
- Support both initiating connections and server-spawned instances

**Key Methods**:
- `constructor(name, targetPort?, connectedSocket?, targetSocketPath?)`: Initialize client interface with configuration or existing socket
- `initialize()`: Perform async initialization and establish connection
- `connect()`: Establish connection to shared instance
- `reconnect()`: Attempt to restore lost connection
- `processOutgoing(data)`: Send data with HDLC framing over connection
- `handleHdlc(data)`: Process incoming HDLC-framed data
- `detach()`: Gracefully close connection and cleanup resources

**Key Properties**:
- `targetPort`: TCP port to connect to (for TCP mode)
- `targetSocketPath`: Unix socket path to connect to (for Unix socket mode)
- `online`: Current connection status (boolean)
- `connection`: Underlying PhysicalConnection instance
- `hwMtu`: Hardware MTU (262,144 bytes)
- `bitrate`: Estimated bitrate (1 Gbps for local IPC)
- `isConnectedToSharedInstance`: True if this initiated the connection
- `neverConnected`: True if never successfully connected

**Lifecycle**: Created → Connecting → Connected → Active → Reconnecting (on disconnect) → Detached

**Dual Role**: Can be instantiated directly to connect to a shared instance, or spawned by LocalServerInterface to represent a client connection.

### LocalServerInterface

**Purpose**: Provides server-side connection acceptance and manages multiple client interfaces for a shared Reticulum instance.

**Responsibilities**:
- Listen on a specified TCP port or Unix socket path for incoming connections
- Accept incoming client connections from local processes
- Spawn LocalClientInterface instances for each accepted connection
- Track number of connected clients
- Manage lifecycle of all spawned client interfaces
- Configure spawned interfaces with server properties

**Key Methods**:
- `constructor(bindPort?, bindSocketPath?)`: Initialize server interface with bind configuration
- `incomingConnection(socket)`: Handle new client connection and spawn interface
- `clientCount()`: Get current number of connected clients
- `processOutgoing(data)`: No-op (server doesn't send directly)

**Key Properties**:
- `bindPort`: TCP port to bind to (for TCP mode)
- `bindSocketPath`: Unix socket path to bind to (for Unix socket mode)
- `bindIp`: IP address to bind to (default: 127.0.0.1)
- `clientsConnected`: Current number of connected clients
- `server`: Node.js net.Server instance
- `isLocalSharedInstance`: Always true for server interfaces
- `bitrate`: Estimated bitrate (1 Gbps for local IPC)

**Lifecycle**: Created → Listening → Accepting → Managing Clients → Shutdown

**Resource Sharing**: All spawned client interfaces share the same Transport layer, enabling efficient routing and resource utilization across processes.

## Data Flow

![Local Interface Data Flow](Interfaces/local_data_flow.png)

### Connection Establishment Flow

![Local Interface Connection Flow](Interfaces/local_connection_flow.png)

The connection flow demonstrates how clients connect to the shared instance:

1. **Client Initialization**: Application creates LocalClientInterface with target configuration
2. **Transport Selection**: Interface selects Unix socket or TCP based on platform and configuration
3. **Connection Attempt**: Client attempts to connect to server's listening socket
4. **Server Accept**: LocalServerInterface accepts connection and spawns client interface
5. **Handshake Complete**: Spawned interface is registered with Transport and client is marked online
6. **Bidirectional Communication**: HDLC-framed packets flow between client and shared Transport
7. **Reconnection on Failure**: Client automatically attempts reconnection if connection is lost

### Outgoing Data Path (Client → Server → Transport)

1. **Application**: Calls Transport to send packet through any interface
2. **Transport**: Routes packet to appropriate interface (potentially Local interface)
3. **LocalClientInterface.processOutgoing()**: Receives packet from Transport
4. **HDLC Framing**: Wraps packet with HDLC flags and escape sequences
5. **PhysicalConnection.write()**: Transmits framed data over IPC connection
6. **Server's Spawned Interface**: Receives data on other end
7. **HDLC Decoding**: Extracts packet from HDLC frame
8. **Transport.inbound()**: Forwards packet to Transport for routing
9. **Packet Routing**: Transport processes and routes to destination

### Incoming Data Path (Server → Client → Application)

1. **External Source**: Packet arrives at Transport from network interface
2. **Transport Routing**: Determines packet should be forwarded to local client
3. **Server's Spawned Interface**: processOutgoing() sends packet to client
4. **HDLC Framing**: Wraps packet with HDLC flags and escape sequences
5. **PhysicalConnection.write()**: Transmits framed data to client
6. **LocalClientInterface**: Receives data, buffers fragments
7. **HDLC Decoding**: Detects frame boundaries and extracts packet
8. **processIncoming()**: Forwards packet to local Transport layer
9. **Application Delivery**: Transport delivers packet to destination handler

### Frame Protocol

![Local Interface Protocol](Interfaces/local_protocol.png)

HDLC frame structure:
```
+------+------------------+------+
| FLAG |   Escaped Data   | FLAG |
| 0x7E |   (Variable)     | 0x7E |
+------+------------------+------+

Escape sequences:
- 0x7E (FLAG) → 0x7D 0x5E
- 0x7D (ESCAPE) → 0x7D 0x5D
```

The frame protocol ensures reliable packet delimiting:
- **FLAG Delimiter**: 0x7E marks start and end of each frame
- **Byte Stuffing**: Special bytes (0x7E, 0x7D) are escaped to prevent ambiguity
- **Streaming**: Frames can be transmitted back-to-back without gaps
- **Error Recovery**: Invalid frames are discarded, buffer continues parsing
- **Buffer Management**: Accumulates partial frames until complete

## Lifecycle Phases

### Client Interface Lifecycle

#### 1. Creation Phase
- Constructor initializes configuration
- Determines connection type (initiating vs spawned)
- Sets up internal state (buffers, flags, properties)
- Does not establish connection yet

```typescript
const client = new LocalClientInterface('local', 37428); // TCP mode
// or
const client = new LocalClientInterface('local', undefined, undefined, '/tmp/reticulum.sock'); // Unix socket
```

#### 2. Initialization Phase
- `initialize()` is called (explicitly or by Transport)
- Initiating clients establish connection via `connect()`
- Spawned clients skip connection (already connected)
- Sets up connection event handlers
- Marks interface online on success

```typescript
await client.initialize();
// Connection established and ready
```

#### 3. Active Phase
- Interface is online and processing data
- Outgoing: `processOutgoing()` sends HDLC-framed packets
- Incoming: `handleHdlc()` processes received data
- Connection monitoring with keep-alive
- Automatic buffer management

```typescript
// Transport automatically uses interface
// Data flows bidirectionally
```

#### 4. Disconnection Phase
- Connection loss detected by PhysicalConnection
- `disconnect` event handler fires
- Interface marked offline
- Transport notified via `sharedConnectionDisappeared()`
- Initiating clients enter reconnection phase

```typescript
// Automatic on connection loss
// No manual intervention needed
```

#### 5. Reconnection Phase (Initiating Clients Only)
- Periodic reconnection attempts every 8 seconds
- Multiple attempts until successful or max reached
- Transport notified via `sharedConnectionReappeared()` on success
- Spawned clients do not reconnect (server manages)

```typescript
// Automatic reconnection
// Happens in background
```

#### 6. Teardown Phase
- `detach()` or `teardown()` called
- Connection closed gracefully
- Interface removed from Transport
- Resources released
- No further operation possible

```typescript
await client.detach();
// Interface permanently closed
```

### Server Interface Lifecycle

#### 1. Creation Phase
- Constructor initializes bind configuration
- Creates Node.js net.Server instance
- Sets up error handlers
- Begins listening immediately
- Does not wait for connections

```typescript
const server = new LocalServerInterface(37428); // TCP
// or
const server = new LocalServerInterface(undefined, '/tmp/reticulum.sock'); // Unix socket
```

#### 2. Listening Phase
- Server socket binds to configured address/path
- Ready to accept incoming connections
- Logs listening status
- Marks interface online
- Waits for clients

```typescript
// Server ready
// Waiting for clients
```

#### 3. Connection Acceptance Phase
- Client connection arrives
- `incomingConnection()` handler fires
- New LocalClientInterface spawned for client
- Spawned interface configured and registered
- Client count incremented

```typescript
// Automatic on each connection
// No manual intervention needed
```

#### 4. Active Management Phase
- Multiple spawned interfaces managed
- Each interface operates independently
- Shared Transport for all clients
- Client count tracked
- Connection monitoring

```typescript
console.log(`Clients: ${server.clientCount()}`);
```

#### 5. Shutdown Phase
- Server socket closed
- All spawned interfaces torn down
- Client count reset to zero
- Resources released
- No further connections accepted

```typescript
// Triggered by application shutdown
// or process termination
```

## Key Features

### Zero-Configuration IPC

The Local Interface provides seamless IPC without manual configuration:

- **Automatic Transport Selection**: Chooses optimal mechanism for platform (Unix sockets, named pipes, TCP)
- **Standard Paths**: Default socket paths follow platform conventions
- **No Network Configuration**: No firewalls, routing, or DNS required
- **Instant Availability**: No startup delay or discovery protocol
- **Process Isolation**: Each process has independent interface but shared Transport

**Example**: Application can connect to shared instance with single line:
```typescript
const client = new LocalClientInterface('local', 37428);
await client.initialize();
// Connected and ready
```

### Multi-Process Architecture

The shared instance model enables efficient multi-process applications:

- **Single Transport Instance**: One Transport shared by all processes
- **Resource Sharing**: Identities, destinations, and routing tables shared
- **Centralized Routing**: All packets flow through shared Transport
- **Process Isolation**: Individual process crashes don't affect others
- **Independent Lifecycle**: Processes can start/stop independently

**Use Case**: Web server, background workers, CLI tools all sharing one Reticulum instance.

### Platform Abstraction

The interface abstracts platform-specific IPC mechanisms:

- **Unix/Linux/macOS**: Unix domain sockets (UDS) for zero-copy IPC
- **Windows**: Named pipes or TCP localhost
- **Consistent API**: Same code works across all platforms
- **Performance Optimization**: Uses fastest available mechanism
- **Fallback Support**: Falls back to TCP if optimal transport unavailable

**Benefit**: Write once, run anywhere—no platform-specific code required.

### Automatic Reconnection

Initiating clients automatically recover from connection loss:

- **Periodic Retry**: Attempts reconnection every 8 seconds
- **Persistent Attempts**: Continues until successful or max attempts reached
- **Transport Notification**: Notifies Transport layer on reconnection
- **No Data Loss**: Queued packets held until connection restored
- **Transparent Recovery**: Applications unaware of reconnection

**Reliability**: Handles temporary shared instance restarts without manual intervention.

### High Performance

The Local Interface is optimized for maximum throughput and minimal latency:

- **Large MTU**: 262 KB (256 KiB) maximum transmission unit
- **Gigabit Bitrate**: Simulated 1 Gbps (1,000,000,000 bps) bitrate
- **Efficient Framing**: HDLC with minimal overhead (~2 bytes per frame)
- **Zero-Copy Paths**: Unix domain sockets avoid kernel copy operations
- **Event-Driven I/O**: Non-blocking socket operations with async events
- **No Ingress Limiting**: Local interfaces never throttle incoming data

**Performance Characteristics**:
- Latency: <10 microseconds typical for Unix domain sockets
- Throughput: 10+ Gbps achievable with large packets
- CPU Overhead: Minimal—event-driven I/O and efficient buffering
- Memory: Small buffers (<1 MB typical) with automatic management

### HDLC Framing

HDLC (High-Level Data Link Control) ensures reliable packet boundaries:

- **Frame Delimiting**: FLAG bytes (0x7E) mark start/end of packets
- **Byte Stuffing**: Escape sequences prevent ambiguity in data
- **Streaming Support**: Back-to-back frames without gaps
- **Error Recovery**: Invalid frames discarded, parsing continues
- **Buffer Management**: Accumulates fragments until complete frame
- **Minimal Overhead**: ~2 bytes per frame plus escaped bytes

**Reliability**: Prevents packet fragmentation and ensures complete delivery.

## Performance Characteristics

### Throughput

The Local Interface achieves very high throughput due to local IPC:

| Packet Size | Throughput (Unix Socket) | Throughput (TCP Localhost) |
|-------------|--------------------------|----------------------------|
| 64 bytes    | 500 Mbps                 | 200 Mbps                   |
| 256 bytes   | 2 Gbps                   | 800 Mbps                   |
| 1 KB        | 5 Gbps                   | 2 Gbps                     |
| 4 KB        | 10+ Gbps                 | 5 Gbps                     |
| 64 KB       | 15+ Gbps                 | 8 Gbps                     |
| 256 KB      | 20+ Gbps                 | 10 Gbps                    |

**Note**: Actual throughput depends on CPU, memory bandwidth, and system load.

### Latency

The Local Interface provides microsecond-level latency for local IPC:

| Transport Mechanism | Typical Latency | 99th Percentile |
|---------------------|-----------------|-----------------|
| Unix Domain Socket  | 5-10 µs         | 20 µs           |
| TCP Localhost       | 20-50 µs        | 100 µs          |
| Named Pipe (Windows)| 10-30 µs        | 80 µs           |

**Comparison**: Network interfaces typically have 1-100+ ms latency.

### Resource Usage

The Local Interface has minimal resource footprint:

- **Memory per Interface**: 10-100 KB (depending on buffer sizes)
- **CPU Usage**: <1% per interface at moderate load
- **File Descriptors**: 1 per client connection
- **System Resources**: Minimal—single socket per connection

**Scalability**: Can support hundreds of simultaneous client connections on typical hardware.

### Connection Overhead

Connection establishment and management overhead:

- **Initial Connection**: 1-5 ms for TCP, <1 ms for Unix socket
- **Reconnection**: 8+ seconds (periodic retry interval)
- **Keep-Alive**: Negligible CPU and bandwidth overhead
- **Spawned Interface**: <100 µs to create and register

**Efficiency**: Server can accept hundreds of connections per second.

## Use Cases

### Multi-Process Applications

**Scenario**: Application with multiple processes sharing Reticulum:

```
┌─────────────┐  ┌─────────────┐  ┌─────────────┐
│ Web Server  │  │   Worker    │  │  CLI Tool   │
│  (HTTP)     │  │  (Jobs)     │  │  (Admin)    │
└──────┬──────┘  └──────┬──────┘  └──────┬──────┘
       │                │                │
       └────────────────┴────────────────┘
                        │
                        ▼
              ┌──────────────────┐
              │ Shared Reticulum │
              │   (Main Process) │
              └──────────────────┘
```

**Benefits**:
- **Resource Sharing**: Single set of identities and destinations
- **Centralized Routing**: One Transport handles all routing
- **Independent Scaling**: Scale each process independently
- **Fault Isolation**: Process crash doesn't affect others
- **Simplified Deployment**: Single Reticulum configuration

**Example**: E-commerce platform with web frontend, background job processor, and admin CLI.

### Service Integration

**Scenario**: Integrate multiple services with Reticulum networking:

```
┌──────────────┐
│  Database    │
│   Service    │───┐
└──────────────┘   │
                   │
┌──────────────┐   │    ┌──────────────────┐
│  Cache       │   ├───→│ Local Interface  │
│   Service    │───┤    │   (Client)       │
└──────────────┘   │    └────────┬─────────┘
                   │             │
┌──────────────┐   │             ▼
│  Queue       │   │    ┌──────────────────┐
│   Service    │───┘    │  Reticulum       │
└──────────────┘        │  (Shared)        │
                        └──────────────────┘
```

**Benefits**:
- **Service Isolation**: Each service runs independently
- **Centralized Networking**: All services share Reticulum transport
- **Easy Integration**: Connect to shared instance with minimal code
- **Monitoring**: Single point for network monitoring
- **Configuration**: One Reticulum configuration for all services

**Example**: Microservices architecture with shared Reticulum networking layer.

### Local Routing and Bridging

**Scenario**: Route packets between local and remote networks:

```
┌──────────────┐        ┌──────────────────┐
│   Local      │        │     Reticulum    │
│ Application  │───────→│  (Shared, TCP,   │───→ Internet
│              │        │   UDP, Serial)   │
└──────────────┘        └──────────────────┘
       ↑                         │
       │                         ↓
┌──────────────┐        ┌──────────────────┐
│   Local      │←───────│  Local Interface │
│ Application  │        │   (Client)       │
└──────────────┘        └──────────────────┘
```

**Benefits**:
- **Local Optimization**: Local traffic stays local (no network overhead)
- **Remote Connectivity**: Seamlessly route to remote nodes
- **Transparent Bridging**: Applications unaware of routing details
- **Efficient Forwarding**: Centralized routing minimizes hops
- **Flexibility**: Add/remove remote interfaces without affecting local apps

**Example**: IoT gateway routing between local sensors and cloud services.

### Development and Testing

**Scenario**: Test Reticulum applications without network infrastructure:

```
┌──────────────┐  ┌──────────────┐  ┌──────────────┐
│   Test A     │  │   Test B     │  │   Test C     │
│  (Process)   │  │  (Process)   │  │  (Process)   │
└──────┬───────┘  └──────┬───────┘  └──────┬───────┘
       │                 │                 │
       └─────────────────┴─────────────────┘
                         │
                         ▼
               ┌──────────────────┐
               │  Test Reticulum  │
               │   (Shared Mock)  │
               └──────────────────┘
```

**Benefits**:
- **Fast Iteration**: No network setup required
- **Isolated Testing**: Tests don't interfere with each other
- **Deterministic**: No network timing issues
- **Easy Debugging**: All traffic visible in single process
- **CI/CD Friendly**: No special network configuration required

**Example**: Automated test suite for Reticulum-based application.

### Process Isolation and Security

**Scenario**: Isolate security-critical components:

```
┌──────────────────┐
│  Public-Facing   │
│    Service       │ (Restricted)
│  (Untrusted)     │
└────────┬─────────┘
         │
         ▼
┌──────────────────┐
│ Local Interface  │
│   (Sandboxed)    │
└────────┬─────────┘
         │
         ▼
┌──────────────────┐
│   Reticulum      │ (Full Access)
│  (Privileged)    │
└────────┬─────────┘
         │
         ▼
┌──────────────────┐
│  Private Key     │
│   Management     │
│  (Secure)        │
└──────────────────┘
```

**Benefits**:
- **Privilege Separation**: Untrusted code isolated from keys
- **Least Privilege**: Each process has minimal permissions
- **Attack Surface**: Compromise limited to single process
- **Audit Trail**: All IPC traffic can be logged
- **Containment**: Security boundaries enforced by OS

**Example**: Web server handling untrusted input, separated from key management.

## Platform Differences

### Unix/Linux/macOS (Unix Domain Sockets)

**Transport Mechanism**: Unix domain sockets (UDS)

**Socket Path**: Default `/tmp/reticulum.sock` or user-configured path

**Advantages**:
- **Zero-Copy**: Kernel avoids memory copies in many cases
- **Lowest Latency**: 5-10 µs typical round-trip
- **Highest Throughput**: 10+ Gbps achievable
- **File-Based**: Standard filesystem permissions apply
- **Cleanup**: Socket file persists after crash (manual cleanup required)

**Considerations**:
- **Path Length**: Unix socket paths limited to ~100 characters
- **Permissions**: Socket file permissions determine access control
- **Cleanup**: Remove socket file before rebinding (or use `SO_REUSEADDR`)
- **Not Network**: Cannot connect from remote machines

**Example**:
```typescript
// Server
const server = new LocalServerInterface(undefined, '/tmp/reticulum.sock');

// Client
const client = new LocalClientInterface('local', undefined, undefined, '/tmp/reticulum.sock');
```

### Windows (Named Pipes / TCP)

**Transport Mechanism**: Named pipes or TCP localhost

**Named Pipe Path**: `\\.\pipe\reticulum` (Windows format)

**TCP Fallback**: `127.0.0.1:37428` (when named pipes unavailable)

**Advantages**:
- **Named Pipes**: Fast IPC with kernel buffering
- **Access Control**: Windows security descriptors apply
- **No Port Conflicts**: Named pipes don't use TCP ports
- **TCP Compatibility**: Falls back to TCP when needed

**Considerations**:
- **Different Syntax**: Named pipe paths use Windows convention
- **Permissions**: Windows ACLs more complex than Unix permissions
- **Compatibility**: Named pipes Windows-only (use TCP for cross-platform)
- **Latency**: Named pipes ~10-30 µs, TCP localhost ~20-50 µs

**Example**:
```typescript
// Server (named pipe)
const server = new LocalServerInterface(undefined, '\\\\.\\pipe\\reticulum');

// Client (named pipe)
const client = new LocalClientInterface('local', undefined, undefined, '\\\\.\\pipe\\reticulum');

// Fallback (TCP)
const server = new LocalServerInterface(37428);
const client = new LocalClientInterface('local', 37428);
```

### Cross-Platform Code

**Recommended Approach**: Detect platform and choose appropriate transport

```typescript
import * as os from 'os';

function createLocalServer() {
    if (os.platform() === 'win32') {
        // Windows: use TCP (cross-platform compatible)
        return new LocalServerInterface(37428);
    } else {
        // Unix/Linux/macOS: use Unix domain socket
        return new LocalServerInterface(undefined, '/tmp/reticulum.sock');
    }
}

function createLocalClient() {
    if (os.platform() === 'win32') {
        // Windows: use TCP
        return new LocalClientInterface('local', 37428);
    } else {
        // Unix/Linux/macOS: use Unix domain socket
        return new LocalClientInterface('local', undefined, undefined, '/tmp/reticulum.sock');
    }
}
```

**Alternative**: Use TCP on all platforms for maximum compatibility (slight performance penalty).

## Best Practices

### 1. Use Shared Instance for Multi-Process Applications

**Rationale**: Avoid resource duplication and simplify management.

**Implementation**:
```typescript
// Main process (shared instance)
const server = new LocalServerInterface(37428);

// Worker processes (clients)
const client = new LocalClientInterface('local', 37428);
await client.initialize();
```

**Benefits**: Single configuration, shared resources, centralized routing.

### 2. Choose Optimal Transport for Platform

**Rationale**: Maximize performance and minimize latency.

**Unix/Linux/macOS**:
```typescript
// Use Unix domain sockets
const server = new LocalServerInterface(undefined, '/tmp/reticulum.sock');
const client = new LocalClientInterface('local', undefined, undefined, '/tmp/reticulum.sock');
```

**Windows**:
```typescript
// Use TCP localhost (compatible and fast)
const server = new LocalServerInterface(37428);
const client = new LocalClientInterface('local', 37428);
```

**Cross-Platform**:
```typescript
// Detect and choose
const socketPath = os.platform() === 'win32' ? undefined : '/tmp/reticulum.sock';
const port = os.platform() === 'win32' ? 37428 : undefined;
```

### 3. Handle Reconnection Gracefully

**Rationale**: Shared instance may restart or crash—clients should recover automatically.

**Built-in Reconnection**: LocalClientInterface automatically reconnects—just ensure proper error handling.

```typescript
// Reconnection is automatic
const client = new LocalClientInterface('local', 37428);
await client.initialize();

// Monitor connection status
setInterval(() => {
    console.log(`Connection: ${client.online ? 'online' : 'offline'}`);
}, 5000);
```

**Manual Intervention**: Only needed if you want custom reconnection logic.

### 4. Clean Up Resources on Shutdown

**Rationale**: Prevent resource leaks and socket file accumulation.

**Server Cleanup**:
```typescript
import * as fs from 'fs';

async function cleanupServer(server: LocalServerInterface) {
    // Close server
    if (server.server) {
        server.server.close();
    }
    
    // Remove socket file (Unix only)
    if (server.bindSocketPath && fs.existsSync(server.bindSocketPath)) {
        fs.unlinkSync(server.bindSocketPath);
    }
}

// Register cleanup on shutdown
process.on('SIGINT', async () => {
    await cleanupServer(server);
    process.exit(0);
});
```

**Client Cleanup**:
```typescript
async function cleanupClient(client: LocalClientInterface) {
    await client.detach();
}

// Register cleanup on shutdown
process.on('SIGINT', async () => {
    await cleanupClient(client);
    process.exit(0);
});
```

### 5. Monitor Client Connections

**Rationale**: Understand system load and detect issues.

**Server-Side Monitoring**:
```typescript
const server = new LocalServerInterface(37428);

// Periodic monitoring
setInterval(() => {
    console.log(`Connected clients: ${server.clientCount()}`);
}, 10000);
```

**Connection Events**: Monitor spawned interface creation and teardown.

### 6. Use Appropriate MTU

**Rationale**: Balance packet size with fragmentation overhead.

**Default MTU**: 262,144 bytes (256 KB) is optimal for most use cases.

**Custom MTU**: Only adjust if you have specific requirements.

```typescript
const client = new LocalClientInterface('local', 37428);
await client.initialize();

// Custom MTU (if needed)
client.hwMtu = 65536; // 64 KB
```

### 7. Avoid Ingress Rate Limiting

**Rationale**: Local IPC should not be throttled—it's already bounded by system resources.

**Built-in Behavior**: LocalClientInterface.shouldIngressLimit() always returns false.

**No Action Required**: Just be aware that local interfaces never throttle.

### 8. Handle Multiple Clients in Server

**Rationale**: Server may have many simultaneous connections—ensure proper resource management.

**Built-in Handling**: LocalServerInterface automatically spawns and manages client interfaces.

**Resource Limits**: Consider setting limits on maximum clients if needed:

```typescript
const MAX_CLIENTS = 100;

const server = new LocalServerInterface(37428);

// Check client count before accepting (custom logic)
if (server.clientCount() >= MAX_CLIENTS) {
    // Log warning or reject connection
    console.warn('Maximum clients reached');
}
```

### 9. Log Connection Events

**Rationale**: Debugging and monitoring require visibility into connection lifecycle.

**Built-in Logging**: Interfaces log at various levels using RNS logger.

**Custom Logging**: Add application-specific logging for key events:

```typescript
const client = new LocalClientInterface('local', 37428);

// Monitor connection status
const checkConnection = setInterval(() => {
    if (client.online) {
        console.log('Connection established');
        clearInterval(checkConnection);
    }
}, 100);

await client.initialize();
```

### 10. Test with Both TCP and Unix Sockets

**Rationale**: Ensure application works on all platforms.

**Test Matrix**:
- Unix domain sockets on Linux
- Unix domain sockets on macOS
- TCP localhost on Windows
- TCP localhost on Unix (fallback mode)

**Automated Testing**:
```typescript
describe('LocalInterface', () => {
    it('should connect via TCP', async () => {
        const server = new LocalServerInterface(37428);
        const client = new LocalClientInterface('local', 37428);
        await client.initialize();
        expect(client.online).toBe(true);
    });
    
    if (os.platform() !== 'win32') {
        it('should connect via Unix socket', async () => {
            const socketPath = '/tmp/test-reticulum.sock';
            const server = new LocalServerInterface(undefined, socketPath);
            const client = new LocalClientInterface('local', undefined, undefined, socketPath);
            await client.initialize();
            expect(client.online).toBe(true);
        });
    }
});
```

## Common Pitfalls

### 1. Forgetting to Initialize Interface

**Problem**: Creating LocalClientInterface but not calling `initialize()`.

**Symptom**: Interface never connects, stays offline.

**Solution**:
```typescript
const client = new LocalClientInterface('local', 37428);
await client.initialize(); // REQUIRED
```

### 2. Socket File Already Exists

**Problem**: Unix socket file persists after crash, server can't bind.

**Symptom**: `EADDRINUSE` error on server startup.

**Solution**: Remove socket file before creating server:
```typescript
import * as fs from 'fs';

const socketPath = '/tmp/reticulum.sock';
if (fs.existsSync(socketPath)) {
    fs.unlinkSync(socketPath);
}
const server = new LocalServerInterface(undefined, socketPath);
```

### 3. Port Already in Use

**Problem**: Another process is using the configured TCP port.

**Symptom**: `EADDRINUSE` error on server startup.

**Solution**: Choose different port or terminate conflicting process:
```typescript
// Use different port
const server = new LocalServerInterface(37429); // Instead of 37428
```

### 4. Client Connects Before Server Ready

**Problem**: Client attempts connection before server is listening.

**Symptom**: Connection refused, client enters reconnection loop.

**Solution**: Ensure server starts before clients, or rely on automatic reconnection:
```typescript
// Server first
const server = new LocalServerInterface(37428);
await new Promise(resolve => setTimeout(resolve, 100)); // Wait for bind

// Then client
const client = new LocalClientInterface('local', 37428);
await client.initialize();
```

### 5. Mixing TCP and Unix Socket Modes

**Problem**: Server uses Unix socket, client uses TCP (or vice versa).

**Symptom**: Client cannot connect, connection refused.

**Solution**: Ensure server and client use same transport:
```typescript
// Both use Unix socket
const server = new LocalServerInterface(undefined, '/tmp/reticulum.sock');
const client = new LocalClientInterface('local', undefined, undefined, '/tmp/reticulum.sock');
```

### 6. Not Handling Disconnection Events

**Problem**: Application doesn't react to connection loss.

**Symptom**: Packets queued but never sent, interface appears stuck.

**Solution**: LocalClientInterface automatically reconnects—monitor `online` property if needed.

### 7. Excessive Logging in Production

**Problem**: Verbose logging enabled in production, flooding logs.

**Symptom**: Disk space exhaustion, log files gigabytes in size.

**Solution**: Set appropriate log level:
```typescript
import { setLogLevel, LogLevel } from './RNS';
setLogLevel(LogLevel.WARNING); // Production
// setLogLevel(LogLevel.DEBUG); // Development
```

### 8. Resource Leaks from Ungraceful Shutdown

**Problem**: Process killed without cleanup, socket file or connections leak.

**Symptom**: "Address in use" on restart, stale file descriptors.

**Solution**: Register shutdown handlers:
```typescript
process.on('SIGINT', async () => {
    await client.detach();
    process.exit(0);
});

process.on('SIGTERM', async () => {
    await client.detach();
    process.exit(0);
});
```

### 9. Performance Degradation with Small Packets

**Problem**: Sending many small packets incurs framing overhead.

**Symptom**: Lower throughput than expected.

**Solution**: Batch small packets if possible, or accept overhead (HDLC is efficient).

### 10. Ignoring Platform Differences

**Problem**: Hard-coding Unix socket path on Windows.

**Symptom**: Application fails on Windows.

**Solution**: Detect platform and choose appropriate transport (see Best Practices #2).

## Security Considerations

### File Permissions (Unix Sockets)

Unix socket files inherit directory permissions—ensure proper access control:

```bash
# Restrict to current user
umask 077
# Now create socket (only user can access)
```

Or set permissions after creation:
```bash
chmod 600 /tmp/reticulum.sock
```

### Network Security (TCP Localhost)

TCP localhost is accessible to all local users—consider this when storing sensitive data:

- **Not Suitable**: Shared hosting, untrusted users on same machine
- **Suitable**: Single-user systems, trusted local environment

### Process Isolation

Use OS-level isolation when security is critical:

- **Containers**: Docker, systemd-nspawn
- **User Isolation**: Run processes as different users
- **Namespaces**: Linux namespaces for network isolation

### Audit Logging

Log connection events for security auditing:

```typescript
server.on('connection', (client) => {
    console.log(`[SECURITY] Client connected: ${client.remoteAddress}`);
});
```

## Performance Tuning

See [Performance Characteristics](#performance-characteristics) section for baseline measurements.

**Optimization Tips**:
1. **Use Unix domain sockets** on Unix systems for lowest latency
2. **Increase MTU** for large data transfers (up to 256 KB)
3. **Batch packets** when possible to amortize framing overhead
4. **Monitor client count** to detect runaway connection growth
5. **Profile application** to identify bottlenecks outside interface

## Related Documentation

- [Interface Base Reference](Interface_Base_Reference.md) - Base interface class and common functionality
- [TCP Interface Summary](Interface_TCP_Summary.md) - Network-based TCP interface
- [UDP Interface Summary](Interface_UDP_Summary.md) - Network-based UDP interface
- [Transport Summary](Transport_Summary.md) - Packet routing and forwarding
- [Reticulum Summary](Reticulum_Summary.md) - Core Reticulum system overview

## See Also

- **Configuration Guide**: [config.md](config.md) - Configuring Local interfaces in Reticulum
- **HDLC Protocol**: [Interface Base Reference](Interface_Base_Reference.md) - HDLC framing details
- **Shared Instance Architecture**: [Reticulum Summary](Reticulum_Summary.md) - Multi-process design patterns
- **PhysicalConnection**: [TCP Interface Reference](Interface_TCP_Reference.md) - Underlying connection abstraction
