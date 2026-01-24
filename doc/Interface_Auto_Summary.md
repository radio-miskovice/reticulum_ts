# Auto Interface - Summary

## Overview

The Auto Interface provides zero-configuration mesh networking for Reticulum over local area networks. It automatically discovers other Reticulum nodes on the local network using IPv6 multicast and establishes direct peer-to-peer connections without requiring manual configuration. This enables dynamic mesh topology formation where nodes can join and leave the network seamlessly.

The Auto Interface consists of two complementary classes: **AutoInterface** acts as the coordinator that manages discovery and peer lifecycle, while **AutoInterfacePeer** represents individual peer connections. Together, they create a self-organizing mesh network that adapts to topology changes, handles multi-interface scenarios, and provides automatic redundancy.

Key advantages include zero-configuration deployment, automatic peer discovery and connection, support for multiple network interfaces simultaneously, intelligent multicast echo detection to prevent loops, and graceful handling of network topology changes. The Auto Interface is ideal for LAN-based mesh networks, ad-hoc networking scenarios, IoT device communication, and any situation where manual peer configuration is impractical.

## Architecture

![Auto Interface Architecture](Interfaces/auto_architecture.png)

The Auto Interface architecture is built on three layers:

```
                   Application Layer
                   (Reticulum Transport)
                          ↓
┌─────────────────────────────────────────────────┐
│              AutoInterface (Coordinator)        │
│  ┌──────────────────┐  ┌──────────────────┐   │
│  │ Discovery        │  │ Peer Management  │   │
│  │ - Multicast TX   │  │ - Timeout checks │   │
│  │ - Unicast RX     │  │ - Lifecycle mgmt │   │
│  │ - Echo detection │  │ - Address monitor│   │
│  └──────────────────┘  └──────────────────┘   │
│  ┌────────────────────────────────────────┐   │
│  │      Data Servers (per interface)      │   │
│  │      - UDP sockets on port 42671       │   │
│  │      - Route incoming to peers         │   │
│  └────────────────────────────────────────┘   │
└─────────────────────────────────────────────────┘
                          ↓
┌─────────────────────────────────────────────────┐
│        AutoInterfacePeer Instances              │
│  ┌──────────────┐ ┌──────────────┐            │
│  │ Peer A       │ │ Peer B       │  ...       │
│  │ fe80::a1     │ │ fe80::b2     │            │
│  │ - Dedup      │ │ - Dedup      │            │
│  │ - Stats      │ │ - Stats      │            │
│  └──────────────┘ └──────────────┘            │
└─────────────────────────────────────────────────┘
                          ↓
                Network Layer (IPv6)
        Multiple physical interfaces supported
```

### Component Interaction

- **AutoInterface**: Manages the discovery protocol, spawns peer interfaces, monitors multicast echoes for carrier detection, handles interface address changes, and coordinates all peer lifecycle operations.
- **AutoInterfacePeer**: Represents a single peer connection, handles data transmission/reception for that peer, performs deduplication for multi-interface scenarios, and manages its own lifecycle independently.
- **Discovery Service**: Sends periodic multicast beacons (1.6s interval), listens for responses on both multicast and unicast channels, authenticates peers using group hash, and sends reverse unicast beacons to maintain bidirectional discovery.
- **Peer Management**: Tracks peer last-heard timestamps, removes timed-out peers (22s timeout), monitors link-local address changes, and detects carrier loss via multicast echo timeouts.

## Key Classes

### AutoInterface

**Purpose**: Coordinates automatic peer discovery and mesh network formation across multiple network interfaces.

**Responsibilities**:
- Enumerate and monitor all available network interfaces
- Generate and send multicast discovery beacons
- Listen for discovery responses from remote peers
- Spawn AutoInterfacePeer instances for each discovered peer
- Track peer health with timeout detection
- Handle interface address changes and carrier loss
- Provide data routing to appropriate peer interfaces
- Manage multicast echo detection for carrier monitoring

**Key Methods**:
- `constructor(config, panicOnInterfaceError?)`: Initialize with configuration options
- `performInitialization()`: Async initialization, start discovery and data sockets
- `addPeer(addr, ifname)`: Register a new peer or update multicast echo
- `refreshPeer(addr)`: Update peer last-heard timestamp
- `processIncoming(data, addr)`: Route incoming data to peer interface
- `detach()`: Shutdown all sockets and peer interfaces

