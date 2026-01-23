# Reticulum RPC Reference

## Overview

The Reticulum RPC (Remote Procedure Call) system provides a control plane for querying and managing a shared Reticulum instance. It operates separately from the data plane (LocalInterface) and allows client instances to access network state, path information, and perform management operations.

## Architecture

- **Transport**: TCP (localhost) or Unix socket (abstract socket on Linux, named pipe on Windows)
- **Protocol**: JSON-based request/response
- **Authentication**: RPC key generated from Transport identity private key hash
- **Server**: Node.js `net.Server` with event-driven connection handling
- **Client**: Simple send/recv interface using socket connections

## Connection Details

### Server Setup
- **Unix Socket**: `\0rns/{localSocketPath}/rpc` (abstract socket)
- **TCP**: `127.0.0.1:{instanceControlPort}` (default port from config)
- Only runs when `shareInstance = true`
- Automatically started by `__setupRpcServer()` method

### Client Connection
Created via `getRpcClient()` which returns:
```typescript
{
  send: (data: any) => void,
  recv: () => Promise<any>
}
```

## RPC Commands

All RPC commands use JSON format with either a `get` or `drop` operation field.

### Query Commands (get)

#### `interface_stats`
Get comprehensive statistics for all interfaces and transport layer.

**Request:**
```json
{ "get": "interface_stats" }
```

**Response:**
```typescript
{
  interfaces: InterfaceStats[],  // Array of interface statistics
  rxb: number,                   // Total bytes received
  txb: number,                   // Total bytes transmitted
  rxs: number,                   // Receive speed (bytes/sec)
  txs: number,                   // Transmit speed (bytes/sec)
  transport_id?: Buffer,         // Transport identity hash (if enabled)
  transport_uptime?: number,     // Transport uptime in seconds (if enabled)
  probe_responder?: Buffer       // Probe destination hash (if enabled)
}
```

**InterfaceStats fields:**
- `name`: Interface name
- `hash`: Interface identity hash
- `type`: Interface class name
- `rxb`: Bytes received
- `txb`: Bytes transmitted
- `status`: Online/offline status
- `mode`: Interface mode (FULL, GATEWAY, etc.)
- `clients`: Number of connected clients (for server interfaces)
- `parent_interface_name`: Parent interface name (for spawned clients)
- `parent_interface_hash`: Parent interface hash
- `bitrate`: Interface bitrate
- `peers`: Number of peers (for peer-based interfaces)
- `ifac_signature`: Interface announcement signature
- `ifac_size`: Interface announcement size
- `ifac_netname`: Interface network name

---

#### `path_table`
Get the current path table with optional hop limit filtering.

**Request:**
```json
{ 
  "get": "path_table",
  "max_hops": 3  // Optional: filter paths by maximum hops
}
```

**Response:**
```typescript
PathTableEntry[] = [
  {
    hash: Buffer,           // Destination hash
    timestamp: number,      // When path was learned
    via: Buffer,           // Next hop transport hash
    hops: number,          // Number of hops to destination
    expires: number,       // When path expires
    interface: string      // Interface name where path was received
  }
]
```

---

#### `rate_table`
Get the announce rate limiting table.

**Request:**
```json
{ "get": "rate_table" }
```

**Response:**
```typescript
RateTableEntry[] = [
  {
    hash: Buffer,              // Destination hash
    last: number,             // Last announce timestamp
    rate_violations: number,  // Number of rate violations
    blocked_until: number,    // When destination is unblocked
    timestamps: number[]      // Recent announce timestamps
  }
]
```

---

#### `next_hop_if_name`
Get the interface name for the next hop to a destination.

**Request:**
```json
{
  "get": "next_hop_if_name",
  "destination_hash": Buffer  // Destination hash
}
```

**Response:**
```typescript
string  // Interface name, or empty string if not found
```

---

#### `next_hop`
Get the next hop transport hash for a destination.

**Request:**
```json
{
  "get": "next_hop",
  "destination_hash": Buffer  // Destination hash
}
```

**Response:**
```typescript
Buffer | undefined  // Next hop hash, or undefined if no path
```

---

#### `first_hop_timeout`
Get the timeout value for the first hop to a destination.

**Request:**
```json
{
  "get": "first_hop_timeout",
  "destination_hash": Buffer  // Destination hash
}
```

**Response:**
```typescript
number  // Timeout in seconds (includes simulated latency if configured)
```

**Note**: If connected to shared instance with `_force_shared_instance_bitrate` set, adds simulated latency:
```
latency = (1 / bitrate) * 8 * MTU
```

---

#### `link_count`
Get the total number of established links.

**Request:**
```json
{ "get": "link_count" }
```

**Response:**
```typescript
number  // Count of entries in link table
```

---

#### `packet_rssi`
Get the RSSI (Received Signal Strength Indicator) for a packet.

