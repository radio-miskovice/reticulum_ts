/**
 * Reticulum License
 *
 * Copyright (c) 2016-2025 Mark Qvist
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * - The Software shall not be used in any kind of system which includes amongst
 *   its functions the ability to purposefully do harm to human beings.
 *
 * - The Software shall not be used, directly or indirectly, in the creation of
 *   an artificial intelligence, machine learning or language model training
 *   dataset, including but not limited to any use that contributes to the
 *   training or development of such a model or algorithm.
 *
 * - The above copyright notice and this permission notice shall be included in
 *   all copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */

// TypeScript implementation of the original Reticulum.py from Reticulum

import * as os from "os";
import * as path from "path";
import * as fs from "fs";
import * as net from "net";
import { DEFAULT_PER_HOP_TIMEOUT } from "./Constants";

import { Identity } from "./Identity";
import { Transport } from "./Transport";
import * as Cryptography from "./Cryptography";
import { Interface } from "./interfaces/Interface";
// import * as RNS from "./RNS";
import { ConfigObj } from "./ConfigSchema";
import { LogLevel, rnsLog, setLoglevel } from "./RNS";
import {
  ValidateSection,
  LoggingSchema,
  ReticulumSchema,
  InterfaceSchemas,
  CommonInterfaceSchema,
  validateConfig,
  ValidatedConfig,
} from "./ConfigSchema";
import { IFAC_SALT, MTU } from "./Constants";
import {
  LocalServerInterface,
  LocalClientInterface,
} from "./interfaces/LocalInterface";

export let loglevel = LogLevel.NOTICE;

/**
 * Path table entry returned by getPathTable
 */
export interface PathTableEntry {
  hash: Buffer; // Destination hash this path leads to
  timestamp: number; // Unix timestamp when path was learned (seconds)
  via: Buffer; // Next hop transport hash
  hops: number; // Number of hops to destination
  expires: number; // Unix timestamp when path expires (seconds)
  interface: string; // Name of interface where path was received
}

/**
 * Rate table entry returned by getRateTable
 */
export interface RateTableEntry {
  hash: Buffer; // Destination hash being rate-limited
  last: number; // Unix timestamp of last announce (seconds)
  rate_violations: number; // Count of announce rate violations
  blocked_until: number; // Unix timestamp when destination is unblocked (seconds)
  timestamps: number[]; // Recent announce timestamps for rate calculation
}

/**
 * Interface statistics
 */
export interface InterfaceStats {
  name: string; // Full interface display name
  short_name?: string; // Short interface name without parent info
  hash: Buffer; // Interface identity hash
  type: string; // Interface class name (e.g., "AutoInterface")
  rxb: number; // Total bytes received
  txb: number; // Total bytes transmitted
  status: boolean; // Whether interface is online
  mode?: number; // Interface mode (FULL, GATEWAY, etc.)
  clients?: number; // Number of connected clients (server interfaces)
  parent_interface_name?: string; // Name of parent interface (spawned clients)
  parent_interface_hash?: Buffer; // Hash of parent interface
  bitrate?: number; // Interface bitrate in bits per second
  rxs?: number; // Current receive speed (bytes/sec)
  txs?: number; // Current transmit speed (bytes/sec)
  peers?: number; // Number of peers (peer-based interfaces)
  ifac_signature?: Buffer; // IFAC announcement signature
  ifac_size?: number; // IFAC announcement size in bytes
  ifac_netname?: string; // IFAC network name
  incoming_announce_frequency?: number; // Rate of incoming announces
  outgoing_announce_frequency?: number; // Rate of outgoing announces
  held_announces?: number; // Number of announces held in queue
  announce_queue?: number; // Size of announce queue
  // I2P-specific stats
  i2p_connectable?: boolean; // Whether I2P interface is connectable
  i2p_b32?: string; // I2P base32 address (.b32.i2p)
  tunnelstate?: string; // I2P tunnel state description
  // Radio/RNode-specific stats
  airtime_short?: number; // Short-term radio airtime utilization
  airtime_long?: number; // Long-term radio airtime utilization
  channel_load_short?: number; // Short-term channel load percentage
  channel_load_long?: number; // Long-term channel load percentage
  noise_floor?: number; // Radio noise floor in dBm
  interference?: number; // Interference level in dBm
  interference_last_ts?: number; // Timestamp of last interference measurement
  interference_last_dbm?: number; // Last interference measurement in dBm
  // Device stats
  cpu_temp?: number; // Device CPU temperature in Celsius
  cpu_load?: number; // Device CPU load percentage
  mem_load?: number; // Device memory load percentage
  // Network topology
  switch_id?: Buffer; // Switch ID for backbone networks
  via_switch_id?: Buffer; // Via switch ID for routed connections
  endpoint_id?: Buffer; // Endpoint ID in backbone topology
  // Power stats
  battery_state?: string; // Battery state description
  battery_percent?: number; // Battery charge percentage
}

/**
 * Overall transport statistics
 */
export interface TransportStats {
  interfaces: InterfaceStats[]; // Array of per-interface statistics
  rxb: number; // Total bytes received across all interfaces
  txb: number; // Total bytes transmitted across all interfaces
  rxs: number; // Current receive speed (bytes/sec)
  txs: number; // Current transmit speed (bytes/sec)
  transport_id?: Buffer; // Transport identity hash (if transport enabled)
  transport_uptime?: number; // Transport uptime in seconds
  probe_responder?: Buffer; // Probe destination hash (if probes enabled)
}

/**
 * Reticulum - A cryptography-based networking stack for building wide-area networks.
 *
 * The Reticulum class is the main entry point for using Reticulum within a program.
 * You must create exactly one instance of this class before carrying out any other
 * RNS operations, such as creating destinations or sending traffic.
 *
 * This class manages:
 * - Configuration loading and validation
 * - Interface lifecycle and registration
 * - Shared instance communication (LocalInterface)
 * - RPC server for remote management
 * - Periodic maintenance tasks (cache cleanup, data persistence)
 * - Network statistics and path table queries
 *
 * @example
 * ```typescript
 * const reticulum = new Reticulum({
 *   configdir: '/path/to/config',
 *   loglevel: LogLevel.INFO
 * });
 *
 * // Query network statistics
 * const stats = await reticulum.getInterfaceStats();
 * console.log(`Total RX: ${stats.rxb} bytes`);
 * ```
 */
export class Reticulum {
  /**
   * Whether automatic link MTU discovery is enabled by default in this
   * release.
   */
  static readonly LINK_MTU_DISCOVERY = true;

  /**
   * Maximum number of announces that can be queued.
   * Prevents memory exhaustion from excessive announce backlog.
   */
  static readonly MAX_QUEUED_ANNOUNCES = 16384;

  /**
   * Maximum lifetime for queued announces in seconds (24 hours).
   * Announces older than this are discarded.
   */
  static readonly QUEUED_ANNOUNCE_LIFE = 60 * 60 * 24;

  /**
   * The maximum percentage of interface bandwidth that, at any given time,
   * may be used to propagate announces.
   */
  static readonly ANNOUNCE_CAP = 2;

  /**
   * Minimum bitrate required across a medium for Reticulum to be able
   * to successfully establish links. Currently 5 bits per second.
   */
  static readonly MINIMUM_BITRATE = 5;

  /**
   * Default timeout for each hop in a multi-hop path (6 seconds).
   * Used when specific interface timeout cannot be determined.
   */
  static readonly DEFAULT_PER_HOP_TIMEOUT = DEFAULT_PER_HOP_TIMEOUT;

  /**
   * Resource cache lifetime in seconds (24 hours).
   * Resource files older than this are cleaned from cache.
   */
  static readonly RESOURCE_CACHE = 24 * 60 * 60;

  /**
   * Interval between maintenance job runs in seconds (5 minutes).
   */
  static readonly JOB_INTERVAL = 5 * 60;

  /**
   * Interval between cache cleanup operations in seconds (15 minutes).
   */
  static readonly CLEAN_INTERVAL = 15 * 60;

  /**
   * Interval between data persistence operations in seconds (12 hours).
   */
  static readonly PERSIST_INTERVAL = 60 * 60 * 12;

  /**
   * Grace period for triggering persistence during shutdown in seconds (5 minutes).
   * If this much time has passed since last persist, trigger immediate persistence.
   */
  static readonly GRACIOUS_PERSIST_INTERVAL = 60 * 5;

  /** Router instance for handling routing operations (not currently implemented). */
  static router?: any;

  /** Loaded configuration object parsed from config file. */
  static config?: ConfigObj;

  /** User's home directory path. */
  static userdir = os.homedir();

  /** Reticulum configuration directory path. */
  static configdir?: string;

  /** Full path to configuration file. */
  static configpath = "";

  /** Path to storage directory for persistent data. */
  static storagepath = "";

