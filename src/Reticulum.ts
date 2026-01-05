/*************************
 *
 * Reticulum License
 *
 * Copyright(c) 2016 - 2025 Mark Qvist
 * Translation to Typescript 2025 Jindra Vavruska
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files(the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and / or sell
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
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT.IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */
import {
  ANNOUNCE_CAP,
  IFAC_MIN_SIZE,
  IFAC_SALT,
  LINK_MTU_DISCOVERY,
  MINIMUM_BITRATE,
  MTU,
  TRUNCATED_HASHBYTES,
} from "./Constants";
import * as RNS from "./RNS";

import { config } from "process";
import { LOGLEVEL, setLogLevel, log as logrns } from "./RNS";
import { Transport } from "./Transport";
import { homedir } from "os";
import * as fs from "fs";
import * as path from "path";
import * as os from "os";
import * as Utils from "./platform_utilities";
import { booleanFrom, parseConfig } from "./config_object";
import * as Interfaces from "./Interfaces";
import { Identity } from "./Identity";
import * as crypto from "crypto";

/**
 *     This class is used to initialise access to Reticulum within a
    program. You must create exactly one instance of this class before
    carrying out any other RNS operations, such as creating destinations
    or sending traffic. Every independently executed program must create
    their own instance of the Reticulum class, but Reticulum will
    automatically handle inter-program communication on the same system,
    and expose all connected programs to external interfaces as well.

    As soon as an instance of this class is created, Reticulum will start
    opening and configuring any hardware devices specified in the supplied
    configuration.

    Currently the first running instance must be kept running while other
    local instances are connected, as the first created instance will
    act as a master instance that directly communicates with external
    hardware such as modems, TNCs and radios. If a master instance is
    asked to exit, it will not exit until all client processes have
    terminated (unless killed forcibly).

    If you are running Reticulum on a system with several different
    programs that use RNS starting and terminating at different times,
    it will be advantageous to run a master RNS instance as a daemon for
    other programs to use on demand.
 */

const USERDIR = homedir();
const DEFAULT_DIR = "/etc/reticulum/";
const RESOURCE_CACHE = 24 * 60 * 60; // 1 day in seconds
const JOB_INTERVAL = 5 * 60;
const CLEAN_INTERVAL = 15 * 60;
const PERSIST_INTERVAL = 60 * 60 * 12;
const GRACIOUS_PERSIST_INTERVAL = 60 * 5;

interface RnsOptions {
  configdir: string;
  loglevel: LOGLEVEL;
  logdest: string;
  verbose: boolean;
  requireSharedInstance: boolean;
  sharedInstanceType: string;
}

type RnsFileConfig = {
  [key: string]: any;
};

export class Reticulum {
  static router?: any;
  static config?: any;
  static userDir?: string = USERDIR;
  static configDir?: string;
  static configPath?: string;
  static storagePath: string | undefined;
  static cachePath?: string;
  static resourcePath?: string;
  static interfacePath?: string;
  private static instance?: Reticulum;
  private static interfaceDetachRan: boolean = false;
  private static exitHandlerRan: boolean = false;
  static transportEnabled: boolean = false;
  static linkMtuDiscovery: boolean = true;
  static remoteManagementAllowed: boolean = false;
  static useImplicitProof: boolean = true;
  static allowProbes: boolean = false;
  static panicOnInterfaceError: boolean = false;
  static instanceName?: string;
  static forceSharedInstanceBitrate?: number;
  localInterfacePort: number;
  localControlPort: number;
  localSocketPath: string | undefined;
  shareInstance: boolean;
  sharedInstanceType: string | undefined;
  rpcListener: string | undefined;
  rpcKey: Buffer | undefined;
  rpcType: string;
  rpcSocketPath: string | undefined;
  rpcHost: string = "127.0.0.1";
  useAfUnix: boolean;
  ifacSalt: Buffer<ArrayBuffer>;
  requestedLoglevel: LOGLEVEL;
  requestedVerbosity: boolean;
  isSharedInstance: boolean;
  sharedInstanceInterface: undefined;
  requireShared: boolean;
  isConnectedToSharedInstance: boolean;
  isStandaloneInstance: boolean;
  jobsThread: undefined;
  lastDataPersist: number;
  lastCacheClean: number;
  sharedInstancePort?: number;
  // This exit handler is called whenever Reticulum is asked to
  // shut down, and will in turn call exit handlers in other
  // classes, saving necessary information to disk and carrying
  // out cleanup operations.
  static exitHandler() {
    if (!Reticulum.exitHandlerRan) {
      Reticulum.exitHandlerRan = true;
      if (!Reticulum.interfaceDetachRan) Transport.detachInterfaces();
    }
  }

