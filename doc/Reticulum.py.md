# Reticulum.py Classes Documentation

## Class 1: Reticulum

This class is used to initialise access to Reticulum within a program. You must create exactly one instance of this class before carrying out any other RNS operations, such as creating destinations or sending traffic.

### 1. Static Constants

| Name | Type | Value | Description |
|------|------|-------|-------------|
| `MTU` | `int` | `500` | The MTU that Reticulum adheres to. By default 500 bytes. |
| `LINK_MTU_DISCOVERY` | `bool` | `True` | Whether automatic link MTU discovery is enabled by default |
| `MAX_QUEUED_ANNOUNCES` | `int` | `16384` | Maximum number of queued announces |
| `QUEUED_ANNOUNCE_LIFE` | `int` | `86400` (24*60*60) | Lifetime of queued announces in seconds |
| `ANNOUNCE_CAP` | `int` | `2` | Maximum percentage of interface bandwidth for propagating announces |
| `MINIMUM_BITRATE` | `int` | `5` | Minimum bitrate required (bits per second) |
| `DEFAULT_PER_HOP_TIMEOUT` | `int` | `6` | Default timeout per hop in seconds |
| `TRUNCATED_HASHLENGTH` | `int` | `128` | Length of truncated hashes in bits |
| `HEADER_MINSIZE` | `int` | `2+1+(TRUNCATED_HASHLENGTH//8)*1` | Minimum header size in bytes |
| `HEADER_MAXSIZE` | `int` | `2+1+(TRUNCATED_HASHLENGTH//8)*2` | Maximum header size in bytes |
| `IFAC_MIN_SIZE` | `int` | `1` | Minimum IFAC size |
| `IFAC_SALT` | `bytes` | `bytes.fromhex("adf54d882c9a9b80771eb4995d702d4a3e733391b2a0f53f416d9f907e55cff8")` | Salt for IFAC derivation |
| `MDU` | `int` | `MTU - HEADER_MAXSIZE - IFAC_MIN_SIZE` | Maximum Data Unit |
| `RESOURCE_CACHE` | `int` | `86400` (24*60*60) | Resource cache lifetime in seconds |
| `JOB_INTERVAL` | `int` | `300` (5*60) | Job execution interval in seconds |
| `CLEAN_INTERVAL` | `int` | `900` (15*60) | Cache cleaning interval in seconds |
| `PERSIST_INTERVAL` | `int` | `43200` (60*60*12) | Data persistence interval in seconds |
| `GRACIOUS_PERSIST_INTERVAL` | `int` | `300` (60*5) | Gracious persist interval in seconds |

### 2. Static Variables

| Name | Type | Initial Value | Description |
|------|------|---------------|-------------|
| `router` | `Any | None` | `None` | Router instance |
| `config` | `ConfigObj | None` | `None` | Configuration object |
| `userdir` | `str` | `os.path.expanduser("~")` | User home directory |
| `configdir` | `str | None` | `None` | Configuration directory path |
| `configpath` | `str` | `""` | Path to configuration file |
| `storagepath` | `str` | `""` | Path to storage directory |
| `cachepath` | `str` | `""` | Path to cache directory |
| `interfacepath` | `str` | `""` | Path to interfaces directory |
| `__instance` | `Reticulum | None` | `None` | Singleton instance |
| `__interface_detach_ran` | `bool` | `False` | Whether interface detach has run |
| `__exit_handler_ran` | `bool` | `False` | Whether exit handler has run |
| `__transport_enabled` | `bool` | `False` | Whether transport is enabled |
| `__link_mtu_discovery` | `bool` | `LINK_MTU_DISCOVERY` | Link MTU discovery enabled |
| `__remote_management_enabled` | `bool` | `False` | Whether remote management is enabled |
| `__use_implicit_proof` | `bool` | `True` | Whether to use implicit proofs |
| `__allow_probes` | `bool` | `False` | Whether to respond to probes |
| `panic_on_interface_error` | `bool` | `False` | Whether to panic on interface errors |

### 3. Static Methods

#### `exit_handler()`
- **Parameters:** None
- **Returns:** `None`
- **Description:** Exit handler called when Reticulum shuts down. Saves data and carries out cleanup operations.

#### `sigint_handler(signal, frame)`
- **Parameters:**
  - `signal`: Signal number
  - `frame`: Current stack frame
- **Returns:** `None`
- **Description:** Handles SIGINT signal (Ctrl+C)

#### `sigterm_handler(signal, frame)`
- **Parameters:**
  - `signal`: Signal number
  - `frame`: Current stack frame
- **Returns:** `None`
- **Description:** Handles SIGTERM signal

