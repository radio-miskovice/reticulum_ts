# Packet.py Classes Documentation

## Class 1: Packet

The Packet class is used to create packet instances that can be sent over a Reticulum network.

### 1. Static Constants

| Name | Type | Value |
|------|------|-------|
| `DATA` | `int` | `0x00` |
| `ANNOUNCE` | `int` | `0x01` |
| `LINKREQUEST` | `int` | `0x02` |
| `PROOF` | `int` | `0x03` |
| `types` | `list[int]` | `[DATA, ANNOUNCE, LINKREQUEST, PROOF]` |
| `HEADER_1` | `int` | `0x00` |
| `HEADER_2` | `int` | `0x01` |
| `header_types` | `list[int]` | `[HEADER_1, HEADER_2]` |
| `NONE` | `int` | `0x00` |
| `RESOURCE` | `int` | `0x01` |
| `RESOURCE_ADV` | `int` | `0x02` |
| `RESOURCE_REQ` | `int` | `0x03` |
| `RESOURCE_HMU` | `int` | `0x04` |
| `RESOURCE_PRF` | `int` | `0x05` |
| `RESOURCE_ICL` | `int` | `0x06` |
| `RESOURCE_RCL` | `int` | `0x07` |
| `CACHE_REQUEST` | `int` | `0x08` |
| `REQUEST` | `int` | `0x09` |
| `RESPONSE` | `int` | `0x0A` |
| `PATH_RESPONSE` | `int` | `0x0B` |
| `COMMAND` | `int` | `0x0C` |
| `COMMAND_STATUS` | `int` | `0x0D` |
| `CHANNEL` | `int` | `0x0E` |
| `KEEPALIVE` | `int` | `0xFA` |
| `LINKIDENTIFY` | `int` | `0xFB` |
| `LINKCLOSE` | `int` | `0xFC` |
| `LINKPROOF` | `int` | `0xFD` |
| `LRRTT` | `int` | `0xFE` |
| `LRPROOF` | `int` | `0xFF` |
| `FLAG_SET` | `int` | `0x01` |
| `FLAG_UNSET` | `int` | `0x00` |
| `HEADER_MAXSIZE` | `int` | Value from `RNS.Reticulum.HEADER_MAXSIZE` |
| `MDU` | `int` | Value from `RNS.Reticulum.MDU` |
| `ENCRYPTED_MDU` | `int` | Calculated: `floor((MDU-TOKEN_OVERHEAD-KEYSIZE//16)/AES128_BLOCKSIZE)*AES128_BLOCKSIZE - 1` |
| `PLAIN_MDU` | `int` | Same as `MDU` |
| `TIMEOUT_PER_HOP` | `float` | Value from `RNS.Reticulum.DEFAULT_PER_HOP_TIMEOUT` |

### 2. Static Variables

| Name | Type | Description |
|------|------|-------------|
| `__slots__` | `tuple[str]` | Tuple of slot names for memory optimization |

### 3. Static Methods

None

### 4. Instance Variables

| Name | Type(s) | Description |
|------|---------|-------------|
| `hops` | `int` | Number of hops the packet has traversed |
| `header` | `bytes` | Packet header bytes |
| `header_type` | `int` | Type of header (HEADER_1 or HEADER_2) |
| `packet_type` | `int` | Type of packet (DATA, ANNOUNCE, LINKREQUEST, PROOF) |
| `transport_type` | `int` | Transport type from RNS.Transport |
| `context` | `int` | Context type of the packet |
| `context_flag` | `int` | Context flag (FLAG_SET or FLAG_UNSET) |
| `destination` | `RNS.Destination | None` | Destination for the packet |
| `transport_id` | `bytes | None` | Transport ID for header type 2 |
| `data` | `bytes` | Packet payload data |
| `flags` | `int` | Packed flags byte |
| `raw` | `bytes | None` | Raw packet bytes |
| `packed` | `bool` | Whether packet has been packed |
| `sent` | `bool` | Whether packet has been sent |
| `create_receipt` | `bool` | Whether to create a receipt |
| `receipt` | `RNS.PacketReceipt | None` | Receipt object if created |
| `fromPacked` | `bool` | Whether packet was created from raw data |
| `MTU` | `int` | Maximum transmission unit |
| `sent_at` | `float | None` | Timestamp when packet was sent |
| `packet_hash` | `bytes | None` | Hash of the packet |
| `ratchet_id` | `bytes | None` | Ratchet ID used for encryption |
| `attached_interface` | `Interface | None` | Interface packet is attached to |
| `receiving_interface` | `Interface | None` | Interface packet was received on |
| `rssi` | `float | None` | Received Signal Strength Indication |
| `snr` | `float | None` | Signal-to-Noise Ratio |
| `q` | `float | None` | Link Quality |
| `ciphertext` | `bytes` | Encrypted packet data |
| `plaintext` | `bytes` | Decrypted packet data |
| `destination_hash` | `bytes` | Hash of destination |
| `destination_type` | `int` | Type of destination |
| `link` | `RNS.Link | None` | Link associated with packet |
| `map_hash` | `bytes` | Map hash (usage context-specific) |

