# Reticulum System Summary

## Overview

**Reticulum** is the main entry point and orchestrator class for the Reticulum Network Stack. It manages the lifecycle of the entire networking system, including configuration, interface management, shared instance communication, remote administration, and periodic maintenance operations.

## Main Purpose

Reticulum serves as the application-level API and system coordinator that:
- Initializes the networking stack and transport layer
- Loads and validates configuration from disk
- Manages network interface lifecycle
- Provides shared instance communication via LocalInterface
- Exposes RPC server for remote management and monitoring
- Executes periodic maintenance (cache cleanup, data persistence)
- Provides network statistics and path table queries

## Architecture

![Reticulum Architecture](./Reticulum_Summary/architecture.png)

The Reticulum class follows a singleton pattern - only one instance can exist per process. It acts as the coordinator between configuration, interfaces, transport, and management layers.

## Main Components

### 1. **Configuration System**
- **File Discovery**: Searches standard locations (`/etc/reticulum`, `~/.config/reticulum`, `~/.reticulum`)
- **Validation**: Uses ConfigSchema to validate all sections (logging, reticulum, interfaces)
- **Default Generation**: Creates default config if none exists
- **Priority**: Constructor options override config file settings

### 2. **Interface Management**
Manages all network interfaces defined in configuration:
- **Lifecycle**: Validates schema → Instantiates interface → Registers with Transport
- **Types Supported**: AutoInterface, TCPServerInterface, I2PInterface, RNodeInterface, KISSInterface, SerialInterface, etc.
- **Statistics Collection**: Aggregates RX/TX bytes, speeds, announce rates, hardware stats

### 3. **Shared Instance (LocalInterface)**
Enables multiple processes to share a single Reticulum instance:
- **Server Mode**: Runs LocalServerInterface (TCP or Unix socket)
- **Client Mode**: Connects to existing instance via LocalClientInterface  
- **Standalone Fallback**: Falls back to standalone if server port unavailable
- **Transport Modes**:
  - Unix socket (default, platform-dependent)
  - TCP on configurable port (5281 default)

### 4. **RPC Server**
JSON-based remote management interface:
- **Transport**: TCP socket on configurable port (5280 default)
- **Authentication**: Optional RPC key (SHA-256 hash validation)
- **Commands**: 13 operations (10 queries, 3 management actions)
- **Query Operations**:
  - `getInterfaceStats` - Interface and transport statistics
  - `getPathTable` - Known destination paths
  - `getRateTable` - Announce rate limiting data
  - `status` - System status and flags
  - `getIdentity` - Transport identity
  - `getPacketRssi` - Signal strength data
  - `getPacketSnr` - Signal-to-noise ratio
  - `getConfig` - Current configuration
  - `getRemoteObjects` - Remote management objects
- **Management Operations**:
  - `dropPath` - Remove specific path
  - `dropAllVia` - Remove all paths via interface
  - `dropAnnounceQueues` - Clear announce queues

### 5. **Maintenance Jobs**
Periodic background tasks scheduled via `setInterval`:

![Maintenance Jobs Flow](./Reticulum_Summary/maintenance.png)

- **Job Interval**: Every 5 minutes
- **Operations**:
  - **Cache Cleanup** (every 15 min): Remove old resource cache files (>24h)
  - **Data Persistence** (every 12h): Save path/rate tables to disk
  - **Gracious Persist**: Immediate persistence on shutdown if >5min since last save

### 6. **Statistics System**
Comprehensive network monitoring:

**Interface Statistics** (48 fields):
- Core: name, hash, type, rx/tx bytes, status, mode, clients, bitrate
- Announces: incoming/outgoing frequency, queue size, held announces
- I2P: connectable, b32 address, tunnel state
- Radio/RNode: airtime, channel load, noise floor, interference
- Device: CPU temp/load, memory load
- Topology: switch IDs, endpoint IDs
- Power: battery state/percent

**Transport Statistics**:
- Aggregate rx/tx bytes and speeds across all interfaces
- Transport identity and uptime
- Probe responder status

## Key Workflows

### Initialization Flow

![Initialization Flow](./Reticulum_Summary/initialization.png)

1. **Singleton Check**: Verify no existing instance
2. **Transport Start**: Initialize Transport singleton
3. **Directory Setup**: Create storage/cache/interface directories
4. **Config Loading**: 
   - Search standard locations
   - Load or create default config
5. **Config Application**:
   - Process logging section → Set loglevel
   - Process reticulum section → Set instance options
   - Validate port ranges (1-65535)
   - Parse RPC key
