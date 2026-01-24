# TCP Interface - API Reference

## Table of Contents
1. [Quick Start](#quick-start)
2. [Overview](#overview)
3. [Core Classes](#core-classes)
4. [TCPClientInterface API](#tcpclientinterface-api)
5. [TCPServerInterface API](#tcpserverinterface-api)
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

### Client Connection

```typescript
import { TCPClientInterface } from './interfaces/TCPInterface';
import { Reticulum } from './Reticulum';

// Initialize Reticulum
const reticulum = new Reticulum();
await reticulum.initialize();

// Create TCP client interface
const client = new TCPClientInterface({
    name: "tcp_client",
    host: "server.example.com",
    port: 4242
});

// Initialize and connect
await client.initialize();

// Interface is now ready for communication
console.log(`Connected: ${client.online}`);
```

### Server Listening

```typescript
import { TCPServerInterface } from './interfaces/TCPInterface';
import { Reticulum } from './Reticulum';

// Initialize Reticulum
const reticulum = new Reticulum();
await reticulum.initialize();

// Create TCP server interface
const server = new TCPServerInterface({
    name: "tcp_server",
    address: "0.0.0.0",
    port: 4242
});

// Register with Reticulum (starts server automatically)
reticulum.registerInterface(server);

// Check connected clients
console.log(`Clients: ${server.clientCount()}`);
```

---

## Overview

### Purpose

The TCP Interface module provides reliable network connectivity for Reticulum over TCP/IP networks. It consists of two complementary classes that enable both client and server functionality:

Key capabilities:
- **TCPClientInterface**: Client-side TCP connectivity with automatic reconnection
- **TCPServerInterface**: Server-side TCP connectivity with multiple client management
- **HDLC Framing**: Reliable packet delimiting over stream-based TCP protocol
- **Connection Management**: Automatic reconnection, keep-alive, and health monitoring
- **High Performance**: Large MTU (262 KB) and efficient event-driven I/O
- **Dual-Stack Support**: Both IPv4 and IPv6 address families

### Design Philosophy

**Reliability First**: The TCP interface prioritizes reliable delivery through automatic reconnection, HDLC framing, and comprehensive error handling. This ensures that temporary network disruptions don't require manual intervention.

**Event-Driven Architecture**: Uses Node.js event-driven I/O for efficient resource utilization. Sockets emit events for connection state changes and data arrival, enabling non-blocking operation.

**Simplicity Through Abstraction**: Hides complexity of TCP socket management, HDLC frame processing, and reconnection logic behind simple constructor and method calls. Applications focus on configuration, not implementation details.

### Architecture

```
Application Layer (Reticulum)
    ↓ registerInterface()
┌─────────────────────────────────────────────┐
│  TCPClientInterface / TCPServerInterface    │
│  ┌──────────────┐  ┌──────────────┐        │
│  │  Connection  │  │    HDLC      │        │
│  │  Management  │  │   Framing    │        │
│  │              │  │              │        │
│  │ - Connect    │  │ - Escape     │        │
│  │ - Reconnect  │  │ - Unescape   │        │
│  │ - Keep-alive │  │ - Buffer     │        │
│  └──────────────┘  └──────────────┘        │
│           ↓               ↓                 │
│      ┌────────────────────────┐            │
│      │    TCPConnection       │            │
│      │    (Socket Wrapper)    │            │
│      └────────────────────────┘            │
└─────────────────────────────────────────────┘
                     ↓
┌─────────────────────────────────────────────┐
│        Node.js net.Socket                   │
│        (TCP/IP Stack)                       │
└─────────────────────────────────────────────┘
```

---

## Core Classes

### TCPClientInterface

Client-side TCP interface that connects to remote servers and handles bidirectional communication with automatic reconnection.

**Purpose**: Establish and maintain persistent TCP connections to remote Reticulum nodes.

**Key Features**:
- Automatic reconnection with exponential backoff
- HDLC frame encoding/decoding for reliable packet boundaries
- Connection health monitoring with keep-alive probes
- Configurable connection parameters (host, port, timeout)
- Support for both client-initiated and server-spawned connections

### TCPServerInterface

Server-side TCP interface that listens for incoming connections and spawns client interfaces for each accepted connection.

**Purpose**: Accept and manage multiple incoming TCP connections from remote Reticulum nodes.

**Key Features**:
- Listens on configurable address and port
- Automatically spawns TCPClientInterface for each connection
- Tracks all active client connections in a map
- Independent lifecycle management per client
- Shared Transport layer reference for efficient routing

### TCPConnection

Low-level TCP socket wrapper providing Promise-based API and event-driven I/O (internal utility class).

**Purpose**: Abstract Node.js net.Socket with consistent event interface and error handling.

**Key Features**:
- Promise-based connection establishment
- Event emitters for connection lifecycle (connect, data, disconnect, error)
- Configurable TCP options (keep-alive, timeout, no-delay)
- Support for both client-initiated and server-accepted sockets

---

## TCPClientInterface API

### Constructor

#### `constructor(config: ValidatedConfig, connectedSocket?: net.Socket)`

Create a new TCPClientInterface instance.

**Parameters**:
- `config` (ValidatedConfig): Configuration object with the following properties:
  - `name` (string): Interface name for identification and logging
  - `host` (string): Remote hostname or IP address to connect to
  - `port` (number): Remote TCP port number (1-65535)
- `connectedSocket` (net.Socket, optional): Pre-connected socket for server-spawned interfaces

**Behavior**:
- If `connectedSocket` provided: Wraps existing socket (spawned from server)
  - Sets `isSpawnedFromServer = true`
  - Immediately sets `online = true`
  - Sets up event handlers on existing socket
  - Extracts `targetHost` and `targetPort` from socket
- If no socket provided: Stores configuration for later connection
  - Sets `isSpawnedFromServer = false`
  - Sets `online = false`
  - Connection established in `initialize()` method

**Properties Set**:
- `mode = IFMode.FULL`: Bidirectional interface
- `hwMtu = 262144`: Hardware MTU (256 KB)
- `bitrate = 10000000`: Estimated bitrate (10 Mbps)
- `shouldReconnect = true`: Enable automatic reconnection
- `reconnectAttempts = 0`: Reconnection attempt counter
- `framebuffer = []`: Empty HDLC frame buffer

**Example**:
```typescript
// Client-initiated connection
const client = new TCPClientInterface({
    name: "backbone_link",
    host: "remote.example.com",
    port: 4242
});

// Server-spawned connection (internal use)
const clientConfig = {
    name: "client_192.168.1.100:54321",
    host: "192.168.1.100",
    port: 54321
};
const spawnedClient = new TCPClientInterface(clientConfig, acceptedSocket);
```

### Initialization Methods

#### `async initialize(): Promise<void>`

Perform asynchronous initialization by establishing TCP connection. Called by Reticulum framework after interface creation.

**Parameters**: None

**Returns**: Promise that resolves when connection is established

**Throws**: 
- Error on connection failure (ECONNREFUSED, ETIMEDOUT, etc.)
- Error propagates to caller for handling

**Behavior**:
- Calls `performInitialization()` (inherited from Interface base class)
- `performInitialization()` invokes `connectAsync()` if no connection exists
- Sets up TCPConnection with host, port, timeout, and keep-alive config
- Registers event handlers for data, disconnect, error, connect
- Attempts to open TCP connection
- On success: sets `online = true`, returns successfully
- On failure: throws error, triggers reconnection logic

**Side Effects**:
- Creates `connection` property (TCPConnection instance)
- Registers socket event handlers
- Sets `handlersSetup = true`
- Updates `online` status

**Example**:
```typescript
const client = new TCPClientInterface({
    name: "tcp_link",
    host: "server.example.com",
    port: 4242
});

try {
    await client.initialize();
    console.log("Connected successfully");
} catch (err) {
    console.error("Connection failed:", err.message);
}
```

#### `connect(): void`

Legacy synchronous wrapper around `connectAsync()`. Initiates connection without waiting for completion.

**Parameters**: None

**Returns**: void

**Behavior**:
- Calls `connectAsync()` internally
- Catches and logs any errors
- Returns immediately without waiting for connection
- Useful for fire-and-forget connection initiation

**Note**: Prefer `await initialize()` for modern async/await code. This method exists for compatibility with synchronous calling patterns.

**Example**:
```typescript
const client = new TCPClientInterface({
    name: "tcp_link",
    host: "server.example.com",
    port: 4242
});

// Fire-and-forget connection
client.connect();

// Check status later
setTimeout(() => {
    console.log(`Connected: ${client.online}`);
}, 1000);
```

### Data Processing Methods

#### `processOutgoing(data: Buffer): void`

Process outgoing data by framing with HDLC and transmitting over TCP connection.

**Parameters**:
- `data` (Buffer): Raw packet data to transmit

**Returns**: void

**Behavior**:
1. Check if interface is online and connection exists
2. If offline or no connection: return immediately (data dropped)
3. Apply HDLC escaping to data:
   - 0x7E → 0x7D 0x5E
   - 0x7D → 0x7D 0x5D
4. Prepend FLAG byte (0x7E)
5. Append FLAG byte (0x7E)
6. Write framed data to socket
7. Increment `txb` (transmitted bytes) counter by original data length
8. If write fails: log error and set `online = false`

**Error Handling**:
- Catches write errors and logs with context
- Sets `online = false` on error to prevent further writes
- Does not throw exceptions (errors logged only)

**Performance**:
- Escaping is O(n) with typical ~0.8% overhead
- Single Buffer.concat() operation for framing
- Async write operation doesn't block

**Example**:
```typescript
const client = new TCPClientInterface({
    name: "tcp_link",
    host: "server.example.com",
    port: 4242
});

await client.initialize();

// Send data (automatically framed)
const packet = Buffer.from("Hello, Reticulum!");
client.processOutgoing(packet);

console.log(`Transmitted: ${client.txb} bytes`);
```

### Connection Management Methods

#### `async detach(): Promise<void>`

Gracefully close the connection and release all resources.

**Parameters**: None

**Returns**: Promise that resolves when cleanup is complete

**Behavior**:
1. Set `shouldReconnect = false` to disable auto-reconnect
2. Set `online = false` to stop data processing
3. If connection exists:
   - Remove all event listeners (prevents memory leaks)
   - Set `handlersSetup = false`
   - Call `connection.close()` to close socket
   - Wait for close operation to complete
   - Clear `connection` reference (set to undefined)
4. Log any errors during closure for debugging

**Side Effects**:
- Stops reconnection attempts
- Removes all event handlers
- Closes TCP socket
- Releases connection reference
- Updates online status

**When to Use**:
- Application shutdown
- Interface reconfiguration
- Manual connection termination
- Resource cleanup before process exit

**Example**:
```typescript
const client = new TCPClientInterface({
    name: "tcp_link",
    host: "server.example.com",
    port: 4242
});

await client.initialize();

// Use interface...

// Cleanup when done
await client.detach();
console.log("Connection closed gracefully");
```

### Properties

#### `targetHost: string`

Remote hostname or IP address to connect to.

**Access**: Read-only (set in constructor)

**Type**: string

**Example Values**:
- `"192.0.2.1"` - IPv4 address
- `"2001:db8::1"` - IPv6 address
- `"server.example.com"` - DNS hostname
- `"localhost"` - Local loopback

**Example**:
```typescript
const client = new TCPClientInterface({
    name: "tcp_link",
    host: "server.example.com",
    port: 4242
});

console.log(`Target: ${client.targetHost}:${client.targetPort}`);
// Output: Target: server.example.com:4242
```

#### `targetPort: number`

Remote TCP port number to connect to.

**Access**: Read-only (set in constructor)

**Type**: number

**Range**: 1-65535

**Example Values**:
- `4242` - Default Reticulum port
- `8080` - Alternative port
- `443` - HTTPS port (requires TLS wrapper)

#### `connection: TCPConnection | undefined`

Underlying TCP connection instance.

**Access**: Read-only (managed internally)

**Type**: TCPConnection | undefined

**States**:
- `undefined` - No connection created yet or after detachment
- TCPConnection instance - Active or connecting

**Usage**: Internal property, not typically accessed by applications

#### `online: boolean`

Current connection status.

**Access**: Read-only

**Type**: boolean

**Values**:
- `true` - Connection established and operational
- `false` - Disconnected, connecting, or error state

**Updates**: Automatically updated on connection events

**Example**:
```typescript
const client = new TCPClientInterface({
    name: "tcp_link",
    host: "server.example.com",
    port: 4242
});

console.log(`Initial status: ${client.online}`); // false

await client.initialize();
console.log(`After init: ${client.online}`); // true

// Monitor status
setInterval(() => {
    console.log(`Status: ${client.online ? "ONLINE" : "OFFLINE"}`);
}, 5000);
```

#### `txb: number`

Total bytes transmitted (excluding HDLC framing overhead).

**Access**: Read-only

**Type**: number

**Units**: bytes

**Incremented**: On each `processOutgoing()` call

**Example**:
```typescript
const client = new TCPClientInterface({
    name: "tcp_link",
    host: "server.example.com",
    port: 4242
});

await client.initialize();

const packet = Buffer.from("Test data");
client.processOutgoing(packet);

console.log(`Transmitted: ${client.txb} bytes`); // 9
```

#### `rxb: number`

Total bytes received (excluding HDLC framing overhead).

**Access**: Read-only

**Type**: number

**Units**: bytes

**Incremented**: On each complete frame received

**Example**:
```typescript
console.log(`Received: ${client.rxb} bytes`);
console.log(`Total traffic: ${client.txb + client.rxb} bytes`);
```

#### `hwMtu: number`

Hardware Maximum Transmission Unit.

**Access**: Read-only

**Type**: number

**Value**: 262144 (256 KB)

**Usage**: Maximum packet size that can be sent in single operation

#### `bitrate: number`

Estimated interface bitrate.

**Access**: Read-only

**Type**: number

**Value**: 10000000 (10 Mbps)

**Usage**: Used by Transport layer for routing decisions and bandwidth estimation

#### `mode: IFMode`

Interface mode (full-duplex bidirectional).

**Access**: Read-only

**Type**: IFMode enum

**Value**: `IFMode.FULL`

**Meaning**: Interface supports both sending and receiving simultaneously

---

## TCPServerInterface API

### Constructor

#### `constructor(config: ValidatedConfig)`

Create a new TCPServerInterface instance.

**Parameters**:
- `config` (ValidatedConfig): Configuration object with the following properties:
  - `name` (string): Interface name for identification and logging
  - `address` (string): Local IP address to bind to (default: "0.0.0.0")
  - `port` (number): Local TCP port number to listen on (1-65535)

**Behavior**:
- Stores bind address and port from configuration
- Sets `mode = IFMode.FULL` for bidirectional interface
- Sets `hwMtu = 262144` (256 KB) and `bitrate = 10000000` (10 Mbps)
- Initializes empty `spawnedInterfaces` map
- Does NOT start server immediately (see `finalInit()`)

**Properties Set**:
- `name`: Interface name from config
- `bindAddress`: Local IP to bind to
- `bindPort`: Local port to listen on
- `server = undefined`: Server created later
- `spawnedInterfaces = new Map()`: Empty client map
- `online = false`: Server not started yet

**Example**:
```typescript
// Listen on all interfaces
const server = new TCPServerInterface({
    name: "public_server",
    address: "0.0.0.0",
    port: 4242
});

// Listen on specific interface
const lanServer = new TCPServerInterface({
    name: "lan_server",
    address: "192.168.1.100",
    port: 4242
});

// IPv6 dual-stack
const ipv6Server = new TCPServerInterface({
    name: "ipv6_server",
    address: "::",
    port: 4242
});
```

### Initialization Methods

#### `finalInit(): void`

Complete initialization by starting the TCP server. Called by Reticulum after interface is registered with Transport layer.

**Parameters**: None

**Returns**: void

**Behavior**:
1. Call `startServer()` to create and start Node.js net.Server
2. Register 'error' handler before `listen()` to catch immediate errors
3. Call `server.listen(bindPort, bindAddress)`
4. On success: set `online = true`, log listening message
5. On error: log error, set `online = false`

**Why Delayed Start**: Server must be registered with Transport layer before accepting connections. This ensures spawned client interfaces have valid transport reference.

**Example**:
```typescript
const server = new TCPServerInterface({
    name: "tcp_server",
    address: "0.0.0.0",
    port: 4242
});

// Reticulum calls finalInit() automatically after registration
reticulum.registerInterface(server);

// Server is now listening
console.log(`Server online: ${server.online}`);
```

### Client Management Methods

#### `clientCount(): number`

Return the number of currently connected clients.

**Parameters**: None

**Returns**: Number of active client connections

**Implementation**: Returns `spawnedInterfaces.size`

**Example**:
```typescript
const server = new TCPServerInterface({
    name: "tcp_server",
    address: "0.0.0.0",
    port: 4242
});

// Monitor client connections
setInterval(() => {
    console.log(`Connected clients: ${server.clientCount()}`);
}, 5000);
```

### Connection Management Methods

#### `async detach(): Promise<void>`

Gracefully stop the server and close all client connections.

**Parameters**: None

**Returns**: Promise that resolves when all cleanup is complete

**Behavior**:
1. Set `online = false` immediately
2. Iterate through `spawnedInterfaces` map:
   - Call `detach()` on each TCPClientInterface
   - Log any errors during client detachment
3. Clear `spawnedInterfaces` map
4. If server exists:
   - Call `server.close()` to stop accepting new connections
   - Wait for close callback
   - Clear `server` reference
   - Log any errors during server closure

**Side Effects**:
- Stops accepting new connections
- Closes all active client connections
- Clears spawned interfaces map
- Releases server socket
- Updates online status

**Example**:
```typescript
const server = new TCPServerInterface({
    name: "tcp_server",
    address: "0.0.0.0",
    port: 4242
});

// Start server
reticulum.registerInterface(server);

// Later, shutdown gracefully
await server.detach();
console.log("Server stopped, all clients disconnected");
```

### Properties

#### `bindAddress: string`

Local IP address the server is bound to.

**Access**: Read-only (set in constructor)

**Type**: string

**Default**: "0.0.0.0" (all interfaces)

**Example Values**:
- `"0.0.0.0"` - All IPv4 interfaces
- `"::"` - All IPv6 interfaces (dual-stack)
- `"192.168.1.100"` - Specific IPv4 interface
- `"127.0.0.1"` - Loopback only (local connections)

**Example**:
```typescript
const server = new TCPServerInterface({
    name: "tcp_server",
    address: "0.0.0.0",
    port: 4242
});

console.log(`Listening on ${server.bindAddress}:${server.bindPort}`);
// Output: Listening on 0.0.0.0:4242
```

#### `bindPort: number`

Local TCP port number the server is listening on.

**Access**: Read-only (set in constructor)

**Type**: number

**Range**: 1-65535

**Example Values**:
- `4242` - Default Reticulum port
- `8080` - Alternative port
- `1024-49151` - Registered ports (recommended)

#### `server: net.Server | undefined`

Node.js TCP server instance.

**Access**: Read-only (managed internally)

**Type**: net.Server | undefined

**States**:
- `undefined` - Server not started or after detachment
- net.Server instance - Server listening for connections

**Usage**: Internal property, not typically accessed by applications

#### `spawnedInterfaces: Map<string, TCPClientInterface>`

Map of client address to spawned TCPClientInterface instances.

**Access**: Read-only (managed internally)

**Type**: Map<string, TCPClientInterface>

**Key Format**: `"remoteAddress:remotePort"` (e.g., "192.168.1.100:54321")

**Value**: TCPClientInterface instance for that client

**Usage**: Internal tracking of client connections

**Example**:
```typescript
// Iterate through connected clients (advanced usage)
for (const [clientAddr, clientInterface] of server.spawnedInterfaces) {
    console.log(`Client ${clientAddr}: ${clientInterface.online}`);
}
```

#### `online: boolean`

Server operational status.

**Access**: Read-only

**Type**: boolean

**Values**:
- `true` - Server listening and accepting connections
- `false` - Server not started, error, or stopped

**Example**:
```typescript
const server = new TCPServerInterface({
    name: "tcp_server",
    address: "0.0.0.0",
    port: 4242
});

console.log(`Initial status: ${server.online}`); // false

reticulum.registerInterface(server);
console.log(`After start: ${server.online}`); // true
```

---

## Constants

### TCPClientInterface Constants

#### `HW_MTU: number = 262144`

Hardware Maximum Transmission Unit (256 KB).

**Usage**: Maximum packet size for single transmission

**Rationale**: Large MTU enables efficient bulk transfers with minimal overhead

#### `BITRATE_GUESS: number = 10000000`

Estimated interface bitrate (10 Mbps).

**Usage**: Used by Transport layer for routing decisions

**Rationale**: Conservative estimate for typical Internet connections

#### `DEFAULT_IFAC_SIZE: number = 16`

Default interface access code size (not currently used in TypeScript implementation).

**Usage**: Reserved for future interface authentication features

#### `RECONNECT_WAIT: number = 5`

Seconds to wait between reconnection attempts.

**Usage**: Delay between automatic reconnection attempts

**Rationale**: Prevents excessive reconnection attempts and network congestion

#### `MAX_RECONNECT_ATTEMPTS: number = 100`

Maximum number of reconnection attempts before giving up.

**Usage**: Limit on reconnection loop iterations

**Rationale**: 100 attempts × 5 seconds = 500 seconds (8.3 minutes) of retries

#### `HDLC_BUFFER_MAX: number = 1048576`

Maximum size of HDLC framebuffer (1 MB).

**Usage**: Limit on framebuffer growth to prevent memory exhaustion

**Rationale**: Protects against malicious or malformed frames

### TCPServerInterface Constants

#### `HW_MTU: number = 262144`

Hardware Maximum Transmission Unit (256 KB).

**Usage**: Same as client interface

#### `BITRATE_GUESS: number = 10000000`

Estimated interface bitrate (10 Mbps).

**Usage**: Same as client interface

#### `DEFAULT_IFAC_SIZE: number = 16`

Default interface access code size (reserved).

**Usage**: Same as client interface

---

## Usage Examples

### Example 1: Basic TCP Client

Simple client connection to remote server.

```typescript
import { TCPClientInterface } from './interfaces/TCPInterface';
import { Reticulum } from './Reticulum';

async function basicClient() {
    // Initialize Reticulum
    const reticulum = new Reticulum();
    await reticulum.initialize();

    // Create TCP client interface
    const client = new TCPClientInterface({
        name: "basic_client",
        host: "server.example.com",
        port: 4242
    });

    // Connect
    try {
        await client.initialize();
        console.log("Connected successfully");
        console.log(`Status: ${client.online ? "ONLINE" : "OFFLINE"}`);
    } catch (err) {
        console.error("Connection failed:", err.message);
    }

    // Interface is now ready for Reticulum operations
    // Packets will be routed automatically

    // Cleanup on shutdown
    process.on('SIGINT', async () => {
        console.log("Shutting down...");
        await client.detach();
        process.exit(0);
    });
}

basicClient();
```

### Example 2: Basic TCP Server

Simple server accepting client connections.

```typescript
import { TCPServerInterface } from './interfaces/TCPInterface';
import { Reticulum } from './Reticulum';

async function basicServer() {
    // Initialize Reticulum
    const reticulum = new Reticulum();
    await reticulum.initialize();

    // Create TCP server interface
    const server = new TCPServerInterface({
        name: "basic_server",
        address: "0.0.0.0",
        port: 4242
    });

    // Register with Reticulum (starts server automatically)
    reticulum.registerInterface(server);

    console.log(`Server listening on ${server.bindAddress}:${server.bindPort}`);

    // Monitor client connections
    setInterval(() => {
        console.log(`Connected clients: ${server.clientCount()}`);
    }, 10000);

    // Cleanup on shutdown
    process.on('SIGINT', async () => {
        console.log("Shutting down server...");
        await server.detach();
        console.log("Server stopped");
        process.exit(0);
    });
}

basicServer();
```

### Example 3: Client with Reconnection Monitoring

Monitor reconnection attempts and status changes.

```typescript
import { TCPClientInterface } from './interfaces/TCPInterface';
import { Reticulum } from './Reticulum';
import { rnsLog, LogLevel } from './RNS';

async function monitoredClient() {
    const reticulum = new Reticulum();
    await reticulum.initialize();

    const client = new TCPClientInterface({
        name: "monitored_client",
        host: "unreliable.example.com",
        port: 4242
    });

    // Track connection status
    let wasOnline = false;

    setInterval(() => {
        const isOnline = client.online;
        
        if (isOnline !== wasOnline) {
            if (isOnline) {
                console.log("✓ Connection established");
                console.log(`  Target: ${client.targetHost}:${client.targetPort}`);
            } else {
                console.log("✗ Connection lost, reconnecting...");
            }
            wasOnline = isOnline;
        }
    }, 1000);

    // Monitor traffic
    setInterval(() => {
        console.log(`Traffic: TX=${client.txb} bytes, RX=${client.rxb} bytes`);
    }, 30000);

    try {
        await client.initialize();
        console.log("Initial connection successful");
    } catch (err) {
        console.error("Initial connection failed, will retry:", err.message);
    }

    // Let it run indefinitely (automatic reconnection)
    process.on('SIGINT', async () => {
        console.log("Shutting down...");
        await client.detach();
        process.exit(0);
    });
}

monitoredClient();
```

### Example 4: Server with Multiple Clients

Track and monitor multiple client connections.

```typescript
import { TCPServerInterface } from './interfaces/TCPInterface';
import { Reticulum } from './Reticulum';

async function multiClientServer() {
    const reticulum = new Reticulum();
    await reticulum.initialize();

    const server = new TCPServerInterface({
        name: "multi_server",
        address: "0.0.0.0",
        port: 4242
    });

    reticulum.registerInterface(server);

    console.log("Multi-client server started");
    console.log(`Listening on ${server.bindAddress}:${server.bindPort}`);

    // Track client statistics
    let maxClients = 0;
    let totalConnections = 0;
    let lastClientCount = 0;

    setInterval(() => {
        const currentCount = server.clientCount();
        
        // Update max clients
        if (currentCount > maxClients) {
            maxClients = currentCount;
        }
        
        // Detect new connections
        if (currentCount > lastClientCount) {
            totalConnections += (currentCount - lastClientCount);
            console.log(`New client connected (total: ${currentCount})`);
        } else if (currentCount < lastClientCount) {
            console.log(`Client disconnected (remaining: ${currentCount})`);
        }
        
        lastClientCount = currentCount;
    }, 1000);

    // Periodic statistics report
    setInterval(() => {
        console.log("\n=== Server Statistics ===");
        console.log(`Current clients: ${server.clientCount()}`);
        console.log(`Peak clients: ${maxClients}`);
        console.log(`Total connections: ${totalConnections}`);
        console.log(`Status: ${server.online ? "ONLINE" : "OFFLINE"}`);
        console.log("========================\n");
    }, 60000);

    process.on('SIGINT', async () => {
        console.log("Shutting down server...");
        console.log(`Final stats: ${totalConnections} total connections`);
        await server.detach();
        process.exit(0);
    });
}

multiClientServer();
```

### Example 5: Keep-Alive Configuration

Configure keep-alive parameters for connection health monitoring.

```typescript
import { TCPClientInterface } from './interfaces/TCPInterface';
import { TCPConnection, TCPConfig } from './interfaces/PhysicalConnection';
import { Reticulum } from './Reticulum';

async function keepAliveClient() {
    const reticulum = new Reticulum();
    await reticulum.initialize();

    // Create client interface
    const client = new TCPClientInterface({
        name: "keepalive_client",
        host: "server.example.com",
        port: 4242
    });

    // Keep-alive is enabled by default in TCPConnection
    // To customize, you would need to modify TCPConnection configuration
    // before calling initialize()
    
    await client.initialize();

    console.log("Client connected with keep-alive enabled");
    console.log("Keep-alive probes will detect broken connections");

    // Monitor connection health
    setInterval(() => {
        if (client.online) {
            console.log("✓ Connection healthy (keep-alive active)");
        } else {
            console.log("✗ Connection broken (detected by keep-alive)");
        }
    }, 10000);

    process.on('SIGINT', async () => {
        await client.detach();
        process.exit(0);
    });
}

keepAliveClient();
```

### Example 6: Error Handling

Comprehensive error handling for connection failures.

```typescript
import { TCPClientInterface } from './interfaces/TCPInterface';
import { Reticulum } from './Reticulum';

async function errorHandlingClient() {
    const reticulum = new Reticulum();
    await reticulum.initialize();

    const client = new TCPClientInterface({
        name: "error_handling_client",
        host: "server.example.com",
        port: 4242
    });

    // Handle initial connection
    try {
        await client.initialize();
        console.log("✓ Connected successfully");
    } catch (err) {
        const error = err as NodeJS.ErrnoException;
        
        switch (error.code) {
            case 'ECONNREFUSED':
                console.error("✗ Connection refused - server not listening");
                console.error("  Check that server is running and port is correct");
                break;
                
            case 'ETIMEDOUT':
                console.error("✗ Connection timeout");
                console.error("  Check network connectivity and firewall rules");
                break;
                
            case 'ENETUNREACH':
                console.error("✗ Network unreachable");
                console.error("  Check network configuration and routing");
                break;
                
            case 'EHOSTUNREACH':
                console.error("✗ Host unreachable");
                console.error("  Check host address and network path");
                break;
                
            case 'ENOTFOUND':
                console.error("✗ Hostname not found");
                console.error("  Check DNS configuration and hostname spelling");
                break;
                
            default:
                console.error(`✗ Connection error: ${error.message}`);
                console.error(`  Error code: ${error.code || 'unknown'}`);
        }
        
        console.log("Automatic reconnection will attempt recovery...");
    }

    // Monitor reconnection attempts
    let reconnectCount = 0;
    setInterval(() => {
        if (!client.online) {
            reconnectCount++;
            if (reconnectCount % 10 === 0) {
                console.log(`Still attempting reconnection (${reconnectCount} checks)`);
            }
        } else {
            if (reconnectCount > 0) {
                console.log(`✓ Reconnected after ${reconnectCount} checks`);
                reconnectCount = 0;
            }
        }
    }, 1000);

    process.on('SIGINT', async () => {
        await client.detach();
        process.exit(0);
    });
}

errorHandlingClient();
```

### Example 7: Performance Tuning

Optimize TCP interface for high-throughput scenarios.

```typescript
import { TCPClientInterface } from './interfaces/TCPInterface';
import { Reticulum } from './Reticulum';

async function highPerformanceClient() {
    const reticulum = new Reticulum();
    await reticulum.initialize();

    const client = new TCPClientInterface({
        name: "high_perf_client",
        host: "server.example.com",
        port: 4242
    });

    await client.initialize();

    console.log("High-performance client connected");
    console.log(`MTU: ${client.hwMtu} bytes (${client.hwMtu / 1024} KB)`);
    console.log(`Estimated bitrate: ${client.bitrate / 1000000} Mbps`);

    // Performance monitoring
    let lastTxb = 0;
    let lastRxb = 0;
    let lastTime = Date.now();

    setInterval(() => {
        const now = Date.now();
        const elapsed = (now - lastTime) / 1000; // seconds
        
        const txDelta = client.txb - lastTxb;
        const rxDelta = client.rxb - lastRxb;
        
        const txRate = (txDelta * 8) / elapsed / 1000000; // Mbps
        const rxRate = (rxDelta * 8) / elapsed / 1000000; // Mbps
        
        console.log(`TX: ${txRate.toFixed(2)} Mbps, RX: ${rxRate.toFixed(2)} Mbps`);
        console.log(`Total: TX=${(client.txb / 1024 / 1024).toFixed(2)} MB, RX=${(client.rxb / 1024 / 1024).toFixed(2)} MB`);
        
        lastTxb = client.txb;
        lastRxb = client.rxb;
        lastTime = now;
    }, 5000);

    // Tips for performance optimization:
    console.log("\nPerformance Tips:");
    console.log("1. Use large packets to maximize MTU utilization");
    console.log("2. Batch small messages when possible");
    console.log("3. Monitor framebuffer size (should stay small)");
    console.log("4. Ensure network has sufficient bandwidth");
    console.log("5. Minimize packet fragmentation at IP layer");

    process.on('SIGINT', async () => {
        await client.detach();
        process.exit(0);
    });
}

highPerformanceClient();
```

### Example 8: Integration with Reticulum

Complete example showing TCP interface integration with Reticulum features.

```typescript
import { TCPClientInterface } from './interfaces/TCPInterface';
import { Reticulum } from './Reticulum';
import { Identity } from './Identity';
import { Destination } from './Destination';

async function fullIntegration() {
    // Initialize Reticulum with TCP interface
    const reticulum = new Reticulum();
    await reticulum.initialize();

    // Create and register TCP client
    const client = new TCPClientInterface({
        name: "integration_client",
        host: "server.example.com",
        port: 4242
    });

    await client.initialize();
    console.log("TCP interface initialized");

    // Create identity for this node
    const identity = new Identity();
    console.log(`Node identity: ${identity.hash.toString('hex')}`);

    // Create destination for receiving messages
    const destination = new Destination(
        identity,
        Destination.IN,
        Destination.SINGLE,
        "example_app",
        "message_receiver"
    );

    // Register packet callback
    destination.setPacketCallback((data: Buffer, packet: any) => {
        console.log(`Received message: ${data.toString('utf8')}`);
        console.log(`Via interface: ${packet.receiving_interface.name}`);
    });

    console.log(`Destination announced: ${destination.hash.toString('hex')}`);

    // Monitor interface status
    setInterval(() => {
        console.log(`\nInterface Status:`);
        console.log(`  Name: ${client.name}`);
        console.log(`  Online: ${client.online}`);
        console.log(`  Target: ${client.targetHost}:${client.targetPort}`);
        console.log(`  TX: ${client.txb} bytes`);
        console.log(`  RX: ${client.rxb} bytes`);
        console.log(`\nDestination: ${destination.hash.toString('hex')}`);
    }, 30000);

    // Graceful shutdown
    process.on('SIGINT', async () => {
        console.log("\nShutting down...");
        await client.detach();
        console.log("Cleanup complete");
        process.exit(0);
    });
}

fullIntegration();
```

---

## Performance Optimization

### Maximizing Throughput

**Use Large Packets**:
- TCP interface supports 262 KB MTU
- Larger packets reduce HDLC framing overhead (2 bytes per packet)
- Example: 256 KB packet has 0.00078% overhead, 1 KB packet has 0.2% overhead
- Batch small messages into larger packets when possible

**Minimize Packet Fragmentation**:
- TCP automatically handles segmentation
- Large packets may be fragmented at IP layer
- Consider path MTU discovery for optimal sizing
- Monitor for excessive fragmentation with network tools

**Monitor Buffer Usage**:
- Track framebuffer size (should stay small for healthy connections)
- Large framebuffers indicate slow processing or large incoming packets
- Alert on approaching 1 MB limit (HDLC_BUFFER_MAX)
- Investigate causes of buffer growth (slow network, large messages)

### Minimizing Latency

**Connection Establishment**:
- DNS resolution adds latency on first connection
- Use IP addresses instead of hostnames for lowest latency
- Connection establishment typically 10-100ms depending on network
- Keep-alive maintains established connections

**Data Transmission**:
- HDLC framing adds minimal CPU overhead
- Network latency dominates (RTT between nodes)
- TCP Nagle's algorithm may batch small writes (disabled with NO_DELAY)
- Monitor actual latency with ping or application-level timestamps

**Reconnection Handling**:
- Default 5-second delay between reconnection attempts
- Modify RECONNECT_WAIT constant for faster retry (at cost of network load)
- Consider exponential backoff for production systems
- Balance recovery speed with network congestion

### Resource Management

**Memory Optimization**:
- Framebuffer limited to 1 MB per connection
- Array-based framebuffer for O(n) efficiency
- Buffer released after frame processing with Buffer.from()
- Monitor memory growth with Node.js heap profiling

**CPU Optimization**:
- Event-driven I/O minimizes CPU usage
- HDLC escape/unescape is O(n) with minimal overhead
- Avoid synchronous operations in data path
- Use Node.js clustering for multi-core systems

**File Descriptor Management**:
- One socket per TCPClientInterface
- One server socket plus one per client for TCPServerInterface
- Monitor with `ulimit -n` on Unix systems
- Set appropriate system limits for server deployments

### Scaling Considerations

**Server Capacity**:
- Default Node.js can handle thousands of connections
- Memory usage: ~1-2 MB per connection (framebuffer + overhead)
- CPU usage: Depends on traffic volume, not connection count
- Consider load balancing for very large deployments

**Client Connections**:
- Each client interface operates independently
- No central bottleneck for client connections
- Reconnection logic scales linearly
- Monitor reconnection frequency under load

**Network Bandwidth**:
- Estimated 10 Mbps per interface (conservative)
- Actual throughput depends on network conditions
- Monitor actual bandwidth with traffic statistics
- Consider QoS policies for critical traffic

---

## Error Handling

### Connection Errors

**ECONNREFUSED** - Connection refused:
- **Cause**: Server not listening on specified port
- **Detection**: Immediate on connection attempt
- **Recovery**: Automatic reconnection with 5-second interval
- **Action**: Verify server is running and port is correct

**ETIMEDOUT** - Connection timeout:
- **Cause**: Network unreachable or firewall blocking
- **Detection**: After connection timeout (default 5 seconds)
- **Recovery**: Automatic reconnection
- **Action**: Check network connectivity and firewall rules

**ENETUNREACH** - Network unreachable:
- **Cause**: No route to destination network
- **Detection**: Immediate on connection attempt
- **Recovery**: Automatic reconnection
- **Action**: Verify network configuration and routing tables

**EHOSTUNREACH** - Host unreachable:
- **Cause**: No route to destination host
- **Detection**: Immediate or after ARP timeout
- **Recovery**: Automatic reconnection
- **Action**: Verify host address and network path

**ENOTFOUND** - Hostname not found:
- **Cause**: DNS resolution failure
- **Detection**: Immediate on connection attempt
- **Recovery**: Automatic reconnection (retry DNS resolution)
- **Action**: Verify hostname spelling and DNS configuration

### Socket Errors

**EPIPE** - Broken pipe:
- **Cause**: Write to closed socket
- **Detection**: On write operation
- **Recovery**: Automatic reconnection
- **Action**: Normal during disconnection, no action needed

**ECONNRESET** - Connection reset by peer:
- **Cause**: Remote side forcefully closed connection
- **Detection**: On read or write operation
- **Recovery**: Automatic reconnection
- **Action**: Check remote side logs for cause

**EADDRINUSE** - Address already in use:
- **Cause**: Server port already bound by another process
- **Detection**: On server start
- **Recovery**: None (manual intervention required)
- **Action**: Stop conflicting process or choose different port

### HDLC Framing Errors

**Buffer Overflow**:
- **Cause**: Framebuffer exceeds 1 MB limit
- **Detection**: In processFrames() method
- **Recovery**: Framebuffer cleared, data discarded
- **Action**: Investigate cause (malicious traffic, malformed frames, very large packets)
- **Prevention**: Ensure reasonable packet sizes, monitor buffer growth

**Malformed Frames**:
- **Cause**: Invalid escape sequences or missing flags
- **Detection**: Empty frame after unescaping
- **Recovery**: Frame discarded, processing continues
- **Action**: Log occurrence, investigate if frequent

### Application Errors

**Interface Not Online**:
- **Cause**: Attempting operations while disconnected
- **Detection**: Check `online` property
- **Recovery**: Wait for reconnection or manual reconnect
- **Action**: Check connection status before critical operations

```typescript
if (!client.online) {
    console.warn("Interface offline, operation deferred");
    // Queue operation or wait for reconnection
}
```

**Detachment During Operation**:
- **Cause**: Interface detached while processing data
- **Detection**: Connection becomes undefined
- **Recovery**: None (intentional detachment)
- **Action**: Ensure proper shutdown sequencing

### Error Logging

**Log Levels**:
- ERROR: Connection failures, socket errors, critical issues
- WARNING: Disconnections, reconnection attempts, buffer issues
- INFO: Successful connections, important state changes
- VERBOSE: Connection attempts, detailed status
- DEBUG: Detailed internal operations, troubleshooting

**Example Error Logging**:
```typescript
import { rnsLog, LogLevel } from './RNS';

// Errors logged automatically by TCP interface
// Application can add additional logging:

const client = new TCPClientInterface({
    name: "logged_client",
    host: "server.example.com",
    port: 4242
});

try {
    await client.initialize();
    rnsLog("Client initialized successfully", LogLevel.INFO);
} catch (err) {
    rnsLog(`Client initialization failed: ${err.message}`, LogLevel.ERROR);
    // Additional application-specific error handling
}
```

---

## Integration Guide

### Integrating with Reticulum

**Step 1: Initialize Reticulum**:
```typescript
import { Reticulum } from './Reticulum';

const reticulum = new Reticulum();
await reticulum.initialize();
```

**Step 2: Create TCP Interface**:
```typescript
import { TCPClientInterface } from './interfaces/TCPInterface';

const client = new TCPClientInterface({
    name: "my_tcp_link",
    host: "server.example.com",
    port: 4242
});
```

**Step 3: Initialize Interface**:
```typescript
await client.initialize();
```

**Step 4: Interface Automatically Registered**:
- Reticulum discovers and registers interfaces
- No explicit registration needed for client interfaces
- Server interfaces registered with `reticulum.registerInterface(server)`

**Step 5: Use Reticulum Features**:
- Create destinations
- Send packets
- Establish links
- TCP interface handles routing transparently

### Configuration File Integration

**Reticulum Config Format**:
```ini
[interfaces]

[[TCP Client Interface]]
type = TCPClientInterface
enabled = yes
host = server.example.com
port = 4242

[[TCP Server Interface]]
type = TCPServerInterface
enabled = yes
address = 0.0.0.0
port = 4242
```

**Loading from Config**:
```typescript
// Reticulum automatically creates interfaces from config
const reticulum = new Reticulum('./config/reticulum.conf');
await reticulum.initialize();

// Interfaces created and initialized automatically
```

### Transport Layer Integration

**Automatic Integration**:
- TCP interface extends Interface base class
- Transport layer calls `processOutgoing(data)` to send packets
- Interface calls `transport.inbound(data, this)` for received packets
- No manual integration required

**Data Flow**:
```
Application
    ↓
Destination
    ↓
Transport.outbound(packet, interface)
    ↓
TCPClientInterface.processOutgoing(data)
    ↓
HDLC framing
    ↓
Socket transmission
```

### Multiple Interface Configuration

**Using Multiple TCP Interfaces**:
```typescript
// Backbone link to main hub
const backbone = new TCPClientInterface({
    name: "backbone_link",
    host: "hub.example.com",
    port: 4242
});

// Local relay server
const localRelay = new TCPServerInterface({
    name: "local_relay",
    address: "0.0.0.0",
    port: 4243
});

// Redundant backup link
const backup = new TCPClientInterface({
    name: "backup_link",
    host: "backup.example.com",
    port: 4242
});

await backbone.initialize();
reticulum.registerInterface(localRelay);
await backup.initialize();

// Transport layer routes packets automatically
// Uses fastest/most reliable path
```

### Hybrid Network Topology

**Combining Interface Types**:
```typescript
// TCP for Internet connectivity
const internet = new TCPClientInterface({
    name: "internet_link",
    host: "remote.example.com",
    port: 4242
});

// Serial for local radio
const radio = new SerialInterface({
    name: "radio_link",
    port: "/dev/ttyUSB0",
    speed: 115200
});

// UDP for local multicast
const local = new UDPInterface({
    name: "local_multicast",
    group: "239.255.0.1",
    port: 4242
});

// All interfaces work together
// Packets routed through optimal path
```

---

## Best Practices

### Configuration Best Practices

1. **Use Descriptive Interface Names**:
```typescript
// Good: Clear and descriptive
const client = new TCPClientInterface({
    name: "backbone_to_datacenter_1",
    host: "dc1.example.com",
    port: 4242
});

// Avoid: Generic and uninformative
const client = new TCPClientInterface({
    name: "tcp1",
    host: "10.0.0.1",
    port: 4242
});
```

2. **Document Network Topology**:
- Maintain diagram of network connections
- Record IP addresses, ports, and purposes
- Track interface configurations in version control
- Keep network documentation up to date

3. **Use Standard Ports**:
- Default Reticulum port: 4242
- Document any non-standard ports
- Avoid well-known ports without privileges
- Register custom ports with network team

### Reliability Best Practices

1. **Monitor Connection Health**:
```typescript
setInterval(() => {
    if (!client.online) {
        console.warn(`Interface ${client.name} is offline`);
        // Alert monitoring system
        // Check network connectivity
    }
}, 30000);
```

2. **Implement Health Checks**:
```typescript
async function healthCheck() {
    const issues = [];
    
    if (!client.online) {
        issues.push("Interface offline");
    }
    
    if (client.reconnectAttempts > 10) {
        issues.push("Frequent reconnections");
    }
    
    if (issues.length > 0) {
        console.error("Health check failed:", issues);
        // Take corrective action
    }
}

setInterval(healthCheck, 60000);
```

3. **Plan for Failures**:
- Design for automatic recovery
- Have manual intervention procedures
- Implement fallback mechanisms
- Test failure scenarios regularly

### Security Best Practices

1. **Restrict Server Binding**:
```typescript
// Production: Bind to specific interface
const server = new TCPServerInterface({
    name: "secure_server",
    address: "192.168.1.100", // Not 0.0.0.0
    port: 4242
});

// Development: All interfaces OK
const devServer = new TCPServerInterface({
    name: "dev_server",
    address: "0.0.0.0",
    port: 4242
});
```

2. **Use Firewall Rules**:
- Limit source addresses
- Rate limit connections
- Block after failed attempts
- Log connection attempts

3. **Enable Encryption**:
- Reticulum provides encryption at protocol level
- Consider additional transport security (VPN, SSH tunnel)
- Monitor for unencrypted connections
- Use TLS wrapper for defense-in-depth

### Performance Best Practices

1. **Batch Small Messages**:
```typescript
const messageQueue: Buffer[] = [];

function queueMessage(data: Buffer) {
    messageQueue.push(data);
    
    // Flush when batch is large enough
    if (messageQueue.length >= 10) {
        flushQueue();
    }
}

function flushQueue() {
    if (messageQueue.length === 0) return;
    
    const batched = Buffer.concat(messageQueue);
    client.processOutgoing(batched);
    messageQueue.length = 0;
}

// Periodic flush for low-traffic periods
setInterval(flushQueue, 1000);
```

2. **Monitor Resource Usage**:
```typescript
setInterval(() => {
    const memUsage = process.memoryUsage();
    console.log(`Memory: ${(memUsage.heapUsed / 1024 / 1024).toFixed(2)} MB`);
    console.log(`Connections: ${server.clientCount()}`);
}, 60000);
```

3. **Optimize for Your Use Case**:
- High throughput: Use large packets, monitor bandwidth
- Low latency: Use direct IP addresses, minimize hops
- High reliability: Enable keep-alive, monitor reconnections
- Many connections: Monitor file descriptors, memory usage

### Operational Best Practices

1. **Implement Comprehensive Logging**:
```typescript
import { rnsLog, LogLevel } from './RNS';

// Log important events
rnsLog("Starting TCP client", LogLevel.INFO);
rnsLog(`Connecting to ${host}:${port}`, LogLevel.VERBOSE);
rnsLog(`Connection established`, LogLevel.INFO);
rnsLog(`Error: ${err.message}`, LogLevel.ERROR);
```

2. **Monitor Key Metrics**:
- Connection count and status
- Bytes transmitted and received
- Reconnection frequency
- Error rates and types
- Resource usage (memory, CPU, FDs)

3. **Plan Maintenance Windows**:
- Schedule server restarts during low-traffic periods
- Test reconnection logic before maintenance
- Monitor client reconnection after server restart
- Communicate maintenance windows to users

4. **Test Thoroughly**:
- Unit tests for interface functionality
- Integration tests with Reticulum
- Stress tests for high load
- Failure tests for error handling
- Network simulation tests (latency, packet loss)

---

## Troubleshooting

### Connection Issues

**Problem**: Client cannot connect to server

**Possible Causes**:
1. Server not running
   - Check: `ps aux | grep node`
   - Fix: Start server application

2. Wrong host or port
   - Check: Configuration values
   - Fix: Verify server address and port

3. Firewall blocking connection
   - Check: `telnet host port` or `nc -zv host port`
   - Fix: Add firewall rule to allow TCP traffic

4. Network unreachable
   - Check: `ping host`
   - Fix: Verify network configuration and routing

**Diagnostic Steps**:
```typescript
// Enable verbose logging
import { rnsLog, LogLevel, setLogLevel } from './RNS';
setLogLevel(LogLevel.VERBOSE);

// Check connection status
console.log(`Online: ${client.online}`);
console.log(`Target: ${client.targetHost}:${client.targetPort}`);

// Monitor reconnection attempts
// Check logs for connection errors and retry attempts
```

### Server Issues

**Problem**: Server cannot start (EADDRINUSE)

**Possible Causes**:
1. Port already in use by another process
   - Check: `netstat -an | grep LISTEN | grep :4242`
   - Or: `lsof -i :4242`
   - Fix: Stop conflicting process or choose different port

2. Permission denied (ports < 1024)
   - Check: Port number in configuration
   - Fix: Use port ≥ 1024 or run with elevated privileges

**Problem**: Server not accepting connections

**Possible Causes**:
1. Wrong bind address
   - Check: Server bound to 127.0.0.1 (loopback only)
   - Fix: Use 0.0.0.0 for all interfaces

2. Firewall blocking incoming
   - Check: Firewall rules
   - Fix: Allow incoming TCP on server port

**Diagnostic Steps**:
```typescript
// Check server status
console.log(`Server online: ${server.online}`);
console.log(`Bind: ${server.bindAddress}:${server.bindPort}`);
console.log(`Clients: ${server.clientCount()}`);

// Test connectivity from client machine
// telnet server.example.com 4242
```

### Data Transfer Issues

**Problem**: No data being received

**Possible Causes**:
1. Interface offline
   - Check: `client.online` property
   - Fix: Wait for reconnection or manually reconnect

2. HDLC framing errors
   - Check: Logs for buffer overflow or malformed frames
   - Fix: Investigate packet sizes and malicious traffic

3. Transport layer not forwarding
   - Check: Transport registration
   - Fix: Ensure interface registered with Reticulum

**Problem**: Data corruption or packet loss

**Possible Causes**:
1. HDLC escape sequence errors (rare)
   - Check: Compare sent vs received data
   - Fix: Report bug with detailed logs

2. TCP retransmission failures (network issue)
   - Check: Network statistics (packet loss, errors)
   - Fix: Improve network reliability

**Diagnostic Steps**:
```typescript
// Monitor traffic
console.log(`TX: ${client.txb} bytes`);
console.log(`RX: ${client.rxb} bytes`);

// Check for traffic flow
const lastTxb = client.txb;
setTimeout(() => {
    if (client.txb === lastTxb) {
        console.warn("No data transmitted in last 10 seconds");
    }
}, 10000);
```

### Performance Issues

**Problem**: Low throughput

**Possible Causes**:
1. Small packet sizes
   - Check: Average packet size
   - Fix: Batch small messages, use larger packets

2. Network congestion
   - Check: Network bandwidth utilization
   - Fix: QoS policies, upgrade network capacity

3. CPU bottleneck
   - Check: CPU usage
   - Fix: Optimize code, use clustering

**Problem**: High latency

**Possible Causes**:
1. Network latency (RTT)
   - Check: `ping` latency to server
   - Fix: Use closer servers, improve network path

2. DNS resolution delays
   - Check: DNS query time
   - Fix: Use IP addresses instead of hostnames

3. TCP Nagle's algorithm batching
   - Check: Packet sizes and timing
   - Fix: Already disabled with TCP_NODELAY

**Diagnostic Steps**:
```typescript
// Measure throughput
let lastTxb = 0;
let lastTime = Date.now();

setInterval(() => {
    const now = Date.now();
    const elapsed = (now - lastTime) / 1000;
    const txDelta = client.txb - lastTxb;
    const throughput = (txDelta * 8) / elapsed / 1000000; // Mbps
    
    console.log(`Throughput: ${throughput.toFixed(2)} Mbps`);
    
    lastTxb = client.txb;
    lastTime = now;
}, 5000);
```

### Memory Issues

**Problem**: High memory usage

**Possible Causes**:
1. Large framebuffers
   - Check: Monitor framebuffer size (not directly exposed)
   - Fix: Investigate slow processing or large packets

2. Many client connections
   - Check: `server.clientCount()`
   - Fix: Limit concurrent connections, add load balancing

3. Memory leak
   - Check: Heap profile over time
   - Fix: Ensure proper cleanup, report bug

**Problem**: Buffer overflow errors

**Possible Causes**:
1. Very large incoming packets
   - Check: Logs for buffer overflow warnings
   - Fix: Increase HDLC_BUFFER_MAX or reduce packet sizes

2. Slow packet processing
   - Check: CPU usage and processing delays
   - Fix: Optimize processing, add rate limiting

**Diagnostic Steps**:
```typescript
// Monitor memory usage
setInterval(() => {
    const memUsage = process.memoryUsage();
    console.log(`Heap Used: ${(memUsage.heapUsed / 1024 / 1024).toFixed(2)} MB`);
    console.log(`Heap Total: ${(memUsage.heapTotal / 1024 / 1024).toFixed(2)} MB`);
    
    // Alert on excessive growth
    if (memUsage.heapUsed > 1024 * 1024 * 1024) { // 1 GB
        console.warn("High memory usage detected");
    }
}, 60000);
```

### Reconnection Issues

**Problem**: Frequent reconnections

**Possible Causes**:
1. Unstable network connection
   - Check: Network statistics, ping stability
   - Fix: Improve network reliability, use redundant links

2. Server capacity limits
   - Check: Server resource usage
   - Fix: Scale server, add load balancing

3. Firewall closing idle connections
   - Check: Firewall timeout settings
   - Fix: Reduce keep-alive interval, maintain traffic

**Problem**: Reconnection not working

**Possible Causes**:
1. Maximum attempts reached
   - Check: Logs for "Maximum reconnection attempts reached"
   - Fix: Manual intervention required, restart application

2. `shouldReconnect` set to false
   - Check: Interface detached prematurely
   - Fix: Don't call `detach()` unless shutting down

**Diagnostic Steps**:
```typescript
// Track reconnection attempts
let reconnectCount = 0;
setInterval(() => {
    if (!client.online) {
        reconnectCount++;
        console.log(`Offline for ${reconnectCount} checks`);
        
        if (reconnectCount > 100) {
            console.error("Extended outage detected");
            // Alert or take action
        }
    } else {
        if (reconnectCount > 0) {
            console.log(`Recovered after ${reconnectCount} checks`);
        }
        reconnectCount = 0;
    }
}, 1000);
```

---

## See Also

### Related Documentation

- [Interface_TCP_Summary.md](Interface_TCP_Summary.md) - High-level overview and architecture
- [Interfaces_Reference.md](Interfaces_Reference.md) - All interface types and selection guide
- [Transport_Reference.md](Transport_Reference.md) - Packet routing and forwarding
- [Link_Reference.md](Link_Reference.md) - Link establishment over interfaces
- [Packet_Reference.md](Packet_Reference.md) - Packet structure and handling

### External Resources

- [Reticulum Documentation](https://reticulum.network/) - Official Reticulum documentation
- [Node.js net Module](https://nodejs.org/api/net.html) - Underlying TCP socket API
- [HDLC Protocol](https://en.wikipedia.org/wiki/High-Level_Data_Link_Control) - Frame delimiting protocol
- [TCP/IP Guide](https://www.rfc-editor.org/rfc/rfc793) - TCP protocol specification

### Example Projects

- Reticulum TypeScript Examples - Sample applications using TCP interface
- Network Topology Templates - Common deployment patterns
- Performance Benchmarks - Throughput and latency measurements
- Integration Tests - Automated test suites for TCP interface

### Support and Community

- GitHub Issues - Bug reports and feature requests
- Reticulum Forum - Community discussions and support
- Matrix Chat - Real-time chat with developers and users
- Email List - Announcements and technical discussions
