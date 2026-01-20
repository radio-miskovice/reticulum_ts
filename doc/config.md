# Reticulum Configuration File Documentation

This document provides a comprehensive reference for all configuration options available in the Reticulum configuration file. The configuration file uses INI-style format with sections and key-value pairs.

## Configuration Sections

The Reticulum configuration file is organized into the following top-level sections:

1. `[logging]` - Logging configuration
2. `[reticulum]` - Core Reticulum settings
3. `[interfaces]` - Network interface definitions

---

## [logging] Section

Controls logging behavior for the Reticulum instance.

### Options

#### `loglevel`
- **Type:** Integer (0-7)
- **Default:** Varies by configuration
- **Reticulum Property:** `RNS.loglevel` (global)
- **Description:** Sets the verbosity level of log output
  - 0: Critical errors only
  - 1: Errors
  - 2: Warnings
  - 3: Notices
  - 4: Info
  - 5: Verbose
  - 6: Debug
  - 7: Extreme (very verbose debugging)
- **Notes:** Can be overridden by command-line arguments; adjusted automatically if verbosity flag is used

---

## [reticulum] Section

Core Reticulum settings that control instance behavior, shared instance management, transport, and security features.

### Options

#### `share_instance`
- **Type:** Boolean
- **Default:** `true`
- **Reticulum Property:** `self.share_instance`
- **Description:** Whether this instance should be available as a shared instance for other local processes to connect to

#### `instance_name`
- **Type:** String
- **Default:** `"default"`
- **Platform:** Unix-like systems only (when AF_UNIX sockets are available)
- **Reticulum Property:** `self.local_socket_path`
- **Description:** Name identifier for the instance socket path
- **Notes:** Used to create unique socket paths for multiple Reticulum instances on the same system

#### `shared_instance_type`
- **Type:** String (enum)
- **Values:** `tcp`, `unix`
- **Default:** Platform-dependent (`unix` on Unix-like systems, `tcp` on Windows)
- **Reticulum Property:** `self.shared_instance_type`
- **Description:** Transport mechanism for shared instance communication
  - `tcp`: Use TCP/IP sockets (cross-platform)
  - `unix`: Use Unix domain sockets (more efficient on Unix-like systems)

#### `shared_instance_port`
- **Type:** Integer
- **Default:** `37428`
- **Reticulum Property:** `self.local_interface_port`
- **Description:** TCP port number for shared instance data interface

#### `instance_control_port`
- **Type:** Integer
- **Default:** `37429`
- **Reticulum Property:** `self.local_control_port`
- **Description:** TCP port number for RPC control interface

#### `rpc_key`
- **Type:** Hexadecimal string
- **Default:** Auto-generated from transport identity
- **Reticulum Property:** `self.rpc_key`
- **Description:** Authentication key for RPC connections to the shared instance
- **Format:** Hexadecimal string representation of bytes
- **Notes:** Falls back to default if invalid hex is provided

#### `enable_transport`
- **Type:** Boolean
- **Default:** `false`
- **Reticulum Property:** `Reticulum.__transport_enabled` (class private static)
- **Description:** Enable Transport mode to route traffic for other peers
- **When enabled:**
  - Routes packets for other peers
  - Responds to path requests
  - Propagates announces across the network
  - Acts as a mesh network node

#### `link_mtu_discovery`
- **Type:** Boolean
- **Default:** `true` (in current version)
- **Reticulum Property:** `Reticulum.__link_mtu_discovery` (class private static)
- **Description:** Enable automatic MTU discovery for links
- **Benefits:** Significantly increases throughput over fast links
- **Requirements:** All intermediary hops must also support this feature

#### `enable_remote_management`
- **Type:** Boolean
- **Default:** `false`
- **Reticulum Property:** `Reticulum.__remote_management_enabled` (class private static)
- **Description:** Allow remote management of this Reticulum instance
- **Security:** Should only be enabled with proper `remote_management_allowed` ACL

#### `remote_management_allowed`
- **Type:** Array of hexadecimal strings
- **Default:** Empty list
- **Reticulum Property:** `RNS.Transport.remote_management_allowed` (list, appended)
- **Description:** Access Control List of identity hashes allowed to remotely manage this instance
- **Format:** Each entry is a 32-character hexadecimal string (16 bytes)
- **Validation:** Must be exact length matching `TRUNCATED_HASHLENGTH`