6. **Async Initialization**:
   - Start LocalInterface (server/client/standalone)
   - Handle port conflicts gracefully
7. **Signal Handlers**: Register SIGINT/SIGTERM/beforeExit handlers
8. **Interface Loading**: Parse and instantiate all configured interfaces
9. **RPC Server**: Start management server if enabled
10. **Jobs Scheduler**: Start periodic maintenance

### RPC Request Flow

![RPC Flow](./Reticulum_Summary/rpc_flow.png)

1. **Connection**: Client connects to RPC port (TCP)
2. **Data Accumulation**: Buffer incoming JSON data
3. **Parse**: Extract command and parameters
4. **Authentication**: Validate RPC key if configured
5. **Command Routing**: Switch on command type
6. **Execution**: Call appropriate method
7. **Response**: Serialize result to JSON
8. **Transmission**: Send response, close connection

### Configuration Loading Flow

![Configuration Flow](./Reticulum_Summary/config_flow.png)

1. **Directory Search**: Check `/etc/reticulum` → `~/.config/reticulum` → `~/.reticulum`
2. **Parse**: Load config file or generate default
3. **Validate Sections**:
   - Logging: loglevel validation
   - Reticulum: shared instance, ports, RPC, transport mode
   - Interfaces: Per-type schema validation
4. **Apply Settings**: Set instance properties with precedence rules
5. **Interface Creation**: Instantiate validated interfaces

## Data Structures

### PathTableEntry
Represents a known path to a destination:
```typescript
{
  hash: Buffer;         // Destination hash
  timestamp: number;    // When learned (seconds)
  via: Buffer;          // Next hop transport hash
  hops: number;         // Hop count
  expires: number;      // Expiration time (seconds)
  interface: string;    // Interface name
}
```

### RateTableEntry
Tracks announce rate limiting:
```typescript
{
  hash: Buffer;              // Destination hash
  last: number;              // Last announce time (seconds)
  rate_violations: number;   // Violation count
  blocked_until: number;     // Unblock time (seconds)
  timestamps: number[];      // Recent announce times
}
```

### InterfaceStats
Comprehensive interface metrics (48 fields):
- Basic: name, hash, type, rx/tx, status
- Network: bitrate, peers, mode, clients
- IFAC: signature, size, netname/netkey
- Announces: frequencies, queue sizes
- I2P: connectable, b32, tunnel state
- Radio: airtime, channel load, noise, interference
- Device: CPU/memory stats
- Topology: switch/endpoint IDs
- Power: battery state/percent

## Constants

All protocol constants centralized in `Constants.ts`:

**Network Protocol**:
- `MTU = 500` bytes - Maximum transmission unit
- `MDU = 465` bytes - Maximum data unit (MTU - headers - IFAC)
- `HEADER_MINSIZE = 19` bytes - Minimum packet header
- `HEADER_MAXSIZE = 35` bytes - Maximum packet header
- `IFAC_MIN_SIZE = 1` byte - Minimum IFAC size

**Announce Management**:
- `MAX_QUEUED_ANNOUNCES = 16384` - Maximum queued announces
- `QUEUED_ANNOUNCE_LIFE = 86400` seconds (24h) - Announce lifetime
- `ANNOUNCE_CAP = 2` - Bandwidth percentage for announces

**Maintenance Intervals**:
- `JOB_INTERVAL = 300` seconds (5 min) - Job execution frequency
- `CLEAN_INTERVAL = 900` seconds (15 min) - Cache cleanup frequency
- `PERSIST_INTERVAL = 43200` seconds (12h) - Data persistence frequency
- `GRACIOUS_PERSIST_INTERVAL = 300` seconds (5 min) - Shutdown persist threshold
- `RESOURCE_CACHE = 86400` seconds (24h) - Resource cache lifetime

**Performance**:
- `MINIMUM_BITRATE = 5` bits/sec - Minimum link bitrate
- `DEFAULT_PER_HOP_TIMEOUT = 6` seconds - Hop timeout

## Key Methods

### Lifecycle Management
- `constructor(options)` - Initialize Reticulum instance
- `exit()` - Graceful shutdown with async cleanup
- `exitHandler()` - Process exit handler
- `signalHandler(signal)` - Signal handler (SIGINT/SIGTERM)

### Configuration
- `__ensureDirectories()` - Create required directories
- `__loadConfig()` - Load configuration from disk
- `__applyConfig()` - Apply configuration settings
- `__createDefaultConfig()` - Generate default config
- `__normalizeInterfaceType(type)` - Normalize interface type names

### Interface Management
- `__bringUpInterfaces()` - Instantiate configured interfaces
- `__createInterface(name, config, type)` - Create single interface
- `__startLocalInterface()` - Start shared instance interface

