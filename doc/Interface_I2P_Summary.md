# I2P Interface - Summary

## Overview

The I2P Interface provides anonymous networking capabilities for Reticulum through integration with the Invisible Internet Project (I2P). This interface enables Reticulum nodes to communicate over I2P's anonymous overlay network, providing strong privacy and anonymity properties by routing all traffic through encrypted multi-hop tunnels that obscure both source and destination identities.

The I2P Interface is the most complex interface in Reticulum, managing multiple layers of abstraction: the SAM (Simple Anonymous Messaging) protocol for I2P integration, persistent destination management, automatic tunnel creation and healing, peer connection lifecycle management, and bidirectional data forwarding between Reticulum and the I2P network. It operates in both server mode (accepting anonymous connections) and client mode (initiating connections to known I2P destinations).

This interface is essential for privacy-focused deployments, censorship-resistant communication, and scenarios where network-level anonymity is required. It builds upon the base Interface class and TCP networking primitives while integrating with the I2P router's SAM bridge. The interface spawns individual I2PInterfacePeer instances for each peer connection, creating a managed mesh of anonymous communication channels.

## Architecture

![I2P Architecture](Interfaces/i2p_architecture.png)

```
Application Layer (Reticulum Network Stack)
                     ↓
        ┌────────────────────────────┐
        │      I2PInterface          │  ← Main coordinator
        │  - Configuration           │
        │  - Peer management         │
        │  - Server lifecycle        │
        └────────────────────────────┘
                     ↓
        ┌────────────────────────────┐
        │     I2PController          │  ← SAM protocol manager
        │  - SAM connection          │
        │  - Session management      │
        │  - Tunnel coordination     │
        │  - Destination keys        │
        └────────────────────────────┘
                     ↓
        ┌────────────────────────────┐
        │   SAM Bridge (I2P Router)  │  ← External I2P process
        │  - Tunnel creation         │
        │  - Destination routing     │
        │  - Network database        │
        └────────────────────────────┘
                     ↓
        ┌────────────────────────────┐
        │      I2P Network           │  ← Anonymous overlay
        │  - Multi-hop tunnels       │
        │  - Garlic routing          │
        │  - NetDB lookups           │
        └────────────────────────────┘

Spawned for each peer connection:
        ┌────────────────────────────┐
        │   I2PInterfacePeer         │  ← Individual peer handler
        │  - TCP connection          │
        │  - Data framing            │
        │  - Tunnel health           │
        │  - Reconnection logic      │
        └────────────────────────────┘
```

**Component Relationships**:

- **I2PInterface**: Main entry point, orchestrates server mode, spawns peer connections, manages configuration
- **I2PController**: Handles all SAM protocol communication, manages tunnel lifecycle, stores persistent destination keys
- **I2PInterfacePeer**: Individual peer connection handler, manages framing, keepalive, reconnection
- **SAM Bridge**: External component (part of I2P router) that exposes tunnel management via SAM protocol
- **Local TCP Layer**: Intermediary layer where I2P tunnels terminate locally, forwarded to peer handlers

## Key Classes

### I2PInterface

**Purpose**: Main interface coordinator that manages I2P networking for Reticulum.

**Responsibilities**:
- Initialize I2P controller and establish SAM connection
- Configure server mode for accepting anonymous incoming connections
- Spawn I2PInterfacePeer instances for each peer (outbound and inbound)
- Manage configured outbound peer connections
- Coordinate announce rate tracking across all spawned peers
- Provide unified interface lifecycle management

**Key Methods**:
- `constructor(configuration, storagePath)`: Initialize interface with configuration
- `performInitialization()`: Async initialization - start controller, setup server, connect to peers
- `setupServer()`: Create local TCP server for connection forwarding
- `setupServerTunnel()`: Establish persistent I2P server tunnel via controller
- `connectToPeers(peers)`: Initiate outbound connections to configured I2P destinations
- `incomingConnection(socket)`: Handle new inbound connection by spawning peer
- `detach()`: Shutdown controller and close all connections

**Properties**:
- `i2pController`: Instance managing SAM protocol and tunnels
- `spawnedInterfaces`: Map of all peer connections (name → peer)
- `connectable`: Whether accepting inbound connections
- `b32`: Base32-encoded I2P destination address (server mode)
- `bindIp`, `bindPort`: Local server endpoint for tunnel forwarding
- `server`: TCP server for accepting forwarded connections

**Lifecycle**: Created → performInitialization() → Server/Client Mode Active → Spawning Peers → detach()

### I2PController

**Purpose**: Manages SAM protocol communication and I2P tunnel lifecycle.

**Responsibilities**:
- Connect to I2P router's SAM bridge (default port 7656)
- Perform SAM protocol handshake (HELLO, SESSION CREATE)
- Create and manage persistent I2P destinations for server mode
- Establish client tunnels (outbound connections to destinations)
- Establish server tunnels (inbound connection acceptance)
- Maintain continuous accept loop for incoming connections
- Handle tunnel failures and coordinate rebuilds
- Store and load persistent destination keys

