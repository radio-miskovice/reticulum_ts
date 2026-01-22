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

import { Identity } from "./Identity";
import { Transport, PathTableIndex } from "./Transport";
import * as Cryptography from "./Cryptography";
import { Interface, IFMode } from "./interfaces/Interface";
// import * as RNS from "./RNS";
import { ConfigObj } from "./vendor/config_object";
import { LogLevel, rnsLog, setLoglevel } from "./RNS";
import { ValidateSection, LoggingSchema, ReticulumSchema, InterfaceSchemas, CommonInterfaceSchema, validateConfig, ValidatedConfig } from "./ConfigSchema";
import { IFAC_SALT, IFAC_MIN_SIZE } from "./Constants";

/** Interfaces **/
import { AutoInterface } from "./interfaces/AutoInterface";
import { TCPClientInterface, TCPServerInterface } from "./interfaces/TCPInterface";
import { UDPInterface } from "./interfaces/UDPInterface";
import { SerialInterface } from "./interfaces/SerialInterface";
import { I2PInterface } from "./interfaces/I2PInterface";
import { KISSInterface } from "./interfaces/KISSInterface";
import { AX25KISSInterface } from "./interfaces/AX25KISSInterface";
import { RNodeInterface } from "./interfaces/RNodeInterface";
import { PipeInterface } from "./interfaces/PipeInterface";
import { LocalServerInterface, LocalClientInterface } from "./interfaces/LocalInterface";

export let loglevel = LogLevel.NOTICE;

/**
 * Path table entry returned by getPathTable
 */
export interface PathTableEntry {
  hash: Buffer;
  timestamp: number;
  via: Buffer;
  hops: number;
  expires: number;
  interface: string;
}

/**
 * Rate table entry returned by getRateTable
 */
export interface RateTableEntry {
  hash: Buffer;
  last: number;
  rate_violations: number;
  blocked_until: number;
  timestamps: number[];
}

/**
 * Interface statistics
 */
export interface InterfaceStats {
  name: string;
  hash: Buffer;
  type: string;
  rxb: number;
  txb: number;
  status: boolean;
  mode?: number;
  clients?: number;
  parent_interface_name?: string;
  parent_interface_hash?: Buffer;
  bitrate?: number;
  peers?: number;
  ifac_signature?: Buffer;
  ifac_size?: number;
  ifac_netname?: string;
}

/**
 * Overall transport statistics
 */
export interface TransportStats {
  interfaces: InterfaceStats[];
  rxb: number;
  txb: number;
  rxs: number;
  txs: number;
  transport_id?: Buffer;
  transport_uptime?: number;
  probe_responder?: Buffer;
}

/**
 * This class is used to initialise access to Reticulum within a
 * program. You must create exactly one instance of this class before
 * carrying out any other RNS operations, such as creating destinations
 * or sending traffic.
 */

export class Reticulum {
  /**
   * The MTU that Reticulum adheres to, and will expect other peers to
   * adhere to. By default, the MTU is 500 bytes.
   */
  static readonly MTU = 500;

  /**
   * Whether automatic link MTU discovery is enabled by default in this
   * release.
   */
  static readonly LINK_MTU_DISCOVERY = true;

  static readonly MAX_QUEUED_ANNOUNCES = 16384;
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

  static readonly DEFAULT_PER_HOP_TIMEOUT = 6;

  static readonly HEADER_MINSIZE =
    2 + 1 + (Cryptography.TRUNCATED_HASH_BYTES) * 1;
  static readonly HEADER_MAXSIZE =
    2 + 1 + (Cryptography.TRUNCATED_HASH_BYTES) * 2;
  static readonly IFAC_MIN_SIZE = IFAC_MIN_SIZE;
  static readonly IFAC_SALT = IFAC_SALT;

  static readonly MDU =
    Reticulum.MTU - Reticulum.HEADER_MAXSIZE - Reticulum.IFAC_MIN_SIZE;

  static readonly RESOURCE_CACHE = 24 * 60 * 60;
  static readonly JOB_INTERVAL = 5 * 60;
  static readonly CLEAN_INTERVAL = 15 * 60;
  static readonly PERSIST_INTERVAL = 60 * 60 * 12;
  static readonly GRACIOUS_PERSIST_INTERVAL = 60 * 5;

  static router?: any ;
  static config?: ConfigObj ;

  static userdir = os.homedir();
  static configdir?: string;
  static configpath = "";
  static storagepath = "";
  static cachepath = "";
  static interfacepath = "";

