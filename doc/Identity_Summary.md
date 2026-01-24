# Identity System Summary

## Overview
The Identity system provides cryptographic identity management for Reticulum networks. It handles key generation, encryption/decryption, digital signatures, announce validation, and forward-secret key exchange through ratchets.

## Main Purpose

- **Cryptographic Identity**: Generate and manage X25519 (encryption) and Ed25519 (signing) key pairs
- **Message Encryption**: Encrypt messages using ECDH key exchange with ephemeral keys
- **Message Decryption**: Decrypt messages with ratchet fallback for forward secrecy
- **Digital Signatures**: Sign and verify messages using Ed25519
- **Announce Validation**: Validate destination announcements and public keys
- **Ratchet Management**: Store and manage ephemeral forward-secret keys
- **Identity Storage**: Persist known destinations and ratchets to disk
- **Identity Recall**: Retrieve previously seen identities by destination or identity hash

![Architecture](Identity_Summary_architecture.png)

## Main Integrations

### 1. Cryptography Module
Identity relies heavily on the Cryptography module for:
- **Key Generation**: X25519 and Ed25519 key pair generation
- **ECDH**: Diffie-Hellman key exchange for shared secrets
- **HKDF**: Key derivation from shared secrets
- **Hashing**: SHA-256 full hash and truncated hash (10 bytes)
- **Token**: Authenticated encryption (AES-128-CBC + HMAC-SHA256)

### 2. Packet System
Identity validates and processes announce packets:
- **validateAnnounce()**: Validates packet signatures and destination hashes
- **Announce Context Flag**: Indicates presence of new ratchet
- **Proof Generation**: Creates cryptographic proofs for packets

### 3. Transport Layer
Identity integrates with Transport for:
- **Destination Lookup**: Searches Transport.destinations for local destinations
- **Shared Instance**: Checks if connected to shared instance (affects persistence)
- **Persistence Coordination**: Defers storage operations when connected to shared instance

### 4. Destination System
Identity is used by Destination for:
- **Identity Association**: Each Destination has an associated Identity
- **Encryption**: Destination uses Identity to encrypt outgoing data
- **Decryption**: Destination uses Identity to decrypt incoming data
- **Announce Generation**: Destination uses Identity to sign announces

### 5. Reticulum Core
Identity coordinates with Reticulum for:
- **Storage Path**: Uses Reticulum.storagepath for known_destinations and ratchets
- **Implicit Proof**: Checks shouldUseImplicitProof() setting
- **Exit Handler**: Persists data on application exit

## Main Components

### 1. Key Material (Instance Properties)

**Private Keys**:
- `prv`: X25519 private key (crypto.KeyObject) for ECDH encryption
- `prvBytes`: X25519 private key bytes (32 bytes)
- `sigPrv`: Ed25519 private key (crypto.KeyObject) for signing
- `sigPrvBytes`: Ed25519 private key bytes (32 bytes)

**Public Keys**:
- `pub`: X25519 public key (crypto.KeyObject)
- `pubBytes`: X25519 public key bytes (32 bytes)
- `sigPub`: Ed25519 public key (crypto.KeyObject)
- `sigPubBytes`: Ed25519 public key bytes (32 bytes)

**Identity Hash**:
- `hash`: Truncated SHA-256 hash of concatenated public keys (10 bytes)
- `hexhash`: Hex string representation of identity hash

**Application Data**:
- `appData`: Optional application-specific data associated with identity

### 2. Static Storage

**Known Destinations** (`knownDestinations: Map<string, [number, Buffer, Buffer, Buffer | undefined]>`):
- Key: Destination hash (hex string)
- Value: `[timestamp, packet_hash, public_key, app_data]`
- Persisted to `known_destinations` file as MessagePack
- Loaded on startup, saved on exit or persist request

**Known Ratchets** (`knownRatchets: Map<string, Buffer>`):
- Key: Destination hash (hex string)
- Value: Ratchet private key bytes (32 bytes)
- In-memory cache for fast access
- Persisted individually to `ratchets/<dest_hash>` files

**Saving Flag**:
- `savingKnownDestinations`: Prevents concurrent saves

### 3. Ratchet System

