# Local Interface - API Reference

## Table of Contents
1. [Quick Start](#quick-start)
2. [Overview](#overview)
3. [Core Classes](#core-classes)
4. [LocalClientInterface API](#localclientinterface-api)
5. [LocalServerInterface API](#localserverinterface-api)
6. [Constants](#constants)
7. [Usage Examples](#usage-examples)
8. [Performance Optimization](#performance-optimization)
9. [Error Handling](#error-handling)
10. [Integration Guide](#integration-guide)
11. [Best Practices](#best-practices)
12. [Troubleshooting](#troubleshooting)
13. [See Also](#see-also)

---

## Quick Start

### Basic Local Client

```typescript
import { LocalClientInterface } from './interfaces/LocalInterface';
import { Reticulum } from './Reticulum';

// Initialize Reticulum
const reticulum = new Reticulum();
await reticulum.initialize();

// Create local client interface (TCP mode)
const client = new LocalClientInterface('local', 37428);

// Initialize and connect
await client.initialize();

// Interface is now ready for communication
console.log(`Connected: ${client.online}`);
```

### Basic Local Server

```typescript
import { LocalServerInterface } from './interfaces/LocalInterface';
import { Reticulum } from './Reticulum';

// Initialize Reticulum
const reticulum = new Reticulum();
await reticulum.initialize();

// Create local server interface (TCP mode)
const server = new LocalServerInterface(37428);

// Server is now listening and accepting connections
console.log(`Clients: ${server.clientCount()}`);
```

### Unix Domain Socket (Unix/Linux/macOS)

```typescript
// Server
const server = new LocalServerInterface(undefined, '/tmp/reticulum.sock');

// Client
const client = new LocalClientInterface('local', undefined, undefined, '/tmp/reticulum.sock');
await client.initialize();
```

---

## Overview

### Purpose

The Local Interface module provides high-performance inter-process communication (IPC) for Reticulum on a single machine. It consists of two complementary classes that enable shared instance architecture:

Key capabilities:
- **LocalClientInterface**: Client-side connection to shared Reticulum instance with automatic reconnection
- **LocalServerInterface**: Server-side connection acceptance and management of multiple clients
- **HDLC Framing**: Reliable packet delimiting over stream-based IPC transport
- **Platform Abstraction**: Transparent support for Unix sockets, named pipes, and TCP localhost
- **Ultra-Low Latency**: Microsecond-level latency for local communication
- **High Throughput**: Gigabit speeds with large MTU (256 KB)

### Design Philosophy

**Zero Configuration**: The Local Interface provides seamless IPC without manual network configuration. Applications connect to shared instances with a single constructor call, and the interface handles all transport details automatically.

**Shared Instance Architecture**: Enables multiple processes to share a single Reticulum transport layer, reducing resource duplication and simplifying management. All clients share the same identities, destinations, and routing tables through the centralized server.

**Platform Abstraction**: Automatically selects the optimal transport mechanism for each platform (Unix domain sockets, named pipes, TCP localhost) while providing a consistent API. Applications work across platforms without platform-specific code.

**Automatic Recovery**: Built-in reconnection logic handles temporary disconnections without manual intervention. Clients automatically reconnect to the shared instance after connection loss, ensuring reliability.

### Architecture

```
Application Layer (Multiple Processes)
    ↓ connect to shared instance
┌─────────────────────────────────────────────┐
│    LocalClientInterface (initiating)        │
│  ┌────────────────────────────────────────┐ │
│  │  Connection Management                 │ │
│  │  - connect()                           │ │
│  │  - reconnect()                         │ │
│  │  - Connection state tracking          │ │
│  └────────────────────────────────────────┘ │
│  ┌────────────────────────────────────────┐ │
│  │  HDLC Frame Processing                 │ │
│  │  - handleHdlc()                        │ │
│  │  - Frame buffer management             │ │
│  │  - Escape/unescape                     │ │
│  └────────────────────────────────────────┘ │
│  ┌────────────────────────────────────────┐ │
│  │  PhysicalConnection (IPC)              │ │
│  │  - UnixSocketConnection                │ │
│  │  - TCPConnection                       │ │
│  └────────────────────────────────────────┘ │
└─────────────────┬───────────────────────────┘
                  │
        Unix Socket / TCP Localhost
                  │
                  ▼
┌─────────────────────────────────────────────┐
│         LocalServerInterface                │
│  ┌────────────────────────────────────────┐ │
│  │  Server Management                     │ │
│  │  - incomingConnection()                │ │
│  │  - Client tracking                     │ │
│  │  - Accept loop                         │ │
│  └────────────────────────────────────────┘ │
│  ┌────────────────────────────────────────┐ │
│  │  Spawned LocalClientInterface pool     │ │
│  │  - One per client                      │ │
│  │  - Independent lifecycle               │ │
│  │  - Shared transport layer              │ │
│  └────────────────────────────────────────┘ │
│  ┌────────────────────────────────────────┐ │
│  │  Node.js net.Server                    │ │
│  │  - TCP or Unix socket listener         │ │
│  └────────────────────────────────────────┘ │
└─────────────────┬───────────────────────────┘
                  │
                  ▼
         Reticulum Transport Layer
      (Shared by all client interfaces)
```

### Transport Selection

The Local Interface automatically selects the optimal transport mechanism:

| Platform        | Primary Transport     | Fallback       |
|-----------------|-----------------------|----------------|
| Linux           | Unix domain socket    | TCP localhost  |
| macOS           | Unix domain socket    | TCP localhost  |
| FreeBSD         | Unix domain socket    | TCP localhost  |
| Windows         | TCP localhost         | -              |

**Configuration**:
- Unix socket: Constructor with `targetSocketPath` or `bindSocketPath`
- TCP: Constructor with `targetPort` or `bindPort`

---

## Core Classes

### Class Hierarchy

```
Interface (base class)
    │
    ├─ LocalClientInterface
    │      - Connects to shared instance
    │      - Automatic reconnection
    │      - HDLC framing
    │      - Dual role: initiating & spawned
    │
    └─ LocalServerInterface
           - Accepts client connections
           - Spawns client interfaces
           - Manages client pool
```

### LocalClientInterface

Client-side interface for connecting to a shared Reticulum instance. Can be instantiated directly to initiate a connection, or spawned by `LocalServerInterface` to represent an accepted client connection.

**File**: `src/interfaces/LocalInterface.ts`

**Extends**: `Interface`

**Key Characteristics**:
- Initiates connections to shared instance via TCP or Unix socket
- Automatically reconnects on connection loss (initiating clients only)
- Uses HDLC framing for reliable packet delimiting
- Supports large MTU (256 KB) for efficient data transfer
- Dual role: initiating client or server-spawned client

### LocalServerInterface

Server-side interface for accepting connections from multiple local clients. Listens on a TCP port or Unix socket path and spawns `LocalClientInterface` instances for each accepted connection.

**File**: `src/interfaces/LocalInterface.ts`

**Extends**: `Interface`

**Key Characteristics**:
- Listens for incoming connections on TCP port or Unix socket
- Spawns LocalClientInterface for each client connection
- Tracks number of connected clients
- Shares single Transport layer with all spawned clients
- Manages lifecycle of all client interfaces

---

## LocalClientInterface API

### Constructor

#### Signature

```typescript
constructor(
  name: string,
  targetPort?: number,
  connectedSocket?: net.Socket,
  targetSocketPath?: string
)
```

#### Description

Creates a `LocalClientInterface` instance. Can be constructed in three modes:
1. **Initiating TCP Client**: Provide `name` and `targetPort`
2. **Initiating Unix Socket Client**: Provide `name` and `targetSocketPath`
3. **Server-Spawned Client**: Provide `name` and `connectedSocket` (internal use)

The constructor initializes internal state but does not establish the connection. Call `initialize()` to connect.

#### Parameters

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `name` | `string` | Yes | Unique identifier for this interface |
| `targetPort` | `number` | No | TCP port to connect to (for TCP mode) |
| `connectedSocket` | `net.Socket` | No | Pre-connected socket (for server-spawned mode) |
| `targetSocketPath` | `string` | No | Unix socket path to connect to (for Unix socket mode) |

#### Returns

`LocalClientInterface` instance

#### Throws

- `Error` - If invalid parameter combination provided (none or multiple of targetPort/connectedSocket/targetSocketPath)

#### Examples

```typescript
// TCP mode - connect to port 37428
const client1 = new LocalClientInterface('local', 37428);

// Unix socket mode - connect to socket file
const client2 = new LocalClientInterface(
  'local',
  undefined,
  undefined,
  '/tmp/reticulum.sock'
);

// Server-spawned mode (internal use only)
const client3 = new LocalClientInterface('client1', undefined, socket);
```

#### Implementation Notes

The constructor:
1. Configures interface as ingress-only (IN=true, OUT=false)
2. Sets mode to FULL for complete packet forwarding
3. Determines connection type based on parameters
4. For spawned clients: wraps socket and marks online immediately
5. For initiating clients: stores target and marks for connection in initialize()
6. Sets bitrate to 1 Gbps for local IPC

---

### initialize()

#### Signature

```typescript
async initialize(): Promise<void>
```

#### Description

Performs asynchronous initialization by establishing the connection to the shared instance. For initiating clients, this calls `connect()` internally. For server-spawned clients, this is a no-op since they're already connected.

This method must be called before the interface can be used for communication.

#### Returns

`Promise<void>` - Resolves when initialization complete

#### Throws

- `Error` - If connection fails

#### Example

```typescript
const client = new LocalClientInterface('local', 37428);
await client.initialize(); // Required before use
console.log(`Connected: ${client.online}`);
```

#### Implementation Notes

- Only initiating clients establish connection in this method
- Server-spawned clients skip connection (already online)
- Automatically sets up event handlers for data, disconnect, errors

---

### connect()

#### Signature

```typescript
async connect(): Promise<void>
```

#### Description

Establishes connection to the remote shared Reticulum instance. Creates either a `TCPConnection` or `UnixSocketConnection` based on configuration, sets up event handlers, and opens the connection.

Prevents concurrent connection attempts by checking `isConnecting` and `online` flags.

#### Returns

`Promise<void>` - Resolves when connection established

#### Throws

- `Error` - If no target port or socket path specified
- `Error` - If connection fails

#### Example

```typescript
const client = new LocalClientInterface('local', 37428);
try {
  await client.connect();
  console.log('Connected successfully');
} catch (e) {
  console.error('Connection failed:', e.message);
}
```

#### Implementation Notes

The connection process:
1. Check if already connecting or online (prevent duplicates)
2. Set `isConnecting` flag
3. Create PhysicalConnection (TCP or Unix socket)
4. Set up event handlers (data, disconnect, error)
5. Open connection
6. Mark online and clear `neverConnected` flag
7. Log connection success
8. Clear `isConnecting` flag

---

### reconnect()

#### Signature

```typescript
async reconnect(): Promise<void>
```

#### Description

Attempts to reconnect to the remote shared instance after connection loss. Implements periodic retry with 8-second intervals between attempts. Only initiating clients should call this method (not server-spawned interfaces).

Automatically called by disconnect event handler for initiating clients.

#### Returns

`Promise<void>` - Resolves when reconnected or max attempts reached

#### Throws

- `Error` - If called on non-initiator interface

#### Example

```typescript
// Automatic reconnection (no manual call needed)
const client = new LocalClientInterface('local', 37428);
await client.initialize();

// Connection loss triggers automatic reconnect
// Monitor with:
setInterval(() => {
  console.log(`Status: ${client.online ? 'online' : 'offline'}`);
}, 1000);
```

#### Implementation Notes

The reconnection process:
1. Verify this is initiating client (not spawned)
2. Check if already reconnecting (prevent duplicates)
3. Set `reconnecting` flag
4. Loop: attempt connection, wait 8 seconds, retry
5. Continue until online or max attempts reached
6. Notify Transport layer when reconnected
7. Log reconnection success/failure
8. Clear `reconnecting` flag

**Max Attempts**: 100 (can be modified in source)

**Interval**: 8 seconds (defined by `RECONNECT_WAIT` constant)

---

### processOutgoing()

#### Signature

```typescript
processOutgoing(data: Buffer): void
```

#### Description

Processes outgoing data packet for transmission. Frames the data using HDLC protocol and transmits over the IPC connection. If bitrate simulation is enabled, adds artificial delay based on configured bitrate.

Transmissions are serialized to prevent overlapping writes and ensure proper framing.

#### Parameters

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `data` | `Buffer` | Yes | The packet data to transmit |

#### Returns

`void`

#### Example

```typescript
// Usually called by Transport layer, not directly
const packet = Buffer.from([0x01, 0x02, 0x03]);
client.processOutgoing(packet);
```

#### Implementation Notes

The transmission process:
1. Check if online and connection available
2. Chain onto send queue for serialization
3. Set `writing` flag
4. Frame data with HDLC (FLAG + escaped_data + FLAG)
5. Apply bitrate simulation delay if enabled
6. Transmit framed data via connection
7. Update transmit byte counters
8. Clear `writing` flag
9. Handle errors by logging and tearing down

**HDLC Frame Format**:
```
+------+------------------+------+
| 0x7E |  Escaped Data    | 0x7E |
+------+------------------+------+
```

**Escape Rules**:
- 0x7E → 0x7D 0x5E
- 0x7D → 0x7D 0x5D

---

### handleHdlc()

#### Signature

```typescript
handleHdlc(dataIn: Buffer): void
```

#### Description

Handles incoming HDLC-framed data by extracting and processing complete frames. Maintains a frame buffer to accumulate partial frames across multiple data chunks.

Processes all complete frames in the buffer and preserves partial frames for next invocation.

#### Parameters

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `dataIn` | `Buffer` | Yes | Raw data chunk from socket (may contain partial frames) |

#### Returns

`void`

#### Example

```typescript
// Called internally by connection event handler
connection.on('data', (data: Buffer) => {
  client.handleHdlc(data);
});
```

#### Implementation Notes

The processing algorithm:
1. Append new data to frame buffer
2. Search for FLAG (0x7E) delimiters
3. Extract frame between consecutive FLAGs
4. Skip frames smaller than minimum header size (optimization)
5. Unescape frame data (reverse HDLC byte-stuffing)
6. Validate unescaped frame size
7. Process complete frame via `processIncoming()`
8. Remove processed data from buffer
9. Repeat until no more complete frames
10. Limit buffer size to prevent unbounded growth (1 MB max)

**Buffer Management**:
- Preserves partial frames for next chunk
- Discards invalid data before first FLAG
- Limits buffer to 1 MB to prevent memory exhaustion

---

### processIncoming()

#### Signature

```typescript
processIncoming(data: Buffer): void
```

#### Description

Processes incoming data packet from the interface. Updates receive byte counters and forwards the packet to Transport layer for routing.

Errors during processing are logged but don't tear down the interface.

#### Parameters

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `data` | `Buffer` | Yes | The received packet data (already HDLC-decoded) |

#### Returns

`void`

#### Example

```typescript
// Called internally after HDLC decoding
const packet = Buffer.from([0x01, 0x02, 0x03]);
client.processIncoming(packet);
```

#### Implementation Notes

The processing steps:
1. Update receive byte counter (`rxb`)
2. Update parent interface byte counter if applicable
3. Forward packet to Transport via `transport.inbound()`
4. Log and ignore any processing errors

---

### detach()

#### Signature

```typescript
async detach(): Promise<void>
```

#### Description

Detaches the interface and closes the connection gracefully. Marks interface as detached to prevent reconnection attempts.

This is the clean way to shut down a client interface.

#### Returns

`Promise<void>` - Resolves when detached

#### Example

```typescript
const client = new LocalClientInterface('local', 37428);
await client.initialize();

// Later: clean shutdown
await client.detach();
console.log('Interface detached');
```

#### Implementation Notes

The detachment process:
1. Check if connection exists
2. Log detachment
3. Set `detached` flag (prevents reconnection)
4. Close connection via `connection.close()`
5. Clear connection reference
6. Clear handlers setup flag
7. Log errors but continue

---

### teardown()

#### Signature

```typescript
async teardown(noWarning: boolean = false): Promise<void>
```

#### Description

Tears down the interface and removes it from Transport layer. Performs comprehensive cleanup including connection closure, interface disabling, and Transport de-registration.

Called automatically on unrecoverable errors, or manually for shutdown.

#### Parameters

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `noWarning` | `boolean` | No | If true, suppress error logging (for graceful shutdowns) |

#### Returns

`Promise<void>` - Resolves when teardown complete

#### Example

```typescript
// Graceful teardown
await client.teardown(true);

// Error teardown (with logging)
await client.teardown();
```

#### Implementation Notes

The teardown process:
1. Close connection via `detach()`
2. Mark interface offline
3. Disable I/O (OUT=false, IN=false)
4. Remove from transport.interfaces array
5. Remove from transport.localClientInterfaces array
6. Decrement parent server's client count
7. Log error unless noWarning is true
8. Exit process if this was connection to shared instance

**Critical Note**: If this was an initiating client connected to shared instance, teardown calls `RNS.exit()` to terminate the process (since shared instance connection is critical).

---

### shouldIngressLimit()

#### Signature

```typescript
shouldIngressLimit(): boolean
```

#### Description

Checks if interface should apply ingress (incoming traffic) rate limiting. Local interfaces never apply ingress limiting since they represent high-speed local IPC.

#### Returns

`boolean` - Always `false` for local interfaces

#### Example

```typescript
if (client.shouldIngressLimit()) {
  // Never executes for LocalClientInterface
  console.log('Applying rate limiting');
}
```

#### Implementation Notes

Returns `false` unconditionally because:
- Local IPC is already bounded by system resources
- No network congestion concerns
- Maximum performance desired for local communication

---

### toString()

#### Signature

```typescript
toString(): string
```

#### Description

Returns a string representation of the interface for logging and debugging.

#### Returns

`string` - Human-readable identifier

#### Example

```typescript
const client = new LocalClientInterface('local', 37428);
console.log(client.toString());
// Output: "LocalInterface[127.0.0.1:37428]"

const client2 = new LocalClientInterface('local', undefined, undefined, '/tmp/reticulum.sock');
console.log(client2.toString());
// Output: "LocalInterface[/tmp/reticulum.sock]"
```

---

### Properties

#### name

- **Type**: `string`
- **Description**: Unique identifier for this interface
- **Example**: `"local"`, `"client1"`

#### online

- **Type**: `boolean`
- **Description**: Whether the interface is currently online and operational
- **Default**: `false`
- **Example**: `if (client.online) { ... }`

#### connection

- **Type**: `PhysicalConnection | undefined`
- **Description**: Underlying PhysicalConnection instance (TCP or Unix socket)
- **Example**: `client.connection?.isConnected()`

#### targetIp

- **Type**: `string | undefined`
- **Description**: Target IP address when connecting via TCP (typically `127.0.0.1`)
- **Example**: `client.targetIp === '127.0.0.1'`

#### targetPort

- **Type**: `number | undefined`
- **Description**: Target TCP port number when connecting via TCP
- **Example**: `client.targetPort === 37428`

#### targetSocketPath

- **Type**: `string | undefined`
- **Description**: Target Unix socket path when connecting via Unix socket
- **Example**: `client.targetSocketPath === '/tmp/reticulum.sock'`

#### hwMtu

- **Type**: `number`
- **Description**: Hardware MTU - maximum transmission unit in bytes
- **Default**: `262144` (256 KB)
- **Example**: `client.hwMtu = 65536`

#### bitrate

- **Type**: `number`
- **Description**: Estimated bitrate in bits per second
- **Default**: `1000000000` (1 Gbps)
- **Example**: `console.log(\`Bitrate: \${client.bitrate / 1e9} Gbps\`)`

#### isConnectedToSharedInstance

- **Type**: `boolean`
- **Description**: True if this interface initiated the connection (as opposed to being spawned from server)
- **Example**: `if (client.isConnectedToSharedInstance) { ... }`

#### neverConnected

- **Type**: `boolean`
- **Description**: True if this interface has never successfully connected
- **Default**: `true`
- **Example**: `if (client.neverConnected) { console.log('First connection attempt'); }`

#### reconnecting

- **Type**: `boolean`
- **Description**: Flag indicating if reconnection attempt is currently in progress
- **Default**: `false`
- **Example**: `if (client.reconnecting) { console.log('Reconnecting...'); }`

#### isConnecting

- **Type**: `boolean`
- **Description**: Flag indicating if connection attempt is currently in progress
- **Default**: `false`
- **Example**: `if (client.isConnecting) { console.log('Connecting...'); }`

#### detached

- **Type**: `boolean`
- **Description**: Flag indicating if interface has been detached (prevents reconnection)
- **Default**: `false`
- **Example**: `if (client.detached) { console.log('Interface detached'); }`

#### frameBuffer

- **Type**: `Buffer`
- **Description**: Buffer for accumulating incomplete HDLC frames during reception
- **Default**: Empty buffer
- **Internal**: Not typically accessed by applications

#### forcebitrate

- **Type**: `boolean`
- **Description**: Whether to simulate bitrate by adding artificial delays to transmissions
- **Default**: `false`
- **Example**: `client.forcebitrate = true; // Enable simulation`

---

### Constants

#### RECONNECT_WAIT

- **Type**: `number` (static readonly)
- **Value**: `8`
- **Description**: Number of seconds to wait between reconnection attempts
- **Example**: `LocalClientInterface.RECONNECT_WAIT`

#### AUTOCONFIGURE_MTU

- **Type**: `boolean` (static readonly)
- **Value**: `true`
- **Description**: Whether to automatically configure MTU based on connection
- **Example**: `LocalClientInterface.AUTOCONFIGURE_MTU`

---

## LocalServerInterface API

### Constructor

#### Signature

```typescript
constructor(bindPort?: number, bindSocketPath?: string)
```

#### Description

Creates a `LocalServerInterface` instance that listens for client connections. Creates either a TCP server or Unix socket server based on parameters.

The constructor immediately begins listening for connections.

#### Parameters

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `bindPort` | `number` | No | TCP port to bind to (for TCP mode) |
| `bindSocketPath` | `string` | No | Unix socket path to bind to (for Unix socket mode) |

**Note**: Must provide either `bindPort` or `bindSocketPath`, but not both.

#### Returns

`LocalServerInterface` instance

#### Throws

- `Error` - If neither `bindPort` nor `bindSocketPath` provided
- `Error` - If server creation fails

#### Examples

```typescript
// TCP server on port 37428
const server1 = new LocalServerInterface(37428);

// Unix socket server
const server2 = new LocalServerInterface(undefined, '/tmp/reticulum.sock');
```

#### Implementation Notes

The constructor:
1. Configures interface as ingress-only (IN=true, OUT=false)
2. Sets name to "Reticulum"
3. Marks as shared instance server
4. Creates Node.js net.Server
5. Sets up error handlers for bind failures
6. Begins listening on specified port or socket
7. Logs listening status when ready
8. Sets bitrate to 1 Gbps

**Error Handling**:
- `EADDRINUSE`: Address already in use (another server running)
- `EACCES`: Permission denied (need elevated privileges or different port)

---

### incomingConnection()

#### Signature

```typescript
incomingConnection(socket: net.Socket): boolean
```

#### Description

Handles an incoming client connection by spawning a `LocalClientInterface` to represent the client. Configures the spawned interface with server properties and registers it with Transport layer.

Called automatically by the server when a new connection is accepted.

#### Parameters

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `socket` | `net.Socket` | Yes | Connected client socket |

#### Returns

`boolean` - Always `true` (connection accepted successfully)

#### Example

```typescript
// Called internally by net.Server
// No direct application usage
```

#### Implementation Notes

The spawning process:
1. Extract interface name from socket remote port
2. Create new LocalClientInterface with connected socket
3. Configure spawned interface:
   - Copy OUT, IN flags from server
   - Set parent reference to server
   - Copy bitrate from server
   - Copy forcebitrate flag if set
4. Register with Transport layer:
   - Add to transport.interfaces array
   - Add to transport.localClientInterfaces array
5. Increment client counter
6. Log connection

**Spawned Interface Characteristics**:
- Already connected (no initialization needed)
- Managed by server
- Shares Transport with all other clients
- Independent lifecycle

---

### clientCount()

#### Signature

```typescript
clientCount(): number
```

#### Description

Returns the current number of connected clients.

#### Returns

`number` - Count of active client connections

#### Example

```typescript
const server = new LocalServerInterface(37428);
console.log(`Clients connected: ${server.clientCount()}`);

// Monitor clients
setInterval(() => {
  console.log(`Active clients: ${server.clientCount()}`);
}, 5000);
```

---

### processOutgoing()

#### Signature

```typescript
processOutgoing(data: Buffer): void
```

#### Description

Processes outgoing data (no-op for server interface). Server interfaces don't send data directly—they spawn `LocalClientInterface` instances that handle actual data transmission.

This method exists only to satisfy the `Interface` base class contract.

#### Parameters

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `data` | `Buffer` | Yes | Data to send (ignored) |

#### Returns

`void`

#### Example

```typescript
// No-op - data transmission handled by spawned clients
server.processOutgoing(Buffer.from([0x01, 0x02, 0x03]));
// Nothing happens
```

---

### toString()

#### Signature

```typescript
toString(): string
```

#### Description

Returns a string representation of the server interface for logging.

#### Returns

`string` - Human-readable server identifier

#### Example

```typescript
const server1 = new LocalServerInterface(37428);
console.log(server1.toString());
// Output: "Shared Instance[127.0.0.1:37428]"

const server2 = new LocalServerInterface(undefined, '/tmp/reticulum.sock');
console.log(server2.toString());
// Output: "Shared Instance[/tmp/reticulum.sock]"
```

---

### Properties

#### bindIp

- **Type**: `string`
- **Description**: IP address to bind TCP server to
- **Default**: `'127.0.0.1'`
- **Example**: `server.bindIp === '127.0.0.1'`

#### bindPort

- **Type**: `number | undefined`
- **Description**: TCP port number to bind to
- **Example**: `server.bindPort === 37428`

#### bindSocketPath

- **Type**: `string | undefined`
- **Description**: Unix socket path to bind to
- **Example**: `server.bindSocketPath === '/tmp/reticulum.sock'`

#### clientsConnected

- **Type**: `number`
- **Description**: Current number of connected clients
- **Default**: `0`
- **Example**: `console.log(\`Clients: \${server.clientsConnected}\`)`

#### server

- **Type**: `net.Server | undefined`
- **Description**: Node.js TCP/Unix server object
- **Example**: `server.server?.close()`

#### isLocalSharedInstance

- **Type**: `boolean`
- **Description**: Always true for LocalServerInterface
- **Default**: `true`
- **Example**: `if (server.isLocalSharedInstance) { ... }`

#### bitrate

- **Type**: `number`
- **Description**: Estimated bitrate in bits per second (passed to spawned clients)
- **Default**: `1000000000` (1 Gbps)
- **Example**: `server.bitrate = 500000000; // 500 Mbps`

#### forceBitrate

- **Type**: `boolean | undefined`
- **Description**: Whether to force bitrate simulation on spawned client interfaces
- **Example**: `server.forceBitrate = true;`

---

### Constants

#### AUTOCONFIGURE_MTU

- **Type**: `boolean` (static readonly)
- **Value**: `true`
- **Description**: Whether to automatically configure MTU based on connections
- **Example**: `LocalServerInterface.AUTOCONFIGURE_MTU`

---

## Constants

### RECONNECT_WAIT

```typescript
LocalClientInterface.RECONNECT_WAIT: number = 8
```

Number of seconds to wait between reconnection attempts for initiating clients.

### AUTOCONFIGURE_MTU

```typescript
LocalClientInterface.AUTOCONFIGURE_MTU: boolean = true
LocalServerInterface.AUTOCONFIGURE_MTU: boolean = true
```

Whether to automatically configure MTU based on connection parameters.

### Default Hardware MTU

```typescript
hwMtu: number = 262144
```

Default hardware MTU of 262,144 bytes (256 KB) for both client and server interfaces.

### Default Bitrate

```typescript
bitrate: number = 1000000000
```

Default bitrate of 1,000,000,000 bps (1 Gbps) for local IPC.

---

## Usage Examples

### Example 1: Basic Local Client Connection

```typescript
import { LocalClientInterface } from './interfaces/LocalInterface';
import { Reticulum } from './Reticulum';

async function basicClient() {
  // Initialize Reticulum
  const reticulum = new Reticulum();
  await reticulum.initialize();

  // Create local client interface
  const client = new LocalClientInterface('local', 37428);

  // Connect to shared instance
  await client.initialize();

  // Check connection status
  console.log(`Connected: ${client.online}`);
  console.log(`Target: ${client.targetIp}:${client.targetPort}`);
  console.log(`MTU: ${client.hwMtu} bytes`);
  console.log(`Bitrate: ${client.bitrate / 1e9} Gbps`);

  // Interface is now ready for communication
  // Transport layer will use it automatically
}

basicClient().catch(console.error);
```

### Example 2: Basic Local Server

```typescript
import { LocalServerInterface } from './interfaces/LocalInterface';
import { Reticulum } from './Reticulum';

async function basicServer() {
  // Initialize Reticulum
  const reticulum = new Reticulum();
  await reticulum.initialize();

  // Create local server interface
  const server = new LocalServerInterface(37428);

  console.log('Server listening on 127.0.0.1:37428');
  console.log('Waiting for client connections...');

  // Monitor client connections
  setInterval(() => {
    console.log(`Connected clients: ${server.clientCount()}`);
  }, 5000);

  // Server runs indefinitely until process exits
}

basicServer().catch(console.error);
```

### Example 3: Multi-Process Communication

```typescript
// main.ts - Shared Reticulum instance (server)
import { LocalServerInterface } from './interfaces/LocalInterface';
import { Reticulum } from './Reticulum';
import { Identity } from './Identity';
import { Destination } from './Destination';

async function mainProcess() {
  const reticulum = new Reticulum();
  await reticulum.initialize();

  // Create shared instance server
  const server = new LocalServerInterface(37428);
  console.log('Shared instance listening on port 37428');

  // Create service identity and destination
  const identity = new Identity();
  const destination = new Destination(
    identity,
    Destination.IN,
    Destination.SINGLE,
    'example',
    'service'
  );

  destination.setCallback((data, packet) => {
    console.log(`Received: ${data.toString()}`);
  });

  console.log('Service registered and waiting for requests...');

  // Monitor clients
  setInterval(() => {
    console.log(`Active clients: ${server.clientCount()}`);
  }, 10000);
}

mainProcess().catch(console.error);

// worker.ts - Worker process (client)
import { LocalClientInterface } from './interfaces/LocalInterface';
import { Reticulum } from './Reticulum';
import { Identity } from './Identity';
import { Destination } from './Destination';

async function workerProcess() {
  const reticulum = new Reticulum();
  await reticulum.initialize();

  // Connect to shared instance
  const client = new LocalClientInterface('local', 37428);
  await client.initialize();

  console.log('Worker connected to shared instance');

  // Send request to service
  const serviceHash = Buffer.from('...'); // Service destination hash
  const destination = new Destination(
    null,
    Destination.OUT,
    Destination.SINGLE,
    'example',
    'service'
  );

  destination.send(Buffer.from('Hello from worker!'));
  console.log('Request sent to service');
}

workerProcess().catch(console.error);
```

### Example 4: Unix Domain Socket (Unix/Linux/macOS)

```typescript
import { LocalClientInterface, LocalServerInterface } from './interfaces/LocalInterface';
import { Reticulum } from './Reticulum';
import * as os from 'os';
import * as fs from 'fs';

async function unixSocketExample() {
  // Only run on Unix-like systems
  if (os.platform() === 'win32') {
    console.log('This example requires Unix/Linux/macOS');
    return;
  }

  const socketPath = '/tmp/reticulum-example.sock';

  // Clean up old socket file if it exists
  if (fs.existsSync(socketPath)) {
    fs.unlinkSync(socketPath);
  }

  // Initialize Reticulum
  const reticulum = new Reticulum();
  await reticulum.initialize();

  // Create Unix socket server
  const server = new LocalServerInterface(undefined, socketPath);
  console.log(`Server listening on ${socketPath}`);

  // Wait for server to bind
  await new Promise(resolve => setTimeout(resolve, 100));

  // Create Unix socket client
  const client = new LocalClientInterface('local', undefined, undefined, socketPath);
  await client.initialize();

  console.log('Client connected via Unix domain socket');
  console.log(`MTU: ${client.hwMtu} bytes`);
  console.log(`Bitrate: ${client.bitrate / 1e9} Gbps`);

  // Cleanup on exit
  process.on('SIGINT', async () => {
    await client.detach();
    if (fs.existsSync(socketPath)) {
      fs.unlinkSync(socketPath);
    }
    process.exit(0);
  });
}

unixSocketExample().catch(console.error);
```

### Example 5: Error Handling and Reconnection

```typescript
import { LocalClientInterface } from './interfaces/LocalInterface';
import { Reticulum } from './Reticulum';

async function robustClient() {
  const reticulum = new Reticulum();
  await reticulum.initialize();

  const client = new LocalClientInterface('local', 37428);

  // Monitor connection status
  let lastStatus = false;
  setInterval(() => {
    if (client.online !== lastStatus) {
      lastStatus = client.online;
      console.log(`Connection status: ${client.online ? 'ONLINE' : 'OFFLINE'}`);
      
      if (client.online && !client.neverConnected) {
        console.log('Reconnected successfully!');
      }
    }
  }, 1000);

  // Attempt initial connection
  try {
    await client.initialize();
    console.log('Initial connection successful');
  } catch (e) {
    console.error('Initial connection failed:', e.message);
    console.log('Will retry automatically...');
    // Reconnection happens automatically
  }

  // Graceful shutdown
  process.on('SIGINT', async () => {
    console.log('Shutting down...');
    await client.detach();
    process.exit(0);
  });
}

robustClient().catch(console.error);
```

### Example 6: Auto-Reconnect Client with Service Discovery

```typescript
import { LocalClientInterface } from './interfaces/LocalInterface';
import { Reticulum } from './Reticulum';

class ResilientClient {
  private client: LocalClientInterface;
  private reticulum: Reticulum;
  private running: boolean = true;

  constructor() {
    this.reticulum = new Reticulum();
    this.client = new LocalClientInterface('local', 37428);
  }

  async start() {
    await this.reticulum.initialize();
    
    // Monitor connection
    this.monitorConnection();
    
    // Initial connection
    await this.connect();
  }

  private async connect() {
    try {
      await this.client.initialize();
      console.log('Connected to shared instance');
      this.onConnected();
    } catch (e) {
      console.error('Connection failed:', e.message);
      // Auto-reconnect will handle retry
    }
  }

  private monitorConnection() {
    setInterval(() => {
      if (!this.running) return;
      
      if (this.client.online) {
        // Connection healthy
      } else if (this.client.reconnecting) {
        console.log('Reconnecting to shared instance...');
      } else if (!this.client.neverConnected) {
        console.log('Connection lost, waiting for reconnect...');
      }
    }, 5000);
  }

  private onConnected() {
    // Discover available destinations
    console.log('Discovering network...');
    // Use Transport API to discover destinations
  }

  async stop() {
    this.running = false;
    await this.client.detach();
    console.log('Client stopped');
  }
}

// Usage
const client = new ResilientClient();
client.start().catch(console.error);

process.on('SIGINT', async () => {
  await client.stop();
  process.exit(0);
});
```

### Example 7: Performance Monitoring

```typescript
import { LocalClientInterface } from './interfaces/LocalInterface';
import { Reticulum } from './Reticulum';

class MonitoredClient {
  private client: LocalClientInterface;
  private startTime: number = Date.now();
  private lastRxb: number = 0;
  private lastTxb: number = 0;
  private lastCheck: number = Date.now();

  constructor() {
    this.client = new LocalClientInterface('local', 37428);
  }

  async start() {
    const reticulum = new Reticulum();
    await reticulum.initialize();
    await this.client.initialize();

    console.log('Client started, monitoring performance...');
    
    // Monitor performance metrics
    setInterval(() => this.reportMetrics(), 5000);
  }

  private reportMetrics() {
    const now = Date.now();
    const elapsed = (now - this.lastCheck) / 1000; // seconds
    
    // Calculate throughput
    const rxBytes = this.client.rxb - this.lastRxb;
    const txBytes = this.client.txb - this.lastTxb;
    const rxRate = (rxBytes * 8) / elapsed / 1e6; // Mbps
    const txRate = (txBytes * 8) / elapsed / 1e6; // Mbps

    console.log('\n=== Performance Metrics ===');
    console.log(`Status: ${this.client.online ? 'ONLINE' : 'OFFLINE'}`);
    console.log(`Uptime: ${Math.floor((now - this.startTime) / 1000)}s`);
    console.log(`RX Rate: ${rxRate.toFixed(2)} Mbps`);
    console.log(`TX Rate: ${txRate.toFixed(2)} Mbps`);
    console.log(`Total RX: ${(this.client.rxb / 1024 / 1024).toFixed(2)} MB`);
    console.log(`Total TX: ${(this.client.txb / 1024 / 1024).toFixed(2)} MB`);
    console.log(`MTU: ${this.client.hwMtu} bytes`);
    
    // Update for next iteration
    this.lastRxb = this.client.rxb;
    this.lastTxb = this.client.txb;
    this.lastCheck = now;
  }
}

// Usage
const monitor = new MonitoredClient();
monitor.start().catch(console.error);
```

### Example 8: Cross-Platform Local Interface Factory

```typescript
import { LocalClientInterface, LocalServerInterface } from './interfaces/LocalInterface';
import * as os from 'os';
import * as fs from 'fs';

interface LocalInterfaceConfig {
  port?: number;
  socketPath?: string;
  preferUnixSocket?: boolean;
}

class LocalInterfaceFactory {
  /**
   * Create appropriate client interface for platform
   */
  static createClient(config: LocalInterfaceConfig = {}): LocalClientInterface {
    const platform = os.platform();
    
    // Explicit socket path specified
    if (config.socketPath) {
      return new LocalClientInterface('local', undefined, undefined, config.socketPath);
    }
    
    // Explicit port specified
    if (config.port !== undefined) {
      return new LocalClientInterface('local', config.port);
    }
    
    // Auto-detect best transport
    if (platform === 'win32') {
      // Windows: use TCP localhost
      return new LocalClientInterface('local', 37428);
    } else {
      // Unix/Linux/macOS: prefer Unix domain socket
      if (config.preferUnixSocket !== false) {
        return new LocalClientInterface('local', undefined, undefined, '/tmp/reticulum.sock');
      } else {
        return new LocalClientInterface('local', 37428);
      }
    }
  }

  /**
   * Create appropriate server interface for platform
   */
  static createServer(config: LocalInterfaceConfig = {}): LocalServerInterface {
    const platform = os.platform();
    
    // Explicit socket path specified
    if (config.socketPath) {
      // Clean up old socket file
      if (fs.existsSync(config.socketPath)) {
        try {
          fs.unlinkSync(config.socketPath);
        } catch (e) {
          console.warn(`Failed to remove old socket: ${e.message}`);
        }
      }
      return new LocalServerInterface(undefined, config.socketPath);
    }
    
    // Explicit port specified
    if (config.port !== undefined) {
      return new LocalServerInterface(config.port);
    }
    
    // Auto-detect best transport
    if (platform === 'win32') {
      // Windows: use TCP localhost
      return new LocalServerInterface(37428);
    } else {
      // Unix/Linux/macOS: prefer Unix domain socket
      if (config.preferUnixSocket !== false) {
        const socketPath = '/tmp/reticulum.sock';
        if (fs.existsSync(socketPath)) {
          fs.unlinkSync(socketPath);
        }
        return new LocalServerInterface(undefined, socketPath);
      } else {
        return new LocalServerInterface(37428);
      }
    }
  }
}

// Usage examples
async function exampleUsage() {
  // Auto-detect (uses Unix socket on Unix, TCP on Windows)
  const server = LocalInterfaceFactory.createServer();
  const client = LocalInterfaceFactory.createClient();

  // Force TCP on all platforms
  const tcpServer = LocalInterfaceFactory.createServer({ port: 37428 });
  const tcpClient = LocalInterfaceFactory.createClient({ port: 37428 });

  // Force Unix socket (Unix only)
  const unixServer = LocalInterfaceFactory.createServer({ 
    socketPath: '/tmp/my-app.sock' 
  });
  const unixClient = LocalInterfaceFactory.createClient({ 
    socketPath: '/tmp/my-app.sock' 
  });

  await client.initialize();
  console.log('Client connected via:', 
    client.targetSocketPath ? 'Unix socket' : 'TCP'
  );
}
```

---

## Performance Optimization

### 1. Choose Unix Domain Sockets on Unix Platforms

Unix domain sockets provide the best performance on Unix/Linux/macOS:

```typescript
import * as os from 'os';

const socketPath = '/tmp/reticulum.sock';

if (os.platform() !== 'win32') {
  // Use Unix socket for best performance
  const server = new LocalServerInterface(undefined, socketPath);
  const client = new LocalClientInterface('local', undefined, undefined, socketPath);
} else {
  // Fall back to TCP on Windows
  const server = new LocalServerInterface(37428);
  const client = new LocalClientInterface('local', 37428);
}
```

**Performance Gain**: 2-4x lower latency, 20-50% higher throughput compared to TCP localhost.

### 2. Increase MTU for Large Transfers

Default MTU is 256 KB, which is optimal for most use cases. For very large file transfers, consider increasing:

```typescript
const client = new LocalClientInterface('local', 37428);
await client.initialize();

// Increase MTU for large transfers
client.hwMtu = 1048576; // 1 MB
```

**Trade-off**: Larger MTU reduces framing overhead but increases memory usage and latency for small packets.

### 3. Batch Small Packets

If sending many small packets, consider batching at the application layer:

```typescript
const packets: Buffer[] = [];

// Accumulate packets
packets.push(packet1);
packets.push(packet2);
packets.push(packet3);

// Send as single large packet
const combined = Buffer.concat(packets);
destination.send(combined);
```

**Benefit**: Reduces per-packet HDLC framing overhead (2 bytes + escapes per packet).

### 4. Minimize Reconnection Intervals

For time-critical applications, reduce reconnection interval (requires source modification):

```typescript
// In LocalClientInterface
static readonly RECONNECT_WAIT = 2; // 2 seconds instead of 8
```

**Trade-off**: More aggressive reconnection increases CPU usage and log volume.

### 5. Disable Bitrate Simulation

Ensure bitrate simulation is disabled in production:

```typescript
const client = new LocalClientInterface('local', 37428);
await client.initialize();

// Ensure bitrate simulation is off (default)
client.forcebitrate = false;
```

**Benefit**: Eliminates artificial transmission delays.

### 6. Monitor Buffer Sizes

Keep frame buffers small to reduce memory footprint:

```typescript
// Default buffer limit is 1 MB, which is reasonable
// Monitor actual buffer usage:
console.log(`Frame buffer size: ${client.frameBuffer.length} bytes`);
```

**Optimization**: If buffers grow large, investigate slow consumers or network issues.

### 7. Use Process Affinity (Advanced)

On multi-core systems, pin server and high-traffic clients to dedicated cores:

```bash
# Linux: Use taskset to set CPU affinity
taskset -c 0 node server.js  # Server on core 0
taskset -c 1 node client.js  # Client on core 1
```

**Benefit**: Reduces cache misses and improves latency consistency.

### 8. Optimize Socket Buffers (Advanced)

Tune OS-level socket buffer sizes for high throughput:

```typescript
// Requires access to underlying socket
if (client.connection?.socket) {
  client.connection.socket.setNoDelay(true); // Disable Nagle
  client.connection.socket.setKeepAlive(true, 30000);
}
```

**Benefit**: Reduces latency by disabling Nagle algorithm, improves responsiveness.

---

## Error Handling

### Connection Errors

#### ECONNREFUSED (Connection Refused)

**Cause**: Server is not running or not listening on the specified port/socket.

**Solution**:
```typescript
try {
  await client.initialize();
} catch (e) {
  if (e.code === 'ECONNREFUSED') {
    console.error('Server not running. Start server first.');
    // Optionally: wait and retry
    await new Promise(resolve => setTimeout(resolve, 5000));
    await client.initialize(); // Retry
  }
}
```

#### EADDRINUSE (Address Already in Use)

**Cause**: Another server is using the port or socket file exists.

**Solution**:
```typescript
import * as fs from 'fs';

const socketPath = '/tmp/reticulum.sock';
if (fs.existsSync(socketPath)) {
  fs.unlinkSync(socketPath); // Remove stale socket
}

try {
  const server = new LocalServerInterface(undefined, socketPath);
} catch (e) {
  if (e.code === 'EADDRINUSE') {
    console.error('Port/socket already in use');
    // Use different port or socket path
  }
}
```

#### EACCES (Permission Denied)

**Cause**: Insufficient permissions to bind to port (<1024) or create socket file.

**Solution**:
```typescript
try {
  const server = new LocalServerInterface(80); // Requires root
} catch (e) {
  if (e.code === 'EACCES') {
    console.error('Permission denied. Use port >1024 or run as root.');
    // Use higher port number
    const server = new LocalServerInterface(37428);
  }
}
```

### HDLC Framing Errors

#### Invalid Frame

**Cause**: Corrupted data or incomplete escape sequences.

**Handling**: Logged as warning, frame discarded, parsing continues.

```typescript
// Built-in handling - no action required
// Check logs for frequent invalid frames (indicates problem)
```

#### Buffer Overflow

**Cause**: Frame buffer exceeds 1 MB limit.

**Handling**: Buffer reset, warning logged.

```typescript
// Built-in protection - no action required
// If occurs frequently, investigate slow data source or network issues
```

### Reconnection Errors

#### Max Attempts Reached

**Cause**: Server permanently unavailable after 100 reconnection attempts.

**Handling**:
```typescript
// Monitor reconnection status
const checkReconnect = setInterval(() => {
  if (!client.online && !client.reconnecting) {
    console.error('Reconnection failed permanently');
    clearInterval(checkReconnect);
    // Notify user or trigger alert
  }
}, 10000);
```

#### Rapid Reconnection Cycles

**Cause**: Server crashes immediately after accepting connection.

**Handling**: Check server logs for errors, fix server-side issues.

### Application-Level Error Handling

```typescript
class RobustLocalClient {
  private client: LocalClientInterface;
  private errorCount: number = 0;
  private readonly MAX_ERRORS = 10;

  async initialize() {
    this.client = new LocalClientInterface('local', 37428);
    
    try {
      await this.client.initialize();
      this.errorCount = 0; // Reset on success
    } catch (e) {
      this.errorCount++;
      console.error(`Connection error ${this.errorCount}/${this.MAX_ERRORS}:`, e.message);
      
      if (this.errorCount >= this.MAX_ERRORS) {
        console.error('Too many errors, giving up');
        throw new Error('Connection failed after maximum retries');
      }
      
      // Wait and retry
      await new Promise(resolve => setTimeout(resolve, 5000));
      return this.initialize(); // Recursive retry
    }
  }

  isHealthy(): boolean {
    return this.client.online && !this.client.reconnecting;
  }
}

// Usage
const robustClient = new RobustLocalClient();
await robustClient.initialize();
```

---

## Integration Guide

### Integrating with Reticulum

```typescript
import { Reticulum } from './Reticulum';
import { LocalClientInterface } from './interfaces/LocalInterface';
import { Identity } from './Identity';
import { Destination } from './Destination';

async function integrateWithReticulum() {
  // 1. Initialize Reticulum first
  const reticulum = new Reticulum();
  await reticulum.initialize();

  // 2. Create and initialize local interface
  const client = new LocalClientInterface('local', 37428);
  await client.initialize();

  // 3. Interface is automatically registered with Transport
  // No manual registration needed for LocalClientInterface

  // 4. Create identity and destination
  const identity = new Identity();
  const destination = new Destination(
    identity,
    Destination.IN,
    Destination.SINGLE,
    'example',
    'service'
  );

  // 5. Set up packet handler
  destination.setCallback((data, packet) => {
    console.log('Received packet:', data.toString());
  });

  console.log('Integration complete, ready for communication');
}
```

### Multi-Interface Setup

```typescript
import { Reticulum } from './Reticulum';
import { LocalClientInterface } from './interfaces/LocalInterface';
import { TCPClientInterface } from './interfaces/TCPInterface';
import { UDPInterface } from './interfaces/UDPInterface';

async function multiInterfaceSetup() {
  const reticulum = new Reticulum();
  await reticulum.initialize();

  // Local interface for IPC
  const local = new LocalClientInterface('local', 37428);
  await local.initialize();

  // TCP interface for internet connectivity
  const tcp = new TCPClientInterface({
    name: 'tcp',
    host: 'server.example.com',
    port: 4242
  });
  await tcp.initialize();

  // UDP interface for local network
  const udp = new UDPInterface({
    name: 'udp',
    port: 4242
  });
  await udp.initialize();

  console.log('Multiple interfaces active');
  console.log('Local:', local.online);
  console.log('TCP:', tcp.online);
  console.log('UDP:', udp.online);
}
```

### Service Architecture

```typescript
// Shared instance service (main.ts)
import { LocalServerInterface } from './interfaces/LocalInterface';
import { Reticulum } from './Reticulum';
import { Identity } from './Identity';
import { Destination } from './Destination';

class SharedInstanceService {
  private server: LocalServerInterface;
  private reticulum: Reticulum;
  private destinations: Map<string, Destination> = new Map();

  async start(port: number = 37428) {
    // Initialize Reticulum
    this.reticulum = new Reticulum();
    await this.reticulum.initialize();

    // Start local server
    this.server = new LocalServerInterface(port);
    console.log(`Shared instance listening on port ${port}`);

    // Register services
    await this.registerServices();

    // Monitor clients
    setInterval(() => {
      console.log(`Active clients: ${this.server.clientCount()}`);
    }, 30000);
  }

  private async registerServices() {
    // Register multiple services
    this.registerService('echo', (data) => data);
    this.registerService('time', () => Buffer.from(new Date().toISOString()));
    this.registerService('random', () => Buffer.from(Math.random().toString()));
  }

  private registerService(name: string, handler: (data: Buffer) => Buffer) {
    const identity = new Identity();
    const destination = new Destination(
      identity,
      Destination.IN,
      Destination.SINGLE,
      'example',
      name
    );

    destination.setCallback((data) => {
      const response = handler(data);
      // Send response logic here
    });

    this.destinations.set(name, destination);
    console.log(`Service registered: ${name}`);
  }

  async stop() {
    // Cleanup
    console.log('Shutting down shared instance');
  }
}

// Start service
const service = new SharedInstanceService();
service.start().catch(console.error);

// Client application (client.ts)
import { LocalClientInterface } from './interfaces/LocalInterface';
import { Reticulum } from './Reticulum';

class ServiceClient {
  private client: LocalClientInterface;
  private reticulum: Reticulum;

  async connect(port: number = 37428) {
    this.reticulum = new Reticulum();
    await this.reticulum.initialize();

    this.client = new LocalClientInterface('local', port);
    await this.client.initialize();

    console.log('Connected to shared instance');
  }

  async callService(serviceName: string, data: Buffer): Promise<Buffer> {
    // Service call logic
    console.log(`Calling service: ${serviceName}`);
    // Return response
    return Buffer.from('response');
  }
}

// Use client
const client = new ServiceClient();
await client.connect();
const response = await client.callService('echo', Buffer.from('Hello'));
console.log('Response:', response.toString());
```

---

## Best Practices

### 1. Always Initialize Interfaces

```typescript
// WRONG: Forgetting to initialize
const client = new LocalClientInterface('local', 37428);
// client.online is false, not usable

// CORRECT: Always initialize
const client = new LocalClientInterface('local', 37428);
await client.initialize();
// client.online is true, ready to use
```

### 2. Handle Cleanup on Shutdown

```typescript
// Register cleanup handlers
process.on('SIGINT', async () => {
  await client.detach();
  process.exit(0);
});

process.on('SIGTERM', async () => {
  await client.detach();
  process.exit(0);
});
```

### 3. Monitor Connection Health

```typescript
// Periodic health check
setInterval(() => {
  if (!client.online) {
    console.warn('Connection unhealthy');
    // Trigger alert or recovery
  }
}, 10000);
```

### 4. Use Platform-Appropriate Transport

```typescript
import * as os from 'os';

// Choose transport based on platform
const isWindows = os.platform() === 'win32';
const server = isWindows 
  ? new LocalServerInterface(37428)
  : new LocalServerInterface(undefined, '/tmp/reticulum.sock');
```

### 5. Clean Up Socket Files

```typescript
import * as fs from 'fs';

const socketPath = '/tmp/reticulum.sock';

// Clean up before starting server
if (fs.existsSync(socketPath)) {
  fs.unlinkSync(socketPath);
}

const server = new LocalServerInterface(undefined, socketPath);

// Clean up on exit
process.on('exit', () => {
  if (fs.existsSync(socketPath)) {
    fs.unlinkSync(socketPath);
  }
});
```

### 6. Log Connection Events

```typescript
// Log key events for debugging
const client = new LocalClientInterface('local', 37428);

let wasOnline = false;
setInterval(() => {
  if (client.online !== wasOnline) {
    wasOnline = client.online;
    console.log(`[${new Date().toISOString()}] Connection: ${client.online ? 'UP' : 'DOWN'}`);
  }
}, 1000);

await client.initialize();
```

### 7. Set Reasonable Timeouts

```typescript
// Give connections time to establish
const CONNECT_TIMEOUT = 5000; // 5 seconds

const connectWithTimeout = async (client: LocalClientInterface) => {
  const timeout = new Promise((_, reject) => 
    setTimeout(() => reject(new Error('Connection timeout')), CONNECT_TIMEOUT)
  );

  return Promise.race([
    client.initialize(),
    timeout
  ]);
};

try {
  await connectWithTimeout(client);
} catch (e) {
  console.error('Failed to connect within timeout');
}
```

### 8. Implement Graceful Degradation

```typescript
class ResilientApplication {
  private localClient?: LocalClientInterface;
  private tcpClient?: TCPClientInterface;

  async start() {
    // Try local first
    try {
      this.localClient = new LocalClientInterface('local', 37428);
      await this.localClient.initialize();
      console.log('Using local interface');
      return;
    } catch (e) {
      console.warn('Local interface unavailable, falling back to TCP');
    }

    // Fall back to TCP
    this.tcpClient = new TCPClientInterface({
      name: 'tcp',
      host: 'server.example.com',
      port: 4242
    });
    await this.tcpClient.initialize();
    console.log('Using TCP interface');
  }
}
```

### 9. Document Configuration

```typescript
// config.ts - Centralized configuration
export const LOCAL_INTERFACE_CONFIG = {
  // TCP configuration
  tcp: {
    port: 37428,
    bindIp: '127.0.0.1'
  },
  
  // Unix socket configuration
  unix: {
    socketPath: '/tmp/reticulum.sock',
    permissions: 0o600 // User-only access
  },
  
  // Reconnection settings
  reconnect: {
    interval: 8000, // milliseconds
    maxAttempts: 100
  },
  
  // Performance tuning
  performance: {
    mtu: 262144, // 256 KB
    bitrate: 1000000000, // 1 Gbps
    forcebitrate: false
  }
};
```

### 10. Test Both Transport Modes

```typescript
// test/local-interface.test.ts
describe('LocalInterface', () => {
  describe('TCP mode', () => {
    it('should connect and communicate', async () => {
      const server = new LocalServerInterface(37428);
      const client = new LocalClientInterface('local', 37428);
      await client.initialize();
      expect(client.online).toBe(true);
    });
  });

  if (os.platform() !== 'win32') {
    describe('Unix socket mode', () => {
      it('should connect and communicate', async () => {
        const socketPath = '/tmp/test-reticulum.sock';
        const server = new LocalServerInterface(undefined, socketPath);
        const client = new LocalClientInterface('local', undefined, undefined, socketPath);
        await client.initialize();
        expect(client.online).toBe(true);
      });
    });
  }
});
```

---

## Troubleshooting

### Problem: Client Cannot Connect to Server

**Symptoms**:
- `ECONNREFUSED` error
- Client stuck in reconnecting state
- `online` property remains false

**Diagnosis**:
```typescript
// Check if server is running
console.log('Attempting connection to', client.targetPort || client.targetSocketPath);

// Check server status
console.log('Server online:', server.online);
console.log('Server listening:', server.server?.listening);
```

**Solutions**:
1. Start server before client
2. Verify port/socket path matches
3. Check firewall settings (TCP mode)
4. Verify socket file exists (Unix socket mode)
5. Check permissions on socket file

### Problem: Socket File Already Exists

**Symptoms**:
- `EADDRINUSE` error when starting server
- Server fails to bind to Unix socket

**Diagnosis**:
```bash
# Check if socket file exists
ls -l /tmp/reticulum.sock

# Check if process is using it
lsof /tmp/reticulum.sock
```

**Solution**:
```typescript
import * as fs from 'fs';

const socketPath = '/tmp/reticulum.sock';

// Remove stale socket file
if (fs.existsSync(socketPath)) {
  try {
    fs.unlinkSync(socketPath);
    console.log('Removed stale socket file');
  } catch (e) {
    console.error('Failed to remove socket:', e.message);
  }
}

const server = new LocalServerInterface(undefined, socketPath);
```

### Problem: High CPU Usage

**Symptoms**:
- Server or client consuming 100% CPU
- System unresponsive
- Excessive reconnection attempts

**Diagnosis**:
```typescript
// Monitor reconnection rate
let reconnectCount = 0;
setInterval(() => {
  if (client.reconnecting) {
    reconnectCount++;
    console.log(`Reconnection attempt ${reconnectCount}`);
  }
}, 1000);
```

**Solutions**:
1. Check for reconnection loops (server crashing)
2. Verify bitrate simulation is disabled
3. Check for frame buffer growth
4. Profile application code
5. Reduce reconnection frequency if needed

### Problem: Memory Leak

**Symptoms**:
- Memory usage grows over time
- Process crashes with out-of-memory error
- Frame buffer size increasing

**Diagnosis**:
```typescript
// Monitor memory usage
setInterval(() => {
  const usage = process.memoryUsage();
  console.log('Heap used:', (usage.heapUsed / 1024 / 1024).toFixed(2), 'MB');
  console.log('Frame buffer:', client.frameBuffer.length, 'bytes');
}, 10000);
```

**Solutions**:
1. Check for large frame buffer (indicates slow data source)
2. Ensure proper cleanup on interface detach
3. Verify no reference cycles preventing garbage collection
4. Check application-level buffer management

### Problem: Packets Not Received

**Symptoms**:
- Client online but not receiving packets
- No data in destination callback
- RX byte counter not increasing

**Diagnosis**:
```typescript
// Monitor RX bytes
let lastRxb = 0;
setInterval(() => {
  console.log('RX bytes:', client.rxb);
  console.log('RX delta:', client.rxb - lastRxb);
  lastRxb = client.rxb;
}, 5000);

// Check HDLC processing
console.log('Frame buffer size:', client.frameBuffer.length);
```

**Solutions**:
1. Verify sender is actually transmitting
2. Check HDLC framing (look for invalid frame warnings)
3. Verify destination is registered
4. Check packet filtering rules
5. Enable debug logging

### Problem: Connection Drops Frequently

**Symptoms**:
- Client frequently reconnecting
- Connection stable for short periods only
- "Connection lost" messages in logs

**Diagnosis**:
```typescript
// Track connection stability
let connectTime = Date.now();
let dropCount = 0;

setInterval(() => {
  if (!client.online) {
    const uptime = Date.now() - connectTime;
    console.log(`Connection dropped after ${uptime}ms`);
    dropCount++;
    console.log(`Total drops: ${dropCount}`);
  } else if (connectTime === 0) {
    connectTime = Date.now();
  }
}, 1000);
```

**Solutions**:
1. Check server logs for errors
2. Verify server not crashing/restarting
3. Check for network issues (TCP mode)
4. Verify sufficient system resources
5. Check for application-level bugs causing server crashes

### Problem: Permission Denied Errors

**Symptoms**:
- `EACCES` error on server bind
- Cannot create/connect to Unix socket
- Cannot bind to TCP port

**Diagnosis**:
```bash
# Check socket permissions (Unix)
ls -l /tmp/reticulum.sock

# Check port usage (TCP)
netstat -an | grep 37428

# Check user permissions
id
```

**Solutions**:
1. Use port >1024 (no root required)
2. Run with elevated privileges (if needed)
3. Change socket directory permissions
4. Set correct umask before creating socket
5. Use different socket path with write access

---

## See Also

### Related Documentation

- [Interface Base Reference](Interface_Base_Reference.md) - Base interface class and HDLC framing details
- [TCP Interface Reference](Interface_TCP_Reference.md) - Network-based TCP interface
- [UDP Interface Reference](Interface_UDP_Reference.md) - Network-based UDP interface
- [Transport Reference](Transport_Reference.md) - Packet routing and forwarding
- [Reticulum Reference](Reticulum_Reference.md) - Core Reticulum system

### Configuration

- [Configuration Guide](config.md) - Configuring Local interfaces in Reticulum
- [Multi-Process Setup](Reticulum_Summary.md) - Shared instance architecture patterns

### Related Concepts

- **Shared Instance Architecture**: Multiple processes sharing single Transport
- **IPC Mechanisms**: Unix domain sockets, named pipes, TCP localhost
- **HDLC Protocol**: Frame delimiting and escape sequences
- **PhysicalConnection**: Underlying connection abstraction layer

### External Resources

- **Unix Domain Sockets**: `man 7 unix` on Unix systems
- **Named Pipes (Windows)**: Microsoft documentation on named pipes
- **TCP/IP**: Standard TCP socket programming guides
- **Node.js net Module**: Official Node.js documentation for net.Server and net.Socket