  private static __instance?: Reticulum;
  private static __interfaceDetachRan = false;
  private static __exitHandlerRan = false;
  private static __transportEnabled = false;
  private static __linkMtuDiscovery = Reticulum.LINK_MTU_DISCOVERY;
  private static __remoteManagementEnabled = false;
  private static __useImplicitProof = true;
  private static __allowProbes = false;

  static panicOnInterfaceError = false;

  private localInterfacePort = 37428;
  private localControlPort = 37429;
  private localSocketPath?: string;
  private shareInstance = true;
  private sharedInstanceType?: string;
  private rpcListener: any = undefined;
  private rpcKey?: Buffer;
  private rpcType = "AF_INET";
  useAFUnix = false;
  private ifacSalt = IFAC_SALT;
  private requestedLoglevel?: number;
  private requestedVerbosity?: number;
  private isSharedInstance = false;
  private sharedInstanceInterface: any = undefined;
  private requireShared = false;
  isConnectedToSharedInstance = false;
  private isStandaloneInstance = false;
  private jobsThread?: NodeJS.Timeout;
  private lastDataPersist = Date.now() / 1000;
  private lastCacheClean = 0;
  private rpcAddr?: any;
  // static panicOnInterfaceError: any;

  // Static Methods

  /**
   * Gracefully shuts down the Reticulum instance and exits the process.
   * 
   * @param exitCode - The exit code to return to the OS (default: 0)
   */
  static async exit(exitCode: number = 0): Promise<void> {
    await Reticulum.exitHandler();
    process.exit(exitCode);
  }

  /**
   * Internal cleanup handler called during shutdown.
   * Detaches interfaces, persists data, and cleans up resources.
   */
  static async exitHandler(): Promise<void> {
    if (!Reticulum.__exitHandlerRan) {
      Reticulum.__exitHandlerRan = true;
      rnsLog("Reticulum is shutting down...", LogLevel.NOTICE);
      
      if (!Reticulum.__interfaceDetachRan) {
        Reticulum.__interfaceDetachRan = true;
        const transport = Transport.getInstance();
        if (transport) {
          await transport.detachInterfaces();
        }
      }
      
      const transport = Transport.getInstance();
      if (transport) {
        await transport.exitHandler();
      }
      
      await Identity.exit_handler();
      rnsLog("Reticulum shutdown complete", LogLevel.NOTICE);
    }
  }

  static async signalHandler(signal: string): Promise<void> {
    rnsLog(`Received ${signal}, shutting down...`, LogLevel.NOTICE);
    await Reticulum.exit(0);
  }

  /**
   *
   * @returns
   */
  static getInstance(): Reticulum | undefined {
    return Reticulum.__instance;
  }

  static shouldUseImplicitProof(): boolean {
    return Reticulum.__useImplicitProof;
  }

  static transportEnabled(): boolean {
    return Reticulum.__transportEnabled;
  }

  static linkMtuDiscovery(): boolean {
    return Reticulum.__linkMtuDiscovery;
  }

  static remoteManagementEnabled(): boolean {
    return Reticulum.__remoteManagementEnabled;
  }

  static probeDestinationEnabled(): boolean {
    return Reticulum.__allowProbes;
  }

  // Constructor

  /**
   * Initialises and starts a Reticulum instance. This must be
   * done before any other operations, and Reticulum will not
   * pass any traffic before being instantiated.
   *
   * @param configdir Full path to a Reticulum configuration directory.
   * @param loglevel The minimum log level to output.
   * @param logdest Specifies where logging output should be sent.
   * @param verbosity The verbosity level of console output.
   * @param require_shared_instance Whether to require connection to a shared instance.
   * @param shared_instance_type The type of shared instance to connect to.
   */
  constructor(
    options: {
      configdir?: string;
      loglevel?: number;
      logdest?: any;
      verbosity?: number;
      require_shared_instance?: boolean;
      shared_instance_type?: string;
    } = {}
  ) {
    if (Reticulum.__instance !== undefined) {
      throw new Error(
        "Attempt to reinitialise Reticulum, when it was already running"
      );
    }

    Reticulum.__instance = this;
    Transport.start(this);

    if (options.configdir) {
      Reticulum.configdir = options.configdir;
    } else {
      const etcPath = "/etc/reticulum";
      const configPath = path.join(Reticulum.userdir, ".config", "reticulum");
      const defaultPath = path.join(Reticulum.userdir, ".reticulum");

      if (fs.existsSync(path.join(etcPath, "config"))) {
        Reticulum.configdir = etcPath;
      } else if (fs.existsSync(path.join(configPath, "config"))) {
        Reticulum.configdir = configPath;
      } else {
        Reticulum.configdir = defaultPath;
      }
    }

    Reticulum.configpath = path.join(Reticulum.configdir, "config");
    Reticulum.storagepath = path.join(Reticulum.configdir, "storage");
    Reticulum.cachepath = path.join(Reticulum.configdir, "storage", "cache");
    Reticulum.interfacepath = path.join(Reticulum.configdir, "interfaces");

    this.requireShared = options.require_shared_instance ?? false;
    this.sharedInstanceType = options.shared_instance_type;
    this.requestedLoglevel = options.loglevel;
    this.requestedVerbosity = options.verbosity;

    this.__ensureDirectories();
    this.__loadConfig();
    this.__applyConfig();
    
    // Start async initialization
    this.__startLocalInterface().catch(error => {
      rnsLog(`Failed to start local interface: ${(error as Error).message}`, LogLevel.ERROR);
      if (Reticulum.panicOnInterfaceError) {
        throw error;
      }
    });

    process.on("SIGINT", () => Reticulum.signalHandler("SIGINT"));
    process.on("SIGTERM", () => Reticulum.signalHandler("SIGTERM"));
    // Use beforeExit for async cleanup operations - exit is synchronous only
    process.on("beforeExit", () => {
      Reticulum.exitHandler().catch((e) => {
        rnsLog(`Error during exit handler: ${(e as Error).message}`, LogLevel.ERROR);
      });
    });
  }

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