![Ratchet Lifecycle](Identity_Summary_ratchet_lifecycle.png)

**Purpose**: Forward secrecy through ephemeral X25519 keys

**Key Properties**:
- `RATCHETSIZE`: 256 bits (32 bytes)
- `RATCHET_EXPIRY`: 30 days (2,592,000 seconds)

**Operations**:
- `_generateRatchet()`: Creates new random X25519 private key
- `_rememberRatchet()`: Stores ratchet in memory and triggers async disk write
- `_storeRatchet()`: Persists ratchet to disk with timestamp
- `getRatchet()`: Retrieves ratchet from memory or disk
- `_cleanRatchets()`: Removes expired or corrupted ratchet files
- `currentRatchetId()`: Returns ratchet ID (hash of public key, first 8 bytes)
- `_getRatchetId()`: Calculates ratchet ID from public key bytes
- `_ratchetPublicBytes()`: Converts ratchet private key to public key

**Storage Format** (MessagePack):
```typescript
{
  ratchet: Buffer,      // 32-byte private key
  received: number      // Unix timestamp (seconds)
}
```

**File Location**: `<storagepath>/ratchets/<dest_hash_hex>`

### 4. Key Generation

![Key Generation](Identity_Summary_key_generation.png)

**Constructor**: `new Identity(createKeys: boolean = true)`
- If `createKeys=true`: Generates new key pairs automatically
- If `createKeys=false`: Creates empty Identity for loading existing keys

**createKeys()**:
1. Generate X25519 key pair for encryption (ECDH)
2. Store private and public keys (KeyObject and bytes)
3. Generate Ed25519 key pair for signing
4. Store private and public keys (KeyObject and bytes)
5. Calculate identity hash (truncated SHA-256 of concatenated public keys)

### 5. Encryption/Decryption

![Encryption Flow](Identity_Summary_encryption_flow.png)

**Encryption**: `encrypt(plaintext: Buffer, ratchet?: Buffer): Buffer`
1. Generate ephemeral X25519 key pair
2. Perform ECDH with ratchet (if provided) or identity public key
3. Derive encryption key using HKDF (salt=identity hash)
4. Create Token and encrypt plaintext (AES-128-CBC + HMAC-SHA256)
5. Return `[ephemeral_public_key (32 bytes)][IV (16 bytes)][ciphertext][HMAC (32 bytes)]`

![Decryption Flow](Identity_Summary_decryption_flow.png)

**Decryption**: `decrypt(ciphertext: Buffer, ratchets?: Buffer[], enforceRatchets?: boolean): Buffer | undefined`
1. Validate token size (must be > 32 bytes)
2. Extract ephemeral public key (first 32 bytes) and ciphertext (remaining bytes)
3. **Try ratchets first** (if provided):
   - For each ratchet: Perform ECDH(ratchet_prv, ephemeral_pub)
   - Derive key using HKDF, attempt decryption
   - If successful: Set `latestRatchetId` and return plaintext
4. **Fallback to identity key** (if `enforceRatchets=false`):
   - Perform ECDH(identity_prv, ephemeral_pub)
   - Derive key using HKDF, attempt decryption
   - Clear `latestRatchetId` if successful
5. Return plaintext or undefined

### 6. Signing and Verification

![Message Signing](Identity_Summary_signing.png)

![Signature Verification](Identity_Summary_verification.png)

**Signing**: `sign(message: Buffer): Buffer`
- Uses Ed25519 signing private key (`sigPrv`)
- Returns 64-byte signature
- Throws error if no private key available

**Verification**: `validate(signature: Buffer, message: Buffer): boolean`
- Uses Ed25519 public key (`sigPub`)
- Returns true if signature is valid
- Returns false if verification fails or no public key available
- Throws error if no public key loaded

### 7. Announce Validation

![Announce Validation](Identity_Summary_announce_validation.png)

**validateAnnounce()**: Static method to validate announce packets

**Packet Structure**:
- **Base**: `[public_key (64 bytes)][name_hash (8 bytes)][random_hash (10 bytes)][signature (64 bytes)][app_data]`
- **With Ratchet** (context flag SET): Insert `[ratchet (32 bytes)]` before signature