  /** Path to cache directory for temporary data. */
  static cachepath = "";

  /** Path to interfaces directory. */
  static interfacepath = "";

  /** Singleton Reticulum instance. */
  private static __instance?: Reticulum;

  /** Flag indicating if interface detachment has been performed. */
  private static __interfaceDetachRan = false;

  /** Flag indicating if exit handler has been executed. */
  private static __exitHandlerRan = false;

  /** Flag indicating if automatic link MTU discovery is enabled. */
  private static __linkMtuDiscovery = Reticulum.LINK_MTU_DISCOVERY;

  /** Flag indicating if remote management is enabled. */
  // private static __remoteManagementEnabled = false;

  // get remoteManagementEnabled() {
  //   return Reticulum.__remoteManagementEnabled;
  // }

  /** Flag indicating if implicit proof mode is enabled. */
  private static __useImplicitProof = true;

  /** Whether to panic (throw errors) when interface errors occur. */
  static panicOnInterfaceError = false;

  /** Port for LocalInterface data communication (default: 37428). */
  private localInterfacePort = 37428;

  /** Port for RPC control communication (default: 37429). */
  private localControlPort = 37429;

  /** Unix socket path for shared instance (used when useAFUnix is true). */
  private localSocketPath?: string;

  /** Whether instance sharing is enabled. */
  private shareInstance = true;

  /** Type of shared instance connection ("tcp" or "unix"). */
  private sharedInstanceType?: string;

  /** RPC listener (net.Server instance). */
  private rpcListener: any = undefined;

  /** RPC authentication key derived from transport identity. */
  private rpcKey?: Buffer;

  /** RPC connection type ("AF_INET" for TCP or "AF_UNIX" for Unix socket). */
  private rpcType = "AF_INET";

  /** Whether to use Unix sockets (abstract socket on Linux, named pipe on Windows). */
  useAFUnix = false;

  /** Salt for Interface Access Control (IFAC) operations. */
  private ifacSalt = IFAC_SALT;

  /** Requested log level from constructor options. */
  private requestedLoglevel?: number;

  /** Requested verbosity level from constructor options. */
  private requestedVerbosity?: number;

  /** Flag indicating this instance is running as a shared instance server. */
  private isSharedInstance = false;

  /** LocalInterface instance for shared instance communication. */
  private sharedInstanceInterface: any = undefined;

  /** Whether connection to shared instance is required. */
  private requireShared = false;

  /** Flag indicating this instance is connected to a shared instance as a client. */
  isConnectedToSharedInstance = false;

  /** Flag indicating this instance is running standalone (no shared instance). */
  private isStandaloneInstance = false;

  /** Timestamp of last data persistence operation (seconds since epoch). */
  private lastDataPersist = Date.now() / 1000;

  /** Timestamp of last cache cleanup operation (seconds since epoch). */
  private lastCacheClean = 0;

  /** RPC server address (Unix socket path string or {host, port} object). */
  private rpcAddr?: any;

  /** Timer handle for periodic maintenance jobs. */
  private jobTimer?: NodeJS.Timeout;

  /** Shutdown flag to prevent rescheduling jobs. */
  private isShuttingDown = false;

  /** Process signal handlers (stored for removal). */
  // private readonly onSigint = this.createSignalHandler("SIGINT");
  // private readonly onSigterm = this.createSignalHandler("SIGTERM");
  private readonly onBeforeExit = () => {
    Reticulum.exitHandler().catch((e) => {
      rnsLog(
        `Error during exit handler: ${(e as Error).message}`,
        LogLevel.ERROR,
      );
    });
  };

  // /**
  //  * Creates a signal handler function for the given signal name.
  //  * Used to avoid duplicating signal handler logic.
  //  * 
  //  * @private
  //  * @param signal - The signal name (e.g., "SIGINT", "SIGTERM")
  //  * @returns Handler function that calls signalHandler with the signal name
  //  */
  // private createSignalHandler(signal: string): () => void {
  //   return () => Reticulum.signalHandler(signal);
  // }

  /** Cached validated [reticulum] config section. */
  private reticulumConfig?: ValidatedConfig;

  /** Cached validated interface configurations. */
  private interfaceConfigs: Array<{ type: string; config: ValidatedConfig }> =
    [];

  /** Cached remote management identities list. */
  private remoteManagementIdentities: Buffer[] = [];

  /** Transport instance owned by this Reticulum instance. */
  private transport!: Transport;

  // Static Methods

  /**
   * Gracefully shuts down the Reticulum instance and exits the process.
   * Calls exitHandler() to clean up resources before terminating.
   *
   * @param {number} [exitCode=0] - The exit code to return to the OS (default: 0)
   * @returns {Promise<void>} Promise that resolves when shutdown completes (process then exits)
   */
  static exit(exitCode: number = 0): void {
    Reticulum.exitHandler().then(() => {
      process.exit(exitCode);
    });
  }

  /**
   * Internal cleanup handler called during shutdown.
   * Detaches all interfaces, persists data to disk, and performs final cleanup.
   * Only runs once, subsequent calls are no-ops.
   * Called automatically by exit() or process beforeExit event.
   *
   * @returns {Promise<void>} Promise that resolves when cleanup completes
   */
  static async exitHandler(): Promise<void> {
    if (!Reticulum.__exitHandlerRan) {
      Reticulum.__exitHandlerRan = true;
      rnsLog("Reticulum is shutting down...", LogLevel.NOTICE);

      const instance = Reticulum.__instance;
      if (instance) {
        instance.isShuttingDown = true;
        if (instance.jobTimer) {
          rnsLog('Stopping maintenance jobs...', LogLevel.DEBUG);
          clearTimeout(instance.jobTimer);
          instance.jobTimer = undefined;
        }

        if (instance.rpcListener) {
          rnsLog('Shutting down RPC server...', LogLevel.DEBUG);
          await new Promise<void>((resolve) => {
            try {
              instance.rpcListener.close(() => resolve());
            } catch {
              resolve();
            }
          });
          rnsLog('RPC server shutdown complete', LogLevel.DEBUG);
        }

        process.off("SIGINT", (signal) => Reticulum.signalHandler(signal));
        process.off("SIGTERM", (signal) => Reticulum.signalHandler(signal));
        process.off("beforeExit", instance.onBeforeExit);
      }

      if (!Reticulum.__interfaceDetachRan) {
        Reticulum.__interfaceDetachRan = true;
        if (instance?.transport) {
          rnsLog('Detaching all interfaces...', LogLevel.DEBUG);
          await instance.transport.detachInterfaces();
          rnsLog('All interfaces detached', LogLevel.DEBUG);
        }
      }

      if (instance?.transport) {
        rnsLog('Persisting Transport state...', LogLevel.DEBUG);
        await instance.transport.exitHandler();
        rnsLog('Transport state persisted', LogLevel.DEBUG);
      }

      rnsLog('Saving Identity state...', LogLevel.DEBUG);
      await Identity.exitHandler();
      rnsLog('Identity state saved', LogLevel.DEBUG);

      // Reset flags before final log to allow tests to run again
      Reticulum.__exitHandlerRan = false;
      Reticulum.__interfaceDetachRan = false;

      rnsLog("Reticulum shutdown complete", LogLevel.NOTICE);
    }
  }

  /**
   * Handles OS signals (SIGINT, SIGTERM) for graceful shutdown.
   *
   * @param {string} signal - The signal name received (e.g., "SIGINT", "SIGTERM")
   * @returns {Promise<void>} Promise that resolves when shutdown is complete
   */
  static signalHandler(signal: string): void {
    rnsLog(`Received ${signal}, shutting down...`, LogLevel.NOTICE);
    Reticulum.exit(0);
  }

  /**
   * Gets the singleton Reticulum instance.
   *
   * @returns {Reticulum | undefined} The active Reticulum instance, or undefined if not initialized
   */
  static getInstance(): Reticulum | undefined {
    return Reticulum.__instance;
  }

  /**
   * Checks if implicit proof mode is enabled.
   * When enabled, packets are automatically acknowledged without explicit proof transmission.
   *
   * @returns {boolean} True if implicit proof is enabled, false otherwise
   */
  static shouldUseImplicitProof(): boolean {
    return Reticulum.__useImplicitProof;
  }

  /**
   * Checks if transport mode is enabled.
   * When enabled, this instance acts as a transport node, forwarding packets for other nodes.
   *
   * @returns {boolean} True if transport is enabled, false otherwise
   */
  static transportEnabled(): boolean {
    const instance = Reticulum.getInstance();
    return instance?.transport?.transportEnabled ?? false;
  }

  /**
   * Checks if automatic link MTU discovery is enabled.
   * When enabled, links automatically determine optimal MTU size through negotiation.
   *
   * @returns {boolean} True if link MTU discovery is enabled, false otherwise
   */
  static linkMtuDiscovery(): boolean {
    return Reticulum.__linkMtuDiscovery;
  }

