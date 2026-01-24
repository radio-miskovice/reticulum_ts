# UDP Interface - API Reference

## Table of Contents
1. [Quick Start](#quick-start)
2. [Overview](#overview)
3. [Core Classes](#core-classes)
4. [UDPInterface API](#udpinterface-api)
5. [Constants](#constants)
6. [Usage Examples](#usage-examples)
7. [Performance Optimization](#performance-optimization)
8. [Error Handling](#error-handling)
9. [Integration Guide](#integration-guide)
10. [Best Practices](#best-practices)
11. [Troubleshooting](#troubleshooting)
12. [See Also](#see-also)

---

## Quick Start

### Basic UDP Unicast

```typescript
import { UDPInterface } from './interfaces/UDPInterface';
import { Reticulum } from './Reticulum';

// Initialize Reticulum
const reticulum = new Reticulum();
await reticulum.initialize();

// Create UDP unicast interface
const udpInterface = new UDPInterface({
    name: "udp_peer",
    address: "192.168.1.10",        // Local bind address
    port: 4242,                     // Local port
    forward_ip: "192.168.1.20",     // Peer address
    forward_port: 4242              // Peer port
});

// Initialize interface
await udpInterface.initialize();

// Interface is now ready
console.log(`UDP Interface online: ${udpInterface.online}`);
```

### UDP Broadcast Discovery

```typescript
import { UDPInterface } from './interfaces/UDPInterface';
import { Reticulum } from './Reticulum';

// Initialize Reticulum
const reticulum = new Reticulum();
await reticulum.initialize();

// Create UDP broadcast interface
const broadcastInterface = new UDPInterface({
    name: "udp_broadcast",
    address: "0.0.0.0",                 // Listen on all interfaces
    port: 4242,
    forward_ip: "255.255.255.255",      // Broadcast address
    forward_port: 4242
});

// Register with Reticulum
reticulum.registerInterface(broadcastInterface);

// Interface will discover peers via broadcast
console.log(`Broadcasting on port ${broadcastInterface.bindPort}`);
```

---

## Overview

### Purpose

The UDP Interface module provides connectionless, low-latency network connectivity for Reticulum over UDP/IP networks. It supports multiple communication modes for flexible deployment:

Key capabilities:
- **Unicast Communication**: Direct point-to-point datagrams to specific peers
- **Broadcast Discovery**: Subnet-wide announcements for automatic peer discovery
- **Multicast Support**: Group-based communication with multicast addressing
- **Low Latency**: Minimal overhead for time-sensitive applications
- **Stateless Operation**: No connection management overhead
- **Lightweight Design**: Minimal resource usage for embedded and IoT deployments

### Design Philosophy

**Simplicity and Speed**: UDP interface prioritizes simplicity and low latency over reliability. By eliminating connection management, retransmission logic, and frame encoding, it achieves the lowest latency of any Reticulum interface type.

**Zero-Configuration Discovery**: Broadcast capability enables automatic peer discovery without pre-configured peer lists or infrastructure services. Nodes can join and leave the network dynamically.

**Stateless Operation**: No per-peer connection state means minimal memory footprint and simple implementation. The interface treats each datagram independently, making it ideal for resource-constrained devices.

### Architecture

```
Application Layer (Reticulum)
    ↓ registerInterface()
┌─────────────────────────────────────────────┐
│           UDPInterface                      │
│  ┌──────────────┐  ┌──────────────┐        │
│  │   Socket     │  │   Address    │        │
│  │   Management │  │   Config     │        │
│  │              │  │              │        │
│  │ - Bind       │  │ - Bind IP    │        │
│  │ - Broadcast  │  │ - Forward IP │        │
│  │ - Send       │  │ - Ports      │        │
│  │ - Receive    │  │ - MTU        │        │
│  └──────────────┘  └──────────────┘        │
│           ↓               ↓                 │
│      ┌────────────────────────┐            │
│      │    dgram.Socket        │            │
│      │    (UDP Datagram)      │            │
│      └────────────────────────┘            │
└─────────────────────────────────────────────┘
                     ↓
┌─────────────────────────────────────────────┐
│        Node.js dgram module                 │
│        (UDP/IP Stack)                       │
└─────────────────────────────────────────────┘
```

---

## Core Classes

### UDPInterface

Connectionless UDP interface supporting unicast, broadcast, and multicast communication modes.

**Purpose**: Provide low-latency datagram transmission with flexible addressing modes for local network communication.

**Key Features**:
- Simple socket-based datagram I/O
- Automatic broadcast enable for discovery
- Configurable bind and forward addresses
- Minimal overhead and processing
- Event-driven receive handling
- Support for interface-based address derivation

**Inheritance**: Extends `Interface` base class

**Module**: `src/interfaces/UDPInterface.ts`

---

## UDPInterface API

### Constructor

#### `constructor(configuration: any)`

Creates a new UDPInterface instance with the specified configuration.

**Parameters**:
- `configuration` (object): Configuration object with the following properties:
  - `name` (string, optional): Interface name for identification (default: "UDP")
  - `address` (string, optional): Local IP address to bind to (default: derived from `interface`)
  - `port` (number, required): Local UDP port to listen on
  - `forward_ip` (string, optional): Destination IP for outgoing packets (default: derived from `interface`)
  - `forward_port` (number, optional): Destination UDP port (default: same as `port`)
  - `interface` (string, optional): Network interface name to derive addresses from (default: "lo")

**Behavior**:
- Sets `mode = IFMode.FULL` for bidirectional operation
- Sets `hwMtu = 1064` bytes (default UDP MTU)
- Sets `bitrate = 10000000` (10 Mbps estimate)
- Stores bind address and port for socket creation
- Stores forward address and port for transmission
- Sets `IN = true` and `OUT = true` for bidirectional capability
- Does not create socket (deferred to `initialize()`)

**Address Derivation**:
- If `address` not specified and `interface` provided, derives bind address from network interface
- If `forward_ip` not specified and `interface` provided, derives broadcast address from network interface
- Falls back to "127.0.0.1" for bind address and "255.255.255.255" for forward address if derivation fails

**Example**:
```typescript
// Explicit addressing
const udpInterface = new UDPInterface({
    name: "udp_main",
    address: "192.168.1.10",
    port: 4242,
    forward_ip: "192.168.1.255",
    forward_port: 4242
});

// Interface-based addressing
const udpInterface = new UDPInterface({
    name: "udp_eth0",
    interface: "eth0",  // Derives addresses from eth0
    port: 4242
});

// Minimal configuration
const udpInterface = new UDPInterface({
    port: 4242  // Uses defaults: name="UDP", address from "lo", broadcast forward
});
```

**Throws**: None (configuration validation happens in `initialize()`)

---

### Initialization Methods

#### `async initialize(): Promise<void>`

Performs asynchronous initialization of the UDP interface by creating and binding the socket.

**Parameters**: None

**Returns**: Promise<void> - Resolves when socket is bound and ready, rejects on error

**Behavior**:
1. Calls `performInitialization()` from base class
2. Invokes `startSocket()` to create and bind UDP socket
3. Waits 50ms for socket to fully initialize
4. Sets up event handlers for 'message' and 'error' events
5. Enables broadcast mode on socket
6. Sets `online = true` on successful bind

**Side Effects**:
- Creates `dgram.Socket` instance
- Binds socket to configured address and port
- Registers event handlers
- Updates `online` status

**Example**:
```typescript
const udpInterface = new UDPInterface({ port: 4242 });

try {
    await udpInterface.initialize();
    console.log("UDP interface initialized successfully");
    console.log(`Listening on ${udpInterface.bindAddress}:${udpInterface.bindPort}`);
} catch (error) {
    console.error("Failed to initialize UDP interface:", error);
}
```

**Throws**:
- Error if port already in use
- Error if bind address invalid
- Error if insufficient permissions (ports < 1024)

---

#### `protected async performInitialization(): Promise<void>`

Internal initialization method called by base class (not typically called directly).

**Parameters**: None

**Returns**: Promise<void>

**Behavior**:
- Calls `startSocket()` to create socket
- Waits 50ms for socket binding to complete
- This method is called automatically by `initialize()`

**Note**: This is a protected method used internally by the interface lifecycle. Applications should call `initialize()` instead.

---

### Socket Management

#### `private startSocket(): void`

Creates and configures the UDP socket for datagram I/O.

**Parameters**: None

**Returns**: void

**Behavior**:
1. Creates `dgram.Socket` with type 'udp4' (IPv4)
2. Removes existing event handlers if already setup (prevents duplicates)
3. Registers 'error' handler before bind (catches immediate errors)
4. Registers 'message' handler for incoming datagrams
5. Binds socket to `bindPort` and `bindAddress`
6. On successful bind: enables broadcast mode with `setBroadcast(true)`
7. Sets `online = true` when ready
8. Logs "UDP interface listening on {address}:{port}"

**Error Handling**:
- Catches socket creation errors and logs with LogLevel.ERROR
- Catches bind errors and sets `online = false`
- Catches broadcast enable errors and logs warning (continues without broadcast)

**Side Effects**:
- Creates `this.socket` (dgram.Socket instance)
- Sets `this.handlersSetup = true`
- Updates `this.online` status
- Logs initialization messages

**Note**: This is a private method called internally by `performInitialization()`.

---

### Data Processing Methods

#### `processOutgoing(data: Buffer): void`

Sends data as a UDP datagram to the configured forward address and port.

**Parameters**:
- `data` (Buffer): Data to transmit as UDP datagram

**Returns**: void

**Behavior**:
1. Checks if interface is `online` and `socket` exists
2. If offline or no socket, returns immediately (no-op)
3. Calls `socket.send(data, forwardPort, forwardAddress, callback)`
4. On success: increments `txb` counter by data length
5. On error: logs error message and sets `online = false`

**Error Handling**:
- Logs "Error sending UDP packet" on send failure
- Sets `online = false` on error to prevent further sends
- Catches exceptions in `processOutgoing` itself and logs

**Thread Safety**: Callback may execute asynchronously, so `txb` update is deferred

**Example**:
```typescript
const packet = Buffer.from("Hello, Reticulum!");
udpInterface.processOutgoing(packet);
// Packet sent to forwardAddress:forwardPort
```

**Note**: This method is typically called by the Transport layer, not directly by applications.

---

#### `processIncoming(data: Buffer): void`

Processes received UDP datagram and forwards to Transport layer.

**Parameters**:
- `data` (Buffer): Received datagram data

**Returns**: void

**Behavior**:
1. Checks if interface is `online`
2. If offline, returns immediately (drops packet)
3. Increments `rxb` counter by data length
4. Calls `this.transport.inbound(data, this)`
5. Transport layer processes packet (routing, delivery, etc.)

**Error Handling**:
- Catches exceptions from `transport.inbound()` and logs error
- Logs "Error processing incoming UDP data" with error message

**Example**:
```typescript
// Called automatically by socket 'message' event
socket.on('message', (msg) => {
    this.processIncoming(msg);
});
```

**Note**: This method is called internally by the 'message' event handler, not directly by applications.

---

### Lifecycle Methods

#### `async detach(): Promise<void>`

Gracefully closes the UDP socket and cleans up resources.

**Parameters**: None

**Returns**: Promise<void> - Resolves when socket is closed

**Behavior**:
1. Sets `online = false` to stop packet processing
2. If socket exists:
   - Logs "Detaching UDPInterface[name:address:port]"
   - Removes all event listeners if `handlersSetup = true`
   - Sets `handlersSetup = false`
   - Calls `socket.close()` with callback
   - Waits for close to complete
   - Sets `socket = undefined`
3. If socket doesn't exist, returns immediately
4. Catches and logs any errors during close

**Side Effects**:
- Updates `online` status to false
- Removes event handlers
- Closes socket
- Clears socket reference

**Example**:
```typescript
// Shutdown interface gracefully
await udpInterface.detach();
console.log("UDP interface detached");

// Interface is now inactive and can be garbage collected
```

**Error Handling**:
- Logs errors during close with LogLevel.DEBUG
- Does not throw exceptions (always completes)

---

### Utility Methods

#### `toString(): string`

Returns a string representation of the interface for logging and debugging.

**Parameters**: None

**Returns**: string - Format: "UDPInterface[name:bindAddress:bindPort]"

**Example**:
```typescript
const udpInterface = new UDPInterface({
    name: "lan",
    address: "192.168.1.10",
    port: 4242
});

console.log(udpInterface.toString());
// Output: "UDPInterface[lan:192.168.1.10:4242]"
```

---

#### `private getAddressForIf(interfaceName: string): string`

Retrieves the IPv4 address for a named network interface.

**Parameters**:
- `interfaceName` (string): Network interface name (e.g., "eth0", "wlan0", "lo")

**Returns**: string - IPv4 address or "127.0.0.1" if not found

**Behavior**:
- Uses `os.networkInterfaces()` to get interface list
- Searches for interface by name
- Returns first IPv4 address found for that interface
- Returns "127.0.0.1" as fallback if interface not found or no IPv4 address

**Example**:
```typescript
// Internal usage in constructor
this.bindAddress = configuration.address || this.getAddressForIf(configuration.interface || 'lo');
```

**Note**: This is a private utility method used internally during construction.

---

#### `private getBroadcastForIf(interfaceName: string): string`

Calculates the broadcast address for a named network interface.

**Parameters**:
- `interfaceName` (string): Network interface name (e.g., "eth0", "wlan0")

**Returns**: string - Broadcast address or "255.255.255.255" if not found

**Behavior**:
- Uses `os.networkInterfaces()` to get interface list
- Searches for interface by name (skips internal interfaces)
- For each IPv4 address:
  - Extracts IP address octets
  - Extracts netmask octets
  - Calculates broadcast: `ip | (~netmask & 0xFF)` for each octet
  - Returns broadcast address as string
- Returns "255.255.255.255" as fallback

**Example**:
```typescript
// For interface with IP 192.168.1.10 and netmask 255.255.255.0
// Broadcast = 192.168.1.255

// Internal usage in constructor
this.forwardAddress = configuration.forward_ip || this.getBroadcastForIf(configuration.interface || 'lo');
```

**Note**: This is a private utility method used internally during construction.

---

### Properties

#### `socket: dgram.Socket | undefined`

The underlying Node.js UDP socket instance.

**Type**: dgram.Socket | undefined

**Access**: Public (read-only recommended)

**Description**: 
- Created by `startSocket()` during initialization
- Used for sending and receiving UDP datagrams
- Set to `undefined` after `detach()` is called

**Usage**:
```typescript
if (udpInterface.socket) {
    console.log("Socket is active");
} else {
    console.log("Socket not initialized or detached");
}
```

---

#### `bindAddress: string`

Local IP address the socket is bound to for receiving datagrams.

**Type**: string

**Access**: Public (read-only recommended)

**Default**: "0.0.0.0" (all interfaces)

**Description**:
- IP address to bind the UDP socket to
- "0.0.0.0" listens on all network interfaces
- Specific address (e.g., "192.168.1.10") listens on one interface
- Derived from network interface if not explicitly configured

**Example**:
```typescript
console.log(`Listening on ${udpInterface.bindAddress}`);
```

---

#### `bindPort: number`

Local UDP port the socket is bound to for receiving datagrams.

**Type**: number

**Access**: Public (read-only recommended)

**Range**: 1-65535

**Description**:
- UDP port number to bind and listen on
- Must be available (not in use by another process)
- Ports < 1024 require elevated privileges
- Should match `forward_port` on peer nodes for bidirectional communication

**Example**:
```typescript
console.log(`Port: ${udpInterface.bindPort}`);
```

---

#### `forwardAddress: string`

Destination IP address for outgoing datagrams.

**Type**: string

**Access**: Public (read-only recommended)

**Default**: "255.255.255.255" (broadcast)

**Description**:
- IP address to send outgoing packets to
- Can be unicast (e.g., "192.168.1.20"), broadcast (e.g., "255.255.255.255"), or multicast (e.g., "224.0.0.1")
- For broadcast, should be subnet broadcast address (e.g., 192.168.1.255)
- Derived from network interface broadcast if not explicitly configured

**Example**:
```typescript
console.log(`Forwarding to ${udpInterface.forwardAddress}`);
```

---

#### `forwardPort: number`

Destination UDP port for outgoing datagrams.

**Type**: number

**Access**: Public (read-only recommended)

**Range**: 1-65535

**Description**:
- UDP port number to send packets to
- Typically matches `bindPort` for symmetric communication
- Can differ if asymmetric port mapping needed

**Example**:
```typescript
console.log(`Forwarding to port ${udpInterface.forwardPort}`);
```

---

#### `handlersSetup: boolean` (private)

Flag indicating whether event handlers have been registered on the socket.

**Type**: boolean

**Access**: Private

**Default**: false

**Description**:
- Set to `true` after event handlers registered
- Prevents duplicate handler registration
- Used to conditionally remove handlers during cleanup

**Note**: Internal implementation detail, not for external use.

---

### Inherited Properties

The following properties are inherited from the `Interface` base class:

#### `hwMtu: number`

Hardware Maximum Transmission Unit in bytes.

**Type**: number

**Value**: 1064 bytes (UDPInterface.HW_MTU)

**Description**: Maximum packet size for UDP datagrams. Set to 1064 bytes to ensure packets fit within typical Ethernet MTU (1500 bytes) after IP and UDP headers.

---

#### `bitrate: number`

Estimated interface bitrate in bits per second.

**Type**: number

**Value**: 10,000,000 (10 Mbps)

**Description**: Estimated throughput used by Transport layer for interface selection and flow control. Actual throughput depends on network conditions.

---

#### `online: boolean`

Current operational status of the interface.

**Type**: boolean

**Description**:
- `true`: Socket bound and ready for send/receive
- `false`: Socket not initialized, error occurred, or interface detached
- Set by socket events and error handlers

---

#### `IN: boolean`

Indicates interface can receive packets.

**Type**: boolean

**Value**: true

**Description**: UDPInterface supports inbound packet reception.

---

#### `OUT: boolean`

Indicates interface can send packets.

**Type**: boolean

**Value**: true

**Description**: UDPInterface supports outbound packet transmission.

---

#### `rxb: number`

Total bytes received through this interface.

**Type**: number

**Description**: Incremented by `processIncoming()` for each received datagram. Used for statistics and monitoring.

---

#### `txb: number`

Total bytes transmitted through this interface.

**Type**: number

**Description**: Incremented by `processOutgoing()` for each sent datagram. Used for statistics and monitoring.

---

#### `transport: Transport`

Reference to the Reticulum Transport layer.

**Type**: Transport

**Description**: Set by Reticulum when interface is registered. Used to forward received packets via `transport.inbound()`.

---

## Constants

### Static Constants

#### `UDPInterface.BITRATE_GUESS`

Estimated bitrate for UDP interfaces.

**Type**: number

**Value**: 10,000,000 (10 Mbps / 10 megabits per second)

**Usage**: Used to initialize `bitrate` property during construction.

```typescript
static readonly BITRATE_GUESS = 10 * 1000 * 1000;
```

---

#### `UDPInterface.DEFAULT_IFAC_SIZE`

Default interface announcement size.

**Type**: number

**Value**: 16 bytes

**Usage**: Used by Transport layer for interface announcement packets.

```typescript
static readonly DEFAULT_IFAC_SIZE = 16;
```

---

#### `UDPInterface.HW_MTU`

Hardware Maximum Transmission Unit.

**Type**: number

**Value**: 1064 bytes

**Usage**: Used to initialize `hwMtu` property during construction. Ensures packets fit within Ethernet MTU after headers.

```typescript
static readonly HW_MTU = 1064;
```

---

## Usage Examples

### Example 1: Basic UDP Unicast

Point-to-point communication between two known peers.

```typescript
import { UDPInterface } from './interfaces/UDPInterface';
import { Reticulum } from './Reticulum';
import { Identity } from './Identity';
import { Destination } from './Destination';

async function setupUnicastLink() {
    // Initialize Reticulum
    const reticulum = new Reticulum();
    await reticulum.initialize();

    // Create unicast UDP interface to peer
    const peerInterface = new UDPInterface({
        name: "peer_link",
        address: "192.168.1.100",       // Local address
        port: 4242,
        forward_ip: "192.168.1.200",    // Peer address
        forward_port: 4242
    });

    // Register interface
    reticulum.registerInterface(peerInterface);

    // Create identity and destination
    const identity = Identity.generateNew();
    const destination = new Destination(
        identity,
        Destination.IN,
        Destination.SINGLE,
        "example",
        "service"
    );

    // Announce to peer via UDP
    destination.announce();

    console.log(`Unicast link established to 192.168.1.200:4242`);
}

setupUnicastLink().catch(console.error);
```

---

### Example 2: UDP Broadcast Discovery

Automatic peer discovery using subnet broadcast.

```typescript
import { UDPInterface } from './interfaces/UDPInterface';
import { Reticulum } from './Reticulum';
import { Transport } from './Transport';

async function setupBroadcastDiscovery() {
    // Initialize Reticulum
    const reticulum = new Reticulum();
    await reticulum.initialize();

    // Create broadcast interface
    const broadcastInterface = new UDPInterface({
        name: "lan_discovery",
        address: "0.0.0.0",                 // Listen on all interfaces
        port: 4242,
        forward_ip: "192.168.1.255",        // Subnet broadcast
        forward_port: 4242
    });

    // Register interface
    reticulum.registerInterface(broadcastInterface);

    // Monitor discovered peers
    const checkPeers = () => {
        const announceTable = Transport.getAnnounceTable();
        console.log(`Discovered ${Object.keys(announceTable).length} peers`);
        
        for (const [hash, entry] of Object.entries(announceTable)) {
            console.log(`  Peer: ${hash} via ${entry.receivedFrom}`);
        }
    };

    // Check every 30 seconds
    setInterval(checkPeers, 30000);
    
    console.log("Broadcast discovery active on 192.168.1.255:4242");
}

setupBroadcastDiscovery().catch(console.error);
```

---

### Example 3: UDP Multicast Group

Group-based communication using multicast addressing.

```typescript
import { UDPInterface } from './interfaces/UDPInterface';
import { Reticulum } from './Reticulum';
import * as dgram from 'dgram';

async function setupMulticastGroup() {
    // Initialize Reticulum
    const reticulum = new Reticulum();
    await reticulum.initialize();

    const multicastGroup = "224.0.0.100";  // Multicast address

    // Create multicast interface
    const multicastInterface = new UDPInterface({
        name: "multicast_group",
        address: "0.0.0.0",
        port: 4242,
        forward_ip: multicastGroup,
        forward_port: 4242
    });

    // Register interface
    reticulum.registerInterface(multicastInterface);

    // Join multicast group (requires additional socket configuration)
    if (multicastInterface.socket) {
        try {
            multicastInterface.socket.addMembership(multicastGroup);
            console.log(`Joined multicast group ${multicastGroup}`);
        } catch (error) {
            console.error("Failed to join multicast group:", error);
        }
    }

    console.log(`Multicast group ${multicastGroup}:4242 active`);
}

setupMulticastGroup().catch(console.error);
```

**Note**: Full multicast support may require additional implementation in UDPInterface class.

---

### Example 4: Bidirectional UDP Communication

Two-way communication between nodes using UDP.

```typescript
import { UDPInterface } from './interfaces/UDPInterface';
import { Reticulum } from './Reticulum';
import { Identity } from './Identity';
import { Destination } from './Destination';
import { Link } from './Link';

async function setupBidirectionalLink() {
    // Initialize Reticulum
    const reticulum = new Reticulum();
    await reticulum.initialize();

    // Create UDP interface with bidirectional configuration
    const udpInterface = new UDPInterface({
        name: "bidirectional",
        address: "192.168.1.100",       // Local address
        port: 4242,                     // Local port
        forward_ip: "192.168.1.200",    // Remote address
        forward_port: 4242              // Remote port
    });

    // Register interface
    reticulum.registerInterface(udpInterface);

    // Create local identity and destination
    const localIdentity = Identity.generateNew();
    const localDestination = new Destination(
        localIdentity,
        Destination.IN,
        Destination.SINGLE,
        "bidirectional",
        "service"
    );

    // Set up packet callback
    localDestination.setPacketCallback((data, packet) => {
        console.log(`Received: ${data.toString()}`);
        
        // Send response
        const response = Buffer.from("Acknowledged");
        packet.sendResponse(response);
    });

    // Announce local destination
    localDestination.announce();

    // Wait for remote peer announcement
    console.log("Waiting for remote peer...");
    
    // Simulate sending data after peer discovered
    setTimeout(() => {
        // Create message
        const message = Buffer.from("Hello from UDP!");
        
        // Send to known remote destination (would be obtained from announce)
        // const remoteDestination = ...; // From announce table
        // remoteDestination.send(message);
        
        console.log("Message sent");
    }, 5000);

    console.log("Bidirectional UDP link ready");
}

setupBidirectionalLink().catch(console.error);
```

---

### Example 5: Error Handling and Recovery

Robust error handling for production deployments.

```typescript
import { UDPInterface } from './interfaces/UDPInterface';
import { Reticulum } from './Reticulum';

async function setupRobustInterface() {
    const reticulum = new Reticulum();
    await reticulum.initialize();

    let udpInterface: UDPInterface | null = null;
    let retryCount = 0;
    const maxRetries = 5;

    async function createInterface(): Promise<boolean> {
        try {
            udpInterface = new UDPInterface({
                name: "robust_udp",
                address: "0.0.0.0",
                port: 4242,
                forward_ip: "255.255.255.255",
                forward_port: 4242
            });

            await udpInterface.initialize();

            if (udpInterface.online) {
                console.log("UDP interface online");
                return true;
            } else {
                console.error("Interface initialized but not online");
                return false;
            }
        } catch (error) {
            console.error(`Failed to create interface: ${error}`);
            return false;
        }
    }

    // Retry loop with exponential backoff
    while (retryCount < maxRetries) {
        const success = await createInterface();
        
        if (success && udpInterface) {
            // Register interface
            reticulum.registerInterface(udpInterface);

            // Monitor interface health
            const healthCheck = setInterval(() => {
                if (!udpInterface!.online) {
                    console.warn("Interface went offline, attempting recovery...");
                    clearInterval(healthCheck);
                    
                    // Detach and recreate
                    udpInterface!.detach().then(() => {
                        retryCount = 0;  // Reset retry count
                        setupRobustInterface();  // Recursive restart
                    });
                }
            }, 10000);  // Check every 10 seconds

            return;  // Success
        }

        // Failed, wait before retry
        retryCount++;
        const backoffMs = Math.min(1000 * Math.pow(2, retryCount), 30000);
        console.log(`Retry ${retryCount}/${maxRetries} in ${backoffMs}ms...`);
        await new Promise(resolve => setTimeout(resolve, backoffMs));
    }

    console.error("Failed to establish UDP interface after maximum retries");
}

setupRobustInterface().catch(console.error);
```

---

### Example 6: Performance Monitoring

Track interface performance metrics.

```typescript
import { UDPInterface } from './interfaces/UDPInterface';
import { Reticulum } from './Reticulum';

async function setupMonitoredInterface() {
    const reticulum = new Reticulum();
    await reticulum.initialize();

    const udpInterface = new UDPInterface({
        name: "monitored_udp",
        address: "0.0.0.0",
        port: 4242,
        forward_ip: "255.255.255.255",
        forward_port: 4242
    });

    await udpInterface.initialize();
    reticulum.registerInterface(udpInterface);

    // Track metrics
    let lastRxb = 0;
    let lastTxb = 0;
    let lastCheck = Date.now();

    const reportMetrics = () => {
        const now = Date.now();
        const elapsed = (now - lastCheck) / 1000;  // seconds

        const rxDelta = udpInterface.rxb - lastRxb;
        const txDelta = udpInterface.txb - lastTxb;

        const rxRate = (rxDelta * 8) / elapsed;  // bits per second
        const txRate = (txDelta * 8) / elapsed;

        console.log("=== UDP Interface Metrics ===");
        console.log(`Status: ${udpInterface.online ? 'Online' : 'Offline'}`);
        console.log(`RX: ${udpInterface.rxb} bytes total, ${(rxRate / 1000).toFixed(2)} kbps`);
        console.log(`TX: ${udpInterface.txb} bytes total, ${(txRate / 1000).toFixed(2)} kbps`);
        console.log(`Uptime: ${elapsed.toFixed(0)}s`);

        lastRxb = udpInterface.rxb;
        lastTxb = udpInterface.txb;
        lastCheck = now;
    };

    // Report every 30 seconds
    setInterval(reportMetrics, 30000);

    console.log("Performance monitoring active");
}

setupMonitoredInterface().catch(console.error);
```

---

### Example 7: Multiple UDP Interfaces

Run multiple UDP interfaces on different subnets or ports.

```typescript
import { UDPInterface } from './interfaces/UDPInterface';
import { Reticulum } from './Reticulum';

async function setupMultipleInterfaces() {
    const reticulum = new Reticulum();
    await reticulum.initialize();

    // LAN interface for local broadcast
    const lanInterface = new UDPInterface({
        name: "lan_broadcast",
        address: "0.0.0.0",
        port: 4242,
        forward_ip: "192.168.1.255",
        forward_port: 4242
    });

    // Management interface for specific control plane
    const mgmtInterface = new UDPInterface({
        name: "management",
        address: "10.0.0.100",
        port: 4243,
        forward_ip: "10.0.0.1",  // Management server
        forward_port: 4243
    });

    // IoT sensor interface for sensor network
    const sensorInterface = new UDPInterface({
        name: "sensors",
        address: "172.16.0.1",
        port: 4244,
        forward_ip: "172.16.255.255",  // Sensor subnet broadcast
        forward_port: 4244
    });

    // Initialize all interfaces
    await Promise.all([
        lanInterface.initialize(),
        mgmtInterface.initialize(),
        sensorInterface.initialize()
    ]);

    // Register all interfaces
    reticulum.registerInterface(lanInterface);
    reticulum.registerInterface(mgmtInterface);
    reticulum.registerInterface(sensorInterface);

    console.log("Multiple UDP interfaces active:");
    console.log(`  LAN: ${lanInterface.bindAddress}:${lanInterface.bindPort}`);
    console.log(`  MGMT: ${mgmtInterface.bindAddress}:${mgmtInterface.bindPort}`);
    console.log(`  Sensors: ${sensorInterface.bindAddress}:${sensorInterface.bindPort}`);
}

setupMultipleInterfaces().catch(console.error);
```

---

### Example 8: Integration with Reticulum Configuration

Load UDP interface from Reticulum configuration file.

```typescript
import { Reticulum } from './Reticulum';
import { UDPInterface } from './interfaces/UDPInterface';

async function setupFromConfig() {
    // Configuration file (config.ini):
    // [[Interface UDP LAN]]
    // type = UDP
    // enabled = yes
    // address = 0.0.0.0
    // port = 4242
    // forward_ip = 255.255.255.255
    // forward_port = 4242

    // Initialize Reticulum (loads config automatically)
    const reticulum = new Reticulum();
    await reticulum.initialize();

    // Interfaces are automatically created and registered from config
    console.log("Reticulum initialized with configured interfaces");

    // Access interface by name if needed
    const interfaces = reticulum.getInterfaces();
    for (const iface of interfaces) {
        if (iface instanceof UDPInterface) {
            console.log(`UDP Interface: ${iface.name}`);
            console.log(`  Bind: ${iface.bindAddress}:${iface.bindPort}`);
            console.log(`  Forward: ${iface.forwardAddress}:${iface.forwardPort}`);
            console.log(`  Online: ${iface.online}`);
        }
    }
}

setupFromConfig().catch(console.error);
```

---

## Performance Optimization

### Packet Size Optimization

**Maximize MTU Utilization**: Use the full MTU (1064 bytes) to minimize per-packet overhead.

```typescript
// Configure larger MTU if network supports it
const udpInterface = new UDPInterface({
    port: 4242,
    address: "0.0.0.0",
    forward_ip: "255.255.255.255",
    forward_port: 4242
});

// MTU is set via hwMtu property (default 1064)
console.log(`MTU: ${udpInterface.hwMtu} bytes`);

// Batch small messages to reduce overhead
const messages = ["msg1", "msg2", "msg3"];
const batched = Buffer.concat(messages.map(m => Buffer.from(m)));
// Send batched buffer instead of individual messages
```

**Benefits**:
- Reduces per-packet overhead (28 bytes UDP/IP header per packet)
- Decreases CPU processing (fewer packets to handle)
- Improves throughput (more payload per second)

**Considerations**:
- Don't exceed network MTU to avoid fragmentation
- Balance latency vs. throughput (batching adds delay)
- Consider message size distribution in your application

---

### Send Rate Control

**Implement Application-Level Rate Limiting**: UDP has no congestion control, so applications must limit send rate to avoid overwhelming the network.

```typescript
class RateLimitedUDP {
    private udpInterface: UDPInterface;
    private sendQueue: Buffer[] = [];
    private rateLimit: number = 1000;  // Max packets per second
    private intervalMs: number = 1000 / this.rateLimit;
    private lastSend: number = 0;

    constructor(udpInterface: UDPInterface) {
        this.udpInterface = udpInterface;
    }

    async send(data: Buffer): Promise<void> {
        this.sendQueue.push(data);
        this.processSendQueue();
    }

    private async processSendQueue(): Promise<void> {
        while (this.sendQueue.length > 0) {
            const now = Date.now();
            const elapsed = now - this.lastSend;

            if (elapsed < this.intervalMs) {
                // Wait before sending next packet
                await new Promise(resolve => 
                    setTimeout(resolve, this.intervalMs - elapsed)
                );
            }

            const packet = this.sendQueue.shift();
            if (packet) {
                this.udpInterface.processOutgoing(packet);
                this.lastSend = Date.now();
            }
        }
    }
}

// Usage
const rateLimited = new RateLimitedUDP(udpInterface);
await rateLimited.send(Buffer.from("data"));
```

**Benefits**:
- Prevents network saturation
- Reduces packet loss
- Improves fairness with other traffic

---

### Broadcast Frequency Reduction

**Minimize Broadcast Traffic**: Broadcast packets are received by all hosts on subnet, so minimize frequency.

```typescript
class BroadcastScheduler {
    private udpInterface: UDPInterface;
    private beaconInterval: number = 30000;  // 30 seconds
    private timer: NodeJS.Timeout | null = null;

    constructor(udpInterface: UDPInterface) {
        this.udpInterface = udpInterface;
    }

    start(announcement: Buffer): void {
        // Initial broadcast
        this.udpInterface.processOutgoing(announcement);

        // Periodic broadcasts
        this.timer = setInterval(() => {
            this.udpInterface.processOutgoing(announcement);
        }, this.beaconInterval);
    }

    stop(): void {
        if (this.timer) {
            clearInterval(this.timer);
            this.timer = null;
        }
    }

    setInterval(ms: number): void {
        this.beaconInterval = ms;
        if (this.timer) {
            // Restart with new interval
            this.stop();
            this.start(Buffer.from(""));  // Would need to store announcement
        }
    }
}

// Usage
const scheduler = new BroadcastScheduler(udpInterface);
scheduler.setInterval(60000);  // Reduce to 1 minute
scheduler.start(announcement);
```

**Guidelines**:
- Use 30-60 second intervals for periodic announcements
- Implement exponential backoff for discovery
- Switch to unicast after initial discovery
- Cache discovered peers to avoid redundant broadcasts

---

### Buffer Size Tuning

**Increase Socket Buffers**: For high-throughput applications, increase OS-level socket buffers.

```typescript
import * as dgram from 'dgram';

// After socket creation, increase buffer sizes
if (udpInterface.socket) {
    try {
        // Set receive buffer to 2 MB
        udpInterface.socket.setRecvBufferSize(2 * 1024 * 1024);
        console.log("Receive buffer: 2 MB");

        // Set send buffer to 2 MB
        udpInterface.socket.setSendBufferSize(2 * 1024 * 1024);
        console.log("Send buffer: 2 MB");
    } catch (error) {
        console.warn("Failed to set buffer sizes:", error);
        // Continue with default buffers
    }
}
```

**Note**: This requires modifying UDPInterface to expose socket configuration, or extending the class.

**Benefits**:
- Reduces packet drops under burst traffic
- Improves throughput for high-rate applications
- Smooths out processing delays

**Considerations**:
- Larger buffers consume more memory
- May increase latency (more buffered data)
- OS may limit maximum buffer size

---

### Concurrent Processing

**Process Received Packets Asynchronously**: Don't block the receive path with slow processing.

```typescript
import { UDPInterface } from './interfaces/UDPInterface';

class AsyncProcessingInterface extends UDPInterface {
    private processingQueue: Buffer[] = [];
    private processing: boolean = false;

    processIncoming(data: Buffer): void {
        // Quick operation: add to queue
        this.processingQueue.push(data);
        this.rxb += data.length;

        // Process asynchronously
        if (!this.processing) {
            this.processQueue();
        }
    }

    private async processQueue(): Promise<void> {
        this.processing = true;

        while (this.processingQueue.length > 0) {
            const data = this.processingQueue.shift();
            if (data) {
                try {
                    // Time-consuming processing
                    await this.transport.inbound(data, this);
                } catch (error) {
                    console.error("Error processing packet:", error);
                }
            }
        }

        this.processing = false;
    }
}
```

**Benefits**:
- Prevents receive path blocking
- Maintains low latency for incoming packets
- Handles burst traffic better

**Considerations**:
- Adds memory overhead for queue
- May reorder packets if processing times vary
- Requires careful error handling

---

## Error Handling

### Socket Creation Errors

**Problem**: Socket fails to create or bind.

**Error Types**:
- `EADDRINUSE`: Port already in use
- `EACCES`: Permission denied (port < 1024)
- `EADDRNOTAVAIL`: Address not available

**Handling**:
```typescript
async function safeInitialize(udpInterface: UDPInterface): Promise<boolean> {
    try {
        await udpInterface.initialize();
        return true;
    } catch (error) {
        const err = error as NodeJS.ErrnoException;
        
        switch (err.code) {
            case 'EADDRINUSE':
                console.error(`Port ${udpInterface.bindPort} already in use`);
                console.error("Try a different port or stop conflicting process");
                break;
                
            case 'EACCES':
                console.error(`Permission denied for port ${udpInterface.bindPort}`);
                console.error("Use port > 1024 or run with elevated privileges");
                break;
                
            case 'EADDRNOTAVAIL':
                console.error(`Address ${udpInterface.bindAddress} not available`);
                console.error("Check network interface configuration");
                break;
                
            default:
                console.error(`Socket error: ${err.message}`);
        }
        
        return false;
    }
}
```

---

### Send Failures

**Problem**: Packet fails to send.

**Causes**:
- Network unreachable
- No route to host
- Socket closed

**Handling**:
```typescript
// Wrap processOutgoing with error handling
class RobustUDPInterface extends UDPInterface {
    processOutgoing(data: Buffer): void {
        if (!this.online || !this.socket) {
            console.warn("Interface offline, packet dropped");
            return;
        }

        this.socket.send(data, this.forwardPort, this.forwardAddress, (err) => {
            if (err) {
                console.error(`Send failed: ${err.message}`);
                
                if (err.message.includes('ENETUNREACH')) {
                    console.error("Network unreachable, check routing");
                } else if (err.message.includes('EHOSTUNREACH')) {
                    console.error("Host unreachable, check peer connectivity");
                }
                
                // Mark interface as offline
                this.online = false;
                
                // Attempt recovery
                this.attemptRecovery();
            } else {
                this.txb += data.length;
            }
        });
    }

    private attemptRecovery(): void {
        console.log("Attempting interface recovery...");
        
        setTimeout(async () => {
            try {
                await this.detach();
                await this.initialize();
                console.log("Interface recovered");
            } catch (error) {
                console.error("Recovery failed:", error);
            }
        }, 5000);
    }
}
```

---

### Receive Errors

**Problem**: Error processing received packet.

**Causes**:
- Malformed packet
- Transport layer error
- Resource exhaustion

**Handling**:
```typescript
class SafeProcessingInterface extends UDPInterface {
    processIncoming(data: Buffer): void {
        if (!this.online) {
            return;  // Silently drop when offline
        }

        this.rxb += data.length;

        try {
            // Validate packet before processing
            if (data.length === 0) {
                console.warn("Received empty packet, ignoring");
                return;
            }

            if (data.length > this.hwMtu) {
                console.warn(`Packet too large: ${data.length} > ${this.hwMtu}`);
                return;
            }

            // Process packet
            this.transport.inbound(data, this);
        } catch (error) {
            console.error("Error processing incoming packet:", error);
            // Don't crash, continue receiving
        }
    }
}
```

---

### Broadcast Enable Failure

**Problem**: Cannot enable broadcast mode on socket.

**Causes**:
- OS restrictions
- Socket type incompatible
- Permissions

**Handling**:
```typescript
// In startSocket() method
try {
    this.socket!.setBroadcast(true);
    console.log("Broadcast enabled");
} catch (error) {
    console.warn("Could not enable broadcast:", error);
    console.warn("Interface will work in unicast mode only");
    // Continue without broadcast capability
}
```

---

## Integration Guide

### Reticulum Integration

**Step 1: Initialize Reticulum**
```typescript
import { Reticulum } from './Reticulum';

const reticulum = new Reticulum();
await reticulum.initialize();
```

**Step 2: Create UDP Interface**
```typescript
import { UDPInterface } from './interfaces/UDPInterface';

const udpInterface = new UDPInterface({
    name: "main_udp",
    address: "0.0.0.0",
    port: 4242,
    forward_ip: "255.255.255.255",
    forward_port: 4242
});
```

**Step 3: Register Interface**
```typescript
reticulum.registerInterface(udpInterface);
// Interface automatically initialized during registration
```

**Step 4: Use Reticulum Normally**
```typescript
// Create destinations, send packets, etc.
// UDP interface used automatically by Transport layer
```

---

### Configuration File Integration

**Config File Format** (`~/.reticulum/config`):
```ini
[reticulum]
enable_transport = yes
share_instance = yes

[[Interface UDP LAN]]
type = UDP
enabled = yes
interface = eth0
port = 4242
forward_port = 4242

[[Interface UDP WAN]]
type = UDP
enabled = yes
address = 10.0.0.100
port = 4243
forward_ip = 10.0.0.1
forward_port = 4243
```

**Loading Configuration**:
```typescript
// Reticulum automatically loads and creates interfaces from config
const reticulum = new Reticulum();
await reticulum.initialize();  // Reads config file

// Interfaces created and registered automatically
```

---

### Custom Transport Integration

**Integrating with Custom Transport Layer**:
```typescript
import { UDPInterface } from './interfaces/UDPInterface';
import { Transport } from './Transport';

class CustomTransport extends Transport {
    // Custom routing logic
    selectInterface(destinationHash: Buffer): UDPInterface | null {
        // Select UDP interface for local destinations
        for (const iface of this.interfaces) {
            if (iface instanceof UDPInterface && this.isLocalDestination(destinationHash)) {
                return iface;
            }
        }
        return null;
    }

    private isLocalDestination(hash: Buffer): boolean {
        // Custom logic to determine if destination is local
        return true;  // Simplified
    }
}

// Use custom transport
const transport = new CustomTransport();
const udpInterface = new UDPInterface({ port: 4242 });
udpInterface.transport = transport;
transport.registerInterface(udpInterface);
```

---

## Best Practices

### 1. Use Appropriate Communication Mode

**Broadcast for Discovery**: Use broadcast mode for initial peer discovery and network announcements.

**Unicast for Communication**: Switch to unicast mode for ongoing peer-to-peer communication after discovery.

```typescript
// Discovery interface (broadcast)
const discoveryInterface = new UDPInterface({
    name: "discovery",
    address: "0.0.0.0",
    port: 4242,
    forward_ip: "255.255.255.255",
    forward_port: 4242
});

// Communication interface (unicast to known peer)
const commInterface = new UDPInterface({
    name: "peer_comm",
    address: "192.168.1.10",
    port: 4243,
    forward_ip: "192.168.1.20",  // Known peer
    forward_port: 4243
});
```

---

### 2. Configure Firewall Rules

**Allow UDP Traffic**: Ensure firewall allows UDP on configured port.

**Linux (iptables)**:
```bash
# Allow inbound UDP on port 4242
sudo iptables -A INPUT -p udp --dport 4242 -j ACCEPT

# Allow outbound UDP
sudo iptables -A OUTPUT -p udp --sport 4242 -j ACCEPT
```

**Windows (PowerShell)**:
```powershell
# Allow inbound UDP
New-NetFirewallRule -DisplayName "Reticulum UDP" -Direction Inbound -Protocol UDP -LocalPort 4242 -Action Allow

# Allow outbound UDP
New-NetFirewallRule -DisplayName "Reticulum UDP Out" -Direction Outbound -Protocol UDP -LocalPort 4242 -Action Allow
```

---

### 3. Monitor Interface Health

**Implement Health Checks**: Regularly check interface status and recover from failures.

```typescript
function monitorInterface(udpInterface: UDPInterface): void {
    setInterval(() => {
        if (!udpInterface.online) {
            console.warn("Interface offline, attempting recovery...");
            udpInterface.detach().then(() => {
                return udpInterface.initialize();
            }).then(() => {
                console.log("Interface recovered");
            }).catch((error) => {
                console.error("Recovery failed:", error);
            });
        }
    }, 10000);  // Check every 10 seconds
}
```

---

### 4. Implement Graceful Shutdown

**Clean Up Resources**: Always detach interfaces during shutdown.

```typescript
async function shutdown(udpInterface: UDPInterface): Promise<void> {
    console.log("Shutting down...");
    
    try {
        await udpInterface.detach();
        console.log("Interface detached");
    } catch (error) {
        console.error("Error during shutdown:", error);
    }
    
    process.exit(0);
}

// Register shutdown handlers
process.on('SIGINT', () => shutdown(udpInterface));
process.on('SIGTERM', () => shutdown(udpInterface));
```

---

### 5. Log Important Events

**Comprehensive Logging**: Log interface lifecycle events for debugging.

```typescript
import { rnsLog, LogLevel } from './RNS';

class LoggedUDPInterface extends UDPInterface {
    async initialize(): Promise<void> {
        rnsLog(`Initializing UDP interface ${this.name}`, LogLevel.INFO);
        try {
            await super.initialize();
            rnsLog(`UDP interface ${this.name} online`, LogLevel.INFO);
        } catch (error) {
            rnsLog(`Failed to initialize ${this.name}: ${error}`, LogLevel.ERROR);
            throw error;
        }
    }

    processOutgoing(data: Buffer): void {
        rnsLog(`TX ${data.length} bytes to ${this.forwardAddress}:${this.forwardPort}`, LogLevel.DEBUG);
        super.processOutgoing(data);
    }

    processIncoming(data: Buffer): void {
        rnsLog(`RX ${data.length} bytes`, LogLevel.DEBUG);
        super.processIncoming(data);
    }

    async detach(): Promise<void> {
        rnsLog(`Detaching interface ${this.name}`, LogLevel.INFO);
        await super.detach();
        rnsLog(`Interface ${this.name} detached`, LogLevel.INFO);
    }
}
```

---

## Troubleshooting

### Interface Not Coming Online

**Symptoms**: `online` property remains `false` after initialization.

**Diagnostic Steps**:
1. Check port availability: `netstat -an | grep 4242` (Linux/Mac) or `netstat -an | findstr 4242` (Windows)
2. Verify bind address exists: `ifconfig` (Linux/Mac) or `ipconfig` (Windows)
3. Check permissions for port < 1024: requires root/admin
4. Review logs for error messages

**Solutions**:
- Use different port if current port in use
- Use port > 1024 to avoid permission issues
- Verify bind address matches an actual network interface
- Check firewall configuration

---

### Packets Not Being Received

**Symptoms**: No packets received, `rxb` counter not increasing.

**Diagnostic Steps**:
1. Verify sender is transmitting: check sender's `txb` counter
2. Check network connectivity: `ping` between hosts
3. Use packet capture: `tcpdump -i any udp port 4242`
4. Verify firewall allows inbound UDP

**Solutions**:
- Check firewall rules on receiving host
- Verify sender is using correct destination address and port
- Ensure receiver is bound to correct address (use 0.0.0.0 to listen on all)
- Check for network routing issues

---

### Broadcast Not Working

**Symptoms**: Broadcast packets not received by other hosts.

**Diagnostic Steps**:
1. Verify broadcast enabled: check for "Could not enable broadcast" warning in logs
2. Test with broadcast ping: `ping -b 192.168.1.255`
3. Check network supports broadcast: some WiFi configs disable broadcast
4. Verify broadcast address is correct for subnet

**Solutions**:
- Use subnet broadcast address (e.g., 192.168.1.255) instead of 255.255.255.255
- Check router/switch configuration for broadcast filtering
- Try unicast to specific host to rule out addressing issues
- Verify all hosts on same subnet

---

### High Packet Loss

**Symptoms**: Significant difference between sender `txb` and receiver `rxb`.

**Diagnostic Steps**:
1. Check network utilization: `iftop` or Windows Resource Monitor
2. Monitor packet drops: `netstat -s -p udp`
3. Check for buffer overflows: increase socket buffer size
4. Verify network quality: packet loss, latency with `ping`

**Solutions**:
- Reduce send rate to avoid network saturation
- Increase socket receive buffer size
- Check for wireless interference (WiFi)
- Consider using TCP for reliable delivery if loss is unacceptable

---

### Cannot Send to Broadcast Address

**Symptoms**: Error "EACCES" or "EPERM" when sending to broadcast.

**Diagnostic Steps**:
1. Check if broadcast enabled: `socket.setBroadcast(true)` called
2. Verify broadcast address format
3. Check OS broadcast restrictions

**Solutions**:
- Ensure `setBroadcast(true)` called after socket creation
- Use subnet broadcast (192.168.1.255) instead of global (255.255.255.255)
- Check for OS-level security policies blocking broadcast

---

### Memory Leak

**Symptoms**: Memory usage grows over time without bound.

**Diagnostic Steps**:
1. Check event listeners: duplicate handlers not removed
2. Monitor object references: unclosed sockets, unreleased buffers
3. Use heap snapshot tools: Node.js `--inspect` flag

**Solutions**:
- Ensure `detach()` called before recreating interface
- Remove event listeners before closing socket
- Avoid circular references between objects
- Use WeakMap/WeakSet for caches

---

## See Also

- [Interface Base Reference](Interface_Base_Reference.md) - Base interface class and common functionality
- [TCP Interface Summary](Interface_TCP_Summary.md) - TCP interface for reliable connections
- [TCP Interface Reference](Interface_TCP_Reference.md) - Complete TCP API documentation
- [Transport Summary](Transport_Summary.md) - Transport layer packet routing
- [Transport Reference](Transport_Reference.md) - Complete Transport API documentation
- [Reticulum Summary](Reticulum_Summary.md) - Core Reticulum network functionality
- [RNS Reference](RNS_Reference.md) - Global RNS namespace and utilities
- [Configuration Guide](config.md) - Interface configuration in Reticulum config files
- [Interfaces Summary](Interfaces_Summary.md) - Overview of all interface types