**Validation Process**:
1. Check packet type is ANNOUNCE
2. Extract public key, name hash, random hash, signature, app data
3. If context flag SET: Extract ratchet (32 bytes)
4. Build signed data: `[dest_hash, public_key, name_hash, random_hash, ratchet, app_data]`
5. Create Identity from public key
6. Verify signature against signed data
7. If `onlyValidateSignature=true`: Return result
8. Calculate expected destination hash: `truncatedHash(name_hash + identity_hash)`
9. Verify `dest_hash == expected_hash`
10. Check for hash collision (if destination already known, public key must match)
11. Remember destination: `remember(packet_hash, dest_hash, public_key, app_data)`
12. If ratchet present: `_rememberRatchet(dest_hash, ratchet)`
13. Return true

**Security Checks**:
- Invalid signature → Log debug, return false
- Destination mismatch → Log debug, return false
- Hash collision → Log critical, return false

### 8. Remember and Recall

![Remember Destination](Identity_Summary_remember.png)

![Recall Destination](Identity_Summary_recall.png)

**remember()**: Static method to store destination identity
```typescript
static remember(
  packetHash: Buffer,
  destinationHash: Buffer,
  publicKey: Buffer,
  appData?: Buffer
): void
```
- Validates public key size (64 bytes)
- Validates destination hash size (10 bytes)
- Stores in `knownDestinations` map
- Key: destination hash (hex string)
- Value: `[timestamp, packet_hash, public_key, app_data]`

**recall()**: Static method to retrieve stored identity
```typescript
static recall(
  targetHash: Buffer,
  fromIdentityHash: boolean = false
): Identity | undefined
```
- If `fromIdentityHash=true`: Search by identity hash (calculate from public key)
- If `fromIdentityHash=false`: Search by destination hash
- Creates new Identity instance and loads public key
- Returns undefined if not found

**recallAppData()**: Static method to retrieve app data
```typescript
static recallAppData(destinationHash: Buffer): Buffer | undefined
```
- Returns app data for destination hash
- Returns undefined if destination not known

## Key Workflows

### 1. Creating New Identity

![Identity Lifecycle](Identity_Summary_identity_lifecycle.png)

**Process**:
1. `new Identity(true)` - Create with key generation
2. Generate X25519 key pair (ECDH encryption)
3. Generate Ed25519 key pair (signatures)
4. Calculate identity hash (truncated SHA-256 of public keys)
5. Identity ready for use

### 2. Saving and Loading Identity

**Save to File**:
1. `identity.toFile(path)` - Save private key
2. Concatenate `[prv_bytes (32)][sig_prv_bytes (32)]` = 64 bytes
3. Write to file
4. Return true on success, false on error

**Load from File**:
1. `Identity.fromFile(path)` - Static factory method
2. Read 64 bytes from file
3. Split into X25519 private (first 32) and Ed25519 private (last 32)
4. Load private keys, derive public keys
5. Calculate identity hash
6. Return Identity instance or undefined

**Load from Bytes**:
1. `Identity.fromBytes(bytes)` - Static factory method
2. Follow same process as fromFile
3. Return Identity instance or undefined

### 3. Message Encryption

![Key Derivation](Identity_Summary_key_derivation.png)

**Process**:
1. Call `identity.encrypt(plaintext, ratchet?)`
2. Generate ephemeral X25519 key pair
3. Choose peer public key (ratchet if provided, else identity public key)
4. Perform ECDH: `shared_secret = DH(ephemeral_prv, peer_pub)`
5. Derive key: `derived_key = HKDF-SHA256(shared_secret, salt=identity_hash, info=empty)`
6. Create Token with derived key
7. Encrypt: Generate random IV, AES-128-CBC encrypt, calculate HMAC-SHA256
8. Return `[ephemeral_pub (32)][IV (16)][ciphertext][HMAC (32)]`

### 4. Message Decryption with Ratchet Fallback

**Process**:
1. Call `identity.decrypt(ciphertext, ratchets?, enforceRatchets?)`
2. Validate token size (> 32 bytes)
3. Extract ephemeral public key (first 32 bytes)
4. Extract encrypted data (remaining bytes)
5. **Try each ratchet**:
   - Perform ECDH: `shared_secret = DH(ratchet_prv, ephemeral_pub)`
   - Derive key: `HKDF-SHA256(shared_secret, salt=identity_hash)`
   - Attempt decryption with Token
   - If success: Set ratchet ID and return plaintext