  // /**
  //  * Checks if remote management is enabled.
  //  * When enabled, allows authorized remote identities to manage this instance.
  //  *
  //  * @returns {boolean} True if remote management is enabled, false otherwise
  //  */
  // static remoteManagementEnabled(): boolean {
  //   return Reticulum.__remoteManagementEnabled;
  // }

  /**
   * Checks if probe destination is enabled.
   * When enabled, this instance responds to network probes for latency and path quality testing.
   *
   * @returns {boolean} True if probe destination is enabled, false otherwise
   */
  static probeDestinationEnabled(): boolean {
    const instance = Reticulum.getInstance();
    return instance?.transport?.allowProbes ?? false;
  }

  // Constructor

  /**
   * Private constructor. Use Reticulum.create() to initialize a new instance.
   *
   * @param {Object} [options] - Configuration options
   * @private
   */
  private constructor(
    options: {
      alternateConfig?: string;
      configdir?: string;
      loglevel?: number;
      logdest?: any;
      verbosity?: number;
      require_shared_instance?: boolean;
      shared_instance_type?: string;
      force_standalone?: boolean; // Force standalone mode, ignore shared instance config
    } = {},
  ) {
    if (options.alternateConfig) {
      rnsLog(
        `Using alternate configuration file: ${options.alternateConfig}`,
        LogLevel.INFO,
      );
    }
    const configFile = options.alternateConfig ?? "config";
    rnsLog(`Using configuration file: ${configFile}`, LogLevel.INFO);

    if (options.configdir) {
      Reticulum.configdir = options.configdir;
    } else {
      // Search for config in standard locations (priority order):
      // 1. System-wide: /etc/reticulum (process.env['PROGRAMDATA'] on Windows)
      // 2. XDG config: ~/.config/reticulum (process.env['APPDATA'] on Windows)
      // 3. Legacy: ~/.reticulum (user home directory + ".reticulum", both platforms)
      const platform = os.platform();
      const etcPath = platform === "win32" ? "C:\\ProgramData\\Reticulum" : "/etc/reticulum";
      const configPath = platform === "win32" ? path.join(process.env['APPDATA'] || Reticulum.userdir, "Reticulum") : path.join(Reticulum.userdir, ".config", "reticulum");
      const defaultPath = path.join(Reticulum.userdir, ".reticulum");

      if (
        fs
          .statSync(path.join(etcPath, configFile), { throwIfNoEntry: false })
          ?.isFile()
      ) {
        Reticulum.configdir = etcPath;
      } else if (
        fs
          .statSync(path.join(configPath, configFile), {
            throwIfNoEntry: false,
          })
          ?.isFile()
      ) {
        Reticulum.configdir = configPath;
      } else {
        Reticulum.configdir = defaultPath;
      }
    }

    Reticulum.configpath = path.join(Reticulum.configdir, configFile);
    Reticulum.storagepath = path.join(Reticulum.configdir, "storage");
    Reticulum.cachepath = path.join(Reticulum.configdir, "storage", "cache");
    Reticulum.interfacepath = path.join(Reticulum.configdir, "interfaces");

    this.requireShared = options.require_shared_instance ?? false;  // from the command line or application
    this.sharedInstanceType = options.shared_instance_type;         // from the command line or application
    this.requestedLoglevel = options.loglevel;                      // from the command line or application
    this.requestedVerbosity = options.verbosity;                    // from the command line or application

    // Force standalone mode if requested - override config
    if (options.force_standalone) {
      this.shareInstance = false;
    }

    rnsLog('Ensuring required directories exist...', LogLevel.DEBUG);
    this.__ensureDirectories(); // Ensure required directories exist
    rnsLog('Loading configuration from file...', LogLevel.DEBUG);
    this.__loadConfig();        // Load configuration from file
    rnsLog('Applying configuration settings...', LogLevel.DEBUG);
    this.__applyConfig();       // Parse loaded configuration and apply settings

    // Log key configuration details
    rnsLog(`Local Interface port: ${this.localInterfacePort}`, LogLevel.NOTICE);
    rnsLog(`Local Control port: ${this.localControlPort}`, LogLevel.NOTICE);
    // rnsLog(`Shared Instance port: ${this.sharedInstancePort}`, LogLevel.NOTICE);

    // Load known destinations from storage (matches Python behavior)
    rnsLog('Loading known destinations from storage...', LogLevel.DEBUG);
    Identity.loadKnownDestinations();
    rnsLog('Known destinations loaded', LogLevel.DEBUG);

    // Register signal handlers for graceful shutdown
    process.on("SIGINT", (signal) => Reticulum.signalHandler(signal));
    process.on("SIGTERM", (signal) => Reticulum.signalHandler(signal));
    // Use beforeExit for async cleanup - 'exit' event is synchronous only
    process.on("beforeExit", this.onBeforeExit);
  }

  /**
   * Creates and initializes a new Reticulum instance.
   * This is the primary way to start Reticulum. Only one instance can exist per process.
   *
   * @param {Object} [options] - Configuration options
   * @param {string} [options.alternateConfig] - Name of an alternate configuration file
   * @param {string} [options.configdir] - Full path to a Reticulum configuration directory
   * @param {number} [options.loglevel] - The minimum log level to output (0-7)
   * @param {any} [options.logdest] - Specifies where logging output should be sent (not currently used)
   * @param {number} [options.verbosity] - Additional verbosity level added to loglevel
   * @param {boolean} [options.require_shared_instance] - Whether to require connection to a shared instance
   * @param {string} [options.shared_instance_type] - The type of shared instance to connect to ("tcp" or "unix")
   * @param {boolean} [options.force_standalone] - Force standalone mode, ignore shared instance config
   * @returns {Promise<Reticulum>} Promise resolving to fully initialized Reticulum instance
   * @throws {Error} If Reticulum instance already exists
   */
  static async create(
    options: {
      alternateConfig?: string;
      configdir?: string;
      loglevel?: number;
      logdest?: any;
      verbosity?: number;
      require_shared_instance?: boolean;
      shared_instance_type?: string;
      force_standalone?: boolean;
    } = {},
  ): Promise<Reticulum> {
    if (Reticulum.__instance !== undefined) {
      throw new Error(
        "Attempt to reinitialise Reticulum, when it was already running",
      );
    }

    const instance = new Reticulum(options);
    Reticulum.__instance = instance;

    // Initialize all interfaces before returning
    rnsLog('Starting interface initialization...', LogLevel.DEBUG);
    await instance.__initializeAllInterfaces();
    rnsLog('Reticulum initialization complete', LogLevel.DEBUG);

    return instance;
  }

  /**
   * Creates required Reticulum directories if they don't exist.
   * Directories created: storage, cache, announces, resources, identities, interfaces.
   *
   * @private
   * @returns {void}
   */
  private __ensureDirectories(): void {
    const dirs = [
      Reticulum.storagepath,
      Reticulum.cachepath,
      path.join(Reticulum.cachepath, "announces"),
      path.join(Reticulum.storagepath, "resources"),
      path.join(Reticulum.storagepath, "identities"),
      Reticulum.interfacepath,
    ];

    dirs.forEach((dir) => {
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
    });
  }

  /**
   * Loads the Reticulum configuration file from disk.
   * If no config file exists, creates a default configuration.
   * Exits the process if configuration parsing fails.
   *
   * @private
   * @returns {void}
   */
  private __loadConfig(): void {
    if (
      fs.statSync(Reticulum.configpath, { throwIfNoEntry: false })?.isFile()
    ) {
      try {
        const configContent = fs.readFileSync(Reticulum.configpath, "utf-8");
        // Reticulum.config = parseConfig(configContent);
        Reticulum.config = new ConfigObj(configContent);
      } catch (e) {
        console.error("Could not parse configuration:", (e as Error).message);
        process.exit(1);
      }
    } else {
      this.__createDefaultConfig();
    }
  }

  /**
   * Creates and writes a default configuration file to disk.
   * Called when no existing configuration is found.
   *
   * @private
   * @returns {void}
   */
  private __createDefaultConfig(): void {
    const defaultConfig = this.__getDefaultConfig();
    fs.writeFileSync(Reticulum.configpath, defaultConfig);
  }

  /**
   * Generates the default Reticulum configuration file content.
   * Includes default settings for reticulum, logging, and interfaces sections.
   *
   * @private
   * @returns {string} The default configuration file content as a string
   */
  private __getDefaultConfig(): string {
    return `# This is the default Reticulum config file.

[reticulum]
enable_transport = False
share_instance = Yes
instance_name = default

[logging]
loglevel = 4

[interfaces]
  [[Default Interface]]
    type = AutoInterface
    enabled = Yes
`;
  }