**Key Methods**:
- `start(destinationPrivateKey?)`: Initialize SAM connection and create session
- `stop()`: Shutdown all tunnels and close SAM connection
- `clientTunnel(owner, i2pDestination)`: Create outbound tunnel to target
- `serverTunnel(owner)`: Create inbound tunnel for accepting connections
- `loadOrGenerateDestination(interfaceName)`: Load or create persistent destination
- `connectToSAM()`: Establish TCP connection to SAM bridge
- `samHello()`: SAM protocol handshake
- `samSessionCreate(privateKey?)`: Create SAM session with destination
- `acceptLoop(owner)`: Continuously accept incoming I2P connections

**Properties**:
- `samSocket`: Active SAM protocol socket connection
- `samSessionId`: Current SAM session identifier
- `samDestination`: Current I2P destination (base64 encoded)
- `running`, `ready`: Controller lifecycle flags
- `storagePath`: Path to persistent key storage
- `clientTunnels`, `serverTunnels`: Active tunnel tracking
- `i2plibTunnels`: Map of tunnel socket connections

**Lifecycle**: Created → start() → SAM Connected → Session Active → Tunnels Running → stop()

### I2PInterfacePeer

**Purpose**: Manages individual peer connection through I2P tunnel.

**Responsibilities**:
- Establish connection through local tunnel endpoint
- Handle HDLC or KISS framing for packet transmission
- Monitor tunnel health with read watchdog
- Send keepalive packets to maintain tunnel
- Detect stale tunnels and coordinate reconnection
- Process incoming data and forward to Transport
- Frame outgoing data for transmission
- Handle graceful and forceful disconnection

**Key Methods**:
- `constructor(parent, name, targetI2pDest?, socket?, maxReconnectTries?)`: Create peer instance
- `setupClientTunnel()`: Request and wait for outbound tunnel establishment
- `connect(initial?)`: Connect to local tunnel endpoint
- `reconnect()`: Automatic reconnection with exponential backoff
- `setupConnectionHandlers()`: Configure socket event handlers and framing
- `processIncoming(data)`: Handle received data, forward to Transport
- `processOutgoing(data)`: Frame and transmit outgoing data
- `readWatchdog()`: Monitor tunnel health, send keepalive, detect timeouts
- `teardown()`: Clean shutdown and resource release

**Properties**:
- `targetI2pDest`: Target I2P destination (outbound mode)
- `connection`: TCP connection to local tunnel endpoint
- `targetIp`, `targetPort`: Local tunnel endpoint address
- `bindIp`, `bindPort`: Local bind address for tunnel
- `initiator`: Whether this peer initiated the connection
- `awaitingI2pTunnel`: Flag indicating tunnel setup in progress
- `i2pTunnelState`: Current tunnel state (INIT/ACTIVE/STALE)
- `lastRead`, `lastWrite`: Timestamps for activity monitoring
- `wdReset`: Watchdog reset flag
- `neverConnected`: Flag for first successful connection

**Lifecycle**: Construction → Tunnel Setup → Connection → Online & Active → Monitoring → Reconnection/Teardown

### Static Constants (I2PInterfacePeer)

**Timing Constants**:
- `RECONNECT_WAIT = 15`: Seconds between reconnection attempts
- `MAX_RECONNECT_ATTEMPTS = 100`: Maximum tunnel/connection retry attempts
- `I2P_USER_TIMEOUT = 45`: TCP user timeout for I2P connections
- `I2P_PROBE_AFTER = 10`: Seconds of idle before sending keepalive
- `I2P_PROBE_INTERVAL = 9`: Seconds between keepalive probes
- `I2P_PROBES = 5`: Number of keepalive probes before timeout
- `I2P_READ_TIMEOUT = 104`: Total read timeout calculation (PROBE_INTERVAL * PROBES + PROBE_AFTER * 2)

**Tunnel State Constants**:
- `TUNNEL_STATE_INIT = 0x00`: Initial state, tunnel not yet established
- `TUNNEL_STATE_ACTIVE = 0x01`: Tunnel healthy, recent activity
- `TUNNEL_STATE_STALE = 0x02`: Tunnel possibly dead, no recent reads

## Data Flow

![I2P Data Flow](Interfaces/i2p_data_flow.png)

### Outbound Data Flow (Sending)

1. **Application Layer**: Reticulum packet created by application or Transport layer
2. **I2PInterfacePeer.processOutgoing()**: Packet routing to specific peer
3. **Framing Layer**: Apply HDLC or KISS framing with escape sequences
4. **Local TCP Write**: Write framed data to local tunnel endpoint (127.0.0.1:PORT)
5. **SAM Bridge**: Local TCP forwarded to SAM socket via I2PController
6. **Tunnel Encoding**: SAM encodes data into I2P tunnel protocol
7. **Outbound Tunnel**: Data traverses 3-hop outbound tunnel (encrypted per-hop)
8. **I2P Network**: Garlic routing through I2P routers, NetDB lookups
9. **Inbound Tunnel**: Enters recipient's 3-hop inbound tunnel
10. **SAM Bridge**: Recipient's SAM decodes tunnel protocol
11. **Local TCP Forward**: SAM forwards to local server, spawns I2PInterfacePeer
12. **Deframing Layer**: Extract Reticulum packet from HDLC/KISS framing
13. **I2PInterfacePeer.processIncoming()**: Forward packet to Transport layer
14. **Transport Layer**: Packet delivered to Reticulum destination

### Inbound Connection Flow (Server Mode)

