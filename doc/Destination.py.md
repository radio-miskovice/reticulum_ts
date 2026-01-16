# Destination Class Members

## 1. Static Constants

| Name | Type | Value |
|------|------|-------|
| `SINGLE` | `int` | `0x00` |
| `GROUP` | `int` | `0x01` |
| `PLAIN` | `int` | `0x02` |
| `LINK` | `int` | `0x03` |
| `types` | `list[int]` | `[SINGLE, GROUP, PLAIN, LINK]` |
| `PROVE_NONE` | `int` | `0x21` |
| `PROVE_APP` | `int` | `0x22` |
| `PROVE_ALL` | `int` | `0x23` |
| `proof_strategies` | `list[int]` | `[PROVE_NONE, PROVE_APP, PROVE_ALL]` |
| `ALLOW_NONE` | `int` | `0x00` |
| `ALLOW_ALL` | `int` | `0x01` |
| `ALLOW_LIST` | `int` | `0x02` |
| `request_policies` | `list[int]` | `[ALLOW_NONE, ALLOW_ALL, ALLOW_LIST]` |
| `IN` | `int` | `0x11` |
| `OUT` | `int` | `0x12` |
| `directions` | `list[int]` | `[IN, OUT]` |
| `PR_TAG_WINDOW` | `int` | `30` |
| `RATCHET_COUNT` | `int` | `512` |
| `RATCHET_INTERVAL` | `int` | `1800` (30*60) |

## 2. Static Variables

None

## 3. Static Methods

### `expand_name(identity, app_name, *aspects)`
- **Parameters:**
  - `identity`: `RNS.Identity | None`
  - `app_name`: `str`
  - `*aspects`: `str` (variable number)
- **Returns:** `str` - Full human-readable name of the destination

### `hash(identity, app_name, *aspects)`
- **Parameters:**
  - `identity`: `RNS.Identity | bytes | None`
  - `app_name`: `str`
  - `*aspects`: `str` (variable number)
- **Returns:** `bytes` - Destination hash (truncated hash length)

### `app_and_aspects_from_name(full_name)`
- **Parameters:**
  - `full_name`: `str`
- **Returns:** `tuple[str, list[str]]` - (app_name, list of aspects)

### `hash_from_name_and_identity(full_name, identity)`
- **Parameters:**
  - `full_name`: `str`
  - `identity`: `RNS.Identity`
- **Returns:** `bytes` - Destination hash

## 4. Instance Variables

| Name | Type(s) | Description |
|------|---------|-------------|
| `accept_link_requests` | `bool` | Whether destination accepts incoming link requests |
| `callbacks` | `Callbacks` | Object holding callback functions |
| `request_handlers` | `dict[bytes, list]` | Dictionary of request handlers (key: path_hash) |
| `type` | `int` | Destination type (SINGLE, GROUP, PLAIN, LINK) |
| `direction` | `int` | Destination direction (IN, OUT) |
| `proof_strategy` | `int` | Proof strategy (PROVE_NONE, PROVE_APP, PROVE_ALL) |
| `ratchets` | `list[tuple]` | None | List of ratchet keys |
| `ratchets_path` | `str` | None | Path to ratchet storage file |
| `ratchet_interval` | `int` | Minimum interval between ratchet rotations (seconds) |
| `ratchet_file_lock` | `threading.Lock` | Lock for ratchet file operations |
| `retained_ratchets` | `int` | Number of ratchet keys to retain |
| `latest_ratchet_time` | `float` | None | Timestamp of latest ratchet rotation |
| `latest_ratchet_id` | `bytes` | None | ID of latest ratchet |
| `_Destination__enforce_ratchets` | `bool` | Whether to enforce ratchet-only decryption (private) |
| `mtu` | `int` | Maximum transmission unit |
| `path_responses` | `dict[bytes, list]` | Dictionary of path responses (key: tag, value: [timestamp, announce_data]) |
| `links` | `list[RNS.Link]` | List of links to this destination |
| `identity` | `RNS.Identity` | None | Identity associated with destination |
| `name` | `str` | Full name of destination |
| `hash` | `bytes` | Destination address hash |
| `name_hash` | `bytes` | Hash of destination name (without identity) |
| `hexhash` | `str` | Hexadecimal string representation of hash |
| `default_app_data` | `bytes | callable | None` | Default app data for announces |
| `callback` | `callable` | None | Legacy callback (deprecated) |
| `proofcallback` | `callable` | None | Legacy proof callback (deprecated) |
| `prv_bytes` | `bytes` | Private key bytes (GROUP type only) |
| `prv` | `Token` | Token object for encryption (GROUP type only) |

## 5. Constructor and Instance Methods

### `__init__(self, identity, direction, type, app_name, *aspects)`
- **Parameters:**
  - `identity`: `RNS.Identity | None`
  - `direction`: `int` (IN or OUT)
  - `type`: `int` (SINGLE, GROUP, PLAIN, LINK)
  - `app_name`: `str`
  - `*aspects`: `str` (variable number)
- **Returns:** None (constructor)

### `__str__(self)`
- **Parameters:** None
- **Returns:** `str` - Human-readable representation of destination

### `_clean_ratchets(self)`
- **Parameters:** None
- **Returns:** `None`