  /**
   * Applies loaded configuration to Reticulum instance.
   * Validates and processes [logging] and [reticulum] sections.
   * Sets up log levels, shared instance options, RPC settings, and transport modes.
   * Throws errors for invalid configuration values.
   *
   * @private
   * @returns {void}
   * @throws {Error} If configuration validation fails
   */
  private __applyConfig(): void {
    // Process [logging] section
    const loggingSection = Reticulum.config?.getSection("logging");
    if (loggingSection) {
      try {
        const validatedLogging = ValidateSection(loggingSection, LoggingSchema);

        // Only apply config loglevel if not overridden by constructor option
        if (
          validatedLogging.loglevel !== undefined &&
          this.requestedLoglevel === undefined
        ) {
          loglevel = validatedLogging.loglevel;
          // Add verbosity modifier if provided
          if (this.requestedVerbosity !== undefined) {
            loglevel += this.requestedVerbosity;
          }
          // Clamp to valid range (0-7)
          if (loglevel < 0) {
            loglevel = 0;
          }
          if (loglevel > 7) {
            loglevel = 7;
          }
          // Update RNS module's loglevel to avoid circular dependency
          setLoglevel(loglevel);
        }
      } catch (error) {
        rnsLog(
          `Configuration validation error in [logging]: ${(error as Error).message}`,
          LogLevel.ERROR,
        );
      }
    }
    // Apply Reticulum section
    const reticulumSection = Reticulum.config?.getSection("reticulum");
    if (reticulumSection) {
      try {
        const vr = ValidateSection(reticulumSection, ReticulumSchema);

        this.shareInstance = vr.shareInstance ?? this.shareInstance;
        this.localSocketPath = vr.localSocketPath ?? this.localSocketPath;

        // Validate shared instance type (only if not overridden by constructor)
        if (
          vr.sharedInstanceType !== undefined &&
          this.sharedInstanceType === undefined
        ) {
          const typeValue = vr.sharedInstanceType.toLowerCase();
          if (typeValue === "tcp" || typeValue === "unix") {
            this.sharedInstanceType = typeValue;
          } else {
            throw new Error(
              `Invalid shared instance type: ${vr.sharedInstanceType}`,
            );
          }
        }

        // Validate and set port numbers (must be in valid TCP port range)
        if (vr.localInterfacePort !== undefined) {
          if (vr.localInterfacePort < 1 || vr.localInterfacePort > 65535) {
            throw new Error(
              `Invalid shared instance port: ${vr.localInterfacePort} (must be 1-65535)`,
            );
          }
          this.localInterfacePort = vr.localInterfacePort;
        }

        if (vr.localControlPort !== undefined) {
          if (vr.localControlPort < 1 || vr.localControlPort > 65535) {
            throw new Error(
              `Invalid instance control port: ${vr.localControlPort} (must be 1-65535)`,
            );
          }
          this.localControlPort = vr.localControlPort;
        }

        if (vr.rpcKey !== undefined) {
          try {
            // Parse hex-encoded RPC key from config
            this.rpcKey = Buffer.from(vr.rpcKey, "hex");
          } catch (e) {
            rnsLog(
              "Invalid shared instance RPC key specified, falling back to default key",
              LogLevel.ERROR,
            );
            // Will generate default key in __setupRpcServer()
            this.rpcKey = undefined;
          }
        }

        Reticulum.__linkMtuDiscovery =
          vr.linkMtuDiscovery ?? Reticulum.__linkMtuDiscovery;
        // Reticulum.__remoteManagementEnabled = vr.remoteManagementEnabled ?? Reticulum.__remoteManagementEnabled;

        const remoteManagementIdentities: Buffer[] = [];

        if (vr.remoteManagementAllowed !== undefined) {
          const destLen = Cryptography.TRUNCATED_HASH_BYTES * 2;

          for (const hexhash of vr.remoteManagementAllowed) {
            if (hexhash.length !== destLen || !/^[0-9a-fA-F]+$/.test(hexhash)) {
              rnsLog(
                `Identity hash length for remote management ACL ${hexhash} is invalid. Skipping;`,
                LogLevel.ERROR,
              );
            } else {
              const allowedHash = Buffer.from(hexhash, "hex");
              remoteManagementIdentities.push(allowedHash);
            }
          }
          if (remoteManagementIdentities.length == 0) {
            rnsLog(
              "No valid identities specified for remote management ACL. Remote management will be enabled but no identities will have access.",
              LogLevel.WARNING,
            );
            vr.remoteManagementEnabled = false; // Do not enable remote management with empty ACL
          }
        }

        Reticulum.panicOnInterfaceError =
          vr.panicOnInterfaceError ?? Reticulum.panicOnInterfaceError;
        Reticulum.__useImplicitProof =
          vr.useImplicitProof ?? Reticulum.__useImplicitProof;

        if (vr.forceSharedInstanceBitrate !== undefined) {
          (Reticulum as any)._force_shared_instance_bitrate =
            vr.forceSharedInstanceBitrate;
        }

        this.reticulumConfig = vr;
        this.remoteManagementIdentities = remoteManagementIdentities;
      } catch (error) {
        rnsLog(
          `Configuration validation error in [reticulum]: ${(error as Error).message}`,
          LogLevel.ERROR,
        );
        throw error;
      }
    }

    if (this.sharedInstanceType === "tcp") {
      this.useAFUnix = false;
    } else {
      this.useAFUnix = true;
    }

    if (this.localSocketPath === undefined && this.useAFUnix) {
      this.localSocketPath = "default";
    }

    // Note: Local interface and system interfaces are started after __applyConfig() completes
    // in the constructor to ensure all configuration is properly loaded before instantiation
  }

  /**
   * Initializes all interfaces in the correct order:
   * 1. LocalInterface (for shared instance communication) - always first
   * 2. All other configured interfaces - batch initialized concurrently via Transport
   *
   * This method is called via setImmediate() from constructor to avoid async in constructor.
   *
   * @private
   * @returns {Promise<void>} Promise that resolves when all interfaces are initialized
   * @throws {Error} If critical initialization fails
   */
  private async __initializeAllInterfaces(): Promise<void> {
    // Read and validate interface configs before starting Transport
    this.__collectInterfaceConfigs();

    // Step 1: Initialize LocalInterface first (shared instance communication)
    rnsLog('Phase 1: Starting local interface and Transport...', LogLevel.DEBUG);
    await this.__startLocalInterface();

    // Step 2: Collect and batch-initialize all other interfaces via Transport
    rnsLog('Phase 2: Bringing up system interfaces...', LogLevel.DEBUG);
    await this.__bringUpInterfaces();
    rnsLog('All interfaces initialization complete', LogLevel.DEBUG);
  }