### RPC Server
- `__setupRpcServer()` - Initialize RPC server
- `handleRpcConnection(socket)` - Process RPC connections
- `getRpcClient()` - Get RPC client connection

### Statistics & Queries
- `getInterfaceStats()` - Get interface statistics
- `getPathTable()` - Get path table entries
- `getRateTable()` - Get rate limiting entries
- `getStatus()` - Get system status
- `getIdentity()` - Get transport identity
- `getPacketRssi(packetHash)` - Get packet RSSI
- `getPacketSnr(packetHash)` - Get packet SNR

### Management Operations
- `dropPath(destinationHash)` - Remove specific path
- `dropAllVia(transportHash)` - Remove paths via interface
- `dropAnnounceQueues()` - Clear announce queues

### Maintenance
- `__jobs()` - Execute periodic jobs
- `__persistData()` - Save path/rate tables
- `__cleanCaches()` - Remove old cache files

### Feature Flags
- `shouldUseImplicitProof()` - Check implicit proof mode
- `transportEnabled()` - Check transport mode
- `linkMtuDiscovery()` - Check MTU discovery
- `remoteManagementEnabled()` - Check remote management
- `probeDestinationEnabled()` - Check probe responder

## Integration Points

### With Transport
- **Initialization**: Calls `Transport.start(this)` to initialize routing
- **Interface Registration**: All interfaces registered with Transport
- **Path/Rate Tables**: Queries Transport for path and rate data
- **Management**: Delegates path/announce operations to Transport

### With LocalInterface
- **Server Mode**: Runs LocalServerInterface for shared instance
- **Client Mode**: Connects via LocalClientInterface to existing instance
- **Standalone**: Falls back if server unavailable

### With ConfigSchema
- **Validation**: Uses schema validation for all config sections
- **Type Safety**: Ensures correct types and ranges
- **Interface Schemas**: Per-interface-type validation

### With Interfaces
- **Creation**: Instantiates interface classes based on config
- **Statistics**: Aggregates metrics from all interfaces
- **Control**: Placeholder methods for halt/resume/reload

## Error Handling

- **Singleton Enforcement**: Throws on multiple instantiation
- **Config Validation**: Validates all sections with detailed errors
- **Port Validation**: Checks port range (1-65535)
- **Graceful Fallback**: Falls back to client/standalone if server fails
- **Signal Handling**: Graceful shutdown on SIGINT/SIGTERM
- **Async Cleanup**: Uses beforeExit for proper async cleanup

## Design Patterns

1. **Singleton**: Only one Reticulum instance per process
2. **Factory Pattern**: Creates interfaces based on type
3. **Observer Pattern**: Periodic jobs with intervals
4. **Facade Pattern**: Simplifies access to Transport/Interface systems
5. **Strategy Pattern**: Different shared instance modes (server/client/standalone)

## File Structure

```
Reticulum Configuration Directory:
├── config                    # Main configuration file
├── storage/
│   ├── cache/
│   │   └── announces/       # Cached announce data
│   ├── resources/           # Resource transfer data
│   └── identities/          # Saved identities
└── interfaces/              # Interface-specific data
```

## Performance Considerations

1. **Lazy RPC Server**: Only starts if management enabled
2. **Async Initialization**: Non-blocking LocalInterface startup
3. **Periodic Jobs**: Scheduled maintenance avoids blocking
4. **Gracious Persist**: Only persists on shutdown if needed (>5 min since last)
5. **Cache Cleanup**: Removes old files to prevent disk bloat
6. **Statistics Caching**: Minimizes repeated calculations

## Security

1. **RPC Authentication**: Optional RPC key (SHA-256 hash)
2. **Port Validation**: Prevents invalid port configurations
3. **Remote Management ACL**: Identity-based access control
4. **Shared Instance**: Unix sockets or localhost-only TCP
5. **Configuration Validation**: Prevents malformed configs

## Future Enhancements

Current placeholder methods (not yet implemented):
- `haltInterface(interfaceName)` - Stop specific interface
- `resumeInterface(interfaceName)` - Resume stopped interface
- `reloadInterface(interfaceName)` - Reload interface configuration

## Related Documentation

- **RPC Reference**: See `doc/RPC_REFERENCE.md` for RPC command details
- **Transport Summary**: See `doc/Transport_Summary.md` for routing internals
- **Method Comparison**: See `doc/METHOD_COMPARISON.md` for Python parity
- **Implementation Correctness**: See `doc/IMPLEMENTATION_CORRECTNESS.md` for audit results