**Key Properties**:
- `peers`: Map of discovered peers with metadata (ifname, lastHeard, lastOutbound)
- `linkLocalAddresses`: Array of all local link-local IPv6 addresses
- `adoptedInterfaces`: Map of interface name to link-local address
- `interfaceServers`: Map of interface name to data server socket
- `spawnedInterfaces`: Map of peer address to AutoInterfacePeer instance
- `multicastEchoes`: Map tracking last multicast echo per interface
- `groupId`: Group identifier for discovery (default: "reticulum")
- `discoveryPort`: Multicast discovery port (default: 29716)
- `dataPort`: Data communication port (default: 42671)
- `mcastDiscoveryAddress`: Computed IPv6 multicast address
- `peeringTimeout`: Peer timeout duration (22.0 seconds)
- `announceInterval`: Discovery beacon interval (1.6 seconds)
- `peerJobInterval`: Peer management job interval (4.0 seconds)

**Lifecycle**: Created → Interfaces Enumerated → Discovery Started → Peers Discovered → Active → Detached

### AutoInterfacePeer

**Purpose**: Manages data communication with a single discovered peer, including transmission, reception, and deduplication.

**Responsibilities**:
- Transmit data to specific peer via UDP
- Receive and process data from peer
- Deduplicate packets across multiple interfaces using hash-based deque
- Track transmission and reception statistics
- Refresh parent's peer timestamp on activity
- Handle graceful teardown on peer timeout or error

**Key Methods**:
- `constructor(owner, addr, ifname)`: Create peer interface for specific address
- `processIncoming(data, addr)`: Receive and deduplicate incoming data
- `processOutgoing(data)`: Transmit data to peer via UDP
- `detach()`: Mark interface as offline
- `teardown()`: Complete teardown and removal from system

**Key Properties**:
- `addr`: Peer's IPv6 address
- `ifname`: Interface name where peer was discovered
- `peerAddr`: Cached address with zone scope (addr%ifname)
- `parentInterface`: Reference to owning AutoInterface
- `online`: Current operational status
- `writeLock`: Promise chain for serialized writes

**Lifecycle**: Spawned → Configured → Active → Timed Out/Detached → Torn Down

## Data Flow

### Discovery Flow

![Auto Discovery Flow](Interfaces/auto_discovery_flow.png)

1. **Initialization**: AutoInterface enumerates network interfaces and finds link-local IPv6 addresses
2. **Multicast Address Computation**: Hash group_id and build IPv6 multicast address (ff12::/16 by default)
3. **Socket Setup**: Create multicast, unicast, and data sockets for each valid interface
4. **Beacon Transmission**: Send multicast beacons every 1.6 seconds containing hash(group_id + local_address)
5. **Response Reception**: Receive responses on multicast or unicast channels
6. **Authentication**: Verify response hash matches expected hash(group_id + sender_address)
7. **Peer Registration**: Create peer record and spawn AutoInterfacePeer instance
8. **Bidirectional Discovery**: Send periodic unicast beacons to peers for reverse path discovery
9. **Echo Detection**: Detect multicast echoes (own packets) to confirm carrier presence

### Peer Lifecycle Flow

![Auto Peer Lifecycle](Interfaces/auto_peer_lifecycle.png)

1. **Undiscovered**: No knowledge of peer exists
2. **Discovering**: Multicast beacon sent, awaiting response
3. **Peer Detected**: Valid response received with matching group hash
4. **Peer Created**: Peer record created with {addr, ifname, lastHeard}
5. **Interface Spawned**: AutoInterfacePeer instance created and configured
6. **Active**: Peer fully operational, data flowing bidirectionally
7. **Timestamp Refresh**: Update lastHeard on any peer activity
8. **Health Check**: Periodic checks (every 4s) for timeout, reverse announce, address changes
9. **Timed Out**: No activity for 22+ seconds, begin teardown
10. **Detaching**: Remove from peers map, call detach()
11. **Tearing Down**: Remove from spawnedInterfaces and Transport layer
12. **Removed**: Peer fully cleaned up

### Data Transmission Flow