#### `get_instance()`
- **Parameters:** None
- **Returns:** `Reticulum | None`
- **Description:** Returns the currently running Reticulum instance

#### `should_use_implicit_proof()`
- **Parameters:** None
- **Returns:** `bool`
- **Description:** Returns whether proofs sent are explicit or implicit

#### `transport_enabled()`
- **Parameters:** None
- **Returns:** `bool`
- **Description:** Returns whether Transport is enabled for the running instance

#### `link_mtu_discovery()`
- **Parameters:** None
- **Returns:** `bool`
- **Description:** Returns whether link MTU discovery is enabled

#### `remote_management_enabled()`
- **Parameters:** None
- **Returns:** `bool`
- **Description:** Returns whether remote management is enabled

#### `probe_destination_enabled()`
- **Parameters:** None
- **Returns:** `bool`
- **Description:** Returns whether probe responses are enabled

### 4. Instance Variables

| Name | Type(s) | Description |
|------|---------|-------------|
| `local_interface_port` | `int` | Port for local shared instance (default: 37428) |
| `local_control_port` | `int` | Port for instance control (default: 37429) |
| `local_socket_path` | `str | None` | Path for AF_UNIX socket |
| `share_instance` | `bool` | Whether to share this instance |
| `shared_instance_type` | `str | None` | Type of shared instance ("tcp" or "unix") |
| `rpc_listener` | `multiprocessing.connection.Listener | None` | RPC listener for shared instance |
| `rpc_key` | `bytes | None` | Authentication key for RPC |
| `rpc_type` | `str` | RPC connection type ("AF_INET" or "AF_UNIX") |
| `rpc_addr` | `tuple | str` | RPC address (tuple for TCP, string for Unix) |
| `use_af_unix` | `bool` | Whether to use AF_UNIX sockets |
| `ifac_salt` | `bytes` | Salt for IFAC derivation |
| `requested_loglevel` | `int | None` | Requested log level |
| `requested_verbosity` | `int | None` | Requested verbosity level |
| `is_shared_instance` | `bool` | Whether this is a shared instance |
| `shared_instance_interface` | `Interface | None` | The shared instance interface |
| `require_shared` | `bool` | Whether a shared instance is required |
| `is_connected_to_shared_instance` | `bool` | Whether connected to shared instance |
| `is_standalone_instance` | `bool` | Whether this is a standalone instance |
| `jobs_thread` | `threading.Thread | None` | Background jobs thread |
| `last_data_persist` | `float` | Timestamp of last data persistence |
| `last_cache_clean` | `float` | Timestamp of last cache cleaning |
| `config` | `ConfigObj` | Configuration object |

### 5. Constructor and Instance Methods

#### `__init__(self, configdir=None, loglevel=None, logdest=None, verbosity=None, require_shared_instance=False, shared_instance_type=None)`
- **Parameters:**
  - `configdir`: `str | None` - Full path to a Reticulum configuration directory
  - `loglevel`: `int | None` - Log level (0-7)
  - `logdest`: `int | callable | None` - Log destination (RNS.LOG_FILE or callable)
  - `verbosity`: `int | None` - Additional verbosity level
  - `require_shared_instance`: `bool` - Whether to require existing shared instance
  - `shared_instance_type`: `str | None` - Type of shared instance ("tcp" or "unix")
- **Returns:** `None`
- **Description:** Initializes and starts a Reticulum instance. This must be done before any other operations.
- **Raises:** `OSError` if Reticulum is already running

#### `__start_jobs(self)`
- **Parameters:** None
- **Returns:** `None`
- **Description:** Starts the background jobs thread (private method)

#### `__jobs(self)`
- **Parameters:** None
- **Returns:** `None`
- **Description:** Background job loop that periodically cleans caches and persists data (private method)

#### `__start_local_interface(self)`
- **Parameters:** None
- **Returns:** `None`
- **Description:** Starts the local shared instance interface or connects to existing instance (private method)

#### `__apply_config(self)`
- **Parameters:** None
- **Returns:** `None`
- **Description:** Applies configuration from config file to the instance (private method)

#### `_add_interface(self, interface, mode=None, configured_bitrate=None, ifac_size=None, ifac_netname=None, ifac_netkey=None, announce_cap=None, announce_rate_target=None, announce_rate_grace=None, announce_rate_penalty=None)`
- **Parameters:**
  - `interface`: `Interface` - Interface instance to add
  - `mode`: `int | None` - Interface mode
  - `configured_bitrate`: `int | None` - Configured bitrate
  - `ifac_size`: `int | None` - IFAC size in bytes
  - `ifac_netname`: `str | None` - Network name for IFAC
  - `ifac_netkey`: `str | None` - Network key for IFAC
  - `announce_cap`: `float | None` - Announce capacity percentage
  - `announce_rate_target`: `int | None` - Announce rate target
  - `announce_rate_grace`: `int | None` - Announce rate grace period
  - `announce_rate_penalty`: `int | None` - Announce rate penalty