6. **Fallback to identity key** (if not enforcing ratchets):
   - Perform ECDH: `shared_secret = DH(identity_prv, ephemeral_pub)`
   - Derive key and attempt decryption
   - If success: Clear ratchet ID and return plaintext
7. Return plaintext or undefined

### 5. Validating Announces

**Process**:
1. Call `Identity.validateAnnounce(packet, onlyValidateSignature?)`
2. Check packet type is ANNOUNCE
3. Parse packet data based on context flag:
   - Context flag SET: Ratchet included (32 bytes)
   - Context flag UNSET: No ratchet
4. Extract: public_key, name_hash, random_hash, signature, app_data, ratchet (if present)
5. Build signed data: `[dest_hash, pub_key, name_hash, random_hash, ratchet, app_data]`
6. Create Identity from public key
7. Verify signature
8. If only validating signature: Return result
9. Calculate expected hash: `truncatedHash(name_hash + identity_hash)`
10. Verify destination hash matches
11. Check for hash collision (public key must match if destination known)
12. Remember destination
13. If ratchet present: Remember ratchet
14. Return true

### 6. Generating Cryptographic Proofs

![Proof Generation](Identity_Summary_proof_generation.png)

**Process**:
1. Call `identity.prove(packet, destination?)`
2. Sign packet hash: `signature = sign(packet.packetHash)`
3. Build proof data:
   - If implicit proof: `proof_data = signature` (64 bytes)
   - If explicit proof: `proof_data = packet_hash + signature` (74 bytes)