  static signalHandler( signal, frame ) {
    Transport.detachInterfaces();
    Reticulum.interfaceDetachRan = true;
    RNS.exit(0);
  }

  static getInstance(): Reticulum | undefined {
    return Reticulum.instance;
  }

  constructor(configdir?: string, options?: Partial<RnsOptions>) {
    if (Reticulum.instance)
      throw new Error(
        "Attempt to reinitialise Reticulum, when it was already running"
      );
    Reticulum.instance = this;
    // TODO: python RNS.vendor.platformutils.platform_checks()
    if (configdir) {
      Reticulum.configDir = configdir;
    } else {
      if (
        fs
          .statSync(path.join(DEFAULT_DIR, "config"), { throwIfNoEntry: false })
          ?.isFile()
      )
        Reticulum.configDir = DEFAULT_DIR;
      else if (
        fs
          .statSync(path.join(USERDIR, ".config", "reticulum", "config"), {
            throwIfNoEntry: false,
          })
          ?.isFile()
      )
        Reticulum.configDir = path.join(USERDIR, ".config", "reticulum");
      else Reticulum.configDir = path.join(USERDIR, ".reticulum");
    }
    Reticulum.configPath = path.join(Reticulum.configDir, "config");
    Reticulum.storagePath = path.join(Reticulum.configDir, "storage");
    Reticulum.cachePath = path.join(Reticulum.storagePath, "cache");
    Reticulum.interfacePath = path.join(Reticulum.storagePath, "interfaces");
    Reticulum.resourcePath = path.join(Reticulum.storagePath, "resources");
    Reticulum.config = config || {};

    Reticulum.transportEnabled = false;
    Reticulum.linkMtuDiscovery = LINK_MTU_DISCOVERY;
    Reticulum.remoteManagementAllowed = false;
    Reticulum.useImplicitProof = true;
    Reticulum.allowProbes = true;
    Reticulum.panicOnInterfaceError = false;

    this.localInterfacePort = 37428;
    this.localControlPort = 37429;
    this.localSocketPath = undefined;
    this.shareInstance = true;
    this.sharedInstanceType = options?.sharedInstanceType;
    this.rpcListener = undefined;
    this.rpcKey = undefined;
    this.rpcType = "AF_INET";
    this.useAfUnix = false;

    this.ifacSalt = IFAC_SALT;

    this.requestedLoglevel = options?.loglevel ?? LOGLEVEL.INFO;
    this.requestedVerbosity = options?.verbose ?? false;
    if (this.requestedLoglevel != null) {
      if (this.requestedLoglevel > LOGLEVEL.EXTREME) {
        this.requestedLoglevel = LOGLEVEL.EXTREME;
      }
      if (this.requestedLoglevel < LOGLEVEL.CRITICAL) {
        this.requestedLoglevel = LOGLEVEL.CRITICAL;
      }
    }
    setLogLevel(this.requestedLoglevel); // sets global variable in RNS
    this.isSharedInstance = false;
    this.sharedInstanceInterface = undefined;
    this.requireShared = options?.requireSharedInstance || false;
    this.isConnectedToSharedInstance = false;
    this.isStandaloneInstance = false;
    this.jobsThread = undefined;
    this.lastDataPersist = Date.now();
    this.lastCacheClean = 0;

    this.createDirectories();
    this.readApplyConfigFile(); // replaces both read and parse config file, and applyConfig() from RNS/Reticulum.py
    // TODO: load configuration from file, continue
    //  here RNS/Reticulum.py line #313
    RNS.log(`Configuration loaded from ${Reticulum.configPath}`, LOGLEVEL.VERBOSE)
    Identity.loadKnownDestinations();
    Transport.start(this);
    if (this.useAfUnix) {
      this.rpcAddr = `\0rns/${this.localSocketPath}/rpc`;
      this.rpcType = "AF_UNIX";
    } else {
      this.rpcType = "AF_INET";
    }
    process.on("exit", Reticulum.exitHandler);
    process.on("SIGINT", Reticulum.signalHandler);
    process.on("SIGTERM", Reticulum.signalHandler);
  }