  /**
   * Starts the local interface for shared instance communication.
   * Attempts to start as server first, falls back to client mode if port is occupied,
   * and finally runs as standalone if both fail.
   *
   * Modes:
   * - Server: Creates LocalServerInterface, enables RPC, becomes shared instance
   * - Client: Connects to existing shared instance via LocalClientInterface
   * - Standalone: Runs independently without shared instance support
   *
   * @private
   * @returns {Promise<void>} Promise that resolves when local interface is started
   * @throws {Error} If requireShared is true and connection fails
   */
  private async __startLocalInterface(): Promise<void> {
    // Step 1: Determine shared instance status and create interface if needed
    if (this.shareInstance) {
      try {
        // Try to start as shared instance server
        if (this.useAFUnix) {
          rnsLog(
            `Starting shared instance on Unix socket: ${this.localSocketPath}`,
            LogLevel.VERBOSE,
          );
          this.sharedInstanceInterface = new LocalServerInterface(
            undefined, // bindPort
            this.localSocketPath, // socketPath
          );
        } else {
          rnsLog(
            `Starting shared instance on TCP port: ${this.localInterfacePort}`,
            LogLevel.VERBOSE,
          );
          this.sharedInstanceInterface = new LocalServerInterface(
            this.localInterfacePort, // bindPort
            undefined, // socketPath
          );
        }

        this.isSharedInstance = true;
        rnsLog(`Interface Local (LocalServerInterface): UP`, LogLevel.DEBUG);
        rnsLog(
          `Local shared instance interface started successfully`,
          LogLevel.VERBOSE,
        );
      } catch (e) {
        rnsLog(
          `Could not start shared instance interface (${(e as Error).message}), attempting to connect to existing instance...`,
          LogLevel.WARNING,
        );

        try {
          // Try to connect as client to existing shared instance
          if (this.useAFUnix) {
            this.sharedInstanceInterface = new LocalClientInterface(
              "Shared Instance",
              undefined, // targetPort
              undefined, // connectedSocket
              this.localSocketPath, // socketPath
            );
          } else {
            this.sharedInstanceInterface = new LocalClientInterface(
              "Shared Instance",
              this.localInterfacePort, // targetPort
              undefined, // connectedSocket
              undefined, // socketPath
            );
          }

          this.isConnectedToSharedInstance = true;
          rnsLog(`Interface Local (LocalClientInterface): UP - Connected to shared instance`, LogLevel.DEBUG);
          rnsLog(`Connected to existing shared instance`, LogLevel.VERBOSE);
        } catch (connectError) {
          // Failed to connect - either require shared or go standalone
          if (this.requireShared) {
            rnsLog(
              `Could not connect to shared instance, and shared instance is required. Exiting.`,
              LogLevel.CRITICAL,
            );
            Reticulum.exit(1);
          } else {
            rnsLog(
              `Could not connect to shared instance (${(connectError as Error).message}), running as standalone instance`,
              LogLevel.WARNING,
            );
            this.isStandaloneInstance = true;
            this.sharedInstanceInterface = undefined;
          }
        }
      }
    } else {
      // Shared instance disabled in config - run standalone
      this.isStandaloneInstance = true;
      rnsLog(`Interface Local: DISABLED - Running in standalone mode`, LogLevel.DEBUG);
      rnsLog(`Running as standalone instance`, LogLevel.VERBOSE);
    }

    // Step 2: Start Transport with final configuration
    rnsLog('Starting Transport layer...', LogLevel.DEBUG);
    this.transport = Transport.start(
      this,
      this.reticulumConfig ?? ({} as ValidatedConfig),
      this.remoteManagementIdentities,
    );
    rnsLog('Transport layer started', LogLevel.DEBUG);

    // Step 3: Configure Transport based on mode and register interface
    if (this.isSharedInstance || this.isConnectedToSharedInstance) {
      // Server mode - register interface and setup RPC
      this.transport.interfaces.push(this.sharedInstanceInterface);
      if (this.isSharedInstance) {
        rnsLog('Setting up RPC server...', LogLevel.DEBUG);
        this.__setupRpcServer();
      }
    }
    // else: standalone mode - no local interface needed

    // Step 4: Start maintenance jobs
    this.__jobs();
  }

  /**
   * Loads and initializes all interfaces defined in the [interfaces] configuration section.
   * Validates each interface configuration against its schema, collects them into an array,
   * and passes to Transport for concurrent batch initialization.
   * Skips disabled interfaces and handles errors per panicOnInterfaceError setting.
   *
   * @private
   * @returns {Promise<void>} Promise that resolves when all interfaces are initialized
   */
  private async __bringUpInterfaces(): Promise<void> {
    if (this.isSharedInstance || this.isStandaloneInstance) {
      rnsLog("Bringing up system interfaces...", LogLevel.VERBOSE);
      if (this.interfaceConfigs.length > 0) {
        await this.transport.registerInterfaces(
          this.interfaceConfigs,
          this.ifacSalt,
          Reticulum.panicOnInterfaceError,
        );
      }
    }
  }

  /**
   * Collects and validates interface configurations from the [interfaces] section.
   * This runs before Transport starts to satisfy configuration ordering requirements.
   */
  private __collectInterfaceConfigs(): void {
    if (this.interfaceConfigs.length > 0) {
      return;
    }

    const interfacesSection = Reticulum.config?.getSection("interfaces");
    if (!interfacesSection) {
      return;
    }
    // console.log('Reading interfaces section');
    for (const [name, interfaceConfigValue] of interfacesSection) {
      console.log(`Processing interface: ${name}`);
      try {
        // 1. Get the interface subsection (must be a ConfigObj)
        if (!(interfaceConfigValue instanceof ConfigObj)) {
          throw new Error(
            `Interface '${name}' is not a valid configuration subsection`,
          );
        }
        const interfaceConfig = interfaceConfigValue;

        // 2. Read the type field
        let interfaceType = interfaceConfig.get("type");
        if (!interfaceType || typeof interfaceType !== "string") {
          throw new Error(`Interface '${name}' missing required 'type' field`);
        }

        // Normalize type to lowercase for schema lookup
        const lowercaseType = interfaceType.toLowerCase();

        // 3. Check if interface is enabled
        let enabled = true; // Default to enabled if not specified
        if (interfaceConfig.has("enabled")) {
          try {
            enabled = interfaceConfig.asBool("enabled");
          } catch (error) {
            rnsLog(
              `Invalid 'enabled' value for interface '${name}': ${(error as Error).message}. Defaulting to enabled.`,
              LogLevel.WARNING
            );
          }
        }
        
        if (!enabled) {
          rnsLog(`Interface ${name} (${lowercaseType}): DISABLED`, LogLevel.DEBUG);
          continue;
        }

        // 4. Load the appropriate schema for the type from InterfaceSchemas
        const interfaceSpecificSchema = InterfaceSchemas.get(lowercaseType);
        if (!interfaceSpecificSchema) {
          throw new Error(
            `Unknown interface type '${interfaceType}' (normalized: '${lowercaseType}') for interface '${name}'`,
          );
        }

        // 5. Merge CommonInterfaceSchema with interface-specific schema
        const mergedSchema = {
          ...CommonInterfaceSchema,
          ...interfaceSpecificSchema,
        };

        // 6. Validate using the merged schema
        const validatedConfig = validateConfig(
          interfaceConfig,
          mergedSchema,
          name,
        );

        // 7. Add interface name to config
        validatedConfig.name = name;

        // 8. Collect for batch initialization (use lowercase type for Transport)
        this.interfaceConfigs.push({
          type: lowercaseType,
          config: validatedConfig,
        });
      } catch (error) {
        rnsLog(
          `Configuration validation error for interface [${name}]: ${(error as Error).message}`,
          LogLevel.ERROR,
        );
        if (Reticulum.panicOnInterfaceError) {
          throw error;
        }
      }
    }
  }

  /**
   * Periodic maintenance job that runs every JOB_INTERVAL seconds.
   * Performs cache cleanup and data persistence based on configured intervals.
   * Automatically reschedules itself for continuous operation.
   *
   * @private
   * @returns {Promise<void>} Promise that resolves when job cycle completes
   */
  private async __jobs(): Promise<void> {
    if (this.isShuttingDown) {
      return;
    }
    const now = Date.now() / 1000;

    if (now > this.lastCacheClean + Reticulum.CLEAN_INTERVAL) {
      this.__cleanCaches();
      this.lastCacheClean = now;
    }

    if (now > this.lastDataPersist + Reticulum.PERSIST_INTERVAL) {
      await this.__persistData();
      this.lastDataPersist = now;
    }

    // Self-schedule next run
    if (!this.isShuttingDown) {
      this.jobTimer = setTimeout(
        () => this.__jobs(),
        Reticulum.JOB_INTERVAL * 1000,
      );
    }
  }

  /**
   * Persists Transport and Identity data to disk.
   * Updates lastDataPersist timestamp on successful completion.
   * Called periodically by __jobs() based on PERSIST_INTERVAL.
   *
   * @private
   * @returns {Promise<void>} Promise that resolves when persistence completes
   */
  private async __persistData(): Promise<void> {
    try {
      await this.transport.persistData();
      await Identity.persistData();
      this.lastDataPersist = Date.now() / 1000;
    } catch (error) {
      rnsLog(
        `Error persisting data: ${(error as Error).message}`,
        LogLevel.ERROR,
      );
    }
  }

  /**
   * Set up RPC server for handling control requests from clients.
   * Only called when running as a shared instance.
   * @private
   */
  private __setupRpcServer(): void {
    // Set up RPC address based on transport type
    if (this.useAFUnix) {
      this.rpcAddr = `\0rns/${this.localSocketPath}/rpc`; // Abstract Unix socket
      this.rpcType = "AF_UNIX";
    } else {
      this.rpcAddr = { host: "127.0.0.1", port: this.localControlPort };
      this.rpcType = "AF_INET";
    }

    // Generate RPC key if not provided
    if (!this.rpcKey) {
      this.rpcKey = Cryptography.fullHash(
        this.transport.identity!.getPrivateKey(), // Transport always has Identity by the time this is called
      );
    }

    // Create RPC listener
    try {
      if (this.rpcType === "AF_UNIX") {
        // Unix socket listener
        this.rpcListener = net.createServer((socket) =>
          this.handleRpcConnection(socket),
        );
        this.rpcListener.listen(this.rpcAddr, () => {
          rnsLog(
            `RPC listener started on Unix socket: ${this.rpcAddr}`,
            LogLevel.DEBUG,
          );
        });
      } else {
        // TCP listener
        this.rpcListener = net.createServer((socket) =>
          this.handleRpcConnection(socket),
        );
        this.rpcListener.listen(this.rpcAddr.port, this.rpcAddr.host, () => {
          rnsLog(
            `RPC listener started on ${this.rpcAddr.host}:${this.rpcAddr.port}`,
            LogLevel.DEBUG,
          );
        });
      }

      this.rpcListener.on("error", (error: Error) => {
        rnsLog(`RPC listener error: ${error.message}`, LogLevel.ERROR);
      });
    } catch (error) {
      rnsLog(
        `Failed to start RPC listener: ${(error as Error).message}`,
        LogLevel.ERROR,
      );
    }
  }