1. **Controller Start**: I2PController loads/generates persistent destination key
2. **SAM Session**: Create SAM session with persistent destination
3. **Accept Loop**: Continuous `STREAM ACCEPT` commands to SAM bridge
4. **I2P Connection**: Remote peer connects to our I2P destination
5. **SAM Forward**: SAM establishes TCP connection to local server
6. **Server Accept**: Local TCP server accepts connection
7. **Spawn Peer**: I2PInterface.incomingConnection() creates I2PInterfacePeer
8. **Wrap Socket**: TCPConnection wraps existing socket
9. **Setup Handlers**: Configure framing and event handlers
10. **Active Connection**: Bidirectional data flow begins

### Outbound Connection Flow (Client Mode)

1. **Configuration**: Peer I2P destinations listed in config file
2. **Create Peer**: I2PInterface spawns I2PInterfacePeer for each destination
3. **Request Tunnel**: Call I2PController.clientTunnel() with target destination
4. **Allocate Port**: Get free local port for tunnel endpoint
5. **SAM Connect**: `STREAM CONNECT` to target I2P destination
6. **Tunnel Build**: I2P router builds outbound tunnel, locates destination
7. **Local Bind**: Create local TCP server on allocated port
8. **Forward Data**: Pipe local TCP ↔ SAM socket bidirectionally
9. **Peer Connect**: I2PInterfacePeer connects to local tunnel endpoint
10. **Active Connection**: Bidirectional data flow begins

## Lifecycle

![I2P Peer Lifecycle](Interfaces/i2p_peer_lifecycle.png)

### Initialization Phase

1. **Interface Creation**: I2PInterface constructed with configuration
   - Parse peers, connectable flag, interface credentials
   - Create I2PController with storage path
   - Store configuration for async initialization

2. **Controller Start**: I2PController.start() establishes SAM connection
   - Connect TCP socket to SAM bridge (127.0.0.1:7656)
   - Send `HELLO VERSION MIN=3.0 MAX=3.3`
   - Receive version negotiation response
   - Send `SESSION CREATE STYLE=STREAM ID=reticulum-xxx DESTINATION=TRANSIENT`
   - Receive session confirmation with destination address

3. **Server Setup**: If connectable mode enabled
   - Load or generate persistent I2P destination key
   - Restart SAM session with persistent destination
   - Allocate free local TCP port
   - Start local TCP server for connection forwarding
   - Launch server tunnel setup loop

4. **Client Setup**: Connect to configured outbound peers
   - For each configured I2P destination:
     - Spawn I2PInterfacePeer with target destination
     - Request client tunnel from I2PController
     - Wait for tunnel establishment (async)
     - Connect to local tunnel endpoint
     - Register with Transport layer

### Server Tunnel Phase

1. **Tunnel Request**: I2PController.serverTunnel() called
   - Ensure persistent destination loaded
   - Call SAM bridge with server parameters

2. **Accept Loop Launch**: Continuous background loop
   - Create new SAM socket for each `STREAM ACCEPT`
   - Command blocks until incoming connection
   - On connection: forward to local TCP server
   - Local server spawns I2PInterfacePeer for connection
   - Wrap socket, setup handlers, register with Transport
   - Loop continues accepting next connection

3. **Tunnel Monitoring**: Background monitoring
   - Track tunnel online/offline status
   - Detect consecutive accept failures (max 50)
   - On failure: wait, restart tunnel (max 100 retries)
   - Log tunnel state changes

### Client Tunnel Phase

1. **Tunnel Request**: I2PController.clientTunnel() called with target destination
   - Allocate free local port for tunnel endpoint
   - Create SAM socket for STREAM CONNECT
   - Send `STREAM CONNECT ID=session DESTINATION=target SILENT=false`
   - Wait for tunnel establishment (can take 30-60 seconds)

2. **Local Server**: On successful tunnel
   - Create local TCP server on allocated port
   - Accept exactly ONE connection (reject others)
   - Pipe bidirectional data: local socket ↔ SAM tunnel socket
   - Monitor for errors and disconnections

3. **Peer Connection**: I2PInterfacePeer connects
   - Wait for awaitingI2pTunnel flag to clear
   - Connect to local tunnel endpoint
   - Establish TCP connection
   - Setup framing and event handlers
   - Launch read watchdog
   - Mark tunnel ready and online

### Operation Phase

1. **Data Transmission**: Normal packet flow
   - Outbound: processOutgoing() → frame → write to socket
   - Inbound: socket data → deframe → processIncoming() → Transport
   - Bandwidth tracking for parent and peer interfaces

2. **Tunnel Health Monitoring**: Read watchdog active
   - Track lastRead and lastWrite timestamps
   - Update tunnel state: ACTIVE if recent reads, STALE if no reads > 20s
   - Send keepalive (HDLC flags) if idle > 10 seconds
   - Detect read timeout > 104 seconds → restart connection

3. **Reconnection Handling**: On disconnection
   - Initiator peers: automatic reconnection with backoff
   - Wait 15 seconds between attempts
   - Maximum 100 reconnection attempts
   - On success: reestablish handlers, notify Transport
   - Server peers: teardown immediately (no reconnect)

### Cleanup Phase

