# I2P Interface - API Reference

## Table of Contents
1. [Quick Start](#quick-start)
2. [Overview](#overview)
3. [Core Classes](#core-classes)
4. [SAM Protocol](#sam-protocol)
5. [I2PInterface API](#i2pinterface-api)
6. [I2PController API](#i2pcontroller-api)
7. [I2PInterfacePeer API](#i2pinterfacepeer-api)
8. [I2P Concepts](#i2p-concepts)
9. [Constants](#constants)
10. [Usage Examples](#usage-examples)
11. [Performance Optimization](#performance-optimization)
12. [Error Handling](#error-handling)
13. [Integration Guide](#integration-guide)
14. [Best Practices](#best-practices)
15. [Troubleshooting](#troubleshooting)
16. [See Also](#see-also)

---

## Quick Start

```typescript
import { I2PInterface } from './interfaces/I2PInterface';

// Minimal server configuration (accepts connections)
const serverInterface = new I2PInterface({
  name: 'i2p_server',
  enabled: true,
  type: 'I2PInterface',
  connectable: true,  // Accept incoming I2P connections
  storagepath: './rns_storage'
});

// Initialize (async, connects to I2P router)
await serverInterface.performInitialization();

// Check status
console.log(`I2P address: ${serverInterface.b32}.b32.i2p`);
console.log(`Connected peers: ${serverInterface.clientCount()}`);

// Client configuration (connects to known peers)
const clientInterface = new I2PInterface({
  name: 'i2p_client',
  enabled: true,
  type: 'I2PInterface',
  peers: [
    'abc123def456...xyz',  // Base64 I2P destination
    'uvw789ghi012...rst'
  ],
  storagepath: './rns_storage'
});

await clientInterface.performInitialization();

// Cleanup
await serverInterface.detach();
await clientInterface.detach();
```

---

## Overview

### Purpose

The I2P Interface provides anonymous networking for Reticulum through integration with the Invisible Internet Project (I2P). It enables Reticulum nodes to communicate over I2P's decentralized, encrypted overlay network, providing strong anonymity and censorship resistance.

Key capabilities:
- **Anonymous Communication**: All traffic routed through multi-hop I2P tunnels, hiding IP addresses
- **SAM Protocol Integration**: Complete implementation of I2P's Simple Anonymous Messaging protocol
- **Persistent Destinations**: Stable I2P addresses for server nodes across restarts
- **Automatic Tunnel Management**: Transparent tunnel creation, health monitoring, and recovery
- **Dual-Mode Operation**: Support for both server mode (accepting connections) and client mode (outbound connections)
- **Multi-Peer Management**: Spawn and manage multiple concurrent peer connections
- **Reconnection Logic**: Automatic reconnection with exponential backoff on failures

### Design Philosophy

**Privacy by Default**: All network traffic routed through I2P for maximum anonymity. No clearnet fallbacks or IP address exposure.

**Resilience and Recovery**: Comprehensive error handling and automatic recovery from tunnel failures, I2P router restarts, and network interruptions.

**Transparency**: SAM protocol abstraction hides I2P complexity from Reticulum Transport layer. Appears as standard network interface.

**Flexibility**: Support for both ad-hoc connections (server mode) and configured peers (client mode), enabling diverse network topologies.

### Architecture

![I2P Architecture](Interfaces/i2p_architecture.png)

```
Application Layer (Reticulum)
    ↓ Transport
I2PInterface (Main Coordinator)
    ↓ Spawns
I2PInterfacePeer (Per Connection)
    ↓ Manages
TCPConnection (Local Tunnel Endpoint)
    ↓ Forwards to
I2PController (SAM Manager)
    ↓ SAM Protocol
I2P Router (SAM Bridge, Port 7656)
    ↓ Tunnels
I2P Network (Anonymous Overlay)
```

**Data Flow**:
1. Reticulum packet → I2PInterfacePeer.processOutgoing()
2. HDLC/KISS framing applied
3. Write to local TCP tunnel endpoint
4. I2PController forwards to SAM socket
5. I2P router encrypts and routes through tunnels
6. Destination I2P router receives
7. SAM bridge forwards to local server
8. I2PInterfacePeer spawned for connection
9. HDLC/KISS deframing extracts packet
10. I2PInterfacePeer.processIncoming() → Transport

---

## Core Classes

### I2PInterface

Main interface coordinator managing I2P networking for Reticulum.

**Purpose**: Orchestrates I2P controller, spawns peer connections, manages server and client modes.

**Key Features**:
- Initializes I2PController with SAM connection
- Creates local TCP server for connection forwarding
- Spawns I2PInterfacePeer for each connection (inbound and outbound)
- Manages persistent I2P destination for server mode
- Coordinates announce rate tracking across peers

**Lifecycle**: Created → performInitialization() → Spawning Peers → Active → detach()

### I2PController

Manages SAM protocol communication and I2P tunnel lifecycle.

**Purpose**: Abstracts SAM protocol complexity, handles tunnel creation and management.

**Key Features**:
- Connects to I2P router's SAM bridge (default 127.0.0.1:7656)
- Performs SAM handshake and session creation
- Creates client tunnels (outbound connections)
- Creates server tunnels (inbound connections via accept loop)
- Manages persistent destination keys
- Handles tunnel failures and recovery

**Lifecycle**: Created → start() → SAM Connected → Tunnels Active → stop()

### I2PInterfacePeer

Individual peer connection handler for data transmission through I2P tunnel.

**Purpose**: Manages single peer connection, framing, tunnel health, reconnection.

**Key Features**:
- Connects to local TCP tunnel endpoint
- HDLC or KISS framing for packet delineation
- Read watchdog monitors tunnel health
- Automatic keepalive packets
- Reconnection logic with backoff
- Bandwidth tracking and statistics

**Lifecycle**: Construction → Tunnel Setup → Connection → Online & Monitoring → Reconnection/Teardown

---

## SAM Protocol

### Overview

SAM (Simple Anonymous Messaging) is I2P's application interface protocol. It provides a text-based, TCP-based protocol for creating and managing I2P destinations and tunnels.

**Protocol Features**:
- Text-based commands and responses (newline-terminated)
- Version negotiation (3.0 - 3.3 supported)
- Session management with unique IDs
- Streaming mode for TCP-like communication
- Destination creation (transient or persistent)

### SAM Connection Flow

![SAM Protocol Flow](Interfaces/i2p_sam_protocol.png)

1. **Connect**: TCP connection to SAM bridge (port 7656)
2. **HELLO**: Version negotiation
3. **SESSION CREATE**: Establish session with destination
4. **STREAM CONNECT**: Create outbound tunnel (client mode)
5. **STREAM ACCEPT**: Accept inbound connections (server mode)
6. **Data Transfer**: Raw TCP data through SAM socket
7. **Close**: Disconnect SAM socket

### SAM Commands

**HELLO VERSION**:
```
HELLO VERSION MIN=3.0 MAX=3.3\n
→ HELLO REPLY RESULT=OK VERSION=3.3\n
```

**SESSION CREATE**:
```
SESSION CREATE STYLE=STREAM ID=reticulum-xxx DESTINATION=TRANSIENT\n
→ SESSION STATUS RESULT=OK DESTINATION=base64key...\n
```

**STREAM CONNECT** (Client Tunnel):
```
STREAM CONNECT ID=session-id DESTINATION=target-dest SILENT=false\n
→ STREAM STATUS RESULT=OK\n
[TCP data flows bidirectionally]
```

**STREAM ACCEPT** (Server Tunnel):
```
STREAM ACCEPT ID=session-id SILENT=false\n
[Blocks until incoming connection]
→ STREAM STATUS RESULT=OK\n
[TCP data flows bidirectionally]
```

**DEST GENERATE** (Create Destination):
```
DEST GENERATE\n
→ DEST REPLY PUB=base64public PRIV=base64private\n
```

### SAM Error Codes

- `RESULT=OK`: Success
- `RESULT=I2P_ERROR`: I2P router error (e.g., destination not found)
- `RESULT=INVALID_KEY`: Invalid destination format
- `RESULT=KEY_NOT_FOUND`: Destination not in NetDB
- `RESULT=TIMEOUT`: Operation timeout
- `RESULT=DUPLICATED_DEST`: Destination already in use

---

## I2PInterface API

### Constructor

#### `constructor(configuration: ValidatedConfig, storagePath?: string)`

Create a new I2PInterface instance.

**Parameters**:
- `configuration` (ValidatedConfig): Validated configuration object with properties:
  - `name` (string, required): Interface name
  - `enabled` (boolean): Whether interface is enabled
  - `type` (string): Must be 'I2PInterface'
  - `connectable` (boolean, optional): Enable server mode (default: false)
  - `peers` (string[], optional): Array of I2P destinations for client mode
  - `ifac_netname` (string, optional): Interface network name for authentication
  - `ifac_netkey` (string, optional): Interface network key for authentication
  - `ifac_size` (number, optional): Interface authentication size (default: 16)
  - `storagepath` (string, optional): Storage path override
- `storagePath` (string, optional): Path to RNS storage directory (default: './rns_storage')

**Properties Set**:
- `hwMtu = 1064`: Hardware MTU for I2P
- `bitrate = 256000`: Estimated I2P bitrate (256 kbps)
- `IN = true`: Receives packets
- `OUT = false`: Parent doesn't directly transmit (peers do)
- `mode = IFMode.FULL`: Full-duplex mode

**Example**:
```typescript
// Server mode with authentication
const config = {
  name: 'i2p_server',
  enabled: true,
  type: 'I2PInterface',
  connectable: true,
  ifac_netname: 'my_private_network',
  ifac_netkey: 'secure_passphrase',
  ifac_size: 32,
  storagepath: '/home/user/.reticulum'
};

const i2pInterface = new I2PInterface(config);

// Client mode with peers
const clientConfig = {
  name: 'i2p_client',
  enabled: true,
  type: 'I2PInterface',
  peers: [
    'AAAA...base64destination1...ZZZZ',
    'BBBB...base64destination2...YYYY'
  ]
};

const clientInterface = new I2PInterface(clientConfig, '/custom/storage/path');
```

### Async Initialization

#### `protected async performInitialization(): Promise<void>`

Perform asynchronous initialization of I2P interface. Called by base Interface class after construction.

**Process**:
1. Start I2PController (connects to SAM, creates session)
2. Setup local TCP server for connection forwarding
3. If `connectable`, setup server tunnel (accept loop)
4. Connect to configured peers (client mode)

**Throws**: Error if I2P router not available, SAM connection fails, or initialization fails

**Example**:
```typescript
const i2pInterface = new I2PInterface(config);

try {
  await i2pInterface.performInitialization();
  console.log('I2P interface initialized successfully');
  console.log(`Destination: ${i2pInterface.b32}.b32.i2p`);
} catch (error) {
  console.error('I2P initialization failed:', error);
  // Check I2P router status, SAM port, firewall
}
```

### Instance Methods

#### `clientCount(): number`

Get the number of currently connected peers.

**Returns**: Number of spawned peer connections (both inbound and outbound)

**Example**:
```typescript
const count = i2pInterface.clientCount();
console.log(`Active I2P peers: ${count}`);

// Monitor peer count
setInterval(() => {
  const peers = i2pInterface.clientCount();
  console.log(`Peer count: ${peers}`);
}, 30000);
```

#### `receivedAnnounce(fromSpawned?: boolean): void`

Track received announcement for rate limiting.

**Parameters**:
- `fromSpawned` (boolean, optional): Whether announcement is from spawned peer (default: false)

**Behavior**: If `fromSpawned` is true, adds timestamp to incoming announce frequency deque for rate tracking.

**Example**:
```typescript
// Called internally by spawned peers
peer.receivedAnnounce(true);
```

#### `sentAnnounce(fromSpawned?: boolean): void`

Track sent announcement for rate limiting.

**Parameters**:
- `fromSpawned` (boolean, optional): Whether announcement is from spawned peer (default: false)

**Behavior**: If `fromSpawned` is true, adds timestamp to outgoing announce frequency deque for rate tracking.

**Example**:
```typescript
// Called internally by spawned peers
peer.sentAnnounce(true);
```

#### `async detach(): Promise<void>`

Shutdown I2P interface and clean up resources.

**Process**:
1. Stop I2PController (closes all tunnels and SAM connection)
2. Close local TCP server
3. Mark interface offline

**Example**:
```typescript
// Graceful shutdown
await i2pInterface.detach();
console.log('I2P interface detached');

// In signal handler
process.on('SIGINT', async () => {
  console.log('Shutting down...');
  await i2pInterface.detach();
  process.exit(0);
});
```

### Properties

#### `i2pController: I2PController`

Instance of I2PController managing SAM protocol and tunnels.

**Access**: Read-only (public but should not be modified)

**Example**:
```typescript
// Check controller status
console.log(`I2P controller running: ${i2pInterface.i2pController.running}`);
console.log(`I2P controller ready: ${i2pInterface.i2pController.ready}`);
```

#### `spawnedInterfaces: Map<string, I2PInterfacePeer>`

Map of all spawned peer connections.

**Key**: Interface name (e.g., "Connected peer on i2p_server")
**Value**: I2PInterfacePeer instance

**Access**: Read-only (public but should not modify directly)

**Example**:
```typescript
// Iterate spawned peers
for (const [name, peer] of i2pInterface.spawnedInterfaces) {
  console.log(`${name}: online=${peer.online}, tunnel=${peer.i2pTunnelState}`);
}

// Find specific peer
const peer = i2pInterface.spawnedInterfaces.get('Connected peer on i2p_server');
if (peer) {
  console.log(`Peer connected: ${peer.online}`);
}
```

#### `connectable: boolean`

Whether interface accepts incoming connections (server mode).

**Default**: false

**Example**:
```typescript
if (i2pInterface.connectable) {
  console.log(`Server mode enabled, accepting connections at ${i2pInterface.b32}.b32.i2p`);
}
```

#### `b32?: string`

Base32-encoded I2P destination address (server mode only).

**Format**: 52-character base32 string (first 52 chars of full destination)
**Reachability**: Address is `{b32}.b32.i2p`

**Example**:
```typescript
if (i2pInterface.b32) {
  const fullAddress = `${i2pInterface.b32}.b32.i2p`;
  console.log(`I2P address: ${fullAddress}`);
  // Share this address for others to connect
}
```

#### `bindIp: string`, `bindPort: number`

Local TCP server endpoint for connection forwarding.

**Default**: `bindIp = '127.0.0.1'`, `bindPort` assigned by getFreePort()

**Example**:
```typescript
console.log(`Local server: ${i2pInterface.bindIp}:${i2pInterface.bindPort}`);
```

### Static Properties

#### `static readonly HW_MTU = 1064`

Maximum transmission unit for I2P tunnels.

**Usage**: Limit packet sizes to prevent fragmentation issues in I2P tunnels.

#### `static readonly BITRATE_GUESS = 256 * 1000`

Estimated I2P throughput (256 kbps).

**Usage**: Conservative estimate for bandwidth calculations. Actual speeds vary 50-500 kbps.

#### `static readonly DEFAULT_IFAC_SIZE = 16`

Default interface authentication credential size.

#### `static readonly MAX_TUNNEL_RETRIES = 100`

Maximum server tunnel retry attempts before giving up.

---

## I2PController API

### Constructor

#### `constructor(rnsStoragePath: string)`

Create an I2PController instance.

**Parameters**:
- `rnsStoragePath` (string): Path to RNS storage directory

**Behavior**:
- Creates `{rnsStoragePath}/i2p/` directory for destination keys
- Initializes tunnel tracking structures
- Sets SAM address and port defaults

**Example**:
```typescript
const controller = new I2PController('/home/user/.reticulum');
// Creates /home/user/.reticulum/i2p/ if not exists
```

### Instance Methods

#### `async start(destinationPrivateKey?: string): Promise<void>`

Start I2P controller and establish SAM connection.

**Parameters**:
- `destinationPrivateKey` (string, optional): Base64-encoded private key for persistent destination

**Process**:
1. Connect to SAM bridge (127.0.0.1:7656)
2. Send HELLO command (version negotiation)
3. Create SAM session (with transient or persistent destination)
4. Mark controller ready

**Throws**: Error if SAM connection fails, I2P router not available, or handshake fails

**Example**:
```typescript
// Transient destination (ephemeral)
await controller.start();
console.log(`Session: ${controller.samSessionId}`);

// Persistent destination
const privateKey = 'AAAA...base64private...ZZZZ';
await controller.start(privateKey);
console.log(`Persistent destination: ${controller.samDestination}`);
```

#### `async stop(): Promise<void>`

Stop I2P controller and close all tunnels.

**Process**:
1. Stop all active tunnels (client and server)
2. Close SAM connection
3. Clear tunnel tracking maps
4. Mark controller not running/ready

**Example**:
```typescript
await controller.stop();
console.log('I2P controller stopped');
```

#### `async clientTunnel(owner: I2PInterfacePeer, i2pDestination: string): Promise<boolean>`

Create client tunnel (outbound connection to I2P destination).

**Parameters**:
- `owner` (I2PInterfacePeer): Owning peer interface
- `i2pDestination` (string): Target I2P destination (base64 or .b32.i2p)

**Process**:
1. Create new SAM socket
2. Send `STREAM CONNECT` to destination
3. Wait for tunnel establishment (30-60 seconds typical)
4. Create local TCP server on owner's bindPort
5. Accept one connection and pipe to SAM socket
6. Mark tunnel ready

**Returns**: true on success, false on failure

**Throws**: Error on SAM protocol errors or connection failures

**Example**:
```typescript
const success = await controller.clientTunnel(peer, 'AAAA...destination...ZZZZ');
if (success) {
  console.log('Client tunnel established');
  // Peer can now connect to local endpoint
} else {
  console.error('Client tunnel failed');
}
```

#### `async serverTunnel(owner: I2PInterface): Promise<boolean>`

Create server tunnel (accept incoming connections).

**Parameters**:
- `owner` (I2PInterface): Owning interface

**Process**:
1. Load or generate persistent destination for interface
2. Restart SAM session with persistent destination
3. Launch accept loop (continuous background task)
4. Mark tunnel ready

**Returns**: true on success, false on failure

**Accept Loop**:
- Runs continuously while controller is running
- Creates new SAM socket for each `STREAM ACCEPT`
- Blocks until incoming connection
- Forwards connection to owner's local server
- Owner spawns I2PInterfacePeer for connection

**Example**:
```typescript
const success = await controller.serverTunnel(i2pInterface);
if (success) {
  console.log(`Server tunnel active: ${i2pInterface.b32}.b32.i2p`);
  // Accept loop running in background
}
```

#### `getFreePort(): number`

Get an available local TCP port.

**Returns**: Free port number assigned by OS

**Implementation**: Binds to port 0, OS assigns free port, immediately closes.

**Example**:
```typescript
const port = controller.getFreePort();
console.log(`Allocated port: ${port}`);
```

### Properties

#### `rnsStoragePath: string`, `storagePath: string`

Paths to RNS storage and I2P-specific storage.

**rnsStoragePath**: Root RNS storage directory
**storagePath**: `{rnsStoragePath}/i2p/` for I2P destination keys

**Example**:
```typescript
console.log(`I2P keys: ${controller.storagePath}`);
// /home/user/.reticulum/i2p/
```

#### `running: boolean`, `ready: boolean`

Controller lifecycle flags.

**running**: Controller start() called, attempting operation
**ready**: SAM connection established, session created, ready for tunnels

**Example**:
```typescript
if (controller.ready) {
  console.log('Controller ready for tunnel creation');
}
```

#### `samSessionId?: string`, `samDestination?: string`

Current SAM session details.

**samSessionId**: Unique session identifier (e.g., "reticulum-1234567890-abc123")
**samDestination**: Base64-encoded I2P destination for this session

**Example**:
```typescript
console.log(`Session: ${controller.samSessionId}`);
console.log(`Destination: ${controller.samDestination?.substring(0, 60)}...`);
```

### Static Properties

#### `static readonly MAX_ACCEPT_FAILURES = 50`

Maximum consecutive accept loop failures before terminating.

**Usage**: Accept loop tracks consecutive failures. After 50, terminates to prevent infinite error loops.

---

## I2PInterfacePeer API

### Constructor

#### `constructor(parentInterface: I2PInterface, name: string, targetI2pDest?: string, connectedSocket?: net.Socket, maxReconnectTries?: number)`

Create an I2PInterfacePeer instance.

**Parameters**:
- `parentInterface` (I2PInterface): Parent I2P interface
- `name` (string): Peer interface name
- `targetI2pDest` (string, optional): Target I2P destination (outbound mode)
- `connectedSocket` (net.Socket, optional): Existing socket (inbound mode)
- `maxReconnectTries` (number, optional): Max reconnection attempts (default: undefined = unlimited)

**Validation**:
- Must provide either `targetI2pDest` OR `connectedSocket`, not both
- Throws Error if both or neither provided

**Outbound Mode** (`targetI2pDest` provided):
- Initiates connection to target I2P destination
- Requests client tunnel from I2PController
- Waits for tunnel, then connects to local endpoint
- Automatic reconnection on failures

**Inbound Mode** (`connectedSocket` provided):
- Wraps existing socket from server accept
- Caller must call setupConnectionHandlers() after construction
- No reconnection (server-spawned connections)

**Example**:
```typescript
// Outbound peer (client mode)
const outboundPeer = new I2PInterfacePeer(
  i2pInterface,
  'i2p_server to abc123...xyz',
  'abc123...destination...xyz',
  undefined,
  100  // Max 100 reconnect attempts
);

// Inbound peer (server mode)
const inboundSocket = /* socket from server.on('connection') */;
const inboundPeer = new I2PInterfacePeer(
  i2pInterface,
  'Connected peer on i2p_server',
  undefined,
  inboundSocket
);
inboundPeer.setupConnectionHandlers();
```

### Instance Methods

#### `async connect(initial?: boolean): Promise<boolean>`

Connect to local I2P tunnel endpoint.

**Parameters**:
- `initial` (boolean, optional): Whether this is the initial connection attempt (default: false)

**Process**:
1. Create TCPConnection to targetIp:targetPort
2. Establish TCP connection (5 second timeout)
3. Mark online and ready
4. If not kissFraming and wantsTunnel, synthesize tunnel with Transport

**Returns**: true on success, false on failure

**Throws**: Error on connection failures (unless `initial=true`, then returns false)

**Example**:
```typescript
// Initial connection (no throw on failure)
const connected = await peer.connect(true);
if (!connected) {
  console.log('Initial connection failed, will retry');
}

// Subsequent connection (throws on failure)
try {
  await peer.connect();
  console.log('Reconnected successfully');
} catch (error) {
  console.error('Connection failed:', error);
}
```

#### `async reconnect(): Promise<void>`

Automatic reconnection with backoff.

**Behavior**:
- Only for initiator peers (outbound connections)
- Non-initiator peers throw Error
- Waits RECONNECT_WAIT (15s) between attempts
- Respects maxReconnectTries limit
- On success: reestablishes handlers, synthesizes tunnel

**Example**:
```typescript
// Called automatically on disconnection
peer.on('disconnect', () => {
  if (peer.initiator) {
    peer.reconnect(); // Automatic
  }
});

// Monitor reconnection
peer.reconnecting; // true during reconnect attempts
```

#### `async detach(): Promise<void>`

Detach peer and close connection.

**Process**:
1. Mark detached
2. Close TCP connection
3. Clear connection reference

**Example**:
```typescript
await peer.detach();
console.log('Peer detached');
```

#### `setupConnectionHandlers(): void`

Setup TCP connection event handlers and framing state machine.

**Process**:
1. Remove all previous handlers
2. Initialize lastRead, lastWrite timestamps
3. Start read watchdog in background
4. Setup data handler with HDLC or KISS framing
5. Setup disconnect handler (reconnect or teardown)
6. Setup error handler

**Framing**:
- HDLC: FLAG (0x7E) delimiters, ESC (0x7D) escaping
- KISS: FEND (0xC0) delimiters, FESC (0xDB) escaping

**Example**:
```typescript
// For inbound peers, must call after construction
const peer = new I2PInterfacePeer(parent, name, undefined, socket);
peer.setupConnectionHandlers();

// For outbound peers, called automatically after connect
```

#### `async processOutgoing(data: Buffer): Promise<void>`

Process outgoing packet for transmission.

**Parameters**:
- `data` (Buffer): Reticulum packet to transmit

**Process**:
1. Wait for any ongoing write to complete
2. Apply HDLC or KISS framing with escape sequences
3. Write framed data to TCP connection
4. Update bandwidth counters (txb) for peer and parent
5. Update lastWrite timestamp

**Framing**:
- KISS: `[FEND] [CMD_DATA] [escaped data] [FEND]`
- HDLC: `[FLAG] [escaped data] [FLAG]`

**Example**:
```typescript
// Called by Transport layer
const packet = Buffer.from([0x01, 0x02, 0x03]);
await peer.processOutgoing(packet);
console.log(`Transmitted ${packet.length} bytes`);
```

### Properties

#### `targetI2pDest?: string`

Target I2P destination for outbound connections.

**Format**: Base64-encoded I2P destination or .b32.i2p address

**Example**:
```typescript
console.log(`Connecting to: ${peer.targetI2pDest}`);
```

#### `connection?: TCPConnection`

TCP connection wrapper for data transfer.

**Access**: Read-only (public but should not modify)

**Example**:
```typescript
if (peer.connection) {
  console.log('Connection active');
}
```

#### `targetIp?: string`, `targetPort?: number`

Local tunnel endpoint address.

**Default**: `127.0.0.1:{allocated_port}`

**Example**:
```typescript
console.log(`Tunnel endpoint: ${peer.targetIp}:${peer.targetPort}`);
```

#### `bindIp?: string`, `bindPort?: number`

Local bind address for tunnel.

**Usage**: Where local TCP server binds for tunnel forwarding

#### `initiator: boolean`

Whether this peer initiated the connection.

**true**: Outbound peer (client mode), will reconnect on failures
**false**: Inbound peer (server mode), will teardown on disconnect

**Example**:
```typescript
if (peer.initiator) {
  console.log('Outbound peer, will reconnect');
} else {
  console.log('Inbound peer, ephemeral');
}
```

#### `reconnecting: boolean`

Whether currently attempting to reconnect.

**Example**:
```typescript
if (peer.reconnecting) {
  console.log('Reconnection in progress...');
}
```

#### `neverConnected: boolean`

Whether peer has ever successfully connected.

**Usage**: Differentiate first connection from reconnections for logging

#### `awaitingI2pTunnel: boolean`

Whether waiting for I2P tunnel establishment.

**true**: Tunnel setup in progress
**false**: Tunnel ready or not needed

**Example**:
```typescript
if (peer.awaitingI2pTunnel) {
  console.log('Waiting for I2P tunnel...');
}
```

#### `i2pTunnelState: number`

Current I2P tunnel state.

**Values**:
- `TUNNEL_STATE_INIT (0x00)`: Initial state, not connected
- `TUNNEL_STATE_ACTIVE (0x01)`: Active, recent reads
- `TUNNEL_STATE_STALE (0x02)`: Stale, no recent reads (20+ seconds)

**Example**:
```typescript
switch (peer.i2pTunnelState) {
  case I2PInterfacePeer.TUNNEL_STATE_ACTIVE:
    console.log('Tunnel active');
    break;
  case I2PInterfacePeer.TUNNEL_STATE_STALE:
    console.log('Tunnel stale, may need restart');
    break;
}
```

#### `lastRead: number`, `lastWrite: number`

Timestamps of last successful read/write (seconds since epoch).

**Usage**: Tunnel health monitoring, calculate idle time

**Example**:
```typescript
const now = Date.now() / 1000;
const idleTime = now - peer.lastRead;
console.log(`Idle for ${idleTime} seconds`);
```

#### `kissFraming: boolean`

Whether to use KISS framing instead of HDLC.

**Default**: false (HDLC)

**Example**:
```typescript
peer.kissFraming = true; // Use KISS framing
```

### Static Properties

#### `static readonly RECONNECT_WAIT = 15`

Seconds between reconnection attempts.

#### `static readonly MAX_RECONNECT_ATTEMPTS = 100`

Maximum tunnel setup attempts.

#### `static readonly I2P_USER_TIMEOUT = 45`

TCP user timeout for I2P connections (seconds).

#### `static readonly I2P_PROBE_AFTER = 10`

Idle seconds before sending keepalive.

#### `static readonly I2P_PROBE_INTERVAL = 9`

Seconds between keepalive probes.

#### `static readonly I2P_PROBES = 5`

Number of keepalive probes before timeout.

#### `static readonly I2P_READ_TIMEOUT = 104`

Total read timeout calculation: `PROBE_INTERVAL * PROBES + PROBE_AFTER * 2`

#### `static readonly TUNNEL_STATE_INIT = 0x00`

Initial tunnel state (not connected).

#### `static readonly TUNNEL_STATE_ACTIVE = 0x01`

Active tunnel state (recent activity).

#### `static readonly TUNNEL_STATE_STALE = 0x02`

Stale tunnel state (no recent reads).

---

## I2P Concepts

### I2P Destinations

**Destination**: Cryptographic identifier for I2P endpoint, analogous to IP address + port.

**Format**: Base64-encoded string containing:
- Public key (ElGamal-2048 or EC)
- Signing key (DSA, ECDSA, or EdDSA)
- Certificate (signature type, encryption type)

**Length**: 516+ characters base64 (387+ bytes binary)

**Example**:
```
AAAA...very long base64 string...ZZZZ
```

**Base32 Address**: Shortened hash representation for human use:
- Hash destination → 52 character base32
- Address format: `{base32}.b32.i2p`
- Example: `ukeu3k5oycgaauneqgtnvselmt4yemvoilkln7jpvamvfx7dnkdq.b32.i2p`

### Transient vs Persistent Destinations

**Transient Destination**:
- Generated on-demand by I2P router
- Different each session
- No long-term addressability
- Use case: Outbound clients not accepting connections

**Persistent Destination**:
- Generated once, saved to file
- Reused across restarts
- Stable address for server nodes
- Use case: Publicly reachable servers, address book entries

**I2PInterface Behavior**:
- Client tunnels: transient (session-specific)
- Server tunnels: persistent (interface name-based key)

### I2P Tunnels

**Tunnel**: Unidirectional encrypted path through I2P network.

**Types**:
- **Outbound Tunnel**: From local node to I2P network
- **Inbound Tunnel**: From I2P network to local node

**Structure**: Typically 3 hops (configurable)
- Each hop knows only previous and next hop
- End-to-end encryption + per-hop encryption
- Tunnels rebuilt periodically (every 10 minutes)

**Communication Path**:
1. Data → outbound tunnel (3 hops)
2. I2P network routing
3. Inbound tunnel (3 hops) → destination
4. Total: 6+ hops for complete round-trip

### SAM Bridge

**SAM (Simple Anonymous Messaging)**: Application interface to I2P router.

**Purpose**: Allows applications to create and manage I2P destinations and tunnels without implementing full I2P protocol.

**Protocol**: Text-based TCP protocol on port 7656 (default).

**Versions**: SAM v3.0 - v3.3 (I2PInterface uses v3.3)

**Modes**:
- **Streaming**: TCP-like reliable ordered streams (I2PInterface uses this)
- **Datagram**: UDP-like unreliable messages
- **Raw**: Direct I2P message handling

### NetDB (Network Database)

**NetDB**: Distributed database of I2P routers and destinations.

**Contents**:
- Router info: IP, port, capabilities
- Lease sets: Where to find destinations

**Lookup**: When connecting to destination, query NetDB for lease set (current inbound tunnels).

**Propagation**: New destinations published to NetDB (floodfill routers).

**Latency Impact**: Initial lookups can take 5-30 seconds.

---

## Constants

### I2PInterface Constants

```typescript
static readonly HW_MTU = 1064;
static readonly BITRATE_GUESS = 256 * 1000;  // 256 kbps
static readonly DEFAULT_IFAC_SIZE = 16;
static readonly MAX_TUNNEL_RETRIES = 100;
```

### I2PController Constants

```typescript
static readonly MAX_ACCEPT_FAILURES = 50;
private samAddress: string = '127.0.0.1';
private samPort: number = 7656;
```

### I2PInterfacePeer Constants

```typescript
static readonly RECONNECT_WAIT = 15;                // seconds
static readonly MAX_RECONNECT_ATTEMPTS = 100;
static readonly I2P_USER_TIMEOUT = 45;              // seconds
static readonly I2P_PROBE_AFTER = 10;               // seconds
static readonly I2P_PROBE_INTERVAL = 9;             // seconds
static readonly I2P_PROBES = 5;
static readonly I2P_READ_TIMEOUT = 104;             // seconds
static readonly TUNNEL_STATE_INIT = 0x00;
static readonly TUNNEL_STATE_ACTIVE = 0x01;
static readonly TUNNEL_STATE_STALE = 0x02;
```

---

## Usage Examples

### Example 1: Basic I2P Server

Set up a simple I2P server accepting anonymous connections.

```typescript
import { I2PInterface } from './interfaces/I2PInterface';
import { Transport } from './Transport';

async function startI2PServer() {
  // Configure server mode
  const config = {
    name: 'my_i2p_server',
    enabled: true,
    type: 'I2PInterface',
    connectable: true,  // Accept incoming connections
    storagepath: './rns_storage'
  };

  const i2pInterface = new I2PInterface(config);

  try {
    // Initialize (connects to I2P router)
    await i2pInterface.performInitialization();
    
    console.log('I2P server started');
    console.log(`I2P address: ${i2pInterface.b32}.b32.i2p`);
    console.log(`Share this address for others to connect`);

    // Register with Transport
    const transport = Transport.getInstance();
    transport.interfaces.push(i2pInterface);

    // Monitor connections
    setInterval(() => {
      const peers = i2pInterface.clientCount();
      console.log(`Active peers: ${peers}`);
      
      for (const [name, peer] of i2pInterface.spawnedInterfaces) {
        console.log(`  ${name}: ${peer.online ? 'online' : 'offline'}`);
      }
    }, 30000);

  } catch (error) {
    console.error('Failed to start I2P server:', error);
    console.log('Check that I2P router is running and SAM is enabled');
    process.exit(1);
  }
}

startI2PServer();
```

### Example 2: I2P Client Connecting to Known Peers

Connect to known I2P destinations.

```typescript
import { I2PInterface } from './interfaces/I2PInterface';

async function startI2PClient() {
  const config = {
    name: 'my_i2p_client',
    enabled: true,
    type: 'I2PInterface',
    connectable: false,  // Client only, no incoming
    peers: [
      // Add known I2P destinations
      'ukeu3k5oycgaauneqgtnvselmt4yemvoilkln7jpvamvfx7dnkdq',  // base32
      'AAAA...full base64 destination...ZZZZ'  // base64
    ],
    storagepath: './rns_storage'
  };

  const i2pInterface = new I2PInterface(config);

  try {
    await i2pInterface.performInitialization();
    console.log('I2P client started');
    console.log(`Connecting to ${config.peers.length} peers...`);

    // Wait for connections to establish
    await new Promise(resolve => setTimeout(resolve, 60000));  // 1 minute

    // Check connection status
    for (const [name, peer] of i2pInterface.spawnedInterfaces) {
      if (peer.online) {
        console.log(`✓ Connected to ${peer.targetI2pDest?.substring(0, 20)}...`);
      } else {
        console.log(`✗ Failed to connect to ${peer.targetI2pDest?.substring(0, 20)}...`);
      }
    }

  } catch (error) {
    console.error('Failed to start I2P client:', error);
  }
}

startI2PClient();
```

### Example 3: Custom I2P Router Configuration

Configure non-standard SAM bridge address.

```typescript
import { I2PController } from './interfaces/I2PInterface';

class CustomI2PController extends I2PController {
  constructor(storagePath: string, samHost: string, samPort: number) {
    super(storagePath);
    // Override default SAM address
    this['samAddress'] = samHost;
    this['samPort'] = samPort;
  }
}

async function useCustomI2PRouter() {
  // I2P router running on different host or port
  const controller = new CustomI2PController(
    './rns_storage',
    '192.168.1.100',  // Remote I2P router
    7656               // Standard SAM port
  );

  try {
    await controller.start();
    console.log('Connected to custom I2P router');
    console.log(`Session: ${controller.samSessionId}`);
  } catch (error) {
    console.error('Failed to connect to custom I2P router:', error);
  }
}
```

### Example 4: Monitoring Peer Discovery

Track peer connections and tunnel states.

```typescript
import { I2PInterface, I2PInterfacePeer } from './interfaces/I2PInterface';

async function monitorPeerDiscovery() {
  const config = {
    name: 'monitored_i2p',
    enabled: true,
    type: 'I2PInterface',
    connectable: true,
    peers: ['dest1', 'dest2'],
    storagepath: './rns_storage'
  };

  const i2pInterface = new I2PInterface(config);
  await i2pInterface.performInitialization();

  // Monitor peer additions
  const checkInterval = setInterval(() => {
    console.log('\n=== I2P Peer Status ===');
    console.log(`Total peers: ${i2pInterface.clientCount()}`);

    for (const [name, peer] of i2pInterface.spawnedInterfaces) {
      const tunnelState = 
        peer.i2pTunnelState === I2PInterfacePeer.TUNNEL_STATE_ACTIVE ? 'ACTIVE' :
        peer.i2pTunnelState === I2PInterfacePeer.TUNNEL_STATE_STALE ? 'STALE' :
        'INIT';

      const now = Date.now() / 1000;
      const idleRead = now - peer.lastRead;
      const idleWrite = now - peer.lastWrite;

      console.log(`\n${name}:`);
      console.log(`  Online: ${peer.online}`);
      console.log(`  Initiator: ${peer.initiator}`);
      console.log(`  Tunnel State: ${tunnelState}`);
      console.log(`  Idle (read): ${idleRead.toFixed(1)}s`);
      console.log(`  Idle (write): ${idleWrite.toFixed(1)}s`);
      console.log(`  RX: ${peer.rxb} bytes, TX: ${peer.txb} bytes`);

      if (peer.awaitingI2pTunnel) {
        console.log(`  ⏳ Waiting for tunnel...`);
      }
      if (peer.reconnecting) {
        console.log(`  🔄 Reconnecting...`);
      }
    }
  }, 10000);

  // Cleanup on exit
  process.on('SIGINT', () => {
    clearInterval(checkInterval);
    i2pInterface.detach();
    process.exit(0);
  });
}

monitorPeerDiscovery();
```

### Example 5: Anonymous Communication with Error Handling

Robust I2P communication with comprehensive error handling.

```typescript
import { I2PInterface } from './interfaces/I2PInterface';
import { Transport } from './Transport';

async function anonymousCommunication() {
  const config = {
    name: 'secure_i2p_node',
    enabled: true,
    type: 'I2PInterface',
    connectable: true,
    ifac_netname: 'private_network',
    ifac_netkey: process.env.I2P_NETWORK_KEY,
    storagepath: './rns_storage'
  };

  const i2pInterface = new I2PInterface(config);

  try {
    // Initialize with timeout
    const initPromise = i2pInterface.performInitialization();
    const timeoutPromise = new Promise((_, reject) => 
      setTimeout(() => reject(new Error('Initialization timeout')), 120000)
    );

    await Promise.race([initPromise, timeoutPromise]);
    console.log('✓ I2P interface initialized');

  } catch (error) {
    console.error('✗ Initialization failed:', error);

    // Check common issues
    console.log('\nTroubleshooting:');
    console.log('1. Is I2P router running?');
    console.log('2. Is SAM bridge enabled in I2P router?');
    console.log('3. Is port 7656 accessible?');
    console.log('4. Check firewall settings');

    process.exit(1);
  }

  // Monitor health
  const healthCheck = setInterval(async () => {
    if (!i2pInterface.i2pController.ready) {
      console.warn('⚠ I2P controller not ready, attempting restart...');
      try {
        await i2pInterface.i2pController.stop();
        await new Promise(resolve => setTimeout(resolve, 5000));
        await i2pInterface.i2pController.start();
        console.log('✓ I2P controller restarted');
      } catch (error) {
        console.error('✗ Restart failed:', error);
      }
    }
  }, 60000);

  // Graceful shutdown
  const shutdown = async () => {
    console.log('\nShutting down gracefully...');
    clearInterval(healthCheck);

    try {
      await i2pInterface.detach();
      console.log('✓ I2P interface detached');
    } catch (error) {
      console.error('✗ Detach error:', error);
    }

    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  console.log('\n✓ Anonymous communication active');
  console.log(`Destination: ${i2pInterface.b32}.b32.i2p`);
  console.log('Press Ctrl+C to exit\n');
}

anonymousCommunication();
```

### Example 6: Performance Tuning for High-Throughput

Optimize I2P interface for maximum throughput.

```typescript
import { I2PInterface, I2PInterfacePeer } from './interfaces/I2PInterface';

async function highThroughputI2P() {
  // Configure multiple peer connections for parallelism
  const peerDestinations = [
    'peer1_destination',
    'peer2_destination',
    'peer3_destination',
    'peer4_destination'  // Multiple tunnels = higher aggregate bandwidth
  ];

  const config = {
    name: 'high_throughput_i2p',
    enabled: true,
    type: 'I2PInterface',
    connectable: true,
    peers: peerDestinations,
    storagepath: './rns_storage'
  };

  const i2pInterface = new I2PInterface(config);
  await i2pInterface.performInitialization();

  // Tune keepalive timing (more aggressive)
  for (const [_, peer] of i2pInterface.spawnedInterfaces) {
    // Can't modify static constants, but can manage connections
    // Keep tunnels warm with frequent small transmissions
    setInterval(() => {
      if (peer.online) {
        // Send keepalive
        const keepalive = Buffer.from([0x7E, 0x7E]);  // HDLC flags
        peer.processOutgoing(keepalive).catch(() => {});
      }
    }, 5000);  // Every 5 seconds
  }

  // Monitor aggregate throughput
  setInterval(() => {
    let totalRx = 0;
    let totalTx = 0;

    for (const [_, peer] of i2pInterface.spawnedInterfaces) {
      totalRx += peer.rxb;
      totalTx += peer.txb;
    }

    const rxKbps = (totalRx * 8) / 1000;
    const txKbps = (totalTx * 8) / 1000;

    console.log(`Aggregate throughput: RX ${rxKbps.toFixed(1)} kbps, TX ${txKbps.toFixed(1)} kbps`);
  }, 10000);

  console.log('High-throughput I2P interface active');
}

highThroughputI2P();
```

### Example 7: Integration with Reticulum Ecosystem

Full integration with Reticulum Transport and Destinations.

```typescript
import { I2PInterface } from './interfaces/I2PInterface';
import { Transport } from './Transport';
import { Destination } from './Destination';
import { Identity } from './Identity';

async function fullReticulumIntegration() {
  // Initialize Transport
  const transport = Transport.getInstance();

  // Create I2P interface
  const i2pConfig = {
    name: 'reticulum_i2p',
    enabled: true,
    type: 'I2PInterface',
    connectable: true,
    peers: ['known_peer_destination'],
    ifac_netname: 'reticulum_network',
    ifac_netkey: 'network_passphrase',
    storagepath: './rns_storage'
  };

  const i2pInterface = new I2PInterface(i2pConfig);
  await i2pInterface.performInitialization();

  // Register interface with Transport
  transport.interfaces.push(i2pInterface);
  console.log('I2P interface registered with Transport');

  // Create Reticulum destination
  const identity = new Identity();
  const destination = new Destination(
    identity,
    Destination.IN,
    Destination.SINGLE,
    'my_app',
    'service'
  );

  // Announce destination (will propagate via I2P)
  await destination.announce();
  console.log(`Destination announced: ${destination.hexHash}`);

  // Destination callback
  destination.setCallback((data, packetObj) => {
    console.log('Received anonymous packet via I2P');
    console.log(`Data: ${data.toString('hex')}`);
    console.log(`Via interface: ${packetObj.receivingInterface?.name}`);
  });

  console.log('Reticulum + I2P integration active');
  console.log(`I2P address: ${i2pInterface.b32}.b32.i2p`);
  console.log(`Reticulum destination: ${destination.hexHash}`);
}

fullReticulumIntegration();
```

### Example 8: Advanced Anonymity Configuration

Maximum anonymity configuration with multiple layers.

```typescript
import { I2PInterface, I2PController } from './interfaces/I2PInterface';

class EnhancedI2PController extends I2PController {
  async start() {
    // Always use transient destinations (no persistence)
    await super.start(undefined);
    console.log('Using transient destination for maximum anonymity');
  }
}

async function maximumAnonymity() {
  // Custom controller with transient destinations
  const controller = new EnhancedI2PController('./rns_storage');

  // Configure interface without persistent destination
  const config = {
    name: 'anonymous_node',
    enabled: true,
    type: 'I2PInterface',
    connectable: false,  // Outbound only, harder to track
    peers: [
      // Connect to multiple peers for traffic mixing
      'peer1', 'peer2', 'peer3', 'peer4', 'peer5'
    ],
    // No ifac credentials (no authentication leakage)
    storagepath: './rns_storage'
  };

  const i2pInterface = new I2PInterface(config);
  // Replace controller with enhanced version
  i2pInterface.i2pController = controller;

  await i2pInterface.performInitialization();

  // Implement dummy traffic
  const dummyTraffic = setInterval(() => {
    for (const [_, peer] of i2pInterface.spawnedInterfaces) {
      if (peer.online && Math.random() > 0.5) {
        // Random small packets to obscure real traffic patterns
        const dummySize = Math.floor(Math.random() * 100) + 50;
        const dummyData = Buffer.alloc(dummySize);
        crypto.randomFillSync(dummyData);
        peer.processOutgoing(dummyData).catch(() => {});
      }
    }
  }, Math.random() * 20000 + 10000);  // Random interval 10-30s

  // Disable logging for operational security
  console.log('Maximum anonymity mode active');
  console.log('Logging disabled for privacy');
  console.log = () => {};  // Disable console logging

  // Clean shutdown removes all traces
  process.on('SIGINT', async () => {
    clearInterval(dummyTraffic);
    await i2pInterface.detach();
    process.exit(0);
  });
}

maximumAnonymity();
```

---

## Performance Optimization

### Tunnel Optimization

**Multiple Tunnels**: Use multiple parallel tunnels for higher aggregate bandwidth.

```typescript
// Configure multiple peers for parallelism
const config = {
  peers: [
    'peer1', 'peer2', 'peer3', 'peer4'
  ]
  // 4 tunnels can provide 4x throughput
};
```

**Tunnel Length**: Balance anonymity vs performance.
- Default: 3 hops (in + out = 6 total)
- Higher hops: more anonymity, higher latency
- Lower hops: less anonymity, lower latency
- Configure in I2P router settings, not I2PInterface

**Tunnel Quantity**: I2P router can create multiple tunnels per destination.
- More tunnels: higher bandwidth, more router resources
- Configure in I2P router: `inbound.quantity`, `outbound.quantity`

### Connection Pooling

**Keep Connections Alive**: Minimize tunnel churn.

```typescript
// Monitor and maintain connections
setInterval(async () => {
  for (const [name, peer] of i2pInterface.spawnedInterfaces) {
    if (!peer.online && peer.initiator) {
      console.log(`Proactively reconnecting ${name}`);
      await peer.reconnect();
    }
  }
}, 60000);
```

**Persistent Destinations**: Reuse server destinations across restarts.

```typescript
const config = {
  connectable: true,  // Automatically uses persistent destination
  name: 'stable_server'  // Same name = same destination
};
```

### Batching and Buffering

**Batch Small Packets**: Reduce per-packet overhead.

```typescript
// Application-layer batching
const packetQueue: Buffer[] = [];

function queuePacket(data: Buffer) {
  packetQueue.push(data);
  
  if (packetQueue.length >= 10) {
    flushQueue();
  }
}

function flushQueue() {
  if (packetQueue.length === 0) return;
  
  const batched = Buffer.concat(packetQueue);
  peer.processOutgoing(batched);
  packetQueue.length = 0;
}

// Flush periodically
setInterval(flushQueue, 5000);
```

**Compression**: Compress data before transmission.

```typescript
import * as zlib from 'zlib';

async function sendCompressed(peer: I2PInterfacePeer, data: Buffer) {
  const compressed = zlib.gzipSync(data);
  
  if (compressed.length < data.length) {
    // Add compression flag
    const packet = Buffer.concat([Buffer.from([0x01]), compressed]);
    await peer.processOutgoing(packet);
  } else {
    // Not compressible, send raw
    const packet = Buffer.concat([Buffer.from([0x00]), data]);
    await peer.processOutgoing(packet);
  }
}
```

### Latency Optimization

**Accept Higher Latency**: I2P inherently high-latency (2-10+ seconds).

**Predictive Connections**: Establish connections before needed.

```typescript
// Pre-establish connections to frequently used peers
async function warmupConnections(destinations: string[]) {
  for (const dest of destinations) {
    const peer = new I2PInterfacePeer(i2pInterface, `warmup-${dest}`, dest);
    // Connection will be available when needed
  }
}
```

**Asynchronous Operations**: Don't block on I2P operations.

```typescript
// Non-blocking send
async function sendAsync(peer: I2PInterfacePeer, data: Buffer) {
  peer.processOutgoing(data).catch(error => {
    console.error('Send failed:', error);
    // Queue for retry
  });
  
  // Don't await, return immediately
}
```

### Resource Management

**Limit Peer Count**: Each peer consumes memory and file descriptors.

```typescript
const MAX_PEERS = 20;

function shouldAcceptPeer(): boolean {
  return i2pInterface.clientCount() < MAX_PEERS;
}
```

**Monitor Memory Usage**:

```typescript
setInterval(() => {
  const usage = process.memoryUsage();
  console.log(`Memory: ${(usage.heapUsed / 1024 / 1024).toFixed(2)} MB`);
  
  if (usage.heapUsed > 500 * 1024 * 1024) {  // 500 MB threshold
    console.warn('High memory usage, consider reducing peer count');
  }
}, 60000);
```

**Cleanup Idle Peers**:

```typescript
setInterval(() => {
  const now = Date.now() / 1000;
  const IDLE_TIMEOUT = 3600;  // 1 hour
  
  for (const [name, peer] of i2pInterface.spawnedInterfaces) {
    const idle = now - peer.lastRead;
    
    if (idle > IDLE_TIMEOUT && !peer.initiator) {
      console.log(`Closing idle peer ${name}`);
      peer.detach();
    }
  }
}, 300000);  // Check every 5 minutes
```

---

## Error Handling

### SAM Connection Errors

**Error**: Cannot connect to SAM bridge

```typescript
try {
  await i2pController.start();
} catch (error) {
  if (error.message.includes('ECONNREFUSED')) {
    console.error('I2P router not running or SAM bridge disabled');
    console.log('Solutions:');
    console.log('1. Start I2P router: systemctl start i2p');
    console.log('2. Enable SAM bridge in I2P router config');
    console.log('3. Check SAM bridge port (default 7656)');
  } else if (error.message.includes('ETIMEDOUT')) {
    console.error('Connection to SAM bridge timed out');
    console.log('Check firewall rules and network connectivity');
  } else {
    console.error('SAM connection error:', error);
  }
}
```

### SAM Protocol Errors

**Error**: SAM command failed

```typescript
// SAM returns RESULT=I2P_ERROR
if (response.includes('RESULT=I2P_ERROR')) {
  console.error('I2P error occurred');
  
  if (response.includes('KEY_NOT_FOUND')) {
    console.log('Destination not found in NetDB');
    console.log('Wait for NetDB propagation or verify destination');
  } else if (response.includes('INVALID_KEY')) {
    console.log('Invalid destination format');
    console.log('Check that destination is valid base64');
  } else if (response.includes('TIMEOUT')) {
    console.log('I2P router timeout');
    console.log('Network congestion or router overload');
  }
}
```

### Tunnel Creation Errors

**Error**: Client tunnel fails to establish

```typescript
const success = await i2pController.clientTunnel(peer, destination);

if (!success) {
  console.error('Client tunnel creation failed');
  console.log('Possible causes:');
  console.log('1. Destination not reachable');
  console.log('2. NetDB lookup failed');
  console.log('3. Network congestion');
  console.log('4. Insufficient I2P router resources');
  
  // Retry with backoff
  let retries = 0;
  while (!success && retries < 5) {
    await new Promise(resolve => setTimeout(resolve, 30000));  // Wait 30s
    retries++;
    console.log(`Retry attempt ${retries}/5...`);
    success = await i2pController.clientTunnel(peer, destination);
  }
}
```

**Error**: Server tunnel fails to establish

```typescript
const success = await i2pController.serverTunnel(i2pInterface);

if (!success) {
  console.error('Server tunnel creation failed');
  console.log('Check:');
  console.log('1. I2P router has sufficient bandwidth');
  console.log('2. Persistent destination key is valid');
  console.log('3. No port conflicts on local server');
  console.log('4. I2P router not overloaded');
}
```

### Tunnel Health Errors

**Error**: Tunnel becomes stale

```typescript
// Monitor tunnel state
setInterval(() => {
  for (const [name, peer] of i2pInterface.spawnedInterfaces) {
    if (peer.i2pTunnelState === I2PInterfacePeer.TUNNEL_STATE_STALE) {
      console.warn(`Tunnel stale for ${name}`);
      console.log(`Last read: ${peer.lastRead}, last write: ${peer.lastWrite}`);
      
      // Force reconnection
      if (peer.initiator) {
        console.log('Forcing reconnection...');
        peer.connection?.close();  // Trigger reconnection
      }
    }
  }
}, 30000);
```

**Error**: Read timeout

```typescript
// I2PInterfacePeer automatically handles read timeout
// After I2P_READ_TIMEOUT (104s), connection closed and reconnection initiated

// Monitor for excessive timeouts
let timeoutCount = 0;

peer.connection?.on('close', () => {
  timeoutCount++;
  
  if (timeoutCount > 10) {
    console.error(`Excessive timeouts for ${peer.name}`);
    console.log('Possible causes:');
    console.log('1. Remote peer unreachable');
    console.log('2. Network instability');
    console.log('3. I2P tunnel quality issues');
    
    // Consider removing peer
    if (!peer.initiator) {
      peer.teardown();
    }
  }
});
```

### Reconnection Errors

**Error**: Max reconnection attempts reached

```typescript
// I2PInterfacePeer attempts reconnection automatically
// After MAX_RECONNECT_ATTEMPTS (100), gives up

if (!peer.online && peer.reconnecting) {
  console.warn(`${peer.name} attempting reconnection...`);
}

// Custom reconnection logic
peer.connection?.on('close', async () => {
  if (peer.initiator) {
    let attempts = 0;
    const maxAttempts = 200;  // Override default
    
    while (!peer.online && attempts < maxAttempts) {
      attempts++;
      console.log(`Custom reconnection attempt ${attempts}/${maxAttempts}`);
      
      try {
        await peer.connect();
        console.log('Reconnection successful');
        break;
      } catch (error) {
        console.error(`Attempt ${attempts} failed:`, error);
        await new Promise(resolve => setTimeout(resolve, 30000));  // 30s backoff
      }
    }
    
    if (!peer.online) {
      console.error(`Failed to reconnect after ${maxAttempts} attempts`);
      // Notify application, consider fallback
    }
  }
});
```

### Destination Key Errors

**Error**: Cannot load or generate destination key

```typescript
try {
  await i2pController.serverTunnel(i2pInterface);
} catch (error) {
  if (error.message.includes('destination key')) {
    console.error('Destination key error:', error);
    
    // Check permissions
    const keyPath = i2pController.storagePath;
    console.log(`Check permissions on: ${keyPath}`);
    
    // Attempt manual key generation
    try {
      const fs = require('fs');
      fs.chmodSync(keyPath, 0o700);
      console.log('Fixed permissions, retry');
    } catch (permError) {
      console.error('Cannot fix permissions:', permError);
    }
  }
}
```

### Resource Exhaustion Errors

**Error**: Too many open file descriptors

```typescript
// Monitor file descriptor usage
const checkFDs = () => {
  const activeSockets = i2pInterface.clientCount();
  console.log(`Active sockets: ${activeSockets}`);
  
  if (activeSockets > 100) {
    console.warn('High socket count, consider reducing peers');
    
    // Close oldest idle connections
    const peers = Array.from(i2pInterface.spawnedInterfaces.values());
    peers.sort((a, b) => a.lastRead - b.lastRead);
    
    for (let i = 0; i < 10 && i < peers.length; i++) {
      if (!peers[i].initiator) {
        console.log(`Closing idle peer: ${peers[i].name}`);
        peers[i].detach();
      }
    }
  }
};

setInterval(checkFDs, 60000);
```

---

## Integration Guide

### Integrating with Reticulum Transport

**Step 1**: Create and initialize I2P interface

```typescript
import { I2PInterface } from './interfaces/I2PInterface';
import { Transport } from './Transport';

const config = {
  name: 'my_i2p',
  enabled: true,
  type: 'I2PInterface',
  connectable: true,
  storagepath: './rns_storage'
};

const i2pInterface = new I2PInterface(config);
await i2pInterface.performInitialization();
```

**Step 2**: Register with Transport

```typescript
const transport = Transport.getInstance();
transport.interfaces.push(i2pInterface);
transport.owner = /* your Reticulum instance */;
```

**Step 3**: Configure Transport routing

```typescript
// Transport automatically routes via appropriate interfaces
// I2P used for unknown destinations and privacy-sensitive routes
```

### Multi-Interface Setup

**Combine I2P with local interfaces**:

```typescript
// Local LAN interface for low-latency
const udpInterface = new UDPInterface({
  name: 'local_lan',
  enabled: true,
  type: 'UDPInterface',
  device: 'eth0'
});

// I2P for internet connectivity
const i2pInterface = new I2PInterface({
  name: 'internet_i2p',
  enabled: true,
  type: 'I2PInterface',
  connectable: true,
  peers: ['known_internet_peer']
});

await udpInterface.performInitialization();
await i2pInterface.performInitialization();

transport.interfaces.push(udpInterface);
transport.interfaces.push(i2pInterface);

// Transport automatically routes:
// - Local destinations → UDPInterface
// - Internet destinations → I2PInterface
```

### Application Layer Integration

**Create destination served via I2P**:

```typescript
import { Destination, Identity } from './';

const identity = new Identity();
const destination = new Destination(
  identity,
  Destination.IN,
  Destination.SINGLE,
  'my_app',
  'service'
);

destination.setCallback((data, packetObj) => {
  console.log('Received via:', packetObj.receivingInterface?.name);
  // Process data
});

await destination.announce();
console.log(`Destination ${destination.hexHash} announced via I2P`);
```

**Send to I2P destination**:

```typescript
// Transport handles routing automatically
const packet = destination.createPacket(data);
transport.transmit(packet);
// Routed via I2P if destination learned through I2P peer
```

### Configuration Management

**Centralized configuration**:

```typescript
interface AppConfig {
  i2p: {
    enabled: boolean;
    connectable: boolean;
    peers: string[];
    samPort: number;
  };
}

const config: AppConfig = {
  i2p: {
    enabled: true,
    connectable: true,
    peers: loadPeersFromFile('./i2p_peers.txt'),
    samPort: 7656
  }
};

const i2pInterface = new I2PInterface({
  name: 'i2p_main',
  enabled: config.i2p.enabled,
  type: 'I2PInterface',
  connectable: config.i2p.connectable,
  peers: config.i2p.peers,
  storagepath: './rns_storage'
});
```

### Logging Integration

**Integrate with application logging**:

```typescript
import { rnsLog, LogLevel } from './RNS';

// Configure logging level
setLogLevel(LogLevel.VERBOSE);

// Custom log handler
function customLogHandler(message: string, level: LogLevel) {
  const timestamp = new Date().toISOString();
  const levelStr = LogLevel[level];
  
  // Write to file, syslog, etc.
  fs.appendFileSync('./reticulum.log', `[${timestamp}] [${levelStr}] ${message}\n`);
}

// I2P operations will log through rnsLog
```

### Monitoring Integration

**Prometheus metrics**:

```typescript
import { register, Counter, Gauge } from 'prom-client';

const i2pPeerCount = new Gauge({
  name: 'reticulum_i2p_peer_count',
  help: 'Number of active I2P peers'
});

const i2pBytesReceived = new Counter({
  name: 'reticulum_i2p_bytes_received_total',
  help: 'Total bytes received via I2P'
});

const i2pBytesSent = new Counter({
  name: 'reticulum_i2p_bytes_sent_total',
  help: 'Total bytes sent via I2P'
});

setInterval(() => {
  i2pPeerCount.set(i2pInterface.clientCount());
  
  for (const [_, peer] of i2pInterface.spawnedInterfaces) {
    i2pBytesReceived.inc(peer.rxb);
    i2pBytesSent.inc(peer.txb);
  }
}, 10000);
```

---

## Best Practices

### Security Best Practices

**Use Persistent Destinations for Servers**:
- Stable addresses improve reachability
- Backup destination keys securely
- Use separate destinations for different services

**Protect Storage Directory**:
```bash
chmod 700 ~/.reticulum/i2p/
chmod 600 ~/.reticulum/i2p/*.i2p
```

**Separate I2P Router**:
- Run I2P router in isolated environment (VM, container)
- Reduces attack surface
- Easier to update and monitor

**Disable Logging in Production**:
```typescript
// Minimize logging for privacy
setLogLevel(LogLevel.ERROR);
```

**Use Interface Authentication**:
```typescript
const config = {
  ifac_netname: 'private_network',
  ifac_netkey: process.env.STRONG_PASSPHRASE,
  ifac_size: 32
};
```

### Operational Best Practices

**Monitor Tunnel Health**:
```typescript
setInterval(() => {
  for (const [name, peer] of i2pInterface.spawnedInterfaces) {
    if (peer.i2pTunnelState === I2PInterfacePeer.TUNNEL_STATE_STALE) {
      console.warn(`Stale tunnel: ${name}`);
      // Alert operations
    }
  }
}, 60000);
```

**Implement Graceful Shutdown**:
```typescript
process.on('SIGTERM', async () => {
  console.log('Graceful shutdown...');
  await i2pInterface.detach();
  process.exit(0);
});
```

**Regular Health Checks**:
```typescript
async function healthCheck(): Promise<boolean> {
  if (!i2pInterface.i2pController.ready) {
    return false;
  }
  
  const peerCount = i2pInterface.clientCount();
  if (peerCount === 0 && configuredPeers.length > 0) {
    return false;
  }
  
  return true;
}

setInterval(async () => {
  const healthy = await healthCheck();
  if (!healthy) {
    // Alert, restart, or take corrective action
  }
}, 300000);  // Every 5 minutes
```

### Performance Best Practices

**Use Connection Pooling**:
- Maintain persistent connections
- Minimize tunnel creation overhead
- Reuse existing tunnels

**Batch Small Messages**:
- Reduce per-message overhead
- Better tunnel utilization
- Lower latency for batches

**Tune Keepalive Timing**:
```typescript
// Balance between responsiveness and overhead
// Default values are reasonable for most cases
// Adjust only if needed
```

**Monitor Resource Usage**:
```typescript
setInterval(() => {
  const usage = process.memoryUsage();
  const peerCount = i2pInterface.clientCount();
  
  console.log(`Memory: ${(usage.heapUsed / 1024 / 1024).toFixed(2)} MB`);
  console.log(`Peers: ${peerCount}`);
  
  if (usage.heapUsed > 1024 * 1024 * 1024) {  // 1 GB
    console.warn('High memory usage');
  }
}, 60000);
```

### Development Best Practices

**Use TypeScript Strict Mode**:
```typescript
// tsconfig.json
{
  "compilerOptions": {
    "strict": true,
    "noImplicitAny": true,
    "strictNullChecks": true
  }
}
```

**Write Unit Tests**:
```typescript
import { I2PController } from './I2PInterface';

describe('I2PController', () => {
  let controller: I2PController;
  
  beforeEach(() => {
    controller = new I2PController('./test_storage');
  });
  
  afterEach(async () => {
    await controller.stop();
  });
  
  it('should connect to SAM bridge', async () => {
    await controller.start();
    expect(controller.ready).toBe(true);
  });
  
  // More tests...
});
```

**Mock for Testing**:
```typescript
class MockI2PController extends I2PController {
  async start() {
    this.ready = true;
    this.running = true;
    return Promise.resolve();
  }
  
  async clientTunnel() {
    return Promise.resolve(true);
  }
}
```

**Document Configuration**:
```typescript
/**
 * I2P Interface Configuration
 * 
 * @property {string} name - Interface name (required)
 * @property {boolean} connectable - Accept incoming connections (default: false)
 * @property {string[]} peers - Array of I2P destinations for outbound connections
 * @property {string} ifac_netname - Network name for authentication (optional)
 * @property {string} ifac_netkey - Network key for authentication (optional)
 * @property {number} ifac_size - Auth credential size (default: 16)
 */
```

---

## Troubleshooting

### I2P Router Issues

**Problem**: Cannot connect to SAM bridge

**Symptoms**:
- Error: `ECONNREFUSED`
- `Failed to connect to I2P SAM`

**Solutions**:
1. Check I2P router running: `systemctl status i2p` or `ps aux | grep i2p`
2. Verify SAM bridge enabled:
   - Open I2P router console: http://127.0.0.1:7657
   - Navigate to: Configuration → Clients
   - Check "SAM application bridge" is enabled
3. Verify SAM port: Default 7656, check router config
4. Check firewall: `sudo ufw allow 7656`

**Problem**: I2P router overloaded

**Symptoms**:
- Slow tunnel creation
- Frequent tunnel failures
- High CPU usage

**Solutions**:
1. Increase I2P router memory: Edit I2P config, increase Java heap
2. Reduce tunnel count: Lower `inbound.quantity` and `outbound.quantity`
3. Upgrade router: Ensure latest I2P version
4. Check bandwidth: Ensure sufficient upload/download bandwidth

### Tunnel Creation Issues

**Problem**: Client tunnel fails to establish

**Symptoms**:
- `Client tunnel creation failed`
- Timeout after 60 seconds

**Solutions**:
1. Check destination reachable:
   - Verify destination in NetDB
   - Try from I2P router console: Tunnels → Test destination
2. Wait for NetDB: New destinations take 5-30 seconds to propagate
3. Check network: Ensure internet connectivity
4. Increase timeout: I2P tunnels can take 30-60 seconds

**Problem**: Server tunnel never becomes online

**Symptoms**:
- `online` flag stays false
- No incoming connections

**Solutions**:
1. Check persistent destination key: Verify file exists and is valid
2. Check local server: Ensure TCP server started on bindPort
3. Check I2P router: Verify server tunnel created in router console
4. Check logs: Review I2P router logs for errors

### Connection Issues

**Problem**: Peers fail to connect

**Symptoms**:
- `awaitingI2pTunnel` stays true
- Max reconnect attempts reached

**Solutions**:
1. Verify I2P destination: Check format (base64, 516+ chars or .b32.i2p)
2. Check peer reachability: Ping from I2P router console
3. Wait longer: First connections can take 60+ seconds
4. Check resources: Ensure sufficient memory and file descriptors

**Problem**: Tunnel becomes stale

**Symptoms**:
- `i2pTunnelState = TUNNEL_STATE_STALE`
- No recent reads (20+ seconds)

**Solutions**:
1. Check remote peer: Verify still online
2. Check network: Test internet connectivity
3. Force reconnection: Close and reopen connection
4. Check I2P router: Verify tunnels active

### Performance Issues

**Problem**: High latency

**Symptoms**:
- Packets take 10+ seconds
- Timeouts

**Solutions**:
1. Accept I2P latency: 2-10 seconds is normal (6+ tunnel hops)
2. Reduce hop count: Configure I2P router (reduces anonymity)
3. Use faster I2P routers: Prefer high-bandwidth peers
4. Check I2P network: Use I2P speed test

**Problem**: Low throughput

**Symptoms**:
- Bandwidth < 100 kbps
- Slow data transfer

**Solutions**:
1. Use multiple tunnels: Configure multiple peer connections
2. Check I2P router bandwidth: Ensure sufficient allocation
3. Optimize I2P router: Increase tunnel quantity
4. Batch packets: Reduce per-packet overhead
5. Check network: Test internet speed

### Resource Issues

**Problem**: High memory usage

**Symptoms**:
- Memory > 500 MB
- Out of memory errors

**Solutions**:
1. Limit peer count: Reduce number of spawned interfaces
2. Close idle connections: Implement timeout for inactive peers
3. Check for leaks: Monitor memory growth over time
4. Restart periodically: Implement periodic restarts if needed

**Problem**: Too many open files

**Symptoms**:
- Error: `EMFILE`
- Cannot create new sockets

**Solutions**:
1. Increase limit: `ulimit -n 4096`
2. Close idle connections: Cleanup inactive peers
3. Reduce peer count: Lower maximum concurrent connections
4. Check for leaks: Ensure proper socket cleanup

### SAM Protocol Issues

**Problem**: SAM version mismatch

**Symptoms**:
- `SAM HELLO failed`
- Version not supported

**Solutions**:
1. Update I2P router: Ensure version supports SAM 3.0+
2. Check version range: I2PInterface supports 3.0-3.3
3. Update I2PInterface: Check for newer version

**Problem**: SAM session errors

**Symptoms**:
- `SESSION CREATE failed`
- `RESULT=I2P_ERROR`

**Solutions**:
1. Check destination format: Verify valid base64
2. Restart I2P router: Fresh router state
3. Check router logs: Review for specific errors
4. Wait and retry: Transient errors may resolve

### Debugging Techniques

**Enable Verbose Logging**:
```typescript
import { setLogLevel, LogLevel } from './RNS';
setLogLevel(LogLevel.VERBOSE);
```

**Monitor SAM Protocol**:
```bash
# Capture SAM traffic
tcpdump -i lo -A 'port 7656'
```

**Check I2P Router Console**:
- Open: http://127.0.0.1:7657
- Check: Tunnels, NetDB, Logs
- Test: Tunnel creation, destination lookup

**Use SAM Debug Tool**:
```bash
# Connect to SAM manually
nc 127.0.0.1 7656
HELLO VERSION MIN=3.0 MAX=3.3
# Check response
```

**Monitor Interface State**:
```typescript
setInterval(() => {
  console.log('=== I2P Interface State ===');
  console.log(`Controller ready: ${i2pInterface.i2pController.ready}`);
  console.log(`Peer count: ${i2pInterface.clientCount()}`);
  
  for (const [name, peer] of i2pInterface.spawnedInterfaces) {
    console.log(`\n${name}:`);
    console.log(`  Online: ${peer.online}`);
    console.log(`  Tunnel: ${peer.i2pTunnelState}`);
    console.log(`  Awaiting tunnel: ${peer.awaitingI2pTunnel}`);
    console.log(`  Reconnecting: ${peer.reconnecting}`);
  }
}, 10000);
```

---

## See Also

### Related Documentation

- [I2P Interface Summary](Interface_I2P_Summary.md) - Overview and concepts
- [Interface Base Reference](Interface_Base_Reference.md) - Base interface class API
- [TCP Interface Reference](Interface_TCP_Reference.md) - TCP networking interface
- [Interface Summary](Interfaces_Summary.md) - Overview of all interfaces
- [Transport Reference](Transport_Reference.md) - Packet routing and delivery
- [Destination Reference](Destination_Reference.md) - Reticulum destinations
- [Identity Reference](Identity_Reference.md) - Cryptographic identities

### External Resources

- [I2P Project](https://geti2p.net/) - Official I2P website
- [I2P Documentation](https://geti2p.net/en/docs) - Comprehensive I2P documentation
- [SAM Protocol v3](https://geti2p.net/en/docs/api/samv3) - SAM protocol specification
- [I2P Technical Introduction](https://geti2p.net/en/docs/how/tech-intro) - How I2P works
- [I2P Router Documentation](https://geti2p.net/en/docs/applications/supported) - Router setup and configuration

### Community Resources

- [Reticulum Network](https://reticulum.network/) - Reticulum project homepage
- [Reticulum GitHub](https://github.com/markqvist/Reticulum) - Source repository
- [I2P Forum](https://i2pforum.net/) - I2P community discussion
- [I2P Reddit](https://reddit.com/r/i2p) - I2P community on Reddit
