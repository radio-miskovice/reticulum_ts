# Link API Reference

**Module**: `Link.ts`  
**Version**: TypeScript port of Python RNS.Link  
**Lines of Code**: 2604  
**Last Updated**: January 2026

## Table of Contents

1. [Overview](#overview)
2. [Quick Start](#quick-start)
3. [Classes and Enums](#classes-and-enums)
4. [Static Properties](#static-properties)
5. [Static Methods](#static-methods)
6. [Instance Properties](#instance-properties)
7. [Instance Methods](#instance-methods)
8. [Link Establishment](#link-establishment)
9. [Encryption and Decryption](#encryption-and-decryption)
10. [Request-Response Pattern](#request-response-pattern)
11. [Resource Transfer](#resource-transfer)
12. [Channel Integration](#channel-integration)
13. [Callbacks and Events](#callbacks-and-events)
14. [Usage Examples](#usage-examples)
15. [Security Considerations](#security-considerations)
16. [Performance Characteristics](#performance-characteristics)

---

## Overview

The Link module provides encrypted, bidirectional communication channels between two Reticulum peers. Links enable secure, authenticated communication with built-in features for keepalive monitoring, request-response patterns, resource transfers, and channel integration.

**Key Features**:
- **Encrypted Communication**: All traffic encrypted using derived symmetric keys
- **Bidirectional**: Both peers can initiate requests and responses
- **State Management**: Well-defined lifecycle (PENDING → HANDSHAKE → ACTIVE → STALE → CLOSED)
- **Keepalive Monitoring**: Automatic health checks prevent silent failures
- **Request-Response**: Built-in pattern for application communication
- **Resource Transfer**: Automatic segmentation and assembly for large data
- **Channel Integration**: Typed messaging abstraction
- **MTU Discovery**: Automatic negotiation of optimal packet sizes
- **Physical Statistics**: RSSI, SNR, and link quality tracking

**Dependencies**:
- `crypto`: Node.js cryptography (random, ECDH)
- `Cryptography`: Token (Fernet), HKDF, key derivation
- `Identity`: Peer identity management and validation
- `Destination`: Target destination for link establishment
- `Packet`: Link protocol packets (LINKIDENTIFY, LINKPROOF, etc.)
- `Resource`: Large data transfer management
- `Transport`: Network routing and packet delivery
- `Channel`: Typed messaging abstraction

**Cryptographic Algorithms**:
- **Key Derivation**: HKDF-SHA256 from ECDH shared secret
- **Encryption**: Fernet (AES-128-CBC + HMAC-SHA256)
- **Signatures**: Ed25519 for link-specific signing
- **Token**: Time-based authentication encryption

---

## Quick Start

### Establish Outgoing Link

```typescript
import { Link } from './Link';
import { Destination } from './Destination';

// Create destination
const destination = new Destination(
  targetIdentity,
  Direction.OUT,
  DestinationType.SINGLE,
  'myapp',
  'service'
);

// Establish link
const link = new Link(destination);

link.setLinkEstablishedCallback((establishedLink) => {
  console.log('Link established:', establishedLink.hexHash);
  console.log('RTT:', establishedLink.rtt, 'ms');
});

link.setLinkClosedCallback((closedLink) => {
  console.log('Link closed');
});
```

### Accept Incoming Links

```typescript
import { Destination } from './Destination';

const destination = new Destination(
  myIdentity,
  Direction.IN,
  DestinationType.SINGLE,
  'myapp',
  'service'
);

destination.setLinkEstablishedCallback((link) => {
  console.log('Incoming link from:', link.getRemoteIdentity()?.hexhash);
  
  // Configure link
  link.setPacketCallback((message, packet) => {
    console.log('Received:', message.toString('utf-8'));
  });
});
```

### Send and Receive Data

```typescript
// Send simple packet
const data = Buffer.from('Hello, peer!', 'utf-8');
const receipt = link.packet(data);

receipt?.setDeliveryCallback(() => {
  console.log('Packet delivered');
});

// Receive packets
link.setPacketCallback((plaintext, packet) => {
  console.log('Received:', plaintext.toString('utf-8'));
});
```

### Request-Response Pattern

```typescript
// Send request
link.request('/api/data', Buffer.from('query'), (responseData) => {
  if (responseData) {
    console.log('Response:', responseData.toString('utf-8'));
  } else {
    console.log('Request timed out');
  }
});

// Handle requests
link.setRequestHandler('/api/data', (path, data, requestId, linkId, remoteIdentity) => {
  console.log('Request from:', remoteIdentity?.hexhash);
  
  // Process request and respond
  const response = Buffer.from('Response data', 'utf-8');
  link.sendResponse(requestId, response);
});
```

### Transfer Resources

```typescript
// Send large file
const fileData = fs.readFileSync('./large-file.dat');
const resource = link.sendResource(fileData, (progress) => {
  console.log('Progress:', progress.transferred, '/', progress.size);
});

resource?.setTransferCompletedCallback(() => {
  console.log('Transfer completed');
});

// Receive resources
link.setResourceStrategy(ResourceAccept.ALL);
link.setResourceStartedCallback((resource) => {
  console.log('Receiving resource:', resource.size, 'bytes');
});

link.setResourceConcludedCallback((resource) => {
  console.log('Resource received');
  const data = resource.getData();
});
```

---

## Classes and Enums

### Link Class

**Purpose**: Encrypted bidirectional communication channel between peers.

**Constructor**:
```typescript
constructor(
  destination: Destination,
  establishedCallback?: (link: Link) => void,
  closedCallback?: (link: Link) => void
)
```

**Parameters**:
| Name | Type | Description |
|------|------|-------------|
| `destination` | `Destination` | Target destination for link |
| `establishedCallback` | `(link: Link) => void` | Called when link becomes ACTIVE |
| `closedCallback` | `(link: Link) => void` | Called when link closes |

**Behavior**:
1. Generates random 128-bit link ID
2. Derives encryption keys from ECDH shared secret
3. Creates signing key for link-specific signatures
4. Sends LINKIDENTIFY packet to initiate establishment
5. Waits for LINKPROOF response
6. Validates proof and transitions to HANDSHAKE
7. Performs RTT measurement
8. Transitions to ACTIVE state
9. Starts keepalive monitoring

---

### LinkState Enum

**Purpose**: Defines link lifecycle states.

```typescript
enum LinkState {
  PENDING = 0x00,      // Initial state, waiting for proof
  HANDSHAKE = 0x01,    // Proof validated, exchanging RTT
  ACTIVE = 0x02,       // Fully operational
  STALE = 0x03,        // No recent traffic, attempting recovery
  CLOSED = 0x04        // Link terminated
}
```

**State Transitions**:
- `PENDING → HANDSHAKE`: On proof validation
- `HANDSHAKE → ACTIVE`: On RTT completion
- `ACTIVE → STALE`: On traffic timeout
- `STALE → ACTIVE`: On new traffic received
- `STALE → CLOSED`: On stale timeout
- `ANY → CLOSED`: On teardown() or fatal error

---

### RRStatus Enum

**Purpose**: Request receipt status tracking.

```typescript
enum RRStatus {
  FAILED = 0x00,       // Request failed or timed out
  SENT = 0x01,         // Request sent, awaiting response
  DELIVERED = 0x02,    // Request delivered to peer
  RECEIVING = 0x03,    // Response being received
  READY = 0x04         // Response ready
}
```

---

### ResourceAccept Enum

**Purpose**: Resource acceptance strategy.

```typescript
enum ResourceAccept {
  NONE = 0x00,        // Reject all resources
  APP = 0x01,         // Accept only advertised resources
  ALL = 0x02          // Accept all resources
}
```

**Usage**:
```typescript
link.setResourceStrategy(ResourceAccept.APP);
```

---

### Mode Enum

**Purpose**: Link encryption mode.

```typescript
enum Mode {
  AES128_CBC = 0x00,       // AES-128-CBC (not used)
  AES256_CBC = 0x01,       // AES-256-CBC (default, via Fernet)
  AES256_GCM = 0x02,       // AES-256-GCM (reserved)
  OTP_RESERVED = 0x03,     // One-time pad (reserved)
  PQ_RESERVED_1 = 0x04,    // Post-quantum (reserved)
  PQ_RESERVED_2 = 0x05,    // Post-quantum (reserved)
  PQ_RESERVED_3 = 0x06,    // Post-quantum (reserved)
  PQ_RESERVED_4 = 0x07     // Post-quantum (reserved)
}
```

**Current Implementation**: Only `AES256_CBC` (Fernet) is enabled.

---

## Static Properties

### Link.CURVE

**Type**: `string` (readonly)  
**Value**: `"Curve25519"`  
**Purpose**: Elliptic curve used for ECDH key exchange

---

### Link.ECPUBSIZE

**Type**: `number` (readonly)  
**Value**: `64` (bytes)  
**Purpose**: Size of EC public key (32-byte X25519 + 32-byte Ed25519)

---

### Link.KEYSIZE

**Type**: `number` (readonly)  
**Value**: `32` (bytes)  
**Purpose**: Size of derived encryption key

---

### Link.TRAFFIC_TIMEOUT_FACTOR

**Type**: `number` (readonly)  
**Value**: `6`  
**Purpose**: Multiplier for calculating traffic timeout from RTT

**Usage**:
```typescript
const trafficTimeout = link.rtt * Link.TRAFFIC_TIMEOUT_FACTOR;
```

---

### Link.KEEPALIVE_TIMEOUT_FACTOR

**Type**: `number` (readonly)  
**Value**: `4`  
**Purpose**: Multiplier for calculating keepalive timeout from RTT

**Usage**:
```typescript
const keepaliveTimeout = link.rtt * Link.KEEPALIVE_TIMEOUT_FACTOR;
```

---

### Link.KEEPALIVE

**Type**: `number` (readonly)  
**Value**: `360` (seconds)  
**Purpose**: Default keepalive interval (6 minutes)

---

### Link.STALE_GRACE

**Type**: `number` (readonly)  
**Value**: `5` (seconds)  
**Purpose**: Grace period before closing STALE link

**Behavior**:
- Link enters STALE when no traffic for `traffic_timeout`
- Link closes if no traffic for additional `STALE_GRACE` seconds
- Total timeout: `traffic_timeout + STALE_GRACE`

---

### Link.WATCHDOG_MAX_SLEEP

**Type**: `number` (readonly)  
**Value**: `5` (seconds)  
**Purpose**: Watchdog timer interval for health checks

---

### Link.ENABLED_MODES

**Type**: `Mode[]` (readonly)  
**Value**: `[Mode.AES256_CBC]`  
**Purpose**: Supported encryption modes

---

### Link.MODE_DEFAULT

**Type**: `Mode` (readonly)  
**Value**: `Mode.AES256_CBC`  
**Purpose**: Default encryption mode (Fernet)

---

## Static Methods

### Link.signallingBytes()

**Signature**:
```typescript
static signallingBytes(mtu: number, mode: number): Buffer
```

**Purpose**: Create signalling bytes for link establishment packet.

**Parameters**:
| Name | Type | Description |
|------|------|-------------|
| `mtu` | `number` | Maximum transmission unit |
| `mode` | `number` | Encryption mode |

**Returns**: `Buffer` - 3-byte signalling data

**Encoding**:
- Byte 0: `(mode << 5) | (mtu >> 16)`
- Byte 1: `(mtu >> 8) & 0xff`
- Byte 2: `mtu & 0xff`

**Example**:
```typescript
const signalling = Link.signallingBytes(1500, Mode.AES256_CBC);
// Result: 3-byte buffer with MTU and mode encoded
```

---

### Link.mtuFromLrPacket()

**Signature**:
```typescript
static mtuFromLrPacket(packet: Packet): number | undefined
```

**Purpose**: Extract MTU from LINKIDENTIFY (link request) packet.

**Parameters**:
| Name | Type | Description |
|------|------|-------------|
| `packet` | `Packet` | Link request packet |

**Returns**: `number | undefined` - MTU value or undefined if invalid

**Example**:
```typescript
const mtu = Link.mtuFromLrPacket(packet);
if (mtu) {
  console.log('Peer MTU:', mtu);
}
```

---

### Link.mtuFromLpPacket()

**Signature**:
```typescript
static mtuFromLpPacket(packet: Packet): number | undefined
```

**Purpose**: Extract MTU from LINKPROOF packet.

**Parameters**:
| Name | Type | Description |
|------|------|-------------|
| `packet` | `Packet` | Link proof packet |

**Returns**: `number | undefined` - MTU value or undefined if invalid

---

### Link.modeFromLrPacket()

**Signature**:
```typescript
static modeFromLrPacket(packet: Packet): number
```

**Purpose**: Extract encryption mode from LINKIDENTIFY packet.

**Parameters**:
| Name | Type | Description |
|------|------|-------------|
| `packet` | `Packet` | Link request packet |

**Returns**: `number` - Mode value

---

### Link.modeFromLpPacket()

**Signature**:
```typescript
static modeFromLpPacket(packet: Packet): number
```

**Purpose**: Extract encryption mode from LINKPROOF packet.

**Parameters**:
| Name | Type | Description |
|------|------|-------------|
| `packet` | `Packet` | Link proof packet |

**Returns**: `number` - Mode value

---

### Link.linkIdFromLrPacket()

**Signature**:
```typescript
static linkIdFromLrPacket(packet: Packet): Buffer
```

**Purpose**: Extract link ID from LINKIDENTIFY packet.

**Parameters**:
| Name | Type | Description |
|------|------|-------------|
| `packet` | `Packet` | Link request packet |

**Returns**: `Buffer` - 16-byte link ID

**Example**:
```typescript
const linkId = Link.linkIdFromLrPacket(packet);
console.log('Link ID:', linkId.toString('hex'));
```

---

## Instance Properties

### link.linkId

**Type**: `Buffer` (readonly)  
**Size**: 16 bytes (128 bits)  
**Purpose**: Unique identifier for this link

**Generation**: Cryptographically random on link creation

**Example**:
```typescript
console.log('Link ID:', link.linkId.toString('hex'));
```

---

### link.hexHash

**Type**: `string` (readonly)  
**Purpose**: Hexadecimal representation of link ID

**Example**:
```typescript
console.log('Link:', link.hexHash);
```

---

### link.destination

**Type**: `Destination` (readonly)  
**Purpose**: Target destination for this link

---

### link.status

**Type**: `LinkState`  
**Purpose**: Current link state

**Values**: PENDING, HANDSHAKE, ACTIVE, STALE, CLOSED

**Example**:
```typescript
if (link.status === LinkState.ACTIVE) {
  console.log('Link is active');
}
```

---

### link.type

**Type**: `string` (readonly)  
**Value**: `"RNS.Link"`  
**Purpose**: Link type identifier

---

### link.rtt

**Type**: `number`  
**Unit**: Milliseconds  
**Purpose**: Round-trip time measurement

**Updated**: During link establishment and throughout lifetime

**Example**:
```typescript
console.log('RTT:', link.rtt, 'ms');
```

---

### link.trafficTimeoutFactor

**Type**: `number`  
**Default**: `6`  
**Purpose**: Traffic timeout multiplier

**Calculation**: `traffic_timeout = rtt * trafficTimeoutFactor`

---

### link.keepaliveTimeoutFactor

**Type**: `number`  
**Default**: `4`  
**Purpose**: Keepalive timeout multiplier

**Calculation**: `keepalive_timeout = rtt * keepaliveTimeoutFactor`

---

### link.rssi

**Type**: `number | undefined`  
**Unit**: dBm  
**Purpose**: Received Signal Strength Indicator

**Example**:
```typescript
if (link.rssi) {
  console.log('RSSI:', link.rssi, 'dBm');
}
```

---

### link.snr

**Type**: `number | undefined`  
**Unit**: dB  
**Purpose**: Signal-to-Noise Ratio

---

### link.q

**Type**: `number | undefined`  
**Range**: 0-100  
**Purpose**: Link quality metric

---

## Instance Methods

### link.teardown()

**Signature**:
```typescript
teardown(): void
```

**Purpose**: Close link and clean up resources.

**Behavior**:
1. Set status to CLOSED
2. Send LINKCLOSE packet to peer (if possible)
3. Cancel all pending requests (invoke callbacks with null)
4. Abort all outgoing resources
5. Reject all incoming resources
6. Stop keepalive monitoring
7. Stop watchdog timer
8. Unregister from Transport
9. Clear encryption keys
10. Invoke link_closed_callback

**Example**:
```typescript
link.teardown();
console.log('Link closed');
```

---

### link.packet()

**Signature**:
```typescript
packet(
  data: Buffer,
  context?: PacketContext,
  headerType?: number,
  transportType?: number,
  transportId?: Buffer,
  attachedInterface?: Interface
): PacketReceipt | undefined
```

**Purpose**: Send packet over link.

**Parameters**:
| Name | Type | Description |
|------|------|-------------|
| `data` | `Buffer` | Plaintext data to send |
| `context` | `PacketContext` | Packet context flags |
| `headerType` | `number` | Header type |
| `transportType` | `number` | Transport type |
| `transportId` | `Buffer` | Transport ID |
| `attachedInterface` | `Interface` | Interface to use |

**Returns**: `PacketReceipt | undefined` - Receipt for tracking delivery

**Behavior**:
1. Check link is ACTIVE
2. Encrypt data with Token (Fernet)
3. Create LINKREQUEST packet
4. Send through Transport
5. Update last_outbound timestamp
6. Return packet receipt

**Example**:
```typescript
const data = Buffer.from('Hello', 'utf-8');
const receipt = link.packet(data);

receipt?.setDeliveryCallback(() => {
  console.log('Delivered');
});
```

---

### link.request()

**Signature**:
```typescript
request(
  path: string,
  data: Buffer,
  responseCallback?: (responseData: Buffer | null) => void,
  failedCallback?: () => void,
  progressCallback?: (progress: RequestReceipt) => void,
  timeout?: number
): RequestReceipt | undefined
```

**Purpose**: Send request and wait for response.

**Parameters**:
| Name | Type | Description |
|------|------|-------------|
| `path` | `string` | Request path (e.g., '/api/data') |
| `data` | `Buffer` | Request data |
| `responseCallback` | `(data: Buffer \| null) => void` | Called with response or null on timeout |
| `failedCallback` | `() => void` | Called if request fails |
| `progressCallback` | `(receipt) => void` | Called with progress updates |
| `timeout` | `number` | Request timeout (ms) |

**Returns**: `RequestReceipt | undefined` - Receipt for tracking request

**Behavior**:
1. Generate unique request ID
2. Store callback in pending_requests
3. Check data size vs. available MTU
4. If data fits: Send as single packet
5. If data too large: Send as resource
6. Start timeout monitoring
7. On response: Invoke callback with data
8. On timeout: Invoke callback with null

**Example**:
```typescript
link.request('/api/user', Buffer.from('id=123'), (response) => {
  if (response) {
    console.log('Response:', response.toString('utf-8'));
  } else {
    console.log('Request timed out');
  }
});
```

---

### link.sendResponse()

**Signature**:
```typescript
sendResponse(requestId: Buffer, responseData: Buffer): boolean
```

**Purpose**: Send response to incoming request.

**Parameters**:
| Name | Type | Description |
|------|------|-------------|
| `requestId` | `Buffer` | Request ID from request handler |
| `responseData` | `Buffer` | Response data |

**Returns**: `boolean` - True if sent successfully

**Example**:
```typescript
link.setRequestHandler('/api/data', (path, data, requestId) => {
  const response = Buffer.from('Response data', 'utf-8');
  link.sendResponse(requestId, response);
});
```

---

### link.setRequestHandler()

**Signature**:
```typescript
setRequestHandler(
  path: string,
  handler: (
    path: string,
    data: Buffer,
    requestId: Buffer,
    linkId: Buffer,
    remoteIdentity?: Identity
  ) => void
): void
```

**Purpose**: Register handler for incoming requests.

**Parameters**:
| Name | Type | Description |
|------|------|-------------|
| `path` | `string` | Request path to handle |
| `handler` | `function` | Handler function |

**Handler Parameters**:
| Name | Type | Description |
|------|------|-------------|
| `path` | `string` | Request path |
| `data` | `Buffer` | Request data |
| `requestId` | `Buffer` | Request ID (for sendResponse) |
| `linkId` | `Buffer` | Link ID |
| `remoteIdentity` | `Identity?` | Peer's identity |

**Example**:
```typescript
link.setRequestHandler('/api/echo', (path, data, requestId) => {
  console.log('Echo request:', data.toString('utf-8'));
  link.sendResponse(requestId, data);
});
```

---

### link.sendResource()

**Signature**:
```typescript
sendResource(
  data: Buffer,
  progressCallback?: (resource: Resource) => void
): Resource | undefined
```

**Purpose**: Send large data as resource transfer.

**Parameters**:
| Name | Type | Description |
|------|------|-------------|
| `data` | `Buffer` | Data to transfer |
| `progressCallback` | `(resource: Resource) => void` | Progress updates |

**Returns**: `Resource | undefined` - Resource instance

**Behavior**:
1. Create outgoing Resource
2. Advertise resource to peer
3. Wait for acceptance
4. Segment data into chunks
5. Send segments
6. Track progress
7. On completion: Invoke callback

**Example**:
```typescript
const fileData = fs.readFileSync('./large-file.dat');
const resource = link.sendResource(fileData, (res) => {
  const progress = (res.transferred / res.size) * 100;
  console.log('Progress:', progress.toFixed(1), '%');
});

resource?.setTransferCompletedCallback(() => {
  console.log('Transfer complete');
});
```

---

### link.setResourceStrategy()

**Signature**:
```typescript
setResourceStrategy(strategy: ResourceAccept): void
```

**Purpose**: Configure resource acceptance policy.

**Parameters**:
| Name | Type | Description |
|------|------|-------------|
| `strategy` | `ResourceAccept` | NONE, APP, or ALL |

**Strategies**:
- **NONE**: Reject all resources
- **APP**: Accept only resources advertised by application
- **ALL**: Accept all resources

**Example**:
```typescript
// Accept all resources
link.setResourceStrategy(ResourceAccept.ALL);

// Only accept advertised resources
link.setResourceStrategy(ResourceAccept.APP);
```

---

### link.getRemoteIdentity()

**Signature**:
```typescript
getRemoteIdentity(): Identity | undefined
```

**Purpose**: Get peer's identity.

**Returns**: `Identity | undefined` - Peer identity or undefined if not yet exchanged

**Example**:
```typescript
const peerIdentity = link.getRemoteIdentity();
if (peerIdentity) {
  console.log('Peer:', peerIdentity.hexhash);
}
```

---

### link.identify()

**Signature**:
```typescript
identify(identity: Identity): boolean
```

**Purpose**: Send identity to peer.

**Parameters**:
| Name | Type | Description |
|------|------|-------------|
| `identity` | `Identity` | Identity to send |

**Returns**: `boolean` - True if sent successfully

**Example**:
```typescript
link.identify(myIdentity);
```

---

### link.sign()

**Signature**:
```typescript
sign(message: Buffer): Buffer
```

**Purpose**: Sign message with link signing key.

**Parameters**:
| Name | Type | Description |
|------|------|-------------|
| `message` | `Buffer` | Message to sign |

**Returns**: `Buffer` - Signature

**Example**:
```typescript
const message = Buffer.from('Important message', 'utf-8');
const signature = link.sign(message);
```

---

### link.validate()

**Signature**:
```typescript
validate(signature: Buffer, message: Buffer): boolean
```

**Purpose**: Verify signature with peer's public key.

**Parameters**:
| Name | Type | Description |
|------|------|-------------|
| `signature` | `Buffer` | Signature to verify |
| `message` | `Buffer` | Original message |

**Returns**: `boolean` - True if signature is valid

**Example**:
```typescript
const isValid = link.validate(signature, message);
if (isValid) {
  console.log('Signature valid');
}
```

---

### link.encrypt()

**Signature**:
```typescript
encrypt(plaintext: Buffer): Buffer
```

**Purpose**: Encrypt data with link encryption key.

**Parameters**:
| Name | Type | Description |
|------|------|-------------|
| `plaintext` | `Buffer` | Data to encrypt |

**Returns**: `Buffer` - Ciphertext

**Uses**: Fernet (AES-128-CBC + HMAC-SHA256)

---

### link.decrypt()

**Signature**:
```typescript
decrypt(ciphertext: Buffer): Buffer | undefined
```

**Purpose**: Decrypt data with link encryption key.

**Parameters**:
| Name | Type | Description |
|------|------|-------------|
| `ciphertext` | `Buffer` | Data to decrypt |

**Returns**: `Buffer | undefined` - Plaintext or undefined if decryption fails

**Security**: Tracks decryption failures, closes link after 10 consecutive failures

---

## Link Establishment

### Overview

Link establishment is a multi-phase handshake:

1. **Client Request**: Send LINKIDENTIFY packet with link_id and public key
2. **Server Validation**: Validate identity and create Link instance
3. **Server Proof**: Generate and send LINKPROOF packet
4. **Client Validation**: Validate proof and transition to HANDSHAKE
5. **RTT Measurement**: Exchange RTT packets
6. **Activation**: Both sides transition to ACTIVE

### Client Side

```typescript
// Create link
const link = new Link(destination);

link.setLinkEstablishedCallback((establishedLink) => {
  console.log('Link established');
  console.log('RTT:', establishedLink.rtt, 'ms');
  console.log('Status:', LinkState[establishedLink.status]);
});

// Link automatically:
// 1. Generates link_id (16 random bytes)
// 2. Derives encryption keys via ECDH
// 3. Sends LINKIDENTIFY packet
// 4. Waits for LINKPROOF
// 5. Validates proof
// 6. Sends RTT packet
// 7. Transitions to ACTIVE
```

### Server Side

```typescript
const destination = new Destination(
  myIdentity,
  Direction.IN,
  DestinationType.SINGLE,
  'myapp',
  'service'
);

destination.setLinkEstablishedCallback((link) => {
  console.log('Incoming link from:', link.getRemoteIdentity()?.hexhash);
  
  // Server automatically:
  // 1. Receives LINKIDENTIFY
  // 2. Validates peer identity
  // 3. Creates Link instance
  // 4. Generates and sends LINKPROOF
  // 5. Receives RTT packet
  // 6. Transitions to ACTIVE
});
```

### Establishment Timeout

```typescript
// Links timeout if proof not received
const ESTABLISHMENT_TIMEOUT = link.rtt * Link.TRAFFIC_TIMEOUT_FACTOR;

// Default timeout per hop: ~6 seconds
// Total timeout: ESTABLISHMENT_TIMEOUT * hops
```

---

## Encryption and Decryption

### Key Derivation

```typescript
// Performed automatically during link establishment
// 1. ECDH shared secret from local private + peer public
// 2. HKDF-SHA256 derives encryption key
// 3. Fernet Token created from derived key
// 4. Signing key derived for link-specific signatures
```

### Encryption Process

```typescript
// Encrypt data (happens automatically in link.packet())
const plaintext = Buffer.from('Secret message', 'utf-8');
const ciphertext = link.encrypt(plaintext);

// Fernet encryption:
// - Version: 0x80
// - Timestamp: 8 bytes
// - IV: 16 bytes
// - Ciphertext: AES-128-CBC(plaintext)
// - HMAC: SHA256 MAC
```

### Decryption Process

```typescript
// Decrypt data (happens automatically on packet receive)
const plaintext = link.decrypt(ciphertext);

// Decryption validation:
// - HMAC verification
// - Timestamp TTL check
// - Failure tracking (max 10 consecutive failures)
```

### Security Features

- **HMAC Authentication**: Prevents tampering
- **Timestamp TTL**: Prevents replay attacks
- **Failure Tracking**: Closes link after 10 decryption failures (padding oracle protection)
- **Perfect Forward Secrecy**: Each link has unique keys

---

## Request-Response Pattern

### Send Request

```typescript
// Simple request
link.request('/api/data', Buffer.from('query'), (response) => {
  if (response) {
    console.log('Response:', response.toString('utf-8'));
  } else {
    console.log('Request timed out');
  }
});

// Request with callbacks
link.request(
  '/api/upload',
  largeData,
  (response) => {
    console.log('Upload complete');
  },
  () => {
    console.log('Upload failed');
  },
  (receipt) => {
    console.log('Progress:', receipt.progress);
  },
  30000 // 30 second timeout
);
```

### Handle Requests

```typescript
// Register handler
link.setRequestHandler('/api/data', (path, data, requestId, linkId, remoteIdentity) => {
  console.log('Request from:', remoteIdentity?.hexhash);
  console.log('Path:', path);
  console.log('Data:', data.toString('utf-8'));
  
  // Process request
  const result = processRequest(data);
  
  // Send response
  link.sendResponse(requestId, Buffer.from(result, 'utf-8'));
});

// Multiple handlers
link.setRequestHandler('/api/echo', echoHandler);
link.setRequestHandler('/api/status', statusHandler);
link.setRequestHandler('/api/command', commandHandler);
```

### Request Timeout

```typescript
// Default timeout: traffic_timeout
const defaultTimeout = link.rtt * Link.TRAFFIC_TIMEOUT_FACTOR;

// Custom timeout
link.request(path, data, callback, failedCallback, progressCallback, 60000); // 60s
```

---

## Resource Transfer

### Send Resource

```typescript
// Load file
const fileData = fs.readFileSync('./large-file.dat');

// Send with progress
const resource = link.sendResource(fileData, (res) => {
  const percent = (res.transferred / res.size) * 100;
  console.log(`Progress: ${percent.toFixed(1)}%`);
  console.log(`Speed: ${res.transferSpeed} bytes/s`);
});

// Track completion
resource?.setTransferCompletedCallback(() => {
  console.log('Transfer completed');
});

// Track failure
resource?.setTransferFailedCallback(() => {
  console.log('Transfer failed');
});
```

### Receive Resources

```typescript
// Configure strategy
link.setResourceStrategy(ResourceAccept.ALL);

// Track started
link.setResourceStartedCallback((resource) => {
  console.log('Receiving:', resource.size, 'bytes');
  console.log('Hash:', resource.hash.toString('hex'));
});

// Track progress
link.setResourceCallback((resource) => {
  const percent = (resource.transferred / resource.size) * 100;
  console.log(`Received: ${percent.toFixed(1)}%`);
  return true; // Accept resource
});

// Track completion
link.setResourceConcludedCallback((resource) => {
  console.log('Received:', resource.size, 'bytes');
  
  // Get data
  const data = resource.getData();
  
  // Validate hash
  if (resource.validateHash()) {
    console.log('Hash valid');
    fs.writeFileSync('./received-file.dat', data);
  }
});
```

### Resource Acceptance

```typescript
// Reject all resources
link.setResourceStrategy(ResourceAccept.NONE);

// Accept only advertised resources
link.setResourceStrategy(ResourceAccept.APP);
const resource = link.advertiseResource(data);

// Accept all resources
link.setResourceStrategy(ResourceAccept.ALL);
```

---

## Channel Integration

### Create Channel

```typescript
import { Channel } from './Channel';

// Create channel over link
const channel = link.getChannel();

// Or create explicitly
const channel = new Channel(link);
```

### Send Messages

```typescript
// Define message type
interface UserMessage {
  type: 'user';
  name: string;
  message: string;
}

// Send typed message
channel.send<UserMessage>({
  type: 'user',
  name: 'Alice',
  message: 'Hello, world!'
});
```

### Receive Messages

```typescript
// Register handler
channel.addMessageHandler<UserMessage>('user', (message) => {
  console.log(`${message.name}: ${message.message}`);
});

// Handle multiple types
channel.addMessageHandler<StatusMessage>('status', handleStatus);
channel.addMessageHandler<CommandMessage>('command', handleCommand);
```

### Channel Lifecycle

```typescript
// Channel opens automatically with link

// Close channel
channel.close();

// Channel closes automatically when link closes
```

---

## Callbacks and Events

### Link Established

```typescript
link.setLinkEstablishedCallback((establishedLink) => {
  console.log('Link ready');
  console.log('RTT:', establishedLink.rtt);
  console.log('Peer:', establishedLink.getRemoteIdentity()?.hexhash);
});
```

### Link Closed

```typescript
link.setLinkClosedCallback((closedLink) => {
  console.log('Link closed');
  console.log('Final status:', LinkState[closedLink.status]);
});
```

### Packet Received

```typescript
link.setPacketCallback((plaintext, packet) => {
  console.log('Received:', plaintext.toString('utf-8'));
  console.log('From:', packet.source);
});
```

### Resource Callbacks

```typescript
// Resource started
link.setResourceStartedCallback((resource) => {
  console.log('Transfer started:', resource.size, 'bytes');
});

// Resource concluded
link.setResourceConcludedCallback((resource) => {
  console.log('Transfer complete');
});

// Resource callback (acceptance decision)
link.setResourceCallback((advertisement) => {
  console.log('Resource offered:', advertisement.size);
  return true; // Accept
});
```

### Remote Identified

```typescript
link.setRemoteIdentifiedCallback((link, identity) => {
  console.log('Peer identified:', identity.hexhash);
});
```

---

## Usage Examples

### Example 1: Simple Echo Server

```typescript
// Server
const destination = new Destination(
  myIdentity,
  Direction.IN,
  DestinationType.SINGLE,
  'example',
  'echo'
);

destination.setLinkEstablishedCallback((link) => {
  console.log('Client connected');
  
  link.setPacketCallback((data, packet) => {
    console.log('Echo:', data.toString('utf-8'));
    link.packet(data); // Echo back
  });
});

// Client
const link = new Link(destination);

link.setLinkEstablishedCallback((link) => {
  const message = Buffer.from('Hello, server!', 'utf-8');
  link.packet(message);
});

link.setPacketCallback((response, packet) => {
  console.log('Response:', response.toString('utf-8'));
});
```

### Example 2: Request-Response API

```typescript
// Server
const apiDestination = new Destination(
  serverIdentity,
  Direction.IN,
  DestinationType.SINGLE,
  'myapp',
  'api'
);

apiDestination.setLinkEstablishedCallback((link) => {
  // Register API endpoints
  link.setRequestHandler('/api/time', (path, data, requestId) => {
    const time = new Date().toISOString();
    link.sendResponse(requestId, Buffer.from(time, 'utf-8'));
  });
  
  link.setRequestHandler('/api/echo', (path, data, requestId) => {
    link.sendResponse(requestId, data);
  });
});

// Client
const link = new Link(apiDestination);

link.setLinkEstablishedCallback((link) => {
  // Call API
  link.request('/api/time', Buffer.alloc(0), (response) => {
    if (response) {
      console.log('Server time:', response.toString('utf-8'));
    }
  });
  
  link.request('/api/echo', Buffer.from('Test'), (response) => {
    if (response) {
      console.log('Echo:', response.toString('utf-8'));
    }
  });
});
```

### Example 3: File Transfer

```typescript
// Sender
const link = new Link(destination);

link.setLinkEstablishedCallback((link) => {
  const fileData = fs.readFileSync('./document.pdf');
  
  const resource = link.sendResource(fileData, (res) => {
    const progress = (res.transferred / res.size) * 100;
    console.log(`Sending: ${progress.toFixed(1)}%`);
  });
  
  resource?.setTransferCompletedCallback(() => {
    console.log('File sent successfully');
  });
});

// Receiver
const destination = new Destination(
  myIdentity,
  Direction.IN,
  DestinationType.SINGLE,
  'transfer',
  'service'
);

destination.setLinkEstablishedCallback((link) => {
  link.setResourceStrategy(ResourceAccept.ALL);
  
  link.setResourceConcludedCallback((resource) => {
    const data = resource.getData();
    fs.writeFileSync('./received-document.pdf', data);
    console.log('File received:', resource.size, 'bytes');
  });
});
```

### Example 4: Channel Messaging

```typescript
interface ChatMessage {
  type: 'chat';
  user: string;
  text: string;
  timestamp: number;
}

// Create link and channel
const link = new Link(destination);

link.setLinkEstablishedCallback((link) => {
  const channel = link.getChannel();
  
  // Send messages
  channel.send<ChatMessage>({
    type: 'chat',
    user: 'Alice',
    text: 'Hello!',
    timestamp: Date.now()
  });
  
  // Receive messages
  channel.addMessageHandler<ChatMessage>('chat', (msg) => {
    console.log(`[${new Date(msg.timestamp).toISOString()}] ${msg.user}: ${msg.text}`);
  });
});
```

### Example 5: Bidirectional RPC

```typescript
// Both sides can call methods on each other

class RPCLink {
  private link: Link;
  
  constructor(destination: Destination) {
    this.link = new Link(destination);
    
    this.link.setLinkEstablishedCallback((link) => {
      // Register RPC methods
      link.setRequestHandler('/rpc/add', this.handleAdd.bind(this));
      link.setRequestHandler('/rpc/multiply', this.handleMultiply.bind(this));
    });
  }
  
  private handleAdd(path: string, data: Buffer, requestId: Buffer) {
    const [a, b] = msgpack.decode(data) as [number, number];
    const result = a + b;
    this.link.sendResponse(requestId, msgpack.encode(result) as Buffer);
  }
  
  private handleMultiply(path: string, data: Buffer, requestId: Buffer) {
    const [a, b] = msgpack.decode(data) as [number, number];
    const result = a * b;
    this.link.sendResponse(requestId, msgpack.encode(result) as Buffer);
  }
  
  async callRemoteAdd(a: number, b: number): Promise<number> {
    return new Promise((resolve, reject) => {
      const data = msgpack.encode([a, b]) as Buffer;
      this.link.request('/rpc/add', data, (response) => {
        if (response) {
          resolve(msgpack.decode(response) as number);
        } else {
          reject(new Error('Request timeout'));
        }
      });
    });
  }
  
  async callRemoteMultiply(a: number, b: number): Promise<number> {
    return new Promise((resolve, reject) => {
      const data = msgpack.encode([a, b]) as Buffer;
      this.link.request('/rpc/multiply', data, (response) => {
        if (response) {
          resolve(msgpack.decode(response) as number);
        } else {
          reject(new Error('Request timeout'));
        }
      });
    });
  }
}

// Usage
const rpc = new RPCLink(destination);

// Wait for link
setTimeout(async () => {
  const sum = await rpc.callRemoteAdd(5, 3);
  console.log('5 + 3 =', sum);
  
  const product = await rpc.callRemoteMultiply(4, 7);
  console.log('4 * 7 =', product);
}, 1000);
```

### Example 6: Link Health Monitoring

```typescript
const link = new Link(destination);

link.setLinkEstablishedCallback((link) => {
  // Monitor link health
  setInterval(() => {
    console.log('Link Health Report:');
    console.log('  Status:', LinkState[link.status]);
    console.log('  RTT:', link.rtt, 'ms');
    
    if (link.rssi !== undefined) {
      console.log('  RSSI:', link.rssi, 'dBm');
    }
    
    if (link.snr !== undefined) {
      console.log('  SNR:', link.snr, 'dB');
    }
    
    if (link.q !== undefined) {
      console.log('  Quality:', link.q, '%');
    }
  }, 10000); // Every 10 seconds
});

link.setLinkClosedCallback((link) => {
  console.log('Link closed. Final status:', LinkState[link.status]);
});
```

### Example 7: Automatic Reconnection

```typescript
class ReconnectingLink {
  private destination: Destination;
  private link?: Link;
  private reconnectAttempts = 0;
  private maxReconnectAttempts = 5;
  
  constructor(destination: Destination) {
    this.destination = destination;
    this.connect();
  }
  
  private connect() {
    console.log('Connecting... (attempt', this.reconnectAttempts + 1, ')');
    
    this.link = new Link(this.destination);
    
    this.link.setLinkEstablishedCallback((link) => {
      console.log('Connected');
      this.reconnectAttempts = 0; // Reset on success
    });
    
    this.link.setLinkClosedCallback((link) => {
      console.log('Disconnected');
      this.scheduleReconnect();
    });
  }
  
  private scheduleReconnect() {
    if (this.reconnectAttempts < this.maxReconnectAttempts) {
      this.reconnectAttempts++;
      const delay = Math.min(1000 * Math.pow(2, this.reconnectAttempts), 30000);
      console.log('Reconnecting in', delay, 'ms...');
      
      setTimeout(() => {
        this.connect();
      }, delay);
    } else {
      console.log('Max reconnect attempts reached');
    }
  }
  
  send(data: Buffer) {
    if (this.link && this.link.status === LinkState.ACTIVE) {
      this.link.packet(data);
    } else {
      console.log('Link not ready');
    }
  }
}

// Usage
const reconnectingLink = new ReconnectingLink(destination);
```

### Example 8: Load Balancing Multiple Links

```typescript
class LinkPool {
  private links: Link[] = [];
  private destination: Destination;
  private poolSize: number;
  
  constructor(destination: Destination, poolSize: number) {
    this.destination = destination;
    this.poolSize = poolSize;
    this.initialize();
  }
  
  private initialize() {
    for (let i = 0; i < this.poolSize; i++) {
      const link = new Link(this.destination);
      
      link.setLinkEstablishedCallback(() => {
        console.log('Link', i, 'established');
      });
      
      link.setLinkClosedCallback(() => {
        console.log('Link', i, 'closed');
        // Replace closed link
        this.replaceLink(i);
      });
      
      this.links.push(link);
    }
  }
  
  private replaceLink(index: number) {
    const newLink = new Link(this.destination);
    this.links[index] = newLink;
  }
  
  getBestLink(): Link | undefined {
    // Find link with lowest RTT
    const activeLinks = this.links.filter(l => l.status === LinkState.ACTIVE);
    
    if (activeLinks.length === 0) return undefined;
    
    return activeLinks.reduce((best, current) => {
      return current.rtt < best.rtt ? current : best;
    });
  }
  
  sendRoundRobin(data: Buffer, index: number): boolean {
    const link = this.links[index % this.links.length];
    
    if (link.status === LinkState.ACTIVE) {
      link.packet(data);
      return true;
    }
    
    return false;
  }
  
  broadcast(data: Buffer) {
    this.links.forEach(link => {
      if (link.status === LinkState.ACTIVE) {
        link.packet(data);
      }
    });
  }
}

// Usage
const pool = new LinkPool(destination, 3);

// Use best link
setTimeout(() => {
  const bestLink = pool.getBestLink();
  if (bestLink) {
    bestLink.packet(Buffer.from('Priority data', 'utf-8'));
  }
}, 2000);
```

---

## Security Considerations

### Cryptographic Security

**Encryption**:
- **Algorithm**: Fernet (AES-128-CBC + HMAC-SHA256)
- **Key Derivation**: HKDF-SHA256 from ECDH shared secret
- **Key Size**: 128-bit AES + 256-bit HMAC key
- **Perfect Forward Secrecy**: Each link has unique keys

**Authentication**:
- **HMAC**: SHA-256 HMAC prevents tampering
- **Signatures**: Ed25519 for identity verification
- **Timestamp**: TTL validation prevents replay attacks

**Key Exchange**:
- **ECDH**: Curve25519 Diffie-Hellman
- **Ephemeral Keys**: New keys per link
- **Identity Binding**: Link keys bound to peer identities

### Attack Resistance

**Replay Attacks**:
- **Protection**: Fernet timestamp TTL
- **Window**: 60-second message validity
- **Mitigation**: Old messages rejected

**Padding Oracle**:
- **Protection**: Decryption failure tracking
- **Threshold**: 10 consecutive failures
- **Mitigation**: Link closed on excessive failures

**Man-in-the-Middle**:
- **Protection**: Identity-based ECDH
- **Validation**: Proof verification with peer public key
- **Mitigation**: Cannot forge proof without private key

**Denial of Service**:
- **Resource Limits**: Configurable resource strategy
- **Timeout**: Establishment timeout prevents hanging
- **Watchdog**: Automatic cleanup of stale links

### Best Practices

1. **Identity Verification**:
```typescript
link.setLinkEstablishedCallback((link) => {
  const peerIdentity = link.getRemoteIdentity();
  if (peerIdentity) {
    // Verify peer is expected identity
    if (peerIdentity.hexhash !== expectedIdentityHash) {
      console.log('Unexpected peer');
      link.teardown();
      return;
    }
  }
});
```

2. **Resource Acceptance**:
```typescript
// Only accept expected resources
link.setResourceStrategy(ResourceAccept.APP);

link.setResourceCallback((advertisement) => {
  // Validate resource size
  if (advertisement.size > MAX_ACCEPTABLE_SIZE) {
    return false; // Reject
  }
  
  // Check resource hash against whitelist
  const hashStr = advertisement.hash.toString('hex');
  if (!expectedResourceHashes.includes(hashStr)) {
    return false; // Reject
  }
  
  return true; // Accept
});
```

3. **Request Validation**:
```typescript
link.setRequestHandler('/api/command', (path, data, requestId, linkId, remoteIdentity) => {
  // Validate peer identity
  if (!authorizedIdentities.includes(remoteIdentity?.hexhash)) {
    console.log('Unauthorized request');
    return; // Don't respond
  }
  
  // Validate request data
  try {
    const command = msgpack.decode(data);
    // Validate command structure
    if (!isValidCommand(command)) {
      throw new Error('Invalid command');
    }
    
    // Execute command
    const result = executeCommand(command);
    link.sendResponse(requestId, msgpack.encode(result) as Buffer);
  } catch (error) {
    console.error('Invalid request:', error);
  }
});
```

4. **Link Health Monitoring**:
```typescript
link.setLinkEstablishedCallback((link) => {
  // Monitor for anomalies
  const healthCheck = setInterval(() => {
    if (link.rtt > MAX_ACCEPTABLE_RTT) {
      console.log('RTT too high:', link.rtt);
      link.teardown();
    }
    
    if (link.status === LinkState.CLOSED) {
      clearInterval(healthCheck);
    }
  }, 5000);
});
```

### Threat Model

**Threats Addressed**:
- ✅ Eavesdropping (encryption)
- ✅ Tampering (HMAC authentication)
- ✅ Replay attacks (timestamp TTL)
- ✅ Identity spoofing (cryptographic proof)
- ✅ Message forgery (signatures and HMAC)
- ✅ Padding oracle (failure tracking)
- ✅ Resource exhaustion (configurable limits)

**Out of Scope**:
- ❌ Traffic analysis (use overlay networks)
- ❌ Endpoint compromise (protect key storage)
- ❌ Side-channel attacks (timing, power analysis)
- ❌ Post-quantum threats (reserved modes available)

---

## Performance Characteristics

### Throughput

**Single Packet**:
- **MTU-dependent**: ~1450 bytes payload per packet (typical 1500 MTU)
- **RTT-limited**: ~14.5 KB/s at 100ms RTT (one packet per RTT)
- **Encryption overhead**: ~5-10% CPU

**Resource Transfer**:
- **Pipelined**: Multiple segments in flight
- **Achieves**: ~50-80% of interface bandwidth
- **Segmentation**: Automatic chunking for large data

**Optimization**:
```typescript
// Increase MTU for better throughput
const link = new Link(destination);
// Link automatically negotiates optimal MTU

// Use resources for large transfers
if (data.length > link.availableMtu) {
  link.sendResource(data); // More efficient than multiple packets
}
```

### Latency

**Link Establishment**:
- **RTTs**: 2-3 round-trips
  1. LINKIDENTIFY → LINKPROOF (1 RTT)
  2. LINKRTT → RTT response (1 RTT)
  3. First data packet (1 RTT)
- **Total**: ~300ms at 100ms RTT

**Request-Response**:
- **Minimum**: 1 RTT
- **Encryption overhead**: ~1-2ms per message
- **Processing**: Application-dependent

**Optimization**:
```typescript
// Reuse links
const linkCache = new Map<string, Link>();

function getOrCreateLink(destinationHash: string): Link {
  if (!linkCache.has(destinationHash)) {
    const link = new Link(destination);
    linkCache.set(destinationHash, link);
  }
  return linkCache.get(destinationHash)!;
}
```

### Memory Usage

**Per Link**:
- **Base**: ~10-20 KB
  - Link state: ~2 KB
  - Encryption keys: ~1 KB
  - Buffers: ~5-10 KB
  - Pending requests: ~100 bytes × count
- **Resources**: Variable (depends on transfer size)
- **Channels**: ~5-10 KB per channel

**Scaling**:
- **1000 links**: ~50 MB baseline
- **CPU**: ~10-20% for keepalive processing
- **Network**: ~1-2 KB/s keepalive overhead per link

**Optimization**:
```typescript
// Tear down idle links
const IDLE_TIMEOUT = 600_000; // 10 minutes
const lastActivity = new Map<string, number>();

setInterval(() => {
  links.forEach((link, id) => {
    const lastActive = lastActivity.get(id) || 0;
    if (Date.now() - lastActive > IDLE_TIMEOUT) {
      link.teardown();
      links.delete(id);
    }
  });
}, 60_000); // Check every minute
```

### Keepalive Overhead

**Default Configuration**:
- **Interval**: 360 seconds (6 minutes)
- **Packet size**: ~50 bytes
- **Bandwidth**: ~0.1 bytes/s per link

**Tuning**:
```typescript
// Reduce keepalive for faster failure detection
link.keepaliveTimeoutFactor = 2; // Default: 4
// Keepalive every: RTT * 2

// Increase keepalive to reduce overhead
link.keepaliveTimeoutFactor = 10;
// Keepalive every: RTT * 10
```

### Optimization Tips

1. **Batch Small Packets**:
```typescript
// Instead of:
link.packet(Buffer.from('msg1'));
link.packet(Buffer.from('msg2'));
link.packet(Buffer.from('msg3'));

// Do:
const combined = Buffer.concat([
  Buffer.from('msg1'),
  Buffer.from('msg2'),
  Buffer.from('msg3')
]);
link.packet(combined);
```

2. **Use Resources for Large Data**:
```typescript
// Automatic decision
if (data.length > link.availableMtu) {
  link.sendResource(data); // Efficient segmented transfer
} else {
  link.packet(data); // Simple packet
}
```

3. **Request Coalescing**:
```typescript
// Batch multiple requests
const requests = ['/api/data1', '/api/data2', '/api/data3'];
const promises = requests.map(path => 
  new Promise((resolve) => {
    link.request(path, Buffer.alloc(0), resolve);
  })
);

Promise.all(promises).then(results => {
  console.log('All requests complete:', results);
});
```

4. **Link Pooling**:
```typescript
// Distribute load across multiple links
const linkPool = [link1, link2, link3];
let currentLink = 0;

function sendBalanced(data: Buffer) {
  linkPool[currentLink].packet(data);
  currentLink = (currentLink + 1) % linkPool.length;
}
```

---

## Appendix A: Constants

### Link Protocol Constants

```typescript
// Packet Types
LINKIDENTIFY = 0x08      // Link request
LINKREQUEST = 0x0A       // Link request/response
LINKPROOF = 0x0B         // Link proof
LINKRTT = 0x0C          // RTT measurement
LINKKEEPALIVE = 0x0D    // Keepalive packet
LINKCLOSE = 0x0E        // Link close notification

// Timeouts (seconds)
TRAFFIC_TIMEOUT_MIN = 5
TRAFFIC_TIMEOUT_FACTOR = 6
KEEPALIVE_TIMEOUT_FACTOR = 4
KEEPALIVE_MAX = 360
KEEPALIVE_MIN = 5
STALE_GRACE = 5
WATCHDOG_MAX_SLEEP = 5

// Sizes (bytes)
LINK_ID_SIZE = 16
ECPUBSIZE = 64
KEYSIZE = 32
```

### State Machine

```
PENDING ──proof_valid──> HANDSHAKE ──rtt_complete──> ACTIVE
                                                        │
                                                   traffic_timeout
                                                        │
                                                        ↓
CLOSED <──stale_timeout── STALE <───────────────────┘
```

---

## Appendix B: Error Messages

### Common Errors

**"Link not ready"**:
- **Cause**: Link not in ACTIVE state
- **Solution**: Wait for link_established_callback

**"Request timed out"**:
- **Cause**: No response within timeout period
- **Solution**: Increase timeout or check network

**"Decryption failed"**:
- **Cause**: Invalid ciphertext or key mismatch
- **Solution**: Verify link establishment, check for tampering

**"Resource rejected"**:
- **Cause**: Resource strategy is NONE or size exceeds limit
- **Solution**: Set appropriate resource strategy

**"Link closed"**:
- **Cause**: Timeout, explicit teardown, or excessive decryption failures
- **Solution**: Re-establish link if needed

### Debugging

```typescript
// Enable debug logging
import { setLogLevel, LogLevel } from './RNS';
setLogLevel(LogLevel.DEBUG);

// Monitor link state
link.setLinkEstablishedCallback((link) => {
  console.log('Link established:', {
    id: link.hexHash,
    rtt: link.rtt,
    status: LinkState[link.status]
  });
});

link.setLinkClosedCallback((link) => {
  console.log('Link closed:', {
    id: link.hexHash,
    status: LinkState[link.status]
  });
});

// Track packets
link.setPacketCallback((data, packet) => {
  console.log('Received packet:', {
    size: data.length,
    source: packet.source
  });
});
```

---

**End of Link API Reference**