1. **Interface Detach**: I2PInterface.detach() called
   - Stop I2PController (closes all tunnels)
   - Close local TCP server
   - Mark interface offline

2. **Controller Stop**: I2PController.stop()
   - Iterate all active tunnel connections
   - Close SAM sockets and local servers
   - Clear tunnel tracking maps
   - Close main SAM session socket

3. **Peer Teardown**: I2PInterfacePeer.teardown()
   - Stop read watchdog (wdReset = true)
   - Close TCP connection gracefully
   - Remove from parent's spawnedInterfaces map
   - Remove from Transport.interfaces array
   - Mark offline and disable IN/OUT flags

## Key Features

### Feature 1: SAM Protocol Integration

**Description**: Complete implementation of I2P's Simple Anonymous Messaging (SAM) protocol for tunnel management. SAM provides a simple text-based protocol over TCP that allows applications to create and manage I2P destinations and tunnels without implementing the complex I2P protocol directly.

**How It Works**:
- Establish TCP connection to SAM bridge (default port 7656)
- Perform protocol handshake with version negotiation (3.0-3.3)
- Create streaming sessions with transient or persistent destinations
- Use `STREAM CONNECT` for outbound tunnels to known destinations
- Use `STREAM ACCEPT` for inbound tunnels, accepting connections
- Raw TCP data piped through SAM sockets is encrypted and routed through I2P

**Benefits**:
- Standardized protocol supported by all I2P router implementations
- Simple text-based commands easy to debug and monitor
- Efficient streaming mode optimized for TCP-like communication
- Automatic tunnel management by I2P router
- Support for both ephemeral and persistent destinations

**Example**:
```typescript
// I2PController SAM handshake
const controller = new I2PController('/path/to/storage');
await controller.start(); // Connects to SAM, creates session

// Creates I2P destination and session
// HELLO VERSION MIN=3.0 MAX=3.3
// SESSION CREATE STYLE=STREAM ID=reticulum-xxx DESTINATION=TRANSIENT
```

### Feature 2: Persistent Destination Management

**Description**: Automatic management of persistent I2P destinations for server mode interfaces, allowing nodes to be reachable at stable I2P addresses across restarts. Destination keys are stored locally and keyed by interface name and transport identity.

**Implementation Details**:
- Destination keys stored in `~/.reticulum/i2p/<hash>.i2p`
- Key derivation: hash(hash(interface_name) + hash(transport_identity))
- Fallback to old format (hash(hash(interface_name))) for compatibility
- Keys generated via SAM `DEST GENERATE` command
- Private key stored as base64, loaded on subsequent starts
- Server tunnels recreated with persistent destination

**Use Cases**:
- Stable I2P addresses for server nodes (can publish .b32.i2p address)
- Peer discovery via known I2P destinations
- Long-running infrastructure nodes with consistent identity
- Address book entries for frequently contacted nodes

**Example**:
```typescript
// Persistent destination automatically managed
const i2pInterface = new I2PInterface({
  name: 'my_i2p_server',
  connectable: true,
  // ... other config
});

// On first start: generates and saves key
// On subsequent starts: loads existing key
// Results in stable b32 address: abc123...xyz.b32.i2p
```

### Feature 3: Automatic Tunnel Health Monitoring

**Description**: Comprehensive tunnel health monitoring with read watchdog, keepalive packets, and automatic state management. Ensures timely detection of tunnel failures and coordination of reconnection attempts.

**How It Works**:
- Read watchdog runs continuously in background (async loop)
- Tracks `lastRead` and `lastWrite` timestamps for each peer
- Updates tunnel state:
  - TUNNEL_STATE_INIT: Initial state before connection
  - TUNNEL_STATE_ACTIVE: Recent activity (reads within 20 seconds)
  - TUNNEL_STATE_STALE: No reads for 20+ seconds
- Sends keepalive packets (HDLC flags) when idle > 10 seconds
- Triggers reconnection on read timeout (104 seconds)

**Configuration**:
```typescript
// Timing constants (I2PInterfacePeer static properties)
I2P_PROBE_AFTER = 10      // Idle time before keepalive
I2P_PROBE_INTERVAL = 9    // Keepalive interval
I2P_PROBES = 5            // Probes before timeout
I2P_READ_TIMEOUT = 104    // Total timeout
```

**Benefits**:
- Early detection of stale tunnels
- Automatic keepalive maintains tunnel liveliness
- Prevents silent failures and stalled connections
- Transparent reconnection without data loss

### Feature 4: Dual-Mode Operation (Server and Client)

**Description**: Support for both server mode (accepting anonymous incoming connections) and client mode (initiating connections to known I2P destinations), allowing flexible network topologies.

**Server Mode**:
- Enabled via `connectable: true` in configuration
- Creates persistent I2P destination
- Runs continuous accept loop for incoming connections
- Spawns I2PInterfacePeer for each accepted connection
- Publishes .b32.i2p address for reachability

**Client Mode**:
- Configured via `peers` array in configuration
- Each peer is an I2P destination (base64 or .b32.i2p)
- Creates outbound tunnels on initialization
- Automatic reconnection with backoff on failures

**Hybrid Mode**:
- Both server and client modes can be active simultaneously
- Enables full mesh networking with I2P privacy
- Server accepts ad-hoc connections, client maintains known peers