### 5. Constructor and Instance Methods

#### `__init__(self, destination, data, packet_type=DATA, context=NONE, transport_type=RNS.Transport.BROADCAST, header_type=HEADER_1, transport_id=None, attached_interface=None, create_receipt=True, context_flag=FLAG_UNSET)`
- **Parameters:**
  - `destination`: `RNS.Destination | None`
  - `data`: `bytes`
  - `packet_type`: `int` (default: DATA)
  - `context`: `int` (default: NONE)
  - `transport_type`: `int` (default: RNS.Transport.BROADCAST)
  - `header_type`: `int` (default: HEADER_1)
  - `transport_id`: `bytes | None` (default: None)
  - `attached_interface`: `Interface | None` (default: None)
  - `create_receipt`: `bool` (default: True)
  - `context_flag`: `int` (default: FLAG_UNSET)
- **Returns:** None (constructor)

#### `get_packed_flags(self)`
- **Parameters:** None
- **Returns:** `int` - Packed flags byte

#### `pack(self)`
- **Parameters:** None
- **Returns:** `None`
- **Raises:** `IOError` if packet size exceeds MTU

#### `unpack(self)`
- **Parameters:** None
- **Returns:** `bool` - True if successful, False if malformed

#### `send(self)`
- **Parameters:** None
- **Returns:** `RNS.PacketReceipt | None | bool` - Receipt if create_receipt=True, False if failed
- **Raises:** `IOError` if packet was already sent

#### `resend(self)`
- **Parameters:** None
- **Returns:** `RNS.PacketReceipt | None | bool` - Receipt if create_receipt=True, False if failed
- **Raises:** `IOError` if packet was not sent yet

#### `prove(self, destination=None)`
- **Parameters:**
  - `destination`: `RNS.Destination | None` (default: None)
- **Returns:** `None`

#### `generate_proof_destination(self)`
- **Parameters:** None
- **Returns:** `ProofDestination` - Special destination for proof routing

#### `validate_proof_packet(self, proof_packet)`
- **Parameters:**
  - `proof_packet`: `Packet`
- **Returns:** `bool` - Validation result from receipt

#### `validate_proof(self, proof)`
- **Parameters:**
  - `proof`: `bytes`
- **Returns:** `bool` - Validation result from receipt

#### `update_hash(self)`
- **Parameters:** None
- **Returns:** `None`

#### `get_hash(self)`
- **Parameters:** None
- **Returns:** `bytes` - Full hash of hashable part

#### `getTruncatedHash(self)`
- **Parameters:** None
- **Returns:** `bytes` - Truncated hash of hashable part

#### `get_hashable_part(self)`
- **Parameters:** None
- **Returns:** `bytes` - Portion of packet used for hashing

#### `get_rssi(self)`
- **Parameters:** None
- **Returns:** `float | None` - RSSI value if available

#### `get_snr(self)`
- **Parameters:** None
- **Returns:** `float | None` - SNR value if available

#### `get_q(self)`
- **Parameters:** None
- **Returns:** `float | None` - Link quality value if available

---

## Class 2: ProofDestination

A minimal destination class used for routing proofs back to packet senders.

### 1. Static Constants

None

### 2. Static Variables

None

### 3. Static Methods

None

### 4. Instance Variables

| Name | Type |
|------|------|
| `hash` | `bytes` |
| `type` | `int` |

### 5. Constructor and Instance Methods