4. Create destination (use provided or create ProofDestination)
5. Create proof packet (type=PROOF, context=NONE, transport=BROADCAST)
6. Send proof packet
7. Handle send errors (log but don't throw)

### 7. Ratchet Management

**Generating Ratchet**:
1. Call `Identity._generateRatchet()`
2. Generate X25519 key pair
3. Return private key bytes (32 bytes)

**Storing Ratchet**:
1. Call `_rememberRatchet(dest_hash, ratchet)`
2. Check if ratchet already known (skip duplicate)
3. Store in `knownRatchets` map
4. If not connected to shared instance: Async `_storeRatchet()`
5. Create ratchet data: `{ratchet, received: timestamp}`
6. Encode as MessagePack
7. Atomic write: Write to `.out` temp file, rename to final path
8. Handle errors (log but don't throw)

**Retrieving Ratchet**:
1. Call `Identity.getRatchet(dest_hash)`
2. Check in-memory `knownRatchets` map
3. If not found: Try loading from disk (`ratchets/<dest_hash>`)
4. Validate: Check expiry (< 30 days old) and size (32 bytes)
5. If valid: Store in memory and return
6. If invalid/expired: Return undefined

**Cleaning Ratchets**:
1. Call `Identity._cleanRatchets()`
2. List files in `ratchets/` directory
3. For each file:
   - Try to decode MessagePack
   - Check if corrupted (invalid format) → Delete
   - Check if expired (received + 30 days < now) → Delete
4. Handle errors per-file (log but continue)

### 8. Storage Persistence

![Save Known Destinations](Identity_Summary_save_known_destinations.png)

![Load Known Destinations](Identity_Summary_load_known_destinations.png)

![Store Ratchet](Identity_Summary_store_ratchet.png)

![Clean Ratchets](Identity_Summary_clean_ratchets.png)

**Saving Known Destinations**:
1. Call `Identity.saveKnownDestinations()` (private, async)
2. Check `savingKnownDestinations` flag (prevent concurrent saves)
3. Set flag to true
4. Load existing `known_destinations` file (MessagePack)
5. Merge with in-memory `knownDestinations` map
6. Encode merged data as MessagePack
7. Write to disk
8. Log timing information
9. Clear flag
10. Handle errors (log but don't throw)

**Loading Known Destinations**:
1. Call `Identity.load_known_destinations()` (static)
2. Check if `known_destinations` file exists
3. Read and decode MessagePack
4. Validate destination hash lengths (20 hex chars = 10 bytes)
5. Populate `knownDestinations` map
6. Handle errors (log, file will be recreated on exit)

**Exit Handler**:
1. Call `Identity.exit_handler()` (async)
2. Call `persistData()`
3. If not connected to shared instance: Save known destinations
4. Returns promise for cleanup completion

## Data Structures

### Known Destination Entry
| Field | Type | Description |
|-------|------|-------------|
| Key | `string` | Destination hash (hex string, 20 chars) |
| Timestamp | `number` | Unix timestamp when destination was remembered (seconds) |
| Packet Hash | `Buffer` | Hash of announce packet (variable length) |
| Public Key | `Buffer` | 64-byte concatenated public key (X25519 + Ed25519) |
| App Data | `Buffer \| undefined` | Optional application-specific data |

### Ratchet Entry (In-Memory)
| Field | Type | Description |
|-------|------|-------------|
| Key | `string` | Destination hash (hex string, 20 chars) |
| Ratchet | `Buffer` | 32-byte X25519 private key |

### Ratchet Entry (On-Disk)
| Field | Type | Description |
|-------|------|-------------|
| ratchet | `Buffer` | 32-byte X25519 private key |
| received | `number` | Unix timestamp when ratchet was received (seconds) |

### Identity Keys
| Property | Type | Size | Purpose |
|----------|------|------|---------|
| `prv` | `crypto.KeyObject` | - | X25519 private key (ECDH) |
| `prvBytes` | `Buffer` | 32 bytes | X25519 private key bytes |
| `pub` | `crypto.KeyObject` | - | X25519 public key (ECDH) |
| `pubBytes` | `Buffer` | 32 bytes | X25519 public key bytes |
| `sigPrv` | `crypto.KeyObject` | - | Ed25519 private key (signing) |
| `sigPrvBytes` | `Buffer` | 32 bytes | Ed25519 private key bytes |
| `sigPub` | `crypto.KeyObject` | - | Ed25519 public key (verification) |
| `sigPubBytes` | `Buffer` | 32 bytes | Ed25519 public key bytes |
| `hash` | `Buffer` | 10 bytes | Truncated SHA-256 hash of public keys |
| `hexhash` | `string` | 20 chars | Hex string of identity hash |
| `appData` | `Buffer \| undefined` | Variable | Application-specific data |

### Ciphertext Token Format
| Component | Size | Description |
|-----------|------|-------------|
| Ephemeral Public Key | 32 bytes | X25519 public key for ECDH |
| IV | 16 bytes | Random initialization vector |
| Ciphertext | Variable | AES-128-CBC encrypted data |
| HMAC | 32 bytes | HMAC-SHA256 authentication tag |

### Announce Packet Structure
**Without Ratchet** (context flag UNSET):
| Component | Size | Description |
|-----------|------|-------------|
| Public Key | 64 bytes | X25519 (32) + Ed25519 (32) |
| Name Hash | 8 bytes | Hash of destination name |
| Random Hash | 10 bytes | Random data for entropy |
| Signature | 64 bytes | Ed25519 signature |
| App Data | Variable | Optional application data |

**With Ratchet** (context flag SET):
| Component | Size | Description |
|-----------|------|-------------|
| Public Key | 64 bytes | X25519 (32) + Ed25519 (32) |
| Name Hash | 8 bytes | Hash of destination name |
| Random Hash | 10 bytes | Random data for entropy |
| **Ratchet** | **32 bytes** | **X25519 ephemeral private key** |
| Signature | 64 bytes | Ed25519 signature |
| App Data | Variable | Optional application data |

## Performance Characteristics

### Key Generation
- **X25519**: ~1-2ms per key pair (native crypto module)
- **Ed25519**: ~1-2ms per key pair (native crypto module)
- **Total Identity Creation**: ~2-5ms

### Encryption
- **ECDH**: ~0.5-1ms (X25519 key exchange)
- **HKDF**: ~0.1-0.2ms (key derivation)
- **AES-128-CBC**: ~0.1ms per KB
- **HMAC-SHA256**: ~0.1ms per KB
- **Ephemeral Key Generation**: ~1-2ms
- **Total**: ~2-4ms + encryption time

### Decryption
- **Single Ratchet**: ~0.5-1ms (ECDH + HKDF + decrypt)
- **Ratchet Fallback** (3 ratchets): ~1.5-3ms
- **Identity Key Fallback**: +0.5-1ms
- **Total**: ~2-5ms depending on ratchet count

### Signing
- **Ed25519 Sign**: ~0.1-0.3ms per signature

### Verification
- **Ed25519 Verify**: ~0.3-0.5ms per verification

### Storage Operations
- **Save Known Destinations**: ~10-100ms for 1000 destinations (MessagePack encoding + disk write)
- **Load Known Destinations**: ~10-50ms for 1000 destinations (disk read + MessagePack decoding)
- **Store Single Ratchet**: ~1-5ms (async, non-blocking)
- **Load Single Ratchet**: ~1-3ms (file read + decode)

### Memory Usage
- **Identity Instance**: ~2-3 KB (with all keys loaded)
- **Known Destinations**: ~200-300 bytes per entry (includes keys and metadata)
- **Known Ratchets**: ~50-100 bytes per entry (in-memory cache)
- **1000 Destinations**: ~200-300 KB
- **100 Ratchets**: ~5-10 KB

### Ratchet Cleanup
- **Scan 100 Ratchets**: ~50-100ms (file stat + decode check)
- **Delete Expired**: ~1-2ms per file

## Error Handling

![Error Handling Overview](Identity_Summary_error_handling_overview.png)

The Identity system handles errors across four main categories:

### Validation Errors

![Validation Errors](Identity_Summary_error_validation.png)

**No Public Key for Encryption**:
- Throws: `"Encryption failed because identity does not hold a public key"`
- Cause: Attempting to encrypt without loading public key
- Resolution: Ensure identity is properly initialized or public key is loaded

**No Private Key for Decryption**:
- Throws: `"Decryption failed because identity does not hold a private key"`
- Cause: Attempting to decrypt without loading private key
- Resolution: Load private key with `loadPrivateKey()` or `fromFile()`

**Invalid Token Size**:
- Logs: `"Decryption failed because the token size was invalid."` (DEBUG)
- Returns: `undefined`
- Cause: Ciphertext token is too small (≤ 32 bytes)
- Resolution: Check encryption process, ensure complete token

**No Signing Key**:
- Throws: `"Signing failed because identity does not hold a private key"`
- Cause: Attempting to sign without signing private key
- Resolution: Ensure identity has signing private key loaded

**No Verification Key**:
- Throws: `"Signature validation failed because identity does not hold a public key"`
- Cause: Attempting to verify without signing public key
- Resolution: Load public key before verification

### File Operation Errors

![File Operation Errors](Identity_Summary_error_file_operations.png)

**File Read/Write Error**:
- Logs: `"Error loading identity from <path>: <error>"` (ERROR)
- Returns: `false`
- Cause: File doesn't exist, permissions, corruption
- Resolution: Check file path, permissions, disk space

**Save Identity Error**:
- Logs: `"Error while saving identity to <path>"` (ERROR)
- Returns: `false`
- Cause: Disk full, permissions, path invalid
- Resolution: Check disk space, permissions, directory exists

### Storage Persistence Errors

**Known Destinations Load Error**:
- Logs: `"Could not load known destinations: <error>"` (WARNING)
- Behavior: File will be recreated on exit
- Cause: Corruption, invalid MessagePack, incompatible format
- Resolution: Delete corrupted file (will be regenerated)

**Known Destinations Save Error**:
- Logs: `"Could not persist known destinations: <error>"` (WARNING)
- Behavior: Data remains in memory, will retry on next persist
- Cause: Disk full, permissions
- Resolution: Check disk space and permissions

**Ratchet Store Error**:
- Logs: `"Could not persist ratchet for <dest_hash> to storage."` (ERROR)
- Behavior: Ratchet remains in memory but not persisted
- Cause: Disk full, permissions, directory doesn't exist
- Resolution: Check disk space, ensure ratchets directory exists

**Concurrent Save Detected**:
- Logs: `"Already saving known destinations, skipping concurrent save request."` (WARNING)
- Behavior: Skip this save attempt
- Cause: Multiple save requests in quick succession
- Resolution: Normal behavior, data will be saved by first request

### Cryptographic Errors

![Cryptographic Errors](Identity_Summary_error_cryptographic.png)

**Decryption Failed**:
- Logs: `"Decryption failed: <error>"` (DEBUG)
- Returns: `undefined`
- Cause: Wrong key, corrupted ciphertext, tampered HMAC
- Resolution: Check key material, verify sender identity

**Token Decryption Failed**:
- Logs: `"Token decryption failed: <error>"` (EXTREME)
- Returns: `undefined`
- Cause: HMAC verification failed, invalid IV, corrupted data
- Resolution: Verify data integrity, check encryption process

**Signature Verification Failed**:
- Returns: `false`
- Cause: Invalid signature, wrong public key, message tampered
- Resolution: Check public key, verify message integrity

### Announce Validation Errors

![Announce Validation Errors](Identity_Summary_error_announce_validation.png)

**Invalid Signature**:
- Logs: `"Received invalid announce for <dest_hash>: Invalid signature."` (DEBUG)
- Returns: `false`
- Cause: Signature doesn't match, wrong public key
- Resolution: Ignore announce, may be attack or corruption

**Destination Mismatch**:
- Logs: `"Received invalid announce for <dest_hash>: Destination mismatch."` (DEBUG)
- Returns: `false`
- Cause: Calculated destination hash doesn't match packet destination
- Resolution: Ignore announce, likely attack or corruption

**Hash Collision Detected**:
- Logs: `"Received announce with valid signature and destination hash, but announced public key does not match already known public key."` (CRITICAL)
- Logs: `"This may indicate an attempt to modify network paths, or a random hash collision. The announce was rejected."` (CRITICAL)
- Returns: `false`
- Cause: Same destination hash with different public key (extremely rare)
- Resolution: Reject announce, investigate potential attack

**Invalid Public Key Size**:
- Throws: `TypeError` with message `"Can't remember destination <dest_hash>, the public key size of <size> is not valid."`
- Cause: Public key is not 64 bytes
- Resolution: Check announce packet structure

**Invalid Destination Hash Size**:
- Throws: `TypeError` with message `"Can't remember destination, the destination hash size of <size> is not valid. Expected 10 bytes."`
- Cause: Destination hash is not 10 bytes
- Resolution: Check announce packet structure

### Ratchet Errors

**Ratchet Load Error**:
- Logs: `"An error occurred while loading ratchet data for <dest_hash>."` (ERROR)
- Logs: Exception message
- Returns: `undefined`
- Cause: Corrupted file, invalid format
- Resolution: Ratchet will be ignored, may trigger new announce

**Corrupted Ratchet Data**:
- Logs: `"Corrupted ratchet data while reading <path>, removing file"` (ERROR)
- Behavior: File deleted during cleanup
- Cause: Invalid MessagePack, incomplete write
- Resolution: File removed automatically, new ratchet will be generated

**Ratchet Remember Error**:
- Logs: `"Could not remember ratchet: <error>"` (ERROR)
- Logs: Exception details
- Behavior: Ratchet not stored
- Cause: Storage error, validation error
- Resolution: Check logs for root cause

**Clean Ratchets Error**:
- Logs: `"An error occurred while cleaning ratchets, in the processing of <path>."` (ERROR)
- Logs: Exception message
- Behavior: Continue with next file
- Cause: File access error, decode error
- Resolution: Check individual file, may be locked or corrupted

## Implemented Features

### Core Identity
- [x] Key generation (X25519 + Ed25519)
- [x] Private key storage and loading
- [x] Public key storage and loading
- [x] Identity hash calculation (truncated SHA-256)
- [x] Identity to/from file
- [x] Identity to/from bytes

### Encryption/Decryption
- [x] Message encryption with ECDH + HKDF + AES-128-CBC
- [x] Ephemeral key generation for encryption
- [x] Message decryption with ratchet fallback
- [x] Enforce ratchets mode (no identity key fallback)
- [x] Ratchet ID tracking during decryption
- [x] Authenticated encryption with HMAC-SHA256

### Signing/Verification
- [x] Ed25519 digital signatures
- [x] Signature verification
- [x] Proof generation for packets
- [x] Implicit proof support

### Ratchet System
- [x] Forward-secret ratchet generation
- [x] Ratchet storage (memory + disk)
- [x] Ratchet retrieval with expiry check
- [x] Ratchet cleanup (30-day expiry)
- [x] Ratchet ID calculation
- [x] Multiple ratchet fallback during decryption

### Announce Validation
- [x] Announce packet validation
- [x] Signature verification
- [x] Destination hash verification
- [x] Hash collision detection
- [x] Ratchet extraction from announces
- [x] App data extraction
- [x] Context flag handling (with/without ratchet)

### Identity Storage
- [x] Remember destinations (timestamp, packet hash, public key, app data)
- [x] Recall destinations by destination hash
- [x] Recall destinations by identity hash
- [x] Recall app data
- [x] Persist known destinations to disk (MessagePack)
- [x] Load known destinations from disk
- [x] Concurrent save prevention
- [x] Exit handler for cleanup

### Key Derivation
- [x] HKDF-SHA256 for key derivation
- [x] Identity hash as salt
- [x] Empty context (compatible with Python implementation)
- [x] Derived key length (32 bytes for AES-128)

### Error Handling
- [x] Validation errors with exceptions
- [x] Decryption failures return undefined
- [x] File operation error logging
- [x] Cryptographic error handling
- [x] Announce validation error logging
- [x] Ratchet error handling
- [x] Storage error recovery

### Integration
- [x] Transport integration (destination lookup, shared instance check)
- [x] Packet integration (announce validation, proof generation)
- [x] Destination integration (used by Destination for crypto operations)
- [x] Reticulum integration (storage path, implicit proof, exit handler)

## Future Considerations

### Performance Optimizations
- [ ] Batch ratchet cleanup (scheduled job vs on-demand)
- [ ] LRU cache for known destinations (limit memory usage)
- [ ] Incremental storage updates (avoid full serialize/deserialize)
- [ ] Parallel ratchet decryption attempts (Promise.race)
- [ ] Key object caching (reduce repeated key conversions)

### Security Enhancements
- [ ] Key rotation support (periodic identity key refresh)
- [ ] Ratchet chain tracking (prevent replay attacks)
- [ ] Audit logging for cryptographic operations
- [ ] Rate limiting for announce validation
- [ ] Entropy source validation (CSPRNG verification)
- [ ] Timing attack mitigations (constant-time comparisons)

### Feature Additions
- [ ] Multi-device identity sharing (encrypted key sync)
- [ ] Identity recovery mechanisms (seed phrases, backup codes)
- [ ] Key derivation paths (HD wallet-style key generation)
- [ ] Revocation certificates (announce identity compromise)
- [ ] Identity delegation (temporary sub-identities)
- [ ] Group identities (multi-signature schemes)

### Storage Improvements
- [ ] SQLite backend option (faster queries, better concurrency)
- [ ] Compression for stored data (reduce disk usage)
- [ ] Incremental saves (delta updates vs full rewrites)
- [ ] Storage migration tools (upgrade formats)
- [ ] Configurable expiry times (per-destination ratchet expiry)
- [ ] Backup/restore functionality

### Compatibility
- [ ] Key format versioning (support future crypto algorithms)
- [ ] Migration from Python Reticulum format
- [ ] Export to other identity formats (PEM, JWK)
- [ ] Hardware security module (HSM) integration
- [ ] Platform-specific key storage (Keychain, Credential Manager)

### Observability
- [ ] Metrics collection (encryption/decryption counts, timings)
- [ ] Event emissions (identity created, ratchet used, announce validated)
- [ ] Debug mode (detailed cryptographic operation logging)
- [ ] Performance profiling hooks
- [ ] Storage statistics (destination count, ratchet count, disk usage)

### API Improvements
- [ ] Promise-based async methods (vs callback-based)
- [ ] Streaming encryption/decryption (large messages)
- [ ] Batch operations (encrypt/decrypt multiple messages)
- [ ] Identity comparison methods (equals, matches)
- [ ] Key export with password protection
- [ ] Fluent API for chaining operations