  /**
   * Create necessary directories if they do not exist
   */
  private createDirectories() {
    const directories = [
      Reticulum.configDir,
      Reticulum.storagePath,
      Reticulum.cachePath,
      Reticulum.interfacePath,
      Reticulum.resourcePath,
      path.join(Reticulum.cachePath || "", "announces"),
    ];
    for (let dir of directories) {
      if (dir && fs.statSync(dir, { throwIfNoEntry: false }) == undefined) {
        fs.mkdirSync(dir, { recursive: true });
      }
    }
  }

  /**
   * Read configuration file and apply settings
   */
  private readApplyConfigFile() {
    // Read configuration file and apply settings
    let value: string | number | undefined = undefined; // temporary support variable
    if (
      Reticulum.configPath &&
      fs.statSync(Reticulum.configPath, { throwIfNoEntry: false })?.isFile()
    ) {
      const configContent = fs.readFileSync(Reticulum.configPath, "utf-8");
      const parsedConfig: RnsFileConfig = parseConfig(configContent);
      // merge parsedConfig into Reticulum.config
      const reticulumConfig = parsedConfig["reticulum"];
      if (reticulumConfig) {
        // Part 1: Instance settings
        this.shareInstance =
          booleanFrom(reticulumConfig["share_instance"]) ?? this.shareInstance;
        if (os.platform() !== "win32") {
          this.localSocketPath = reticulumConfig["instance_name"];
        }
        if (reticulumConfig["shared_instance_type"]?.match(/^(tcp|unix)$/i)) {
          this.sharedInstanceType =
            reticulumConfig["shared_instance_type"] ?? this.sharedInstanceType;
        }
        value = parseInt(reticulumConfig["shared_instance_port"]);
        if (!Number.isNaN(value)) {
          this.sharedInstancePort = value;
        }
        value = parseInt(reticulumConfig["instance_control_port"]);
        if (!Number.isNaN(value)) {
          this.localControlPort = value;
        }
        const key = reticulumConfig["rpc_key"];
        if (key.match(/^([0-9a-fA-F]{2})+$/)) {
          const keyBuffer = Buffer.from(key, "hex");
          if (keyBuffer.length == 32) {
            this.rpcKey = keyBuffer;
          }
        }
        if (Utils.useAfUnixSockets()) {
          this.useAfUnix = !(this.sharedInstanceType == "tcp");
        } else {
          this.useAfUnix = false;
          this.sharedInstanceType = "tcp";
        }
        if (this.useAfUnix && this.localSocketPath == undefined) {
          this.localSocketPath = "default";
        }
        // Part 2: Reticulum static settings
        Reticulum.transportEnabled =
          booleanFrom(reticulumConfig["enable_transport"]) ??
          Reticulum.transportEnabled;
        Reticulum.linkMtuDiscovery =
          booleanFrom(reticulumConfig["link_mtu_discovery"]) ??
          Reticulum.linkMtuDiscovery;
        Reticulum.remoteManagementAllowed =
          booleanFrom(reticulumConfig["allow_remote_management"]) ??
          Reticulum.remoteManagementAllowed;
        Reticulum.useImplicitProof =
          booleanFrom(reticulumConfig["use_implicit_proof"]) ??
          Reticulum.useImplicitProof;
        Reticulum.allowProbes =
          booleanFrom(reticulumConfig["allow_probes"]) ?? Reticulum.allowProbes;
        Reticulum.panicOnInterfaceError =
          booleanFrom(reticulumConfig["panic_on_interface_error"]) ??
          Reticulum.panicOnInterfaceError;
        value = parseInt(reticulumConfig["force_shared_instance_bitrate"]);
        if (!Number.isNaN(value)) this.forceSharedInstanceBitrate = value;
        // TODO: continue from RNS/Reticulum.py line #535
        this.startLocalInterface();
        // RNS/Reticulum.py line #537
        if (this.isSharedInstance || this.isStandaloneInstance) {
          logrns("Brining up system interfaces", LOGLEVEL.VERBOSE);
          let interfaceNames = [];
          for (let ifname in reticulumConfig["interfaces"]) {
            ifname = ifname.trim();
            if (ifname.length > 0 && interfaceNames.indexOf(ifname) < 0) {
              interfaceNames.push(ifname);
              let mode = Interfaces.MODE.FULL; // default mode
              const ifConfig = reticulumConfig["interfaces"][ifname]; // ifConfig is identical to Reticulum._apply_config variable "c"
              const modeValue = ifConfig["mode"] ?? ifConfig["interface_mode"];
              switch (modeValue?.toLowerCase()) {
                case "full":
                  mode = Interfaces.MODE.FULL;
                  break;
                case "pointtopoint":
                case "point to point":
                case "point_to_point":
                case "ptp":
                case "p2p":
                  mode = Interfaces.MODE.P2P;
                  break;
                case "accesspoint":
                case "access point":
                case "access_point":
                case "ap":
                  mode = Interfaces.MODE.ACCESS_POINT;
                  break;
                case "roaming":
                  mode = Interfaces.MODE.ROAMING;
                  break;
                case "boundary":
                  mode = Interfaces.MODE.BOUNDARY;
                  break;
                case "gateway":
                case "gw":
                  mode = Interfaces.MODE.GATEWAY;
                  break;
              }
              let ifacSize: number | undefined = parseInt(
                ifConfig["ifac_size"]
              );
              if (ifacSize ?? Number.isNaN(ifacSize)) {
                ifacSize = undefined;
              } else if (ifacSize >= IFAC_MIN_SIZE * 8) {
                ifacSize = Math.floor(ifacSize / 8);
              }
              let ifacNetName: string | undefined =
                ifConfig["network_name"] ?? ifConfig["networkname"];
              if (ifacNetName == undefined || ifacNetName === "") {
                ifacNetName = undefined;
              }
              let ifacNetKey: string | undefined =
                ifConfig["passphrase"] ?? ifConfig["pass_phrase"];
              if (ifacNetKey == undefined || ifacNetKey === "") {
                ifacNetKey = undefined;
              }
              // Additional interface parameters
              let ingressControl: boolean =
                booleanFrom(ifConfig["ingress_control"]) ?? true;
              let icMaxHeldAnnounces: number | undefined = parseInt(
                ifConfig["ic_max_held_announces"]
              );
              if (Number.isNaN(icMaxHeldAnnounces)) {
                icMaxHeldAnnounces = undefined;
              }
              let icBurstHold: number | undefined = parseFloat(
                ifConfig["ic_burst_hold"]
              );
              if (Number.isNaN(icBurstHold)) {
                icBurstHold = undefined;
              }
              let icBurstFrequency: number | undefined = parseFloat(
                ifConfig["ic_burst_frequency"]
              );
              if (Number.isNaN(icBurstFrequency)) {
                icBurstFrequency = undefined;
              }
              let icBurstFrequencyNew: number | undefined = parseFloat(
                ifConfig["ic_burst_frequency_new"]
              );
              if (Number.isNaN(icBurstFrequencyNew)) {
                icBurstFrequencyNew = undefined;
              }
              let icBurstPenalty: number | undefined = parseFloat(
                ifConfig["ic_burst_penalty"]
              );
              if (Number.isNaN(icBurstPenalty)) {
                icBurstPenalty = undefined;
              }
              let icNewTime: number | undefined = parseFloat(
                ifConfig["ic_new_time"]
              );
              if (Number.isNaN(icNewTime)) {
                icNewTime = undefined;
              }
              let icHeldReleaseInterval: number | undefined = parseFloat(
                ifConfig["ic_held_release_interval"]
              );
              if (Number.isNaN(icHeldReleaseInterval)) {
                icHeldReleaseInterval = undefined;
              }
              let configuredBitRate: number | undefined = parseInt(
                ifConfig["configured_bitrate"]
              );
              if (
                Number.isNaN(
                  configuredBitRate || configuredBitRate! < MINIMUM_BITRATE
                )
              ) {
                configuredBitRate = undefined;
              }
              let announceRateTarget: number | undefined = parseInt(
                ifConfig["announce_rate_target"]
              );
              if (
                Number.isNaN(announceRateTarget) ||
                announceRateTarget! <= 0
              ) {
                announceRateTarget = undefined;
              }
              let announceRateGrace: number | undefined = parseInt(
                ifConfig["announce_rate_grace"]
              );
              if (Number.isNaN(announceRateGrace) || announceRateGrace! < 0) {
                announceRateGrace = undefined;
              }
              if (
                announceRateTarget !== undefined &&
                announceRateGrace === undefined
              ) {
                announceRateGrace = 0; // default grace period
              }
              let announceRatePenalty: number | undefined = parseInt(
                ifConfig["announce_rate_penalty"]
              );
              if (
                Number.isNaN(announceRatePenalty) ||
                announceRatePenalty! < 0
              ) {
                announceRatePenalty = undefined;
              }
              if (
                announceRateTarget !== undefined &&
                announceRatePenalty === undefined
              ) {
                announceRatePenalty = 0; // default penalty
              }
              let announceCap = ANNOUNCE_CAP / 100.0; // default announce cap
              value = parseFloat(ifConfig["announce_cap"]);
              if (!Number.isNaN(value) && value > 0 && value <= 100) {
                announceCap = value / 100.0;
              }
              // TODO: continue from RNS/Reticulum.py line #645
              const interfacePostInit = (_interface: Interfaces.Interface) => {
                // placeholder for interface post-initialization
                if (_interface == undefined) return;
                let outgoing = booleanFrom(ifConfig["outgoing"]) ?? false;
                _interface.OUT = outgoing;
                _interface.mode = mode;
                _interface.ifacNetName = ifacNetName;
                _interface.ifacNetKey = ifacNetKey;

                if (_interface.ifacNetName || _interface.ifacNetKey) {
                  let ifacOrigin = Buffer.from([]);
                  ifacOrigin = Buffer.concat([
                    ifacOrigin,
                    Identity.fullHash(_interface.ifacNetName),
                    Identity.fullHash(_interface.ifacNetKey),
                  ]);
                  let ifacOriginHash = Identity.fullHash(ifacOrigin);
                  _interface.ifacKey = Buffer.from(
                    crypto.hkdfSync(
                      "sha256",
                      ifacOriginHash,
                      this.ifacSalt,
                      "",
                      64
                    )
                  );
                  _interface.ifacIdentity = Identity.fromBytes(
                    _interface.ifacKey
                  );
                  _interface.ifacSignature = _interface.ifacIdentity.sign(
                    Identity.fullHash(_interface.ifacKey)
                  );
                }
                _interface.configuredBitRate =
                  configuredBitRate ?? _interface.configuredBitRate;
                _interface.announceCap = announceCap ?? _interface.announceCap;
                _interface.icMaxHeldAnnounces =
                  icMaxHeldAnnounces ?? _interface.icMaxHeldAnnounces;
                _interface.icBurstHold = icBurstHold ?? _interface.icBurstHold;
                _interface.icBurstFrequency =
                  icBurstFrequency ?? _interface.icBurstFrequency;
                _interface.icBurstFrequencyNew =
                  icBurstFrequencyNew ?? _interface.icBurstFrequencyNew;
                _interface.icBurstPenalty =
                  icBurstPenalty ?? _interface.icBurstPenalty;
                _interface.icNewTime = icNewTime ?? _interface.icNewTime;
                _interface.icHeldReleaseInterval =
                  icHeldReleaseInterval ?? _interface.icHeldReleaseInterval;
              };
            } // end of interface configuration
          } // end of for loop over interface names
        } else {
          // start jobs thread
        }
      }
    }
  }