```
Outgoing Data (from Transport Layer)
    ↓
AutoInterface.processOutgoing()
    ↓
Route to AutoInterfacePeer
    ↓
AutoInterfacePeer.processOutgoing(data)
    ↓
Format IPv6 address with zone (fe80::addr%ifname)
    ↓
Send via shared UDP socket to peer (port 42671)
    ↓
Update transmission counters (txb)
```

### Data Reception Flow

```
Incoming UDP Packet (port 42671)
    ↓
Data server socket receives (per interface)
    ↓
AutoInterface.processIncoming(data, addr)
    ↓
Find spawned peer by address
    ↓
AutoInterfacePeer.processIncoming(data, addr)
    ↓
Compute packet hash for deduplication
    ↓
Check mifDeque (multi-interface deduplication)
    ↓ (if not duplicate)
Add hash to deque (TTL: 0.75s, max 48 entries)
    ↓
Refresh peer timestamp
    ↓
Update reception counters (rxb)
    ↓
Forward to Transport layer
```

### Multicast Flow

![Auto Multicast Flow](Interfaces/auto_multicast_flow.png)

The multicast discovery protocol operates continuously:

1. **Interface Enumeration**: Find all network interfaces with IPv6 link-local addresses
2. **Filter Interfaces**: Skip loopback, AWDL (Darwin), VPN, and ignored interfaces
3. **Multicast Address**: Compute from group_id hash: `ff<type><scope>:0:<hash_bytes>`
4. **Beacon Creation**: Create authentication token: `hash(group_id + local_address)`
5. **Multicast Transmission**: Send to multicast group every 1.6 seconds
6. **Reception**: Listen on both multicast (29716) and unicast (29717) ports
7. **Validation**: Verify incoming hash matches `hash(group_id + sender_address)`
8. **Source Check**: Distinguish between own echo and remote peer
9. **Echo Handling**: Update multicast echo timestamp, confirm carrier
10. **Peer Handling**: Create peer record, spawn interface, send reverse beacon
11. **Reverse Announce**: Send unicast beacons to known peers every 5.2 seconds
12. **Timeout Management**: Check for echo timeouts (6.5s) to detect carrier loss

## Key Features

### Zero-Configuration Networking

The Auto Interface requires minimal configuration, needing only:
- Group identifier (default: "reticulum") for network isolation
- Optional interface whitelist/blacklist
- Optional port customization

All peer discovery, connection establishment, and topology management happens automatically without user intervention.

### Multi-Interface Support

The Auto Interface can simultaneously operate on multiple network interfaces (Ethernet, Wi-Fi, etc.), providing:
- Automatic redundancy across interfaces
- Load distribution across available paths
- Seamless failover when interfaces go down
- Intelligent deduplication to prevent packet loops

### Multicast Echo Detection

The interface monitors for multicast echoes (receiving its own beacons) to detect:
- Carrier presence on each interface
- Network hardware functionality
- Firewall blocking of multicast traffic
- Interface operational status

If no echoes are received within 6.5 seconds, the interface is marked as having carrier loss.

### Group Isolation

Multiple Reticulum networks can coexist on the same physical network using different group_id values. Each network forms an isolated mesh that only discovers peers with matching group credentials.

### Intelligent Deduplication

In multi-interface scenarios where packets may arrive via multiple paths, the Auto Interface uses a time-limited hash-based deque to deduplicate packets:
- Stores hashes of last 48 packets
- TTL of 0.75 seconds per entry
- Prevents duplicate forwarding to Transport layer
- Maintains correct statistics for each interface

### Dynamic Topology Adaptation

The interface handles network changes automatically:
- New peers discovered and added within 1.6 seconds
- Departed peers removed after 22 second timeout
- Interface address changes detected and sockets rebuilt
- Carrier loss detected via multicast echo timeout
- Automatic recovery when connectivity returns

### Bidirectional Discovery

The protocol ensures bidirectional connectivity through:
- Multicast beacons for initial discovery
- Unicast reverse beacons for NAT traversal
- Continuous refresh of both directions
- Separate tracking of inbound and outbound timestamps

## Performance Characteristics

### Timing Parameters

- **Announce Interval**: 1.6 seconds - balance between discovery speed and network overhead
- **Peer Job Interval**: 4.0 seconds - frequency of health checks and maintenance tasks
- **Peering Timeout**: 22.0 seconds - time before peer is considered unreachable (1.25x on Android)
- **Multicast Echo Timeout**: 6.5 seconds - carrier loss detection threshold
- **Reverse Peering Interval**: 5.2 seconds (3.25 × announce interval) - unicast beacon frequency
- **Deduplication TTL**: 0.75 seconds - how long packet hashes remain in deque