  private __loadConfig(): void {
    if (fs.existsSync(Reticulum.configpath)) {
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

  private __createDefaultConfig(): void {
    const defaultConfig = this.__getDefaultConfig();
    fs.writeFileSync(Reticulum.configpath, defaultConfig);
  }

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

  private __applyConfig(): void {
    // Apply configuration settings
    const loggingSection = Reticulum.config?.getSection("logging");
    if (loggingSection) {
      try {
        const validatedLogging = ValidateSection(loggingSection, LoggingSchema);
        
        if (validatedLogging.loglevel !== undefined && this.requestedLoglevel === undefined) {
          loglevel = validatedLogging.loglevel;
          if (this.requestedVerbosity !== undefined) {
            loglevel += this.requestedVerbosity;
          }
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
        rnsLog(`Configuration validation error in [logging]: ${(error as Error).message}`, LogLevel.ERROR);
      }
    }
    // Apply Reticulum section
    const reticulumSection = Reticulum.config?.getSection("reticulum");
    if (reticulumSection) {
      try {
        const vr = ValidateSection(reticulumSection, ReticulumSchema);

        this.shareInstance = vr.shareInstance ?? this.shareInstance;
        this.localSocketPath = vr.instanceName ?? this.localSocketPath;

        if (vr.sharedInstanceType !== undefined && this.sharedInstanceType === undefined) {
          const typeValue = vr.sharedInstanceType.toLowerCase();
          if (typeValue === "tcp" || typeValue === "unix") {
            this.sharedInstanceType = typeValue;
          }
          else {
            throw new Error(`Invalid shared instance type: ${vr.sharedInstanceType}`);
          }
        }

        // TODO: validate port range
        this.localInterfacePort = vr.sharedInstancePort ?? this.localInterfacePort;
        this.localControlPort = vr.instanceControlPort ?? this.localControlPort;

        if (vr.rpcKey !== undefined) {
          try {
            this.rpcKey = Buffer.from(vr.rpcKey, "hex");
          } catch (e) {
            rnsLog(
              "Invalid shared instance RPC key specified, falling back to default key",
              LogLevel.ERROR
            );
            this.rpcKey = undefined;
          }
        }

        Reticulum.__transportEnabled = vr.transportEnabled ?? Reticulum.__transportEnabled;
        Reticulum.__linkMtuDiscovery = vr.linkMtuDiscovery ?? Reticulum.__linkMtuDiscovery;
        Reticulum.__remoteManagementEnabled = vr.remoteManagementEnabled ?? Reticulum.__remoteManagementEnabled;

        if (vr.remoteManagementAllowed !== undefined) {
          const destLen = (Cryptography.TRUNCATED_HASH_BYTES) * 2;

          for (const hexhash of vr.remoteManagementAllowed) {
            if (hexhash.length !== destLen) {
              throw new Error(
                `Identity hash length for remote management ACL ${hexhash} is invalid`
              );
            }
            try {
              const allowedHash = Buffer.from(hexhash, "hex");
              const transport = Transport.getInstance();
              if (
                !transport.remoteManagementAllowed.some((h) =>
                  h.equals(allowedHash)
                )
              ) {
                transport.remoteManagementAllowed.push(allowedHash);
              }
            } catch (e) {
              throw new Error(
                `Invalid identity hash for remote management ACL: ${hexhash}`
              );
            }
          }
        }

        Reticulum.__allowProbes = vr.allowProbes ?? Reticulum.__allowProbes;
        Reticulum.panicOnInterfaceError = vr.panicOnInterfaceError ?? Reticulum.panicOnInterfaceError;
        Reticulum.__useImplicitProof = vr.useImplicitProof ?? Reticulum.__useImplicitProof;
      } catch (error) {
        rnsLog(`Configuration validation error in [reticulum]: ${(error as Error).message}`, LogLevel.ERROR);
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
   * Factory method to create interface instances based on type
   * @param interfaceType The type of interface to create
   * @param config The validated configuration object for the interface
   * @returns The instantiated interface or undefined if creation fails
   */
  private __createInterface(interfaceType: string, config: ValidatedConfig): Interface | undefined {
    try {
      switch (interfaceType) {
        case "AutoInterface":
          return new AutoInterface(config, Reticulum.panicOnInterfaceError);
        
        case "TCPClientInterface":
          return new TCPClientInterface(config);
        
        case "TCPServerInterface":
          return new TCPServerInterface(config);
        
        case "UDPInterface":
          return new UDPInterface(config);
        
        case "SerialInterface":
          return new SerialInterface(config, Reticulum.panicOnInterfaceError);
        
        case "KISSInterface":
          return new KISSInterface(config, Reticulum.panicOnInterfaceError);
        
        case "AX25KISSInterface":
          return new AX25KISSInterface(config);
        
        case "RNodeInterface":
        case "RNodeMultiInterface":
          return new RNodeInterface(config);
        
        case "PipeInterface":
          return new PipeInterface(config);
        
        case "I2PInterface":
          return new I2PInterface(config, Reticulum.storagepath);
        
        case "LocalClientInterface":
          // Pass only socketPath OR targetPort, not both
          return new LocalClientInterface(
            config.name,
            config.socketPath ? undefined : config.targetPort,  // targetPort
            undefined,  // connectedSocket
            config.socketPath  // socketPath
          );
        
        case "LocalServerInterface":
          // Pass only socketPath OR bindPort, not both
          return new LocalServerInterface(
            config.socketPath ? undefined : config.bindPort,  // bindPort
            config.socketPath  // socketPath
          );
        
        default:
          rnsLog(`Unknown interface type: ${interfaceType}`, LogLevel.ERROR);
          return undefined;
      }
    } catch (error) {
      rnsLog(
        `Failed to instantiate ${interfaceType}: ${(error as Error).message}`,
        LogLevel.ERROR
      );
      return undefined;
    }
  }

  /**
   * Normalizes interface type name to match InterfaceSchemas Map keys.
   * Handles case-insensitive lookup by mapping known types.
   * 
   * Examples:
   * - "rnodeinterface" -> "RNodeInterface"
   * - "tcpclientinterface" -> "TCPClientInterface" 
   * - "RNodeInterface" -> "RNodeInterface" (unchanged)
   * 
   * @param type - The interface type string from config file
   * @returns Normalized type name that matches InterfaceSchemas key
   * @private
   */
  private __normalizeInterfaceType(type: string): string {
    // Map of lowercase type names to correct PascalCase names
    const typeMap: { [key: string]: string } = {
      'autointerface': 'AutoInterface',
      'ax25kissinterface': 'AX25KISSInterface',
      'kissinterface': 'KISSInterface',
      'localclientinterface': 'LocalClientInterface',
      'localserverinterface': 'LocalServerInterface',
      'tcpclientinterface': 'TCPClientInterface',
      'tcpserverinterface': 'TCPServerInterface',
      'backboneinterface': 'BackboneInterface',
      'backboneclientinterface': 'BackboneClientInterface',
      'serialinterface': 'SerialInterface',
      'rnodeinterface': 'RNodeInterface',
      'rnodemultiinterface': 'RNodeMultiInterface',
      'pipeinterface': 'PipeInterface',
      'udpinterface': 'UDPInterface',
      'i2pinterface': 'I2PInterface',
    };
    
    const lower = type.toLowerCase();
    return typeMap[lower] || type; // Return mapped value or original if not found
  }

  private async __startLocalInterface(): Promise<void> {
    if (this.shareInstance) {
      try {
        if (this.useAFUnix) {
          // Unix socket (abstract socket path)
          rnsLog(
            `Starting shared instance on Unix socket: ${this.localSocketPath}`,
            LogLevel.VERBOSE
          );
          this.sharedInstanceInterface = new LocalServerInterface(
            undefined,  // bindPort
            this.localSocketPath  // socketPath
          );
        } else {
          // TCP socket
          rnsLog(
            `Starting shared instance on TCP port: ${this.localInterfacePort}`,
            LogLevel.VERBOSE
          );
          this.sharedInstanceInterface = new LocalServerInterface(
            this.localInterfacePort,  // bindPort
            undefined  // socketPath
          );
        }
        
        this.isSharedInstance = true;
        rnsLog(
          `Local shared instance interface started successfully`,
          LogLevel.VERBOSE
        );
        await this.__startJobs();
      } catch (e) {
        rnsLog(
          `Could not start shared instance interface (${(e as Error).message}), attempting to connect to existing instance...`,
          LogLevel.WARNING
        );
        
        try {
          if (this.useAFUnix) {
            // Connect to existing Unix socket
            this.sharedInstanceInterface = new LocalClientInterface(
              "Shared Instance",
              undefined,  // targetPort
              undefined,  // connectedSocket
              this.localSocketPath  // socketPath
            );
          } else {
            // Connect to existing TCP socket
            this.sharedInstanceInterface = new LocalClientInterface(
              "Shared Instance",
              this.localInterfacePort,  // targetPort
              undefined,  // connectedSocket
              undefined  // socketPath
            );
          }
          
          this.isConnectedToSharedInstance = true;
          rnsLog(
            `Connected to existing shared instance`,
            LogLevel.VERBOSE
          );
        } catch (connectError) {
          if (this.requireShared) {
            rnsLog(
              `Could not connect to shared instance, and shared instance is required. Exiting.`,
              LogLevel.CRITICAL
            );
            Reticulum.exit(1);
          } else {
            rnsLog(
              `Could not connect to shared instance (${(connectError as Error).message}), running as standalone instance`,
              LogLevel.WARNING
            );
            this.isStandaloneInstance = true;
            await this.__startJobs();
          }
        }
      }
    } else {
      this.isStandaloneInstance = true;
      rnsLog(`Running as standalone instance`, LogLevel.VERBOSE);
      await this.__startJobs();
    }
  }

  private async __bringUpInterfaces(): Promise<void> {
    if (this.isSharedInstance || this.isStandaloneInstance) {
      rnsLog("Bringing up system interfaces...", LogLevel.VERBOSE);
      const interfacesSection = Reticulum.config?.getSection("interfaces");
      if (interfacesSection) {
        for (const [name, interfaceConfigValue] of interfacesSection) {
          try {
            // 1. Get the interface subsection (must be a ConfigObj)
            if (!(interfaceConfigValue instanceof ConfigObj)) {
              throw new Error(`Interface '${name}' is not a valid configuration subsection`);
            }
            const interfaceConfig = interfaceConfigValue;

            // 2. Read the type field
            const interfaceType = interfaceConfig.get("type");
            if (!interfaceType || typeof interfaceType !== "string") {
              throw new Error(`Interface '${name}' missing required 'type' field`);
            }

            // Normalize type to handle case-insensitive lookups
            const normalizedType = this.__normalizeInterfaceType(interfaceType);

            // 3. Check if interface is enabled
            const enabled = interfaceConfig.get("enabled") ?? false;
            if (enabled === false) {
              rnsLog(`Interface ${name} is disabled, skipping`, LogLevel.DEBUG);
              continue;
            }

            // 4. Load the appropriate schema for the type from InterfaceSchemas
            const interfaceSpecificSchema = InterfaceSchemas.get(normalizedType);
            if (!interfaceSpecificSchema) {
              throw new Error(`Unknown interface type '${interfaceType}' (normalized: '${normalizedType}') for interface '${name}'`);
            }

            // 5. Merge CommonInterfaceSchema with interface-specific schema
            const mergedSchema = { ...CommonInterfaceSchema, ...interfaceSpecificSchema };

            // 6. Validate using the merged schema
            const validatedConfig = validateConfig(
              interfaceConfig,
              mergedSchema,
              name,
            );

            // 7. Add interface name to config
            validatedConfig.name = name;

            // 8. Instantiate the interface based on type (use normalized type)
            const interfaceInstance = this.__createInterface(normalizedType, validatedConfig);
            
            if (interfaceInstance) {
              // 9. Initialize the interface asynchronously
              try {
                await interfaceInstance.initialize();
                
                // 10. Add interface to transport after successful initialization
                this._addInterface(
                  interfaceInstance,
                  validatedConfig.mode,
                  validatedConfig.configured_bitrate,
                  validatedConfig.ifac_size,
                  validatedConfig.ifac_netname,
                  validatedConfig.ifac_netkey,
                  validatedConfig.announce_cap,
                  validatedConfig.announce_rate_target,
                  validatedConfig.announce_rate_grace,
                  validatedConfig.announce_rate_penalty
                );
                rnsLog(`Started interface: ${name} (${normalizedType})`, LogLevel.VERBOSE);
              } catch (initError) {
                rnsLog(
                  `Failed to initialize interface ${name} (${normalizedType}): ${(initError as Error).message}`,
                  LogLevel.ERROR
                );
                if (Reticulum.panicOnInterfaceError) {
                  throw initError;
                }
              }
            } else {
              rnsLog(`Failed to create interface: ${name} (${normalizedType})`, LogLevel.ERROR);
            }
          } catch (error) {
            rnsLog(
              `Configuration validation error for interface [${name}]: ${(error as Error).message}`,
              LogLevel.ERROR
            );
            if (Reticulum.panicOnInterfaceError) {
              throw error;
            }
          }
        }
      }
    }
  }

  private async __startJobs(): Promise<void> {
    if (this.jobsThread === undefined) {
      this.jobsThread = setInterval(
        () => this.__jobs(),
        Reticulum.JOB_INTERVAL * 1000
      );
    }
    await this.__bringUpInterfaces();
  }

  private __jobs(): void {
    const now = Date.now() / 1000;

    if (now > this.lastCacheClean + Reticulum.CLEAN_INTERVAL) {
      this.__cleanCaches();
      this.lastCacheClean = now;
    }

    if (now > this.lastDataPersist + Reticulum.PERSIST_INTERVAL) {
      this.__persistData();
    }
  }

  private __persistData(): void {
    this.lastDataPersist = Date.now() / 1000;
  }

  private __cleanCaches(): void {
    // Clean resource and packet caches
  }

  // Public Management Methods

  _addInterface(
    iface: Interface,
    mode?: number,
    configured_bitrate?: number,
    ifac_size?: number,
    ifac_netname?: string,
    ifac_netkey?: string,
    announce_cap?: number,
    announce_rate_target?: number,
    announce_rate_grace?: number,
    announce_rate_penalty?: number
  ): void {
    if (!this.isConnectedToSharedInstance) {
      if (iface !== undefined && iface instanceof Interface) {
        if (mode === undefined) {
          mode = IFMode.FULL;
        }
        iface.mode = mode; // FIXME

        if (configured_bitrate) {
          iface.bitrate = configured_bitrate;
        }
        iface.optimiseMtu(); // FIXME

        if (ifac_size !== undefined) {
          iface.ifacSize = ifac_size;
        } else {
          iface.ifacSize = 8;
        }

        iface.announceCap =
          announce_cap !== undefined ? announce_cap : Reticulum.ANNOUNCE_CAP / 100.0;
        iface.announceRateTarget = announce_rate_target;
        iface.announceRateGrace = announce_rate_grace;
        iface.announceRatePenalty = announce_rate_penalty;

        iface.ifacNetname = ifac_netname;
        iface.ifacNetkey = ifac_netkey;

        if (
          iface.ifacNetname !== undefined ||
          iface.ifacNetkey !== undefined
        ) {
          let ifac_origin = Buffer.alloc(0);

          if (iface.ifacNetname !== undefined) {
            ifac_origin = Buffer.concat([
              ifac_origin,
              Cryptography.fullHash(Buffer.from(iface.ifacNetname, "utf-8")),
            ]);
          }

          if (iface.ifacNetkey !== undefined) {
            ifac_origin = Buffer.concat([
              ifac_origin,
              Cryptography.fullHash(Buffer.from(iface.ifacNetkey, "utf-8")),
            ]);
          }

          const ifac_origin_hash = Cryptography.fullHash(ifac_origin);
          iface.ifacKey = Cryptography.hkdf(
            64,
            ifac_origin_hash,
            this.ifacSalt,
            undefined
          );

          iface.ifacIdentity = Identity.fromBytes(iface.ifacKey);
          if (iface.ifacIdentity) {
            iface.ifacSignature = iface.ifacIdentity.sign(
              Cryptography.fullHash(iface.ifacKey)
            );
          }
        }
        Transport.getInstance().interfaces.push(iface);
      }
    }
  }

  _shouldPersistData(): void {
    if (
      Date.now() / 1000 >
      this.lastDataPersist + Reticulum.GRACIOUS_PERSIST_INTERVAL
    ) {
      this.__persistData();
    }
  }

  rpcLoop(): void {
    // RPC loop implementation would go here
    // This requires multiprocessing.connection.Listener equivalent in Node.js
    rnsLog(
      "RPC loop not yet fully implemented in TypeScript",
      LogLevel.WARNING
    );
  }

  getRpcClient(): any {
    // Return RPC client connection
    // This requires multiprocessing.connection.Client equivalent in Node.js
    rnsLog(
      "RPC client not yet fully implemented in TypeScript",
      LogLevel.WARNING
    );
    return undefined;
  }

  getInterfaceStats(): TransportStats | undefined {
    if (this.isConnectedToSharedInstance) {
      const rpcConnection = this.getRpcClient();
      if (rpcConnection) {
        rpcConnection.send({ get: "interface_stats" });
        return rpcConnection.recv();
      }
      return undefined;
    } else {
      const interfaces: InterfaceStats[] = [];
      const transport = Transport.getInstance();
      for (const iface of transport.interfaces) {
        const ifstats: InterfaceStats = {

        name: String(iface),
        hash: iface.getHash(),
        type: iface.constructor.name,
        rxb: iface.rxb,
        txb: iface.txb,
        status: iface.online,
        mode: iface.mode,
        clients: iface.clientCount() > 0 ? iface.clientCount() : undefined,
        parent_interface_name: iface.parentInterface !== undefined ? String(iface.parentInterface) : undefined,
        parent_interface_hash: iface.parentInterface !== undefined ? iface.parentInterface.getHash() : undefined,
        bitrate: iface.bitrate,
        peers: iface.peers !== undefined ? iface.peers.size : undefined,
        ifac_signature: iface.ifacSignature,
        ifac_size: iface.ifacSize,
        ifac_netname: iface.ifacNetname,
        };

        interfaces.push(ifstats);
      }

      const stats: TransportStats = {
        interfaces: interfaces,
        rxb: transport.trafficRxb,
        txb: transport.trafficTxb,
        rxs: transport.speedRx,
        txs: transport.speedTx,
      };

      if (Reticulum.transportEnabled()) {
        stats.transport_id = transport.identity.hash;
        stats.transport_uptime =
          transport.startTime == undefined ? 0 : Date.now() / 1000 - transport.startTime;
        if (Reticulum.probeDestinationEnabled()) {
          stats.probe_responder = transport.probeDestination?.hash || undefined;
        } else {
          stats.probe_responder = undefined;
        }
      }

      return stats;
    }
  }

  getPathTable(maxHops?: number): PathTableEntry[] {
    if (this.isConnectedToSharedInstance) {
      const rpcConnection = this.getRpcClient();
      if (rpcConnection) {
        rpcConnection.send({ get: "path_table", max_hops: maxHops });
        return rpcConnection.recv();
      }
      return [];
    } else {
      const pathTable: PathTableEntry[] = [];
      const transport = Transport.getInstance();
      for (const [dstHash, pathEntry] of transport.pathTable) {
        const pathHops = pathEntry[PathTableIndex.HOPS];
        if (maxHops === undefined || pathHops <= maxHops) {
          const entry = {
            hash: dstHash,
            timestamp: pathEntry[PathTableIndex.TIMESTAMP],
            via: pathEntry[PathTableIndex.NEXT_HOP],
            hops: pathHops,
            expires: pathEntry[PathTableIndex.EXPIRES],
            interface: String(pathEntry[PathTableIndex.RVCD_IF]),
          };
          pathTable.push(entry);
        }
      }
      return pathTable;
    }
  }

  getRateTable(): RateTableEntry[] {
    if (this.isConnectedToSharedInstance) {
      const rpcConnection = this.getRpcClient();
      if (rpcConnection) {
        rpcConnection.send({ get: "rate_table" });
        return rpcConnection.recv();
      }
      return [];
    } else {
      const rateTable: RateTableEntry[] = [];
      const transport = Transport.getInstance();
      for (const [dstHash, record] of transport.announceRateTable.entries()) {
        const entry = {
          hash: dstHash,
          last: record.last,
          rate_violations: record.rate_violations,
          blocked_until: record.blocked_until,
          timestamps: record.timestamps,
        };
        rateTable.push(entry);
      }
      return rateTable;
    }
  }

  dropPath(destination: Buffer): boolean {
    if (this.isConnectedToSharedInstance) {
      const rpcConnection = this.getRpcClient();
      if (rpcConnection) {
        rpcConnection.send({ drop: "path", destination_hash: destination });
        return rpcConnection.recv();
      }
      return false;
    } else {
      return Transport.getInstance().expirePath(destination);
    }
  }

  dropAllVia(transportHash: Buffer): number {
    if (this.isConnectedToSharedInstance) {
      const rpcConnection = this.getRpcClient();
      if (rpcConnection) {
        rpcConnection.send({
          drop: "all_via",
          destination_hash: transportHash,
        });
        return rpcConnection.recv();
      }
      return 0;
    } else {
      let droppedCount = 0;
      const transport = Transport.getInstance();
      for (const [destinationHash, pathEntry] of transport.pathTable) {
        if (pathEntry[PathTableIndex.NEXT_HOP].equals(transportHash)) {
          transport.expirePath(Buffer.from(destinationHash));
          droppedCount++;
        }
      }
      return droppedCount;
    }
  }

  dropAnnounceQueues(): number {
    if (this.isConnectedToSharedInstance) {
      const rpcConnection = this.getRpcClient();
      if (rpcConnection) {
        rpcConnection.send({ drop: "announce_queues" });
        return rpcConnection.recv();
      }
      return 0;
    } else {
      return Transport.getInstance().dropAnnounceQueues();
    }
  }

  getNextHopIfName(destination: Buffer): string {
    if (this.isConnectedToSharedInstance) {
      const rpcConnection = this.getRpcClient();
      if (rpcConnection) {
        rpcConnection.send({
          get: "next_hop_if_name",
          destination_hash: destination,
        });
        return rpcConnection.recv();
      }
      return "";
    } else {
      return String(Transport.getInstance().nextHopInterface(destination));
    }
  }

  getFirstHopTimeout(destination: Buffer): number {
    if (this.isConnectedToSharedInstance) {
      try {
        const rpcConnection = this.getRpcClient();
        if (rpcConnection) {
          rpcConnection.send({
            get: "first_hop_timeout",
            destination_hash: destination,
          });
          let response = rpcConnection.recv();

          if (
            this.isConnectedToSharedInstance &&
            (Reticulum as any)._force_shared_instance_bitrate
          ) {
            const simulatedLatency =
              (1 / (Reticulum as any)._force_shared_instance_bitrate) *
              8 *
              Reticulum.MTU;
            rnsLog(
              `Adding simulated latency of ${simulatedLatency}s to first hop timeout`,
              LogLevel.DEBUG
            );
            response += simulatedLatency;
          }

          return response;
        }
      } catch (e) {
        rnsLog(
          `An error occurred while getting first hop timeout from shared instance: ${(e as Error).message}`,
          LogLevel.ERROR
        );
      }
      return Reticulum.DEFAULT_PER_HOP_TIMEOUT;
    } else {
      return Transport.getInstance().firstHopTimeout(destination);
    }
  }

  getNextHop(destination: Buffer): Buffer | undefined {
    if (this.isConnectedToSharedInstance) {
      const rpcConnection = this.getRpcClient();
      if (rpcConnection) {
        rpcConnection.send({ get: "next_hop", destination_hash: destination });
        return rpcConnection.recv();
      }
      return undefined;
    } else {
      return Transport.getInstance().nextHop(destination);
    }
  }

  getLinkCount(): number {
    if (this.isConnectedToSharedInstance) {
      const rpcConnection = this.getRpcClient();
      if (rpcConnection) {
        rpcConnection.send({ get: "link_count" });
        return rpcConnection.recv();
      }
      return 0;
    } else {
      return Object.keys(Transport.getInstance().linkTable).length;
    }
  }

  getPacketRssi(packetHash: Buffer): number | undefined {
    if (this.isConnectedToSharedInstance) {
      const rpcConnection = this.getRpcClient();
      if (rpcConnection) {
        rpcConnection.send({ get: "packet_rssi", packet_hash: packetHash });
        return rpcConnection.recv();
      }
      return undefined;
    } else {
      for (const entry of Transport.getInstance().localClientRssiCache) {
        if (entry[0].equals(packetHash)) {
          return entry[1];
        }
      }
      return undefined;
    }
  }

  getPacketSnr(packetHash: Buffer): number | undefined {
    if (this.isConnectedToSharedInstance) {
      const rpcConnection = this.getRpcClient();
      if (rpcConnection) {
        rpcConnection.send({ get: "packet_snr", packet_hash: packetHash });
        return rpcConnection.recv();
      }
      return undefined;
    } else {
      for (const entry of Transport.getInstance().localClientSnrCache) {
        if (entry[0].equals(packetHash)) {
          return entry[1];
        }
      }
      return undefined;
    }
  }

  getPacketQ(packetHash: Buffer): number | undefined {
    if (this.isConnectedToSharedInstance) {
      const rpcConnection = this.getRpcClient();
      if (rpcConnection) {
        rpcConnection.send({ get: "packet_q", packet_hash: packetHash });
        return rpcConnection.recv();
      }
      return undefined;
    } else {
      for (const entry of Transport.getInstance().localClientQCache) {
        if (entry[0].equals(packetHash)) {
          return entry[1];
        }
      }
      return undefined;
    }
  }

  haltInterface(iface: Interface): void {
    // Placeholder - not implemented in Python either
  }

  resumeInterface(iface: Interface): void {
    // Placeholder - not implemented in Python either
  }

  reloadInterface(iface: Interface): void {
    // Placeholder - not implemented in Python either
  }
}
