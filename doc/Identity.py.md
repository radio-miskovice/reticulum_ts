# Identity.py Classes Documentation

## Class: Identity

This class is used to manage identities in Reticulum. It provides methods for encryption, decryption, signatures and verification, and is the basis for all encrypted communication over Reticulum networks.

### 1. Static Constants

| Name | Type | Value | Description |
|------|------|-------|-------------|
| `CURVE` | `str` | `"Curve25519"` | The curve used for Elliptic Curve DH key exchanges |
| `KEYSIZE` | `int` | `512` (256*2) | X.25519 key size in bits (concatenation of 256-bit encryption key and 256-bit signing key) |
| `RATCHETSIZE` | `int` | `256` | X.25519 ratchet key size in bits |
| `RATCHET_EXPIRY` | `int` | `2592000` (60*60*24*30) | Expiry time for received ratchets in seconds (30 days) |
| `TOKEN_OVERHEAD` | `int` | Value from `RNS.Cryptography.Token.TOKEN_OVERHEAD` | Token overhead in bytes |
| `AES128_BLOCKSIZE` | `int` | `16` | AES block size in bytes |
| `HASHLENGTH` | `int` | `256` | Hash length in bits |
| `SIGLENGTH` | `int` | `512` (same as KEYSIZE) | Signature length in bits |
| `NAME_HASH_LENGTH` | `int` | `80` | Name hash length in bits |
| `TRUNCATED_HASHLENGTH` | `int` | Value from `RNS.Reticulum.TRUNCATED_HASHLENGTH` | Truncated hash length in bits |
| `DERIVED_KEY_LENGTH` | `int` | `64` (512//8) | Derived key length in bytes |
| `DERIVED_KEY_LENGTH_LEGACY` | `int` | `32` (256//8) | Legacy derived key length in bytes |

### 2. Static Variables

| Name | Type | Description |
|------|------|-------------|
| `known_destinations` | `dict[bytes, list]` | Dictionary mapping destination hashes to [timestamp, packet_hash, public_key, app_data] |
| `known_ratchets` | `dict[bytes, bytes]` | Dictionary mapping destination hashes to ratchet keys |
| `ratchet_persist_lock` | `threading.Lock` | Lock for ratchet persistence operations |
| `saving_known_destinations` | `bool` | Flag indicating if destinations are being saved (set during save operation) |

### 3. Static Methods

#### `remember(packet_hash, destination_hash, public_key, app_data=None)`
- **Parameters:**
  - `packet_hash`: `bytes` - Hash of the packet
  - `destination_hash`: `bytes` - Destination hash
  - `public_key`: `bytes` - Public key (must be KEYSIZE//8 length)
  - `app_data`: `bytes | None` (default: None) - Application data
- **Returns:** `None`
- **Raises:** `TypeError` if public key size is invalid

#### `recall(target_hash, from_identity_hash=False)`
- **Parameters:**
  - `target_hash`: `bytes` - Destination or identity hash
  - `from_identity_hash`: `bool` (default: False) - Whether to search by identity hash
- **Returns:** `Identity | None` - Identity instance or None if not found

#### `recall_app_data(destination_hash)`
- **Parameters:**
  - `destination_hash`: `bytes` - Destination hash
- **Returns:** `bytes | None` - App data or None if destination unknown

#### `save_known_destinations()`
- **Parameters:** None
- **Returns:** `bool` - False if timeout occurred, otherwise implicit True

#### `load_known_destinations()`
- **Parameters:** None
- **Returns:** `None`

#### `full_hash(data)`
- **Parameters:**
  - `data`: `bytes` - Data to be hashed
- **Returns:** `bytes` - SHA-256 hash

#### `truncated_hash(data)`
- **Parameters:**
  - `data`: `bytes` - Data to be hashed
- **Returns:** `bytes` - Truncated SHA-256 hash

#### `get_random_hash()`
- **Parameters:** None
- **Returns:** `bytes` - Truncated SHA-256 hash of random data

#### `current_ratchet_id(destination_hash)`
- **Parameters:**
  - `destination_hash`: `bytes` - Destination hash
- **Returns:** `bytes | None` - Ratchet ID or None

#### `_get_ratchet_id(ratchet_pub_bytes)`
- **Parameters:**
  - `ratchet_pub_bytes`: `bytes` - Ratchet public key bytes
- **Returns:** `bytes` - Ratchet ID (truncated hash)

#### `_ratchet_public_bytes(ratchet)`
- **Parameters:**
  - `ratchet`: `bytes` - Ratchet private key bytes
- **Returns:** `bytes` - Ratchet public key bytes

#### `_generate_ratchet()`
- **Parameters:** None
- **Returns:** `bytes` - Generated ratchet private key bytes

#### `_remember_ratchet(destination_hash, ratchet)`
- **Parameters:**
  - `destination_hash`: `bytes` - Destination hash
  - `ratchet`: `bytes` - Ratchet public key bytes
- **Returns:** `None`

#### `_clean_ratchets()`
- **Parameters:** None
- **Returns:** `None`

#### `get_ratchet(destination_hash)`
- **Parameters:**
  - `destination_hash`: `bytes` - Destination hash
- **Returns:** `bytes | None` - Ratchet key bytes or None

#### `validate_announce(packet, only_validate_signature=False)`
- **Parameters:**
  - `packet`: `RNS.Packet` - Announce packet to validate
  - `only_validate_signature`: `bool` (default: False) - Only validate signature, skip hash validation
- **Returns:** `bool` - True if valid, False otherwise

#### `persist_data()`
- **Parameters:** None
- **Returns:** `None`

#### `exit_handler()`
- **Parameters:** None
- **Returns:** `None`

#### `from_bytes(prv_bytes)`
- **Parameters:**
  - `prv_bytes`: `bytes` - Private key bytes
- **Returns:** `Identity | None` - Identity instance or None if invalid

#### `from_file(path)`
- **Parameters:**
  - `path`: `str` - Full path to saved identity file
- **Returns:** `Identity | None` - Identity instance or None if invalid

### 4. Instance Variables

| Name | Type(s) | Description |
|------|---------|-------------|
| `prv` | `X25519PrivateKey | None` | X25519 private key object for encryption |
| `prv_bytes` | `bytes | None` | X25519 private key bytes |
| `sig_prv` | `Ed25519PrivateKey | None` | Ed25519 private key object for signing |
| `sig_prv_bytes` | `bytes | None` | Ed25519 private key bytes |
| `pub` | `X25519PublicKey | None` | X25519 public key object for encryption |
| `pub_bytes` | `bytes | None` | X25519 public key bytes |
| `sig_pub` | `Ed25519PublicKey | None` | Ed25519 public key object for signature verification |
| `sig_pub_bytes` | `bytes | None` | Ed25519 public key bytes |
| `hash` | `bytes | None` | Truncated hash of the identity's public key |
| `hexhash` | `str | None` | Hexadecimal string representation of hash |
| `app_data` | `bytes | None` | Application-specific data (set by recall methods) |

### 5. Constructor and Instance Methods

#### `__init__(self, create_keys=True)`
- **Parameters:**
  - `create_keys`: `bool` (default: True) - Whether to generate new keys
- **Returns:** None (constructor)

#### `create_keys(self)`
- **Parameters:** None
- **Returns:** `None`
- **Side Effects:** Generates new X25519 and Ed25519 key pairs

#### `get_private_key(self)`
- **Parameters:** None
- **Returns:** `bytes` - Concatenated private keys (encryption + signing)

#### `get_public_key(self)`
- **Parameters:** None
- **Returns:** `bytes` - Concatenated public keys (encryption + signing)

#### `load_private_key(self, prv_bytes)`
- **Parameters:**
  - `prv_bytes`: `bytes` - Private key bytes (both encryption and signing keys)
- **Returns:** `bool` - True if successful, False otherwise
- **Raises:** Exception if loading fails

#### `load_public_key(self, pub_bytes)`
- **Parameters:**
  - `pub_bytes`: `bytes` - Public key bytes (both encryption and signing keys)
- **Returns:** `None`

#### `update_hashes(self)`
- **Parameters:** None
- **Returns:** `None`
- **Side Effects:** Updates `hash` and `hexhash` based on current public key

#### `load(self, path)`
- **Parameters:**
  - `path`: `str` - Path to identity file
- **Returns:** `bool` - True if successful, False otherwise

#### `to_file(self, path)`
- **Parameters:**
  - `path`: `str` - Full path where identity will be saved
- **Returns:** `bool` - True if successful, False otherwise

#### `get_salt(self)`
- **Parameters:** None
- **Returns:** `bytes` - Salt value (identity hash)

#### `get_context(self)`
- **Parameters:** None
- **Returns:** `None` - Context for key derivation

#### `encrypt(self, plaintext, ratchet=None)`
- **Parameters:**
  - `plaintext`: `bytes` - Data to encrypt
  - `ratchet`: `bytes | None` (default: None) - Optional ratchet public key
- **Returns:** `bytes` - Ciphertext token (ephemeral_pub_bytes + ciphertext)
- **Raises:** `KeyError` if instance doesn't hold public key

#### `__decrypt(self, shared_key, ciphertext)`
- **Parameters:**
  - `shared_key`: `bytes` - Shared secret from key exchange
  - `ciphertext`: `bytes` - Data to decrypt
- **Returns:** `bytes` - Plaintext

#### `decrypt(self, ciphertext_token, ratchets=None, enforce_ratchets=False, ratchet_id_receiver=None)`
- **Parameters:**
  - `ciphertext_token`: `bytes` - Token containing ephemeral public key + ciphertext
  - `ratchets`: `list[bytes] | None` (default: None) - List of ratchet private keys to try
  - `enforce_ratchets`: `bool` (default: False) - Whether to enforce ratchet-only decryption
  - `ratchet_id_receiver`: `object | None` (default: None) - Object to receive ratchet ID (must have `latest_ratchet_id` attribute)
- **Returns:** `bytes | None` - Plaintext or None if decryption fails
- **Raises:** `KeyError` if instance doesn't hold private key

#### `sign(self, message)`
- **Parameters:**
  - `message`: `bytes` - Message to sign
- **Returns:** `bytes` - Signature
- **Raises:** `KeyError` if instance doesn't hold private key

#### `validate(self, signature, message)`
- **Parameters:**
  - `signature`: `bytes` - Signature to validate
  - `message`: `bytes` - Message that was signed
- **Returns:** `bool` - True if valid, False otherwise
- **Raises:** `KeyError` if instance doesn't hold public key

#### `prove(self, packet, destination=None)`
- **Parameters:**
  - `packet`: `RNS.Packet` - Packet to prove
  - `destination`: `RNS.Destination | None` (default: None) - Destination for proof
- **Returns:** `None`
- **Side Effects:** Sends proof packet

#### `__str__(self)`
- **Parameters:** None
- **Returns:** `str` - Pretty hex representation of identity hash