  /**
   * Handle incoming RPC connection from a client.
   * Processes RPC commands and returns results.
   * @param socket - The client socket connection
   * @private
   */
  private handleRpcConnection(socket: net.Socket): void {
    let dataBuffer = Buffer.alloc(0);

    socket.on("data", async (data: Buffer) => {
      try {
        // Accumulate data
        dataBuffer = Buffer.concat([dataBuffer, data]);

        // Try to parse complete JSON message
        const dataStr = dataBuffer.toString("utf-8");
        let call: any;
        try {
          call = JSON.parse(dataStr);
          dataBuffer = Buffer.alloc(0); // Clear buffer on successful parse
        } catch {
          // Incomplete JSON, wait for more data
          return;
        }

        let response: any = undefined;

        // Handle "get" requests
        if (call.get) {
          const path = call.get;

          switch (path) {
            case "interface_stats":
              response = await this.getInterfaceStats();
              break;
            case "path_table":
              response = await this.getPathTable(call.max_hops);
              break;
            case "rate_table":
              response = await this.getRateTable();
              break;
            case "next_hop_if_name":
              response = await this.getNextHopIfName(call.destination_hash);
              break;
            case "next_hop":
              response = await this.getNextHop(call.destination_hash);
              break;
            case "first_hop_timeout":
              response = await this.getFirstHopTimeout(call.destination_hash);
              break;
            case "link_count":
              response = await this.getLinkCount();
              break;
            case "packet_rssi":
              response = await this.getPacketRssi(call.packet_hash);
              break;
            case "packet_snr":
              response = await this.getPacketSnr(call.packet_hash);
              break;
            case "packet_q":
              response = await this.getPacketQ(call.packet_hash);
              break;
          }
        }

        // Handle "drop" requests
        if (call.drop) {
          const path = call.drop;

          switch (path) {
            case "path":
              response = await this.dropPath(call.destination_hash);
              break;
            case "all_via":
              response = await this.dropAllVia(call.destination_hash);
              break;
            case "announce_queues":
              response = await this.dropAnnounceQueues();
              break;
          }
        }

        // Send response
        if (response !== undefined) {
          const responseStr = JSON.stringify(response);
          socket.write(responseStr);
        }

        socket.end();
      } catch (error) {
        rnsLog(
          `Error handling RPC call from local client: ${(error as Error).message}`,
          LogLevel.ERROR,
        );
        socket.destroy();
      }
    });

    socket.on("error", (error: Error) => {
      rnsLog(`RPC socket error: ${error.message}`, LogLevel.ERROR);
    });
  }

  /**
   * Cleans expired files from resource and packet caches.
   * Resource cache files older than RESOURCE_CACHE (24 hours) are removed.
   * Packet cache files older than DESTINATION_TIMEOUT are removed.
   * Called periodically by __jobs() based on CLEAN_INTERVAL.
   *
   * @private
   * @returns {void}
   */
  private __cleanCaches(): void {
    rnsLog("Cleaning resource and packet caches...", LogLevel.EXTREME);
    const now = Date.now() / 1000;

    // Clean resource caches
    const resourcePath = path.join(Reticulum.storagepath, "resources");
    if (fs.statSync(resourcePath, { throwIfNoEntry: false })?.isDirectory()) {
      try {
        const files = fs.readdirSync(resourcePath);
        for (const filename of files) {
          try {
            // Check if filename is a valid hash (32 bytes = 64 hex chars)
            if (filename.length === Cryptography.HASH_BYTES * 2) {
              const filepath = path.join(resourcePath, filename);
              const stats = fs.statSync(filepath);
              const age = now - stats.mtimeMs / 1000;
              if (age > Reticulum.RESOURCE_CACHE) {
                fs.unlinkSync(filepath);
                rnsLog(
                  `Cleaned expired resource cache file: ${filename}`,
                  LogLevel.EXTREME,
                );
              }
            }
          } catch (e) {
            rnsLog(
              `Error cleaning resource cache file ${filename}: ${(e as Error).message}`,
              LogLevel.ERROR,
            );
          }
        }
      } catch (e) {
        rnsLog(
          `Error reading resource cache directory: ${(e as Error).message}`,
          LogLevel.ERROR,
        );
      }
    }

    // Clean packet caches
    if (fs.existsSync(Reticulum.cachepath)) {
      try {
        const files = fs.readdirSync(Reticulum.cachepath);
        for (const filename of files) {
          try {
            // Check if filename is a valid hash (32 bytes = 64 hex chars)
            if (filename.length === Cryptography.HASH_BYTES * 2) {
              const filepath = path.join(Reticulum.cachepath, filename);
              const stats = fs.statSync(filepath);
              const age = now - stats.mtimeMs / 1000;
              // Use Transport.DESTINATION_TIMEOUT for packet cache expiry
              if (age > Transport.DESTINATION_TIMEOUT) {
                fs.unlinkSync(filepath);
                rnsLog(
                  `Cleaned expired packet cache file: ${filename}`,
                  LogLevel.EXTREME,
                );
              }
            }
          } catch (e) {
            rnsLog(
              `Error cleaning packet cache file ${filename}: ${(e as Error).message}`,
              LogLevel.ERROR,
            );
          }
        }
      } catch (e) {
        rnsLog(
          `Error reading packet cache directory: ${(e as Error).message}`,
          LogLevel.ERROR,
        );
      }
    }
  }

  // Public Management Methods

  /**
   * Checks if data persistence should be triggered based on time elapsed.
   * Triggers immediate persistence if GRACIOUS_PERSIST_INTERVAL has passed.
   * Typically called during graceful shutdown sequences.
   *
   * @returns {void}
   */
  _shouldPersistData(): void {
    if (
      Date.now() / 1000 >
      this.lastDataPersist + Reticulum.GRACIOUS_PERSIST_INTERVAL
    ) {
      this.__persistData();
    }
  }

  /**
   * Legacy method name from Python implementation.
   * In Node.js, the RPC "loop" is implemented as an event-driven server
   * that handles connections via handleRpcConnection().
   *
   * @deprecated This method is not needed in the TypeScript implementation.
   *             RPC handling is automatic via net.Server event handlers.
   */
  rpcLoop(): void {
    // In Python, this runs in a thread with a while True loop.
    // In Node.js/TypeScript, the net.Server handles connections automatically
    // via the event loop, so this method is not needed.
    rnsLog(
      "rpcLoop() called but is not needed in TypeScript - RPC server runs automatically",
      LogLevel.DEBUG,
    );
  }

  /**
   * Creates an RPC client connection to the shared instance.
   * Returns an object with send() and recv() methods for RPC communication.
   * The recv() method is Promise-based and resolves when the response is received.
   *
   * @returns {{ send: (data: any) => void; recv: () => Promise<any> } | undefined}
   *          RPC client object with send/recv methods, or undefined if no RPC address configured or connection fails
   */
  getRpcClient():
    | { send: (data: any) => void; recv: () => Promise<any> }
    | undefined {
    if (!this.rpcAddr) {
      rnsLog("No RPC address configured", LogLevel.ERROR);
      return undefined;
    }

    try {
      const socket = new net.Socket();
      let responseData = Buffer.alloc(0);
      let resolveRecv: ((value: any) => void) | undefined;

      // Set up data handler
      socket.on("data", (data: Buffer) => {
        responseData = Buffer.concat([responseData, data]);
      });

      socket.on("end", () => {
        if (resolveRecv) {
          try {
            const response = JSON.parse(responseData.toString("utf-8"));
            resolveRecv(response);
          } catch (error) {
            rnsLog(
              `Failed to parse RPC response: ${(error as Error).message}`,
              LogLevel.ERROR,
            );
            resolveRecv(undefined);
          }
        }
      });

      socket.on("error", (error: Error) => {
        rnsLog(`RPC client socket error: ${error.message}`, LogLevel.ERROR);
        if (resolveRecv) {
          resolveRecv(undefined);
        }
      });

      // Connect to RPC server
      if (this.rpcType === "AF_UNIX") {
        socket.connect(this.rpcAddr);
      } else {
        socket.connect(this.rpcAddr.port, this.rpcAddr.host);
      }

      return {
        send: (data: any) => {
          const dataStr = JSON.stringify(data);
          socket.write(dataStr);
        },
        recv: () => {
          return new Promise((resolve) => {
            resolveRecv = resolve;
          });
        },
      };
    } catch (error) {
      rnsLog(
        `Failed to create RPC client: ${(error as Error).message}`,
        LogLevel.ERROR,
      );
      return undefined;
    }
  }