#### `respond_to_probes`
- **Type:** Boolean
- **Default:** `false`
- **Reticulum Property:** `Reticulum.__allow_probes` (class private static)
- **Description:** Whether to respond to network probe requests
- **Use case:** Enables network discovery and topology mapping

#### `force_shared_instance_bitrate`
- **Type:** Integer (bits per second)
- **Default:** None (uses actual interface bitrate)
- **Reticulum Property:** `Reticulum._force_shared_instance_bitrate` (class static)
- **Description:** Override the bitrate reported by shared instance interface
- **Warning:** For testing/debugging purposes; can affect routing decisions

#### `panic_on_interface_error`
- **Type:** Boolean
- **Default:** `false`
- **Reticulum Property:** `Reticulum.panic_on_interface_error` (class static)
- **Description:** Whether to terminate the entire Reticulum instance if any interface fails
- **Use case:** Strict operation mode where interface failures are critical

#### `use_implicit_proof`
- **Type:** Boolean
- **Default:** `true`
- **Reticulum Property:** `Reticulum.__use_implicit_proof` (class private static)
- **Description:** Whether to use implicit proofs for packet delivery confirmation
- **Modes:**
  - `true`: Implicit proofs (more efficient, standard mode)
  - `false`: Explicit proofs (every packet receives explicit acknowledgment)

---

## [interfaces] Section

The `interfaces` section contains subsections, where each subsection defines one network interface. The subsection name becomes the interface identifier.

### Interface Subsection Format

```ini
[interfaces]
  [[interface_name]]
    type = InterfaceType
    enabled = true
    # ... interface-specific options ...
```

### Common Interface Options

These options are available for all interface types:

#### `type`
- **Type:** String (enum)
- **Required:** Yes
- **Reticulum Property:** Used for interface instantiation (not stored)
- **Values:** 
  - `AutoInterface`
  - `BackboneInterface`
  - `BackboneClientInterface`
  - `UDPInterface`
  - `TCPServerInterface`
  - `TCPClientInterface`
  - `I2PInterface`
  - `SerialInterface`
  - `PipeInterface`
  - `KISSInterface`
  - `AX25KISSInterface`
  - `RNodeInterface`
  - `RNodeMultiInterface`
  - `WeaveInterface`
  - Custom interface types (loaded from user modules)
- **Description:** Specifies the interface implementation to use

#### `enabled` (or `interface_enabled`)
- **Type:** Boolean
- **Required:** Yes
- **Reticulum Property:** Controls interface creation (not stored as property)
- **Description:** Whether this interface should be activated
- **Note:** Disabled interfaces are skipped during initialization

#### `mode` (or `interface_mode`)
- **Type:** String (enum)
- **Default:** `full`
- **Reticulum Property:** `interface.mode`
- **Values:**
  - `full`: Full mesh network participation
  - `access_point` / `accesspoint` / `ap`: Access point mode
  - `pointtopoint` / `ptp`: Point-to-point connection
  - `roaming`: Mobile/roaming mode
  - `boundary`: Boundary/gateway between networks
  - `gateway` / `gw`: Gateway mode
- **Description:** Operational mode for the interface

#### `outgoing`
- **Type:** Boolean
- **Default:** `true`
- **Reticulum Property:** `interface.OUT`
- **Description:** Whether the interface can send outgoing packets
- **Use case:** Set to `false` for receive-only interfaces

#### `ifac_size`
- **Type:** Integer (bits)
- **Minimum:** `8` bits (1 byte)
- **Default:** Interface-specific default
- **Reticulum Property:** `interface.ifac_size`
- **Description:** Size of Interface Access Control authentication data
- **Notes:** Value is divided by 8 to get byte size

#### `networkname` (or `network_name`)
- **Type:** String
- **Default:** None
- **Reticulum Property:** `interface.ifac_netname`
- **Description:** Network name for Interface Access Control (IFAC)
- **Use case:** Isolate traffic to specific named networks

#### `passphrase` (or `pass_phrase`)
- **Type:** String
- **Default:** None
- **Reticulum Property:** `interface.ifac_netkey`
- **Description:** Passphrase for Interface Access Control (IFAC)
- **Security:** Combined with network name to derive authentication keys