### Network Overhead

Per interface, the Auto Interface generates:
- Multicast beacon every 1.6 seconds (~32 bytes)
- Unicast beacon per peer every 5.2 seconds (~32 bytes per peer)
- Minimal overhead: ~20 bytes/second + ~6 bytes/second per peer

For a network with 10 peers, total overhead is approximately 80 bytes/second per interface.

### Scalability

The Auto Interface is designed for small to medium-sized networks:
- **Recommended**: Up to 50 peers per network segment
- **Tested**: Up to 100 peers
- **Limitation**: O(n) multicast traffic where n = number of nodes
- **Multi-Interface**: Deduplication overhead grows with interface count × peer count

### Latency

Discovery latency characteristics:
- **Initial Discovery**: 0-1.6 seconds (depends on beacon timing)
- **Peer Removal**: 22 seconds (timeout duration)
- **Address Change Detection**: 4 seconds (peer job interval)
- **Carrier Loss Detection**: 6.5 seconds (echo timeout)

Data transmission latency is minimal (UDP-based) with no additional protocol overhead beyond standard Reticulum packet processing.

### Resource Usage

- **CPU**: Low - periodic timers and event-driven packet processing
- **Memory**: O(n) where n = number of peers, approximately 200 bytes per peer
- **Network**: Minimal overhead, primarily bounded by peer count
- **Sockets**: 3 per interface (multicast, unicast, data) + 1 shared outbound socket

### MTU and Throughput

- **Hardware MTU**: 1196 bytes (fixed)
- **Effective MTU**: 1196 bytes (no fragmentation)
- **Estimated Bitrate**: 10 Mbps (based on typical LAN speeds)
- **Actual Throughput**: Depends on underlying network hardware and congestion

## Use Cases

### LAN Mesh Networks

Perfect for creating local mesh networks where all nodes can reach each other directly:
- Home/office networks with multiple Reticulum nodes
- IoT device interconnection without central infrastructure
- Ad-hoc networks at events or meetups
- Laboratory or testing environments

### Zero-Configuration Deployment

Ideal when manual configuration is impractical:
- Large numbers of nodes where manual peering is unwieldy
- Dynamic environments with frequent topology changes
- Non-technical users who need simple "plug and play" operation
- Temporary networks that need quick setup

### Multi-Interface Redundancy

Excellent for scenarios requiring high availability:
- Servers with multiple network interfaces
- Mobile nodes transitioning between networks (e.g., Wi-Fi and LTE)
- Critical infrastructure requiring path redundancy
- Bridging between different network segments

### Private Network Isolation

Using group_id for network separation:
- Multiple independent Reticulum networks on shared infrastructure
- Department or project-specific networks within an organization
- Testing networks isolated from production
- Secure enclaves with cryptographic group authentication

### Dynamic Topology Scenarios

Best suited for networks with changing membership:
- Mobile nodes joining and leaving frequently
- Intermittent connectivity (power cycling, roaming)
- Development environments with frequent node restarts
- Networks spanning multiple locations with varying availability

## Network Configuration

### Interface Selection

The Auto Interface automatically discovers and uses all suitable network interfaces. Control which interfaces are used through configuration:

**Allow List** (devices): Only use specified interfaces
```typescript
{
  "devices": ["eth0", "wlan0"]
}
```

**Ignore List** (ignored_devices): Exclude specific interfaces
```typescript
{
  "ignored_devices": ["docker0", "veth*"]
}
```

If neither is specified, all suitable interfaces are used except:
- Loopback (lo0, lo)
- Darwin AWDL/tethering (awdl0, llw0, en5)
- Android system interfaces (dummy0, tun0)

### Group Configuration

Isolate networks using group identifiers:

**Group ID** (group_id): Network identifier (default: "reticulum")
```typescript
{
  "group_id": "myproject"
}
```

Different group IDs create completely isolated networks that ignore each other's discovery beacons.

### Port Configuration

Customize UDP ports if defaults conflict:

**Discovery Port** (discovery_port): Multicast beacon port (default: 29716)
**Data Port** (data_port): Data communication port (default: 42671)