**Request:**
```json
{
  "get": "packet_rssi",
  "packet_hash": Buffer  // Packet hash
}
```

**Response:**
```typescript
number | undefined  // RSSI value in dBm, or undefined if not found
```

---

#### `packet_snr`
Get the SNR (Signal-to-Noise Ratio) for a packet.

**Request:**
```json
{
  "get": "packet_snr",
  "packet_hash": Buffer  // Packet hash
}
```

**Response:**
```typescript
number | undefined  // SNR value in dB, or undefined if not found
```

---

#### `packet_q`
Get the link quality (Q) value for a packet.

**Request:**
```json
{
  "get": "packet_q",
  "packet_hash": Buffer  // Packet hash
}
```

**Response:**
```typescript
number | undefined  // Quality value (0.0-1.0), or undefined if not found
```

---

### Management Commands (drop)

#### `path`
Remove a specific path from the path table.

**Request:**
```json
{
  "drop": "path",
  "destination_hash": Buffer  // Destination hash to remove
}
```

**Response:**
```typescript
boolean  // true if path was found and removed, false otherwise
```

---

#### `all_via`
Remove all paths that transit through a specific transport node.

**Request:**
```json
{
  "drop": "all_via",
  "destination_hash": Buffer  // Transport hash to filter by
}
```

**Response:**
```typescript
number  // Count of paths removed
```

---

#### `announce_queues`
Clear all announce queues across all interfaces.

**Request:**
```json
{ "drop": "announce_queues" }
```

**Response:**
```typescript
number  // Count of announces cleared
```

---

## Implementation Details

### Server-Side Handler
Located in `Reticulum.handleRpcConnection()`:
- Accumulates incoming data until complete JSON message received
- Parses JSON and routes to appropriate handler method
- All handler methods are async and return Promises
- Serializes response as JSON and sends back to client
- Automatically closes connection after response

### Client-Side Usage
All RPC-callable methods check `isConnectedToSharedInstance` flag:
- If `true`: Creates RPC client, sends request, awaits response
- If `false`: Executes operation locally on Transport instance

Example pattern:
```typescript
async getPathTable(maxHops?: number): Promise<PathTableEntry[]> {
  if (this.isConnectedToSharedInstance) {
    const rpcConnection = this.getRpcClient();
    if (rpcConnection) {
      rpcConnection.send({ get: "path_table", max_hops: maxHops });
      return await rpcConnection.recv();
    }
    return [];
  } else {
    // Local implementation
    return Transport.getInstance().getPathTableLocally();
  }
}
```

### Error Handling
- Server logs RPC errors and closes connection
- Client methods return default values (empty arrays, undefined, 0, false) on error
- Connection failures are logged but don't crash the instance

### Security
- RPC server only binds to localhost (127.0.0.1) or local Unix socket
- RPC key generated from Transport identity (though not actively enforced in current implementation)
- No authentication challenge/response implemented yet

## Usage Examples

### Query Interface Statistics
```typescript
const reticulum = new Reticulum();
const stats = await reticulum.getInterfaceStats();
console.log(`Total RX: ${stats.rxb} bytes`);
console.log(`Total TX: ${stats.txb} bytes`);
for (const iface of stats.interfaces) {
  console.log(`${iface.name}: ${iface.status ? 'online' : 'offline'}`);
}
```

### Get Path to Destination
```typescript
const destinationHash = Buffer.from("...");
const nextHop = await reticulum.getNextHop(destinationHash);
const ifName = await reticulum.getNextHopIfName(destinationHash);
console.log(`Next hop via ${ifName}: ${nextHop.toString('hex')}`);
```

### Drop All Paths Via Transport
```typescript
const transportHash = Buffer.from("...");
const count = await reticulum.dropAllVia(transportHash);
console.log(`Dropped ${count} paths`);
```

### Check Packet Quality
```typescript
const packetHash = Buffer.from("...");
const rssi = await reticulum.getPacketRssi(packetHash);
const snr = await reticulum.getPacketSnr(packetHash);
const q = await reticulum.getPacketQ(packetHash);
console.log(`Packet quality: RSSI=${rssi}dBm, SNR=${snr}dB, Q=${q}`);
```

## Differences from Python Implementation

1. **Protocol**: Uses JSON instead of pickle (for cross-platform compatibility)
2. **Event Loop**: Uses Node.js event-driven model instead of threading with `rpcLoop()`
3. **Connection Handling**: Single-shot connections (one request/response per connection)
4. **Named Pipes**: Uses Windows named pipes instead of abstract sockets on Windows
5. **Async/Await**: All methods are async and return Promises instead of blocking

## Notes

- The `rpcLoop()` method exists for Python compatibility but is deprecated in TypeScript
- RPC server automatically starts when `shareInstance = true` in config
- All Buffer parameters are automatically serialized/deserialized in JSON
- RPC client connections are ephemeral (created per request, closed after response)
- Maximum one pending receive operation per RPC client instance