#### `bitrate`
- **Type:** Integer (bits per second)
- **Minimum:** `5` bps (MINIMUM_BITRATE)
- **Default:** Interface-specific
- **Reticulum Property:** `interface.bitrate`
- **Description:** Configured bitrate for the interface
- **Notes:** Used for bandwidth calculations and announce rate limiting

#### `announce_cap`
- **Type:** Float (percentage)
- **Range:** 0.0 - 100.0
- **Default:** `2` (2% of interface bandwidth)
- **Reticulum Property:** `interface.announce_cap`
- **Description:** Maximum percentage of interface bandwidth that can be used for propagating announces

### Ingress Control Options

Options for controlling incoming announce traffic:

#### `ingress_control`
- **Type:** Boolean
- **Default:** `true`
- **Reticulum Property:** `interface.ingress_control`
- **Description:** Enable ingress control to manage incoming announce traffic

#### `ic_max_held_announces`
- **Type:** Integer
- **Reticulum Property:** `interface.ic_max_held_announces`
- **Description:** Maximum number of announces that can be held in queue

#### `ic_burst_hold`
- **Type:** Float (seconds)
- **Reticulum Property:** `interface.ic_burst_hold`
- **Description:** Time to hold announces during burst detection

#### `ic_burst_freq_new`
- **Type:** Float
- **Reticulum Property:** `interface.ic_burst_freq_new`
- **Description:** Burst frequency threshold for new announces

#### `ic_burst_freq`
- **Type:** Float
- **Reticulum Property:** `interface.ic_burst_freq`
- **Description:** Burst frequency threshold for known announces

#### `ic_new_time`
- **Type:** Float (seconds)
- **Reticulum Property:** `interface.ic_new_time`
- **Description:** Time window for considering an announce as "new"

#### `ic_burst_penalty`
- **Type:** Float (seconds)
- **Reticulum Property:** `interface.ic_burst_penalty`
- **Description:** Penalty time applied when burst is detected

#### `ic_held_release_interval`
- **Type:** Float (seconds)
- **Reticulum Property:** `interface.ic_held_release_interval`
- **Description:** Interval at which held announces are released

### Announce Rate Limiting Options

#### `announce_rate_target`
- **Type:** Integer (announces per time period)
- **Default:** None (disabled)
- **Reticulum Property:** `interface.announce_rate_target`
- **Description:** Target maximum rate for announces from a single destination
- **Notes:** When set, enables per-source announce rate limiting

#### `announce_rate_grace`
- **Type:** Integer
- **Default:** `0` (when announce_rate_target is set)
- **Reticulum Property:** `interface.announce_rate_grace`
- **Description:** Number of grace announce violations before penalties apply

#### `announce_rate_penalty`
- **Type:** Integer (seconds)
- **Default:** `0` (when announce_rate_target is set)
- **Reticulum Property:** `interface.announce_rate_penalty`
- **Description:** Penalty duration to block announces from violating sources

---

## Interface-Specific Options

Different interface types support specific configuration options beyond the common interface options listed above.

### AutoInterface

Auto-discovery interface for local network peers using multicast.

#### `group_id`
- **Type:** String
- **Default:** `"reticulum"`
- **Description:** Multicast group ID for peer discovery

#### `discovery_scope`
- **Type:** String
- **Default:** `"link"`
- **Values:** `link`, `admin`, `site`, `organisation`, `global`
- **Description:** IPv6 multicast scope for peer discovery

#### `discovery_port`
- **Type:** Integer
- **Required:** No
- **Description:** UDP port for multicast peer discovery

#### `multicast_address_type`
- **Type:** String
- **Default:** `"temporary"`
- **Values:** `permanent`, `temporary`
- **Description:** Type of multicast address to use

#### `data_port`
- **Type:** Integer
- **Required:** No
- **Description:** UDP port for data transmission

#### `devices`
- **Type:** Array of strings
- **Required:** No
- **Description:** List of allowed network interface names to use for auto-discovery

#### `ignored_devices`
- **Type:** Array of strings
- **Required:** No
- **Description:** List of network interface names to ignore during auto-discovery

---

### AX25KISSInterface