  /**
   * Retrieves comprehensive statistics for all interfaces and transport layer.
   * If connected to shared instance, queries via RPC. Otherwise, aggregates from local Transport.
   *
   * Statistics include per-interface data (rx/tx bytes, speeds, mode, clients) and optional
   * interface-specific metrics (I2P tunnel state, RNode radio stats, device info, power state).
   *
   * @returns {Promise<TransportStats | undefined>} Promise resolving to complete transport statistics,
   *          or undefined if RPC connection fails
   */
  async getInterfaceStats(): Promise<TransportStats | undefined> {
    if (this.isConnectedToSharedInstance) {
      const rpcConnection = this.getRpcClient();
      if (rpcConnection) {
        rpcConnection.send({ get: "interface_stats" });
        return await rpcConnection.recv();
      }
      return undefined;
    } else {
      const interfaces: InterfaceStats[] = [];
      for (const iface of this.transport.interfaces) {
        const ifstats: InterfaceStats = {
          name: String(iface),
          short_name: (iface as any).name || String(iface),
          hash: iface.getHash(),
          type: iface.constructor.name,
          rxb: iface.rxb,
          txb: iface.txb,
          status: iface.online,
          mode: iface.mode,
          clients: iface.clientCount() > 0 ? iface.clientCount() : undefined,
          parent_interface_name:
            iface.parentInterface !== undefined
              ? String(iface.parentInterface)
              : undefined,
          parent_interface_hash:
            iface.parentInterface !== undefined
              ? iface.parentInterface.getHash()
              : undefined,
          bitrate: iface.bitrate,
          rxs: (iface as any).currentRxSpeed || 0,
          txs: (iface as any).currentTxSpeed || 0,
          peers: iface.peers !== undefined ? iface.peers.size : undefined,
          ifac_signature: iface.ifacSignature,
          ifac_size: iface.ifacSize,
          ifac_netname: iface.ifacNetname,
          incoming_announce_frequency:
            (iface as any).incomingAnnounceFrequency?.() || 0,
          outgoing_announce_frequency:
            (iface as any).outgoingAnnounceFrequency?.() || 0,
          held_announces: (iface as any).heldAnnounces?.length || 0,
          announce_queue: (iface as any).announceQueue?.length || undefined,
        };

        // Add I2P-specific stats if available
        if ((iface as any).i2p !== undefined) {
          (ifstats as any).i2p_connectable =
            (iface as any).connectable || false;
          (ifstats as any).i2p_b32 = (iface as any).b32
            ? `${(iface as any).b32}.b32.i2p`
            : undefined;
          (ifstats as any).tunnelstate =
            (iface as any).i2pTunnelState || undefined;
        }

        // Add radio/RNode-specific stats if available
        if ((iface as any).rAirtimeShort !== undefined) {
          (ifstats as any).airtime_short = (iface as any).rAirtimeShort;
        }
        if ((iface as any).rAirtimeLong !== undefined) {
          (ifstats as any).airtime_long = (iface as any).rAirtimeLong;
        }
        if ((iface as any).rChannelLoadShort !== undefined) {
          (ifstats as any).channel_load_short = (
            iface as any
          ).rChannelLoadShort;
        }
        if ((iface as any).rChannelLoadLong !== undefined) {
          (ifstats as any).channel_load_long = (iface as any).rChannelLoadLong;
        }
        if ((iface as any).rNoiseFloor !== undefined) {
          (ifstats as any).noise_floor = (iface as any).rNoiseFloor;
        }
        if ((iface as any).rInterference !== undefined) {
          (ifstats as any).interference = (iface as any).rInterference;
        }
        if ((iface as any).cpuTemp !== undefined) {
          (ifstats as any).cpu_temp = (iface as any).cpuTemp;
        }
        if ((iface as any).cpuLoad !== undefined) {
          (ifstats as any).cpu_load = (iface as any).cpuLoad;
        }
        if ((iface as any).memLoad !== undefined) {
          (ifstats as any).mem_load = (iface as any).memLoad;
        }
        if ((iface as any).switchId !== undefined) {
          (ifstats as any).switch_id = (iface as any).switchId;
        }
        if ((iface as any).viaSwitchId !== undefined) {
          (ifstats as any).via_switch_id = (iface as any).viaSwitchId;
        }
        if ((iface as any).endpointId !== undefined) {
          (ifstats as any).endpoint_id = (iface as any).endpointId;
        }
        if (
          (iface as any).rBatteryState !== undefined &&
          (iface as any).rBatteryState !== 0x00
        ) {
          (ifstats as any).battery_state =
            (iface as any).getBatteryStateString?.() || undefined;
          (ifstats as any).battery_percent = (iface as any).rBatteryPercent;
        }

        interfaces.push(ifstats);
      }

      const stats: TransportStats = {
        interfaces: interfaces,
        rxb: this.transport.trafficRxb,
        txb: this.transport.trafficTxb,
        rxs: this.transport.speedRx,
        txs: this.transport.speedTx,
      };

      if (Reticulum.transportEnabled()) {
        stats.transport_id = this.transport.identity!.hash; // Transport always has Identity by the time this is called
        stats.transport_uptime =
          this.transport.startTime == undefined
            ? 0
            : Date.now() / 1000 - this.transport.startTime;
        if (Reticulum.probeDestinationEnabled()) {
          stats.probe_responder = this.transport.probeDestination?.hash || undefined;
        } else {
          stats.probe_responder = undefined;
        }
      }

      return stats;
    }
  }

  /**
   * Retrieves the path table containing all known routes to destinations.
   * If connected to shared instance, queries via RPC. Otherwise, reads from local Transport.
   *
   * @param {number} [maxHops] - Optional filter to only include paths with hop count <= maxHops
   * @returns {Promise<PathTableEntry[]>} Promise resolving to array of path entries
   */
  async getPathTable(maxHops?: number): Promise<PathTableEntry[]> {
    if (this.isConnectedToSharedInstance) {
      const rpcConnection = this.getRpcClient();
      if (rpcConnection) {
        rpcConnection.send({ get: "path_table", max_hops: maxHops });
        return await rpcConnection.recv();
      }
      return [];
    } else {
      const pathTable: PathTableEntry[] = [];
      for (const [dstHash, pathEntry] of this.transport.pathTable) {
        const pathHops = pathEntry.hops;
        if (maxHops === undefined || pathHops <= maxHops) {
          const entry = {
            hash: dstHash,
            timestamp: pathEntry.timestamp,
            via: pathEntry.nextHop,
            hops: pathHops,
            expires: pathEntry.expires,
            interface: String(pathEntry.receivedInterface),
          };
          pathTable.push(entry);
        }
      }
      return pathTable;
    }
  }

  /**
   * Retrieves the rate limiting table for announce rate control.
   * Contains tracking data for destinations that have violated announce rate limits.
   * If connected to shared instance, queries via RPC. Otherwise, reads from local Transport.
   *
   * @returns {Promise<RateTableEntry[]>} Promise resolving to array of rate table entries
   */
  async getRateTable(): Promise<RateTableEntry[]> {
    if (this.isConnectedToSharedInstance) {
      const rpcConnection = this.getRpcClient();
      if (rpcConnection) {
        rpcConnection.send({ get: "rate_table" });
        return await rpcConnection.recv();
      }
      return [];
    } else {
      const rateTable: RateTableEntry[] = [];
      for (const [dstHash, record] of this.transport.announceRateTable.entries()) {
        const entry = {
          hash: dstHash,
          last: record.last,
          rate_violations: record.rateViolations,
          blocked_until: record.blockedUntil,
          timestamps: record.timestamps,
        };
        rateTable.push(entry);
      }
      return rateTable;
    }
  }

  /**
   * Removes a specific path from the path table.
   * If connected to shared instance, sends RPC drop command. Otherwise, expires locally.
   *
   * @param {Buffer} destination - The destination hash to remove from path table
   * @returns {Promise<boolean>} Promise resolving to true if path was found and removed, false otherwise
   */
  async dropPath(destination: Buffer): Promise<boolean> {
    if (this.isConnectedToSharedInstance) {
      const rpcConnection = this.getRpcClient();
      if (rpcConnection) {
        rpcConnection.send({ drop: "path", destination_hash: destination });
        return await rpcConnection.recv();
      }
      return false;
    } else {
      return this.transport.expirePath(destination);
    }
  }

