# Transport API Reference

## Overview

The **Transport** class is the core routing and forwarding layer of Reticulum Network Stack. It manages packet routing, path discovery, link establishment, and network topology maintenance. Transport operates as a singleton service that coordinates all network communication.

**Module:** `src/Transport.ts`  
**Pattern:** Singleton  
**Initialization:** `Transport.start(reticulum)`

---

## Table of Contents

1. [Initialization & Lifecycle](#initialization--lifecycle)
2. [Constants](#constants)
3. [Enumerations](#enumerations)
4. [Instance Properties](#instance-properties)
5. [Public Methods](#public-methods)
6. [Table Structures](#table-structures)
7. [Background Services](#background-services)
8. [Packet Processing](#packet-processing)
9. [Remote Management](#remote-management)
10. [Utility Functions](#utility-functions)
11. [Usage Examples](#usage-examples)

---

## Initialization & Lifecycle

### Static Methods

#### `Transport.start(reticulum: Reticulum): Transport`

Initializes and starts the Transport system singleton.

**Parameters:**
- `reticulum` - The Reticulum instance providing configuration

**Returns:** The Transport singleton instance

**Throws:** Error if initialization fails

**Example:**
```typescript
const reticulum = new Reticulum();
const transport = Transport.start(reticulum);
```

**Process Flow:**

![Transport Lifecycle](Transport_Reference/transport_lifecycle.png)

---

#### `Transport.stop(): void`

Stops the Transport system and cleans up resources.

**Effects:**
- Signals background loops to stop (`loopsShouldStop = true`)
- Persists routing tables to storage
- Clears singleton instance

**Example:**
```typescript
Transport.stop();
```

---

#### `Transport.getInstance(): Transport`

Retrieves the Transport singleton instance.

**Returns:** The Transport instance

**Throws:** Error if Transport has not been initialized with `start()`

**Example:**
```typescript
const transport = Transport.getInstance();
```

---

## Constants

All timing and limit constants are `static readonly` properties:

### Timing Constants

| Constant | Value | Description |
|----------|-------|-------------|
| `JOB_INTERVAL` | 0.25 | Main maintenance loop interval (seconds) |
| `ANNOUNCES_CHECK_INTERVAL` | 1.0 | Announce retransmit processing interval |
| `LINKS_CHECK_INTERVAL` | 1.0 | Link status check interval |
| `RECEIPTS_CHECK_INTERVAL` | 1.0 | Receipt timeout check interval |
| `TABLES_CULL_INTERVAL` | 5.0 | Expired entry cleanup interval |
| `INTERFACE_JOBS_INTERVAL` | 5.0 | Interface-specific maintenance interval |
| `PENDING_PRS_CHECK_INTERVAL` | 30.0 | Pending path request check interval |
| `CACHE_CLEAN_INTERVAL` | 300.0 | Packet cache cleanup interval (5 minutes) |

### Path Expiration Constants

| Constant | Value | Description |
|----------|-------|-------------|
| `PATHFINDER_E` | 604800 | General path expiration (7 days) |
| `AP_PATH_TIME` | 86400 | Access Point path expiration (24 hours) |
| `ROAMING_PATH_TIME` | 21600 | Roaming path expiration (6 hours) |
| `DESTINATION_TIMEOUT` | 604800 | Unused destination cleanup (7 days) |
| `REVERSE_TIMEOUT` | 480 | Reverse path expiration (8 minutes) |
| `LINK_TIMEOUT` | `Link.STALE_TIME * 1.25` | Link staleness timeout |

### Pathfinding Constants

| Constant | Value | Description |
|----------|-------|-------------|
| `PATHFINDER_M` | 128 | Maximum hop count |
| `PATHFINDER_R` | 1 | Announce retransmit attempts |
| `PATHFINDER_G` | 5 | Base delay between retransmits (seconds) |
| `PATHFINDER_RW` | 0.5 | Random jitter window (seconds) |
| `PATH_REQUEST_TIMEOUT` | 15 | Path request response timeout |
| `PATH_REQUEST_GRACE` | 0.4 | Grace period multiplier |
| `PATH_REQUEST_RG` | 1.5 | Request grace multiplier (roaming) |
| `PATH_REQUEST_MI` | 20 | Minimum interval between requests |

### Limit Constants

| Constant | Value | Description |
|----------|-------|-------------|
| `MAX_RECEIPTS` | 1024 | Maximum concurrent packet receipts |
| `MAX_PR_TAGS` | 32000 | Maximum path request tags |
| `MAX_RANDOM_BLOBS` | 64 | Maximum random blobs per destination (memory) |
| `PERSIST_RANDOM_BLOBS` | 32 | Maximum random blobs to persist (storage) |
| `MAX_RATE_TIMESTAMPS` | 16 | Maximum timestamps for rate limiting |
| `HASHLIST_MAXSIZE` | 1000000 | Maximum packet hashes for duplicate detection |
| `LOCAL_CLIENT_CACHE_MAXSIZE` | 512 | Maximum local client signal quality cache entries |
| `LOCAL_REBROADCASTS_MAX` | 2 | Maximum local announce rebroadcasts |

### Other Constants

| Constant | Value | Description |
|----------|-------|-------------|
| `APP_NAME` | "rnstransport" | Application namespace for transport destinations |
| `types` | `[BROADCAST, TRANSPORT, RELAY, TUNNEL]` | Valid transport types |

---

## Enumerations

### `TransportType`

Packet transport modes:

```typescript
enum TransportType {
  BROADCAST = 0x00,  // Broadcast to all interfaces
  TRANSPORT = 0x01,  // Multi-hop transport
  RELAY = 0x02,      // Relay mode (deprecated)
  TUNNEL = 0x03      // Tunnel transport
}
```

### `PathState`

Destination reachability states:

```typescript
enum PathState {
  UNKNOWN = 0x00,        // Reachability unknown
  UNRESPONSIVE = 0x01,   // Destination not responding
  RESPONSIVE = 0x02      // Destination responding
}
```

### `Reachability`

Destination accessibility:

```typescript
enum Reachability {
  UNREACHABLE = 0x00,  // No known path
  DIRECT = 0x01,       // Directly reachable (0-1 hops)
  TRANSPORT = 0x02     // Reachable via transport (multi-hop)
}
```

### Table Index Enumerations

#### `PathTableIndex`

Path table entry indices:

```typescript
enum PathTableIndex {
  TIMESTAMP = 0,  // Last update timestamp
  NEXT_HOP = 1,   // Next transport node (10 bytes)
  HOPS = 2,       // Hop count
  EXPIRES = 3,    // Expiration timestamp
  RANDBLOBS = 4,  // Random blobs for timebase
  RVCD_IF = 5,    // Receiving interface
  PACKET = 6      // Cached announce packet
}
```

#### Other Index Enums

- `RevTblIndex` - Reverse table entry indices
- `AnnTblIndex` - Announce table entry indices
- `LinkTblIndex` - Link table entry indices
- `TunTblIndex` - Tunnel table entry indices

---

## Instance Properties

### Routing Tables

| Property | Type | Description |
|----------|------|-------------|
| `pathTable` | `Map<Buffer, any>` | Known paths to destinations (dest_hash → path_entry) |
| `linkTable` | `Map<Buffer, any>` | Active link routing state (link_id → link_entry) |
| `announceTable` | `Map<Buffer, any>` | Pending announce retransmissions (dest_hash → announce_entry) |
| `reverseTable` | `Map<Buffer, any>` | Return paths for proofs (packet_hash → reverse_entry) |
| `tunnels` | `Map<Buffer, any>` | Active tunnels (tunnel_id → tunnel_entry) |
| `announceRateTable` | `Map<Buffer, any>` | Rate limiting data for announces |
| `heldAnnounces` | `Map<Buffer, any>` | Announces held during path discovery |

### Network Components

| Property | Type | Description |
|----------|------|-------------|
| `interfaces` | `Interface[]` | All registered network interfaces |
| `destinations` | `Destination[]` | All local destinations |
| `activeLinks` | `Link[]` | Fully established links |
| `pendingLinks` | `Link[]` | Links being established |
| `controlDestinations` | `Destination[]` | Transport control destinations |
| `controlHashes` | `Buffer[]` | Hashes of control destinations |

### Special Destinations

| Property | Type | Description |
|----------|------|-------------|
| `pathRequestDestination` | `Destination` | Receives path request packets |
| `tunnelSynthesizeDestination` | `Destination` | Receives tunnel establishment packets |
| `remoteManagementDestination` | `Destination` | Handles remote management requests |
| `probeDestination` | `Destination` | Network diagnostics destination (optional) |

### Packet Processing

| Property | Type | Description |
|----------|------|-------------|
| `inboundQueue` | `Array<{raw: Buffer, iface: Interface}>` | FIFO queue of incoming packets |
| `processingInbound` | `boolean` | Flag indicating queue processor is running |
| `packetHashlist` | `Set<Buffer>` | Current packet hashes (duplicate detection) |
| `packetHashlistPrev` | `Set<Buffer>` | Previous packet hashlist (double-buffering) |
| `receipts` | `PacketReceipt[]` | Pending packet receipts |

### Path Requests

| Property | Type | Description |
|----------|------|-------------|
| `pathRequests` | `Map<Buffer, any>` | Outstanding path requests |
| `discoveryPathRequests` | `Map<Buffer, any>` | Discovery path requests |
| `discoveryPrTags` | `Buffer[]` | Discovery path request tags |
| `pendingLocalPathRequests` | `{ [key: string]: any }` | Local client path requests |

### Local Client Support

| Property | Type | Description |
|----------|------|-------------|
| `localClientInterfaces` | `any[]` | Interfaces to local client applications |
| `localClientRssiCache` | `any[]` | Cached RSSI values (512 max) |
| `localClientSnrCache` | `any[]` | Cached SNR values (512 max) |
| `localClientQCache` | `any[]` | Cached link quality values (512 max) |

### State & Statistics

| Property | Type | Description |
|----------|------|-------------|
| `identity` | `Identity` | Transport instance identity |
| `pathStates` | `Map<Buffer, PathState>` | Destination reachability states |
| `announceHandlers` | `AnnounceHandler[]` | Registered announce callbacks |
| `remoteManagementAllowed` | `Buffer[]` | Authorized management identity hashes |
| `trafficRxb` | `number` | Total bytes received |
| `trafficTxb` | `number` | Total bytes transmitted |
| `speedRx` | `number` | Current receive speed (bytes/sec) |
| `speedTx` | `number` | Current transmit speed (bytes/sec) |

### Configuration

| Property | Type | Description |
|----------|------|-------------|
| `storagepath` | `string` | Path to persistent storage directory |
| `cachepath` | `string` | Path to cache directory |
| `isConnectedToSharedInstance` | `boolean` | Connected to shared Reticulum instance |
| `loopsShouldStop` | `boolean` | Signal for background loops to stop |

### Timing State

| Property | Type | Description |
|----------|------|-------------|
| `startTime` | `number` | Unix timestamp when started |
| `linksLastChecked` | `number` | Last link status check time |
| `receiptsLastChecked` | `number` | Last receipt check time |
| `announcesLastChecked` | `number` | Last announce retransmit check time |
| `tablesLastCulled` | `number` | Last table cleanup time |
| `interfaceLastJobs` | `number` | Last interface jobs time |
| `pendingPrsLastChecked` | `number` | Last pending path request check time |
| `cacheLastCleaned` | `number` | Last cache cleanup time |

---

## Public Methods

### Destination Management

#### `registerDestination(destination: Destination): void`

Registers a local destination with Transport for routing.

**Parameters:**
- `destination` - The Destination instance to register

**Effects:**
- Adds destination to `destinations` array
- Makes destination reachable by other nodes
- Destination can receive packets

**Example:**
```typescript
const destination = new Destination(
  identity, Direction.IN, DestinationType.SINGLE,
  "myapp", "service"
);
transport.registerDestination(destination);
```

---

#### `deregisterDestination(destination: Destination): void`

Unregisters a destination from Transport.

**Parameters:**
- `destination` - The Destination instance to remove

**Effects:**
- Removes destination from `destinations` array
- Destination will no longer receive packets
- Existing paths to destination remain valid until expiry

**Example:**
```typescript
transport.deregisterDestination(destination);
```

---

### Announce Handlers

#### `registerAnnounceHandler(handler: AnnounceHandler): void`

Registers a callback for processing received announces.

**Parameters:**
- `handler` - Object implementing `AnnounceHandler` interface

**Handler Interface:**
```typescript
interface AnnounceHandler {
  aspect_filter?: string;  // Optional aspect filter
  receive_path_responses?: boolean;  // Receive path response announces
  received_announce: (
    destination_hash: Buffer,
    announced_identity: Identity,
    app_data?: Buffer,
    packet_hash?: Buffer,
    is_path_response?: boolean
  ) => void;
}
```

**Example:**
```typescript
transport.registerAnnounceHandler({
  aspect_filter: "myapp.service",
  received_announce: (dest_hash, identity, app_data) => {
    console.log("Received announce from:", identity);
  }
});
```

---

#### `deregisterAnnounceHandler(handler: AnnounceHandler): void`

Removes a previously registered announce handler.

**Parameters:**
- `handler` - The handler to remove

---

### Path Management

#### `hasPath(destinationHash: Buffer): boolean`

Checks if a path exists to a destination.

**Parameters:**
- `destinationHash` - The destination hash (10 or 16 bytes)

**Returns:** `true` if path exists and hasn't expired, `false` otherwise

**Example:**
```typescript
if (transport.hasPath(destHash)) {
  console.log("Path available");
}
```

---

#### `requestPath(destinationHash: Buffer, onInterface?: Interface, tag?: Buffer, recursive?: boolean): void`

Requests a path to a destination.

**Parameters:**
- `destinationHash` - The destination hash to find
- `onInterface` - Optional specific interface to use
- `tag` - Optional tag for tracking request
- `recursive` - Whether to allow recursive path requests (default: false)

**Effects:**
- Broadcasts PATH_REQUEST packet
- Enforces minimum interval between requests (PATH_REQUEST_MI)
- Tracks request in `pathRequests` table
- Triggers announce callbacks when path found

**Example:**
```typescript
transport.requestPath(destinationHash);
// Wait for announce handler callback with path
```

**Flow:**

![Path Discovery](Transport_Reference/path_discovery.png)

---

#### `expirePath(destinationHash: Buffer): boolean`

Manually expires a path to force rediscovery.

**Parameters:**
- `destinationHash` - The destination hash

**Returns:** `true` if path was expired, `false` if no path existed

**Effects:**
- Removes path from `pathTable`
- Removes associated tunnel paths
- Forces fresh path discovery on next use

**Example:**
```typescript
if (transport.expirePath(destHash)) {
  console.log("Path expired, will rediscover");
}
```

---

### Packet Processing

#### `inbound(raw: Buffer, iface: Interface): void`

Receives a raw packet from an interface for processing.

**Parameters:**
- `raw` - Raw packet data
- `iface` - Interface that received the packet

**Effects:**
- Adds packet to `inboundQueue`
- Triggers queue processing if not already running
- Asynchronous processing prevents blocking

**Example:**
```typescript
// Usually called by interface implementation
transport.inbound(packetData, interface);
```

**Flow:**

![Inbound Processing](Transport_Reference/inbound_processing.png)

---

### Tunnel Management

#### `synthesizeTunnel(iface: Interface): void`

Creates a tunnel destination for an interface.

**Parameters:**
- `iface` - The interface to create tunnel for

**Effects:**
- Creates PLAIN destination at `rnstransport/tunnel`
- Auto-announces tunnel availability
- Enables multi-hop tunneling through this node

**Example:**
```typescript
transport.synthesizeTunnel(interface);
```

---

### Cache Management

#### `cleanCache(): void`

Cleans expired entries from packet cache.

**Effects:**
- Calls `cleanAnnounceCache()`
- Removes old cached packets
- Enforces cache size limits

---

#### `cleanAnnounceCache(): void`

Cleans the announce packet cache.

**Effects:**
- Removes announces older than DESTINATION_TIMEOUT
- Frees memory from cached announce packets

---

### Request Caching

#### `async cacheRequestPacket(packet: Packet): Promise<boolean>`

Caches a packet awaiting path discovery.

**Parameters:**
- `packet` - The packet to cache

**Returns:** Promise resolving to `true` if cached, `false` if not

**Effects:**
- Stores packet in cache directory
- Associates with destination hash
- Used for automatic transmission after path discovery

---

#### `async cacheRequest(packetHash: Buffer, destination: Destination): Promise<void>`

Associates a cached packet with a destination.

**Parameters:**
- `packetHash` - Hash of cached packet
- `destination` - Destination to associate with

---

### Data Persistence

#### `async savePathTable(): Promise<void>`

Persists path table to storage.

**Effects:**
- Serializes `pathTable` to msgpack format
- Saves to `{storagepath}/destination_table`
- Prevents concurrent saves with flag

**Example:**
```typescript
await transport.savePathTable();
```

---

#### `async saveTunnelTable(): Promise<void>`

Persists tunnel table to storage.

**Effects:**
- Serializes `tunnels` to msgpack format
- Saves to `{storagepath}/tunnels`
- Includes all tunnel paths

---

#### `async savePacketHashlist(): Promise<void>`

Persists packet hashlist for duplicate detection.

**Effects:**
- Serializes `packetHashlist` to msgpack format
- Saves to `{storagepath}/packet_hashlist`
- Used across restarts

---

#### `async persistData(): Promise<void>`

Persists all transport data to storage.

**Effects:**
- Saves path table, tunnel table, and packet hashlist in parallel
- Called automatically on shutdown

**Example:**
```typescript
await transport.persistData();
```

---

### Internal Methods

#### `prioritizeInterfaces(): void`

Sorts interfaces by bitrate (highest first).

**Effects:**
- Reorders `interfaces` array
- Affects interface selection for packet transmission

---

#### `jobs(): void`

Main maintenance loop (self-scheduling, runs every 250ms).

**Tasks:**
- Link status checking
- Receipt timeout processing
- Announce retransmission
- Table expiry cleanup
- Cache cleaning

See [Background Services](#background-services) for details.

---

#### `async processInboundQueue(): Promise<void>`

Processes queued inbound packets.

**Effects:**
- Dequeues packets FIFO
- Calls `processInboundPacket()` for each
- Prevents concurrent execution with flag

---

#### `processInboundPacket(raw: Buffer, iface: Interface): void`

Processes a single inbound packet.

**Effects:**
- Duplicate detection
- Signal quality caching
- Destination delivery
- Routing decisions
- Announce processing
- Link forwarding

See [Packet Processing](#packet-processing) for details.

---

## Table Structures

All routing tables use specific entry structures for consistency:

![Table Structures](Transport_Reference/table_structures.png)

### Path Table

**Key:** Destination hash (Buffer)  
**Value:** Array with indices from `PathTableIndex`:

```typescript
[
  timestamp,      // [0] Last update time (seconds)
  next_hop,       // [1] Next hop address (10 bytes)
  hops,           // [2] Hop count (number)
  expires,        // [3] Expiration time (seconds)
  randblobs,      // [4] Array of random blobs
  interface,      // [5] Receiving interface
  packet_hash     // [6] Cached announce packet hash
]
```

**Purpose:** Primary routing table mapping destinations to next hops

**Expiry:**
- Access Point paths: 24 hours
- Roaming paths: 6 hours
- Standard paths: 7 days

---

### Link Table

**Key:** Link ID (Buffer)  
**Value:** Array with indices from `LinkTblIndex`:

```typescript
[
  timestamp,              // [0] Last activity time
  next_hop_transport_id,  // [1] Next hop transport ID
  next_hop_interface,     // [2] Next hop interface
  remaining_hops,         // [3] Remaining hops
  rcvd_interface,         // [4] Received interface
  hops,                   // [5] Total hops
  dest_hash,              // [6] Destination hash
  validated,              // [7] Validation state (boolean)
  proof_timeout           // [8] Proof timeout value
]
```

**Purpose:** Routes packets through established link chains

**Expiry:** After Link.STALE_TIME × 1.25

---

### Announce Table

**Key:** Destination hash (Buffer)  
**Value:** Array with indices from `AnnTblIndex`:

```typescript
[
  timestamp,            // [0] First received time
  retrans_timeout,      // [1] Next retransmit time
  retries,              // [2] Retry count
  rcvd_interface,       // [3] Receiving interface
  hops,                 // [4] Hop count
  packet,               // [5] Raw packet data
  local_rebroadcast,    // [6] Local rebroadcast count
  block_rebroadcast,    // [7] Block flag (boolean)
  attached_interface    // [8] Output interface
]
```

**Purpose:** Manages pending announce retransmissions

**Expiry:** After `PATHFINDER_R` retries

---

### Reverse Table

**Key:** Packet hash (Buffer)  
**Value:** Array with indices from `RevTblIndex`:

```typescript
[
  rcvd_interface,   // [0] Interface packet received on
  outb_interface,   // [1] Interface for return path
  timestamp         // [2] Entry creation time
]
```

**Purpose:** Return paths for proof packets

**Expiry:** 8 minutes

---

### Tunnel Table

**Key:** Tunnel ID (Buffer)  
**Value:** Array with indices from `TunTblIndex`:

```typescript
[
  tunnel_id,    // [0] Tunnel identifier (redundant with key)
  interface,    // [1] Tunnel interface
  paths,        // [2] Map of paths through tunnel
  expires       // [3] Tunnel expiration time
]
```

**Purpose:** Active tunnel connections with associated paths

**Expiry:** Based on interface configuration

---

## Background Services

Transport runs two self-scheduling background loops:

### jobs() - Main Maintenance Loop

**Interval:** 250ms (`JOB_INTERVAL`)  
**Pattern:** Self-scheduling (schedules next execution after completion)

![Maintenance Jobs](Transport_Reference/maintenance_jobs.png)

**Tasks:**

1. **Link Status (every 1s)**
   - Remove closed links from `pendingLinks`
   - Remove closed links from `activeLinks`

2. **Receipt Processing (every 1s)**
   - Cull oldest receipts if count > `MAX_RECEIPTS`
   - Remove completed/failed receipts

3. **Announce Retransmission (every 1s)**
   - Check announces needing retransmit
   - Apply jitter to avoid collisions
   - Remove announces exceeding max retries

4. **Pending Path Requests (every 30s)**
   - Clean up expired path requests
   - Enforce `MAX_PR_TAGS` limit

5. **Table Culling (every 5s)**
   - Remove expired path entries
   - Remove expired reverse entries
   - Remove expired link entries
   - Remove expired tunnels

6. **Interface Jobs (every 5s)**
   - Interface-specific maintenance

7. **Cache Cleaning (every 5 minutes)**
   - Clean announce cache
   - Cull packet hashlist

**Implementation:**
```typescript
jobs(): void {
  try {
    // Perform maintenance tasks
  } catch (e) {
    rnsLog(`Error in jobs: ${e.message}`, LogLevel.ERROR);
  } finally {
    if (!this.loopsShouldStop) {
      setTimeout(() => this.jobs(), Transport.JOB_INTERVAL * 1000);
    }
  }
}
```

---

### countTraffic() - Traffic Statistics

**Interval:** 1 second  
**Pattern:** Self-scheduling

**Tasks:**
- Aggregate RX/TX bytes from all interfaces
- Calculate current speeds (`speedRx`, `speedTx`)
- Update `trafficRxb` and `trafficTxb` totals

**Implementation:**
```typescript
private countTraffic(): void {
  try {
    // Calculate traffic statistics
  } finally {
    if (!this.loopsShouldStop) {
      setTimeout(() => this.countTraffic(), 1000);
    }
  }
}
```

---

## Packet Processing

### Inbound Packet Flow

![Packet Processing](Transport_Reference/packet_processing.png)

**Steps:**

1. **Queue Reception**
   - Interface calls `inbound(raw, iface)`
   - Packet added to `inboundQueue`
   - Queue processor triggered

2. **Duplicate Detection**
   - Check `packetHashlist` and `packetHashlistPrev`
   - Drop if duplicate

3. **Signal Quality Caching**
   - Cache RSSI from `iface.r_stat_rssi`
   - Cache SNR from `iface.r_stat_snr`
   - Cache Q from `iface.r_stat_q`
   - Limited to 512 entries per cache (FIFO)

4. **Hop Count Adjustment**
   - Decrement hops for local client interfaces
   - Accounts for shared instance connections

5. **Destination Check**
   - If for local destination: deliver and stop
   - If for control destination (path_request, etc.): handle and stop

6. **Hop Limit Check**
   - Drop if hops > `PATHFINDER_M` (128)

7. **Type-Specific Processing**

   **ANNOUNCE:**
   - Validate signature
   - Check rate limits
   - Update path table if better path
   - Schedule retransmit if eligible

   **LINKREQUEST:**
   - Check link table for routing
   - Forward via next hop interface
   - Create/update link table entry

   **DATA:**
   - Look up path in `pathTable`
   - Forward to next hop
   - Update reverse table for return path

   **PROOF:**
   - Look up reverse path in `reverseTable`
   - Deliver to original sender
   - Match with pending receipt

---

### Announce Processing

![Announce Propagation](Transport_Reference/announce_propagation.png)

**Validation:**
1. Verify signature with announced identity
2. Check packet structure and size
3. Validate random blobs (timebase)

**Rate Limiting:**
- Track timestamps in `announceRateTable`
- Calculate recent announce rate
- Block if rate exceeds threshold
- Store up to `MAX_RATE_TIMESTAMPS` (16) per destination

**Path Table Update:**
- Update if first announce or shorter path
- Ignore if worse than existing path
- Store interface, hop count, random blobs

**Retransmit Decision:**
- Add to `announceTable` if eligible
- Limit local rebroadcasts to `LOCAL_REBROADCASTS_MAX` (2)
- Apply jitter (`PATHFINDER_RW`) to avoid collisions

---

### Link Establishment

![Link Establishment](Transport_Reference/link_establishment.png)

**Initiator Side:**
1. Create `Link` instance
2. Generate unique link ID
3. Add to `pendingLinks`
4. Send LINKREQUEST packet
5. Wait for PROOF response
6. Move to `activeLinks` on establishment

**Responder Side:**
1. Receive LINKREQUEST
2. Validate signature
3. Create `Link` instance
4. Send PROOF (LRPROOF type)

**Transport Role:**
1. Create link table entry on first LINKREQUEST
2. Forward subsequent packets via link table
3. Route PROOF back via link table
4. Adjust timeout based on hops and interface speed

**Timeout Calculation:**
```typescript
// Base timeout per hop
const perHopTimeout = 6; // seconds

// Extra time for slow interfaces (e.g., LoRa)
const slowMargin = (bitrate < 10000) ? hops * 5 : 0;

// Transmission time based on bitrate
const txTime = (1 / bitrate) * 8 * MTU;

// Total timeout
const timeout = (perHopTimeout * hops) + slowMargin + txTime;
```

---

## Remote Management

Transport provides a remote management API for monitoring and control:

![Remote Management](Transport_Reference/remote_management.png)

### Access Control

**Property:** `remoteManagementAllowed: Buffer[]`

Contains identity hashes authorized to access remote management.

**Configuration:**
```typescript
// In Reticulum initialization
if (config.remote_management_allowed) {
  transport.remoteManagementAllowed = config.remote_management_allowed;
}
```

---

### Remote Management Destination

**Type:** LINK destination  
**Path:** `rnstransport/management/remote`

**Request Handlers:**

#### `/status` Handler

Returns transport and interface statistics.

**Request Data:**
- `[includeLinks]` - Boolean to include link counts

**Response Structure:**
```typescript
{
  interfaces: [
    {
      name: string,
      status: boolean,
      mode: string,
      clients: number,
      rxb: number,
      txb: number,
      bitrate: number,
      incoming_announce_frequency: number,
      outgoing_announce_frequency: number,
      held_announces: number
    },
    // ... more interfaces
  ],
  links?: {  // Optional if includeLinks=true
    active: number,
    pending: number
  }
}
```

---

#### `/path` Handler

Returns path table or announce rate table.

**Request Data:**
```typescript
[
  mode,              // "table" or "rates"
  destination_hash?, // Optional filter
  max_hops?          // Optional hop limit
]
```

**Mode: "table"**

Returns path table entries:

```typescript
{
  paths: [
    {
      hash: Buffer,
      timestamp: number,
      next_hop: Buffer,
      hops: number,
      expires: number,
      interface: string,
      interface_hash: Buffer,
      state: number  // PathState enum
    },
    // ... more paths
  ]
}
```

**Mode: "rates"**

Returns announce rate limiting data:

```typescript
{
  rates: [
    {
      hash: Buffer,
      violations: number,
      blocked_until: number,
      timestamps: number[],
      recent_rate: number  // announces per hour
    },
    // ... more entries
  ]
}
```

---

### Usage Example

```typescript
// On remote admin node
const managementDest = new Destination(
  identity, Direction.OUT, DestinationType.LINK,
  "rnstransport", "management", "remote"
);

// Request status
const statusRequest = managementDest.request(
  "/status",
  Buffer.from(JSON.stringify([true])),  // Include links
  (response) => {
    const status = JSON.parse(response.toString());
    console.log("Active links:", status.links.active);
    console.log("Interfaces:", status.interfaces.length);
  }
);

// Request path table
const pathRequest = managementDest.request(
  "/path",
  Buffer.from(JSON.stringify(["table"])),
  (response) => {
    const data = JSON.parse(response.toString());
    console.log("Known paths:", data.paths.length);
  }
);
```

---

## Utility Functions

Module-level utility functions for timebase calculation:

### `timebaseFromRandomBlob(randomBlob: Buffer): number`

Extracts timestamp from a random blob.

**Parameters:**
- `randomBlob` - Random blob buffer

**Returns:** Timestamp in seconds since epoch

**Format:**
- Random blobs contain 10 bytes
- Bytes 5-9 (5 bytes) encode the timestamp
- Big-endian unsigned 40-bit integer

**Example:**
```typescript
const timestamp = timebaseFromRandomBlob(blob);
```

---

### `timebaseFromRandomBlobs(randomBlobs: Buffer[]): number`

Finds the most recent timestamp among multiple random blobs.

**Parameters:**
- `randomBlobs` - Array of random blob buffers

**Returns:** Maximum timestamp found

**Usage:**
Used to determine announce emission time when multiple random blobs are present (freshness verification).

**Example:**
```typescript
const emissionTime = timebaseFromRandomBlobs(pathEntry[PathTableIndex.RANDBLOBS]);
```

---

## Usage Examples

### Basic Initialization

```typescript
import { Reticulum } from './Reticulum';
import { Transport } from './Transport';

// Initialize Reticulum
const reticulum = new Reticulum();

// Start Transport
const transport = Transport.start(reticulum);

// Access singleton later
const t = Transport.getInstance();
```

---

### Creating and Registering a Destination

```typescript
import { Destination, Direction, DestinationType } from './Destination';
import { Identity } from './Identity';

// Create identity
const identity = new Identity();

// Create destination
const destination = new Destination(
  identity,
  Direction.IN,
  DestinationType.SINGLE,
  "myapp",
  "service"
);

// Register with transport
const transport = Transport.getInstance();
transport.registerDestination(destination);

// Destination is now reachable by other nodes
```

---

### Handling Announces

```typescript
const transport = Transport.getInstance();

// Register announce handler
const handler = {
  aspect_filter: "myapp.service",
  received_announce: (destHash, identity, appData) => {
    console.log("Discovered service:", destHash.toString('hex'));
    console.log("Identity:", identity);
    
    if (appData) {
      console.log("App data:", appData.toString());
    }
    
    // Now we have a path to this destination
    if (transport.hasPath(destHash)) {
      console.log("Path available, can send data");
    }
  }
};

transport.registerAnnounceHandler(handler);

// Clean up when done
// transport.deregisterAnnounceHandler(handler);
```

---

### Requesting a Path

```typescript
const transport = Transport.getInstance();

// Request path to destination
const destinationHash = Buffer.from('...'); // 10 or 16 bytes

if (!transport.hasPath(destinationHash)) {
  console.log("No path, requesting...");
  
  transport.requestPath(destinationHash);
  
  // Wait for announce handler to be called with path
  // Or set up announce handler before requesting:
  transport.registerAnnounceHandler({
    received_announce: (destHash, identity) => {
      if (destHash.equals(destinationHash)) {
        console.log("Path discovered!");
        // Now can send data
      }
    }
  });
}
```

---

### Creating a Tunnel

```typescript
const transport = Transport.getInstance();
const interface = /* your interface instance */;

// Enable tunneling through this node
transport.synthesizeTunnel(interface);

// Tunnel destination is auto-announced
// Other nodes can now route through this tunnel
```

---

### Monitoring Traffic

```typescript
const transport = Transport.getInstance();

// Traffic statistics updated every second by countTraffic()
setInterval(() => {
  console.log(`RX: ${transport.trafficRxb} bytes total`);
  console.log(`TX: ${transport.trafficTxb} bytes total`);
  console.log(`Speed RX: ${transport.speedRx} B/s`);
  console.log(`Speed TX: ${transport.speedTx} B/s`);
}, 5000);
```

---

### Persisting Data

```typescript
const transport = Transport.getInstance();

// Manual persist (usually automatic on shutdown)
await transport.persistData();

// Or persist specific tables
await transport.savePathTable();
await transport.saveTunnelTable();
await transport.savePacketHashlist();
```

---

### Checking Path State

```typescript
const transport = Transport.getInstance();
const destHash = Buffer.from('...');

// Check if path exists
if (transport.hasPath(destHash)) {
  console.log("Path exists");
  
  // Get path state
  const state = transport.pathStates.get(destHash);
  if (state === PathState.RESPONSIVE) {
    console.log("Destination is responsive");
  }
}

// Expire a path manually
if (transport.expirePath(destHash)) {
  console.log("Path expired, will rediscover");
}
```

---

### Accessing Path Table

```typescript
const transport = Transport.getInstance();

// Iterate path table
for (const [destHash, pathEntry] of transport.pathTable) {
  const timestamp = pathEntry[PathTableIndex.TIMESTAMP];
  const hops = pathEntry[PathTableIndex.HOPS];
  const expires = pathEntry[PathTableIndex.EXPIRES];
  const iface = pathEntry[PathTableIndex.RVCD_IF];
  
  console.log(`Destination: ${destHash.toString('hex')}`);
  console.log(`  Hops: ${hops}`);
  console.log(`  Interface: ${iface.name}`);
  console.log(`  Expires: ${new Date(expires * 1000)}`);
}
```

---

### Working with Links

```typescript
const transport = Transport.getInstance();

// Check active links
console.log(`Active links: ${transport.activeLinks.length}`);
console.log(`Pending links: ${transport.pendingLinks.length}`);

// Iterate active links
for (const link of transport.activeLinks) {
  console.log(`Link: ${link.linkId.toString('hex')}`);
  console.log(`  Status: ${link.status}`);
  console.log(`  Destination: ${link.destination}`);
}
```

---

### Shutdown

```typescript
// Gracefully stop Transport
Transport.stop();

// This will:
// - Stop background loops
// - Persist all data to storage
// - Clear singleton instance
```

---

## Best Practices

1. **Always initialize Transport with `start()`** before any operations
2. **Register destinations** after Transport initialization
3. **Use announce handlers** for path discovery notifications
4. **Check path availability** with `hasPath()` before sending
5. **Request paths explicitly** if needed for immediate communication
6. **Monitor link state** for established connections
7. **Call `stop()`** on shutdown for clean persistence
8. **Use remote management** for production monitoring
9. **Configure rate limits** to prevent announce flooding
10. **Cache signal quality** for local clients when needed

---

## Threading & Concurrency

Transport uses several strategies for safe concurrency:

**Self-Scheduling Loops:**
- `jobs()` and `countTraffic()` schedule themselves after completion
- Prevents overlapping executions
- Graceful shutdown via `loopsShouldStop` flag

**Processing Flags:**
- `processingInbound` prevents concurrent queue processing
- `savingPathTable`, `savingTunnelTable`, `savingPacketHashlist` prevent concurrent saves

**Queue Pattern:**
- `inboundQueue` buffers packets for serial processing
- Prevents packet processing race conditions

**Async Persistence:**
- All save operations return Promises
- Can be awaited for coordinated shutdown

---

## Performance Considerations

**Memory Usage:**
- Packet hashlist limited to 1,000,000 entries (double-buffered)
- Receipt list limited to 1,024 entries
- Signal quality caches limited to 512 entries
- Random blobs limited to 64 in memory, 32 persisted

**Timing:**
- Main loop runs at 250ms (4 Hz)
- Most checks run at 1-5 second intervals
- Path expiry checks every 5 seconds

**Storage:**
- Path table persisted on changes
- Tunnel table persisted on changes
- Packet hashlist persisted on changes
- All using msgpack for efficient serialization

**Network:**
- Interface prioritization by bitrate
- Announce rate limiting per destination
- Adaptive timeouts for slow interfaces

---

## Debugging

**Log Levels:**

Use `rnsLog()` with appropriate log levels:
- `LogLevel.CRITICAL` - Critical errors
- `LogLevel.ERROR` - Errors
- `LogLevel.WARNING` - Warnings
- `LogLevel.NOTICE` - Important events
- `LogLevel.INFO` - General information
- `LogLevel.VERBOSE` - Detailed operation info
- `LogLevel.DEBUG` - Debug messages
- `LogLevel.EXTREME` - Extremely verbose debug

**Common Debug Patterns:**

```typescript
// Enable verbose logging
RNS.setLogLevel(LogLevel.VERBOSE);

// Check path table
console.log("Paths:", transport.pathTable.size);

// Check interfaces
console.log("Interfaces:", transport.interfaces.length);
for (const iface of transport.interfaces) {
  console.log(`  ${iface.name}: ${iface.online ? 'online' : 'offline'}`);
}

// Check announce table
console.log("Pending announces:", transport.announceTable.size);

// Check receipts
console.log("Pending receipts:", transport.receipts.length);
```

---

## Related Documentation

- [Transport_Summary.md](Transport_Summary.md) - High-level overview and architecture
- [Destination.py.md](Destination.py.md) - Destination system documentation
- [Link.py.md](Link.py.md) - Link system documentation
- [Packet.py.md](Packet.py.md) - Packet structure documentation

---

## Version Information

**TypeScript Implementation:** reticulum-ts  
**Based on:** Reticulum Python (RNS.Transport)  
**License:** MIT (with restrictions)  
**Author:** Mark Qvist  
**TypeScript Port:** [Your name]

---

*This document describes the TypeScript implementation of Reticulum Transport. For the original Python implementation, see the [Reticulum documentation](https://reticulum.network/).*