AX.25 protocol over KISS TNC (Terminal Node Controller) via TCP connection.

#### `preamble`
- **Type:** Integer (milliseconds)
- **Default:** `350`
- **Description:** Transmit preamble (key-up) time in milliseconds

#### `txtail`
- **Type:** Integer (milliseconds)
- **Default:** `20`
- **Description:** Transmit tail time in milliseconds

#### `persistence`
- **Type:** Integer
- **Default:** `64`
- **Range:** 0-255
- **Description:** Carrier sense persistence parameter for CSMA

#### `slottime`
- **Type:** Integer (milliseconds)
- **Default:** `20`
- **Description:** Slot time (inter-frame delay) in milliseconds

#### `flow_control`
- **Type:** Boolean
- **Default:** `false`
- **Description:** Enable flow control for TNC communication

#### `host`
- **Type:** String
- **Default:** `"localhost"`
- **Description:** TCP hostname or IP address for KISS TNC connection

#### `port`
- **Type:** Integer
- **Default:** `8001`
- **Description:** TCP port for KISS TNC connection

#### `callsign`
- **Type:** String
- **Default:** `""`
- **Length:** 3-6 characters
- **Description:** Amateur radio callsign for AX.25 source address

#### `ssid`
- **Type:** Integer
- **Default:** `-1`
- **Range:** 0-15 (or -1 for none)
- **Description:** AX.25 SSID (Secondary Station Identifier)

---

### KISSInterface

KISS protocol interface over serial port for TNCs and modems.

#### `port`
- **Type:** String
- **Required:** Yes
- **Description:** Serial port device path (e.g., `/dev/ttyUSB0`, `COM3`)

#### `speed`
- **Type:** Integer
- **Default:** `9600`
- **Description:** Serial port baud rate in bits per second

#### `databits`
- **Type:** Integer
- **Default:** `8`
- **Values:** 5, 6, 7, 8
- **Description:** Number of data bits

#### `parity`
- **Type:** String
- **Default:** `"N"`
- **Values:** `N` (none), `E` (even), `O` (odd)
- **Description:** Parity checking mode

#### `stopbits`
- **Type:** Integer
- **Default:** `1`
- **Values:** 1, 2
- **Description:** Number of stop bits

#### `preamble`
- **Type:** Integer (milliseconds)
- **Default:** `350`
- **Description:** Transmit preamble (key-up) time

#### `txtail`
- **Type:** Integer (milliseconds)
- **Default:** `20`
- **Description:** Transmit tail time

#### `persistence`
- **Type:** Integer
- **Default:** `64`
- **Range:** 0-255
- **Description:** Carrier sense persistence parameter

#### `slottime`
- **Type:** Integer (milliseconds)
- **Default:** `20`
- **Description:** Slot time (inter-frame delay)

#### `flow_control`
- **Type:** Boolean
- **Default:** `false`
- **Description:** Enable flow control for TNC communication

#### `id_interval`
- **Type:** Integer (seconds)
- **Required:** No
- **Description:** Beacon interval in seconds for station identification

#### `id_callsign`
- **Type:** String
- **Default:** `""`
- **Description:** Callsign or identification data for periodic beacon

---

### LocalClientInterface

Client interface for connecting to a local Reticulum shared instance.

#### `target_port`
- **Type:** Integer
- **Required:** No
- **Description:** TCP port to connect to for local connections

#### `socket_path`
- **Type:** String
- **Required:** No
- **Platform:** Unix-like systems (when AF_UNIX is supported)
- **Description:** Unix socket path to connect to

---

### LocalServerInterface

Server interface for accepting connections from local Reticulum clients.

#### `bind_port`
- **Type:** Integer
- **Required:** No
- **Description:** TCP port to bind to for accepting client connections

#### `socket_path`
- **Type:** String
- **Required:** No
- **Platform:** Unix-like systems (when AF_UNIX is supported)
- **Description:** Unix socket path to bind to

---

### TCPClientInterface

TCP client interface for connecting to remote Reticulum instances.

#### `host`
- **Type:** String
- **Default:** `"localhost"`
- **Description:** Target hostname or IP address to connect to

#### `port`
- **Type:** Integer
- **Default:** `5000`
- **Description:** Target TCP port to connect to

