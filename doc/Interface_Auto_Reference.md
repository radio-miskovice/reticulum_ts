# Auto Interface - API Reference

## Table of Contents
1. [Quick Start](#quick-start)
2. [Overview](#overview)
3. [Core Classes](#core-classes)
4. [AutoInterface API](#autointerface-api)
5. [AutoInterfacePeer API](#autointerfacepeer-api)
6. [Discovery Protocol](#discovery-protocol)
7. [Peer Management](#peer-management)
8. [Constants and Configuration](#constants-and-configuration)
9. [Usage Examples](#usage-examples)
10. [Performance Optimization](#performance-optimization)
11. [Error Handling](#error-handling)
12. [Integration Guide](#integration-guide)
13. [Best Practices](#best-practices)
14. [Troubleshooting](#troubleshooting)
15. [See Also](#see-also)

---

## Quick Start

```typescript
import { AutoInterface } from './interfaces/AutoInterface';
import { validateConfig, AutoInterfaceSchema } from './ConfigSchema';

// Basic auto interface setup
const config = {
  type: "AutoInterface",
  name: "AutoInterface",
  enabled: true
};

// Validate configuration
const validatedConfig = validateConfig(config, AutoInterfaceSchema);

// Create and initialize interface
const autoIface = new AutoInterface(validatedConfig);
await autoIface.initialize();

// Interface is now discovering peers automatically
console.log(`Auto interface started with ${autoIface.peers.size} initial peers`);

// Check peer status
for (const [addr, peer] of autoIface.peers) {
  console.log(`Peer: ${addr} on ${peer.ifname}, last heard: ${peer.lastHeard}`);
}

// Monitor for new peers
setInterval(() => {
  console.log(`Active peers: ${autoIface.peers.size}`);
}, 5000);
```

---

## Overview

### Purpose

The Auto Interface provides zero-configuration mesh networking for Reticulum by automatically discovering and connecting to peers on local area networks. It eliminates the need for manual peer configuration while creating dynamic, self-organizing mesh topologies that adapt to network changes.

Key capabilities:
- **Automatic Discovery**: IPv6 multicast-based peer discovery without configuration
- **Multi-Interface Support**: Simultaneous operation on multiple network interfaces
- **Dynamic Topology**: Automatic adaptation to joining/leaving peers and network changes
- **Intelligent Deduplication**: Hash-based packet deduplication across multiple paths
- **Carrier Detection**: Multicast echo monitoring for interface health
- **Bidirectional Discovery**: Multicast and unicast beacons for robust connectivity
- **Group Isolation**: Multiple independent networks using different group identifiers
- **Peer Lifecycle Management**: Automatic timeout detection and cleanup

### Design Philosophy

**Zero Configuration**: The Auto Interface is designed to work out-of-the-box with minimal configuration. Default values are chosen for typical LAN deployments, and the interface automatically discovers and adapts to the local network environment.

**Self-Organization**: Peers discover each other through multicast beacons and automatically form a mesh network. No central coordinator or manual peering configuration is required.

**Robustness**: The interface handles network failures gracefully through timeout-based peer removal, carrier detection via multicast echoes, and automatic socket reconstruction on address changes.

**Efficiency**: Discovery protocol uses minimal bandwidth (bytes per second), deduplication prevents redundant packet processing, and peer management operates on background timers to avoid blocking.

### Architecture

```
Application / Transport Layer
    ↓
┌────────────────────────────────────────┐
│        AutoInterface                   │
│                                        │
│  Discovery Service    Peer Management  │
│  • Multicast TX      • Health checks   │
│  • Unicast RX        • Timeouts        │
│  • Echo detection    • Lifecycle       │
│                                        │
│  Data Servers (per interface)          │
│  • UDP port 42671                      │
│  • Route to peers                      │
└────────────────────────────────────────┘
    ↓
┌────────────────────────────────────────┐
│     AutoInterfacePeer Instances        │
│  (one per discovered peer)             │
│                                        │
│  • Transmission                        │
│  • Reception                           │
│  • Deduplication                       │
└────────────────────────────────────────┘
    ↓
Network Layer (IPv6 UDP)
```

---

## Core Classes

### AutoInterface

The coordinator class that manages discovery, peer lifecycle, and interface monitoring.

**Purpose**: Coordinate automatic peer discovery and mesh network formation across all suitable network interfaces.

**Key Features**:
- Automatic interface enumeration and IPv6 link-local address discovery
- Multicast beacon transmission for peer discovery
- Unicast and multicast listener sockets for discovery responses
- Data server sockets for receiving peer data
- Peer lifecycle management with timeout detection
- Multicast echo monitoring for carrier detection
- Interface address change detection and socket reconstruction
- Spawning and management of AutoInterfacePeer instances

### AutoInterfacePeer

Individual peer interface for communication with a specific discovered peer.

**Purpose**: Manage data transmission and reception for a single peer connection.

**Key Features**:
- UDP-based data transmission to peer
- Data reception with multi-interface deduplication
- Peer activity tracking and timestamp refresh
- Statistics tracking (bytes sent/received)
- Graceful teardown on timeout or error
- Integration with Reticulum Transport layer

---

## AutoInterface API

### Constructor

#### `constructor(config: ValidatedConfig, panicOnInterfaceError?: boolean)`

Create a new AutoInterface instance with the specified configuration.

**Parameters**:
- `config: ValidatedConfig` - Validated configuration object from ConfigSchema
  - `name: string` - Interface name (for identification)
  - `enabled?: boolean` - Whether interface is enabled (default: true)
  - `devices?: string[]` - Whitelist of interface names to use
  - `ignored_devices?: string[]` - Blacklist of interface names to ignore
  - `group_id?: string` - Group identifier (default: "reticulum")
  - `discovery_port?: number` - Multicast discovery port (default: 29716)
  - `data_port?: number` - Data communication port (default: 42671)
  - `discovery_scope?: string` - Multicast scope: "link", "admin", "site", "organisation", "global"
  - `multicast_address_type?: string` - "temporary" or "permanent"
  - `configured_bitrate?: number` - Override bitrate estimate

- `panicOnInterfaceError?: boolean` - Whether to panic on unrecoverable errors (default: false)

**Returns**: AutoInterface instance

**Behavior**:
1. Enumerates all network interfaces using `os.networkInterfaces()`
2. Filters interfaces based on platform-specific rules and configuration
3. Finds IPv6 link-local addresses (fe80::/10) on each suitable interface
4. Computes multicast discovery address from group_id hash
5. Creates discovery sockets (multicast and unicast) for each interface
6. Initializes peer tracking data structures
7. Does NOT start discovery or data servers (call `initialize()` for that)

**Example**:
```typescript
const config = {
  type: "AutoInterface",
  name: "LAN Auto Discovery",
  devices: ["eth0", "wlan0"],
  group_id: "myproject",
  discovery_port: 29716,
  data_port: 42671
};

const validatedConfig = validateConfig(config, AutoInterfaceSchema);
const autoIface = new AutoInterface(validatedConfig);
```

**Throws**:
- Configuration validation errors (thrown by validateConfig)
- Network enumeration errors (logged and continue)

### Initialization

#### `async performInitialization(): Promise<void>`

Perform asynchronous initialization: create data sockets, wait for initial discovery, and start background jobs.

**Parameters**: None

**Returns**: `Promise<void>` - Resolves when initialization is complete

**Behavior**:
1. Creates data server sockets (UDP port 42671) for each adopted interface
2. Sets up message handlers for incoming data
3. Waits for initial peer discovery period (1.2 × announce interval)
4. Sets `online = true`
5. Starts background peer management jobs
6. Logs startup message with interface count

**Example**:
```typescript
const autoIface = new AutoInterface(validatedConfig);
await autoIface.initialize();
console.log(`Auto interface online with ${autoIface.adoptedInterfaces.size} interfaces`);
```

**Note**: This is an async method. Always await its completion before using the interface.

### Peer Discovery Methods

#### `addPeer(addr: string, ifname: string): void`

Add a newly discovered peer or update multicast echo tracking.

**Parameters**:
- `addr: string` - IPv6 address of the peer (link-local)
- `ifname: string` - Interface name where peer was discovered

**Returns**: void

**Behavior**:
- If `addr` is one of our own link-local addresses:
  - Updates multicast echo timestamp for the interface
  - Sets initial echo timestamp if first echo received
  - Used for carrier detection
- If `addr` is a remote peer:
  - Creates peer record with {ifname, lastHeard, lastOutbound}
  - Spawns AutoInterfacePeer instance
  - Configures peer with parent parameters (bitrate, MTU, auth)
  - Adds peer to Transport layer interfaces
  - Registers in spawnedInterfaces map
  - Logs peer addition
- If peer already exists:
  - Calls `refreshPeer(addr)` to update timestamp

**Example**:
```typescript
// Called internally by discovery handler
// Application code typically doesn't call this directly
autoIface.addPeer("fe80::1234:5678:90ab:cdef", "eth0");
```

#### `refreshPeer(addr: string): void`

Update the last heard timestamp for an existing peer.

**Parameters**:
- `addr: string` - IPv6 address of the peer

**Returns**: void

**Behavior**:
- Finds peer in peers map
- Updates lastHeard to current timestamp
- If peer doesn't exist, silently returns
- Logs errors if refresh fails

**Example**:
```typescript
// Called internally when peer activity is detected
autoIface.refreshPeer("fe80::1234:5678:90ab:cdef");
```

### Data Flow Methods

#### `processIncoming(data: Buffer, addr?: string): void`

Route incoming data from data servers to the appropriate peer interface.

**Parameters**:
- `data: Buffer` - Received data packet
- `addr?: string` - Source IPv6 address (optional)

**Returns**: void

**Behavior**:
1. Checks if interface is online
2. Checks if addr exists in spawnedInterfaces map
3. Routes data to AutoInterfacePeer.processIncoming()
4. If no matching peer, silently drops packet

**Example**:
```typescript
// Called internally by data server socket handlers
// Application code typically doesn't call this directly
dataSocket.on('message', (data, rinfo) => {
  autoIface.processIncoming(data, rinfo.address);
});
```

#### `processOutgoing(data: Buffer): void`

Handle outgoing data (override point for subclasses).

**Parameters**:
- `data: Buffer` - Data to transmit

**Returns**: void

**Behavior**:
- Default implementation is empty
- Override in subclasses if custom outbound handling needed
- Typically, data flows through AutoInterfacePeer.processOutgoing()

**Example**:
```typescript
// Usually not called directly - Transport layer routes via peers
autoIface.processOutgoing(packetBuffer);
```

### Lifecycle Methods

#### `async detach(): Promise<void>`

Gracefully detach the interface, close all sockets, and clean up resources.

**Parameters**: None

**Returns**: `Promise<void>`

**Behavior**:
1. Sets `online = false`
2. Closes all data server sockets (one per interface)
3. Closes shared outbound UDP socket
4. Detaches all spawned AutoInterfacePeer instances
5. Calls teardown() on each peer
6. Clears spawnedInterfaces map
7. Logs detachment

**Example**:
```typescript
// Shutdown auto interface gracefully
await autoIface.detach();
console.log("Auto interface detached");
```

**Note**: After detach(), the interface cannot be restarted. Create a new instance instead.

### Properties

#### Core Properties

- `name: string` - Interface name for identification
- `online: boolean` - Current operational status
- `peers: Map<string, PeerInfo>` - Map of discovered peers
  - Key: IPv6 address string
  - Value: `{ ifname: string, lastHeard: number, lastOutbound: number }`
- `linkLocalAddresses: string[]` - All local link-local IPv6 addresses
- `adoptedInterfaces: Map<string, string>` - Interface name → link-local address
- `interfaceServers: Map<string, dgram.Socket>` - Interface name → data socket
- `spawnedInterfaces: Map<string, AutoInterfacePeer>` - Peer address → peer interface

#### Discovery Configuration

- `groupId: Buffer` - Group identifier (default: "reticulum" as Buffer)
- `groupHash: Buffer` - SHA-256 hash of groupId
- `discoveryPort: number` - Multicast discovery port (default: 29716)
- `unicastDiscoveryPort: number` - Unicast discovery port (discoveryPort + 1)
- `dataPort: number` - Data communication port (default: 42671)
- `mcastDiscoveryAddress: string` - Computed IPv6 multicast address
- `discoveryScope: string` - Multicast scope ("2" = link-local by default)
- `multicastAddressType: string` - "0" = permanent, "1" = temporary

#### Timing Parameters

- `announceInterval: number` - Discovery beacon interval (1.6 seconds)
- `peerJobInterval: number` - Peer management job interval (4.0 seconds)
- `peeringTimeout: number` - Peer timeout duration (22.0 seconds)
- `multicastEchoTimeout: number` - Echo timeout for carrier detection (6.5 seconds)
- `reversePeeringInterval: number` - Unicast beacon interval (5.2 seconds)

#### Interface Filtering

- `allowedInterfaces: string[]` - Whitelist of interface names (empty = all allowed)
- `ignoredInterfaces: string[]` - Blacklist of interface names

#### Echo Tracking

- `multicastEchoes: Map<string, number>` - Interface name → last echo timestamp
- `initialEchoes: Map<string, number>` - Interface name → first echo timestamp
- `timedOutInterfaces: Map<string, boolean>` - Interface name → timeout status

#### Deduplication

- `mifDeque: Buffer[]` - Deque of packet hashes for deduplication (max 48 entries)
- `mifDequeTimes: Array<[Buffer, number]>` - Hash and timestamp pairs for TTL enforcement

#### Network Properties

- `hwMtu: number` - Hardware MTU (1196 bytes, fixed)
- `bitrate: number` - Estimated bitrate (10 Mbps by default)
- `IN: boolean` - Interface accepts incoming data
- `OUT: boolean` - Interface sends outgoing data
- `receives: boolean` - Interface has receiving capability

### Internal Methods

#### `private listAddresses(ifname: string): os.NetworkInterfaceInfo[]`

Get all addresses for a specific interface.

**Parameters**:
- `ifname: string` - Interface name

**Returns**: Array of NetworkInterfaceInfo objects

#### `private toHex(value: number): string`

Convert number to hexadecimal string (2 character padded).

**Parameters**:
- `value: number` - Value to convert

**Returns**: Hex string

#### `private shouldSkipInterface(ifname: string): boolean`

Determine if interface should be skipped based on platform and configuration.

**Parameters**:
- `ifname: string` - Interface name

**Returns**: true if should skip, false otherwise

#### `private descopeLinklocal(linkLocalAddr: string): string`

Remove scope specifier from link-local IPv6 address.

**Parameters**:
- `linkLocalAddr: string` - Address with scope (e.g., "fe80::1%eth0")

**Returns**: Address without scope

#### `private setupDiscoveryListeners(ifname: string, linkLocalAddr: string): void`

Setup unicast and multicast discovery sockets for an interface.

**Parameters**:
- `ifname: string` - Interface name
- `linkLocalAddr: string` - Link-local address

**Returns**: void

#### `private discoveryHandler(socket: dgram.Socket, ifname: string, announce: boolean): void`

Handle incoming discovery messages and authenticate peers.

**Parameters**:
- `socket: dgram.Socket` - UDP socket
- `ifname: string` - Interface name
- `announce: boolean` - Whether to start announcement loop

**Returns**: void

#### `private async announceHandler(ifname: string): Promise<void>`

Continuously announce presence on an interface.

**Parameters**:
- `ifname: string` - Interface name

**Returns**: Promise that runs indefinitely

#### `private async peerAnnounce(ifname: string): Promise<void>`

Send single peer announcement on interface.

**Parameters**:
- `ifname: string` - Interface name

**Returns**: Promise<void>

#### `private async reverseAnnounce(ifname: string, peerAddr: string): Promise<void>`

Send unicast reverse announcement to specific peer.

**Parameters**:
- `ifname: string` - Interface name
- `peerAddr: string` - Peer IPv6 address

**Returns**: Promise<void>

#### `private async peerJobs(): Promise<void>`

Background task for peer management: timeouts, reverse announces, address changes, echo checks.

**Parameters**: None

**Returns**: Promise that runs indefinitely

#### `private sleep(ms: number): Promise<void>`

Sleep for specified milliseconds.

**Parameters**:
- `ms: number` - Milliseconds to sleep

**Returns**: Promise<void>

---

## AutoInterfacePeer API

### Constructor

#### `constructor(owner: AutoInterface, addr: string, ifname: string)`

Create a new AutoInterfacePeer for communicating with a specific peer.

**Parameters**:
- `owner: AutoInterface` - Parent AutoInterface instance
- `addr: string` - Peer's IPv6 address (link-local)
- `ifname: string` - Interface name where peer was discovered

**Returns**: AutoInterfacePeer instance

**Behavior**:
1. Sets parentInterface to owner
2. Stores addr and ifname
3. Inherits hwMtu from owner
4. Sets FIXED_MTU to true
5. Initializes writeLock for serialized writes

**Example**:
```typescript
// Usually created by AutoInterface.addPeer()
const peer = new AutoInterfacePeer(autoIface, "fe80::1234", "eth0");
```

### Data Flow Methods

#### `processIncoming(data: Buffer, addr?: string): void`

Process incoming data from peer with multi-interface deduplication.

**Parameters**:
- `data: Buffer` - Received data packet
- `addr?: string` - Source address (optional, typically same as this.addr)

**Returns**: void

**Behavior**:
1. Checks if peer and parent interface are online
2. Computes SHA-256 hash of data
3. Checks mifDeque for duplicate hash (within TTL)
4. If duplicate, drops packet silently
5. If new:
   - Refreshes peer timestamp in parent
   - Adds hash to mifDeque (max 48 entries, FIFO)
   - Adds hash+timestamp to mifDequeTimes (max 48 entries)
   - Updates rxb counters (peer and parent)
   - Forwards to Transport.inbound()

**Example**:
```typescript
// Called internally by AutoInterface.processIncoming()
peer.processIncoming(dataBuffer, "fe80::1234");
```

**Deduplication Details**:
- Deque size: 48 entries (MULTI_IF_DEQUE_LEN)
- TTL: 0.75 seconds (MULTI_IF_DEQUE_TTL)
- Hash algorithm: SHA-256 (fullHash)
- Purpose: Prevent duplicate processing when packet arrives on multiple interfaces

#### `processOutgoing(data: Buffer): void`

Send outgoing data to peer via UDP.

**Parameters**:
- `data: Buffer` - Data to transmit

**Returns**: void

**Behavior**:
1. Checks if peer is online
2. Creates shared outbound UDP socket if needed (first use)
3. Formats peer address with zone: `fe80::addr%ifname` (cached in peerAddr)
4. Sends data via UDP to peer:dataPort
5. Updates txb counters (peer and parent)
6. Serializes writes using writeLock promise chain
7. Logs errors and sets online=false on failure

**Example**:
```typescript
// Called by Transport layer when sending to this peer
peer.processOutgoing(packetBuffer);
```

**Write Serialization**:
Each write is chained to the previous write's promise to prevent:
- Concurrent socket access
- Out-of-order transmission
- Race conditions

**Error Handling**:
- Errors are caught and logged
- Peer marked offline on transmission failure
- Error isolated to prevent chain breakage

### Lifecycle Methods

#### `detach(): void`

Mark peer interface as offline (graceful shutdown signal).

**Parameters**: None

**Returns**: void

**Behavior**:
- Sets `online = false`
- Sets `detached = true`
- Does NOT remove from data structures (teardown() does that)

**Example**:
```typescript
peer.detach();
// Peer is now offline but still in parent's maps
```

#### `teardown(): void`

Completely tear down peer interface and remove from system.

**Parameters**: None

**Returns**: void

**Behavior**:
1. Logs teardown message (error if not detached first)
2. Sets online, OUT, IN to false
3. Removes self from parent's spawnedInterfaces map
4. Removes self from Transport.interfaces array
5. Triggers panic if panicOnInterfaceError is set

**Example**:
```typescript
// Full cleanup sequence
peer.detach();
peer.teardown();
// Peer is now completely removed
```

**Note**: teardown() should only be called after detach() for graceful shutdown.

### Properties

#### Core Properties

- `addr: string` - Peer's IPv6 address (link-local)
- `ifname: string` - Interface name where peer was discovered
- `peerAddr?: string` - Cached address with zone (fe80::addr%ifname)
- `parentInterface: AutoInterface` - Reference to parent AutoInterface
- `online: boolean` - Current operational status
- `detached: boolean` - Whether detach() has been called

#### Configuration Properties

- `hwMtu: number` - Hardware MTU (inherited from parent, 1196)
- `FIXED_MTU: boolean` - MTU is fixed (true)
- `ifacSize?: number` - Interface access size (for authentication)
- `ifacNetname?: string` - Network name (for authentication)
- `ifacNetkey?: string` - Network key (for authentication)
- `ifacKey?: Buffer` - Derived interface key
- `ifacIdentity?: Identity` - Interface identity
- `ifacSignature?: Buffer` - Interface signature

#### Rate Limiting Properties

- `announceRateTarget?: number` - Target announce rate
- `announceRateGrace?: number` - Grace period for rate limiting
- `announceRatePenalty?: number` - Penalty for rate violations
- `mode?: number` - Interface mode (access control)

#### Internal Properties

- `writeLock: Promise<void>` - Promise chain for write serialization

### Methods

#### `toString(): string`

Get string representation of peer interface.

**Parameters**: None

**Returns**: String in format "AutoInterfacePeer[ifname/addr]"

**Example**:
```typescript
console.log(peer.toString());
// Output: AutoInterfacePeer[eth0/fe80::1234:5678:90ab:cdef]
```

#### `shouldIngressLimit(): boolean`

Determine if incoming data should be rate limited.

**Parameters**: None

**Returns**: false (ingress control handled by parent)

---

## Discovery Protocol

### Protocol Overview

The Auto Interface discovery protocol operates on two channels:

1. **Multicast Channel** (port 29716): Broadcast discovery beacons to all nodes
2. **Unicast Channel** (port 29717): Peer-specific responses and reverse announcements

All discovery messages are authenticated using a hash-based challenge-response system.

### Multicast Address Derivation

Multicast address is derived from group_id:

```
1. Hash = SHA-256(group_id)
2. Extract bytes 2-14 (12 bytes)
3. Convert to hex groups
4. Build: ff<type><scope>:0:<hex_groups>
```

Example:
```typescript
groupId = "reticulum"
hash = SHA-256("reticulum") = 0x5a7c3f... (32 bytes)
bytes = hash[2:14] = 0x1234567890abcdef1234
address = ff12:0:1234:5678:90ab:cdef:1234:0000
```

**Type**: 
- "0" = permanent
- "1" = temporary (default)

**Scope**:
- "2" = link-local (default)
- "4" = admin-local
- "5" = site-local
- "8" = organization-local
- "e" = global

### Discovery Beacon Format

Discovery beacons are 32-byte authentication tokens:

```
Beacon = SHA-256(group_id || sender_address)
```

Where:
- `group_id`: Configured group identifier (default "reticulum")
- `sender_address`: Sender's link-local IPv6 address as UTF-8 string
- `||`: Concatenation

Example:
```typescript
groupId = Buffer.from("reticulum", "utf-8")
senderAddr = Buffer.from("fe80::1234:5678:90ab:cdef", "utf-8")
beacon = Cryptography.fullHash(Buffer.concat([groupId, senderAddr]))
// beacon is 32 bytes
```

### Discovery Flow

**Phase 1: Multicast Announcement**
```
Node A: Every 1.6 seconds
  1. Create beacon = hash(group_id + own_address)
  2. Send to multicast address (ff12::/16) port 29716
  3. All nodes on segment receive beacon
```

**Phase 2: Authentication**
```
Node B: Receives beacon on port 29716
  1. Extract sender address from packet metadata
  2. Compute expected = hash(group_id + sender_address)
  3. Compare beacon with expected
  4. If match: Proceed to Phase 3
  5. If mismatch: Drop packet
```

**Phase 3: Peer Registration**
```
Node B: Valid beacon received from Node A
  1. Check if sender address is own address (multicast echo)
     - If yes: Update echo timestamp, confirm carrier
     - If no: Proceed to step 2
  2. Check if peer already exists
     - If yes: Refresh lastHeard timestamp
     - If no: Create peer record
  3. Spawn AutoInterfacePeer instance
  4. Add to Transport layer
  5. Send reverse announce (unicast)
```

**Phase 4: Reverse Announce**
```
Node B: Send unicast to Node A
  1. Create beacon = hash(group_id + own_address)
  2. Send to Node A address port 29717 (unicast)
  3. Node A receives and authenticates
  4. Node A creates peer record for Node B
  5. Bidirectional connectivity established
```

**Phase 5: Maintenance**
```
Both nodes: Every 5.2 seconds
  1. Send unicast beacon to each known peer
  2. Refresh bidirectional connectivity
  3. Detect peer timeouts (22 seconds)
  4. Remove timed-out peers
```

### Multicast Echo Detection

Multicast echoes occur when a node receives its own multicast beacon:

```
Node A: Sends multicast beacon
  ↓ (multicast routing)
Node A: Receives own beacon back
  1. Recognize sender address = own address
  2. Update multicastEchoes[ifname] = now
  3. If first echo: Set initialEchoes[ifname] = now
  4. Confirm interface has working carrier
```

**Echo Timeout**:
- If no echo received within 6.5 seconds:
  - Mark interface as timed out
  - Log carrier loss warning
  - Set carrierChanged flag
- When echo resumes:
  - Clear timeout status
  - Log carrier recovery
  - Set carrierChanged flag

### Security Considerations

**Hash-Based Authentication**:
- Provides group isolation, not cryptographic security
- Vulnerable to hash computation by attackers who know group_id
- Group_id should be treated as a shared secret

**Replay Protection**:
- None - discovery beacons can be replayed
- Not critical for discovery, as peer timeout will eventually clean up

**Eavesdropping**:
- All discovery traffic visible on network
- Peer addresses and timing observable
- Use trusted networks or overlay encryption

**Mitigation**:
- Configure ifac_netkey for cryptographic authentication
- Use network segmentation and VLANs
- Apply firewall rules to limit multicast scope
- Monitor peer list for unexpected nodes

---

## Peer Management

### Peer Lifecycle

A peer goes through several states during its lifetime:

```
1. Undiscovered
   - No knowledge of peer exists
   - Awaiting discovery beacon

2. Detected
   - Valid discovery beacon received
   - Authentication successful

3. Registered
   - Peer record created in peers map
   - Metadata: {ifname, lastHeard, lastOutbound}

4. Spawned
   - AutoInterfacePeer instance created
   - Configured with parent parameters
   - Added to Transport layer

5. Active
   - Fully operational
   - Bidirectional data flow
   - Health monitoring active

6. Stale
   - No activity detected
   - lastHeard approaching timeout threshold
   - Reverse announces sent to maintain connectivity

7. Timed Out
   - No activity for peeringTimeout seconds (default 22s)
   - Marked for removal

8. Removed
   - Detached from Transport layer
   - Torn down and cleaned up
   - Removed from all maps
```

### Peer Tracking

Each peer is tracked with the following metadata:

```typescript
interface PeerInfo {
  ifname: string;      // Interface where peer was discovered
  lastHeard: number;   // Timestamp of last activity (seconds since epoch)
  lastOutbound: number; // Timestamp of last outbound beacon (seconds since epoch)
}
```

Stored in: `autoInterface.peers: Map<string, PeerInfo>`

### Health Checks

Peer health is monitored by background jobs running every 4 seconds:

**Timeout Check**:
```typescript
const now = Date.now() / 1000;
for (const [peerAddr, peer] of autoInterface.peers) {
  if (now > peer.lastHeard + autoInterface.peeringTimeout) {
    // Peer timed out - remove
  }
}
```

**Timeout Behavior**:
- Default timeout: 22.0 seconds
- Android timeout: 27.5 seconds (1.25x multiplier)
- Timeout detection frequency: Every 4 seconds (peerJobInterval)
- Maximum detection lag: 4 seconds after actual timeout

### Reverse Announce

Reverse announces maintain bidirectional connectivity:

```typescript
const now = Date.now() / 1000;
for (const [peerAddr, peer] of autoInterface.peers) {
  if (now > peer.lastOutbound + autoInterface.reversePeeringInterval) {
    // Send unicast beacon to peer
    await autoInterface.reverseAnnounce(peer.ifname, peerAddr);
    peer.lastOutbound = now;
  }
}
```

**Parameters**:
- Reverse peering interval: 5.2 seconds (3.25 × announceInterval)
- Beacon format: Same as multicast beacon
- Destination: Unicast to peer address, port 29717

**Purpose**:
- Maintain NAT bindings (if applicable)
- Ensure bidirectional discovery
- Refresh peer's record of our address
- Detect asymmetric link failures

### Interface Address Monitoring

Link-local addresses can change (rare but possible):

```typescript
// Check current addresses
const addresses = os.networkInterfaces()[ifname];
const ipv6Addresses = addresses.filter(a => a.family === 'IPv6');
const linkLocal = ipv6Addresses.find(a => a.address.startsWith('fe80:'));

// Compare with stored address
const currentAddress = autoInterface.adoptedInterfaces.get(ifname);
if (linkLocal && linkLocal.address !== currentAddress) {
  // Address changed - rebuild socket
  // 1. Close old data server socket
  // 2. Create new data server socket on new address
  // 3. Update adoptedInterfaces map
  // 4. Update linkLocalAddresses array
  // 5. Set carrierChanged flag
}
```

**Address Change Detection**:
- Frequency: Every 4 seconds (peerJobInterval)
- Triggers: DHCP reassignment, manual reconfiguration, SLAAC changes
- Action: Complete socket reconstruction

### Carrier Detection

Carrier status is monitored via multicast echoes:

```typescript
const now = Date.now() / 1000;
for (const [ifname, lastEcho] of autoInterface.multicastEchoes) {
  if (now - lastEcho > autoInterface.multicastEchoTimeout) {
    // Carrier lost - mark interface as timed out
    if (!autoInterface.timedOutInterfaces.get(ifname)) {
      // State transition: carrier lost
      autoInterface.carrierChanged = true;
    }
    autoInterface.timedOutInterfaces.set(ifname, true);
  } else {
    // Carrier present
    if (autoInterface.timedOutInterfaces.get(ifname)) {
      // State transition: carrier recovered
      autoInterface.carrierChanged = true;
    }
    autoInterface.timedOutInterfaces.set(ifname, false);
  }
}
```

**Echo Timeout**:
- Threshold: 6.5 seconds
- Detection: Every 4 seconds
- Warning: Log carrier loss message
- Recovery: Log carrier recovery message

**Initial Echo Warning**:
If no echo is ever received:
```typescript
if (!autoInterface.initialEchoes.has(ifname)) {
  // Warning: No multicast echo received
  // Possible causes:
  // - Firewall blocking multicast
  // - Network hardware doesn't support multicast
  // - Interface is not actually connected
}
```

### Peer Removal

Peer removal is a multi-step process:

```typescript
// 1. Identify timed-out peers
const timedOutPeers: string[] = [];
for (const [peerAddr, peer] of autoInterface.peers) {
  if (now > peer.lastHeard + autoInterface.peeringTimeout) {
    timedOutPeers.push(peerAddr);
  }
}

// 2. Remove from peers map
for (const peerAddr of timedOutPeers) {
  const removedPeer = autoInterface.peers.get(peerAddr);
  autoInterface.peers.delete(peerAddr);
  
  // 3. Detach and teardown spawned interface
  const spawnedInterface = autoInterface.spawnedInterfaces.get(peerAddr);
  if (spawnedInterface) {
    spawnedInterface.detach();  // Mark offline
    spawnedInterface.teardown(); // Remove from system
  }
  
  // 4. Log removal
  console.log(`Removed peer ${peerAddr} on ${removedPeer?.ifname}`);
}
```

**Removal Sequence**:
1. Delete from peers map
2. Call detach() on AutoInterfacePeer
3. Call teardown() on AutoInterfacePeer
4. Peer removes itself from spawnedInterfaces
5. Peer removes itself from Transport.interfaces

---

## Constants and Configuration

### Static Constants

```typescript
// MTU Configuration
AutoInterface.HW_MTU = 1196              // Hardware MTU (bytes)
AutoInterface.FIXED_MTU = true           // MTU is fixed

// Default Ports
AutoInterface.DEFAULT_DISCOVERY_PORT = 29716  // Multicast discovery
AutoInterface.DEFAULT_DATA_PORT = 42671       // Data communication
AutoInterface.DEFAULT_GROUP_ID = "reticulum"  // Default group

// Multicast Scope Values
AutoInterface.SCOPE_LINK = "2"               // Link-local
AutoInterface.SCOPE_ADMIN = "4"              // Admin-local
AutoInterface.SCOPE_SITE = "5"               // Site-local
AutoInterface.SCOPE_ORGANISATION = "8"       // Organization-local
AutoInterface.SCOPE_GLOBAL = "e"             // Global

// Multicast Address Type
AutoInterface.MULTICAST_PERMANENT_ADDRESS_TYPE = "0"
AutoInterface.MULTICAST_TEMPORARY_ADDRESS_TYPE = "1"

// Timing Parameters
AutoInterface.PEERING_TIMEOUT = 22.0         // Seconds before peer timeout
AutoInterface.ANNOUNCE_INTERVAL = 1.6        // Seconds between multicast beacons
AutoInterface.PEER_JOB_INTERVAL = 4.0        // Seconds between peer management jobs
AutoInterface.MCAST_ECHO_TIMEOUT = 6.5       // Seconds before carrier loss detection

// Ignored Interfaces (platform-specific)
AutoInterface.ALL_IGNORE_IFS = ["lo0"]
AutoInterface.DARWIN_IGNORE_IFS = ["awdl0", "llw0", "lo0", "en5"]
AutoInterface.ANDROID_IGNORE_IFS = ["dummy0", "lo", "tun0"]

// Performance Parameters
AutoInterface.BITRATE_GUESS = 10 * 1000 * 1000  // 10 Mbps
AutoInterface.MULTI_IF_DEQUE_LEN = 48           // Dedup deque max size
AutoInterface.MULTI_IF_DEQUE_TTL = 0.75         // Seconds to keep hashes

// Interface Access
AutoInterface.DEFAULT_IFAC_SIZE = 16             // Default IFAC size
```

### Configuration Schema

The AutoInterface accepts the following configuration options:

```typescript
interface AutoInterfaceConfig {
  // Required
  type: "AutoInterface";
  name: string;                    // Interface name
  enabled?: boolean;               // Default: true
  
  // Discovery Configuration
  group_id?: string;               // Default: "reticulum"
  discovery_port?: number;         // Default: 29716
  data_port?: number;              // Default: 42671
  discovery_scope?: string;        // Default: "link"
  multicast_address_type?: string; // Default: "temporary"
  
  // Interface Selection
  devices?: string[];              // Whitelist (empty = all)
  ignored_devices?: string[];      // Blacklist
  
  // Performance
  configured_bitrate?: number;     // Override default bitrate
  
  // Access Control (optional)
  ifac_netname?: string;           // Network name for auth
  ifac_netkey?: string;            // Network key for auth
  ifac_size?: number;              // IFAC size
  
  // Rate Limiting (optional)
  announce_rate_target?: number;
  announce_rate_grace?: number;
  announce_rate_penalty?: number;
  
  // Mode (optional)
  mode?: number;                   // Access control mode
}
```

### Validation

Configuration is validated using ConfigSchema:

```typescript
import { validateConfig, AutoInterfaceSchema } from './ConfigSchema';

const config = {
  type: "AutoInterface",
  name: "MyAutoInterface",
  group_id: "project_mesh",
  devices: ["eth0", "wlan0"]
};

const validated = validateConfig(config, AutoInterfaceSchema);
// Throws on validation error
```

---

## Usage Examples

### Example 1: Basic Auto Interface Setup

```typescript
import { AutoInterface } from './interfaces/AutoInterface';
import { validateConfig, AutoInterfaceSchema } from './ConfigSchema';
import { Reticulum } from './Reticulum';

async function basicSetup() {
  // Minimal configuration
  const config = {
    type: "AutoInterface",
    name: "AutoInterface",
    enabled: true
  };
  
  const validated = validateConfig(config, AutoInterfaceSchema);
  const autoIface = new AutoInterface(validated);
  
  // Initialize and start discovery
  await autoIface.initialize();
  
  console.log(`Auto interface online`);
  console.log(`Adopted interfaces: ${Array.from(autoIface.adoptedInterfaces.keys()).join(', ')}`);
  console.log(`Initial peers: ${autoIface.peers.size}`);
  
  // Wait for discovery
  await new Promise(resolve => setTimeout(resolve, 5000));
  
  console.log(`Discovered peers: ${autoIface.peers.size}`);
  for (const [addr, peer] of autoIface.peers) {
    console.log(`  - ${addr} on ${peer.ifname}`);
  }
}

basicSetup().catch(console.error);
```

### Example 2: Peer Discovery Monitoring

```typescript
import { AutoInterface } from './interfaces/AutoInterface';
import { validateConfig, AutoInterfaceSchema } from './ConfigSchema';

async function monitorDiscovery() {
  const config = {
    type: "AutoInterface",
    name: "MonitoredInterface",
    enabled: true,
    group_id: "monitoring_network"
  };
  
  const validated = validateConfig(config, AutoInterfaceSchema);
  const autoIface = new AutoInterface(validated);
  
  // Track peer changes
  let lastPeerCount = 0;
  
  await autoIface.initialize();
  
  // Monitor peer count every 2 seconds
  setInterval(() => {
    const currentCount = autoIface.peers.size;
    
    if (currentCount !== lastPeerCount) {
      console.log(`Peer count changed: ${lastPeerCount} -> ${currentCount}`);
      
      // List all peers
      console.log('Current peers:');
      for (const [addr, peer] of autoIface.peers) {
        const age = Date.now() / 1000 - peer.lastHeard;
        console.log(`  ${addr} on ${peer.ifname} (heard ${age.toFixed(1)}s ago)`);
      }
      
      lastPeerCount = currentCount;
    }
  }, 2000);
  
  // Keep running
  await new Promise(() => {});
}

monitorDiscovery().catch(console.error);
```

### Example 3: Custom Discovery Intervals

```typescript
import { AutoInterface } from './interfaces/AutoInterface';
import { validateConfig, AutoInterfaceSchema } from './ConfigSchema';

async function customTiming() {
  const config = {
    type: "AutoInterface",
    name: "CustomTiming",
    enabled: true
  };
  
  const validated = validateConfig(config, AutoInterfaceSchema);
  const autoIface = new AutoInterface(validated);
  
  // Customize timing parameters
  autoIface.announceInterval = 3.0;          // Slower discovery (less traffic)
  autoIface.peerJobInterval = 8.0;           // Less frequent health checks
  autoIface.peeringTimeout = 30.0;           // Longer timeout for unreliable links
  autoIface.reversePeeringInterval = 10.0;   // Less frequent reverse announces
  
  await autoIface.initialize();
  
  console.log('Auto interface with custom timing:');
  console.log(`  Announce interval: ${autoIface.announceInterval}s`);
  console.log(`  Peer job interval: ${autoIface.peerJobInterval}s`);
  console.log(`  Peering timeout: ${autoIface.peeringTimeout}s`);
  console.log(`  Reverse peering: ${autoIface.reversePeeringInterval}s`);
  
  // Monitor performance
  setInterval(() => {
    console.log(`Peers: ${autoIface.peers.size}, Echoes OK: ${
      Array.from(autoIface.timedOutInterfaces.values()).filter(t => !t).length
    }/${autoIface.adoptedInterfaces.size}`);
  }, 10000);
}

customTiming().catch(console.error);
```

### Example 4: Multi-Interface Configuration

```typescript
import { AutoInterface } from './interfaces/AutoInterface';
import { validateConfig, AutoInterfaceSchema } from './ConfigSchema';

async function multiInterface() {
  const config = {
    type: "AutoInterface",
    name: "MultiInterface",
    enabled: true,
    devices: ["eth0", "eth1", "wlan0"],  // Use specific interfaces
    group_id: "multi_if_network"
  };
  
  const validated = validateConfig(config, AutoInterfaceSchema);
  const autoIface = new AutoInterface(validated);
  
  await autoIface.initialize();
  
  console.log('Multi-interface setup:');
  for (const [ifname, addr] of autoIface.adoptedInterfaces) {
    console.log(`  ${ifname}: ${addr}`);
  }
  
  // Monitor per-interface statistics
  setInterval(() => {
    console.log('\nInterface Statistics:');
    
    for (const [ifname, addr] of autoIface.adoptedInterfaces) {
      const peers = Array.from(autoIface.peers.entries())
        .filter(([_, p]) => p.ifname === ifname);
      
      const echoStatus = autoIface.timedOutInterfaces.get(ifname) ? 'TIMEOUT' : 'OK';
      const lastEcho = autoIface.multicastEchoes.get(ifname) || 0;
      const echoAge = Date.now() / 1000 - lastEcho;
      
      console.log(`  ${ifname} (${addr}):`);
      console.log(`    Peers: ${peers.length}`);
      console.log(`    Echo: ${echoStatus} (${echoAge.toFixed(1)}s ago)`);
    }
  }, 5000);
}

multiInterface().catch(console.error);
```

### Example 5: Peer Lifecycle Events

```typescript
import { AutoInterface } from './interfaces/AutoInterface';
import { validateConfig, AutoInterfaceSchema } from './ConfigSchema';

async function lifecycleMonitoring() {
  const config = {
    type: "AutoInterface",
    name: "LifecycleMonitor",
    enabled: true
  };
  
  const validated = validateConfig(config, AutoInterfaceSchema);
  const autoIface = new AutoInterface(validated);
  
  // Track known peers
  const knownPeers = new Set<string>();
  
  await autoIface.initialize();
  
  // Check for changes every second
  setInterval(() => {
    const currentPeers = new Set(autoIface.peers.keys());
    
    // Detect new peers
    for (const addr of currentPeers) {
      if (!knownPeers.has(addr)) {
        const peer = autoIface.peers.get(addr)!;
        console.log(`[PEER JOINED] ${addr} on ${peer.ifname}`);
        knownPeers.add(addr);
      }
    }
    
    // Detect departed peers
    for (const addr of knownPeers) {
      if (!currentPeers.has(addr)) {
        console.log(`[PEER LEFT] ${addr}`);
        knownPeers.delete(addr);
      }
    }
    
    // Check for stale peers
    const now = Date.now() / 1000;
    for (const [addr, peer] of autoIface.peers) {
      const age = now - peer.lastHeard;
      if (age > 15 && age < autoIface.peeringTimeout) {
        console.log(`[PEER STALE] ${addr} - ${age.toFixed(1)}s since last heard`);
      }
    }
  }, 1000);
}

lifecycleMonitoring().catch(console.error);
```

### Example 6: Error Handling

```typescript
import { AutoInterface } from './interfaces/AutoInterface';
import { validateConfig, AutoInterfaceSchema } from './ConfigSchema';
import { rnsLog, LogLevel } from './RNS';

async function errorHandling() {
  try {
    const config = {
      type: "AutoInterface",
      name: "ErrorHandling",
      enabled: true,
      devices: ["nonexistent_interface"],  // Will fail
      group_id: "test_network"
    };
    
    const validated = validateConfig(config, AutoInterfaceSchema);
    const autoIface = new AutoInterface(validated);
    
    // Enable panic on interface error for critical applications
    autoIface.panicOnInterfaceError = true;
    
    await autoIface.initialize();
    
    // Monitor interface health
    setInterval(() => {
      // Check if interface is still online
      if (!autoIface.online) {
        console.error('Interface went offline - attempting recovery');
        // Implement recovery logic here
        return;
      }
      
      // Check for carrier timeouts
      const timedOutCount = Array.from(autoIface.timedOutInterfaces.values())
        .filter(t => t).length;
      
      if (timedOutCount > 0) {
        console.warn(`${timedOutCount} interfaces have carrier timeout`);
      }
      
      // Check if any interfaces have no echo
      for (const [ifname, _] of autoIface.adoptedInterfaces) {
        if (!autoIface.initialEchoes.has(ifname)) {
          console.warn(`No multicast echo received on ${ifname} - check firewall`);
        }
      }
    }, 5000);
    
  } catch (error) {
    console.error('Failed to create auto interface:', error);
    
    // Fallback to different configuration or interface type
    console.log('Falling back to manual peer configuration');
    // Implement fallback logic
  }
}

errorHandling().catch(console.error);
```

### Example 7: Performance Tuning

```typescript
import { AutoInterface } from './interfaces/AutoInterface';
import { validateConfig, AutoInterfaceSchema } from './ConfigSchema';

async function performanceTuning() {
  const config = {
    type: "AutoInterface",
    name: "HighPerf",
    enabled: true,
    configured_bitrate: 100 * 1000 * 1000  // 100 Mbps
  };
  
  const validated = validateConfig(config, AutoInterfaceSchema);
  const autoIface = new AutoInterface(validated);
  
  // Optimize for high-performance scenarios
  autoIface.announceInterval = 0.8;          // Faster discovery (2x)
  autoIface.peerJobInterval = 2.0;           // More frequent checks
  autoIface.peeringTimeout = 10.0;           // Faster timeout detection
  autoIface.multicastEchoTimeout = 3.0;      // Faster carrier loss detection
  
  await autoIface.initialize();
  
  // Performance monitoring
  let lastRxb = 0;
  let lastTxb = 0;
  let lastTime = Date.now();
  
  setInterval(() => {
    const now = Date.now();
    const elapsed = (now - lastTime) / 1000;
    
    const rxRate = (autoIface.rxb - lastRxb) / elapsed;
    const txRate = (autoIface.txb - lastTxb) / elapsed;
    
    console.log(`Performance:`);
    console.log(`  RX: ${(rxRate / 1024).toFixed(2)} KB/s`);
    console.log(`  TX: ${(txRate / 1024).toFixed(2)} KB/s`);
    console.log(`  Peers: ${autoIface.peers.size}`);
    console.log(`  Dedup queue: ${autoIface.mifDeque.length}`);
    
    lastRxb = autoIface.rxb;
    lastTxb = autoIface.txb;
    lastTime = now;
  }, 5000);
}

performanceTuning().catch(console.error);
```

### Example 8: Integration with Reticulum

```typescript
import { Reticulum } from './Reticulum';
import { AutoInterface } from './interfaces/AutoInterface';
import { validateConfig, AutoInterfaceSchema } from './ConfigSchema';
import { Destination } from './Destination';
import { Identity } from './Identity';

async function reticulumIntegration() {
  // Initialize Reticulum
  const reticulum = new Reticulum();
  await reticulum.initialize();
  
  // Create auto interface
  const config = {
    type: "AutoInterface",
    name: "MeshInterface",
    enabled: true,
    group_id: "my_mesh_network",
    ifac_netname: "my_network",  // Access control
    ifac_netkey: "secret_key"
  };
  
  const validated = validateConfig(config, AutoInterfaceSchema);
  const autoIface = new AutoInterface(validated);
  
  // Add to Reticulum transport
  reticulum.transport.interfaces.push(autoIface);
  
  await autoIface.initialize();
  
  console.log(`Auto interface added to Reticulum`);
  console.log(`Total interfaces: ${reticulum.transport.interfaces.length}`);
  
  // Create a destination that will be announced over the mesh
  const identity = new Identity();
  const destination = new Destination(
    identity,
    Destination.IN,
    Destination.SINGLE,
    "example",
    "service"
  );
  
  destination.setProofStrategy(Destination.PROVE_ALL);
  
  console.log(`Created destination: ${destination.hexHash}`);
  
  // Announce will propagate over auto-discovered peers
  destination.announce();
  
  console.log(`Announced destination over mesh network`);
  
  // Monitor mesh topology
  setInterval(() => {
    console.log(`\nMesh Status:`);
    console.log(`  Direct peers: ${autoIface.peers.size}`);
    console.log(`  Known destinations: ${reticulum.transport.destinationTable.size}`);
    console.log(`  Announce table size: ${reticulum.transport.announceTable.size}`);
  }, 10000);
}

reticulumIntegration().catch(console.error);
```

---

## Performance Optimization

### Discovery Optimization

**Reduce Network Overhead**:
```typescript
// Slower discovery, less traffic
autoIface.announceInterval = 3.0;  // Default: 1.6
autoIface.reversePeeringInterval = 15.0;  // Default: 5.2
```

**Faster Discovery**:
```typescript
// Faster discovery, more traffic
autoIface.announceInterval = 0.8;  // 2x faster
autoIface.peerJobInterval = 2.0;   // 2x more frequent checks
```

### Peer Management Optimization

**Memory Optimization**:
```typescript
// Reduce deduplication memory usage
AutoInterface.MULTI_IF_DEQUE_LEN = 24;  // Default: 48
AutoInterface.MULTI_IF_DEQUE_TTL = 0.5;  // Default: 0.75
```

**CPU Optimization**:
```typescript
// Less frequent peer jobs
autoIface.peerJobInterval = 8.0;  // Default: 4.0
```

### Interface Selection

**Minimize Interface Count**:
```typescript
// Only use specific high-speed interfaces
const config = {
  devices: ["eth0", "eth1"],  // Skip Wi-Fi
  ignored_devices: ["wlan*", "usb*"]
};
```

### Socket Optimization

**Reuse Sockets**:
The outbound UDP socket is shared across all peers to minimize socket count:
```typescript
// Automatically handled by AutoInterfacePeer
// Single outbound socket for all peers
```

**Socket Options**:
```typescript
// Applied automatically when sockets are created
const socket = dgram.createSocket({ 
  type: 'udp6', 
  reuseAddr: true  // Allow multiple bindings
});
```

### Deduplication Optimization

**Tune for Multi-Interface Scenarios**:
```typescript
// More interfaces = need larger deque
if (adoptedInterfaces.size > 3) {
  AutoInterface.MULTI_IF_DEQUE_LEN = 96;  // 2x
  AutoInterface.MULTI_IF_DEQUE_TTL = 1.0;  // Longer
}
```

**Skip Deduplication for Single Interface**:
```typescript
// Deduplication only matters with multiple interfaces
if (adoptedInterfaces.size === 1) {
  // Deduplication still runs but has minimal overhead
}
```

### Timeout Optimization

**Reliable Networks**:
```typescript
// Faster timeout for quick failure detection
autoIface.peeringTimeout = 15.0;  // Default: 22.0
autoIface.multicastEchoTimeout = 4.0;  // Default: 6.5
```

**Unreliable Networks**:
```typescript
// Longer timeout for lossy links
autoIface.peeringTimeout = 40.0;
autoIface.multicastEchoTimeout = 10.0;
```

### Scalability Considerations

**Peer Count Limits**:
- Under 20 peers: Excellent performance
- 20-50 peers: Good performance
- 50-100 peers: Acceptable with tuning
- Over 100 peers: Consider network partitioning

**Network Partitioning**:
```typescript
// Split into multiple groups
const group1Config = { group_id: "network_a" };
const group2Config = { group_id: "network_b" };
// Bridge between groups using TCP or relay nodes
```

### Monitoring Performance

**Key Metrics**:
```typescript
setInterval(() => {
  console.log({
    peers: autoIface.peers.size,
    dedupQueueSize: autoIface.mifDeque.length,
    rxBytesPerSecond: calculateRxRate(),
    txBytesPerSecond: calculateTxRate(),
    timedOutInterfaces: Array.from(autoIface.timedOutInterfaces.values())
      .filter(t => t).length
  });
}, 5000);
```

---

## Error Handling

### Common Errors

#### No IPv6 Addresses

**Error**: "No link-local IPv6 address configured for interface"

**Cause**: Interface doesn't have fe80::/10 address

**Solution**:
```typescript
// Check IPv6 is enabled
// Linux: sysctl net.ipv6.conf.all.disable_ipv6
// Windows: netsh interface ipv6 show config
// macOS: networksetup -getinfo

// Enable IPv6 if disabled
// Linux: sysctl -w net.ipv6.conf.all.disable_ipv6=0
// Windows: netsh interface ipv6 set global state=enabled
```

#### Multicast Not Working

**Error**: "No multicast echoes received"

**Cause**: Firewall or hardware blocking multicast

**Solution**:
```bash
# Linux: Allow multicast in firewall
iptables -A INPUT -m pkttype --pkt-type multicast -j ACCEPT
ip6tables -A INPUT -m pkttype --pkt-type multicast -j ACCEPT

# Windows: Allow in Windows Firewall
netsh advfirewall firewall add rule name="Reticulum Auto Discovery" dir=in action=allow protocol=UDP localport=29716,29717,42671

# Test multicast:
ping6 ff02::1%eth0  # All nodes multicast
```

#### Socket Binding Errors

**Error**: "EADDRINUSE" or "Address already in use"

**Cause**: Port already bound by another process

**Solution**:
```typescript
// Use different ports
const config = {
  discovery_port: 30000,  // Instead of 29716
  data_port: 30001        // Instead of 42671
};

// Or find and kill conflicting process
// Linux: lsof -i UDP:29716
// Windows: netstat -ano | findstr 29716
```

#### No Suitable Interfaces

**Error**: "could not autoconfigure. This interface currently provides no connectivity"

**Cause**: All interfaces filtered out

**Solution**:
```typescript
// Check which interfaces are available
import * as os from 'os';
console.log(os.networkInterfaces());

// Adjust filtering
const config = {
  devices: ["eth0"],  // Explicitly allow
  ignored_devices: []  // Clear ignore list
};
```

### Error Recovery

#### Automatic Recovery

The Auto Interface includes several automatic recovery mechanisms:

**Carrier Loss Recovery**:
```typescript
// Automatically detected and logged
// Interface continues operating
// Carrier recovery logged when echoes resume
```

**Address Change Recovery**:
```typescript
// Automatically detected every 4 seconds
// Old socket closed, new socket created
// Peers maintain connectivity
```

**Peer Timeout Recovery**:
```typescript
// Timed out peers automatically removed
// Will be rediscovered if they return
// No manual intervention needed
```

#### Manual Recovery

**Restart Interface**:
```typescript
async function restartInterface(autoIface: AutoInterface) {
  await autoIface.detach();
  // Wait for cleanup
  await new Promise(resolve => setTimeout(resolve, 1000));
  
  // Create new instance
  const newIface = new AutoInterface(config);
  await newIface.initialize();
  return newIface;
}
```

**Force Peer Refresh**:
```typescript
// Manually refresh all peers
for (const addr of autoIface.peers.keys()) {
  autoIface.refreshPeer(addr);
}
```

**Rebuild Sockets**:
```typescript
// Trigger address change detection
autoIface.carrierChanged = true;
// Will be handled in next peer job cycle
```

### Error Logging

**Enable Verbose Logging**:
```typescript
import { setLogLevel, LogLevel } from './RNS';

// See all Auto Interface operations
setLogLevel(LogLevel.EXTREME);

// Normal operation
setLogLevel(LogLevel.INFO);

// Only errors and warnings
setLogLevel(LogLevel.WARNING);
```

**Log Messages**:
- `EXTREME`: Interface enumeration, socket creation, discovery details
- `DEBUG`: Peer additions/removals, echo updates, address changes
- `INFO`: Interface startup, peer count summaries
- `WARNING`: Carrier loss, echo timeouts, multicast issues
- `ERROR`: Socket errors, authentication failures, fatal issues

### Panic Mode

**Enable Panic on Error**:
```typescript
const autoIface = new AutoInterface(config, true);  // panicOnInterfaceError = true
```

**When to Use**:
- Critical infrastructure where partial failure is unacceptable
- Testing scenarios where you want immediate failure
- Development to catch issues early

**When NOT to Use**:
- Production systems requiring resilience
- Best-effort connectivity scenarios
- Systems with expected interface instability

---

## Integration Guide

### Reticulum Integration

**Adding to Transport Layer**:
```typescript
import { Reticulum } from './Reticulum';

const reticulum = new Reticulum();
await reticulum.initialize();

const autoIface = new AutoInterface(config);
reticulum.transport.interfaces.push(autoIface);
await autoIface.initialize();
```

**Configuration File Integration**:
```typescript
// In Reticulum config file
{
  "interfaces": [
    {
      "type": "AutoInterface",
      "name": "LocalMesh",
      "enabled": true,
      "group_id": "my_network",
      "devices": ["eth0", "wlan0"]
    }
  ]
}
```

### Multi-Interface Topology

**LAN Mesh + Internet Backbone**:
```typescript
// Local mesh for direct connectivity
const autoIface = new AutoInterface({
  type: "AutoInterface",
  name: "LocalMesh",
  group_id: "local_net"
});

// TCP connection to remote network
const tcpIface = new TCPClientInterface({
  type: "TCPClientInterface",
  name: "InternetLink",
  target_host: "remote.example.com",
  target_port: 4965
});

// Both interfaces route packets
// Local peers: via AutoInterface
// Remote peers: via TCPClientInterface
```

**Isolated Networks**:
```typescript
// Create multiple isolated meshes
const meshA = new AutoInterface({
  type: "AutoInterface",
  name: "MeshA",
  group_id: "network_a",
  devices: ["eth0"]
});

const meshB = new AutoInterface({
  type: "AutoInterface",
  name: "MeshB",
  group_id: "network_b",
  devices: ["eth1"]
});

// No cross-talk between meshes
```

### Access Control Integration

**Interface Authentication**:
```typescript
const config = {
  type: "AutoInterface",
  name: "SecureAuto",
  group_id: "secure_net",
  ifac_netname: "production_network",
  ifac_netkey: "your_secret_key_here"
};

// All spawned peers inherit authentication
// Packets validated against ifac identity
```

**Per-Interface Filtering**:
```typescript
// Different groups on different interfaces
const wanConfig = {
  devices: ["eth0"],
  group_id: "wan_mesh"
};

const lanConfig = {
  devices: ["eth1"],
  group_id: "lan_mesh"
};
```

### Event Handling

**Peer Events**:
```typescript
class AutoInterfaceMonitor {
  private knownPeers = new Set<string>();
  
  monitor(autoIface: AutoInterface) {
    setInterval(() => {
      const current = new Set(autoIface.peers.keys());
      
      for (const addr of current) {
        if (!this.knownPeers.has(addr)) {
          this.onPeerJoined(addr, autoIface.peers.get(addr)!);
          this.knownPeers.add(addr);
        }
      }
      
      for (const addr of this.knownPeers) {
        if (!current.has(addr)) {
          this.onPeerLeft(addr);
          this.knownPeers.delete(addr);
        }
      }
    }, 1000);
  }
  
  onPeerJoined(addr: string, peer: PeerInfo) {
    console.log(`Peer joined: ${addr} on ${peer.ifname}`);
    // Trigger application logic
  }
  
  onPeerLeft(addr: string) {
    console.log(`Peer left: ${addr}`);
    // Cleanup application state
  }
}
```

**Carrier Events**:
```typescript
class CarrierMonitor {
  private lastCarrierState = new Map<string, boolean>();
  
  monitor(autoIface: AutoInterface) {
    setInterval(() => {
      for (const [ifname, timedOut] of autoIface.timedOutInterfaces) {
        const lastState = this.lastCarrierState.get(ifname);
        
        if (lastState !== timedOut) {
          if (timedOut) {
            this.onCarrierLoss(ifname);
          } else {
            this.onCarrierRecovery(ifname);
          }
          this.lastCarrierState.set(ifname, timedOut);
        }
      }
    }, 1000);
  }
  
  onCarrierLoss(ifname: string) {
    console.log(`Carrier lost on ${ifname}`);
    // Alert administrators
  }
  
  onCarrierRecovery(ifname: string) {
    console.log(`Carrier recovered on ${ifname}`);
    // Resume normal operation
  }
}
```

### Testing Integration

**Unit Testing**:
```typescript
import { AutoInterface } from './interfaces/AutoInterface';

describe('AutoInterface', () => {
  test('initialization creates sockets', async () => {
    const config = {
      type: "AutoInterface",
      name: "Test",
      enabled: true
    };
    
    const validated = validateConfig(config, AutoInterfaceSchema);
    const autoIface = new AutoInterface(validated);
    
    await autoIface.initialize();
    
    expect(autoIface.online).toBe(true);
    expect(autoIface.adoptedInterfaces.size).toBeGreaterThan(0);
    
    await autoIface.detach();
  });
});
```

**Integration Testing**:
```typescript
// Test peer discovery between two nodes
async function testDiscovery() {
  const config1 = { type: "AutoInterface", name: "Node1", group_id: "test" };
  const config2 = { type: "AutoInterface", name: "Node2", group_id: "test" };
  
  const node1 = new AutoInterface(validateConfig(config1, AutoInterfaceSchema));
  const node2 = new AutoInterface(validateConfig(config2, AutoInterfaceSchema));
  
  await node1.initialize();
  await node2.initialize();
  
  // Wait for discovery
  await new Promise(resolve => setTimeout(resolve, 3000));
  
  // Should discover each other
  assert(node1.peers.size >= 1, "Node1 should discover Node2");
  assert(node2.peers.size >= 1, "Node2 should discover Node1");
  
  await node1.detach();
  await node2.detach();
}
```

---

## Best Practices

### Configuration Best Practices

**1. Always Set Group ID**:
```typescript
// Bad: Using default group
const config = { type: "AutoInterface", name: "Auto" };

// Good: Unique group ID
const config = {
  type: "AutoInterface",
  name: "Auto",
  group_id: "my_project_name"
};
```

**2. Explicit Interface Selection**:
```typescript
// For production: explicitly list interfaces
const config = {
  devices: ["eth0", "eth1"],
  ignored_devices: ["docker*", "veth*"]
};
```

**3. Document Configuration**:
```typescript
const config = {
  type: "AutoInterface",
  name: "ProductionMesh",
  group_id: "prod_network",  // Isolate from dev/test
  devices: ["eth0"],         // Primary interface only
  discovery_port: 29716,     // Standard port
  data_port: 42671
};
```

### Deployment Best Practices

**1. Test IPv6 First**:
```bash
# Verify IPv6 before deploying
ping6 ::1                    # Loopback
ping6 fe80::1%eth0           # Link-local
ip -6 addr show              # List addresses
```

**2. Verify Multicast**:
```bash
# Test multicast works
ping6 ff02::1%eth0  # All-nodes multicast
# Should see responses from all nodes on segment
```

**3. Check Firewall Rules**:
```bash
# Allow required ports
# UDP 29716 (multicast discovery)
# UDP 29717 (unicast discovery)
# UDP 42671 (data)
```

**4. Monitor Initial Deployment**:
```typescript
// Enable verbose logging initially
setLogLevel(LogLevel.DEBUG);

// Monitor for issues
setTimeout(() => {
  if (autoIface.peers.size === 0) {
    console.error("No peers discovered - check configuration");
  }
  
  if (!autoIface.initialEchoes.has("eth0")) {
    console.error("No multicast echo - check network/firewall");
  }
}, 10000);
```

### Operational Best Practices

**1. Monitor Peer Count**:
```typescript
// Alert if peer count drops
setInterval(() => {
  if (autoIface.peers.size < expectedPeerCount) {
    alert(`Peer count low: ${autoIface.peers.size}/${expectedPeerCount}`);
  }
}, 30000);
```

**2. Monitor Carrier Status**:
```typescript
// Alert on carrier loss
for (const [ifname, timedOut] of autoIface.timedOutInterfaces) {
  if (timedOut) {
    alert(`Carrier lost on ${ifname}`);
  }
}
```

**3. Log Topology Changes**:
```typescript
// Keep audit log of peer changes
function logPeerChange(event: string, addr: string, ifname: string) {
  const entry = {
    timestamp: new Date().toISOString(),
    event,
    addr,
    ifname
  };
  auditLog.append(JSON.stringify(entry));
}
```

**4. Regular Health Checks**:
```typescript
async function healthCheck(): Promise<boolean> {
  return (
    autoIface.online &&
    autoIface.peers.size > 0 &&
    Array.from(autoIface.timedOutInterfaces.values()).every(t => !t)
  );
}
```

### Security Best Practices

**1. Use Unique Group IDs**:
```typescript
// Don't use default
// Generate unique identifier per deployment
import { randomBytes } from 'crypto';
const groupId = randomBytes(16).toString('hex');
```

**2. Enable Interface Authentication**:
```typescript
const config = {
  ifac_netname: "production",
  ifac_netkey: process.env.NETWORK_KEY  // From secure storage
};
```

**3. Limit Interface Exposure**:
```typescript
// Only expose on trusted networks
const config = {
  devices: ["eth0"],  // Internal network only
  ignored_devices: ["eth1"]  // External network
};
```

**4. Network Segmentation**:
```typescript
// Different groups for different security zones
const dmzConfig = { group_id: "dmz_net", devices: ["eth0"] };
const internalConfig = { group_id: "internal_net", devices: ["eth1"] };
```

### Performance Best Practices

**1. Tune for Network Conditions**:
```typescript
// Fast, reliable network
const fastConfig = {
  announceInterval: 1.0,
  peeringTimeout: 15.0
};

// Slow, unreliable network
const slowConfig = {
  announceInterval: 3.0,
  peeringTimeout: 40.0
};
```

**2. Limit Peer Count**:
```typescript
// Monitor and alert
if (autoIface.peers.size > 50) {
  console.warn("High peer count - consider partitioning");
}
```

**3. Optimize Deduplication**:
```typescript
// Single interface: minimal overhead
// Multiple interfaces: tune deque size
if (autoIface.adoptedInterfaces.size > 2) {
  AutoInterface.MULTI_IF_DEQUE_LEN = 96;
}
```

---

## Troubleshooting

### No Peers Discovered

**Symptoms**:
- `autoIface.peers.size === 0` after several seconds
- No peer addition logs

**Diagnosis**:
```typescript
console.log('Adopted interfaces:', autoIface.adoptedInterfaces);
console.log('Multicast address:', autoIface.mcastDiscoveryAddress);
console.log('Group ID:', autoIface.groupId.toString());

// Check for echo
setTimeout(() => {
  for (const [ifname, _] of autoIface.adoptedInterfaces) {
    const hasEcho = autoIface.initialEchoes.has(ifname);
    console.log(`${ifname} echo: ${hasEcho ? 'YES' : 'NO'}`);
  }
}, 5000);
```

**Solutions**:
1. Verify other nodes are running with same group_id
2. Check firewall allows UDP 29716, 29717, 42671
3. Verify multicast routing is functional
4. Check nodes are on same network segment
5. Ensure IPv6 is enabled on all nodes

### Intermittent Connectivity

**Symptoms**:
- Peers appear and disappear randomly
- `lastHeard` timestamps show large gaps
- Carrier timeouts occurring

**Diagnosis**:
```typescript
setInterval(() => {
  for (const [addr, peer] of autoIface.peers) {
    const age = Date.now() / 1000 - peer.lastHeard;
    if (age > 10) {
      console.log(`Stale peer: ${addr} - ${age.toFixed(1)}s`);
    }
  }
  
  for (const [ifname, timedOut] of autoIface.timedOutInterfaces) {
    if (timedOut) {
      console.log(`Carrier timeout: ${ifname}`);
    }
  }
}, 2000);
```

**Solutions**:
1. Check network cable/wireless signal quality
2. Verify no IPv6 address conflicts
3. Increase peeringTimeout for lossy networks
4. Check for network congestion
5. Verify switch/router multicast support

### High CPU Usage

**Symptoms**:
- Process CPU usage high
- System becomes unresponsive

**Diagnosis**:
```typescript
console.log('Peers:', autoIface.peers.size);
console.log('Interfaces:', autoIface.adoptedInterfaces.size);
console.log('Dedup queue:', autoIface.mifDeque.length);
console.log('Spawned:', autoIface.spawnedInterfaces.size);
```

**Solutions**:
1. Reduce peer count (partition network)
2. Increase announce interval
3. Reduce dedup queue size
4. Limit interface count
5. Check for packet storms (tcpdump)

### No Multicast Echoes

**Symptoms**:
- Warning: "No multicast echoes received"
- `initialEchoes` empty for interfaces

**Diagnosis**:
```bash
# Test multicast
ping6 -I eth0 ff02::1  # All-nodes multicast

# Check interface supports multicast
ip link show eth0 | grep MULTICAST

# Capture multicast traffic
tcpdump -i eth0 -n 'ip6 multicast'
```

**Solutions**:
1. Verify network hardware supports multicast
2. Check switch has IGMP/MLD snooping configured
3. Verify firewall allows multicast
4. Check interface flags include MULTICAST
5. Try different interface if available

### Peer Timeouts

**Symptoms**:
- Peers timeout despite being active
- Frequent peer removal/re-addition

**Diagnosis**:
```typescript
// Log peer activity
setInterval(() => {
  for (const [addr, peer] of autoIface.peers) {
    const heard = Date.now() / 1000 - peer.lastHeard;
    const outbound = Date.now() / 1000 - peer.lastOutbound;
    console.log(`${addr}: heard=${heard.toFixed(1)}s outbound=${outbound.toFixed(1)}s`);
  }
}, 5000);
```

**Solutions**:
1. Increase peeringTimeout (default 22s)
2. Check for asymmetric routing
3. Verify bidirectional connectivity
4. Check for firewall state timeout
5. Enable verbose logging to see discovery packets

### Address Change Issues

**Symptoms**:
- "Replacing link-local address" messages
- Connectivity drops after address change

**Diagnosis**:
```typescript
setInterval(() => {
  const interfaces = os.networkInterfaces();
  for (const [ifname, addrs] of Object.entries(interfaces)) {
    const ipv6 = addrs?.filter(a => a.family === 'IPv6') || [];
    console.log(`${ifname}:`, ipv6.map(a => a.address));
  }
}, 5000);
```

**Solutions**:
1. Disable SLAAC privacy extensions if problematic
2. Use static link-local addresses
3. Increase address change detection interval
4. Check DHCP server stability
5. Verify no duplicate address detection (DAD) issues

### Socket Exhaustion

**Symptoms**:
- "Too many open files" errors
- EMFILE errors

**Diagnosis**:
```bash
# Check file descriptor limit
ulimit -n

# Count open sockets
lsof -p $(pidof node) | grep UDP | wc -l
```

**Solutions**:
1. Increase file descriptor limit
2. Reduce interface count
3. Check for socket leaks
4. Verify sockets are closed on detach
5. Monitor with `lsof` over time

---

## See Also

### Related Documentation

- [Auto Interface Summary](Interface_Auto_Summary.md) - High-level overview and architecture
- [Interface Base Reference](Interface_Base_Reference.md) - Common interface functionality
- [TCP Interface Reference](Interface_TCP_Reference.md) - TCP-based connectivity
- [UDP Interface Reference](Interface_UDP_Reference.md) - Direct UDP peering
- [Transport Reference](Transport_Reference.md) - Packet routing and forwarding

### External Resources

- [RFC 4291](https://tools.ietf.org/html/rfc4291) - IPv6 Addressing Architecture
- [RFC 4291 Section 2.7](https://tools.ietf.org/html/rfc4291#section-2.7) - Multicast Addresses
- [RFC 4007](https://tools.ietf.org/html/rfc4007) - IPv6 Scoped Address Architecture
- [RFC 4862](https://tools.ietf.org/html/rfc4862) - IPv6 Stateless Address Autoconfiguration
- [IPv6 Link-Local Unicast Addresses](https://en.wikipedia.org/wiki/Link-local_address#IPv6)
- [IPv6 Multicast](https://en.wikipedia.org/wiki/IPv6_multicast)

### Development Resources

- Source: [src/interfaces/AutoInterface.ts](../src/interfaces/AutoInterface.ts)
- Tests: [test/interfaces/AutoInterface.test.ts](../test/interfaces/AutoInterface.test.ts)
- Configuration: [src/ConfigSchema.ts](../src/ConfigSchema.ts)
- Platform Utilities: [src/platform_utilities.ts](../src/platform_utilities.ts)