### `_persist_ratchets(self)`
- **Parameters:** None
- **Returns:** `None`
- **Raises:** `OSError` if write fails

### `rotate_ratchets(self)`
- **Parameters:** None
- **Returns:** `bool` - True if successful, False otherwise

### `announce(self, app_data=None, path_response=False, attached_interface=None, tag=None, send=True)`
- **Parameters:**
  - `app_data`: `bytes | None`
  - `path_response`: `bool`
  - `attached_interface`: `Interface | None`
  - `tag`: `bytes | None`
  - `send`: `bool`
- **Returns:** `RNS.Packet | None` - Announce packet if send=False, otherwise None

### `accepts_links(self, accepts=None)`
- **Parameters:**
  - `accepts`: `bool | None`
- **Returns:** `bool | None` - Current state if accepts=None, otherwise None

### `set_link_established_callback(self, callback)`
- **Parameters:**
  - `callback`: `callable` - Function with signature `callback(link)`
- **Returns:** `None`

### `set_packet_callback(self, callback)`
- **Parameters:**
  - `callback`: `callable` - Function with signature `callback(data, packet)`
- **Returns:** `None`

### `set_proof_requested_callback(self, callback)`
- **Parameters:**
  - `callback`: `callable` - Function with signature `callback(packet)` returning `bool`
- **Returns:** `None`

### `set_proof_strategy(self, proof_strategy)`
- **Parameters:**
  - `proof_strategy`: `int` (PROVE_NONE, PROVE_APP, PROVE_ALL)
- **Returns:** `None`
- **Raises:** `TypeError` if invalid strategy

### `register_request_handler(self, path, response_generator=None, allow=ALLOW_NONE, allowed_list=None, auto_compress=True)`
- **Parameters:**
  - `path`: `str`
  - `response_generator`: `callable | None` - Function with signature `response_generator(path, data, request_id, link_id, remote_identity, requested_at)`
  - `allow`: `int` (ALLOW_NONE, ALLOW_ALL, ALLOW_LIST)
  - `allowed_list`: `list[bytes] | None`
  - `auto_compress`: `bool | int`
- **Returns:** `None`
- **Raises:** `ValueError` if invalid arguments

### `deregister_request_handler(self, path)`
- **Parameters:**
  - `path`: `str`
- **Returns:** `bool` - True if deregistered, False otherwise

### `receive(self, packet)`
- **Parameters:**
  - `packet`: `RNS.Packet`
- **Returns:** `bool` - True if successful, False otherwise

### `incoming_link_request(self, data, packet)`
- **Parameters:**
  - `data`: `bytes`
  - `packet`: `RNS.Packet`
- **Returns:** `None`

### `_reload_ratchets(self, ratchets_path)`
- **Parameters:**
  - `ratchets_path`: `str`
- **Returns:** `None`
- **Raises:** `OSError` if read fails, `KeyError` if signature invalid

### `enable_ratchets(self, ratchets_path)`
- **Parameters:**
  - `ratchets_path`: `str`
- **Returns:** `bool` - True if successful
- **Raises:** `ValueError` if path not specified

### `enforce_ratchets(self)`
- **Parameters:** None
- **Returns:** `bool` - True if successful, False if ratchets not enabled

### `set_retained_ratchets(self, retained_ratchets)`
- **Parameters:**
  - `retained_ratchets`: `int`
- **Returns:** `bool` - True if successful, False otherwise

### `set_ratchet_interval(self, interval)`
- **Parameters:**
  - `interval`: `int` - Interval in seconds
- **Returns:** `bool` - True if successful, False otherwise

### `create_keys(self)`
- **Parameters:** None
- **Returns:** `None`
- **Raises:** `TypeError` if called on incompatible destination type

### `get_private_key(self)`
- **Parameters:** None
- **Returns:** `bytes` - Private key
- **Raises:** `TypeError` if called on incompatible destination type

### `load_private_key(self, key)`
- **Parameters:**
  - `key`: `bytes`
- **Returns:** `None`
- **Raises:** `TypeError` if called on incompatible destination type

### `load_public_key(self, key)`
- **Parameters:**
  - `key`: `bytes`
- **Returns:** `None`
- **Raises:** `TypeError` always (not supported)

### `encrypt(self, plaintext)`
- **Parameters:**
  - `plaintext`: `bytes`
- **Returns:** `bytes` - Encrypted data
- **Raises:** `ValueError` if no key available

### `decrypt(self, ciphertext)`
- **Parameters:**
  - `ciphertext`: `bytes`
- **Returns:** `bytes | None` - Decrypted data or None if failed
- **Raises:** `ValueError` if no key available

### `sign(self, message)`
- **Parameters:**
  - `message`: `bytes`
- **Returns:** `bytes | None` - Signature or None if not SINGLE type

### `set_default_app_data(self, app_data=None)`
- **Parameters:**
  - `app_data`: `bytes | callable | None`
- **Returns:** `None`

### `clear_default_app_data(self)`
- **Parameters:** None
- **Returns:** `None`

---

## Nested Class: Callbacks

### Instance Variables
| Name | Type |
|------|------|
| `link_established` | `callable | None` |
| `packet` | `callable | None` |
| `proof_requested` | `callable | None` |

### Constructor
- `__init__(self)` - Initializes all callbacks to None