  private startLocalInterface() {
    throw new Error("Method not implemented.");
  }

  private shouldPersistData(): void {
    const now = Date.now();
    if (now - this.lastDataPersist >= GRACIOUS_PERSIST_INTERVAL) {
      this.shouldPersistData();
    }
  }

  private persistData(): void {
    Transport.persistData();
    Identity.persistData();
    this.lastDataPersist = Date.now();
  }

  private cleanCaches(): void {
    RNS.log("Cleaning resource and packet caches...", LOGLEVEL.EXTREME);
    const now = Date.now();
    const resources = fs.readdirSync(Reticulum.resourcePath!, {
      withFileTypes: true,
    });
    for (let resource of resources) {
      try {
        if (
          resource.isFile() &&
          resource.name.length == TRUNCATED_HASHBYTES * 2 &&
          resource.name.match(/^[0-9a-fA-F]+$/)
        ) {
          const resourcePath = path.join(
            Reticulum.resourcePath!,
            resource.name
          );
          const stats = fs.statSync(resourcePath);
          if (now - stats.mtimeMs >= RESOURCE_CACHE * 1000) {
            fs.unlinkSync(resourcePath);
            RNS.log(
              `Deleted cached resource: ${resource.name}`,
              LOGLEVEL.EXTREME
            );
          }
        }
      } catch (error) {
        RNS.log(
          `Error while cleaning resource cache: ${error}`,
          LOGLEVEL.ERROR
        );
      }
    }
    const cacheFiles = fs.readdirSync(Reticulum.cachePath!, {
      withFileTypes: true,
    });
    for (let cacheFile of cacheFiles) {
      try {
        if (
          cacheFile.isFile() &&
          cacheFile.name.length == TRUNCATED_HASHBYTES * 2 &&
          cacheFile.name.match(/^[0-9a-fA-F]+$/)
        ) {
          const cacheFilePath = path.join(Reticulum.cachePath!, cacheFile.name);
          const stats = fs.statSync(cacheFilePath);
          if (now - stats.mtimeMs >= RESOURCE_CACHE * 1000) {
            fs.unlinkSync(cacheFilePath);
            RNS.log(
              `Deleted cached packet file: ${cacheFile.name}`,
              LOGLEVEL.EXTREME
            );
          }
        }
      } catch (error) {
        RNS.log(`Error while cleaning packet cache: ${error}`, LOGLEVEL.ERROR);
      }
    }
    this.lastCacheClean = now;
  }

  getFirstHopTimeout(hash: Buffer<ArrayBufferLike>) {
    if( this.isConnectedToSharedInstance ) {
      try {
        const rpcConnection = this.getRpcClient();
        rpcConnection.send({get: "first_hop_timeout", destination_hash: hash.toString("hex")});
        const response = rpcConnection.receive();
        if( Reticulum.forceSharedInstanceBitrate ) {
          const simulatedLatency = MTU * 8 / Reticulum.forceSharedInstanceBitrate ;
          RNS.log(`Adding simulated latency of ${RNS.prettyTime(simulatedLatency)} to first hop timeout`, LOGLEVEL.DEBUG)
          response += simulatedLatency ;
        }
        return response ;
      }
      catch( error ) {
        RNS.log(`Error while getting first hop timeout from shared instance: ${error}`, LOGLEVEL.ERROR);
      }
    }
    return Transport.estimateFirstHopTimeout( hash ) ;
  }
}