- **Returns:** `None`
- **Description:** Adds an interface to the transport (protected method)

#### `_should_persist_data(self)`
- **Parameters:** None
- **Returns:** `None`
- **Description:** Checks if data should be persisted and does so if needed (protected method)

#### `__persist_data(self)`
- **Parameters:** None
- **Returns:** `None`
- **Description:** Persists transport and identity data to disk (private method)

#### `__clean_caches(self)`
- **Parameters:** None
- **Returns:** `None`
- **Description:** Cleans expired resources and packet caches (private method)

#### `__create_default_config(self)`
- **Parameters:** None
- **Returns:** `None`
- **Description:** Creates a default configuration file (private method)

#### `rpc_loop(self)`
- **Parameters:** None
- **Returns:** `None`
- **Description:** Main loop for handling RPC requests from local clients

#### `get_rpc_client(self)`
- **Parameters:** None
- **Returns:** `multiprocessing.connection.Client`
- **Description:** Creates and returns an RPC client connection

#### `get_interface_stats(self)`
- **Parameters:** None
- **Returns:** `dict`
- **Description:** Returns statistics for all interfaces including traffic, airtime, battery state, etc.

#### `get_path_table(self, max_hops=None)`
- **Parameters:**
  - `max_hops`: `int | None` - Maximum number of hops to include
- **Returns:** `list[dict]`
- **Description:** Returns the path table with entries for known destinations

#### `get_rate_table(self)`
- **Parameters:** None
- **Returns:** `list[dict]`
- **Description:** Returns the announce rate table tracking rate violations

#### `drop_path(self, destination)`
- **Parameters:**
  - `destination`: `bytes` - Destination hash
- **Returns:** `bool`
- **Description:** Expires a path entry for the specified destination

#### `drop_all_via(self, transport_hash)`
- **Parameters:**
  - `transport_hash`: `bytes` - Transport node hash
- **Returns:** `int`
- **Description:** Drops all paths that go via the specified transport. Returns count of dropped paths.

#### `drop_announce_queues(self)`
- **Parameters:** None
- **Returns:** `int`
- **Description:** Drops all queued announces. Returns count of dropped announces.

#### `get_next_hop_if_name(self, destination)`
- **Parameters:**
  - `destination`: `bytes` - Destination hash
- **Returns:** `str`
- **Description:** Returns the name of the interface for the next hop to destination

#### `get_first_hop_timeout(self, destination)`
- **Parameters:**
  - `destination`: `bytes` - Destination hash
- **Returns:** `float`
- **Description:** Returns the timeout for the first hop to destination

#### `get_next_hop(self, destination)`
- **Parameters:**
  - `destination`: `bytes` - Destination hash
- **Returns:** `bytes | None`
- **Description:** Returns the next hop transport hash for the destination

#### `get_link_count(self)`
- **Parameters:** None
- **Returns:** `int`
- **Description:** Returns the number of active links

#### `get_packet_rssi(self, packet_hash)`
- **Parameters:**
  - `packet_hash`: `bytes` - Packet hash
- **Returns:** `float | None`
- **Description:** Returns the RSSI for a packet if available

#### `get_packet_snr(self, packet_hash)`
- **Parameters:**
  - `packet_hash`: `bytes` - Packet hash
- **Returns:** `float | None`
- **Description:** Returns the SNR for a packet if available

#### `get_packet_q(self, packet_hash)`
- **Parameters:**
  - `packet_hash`: `bytes` - Packet hash
- **Returns:** `float | None`
- **Description:** Returns the link quality for a packet if available

#### `halt_interface(self, interface)`
- **Parameters:**
  - `interface`: `Interface` - Interface to halt
- **Returns:** `None`
- **Description:** Halts an interface (placeholder - not implemented)

#### `resume_interface(self, interface)`
- **Parameters:**
  - `interface`: `Interface` - Interface to resume
- **Returns:** `None`
- **Description:** Resumes an interface (placeholder - not implemented)

#### `reload_interface(self, interface)`
- **Parameters:**
  - `interface`: `Interface` - Interface to reload
- **Returns:** `None`
- **Description:** Reloads an interface (placeholder - not implemented)

---

## Summary

The Reticulum.py file contains **1 class**:

1. **Reticulum** - Main class for initializing and managing a Reticulum network instance
   - 18 static constants
   - 17 static variables  
   - 9 static methods
   - 21 instance variables
   - 29 instance methods (including constructor)