```typescript
{
  "discovery_port": 30000,
  "data_port": 30001
}
```

Note: Unicast discovery port is always discovery_port + 1.

### Multicast Scope

Control multicast propagation range:

**Discovery Scope** (discovery_scope): IPv6 multicast scope
- "link" (default): Link-local, single network segment
- "admin": Administratively scoped
- "site": Site-local scope
- "organisation": Organization scope
- "global": Global scope (use with caution)

**Multicast Address Type** (multicast_address_type):
- "temporary" (default): Temporary multicast addresses
- "permanent": Permanent multicast addresses

```typescript
{
  "discovery_scope": "site",
  "multicast_address_type": "permanent"
}
```

### IPv6 Requirements

The Auto Interface requires IPv6 with link-local addresses:
- All interfaces must have fe80::/10 addresses
- IPv6 must be enabled at the OS level
- Multicast routing must be functional
- No special configuration needed (SLAAC is sufficient)

Modern operating systems typically configure IPv6 link-local addresses automatically.

## Addressing and Routing

### Link-Local IPv6

The Auto Interface exclusively uses IPv6 link-local addresses (fe80::/10):
- No global addressing required
- Works without router configuration
- Naturally scoped to physical network segments
- Automatic address assignment via SLAAC

### Scope Identifiers

IPv6 link-local addresses require zone identifiers (scope) for proper routing:
- Format: `fe80::1234:5678:90ab:cdef%eth0`
- Automatically handled by AutoInterfacePeer
- Cached to avoid repeated formatting
- Critical for multi-homed hosts

### Multicast Addressing

Multicast addresses are derived from group_id:
1. Compute SHA-256 hash of group_id
2. Extract bytes 2-14 (12 bytes)
3. Build address: `ff<type><scope>:0:<hash_bytes>`
4. Default: `ff12:0:...` (temporary, link-local)

This ensures deterministic addressing while avoiding collisions.

### Peer Discovery Addressing

Discovery uses two channels:
- **Multicast**: `ff12:0:...:....` port 29716 - initial discovery broadcasts
- **Unicast**: `fe80::peer_addr%ifname` port 29717 - peer-specific responses

Data transmission uses:
- **Unicast**: `fe80::peer_addr%ifname` port 42671 - all data traffic

### NAT and Firewall Considerations

The Auto Interface works across standard IPv6 network configurations:
- No NAT required (IPv6 end-to-end addressing)
- Firewall must allow UDP ports 29716, 29717, 42671
- Firewall must allow IPv6 multicast (ff02::/16, ff12::/16, etc.)
- Local firewall policies may need adjustment for multicast

## Best Practices

### Configuration

**Use Specific Group IDs**: Always configure a unique group_id for your network to prevent accidental cross-network discovery in shared environments.

**Limit Interfaces**: In complex network environments, explicitly specify which interfaces should participate using the devices whitelist. This prevents unintended discovery on management or storage networks.

**Choose Appropriate Scope**: Use link-local scope for single-segment networks. Use site scope carefully and only when you understand the routing implications.

**Plan Port Usage**: If running multiple Auto Interfaces on the same host (rare), ensure they use different port ranges to avoid conflicts.

### Deployment

**Test IPv6 First**: Verify IPv6 functionality before deploying Auto Interface. Use standard tools (ping6, etc.) to confirm connectivity.

**Monitor Echo Status**: Check logs for multicast echo warnings. Absence of echoes indicates network hardware or firewall issues that will prevent discovery.

**Start Small**: Deploy on 2-3 nodes first to verify discovery and connectivity before scaling to larger networks.

**Document Group IDs**: Maintain a registry of group_id values used in your organization to prevent conflicts.

### Performance

**Peer Count Management**: Keep networks under 50 peers per segment for optimal performance. Use hierarchical designs for larger deployments.

**Interface Count**: Limit to 2-4 interfaces per node unless multi-path redundancy is specifically required.

**Tune Timeouts**: The default 22-second timeout works for most networks. Increase for unreliable links, decrease for faster failure detection (minimum 15 seconds recommended).

**Monitor Resources**: Watch socket descriptor usage on systems with many interfaces or peers.

### Security

**Network Segmentation**: Use group_id as a first layer of security, but don't rely on it alone. It provides isolation, not authentication.

