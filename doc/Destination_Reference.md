# Destination API Reference

**Module**: `Destination.ts`  
**Version**: TypeScript port of Python RNS.Destination  
**Lines of Code**: 1049  
**Last Updated**: January 2026

## Table of Contents

1. [Overview](#overview)
2. [Quick Start](#quick-start)
3. [Enums](#enums)
4. [Classes](#classes)
5. [Static Methods](#static-methods)
6. [Instance Methods](#instance-methods)
7. [Destination Types](#destination-types)
8. [Ratchet System](#ratchet-system)
9. [Request-Response System](#request-response-system)
10. [Usage Examples](#usage-examples)
11. [Security Considerations](#security-considerations)
12. [Performance Characteristics](#performance-characteristics)

---

## Overview

The Destination module provides addressable endpoints in the Reticulum network. Destinations are:
- **Addressable**: Each has a unique 128-bit hash address
- **Typed**: SINGLE (encrypted), GROUP (symmetric), PLAIN (broadcast), or LINK
- **Directional**: IN (receive) or OUT (send)
- **Cryptographic**: Support identity-based encryption and digital signatures
- **Discoverable**: Can announce themselves across the network

**Key Features**:
- **Identity-Based Addressing**: 128-bit hashes derived from public keys
- **Forward Secrecy**: Optional ratchet system for key rotation
- **Proof System**: Configurable packet delivery confirmation
- **Request-Response**: Application-level request/response handling
- **Link Support**: Automatic link establishment and management

**Dependencies**:
- `Identity`: Cryptographic identity management
- `Transport`: Network routing and packet delivery
- `Packet`: Packet creation and handling
- `Link`: Encrypted bidirectional communication

---

## Quick Start

### Create a SINGLE Destination (Server)

```typescript
import { Destination, DestinationType, Direction } from './Destination';
import { Identity } from './Identity';

// Create identity for destination
const identity = new Identity();

// Create destination (appName.aspect1.aspect2)
const destination = new Destination(
  identity,
  Direction.IN,
  DestinationType.SINGLE,
  'myapp',
  'service'
);

console.log('Destination:', destination.hexhash);

// Set packet callback
destination.setPacketCallback((data, packet) => {
  console.log('Received:', data.toString('utf-8'));
});

// Announce to network
destination.announce();
```

### Connect to a Destination (Client)

```typescript
import { Destination, DestinationType, Direction } from './Destination';
import { Identity } from './Identity';
import { Packet, PacketType } from './Packet';

// Load identity from announce or known public key
const serverIdentity = Identity.fromBytes(publicKeyBytes);

// Create outbound destination
const destination = new Destination(
  serverIdentity,
  Direction.OUT,
  DestinationType.SINGLE,
  'myapp',
  'service'
);

// Send data
const plaintext = Buffer.from('Hello, server!', 'utf-8');
const packet = new Packet(destination, plaintext, PacketType.DATA);
await packet.send();
```

### GROUP Destination (Broadcast)

```typescript
import { Destination, DestinationType, Direction } from './Destination';

// Create GROUP destination (no identity required)
const group = new Destination(
  undefined,
  Direction.IN,
  DestinationType.GROUP,
  'myapp',
  'broadcast'
);

// Generate symmetric key
group.createKeys();

// Save key for other nodes
const groupKey = group.getPrivateKey();
fs.writeFileSync('group.key', groupKey);

// Set callback
group.setPacketCallback((data, packet) => {
  console.log('Broadcast:', data.toString('utf-8'));
});
```

---

## Enums

### DestinationType

**Purpose**: Defines encryption and addressing behavior.

**Values**:
```typescript
enum DestinationType {
  SINGLE = 0x00,  // Encrypted to identity public key
  GROUP  = 0x01,  // Encrypted with shared symmetric key
  PLAIN  = 0x02,  // No encryption (broadcast)
  LINK   = 0x03   // Ephemeral link destination
}
```

**Comparison**:
| Type | Encryption | Identity Required | Use Case |
|------|------------|-------------------|----------|
| SINGLE | Asymmetric | Yes | One-to-one communication |
| GROUP | Symmetric | No | One-to-many with shared key |
| PLAIN | None | No | Public broadcasts |
| LINK | Ephemeral | Auto-generated | Established connections |

---

### Prove

**Purpose**: Controls automatic delivery proof generation.

**Values**:
```typescript
enum Prove {
  NONE = 0x21,  // Never send proofs
  APP  = 0x22,  // Use callback to decide
  ALL  = 0x23   // Always send proofs
}
```

**Behavior**:
- **NONE**: No automatic proofs (saves bandwidth)
- **APP**: Calls `proofRequestedCallback` to decide
- **ALL**: Always sends proofs (reliable delivery)

**Example**:
```typescript
destination.setProofStrategy(Prove.APP);
destination.setProofRequestedCallback((packet) => {
  // Only prove important packets
  return packet.data.length > 100;
});
```

---

### RequestAllow

**Purpose**: Controls request handling access policy.

**Values**:
```typescript
enum RequestAllow {
  NONE = 0x00,  // Reject all requests
  ALL  = 0x01,  // Accept from anyone
  LIST = 0x02   // Accept only from allowed list
}
```

**Usage**:
```typescript
destination.registerRequestHandler(
  '/api/data',
  responseGenerator,
  RequestAllow.LIST,
  [allowedIdentityHash1, allowedIdentityHash2]
);
```

---

### Direction

**Purpose**: Specifies whether destination receives or sends.

**Values**:
```typescript
enum Direction {
  IN  = 0x11,  // Receive packets
  OUT = 0x12   // Send packets
}
```

**Rules**:
- **IN**: Can announce, accept links, receive packets
- **OUT**: Can only send packets (no announce)
- Server destinations: `Direction.IN`
- Client destinations: `Direction.OUT`

---

## Classes

### Destination

**Purpose**: Addressable endpoint in Reticulum network.

**Constructor**:
```typescript
constructor(
  identity: Identity | undefined,
  direction: number,
  type: number,
  appName: string,
  ...aspects: string[]
)
```

**Parameters**:
| Name | Type | Description |
|------|------|-------------|
| `identity` | `Identity?` | Identity for SINGLE type (undefined for others) |
| `direction` | `number` | Direction.IN or Direction.OUT |
| `type` | `number` | DestinationType (SINGLE, GROUP, PLAIN, LINK) |
| `appName` | `string` | Application name (no dots allowed) |
| `aspects` | `string[]` | Aspect strings (no dots allowed) |

**Naming Rules**:
- App name: No dots, describes application
- Aspects: No dots, hierarchical descriptors
- Full name: `appName.aspect1.aspect2[.identityHash]`
- Identity hash appended for SINGLE IN destinations

**Identity Requirements**:
| Type | Direction | Identity Required | Notes |
|------|-----------|-------------------|-------|
| SINGLE | IN | Optional | Auto-generated if undefined |
| SINGLE | OUT | Required | Must know recipient's identity |
| GROUP | Any | Forbidden | Uses symmetric key |
| PLAIN | Any | Forbidden | No encryption |
| LINK | Any | Auto-generated | Ephemeral |

**Throws**:
- `Error`: If app name or aspects contain dots
- `Error`: If type is invalid
- `Error`: If direction is invalid
- `Error`: If OUT SINGLE without identity
- `TypeError`: If PLAIN with identity

**Properties**:
| Property | Type | Description |
|----------|------|-------------|
| `hash` | `Buffer` | 16-byte destination address |
| `hexhash` | `string` | Hex string of hash |
| `nameHash` | `Buffer` | 10-byte hash of name (without identity) |
| `name` | `string` | Full human-readable name |
| `type` | `DestinationType` | Destination type |
| `direction` | `Direction` | IN or OUT |
| `identity` | `Identity?` | Associated identity (SINGLE only) |
| `proofStrategy` | `Prove` | Proof generation policy |
| `acceptLinkRequests` | `boolean` | Accept incoming links |
| `mtu` | `number` | Maximum transmission unit |
| `callbacks` | `Callbacks` | User callbacks object |

**Example**:
```typescript
const serverIdentity = new Identity();
const server = new Destination(
  serverIdentity,
  Direction.IN,
  DestinationType.SINGLE,
  'fileserver',
  'public'
);

console.log('Address:', server.hexhash);
console.log('Name:', server.name);
```

---

## Static Methods

### Destination.expandName()

**Purpose**: Build full destination name from components.

**Signature**:
```typescript
static expandName(
  identity: Identity | undefined,
  appName: string,
  ...aspects: string[]
): string
```

**Parameters**:
| Name | Type | Description |
|------|------|-------------|
| `identity` | `Identity?` | Identity to append hash from |
| `appName` | `string` | Application name |
| `aspects` | `string[]` | Aspect strings |

**Returns**:
- `string`: Full name (e.g., "myapp.service.abc123def456")

**Throws**:
- `Error`: If app name or aspects contain dots

**Example**:
```typescript
const identity = new Identity();
const name = Destination.expandName(
  identity,
  'chat',
  'public',
  'europe'
);
// Result: "chat.public.europe.a1b2c3d4e5f6..."
```

---

### Destination.hash()

**Purpose**: Compute destination hash from components.

**Signature**:
```typescript
static hash(
  identity: Identity | Buffer | undefined,
  appName: string,
  ...aspects: string[]
): Buffer
```

**Parameters**:
| Name | Type | Description |
|------|------|-------------|
| `identity` | `Identity \| Buffer?` | Identity or 16-byte hash |
| `appName` | `string` | Application name |
| `aspects` | `string[]` | Aspect strings |

**Returns**:
- `Buffer`: 16-byte destination hash

**Throws**:
- `TypeError`: If identity is invalid type/length

**Algorithm**:
```
nameHash = SHA256(expandName(undefined, appName, ...aspects))[0:10]

if identity:
  addrHashMaterial = nameHash + identity.hash
else:
  addrHashMaterial = nameHash

destHash = SHA256(addrHashMaterial)[0:16]
```

**Example**:
```typescript
const destHash = Destination.hash(
  serverIdentity,
  'myapp',
  'service'
);
console.log('Hash:', destHash.toString('hex'));
```

---

### Destination.appAndAspectsFromName()

**Purpose**: Parse full name into components.

**Signature**:
```typescript
static appAndAspectsFromName(
  fullName: string
): [string, string[]]
```

**Parameters**:
| Name | Type | Description |
|------|------|-------------|
| `fullName` | `string` | Full destination name |

**Returns**:
- `[string, string[]]`: Tuple of app name and aspects array

**Example**:
```typescript
const [app, aspects] = Destination.appAndAspectsFromName(
  'chat.public.europe.a1b2c3'
);
console.log('App:', app);           // "chat"
console.log('Aspects:', aspects);   // ["public", "europe", "a1b2c3"]
```

---

### Destination.hashFromNameAndIdentity()

**Purpose**: Compute hash from full name and identity.

**Signature**:
```typescript
static hashFromNameAndIdentity(
  fullName: string,
  identity: Identity
): Buffer
```

**Parameters**:
| Name | Type | Description |
|------|------|-------------|
| `fullName` | `string` | Full destination name |
| `identity` | `Identity` | Identity instance |

**Returns**:
- `Buffer`: 16-byte destination hash

**Example**:
```typescript
const hash = Destination.hashFromNameAndIdentity(
  'myapp.service',
  identity
);
```

---

## Instance Methods

### announce()

**Purpose**: Broadcast destination's public key and identity.

**Signature**:
```typescript
announce(
  appData?: Buffer,
  pathResponse?: boolean,
  attachedInterface?: any,
  tag?: Buffer,
  send?: boolean
): Packet | void
```

**Parameters**:
| Name | Type | Default | Description |
|------|------|---------|-------------|
| `appData` | `Buffer?` | undefined | Application data to include |
| `pathResponse` | `boolean` | false | Internal (path response flag) |
| `attachedInterface` | `any` | undefined | Specific interface to send on |
| `tag` | `Buffer?` | undefined | Internal (path request tag) |
| `send` | `boolean` | true | If false, returns packet without sending |

**Returns**:
- `Packet | void`: Packet if send=false, otherwise void

**Throws**:
- `TypeError`: If not SINGLE type
- `TypeError`: If not IN direction

**Announce Packet Structure** (148-180 bytes + app data):
```
| Public Key (64) | Name Hash (10) | Random+Time (10) | Ratchet (0-32) | Signature (64) | App Data (var) |
```

**Behavior**:
1. Rotates ratchets if interval elapsed
2. Builds announce data with timestamp
3. Signs data with identity
4. Caches for path responses (30s window)
5. Broadcasts on all interfaces (or specified one)

**Example**:
```typescript
// Simple announce
destination.announce();

// With application data
const appData = Buffer.from(JSON.stringify({ version: '1.0' }));
destination.announce(appData);

// Get packet without sending
const packet = destination.announce(undefined, false, undefined, undefined, false);
```

---

### setPacketCallback()

**Purpose**: Register callback for received packets.

**Signature**:
```typescript
setPacketCallback(
  callback: (data: Buffer, packet: Packet) => void
): void
```

**Parameters**:
| Name | Type | Description |
|------|------|-------------|
| `callback` | `Function` | Called with (data, packet) |

**Example**:
```typescript
destination.setPacketCallback((data, packet) => {
  console.log('From:', packet.destinationHash.toString('hex'));
  console.log('Data:', data.toString('utf-8'));
  
  // Process data
  const message = JSON.parse(data.toString('utf-8'));
  handleMessage(message);
});
```

---

### setLinkEstablishedCallback()

**Purpose**: Register callback for new links.

**Signature**:
```typescript
setLinkEstablishedCallback(
  callback: (link: Link) => void
): void
```

**Parameters**:
| Name | Type | Description |
|------|------|-------------|
| `callback` | `Function` | Called with established Link |

**Example**:
```typescript
destination.setLinkEstablishedCallback((link) => {
  console.log('Link established:', link.hexhash);
  
  // Set up link callbacks
  link.setPacketCallback((data) => {
    console.log('Link data:', data.toString('utf-8'));
  });
});
```

---

### setProofRequestedCallback()

**Purpose**: Register callback to control proof generation.

**Signature**:
```typescript
setProofRequestedCallback(
  callback: (packet: Packet) => boolean
): void
```

**Parameters**:
| Name | Type | Description |
|------|------|-------------|
| `callback` | `Function` | Returns true to send proof, false otherwise |

**Example**:
```typescript
destination.setProofStrategy(Prove.APP);
destination.setProofRequestedCallback((packet) => {
  // Only send proof for packets > 1KB
  return packet.data.length > 1024;
});
```

---

### setProofStrategy()

**Purpose**: Set automatic proof generation policy.

**Signature**:
```typescript
setProofStrategy(proofStrategy: number): void
```

**Parameters**:
| Name | Type | Description |
|------|------|-------------|
| `proofStrategy` | `number` | Prove.NONE, Prove.APP, or Prove.ALL |

**Throws**:
- `TypeError`: If strategy is invalid

**Example**:
```typescript
// Never send proofs (fastest)
destination.setProofStrategy(Prove.NONE);

// Always send proofs (most reliable)
destination.setProofStrategy(Prove.ALL);

// Use callback to decide
destination.setProofStrategy(Prove.APP);
```

---

### acceptsLinks()

**Purpose**: Query or set link acceptance.

**Signature**:
```typescript
acceptsLinks(accepts?: boolean): boolean | void
```

**Parameters**:
| Name | Type | Description |
|------|------|-------------|
| `accepts` | `boolean?` | If provided, sets acceptance |

**Returns**:
- `boolean | void`: Current state if accepts undefined

**Example**:
```typescript
// Query
const accepting = destination.acceptsLinks();

// Set
destination.acceptsLinks(false); // Reject link requests
```

---

### registerRequestHandler()

**Purpose**: Register request/response handler for a path.

**Signature**:
```typescript
registerRequestHandler(
  path: string,
  responseGenerator?: ResponseGenerator,
  allow?: number,
  allowedList?: Buffer[],
  autoCompress?: boolean | number
): void
```

**Parameters**:
| Name | Type | Default | Description |
|------|------|---------|-------------|
| `path` | `string` | - | Request path |
| `responseGenerator` | `Function` | - | Response generator function |
| `allow` | `number` | NONE | Access policy |
| `allowedList` | `Buffer[]?` | undefined | Allowed identity hashes (if LIST) |
| `autoCompress` | `boolean \| number` | true | Auto-compress responses |

**ResponseGenerator Signature**:
```typescript
type ResponseGenerator = (
  path: string,
  data: Buffer,
  requestId: Buffer,
  linkId: Buffer,
  remoteIdentity: Identity | undefined,
  requestedAt: number
) => Buffer | undefined;
```

**Throws**:
- `Error`: If path is empty
- `Error`: If responseGenerator invalid
- `Error`: If allow policy invalid

**Example**:
```typescript
destination.registerRequestHandler(
  '/api/time',
  (path, data, requestId, linkId, remoteIdentity, requestedAt) => {
    const response = {
      time: Date.now(),
      requestId: requestId.toString('hex')
    };
    return Buffer.from(JSON.stringify(response));
  },
  RequestAllow.ALL
);
```

---

### deregisterRequestHandler()

**Purpose**: Remove registered request handler.

**Signature**:
```typescript
deregisterRequestHandler(path: string): boolean
```

**Parameters**:
| Name | Type | Description |
|------|------|-------------|
| `path` | `string` | Path to deregister |

**Returns**:
- `boolean`: true if deregistered, false if not found

**Example**:
```typescript
const removed = destination.deregisterRequestHandler('/api/time');
console.log('Removed:', removed);
```

---

### encrypt()

**Purpose**: Encrypt data for this destination.

**Signature**:
```typescript
encrypt(plaintext: Buffer): Buffer
```

**Parameters**:
| Name | Type | Description |
|------|------|-------------|
| `plaintext` | `Buffer` | Data to encrypt |

**Returns**:
- `Buffer`: Encrypted ciphertext

**Throws**:
- `Error`: If destination cannot encrypt

**Behavior by Type**:
- **SINGLE**: Uses identity public key (or ratchet if available)
- **GROUP**: Uses symmetric key
- **PLAIN**: Returns plaintext unchanged

**Example**:
```typescript
const plaintext = Buffer.from('Secret message', 'utf-8');
const ciphertext = destination.encrypt(plaintext);
```

---

### decrypt()

**Purpose**: Decrypt data received for this destination.

**Signature**:
```typescript
decrypt(ciphertext: Buffer): Buffer | undefined
```

**Parameters**:
| Name | Type | Description |
|------|------|-------------|
| `ciphertext` | `Buffer` | Data to decrypt |

**Returns**:
- `Buffer | undefined`: Plaintext or undefined if failed

**Throws**:
- `Error`: If destination cannot decrypt

**Behavior**:
- **SINGLE with ratchets**: Tries ratchets newest→oldest, reloads if failed
- **SINGLE without ratchets**: Uses identity private key
- **GROUP**: Uses symmetric key
- **PLAIN**: Returns ciphertext unchanged

**Example**:
```typescript
const plaintext = destination.decrypt(ciphertext);
if (plaintext) {
  console.log('Decrypted:', plaintext.toString('utf-8'));
} else {
  console.log('Decryption failed');
}
```

---

### sign()

**Purpose**: Sign data with destination's identity.

**Signature**:
```typescript
sign(message: Buffer): Buffer | undefined
```

**Parameters**:
| Name | Type | Description |
|------|------|-------------|
| `message` | `Buffer` | Data to sign |

**Returns**:
- `Buffer | undefined`: 64-byte Ed25519 signature or undefined

**Example**:
```typescript
const message = Buffer.from('Important data', 'utf-8');
const signature = destination.sign(message);
if (signature) {
  console.log('Signature:', signature.toString('hex'));
}
```

---

### createKeys()

**Purpose**: Generate symmetric key for GROUP destination.

**Signature**:
```typescript
createKeys(): void
```

**Throws**:
- `TypeError`: If PLAIN type
- `TypeError`: If SINGLE type

**Example**:
```typescript
const group = new Destination(
  undefined,
  Direction.IN,
  DestinationType.GROUP,
  'broadcast'
);
group.createKeys();
```

---

### getPrivateKey()

**Purpose**: Get symmetric key from GROUP destination.

**Signature**:
```typescript
getPrivateKey(): Buffer
```

**Returns**:
- `Buffer`: Private key bytes (32 or 64 bytes)

**Throws**:
- `TypeError`: If not GROUP type

**Example**:
```typescript
const key = group.getPrivateKey();
fs.writeFileSync('group.key', key);
```

---

### loadPrivateKey()

**Purpose**: Load symmetric key into GROUP destination.

**Signature**:
```typescript
loadPrivateKey(key: Buffer): void
```

**Parameters**:
| Name | Type | Description |
|------|------|-------------|
| `key` | `Buffer` | Private key (32 or 64 bytes) |

**Throws**:
- `TypeError`: If not GROUP type

**Example**:
```typescript
const key = fs.readFileSync('group.key');
group.loadPrivateKey(key);
```

---

### setDefaultAppData()

**Purpose**: Set default data included in announces.

**Signature**:
```typescript
setDefaultAppData(appData?: Buffer | (() => Buffer)): void
```

**Parameters**:
| Name | Type | Description |
|------|------|-------------|
| `appData` | `Buffer \| Function?` | Static data or generator function |

**Example**:
```typescript
// Static app data
destination.setDefaultAppData(
  Buffer.from(JSON.stringify({ version: '1.0' }))
);

// Dynamic app data
destination.setDefaultAppData(() => {
  return Buffer.from(JSON.stringify({
    version: '1.0',
    timestamp: Date.now()
  }));
});
```

---

### clearDefaultAppData()

**Purpose**: Remove default app data.

**Signature**:
```typescript
clearDefaultAppData(): void
```

**Example**:
```typescript
destination.clearDefaultAppData();
```

---

## Destination Types

### SINGLE Destinations

**Purpose**: One-to-one encrypted communication with identity-based addressing.

**Characteristics**:
- Requires Identity for encryption
- Each destination has unique 128-bit address
- Public key announced to network
- Forward secrecy via ratchets (optional)

**Server Example**:
```typescript
const serverIdentity = new Identity();
const server = new Destination(
  serverIdentity,
  Direction.IN,
  DestinationType.SINGLE,
  'myapp',
  'service'
);

server.setPacketCallback((data, packet) => {
  console.log('Received:', data.toString('utf-8'));
});

server.announce();
```

**Client Example**:
```typescript
// Load server's identity from announce
const serverIdentity = Identity.fromBytes(publicKeyBytes);

const client = new Destination(
  serverIdentity,
  Direction.OUT,
  DestinationType.SINGLE,
  'myapp',
  'service'
);

const data = Buffer.from('Hello', 'utf-8');
const packet = new Packet(client, data, PacketType.DATA);
await packet.send();
```

---

### GROUP Destinations

**Purpose**: One-to-many communication with shared symmetric key.

**Characteristics**:
- No identity required
- Shared symmetric key among all members
- Anyone with key can encrypt/decrypt
- No forward secrecy

**Setup**:
```typescript
const group = new Destination(
  undefined,
  Direction.IN,
  DestinationType.GROUP,
  'myapp',
  'broadcast'
);

// Generate key
group.createKeys();
const key = group.getPrivateKey();

// Distribute key securely to members
distributeKey(key);

// Set callback
group.setPacketCallback((data, packet) => {
  console.log('Broadcast:', data.toString('utf-8'));
});
```

**Member Usage**:
```typescript
const key = receiveKey();

const member = new Destination(
  undefined,
  Direction.OUT,
  DestinationType.GROUP,
  'myapp',
  'broadcast'
);

member.loadPrivateKey(key);

// Send to group
const data = Buffer.from('Hello group', 'utf-8');
const packet = new Packet(member, data, PacketType.DATA);
await packet.send();
```

---

### PLAIN Destinations

**Purpose**: Unencrypted broadcast communication.

**Characteristics**:
- No encryption
- No identity required
- Visible to all nodes
- Suitable for public announcements

**Example**:
```typescript
const broadcast = new Destination(
  undefined,
  Direction.IN,
  DestinationType.PLAIN,
  'network',
  'status'
);

broadcast.setPacketCallback((data, packet) => {
  const status = JSON.parse(data.toString('utf-8'));
  console.log('Network status:', status);
});

// Send broadcast
const status = {
  timestamp: Date.now(),
  nodeCount: 42
};
const data = Buffer.from(JSON.stringify(status));
const packet = new Packet(broadcast, data, PacketType.DATA);
await packet.send();
```

---

### LINK Destinations

**Purpose**: Ephemeral destinations for established links.

**Characteristics**:
- Auto-generated during link establishment
- Unique per link session
- Ephemeral keys (forward secrecy)
- Automatically managed by Link class

**Note**: Users don't typically create LINK destinations directly. They're created automatically by the Link establishment process.

---

## Ratchet System

### Overview

Ratchets provide forward secrecy by rotating encryption keys over time. Even if a ratchet key is compromised, previous messages encrypted with older ratchets remain secure.

**Key Concepts**:
- **Ratchet Chain**: Ordered list of keys (newest first)
- **Rotation**: New key added at configured interval
- **Retention**: Old keys kept for decryption (default: 512)
- **Persistence**: State saved to disk
- **Enforcement**: Optional rejection of base identity key

---

### enableRatchets()

**Purpose**: Enable ratchet system with persistence.

**Signature**:
```typescript
enableRatchets(ratchetsPath: string): boolean
```

**Parameters**:
| Name | Type | Description |
|------|------|-------------|
| `ratchetsPath` | `string` | File path for ratchet storage |

**Returns**:
- `boolean`: true if successful

**Throws**:
- `Error`: If path undefined or file initialization fails

**Example**:
```typescript
const ratchetPath = path.join(__dirname, 'ratchets', 'server.ratchet');
destination.enableRatchets(ratchetPath);
```

**File Format**:
- msgpack-encoded
- Signed with destination identity
- Contains array of ratchet keys

---

### rotateRatchets()

**Purpose**: Rotate ratchets if interval elapsed.

**Signature**:
```typescript
rotateRatchets(): boolean
```

**Returns**:
- `boolean`: true (ratchets enabled)

**Throws**:
- `Error`: If ratchets not enabled

**Behavior**:
1. Check if interval elapsed since last rotation
2. Generate new ratchet key
3. Add to front of ratchet list (newest first)
4. Clean up old ratchets beyond retention limit
5. Persist updated list to disk

**Automatic**: Called by `announce()` before building announce packet.

**Example**:
```typescript
// Manual rotation (rarely needed)
destination.rotateRatchets();
```

---

### enforceRatchets()

**Purpose**: Reject packets encrypted with base identity key.

**Signature**:
```typescript
enforceRatchets(): boolean
```

**Returns**:
- `boolean`: true if enforced, false if ratchets disabled

**Security**:
- Stronger forward secrecy
- Prevents fallback to base key
- Risk: May reject valid old packets

**Example**:
```typescript
destination.enableRatchets(ratchetPath);
destination.enforceRatchets();
```

---

### setRetainedRatchets()

**Purpose**: Set number of ratchets to keep.

**Signature**:
```typescript
setRetainedRatchets(retainedRatchets: number): boolean
```

**Parameters**:
| Name | Type | Description |
|------|------|-------------|
| `retainedRatchets` | `number` | Count (must be positive integer) |

**Returns**:
- `boolean`: true if set, false if invalid

**Trade-offs**:
- **More ratchets**: Better tolerance for delays, more memory
- **Fewer ratchets**: Less memory, may reject delayed packets

**Example**:
```typescript
// Keep 1000 ratchets (2x default)
destination.setRetainedRatchets(1000);
```

---

### setRatchetInterval()

**Purpose**: Set minimum rotation interval.

**Signature**:
```typescript
setRatchetInterval(interval: number): boolean
```

**Parameters**:
| Name | Type | Description |
|------|------|-------------|
| `interval` | `number` | Seconds (must be positive integer) |

**Returns**:
- `boolean`: true if set, false if invalid

**Trade-offs**:
- **Shorter interval**: Stronger forward secrecy, more overhead
- **Longer interval**: Less overhead, weaker forward secrecy

**Example**:
```typescript
// Rotate every 15 minutes (half default)
destination.setRatchetInterval(15 * 60);
```

---

## Request-Response System

### Overview

The request-response system provides application-level RPC (Remote Procedure Call) functionality over Reticulum.

**Key Features**:
- Path-based routing
- Access control (none, all, whitelist)
- Automatic compression
- Request/response correlation
- Identity-based authentication

---

### Request Handler Registration

**Handler Signature**:
```typescript
type ResponseGenerator = (
  path: string,           // Request path
  data: Buffer,           // Request data
  requestId: Buffer,      // Unique request ID
  linkId: Buffer,         // Link ID (if over link)
  remoteIdentity: Identity | undefined, // Requester identity
  requestedAt: number     // Timestamp
) => Buffer | undefined;
```

**Registration**:
```typescript
destination.registerRequestHandler(
  '/api/echo',
  (path, data, requestId, linkId, remoteIdentity, requestedAt) => {
    // Echo back the request data
    return data;
  },
  RequestAllow.ALL
);
```

---

### Access Control

**None (Reject All)**:
```typescript
destination.registerRequestHandler(
  '/admin/delete',
  deleteHandler,
  RequestAllow.NONE  // Nobody can call this
);
```

**All (Accept Anyone)**:
```typescript
destination.registerRequestHandler(
  '/public/time',
  timeHandler,
  RequestAllow.ALL  // Anyone can call
);
```

**List (Whitelist)**:
```typescript
const adminHashes = [admin1Hash, admin2Hash];
destination.registerRequestHandler(
  '/admin/stats',
  statsHandler,
  RequestAllow.LIST,
  adminHashes  // Only these identities
);
```

---

### Compression

**Automatic**:
```typescript
destination.registerRequestHandler(
  '/api/data',
  dataHandler,
  RequestAllow.ALL,
  undefined,
  true  // Auto-compress if beneficial
);
```

**Disabled**:
```typescript
destination.registerRequestHandler(
  '/api/small',
  smallHandler,
  RequestAllow.ALL,
  undefined,
  false  // Never compress
);
```

**Custom Level**:
```typescript
destination.registerRequestHandler(
  '/api/binary',
  binaryHandler,
  RequestAllow.ALL,
  undefined,
  9  // Maximum compression
);
```

---

## Usage Examples

### Example 1: Simple Server

```typescript
import { Destination, DestinationType, Direction, Prove } from './Destination';
import { Identity } from './Identity';

class SimpleServer {
  private destination: Destination;
  
  constructor() {
    const identity = new Identity();
    
    this.destination = new Destination(
      identity,
      Direction.IN,
      DestinationType.SINGLE,
      'simpleserver'
    );
    
    // Set packet callback
    this.destination.setPacketCallback((data, packet) => {
      console.log('Received:', data.toString('utf-8'));
      // Process packet...
    });
    
    // Set proof strategy
    this.destination.setProofStrategy(Prove.ALL);
    
    // Announce
    this.destination.announce();
    
    console.log('Server started:', this.destination.hexhash);
  }
}

const server = new SimpleServer();
```

---

### Example 2: Request-Response Server

```typescript
import { Destination, DestinationType, Direction, RequestAllow } from './Destination';
import { Identity } from './Identity';

class APIServer {
  private destination: Destination;
  
  constructor() {
    const identity = new Identity();
    
    this.destination = new Destination(
      identity,
      Direction.IN,
      DestinationType.SINGLE,
      'apiserver',
      'v1'
    );
    
    // Register API endpoints
    this.registerHandlers();
    
    // Announce with version info
    const appData = Buffer.from(JSON.stringify({
      version: '1.0.0',
      api: ['time', 'echo', 'data']
    }));
    this.destination.announce(appData);
  }
  
  private registerHandlers(): void {
    // Public time endpoint
    this.destination.registerRequestHandler(
      '/api/time',
      (path, data, requestId) => {
        const response = {
          time: Date.now(),
          timezone: 'UTC'
        };
        return Buffer.from(JSON.stringify(response));
      },
      RequestAllow.ALL
    );
    
    // Echo endpoint
    this.destination.registerRequestHandler(
      '/api/echo',
      (path, data) => {
        return data;
      },
      RequestAllow.ALL
    );
    
    // Protected data endpoint
    this.destination.registerRequestHandler(
      '/api/data',
      (path, data, requestId, linkId, remoteIdentity) => {
        // Validate identity
        if (!remoteIdentity) {
          return Buffer.from('Unauthorized');
        }
        
        // Generate response
        const result = {
          data: 'sensitive information',
          requestId: requestId.toString('hex')
        };
        return Buffer.from(JSON.stringify(result));
      },
      RequestAllow.LIST,
      [authorizedHash1, authorizedHash2]
    );
  }
}

const apiServer = new APIServer();
```

---

### Example 3: Ratchet-Enabled Server

```typescript
import { Destination, DestinationType, Direction } from './Destination';
import { Identity } from './Identity';
import * as path from 'path';

class SecureServer {
  private destination: Destination;
  
  constructor() {
    const identity = new Identity();
    
    this.destination = new Destination(
      identity,
      Direction.IN,
      DestinationType.SINGLE,
      'secureserver'
    );
    
    // Enable ratchets for forward secrecy
    const ratchetPath = path.join(__dirname, 'data', 'server.ratchet');
    this.destination.enableRatchets(ratchetPath);
    
    // Rotate every 10 minutes
    this.destination.setRatchetInterval(10 * 60);
    
    // Keep 1000 ratchets
    this.destination.setRetainedRatchets(1000);
    
    // Enforce ratchets (reject base key)
    this.destination.enforceRatchets();
    
    // Set callback
    this.destination.setPacketCallback((data, packet) => {
      console.log('Secure message:', data.toString('utf-8'));
    });
    
    // Announce (includes latest ratchet)
    this.destination.announce();
    
    console.log('Secure server started with ratchets');
  }
}

const secureServer = new SecureServer();
```

---

### Example 4: GROUP Broadcast

```typescript
import { Destination, DestinationType, Direction } from './Destination';
import { Packet, PacketType } from './Packet';
import * as fs from 'fs';

class BroadcastGroup {
  private destination: Destination;
  
  constructor(keyPath: string) {
    this.destination = new Destination(
      undefined,
      Direction.IN,
      DestinationType.GROUP,
      'broadcast',
      'news'
    );
    
    // Load or create key
    if (fs.existsSync(keyPath)) {
      const key = fs.readFileSync(keyPath);
      this.destination.loadPrivateKey(key);
      console.log('Loaded group key');
    } else {
      this.destination.createKeys();
      const key = this.destination.getPrivateKey();
      fs.writeFileSync(keyPath, key);
      console.log('Created new group key');
    }
    
    // Set callback
    this.destination.setPacketCallback((data, packet) => {
      const message = JSON.parse(data.toString('utf-8'));
      console.log('Broadcast:', message);
    });
  }
  
  broadcast(message: any): void {
    const data = Buffer.from(JSON.stringify(message));
    const packet = new Packet(
      this.destination,
      data,
      PacketType.DATA
    );
    packet.send();
  }
}

// Server
const group = new BroadcastGroup('./group.key');
group.broadcast({ type: 'news', content: 'Hello everyone!' });

// Members use same key
const member = new BroadcastGroup('./group.key');
// Receives broadcasts automatically
```

---

### Example 5: Link Management

```typescript
import { Destination, DestinationType, Direction } from './Destination';
import { Identity } from './Identity';
import { Link } from './Link';

class LinkServer {
  private destination: Destination;
  private links: Map<string, Link> = new Map();
  
  constructor() {
    const identity = new Identity();
    
    this.destination = new Destination(
      identity,
      Direction.IN,
      DestinationType.SINGLE,
      'linkserver'
    );
    
    // Accept links
    this.destination.acceptsLinks(true);
    
    // Link callback
    this.destination.setLinkEstablishedCallback((link) => {
      console.log('Link established:', link.hexhash);
      
      // Store link
      this.links.set(link.hexhash, link);
      
      // Set up link callbacks
      link.setPacketCallback((data) => {
        console.log('Link data:', data.toString('utf-8'));
      });
      
      link.setLinkClosedCallback(() => {
        console.log('Link closed:', link.hexhash);
        this.links.delete(link.hexhash);
      });
    });
    
    this.destination.announce();
  }
  
  broadcastToLinks(message: string): void {
    const data = Buffer.from(message, 'utf-8');
    for (const link of this.links.values()) {
      link.send(data);
    }
  }
}

const linkServer = new LinkServer();
```

---

## Security Considerations

### Identity Protection

**✓ DO**:
- Store private keys encrypted at rest
- Use different identities for different services
- Rotate identities for high-security applications
- Back up identity keys securely

**✗ DON'T**:
- Share identity private keys
- Reuse identities across trust boundaries
- Store keys in version control
- Transmit private keys over network

---

### Ratchet Security

**Forward Secrecy**:
- Ratchets provide forward secrecy outside links
- Each rotation generates new encryption key
- Old keys cannot decrypt future messages
- Compromised ratchet doesn't affect previous messages

**Enforcement**:
- `enforceRatchets()` prevents base key fallback
- Stronger security but less tolerance for delays
- Consider network characteristics before enforcing

**Persistence**:
- Ratchet files signed to prevent tampering
- Atomic write operations (temp file + rename)
- Verification on load

---

### Access Control

**Request Handlers**:
- Use `RequestAllow.LIST` for sensitive operations
- Validate all input data in handlers
- Log failed authorization attempts
- Consider rate limiting

**Proof Strategy**:
- `Prove.ALL` for critical operations
- `Prove.APP` for selective proof
- `Prove.NONE` for low-value data

---

### Encryption

**SINGLE**:
- Uses asymmetric encryption (X25519)
- Forward secrecy via ratchets (optional)
- Each packet independently encrypted
- Resistant to replay (via Transport)

**GROUP**:
- Uses symmetric encryption (AES-CBC + HMAC)
- No forward secrecy
- Shared key security critical
- Consider key rotation

**PLAIN**:
- No encryption
- Visible to all nodes
- Only for public data

---

## Performance Characteristics

### Memory Usage

**Per Destination**:
```
Base: ~500 bytes
+ Identity: ~400 bytes (if SINGLE)
+ Ratchets: retainedRatchets × ~100 bytes
+ Links: activeLinks × ~1KB
+ Handlers: registeredHandlers × ~200 bytes
```

**Examples**:
| Configuration | Memory |
|---------------|--------|
| PLAIN destination | ~500 bytes |
| SINGLE (no ratchets) | ~900 bytes |
| SINGLE + 512 ratchets | ~51 KB |
| SINGLE + 5 links | ~6 KB |

---

### Announce Size

**Base Announce** (148 bytes):
```
Public Key:  64 bytes (X25519 + Ed25519)
Name Hash:   10 bytes
Random+Time: 10 bytes
Signature:   64 bytes
```

**With Ratchet** (+32 bytes = 180 bytes):
```
+ Ratchet:   32 bytes (X25519 public key)
```

**With App Data**:
```
+ App Data:  N bytes (variable)
```

**Optimization**:
- Keep app data small (< 100 bytes recommended)
- Cache announces for path responses (30s window)
- Consider announce frequency vs. network load

---

### Encryption Performance

**Benchmarks** (approximate):
| Operation | Throughput | Latency |
|-----------|------------|---------|
| SINGLE encrypt | ~2 MB/s | ~0.5 ms |
| SINGLE decrypt | ~2 MB/s | ~0.5 ms |
| GROUP encrypt | ~200 MB/s | ~5 μs |
| GROUP decrypt | ~200 MB/s | ~5 μs |
| PLAIN (no-op) | ∞ | ~0 |

**Ratchet Overhead**:
- Rotation: ~50 μs
- Lookup: ~1 μs per ratchet
- Decryption trial: ~500 μs per ratchet

**Optimization**:
- Use GROUP for high-throughput broadcasts
- Keep retained ratchets reasonable
- Consider PLAIN for public data

---

### Ratchet Performance

**Rotation Cost**:
```
Time = generation (50μs) + persistence (1-10ms)
```

**Decryption with Ratchets**:
```
Worst case = retainedRatchets × 500μs
Average case = 2-3 × 500μs (recent ratchets)
```

**Optimization**:
- Fewer retained ratchets = faster decryption
- More retained ratchets = better tolerance
- Balance based on network delay characteristics

---

## Related Documentation

- [Identity.py.md](./Identity.py.md) - Identity management and cryptography
- [Link.py.md](./Link.py.md) - Secure bidirectional links
- [Packet.py.md](./Packet.py.md) - Packet structure and handling
- [Transport.py.md](./TRANSPORT_IMPLEMENTATION_COMPARISON.md) - Network routing
- [Cryptography_Reference.md](./Cryptography_Reference.md) - Cryptographic primitives

---

**Document Version**: 1.0  
**Last Updated**: January 23, 2026  
**Maintainer**: Reticulum TypeScript Project
