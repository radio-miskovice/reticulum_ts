# Cryptography API Reference

**Module**: `Cryptography.ts`  
**Version**: Cryptographic utilities for Reticulum  
**Lines of Code**: 401  
**Last Updated**: January 2026

## Table of Contents

1. [Overview](#overview)
2. [Quick Start](#quick-start)
3. [Constants](#constants)
4. [Functions](#functions)
5. [Classes](#classes)
6. [Cryptographic Operations](#cryptographic-operations)
7. [Key Management](#key-management)
8. [Token Encryption](#token-encryption)
9. [Usage Examples](#usage-examples)
10. [Security Considerations](#security-considerations)
11. [Performance Characteristics](#performance-characteristics)

---

## Overview

The Cryptography module provides cryptographic primitives and utilities for Reticulum, including:
- **Hashing**: SHA-256 full and truncated hashes
- **Key Derivation**: HKDF (HMAC-based Key Derivation Function)
- **Key Management**: Ed25519 and X25519 key handling
- **Token Encryption**: AES-CBC with HMAC authentication (Fernet-subset)
- **Digital Signatures**: Ed25519 signature operations

**Key Features**:
- **Modern Curves**: Ed25519 (signing) and X25519 (ECDH)
- **Authenticated Encryption**: AES-128/256-CBC + HMAC-SHA256
- **Key Derivation**: HKDF with configurable length and context
- **Truncated Hashes**: 128-bit destination/identity addressing
- **Random Generation**: Cryptographically secure random bytes

**Dependencies**:
- Node.js `crypto` module for AES, HMAC, hashing
- `@noble/curves` for Ed25519 and X25519 operations

---

## Quick Start

### Basic Hashing

```typescript
import { fullHash, truncatedHash, getRandomHash } from './Cryptography';

// Full SHA-256 hash (32 bytes)
const data = Buffer.from('Hello, Reticulum!', 'utf-8');
const hash = fullHash(data);
console.log('Hash:', hash.toString('hex')); // 64 hex chars

// Truncated hash (16 bytes) for identities
const truncated = truncatedHash(data);
console.log('Truncated:', truncated.toString('hex')); // 32 hex chars

// Random hash for temporary identities
const random = getRandomHash();
console.log('Random:', random.toString('hex'));
```

### Key Derivation

```typescript
import { hkdf, DERIVED_KEY_LENGTH } from './Cryptography';

// Derive encryption keys from shared secret
const sharedSecret = Buffer.from(/* ... */);
const salt = Buffer.from('reticulum-v1', 'utf-8');
const context = Buffer.from('link-keys', 'utf-8');

const derivedKeys = hkdf(
  DERIVED_KEY_LENGTH,  // 64 bytes
  sharedSecret,
  salt,
  context
);

const encryptKey = derivedKeys.subarray(0, 32);
const hmacKey = derivedKeys.subarray(32, 64);
```

### Token Encryption

```typescript
import { Token } from './Cryptography';

// Generate random key
const key = Token.generateKey('AES_256_CBC'); // 64 bytes

// Create token instance
const token = new Token(key);

// Encrypt data
const plaintext = Buffer.from('Secret message', 'utf-8');
const encrypted = token.encrypt(plaintext);
console.log('Encrypted size:', encrypted.length); // plaintext + 48 bytes

// Decrypt data
const decrypted = token.decrypt(encrypted);
console.log('Decrypted:', decrypted.toString('utf-8'));
```

### Key Management

```typescript
import {
  loadX25519PrivateKey,
  loadEd25519PrivateKey,
  exportPublicBytes,
  exportPrivateBytes,
  publicKeyFromBytes
} from './Cryptography';
import { randomBytes } from 'crypto';

// Generate Ed25519 signing key
const signingKeyBytes = randomBytes(32);
const signingKey = loadEd25519PrivateKey(signingKeyBytes);
const publicKey = exportPublicBytes(signingKey);

// Load public key from bytes
const loadedPublicKey = publicKeyFromBytes(publicKey, 'Ed25519');

// Generate X25519 encryption key
const encryptKeyBytes = randomBytes(32);
const encryptKey = loadX25519PrivateKey(encryptKeyBytes);
```

---

## Constants

### Hash Lengths

| Constant | Value | Description |
|----------|-------|-------------|
| `HASHLENGTH` | 256 | Full SHA-256 hash length in bits |
| `HASH_BYTES` | 32 | Full hash length in bytes (256/8) |
| `TRUNCATED_HASHLENGTH` | 128 | Truncated hash length in bits |
| `TRUNCATED_HASH_BYTES` | 16 | Truncated hash length in bytes (128/8) |
| `NAME_HASH_LENGTH` | 80 | Name hash length in bits |
| `NAME_HASH_BYTES` | 10 | Name hash length in bytes (80/8) |

**Usage**:
```typescript
import { HASH_BYTES, TRUNCATED_HASH_BYTES } from './Cryptography';

const fullHashBuffer = Buffer.alloc(HASH_BYTES);        // 32 bytes
const identityHashBuffer = Buffer.alloc(TRUNCATED_HASH_BYTES); // 16 bytes
```

---

### Key Sizes

| Constant | Value | Description |
|----------|-------|-------------|
| `KEYSIZE` | 256 | Key size in bits |
| `KEYSIZE_BYTES` | 32 | Key size in bytes (256/8) |
| `SIG_LENGTH` | 512 | Ed25519 signature length in bits |
| `SIG_BYTES` | 64 | Signature length in bytes (512/8) |

**Usage**:
```typescript
import { KEYSIZE_BYTES, SIG_BYTES } from './Cryptography';

const privateKey = randomBytes(KEYSIZE_BYTES);  // 32 bytes
const signature = Buffer.alloc(SIG_BYTES);      // 64 bytes
```

---

### Derived Key Lengths

| Constant | Value | Description |
|----------|-------|-------------|
| `DERIVED_KEY_LENGTH` | 64 | HKDF output length in bytes (512 bits) |
| `DERIVED_KEY_LENGTH_LEGACY` | 32 | Legacy HKDF output (256 bits, backward compat) |

**Usage**:
```typescript
import { hkdf, DERIVED_KEY_LENGTH } from './Cryptography';

const keys = hkdf(DERIVED_KEY_LENGTH, sharedSecret);
// Returns 64 bytes: can split into two 32-byte keys
```

---

### AES Constants

| Constant | Value | Description |
|----------|-------|-------------|
| `AES128_BLOCKSIZE` | 16 | AES block size in bytes (128 bits) |
| `TOKEN_OVERHEAD` | 48 | Token overhead: IV (16) + HMAC (32) |

**Usage**:
```typescript
import { TOKEN_OVERHEAD } from './Cryptography';

const plaintext = Buffer.from('Hello', 'utf-8');
const encrypted = token.encrypt(plaintext);
// encrypted.length = plaintext.length (padded to block) + TOKEN_OVERHEAD
```

---

## Functions

### hkdf()

**Purpose**: HMAC-based Key Derivation Function for deriving keys from shared secrets.

**Signature**:
```typescript
function hkdf(
  length?: number,
  deriveFrom?: Buffer,
  salt?: Buffer,
  context?: Buffer
): Buffer
```

**Parameters**:
| Name | Type | Default | Description |
|------|------|---------|-------------|
| `length` | `number` | 0 | Output key length in bytes |
| `deriveFrom` | `Buffer` | `Buffer.alloc(0)` | Input key material |
| `salt` | `Buffer` | `Buffer.alloc(32, 0)` | Salt value (32-byte zero buffer if empty) |
| `context` | `Buffer` | `Buffer.alloc(0)` | Context and application info |

**Returns**:
- `Buffer`: Derived key of specified length

**Throws**:
- `Error`: If length < 1
- `Error`: If deriveFrom is empty

**Algorithm**:
1. **Extract**: `PRK = HMAC-SHA256(salt, deriveFrom)`
2. **Expand**: Generate output blocks using HMAC-SHA256(PRK, previous || context || counter)
3. **Concatenate**: Combine blocks until reaching desired length
4. **Truncate**: Return first `length` bytes

**Example**:
```typescript
import { hkdf, DERIVED_KEY_LENGTH } from './Cryptography';

const sharedSecret = Buffer.from(/* ECDH output */);
const salt = Buffer.from('reticulum-salt', 'utf-8');
const context = Buffer.from('encryption-keys', 'utf-8');

const derivedKeys = hkdf(
  DERIVED_KEY_LENGTH,  // 64 bytes
  sharedSecret,
  salt,
  context
);

// Split into two keys
const key1 = derivedKeys.subarray(0, 32);
const key2 = derivedKeys.subarray(32, 64);
```

**Security Notes**:
- Uses HMAC-SHA256 for extraction and expansion
- Salt prevents rainbow table attacks
- Context binds keys to specific application
- Output is deterministic (same inputs = same output)

---

### fullHash()

**Purpose**: Compute full SHA-256 hash of data.

**Signature**:
```typescript
function fullHash(data: Buffer): Buffer
```

**Parameters**:
| Name | Type | Description |
|------|------|-------------|
| `data` | `Buffer` | Data to hash |

**Returns**:
- `Buffer`: 32-byte SHA-256 hash

**Example**:
```typescript
import { fullHash } from './Cryptography';

const message = Buffer.from('Hello, World!', 'utf-8');
const hash = fullHash(message);
console.log(hash.toString('hex')); // 64 hex characters
console.log(hash.length); // 32 bytes
```

**Use Cases**:
- Packet verification
- Content addressing
- Data integrity checks

---

### truncatedHash()

**Purpose**: Compute truncated SHA-256 hash (first 16 bytes).

**Signature**:
```typescript
function truncatedHash(data: Buffer): Buffer
```

**Parameters**:
| Name | Type | Description |
|------|------|-------------|
| `data` | `Buffer` | Data to hash |

**Returns**:
- `Buffer`: 16-byte truncated hash

**Example**:
```typescript
import { truncatedHash, TRUNCATED_HASH_BYTES } from './Cryptography';

const publicKey = Buffer.from(/* ... */);
const identityHash = truncatedHash(publicKey);
console.log(identityHash.toString('hex')); // 32 hex characters
console.log(identityHash.length); // 16 bytes (TRUNCATED_HASH_BYTES)
```

**Use Cases**:
- Identity addressing (128-bit)
- Destination addressing
- Compact identifiers

**Security Note**: 128-bit hashes provide 64-bit collision resistance (birthday paradox).

---

### getRandomHash()

**Purpose**: Generate random truncated hash.

**Signature**:
```typescript
function getRandomHash(): Buffer
```

**Returns**:
- `Buffer`: Random 16-byte truncated hash

**Example**:
```typescript
import { getRandomHash } from './Cryptography';

// Generate random identity
const tempIdentity = getRandomHash();
console.log('Random ID:', tempIdentity.toString('hex'));

// Generate multiple random hashes
const hashes = Array.from({ length: 10 }, () => getRandomHash());
```

**Use Cases**:
- Temporary identities
- Session identifiers
- Random challenges

**Implementation**: Generates random bytes, then computes truncated hash for consistent format.

---

### publicKeyFromBytes()

**Purpose**: Load public key from raw bytes.

**Signature**:
```typescript
function publicKeyFromBytes(
  keyBytes: Buffer,
  curve: "X25519" | "Ed25519"
): KeyObject
```

**Parameters**:
| Name | Type | Description |
|------|------|-------------|
| `keyBytes` | `Buffer` | Raw public key bytes (32 bytes) |
| `curve` | `"X25519" \| "Ed25519"` | Curve type |

**Returns**:
- `KeyObject`: Node.js KeyObject for the public key

**Example**:
```typescript
import { publicKeyFromBytes } from './Cryptography';

// Load Ed25519 public key (for signature verification)
const signingPublicKey = publicKeyFromBytes(
  publicKeyBytes,
  'Ed25519'
);

// Load X25519 public key (for ECDH)
const encryptPublicKey = publicKeyFromBytes(
  publicKeyBytes,
  'X25519'
);
```

**Key Format**: Uses JWK (JSON Web Key) format internally:
```json
{
  "kty": "OKP",
  "crv": "Ed25519" or "X25519",
  "x": "<base64-encoded-public-key>"
}
```

---

### loadX25519PrivateKey()

**Purpose**: Load X25519 private key from raw bytes.

**Signature**:
```typescript
function loadX25519PrivateKey(privateKeyBytes: Buffer): KeyObject
```

**Parameters**:
| Name | Type | Description |
|------|------|-------------|
| `privateKeyBytes` | `Buffer` | Raw private key bytes (32 bytes) |

**Returns**:
- `KeyObject`: Node.js KeyObject for X25519 private key

**Behavior**:
1. Derives public key from private key using X25519
2. Creates KeyObject with both private and public components

**Example**:
```typescript
import { loadX25519PrivateKey, exportPublicBytes } from './Cryptography';
import { randomBytes } from 'crypto';

// Generate new X25519 key
const privateKeyBytes = randomBytes(32);
const privateKey = loadX25519PrivateKey(privateKeyBytes);

// Extract public key
const publicKey = exportPublicBytes(privateKey);
console.log('Public key:', publicKey.toString('hex'));
```

**Use Cases**:
- ECDH key agreement
- Encryption key derivation
- Secure channel establishment

---

### loadEd25519PrivateKey()

**Purpose**: Load Ed25519 private key from raw bytes.

**Signature**:
```typescript
function loadEd25519PrivateKey(privateKeyBytes: Buffer): KeyObject
```

**Parameters**:
| Name | Type | Description |
|------|------|-------------|
| `privateKeyBytes` | `Buffer` | Raw private key bytes (32 bytes) |

**Returns**:
- `KeyObject`: Node.js KeyObject for Ed25519 private key

**Behavior**:
1. Derives public key from private key using Ed25519
2. Creates KeyObject with both private and public components

**Example**:
```typescript
import { loadEd25519PrivateKey, exportPublicBytes } from './Cryptography';
import { randomBytes } from 'crypto';

// Generate new Ed25519 signing key
const privateKeyBytes = randomBytes(32);
const signingKey = loadEd25519PrivateKey(privateKeyBytes);

// Extract public verification key
const verificationKey = exportPublicBytes(signingKey);
console.log('Verification key:', verificationKey.toString('hex'));
```

**Use Cases**:
- Digital signatures
- Identity authentication
- Message signing

---

### exportPublicBytes()

**Purpose**: Export public key bytes from KeyObject or JWK.

**Signature**:
```typescript
function exportPublicBytes(key: KeyObject | JsonWebKey): Buffer
```

**Parameters**:
| Name | Type | Description |
|------|------|-------------|
| `key` | `KeyObject \| JsonWebKey` | Key to export from |

**Returns**:
- `Buffer`: Raw public key bytes (32 bytes)

**Example**:
```typescript
import { loadEd25519PrivateKey, exportPublicBytes } from './Cryptography';

const privateKey = loadEd25519PrivateKey(privateKeyBytes);
const publicKeyBytes = exportPublicBytes(privateKey);

// Store or transmit public key
saveToFile('public.key', publicKeyBytes);
```

**Use Cases**:
- Key serialization
- Network transmission
- Public key exchange

---

### exportPrivateBytes()

**Purpose**: Export private key bytes from KeyObject or JWK.

**Signature**:
```typescript
function exportPrivateBytes(key: KeyObject | JsonWebKey): Buffer
```

**Parameters**:
| Name | Type | Description |
|------|------|-------------|
| `key` | `KeyObject \| JsonWebKey` | Key to export from |

**Returns**:
- `Buffer`: Raw private key bytes (32 bytes)

**Example**:
```typescript
import { loadEd25519PrivateKey, exportPrivateBytes } from './Cryptography';

const privateKey = loadEd25519PrivateKey(privateKeyBytes);
const extractedBytes = exportPrivateBytes(privateKey);

// Verify round-trip
console.assert(extractedBytes.equals(privateKeyBytes));
```

**Security Warning**: Private keys must be stored securely. Consider encryption at rest.

---

## Classes

### Token

**Purpose**: Authenticated encryption using AES-CBC + HMAC-SHA256 (Fernet-subset).

**Constructor**:
```typescript
constructor(key?: Buffer)
```

**Parameters**:
| Name | Type | Description |
|------|------|-------------|
| `key` | `Buffer?` | Encryption key (32 or 64 bytes) |

**Key Length Modes**:
- **32 bytes**: AES-128-CBC mode
- **64 bytes**: AES-256-CBC mode

**Throws**:
- `Error`: If key is undefined
- `Error`: If key length is not 32 or 64 bytes

**Internal Structure**:
```typescript
// 32-byte key (AES-128):
signingKey = key[0:16]      // 16 bytes for HMAC
encryptionKey = key[16:32]  // 16 bytes for AES-128

// 64-byte key (AES-256):
signingKey = key[0:32]      // 32 bytes for HMAC
encryptionKey = key[32:64]  // 32 bytes for AES-256
```

**Example**:
```typescript
import { Token } from './Cryptography';

// AES-256 mode (default)
const key256 = Token.generateKey('AES_256_CBC');
const token256 = new Token(key256);

// AES-128 mode
const key128 = Token.generateKey('AES_128_CBC');
const token128 = new Token(key128);
```

---

### Token.generateKey()

**Purpose**: Generate random key for Token encryption.

**Static Method**:
```typescript
static generateKey(
  mode: "AES_128_CBC" | "AES_256_CBC" = "AES_256_CBC"
): Buffer
```

**Parameters**:
| Name | Type | Default | Description |
|------|------|---------|-------------|
| `mode` | `"AES_128_CBC" \| "AES_256_CBC"` | `"AES_256_CBC"` | Encryption mode |

**Returns**:
- `Buffer`: Random key (32 bytes for AES-128, 64 bytes for AES-256)

**Throws**:
- `TypeError`: If mode is invalid

**Example**:
```typescript
import { Token } from './Cryptography';

// Generate AES-256 key (default)
const key = Token.generateKey();
console.log(key.length); // 64 bytes

// Generate AES-128 key
const key128 = Token.generateKey('AES_128_CBC');
console.log(key128.length); // 32 bytes
```

---

### Token.encrypt()

**Purpose**: Encrypt data with AES-CBC and authenticate with HMAC-SHA256.

**Method**:
```typescript
encrypt(data: Buffer): Buffer
```

**Parameters**:
| Name | Type | Description |
|------|------|-------------|
| `data` | `Buffer` | Plaintext to encrypt |

**Returns**:
- `Buffer`: Encrypted token (IV + ciphertext + HMAC)

**Throws**:
- `TypeError`: If data is not a Buffer

**Token Structure**:
```
| IV (16 bytes) | Ciphertext (variable) | HMAC (32 bytes) |
└─────────────────────────────────────────────────────┘
              Signed by HMAC
```

**Overhead**: 48 bytes (16-byte IV + 32-byte HMAC) + padding (up to 16 bytes)

**Example**:
```typescript
import { Token } from './Cryptography';

const token = new Token(Token.generateKey());
const plaintext = Buffer.from('Secret message', 'utf-8');

const encrypted = token.encrypt(plaintext);
console.log('Plaintext size:', plaintext.length);
console.log('Encrypted size:', encrypted.length);
console.log('Overhead:', encrypted.length - plaintext.length);
// Overhead includes: IV (16) + HMAC (32) + padding (1-16)
```

**Encryption Process**:
1. Generate random 16-byte IV
2. Apply PKCS#7 padding to plaintext
3. Encrypt with AES-CBC (IV + encryption key)
4. Compute HMAC-SHA256 over IV + ciphertext
5. Concatenate: IV || ciphertext || HMAC

---

### Token.decrypt()

**Purpose**: Decrypt and verify token.

**Method**:
```typescript
decrypt(token: Buffer): Buffer
```

**Parameters**:
| Name | Type | Description |
|------|------|-------------|
| `token` | `Buffer` | Encrypted token |

**Returns**:
- `Buffer`: Decrypted plaintext

**Throws**:
- `TypeError`: If token is not a Buffer
- `Error`: If HMAC verification fails
- `Error`: If decryption fails

**Example**:
```typescript
import { Token } from './Cryptography';

const token = new Token(Token.generateKey());

// Encrypt
const plaintext = Buffer.from('Hello, World!', 'utf-8');
const encrypted = token.encrypt(plaintext);

// Decrypt
const decrypted = token.decrypt(encrypted);
console.log(decrypted.toString('utf-8')); // "Hello, World!"
console.assert(decrypted.equals(plaintext));
```

**Decryption Process**:
1. Verify HMAC-SHA256 signature
2. Extract IV (first 16 bytes)
3. Extract ciphertext (between IV and HMAC)
4. Decrypt with AES-CBC
5. Remove PKCS#7 padding
6. Return plaintext

**Security**: HMAC verification before decryption prevents padding oracle attacks.

---

### Token.verifyHmac()

**Purpose**: Verify HMAC signature of token.

**Method**:
```typescript
verifyHmac(token: Buffer): boolean
```

**Parameters**:
| Name | Type | Description |
|------|------|-------------|
| `token` | `Buffer` | Token to verify (must be > 32 bytes) |

**Returns**:
- `boolean`: true if HMAC valid, false otherwise

**Throws**:
- `Error`: If token is too short (≤ 32 bytes)

**Example**:
```typescript
import { Token } from './Cryptography';

const token = new Token(key);
const encrypted = token.encrypt(plaintext);

// Verify integrity
if (token.verifyHmac(encrypted)) {
  console.log('Token is authentic');
} else {
  console.log('Token has been tampered with');
}
```

**Use Cases**:
- Pre-decryption verification
- Tampering detection
- Integrity checking

---

## Cryptographic Operations

### Hashing Operations

#### Full Hash (SHA-256)

**Algorithm**: SHA-256  
**Output**: 32 bytes (256 bits)  
**Security**: 128-bit collision resistance

**Use Cases**:
- Packet verification
- Content addressing
- Integrity checks

**Example**:
```typescript
const hash = fullHash(data);
// Compare hashes
if (hash.equals(expectedHash)) {
  console.log('Data is authentic');
}
```

---

#### Truncated Hash

**Algorithm**: SHA-256 (first 16 bytes)  
**Output**: 16 bytes (128 bits)  
**Security**: 64-bit collision resistance

**Use Cases**:
- Identity addressing
- Destination hashes
- Compact identifiers

**Collision Probability**:
- After 2^64 hashes: ~50% collision probability (birthday paradox)
- Sufficient for network addressing with moderate node counts

---

#### Name Hash

**Algorithm**: SHA-256 (first 10 bytes)  
**Output**: 10 bytes (80 bits)  
**Security**: 40-bit collision resistance

**Use Cases**:
- Ratchet IDs
- Packet identifiers
- Short-lived identifiers

---

### Key Derivation (HKDF)

**Algorithm**: HKDF-SHA256 (HMAC-based)  
**Phases**: Extract → Expand

**Extract Phase**:
```
PRK = HMAC-SHA256(salt, input_key_material)
```

**Expand Phase**:
```
T(0) = empty
T(1) = HMAC-SHA256(PRK, T(0) || info || 0x01)
T(2) = HMAC-SHA256(PRK, T(1) || info || 0x02)
...
T(N) = HMAC-SHA256(PRK, T(N-1) || info || N)

output = T(1) || T(2) || ... || T(N) [truncated to desired length]
```

**Parameters**:
- **IKM** (Input Key Material): Shared secret or master key
- **Salt**: Random value for extraction (32 bytes)
- **Info** (Context): Application-specific context
- **Length**: Desired output length

**Example Use Cases**:

1. **Derive Encryption Keys**:
```typescript
const keys = hkdf(64, sharedSecret, salt, Buffer.from('link-encryption'));
const encKey = keys.subarray(0, 32);
const macKey = keys.subarray(32, 64);
```

2. **Derive Multiple Keys**:
```typescript
const keys = hkdf(96, masterKey, salt, Buffer.from('app-keys'));
const key1 = keys.subarray(0, 32);
const key2 = keys.subarray(32, 64);
const key3 = keys.subarray(64, 96);
```

3. **Context Separation**:
```typescript
// Different contexts produce different keys from same input
const encKeys = hkdf(32, secret, salt, Buffer.from('encryption'));
const authKeys = hkdf(32, secret, salt, Buffer.from('authentication'));
```

---

### Elliptic Curve Operations

#### Ed25519 (Digital Signatures)

**Curve**: Twisted Edwards curve  
**Key Size**: 32 bytes (256 bits)  
**Signature Size**: 64 bytes (512 bits)  
**Security Level**: ~128 bits

**Operations**:
- **Key Generation**: `privateKey = randomBytes(32)`
- **Public Key Derivation**: `publicKey = Ed25519.getPublicKey(privateKey)`
- **Signing**: `signature = ed25519.sign(message, privateKey)`
- **Verification**: `valid = ed25519.verify(signature, message, publicKey)`

**Properties**:
- Deterministic signatures
- Fast verification
- Small signatures
- Collision-resistant

---

#### X25519 (ECDH Key Agreement)

**Curve**: Montgomery curve (birationally equivalent to Ed25519)  
**Key Size**: 32 bytes (256 bits)  
**Shared Secret Size**: 32 bytes  
**Security Level**: ~128 bits

**Operations**:
- **Key Generation**: `privateKey = randomBytes(32)`
- **Public Key Derivation**: `publicKey = X25519.getPublicKey(privateKey)`
- **Key Agreement**: `sharedSecret = X25519(privateKey, peerPublicKey)`

**Properties**:
- Fast ECDH computation
- Constant-time operations
- Compatible with Ed25519 keys (via conversion)

---

### Authenticated Encryption (Token)

**Algorithm**: AES-CBC + HMAC-SHA256 (Encrypt-then-MAC)  
**Modes**: AES-128-CBC or AES-256-CBC  
**Authentication**: HMAC-SHA256

**Construction**:
```
Ciphertext = AES-CBC(key_enc, IV, Plaintext)
Tag = HMAC-SHA256(key_mac, IV || Ciphertext)
Token = IV || Ciphertext || Tag
```

**Security Properties**:
- **Confidentiality**: AES-CBC encryption
- **Authenticity**: HMAC-SHA256 authentication
- **Integrity**: Tamper detection
- **IND-CCA2**: Secure against chosen-ciphertext attacks

**Overhead Breakdown**:
| Component | Size | Purpose |
|-----------|------|---------|
| IV | 16 bytes | Randomization |
| HMAC | 32 bytes | Authentication |
| Padding | 1-16 bytes | PKCS#7 block alignment |
| **Total** | **49-64 bytes** | **Minimum overhead** |

---

## Key Management

### Key Generation

**Best Practices**:
```typescript
import { randomBytes } from 'crypto';
import { loadEd25519PrivateKey, loadX25519PrivateKey } from './Cryptography';

// Generate signing key (Ed25519)
const signingKeyBytes = randomBytes(32);
const signingKey = loadEd25519PrivateKey(signingKeyBytes);

// Generate encryption key (X25519)
const encryptKeyBytes = randomBytes(32);
const encryptKey = loadX25519PrivateKey(encryptKeyBytes);
```

**Security**:
- Use cryptographically secure random number generator
- Never reuse keys across contexts
- Store private keys securely (encrypted at rest)

---

### Key Storage

**Serialization**:
```typescript
import { exportPublicBytes, exportPrivateBytes } from './Cryptography';
import * as fs from 'fs';

// Export keys
const publicKeyBytes = exportPublicBytes(signingKey);
const privateKeyBytes = exportPrivateBytes(signingKey);

// Store to file
fs.writeFileSync('public.key', publicKeyBytes);
fs.writeFileSync('private.key', privateKeyBytes); // Encrypt in production!
```

**Loading**:
```typescript
import { publicKeyFromBytes, loadEd25519PrivateKey } from './Cryptography';

// Load from file
const publicKeyBytes = fs.readFileSync('public.key');
const privateKeyBytes = fs.readFileSync('private.key');

// Create key objects
const publicKey = publicKeyFromBytes(publicKeyBytes, 'Ed25519');
const privateKey = loadEd25519PrivateKey(privateKeyBytes);
```

---

### Key Exchange

**ECDH Key Agreement**:
```typescript
import { x25519 } from '@noble/curves/ed25519';
import { loadX25519PrivateKey, exportPublicBytes } from './Cryptography';

// Alice generates key pair
const alicePrivate = randomBytes(32);
const alicePublic = x25519.getPublicKey(alicePrivate);

// Bob generates key pair
const bobPrivate = randomBytes(32);
const bobPublic = x25519.getPublicKey(bobPrivate);

// Alice computes shared secret
const aliceShared = x25519.getSharedSecret(alicePrivate, bobPublic);

// Bob computes shared secret
const bobShared = x25519.getSharedSecret(bobPrivate, alicePublic);

// Shared secrets are equal
console.assert(Buffer.from(aliceShared).equals(Buffer.from(bobShared)));
```

**Derive Session Keys**:
```typescript
import { hkdf, DERIVED_KEY_LENGTH } from './Cryptography';

const sharedSecret = Buffer.from(aliceShared);
const salt = Buffer.from('reticulum-v1', 'utf-8');
const context = Buffer.from('session-keys', 'utf-8');

const sessionKeys = hkdf(DERIVED_KEY_LENGTH, sharedSecret, salt, context);
const txKey = sessionKeys.subarray(0, 32);
const rxKey = sessionKeys.subarray(32, 64);
```

---

### Key Rotation

**Best Practices**:
- Rotate keys periodically (e.g., every 30 days)
- Use ratcheting for forward secrecy
- Derive per-session keys from master keys
- Never reuse session keys

**Example**:
```typescript
class SessionKeyManager {
  private masterKey: Buffer;
  private sessionCounter: number = 0;
  
  constructor(masterKey: Buffer) {
    this.masterKey = masterKey;
  }
  
  deriveSessionKey(): Buffer {
    const counter = Buffer.alloc(4);
    counter.writeUInt32BE(this.sessionCounter++, 0);
    
    const context = Buffer.concat([
      Buffer.from('session-', 'utf-8'),
      counter
    ]);
    
    return hkdf(32, this.masterKey, Buffer.alloc(32), context);
  }
}
```

---

## Token Encryption

### Token Structure

**Format**:
```
+----------------+------------------+------------------+
| IV (16 bytes)  | Ciphertext (var) | HMAC (32 bytes) |
+----------------+------------------+------------------+
                  └─────── HMAC covers ──────┘
```

**Size Calculation**:
```
token_size = 16 (IV) + ceil(plaintext_size / 16) * 16 + 32 (HMAC)
           = plaintext_size + padding + 48
```

**Examples**:
| Plaintext | Padding | Ciphertext | Token Size |
|-----------|---------|------------|------------|
| 1 byte | 15 bytes | 16 bytes | 64 bytes |
| 16 bytes | 16 bytes | 32 bytes | 80 bytes |
| 17 bytes | 15 bytes | 32 bytes | 80 bytes |
| 32 bytes | 16 bytes | 48 bytes | 96 bytes |

---

### PKCS#7 Padding

**Algorithm**:
```
padding_length = blocksize - (plaintext_length % blocksize)
padding = [padding_length] * padding_length
padded = plaintext + padding
```

**Examples**:
```
Plaintext:  [0x01]
Padding:    [0x0F, 0x0F, ..., 0x0F] (15 bytes of 0x0F)
Padded:     [0x01, 0x0F, 0x0F, ..., 0x0F] (16 bytes)

Plaintext:  [0x01, 0x02, ..., 0x10] (16 bytes)
Padding:    [0x10, 0x10, ..., 0x10] (16 bytes of 0x10)
Padded:     [0x01, ..., 0x10, 0x10, ..., 0x10] (32 bytes)
```

**Unpadding**:
```
padding_length = padded[last_byte]
plaintext = padded[:-padding_length]
```

---

### Security Guarantees

**Encrypt-then-MAC** provides:
- **IND-CCA2 Security**: Secure against chosen-ciphertext attacks
- **INT-CTXT**: Ciphertext integrity
- **Authentication**: Only holder of key can create valid tokens
- **Tamper Detection**: Any modification detected by HMAC

**Not Protected Against**:
- **Side-channel attacks**: Timing attacks on HMAC/AES implementation
- **Key compromise**: If key is leaked, all tokens are compromised
- **Replay attacks**: Application must implement replay protection

---

## Usage Examples

### Example 1: Identity Creation

```typescript
import {
  randomBytes,
  loadEd25519PrivateKey,
  loadX25519PrivateKey,
  exportPublicBytes,
  truncatedHash
} from './Cryptography';

class Identity {
  private signingKey: KeyObject;
  private encryptKey: KeyObject;
  public hash: Buffer;
  
  constructor() {
    // Generate signing key (Ed25519)
    const signingKeyBytes = randomBytes(32);
    this.signingKey = loadEd25519PrivateKey(signingKeyBytes);
    
    // Generate encryption key (X25519)
    const encryptKeyBytes = randomBytes(32);
    this.encryptKey = loadX25519PrivateKey(encryptKeyBytes);
    
    // Compute identity hash from public keys
    const signingPublic = exportPublicBytes(this.signingKey);
    const encryptPublic = exportPublicBytes(this.encryptKey);
    const combined = Buffer.concat([signingPublic, encryptPublic]);
    this.hash = truncatedHash(combined);
  }
  
  getAddress(): string {
    return this.hash.toString('hex');
  }
}

const identity = new Identity();
console.log('Identity address:', identity.getAddress());
```

---

### Example 2: Secure Link Establishment

```typescript
import { x25519 } from '@noble/curves/ed25519';
import { hkdf, DERIVED_KEY_LENGTH, Token } from './Cryptography';

class SecureLink {
  private token: Token;
  
  constructor(myPrivateKey: Buffer, peerPublicKey: Buffer) {
    // Perform ECDH key agreement
    const sharedSecret = x25519.getSharedSecret(myPrivateKey, peerPublicKey);
    
    // Derive session keys using HKDF
    const salt = randomBytes(32);
    const context = Buffer.from('link-establishment', 'utf-8');
    const derivedKeys = hkdf(
      DERIVED_KEY_LENGTH,
      Buffer.from(sharedSecret),
      salt,
      context
    );
    
    // Split into encryption and MAC keys
    const tokenKey = derivedKeys; // 64 bytes for AES-256
    this.token = new Token(tokenKey);
  }
  
  sendEncrypted(message: string): Buffer {
    const plaintext = Buffer.from(message, 'utf-8');
    return this.token.encrypt(plaintext);
  }
  
  receiveEncrypted(encrypted: Buffer): string {
    const plaintext = this.token.decrypt(encrypted);
    return plaintext.toString('utf-8');
  }
}

// Usage
const myPrivate = randomBytes(32);
const myPublic = x25519.getPublicKey(myPrivate);
const peerPrivate = randomBytes(32);
const peerPublic = x25519.getPublicKey(peerPrivate);

const link = new SecureLink(myPrivate, peerPublic);
const encrypted = link.sendEncrypted('Hello, secure world!');
console.log('Encrypted:', encrypted.toString('hex'));
```

---

### Example 3: Content-Addressed Storage

```typescript
import { fullHash } from './Cryptography';

class ContentAddressedStorage {
  private storage: Map<string, Buffer> = new Map();
  
  store(data: Buffer): string {
    const hash = fullHash(data);
    const address = hash.toString('hex');
    this.storage.set(address, data);
    return address;
  }
  
  retrieve(address: string): Buffer | undefined {
    return this.storage.get(address);
  }
  
  verify(address: string, data: Buffer): boolean {
    const computedHash = fullHash(data);
    const computedAddress = computedHash.toString('hex');
    return computedAddress === address;
  }
}

// Usage
const storage = new ContentAddressedStorage();

const data = Buffer.from('Important data', 'utf-8');
const address = storage.store(data);
console.log('Stored at:', address);

const retrieved = storage.retrieve(address);
if (retrieved && storage.verify(address, retrieved)) {
  console.log('Data verified:', retrieved.toString('utf-8'));
}
```

---

### Example 4: Key Ratcheting

```typescript
import { hkdf, fullHash } from './Cryptography';

class RatchetKey {
  private currentKey: Buffer;
  private chainKey: Buffer;
  
  constructor(initialKey: Buffer) {
    this.currentKey = initialKey;
    this.chainKey = initialKey;
  }
  
  ratchet(): Buffer {
    // Derive next keys from chain key
    const derived = hkdf(
      64,
      this.chainKey,
      Buffer.alloc(32),
      Buffer.from('ratchet', 'utf-8')
    );
    
    this.chainKey = derived.subarray(0, 32);
    this.currentKey = derived.subarray(32, 64);
    
    return this.currentKey;
  }
  
  getCurrentKey(): Buffer {
    return this.currentKey;
  }
}

// Usage
const initialKey = randomBytes(32);
const ratchet = new RatchetKey(initialKey);

console.log('Key 1:', ratchet.getCurrentKey().toString('hex'));
console.log('Key 2:', ratchet.ratchet().toString('hex'));
console.log('Key 3:', ratchet.ratchet().toString('hex'));
// Each key is unique and cannot be derived backward
```

---

### Example 5: Message Authentication

```typescript
import { createHmac } from 'crypto';
import { hkdf } from './Cryptography';

class AuthenticatedMessage {
  private hmacKey: Buffer;
  
  constructor(sharedSecret: Buffer) {
    // Derive HMAC key from shared secret
    this.hmacKey = hkdf(
      32,
      sharedSecret,
      Buffer.from('hmac-salt', 'utf-8'),
      Buffer.from('message-auth', 'utf-8')
    );
  }
  
  sign(message: Buffer): Buffer {
    const hmac = createHmac('sha256', this.hmacKey)
      .update(message)
      .digest();
    return Buffer.concat([message, hmac]);
  }
  
  verify(signedMessage: Buffer): Buffer | null {
    if (signedMessage.length <= 32) {
      return null; // Too short
    }
    
    const message = signedMessage.subarray(0, -32);
    const receivedHmac = signedMessage.subarray(-32);
    
    const expectedHmac = createHmac('sha256', this.hmacKey)
      .update(message)
      .digest();
    
    if (receivedHmac.equals(expectedHmac)) {
      return message;
    }
    return null; // Verification failed
  }
}

// Usage
const sharedSecret = randomBytes(32);
const auth = new AuthenticatedMessage(sharedSecret);

const message = Buffer.from('Authenticated message', 'utf-8');
const signed = auth.sign(message);
console.log('Signed:', signed.toString('hex'));

const verified = auth.verify(signed);
if (verified) {
  console.log('Verified:', verified.toString('utf-8'));
} else {
  console.log('Verification failed!');
}
```

---

## Security Considerations

### Key Security

**✓ DO**:
- Generate keys using cryptographically secure RNG (`randomBytes`)
- Store private keys encrypted at rest
- Use separate keys for different purposes
- Rotate keys periodically
- Implement key derivation (HKDF) for session keys

**✗ DON'T**:
- Reuse keys across contexts
- Store plaintext private keys
- Use weak random number generators
- Hardcode keys in source code
- Transmit private keys over network

---

### Hashing Security

**Collision Resistance**:
- Full SHA-256: 2^128 operations
- Truncated (128-bit): 2^64 operations
- Name hash (80-bit): 2^40 operations

**Preimage Resistance**:
- Full SHA-256: 2^256 operations (infeasible)
- Truncated: 2^128 operations (secure)

**Best Practices**:
- Use full hashes for long-term identifiers
- Truncated hashes acceptable for network addressing
- Name hashes only for short-lived identifiers

---

### Encryption Security

**AES-CBC**:
- **Secure**: When used with unique IVs and HMAC
- **Insecure**: Without authentication (padding oracle)
- **Insecure**: With IV reuse (plaintext recovery)

**HMAC-SHA256**:
- **Secure**: With proper key management
- **Insecure**: With short keys (< 16 bytes)

**Token Implementation**:
- ✓ Uses random IV per encryption
- ✓ Authenticates with HMAC (Encrypt-then-MAC)
- ✓ Constant-time HMAC verification
- ✓ PKCS#7 padding

---

### Side-Channel Resistance

**Timing Attacks**:
- HMAC verification should be constant-time
- Key comparison should use constant-time equality
- Avoid early returns based on secret data

**Implementation**:
```typescript
// Constant-time buffer comparison
function constantTimeEquals(a: Buffer, b: Buffer): boolean {
  if (a.length !== b.length) return false;
  
  let result = 0;
  for (let i = 0; i < a.length; i++) {
    result |= a[i] ^ b[i];
  }
  return result === 0;
}
```

---

### Forward Secrecy

**Recommendations**:
- Use ephemeral keys for ECDH
- Implement key ratcheting
- Delete old session keys
- Don't store session transcripts

**Example**:
```typescript
// Ephemeral key exchange
const ephemeralPrivate = randomBytes(32);
const ephemeralPublic = x25519.getPublicKey(ephemeralPrivate);

// After key agreement, derive session keys and delete ephemeral private key
const sharedSecret = x25519.getSharedSecret(ephemeralPrivate, peerPublic);
const sessionKey = hkdf(32, Buffer.from(sharedSecret), salt, context);
ephemeralPrivate.fill(0); // Overwrite private key
```

---

## Performance Characteristics

### Hashing Performance

**Benchmarks** (approximate, varies by hardware):
| Operation | Throughput | Latency |
|-----------|------------|---------|
| SHA-256 (fullHash) | ~500 MB/s | ~0.06 μs/KB |
| Truncated hash | ~500 MB/s | ~0.06 μs/KB |
| Random hash | ~100 MB/s | ~0.3 μs |

**Optimization**:
- Use truncated hashes for addressing (smaller, same computation)
- Cache identity hashes
- Batch hash operations when possible

---

### Key Operations Performance

**Benchmarks**:
| Operation | Time |
|-----------|------|
| Ed25519 key generation | ~50 μs |
| Ed25519 signing | ~50 μs |
| Ed25519 verification | ~150 μs |
| X25519 key agreement | ~70 μs |
| HKDF (64 bytes) | ~20 μs |

**Optimization**:
- Cache derived keys
- Reuse KeyObjects (don't recreate)
- Batch signature verifications

---

### Encryption Performance

**Benchmarks**:
| Operation | Throughput | Per-Message Overhead |
|-----------|------------|----------------------|
| AES-128-CBC encrypt | ~400 MB/s | ~3 μs |
| AES-256-CBC encrypt | ~300 MB/s | ~4 μs |
| HMAC-SHA256 | ~500 MB/s | ~2 μs |
| Token encrypt (total) | ~200 MB/s | ~8 μs |

**Size Overhead**:
| Plaintext Size | Token Size | Overhead |
|----------------|------------|----------|
| 16 bytes | 64 bytes | +300% |
| 64 bytes | 128 bytes | +100% |
| 256 bytes | 320 bytes | +25% |
| 1024 bytes | 1088 bytes | +6% |

**Optimization**:
- Use AES-128 for better performance (if security sufficient)
- Batch small messages to amortize overhead
- Consider streaming for large data

---

### Memory Usage

**Per Object**:
| Object | Size |
|--------|------|
| KeyObject (public) | ~200 bytes |
| KeyObject (private) | ~300 bytes |
| Token instance | ~150 bytes |
| Hash (full) | 32 bytes |
| Hash (truncated) | 16 bytes |

**Recommendation**: Minimize key object creation, reuse when possible.

---

## Related Documentation

- [Identity.py.md](./Identity.py.md) - Identity management using cryptography
- [Link.py.md](./Link.py.md) - Secure link establishment
- [Packet.py.md](./Packet.py.md) - Packet encryption and authentication
- [Destination.py.md](./Destination.py.md) - Destination addressing with hashes

---

**Document Version**: 1.0  
**Last Updated**: January 23, 2026  
**Maintainer**: Reticulum TypeScript Project