---

### TCPServerInterface

TCP server interface for accepting connections from remote Reticulum instances.

#### `address`
- **Type:** String
- **Default:** `"0.0.0.0"`
- **Description:** Bind address (use `0.0.0.0` for all interfaces, or specific IP)

#### `port`
- **Type:** Integer
- **Default:** `5000`
- **Description:** TCP port to bind to

---

### SerialInterface

Generic serial port interface for direct serial communication.

#### `port`
- **Type:** String
- **Required:** Yes
- **Description:** Serial port device path (e.g., `/dev/ttyUSB0`, `COM1`)

#### `speed`
- **Type:** Integer
- **Default:** `9600`
- **Description:** Serial port baud rate in bits per second

#### `databits`
- **Type:** Integer
- **Default:** `8`
- **Values:** 5, 6, 7, 8
- **Description:** Number of data bits

#### `parity`
- **Type:** String
- **Default:** `"N"`
- **Values:** `N` (none), `E` (even), `O` (odd)
- **Description:** Parity checking mode

#### `stopbits`
- **Type:** Integer
- **Default:** `1`
- **Values:** 1, 2
- **Description:** Number of stop bits

---

### RNodeInterface

Interface for RNode LoRa radio devices.

#### `port`
- **Type:** String
- **Default:** `"/dev/ttyUSB0"`
- **Description:** Serial port device path where RNode is connected

#### `frequency`
- **Type:** Integer (Hz)
- **Default:** `867000000` (867 MHz)
- **Range:** 137 MHz - 3 GHz
- **Description:** Operating radio frequency in Hz

#### `bandwidth`
- **Type:** Integer (Hz)
- **Default:** `125000` (125 kHz)
- **Description:** LoRa bandwidth in Hz

#### `txpower`
- **Type:** Integer (dBm)
- **Default:** `14`
- **Description:** Transmission power in dBm

#### `sf`
- **Type:** Integer
- **Default:** `7`
- **Range:** 7-12
- **Description:** LoRa spreading factor (higher = longer range, lower speed)

#### `cr`
- **Type:** Integer
- **Default:** `5`
- **Range:** 5-8
- **Description:** LoRa coding rate (forward error correction)

---

### RNodeMultiInterface

Interface for RNode devices with multiple virtual interfaces.

#### `port`
- **Type:** String
- **Default:** `"/dev/ttyUSB0"`
- **Description:** Serial port device path where RNode is connected

---

### PipeInterface

Interface that pipes data to/from an external program.

#### `command`
- **Type:** String
- **Required:** Yes
- **Description:** External command to execute for piping data to/from

---

### I2PInterface

Interface for anonymous networking over the I2P (Invisible Internet Project) network.

#### `storagepath`
- **Type:** String
- **Required:** No
- **Description:** Path to RNS storage directory (usually set automatically)

#### `peers`
- **Type:** Array of strings
- **Required:** No
- **Description:** List of I2P destination addresses (base32.b32.i2p) to connect to as peers

#### `connectable`
- **Type:** Boolean
- **Default:** `false`
- **Description:** Whether to accept incoming I2P connections by creating a server tunnel

#### `ifac_size`
- **Type:** Integer
- **Default:** `16`
- **Description:** Interface Access Control size in bytes

#### `ifac_netname`
- **Type:** String
- **Required:** No
- **Description:** Interface Access Control network name for authentication

#### `ifac_netkey`
- **Type:** String
- **Required:** No
- **Description:** Interface Access Control network key (passphrase) for authentication

---

## Configuration File Location

The configuration file is located at:
- **Linux/Unix:** `~/.config/reticulum/config` or `/etc/reticulum/config`
- **macOS:** `~/.config/reticulum/config`
- **Windows:** `~/.reticulum/config`

## Notes

- All boolean values can be specified as: `true`/`false`, `yes`/`no`, `on`/`off`, `1`/`0`
- Interface Access Control (IFAC) provides network-level authentication and isolation
- External interface modules can be loaded from `~/.reticulum/interfaces/` directory
- Configuration validation is performed using schema-based validation (see `ConfigSchema.ts`)

---

*This documentation is based on the `__apply_config` method in `Reticulum.py` and reflects the configuration options as parsed by Reticulum.*