**Firewall Rules**: Configure host firewalls to allow only necessary UDP ports and multicast groups.

**Interface Isolation**: Use ignored_devices to exclude sensitive interfaces (management, storage, etc.) from Auto Interface discovery.

**Monitor Peer List**: Implement application-level monitoring of discovered peers to detect unexpected nodes.

### Troubleshooting

**No Peers Discovered**: Check IPv6 configuration, verify multicast functionality, confirm matching group_id across nodes, check firewall rules.

**Intermittent Connectivity**: Look for multicast echo timeouts in logs, verify network hardware quality, check for IPv6 address conflicts.

**High CPU Usage**: Reduce peer count, check for discovery packet storms, verify deduplication is working.

**Peer Timeouts**: Increase peeringTimeout if network is lossy, check for asymmetric routing, verify bidirectional connectivity.

**Address Change Issues**: Ensure SLAAC is stable, check for DHCP conflicts, verify no manual address manipulation.

### Integration

**With Other Interfaces**: Auto Interface works well alongside TCPClientInterface or other interfaces for hybrid topologies (local mesh + Internet backbone).

**Access Control**: Configure ifac_netname and ifac_netkey for authenticated access control to the interface.

**Rate Limiting**: Set announce_rate_target if integrating with rate-sensitive networks.

**Transport Integration**: Auto Interface integrates seamlessly with Reticulum Transport layer. No special Transport configuration needed.

## Limitations and Constraints

### IPv6 Dependency

- **Requires IPv6**: Auto Interface will not work on IPv4-only networks
- **Link-Local Required**: All interfaces must have fe80::/10 addresses configured
- **Multicast Support**: Network hardware and OS must support IPv6 multicast
- **Workaround**: None - IPv6 is a hard requirement

### Network Topology

- **Single Broadcast Domain**: Discovery is limited to a single network segment (unless multicast routing is configured)
- **No NAT Traversal**: Unlike TCP interfaces, Auto Interface cannot traverse NAT boundaries
- **Flat Topology**: All peers are equal; no hierarchical routing or relay support
- **Workaround**: Use TCPClientInterface or TCPServerInterface for inter-segment connectivity

### Scalability

- **Peer Count**: Performance degrades beyond ~50 peers per segment due to multicast overhead
- **Interface Count**: Deduplication overhead increases with multiple interfaces
- **Discovery Time**: O(1) best case, but average case is ~1.6 seconds
- **Workaround**: Partition into multiple networks using different group_id values

### Platform Support

- **Platform-Specific Filtering**: Some interface types filtered on Darwin (AWDL) and Android
- **Multicast Implementation**: Behavior may vary across operating systems
- **Socket Limits**: OS limits on number of UDP sockets may constrain interface count
- **Workaround**: Test on target platform; adjust interface filters as needed

### Discovery Limitations

- **No Guaranteed Discovery**: Multicast UDP is best-effort; packets may be lost
- **Race Conditions**: Nodes starting simultaneously may miss initial discovery
- **Timing Dependent**: Discovery timing windows depend on announce interval
- **Workaround**: Reverse announce mechanism provides eventual bidirectional discovery

### Resource Usage

- **Socket Count**: 3 sockets per interface (multicast, unicast, data) can exhaust file descriptors
- **Memory**: Deque size and peer tracking consumes memory proportional to peer count
- **CPU**: Packet hashing for deduplication adds CPU overhead
- **Workaround**: Limit interface count and peer count; adjust deque parameters

### Security Considerations

- **Group ID Not Secure**: Hash-based authentication is not cryptographically strong
- **Replay Attacks**: Discovery protocol vulnerable to replay of valid beacons
- **Eavesdropping**: All discovery traffic visible to network observers
- **Workaround**: Use ifac_netkey for cryptographic authentication; deploy on trusted networks

## See Also

- [Auto Interface Reference](Interface_Auto_Reference.md) - Detailed API documentation
- [Interface Base Reference](Interface_Base_Reference.md) - Common interface functionality
- [TCP Interface Summary](Interface_TCP_Summary.md) - Internet-scale connectivity
- [UDP Interface Summary](Interface_UDP_Summary.md) - Direct UDP peering
- [Transport Summary](Transport_Summary.md) - Packet routing and forwarding
- [Reticulum Summary](Reticulum_Summary.md) - Overall system architecture
