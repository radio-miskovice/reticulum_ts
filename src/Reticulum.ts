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
import { booleanFrom, ConfigObj } from "./vendor/config_object";
import { LogLevel, rnsLog } from "./RNS";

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

  static readonly TRUNCATED_HASHLENGTH = 128;

  static readonly HEADER_MINSIZE =
    2 + 1 + (Reticulum.TRUNCATED_HASHLENGTH / 8) * 1;
  static readonly HEADER_MAXSIZE =
    2 + 1 + (Reticulum.TRUNCATED_HASHLENGTH / 8) * 2;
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
  private static __interface_detach_ran = false;
  private static __exit_handler_ran = false;
  private static __transport_enabled = false;
  private static __link_mtu_discovery = Reticulum.LINK_MTU_DISCOVERY;
  private static __remote_management_enabled = false;
  private static __use_implicit_proof = true;
  private static __allow_probes = false;

  static panic_on_interface_error = false;

  private local_interface_port = 37428;
  private local_control_port = 37429;
  private local_socket_path?: string;
  private share_instance = true;
  private shared_instance_type?: string;
  private rpc_listener: any = undefined;
  private rpc_key?: Buffer;
  private rpc_type = "AF_INET";
  private use_af_unix = false;
  private ifac_salt = Reticulum.IFAC_SALT;
  private requested_loglevel?: number;
  private requested_verbosity?: number;
  private is_shared_instance = false;
  private shared_instance_interface: any = undefined;
  private require_shared = false;
  private is_connected_to_shared_instance = false;
  private is_standalone_instance = false;
  private jobs_thread?: NodeJS.Timeout;
  private last_data_persist = Date.now() / 1000;
  private last_cache_clean = 0;
  private rpc_addr?: any;
  private transportInstance!: Transport;
  static panicOnInterfaceError: any;

  // Static Methods

  static exitHandler(): void {
    if (!Reticulum.__exit_handler_ran) {
      Reticulum.__exit_handler_ran = true;
      // Cleanup operations would go here
      if (!Reticulum.__interface_detach_ran) {
        Reticulum.__interface_detach_ran = true;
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
    Reticulum.__interface_detach_ran = true;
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
    return Reticulum.__use_implicit_proof;
  }

  static transportEnabled(): boolean {
    return Reticulum.__transport_enabled;
  }

  static linkMtuDiscovery(): boolean {
    return Reticulum.__link_mtu_discovery;
  }

  static remoteManagementEnabled(): boolean {
    return Reticulum.__remote_management_enabled;
  }

  static probeDestinationEnabled(): boolean {
    return Reticulum.__allow_probes;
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

    this.require_shared = options.require_shared_instance ?? false;
    this.shared_instance_type = options.shared_instance_type;
    this.requested_loglevel = options.loglevel;
    this.requested_verbosity = options.verbosity;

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
      for (const [option, value] of loggingSection) {
        if (option === "loglevel" && this.requested_loglevel === undefined) {
          loglevel = parseInt(value as string);
          if (this.requested_verbosity !== undefined) {
            loglevel += this.requested_verbosity;
          }
          if (loglevel < 0) {
            loglevel = 0;
          }
          if (loglevel > 7) {
            loglevel = 7;
          }
        }
      }
    }

    const reticulumSection = Reticulum.config?.getSection("reticulum");
    if (reticulumSection) {
      for (const [option, value] of reticulumSection) {

        if (option === "share_instance") {
          this.share_instance = booleanFrom(value as string);
        }

        if (option === "instance_name") {
          this.local_socket_path = value as string;
        }

        if (option === "shared_instance_type") {
          if (this.shared_instance_type === undefined) {
            const typeValue = (value as string).toLowerCase();
            if (typeValue === "tcp" || typeValue === "unix") {
              this.shared_instance_type = typeValue;
            }
          }
        }

        if (option === "shared_instance_port") {
          this.local_interface_port = parseInt(value as string);
        }

        if (option === "instance_control_port") {
          this.local_control_port = parseInt(value as string);
        }

        if (option === "rpc_key") {
          try {
            this.rpc_key = Buffer.from(value as string, "hex");
          } catch (e) {
            console.error(
              "Invalid shared instance RPC key specified, falling back to default key"
            );
            this.rpc_key = undefined;
          }
        }

        if (option === "enable_transport") {
          if (booleanFrom(value as string)) {
            Reticulum.__transport_enabled = true;
          }
        }

        if (option === "link_mtu_discovery") {
          if (booleanFrom(value as string)) {
            Reticulum.__link_mtu_discovery = true;
          }
        }

        if (option === "enable_remote_management") {
          if (booleanFrom(value as string)) {
            Reticulum.__remote_management_enabled = true;
          }
        }

        if (option === "remote_management_allowed") {
          const allowedList = Array.isArray(value) ? value : [value];
          const destLen = (Reticulum.TRUNCATED_HASHLENGTH / 8) * 2;

          for (const hexhash of allowedList) {
            if ((hexhash as string).length !== destLen) {
              throw new Error(
                `Identity hash length for remote management ACL ${hexhash} is invalid`
              );
            }
            try {
              const allowedHash = Buffer.from(hexhash as string, "hex");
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

        if (option === "respond_to_probes") {
          if (booleanFrom(value as string)) {
            Reticulum.__allow_probes = true;
          }
        }

        if (option === "panic_on_interface_error") {
          if (booleanFrom(value as string)) {
            Reticulum.panic_on_interface_error = true;
          }
        }

        if (option === "use_implicit_proof") {
          Reticulum.__use_implicit_proof = booleanFrom(value as string);
        }
      }
    }

    if (this.shared_instance_type === "tcp") {
      this.use_af_unix = false;
    } else {
      this.use_af_unix = true;
    }

    if (this.local_socket_path === undefined && this.use_af_unix) {
      this.local_socket_path = "default";
    }

    this.__startLocalInterface();

    if (this.is_shared_instance || this.is_standalone_instance) {
      rnsLog("Bringing up system interfaces...", LogLevel.VERBOSE);
      let interface_names: string[] = [];
      const interfaces = Reticulum.config?.getSection("interfaces");
      if (interfaces) {
        for (const [name, config] of interfaces) {
          if (!interface_names.includes(name)) {
            const c = config;
            const interfaceMode = Interface;
          }
          interface_names.push(name);
        }
      }
    }
  }

  private __startLocalInterface(): void {
    if (this.share_instance) {
      try {
        // Start local server interface
        this.is_shared_instance = true;
        this.__startJobs();
      } catch (e) {
        // Try to connect to existing instance
        this.is_connected_to_shared_instance = true;
      }
    } else {
      this.is_standalone_instance = true;
      this.__startJobs();
    }
  }

  private __startJobs(): void {
    if (this.jobs_thread === undefined) {
      this.jobs_thread = setInterval(
        () => this.__jobs(),
        Reticulum.JOB_INTERVAL * 1000
      );
    }
  }

  private __jobs(): void {
    const now = Date.now() / 1000;

    if (now > this.last_cache_clean + Reticulum.CLEAN_INTERVAL) {
      this.__cleanCaches();
      this.last_cache_clean = now;
    }

    if (now > this.last_data_persist + Reticulum.PERSIST_INTERVAL) {
      this.__persistData();
    }
  }

  private __persistData(): void {
    this.last_data_persist = Date.now() / 1000;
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
    if (!this.is_connected_to_shared_instance) {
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
            this.ifac_salt,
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
      this.last_data_persist + Reticulum.GRACIOUS_PERSIST_INTERVAL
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
    if (this.is_connected_to_shared_instance) {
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

        if (iface.clients !== undefined) {
          ifstats.clients = iface.clients;
        } else {
          ifstats.clients = undefined;
        }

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
    if (this.is_connected_to_shared_instance) {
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
    if (this.is_connected_to_shared_instance) {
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
    if (this.is_connected_to_shared_instance) {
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
    if (this.is_connected_to_shared_instance) {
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
    if (this.is_connected_to_shared_instance) {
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
    if (this.is_connected_to_shared_instance) {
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
    if (this.is_connected_to_shared_instance) {
      try {
        const rpcConnection = this.getRpcClient();
        if (rpcConnection) {
          rpcConnection.send({
            get: "first_hop_timeout",
            destination_hash: destination,
          });
          let response = rpcConnection.recv();

          if (
            this.is_connected_to_shared_instance &&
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
    if (this.is_connected_to_shared_instance) {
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
    if (this.is_connected_to_shared_instance) {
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
    if (this.is_connected_to_shared_instance) {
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
    if (this.is_connected_to_shared_instance) {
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
    if (this.is_connected_to_shared_instance) {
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