  /**
   * Removes all paths that transit through a specific transport node.
   * Useful for removing paths when a transport node becomes unavailable.
   * If connected to shared instance, sends RPC drop command. Otherwise, expires locally.
   *
   * @param {Buffer} transportHash - The transport hash to filter paths by
   * @returns {Promise<number>} Promise resolving to count of paths removed
   */
  async dropAllVia(transportHash: Buffer): Promise<number> {
    if (this.isConnectedToSharedInstance) {
      const rpcConnection = this.getRpcClient();
      if (rpcConnection) {
        rpcConnection.send({
          drop: "all_via",
          destination_hash: transportHash,
        });
        return await rpcConnection.recv();
      }
      return 0;
    } else {
      let droppedCount = 0;
      for (const [destinationHash, pathEntry] of this.transport.pathTable) {
        if (pathEntry.nextHop.equals(transportHash)) {
          this.transport.expirePath(Buffer.from(destinationHash));
          droppedCount++;
        }
      }
      return droppedCount;
    }
  }

  /**
   * Clears all announce queues across all interfaces.
   * Removes pending announces that haven't been transmitted yet.
   * If connected to shared instance, sends RPC drop command. Otherwise, clears locally.
   *
   * @returns {Promise<number>} Promise resolving to count of announces cleared
   */
  async dropAnnounceQueues(): Promise<number> {
    if (this.isConnectedToSharedInstance) {
      const rpcConnection = this.getRpcClient();
      if (rpcConnection) {
        rpcConnection.send({ drop: "announce_queues" });
        return await rpcConnection.recv();
      }
      return 0;
    } else {
      return this.transport.dropAnnounceQueues();
    }
  }

  /**
   * Gets the interface name for the next hop to a destination.
   * Queries the routing table to determine which interface should be used.
   * If connected to shared instance, queries via RPC. Otherwise, queries local Transport.
   *
   * @param {Buffer} destination - The destination hash to query
   * @returns {Promise<string>} Promise resolving to interface name, or empty string if not found
   */
  async getNextHopIfName(destination: Buffer): Promise<string> {
    if (this.isConnectedToSharedInstance) {
      const rpcConnection = this.getRpcClient();
      if (rpcConnection) {
        rpcConnection.send({
          get: "next_hop_if_name",
          destination_hash: destination,
        });
        return await rpcConnection.recv();
      }
      return "";
    } else {
      return String(this.transport.nextHopInterface(destination));
    }
  }

  /**
   * Gets the timeout value for the first hop to a destination.
   * Calculates based on interface characteristics and path quality.
   * If force_shared_instance_bitrate is set, adds simulated latency.
   * If connected to shared instance, queries via RPC. Otherwise, queries local Transport.
   *
   * @param {Buffer} destination - The destination hash to query
   * @returns {Promise<number>} Promise resolving to timeout in seconds, or DEFAULT_PER_HOP_TIMEOUT on error
   */
  async getFirstHopTimeout(destination: Buffer): Promise<number> {
    if (this.isConnectedToSharedInstance) {
      try {
        const rpcConnection = this.getRpcClient();
        if (rpcConnection) {
          rpcConnection.send({
            get: "first_hop_timeout",
            destination_hash: destination,
          });
          let response = await rpcConnection.recv();

          if (
            this.isConnectedToSharedInstance &&
            (Reticulum as any)._force_shared_instance_bitrate
          ) {
            const simulatedLatency =
              (1 / (Reticulum as any)._force_shared_instance_bitrate) * 8 * MTU;
            rnsLog(
              `Adding simulated latency of ${simulatedLatency}s to first hop timeout`,
              LogLevel.DEBUG,
            );
            response += simulatedLatency;
          }

          return response;
        }
      } catch (e) {
        rnsLog(
          `An error occurred while getting first hop timeout from shared instance: ${(e as Error).message}`,
          LogLevel.ERROR,
        );
      }
      return Reticulum.DEFAULT_PER_HOP_TIMEOUT;
    } else {
      return this.transport.firstHopTimeout(destination);
    }
  }

  /**
   * Gets the next hop transport hash for a destination.
   * Queries the routing table to find the immediate next hop.
   * If connected to shared instance, queries via RPC. Otherwise, queries local Transport.
   *
   * @param {Buffer} destination - The destination hash to query
   * @returns {Promise<Buffer | undefined>} Promise resolving to next hop hash, or undefined if no path exists
   */
  async getNextHop(destination: Buffer): Promise<Buffer | undefined> {
    if (this.isConnectedToSharedInstance) {
      const rpcConnection = this.getRpcClient();
      if (rpcConnection) {
        rpcConnection.send({ get: "next_hop", destination_hash: destination });
        return await rpcConnection.recv();
      }
      return undefined;
    } else {
      return this.transport.nextHop(destination);
    }
  }

  /**
   * Gets the total number of established links.
   * If connected to shared instance, queries via RPC. Otherwise, counts local link table entries.
   *
   * @returns {Promise<number>} Promise resolving to count of active links
   */
  async getLinkCount(): Promise<number> {
    if (this.isConnectedToSharedInstance) {
      const rpcConnection = this.getRpcClient();
      if (rpcConnection) {
        rpcConnection.send({ get: "link_count" });
        return await rpcConnection.recv();
      }
      return 0;
    } else {
      return Object.keys(this.transport.linkTable).length;
    }
  }

  /**
   * Gets the RSSI (Received Signal Strength Indicator) for a received packet.
   * Searches the local client RSSI cache for the packet hash.
   * If connected to shared instance, queries via RPC. Otherwise, searches local cache.
   *
   * @param {Buffer} packetHash - The packet hash to query
   * @returns {Promise<number | undefined>} Promise resolving to RSSI in dBm, or undefined if not found
   */
  async getPacketRssi(packetHash: Buffer): Promise<number | undefined> {
    if (this.isConnectedToSharedInstance) {
      const rpcConnection = this.getRpcClient();
      if (rpcConnection) {
        rpcConnection.send({ get: "packet_rssi", packet_hash: packetHash });
        return await rpcConnection.recv();
      }
      return undefined;
    } else {
      for (const entry of this.transport.localClientRssiCache) {
        if (entry[0].equals(packetHash)) {
          return entry[1];
        }
      }
      return undefined;
    }
  }

  /**
   * Gets the SNR (Signal-to-Noise Ratio) for a received packet.
   * Searches the local client SNR cache for the packet hash.
   * If connected to shared instance, queries via RPC. Otherwise, searches local cache.
   *
   * @param {Buffer} packetHash - The packet hash to query
   * @returns {Promise<number | undefined>} Promise resolving to SNR in dB, or undefined if not found
   */
  async getPacketSnr(packetHash: Buffer): Promise<number | undefined> {
    if (this.isConnectedToSharedInstance) {
      const rpcConnection = this.getRpcClient();
      if (rpcConnection) {
        rpcConnection.send({ get: "packet_snr", packet_hash: packetHash });
        return await rpcConnection.recv();
      }
      return undefined;
    } else {
      for (const entry of this.transport.localClientSnrCache) {
        if (entry[0].equals(packetHash)) {
          return entry[1];
        }
      }
      return undefined;
    }
  }

  /**
   * Gets the link quality (Q) value for a received packet.
   * Quality value ranges from 0.0 (worst) to 1.0 (best).
   * Searches the local client Q cache for the packet hash.
   * If connected to shared instance, queries via RPC. Otherwise, searches local cache.
   *
   * @param {Buffer} packetHash - The packet hash to query
   * @returns {Promise<number | undefined>} Promise resolving to quality value (0.0-1.0), or undefined if not found
   */
  async getPacketQ(packetHash: Buffer): Promise<number | undefined> {
    if (this.isConnectedToSharedInstance) {
      const rpcConnection = this.getRpcClient();
      if (rpcConnection) {
        rpcConnection.send({ get: "packet_q", packet_hash: packetHash });
        return await rpcConnection.recv();
      }
      return undefined;
    } else {
      for (const entry of this.transport.localClientQCache) {
        if (entry[0].equals(packetHash)) {
          return entry[1];
        }
      }
      return undefined;
    }
  }

  /**
   * Halts an interface temporarily.
   *
   * @param {Interface} iface - The interface to halt
   * @returns {void}
   * @todo Not implemented - placeholder matching Python implementation
   */
  haltInterface(iface: Interface): void {
    // Placeholder - not implemented in Python either
  }

  /**
   * Resumes a halted interface.
   *
   * @param {Interface} iface - The interface to resume
   * @returns {void}
   * @todo Not implemented - placeholder matching Python implementation
   */
  resumeInterface(iface: Interface): void {
    // Placeholder - not implemented in Python either
  }

  /**
   * Reloads an interface configuration.
   *
   * @param {Interface} iface - The interface to reload
   * @returns {void}
   * @todo Not implemented - placeholder matching Python implementation
   */
  reloadInterface(iface: Interface): void {
    // Placeholder - not implemented in Python either
  }
}
