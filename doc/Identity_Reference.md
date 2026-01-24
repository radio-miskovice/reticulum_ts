# Identity API Reference

**Module**: `Identity.ts`  
**Version**: TypeScript port of Python RNS.Identity  
**Lines of Code**: 1294  
**Last Updated**: January 2026

## Table of Contents

1. [Overview](#overview)
2. [Quick Start](#quick-start)
3. [Classes](#classes)
4. [Static Properties](#static-properties)
5. [Static Methods](#static-methods)
6. [Instance Properties](#instance-properties)
7. [Instance Methods](#instance-methods)
8. [Cryptographic Operations](#cryptographic-operations)
9. [Ratchet System](#ratchet-system)
10. [Storage and Persistence](#storage-and-persistence)
11. [Usage Examples](#usage-examples)
12. [Security Considerations](#security-considerations)
13. [Performance Characteristics](#performance-characteristics)

---

## Overview

The Identity module provides cryptographic identity management for Reticulum networks. Each identity consists of:
- **X25519 key pair**: For ECDH key exchange and encryption
- **Ed25519 key pair**: For digital signatures and verification
- **Identity hash**: 10-byte truncated hash of concatenated public keys
- **Forward secrecy**: Optional ephemeral ratchet keys for key rotation

**Key Features**:
- **Dual Key Cryptography**: Separate keys for encryption and signing
- **ECDH Key Exchange**: Ephemeral keys for each message
- **Forward Secrecy**: Ratchet system for temporal key isolation
- **Announce Validation**: Verify network announcements and public keys
- **Persistent Storage**: Known destinations and ratchets saved to disk
- **Identity Recall**: Retrieve previously seen identities by hash

**Dependencies**:
- `crypto`: Node.js native cryptography (X25519, Ed25519)
- `Cryptography`: HKDF, hashing, Token (AES-128-CBC + HMAC)
- `Packet`: Announce validation and proof generation
- `Transport`: Network integration
- `Destination`: Identity association

**Cryptographic Algorithms**:
- **Key Exchange**: X25519 Elliptic Curve Diffie-Hellman
- **Key Derivation**: HKDF-SHA256
- **Encryption**: AES-128-CBC
- **Authentication**: HMAC-SHA256
- **Signatures**: Ed25519
- **Hashing**: SHA-256 (full and truncated)

---

## Quick Start

### Create New Identity

```typescript
import { Identity } from './Identity';

// Generate new identity with keys
const identity = new Identity(true);

console.log('Identity hash:', identity.hexhash);
console.log('Has private key:', identity.hasPrivateKey());

// Save to file
identity.toFile('./my-identity.key');
```

### Load Existing Identity

```typescript
import { Identity } from './Identity';

// Load from file
const identity = Identity.fromFile('./my-identity.key');
if (identity) {
  console.log('Loaded:', identity.hexhash);
}

// Load from bytes
const keyBytes = fs.readFileSync('./my-identity.key');
const identity2 = Identity.fromBytes(keyBytes);
```

### Encrypt and Decrypt

```typescript
// Encrypt with recipient's public key
const plaintext = Buffer.from('Secret message', 'utf-8');
const ciphertext = recipientIdentity.encrypt(plaintext);

// Decrypt with own private key
const decrypted = myIdentity.decrypt(ciphertext);
console.log(decrypted?.toString('utf-8'));
```

### Sign and Verify

```typescript
// Sign message
const message = Buffer.from('Important message', 'utf-8');
const signature = identity.sign(message);

// Verify signature
const isValid = senderIdentity.validate(signature, message);
console.log('Valid signature:', isValid);
```

### Remember and Recall Destinations

```typescript
// Remember destination from announce
Identity.remember(
  packetHash,
  destinationHash,
  publicKey,
  appData
);

// Recall destination identity
const recalledIdentity = Identity.recall(destinationHash);
if (recalledIdentity) {
  console.log('Known destination:', recalledIdentity.hexhash);
}
```

---

## Classes

### Identity

**Purpose**: Cryptographic identity for network participants.

**Constructor**:
```typescript
constructor(createKeys: boolean = true)
```

**Parameters**:
| Name | Type | Default | Description |
|------|------|---------|-------------|
| `createKeys` | `boolean` | `true` | Generate new keys automatically |

**Behavior**:
- If `createKeys=true`: Generates X25519 and Ed25519 key pairs
- If `createKeys=false`: Creates empty identity (for loading existing keys)

**Key Generation Process**:
1. Generate X25519 key pair (encryption)
2. Generate Ed25519 key pair (signing)
3. Concatenate public keys: `[X25519 pub (32 bytes)][Ed25519 pub (32 bytes)]`
4. Calculate identity hash: `SHA256(SHA256(concatenated_public_keys))[0:10]`
5. Store hash as hex string

**Example**:
```typescript
// New identity with automatic key generation
const newIdentity = new Identity();

// Empty identity for loading
const loadedIdentity = new Identity(false);
loadedIdentity.loadPrivateKey(existingKeyBytes);
```

---

## Static Properties

### Identity.CURVE

**Type**: `string` (readonly)  
**Value**: `"Curve25519"`  
**Purpose**: Elliptic curve used for DH key exchange

---

### Identity.KEYSIZE

**Type**: `number` (readonly)  
**Value**: `512` (bits)  
**Purpose**: Total key size (256-bit encryption + 256-bit signing)

**Derived Constants**:
- `KEYSIZE_BYTES`: 64 bytes (512 / 8)
- Private key: 32 bytes X25519 + 32 bytes Ed25519 = 64 bytes
- Public key: 32 bytes X25519 + 32 bytes Ed25519 = 64 bytes

---

### Identity.RATCHET_EXPIRY

**Type**: `number` (readonly)  
**Value**: `2592000` (seconds = 30 days)  
**Purpose**: Expiration time for stored ratchets

**Details**:
- Ratchets older than 30 days are deleted by `_cleanRatchets()`
- Prevents unbounded ratchet storage growth
- Balances forward secrecy with storage efficiency

---

## Static Methods

### Identity.remember()

**Purpose**: Store destination identity for future reference.

**Signature**:
```typescript
static remember(
  packetHash: Buffer,
  destinationHash: Buffer,
  publicKey: Buffer,
  appData?: Buffer
): void
```

**Parameters**:
| Name | Type | Description |
|------|------|-------------|
| `packetHash` | `Buffer` | Hash of announce packet |
| `destinationHash` | `Buffer` | 10-byte destination hash |
| `publicKey` | `Buffer` | 64-byte public key (X25519 + Ed25519) |
| `appData` | `Buffer?` | Optional application data |

**Throws**:
- `TypeError`: If public key size is not 64 bytes
- `TypeError`: If destination hash size is not 10 bytes

**Storage**:
- Key: Destination hash (hex string)
- Value: `[timestamp, packetHash, publicKey, appData]`
- Location: In-memory map `knownDestinations`
- Persisted to: `<storagepath>/known_destinations` (MessagePack)

**Example**:
```typescript
Identity.remember(
  packet.getHash(),
  destinationHash,
  announcePublicKey,
  Buffer.from('v1.2.3', 'utf-8')
);
```

---

### Identity.recall()

**Purpose**: Retrieve previously remembered identity.

**Signature**:
```typescript
static recall(
  targetHash: Buffer,
  fromIdentityHash: boolean = false
): Identity | undefined
```

**Parameters**:
| Name | Type | Default | Description |
|------|------|---------|-------------|
| `targetHash` | `Buffer` | - | Hash to search for |
| `fromIdentityHash` | `boolean` | `false` | Search by identity hash vs destination hash |

**Returns**:
- `Identity`: Identity with loaded public key
- `undefined`: If not found

**Search Logic**:

**If `fromIdentityHash=true`**:
1. Iterate through `knownDestinations`
2. For each entry: Calculate identity hash from public key
3. If match: Create Identity, load public key, return
4. If no match: Return undefined

**If `fromIdentityHash=false`** (default):
1. Check `knownDestinations` map with target hash as key
2. If found: Create Identity, load public key, return
3. If not found: Search `Transport.destinations` for local destinations
4. If found: Create Identity from destination's identity, return
5. If not found: Return undefined

**Example**:
```typescript
// Recall by destination hash
const destIdentity = Identity.recall(destinationHash);

// Recall by identity hash
const identIdentity = Identity.recall(identityHash, true);
```

---

### Identity.recallAppData()

**Purpose**: Retrieve application data for destination.

**Signature**:
```typescript
static recallAppData(destinationHash: Buffer): Buffer | undefined
```

**Parameters**:
| Name | Type | Description |
|------|------|-------------|
| `destinationHash` | `Buffer` | 10-byte destination hash |

**Returns**:
- `Buffer`: Application data if destination known
- `undefined`: If destination not found

**Example**:
```typescript
const appData = Identity.recallAppData(destinationHash);
if (appData) {
  const version = appData.toString('utf-8');
  console.log('App version:', version);
}
```

---

### Identity.validateAnnounce()

**Purpose**: Validate announce packet signature and destination hash.

**Signature**:
```typescript
static validateAnnounce(
  packet: Packet,
  onlyValidateSignature: boolean = false
): boolean
```

**Parameters**:
| Name | Type | Default | Description |
|------|------|---------|-------------|
| `packet` | `Packet` | - | Announce packet to validate |
| `onlyValidateSignature` | `boolean` | `false` | Skip destination hash verification |

**Returns**:
- `true`: Announce is valid
- `false`: Announce is invalid

**Validation Steps**:

1. **Check Packet Type**: Must be `PacketType.ANNOUNCE`
2. **Extract Public Key**: First 64 bytes of packet data
3. **Parse Context Flag**:
   - If `SET`: Ratchet included (32 bytes after random hash)
   - If `UNSET`: No ratchet
4. **Extract Components**: name_hash (8 bytes), random_hash (10 bytes), signature (64 bytes), app_data (variable)
5. **Build Signed Data**: `[dest_hash, public_key, name_hash, random_hash, ratchet, app_data]`
6. **Verify Signature**: Using Ed25519 public key from announce
7. **If `onlyValidateSignature=true`**: Return result
8. **Calculate Expected Hash**: `truncatedHash(name_hash + identity_hash)`
9. **Verify Destination Match**: `dest_hash == expected_hash`
10. **Check Hash Collision**: If destination known, public key must match
11. **Remember Destination**: Store in `knownDestinations`
12. **Remember Ratchet**: If present, store in `knownRatchets`

**Packet Structure**:

**Without Ratchet** (context flag UNSET):
```
[public_key (64)][name_hash (8)][random_hash (10)][signature (64)][app_data (?)]
```

**With Ratchet** (context flag SET):
```
[public_key (64)][name_hash (8)][random_hash (10)][ratchet (32)][signature (64)][app_data (?)]
```

**Security Checks**:
- Invalid signature → Log debug, return false
- Destination mismatch → Log debug, return false
- Hash collision → Log critical, return false

**Example**:
```typescript
if (Identity.validateAnnounce(announcePacket)) {
  console.log('Valid announce from', packet.destinationHash.toString('hex'));
}
```

---

### Identity.currentRatchetId()

**Purpose**: Get the ID of current ratchet for destination.

**Signature**:
```typescript
static currentRatchetId(destinationHash: Buffer): Buffer | undefined
```

**Parameters**:
| Name | Type | Description |
|------|------|-------------|
| `destinationHash` | `Buffer` | 10-byte destination hash |

**Returns**:
- `Buffer`: 8-byte ratchet ID (first 8 bytes of SHA-256 hash of ratchet public key)
- `undefined`: If no ratchet stored

**Example**:
```typescript
const ratchetId = Identity.currentRatchetId(destinationHash);
if (ratchetId) {
  console.log('Current ratchet:', ratchetId.toString('hex'));
}
```

---

### Identity.getRatchet()

**Purpose**: Retrieve ratchet for destination (memory or disk).

**Signature**:
```typescript
static getRatchet(destinationHash: Buffer): Buffer | undefined
```

**Parameters**:
| Name | Type | Description |
|------|------|-------------|
| `destinationHash` | `Buffer` | 10-byte destination hash |

**Returns**:
- `Buffer`: 32-byte ratchet private key
- `undefined`: If not found or expired

**Retrieval Process**:
1. Check in-memory `knownRatchets` map
2. If found: Return ratchet
3. If not found: Try loading from disk (`ratchets/<dest_hash_hex>`)
4. If file exists: Read and decode MessagePack
5. Validate expiry: `now < received + RATCHET_EXPIRY`
6. Validate size: Must be 32 bytes
7. If valid: Store in memory cache and return
8. If invalid/expired: Return undefined

**Example**:
```typescript
const ratchet = Identity.getRatchet(destinationHash);
if (ratchet) {
  // Use ratchet for decryption
  const plaintext = identity.decrypt(ciphertext, [ratchet]);
}
```

---

### Identity.persistData()

**Purpose**: Save known destinations to disk.

**Signature**:
```typescript
static async persistData(): Promise<void>
```

**Returns**: Promise that resolves when save completes

**Behavior**:
- If connected to shared instance: Skip (shared instance handles persistence)
- Otherwise: Call `saveKnownDestinations()`

**Example**:
```typescript
// Manual persist
await Identity.persistData();

// Automatic persist on exit
process.on('SIGINT', async () => {
  await Identity.exit_handler();
  process.exit(0);
});
```

---

### Identity.exit_handler()

**Purpose**: Cleanup handler for application exit.

**Signature**:
```typescript
static async exit_handler(): Promise<void>
```

**Returns**: Promise that resolves when cleanup completes

**Behavior**:
- Calls `persistData()` to save known destinations
- Should be registered as exit handler

**Example**:
```typescript
process.on('exit', () => {
  Identity.exit_handler();
});
```

---

### Identity.load_known_destinations()

**Purpose**: Load known destinations from disk on startup.

**Signature**:
```typescript
static load_known_destinations(): void
```

**Process**:
1. Read `<storagepath>/known_destinations` file
2. Decode MessagePack data
3. Validate destination hash lengths (must be 20 hex chars = 10 bytes)
4. Populate `knownDestinations` map
5. On error: Log error, file will be recreated on exit

**Called By**: Reticulum initialization

**Example**:
```typescript
// Called automatically by Reticulum
Identity.load_known_destinations();
```

---

### Identity.fromBytes()

**Purpose**: Create identity from private key bytes.

**Signature**:
```typescript
static fromBytes(prvBytes: Buffer): Identity | undefined
```

**Parameters**:
| Name | Type | Description |
|------|------|-------------|
| `prvBytes` | `Buffer` | 64-byte private key (X25519 + Ed25519) |

**Returns**:
- `Identity`: Loaded identity
- `undefined`: If bytes are invalid

**Format**:
```
[X25519 private (32 bytes)][Ed25519 private (32 bytes)]
```

**Example**:
```typescript
const keyBytes = Buffer.from('0123456789...', 'hex'); // 64 bytes
const identity = Identity.fromBytes(keyBytes);
```

---

### Identity.fromFile()

**Purpose**: Load identity from file.

**Signature**:
```typescript
static fromFile(filePath: string): Identity | undefined
```

**Parameters**:
| Name | Type | Description |
|------|------|-------------|
| `filePath` | `string` | Path to identity file |

**Returns**:
- `Identity`: Loaded identity
- `undefined`: If file cannot be read or is invalid

**Example**:
```typescript
const identity = Identity.fromFile('./server-identity.key');
if (!identity) {
  console.error('Failed to load identity');
}
```

---

### Identity._generateRatchet()

**Purpose**: Generate new ephemeral ratchet key (X25519).

**Signature**:
```typescript
static _generateRatchet(): Buffer
```

**Returns**:
- `Buffer`: 32-byte X25519 private key

**Example**:
```typescript
const ratchet = Identity._generateRatchet();
// Include in announce or use for encryption
```

---

### Identity._rememberRatchet()

**Purpose**: Store ratchet in memory and trigger async disk write.

**Signature**:
```typescript
static _rememberRatchet(
  destinationHash: Buffer,
  ratchet: Buffer
): void
```

**Parameters**:
| Name | Type | Description |
|------|------|-------------|
| `destinationHash` | `Buffer` | 10-byte destination hash |
| `ratchet` | `Buffer` | 32-byte ratchet private key |

**Behavior**:
1. Check if ratchet already known (skip duplicate)
2. Store in `knownRatchets` map
3. If not connected to shared instance: Async call `_storeRatchet()`

**Example**:
```typescript
// Called automatically by validateAnnounce when ratchet present
Identity._rememberRatchet(destinationHash, ratchet);
```

---

### Identity._getRatchetId()

**Purpose**: Calculate ratchet ID from ratchet public key.

**Signature**:
```typescript
static _getRatchetId(ratchetPubBytes: Buffer): Buffer
```

**Parameters**:
| Name | Type | Description |
|------|------|-------------|
| `ratchetPubBytes` | `Buffer` | 32-byte ratchet public key |

**Returns**:
- `Buffer`: 8-byte ratchet ID (first 8 bytes of SHA-256 hash)

**Example**:
```typescript
const ratchetId = Identity._getRatchetId(ratchetPublicKey);
console.log('Ratchet ID:', ratchetId.toString('hex'));
```

---

### Identity._ratchetPublicBytes()

**Purpose**: Convert ratchet private key to public key.

**Signature**:
```typescript
static _ratchetPublicBytes(ratchet: Buffer): Buffer
```

**Parameters**:
| Name | Type | Description |
|------|------|-------------|
| `ratchet` | `Buffer` | 32-byte ratchet private key |

**Returns**:
- `Buffer`: 32-byte ratchet public key

**Example**:
```typescript
const ratchetPub = Identity._ratchetPublicBytes(ratchetPrivate);
```

---

## Instance Properties

### identity.hash

**Type**: `Buffer | undefined`  
**Size**: 10 bytes  
**Purpose**: Truncated SHA-256 hash of public keys (identity identifier)

**Calculation**:
```
concatenated_public_keys = pubBytes + sigPubBytes  // 64 bytes
identity_hash = SHA256(SHA256(concatenated_public_keys))[0:10]
```

**Example**:
```typescript
console.log('Identity hash:', identity.hash?.toString('hex'));
```

---

### identity.hexhash

**Type**: `string | undefined`  
**Size**: 20 characters (hex)  
**Purpose**: Hex string representation of identity hash

**Example**:
```typescript
console.log('Identity:', identity.hexhash);
```

---

### identity.appData

**Type**: `Buffer | undefined`  
**Purpose**: Application-specific data associated with identity

**Usage**:
- Set by announce sender
- Retrieved with `recallAppData()`
- Can contain version info, capabilities, etc.

**Example**:
```typescript
const identity = Identity.recall(destinationHash);
console.log('App data:', identity?.appData?.toString('utf-8'));
```

---

## Instance Methods

### identity.toFile()

**Purpose**: Save private key to file.

**Signature**:
```typescript
toFile(filePath: string): boolean
```

**Parameters**:
| Name | Type | Description |
|------|------|-------------|
| `filePath` | `string` | Path where to save identity |

**Returns**:
- `true`: Successfully saved
- `false`: Save failed

**Format**: 64 bytes `[X25519 private (32)][Ed25519 private (32)]`

**Security Warning**: 
⚠️ Anyone with access to this file can decrypt all communication for this identity. Store securely with appropriate file permissions.

**Example**:
```typescript
const identity = new Identity();
if (identity.toFile('./my-identity.key')) {
  console.log('Identity saved');
  // Set restrictive permissions
  fs.chmodSync('./my-identity.key', 0o600);
}
```

---

### identity.createKeys()

**Purpose**: Generate new encryption and signing key pairs.

**Signature**:
```typescript
createKeys(): void
```

**Process**:
1. Generate X25519 key pair (encryption)
   - Store `prv`, `prvBytes`, `pub`, `pubBytes`
2. Generate Ed25519 key pair (signing)
   - Store `sigPrv`, `sigPrvBytes`, `sigPub`, `sigPubBytes`
3. Calculate identity hash
   - `hash = truncatedHash(pubBytes + sigPubBytes)`
   - `hexhash = hash.toString('hex')`

**Example**:
```typescript
const identity = new Identity(false); // Empty identity
identity.createKeys(); // Generate keys manually
```

---

### identity.getPrivateKey()

**Purpose**: Get concatenated private key bytes.

**Signature**:
```typescript
getPrivateKey(): Buffer
```

**Returns**:
- `Buffer`: 64 bytes `[X25519 private (32)][Ed25519 private (32)]`

**Throws**:
- `Error`: If private key not available

**Example**:
```typescript
const privateKey = identity.getPrivateKey();
fs.writeFileSync('./backup.key', privateKey);
```

---

### identity.getPublicKey()

**Purpose**: Get concatenated public key bytes.

**Signature**:
```typescript
getPublicKey(): Buffer
```

**Returns**:
- `Buffer`: 64 bytes `[X25519 public (32)][Ed25519 public (32)]`

**Throws**:
- `Error`: If public key not available

**Example**:
```typescript
const publicKey = identity.getPublicKey();
// Share with peers or include in announces
```

---

### identity.loadPrivateKey()

**Purpose**: Load private key from bytes.

**Signature**:
```typescript
loadPrivateKey(prvBytes: Buffer): boolean
```

**Parameters**:
| Name | Type | Description |
|------|------|-------------|
| `prvBytes` | `Buffer` | 64-byte private key |

**Returns**:
- `true`: Successfully loaded
- `false`: Load failed

**Process**:
1. Split into X25519 private (first 32) and Ed25519 private (last 32)
2. Load private keys as KeyObjects
3. Derive public keys from private keys
4. Calculate identity hash

**Example**:
```typescript
const identity = new Identity(false);
if (identity.loadPrivateKey(keyBytes)) {
  console.log('Loaded:', identity.hexhash);
}
```

---

### identity.hasPrivateKey()

**Purpose**: Check if private key is loaded.

**Signature**:
```typescript
hasPrivateKey(): boolean
```

**Returns**:
- `true`: Both encryption and signing private keys present
- `false`: One or both private keys missing

**Example**:
```typescript
if (identity.hasPrivateKey()) {
  // Can decrypt and sign
  const ciphertext = identity.encrypt(plaintext);
}
```

---

### identity.hasSigningPrivateKey()

**Purpose**: Check if signing private key is loaded.

**Signature**:
```typescript
hasSigningPrivateKey(): boolean
```

**Returns**:
- `true`: Signing private key present
- `false`: Signing private key missing

**Example**:
```typescript
if (identity.hasSigningPrivateKey()) {
  const signature = identity.sign(message);
}
```

---

### identity.getSigningPrivateKey()

**Purpose**: Get signing private key (controlled access).

**Signature**:
```typescript
getSigningPrivateKey(): crypto.KeyObject | undefined
```

**Returns**:
- `crypto.KeyObject`: Ed25519 signing private key
- `undefined`: If not loaded

**Usage**: Used by Link to access signing key without exposing private property

**Example**:
```typescript
const sigKey = identity.getSigningPrivateKey();
if (sigKey) {
  // Use for custom signing operations
}
```

---

### identity.loadPublicKey()

**Purpose**: Load public key from bytes.

**Signature**:
```typescript
loadPublicKey(pubBytes: Buffer): void
```

**Parameters**:
| Name | Type | Description |
|------|------|-------------|
| `pubBytes` | `Buffer` | 64-byte public key |

**Process**:
1. Split into X25519 public (first 32) and Ed25519 public (last 32)
2. Load as KeyObjects
3. Calculate identity hash

**Example**:
```typescript
const identity = new Identity(false);
identity.loadPublicKey(announcePublicKey);
// Can now encrypt to this identity and verify signatures
```

---

### identity.updateHashes()

**Purpose**: Recalculate identity hash from current public keys.

**Signature**:
```typescript
updateHashes(): void
```

**Process**:
```
hash = truncatedHash(getPublicKey())
hexhash = hash.toString('hex')
```

**Called By**: `createKeys()`, `loadPrivateKey()`, `loadPublicKey()`

---

### identity.load()

**Purpose**: Load private key from file.

**Signature**:
```typescript
load(filePath: string): boolean
```

**Parameters**:
| Name | Type | Description |
|------|------|-------------|
| `filePath` | `string` | Path to identity file |

**Returns**:
- `true`: Successfully loaded
- `false`: Load failed

**Example**:
```typescript
const identity = new Identity(false);
if (identity.load('./my-identity.key')) {
  console.log('Loaded from file');
}
```

---

### identity.getSalt()

**Purpose**: Get salt for HKDF key derivation.

**Signature**:
```typescript
getSalt(): Buffer
```

**Returns**:
- `Buffer`: Identity hash (10 bytes)

**Usage**: Salt parameter for HKDF in encryption/decryption

**Example**:
```typescript
const salt = identity.getSalt();
const derivedKey = hkdf(32, sharedSecret, salt, context);
```

---

### identity.getContext()

**Purpose**: Get context for HKDF key derivation.

**Signature**:
```typescript
getContext(): Buffer
```

**Returns**:
- `Buffer`: Empty buffer (0 bytes)

**Usage**: Info parameter for HKDF (currently unused, for future compatibility)

---

### identity.encrypt()

**Purpose**: Encrypt data using recipient's public key.

**Signature**:
```typescript
encrypt(plaintext: Buffer, ratchet?: Buffer): Buffer
```

**Parameters**:
| Name | Type | Description |
|------|------|-------------|
| `plaintext` | `Buffer` | Data to encrypt |
| `ratchet` | `Buffer?` | Optional ratchet private key |

**Returns**:
- `Buffer`: Ciphertext token

**Throws**:
- `Error`: If identity does not hold a public key

**Algorithm**:
1. Generate ephemeral X25519 key pair
2. Choose peer public key:
   - If ratchet provided: Convert ratchet to public key
   - Otherwise: Use identity's public key
3. Perform ECDH: `shared_secret = DH(ephemeral_prv, peer_pub)`
4. Derive key: `derived_key = HKDF(shared_secret, salt=identity.hash, info=empty)`
5. Create Token and encrypt: `[IV (16)][ciphertext][HMAC (32)]`
6. Return: `[ephemeral_pub (32)][IV (16)][ciphertext][HMAC (32)]`

**Token Format**:
```
Byte 0-31:   Ephemeral X25519 public key
Byte 32-47:  AES-128-CBC IV (random)
Byte 48-N:   Ciphertext
Byte N+1-N+32: HMAC-SHA256
```

**Example**:
```typescript
const plaintext = Buffer.from('Secret message', 'utf-8');
const ciphertext = recipientIdentity.encrypt(plaintext);

// Encrypt with ratchet for forward secrecy
const ratchet = Identity._generateRatchet();
const ciphertext2 = recipientIdentity.encrypt(plaintext, ratchet);
```

---

### identity.decrypt()

**Purpose**: Decrypt data using private key with ratchet fallback.

**Signature**:
```typescript
decrypt(
  ciphertextToken: Buffer,
  ratchets?: Buffer[],
  enforceRatchets?: boolean,
  ratchetIdReceiver?: { latestRatchetId?: Buffer }
): Buffer | undefined
```

**Parameters**:
| Name | Type | Default | Description |
|------|------|---------|-------------|
| `ciphertextToken` | `Buffer` | - | Encrypted data |
| `ratchets` | `Buffer[]?` | `undefined` | Array of ratchet private keys |
| `enforceRatchets` | `boolean?` | `false` | Only try ratchets (no identity key fallback) |
| `ratchetIdReceiver` | `object?` | `undefined` | Receives `latestRatchetId` if ratchet used |

**Returns**:
- `Buffer`: Decrypted plaintext
- `undefined`: Decryption failed

**Throws**:
- `Error`: If identity does not hold a private key

**Algorithm**:
1. Validate token size (must be > 32 bytes)
2. Extract ephemeral public key (first 32 bytes)
3. Extract ciphertext (remaining bytes)
4. **Try each ratchet** (if provided):
   - Perform ECDH: `shared_secret = DH(ratchet_prv, ephemeral_pub)`
   - Derive key and attempt decryption
   - If success: Set `latestRatchetId` and return plaintext
5. **Fallback to identity key** (if `enforceRatchets=false`):
   - Perform ECDH: `shared_secret = DH(identity_prv, ephemeral_pub)`
   - Derive key and attempt decryption
   - If success: Clear `latestRatchetId` and return plaintext
6. Return undefined if all attempts fail

**Example**:
```typescript
// Simple decryption
const plaintext = identity.decrypt(ciphertext);

// With ratchet fallback
const ratchets = [ratchet1, ratchet2, ratchet3];
const ratchetInfo = {};
const plaintext2 = identity.decrypt(
  ciphertext,
  ratchets,
  false,
  ratchetInfo
);
if (plaintext2 && ratchetInfo.latestRatchetId) {
  console.log('Decrypted with ratchet:', ratchetInfo.latestRatchetId.toString('hex'));
}

// Enforce ratchets only (no identity key fallback)
const plaintext3 = identity.decrypt(ciphertext, ratchets, true);
```

---

### identity.sign()

**Purpose**: Sign message with Ed25519 private key.

**Signature**:
```typescript
sign(message: Buffer): Buffer
```

**Parameters**:
| Name | Type | Description |
|------|------|-------------|
| `message` | `Buffer` | Message to sign |

**Returns**:
- `Buffer`: 64-byte Ed25519 signature

**Throws**:
- `Error`: If identity does not hold a signing private key

**Example**:
```typescript
const message = Buffer.from('Important announcement', 'utf-8');
const signature = identity.sign(message);

// Send message and signature
sendToNetwork(message, signature);
```

---

### identity.validate()

**Purpose**: Verify Ed25519 signature.

**Signature**:
```typescript
validate(signature: Buffer, message: Buffer): boolean
```

**Parameters**:
| Name | Type | Description |
|------|------|-------------|
| `signature` | `Buffer` | 64-byte Ed25519 signature |
| `message` | `Buffer` | Original message |

**Returns**:
- `true`: Signature is valid
- `false`: Signature is invalid or verification failed

**Throws**:
- `Error`: If identity does not hold a signing public key

**Example**:
```typescript
const isValid = senderIdentity.validate(signature, message);
if (isValid) {
  console.log('Signature verified');
} else {
  console.log('Invalid signature');
}
```

---

### identity.prove()

**Purpose**: Generate and send cryptographic proof for packet.

**Signature**:
```typescript
prove(
  packet: Packet,
  destination?: Destination | ProofDestination
): void
```

**Parameters**:
| Name | Type | Description |
|------|------|-------------|
| `packet` | `Packet` | Packet to prove |
| `destination` | `Destination \| ProofDestination?` | Proof destination (auto-created if undefined) |

**Process**:
1. Sign packet hash: `signature = sign(packet.packetHash)`
2. Build proof data:
   - If implicit proof: `proof_data = signature` (64 bytes)
   - If explicit proof: `proof_data = packet_hash + signature` (74 bytes)
3. Create destination (use provided or create ProofDestination)
4. Create proof packet (type=PROOF, context=NONE, transport=BROADCAST)
5. Send proof packet

**Example**:
```typescript
// Send packet and generate proof
await packet.send();
identity.prove(packet);
```

---

### identity.toString()

**Purpose**: Get string representation of identity.

**Signature**:
```typescript
toString(): string
```

**Returns**:
- `string`: Hex hash of identity (20 characters)

**Example**:
```typescript
console.log('Identity:', identity.toString());
// Output: "a1b2c3d4e5f6g7h8i9j0"
```

---

## Cryptographic Operations

### Key Derivation (HKDF)

**Algorithm**: HKDF-SHA256  
**Purpose**: Derive encryption key from ECDH shared secret

**Parameters**:
- **IKM** (Input Key Material): ECDH shared secret (32 bytes)
- **Salt**: Identity hash (10 bytes)
- **Info**: Empty (0 bytes)
- **Output Length**: 32 bytes

**Process**:
```
shared_secret = ECDH(local_private, peer_public)
derived_key = HKDF-SHA256(shared_secret, salt=identity.hash, info=empty, L=32)
```

**Usage**:
- Used in both encryption and decryption
- Provides key separation and strengthening
- Same for ratchets and identity keys

---

### Encryption (AES-128-CBC + HMAC)

**Algorithm**: AES-128-CBC with HMAC-SHA256 authentication  
**Implementation**: Token class (from Cryptography module)

**Token Format**:
```
[IV (16 bytes)][Ciphertext (variable)][HMAC (32 bytes)]
```

**Process**:
1. Generate random 16-byte IV
2. Encrypt plaintext with AES-128-CBC
3. Calculate HMAC-SHA256 over IV + ciphertext
4. Concatenate IV + ciphertext + HMAC

**Complete Ciphertext Token**:
```
[Ephemeral Public Key (32)][IV (16)][Ciphertext (variable)][HMAC (32)]
```

---

### Decryption

**Process**:
1. Extract ephemeral public key (first 32 bytes)
2. Perform ECDH with ephemeral public key
3. Derive decryption key via HKDF
4. Create Token with derived key
5. Verify HMAC-SHA256
6. Decrypt ciphertext with AES-128-CBC
7. Return plaintext or undefined if verification fails

**Authentication**: HMAC verification prevents:
- Ciphertext tampering
- Padding oracle attacks
- Authentication of sender (via shared secret)

---

### Digital Signatures (Ed25519)

**Algorithm**: Ed25519 (Edwards-curve Digital Signature Algorithm)  
**Signature Size**: 64 bytes  
**Security Level**: ~128-bit security

**Properties**:
- Deterministic (same message/key → same signature)
- Fast verification (~0.3-0.5ms)
- Small keys (32 bytes) and signatures (64 bytes)
- Collision-resistant

**Usage**:
- Announce packet validation
- Proof generation
- Message authentication

---

### Identity Hash Calculation

**Algorithm**: Double SHA-256 with truncation

**Process**:
```typescript
concatenated_keys = pubBytes + sigPubBytes  // 64 bytes
full_hash = SHA256(SHA256(concatenated_keys))  // 32 bytes
identity_hash = full_hash.slice(0, 10)  // 10 bytes
```

**Properties**:
- Collision-resistant (10 bytes = 80 bits ≈ 10^24 combinations)
- Used as salt in HKDF
- Identifies identities across network
- Incorporated in destination hash

---

## Ratchet System

### Purpose

**Forward Secrecy**: Messages encrypted with ratchets remain secure even if long-term identity keys are compromised.

**How It Works**:
1. Sender generates ephemeral X25519 ratchet key
2. Ratchet included in announce (context flag SET)
3. Receiver stores ratchet (30-day expiry)
4. Messages encrypted to ratchet public key
5. On compromise: Only messages encrypted after compromise are affected

---

### Ratchet Generation

**Method**: `Identity._generateRatchet()`  
**Output**: 32-byte X25519 private key

```typescript
const ratchet = Identity._generateRatchet();
// Include in announce or use for encryption
```

---

### Ratchet Storage

**Memory**: `knownRatchets: Map<string, Buffer>`
- Key: Destination hash (hex string)
- Value: Ratchet private key (32 bytes)

**Disk**: `<storagepath>/ratchets/<dest_hash_hex>`
- Format: MessagePack `{ratchet: Buffer, received: number}`
- Atomic write: `.out` temp file + rename

**Persistence**:
- Saved asynchronously on remember
- Loaded on-demand from disk
- Cached in memory after first load

---

### Ratchet Expiry

**Duration**: 30 days (2,592,000 seconds)  
**Cleanup**: `Identity._cleanRatchets()`

**Expiry Check**:
```typescript
const now = Date.now() / 1000;
if (now > ratchetData.received + Identity.RATCHET_EXPIRY) {
  // Delete expired ratchet
}
```

**Cleanup Process**:
1. List files in `ratchets/` directory
2. For each file:
   - Try to decode MessagePack
   - If corrupted: Delete
   - If expired: Delete
   - If valid: Keep

---

### Ratchet Usage in Encryption

```typescript
// Generate ratchet
const ratchet = Identity._generateRatchet();

// Encrypt with ratchet
const ciphertext = recipientIdentity.encrypt(plaintext, ratchet);

// Include ratchet in announce (context flag SET)
// Receiver will store ratchet for decryption
```

---

### Ratchet Usage in Decryption

```typescript
// Load stored ratchets
const ratchet1 = Identity.getRatchet(destinationHash);
const ratchets = ratchet1 ? [ratchet1] : [];

// Try ratchets first, fallback to identity key
const ratchetInfo = {};
const plaintext = identity.decrypt(
  ciphertext,
  ratchets,
  false,  // Allow identity key fallback
  ratchetInfo
);

if (plaintext && ratchetInfo.latestRatchetId) {
  console.log('Used ratchet:', ratchetInfo.latestRatchetId.toString('hex'));
}
```

---

### Ratchet ID

**Calculation**: First 8 bytes of SHA-256 hash of ratchet public key

```typescript
const ratchetId = Identity.currentRatchetId(destinationHash);
// 8-byte identifier for current ratchet
```

**Usage**:
- Track which ratchet was used for decryption
- Log ratchet usage
- Debug forward secrecy

---

## Storage and Persistence

### Known Destinations

**Storage Location**: `<storagepath>/known_destinations`  
**Format**: MessagePack  
**Structure**: `Map<string, [number, Buffer, Buffer, Buffer?]>`

**Entry Format**:
- **Key**: Destination hash (hex string, 20 chars)
- **Value**: `[timestamp, packet_hash, public_key, app_data]`
  - `timestamp`: Unix time in seconds (number)
  - `packet_hash`: Hash of announce packet (Buffer)
  - `public_key`: 64-byte public key (Buffer)
  - `app_data`: Optional application data (Buffer | undefined)

**Operations**:
- **Load**: `Identity.load_known_destinations()` - On startup
- **Save**: `Identity.persistData()` - On exit or manual trigger
- **Concurrent Save Protection**: `savingKnownDestinations` flag

---

### Known Ratchets

**Memory Storage**: `knownRatchets: Map<string, Buffer>`
- Key: Destination hash (hex string)
- Value: Ratchet private key (32 bytes)

**Disk Storage**: `<storagepath>/ratchets/<dest_hash_hex>`
- Format: MessagePack
- Structure: `{ratchet: Buffer, received: number}`

**File Operations**:
- **Store**: `_storeRatchet()` - Async atomic write
- **Load**: `getRatchet()` - On-demand with caching
- **Clean**: `_cleanRatchets()` - Periodic expiry check

**Atomic Write**:
```typescript
// Write to temporary file
await fs.writeFile(outpath, encoded);
// Rename to final path (atomic operation)
await fs.rename(outpath, finalPath);
```

---

### Persistence Timing

**On Startup**:
```typescript
Reticulum.constructor() {
  Identity.load_known_destinations();
}
```

**On Exit**:
```typescript
process.on('exit', async () => {
  await Identity.exit_handler();
});
```

**Manual Persist**:
```typescript
await Identity.persistData();
```

**Shared Instance**:
- If connected to shared instance: Skip persistence (shared instance handles it)
- Check: `Transport.getInstance().isConnectedToSharedInstance`

---

## Usage Examples

### Complete Server Example

```typescript
import { Identity } from './Identity';
import { Destination, DestinationType, Direction } from './Destination';
import { Reticulum } from './Reticulum';

// Initialize Reticulum
const reticulum = new Reticulum();
await reticulum.start();

// Load or create server identity
let serverIdentity = Identity.fromFile('./server.identity');
if (!serverIdentity) {
  serverIdentity = new Identity();
  serverIdentity.toFile('./server.identity');
}

// Create destination
const destination = new Destination(
  serverIdentity,
  Direction.IN,
  DestinationType.SINGLE,
  'fileserver',
  'public'
);

// Set packet callback
destination.setPacketCallback((data, packet) => {
  console.log('Received from:', packet.destinationHash.toString('hex'));
  console.log('Data:', data.toString('utf-8'));
  
  // Send response
  const response = Buffer.from('Acknowledged', 'utf-8');
  const responsePacket = new Packet(packet, response, PacketType.DATA);
  responsePacket.send();
});

// Announce to network
console.log('Server:', destination.hexhash);
destination.announce();

// Periodic announces (every 5 minutes)
setInterval(() => {
  destination.announce();
}, 5 * 60 * 1000);
```

---

### Complete Client Example

```typescript
import { Identity } from './Identity';
import { Destination, DestinationType, Direction } from './Destination';
import { Packet, PacketType } from './Packet';
import { Reticulum } from './Reticulum';

// Initialize Reticulum
const reticulum = new Reticulum();
await reticulum.start();

// Server destination hash (from server announce)
const serverDestHash = Buffer.from('a1b2c3d4e5f6...', 'hex');

// Recall server identity
const serverIdentity = Identity.recall(serverDestHash);
if (!serverIdentity) {
  console.error('Server identity not known, waiting for announce...');
  process.exit(1);
}

// Create outbound destination
const destination = new Destination(
  serverIdentity,
  Direction.OUT,
  DestinationType.SINGLE,
  'fileserver',
  'public'
);

// Send message
const message = Buffer.from('Hello, server!', 'utf-8');
const packet = new Packet(destination, message, PacketType.DATA);

packet.setDeliveryCallback(() => {
  console.log('Message delivered');
});

packet.setTimeoutCallback(() => {
  console.log('Message timeout');
});

await packet.send();
```

---

### Ratchet-Enhanced Communication

```typescript
// Server side: Generate and announce ratchet
const ratchet = Identity._generateRatchet();

// Include ratchet in announce (manually or via Destination)
const announceData = buildAnnounceWithRatchet(
  serverIdentity.getPublicKey(),
  nameHash,
  randomHash,
  ratchet,
  signature,
  appData
);

// Client side: Encrypt with ratchet
const clientIdentity = new Identity();
const ratchetPub = Identity._ratchetPublicBytes(serverRatchet);

// Encrypt to ratchet instead of identity key
const ciphertext = serverIdentity.encrypt(plaintext, serverRatchet);

// Server side: Decrypt with ratchet fallback
const ratchets = [ratchet];
const plaintext = serverIdentity.decrypt(ciphertext, ratchets);
```

---

### Identity Validation and Trust

```typescript
// Validate incoming announce
if (Identity.validateAnnounce(announcePacket)) {
  // Announce is valid
  const destHash = announcePacket.destinationHash;
  
  // Recall identity
  const identity = Identity.recall(destHash);
  if (identity) {
    console.log('Known identity:', identity.hexhash);
    
    // Check app data
    const appData = Identity.recallAppData(destHash);
    if (appData) {
      const version = appData.toString('utf-8');
      console.log('App version:', version);
    }
    
    // Use identity for communication
    const destination = new Destination(
      identity,
      Direction.OUT,
      DestinationType.SINGLE,
      'myapp',
      'service'
    );
  }
}
```

---

### Backup and Recovery

```typescript
// Backup identity
const identity = new Identity();
const privateKey = identity.getPrivateKey();
const publicKey = identity.getPublicKey();
const hash = identity.hash;

// Save to secure location
const backup = {
  privateKey: privateKey.toString('base64'),
  publicKey: publicKey.toString('base64'),
  hash: hash.toString('hex'),
  created: new Date().toISOString()
};
fs.writeFileSync('./identity-backup.json', JSON.stringify(backup, null, 2));

// Restore identity
const backupData = JSON.parse(fs.readFileSync('./identity-backup.json', 'utf-8'));
const restoredIdentity = Identity.fromBytes(
  Buffer.from(backupData.privateKey, 'base64')
);
console.log('Restored:', restoredIdentity?.hexhash);
```

---

## Security Considerations

### Key Security

**Private Key Protection**:
- Store with restrictive permissions (chmod 600)
- Never transmit private keys over network
- Use secure storage mechanisms (encrypted filesystems, hardware keys)
- Implement key rotation policies

**Public Key Distribution**:
- Announce system provides authentic public key distribution
- Validates signatures before storing
- Detects hash collisions (though extremely rare)

---

### Forward Secrecy

**Ratchet Benefits**:
- Temporal key isolation: Old messages safe if current key compromised
- Automatic expiry: Ratchets deleted after 30 days
- Per-destination: Each destination has independent ratchet

**Limitations**:
- Ratchets must be stored (disk space)
- 30-day window (configurable via RATCHET_EXPIRY)
- Sender must generate and announce ratchets

**Best Practices**:
- Rotate ratchets regularly (include in periodic announces)
- Clean expired ratchets periodically
- Consider ratchet-enforced decryption for high-security

---

### Encryption Strength

**Algorithms**:
- X25519: ~128-bit security level
- Ed25519: ~128-bit security level
- AES-128: 128-bit security level
- HMAC-SHA256: 256-bit authentication
- SHA-256: 256-bit collision resistance

**Threat Model**:
- Protects against eavesdropping (ECDH + AES)
- Protects against tampering (HMAC)
- Protects against impersonation (Ed25519 signatures)
- Protects against replay (random ephemeral keys)
- Mitigates long-term compromise (ratchets)

---

### Announce Validation

**Security Checks**:
1. **Signature Verification**: Ed25519 signature must be valid
2. **Destination Hash**: Must match calculated hash
3. **Hash Collision**: Public key must match if destination known
4. **Size Validation**: Public key must be 64 bytes, destination hash 10 bytes

**Attack Resistance**:
- Signature forgery: Prevented by Ed25519 security
- Hash collision: Extremely unlikely (2^80 combinations)
- Replay attacks: Prevented by random_hash and timestamps
- Man-in-the-middle: Prevented by signature validation

---

### Known Attack Vectors

**Timing Attacks**:
- HMAC verification: Use constant-time comparison
- Ratchet iteration: Consider timing leak (sequential tries)
- Mitigation: Use crypto module's built-in constant-time operations

**Side-Channel Attacks**:
- Key operations in native crypto module (protected)
- Avoid exposing key material in logs
- Clear sensitive buffers after use

**Denial of Service**:
- Announce flooding: Rate limit announce processing
- Ratchet storage: Enforce expiry and size limits
- Decryption attempts: Limit number of ratchets tried

---

## Performance Characteristics

### Key Generation
- **X25519**: ~1-2ms per key pair
- **Ed25519**: ~1-2ms per key pair
- **Identity Creation**: ~2-5ms total

### Encryption
- **Ephemeral Key**: ~1-2ms
- **ECDH**: ~0.5-1ms
- **HKDF**: ~0.1-0.2ms
- **AES-128-CBC**: ~0.1ms per KB
- **HMAC-SHA256**: ~0.1ms per KB
- **Total**: ~2-4ms + data size overhead

### Decryption
- **Single Attempt**: ~0.5-1ms (ECDH + HKDF + decrypt)
- **Three Ratchets**: ~1.5-3ms (sequential tries)
- **Identity Fallback**: +0.5-1ms
- **Total**: ~2-5ms depending on ratchet count

### Signatures
- **Sign**: ~0.1-0.3ms
- **Verify**: ~0.3-0.5ms

### Storage Operations
- **Save Known Destinations**: ~10-100ms for 1000 entries
- **Load Known Destinations**: ~10-50ms for 1000 entries
- **Store Single Ratchet**: ~1-5ms (async)
- **Load Single Ratchet**: ~1-3ms

### Memory Usage
- **Identity Instance**: ~2-3 KB
- **Known Destination**: ~200-300 bytes per entry
- **Known Ratchet**: ~50-100 bytes per entry
- **1000 Destinations**: ~200-300 KB
- **100 Ratchets**: ~5-10 KB

### Optimization Tips

**Encryption**:
```typescript
// Reuse identity for multiple encryptions
const ciphertext1 = recipientIdentity.encrypt(data1);
const ciphertext2 = recipientIdentity.encrypt(data2);
```

**Decryption**:
```typescript
// Limit ratchet count for faster decryption
const recentRatchets = ratchets.slice(-3); // Last 3 ratchets
const plaintext = identity.decrypt(ciphertext, recentRatchets);
```

**Storage**:
```typescript
// Batch persist on shutdown instead of per-operation
process.on('exit', async () => {
  await Identity.persistData();
});
```

**Ratchet Cleanup**:
```typescript
// Schedule periodic cleanup instead of per-access
setInterval(() => {
  Identity._cleanRatchets();
}, 24 * 60 * 60 * 1000); // Daily
```

---

## Appendix: Constants Reference

```typescript
// Curves and algorithms
Identity.CURVE = "Curve25519"

// Key sizes (bits)
Identity.KEYSIZE = 512
const RATCHETSIZE = 256

// Key sizes (bytes)
Identity.KEYSIZE_BYTES = 64  // 512 / 8
const RATCHET_BYTES = 32     // 256 / 8

// Hash sizes
const TRUNCATED_HASH_BYTES = 10  // Identity hash
const NAME_HASH_BYTES = 8        // Name hash (ratchet ID)
const SIG_BYTES = 64             // Ed25519 signature

// Derived key length
const DERIVED_KEY_LENGTH = 32    // HKDF output (AES-128 + HMAC-SHA256)

// Expiry times
Identity.RATCHET_EXPIRY = 2592000  // 30 days in seconds
```

---

## Appendix: Error Messages

### Validation Errors
- `"Encryption failed because identity does not hold a public key"`
- `"Decryption failed because identity does not hold a private key"`
- `"Signing failed because identity does not hold a private key"`
- `"Signature validation failed because identity does not hold a public key"`
- `"Decryption failed because the token size was invalid."`

### Storage Errors
- `"Error loading identity from <path>: <error>"`
- `"Error while saving identity to <path>"`
- `"Could not load known destinations: <error>"`
- `"Could not persist known destinations: <error>"`
- `"Could not persist ratchet for <dest_hash> to storage."`
- `"Already saving known destinations, skipping concurrent save request."`

### Cryptographic Errors
- `"Decryption failed: <error>"`
- `"Token decryption failed: <error>"`

### Announce Validation Errors
- `"Received invalid announce for <dest_hash>: Invalid signature."`
- `"Received invalid announce for <dest_hash>: Destination mismatch."`
- `"Can't remember destination <dest_hash>, the public key size of <size> is not valid."`
- `"Can't remember destination, the destination hash size of <size> is not valid. Expected 10 bytes."`
- `"Received announce with valid signature and destination hash, but announced public key does not match already known public key."`
- `"This may indicate an attempt to modify network paths, or a random hash collision. The announce was rejected."`

### Ratchet Errors
- `"An error occurred while loading ratchet data for <dest_hash>."`
- `"Corrupted ratchet data while reading <path>, removing file"`
- `"Could not remember ratchet: <error>"`
- `"An error occurred while cleaning ratchets, in the processing of <path>."`