#### `__init__(self, packet)`
- **Parameters:**
  - `packet`: `Packet`
- **Returns:** None (constructor)

#### `encrypt(self, plaintext)`
- **Parameters:**
  - `plaintext`: `bytes`
- **Returns:** `bytes` - Same as input (no encryption)

---

## Class 3: PacketReceipt

The PacketReceipt class is used to receive notifications about Packet instances sent over the network.

### 1. Static Constants

| Name | Type | Value |
|------|------|-------|
| `FAILED` | `int` | `0x00` |
| `SENT` | `int` | `0x01` |
| `DELIVERED` | `int` | `0x02` |
| `CULLED` | `int` | `0xFF` |
| `EXPL_LENGTH` | `int` | `RNS.Identity.HASHLENGTH//8 + RNS.Identity.SIGLENGTH//8` |
| `IMPL_LENGTH` | `int` | `RNS.Identity.SIGLENGTH//8` |

### 2. Static Variables

None

### 3. Static Methods

None

### 4. Instance Variables

| Name | Type(s) | Description |
|------|---------|-------------|
| `hash` | `bytes` | Full hash of the packet |
| `truncated_hash` | `bytes` | Truncated hash of the packet |
| `sent` | `bool` | Whether packet was sent |
| `sent_at` | `float` | Timestamp when packet was sent |
| `proved` | `bool` | Whether delivery was proved |
| `status` | `int` | Status of packet (SENT, DELIVERED, FAILED, CULLED) |
| `destination` | `RNS.Destination` | Destination the packet was sent to |
| `callbacks` | `PacketReceiptCallbacks` | Callback functions object |
| `concluded_at` | `float | None` | Timestamp when receipt was concluded |
| `proof_packet` | `Packet | None` | The proof packet received |
| `timeout` | `float` | Timeout duration in seconds |

### 5. Constructor and Instance Methods

#### `__init__(self, packet)`
- **Parameters:**
  - `packet`: `Packet`
- **Returns:** None (constructor)

#### `get_status(self)`
- **Parameters:** None
- **Returns:** `int` - Status constant (SENT, DELIVERED, FAILED, CULLED)

#### `validate_proof_packet(self, proof_packet)`
- **Parameters:**
  - `proof_packet`: `Packet`
- **Returns:** `bool` - True if proof is valid, False otherwise

#### `validate_link_proof(self, proof, link, proof_packet=None)`
- **Parameters:**
  - `proof`: `bytes` - Raw proof data
  - `link`: `RNS.Link` - Link to validate against
  - `proof_packet`: `Packet | None` (default: None)
- **Returns:** `bool` - True if proof is valid, False otherwise

#### `validate_proof(self, proof, proof_packet=None)`
- **Parameters:**
  - `proof`: `bytes` - Raw proof data
  - `proof_packet`: `Packet | None` (default: None)
- **Returns:** `bool` - True if proof is valid, False otherwise

#### `get_rtt(self)`
- **Parameters:** None
- **Returns:** `float` - Round-trip time in seconds

#### `is_timed_out(self)`
- **Parameters:** None
- **Returns:** `bool` - True if timed out, False otherwise

#### `check_timeout(self)`
- **Parameters:** None
- **Returns:** `None`
- **Side Effects:** Updates status and invokes timeout callback if timed out

#### `set_timeout(self, timeout)`
- **Parameters:**
  - `timeout`: `float` - Timeout in seconds
- **Returns:** `None`

#### `set_delivery_callback(self, callback)`
- **Parameters:**
  - `callback`: `callable` - Function with signature `callback(packet_receipt)`
- **Returns:** `None`

#### `set_timeout_callback(self, callback)`
- **Parameters:**
  - `callback`: `callable` - Function with signature `callback(packet_receipt)`
- **Returns:** `None`

---

## Class 4: PacketReceiptCallbacks

A simple container class for PacketReceipt callback functions.

### 1. Static Constants

None

### 2. Static Variables

None

### 3. Static Methods

None

### 4. Instance Variables

| Name | Type |
|------|------|
| `delivery` | `callable | None` |
| `timeout` | `callable | None` |

### 5. Constructor and Instance Methods

#### `__init__(self)`
- **Parameters:** None
- **Returns:** None (constructor)
- **Side Effects:** Initializes `delivery` and `timeout` to None
