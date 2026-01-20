import * as os from "os";
import * as path from "path";
import * as fs from "fs";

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

import { Transport } from "./Transport";
import { Identity } from "./Identity";
import * as Cryptography from "./Cryptography";
import { Interface, IFMode } from "./interfaces/Interface";
import * as RNS from "./RNS";
import { ConfigObj } from "./vendor/config_object";
import { LogLevel, rnsLog } from "./RNS";
import { ValidateSection, LoggingSchema, ReticulumSchema, InterfaceSchemas, CommonInterfaceSchema, validateConfig } from "./ConfigSchema";

export let loglevel = LogLevel.NOTICE;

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
  static readonly IFAC_MIN_SIZE = 1;
  static readonly IFAC_SALT = Buffer.from(
    "adf54d882c9a9b80771eb4995d702d4a3e733391b2a0f53f416d9f907e55cff8",
    "hex"
  );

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
  private ifacSalt = Reticulum.IFAC_SALT;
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
  private transportInstance!: Transport;
  // static panicOnInterfaceError: any;

  // Static Methods

  static exitHandler(): void {
    if (!Reticulum.__exitHandlerRan) {
      Reticulum.__exitHandlerRan = true;
      // Cleanup operations would go here
      if (!Reticulum.__interfaceDetachRan) {
        Reticulum.__interfaceDetachRan = true;
        // Detach interfaces here
        const instance = Reticulum.getInstance();
        if (instance) {
          instance.transportInstance.detachInterfaces();
        }
      }
      const instance = Reticulum.getInstance();
      if (instance) {
        instance.transportInstance.exitHandler();
      }
      Identity.exit_handler();
    }
  }

  static signalHandler(signal: string): void {
    const instance = Reticulum.getInstance();
    if (instance) {
      instance.transportInstance.detachInterfaces();
    }
    Reticulum.__interfaceDetachRan = true;
    RNS.exit(0);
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
    this.transportInstance = Transport.getInstance();
    Transport.start(this);

    // Register exit handler with RNS module to avoid circular dependency
    RNS.setExitHandler(() => Reticulum.exitHandler());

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
    this.__startLocalInterface();

    process.on("SIGINT", () => Reticulum.signalHandler("SIGINT"));
    process.on("SIGTERM", () => Reticulum.signalHandler("SIGTERM"));
    process.on("exit", () => Reticulum.exitHandler());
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
          RNS.loglevel = loglevel;
        }
      } catch (error) {
        rnsLog(`Configuration validation error in [logging]: ${(error as Error).message}`, LogLevel.ERROR);
      }
    }

    const reticulumSection = Reticulum.config?.getSection("reticulum");
    if (reticulumSection) {
      try {
        const validatedReticulum = ValidateSection(reticulumSection, ReticulumSchema);

        if (validatedReticulum.shareInstance !== undefined) {
          this.shareInstance = validatedReticulum.shareInstance;
        }

        if (validatedReticulum.instanceName !== undefined) {
          this.localSocketPath = validatedReticulum.instanceName;
        }

        if (validatedReticulum.sharedInstanceType !== undefined && this.sharedInstanceType === undefined) {
          const typeValue = validatedReticulum.sharedInstanceType.toLowerCase();
          if (typeValue === "tcp" || typeValue === "unix") {
            this.sharedInstanceType = typeValue;
          }
          else {
            throw new Error(`Invalid shared instance type: ${validatedReticulum.sharedInstanceType}`);
          }
        }

        if (validatedReticulum.sharedInstancePort !== undefined) {
          this.localInterfacePort = validatedReticulum.sharedInstancePort;
          // TODO: validate port range
        }

        if (validatedReticulum.instanceControlPort !== undefined) {
          this.localControlPort = validatedReticulum.instanceControlPort;
          // TODO: validate port range
        }

        if (validatedReticulum.rpcKey !== undefined) {
          try {
            this.rpcKey = Buffer.from(validatedReticulum.rpcKey, "hex");
          } catch (e) {
            rnsLog(
              "Invalid shared instance RPC key specified, falling back to default key",
              LogLevel.ERROR
            );
            this.rpcKey = undefined;
          }
        }

        if (validatedReticulum.enableTransport !== undefined) {
          Reticulum.__transportEnabled = validatedReticulum.enableTransport;
        }

        if (validatedReticulum.linkMtuDiscovery !== undefined) {
          Reticulum.__linkMtuDiscovery = validatedReticulum.linkMtuDiscovery;
        }

        if (validatedReticulum.enableRemoteManagement !== undefined) {
          Reticulum.__remoteManagementEnabled = validatedReticulum.enableRemoteManagement;
        }

        if (validatedReticulum.remoteManagementAllowed !== undefined) {
          const destLen = (Cryptography.TRUNCATED_HASH_BYTES) * 2;

          for (const hexhash of validatedReticulum.remoteManagementAllowed) {
            if (hexhash.length !== destLen) {
              throw new Error(
                `Identity hash length for remote management ACL ${hexhash} is invalid`
              );
            }
            try {
              const allowedHash = Buffer.from(hexhash, "hex");
              if (
                !this.transportInstance.remoteManagementAllowed.some((h) =>
                  h.equals(allowedHash)
                )
              ) {
                this.transportInstance.remoteManagementAllowed.push(allowedHash);
              }
            } catch (e) {
              throw new Error(
                `Invalid identity hash for remote management ACL: ${hexhash}`
              );
            }
          }
        }

        if (validatedReticulum.respondToProbes !== undefined) {
          Reticulum.__allowProbes = validatedReticulum.respondToProbes;
        }

        if (validatedReticulum.panicOnInterfaceError !== undefined) {
          Reticulum.panicOnInterfaceError = validatedReticulum.panicOnInterfaceError;
        }

        if (validatedReticulum.useImplicitProof !== undefined) {
          Reticulum.__useImplicitProof = validatedReticulum.useImplicitProof;
        }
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

    this.__startLocalInterface(); // TODO: check how configuration affects this

    // Bring up system interfaces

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

            // 3. Load the appropriate schema for the type from InterfaceSchemas
            const interfaceSpecificSchema = InterfaceSchemas.get(interfaceType);
            if (!interfaceSpecificSchema) {
              throw new Error(`Unknown interface type '${interfaceType}' for interface '${name}'`);
            }

            // 4. Merge CommonInterfaceSchema with interface-specific schema
            const mergedSchema = { ...CommonInterfaceSchema, ...interfaceSpecificSchema };

            // 5. Validate using the merged schema
            const validatedConfig = validateConfig(
              interfaceConfig,
              mergedSchema,
              name,
            );

            // TODO: Instantiate the actual interface based on type
            // This will require dynamic interface creation based on validatedConfig.type
            rnsLog(
              `Validated interface: ${name} (type: ${interfaceType})`,
              LogLevel.DEBUG,
            );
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

  private __startLocalInterface(): void {
    if (this.shareInstance) {
      try {
        // Start local server interface
        this.isSharedInstance = true;
        this.__startJobs();
      } catch (e) {
        // Try to connect to existing instance
        this.isConnectedToSharedInstance = true;
      }
    } else {
      this.isStandaloneInstance = true;
      this.__startJobs();
    }
  }

  private __startJobs(): void {
    if (this.jobsThread === undefined) {
      this.jobsThread = setInterval(
        () => this.__jobs(),
        Reticulum.JOB_INTERVAL * 1000
      );
    }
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
    iface: any,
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
          iface.ifacSignature = iface.ifacIdentity.sign(
            Cryptography.fullHash(iface.ifacKey)
          );
        }

        this.transportInstance.interfaces.push(iface);
        iface.finalInit();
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

  getInterfaceStats(): any {
    if (this.isConnectedToSharedInstance) {
      const rpcConnection = this.getRpcClient();
      if (rpcConnection) {
        rpcConnection.send({ get: "interface_stats" });
        return rpcConnection.recv();
      }
      return undefined;
    } else {
      const interfaces: any[] = [];
      for (const iface of this.transportInstance.interfaces) {
        const ifstats: any = {};

        const clientCount = iface.clientCount();
        ifstats.clients = clientCount > 0 ? clientCount : undefined;

        if (iface.parentInterface !== undefined) {
          ifstats.parent_interface_name = String(iface.parentInterface);
          ifstats.parent_interface_hash = iface.parentInterface.getHash();
        }

        if (iface.bitrate !== undefined) {
          ifstats.bitrate = iface.bitrate !== undefined ? iface.bitrate : undefined;
        } else {
          ifstats.bitrate = undefined;
        }

        if (iface.peers !== undefined) {
          ifstats.peers = iface.peers !== undefined ? iface.peers.size : undefined;
        } else {
          ifstats.peers = undefined;
        }

        if (iface.ifacSignature !== undefined) {
          ifstats.ifac_signature = iface.ifacSignature;
          ifstats.ifac_size = iface.ifacSize;
          ifstats.ifac_netname = iface.ifacNetname;
        } else {
          ifstats.ifac_signature = undefined;
          ifstats.ifac_size = undefined;
          ifstats.ifac_netname = undefined;
        }

        ifstats.name = String(iface);
        ifstats.hash = iface.getHash();
        ifstats.type = iface.constructor.name;
        ifstats.rxb = iface.rxb;
        ifstats.txb = iface.txb;
        ifstats.status = iface.online;
        ifstats.mode = iface.mode;

        interfaces.push(ifstats);
      }

      const stats: any = {
        interfaces: interfaces,
        rxb: this.transportInstance.trafficRxb,
        txb: this.transportInstance.trafficTxb,
        rxs: this.transportInstance.speedRx,
        txs: this.transportInstance.speedTx,
      };

      if (Reticulum.transportEnabled()) {
        stats.transport_id = this.transportInstance.identity.hash;
        stats.transport_uptime =
          this.transportInstance.startTime == undefined ? 0 : Date.now() / 1000 - this.transportInstance.startTime;
        if (Reticulum.probeDestinationEnabled()) {
          stats.probe_responder = this.transportInstance.probeDestination?.hash || undefined;
        } else {
          stats.probe_responder = undefined;
        }
      }

      return stats;
    }
  }

  getPathTable(maxHops?: number): any[] {
    if (this.isConnectedToSharedInstance) {
      const rpcConnection = this.getRpcClient();
      if (rpcConnection) {
        rpcConnection.send({ get: "path_table", max_hops: maxHops });
        return rpcConnection.recv();
      }
      return [];
    } else {
      const pathTable: any[] = [];
      for (const dstHash in this.transportInstance.pathTable) {
        const pathHops = this.transportInstance.pathTable[dstHash][2];
        if (maxHops == undefined || pathHops <= maxHops) {
          const entry = {
            hash: dstHash,
            timestamp: this.transportInstance.pathTable[dstHash][0],
            via: this.transportInstance.pathTable[dstHash][1],
            hops: pathHops,
            expires: this.transportInstance.pathTable[dstHash][3],
            interface: String(this.transportInstance.pathTable[dstHash][5]),
          };
          pathTable.push(entry);
        }
      }
      return pathTable;
    }
  }

  getRateTable(): any[] {
    if (this.isConnectedToSharedInstance) {
      const rpcConnection = this.getRpcClient();
      if (rpcConnection) {
        rpcConnection.send({ get: "rate_table" });
        return rpcConnection.recv();
      }
      return [];
    } else {
      const rateTable: any[] = [];
      for (const dstHash in this.transportInstance.announceRateTable) {
        const entry = {
          hash: dstHash,
          last: this.transportInstance.announceRateTable[dstHash].last,
          rate_violations: this.transportInstance.announceRateTable[dstHash].rate_violations,
          blocked_until: this.transportInstance.announceRateTable[dstHash].blocked_until,
          timestamps: this.transportInstance.announceRateTable[dstHash].timestamps,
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
      return this.transportInstance.expirePath(destination);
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
      for (const destinationHash in this.transportInstance.pathTable) {
        if (this.transportInstance.pathTable[destinationHash][1].equals(transportHash)) {
          this.transportInstance.expirePath(Buffer.from(destinationHash, "hex"));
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
      return this.transportInstance.dropAnnounceQueues();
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
      return String(this.transportInstance.nextHopInterface(destination));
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
      return this.transportInstance.firstHopTimeout(destination);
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
      return this.transportInstance.nextHop(destination);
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
      return Object.keys(this.transportInstance.linkTable).length;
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
      for (const entry of this.transportInstance.localClientRssiCache) {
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
      for (const entry of this.transportInstance.localClientSnrCache) {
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
      for (const entry of this.transportInstance.localClientQCache) {
        if (entry[0].equals(packetHash)) {
          return entry[1];
        }
      }
      return undefined;
    }
  }

  haltInterface(iface: any): void {
    // Placeholder - not implemented in Python either
  }

  resumeInterface(iface: any): void {
    // Placeholder - not implemented in Python either
  }

  reloadInterface(iface: any): void {
    // Placeholder - not implemented in Python either
  }
}