**Example**:
```typescript
// Hybrid mode configuration
const config = {
  name: 'my_i2p_node',
  connectable: true,  // Server mode
  peers: [            // Client mode
    'abc123...xyz',   // Base64 I2P destination
    'def456...uvw'
  ]
};
```

### Feature 5: Multi-Peer Connection Management

**Description**: Intelligent spawning and lifecycle management of multiple concurrent peer connections through spawned I2PInterfacePeer instances. Each peer operates independently with its own tunnel, framing, and reconnection logic.

**Implementation Details**:
- I2PInterface maintains `spawnedInterfaces` Map (name → peer)
- Each peer has dedicated TCP connection to local tunnel endpoint
- Independent framing state machines (HDLC or KISS)
- Isolated bandwidth tracking (can disable parent counting)
- Announce rate tracking propagated from parent
- Automatic cleanup on disconnection

**Benefits**:
- Scalable to many concurrent peer connections
- Isolated failure domains (one peer failure doesn't affect others)
- Per-peer reconnection logic
- Efficient resource usage (shared I2P controller)
- Clean lifecycle management

### Feature 6: HDLC and KISS Framing Support

**Description**: Support for both HDLC and KISS framing protocols for packet delineation over TCP streams. HDLC used by default for Reticulum peer-to-peer connections, with KISS available for compatibility.

**HDLC Framing**:
- FLAG byte (0x7E) delimits frames
- ESC byte (0x7D) escapes FLAG and ESC in data
- XOR with 0x20 for escaped bytes
- Efficient for variable-length packets

**KISS Framing**:
- FEND byte (0xC0) delimits frames
- FESC byte (0xDB) escapes FEND and FESC
- Command byte after initial FEND
- CMD_DATA (0x00) for data frames

**Example**:
```typescript
// HDLC framing (default)
const peer = new I2PInterfacePeer(parent, name, target);
peer.kissFraming = false; // Default

// Framing applied in processOutgoing:
// [FLAG] [escaped data] [FLAG]

// KISS framing (optional)
peer.kissFraming = true;
// [FEND] [CMD_DATA] [escaped data] [FEND]
```

## Constants

### I2PInterface Constants

```typescript
// Hardware limits
static readonly HW_MTU = 1064;                    // Maximum transmission unit for I2P
static readonly DEFAULT_IFAC_SIZE = 16;           // Default interface auth size

// Performance
static readonly BITRATE_GUESS = 256 * 1000;       // 256 kbps estimated I2P bitrate

// Reliability
static readonly MAX_TUNNEL_RETRIES = 100;         // Max server tunnel retry attempts
```

### I2PController Constants

```typescript
// Failure handling
static readonly MAX_ACCEPT_FAILURES = 50;         // Max consecutive accept failures

// SAM protocol
private samAddress: string = '127.0.0.1';         // Default SAM bridge address
private samPort: number = 7656;                   // Default SAM bridge port
```

### I2PInterfacePeer Constants

```typescript
// Reconnection timing
static readonly RECONNECT_WAIT = 15;              // Seconds between reconnection attempts
static readonly RECONNECT_MAX_TRIES?: number;     // Max reconnect tries (undefined = unlimited)
static readonly MAX_RECONNECT_ATTEMPTS = 100;     // Max tunnel setup attempts

// TCP socket tuning
static readonly I2P_USER_TIMEOUT = 45;            // TCP user timeout (seconds)

// Keepalive and health monitoring
static readonly I2P_PROBE_AFTER = 10;             // Idle seconds before keepalive
static readonly I2P_PROBE_INTERVAL = 9;           // Seconds between keepalive probes
static readonly I2P_PROBES = 5;                   // Number of probes before timeout
static readonly I2P_READ_TIMEOUT = 104;           // Total read timeout (PROBE_INTERVAL * PROBES + PROBE_AFTER * 2)

// Tunnel state flags
static readonly TUNNEL_STATE_INIT = 0x00;         // Initial state, not connected
static readonly TUNNEL_STATE_ACTIVE = 0x01;       // Active with recent reads
static readonly TUNNEL_STATE_STALE = 0x02;        // Stale, no recent reads
```

### Usage Guidelines

**HW_MTU**: Defines maximum packet size for I2P tunnels. I2P imposes MTU limits due to tunnel overhead. Never exceed this value to prevent fragmentation issues.

**BITRATE_GUESS**: Conservative estimate for I2P throughput. Actual speeds vary widely (50-500 kbps) based on tunnel quality, peer count, and network conditions. Use for bandwidth calculations and rate limiting.

**Timeout Constants**: Carefully tuned for I2P's high-latency characteristics:
- `RECONNECT_WAIT`: Allows time for tunnel rebuilds
- `I2P_PROBE_AFTER`: Balances keepalive overhead vs responsiveness
- `I2P_READ_TIMEOUT`: Accounts for I2P's variable latency (6+ hops)

**State Constants**: Use for tunnel health decisions:
- `TUNNEL_STATE_ACTIVE`: Tunnel is healthy, data flowing
- `TUNNEL_STATE_STALE`: Warning state, consider reconnection
- Combine with timestamps for fine-grained control

## Performance Characteristics

### Computational Complexity

| Operation | Time Complexity | Space Complexity | Notes |
|-----------|----------------|------------------|-------|
| I2PController.start() | O(1) + network | O(1) | SAM connection + handshake, network latency dominates |
| clientTunnel() | O(1) + tunnel | O(1) | Tunnel build 30-60s, tunnel state stored |
| serverTunnel() | O(1) + tunnel | O(1) | Async accept loop, minimal overhead |
| processOutgoing() | O(n) | O(n) | Linear in packet size for framing, escape sequences |
| processIncoming() | O(n) | O(1) | Linear scan for framing, constant buffer |
| Peer spawn | O(1) | O(1) | Connection setup, registered in maps |
| Peer teardown | O(1) | O(1) | Cleanup, map removal |

### Memory Usage

**Baseline Per I2PInterface**: ~2-5 KB
- Configuration data
- I2PController instance
- Spawned interfaces map
- Server socket

**Per I2PController**: ~5-10 KB
- SAM socket connection
- Session state
- Tunnel tracking maps
- Destination keys (base64 strings)

**Per I2PInterfacePeer**: ~10-20 KB
- TCPConnection wrapper
- Framing state machine
- Watchdog timers
- Buffers for partial frames (up to HW_MTU)

**Growth**: Linear with number of spawned peers. For N peers:
- Total memory: ~15 KB + (N * 20 KB)
- Example: 10 peers ≈ 215 KB
- Example: 100 peers ≈ 2.015 MB

### Throughput

**Typical**: ~50-150 KB/s per tunnel (256 kbps estimate)
**Maximum**: ~300-500 KB/s per tunnel (optimal I2P conditions)
**Bottleneck**: I2P tunnel bandwidth, not interface processing

**Factors Affecting Throughput**:
- I2P tunnel quality (hop count, peer bandwidth)
- Network congestion in I2P network
- Encryption overhead (I2P + Reticulum layers)
- Framing overhead (HDLC/KISS escaping)
- TCP window size and congestion control

**Optimization**: 
- Multiple parallel tunnels for increased aggregate throughput
- Batch small packets to reduce per-packet overhead
- Use compression at application layer
- Tune TCP socket options (keepalive, buffer sizes)

### Latency

**Average**: 2-10 seconds per packet (end-to-end)
**P95**: 5-15 seconds
**P99**: 10-30 seconds
**Worst Case**: 30-60+ seconds (tunnel rebuilds, network issues)

**Latency Breakdown**:
- Outbound tunnel: 0.5-2s (3 hops)
- I2P routing: 0.5-2s (NetDB lookup, garlic routing)
- Inbound tunnel: 0.5-2s (3 hops)
- Overhead: 0.5-4s (SAM protocol, TCP, framing)
- **Total**: 2-10s typical, highly variable

**Factors Affecting Latency**:
- Tunnel hop count (default 3 inbound + 3 outbound = 6 total)
- Peer availability and response time
- NetDB lookup delays
- Network congestion
- Tunnel rebuilds (30-60s to establish new tunnel)

**Note**: I2P prioritizes anonymity over performance. High latency is inherent to the multi-hop architecture.

## Use Cases

### Use Case 1: Privacy-Focused Reticulum Network

**Scenario**: Building a Reticulum network where node identities and locations must remain anonymous.

**Solution**:
- Deploy I2PInterface on all nodes in server mode
- Publish .b32.i2p addresses through out-of-band channels
- Configure client mode peers for known infrastructure nodes
- All traffic routed through I2P, hiding IP addresses and physical locations

**Benefits**:
- Complete network-level anonymity
- Resistance to traffic analysis
- No IP address exposure
- Censorship resistance

**Trade-offs**:
- Higher latency (2-10 seconds)
- Lower throughput (~256 kbps)
- Requires I2P router on each node

### Use Case 2: Censorship-Resistant Communication

**Scenario**: Operating in regions with internet censorship and deep packet inspection.

**Solution**:
- Use I2PInterface to bypass national firewalls
- I2P traffic appears as generic encrypted traffic
- No identifiable Reticulum protocol signatures
- Tunnel endpoints hidden from ISP monitoring

**Implementation**:
- Install I2P router with obfuscation plugins
- Configure I2PInterface with persistent destinations
- Share .b32.i2p addresses through secure channels
- Monitor tunnel health for censorship detection

**Resilience**:
- I2P designed to resist blocking
- Pluggable transports available
- Distributed network database prevents single point of failure

### Use Case 3: Anonymous IoT Networks

**Scenario**: IoT devices communicating without revealing physical locations or identities.

**Solution**:
- Lightweight I2P routers on IoT gateways
- I2PInterface on gateway nodes
- Multiple IoT devices behind single I2P destination
- Anonymous sensor data collection and command/control

**Architecture**:
```
[IoT Devices] ← Local Network → [Gateway + I2P Router]
                                        ↓ I2PInterface
                                    I2P Network
                                        ↓
[Controller] ← I2P Destination ← [I2P Router + Gateway]
```

**Benefits**:
- Device locations not exposed
- Resistance to physical tracking
- Encrypted end-to-end
- Scalable to large IoT deployments

### Use Case 4: Hybrid Public/Private Networks

**Scenario**: Reticulum network with mix of public (I2P) and private (UDP/TCP) interfaces.

**Solution**:
- I2PInterface for public internet connectivity
- Local UDP/TCP interfaces for LAN
- Transport layer automatically routes via appropriate interface
- Public nodes bridge between I2P and local networks

**Routing Logic**:
- Local destinations: prefer UDP/TCP (low latency)
- Unknown destinations: announce via all interfaces
- Internet destinations: route via I2P (privacy)
- Hybrid paths: multi-hop through both network types

**Configuration**:
```typescript
// Public gateway node
interfaces: [
  { type: 'I2PInterface', connectable: true, name: 'i2p_public' },
  { type: 'UDPInterface', name: 'local_lan', device: 'eth0' }
]
```

### Use Case 5: Mobile Reticulum Nodes

**Scenario**: Mobile devices running Reticulum, maintaining connectivity across network changes.

**Solution**:
- I2PInterface provides stable identity despite IP changes
- Persistent I2P destination remains constant
- TCP tunnels automatically reestablish on network transition
- No DNS or static IP requirements

**Mobile Advantages**:
- Cellular networks: NAT traversal handled by I2P
- WiFi transitions: seamless reconnection via SAM
- IP changes: I2P identity remains stable
- Roaming: global I2P network available everywhere

**Limitations**:
- Higher battery usage (I2P router overhead)
- Latency less suitable for real-time applications
- Bandwidth constraints on mobile networks
- Consider hybrid approach with local interfaces when available

### Use Case 6: Darknet Infrastructure Nodes

**Scenario**: Long-running infrastructure providing services to anonymous Reticulum network.

**Solution**:
- Persistent I2P destinations for stable addressing
- Server mode with high-availability configuration
- Multiple I2P tunnels for redundancy
- Monitoring and automatic tunnel healing

**Infrastructure Setup**:
- Dedicated server with reliable I2P router
- Persistent destination keys backed up
- Monitoring scripts for tunnel health
- Automatic restarts on failure

**Publishing Service**:
- Distribute .b32.i2p address via trusted channels
- Optional: register in distributed directory services
- Provide fallback addresses for redundancy
- Monitor availability from external vantage points

## Security and Anonymity Considerations

### Anonymity Properties

**Network-Level Anonymity**:
- I2P hides both source and destination IP addresses
- Multi-hop tunnels prevent single-node traffic analysis
- Garlic routing combines multiple messages for correlation resistance
- NetDB provides distributed destination directory without central authority

**Protocol-Level Privacy**:
- No Reticulum protocol headers visible to I2P routers
- Packet contents encrypted by Reticulum before I2P layer
- Multiple encryption layers: Reticulum + I2P garlic + tunnel encryption
- Timing information obscured by I2P's batching and mixing

**Identity Separation**:
- Each I2P destination is cryptographically independent
- No linkage between I2P identity and Reticulum identity
- Multiple Reticulum instances can use separate I2P destinations
- Persistent destinations optional (can use ephemeral for each session)

### Threat Model

**Protected Against**:
- Passive network monitoring (ISP, government surveillance)
- Traffic analysis (packet sizes, timing, destinations)
- IP address correlation attacks
- Censorship via IP/port blocking
- Man-in-the-middle attacks on network layer

**Not Protected Against**:
- Compromised I2P router (local attack)
- Endpoint correlation (if same node uses I2P and clearnet)
- Application-layer deanonymization (careless data disclosure)
- Global passive adversary (theoretical, impractical in I2P)
- Timing correlation with large-scale monitoring

### Best Practices for Anonymity

**Destination Management**:
- Use ephemeral destinations (TRANSIENT) for maximum privacy
- If using persistent destinations, separate by purpose
- Never reuse I2P destinations across security domains
- Backup persistent keys securely (encrypted storage)

**Traffic Patterns**:
- Batch small messages to reduce timing correlation
- Avoid predictable transmission patterns
- Use random delays for scheduled tasks
- Implement dummy traffic for high-security applications

**Operational Security**:
- Run I2P router in isolated environment (VM, container)
- Disable logging in production for privacy
- Monitor for unusual I2P router behavior (compromise indicator)
- Keep I2P router software updated
- Use firewalls to prevent clearnet leaks

**Configuration**:
- Increase tunnel hop count for higher security (performance trade-off)
- Enable I2P's strict encryption requirements
- Disable UPnP on I2P router (reduces fingerprinting)
- Configure appropriate tunnel backup counts

### Potential Attacks and Mitigations

**Attack**: Sybil Attack on I2P Network
- **Scenario**: Adversary controls many I2P routers to increase traffic visibility
- **Mitigation**: I2P's peer selection algorithms prefer established routers, tunnel diversity

**Attack**: Timing Correlation
- **Scenario**: Adversary monitors both source and destination, correlates packet timing
- **Mitigation**: I2P batching and mixing, application-layer delays, dummy traffic

**Attack**: Compromised SAM Bridge
- **Scenario**: Malicious I2P router or compromised local system
- **Mitigation**: Run I2P in isolated environment, monitor for suspicious behavior, use trusted I2P builds

**Attack**: Clearnet Fallback Leak
- **Scenario**: Application falls back to clearnet interface on I2P failure
- **Mitigation**: Configure Reticulum without clearnet interfaces, strict routing policies

**Attack**: Destination Enumeration
- **Scenario**: Adversary attempts to map I2P destinations to identities
- **Mitigation**: Use ephemeral destinations, limit destination sharing, operate in stealth mode

## Best Practices

### Configuration Best Practices

**Storage Path Security**:
```typescript
// Use secure storage location with appropriate permissions
const config = {
  storagepath: '/secure/path/.reticulum',
  name: 'i2p_node',
  // ... other settings
};

// Ensure directory has restrictive permissions (0700)
fs.chmodSync('/secure/path/.reticulum/i2p', 0o700);
```

**Peer Configuration**:
```typescript
// Separate high-priority peers from opportunistic connections
const config = {
  connectable: true,  // Accept ad-hoc connections
  peers: [
    'abc123...primary',    // Primary infrastructure node
    'def456...secondary'   // Backup node
  ],
  // Consider separate interface for untrusted peers
};
```

**Interface Authentication**:
```typescript
// Use strong credentials for private networks
const config = {
  ifac_netname: 'my_private_network',
  ifac_netkey: 'strong_random_passphrase_here',
  ifac_size: 32,  // Increase for higher security
};
```

### Operational Best Practices

**Monitoring and Health Checks**:
```typescript
// Monitor spawned peer connections
setInterval(() => {
  const peerCount = i2pInterface.clientCount();
  console.log(`Active I2P peers: ${peerCount}`);
  
  // Check tunnel states
  for (const [name, peer] of i2pInterface.spawnedInterfaces) {
    console.log(`${name}: state=${peer.i2pTunnelState}, online=${peer.online}`);
  }
}, 60000); // Every minute
```

**Graceful Shutdown**:
```typescript
// Proper cleanup on application exit
process.on('SIGINT', async () => {
  console.log('Shutting down I2P interface...');
  await i2pInterface.detach();
  process.exit(0);
});
```

**Error Handling**:
```typescript
// Robust error handling for I2P failures
try {
  await i2pInterface.performInitialization();
} catch (error) {
  console.error('I2P initialization failed:', error);
  
  // Check I2P router status
  // Consider fallback interfaces
  // Notify operators
}
```

### Performance Best Practices

**Tunnel Reuse**:
- Minimize tunnel churn by maintaining long-lived connections
- Use persistent destinations for servers
- Avoid frequent reconnections

**Bandwidth Management**:
```typescript
// Configure appropriate bitrate for planning
const config = {
  bitrate: 256000,  // Conservative I2P estimate
  // Transport will use for bandwidth calculations
};
```

**Batch Operations**:
- Group small packets when possible
- Reduce per-packet overhead
- Better utilization of I2P tunnels

**Resource Limits**:
```typescript
// Limit peer count for resource-constrained nodes
const MAX_PEERS = 10;

if (i2pInterface.clientCount() >= MAX_PEERS) {
  // Reject new connections or close idle peers
}
```

### Security Best Practices

**Destination Key Protection**:
```bash
# Secure key storage directory
chmod 700 ~/.reticulum/i2p/
chmod 600 ~/.reticulum/i2p/*.i2p
```

**Separate I2P Router**:
- Run I2P router in dedicated VM or container
- Isolate from application for security
- Easier to update and monitor
- Reduces attack surface

**Disable Logging in Production**:
```typescript
// Minimize logging for privacy
const rnsConfig = {
  loglevel: LogLevel.ERROR,  // Only errors in production
};
```

**Regular Updates**:
- Keep I2P router updated for security patches
- Monitor I2P security advisories
- Test updates in staging environment

**Network Isolation**:
```bash
# Use firewall to prevent clearnet leaks
iptables -A OUTPUT -m owner --uid-owner i2p -d 127.0.0.1 -j ACCEPT
iptables -A OUTPUT -m owner --uid-owner i2p -j DROP
```

### Development and Testing Best Practices

**Local Testing**:
```typescript
// Use local I2P testnet for development
const config = {
  samAddress: '127.0.0.1',
  samPort: 7656,  // Standard SAM port
  // Connect to local I2P router for testing
};
```

**Mocking for Unit Tests**:
```typescript
// Mock I2PController for unit tests
class MockI2PController extends I2PController {
  async clientTunnel() { return true; }
  async serverTunnel() { return true; }
}
```

**Integration Testing**:
- Set up multiple I2P routers on test network
- Test tunnel establishment and failure scenarios
- Verify reconnection logic under various conditions
- Measure actual latency and throughput

**Debugging**:
```typescript
// Enable verbose logging for troubleshooting
const rnsConfig = {
  loglevel: LogLevel.VERBOSE,
};

// Monitor SAM protocol directly
// Check I2P router logs
// Use SAM protocol debugger tools
```

---

## See Also

- [I2P Interface Reference](Interface_I2P_Reference.md) - Complete API documentation
- [Interface Base Reference](Interface_Base_Reference.md) - Base interface class
- [TCP Interface Reference](Interface_TCP_Reference.md) - TCP networking interface
- [Interface Summary](Interfaces_Summary.md) - Overview of all interfaces
- [Transport Reference](Transport_Reference.md) - Packet routing and delivery
- [I2P Project Documentation](https://geti2p.net/en/docs) - Official I2P documentation
- [SAM Protocol Specification](https://geti2p.net/en/docs/api/samv3) - SAM v3 protocol details
