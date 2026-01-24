# Packet System API Reference

## Table of Contents

1. [Quick Start](#quick-start)
2. [Overview](#overview)
3. [Core Classes](#core-classes)
4. [Enumerations](#enumerations)
5. [Packet Class API](#packet-class-api)
6. [PacketReceipt Class API](#packetreceipt-class-api)
7. [ProofDestination Class API](#proofdestination-class-api)
8. [Static Methods and Constants](#static-methods-and-constants)
9. [Usage Examples](#usage-examples)
10. [Security Considerations](#security-considerations)
11. [Performance Optimization](#performance-optimization)
12. [Error Handling](#error-handling)
13. [Integration Guide](#integration-guide)
14. [Best Practices](#best-practices)
15. [Troubleshooting](#troubleshooting)
16. [Migration Notes](#migration-notes)

---

## Quick Start

### Basic Packet Sending

```typescript
import { Packet, PacketType, PacketContext } from './Packet';
import { Destination, DestinationType } from './Destination';

// Create a destination
const destination = new Destination(
  identity,
  DestinationType.SINGLE,
  "app",
  "instance"
);

// Create and send a packet
const data = Buffer.from("Hello, Reticulum!");
const packet = new Packet(
  destination,
  data,
  PacketType.DATA,
  PacketContext.NONE
);

// Send the packet
packet.send();

// Check receipt
if (packet.receipt) {
  packet.receipt.setDeliveryCallback((receipt) => {
    console.log('Packet delivered!');
  });
}
```

### Receiving and Unpacking Packets

```typescript
// Receive raw packet from interface
const rawPacket = Buffer.from(/* ... */);

// Create packet from raw data
const packet = new Packet(undefined, rawPacket);

// Unpack the packet
if (packet.unpack()) {
  console.log('Packet unpacked successfully');
  console.log('Data:', packet.data);
  console.log('Type:', packet.packetType);
}
```

### Link-Based Packet Communication

```typescript
import { Link } from './Link';

// Send packet over established link
const link = /* ... established link ... */;
const packet = new Packet(
  link,
  Buffer.from("Secure message"),
  PacketType.DATA,
  PacketContext.CHANNEL
);

packet.send();
```

### Creating Announce Packets

```typescript
// Create announcement packet
const announceData = destination.getAnnounceData();
const announcePacket = Packet.createAnnouncePacket(
  destination,
  announceData,
  false  // Not a response
);

announcePacket.send();
```

---

## Overview

The Packet system is the fundamental unit of data transmission in Reticulum networks. Every piece of information transmitted over Reticulum is encapsulated in a Packet instance. The system provides:

### Core Features

- **Automatic Encryption**: Packets are encrypted based on destination type (SINGLE, GROUP, LINK)
- **Flexible Addressing**: Support for various destination types and routing scenarios
- **Delivery Confirmation**: Optional proof system with cryptographic validation
- **Header Formats**: Two header types for different routing requirements
- **Context System**: Rich packet classification for different use cases
- **Physical Statistics**: RSSI, SNR, and link quality tracking
- **MTU Awareness**: Automatic size checking and validation
- **Receipt System**: Comprehensive delivery tracking with callbacks

### Architecture

The Packet system consists of three main classes:

1. **Packet**: Core packet class for creating, packing, sending, and receiving packets
2. **PacketReceipt**: Tracks packet delivery and validates proofs
3. **ProofDestination**: Special destination type for routing proof packets

### Packet Flow

```
Creation → Packing → Sending → Transport → Interface → Network
                                              ↓
Network → Interface → Transport → Unpacking → Destination
                                              ↓
                                         Proof Generation
                                              ↓
Sender ← Transport ← Interface ← Network ← Proof Packet
  ↓
Receipt Validation → Callbacks
```

---

## Core Classes

### Packet Class

The main class representing a network packet.

**File**: `src/Packet.ts`

**Purpose**: Encapsulates data for transmission with encryption, addressing, and delivery tracking.

**Key Responsibilities**:
- Packet creation and configuration
- Header assembly and flag encoding
- Data encryption based on destination type
- Packet serialization (packing) and deserialization (unpacking)
- Network transmission via Transport layer
- Hash computation for identification
- Physical statistics tracking

### PacketReceipt Class

Tracks packet delivery status and validates proofs.

**File**: `src/Packet.ts`

**Purpose**: Provides delivery confirmation and timeout monitoring for sent packets.

**Key Responsibilities**:
- Delivery status tracking (SENT, DELIVERED, FAILED, CULLED)
- Proof packet validation
- Timeout calculation and monitoring
- Delivery and timeout callback management
- RTT (Round-Trip Time) measurement

### ProofDestination Class

Special destination type for routing proof packets back to sender.

**File**: `src/Packet.ts`

**Purpose**: Creates a virtual destination for proof packet routing.

**Key Responsibilities**:
- Hash derivation from original packet hash
- Destination type management (always SINGLE)
- Proof packet addressing

---

## Enumerations

### PacketType

Defines the fundamental packet types in Reticulum.

```typescript
enum PacketType {
  DATA = 0x00,        // Generic data packets
  ANNOUNCE = 0x01,    // Destination announcements
  LINKREQUEST = 0x02, // Link establishment requests
  PROOF = 0x03        // Delivery confirmations
}
```

**Usage**:
- **DATA**: Standard application data transmission
- **ANNOUNCE**: Network topology discovery and destination advertisement
- **LINKREQUEST**: Initiating encrypted link establishment
- **PROOF**: Confirming packet delivery with cryptographic signature

### PacketHeader

Defines packet header formats for different routing scenarios.

```typescript
enum PacketHeader {
  HEADER_1 = 0x00,  // Normal header (13 bytes)
  HEADER_2 = 0x01   // Transport header (23 bytes)
}
```

**Header Structures**:

**HEADER_1** (13 bytes):
```
[flags: 1 byte]
[hops: 1 byte]
[destination_hash: 10 bytes]
[context: 1 byte]
[data: variable]
```

**HEADER_2** (23 bytes):
```
[flags: 1 byte]
[hops: 1 byte]
[transport_id: 10 bytes]
[destination_hash: 10 bytes]
[context: 1 byte]
[data: variable]
```

### ContextFlag

Indicates whether context field is used.

```typescript
enum ContextFlag {
  UNSET = 0x00,  // Context field unused
  SET = 0x01     // Context field contains valid context
}
```

### PacketContext

Rich packet classification system for different use cases.

```typescript
enum PacketContext {
  NONE = 0x00,              // Generic data packet
  RESOURCE = 0x01,          // Resource transfer
  RESOURCE_ADV = 0x02,      // Resource advertisement
  RESOURCE_REQ = 0x03,      // Resource part request
  RESOURCE_HMU = 0x04,      // Resource hashmap update
  RESOURCE_PRF = 0x05,      // Resource proof
  RESOURCE_ICL = 0x06,      // Resource initiator cancel
  RESOURCE_RCL = 0x07,      // Resource receiver cancel
  CACHE_REQUEST = 0x08,     // Cache request
  REQUEST = 0x09,           // Generic request
  RESPONSE = 0x0a,          // Response to request
  PATH_RESPONSE = 0x0b,     // Path request response
  COMMAND = 0x0c,           // Command packet
  COMMAND_STATUS = 0x0d,    // Command status
  CHANNEL = 0x0e,           // Link channel data
  KEEPALIVE = 0xfa,         // Link keepalive
  LINKIDENTIFY = 0xfb,      // Link peer identification
  LINKCLOSE = 0xfc,         // Link close notification
  LINKPROOF = 0xfd,         // Link packet proof
  LRRTT = 0xfe,             // Link RTT measurement
  LRPROOF = 0xff            // Link request proof
}
```

**Common Contexts**:
- **NONE**: Default for generic data
- **REQUEST/RESPONSE**: Request-response patterns
- **CHANNEL**: Typed messages over Link channels
- **RESOURCE_***: Resource transfer protocol
- **KEEPALIVE**: Link connection maintenance
- **LINKPROOF/LRPROOF**: Link delivery confirmations

### PacketReceiptStatus

Tracks packet delivery lifecycle.

```typescript
enum PacketReceiptStatus {
  FAILED = 0x00,     // Delivery failed (timeout)
  SENT = 0x01,       // Packet sent, awaiting proof
  DELIVERED = 0x02,  // Proof validated successfully
  CULLED = 0xff      // Intentionally removed (special case)
}
```

---

## Packet Class API

### Constructor

```typescript
constructor(
  destination: Destination | Link | ProofDestination | undefined,
  data: Buffer,
  packet_type: PacketType = PacketType.DATA,
  context: PacketContext = PacketContext.NONE,
  transport_type: TransportType = TransportType.BROADCAST,
  header_type: PacketHeader = PacketHeader.HEADER_1,
  transport_id?: Buffer,
  attached_interface?: Interface,
  create_receipt: boolean = true,
  context_flag: ContextFlag = ContextFlag.UNSET
)
```

**Parameters**:
- `destination`: Target destination (Destination, Link, ProofDestination, or undefined for unpacking)
- `data`: Payload data (plaintext) or raw packet buffer (for unpacking)
- `packet_type`: Packet type (DATA, ANNOUNCE, LINKREQUEST, PROOF)
- `context`: Packet context (NONE, REQUEST, CHANNEL, etc.)
- `transport_type`: Transport type (BROADCAST, DIRECT, etc.)
- `header_type`: Header format (HEADER_1 or HEADER_2)
- `transport_id`: Transport ID (required for HEADER_2)
- `attached_interface`: Interface to attach packet to
- `create_receipt`: Whether to create PacketReceipt for delivery tracking
- `context_flag`: Whether context field is set

**Returns**: New Packet instance

**Example**:
```typescript
// Create standard data packet
const packet = new Packet(
  destination,
  Buffer.from("Hello"),
  PacketType.DATA,
  PacketContext.NONE,
  TransportType.BROADCAST,
  PacketHeader.HEADER_1,
  undefined,
  undefined,
  true,  // Create receipt
  ContextFlag.UNSET
);

// Create packet for unpacking
const rawPacket = new Packet(undefined, rawBuffer);
```

### Static Methods

#### createAnnouncePacket()

```typescript
static createAnnouncePacket(
  destination: Destination,
  data: Buffer,
  isResponse: boolean = false,
  attachedInterface?: Interface,
  contextFlag: ContextFlag = ContextFlag.UNSET
): Packet
```

Creates an announcement packet for destination advertisement.

**Parameters**:
- `destination`: Destination to announce
- `data`: Announce data (typically from `destination.getAnnounceData()`)
- `isResponse`: Whether this is a response to a path request
- `attachedInterface`: Interface to attach to
- `contextFlag`: Context flag value

**Returns**: Configured announce Packet instance

**Example**:
```typescript
const announceData = destination.getAnnounceData();
const announcePacket = Packet.createAnnouncePacket(
  destination,
  announceData,
  false
);
announcePacket.send();
```

### Instance Methods

#### pack()

```typescript
pack(): boolean
```

Assembles packet header and encrypts data for transmission.

**Process**:
1. Get destination hash
2. Create flags byte (header type, context flag, transport type, destination type, packet type)
3. Build header (flags, hops, destination/transport hash, context)
4. Encrypt data if needed (based on packet type and destination type)
5. Concatenate header + ciphertext
6. Validate size against MTU
7. Update packet hash

**Returns**: `true` on success

**Throws**: Error if packing fails (no destination, size > MTU, encryption failure)

**Example**:
```typescript
const packet = new Packet(destination, data);
packet.pack();  // Packet ready for transmission
console.log('Packed size:', packet.raw?.length);
```

#### unpack()

```typescript
unpack(): boolean
```

Parses received raw packet buffer.

**Process**:
1. Validate minimum length (>= 2 bytes)
2. Extract flags and hops bytes
3. Parse flags byte into components
4. Extract destination hash, context, and data based on header type
5. Update packet hash

**Returns**: `true` on success, `false` if malformed

**Example**:
```typescript
const packet = new Packet(undefined, rawBuffer);
if (packet.unpack()) {
  console.log('Packet type:', packet.packetType);
  console.log('Context:', packet.context);
  console.log('Data:', packet.data);
} else {
  console.error('Failed to unpack packet');
}
```

#### send()

```typescript
send(): boolean | PacketReceipt
```

Transmits packet over the network.

**Process**:
1. Check if already sent (throws error if true)
2. If destination is Link, check link status
3. Pack packet if not already packed
4. Call `Transport.outbound()` to transmit
5. Set `sent` flag and timestamp
6. Return PacketReceipt if successful

**Returns**: PacketReceipt if successful, `false` if failed

**Throws**: Error if packet already sent

**Example**:
```typescript
const receipt = packet.send();
if (receipt) {
  console.log('Packet sent, receipt created');
  receipt.setDeliveryCallback((r) => {
    console.log('Delivered! RTT:', r.getRtt());
  });
} else {
  console.error('Failed to send packet');
}
```

#### resend()

```typescript
resend(): boolean | PacketReceipt
```

Re-transmits packet with new ciphertext.

**Important**: Re-packs packet before sending, generating new encryption keys for SINGLE destinations and fresh Fernet timestamps. This prevents replay detection.

**Returns**: PacketReceipt if successful, `false` if failed

**Throws**: Error if packet was never sent

**Example**:
```typescript
// Retry sending on timeout
packet.receipt?.setTimeoutCallback(() => {
  console.log('Timeout, retrying...');
  packet.resend();
});
```

#### prove()

```typescript
prove(): void
```

Generates and sends a delivery proof for this packet.

**Requirements**:
- Packet must be from unpacking (received packet)
- Must have destination with identity OR link

**Process**:
1. Create ProofDestination from packet hash
2. Generate proof data (packet_hash + signature)
3. Create PROOF packet
4. Send proof packet back to sender

**Example**:
```typescript
// In destination packet callback
destination.setPacketCallback((message, packet) => {
  console.log('Received message');
  packet.prove();  // Send proof back to sender
  return true;
});
```

#### updateHash()

```typescript
updateHash(): void
```

Computes packet hash for identification.

**Process**:
1. Extract hashable part (first byte with masked flags + data)
2. Calculate SHA-256 hash
3. Store full hash (32 bytes) and truncated hash (10 bytes)

**Hash Masking**: Header type and context flag are masked out, allowing same packet to be routed differently without changing identity.

**Example**:
```typescript
packet.pack();
packet.updateHash();
console.log('Packet hash:', packet.packetHash?.toString('hex'));
console.log('Truncated hash:', packet.getTruncatedHash()?.toString('hex'));
```

#### getHash()

```typescript
getHash(): Buffer | undefined
```

Gets the full 32-byte packet hash.

**Returns**: SHA-256 hash (32 bytes) or undefined if not computed

**Example**:
```typescript
const hash = packet.getHash();
if (hash) {
  console.log('Packet ID:', hash.toString('hex'));
}
```

#### getTruncatedHash()

```typescript
getTruncatedHash(): Buffer | undefined
```

Gets the truncated 10-byte packet hash.

**Returns**: First 10 bytes of hash or undefined

**Used for**: Transport routing, destination addressing (saves bandwidth)

**Example**:
```typescript
const shortHash = packet.getTruncatedHash();
console.log('Short ID:', shortHash?.toString('hex'));
```

#### getRssi()

```typescript
async getRssi(): Promise<number | undefined>
```

Gets Received Signal Strength Indicator for this packet.

**Returns**: RSSI in dBm (typically -120 to 0) or undefined

**Example**:
```typescript
const rssi = await packet.getRssi();
if (rssi) {
  console.log(`Signal strength: ${rssi} dBm`);
}
```

#### getSnr()

```typescript
async getSnr(): Promise<number | undefined>
```

Gets Signal-to-Noise Ratio for this packet.

**Returns**: SNR in dB or undefined

**Example**:
```typescript
const snr = await packet.getSnr();
if (snr) {
  console.log(`SNR: ${snr} dB`);
}
```

#### getQ()

```typescript
async getQ(): Promise<number | undefined>
```

Gets link quality percentage for this packet.

**Returns**: Quality (0-100) or undefined

**Example**:
```typescript
const quality = await packet.getQ();
if (quality) {
  console.log(`Link quality: ${quality}%`);
}
```

### Properties

#### Core Properties

```typescript
// Identification
packetHash?: Buffer;           // SHA-256 hash (32 bytes)
destinationHash: Buffer;       // Destination hash (10 bytes)

// Header
header: Buffer;                // Complete header
headerType: PacketHeader;      // HEADER_1 or HEADER_2
flags: number;                 // Packed flags byte
hops: number;                  // Hop count

// Addressing
destination?: Destination;     // Target destination
proofDestination?: ProofDestination; // Proof routing
transportId?: Buffer;          // Transport ID (HEADER_2)
link?: Link;                   // Link destination

// Type and Context
packetType: PacketType;        // DATA, ANNOUNCE, LINKREQUEST, PROOF
context: number;               // PacketContext value
contextFlag: ContextFlag;      // UNSET or SET
transportType: number;         // BROADCAST, DIRECT, etc.
destinationType: number;       // SINGLE, GROUP, PLAIN, LINK

// Data
data: Buffer;                  // Payload (plaintext or ciphertext)
plaintext: Buffer;             // Decrypted data
ciphertext: Buffer;            // Encrypted data
raw?: Buffer;                  // Complete packet buffer

// State
packed: boolean;               // Whether packed
sent: boolean;                 // Whether transmitted
fromPacked: boolean;           // Whether unpacked from raw
sent_at?: number;              // Timestamp when sent

// Receipt
createReceipt: boolean;        // Whether to create receipt
receipt?: PacketReceipt;       // Delivery tracking

// Physical Layer
rssi?: number;                 // Signal strength (dBm)
snr?: number;                  // Signal-to-noise ratio (dB)
q?: number;                    // Link quality (0-100)
attachedInterface?: Interface; // Attached interface
receivingInterface?: Interface; // Receiving interface

// Encryption
ratchetId?: Buffer;            // Ratchet ID if ratcheting

// Other
MTU: number;                   // Maximum transmission unit
mapHash?: Buffer;              // Map hash
```

---

## PacketReceipt Class API

### Constructor

```typescript
constructor(packet: Packet)
```

Creates a new PacketReceipt for tracking packet delivery.

**Parameters**:
- `packet`: The packet to track

**Automatically sets**:
- `hash`: Full packet hash (32 bytes)
- `truncatedHash`: Truncated hash (10 bytes)
- `sentAt`: Current timestamp
- `timeout`: Calculated based on destination type and hops
- `status`: SENT
- `proved`: false

**Example**:
```typescript
const receipt = new PacketReceipt(packet);
receipt.setDeliveryCallback((r) => {
  console.log('Delivered!');
});
```

### Instance Methods

#### getStatus()

```typescript
getStatus(): PacketReceiptStatus
```

Gets current receipt status.

**Returns**: SENT, DELIVERED, FAILED, or CULLED

**Example**:
```typescript
const status = receipt.getStatus();
if (status === PacketReceiptStatus.DELIVERED) {
  console.log('Packet delivered successfully');
}
```

#### isTimedOut()

```typescript
isTimedOut(): boolean
```

Checks if receipt has timed out.

**Returns**: `true` if timeout expired and no proof received

**Example**:
```typescript
if (receipt.isTimedOut()) {
  console.log('Packet delivery failed');
  packet.resend();
}
```

#### checkTimeout()

```typescript
checkTimeout(): void
```

Checks timeout and updates status if expired.

**Called by**: Transport watchdog periodically

**Process**:
1. If status is SENT and elapsed > timeout:
   - If timeout == -1: Set status to CULLED
   - Else: Set status to FAILED
2. Invoke timeout callback if set

**Example**:
```typescript
// Manual timeout checking (normally automatic)
setInterval(() => {
  receipt.checkTimeout();
}, 1000);
```

#### setTimeout()

```typescript
setTimeout(timeout: number): void
```

Sets custom timeout value.

**Parameters**:
- `timeout`: Timeout in seconds (-1 for CULLED, 0 for immediate)

**Example**:
```typescript
// Set 30 second timeout
receipt.setTimeout(30);

// Mark as culled (special case)
receipt.setTimeout(-1);
```

#### setDeliveryCallback()

```typescript
setDeliveryCallback(callback: (receipt: PacketReceipt) => void): void
```

Registers callback for delivery confirmation.

**Parameters**:
- `callback`: Function called when proof validated

**Callback receives**: PacketReceipt instance

**Example**:
```typescript
receipt.setDeliveryCallback((r) => {
  console.log(`Delivered in ${r.getRtt()}s`);
  console.log('Proof packet:', r.proofPacket);
});
```

#### setTimeoutCallback()

```typescript
setTimeoutCallback(callback: (receipt: PacketReceipt) => void): void
```

Registers callback for timeout event.

**Parameters**:
- `callback`: Function called when timeout expires

**Callback receives**: PacketReceipt instance

**Example**:
```typescript
receipt.setTimeoutCallback((r) => {
  console.error('Packet failed after', r.timeout, 'seconds');
  // Retry logic here
});
```

#### getRtt()

```typescript
getRtt(): number
```

Calculates round-trip time from send to delivery.

**Returns**: RTT in seconds (0 if not delivered)

**Example**:
```typescript
receipt.setDeliveryCallback((r) => {
  const rtt = r.getRtt();
  console.log(`RTT: ${(rtt * 1000).toFixed(2)}ms`);
});
```

#### validateProofPacket()

```typescript
validateProofPacket(proofPacket: Packet): boolean
```

Validates a received proof packet against this receipt.

**Parameters**:
- `proofPacket`: The PROOF packet to validate

**Returns**: `true` if valid, `false` otherwise

**Process**:
1. Extract proof data from packet
2. Determine proof type (explicit/implicit) by length
3. Validate hash match (explicit only)
4. Verify signature with peer's public key
5. Update status to DELIVERED if valid
6. Invoke delivery callback

**Example**:
```typescript
// In Transport layer when PROOF packet received
if (receipt.validateProofPacket(proofPacket)) {
  console.log('Proof validated successfully');
}
```

#### validateProof()

```typescript
validateProof(proof: Buffer): boolean
```

Validates proof data against this receipt.

**Parameters**:
- `proof`: Raw proof data (96 or 64 bytes)

**Returns**: `true` if valid, `false` otherwise

**Proof Formats**:
- **Explicit (96 bytes)**: `[packet_hash: 32 bytes][signature: 64 bytes]`
- **Implicit (64 bytes)**: `[signature: 64 bytes]`

**Example**:
```typescript
const proofData = proofPacket.data;
if (receipt.validateProof(proofData)) {
  console.log('Proof is valid');
}
```

### Properties

```typescript
// Identification
hash: Buffer;                  // Full packet hash (32 bytes)
truncatedHash: Buffer;         // Truncated hash (10 bytes)

// Status
sent: boolean;                 // Whether packet was sent
proved: boolean;               // Whether proof received
status: PacketReceiptStatus;   // SENT, DELIVERED, FAILED, CULLED

// Timing
sentAt: number;                // Timestamp when sent (seconds)
concludedAt?: number;          // Timestamp when concluded (seconds)
timeout: number;               // Delivery timeout (seconds)

// Destination
destination: Destination;      // Target destination

// Proof
proofPacket?: Packet;          // The proof packet (if received)

// Callbacks
callbacks: {
  delivery?: (receipt: PacketReceipt) => void;
  timeout?: (receipt: PacketReceipt) => void;
};
```

### Constants

```typescript
static readonly EXPL_LENGTH = 96;  // Explicit proof length
static readonly IMPL_LENGTH = 64;  // Implicit proof length
```

---

## ProofDestination Class API

### Constructor

```typescript
constructor(packet: Packet)
```

Creates a ProofDestination from a packet's hash.

**Parameters**:
- `packet`: The packet to create proof destination for

**Process**:
1. Get packet hash
2. Derive destination hash (truncated packet hash)
3. Set type to SINGLE

**Example**:
```typescript
const proofDest = new ProofDestination(packet);
console.log('Proof hash:', proofDest.hash.toString('hex'));
```

### Properties

```typescript
hash: Buffer;              // Derived from packet hash (10 bytes)
type: DestinationType;     // Always SINGLE
```

---

## Static Methods and Constants

### Static Constants

```typescript
// Size Constants
static readonly HEADER_MAXSIZE = 146;  // Maximum header size
static readonly MDU = 500;             // Maximum data unit
static readonly ENCRYPTED_MDU = 464;   // Maximum encrypted payload
static readonly PLAIN_MDU = 500;       // Maximum plaintext payload

// Hash and Signature Constants
static readonly TRUNCATED_HASH_BYTES = 10;  // Truncated hash size
static readonly HASH_BYTES = 32;            // Full hash size
static readonly SIG_BYTES = 64;             // Signature size

// Encryption Constants
static readonly KEYSIZE = 32;               // Encryption key size
static readonly TOKEN_OVERHEAD = 58;        // Fernet token overhead
static readonly AES128_BLOCKSIZE = 16;      // AES block size

// Timeout Constants
static readonly TIMEOUT_PER_HOP = 6;        // Default per-hop timeout (seconds)
static readonly TRAFFIC_TIMEOUT_MIN_MS = 5; // Minimum traffic timeout (ms)

// Sequence Constants
static readonly SEQ_MAX = 0xFFFF;           // Maximum sequence number
static readonly SEQ_MODULUS = 0x10000;      // Sequence modulus

// Proof Lengths
static readonly EXPL_LENGTH = 96;           // Explicit proof (hash + sig)
static readonly IMPL_LENGTH = 64;           // Implicit proof (sig only)
```

### Static Methods

#### createAnnouncePacket()

See [Packet Class API](#createannouncepacket) section.

---

## Usage Examples

### Example 1: Basic Data Packet

```typescript
import { Packet, PacketType, PacketContext } from './Packet';
import { Destination, DestinationType } from './Destination';
import { Identity } from './Identity';

// Create destination
const identity = Identity.fromFile('./identity');
const destination = new Destination(
  identity,
  DestinationType.SINGLE,
  "app",
  "data"
);

// Create and send packet
const data = Buffer.from(JSON.stringify({
  message: "Hello, world!",
  timestamp: Date.now()
}));

const packet = new Packet(
  destination,
  data,
  PacketType.DATA,
  PacketContext.NONE
);

// Send with callbacks
const receipt = packet.send();
if (receipt) {
  receipt.setDeliveryCallback((r) => {
    console.log(`✓ Delivered in ${(r.getRtt() * 1000).toFixed(2)}ms`);
  });
  
  receipt.setTimeoutCallback((r) => {
    console.error('✗ Delivery failed, retrying...');
    packet.resend();
  });
}
```

### Example 2: Link-Based Communication

```typescript
import { Packet, PacketType, PacketContext } from './Packet';
import { Link } from './Link';

// Assume link is established
const link: Link = /* ... */;

// Send packet over link
const sendOverLink = (data: string) => {
  const packet = new Packet(
    link,
    Buffer.from(data),
    PacketType.DATA,
    PacketContext.CHANNEL  // Use CHANNEL context for Link
  );
  
  const receipt = packet.send();
  if (!receipt) {
    console.error('Failed to send packet over link');
    return;
  }
  
  receipt.setDeliveryCallback((r) => {
    console.log('Link packet delivered');
  });
};

// Send multiple messages
sendOverLink("Message 1");
sendOverLink("Message 2");
sendOverLink("Message 3");
```

### Example 3: Request-Response Pattern

```typescript
import { Packet, PacketType, PacketContext } from './Packet';

// Send request
const sendRequest = (destination: Destination, query: any) => {
  const requestData = Buffer.from(JSON.stringify({
    type: 'query',
    query: query,
    requestId: Math.random().toString(36)
  }));
  
  const packet = new Packet(
    destination,
    requestData,
    PacketType.DATA,
    PacketContext.REQUEST  // Mark as request
  );
  
  packet.send();
};

// Handle request and send response
destination.setPacketCallback((message, packet) => {
  const request = JSON.parse(packet.data.toString());
  
  // Process request
  const result = processQuery(request.query);
  
  // Send response
  const responseData = Buffer.from(JSON.stringify({
    type: 'response',
    requestId: request.requestId,
    result: result
  }));
  
  const responsePacket = new Packet(
    packet.destination!,
    responseData,
    PacketType.DATA,
    PacketContext.RESPONSE  // Mark as response
  );
  
  responsePacket.send();
  
  // Send proof for request
  packet.prove();
  
  return true;
});
```

### Example 4: Announce and Discovery

```typescript
import { Packet } from './Packet';
import { Destination, DestinationType } from './Destination';

// Create destination to announce
const identity = Identity.generate();
const destination = new Destination(
  identity,
  DestinationType.SINGLE,
  "myapp",
  "service"
);

// Register destination with Transport
destination.announce();

// Or manually create announce packet
const announceData = destination.getAnnounceData();
const announcePacket = Packet.createAnnouncePacket(
  destination,
  announceData,
  false  // Not a response
);

announcePacket.send();
console.log('Destination announced to network');

// Periodic announcements
setInterval(() => {
  destination.announce();
  console.log('Re-announced destination');
}, 300000);  // Every 5 minutes
```

### Example 5: Receiving and Unpacking Packets

```typescript
import { Packet, PacketType } from './Packet';

// Receive raw packet from interface
const handleRawPacket = (rawBuffer: Buffer) => {
  // Create packet from raw data
  const packet = new Packet(undefined, rawBuffer);
  
  // Unpack packet
  if (!packet.unpack()) {
    console.error('Failed to unpack packet');
    return;
  }
  
  console.log('Packet unpacked:');
  console.log('  Type:', PacketType[packet.packetType]);
  console.log('  Context:', packet.context);
  console.log('  Hops:', packet.hops);
  console.log('  Data length:', packet.data.length);
  
  // Handle different packet types
  switch (packet.packetType) {
    case PacketType.DATA:
      handleDataPacket(packet);
      break;
    case PacketType.ANNOUNCE:
      handleAnnounce(packet);
      break;
    case PacketType.PROOF:
      handleProof(packet);
      break;
  }
};

const handleDataPacket = (packet: Packet) => {
  try {
    const message = JSON.parse(packet.data.toString());
    console.log('Received message:', message);
    
    // Send proof if requested
    if (packet.destination?.acceptsProofs) {
      packet.prove();
    }
  } catch (e) {
    console.error('Invalid message format');
  }
};
```

### Example 6: Batch Sending with Flow Control

```typescript
import { Packet, PacketContext } from './Packet';

class PacketBatcher {
  private queue: Buffer[] = [];
  private inFlight = 0;
  private maxInFlight = 10;
  
  constructor(private destination: Destination) {}
  
  async send(data: Buffer): Promise<void> {
    // Wait if too many packets in flight
    while (this.inFlight >= this.maxInFlight) {
      await this.delay(10);
    }
    
    this.inFlight++;
    
    const packet = new Packet(
      this.destination,
      data,
      PacketType.DATA,
      PacketContext.NONE
    );
    
    const receipt = packet.send();
    if (!receipt) {
      this.inFlight--;
      throw new Error('Failed to send packet');
    }
    
    receipt.setDeliveryCallback(() => {
      this.inFlight--;
    });
    
    receipt.setTimeoutCallback(() => {
      this.inFlight--;
      console.error('Packet timeout, may need retry');
    });
  }
  
  private delay(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}

// Usage
const batcher = new PacketBatcher(destination);

for (let i = 0; i < 100; i++) {
  const data = Buffer.from(`Message ${i}`);
  await batcher.send(data);
}
```

### Example 7: Monitoring Physical Statistics

```typescript
import { Packet } from './Packet';

// Track received packet quality
const monitorPacketQuality = async (packet: Packet) => {
  const rssi = await packet.getRssi();
  const snr = await packet.getSnr();
  const q = await packet.getQ();
  
  if (rssi && snr && q) {
    console.log('Packet Quality Metrics:');
    console.log(`  RSSI: ${rssi} dBm`);
    console.log(`  SNR: ${snr} dB`);
    console.log(`  Quality: ${q}%`);
    
    // Adjust behavior based on quality
    if (q < 50) {
      console.warn('Poor link quality, reducing packet rate');
    } else if (q > 80) {
      console.log('Excellent link quality');
    }
  }
};

// In packet handler
destination.setPacketCallback(async (message, packet) => {
  await monitorPacketQuality(packet);
  return true;
});
```

### Example 8: Custom Timeout Handling

```typescript
import { Packet, PacketContext } from './Packet';

class RetryablePacket {
  private maxRetries = 3;
  private retryCount = 0;
  
  constructor(
    private destination: Destination,
    private data: Buffer
  ) {}
  
  async send(): Promise<boolean> {
    return new Promise((resolve) => {
      this.attemptSend(resolve);
    });
  }
  
  private attemptSend(resolve: (success: boolean) => void): void {
    const packet = new Packet(
      this.destination,
      this.data,
      PacketType.DATA,
      PacketContext.NONE
    );
    
    const receipt = packet.send();
    if (!receipt) {
      resolve(false);
      return;
    }
    
    // Custom timeout based on retry count
    const timeout = 5 * Math.pow(2, this.retryCount);  // Exponential backoff
    receipt.setTimeout(timeout);
    
    receipt.setDeliveryCallback(() => {
      console.log(`✓ Delivered after ${this.retryCount} retries`);
      resolve(true);
    });
    
    receipt.setTimeoutCallback(() => {
      this.retryCount++;
      
      if (this.retryCount < this.maxRetries) {
        console.log(`Retry ${this.retryCount}/${this.maxRetries}`);
        this.attemptSend(resolve);
      } else {
        console.error('✗ Failed after maximum retries');
        resolve(false);
      }
    });
  }
}

// Usage
const retryable = new RetryablePacket(destination, Buffer.from("Important message"));
const success = await retryable.send();
```

---

## Security Considerations

### Encryption

#### Automatic Encryption

Packets are automatically encrypted based on destination type:

1. **SINGLE Destinations**: Ephemeral ECDH encryption
   - New X25519 key pair per packet
   - Perfect forward secrecy
   - Larger overhead (+32 bytes for ephemeral public key)

2. **GROUP Destinations**: Pre-shared key encryption
   - AES-256 with shared key
   - All group members can decrypt
   - No forward secrecy

3. **LINK Destinations**: Link-derived keys
   - Keys established during link handshake
   - Optional ratcheting for forward secrecy
   - Most efficient encryption

4. **PLAIN Destinations**: No encryption
   - Use only for public data
   - Significantly faster
   - No confidentiality

#### Encryption Strength

- **Algorithm**: Fernet (AES-128-CBC + HMAC-SHA256)
- **Key Derivation**: HKDF-SHA256
- **Key Size**: 256-bit for key exchange, 128-bit for AES
- **MAC**: HMAC-SHA256 (256-bit)

### Proof System Security

#### Proof Generation

Proofs use Ed25519 signatures for non-repudiation:

1. **Explicit Proofs** (96 bytes):
   - Contains packet hash + signature
   - Self-contained validation
   - Sender can verify without stored hash

2. **Implicit Proofs** (64 bytes):
   - Contains only signature
   - Requires sender to remember packet hash
   - Smaller but requires state

#### Signature Verification

```typescript
// Proof validation process
const validateProof = (receipt: PacketReceipt, proof: Buffer): boolean => {
  // Extract components
  const packetHash = proof.slice(0, 32);      // Explicit only
  const signature = proof.slice(-64);          // Last 64 bytes
  
  // Verify hash matches
  if (!packetHash.equals(receipt.hash)) {
    return false;
  }
  
  // Verify signature with peer's public key
  return identity.validate(signature, receipt.hash);
};
```

### Security Best Practices

1. **Destination Type Selection**:
   - Use SINGLE for unicast with forward secrecy
   - Use GROUP only when multicast is required
   - Avoid PLAIN for sensitive data

2. **Proof Validation**:
   - Always validate proofs before trusting delivery
   - Check signature against known peer identity
   - Reject proofs with mismatched hashes

3. **Timeout Configuration**:
   - Set reasonable timeouts to prevent resource exhaustion
   - Use exponential backoff for retries
   - Limit maximum retry attempts

4. **Key Management**:
   - Rotate group keys periodically
   - Use links for repeated communication with same peer
   - Enable ratcheting for maximum forward secrecy

5. **Packet Size Validation**:
   - Always check packet size against MDU
   - Reject oversized packets
   - Validate unpacked packet structure

### Threat Mitigation

| Threat | Mitigation |
|--------|------------|
| **Eavesdropping** | Automatic encryption for SINGLE/GROUP/LINK |
| **Replay Attacks** | Fernet timestamp validation, re-packing on resend |
| **Man-in-the-Middle** | Public key authentication, signature validation |
| **Proof Forgery** | Ed25519 signature verification |
| **Resource Exhaustion** | Timeout limits, maximum retry counts |
| **Packet Injection** | Cryptographic hashing, signature validation |

---

## Performance Optimization

### Packet Size Optimization

#### Calculate Effective Payload Size

```typescript
const getEffectivePayload = (destination: Destination): number => {
  switch (destination.type) {
    case DestinationType.SINGLE:
      // Ephemeral key (32) + Fernet overhead (58)
      return Packet.ENCRYPTED_MDU - 90;
    
    case DestinationType.GROUP:
    case DestinationType.LINK:
      // Fernet overhead only (58)
      return Packet.ENCRYPTED_MDU - 58;
    
    case DestinationType.PLAIN:
      // No encryption overhead
      return Packet.PLAIN_MDU;
  }
};

// Use optimal payload size
const maxPayload = getEffectivePayload(destination);
console.log(`Maximum payload: ${maxPayload} bytes`);
```

#### Batch Small Messages

```typescript
// Instead of many small packets
for (const msg of messages) {
  const packet = new Packet(destination, Buffer.from(msg));
  packet.send();  // Inefficient
}

// Batch into larger packets
const batch = messages.join('\n');
const packet = new Packet(destination, Buffer.from(batch));
packet.send();  // More efficient
```

### Throughput Optimization

#### Pipelining

```typescript
class PacketPipeline {
  private windowSize = 10;
  private inFlight = 0;
  
  async send(destination: Destination, data: Buffer): Promise<void> {
    // Wait for window space
    while (this.inFlight >= this.windowSize) {
      await this.delay(1);
    }
    
    this.inFlight++;
    
    const packet = new Packet(destination, data);
    const receipt = packet.send();
    
    if (receipt) {
      const cleanup = () => this.inFlight--;
      receipt.setDeliveryCallback(cleanup);
      receipt.setTimeoutCallback(cleanup);
    }
  }
  
  private delay(ms: number): Promise<void> {
    return new Promise(r => setTimeout(r, ms));
  }
}
```

#### Adaptive Window Sizing

```typescript
class AdaptiveWindow {
  private window = 2;
  private windowMax = 10;
  private consecutiveSuccess = 0;
  
  onDelivery(rtt: number): void {
    this.consecutiveSuccess++;
    
    // Increase window on consistent success
    if (this.consecutiveSuccess >= 5 && this.window < this.windowMax) {
      this.window++;
      this.consecutiveSuccess = 0;
    }
    
    // Adapt max window based on RTT
    if (rtt < 0.1) {
      this.windowMax = 20;  // Fast link
    } else if (rtt < 0.5) {
      this.windowMax = 10;  // Medium link
    } else {
      this.windowMax = 5;   // Slow link
    }
  }
  
  onTimeout(): void {
    // Reduce window on failure
    this.window = Math.max(2, Math.floor(this.window / 2));
    this.consecutiveSuccess = 0;
  }
}
```

### Memory Optimization

#### Packet Pool

```typescript
class PacketPool {
  private pool: Packet[] = [];
  private maxSize = 100;
  
  acquire(
    destination: Destination,
    data: Buffer
  ): Packet {
    let packet = this.pool.pop();
    
    if (!packet) {
      packet = new Packet(destination, data);
    } else {
      // Reuse packet object
      Object.assign(packet, {
        destination,
        data,
        packed: false,
        sent: false
      });
    }
    
    return packet;
  }
  
  release(packet: Packet): void {
    if (this.pool.length < this.maxSize) {
      // Clear sensitive data
      packet.data = Buffer.alloc(0);
      packet.raw = undefined;
      packet.receipt = undefined;
      
      this.pool.push(packet);
    }
  }
}
```

#### Buffer Management

```typescript
// Reuse buffers for repeated operations
const bufferPool = {
  header: Buffer.allocUnsafe(32),
  data: Buffer.allocUnsafe(500)
};

// Zero buffers before reuse to prevent data leakage
const clearBuffer = (buf: Buffer): void => {
  buf.fill(0);
};
```

### Latency Optimization

#### Reduce Proof Overhead

```typescript
// For unimportant packets, skip receipt
const packet = new Packet(
  destination,
  data,
  PacketType.DATA,
  PacketContext.NONE,
  TransportType.BROADCAST,
  PacketHeader.HEADER_1,
  undefined,
  undefined,
  false  // No receipt = no proof overhead
);
```

#### Parallel Sending

```typescript
// Send multiple packets in parallel
const sendParallel = async (
  destination: Destination,
  dataArray: Buffer[]
): Promise<void> => {
  const sends = dataArray.map(data => {
    const packet = new Packet(destination, data);
    return packet.send();
  });
  
  await Promise.all(sends);
};
```

### CPU Optimization

#### Minimize Hashing

```typescript
// Hash is computed automatically on pack/unpack
// Avoid redundant hash updates
packet.pack();  // Hash computed once
const hash1 = packet.getHash();  // Use cached
const hash2 = packet.getHash();  // Use cached, no recompute
```

#### Encryption Offloading

For high-throughput scenarios, consider:

1. Use LINK destinations (most efficient encryption)
2. Enable hardware acceleration for crypto operations
3. Batch encrypt multiple packets with same key

### Performance Monitoring

```typescript
class PacketMetrics {
  private sentCount = 0;
  private deliveredCount = 0;
  private failedCount = 0;
  private totalRtt = 0;
  
  onSend(): void {
    this.sentCount++;
  }
  
  onDelivery(rtt: number): void {
    this.deliveredCount++;
    this.totalRtt += rtt;
  }
  
  onFailure(): void {
    this.failedCount++;
  }
  
  getStats(): any {
    return {
      sent: this.sentCount,
      delivered: this.deliveredCount,
      failed: this.failedCount,
      successRate: this.deliveredCount / this.sentCount,
      avgRtt: this.totalRtt / this.deliveredCount
    };
  }
}
```

---

## Error Handling

### Common Errors

#### 1. Packet Already Sent

```typescript
try {
  packet.send();
  packet.send();  // Error!
} catch (e) {
  console.error('Packet already sent, use resend()');
}

// Correct approach
if (!packet.sent) {
  packet.send();
} else {
  packet.resend();
}
```

#### 2. Packet Too Large

```typescript
try {
  const largeData = Buffer.alloc(1000);  // Too big
  const packet = new Packet(destination, largeData);
  packet.pack();  // Throws error
} catch (e) {
  console.error('Packet exceeds MTU');
  
  // Split into multiple packets
  const chunks = splitData(largeData, Packet.ENCRYPTED_MDU);
  for (const chunk of chunks) {
    const p = new Packet(destination, chunk);
    p.send();
  }
}
```

#### 3. Link Not Ready

```typescript
try {
  const packet = new Packet(link, data);
  packet.send();
} catch (e) {
  if (link.status !== LinkState.ACTIVE) {
    console.error('Link not active');
    // Wait for link or reestablish
  }
}
```

#### 4. Unpacking Failures

```typescript
const packet = new Packet(undefined, rawBuffer);

if (!packet.unpack()) {
  // Packet malformed or corrupted
  console.error('Failed to unpack packet');
  console.log('Buffer length:', rawBuffer.length);
  console.log('First bytes:', rawBuffer.slice(0, 10).toString('hex'));
  return;
}

// Packet unpacked successfully
console.log('Packet type:', packet.packetType);
```

#### 5. No Destination Hash

```typescript
try {
  const packet = new Packet(invalidDestination, data);
  packet.pack();
} catch (e) {
  console.error('Cannot determine destination hash');
  // Check destination is properly initialized
}
```

### Error Recovery Strategies

#### Automatic Retry with Backoff

```typescript
class RetryStrategy {
  private attempts = 0;
  private maxAttempts = 5;
  private baseDelay = 1000;  // ms
  
  async sendWithRetry(
    destination: Destination,
    data: Buffer
  ): Promise<boolean> {
    while (this.attempts < this.maxAttempts) {
      try {
        const packet = new Packet(destination, data);
        const receipt = packet.send();
        
        if (!receipt) {
          throw new Error('Send failed');
        }
        
        // Wait for delivery or timeout
        const delivered = await this.waitForDelivery(receipt);
        
        if (delivered) {
          return true;
        }
        
        // Exponential backoff
        this.attempts++;
        const delay = this.baseDelay * Math.pow(2, this.attempts);
        await this.delay(delay);
        
      } catch (e) {
        console.error(`Attempt ${this.attempts + 1} failed:`, e);
        this.attempts++;
      }
    }
    
    return false;
  }
  
  private waitForDelivery(receipt: PacketReceipt): Promise<boolean> {
    return new Promise((resolve) => {
      receipt.setDeliveryCallback(() => resolve(true));
      receipt.setTimeoutCallback(() => resolve(false));
    });
  }
  
  private delay(ms: number): Promise<void> {
    return new Promise(r => setTimeout(r, ms));
  }
}
```

#### Circuit Breaker Pattern

```typescript
class CircuitBreaker {
  private failures = 0;
  private threshold = 5;
  private timeout = 30000;  // ms
  private state: 'closed' | 'open' | 'half-open' = 'closed';
  private lastFailure = 0;
  
  async send(destination: Destination, data: Buffer): Promise<boolean> {
    // Check circuit state
    if (this.state === 'open') {
      if (Date.now() - this.lastFailure > this.timeout) {
        this.state = 'half-open';
      } else {
        throw new Error('Circuit breaker is open');
      }
    }
    
    try {
      const packet = new Packet(destination, data);
      const receipt = packet.send();
      
      if (!receipt) {
        throw new Error('Send failed');
      }
      
      // Success - reset circuit
      this.failures = 0;
      this.state = 'closed';
      return true;
      
    } catch (e) {
      this.failures++;
      this.lastFailure = Date.now();
      
      if (this.failures >= this.threshold) {
        this.state = 'open';
        console.error('Circuit breaker opened');
      }
      
      throw e;
    }
  }
}
```

### Validation Helpers

```typescript
const validatePacket = (packet: Packet): string[] => {
  const errors: string[] = [];
  
  // Check packet is packed
  if (!packet.packed && !packet.fromPacked) {
    errors.push('Packet not packed or unpacked');
  }
  
  // Check size
  if (packet.raw && packet.raw.length > packet.MTU) {
    errors.push(`Packet size ${packet.raw.length} exceeds MTU ${packet.MTU}`);
  }
  
  // Check destination
  if (!packet.destination && !packet.link && !packet.proofDestination) {
    errors.push('No valid destination');
  }
  
  // Check data
  if (packet.data.length === 0 && packet.packetType === PacketType.DATA) {
    errors.push('Empty data in DATA packet');
  }
  
  return errors;
};

// Usage
const errors = validatePacket(packet);
if (errors.length > 0) {
  console.error('Packet validation failed:', errors);
}
```

---

## Integration Guide

### Integrating with Destinations

```typescript
import { Packet, PacketType, PacketContext } from './Packet';
import { Destination, DestinationType } from './Destination';

// Set up destination to receive packets
destination.setPacketCallback((message, packet) => {
  console.log('Received packet');
  
  // Access packet properties
  console.log('Type:', packet.packetType);
  console.log('Context:', packet.context);
  console.log('Hops:', packet.hops);
  console.log('Data:', packet.data);
  
  // Send proof if requested
  if (destination.acceptsProofs) {
    packet.prove();
  }
  
  // Return true to mark as handled
  return true;
});

// Send packet to destination
const sendToDestination = (dest: Destination, data: Buffer) => {
  const packet = new Packet(dest, data);
  packet.send();
};
```

### Integrating with Links

```typescript
import { Packet, PacketContext } from './Packet';
import { Link } from './Link';

// Send packet over link
const sendOverLink = (link: Link, data: Buffer) => {
  if (link.status !== LinkState.ACTIVE) {
    console.error('Link not active');
    return;
  }
  
  const packet = new Packet(
    link,
    data,
    PacketType.DATA,
    PacketContext.CHANNEL
  );
  
  packet.send();
};

// Receive packets from link
link.setPacketCallback((message, packet) => {
  console.log('Received over link:', message);
  return true;
});
```

### Integrating with Transport

```typescript
import { Transport } from './Transport';

// Transport automatically handles packet routing
// Register custom packet handler
const handleIncomingPacket = (packet: Packet) => {
  console.log('Transport received packet');
  
  // Process based on packet type
  switch (packet.packetType) {
    case PacketType.DATA:
      // Route to destination
      const dest = Transport.findDestination(packet.destinationHash);
      if (dest) {
        dest.receive(packet);
      }
      break;
      
    case PacketType.ANNOUNCE:
      // Process announcement
      Transport.processAnnounce(packet);
      break;
      
    case PacketType.PROOF:
      // Validate proof
      const receipt = Transport.findReceipt(packet.destinationHash);
      if (receipt) {
        receipt.validateProofPacket(packet);
      }
      break;
  }
};
```

### Integrating with Interfaces

```typescript
import { Interface } from './interfaces/Interface';

// Interface receives raw packets
interface.on('packet', (rawData: Buffer) => {
  const packet = new Packet(undefined, rawData);
  
  if (packet.unpack()) {
    // Extract physical stats if available
    packet.rssi = interface.getPacketRssi(packet);
    packet.snr = interface.getPacketSnr(packet);
    packet.q = interface.getPacketQ(packet);
    
    // Forward to Transport
    Transport.inbound(packet);
  }
});

// Interface sends packets
const sendViaInterface = (iface: Interface, packet: Packet) => {
  if (packet.packed) {
    iface.send(packet.raw!);
  } else {
    packet.pack();
    iface.send(packet.raw!);
  }
};
```

### Integrating with Channels

```typescript
import { Channel, MessageBase } from './Channel';
import { LinkChannelOutlet } from './Channel';

// Create channel over link
const outlet = new LinkChannelOutlet(link);
const channel = new Channel(outlet);

// Register message types
class MyMessage extends MessageBase {
  static MSGTYPE = 0x0001;
  
  data: string = '';
  
  pack(): Buffer {
    return Buffer.from(this.data);
  }
  
  unpack(raw: Buffer): void {
    this.data = raw.toString();
  }
}

channel.registerMessageType(MyMessage);

// Send messages (automatically becomes packets)
const msg = new MyMessage();
msg.data = "Hello";
channel.send(msg);

// Messages are sent as CHANNEL context packets
// Channel handles sequencing, retries, windowing
```

---

## Best Practices

### 1. Destination Type Selection

**Choose the right destination type for your use case:**

```typescript
// For one-to-one communication
const singleDest = new Destination(
  identity,
  DestinationType.SINGLE,  // Best for peer-to-peer
  "app",
  "instance"
);

// For multicast/broadcast
const groupDest = new Destination(
  identity,
  DestinationType.GROUP,   // For multiple recipients
  "app",
  "group"
);

// For repeated communication with same peer
const link = new Link(destination);  // Best for sessions
await link.establish();
```

### 2. Receipt Management

**Create receipts only when needed:**

```typescript
// Critical data - need confirmation
const importantPacket = new Packet(
  destination,
  criticalData,
  PacketType.DATA,
  PacketContext.NONE,
  TransportType.BROADCAST,
  PacketHeader.HEADER_1,
  undefined,
  undefined,
  true  // Create receipt
);

// Fire-and-forget data - skip receipt
const unimportantPacket = new Packet(
  destination,
  statusUpdate,
  PacketType.DATA,
  PacketContext.NONE,
  TransportType.BROADCAST,
  PacketHeader.HEADER_1,
  undefined,
  undefined,
  false  // No receipt needed
);
```

### 3. Context Usage

**Use appropriate contexts for packet classification:**

```typescript
// Request-response pattern
const request = new Packet(
  destination,
  query,
  PacketType.DATA,
  PacketContext.REQUEST  // Mark as request
);

const response = new Packet(
  destination,
  result,
  PacketType.DATA,
  PacketContext.RESPONSE  // Mark as response
);

// Link communication
const linkPacket = new Packet(
  link,
  data,
  PacketType.DATA,
  PacketContext.CHANNEL  // Use CHANNEL for link
);
```

### 4. Error Handling

**Always handle send failures and timeouts:**

```typescript
const sendWithHandling = (
  destination: Destination,
  data: Buffer
): Promise<boolean> => {
  return new Promise((resolve) => {
    try {
      const packet = new Packet(destination, data);
      const receipt = packet.send();
      
      if (!receipt) {
        console.error('Send failed immediately');
        resolve(false);
        return;
      }
      
      receipt.setDeliveryCallback(() => {
        console.log('✓ Delivered');
        resolve(true);
      });
      
      receipt.setTimeoutCallback(() => {
        console.error('✗ Timeout');
        resolve(false);
      });
      
    } catch (e) {
      console.error('✗ Exception:', e);
      resolve(false);
    }
  });
};
```

### 5. Resource Management

**Clean up resources properly:**

```typescript
class PacketManager {
  private activeReceipts = new Set<PacketReceipt>();
  
  send(destination: Destination, data: Buffer): void {
    const packet = new Packet(destination, data);
    const receipt = packet.send();
    
    if (receipt) {
      this.activeReceipts.add(receipt);
      
      const cleanup = () => {
        this.activeReceipts.delete(receipt);
      };
      
      receipt.setDeliveryCallback(cleanup);
      receipt.setTimeoutCallback(cleanup);
    }
  }
  
  cleanup(): void {
    // Cancel all pending receipts
    this.activeReceipts.clear();
  }
}
```

### 6. Packet Size Management

**Stay within MTU limits:**

```typescript
const sendLargeData = (
  destination: Destination,
  data: Buffer
): void => {
  const maxPayload = Packet.ENCRYPTED_MDU - 32;  // Account for overhead
  
  if (data.length <= maxPayload) {
    // Single packet
    const packet = new Packet(destination, data);
    packet.send();
  } else {
    // Use Resource for large transfers
    const resource = new Resource(data, destination);
    resource.advertise();
  }
};
```

### 7. Timeout Configuration

**Set appropriate timeouts based on network conditions:**

```typescript
const configureTimeout = (
  receipt: PacketReceipt,
  link?: Link
): void => {
  if (link) {
    // Link-based: use RTT
    const timeout = link.rtt * 2.5;
    receipt.setTimeout(timeout);
  } else {
    // Destination-based: estimate from hops
    const hops = 3;  // Estimated
    const timeout = 6 * hops;  // 6 seconds per hop
    receipt.setTimeout(timeout);
  }
};
```

### 8. Batch Operations

**Batch related operations for efficiency:**

```typescript
const sendBatch = async (
  destination: Destination,
  items: string[]
): Promise<void> => {
  // Batch items into optimal packet sizes
  const batches: string[][] = [];
  let currentBatch: string[] = [];
  let currentSize = 0;
  
  for (const item of items) {
    const size = Buffer.byteLength(item);
    
    if (currentSize + size > Packet.ENCRYPTED_MDU) {
      batches.push(currentBatch);
      currentBatch = [item];
      currentSize = size;
    } else {
      currentBatch.push(item);
      currentSize += size;
    }
  }
  
  if (currentBatch.length > 0) {
    batches.push(currentBatch);
  }
  
  // Send batches
  for (const batch of batches) {
    const data = Buffer.from(JSON.stringify(batch));
    const packet = new Packet(destination, data);
    packet.send();
  }
};
```

---

## Troubleshooting

### Issue: Packet Not Received

**Symptoms**: Packet sent successfully but never received by destination

**Possible Causes**:
1. Destination not registered with Transport
2. Interface not active
3. Packet filtered by routing rules
4. Network congestion or packet loss

**Solutions**:

```typescript
// Check destination registration
if (!Transport.hasDestination(destination.hash)) {
  console.error('Destination not registered');
  Transport.registerDestination(destination);
}

// Check interface status
if (!interface.online) {
  console.error('Interface offline');
  interface.enable();
}

// Enable packet logging
packet.attachedInterface?.on('txPacket', (pkt) => {
  console.log('TX:', pkt.destinationHash.toString('hex'));
});

// Monitor Transport
Transport.on('packet', (pkt) => {
  console.log('Transport processed:', pkt.destinationHash.toString('hex'));
});
```

### Issue: Delivery Timeout

**Symptoms**: PacketReceipt times out, callback never called

**Possible Causes**:
1. Proof not generated by receiver
2. Proof packet lost in transit
3. Timeout too short for network conditions
4. Link closed or broken

**Solutions**:

```typescript
// Increase timeout for slow networks
receipt.setTimeout(30);  // 30 seconds

// Verify receiver generates proofs
destination.setPacketCallback((msg, pkt) => {
  console.log('Generating proof...');
  pkt.prove();
  return true;
});

// Check link status
if (packet.link && packet.link.status !== LinkState.ACTIVE) {
  console.error('Link not active');
}

// Implement retry logic
receipt.setTimeoutCallback(() => {
  console.log('Timeout, retrying...');
  packet.resend();
});
```

### Issue: Packet Too Large

**Symptoms**: Error when packing packet: "size exceeds MTU"

**Possible Causes**:
1. Data payload too large
2. Encryption overhead not accounted for
3. Wrong MTU value

**Solutions**:

```typescript
// Check effective payload size
const maxPayload = destination.type === DestinationType.SINGLE
  ? Packet.ENCRYPTED_MDU - 32  // Ephemeral key overhead
  : Packet.ENCRYPTED_MDU;

if (data.length > maxPayload) {
  console.error(`Data too large: ${data.length} > ${maxPayload}`);
  
  // Option 1: Split into multiple packets
  const chunks = splitIntoChunks(data, maxPayload);
  for (const chunk of chunks) {
    const pkt = new Packet(destination, chunk);
    pkt.send();
  }
  
  // Option 2: Use Resource for large transfers
  const resource = new Resource(data, destination);
  resource.advertise();
}
```

### Issue: Unpacking Fails

**Symptoms**: `packet.unpack()` returns false

**Possible Causes**:
1. Corrupted packet data
2. Invalid packet format
3. Truncated packet

**Solutions**:

```typescript
const packet = new Packet(undefined, rawBuffer);

if (!packet.unpack()) {
  console.error('Unpack failed');
  console.log('Length:', rawBuffer.length);
  console.log('First bytes:', rawBuffer.slice(0, 20).toString('hex'));
  
  // Check minimum size
  if (rawBuffer.length < 2) {
    console.error('Packet too short (< 2 bytes)');
    return;
  }
  
  // Check flags byte
  const flags = rawBuffer[0];
  const headerType = (flags & 0b01000000) >> 6;
  const packetType = flags & 0b00000011;
  
  console.log('Header type:', headerType);
  console.log('Packet type:', packetType);
  
  // Validate expected lengths
  if (headerType === PacketHeader.HEADER_1 && rawBuffer.length < 13) {
    console.error('HEADER_1 packet too short');
  }
  if (headerType === PacketHeader.HEADER_2 && rawBuffer.length < 23) {
    console.error('HEADER_2 packet too short');
  }
}
```

### Issue: Proof Validation Fails

**Symptoms**: Proof packet received but `validateProof()` returns false

**Possible Causes**:
1. Wrong identity used for validation
2. Hash mismatch
3. Invalid signature
4. Proof packet corrupted

**Solutions**:

```typescript
const debugProofValidation = (
  receipt: PacketReceipt,
  proofPacket: Packet
): void => {
  console.log('Debugging proof validation...');
  
  const proof = proofPacket.data;
  console.log('Proof length:', proof.length);
  
  if (proof.length === 96) {
    // Explicit proof
    const proofHash = proof.slice(0, 32);
    const signature = proof.slice(32);
    
    console.log('Proof hash:', proofHash.toString('hex'));
    console.log('Receipt hash:', receipt.hash.toString('hex'));
    console.log('Hash match:', proofHash.equals(receipt.hash));
    
    // Verify signature
    const identity = receipt.destination?.identity;
    if (identity) {
      const valid = identity.validate(signature, receipt.hash);
      console.log('Signature valid:', valid);
    } else {
      console.error('No identity for validation');
    }
  } else {
    console.error('Invalid proof length:', proof.length);
  }
};
```

### Issue: Memory Leak

**Symptoms**: Memory usage grows over time, not released

**Possible Causes**:
1. Receipt callbacks not cleared
2. Packets not released
3. Ring buffers growing unbounded

**Solutions**:

```typescript
class PacketTracker {
  private packets = new Map<string, Packet>();
  private maxAge = 60000;  // 60 seconds
  
  track(packet: Packet): void {
    const id = packet.getHash()?.toString('hex') || Math.random().toString();
    this.packets.set(id, packet);
    
    // Auto-cleanup after timeout
    setTimeout(() => {
      this.packets.delete(id);
    }, this.maxAge);
  }
  
  cleanup(): void {
    // Clear all tracked packets
    for (const [id, packet] of this.packets) {
      // Clear callbacks
      if (packet.receipt) {
        packet.receipt.setDeliveryCallback(undefined);
        packet.receipt.setTimeoutCallback(undefined);
      }
    }
    this.packets.clear();
  }
}
```

### Diagnostic Tools

```typescript
// Packet inspector
const inspectPacket = (packet: Packet): void => {
  console.log('=== Packet Inspection ===');
  console.log('Type:', PacketType[packet.packetType]);
  console.log('Context:', packet.context);
  console.log('Header:', PacketHeader[packet.headerType]);
  console.log('Hops:', packet.hops);
  console.log('Packed:', packet.packed);
  console.log('Sent:', packet.sent);
  console.log('Data length:', packet.data.length);
  console.log('Raw length:', packet.raw?.length);
  console.log('Hash:', packet.getHash()?.toString('hex').slice(0, 16));
  
  if (packet.destination) {
    console.log('Destination:', packet.destination.hash.toString('hex').slice(0, 16));
  }
  if (packet.link) {
    console.log('Link:', packet.link.hash.toString('hex').slice(0, 16));
  }
  if (packet.receipt) {
    console.log('Receipt status:', PacketReceiptStatus[packet.receipt.getStatus()]);
  }
};

// Receipt inspector
const inspectReceipt = (receipt: PacketReceipt): void => {
  console.log('=== Receipt Inspection ===');
  console.log('Status:', PacketReceiptStatus[receipt.getStatus()]);
  console.log('Proved:', receipt.proved);
  console.log('Sent at:', new Date(receipt.sentAt * 1000).toISOString());
  console.log('Timeout:', receipt.timeout, 'seconds');
  console.log('Timed out:', receipt.isTimedOut());
  
  if (receipt.concludedAt) {
    console.log('Concluded at:', new Date(receipt.concludedAt * 1000).toISOString());
    console.log('RTT:', receipt.getRtt(), 'seconds');
  }
};
```

---

## Migration Notes

### From Python Reticulum

The TypeScript implementation maintains API compatibility with Python Reticulum while adapting to TypeScript patterns:

#### Key Differences

1. **Async Operations**:
```typescript
// Python (synchronous)
rssi = packet.get_rssi()

// TypeScript (async)
const rssi = await packet.getRssi();
```

2. **Constructor Patterns**:
```typescript
// Python (keyword arguments)
packet = RNS.Packet(
    destination,
    data,
    packet_type=RNS.Packet.DATA,
    create_receipt=True
)

// TypeScript (positional, defaults)
const packet = new Packet(
  destination,
  data,
  PacketType.DATA,
  PacketContext.NONE,
  TransportType.BROADCAST,
  PacketHeader.HEADER_1,
  undefined,
  undefined,
  true  // create_receipt
);
```

3. **Enumerations**:
```typescript
// Python
RNS.Packet.DATA
RNS.Destination.SINGLE

// TypeScript
PacketType.DATA
DestinationType.SINGLE
```

4. **Callbacks**:
```typescript
// Python
receipt.set_delivery_callback(callback)

// TypeScript
receipt.setDeliveryCallback(callback);
```

### Migration Checklist

- [ ] Replace `RNS.Packet` with `Packet` import
- [ ] Update enum references (`PacketType`, `PacketContext`, etc.)
- [ ] Convert callback setters to camelCase
- [ ] Add `await` for async methods (`getRssi()`, `getSnr()`, `getQ()`)
- [ ] Update constructor calls with all required parameters
- [ ] Replace `None` with `undefined`
- [ ] Convert `bytes` to `Buffer`
- [ ] Update error handling (Python exceptions → TypeScript errors)

### Example Migration

**Python**:
```python
import RNS

destination = RNS.Destination(identity, RNS.Destination.SINGLE, "app", "data")
data = b"Hello, world!"

packet = RNS.Packet(destination, data, packet_type=RNS.Packet.DATA)
receipt = packet.send()

def delivered(receipt):
    print(f"Delivered in {receipt.rtt}s")

receipt.set_delivery_callback(delivered)
```

**TypeScript**:
```typescript
import { Packet, PacketType } from './Packet';
import { Destination, DestinationType } from './Destination';

const destination = new Destination(identity, DestinationType.SINGLE, "app", "data");
const data = Buffer.from("Hello, world!");

const packet = new Packet(destination, data, PacketType.DATA);
const receipt = packet.send();

if (receipt) {
  receipt.setDeliveryCallback((r) => {
    console.log(`Delivered in ${r.getRtt()}s`);
  });
}
```

---

**End of Packet System API Reference**

For more information:
- [Packet_Summary.md](Packet_Summary.md) - Architecture and workflows
- [Identity_Reference.md](Identity_Reference.md) - Identity system API
- [Link_Reference.md](Link_Reference.md) - Link system API
- [Reticulum Documentation](https://markqvist.github.io/Reticulum/manual/) - Official protocol documentation
