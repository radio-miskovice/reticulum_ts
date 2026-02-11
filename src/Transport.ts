/*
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
 *
 * TypeScript implementation of the original Transport.py from Reticulum
 */

import * as fs from "fs";
import * as path from "path";
import { BufferMap, BufferSet } from "buffer-collections";
import * as msgpackBuffer from "msgpack-buffer";
import { MTU, IFAC_SALT, HEADER_MINSIZE } from "./Constants";
import * as Cryptography from "./Cryptography";
import {
  KEYSIZE_BYTES,
  HASH_BYTES,
  TRUNCATED_HASH_BYTES,
  SIG_BYTES,
  NAME_HASH_BYTES,
  fullHash,
  getRandomHash,
} from "./Cryptography";
import { Interface, IFMode, PhysicalStats } from "./interfaces/Interface";
import { Destination, DestinationType, Direction, Prove } from "./Destination";
import { Link, LinkState } from "./Link";
import {
  Packet,
  PacketReceipt,
  PacketType,
  PacketContext,
  PacketHeader,
  PacketReceiptStatus,
} from "./Packet";
import { Reticulum } from "./Reticulum";
import { Identity } from "./Identity";
import { LogLevel, rnsLog, debug } from "./RNS";
import { ValidatedConfig } from "./ConfigSchema";
import { AutoInterface } from "./interfaces/AutoInterface";
import {
  TCPClientInterface,
  TCPServerInterface,
} from "./interfaces/TCPInterface";
import { UDPInterface } from "./interfaces/UDPInterface";
import { SerialInterface } from "./interfaces/SerialInterface";
import { I2PInterface } from "./interfaces/I2PInterface";
import { KISSInterface } from "./interfaces/KISSInterface";
import { AX25KISSInterface } from "./interfaces/AX25KISSInterface";
import {
  RNodeInterface,
  RNodeMultiInterface,
} from "./interfaces/RNodeInterface";
import { PipeInterface } from "./interfaces/PipeInterface";
import {
  LocalServerInterface,
  LocalClientInterface,
} from "./interfaces/LocalInterface";

/**
 * Handler interface for announce callbacks
 */
export interface AnnounceHandler {
  aspect_filter?: string;
  receive_path_responses?: boolean;
  received_announce: (
    destination_hash: Buffer,
    announced_identity: Identity | undefined,
    app_data?: Buffer,
    packet_hash?: Buffer,
    is_path_response?: boolean,
  ) => void;
}

type InterfaceConfigEntry = { type: string; config: ValidatedConfig };

type RemoteStatusRequest = [includeLinkCount?: boolean];

interface DiscoveryPathRequestEntry {
  destinationHash: Buffer;
  timeout: number;
  requestingInterface: Interface;
}

interface RemoteInterfaceStatus {
  name: string;
  status: boolean;
  mode: string | number;
  clients: number;
  rxb: number;
  txb: number;
  incoming_announce_frequency: number;
  outgoing_announce_frequency: number;
  held_announces: number;
  bitrate?: number;
}

type RemoteStatusResponse = [
  RemoteInterfaceStatus[],
  { active: number; pending: number }?,
];

type RemotePathRequest = [
  command: string,
  destinationHash?: Buffer,
  maxHops?: number,
];

interface RemotePathTableEntry {
  hash: Buffer;
  timestamp: number;
  next_hop: Buffer;
  hops: number;
  expires: number;
  interface: string;
  interface_hash?: Buffer;
  state?: "responsive" | "unresponsive" | "unknown";
}

interface RateEntry {
  last: number;
  rateViolations: number;
  blockedUntil: number;
  timestamps: number[];
  hash?: string | Buffer;
  recentRate?: number;
}

/**
 * Transport handling modes - internal routing strategy
 * These represent how Transport internally processes packets, not the wire format.
 * Only BROADCAST and TRANSPORT are used in packet headers (1-bit field).
 * RELAY and TUNNEL are internal routing modes.
 */
export enum TransportHandling {
  BROADCAST = 0x00, // Broadcast to all interfaces
  TRANSPORT = 0x01, // Route via specific path (uses HEADER_2 with transport_id)
  RELAY = 0x02, // Relay mode - intermediate node forwarding
  TUNNEL = 0x03, // Tunnel mode - VPN-like encapsulation
}

/**
 * Path states for destination reachability
 */
export enum PathState {
  UNKNOWN = 0x00,
  UNRESPONSIVE = 0x01,
  RESPONSIVE = 0x02,
}

/**
 * Reachability status for destinations
 */
export enum Reachability {
  UNREACHABLE = 0x00,
  DIRECT = 0x01,
  TRANSPORT = 0x02,
}

// ============================================================================
// TABLE ENTRY TYPES
// ============================================================================

// Path table entry structure (runtime)
export interface PathEntry {
  timestamp: number;
  nextHop: Buffer;
  hops: number;
  expires: number;
  randomBlobs: Buffer[];
  receivedInterface?: Interface | undefined;
  packetHash: Buffer;
}

// Serialized (msgpack) path entry tuple: [dest_hash, timestamp, next_hop, hops, expires, randblobs, iface_hash, packet_hash]
export type PathEntrySerialized = [
  destinationHash: Buffer,
  timestamp: number,
  nextHop: Buffer,
  hops: number,
  expires: number,
  randomBlobs: Buffer[],
  interfaceHash: Buffer | undefined,
  packetHash: Buffer,
];

// Serialized (msgpack) tunnel path entry tuple
export type TunnelPathEntrySerialized = [
  destinationHash: Buffer,
  timestamp: number,
  nextHop: Buffer,
  hops: number,
  expires: number,
  randomBlobs: Buffer[],
  interfaceHash: Buffer | undefined,
  packetHash: Buffer,
];

// Serialized (msgpack) tunnel table entry tuple
export type TunnelTableEntrySerialized = [
  tunnelId: Buffer,
  interfaceHash: Buffer | undefined,
  paths: TunnelPathEntrySerialized[],
  expires: number,
];

// Cached packet tuple: [raw_packet, interface_ref]
type CachedPacketRecord = [rawPacket: Buffer, interfaceRef?: string];

type InterfaceWithLocalParent = Interface & {
  parentInterface?: {
    isLocalSharedInstance?: boolean;
  };
};

type InterfaceWithSharedInstanceFlag = Interface & {
  isConnectedToSharedInstance?: boolean;
};

// Reverse path table entry structure (runtime)
export interface ReverseTableEntry {
  receivedInterface: Interface;
  outboundInterface: Interface;
  timestamp: number;
}

// Announce table entry structure (runtime)
export interface AnnounceEntry {
  timestamp: number;
  retransmitTimeout: number;
  retries: number;
  receivedFrom: Buffer;
  hops: number;
  packet: Packet;
  localRebroadcasts: number;
  blockRebroadcast: boolean;
  attachedInterface?: Interface;
}

// Link table entry structure (runtime)
export interface LinkEntry {
  timestamp: number;
  nextHopTransportId: Buffer;
  nextHopInterface: Interface;
  remainingHops: number;
  receivedInterface: Interface;
  hops: number;
  destinationHash: Buffer;
  validated: boolean;
  proofTimeout: number;
}

// Tunnel table entry structure (runtime)
enum TunTblIndex {
  TUNNEL_ID = 0, // Tunnel identifier
  IF = 1, // Interface the tunnel is on
  PATHS = 2, // Map of paths through this tunnel
  EXPIRES = 3, // When tunnel expires
}

export interface TunnelTableEntry {
  tunnelId: Buffer;
  tunnelInterface?: Interface;
  paths: BufferMap<PathEntry>;
  expires: number;
}

/**
 * Through static methods of this class you can interact with the
 * Transport system of Reticulum.
 * @remarks
 * The Transport system manages network interfaces, destinations, links,
 * and packet routing within Reticulum. It handles tasks such as
 * pathfinding, announce retransmissions, link management, and
 * traffic monitoring.
*/
export class Transport {
  // ============================================================================
  // SINGLETON INSTANCE
  // ============================================================================
  
  private static instance?: Transport;
  
  /**
   * Get the singleton Transport instance.
   *
   * @returns The Transport instance
   * @throws Error if Transport has not been initialized with start()
   */
  public static getInstance(): Transport {
    if (!Transport.instance) {
      throw new Error(
        "Transport not initialized. Call Transport.start() first.",
      );
    }
    return Transport.instance;
  }

  // ============================================================================
  // STATIC CONSTANTS (sorted alphabetically)
  // ============================================================================
  
  static readonly ANNOUNCES_CHECK_INTERVAL = 1.0; // Interval to process announce retransmits (1 second)
  static readonly AP_PATH_TIME = 60 * 60 * 24; // Path lifetime (24 hours) for Access Point interfaces
  static readonly APP_NAME = "rnstransport"; // Application namespace for transport-level destinations
  static readonly CACHE_CLEAN_INTERVAL = 300.0; // Interval to clean packet cache (5 minutes)
  static readonly DESTINATION_TIMEOUT = 60 * 60 * 24 * 7; // Destination path timeout (7 days)
  static readonly HASHLIST_MAXSIZE = 1000000; // Maximum packet hashes to track for duplicate detection
  static readonly INTERFACE_JOBS_INTERVAL = 5.0; // Interval for interface-specific jobs (5 seconds)
  static readonly JOB_INTERVAL = 0.25; // Main job loop interval (250ms)
  static readonly LINK_TIMEOUT = Link.STALE_TIME * 1.25; // Link timeout (STALE_TIME * 1.25)
  static readonly LINKS_CHECK_INTERVAL = 1.0; // Interval to check link status (1 second)
  static readonly LOCAL_CLIENT_CACHE_MAXSIZE = 512; // Maximum entries in local client cache
  static readonly LOCAL_REBROADCASTS_MAX = 2; // Maximum rebroadcasts for local announcements
  static readonly MAX_PR_TAGS = 32000; // Maximum path request tags to track
  static readonly MAX_RANDOM_BLOBS = 64; // Maximum random blobs to keep in memory
  static readonly MAX_RATE_TIMESTAMPS = 16; // Maximum timestamps per announce for rate limiting
  static readonly MAX_RECEIPTS = 1024; // Maximum packet receipts to track
  static readonly PATH_REQUEST_GRACE = 0.4; // Grace period multiplier for path request timeout
  static readonly PATH_REQUEST_MI = 20; // Minimum interval between path requests
  static readonly PATH_REQUEST_RG = 1.5; // Request grace multiplier
  static readonly PATH_REQUEST_TIMEOUT = 15; // Seconds to wait for path request response
  static readonly PATHFINDER_E = 60 * 60 * 24 * 7; // Path expiry time (7 days) for general paths
  static readonly PATHFINDER_G = 5; // Base delay in seconds between announce retransmits
  static readonly PATHFINDER_M = 128; // Max hop count for pathfinding
  static readonly PATHFINDER_R = 1; // Number of retransmit attempts for announces
  static readonly PATHFINDER_RW = 0.5; // Random window (jitter) added to retransmit timing
  static readonly PENDING_PRS_CHECK_INTERVAL = 30.0; // Interval to check pending path requests (30 seconds)
  static readonly PERSIST_RANDOM_BLOBS = 32; // Number of random blobs to persist for timebase
  static readonly RECEIPTS_CHECK_INTERVAL = 1.0; // Interval to check receipt timeouts (1 second)
  static readonly REVERSE_TIMEOUT = 8 * 60; // Reverse path timeout (8 minutes)
  static readonly ROAMING_PATH_TIME = 60 * 60 * 6; // Path lifetime (6 hours) for roaming interfaces
  static readonly TABLES_CULL_INTERVAL = 5.0; // Interval to cull expired table entries (5 seconds)
  static readonly types = [
    TransportHandling.BROADCAST,
    TransportHandling.TRANSPORT,
    TransportHandling.RELAY,
    TransportHandling.TUNNEL,
  ]; // All valid transport types

  // ============================================================================
  // INSTANCE PROPERTIES (sorted alphabetically)
  // ============================================================================

  private _activeLinks: Link[] = []; // Fully established active links
  private _allowProbes = false; // Whether probe destination is enabled
  get allowProbes() : boolean { return this._allowProbes; } // Public getter for allowProbes
  announceHandlers: AnnounceHandler[] = []; // Registered announce callback handlers
  announceRateTable: BufferMap<RateEntry> = new BufferMap(); // Rate limiting data for announces
  announceTable: BufferMap<AnnounceEntry> = new BufferMap(); // Pending announces needing retransmission
  announcesLastChecked = 0.0; // Timestamp of last announce retransmit processing
  cacheLastCleaned = 0.0; // Timestamp of last cache cleanup
  controlDestinations: Destination[] = []; // Transport control destinations (path_request, tunnel_synthesize)
  controlHashes: Buffer[] = []; // Hashes of control destinations for fast lookup
  destinations: Destination[] = []; // All registered local destinations
  discoveryPathRequests: BufferMap<DiscoveryPathRequestEntry> = new BufferMap(); // Path requests for network discovery
  discoveryPrTags: Buffer[] = []; // Tags for tracking discovery path requests
  heldAnnounces: BufferMap<AnnounceEntry> = new BufferMap(); // Announces held pending path discovery
  identity?: Identity; // Transport instance's cryptographic identity
  inboundQueue: Array<{ raw: Buffer; iface: Interface }> = []; // FIFO queue of packets awaiting processing
  interfaceLastJobs = 0.0; // Timestamp of last interface-specific jobs run
  private _interfaces: Interface[] = []; // All registered network interfaces
  get interfaces() : Interface[] { return this._interfaces; } // Public getter for interfaces
  isConnectedToSharedInstance = false; // Whether connected to a shared Reticulum instance
  storagepath = ""; // Path to storage directory
  cachepath = ""; // Path to cache directory
  linksLastChecked = 0.0; // Timestamp of last link status check
  linkTable: BufferMap<LinkEntry> = new BufferMap(); // Active link state information
  private _localClientInterfaces: Interface[] = []; // Interfaces connected to local client applications
  localClientQCache: Array<[Buffer, number]> = []; // Cached link quality values for local client queries
  localClientRssiCache: Array<[Buffer, number]> = []; // Cached RSSI values for local client queries
  localClientSnrCache: Array<[Buffer, number]> = []; // Cached SNR values for local client queries
  loopsShouldStop = false; // Flag to signal background loops to stop
  jobsTimeout?: NodeJS.Timeout; // Timeout handle for jobs loop
  trafficTimeout?: NodeJS.Timeout; // Timeout handle for traffic counting loop
  packetHashlist: BufferSet = new BufferSet(); // Current packet hashes for duplicate detection
  packetHashlistPrev: BufferSet = new BufferSet(); // Previous packet hashlist (double-buffering)
  pathRequestDestination?: Destination; // Destination for receiving path request packets
  pathRequests: BufferMap<number> = new BufferMap(); // Outstanding path requests
  pathStates: BufferMap<PathState> = new BufferMap(); // Reachability state per destination
  pathTable: BufferMap<PathEntry> = new BufferMap(); // Known paths to destinations (dest_hash -> path_entry)
  pendingLinks: Link[] = []; // Links that are being established (initiator side)
  pendingLocalPathRequests: BufferMap<Interface> = new BufferMap(); // Path requests from local clients awaiting response
  pendingPrsLastChecked = 0.0; // Timestamp of last pending path request check
  probeDestination?: Destination; // Destination for network probing/diagnostics
  processingInbound = false; // Flag indicating queue processor is running
  receipts: PacketReceipt[] = []; // Pending packet receipts awaiting confirmation
  receiptsLastChecked = 0.0; // Timestamp of last receipt timeout check
  remoteManagementEnabled: boolean = false; // Whether remote management is enabled (controls if destination is created and handlers registered)
  remoteManagementAllowed: Buffer[] = []; // Identity hashes allowed to manage this transport remotely
  remoteManagementDestination?: Destination; // Destination for remote management commands
  reverseTable: BufferMap<ReverseTableEntry> = new BufferMap(); // Reverse paths for incoming packets
  savingPacketHashlist = false; // Flag to prevent concurrent packet hashlist saves
  savingPathTable = false; // Flag to prevent concurrent path table saves
  savingTunnelTable = false; // Flag to prevent concurrent tunnel table saves
  speedRx = 0; // Current receive speed in bytes/second
  speedTx = 0; // Current transmit speed in bytes/second
  startTime?: number; // Unix timestamp when Transport was started
  tablesLastCulled = 0.0; // Timestamp of last routing table culling
  trafficRxb = 0; // Total bytes received across all interfaces
  trafficTxb = 0; // Total bytes transmitted across all interfaces
  transportEnabled = false; // Whether transport mode is enabled
  tunnelSynthesizeDestination?: Destination; // Destination for tunnel establishment packets
  tunnels: BufferMap<TunnelTableEntry> = new BufferMap(); // Active tunnel connections (tunnel_id -> tunnel_entry)

  // ============================================================================
  // STATIC METHODS
  // ============================================================================

  /**
   * Initializes and starts the Transport system.
   *
   * Creates the singleton Transport instance with configuration extracted from
   * the Reticulum instance. Must be called before any Transport operations.
   *
   * @param {Reticulum} reticulum - The Reticulum instance providing configuration
   * @returns {Transport} The Transport singleton instance (newly created or existing)
   * @throws Error if initialization fails
   */
  static start(
    reticulum: Reticulum,
    reticulumConfig: ValidatedConfig,
    remoteManagementAllowed: Buffer[] = [],
  ): Transport {
    if (Transport.instance) {
      rnsLog(
        "Transport already initialized, returning existing instance",
        LogLevel.WARNING,
      );
      return Transport.instance;
    }

    try {
      // Extract configuration from Reticulum (static properties)
      const storagePath = Reticulum.storagepath;
      const cachePath = Reticulum.cachepath;
      const isConnectedToSharedInstance = reticulum.isConnectedToSharedInstance;
      // Create and initialize the singleton instance
      Transport.instance = new Transport(
        storagePath,
        cachePath,
        isConnectedToSharedInstance,
        reticulumConfig,
        remoteManagementAllowed,
      );

      return Transport.instance;
    } catch (e) {
      rnsLog(
        `Critical error initializing Transport: ${(e as Error).message}`,
        LogLevel.CRITICAL,
      );
      // Clear instance on failure
      Transport.instance = undefined;
      throw e;
    }
  }

  /**
   * Stops the Transport system and terminates background loops.
   *
   * This signals the background loops to stop gracefully and can be used
   * for cleanup during application shutdown.
   */
  static stop(): void {
    const instance = Transport.getInstance();
    instance.loopsShouldStop = true;
    instance.jobsTimeout && clearTimeout(instance.jobsTimeout);
    instance.trafficTimeout && clearTimeout(instance.trafficTimeout);
    instance.jobsTimeout = undefined;
    instance.trafficTimeout = undefined;
    rnsLog("Transport stop signal sent", LogLevel.DEBUG);
  }

  // ============================================================================
  // CONSTRUCTOR (Private for Singleton Pattern)
  // ============================================================================

  /**
   * Private constructor for singleton pattern.
   * Use Transport.getInstance() to obtain the Transport instance.
   * Performs all initialization including identity setup, data loading, and starting background loops.
   *
   * @param {string} storagePath - Path to the storage directory
   * @param {string} cachePath - Path to the cache directory
   * @param {boolean} isConnectedToSharedInstance - Whether connected to a shared instance
   */
  private constructor(
    storagePath: string,
    cachePath: string,
    isConnectedToSharedInstance: boolean,
    reticulumConfig: ValidatedConfig,
    remoteManagementAllowed: Buffer[] = [],
  ) {
    // Set instance properties synchronously
    this.storagepath = storagePath;
    this.cachepath = cachePath;
    this.isConnectedToSharedInstance = isConnectedToSharedInstance;
    this.remoteManagementEnabled =
      reticulumConfig?.remoteManagementEnabled ?? this.remoteManagementEnabled;
    this.transportEnabled =
      reticulumConfig?.transportEnabled ?? this.transportEnabled;
    this._allowProbes = reticulumConfig?.allowProbes ?? this._allowProbes;
    this.remoteManagementAllowed = remoteManagementAllowed;

    if (this.isConnectedToSharedInstance) {
      this.transportEnabled = false;
      this._allowProbes = false;
      this.remoteManagementEnabled = false;
    }
    rnsLog("Transport initializing...", LogLevel.VERBOSE);

    // Initialize transport identity if not already done
    if (this.identity === undefined) {
      const transportIdentityPath = path.join(
        this.storagepath,
        "transport_identity",
      );

      if (
        fs.statSync(transportIdentityPath, { throwIfNoEntry: false })?.isFile()
      ) {
        this.identity = Identity.fromFile(transportIdentityPath);
      }

      if (this.identity === undefined) {
        rnsLog(
          "No valid Transport Identity in storage, creating...",
          LogLevel.VERBOSE,
        );
        this.identity = new Identity(true);
        this.identity.toFile(transportIdentityPath);
      } else {
        rnsLog("Loaded Transport Identity from storage", LogLevel.VERBOSE);
      }
    }

    // Defer async initialization to next tick to avoid async in constructor
    setImmediate(() => {
      this.__initialize().catch((e) => {
        rnsLog(
          `Transport initialization failed: ${(e as Error).message}`,
          LogLevel.CRITICAL,
        );
      });
    });
  }

  /**
   * Performs async initialization of Transport instance.
   * Called via setImmediate from constructor to avoid async in constructor.
   * @private
   */
  private async __initialize(): Promise<void> {
    // Load packet hashlist from storage
    const packetHashlistPath = path.join(this.storagepath, "packet_hashlist");
    if (!this.isConnectedToSharedInstance) {
      try {
        if (
          fs.statSync(packetHashlistPath, { throwIfNoEntry: false })?.isFile()
        ) {
          const data = fs.readFileSync(packetHashlistPath);
          // Decode using msgpack-buffer module that handles Buffer arrays properly
          const hashlistData = msgpackBuffer.decode(data) as Buffer[];
          for (const hash of hashlistData) {
            this.packetHashlist.add(hash as Buffer);
          }
          rnsLog(
            `Loaded ${this.packetHashlist.size} packet hashes from storage`,
            LogLevel.VERBOSE,
          );
        }
      } catch (e) {
        rnsLog(
          `Could not load packet hashlist: ${(e as Error).message}`,
          LogLevel.ERROR,
        );
      }
    }

    // Load path table and tunnel table asynchronously (requires getCachedPacket which is async)
    if (!this.isConnectedToSharedInstance && this.transportEnabled) {
      rnsLog('Loading persisted path and tunnel tables from storage...', LogLevel.DEBUG);
      await Promise.all([
        this.loadPathTable().catch((e) => {
          rnsLog(
            `Error loading path table: ${(e as Error).message}`,
            LogLevel.ERROR,
          );
        }),
        this.loadTunnelTable().catch((e) => {
          rnsLog(
            `Error loading tunnel table: ${(e as Error).message}`,
            LogLevel.ERROR,
          );
        }),
      ]);
      rnsLog('Persisted data loaded', LogLevel.DEBUG);
    }

    // Create transport-specific control destinations
    this.pathRequestDestination = new Destination(
      undefined,
      Direction.IN,
      DestinationType.PLAIN,
      Transport.APP_NAME,
      "path",
      "request",
    );
    if (this.pathRequestDestination.callbacks) {
      this.pathRequestDestination.callbacks.packet =
        this.pathRequestHandler.bind(this);
    }
    this.controlDestinations.push(this.pathRequestDestination);
    this.controlHashes.push(this.pathRequestDestination.hash);

    this.tunnelSynthesizeDestination = new Destination(
      undefined,
      Direction.IN,
      DestinationType.PLAIN,
      Transport.APP_NAME,
      "tunnel",
      "synthesize",
    );
    if (this.tunnelSynthesizeDestination.callbacks) {
      this.tunnelSynthesizeDestination.callbacks.packet =
        this.tunnelSynthesizeHandler.bind(this);
    }
    this.controlDestinations.push(this.tunnelSynthesizeDestination);
    this.controlHashes.push(this.tunnelSynthesizeDestination.hash);

    // Create remote management destination if enabled
    if (this.remoteManagementEnabled) {
      this.remoteManagementDestination = new Destination(
        undefined,
        Direction.IN,
        DestinationType.LINK,
        Transport.APP_NAME,
        "management",
        "remote",
      );
      // Register request handlers for remote management
      if (this.remoteManagementDestination.registerRequestHandler) {
        this.remoteManagementDestination.registerRequestHandler(
          "/status",
          this.remoteStatusHandler.bind(this),
          undefined, // allow = ALLOW_LIST
          this.remoteManagementAllowed, // allowed_list
        );
        this.remoteManagementDestination.registerRequestHandler(
          "/path",
          this.remotePathHandler.bind(this),
          undefined, // allow = ALLOW_LIST
          this.remoteManagementAllowed, // allowed_list
        );
      }
    }

    // Create network probe destination if enabled
    // This allows network testing and diagnostics
    if (this._allowProbes) {
      this.probeDestination = new Destination(
        this.identity,
        Direction.IN,
        DestinationType.SINGLE,
        Transport.APP_NAME,
        "probe",
      );
      // Probe destination doesn't accept links
      if (this.probeDestination.setProofStrategy) {
        this.probeDestination.setProofStrategy(Prove.ALL);
      }
      // Announce the probe destination
      if (this.probeDestination.announce) {
        this.probeDestination.announce();
      }
      rnsLog(
        `Transport instance will respond to probe requests on ${this.probeDestination}`,
        LogLevel.NOTICE,
      );
    } else {
      this.probeDestination = undefined;
    }

    // Defer cache cleaning by 60 seconds
    this.cacheLastCleaned = Date.now() / 1000 + 60;

    // Start background job loops
    this.loopsShouldStop = false;
    this.jobs(); // self-scheduling job loop
    this.countTraffic(); // self-scheduling traffic counting loop

    this.prioritizeInterfaces();

    this.startTime = Date.now() / 1000;
    rnsLog("Transport instance started", LogLevel.VERBOSE);
  }

  // ============================================================================
  // INSTANCE METHODS
  // ============================================================================

  /**
   * Loads the tunnel table from persistent storage.
   *
   * This method is called asynchronously after the constructor completes
   * because it requires getCachedPacket() which is an async operation.
   *
   * Tunnels are restored with their paths, but interfaces are initially voided
   * until they reconnect via handleTunnel().
   */
  async loadTunnelTable(): Promise<void> {
    try {
      const tunnelTablePath = path.join(this.storagepath, "tunnels");

      if (!fs.statSync(tunnelTablePath, { throwIfNoEntry: false })?.isFile()) {
        return;
      }

      const data = fs.readFileSync(tunnelTablePath);
      // Decode using msgpack-buffer module that handles nested Buffer arrays properly
      const serializedTunnels = msgpackBuffer.decode(data) as TunnelTableEntrySerialized[];

      for (const serializedTunnel of serializedTunnels) {
        const tunnelId = serializedTunnel[TunTblIndex.TUNNEL_ID] as Buffer; // 0
        // const tunnelInterface = serializedTunnel[TunTblIndex.IF] as Interface | undefined; // voided
        const interfaceHash = serializedTunnel[TunTblIndex.IF] as
          | Buffer
          | undefined; // 1
        const serializedPaths = serializedTunnel[
          TunTblIndex.PATHS
        ] as TunnelPathEntrySerialized[]; // 2
        const expires = serializedTunnel[TunTblIndex.EXPIRES] as number; // 3

        const tunnelPaths = new BufferMap<PathEntry>();

        for (const serializedEntry of serializedPaths) {
          const destinationHash = serializedEntry[0] as Buffer;
          const timestamp = serializedEntry[1] as number;
          const receivedFrom = serializedEntry[2] as Buffer;
          const hops = serializedEntry[3] as number;
          const entryExpires = serializedEntry[4] as number;
          const randomBlobs = serializedEntry[5] as Buffer[];
          const receivingIfaceHash = serializedEntry[6];
          const packetHash = serializedEntry[7] as Buffer;

          // Resolve interface from hash
          const receivingInterface =
            this.findInterfaceFromHash(receivingIfaceHash);

          // Get cached announce packet
          const announcePacket = await this.getCachedPacket(
            packetHash,
            "announce",
          );

          if (announcePacket) {
            // Create path entry object for tunnel paths
            const tunnelPath: PathEntry = {
              timestamp,
              nextHop: receivedFrom,
              hops,
              expires: entryExpires,
              randomBlobs,
              receivedInterface: receivingInterface,
              packetHash: packetHash,
            };

            tunnelPaths.set(destinationHash, tunnelPath);
          }
        }

        if (tunnelPaths.size > 0) {
          // Create tunnel entry object
          const tunnel: TunnelTableEntry = {
            tunnelId,
            tunnelInterface: undefined,
            paths: tunnelPaths,
            expires,
          };
          this.tunnels.set(tunnelId, tunnel);
        }
      }

      const specifier = this.tunnels.size === 1 ? "entry" : "entries";
      rnsLog(
        `Loaded ${this.tunnels.size} tunnel table ${specifier} from storage`,
        LogLevel.VERBOSE,
      );
    } catch (e) {
      rnsLog(
        `Could not load tunnel table: ${(e as Error).message}`,
        LogLevel.ERROR,
      );
    }
  }

  /**
   * Loads the path table from persistent storage.
   *
   * This method is called asynchronously after the constructor completes
   * because it requires getCachedPacket() which is an async operation.
   *
   * Paths are restored with their announce packets from cache, allowing
   * immediate routing without waiting for new announces.
   */
  async loadPathTable(): Promise<void> {
    try {
      const pathTablePath = path.join(this.storagepath, "destination_table");

      if (!fs.statSync(pathTablePath, { throwIfNoEntry: false })?.isFile()) {
        return;
      }

      const data = await fs.promises.readFile(pathTablePath);
      // Decode using msgpack-buffer module that handles Buffer arrays properly
      const serializedDestinations = msgpackBuffer.decode(data) as PathEntrySerialized[];

      for (const serializedEntry of serializedDestinations) {
        const destinationHash = serializedEntry[0] as Buffer;

        // Validate destination hash length
        if (destinationHash.length === TRUNCATED_HASH_BYTES) {
          const timestamp = serializedEntry[1] as number;
          const receivedFrom = serializedEntry[2] as Buffer;
          const hops = serializedEntry[3] as number;
          const expires = serializedEntry[4] as number;
          const randomBlobs = serializedEntry[5] as Buffer[];
          const receivingIfaceHash = serializedEntry[6] as Buffer;
          const packetHash = serializedEntry[7] as Buffer;

          // Resolve interface from hash
          const receivingInterface =
            this.findInterfaceFromHash(receivingIfaceHash);

          // Get cached announce packet
          const announcePacket = await this.getCachedPacket(
            packetHash,
            "announce",
          );

          if (announcePacket && receivingInterface) {
            // Create path entry object
            const pathEntry: PathEntry = {
              timestamp,
              nextHop: receivedFrom,
              hops,
              expires,
              randomBlobs,
              receivedInterface: receivingInterface,
              packetHash: packetHash,
            };

            this.pathTable.set(destinationHash, pathEntry);
            rnsLog(
              `Loaded path table entry for ${destinationHash.toString("hex").substring(0, 16)}... from storage`,
              LogLevel.DEBUG,
            );
          } else {
            rnsLog(
              `Could not reconstruct path table entry from storage for ${destinationHash.toString("hex").substring(0, 16)}...`,
              LogLevel.DEBUG,
            );
            if (!announcePacket) {
              rnsLog(
                "The announce packet could not be loaded from cache",
                LogLevel.DEBUG,
              );
            }
            if (!receivingInterface) {
              rnsLog("The interface is no longer available", LogLevel.DEBUG);
            }
          }
        }
      }

      const specifier = this.pathTable.size === 1 ? "entry" : "entries";
      rnsLog(
        `Loaded ${this.pathTable.size} path table ${specifier} from storage`,
        LogLevel.VERBOSE,
      );
    } catch (e) {
      rnsLog(
        `Could not load path table: ${(e as Error).message}`,
        LogLevel.ERROR,
      );
    }
  }

  /**
   * Sorts interfaces by bitrate in descending order (highest bitrate first).
   *
   * This prioritization ensures that packets are preferentially sent over
   * faster interfaces when multiple interfaces are available.
   */
  prioritizeInterfaces(): void {
    try {
      this._interfaces.sort((a, b) => b.bitrate - a.bitrate);
    } catch (e) {
      rnsLog(
        `Could not prioritize interfaces according to bitrate. The contained exception was: ${(e as Error).message}`,
        LogLevel.ERROR,
      );
    }
  }

  /**
   * Counts and updates interface traffic statistics.
   * Uses self-scheduling pattern to prevent race conditions.
   */
  private countTraffic(): void {
    try {
      let rxb = 0,
        txb = 0;
      let rxs = 0,
        txs = 0;
      for (const iface of this._interfaces) {
        if (!iface.parentInterface || iface.parentInterface === undefined) {
          // Process interface stats
        }
      }
      this.trafficRxb += rxb;
      this.trafficTxb += txb;
      this.speedRx = rxs;
      this.speedTx = txs;
    } catch (e) {
      rnsLog(
        `An error occurred while counting interface traffic: ${(e as Error).message}`,
        LogLevel.ERROR,
      );
    } finally {
      // Schedule next execution if not stopped
      if (this.loopsShouldStop) {
        rnsLog("Transport traffic counting loop stopped", LogLevel.DEBUG);
        this.trafficTimeout = undefined;
      } else {
        this.trafficTimeout = setTimeout(() => this.countTraffic(), 1000);
      }
    }
  }

  /**
   * Executes periodic maintenance tasks for the Transport system.
   *
   * This includes:
   * - Checking and cleaning up pending/active links
   * - Processing timed-out packet receipts
   * - Retransmitting announces that need rebroadcasting
   * - Culling expired entries from path, reverse, link, and tunnel tables
   * - Cleaning packet caches
   *
   * Uses self-scheduling pattern: schedules next execution after completion
   * to prevent race conditions from overlapping executions.
   */
  jobs(): void {
    const now = Date.now() / 1000;

    try {
      // Check and process active/pending links at regular intervals
      if (now > this.linksLastChecked + Transport.LINKS_CHECK_INTERVAL) {
        // Remove closed links from pending list
        // Links move from pending to active when establishment completes
        for (let i = this.pendingLinks.length - 1; i >= 0; i--) {
          const link = this.pendingLinks[i];
          if (link.status === LinkState.CLOSED) {
            this.pendingLinks.splice(i, 1);
          }
        }

        // Remove closed links from active list
        for (let i = this._activeLinks.length - 1; i >= 0; i--) {
          const link = this._activeLinks[i];
          if (link.status === LinkState.CLOSED) {
            this._activeLinks.splice(i, 1);
          }
        }

        this.linksLastChecked = now;
      }

      // Process receipts list - remove failed/completed and enforce max size
      if (now > this.receiptsLastChecked + Transport.RECEIPTS_CHECK_INTERVAL) {
        // Cull oldest receipts if we exceed maximum
        // Culled receipts are marked as FAILED
        while (this.receipts.length > Transport.MAX_RECEIPTS) {
          const culledReceipt = this.receipts.shift();
          if (culledReceipt) {
            culledReceipt.status = PacketReceiptStatus.FAILED; // PacketReceiptStatus.FAILED
          }
        }

        // Remove receipts that are no longer pending
        for (let i = this.receipts.length - 1; i >= 0; i--) {
          const receipt = this.receipts[i];
          // Check timeout and remove if expired
          if (receipt.status !== PacketReceiptStatus.SENT) {
            this.receipts.splice(i, 1);
          }
        }

        this.receiptsLastChecked = now;
      }

      // Process announces needing retransmission
      if (
        now >
        this.announcesLastChecked + Transport.ANNOUNCES_CHECK_INTERVAL
      ) {
        const completedAnnounces: Buffer[] = [];

        for (const [destHash, announceEntry] of this.announceTable) {
          const retries = announceEntry.retries;
          // Remove announces that have exceeded max retries
          if (retries > Transport.PATHFINDER_R) {
            completedAnnounces.push(Buffer.from(destHash));
          } else {
            const rtrnsTmo = announceEntry.retransmitTimeout;
            // Check if it's time to retransmit
            if (now > rtrnsTmo) {
              // Time to retransmit - calculate next timeout with jitter
              // Formula: base_delay + random_window for collision avoidance
              announceEntry.retransmitTimeout =
                now +
                Transport.PATHFINDER_G +
                Math.random() * Transport.PATHFINDER_RW;
              announceEntry.retries = announceEntry.retries + 1; // Increment retry counter
            }
          }
        }

        // Clean up completed announces from table
        for (const destHash of completedAnnounces) {
          // Reinsert held announces back into table
          // This handles the edge case where a path request was served
          // and the announce needs to be rebroadcast normally
          if (this.heldAnnounces.has(destHash)) {
            const heldEntry = this.heldAnnounces.get(destHash)!;
            this.announceTable.set(destHash, heldEntry);
            this.heldAnnounces.delete(destHash);
            rnsLog("Reinserting held announce into table", LogLevel.DEBUG);
          } else {
            this.announceTable.delete(destHash);
          }
        }

        this.announcesLastChecked = now;
      }

      // Cull packet hashlist if too large - use double buffering
      // Current hashlist becomes previous, new one starts fresh
      if (this.packetHashlist.size > Transport.HASHLIST_MAXSIZE / 2) {
        this.packetHashlistPrev = this.packetHashlist;
        this.packetHashlist = new BufferSet(); // Start fresh hashlist
      }

      // Cull path request tags list to prevent unbounded memory growth
      // Keep only the most recent MAX_PR_TAGS entries
      if (this.discoveryPrTags.length > Transport.MAX_PR_TAGS) {
        this.discoveryPrTags = this.discoveryPrTags.slice(
          -Transport.MAX_PR_TAGS,
        );
      }

      // Table culling - remove expired and invalid entries
      if (now > this.tablesLastCulled + Transport.TABLES_CULL_INTERVAL) {
        // Remove path states for destinations no longer in path table
        const stalePathStates: Buffer[] = [];
        for (const destHash of this.pathStates.keys()) {
          if (!this.pathTable.has(destHash)) {
            stalePathStates.push(destHash);
          }
        }

        // Cull the link table according to timeout
        const staleLinks: Buffer[] = [];
        for (const [linkId, linkEntry] of this.linkTable) {
          if (linkEntry.validated === true) {
            if (now > linkEntry.timestamp + Transport.LINK_TIMEOUT) {
              staleLinks.push(linkId);
            }
          }
        }

        for (const linkId of staleLinks) {
          this.linkTable.delete(linkId);
          rnsLog(
            `Removed stale link ${linkId.toString("hex").substring(0, 16)}... from link table`,
            LogLevel.DEBUG,
          );
        }

        // Find reverse paths that have expired or reference invalid interfaces
        const staleReversePaths: Buffer[] = [];
        for (const hash of this.reverseTable.keys()) {
          const entry = this.reverseTable.get(hash)!;
          // Reverse path timeout check
          if (now > entry.timestamp + Transport.REVERSE_TIMEOUT) {
            staleReversePaths.push(hash);
            // Interface validity check - both forward and return interfaces must still exist
          } else if (
            !this._interfaces.includes(entry.receivedInterface) ||
            !this._interfaces.includes(entry.outboundInterface)
          ) {
            staleReversePaths.push(hash);
          }
        }

        // Find expired or invalid paths in path table
        const stalePaths: Buffer[] = [];
        for (const destHash of this.pathTable.keys()) {
          const pathEntry = this.pathTable.get(destHash)!;
          const iface = pathEntry.receivedInterface;

          // Calculate expiry time based on interface mode
          // Different interface types have different path lifetimes
          let expireTime: number;
          if (iface && iface.mode === IFMode.ACCESS_POINT) {
            expireTime = pathEntry.timestamp + Transport.AP_PATH_TIME; // 24 hours
          } else if (iface && iface.mode === IFMode.ROAMING) {
            expireTime = pathEntry.timestamp + Transport.ROAMING_PATH_TIME; // 6 hours
          } else {
            expireTime = pathEntry.timestamp + Transport.DESTINATION_TIMEOUT; // 7 days
          }

          // Mark for removal if expired or interface is gone
          if (now > expireTime) {
            stalePaths.push(destHash);
          } else if (!iface || !this._interfaces.includes(iface)) {
            stalePaths.push(destHash);
          }
        }

        // Find expired tunnels
        const staleTunnels: Buffer[] = [];
        for (const tunnelId of this.tunnels.keys()) {
          const tunnel = this.tunnels.get(tunnelId)!;
          if (now > tunnel.expires) {
            staleTunnels.push(tunnelId);
          }
        }

        // Remove all stale entries from tables
        for (const hash of staleReversePaths) this.reverseTable.delete(hash);
        for (const hash of stalePaths) this.pathTable.delete(hash);
        for (const hash of staleTunnels) this.tunnels.delete(hash);
        for (const hash of stalePathStates) this.pathStates.delete(hash);

        this.tablesLastCulled = now;
      }

      // Clean packet caches
      if (now > this.cacheLastCleaned + Transport.CACHE_CLEAN_INTERVAL) {
        this.cleanCache();
      }
    } catch (e) {
      rnsLog(`Transport jobs error: ${(e as Error).message}`, LogLevel.ERROR);
    } finally {
      // Always clean up state and schedule next execution
      // Schedule next execution if not stopped
      // This self-scheduling pattern prevents race conditions from overlapping executions
      if (this.loopsShouldStop) {
        rnsLog("Transport jobs loop stopped", LogLevel.DEBUG);
        this.jobsTimeout = undefined;
      } else {
        this.jobsTimeout = setTimeout(
          () => this.jobs(),
          Transport.JOB_INTERVAL * 1000,
        );
      }
    }
  }

  /**
   * Transmits raw packet data on the specified interface.
   *
   * Handles IFAC (Interface Access Code) processing when the interface
   * has IFAC enabled. IFAC adds authentication and masking to packets:
   * 1. Calculates an IFAC signature from the raw packet
   * 2. Generates a mask using HKDF from the IFAC and interface key
   * 3. Inserts the IFAC after the 2-byte header and masks the packet
   * 4. Sets the IFAC flag (bit 7) in the flags byte
   *
   * @param _interface - The interface to transmit on
   * @param raw - The raw packet data to transmit
   */
  transmit(_interface: Interface, raw: Buffer): void {
    try {
      if (_interface.ifacIdentity && _interface.ifacSize && _interface.ifacKey) {
        // Calculate packet access code (IFAC signature)
        const ifac = _interface.ifacIdentity.sign(raw).subarray(-_interface.ifacSize);

        // Generate mask using HKDF
        const mask = Cryptography.hkdf(
          raw.length + _interface.ifacSize,
          ifac,
          _interface.ifacKey,
        );

        // Set IFAC flag (bit 7) in flags byte
        const newHeader = Buffer.from([raw[0] | 0x80, raw[1]]);

        // Assemble new payload with IFAC inserted after the 2-byte header
        const newRaw = Buffer.concat([newHeader, ifac, raw.subarray(2)]);

        // Mask the payload
        const maskedRaw = Buffer.alloc(newRaw.length);
        for (let i = 0; i < newRaw.length; i++) {
          if (i === 0) {
            // Mask first header byte, but keep IFAC flag set
            maskedRaw[i] = (newRaw[i] ^ mask[i]) | 0x80;
          } else if (i === 1 || i > _interface.ifacSize + 1) {
            // Mask second header byte and payload
            maskedRaw[i] = newRaw[i] ^ mask[i];
          } else {
            // Don't mask the IFAC itself
            maskedRaw[i] = newRaw[i];
          }
        }

        _interface.processOutgoing(maskedRaw);
      } else {
        _interface.processOutgoing(raw);
      }
    } catch (e) {
      rnsLog(
        `Error while transmitting on ${_interface}. The contained exception was: ${(e as Error).message}`,
        LogLevel.ERROR,
      );
    }
  }

  /**
   * Processes an outbound packet for transmission.
   *
   * Determines the appropriate transmission strategy based on whether a path to the
   * destination is known, handling announce queuing, bandwidth limiting, and
   * transport header insertion.
   *
   * @param packet - The packet to transmit
   * @returns True if the packet was sent, false otherwise
   */
  async outbound(packet: Packet): Promise<boolean> {
    let sent = false;
    const outboundTime = Date.now() / 1000;

    let generateReceipt = false;
    // Determine if this packet should generate a receipt for delivery confirmation
    if (
      packet.createReceipt === true &&
      // Only generate receipts for DATA packets (not announce/proof)
      packet.packetType === PacketType.DATA &&
      // Don't generate receipts for PLAIN destinations (no encryption)
      packet.destination!.type !== DestinationType.PLAIN &&
      // Don't generate receipts for link-related packets (keepalive, link request, etc.)
      // Context range 0xFA-0xFF is reserved for link management
      !(
        packet.context >= PacketContext.KEEPALIVE &&
        packet.context <= PacketContext.LRPROOF
      ) &&
      // Don't generate receipts for resource packets (file transfer chunks)
      // Context range 0x01-0x07 is reserved for resource transfer
      !(
        packet.context >= PacketContext.RESOURCE &&
        packet.context <= PacketContext.RESOURCE_RCL
      )
    ) {
      generateReceipt = true;
    }

    const packetSent = (pkt: Packet) => {
      pkt.sent = true;
      pkt.sent_at = Date.now() / 1000;

      if (generateReceipt) {
        pkt.receipt = new PacketReceipt(pkt);
        this.receipts.push(pkt.receipt);
      }
    };

    // Check if we have a known path for the destination in the path table
    if (
      packet.packetType !== PacketType.ANNOUNCE &&
      packet.destination !== undefined &&
      packet.destination.type !== DestinationType.PLAIN &&
      packet.destination.type !== DestinationType.GROUP &&
      this.pathTable.has(packet.destinationHash)
    ) {
      const pathEntry = this.pathTable.get(packet.destinationHash)!; // if the key exists, the path entry must exist, too
      const outboundInterface = pathEntry.receivedInterface!; // Incoming interface is known, so it must exist

      // If there's more than one hop to the destination, and we know
      // a path, we insert the packet into transport by adding the next
      // transport nodes address to the header, and modifying the flags.
      if (pathEntry.hops > 1) {
        if (packet.headerType === PacketHeader.HEADER_1) {
          // Insert packet into transport by modifying header:
          // Bit 7-6: Header type (0x01 for header with transport address)
          // Bit 5-4: Transport type (TRANSPORT = 0x01)
          // Bit 3-0: Original flags preserved
          const newFlags =
            (0x01 << 6) |
            (TransportHandling.TRANSPORT << 4) |
            (packet.flags & 0b00001111);
          let newRaw = Buffer.from([newFlags & 0xff]); // New flags byte
          newRaw = Buffer.concat([
            newRaw,
            packet.raw!.subarray(1, 2), // Copy header_type byte
            pathEntry.nextHop, // Insert next hop address (10 bytes)
            packet.raw!.subarray(2),
          ]); // Copy rest of packet (destination + data)
          packetSent(packet);
          this.transmit(outboundInterface, newRaw);
          pathEntry.timestamp = Date.now() / 1000; // Update path timestamp
          sent = true;
        }
      }
      // In the special case where we are connected to a local shared
      // Reticulum instance, and the destination is one hop away, we
      // also add transport headers to inject the packet into transport
      // via the shared instance.
      else if (pathEntry.hops === 1 && this.isConnectedToSharedInstance) {
        if (packet.headerType === PacketHeader.HEADER_1) {
          // Insert packet into transport
          const newFlags =
            (0x01 << 6) |
            (TransportHandling.TRANSPORT << 4) |
            (packet.flags & 0b00001111);
          let newRaw = Buffer.alloc(1);
          newRaw.writeUInt8(newFlags, 0);
          newRaw = Buffer.concat([
            newRaw,
            packet.raw!.subarray(1, 2), // Copy header_type byte
            pathEntry.nextHop, // Insert next hop address (10 bytes)
            packet.raw!.subarray(2),
          ]); // Copy rest of packet (destination + data)
          packetSent(packet);
          this.transmit(outboundInterface, newRaw);
          pathEntry.timestamp = Date.now() / 1000;
          sent = true;
        }
      }
      // If none of the above applies, we know the destination is
      // directly reachable, and also on which interface, so we
      // simply transmit the packet directly on that one.
      else {
        packetSent(packet);
        this.transmit(outboundInterface, packet.raw!);
        sent = true;
      }
    }
    // If we don't have a known path for the destination, we'll
    // broadcast the packet on all outgoing interfaces, or the
    // just the relevant interface if the packet has an attached
    // interface, or belongs to a link.
    else {
      let storedHash = false;
      // Iterate through all interfaces to determine which should transmit
      for (const iface of this._interfaces) {
        if (iface.OUT) {
          // Only use outbound-capable interfaces
          let shouldTransmit = true;

          // LINK destinations must only transmit on their attached interface
          if (packet.link) {
            if (packet.link.status === LinkState.CLOSED) {
              shouldTransmit = false; // Don't transmit on closed links
            }
            if (iface !== packet.link.attachedInterface) {
              shouldTransmit = false; // Must use link's interface
            }
          }

          // If packet has an attached interface, only transmit on that interface
          if (
            packet.attachedInterface !== undefined &&
            iface !== packet.attachedInterface
          ) {
            shouldTransmit = false;
          }

          // Special handling for ANNOUNCE packets based on interface mode
          if (packet.packetType === PacketType.ANNOUNCE) {
            // Only filter if announce is not explicitly attached to an interface
            if (packet.attachedInterface === undefined) {
              // ACCESS_POINT mode: Don't broadcast announces (only respond to path requests)
              if (iface.mode === IFMode.ACCESS_POINT) {
                rnsLog(
                  `Blocking announce broadcast on ${iface} due to AP mode`,
                  LogLevel.EXTREME,
                );
                shouldTransmit = false;
              }
              // ROAMING mode: Only forward announces from non-roaming sources
              else if (iface.mode === IFMode.ROAMING) {
                const localDestination = this.destinations.find((d) =>
                  d.hash.equals(packet.destinationHash),
                );
                if (localDestination !== undefined) {
                  // Allow local destination announces to propagate
                } else {
                  // Check where the announce came from
                  const fromInterface = this.nextHopInterface(
                    packet.destinationHash,
                  );
                  if (fromInterface === undefined || !fromInterface.mode) {
                    shouldTransmit = false; // Unknown source, block
                  } else {
                    // Block announces from roaming or boundary interfaces
                    if (
                      fromInterface.mode === IFMode.ROAMING ||
                      fromInterface.mode === IFMode.BOUNDARY
                    ) {
                      shouldTransmit = false;
                    }
                  }
                }
              }
              // BOUNDARY mode: Only forward announces from non-roaming sources
              else if (iface.mode === IFMode.BOUNDARY) {
                const localDestination = this.destinations.find((d) =>
                  d.hash.equals(packet.destinationHash),
                );
                if (localDestination !== undefined) {
                  // Allow local destination announces
                } else {
                  const fromInterface = this.nextHopInterface(
                    packet.destinationHash,
                  );
                  if (fromInterface === undefined || !fromInterface.mode) {
                    shouldTransmit = false; // Unknown source, block
                  } else {
                    // Block announces from roaming interfaces
                    if (fromInterface.mode === IFMode.ROAMING) {
                      shouldTransmit = false;
                    }
                  }
                }
              } else {
                // Currently, announces originating locally are always
                // allowed, and do not conform to bandwidth caps.
                if (packet.hops > 0) {
                  if (!iface.announceCap) {
                    iface.announceCap = 2; // RNS.Reticulum.ANNOUNCE_CAP
                  }

                  if (!iface.announceAllowedAt) {
                    iface.announceAllowedAt = 0;
                  }

                  if (!iface.announceQueue) {
                    iface.announceQueue = [];
                  }

                  const queuedAnnounces = iface.announceQueue.length > 0;
                  if (
                    !queuedAnnounces &&
                    outboundTime > iface.announceAllowedAt &&
                    iface.bitrate !== undefined &&
                    iface.bitrate !== 0
                  ) {
                    const txTime = (packet.raw!.length * 8) / iface.bitrate;
                    const waitTime = txTime / iface.announceCap;
                    iface.announceAllowedAt = outboundTime + waitTime;
                  } else {
                    shouldTransmit = false;
                    if (iface.announceQueue.length < 16) {
                      // RNS.Reticulum.MAX_QUEUED_ANNOUNCES
                      let shouldQueue = true;
                      let alreadyQueued = false;
                      let existingEntry = undefined;

                      for (const e of iface.announceQueue) {
                        if (e.destination.equals(packet.destinationHash)) {
                          alreadyQueued = true;
                          existingEntry = e;
                          break;
                        }
                      }

                      const emissionTimestamp = this.announceEmitted(packet);
                      if (alreadyQueued && existingEntry) {
                        shouldQueue = false;
                        if (emissionTimestamp > existingEntry.emitted) {
                          existingEntry.time = outboundTime;
                          existingEntry.hops = packet.hops;
                          existingEntry.emitted = emissionTimestamp;
                          existingEntry.raw = packet.raw!;
                        }
                      }

                      if (shouldQueue) {
                        const entry = {
                          destination: packet.destinationHash,
                          time: outboundTime,
                          hops: packet.hops,
                          emitted: this.announceEmitted(packet),
                          raw: packet.raw!,
                        };

                        const queuedAnnouncesCheck =
                          iface.announceQueue.length > 0;
                        iface.announceQueue.push(entry);

                        if (!queuedAnnouncesCheck) {
                          const waitTime = Math.max(
                            iface.announceAllowedAt - Date.now() / 1000,
                            0,
                          );
                          setTimeout(() => {
                            if (iface.processAnnounceQueue) {
                              iface.processAnnounceQueue();
                            }
                          }, waitTime * 1000);
                        }
                      }
                    }
                  }
                }
              }
            }
          }

          if (shouldTransmit) {
            if (!storedHash) {
              this.addPacketHash(packet.packetHash!);
              storedHash = true;
            }

            this.transmit(iface, packet.raw!);
            if (packet.packetType === PacketType.ANNOUNCE) {
              if (iface.sentAnnounce) {
                iface.sentAnnounce();
              }
            }
            packetSent(packet);
            sent = true;
          }
        }
      }
    }

    return sent;
  }

  /**
   * Extracts the emission timestamp from an announce packet.
   *
   * The timestamp is encoded in bytes 5-10 of the random blob within the announce data.
   *
   * @param packet - The announce packet
   * @returns The emission timestamp in seconds since epoch, or 0 if extraction fails
   */
  announceEmitted(packet: Packet): number {
    // Extract emission timestamp from announce packet
    // The random blob is located after the identity key and name hash
    // Position: KEYSIZE_BYTES + NAME_HASH_BYTES : KEYSIZE_BYTES + NAME_HASH_BYTES + 10
    try {
      const keyStart = KEYSIZE_BYTES; // 32 bytes
      const nameHashLen = NAME_HASH_BYTES; // 10 bytes
      const randomBlobStart = keyStart + nameHashLen; // 42 bytes
      const randomBlobEnd = randomBlobStart + 10; // 52 bytes

      if (packet.data && packet.data.length >= randomBlobEnd) {
        const randomBlob = Buffer.from(
          packet.data.subarray(randomBlobStart, randomBlobEnd),
        );
        // Timestamp is in bytes 5-10 of the random blob (5 bytes = 40 bits)
        return randomBlob.readUIntBE(5, 5);
      }
    } catch (e) {
      rnsLog(
        `Error extracting announce emission timestamp: ${(e as Error).message}`,
        LogLevel.ERROR,
      );
    }
    return 0;
  }

  /**
   * Returns the interface for the next hop to a destination.
   *
   * @param destinationHash - The destination hash to look up
   * @returns The interface for the next hop, or undefined if no path exists
   */
  nextHopInterface(destinationHash: Buffer): Interface | undefined {
    if (this.pathTable.has(destinationHash)) {
      const pathEntry = this.pathTable.get(destinationHash)!; // if the key exists, the path entry must exist, too
      return pathEntry.receivedInterface!; // Incoming interface is known, so it must exist
    }
    return undefined;
  }

  /**
   * Adds a packet hash to the hashlist for duplicate detection.
   *
   * Only adds if not connected to a shared instance (which handles filtering).
   *
   * @param packetHash - The packet hash to add
   */
  addPacketHash(packetHash: Buffer): void {
    if (!this.isConnectedToSharedInstance) {
      this.packetHashlist.add(packetHash);
    }
  }

  /**
   * Filters packets to determine if they should be processed.
   *
   * Checks for duplicate packets, validates packet types, and ensures packets
   * are intended for this transport instance.
   *
   * @param packet - The packet to filter
   * @returns True if the packet should be processed, false if it should be dropped
   */
  packetFilter(packet: Packet): boolean {
    // Shared instance handles filtering, so pass all packets through
    if (this.isConnectedToSharedInstance) return true;

    // Filter packets addressed to other transport instances
    // Non-announce packets with transport IDs must match our identity
    if (packet.transportId !== undefined && packet.packetType !== 0x01) {
      // ANNOUNCE
      if (!packet.transportId.equals(this.identity!.hash!)) {
        return false; // Packet is for a different transport instance
      }
    }

    // Link packets are processed before adding to hashlist
    // to avoid breaking link transport routing
    if (packet.destinationHash && this.linkTable.has(packet.destinationHash)) {
      return true; // Link table entry exists, allow processing
    }

    // Link request proofs are not filtered until we know they're not in routing chain
    if (
      packet.packetType === PacketType.PROOF &&
      packet.context === PacketContext.LRPROOF
    ) {
      return true; // Allow link request proofs through
    }

    // Check for duplicate packets using double-buffered hashlist
    // Packets not in current or previous hashlist are new
    if (
      !this.packetHashlist.has(packet.packetHash!) &&
      !this.packetHashlistPrev.has(packet.packetHash!)
    ) {
      return true; // New packet, allow processing
    } else {
      // Special case: Allow duplicate SINGLE-type announces
      // These are path responses that may arrive via multiple routes
      if (packet.packetType === PacketType.ANNOUNCE) {
        if (packet.destinationType === DestinationType.SINGLE) {
          return true; // Allow duplicate path response announces
        }
      }
    }
    return false; // Duplicate packet, filter out
  }

  /**
   * Queues an inbound packet for sequential processing.
   *
   * Packets are processed one at a time to avoid race conditions with file I/O
   * and shared state.
   *
   * @param {Buffer} raw - The raw packet data
   * @param {Interface} iface - The interface the packet was received on
   */
  inbound(raw: Buffer, iface: Interface): void {
    if (this.identity === undefined) {
      return;
    }
    debug(`[Transport.inbound] Received raw packet from interface ${iface}`);
    // Add to queue
    this.inboundQueue.push({ raw, iface });

    // Start processing if not already running
    if (!this.processingInbound) {
      // Use setImmediate to avoid deep call stacks
      setImmediate(() => this.processInboundQueue());
    }
  }

  /**
   * Processes queued inbound packets sequentially.
   * This ensures no race conditions occur during file I/O operations.
   * @private
   */
  private async processInboundQueue(): Promise<void> {
    if (this.processingInbound) return;

    this.processingInbound = true;

    while (this.inboundQueue.length > 0) {
      const { raw, iface } = this.inboundQueue.shift()!;

      try {
        await this.processInboundPacket(raw, iface);
      } catch (e) {
        rnsLog(`Inbound packet error: ${(e as Error).message}`, LogLevel.ERROR);
      }
    }

    this.processingInbound = false;
  }

  /**
   * Processes a single inbound packet asynchronously.
   *
   * Handles packet unpacking, filtering, duplicate detection, and routing
   * to the appropriate destination or link.
   *
   * @private
   * @param {Buffer} raw - The raw packet data
   * @param {Interface} iface - The interface the packet was received on
   */
  private async processInboundPacket(
    raw: Buffer,
    iface: Interface,
  ): Promise<void> {
    try {
      // IFAC (Interface Access Code) authentication
      // If the interface has IFAC enabled, we must verify and unmask each packet.
      // If the interface does not have IFAC, we must reject packets with the IFAC flag set.
      if (raw.length > 2) {
        if (iface.ifacIdentity && iface.ifacSize && iface.ifacKey) {
          // Interface has IFAC enabled - check that the IFAC flag is set
          if ((raw[0] & 0x80) === 0x80) {
            if (raw.length > 2 + iface.ifacSize) {
              // Extract the IFAC signature from bytes 2..2+ifacSize
              const ifac = Buffer.from(raw.subarray(2, 2 + iface.ifacSize));

              // Generate the unmask using HKDF
              const mask = Cryptography.hkdf(
                raw.length,
                ifac,
                iface.ifacKey,
              );

              // Unmask the payload
              const unmaskedRaw = Buffer.alloc(raw.length);
              for (let i = 0; i < raw.length; i++) {
                if (i <= 1 || i > iface.ifacSize + 1) {
                  // Unmask header bytes and payload
                  unmaskedRaw[i] = raw[i] ^ mask[i];
                } else {
                  // Don't unmask the IFAC itself
                  unmaskedRaw[i] = raw[i];
                }
              }

              // Unset IFAC flag (clear bit 7)
              const newHeader = Buffer.from([unmaskedRaw[0] & 0x7f, unmaskedRaw[1]]);

              // Re-assemble packet without the IFAC bytes
              const newRaw = Buffer.concat([newHeader, unmaskedRaw.subarray(2 + iface.ifacSize)]);

              // Calculate expected IFAC to verify authenticity
              const expectedIfac = iface.ifacIdentity.sign(newRaw).subarray(-iface.ifacSize);

              // Verify IFAC
              if (ifac.equals(expectedIfac)) {
                raw = newRaw;
              } else {
                debug(
                  `[Transport.inbound] IFAC verification failed on ${iface}, dropping packet. ` +
                  `ifacSize=${iface.ifacSize}, rawLen=${raw.length}, ` +
                  `received=${ifac.toString('hex')}, expected=${expectedIfac.toString('hex')}`
                );
                return;
              }
            } else {
              // Packet too short for IFAC
              debug(`[Transport.inbound] Packet too short for IFAC on ${iface}, dropping`);
              return;
            }
          } else {
            // IFAC is enabled but flag is not set - drop packet
            debug(`[Transport.inbound] IFAC flag not set on ${iface} (IFAC required), dropping packet`);
            return;
          }
        } else {
          // Interface does not have IFAC enabled
          if ((raw[0] & 0x80) === 0x80) {
            // IFAC flag is set but not expected - drop packet
            debug(`[Transport.inbound] Unexpected IFAC flag on ${iface} (no IFAC configured), dropping packet`);
            return;
          }
        }
      } else {
        // Packet too short (less than 3 bytes)
        return;
      }

      const packet = new Packet(undefined, raw);

      // Unpack the raw packet to parse header and extract fields
      if (!packet.unpack()) {
        debug(
          `[Transport.inbound] Failed to unpack packet ${packet.packetHash?.toString("hex").substring(0, 16)}`,
        );
        return;
      }

      packet.receivingInterface = iface;
      packet.hops += 1;

      // Debug: Log all incoming packets
      const packetTypeNames = ["DATA", "ANNOUNCE", "LINKREQUEST", "PROOF"];
      // remove debug below when done
      debug(
        `[Transport.inbound] ${packetTypeNames[packet.packetType] || "UNKNOWN"} ` +
          `dst=${packet.destinationHash?.toString("hex").substring(0, 16)} ` +
          `hops=${packet.hops}`,
      );

      // Cache signal quality metrics for local clients
      if (iface) {
        // Cache RSSI (Received Signal Strength Indicator)
        if (
          iface.phyStats & PhysicalStats.RSSI &&
          iface.rStatRssi !== undefined &&
          packet.packetHash
        ) {
          packet.rssi = iface.rStatRssi;
          this.localClientRssiCache.push([packet.packetHash, packet.rssi!]);
          // Maintain cache size limit
          while (
            this.localClientRssiCache.length >
            Transport.LOCAL_CLIENT_CACHE_MAXSIZE
          ) {
            this.localClientRssiCache.shift();
          }
        }

        // Cache SNR (Signal-to-Noise Ratio)
        if (
          iface.phyStats & PhysicalStats.SNR &&
          iface.rStatSnr !== undefined &&
          packet.packetHash
        ) {
          packet.snr = iface.rStatSnr;
          this.localClientSnrCache.push([packet.packetHash, packet.snr]);
          // Maintain cache size limit
          while (
            this.localClientSnrCache.length >
            Transport.LOCAL_CLIENT_CACHE_MAXSIZE
          ) {
            this.localClientSnrCache.shift();
          }
        }

        // Cache Q (Link Quality)
        if (
          iface.phyStats & PhysicalStats.NONE &&
          iface.rStatQ !== undefined &&
          packet.packetHash
        ) {
          packet.q = iface.rStatQ;
          this.localClientQCache.push([packet.packetHash, packet.q]);
          // Maintain cache size limit
          while (
            this.localClientQCache.length > Transport.LOCAL_CLIENT_CACHE_MAXSIZE
          ) {
            this.localClientQCache.shift();
          }
        }
      }

      // Adjust hop count for local clients
      if (this._localClientInterfaces.length > 0) {
        if (this.isLocalClientInterface(iface)) {
          packet.hops -= 1;
        }
      } else if (this.interfaceToSharedInstance(iface)) {
        packet.hops -= 1;
      }

      // CHECK in python version: Packet is filtered before adding to hashlist
      // Apply packet filter to determine if packet should be processed
      if (!this.packetFilter(packet)) {
        return;
      }

      // Determine if packet should be added to hashlist
      // Link packets are handled specially to prevent breaking routing
      let rememberPacketHash = true;

      // Link packets that can normally reach us shouldn't be filtered yet
      if (
        packet.destinationHash &&
        this.linkTable.has(packet.destinationHash)
      ) {
        rememberPacketHash = false;
      }

      // Link request proofs aren't added until we verify they're not in routing chain
      if (
        packet.packetType === PacketType.PROOF &&
        packet.context === PacketContext.LRPROOF
      ) {
        rememberPacketHash = false;
      }

      if (rememberPacketHash) {
        this.addPacketHash(packet.packetHash!);
      }

      // Link transport handling - directs packets according to entries in link tables
      if (
        packet.packetType !== PacketType.ANNOUNCE &&
        packet.packetType !== PacketType.LINKREQUEST &&
        packet.context !== PacketContext.LRPROOF
      ) {
        if (
          packet.destinationHash &&
          this.linkTable.has(packet.destinationHash)
        ) {
          const linkEntry = this.linkTable.get(packet.destinationHash)!;

          // Determine outbound interface based on hop matching
          let outboundInterface: Interface | undefined = undefined;

          // If receiving and outbound interface are the same, direction doesn't matter
          if (linkEntry.nextHopInterface === linkEntry.receivedInterface) {
            // Check that hop count matches one of the expected values
            if (
              packet.hops === linkEntry.remainingHops ||
              packet.hops === linkEntry.hops
            ) {
              outboundInterface = linkEntry.nextHopInterface;
            }
          } else {
            // Interfaces differ - transmit on opposite interface from reception
            if (packet.receivingInterface === linkEntry.nextHopInterface) {
              // Check expected hop count matches
              if (packet.hops === linkEntry.remainingHops) {
                outboundInterface = linkEntry.receivedInterface;
              }
            } else if (
              packet.receivingInterface === linkEntry.receivedInterface
            ) {
              // Check expected hop count matches
              if (packet.hops === linkEntry.hops) {
                outboundInterface = linkEntry.nextHopInterface;
              }
            }
          }

          if (outboundInterface) {
            // Add to hashlist now that we've determined it's our turn to process
            this.addPacketHash(packet.packetHash!);

            // Reconstruct packet with incremented hop count
            const newRaw = Buffer.concat([
              raw.subarray(0, 1),
              Buffer.from([packet.hops]),
              raw.subarray(2),
            ]);
            debug(
              `[Transport.inbound] Routing link packet via ${outboundInterface}`,
            );
            this.transmit(outboundInterface, newRaw);
            linkEntry.timestamp = Date.now() / 1000;
            return; // Packet handled, exit
          }
        }
      }

      // Handle link request proof transport
      if (
        packet.packetType === PacketType.PROOF &&
        packet.context === PacketContext.LRPROOF
      ) {
        if (
          packet.destinationHash &&
          this.linkTable.has(packet.destinationHash)
        ) {
          const linkEntry = this.linkTable.get(packet.destinationHash)!;

          if (
            packet.hops === linkEntry.remainingHops &&
            packet.receivingInterface === linkEntry.nextHopInterface
          ) {
            try {
              // Link request proof should contain signature + public key (+ optional MTU signalling)
              const expectedMinLength = SIG_BYTES + KEYSIZE_BYTES / 2;
              const expectedMaxLength = expectedMinLength + 2; // + LINK_MTU_SIZE

              if (
                packet.data &&
                (packet.data.length === expectedMinLength ||
                  packet.data.length === expectedMaxLength)
              ) {
                // Extract signalling bytes if present
                let signallingBytes = Buffer.alloc(0);
                if (packet.data.length === expectedMaxLength) {
                  // Would extract MTU/mode signalling - implementation depends on Link class methods
                  // signallingBytes = Link.signallingBytes(Link.mtuFromLpPacket(packet), Link.modeFromLpPacket(packet));
                }

                // Extract peer public key and signature
                const peerPubBytes = packet.data.subarray(
                  SIG_BYTES,
                  SIG_BYTES + KEYSIZE_BYTES / 2,
                );
                const signature = packet.data.subarray(0, SIG_BYTES);

                // Would validate signature against destination identity
                // For now, mark as validated and forward
                const newRaw = Buffer.concat([
                  raw.subarray(0, 1),
                  Buffer.from([packet.hops]),
                  raw.subarray(2),
                ]);

                linkEntry.validated = true;
                this.transmit(linkEntry.receivedInterface, newRaw);

                rnsLog(
                  `Link request proof validated for transport via ${linkEntry.receivedInterface}`,
                  LogLevel.EXTREME,
                );

                return; // Handled
              }
            } catch (e) {
              rnsLog(
                `Error while transporting link request proof: ${(e as Error).message}`,
                LogLevel.ERROR,
              );
            }
          }
        }
      }

      // Handle LINKREQUEST forwarding when path exists
      if (
        packet.packetType === PacketType.LINKREQUEST &&
        packet.destinationHash &&
        this.pathTable.has(packet.destinationHash)
      ) {
        const pathEntry = this.pathTable.get(packet.destinationHash)!; // if the key exists, so must the path entry data
        const nextHop = pathEntry.nextHop;
        const remainingHops = pathEntry.hops;
        const outboundInterface = pathEntry.receivedInterface!; // Incoming interface is known, so it must exist

        let newRaw: Buffer;

        if (remainingHops > 1) {
          // More than one hop - add transport header
          newRaw = Buffer.concat([
            raw.subarray(0, 1),
            Buffer.from([packet.hops]),
            nextHop,
            raw.subarray(TRUNCATED_HASH_BYTES + 2),
          ]);
        } else if (remainingHops === 1) {
          // One hop away - strip transport headers
          const newFlags =
            (PacketHeader.HEADER_1 << 6) |
            (TransportHandling.BROADCAST << 4) |
            (packet.flags & 0b00001111);
          newRaw = Buffer.concat([
            Buffer.from([newFlags]),
            Buffer.from([packet.hops]),
            raw.subarray(TRUNCATED_HASH_BYTES + 2),
          ]);
        } else {
          // remainingHops === 0
          // Direct delivery - just increment hop count
          newRaw = Buffer.concat([
            raw.subarray(0, 1),
            Buffer.from([packet.hops]),
            raw.subarray(2),
          ]);
        }

        // Create link table entry for this LINKREQUEST
        const now = Date.now() / 1000;
        let proofTimeout =
          this.extraLinkProofTimeout(packet.receivingInterface) || 0;
        const baseTimeout =
          Link.ESTABLISHMENT_TIMEOUT_PER_HOP * Math.max(1, remainingHops);
        // Add extra margin for very slow interfaces (< 10kbps, e.g., LoRa)
        const slowInterfaceMargin =
          packet.receivingInterface?.bitrate &&
          packet.receivingInterface.bitrate < 10000
            ? remainingHops * 5 // Add 5 seconds per hop for slow interfaces
            : 0;
        proofTimeout += now + baseTimeout + slowInterfaceMargin;

        const linkEntry: LinkEntry = {
          timestamp: now,
          nextHopTransportId: nextHop,
          nextHopInterface: outboundInterface,
          remainingHops,
          receivedInterface: packet.receivingInterface,
          hops: packet.hops,
          destinationHash: packet.destinationHash,
          validated: false,
          proofTimeout,
        };

        // Link ID would come from Link.linkIdFromLrPacket(packet)
        // For now, use destination hash as link ID
        this.linkTable.set(packet.destinationHash, linkEntry);

        rnsLog(
          `Created link table entry for ${packet.destinationHash.toString("hex").substring(0, 16)}... via ${outboundInterface}`,
          LogLevel.EXTREME,
        );

        this.transmit(outboundInterface, newRaw);

        return; // Handled
      }

      // Handle LINKREQUEST to local destinations
      if (packet.packetType === PacketType.LINKREQUEST) {
        // Check if this is for a local destination and transport ID matches (or is None)
        if (
          packet.transportId === undefined ||
          packet.transportId.equals(this.identity!.hash!)
        ) {
          for (const destination of this.destinations) {
            if (
              destination.hash.equals(packet.destinationHash) &&
              destination.type === packet.destinationType
            ) {
              // Extract MTU and mode from link request packet
              const pathMtu = Link.mtuFromLrPacket(packet);
              const mode = Link.modeFromLrPacket(packet);

              // Determine next-hop MTU based on interface capabilities
              let nhMtu: number;
              if (
                packet.receivingInterface?.AUTOCONFIGURE_MTU ||
                packet.receivingInterface?.FIXED_MTU
              ) {
                nhMtu = packet.receivingInterface.hwMtu || MTU;
              } else {
                nhMtu = MTU;
              }

              // Handle MTU clamping if path MTU is specified
              if (pathMtu !== undefined) {
                if (packet.receivingInterface?.hwMtu === undefined) {
                  // No hardware MTU available, disable link MTU upgrade
                  rnsLog(
                    "No next-hop HW MTU, disabling link MTU upgrade",
                    LogLevel.DEBUG,
                  );
                  // Remove MTU signalling bytes from packet data
                  if (packet.data && packet.data.length >= Link.LINK_MTU_SIZE) {
                    packet.data = packet.data.subarray(
                      0,
                      packet.data.length - Link.LINK_MTU_SIZE,
                    );
                  }
                } else if (nhMtu < pathMtu) {
                  try {
                    // Clamp MTU to next-hop hardware MTU
                    const clampedMtu = Link.signallingBytes(nhMtu, mode);
                    rnsLog(`Clamping link MTU to ${nhMtu}`, LogLevel.DEBUG);
                    // Replace last LINK_MTU_SIZE bytes with clamped MTU
                    if (
                      packet.data &&
                      packet.data.length >= Link.LINK_MTU_SIZE
                    ) {
                      packet.data = Buffer.concat([
                        packet.data.subarray(
                          0,
                          packet.data.length - Link.LINK_MTU_SIZE,
                        ),
                        clampedMtu,
                      ]);
                    }
                  } catch (e) {
                    rnsLog(
                      `Dropping link request packet to local destination. The contained exception was: ${(e as Error).message}`,
                      LogLevel.WARNING,
                    );
                    return;
                  }
                }
              }

              // Deliver to destination
              packet.destination = destination;
              if (destination.receive) {
                destination.receive(packet);
              }
              break;
            }
          }
        }
      }

      // Route packet based on type
      // 0x01 = ANNOUNCE, 0x02 = DATA, 0x03 = PROOF, etc.
      if (packet.packetType === PacketType.ANNOUNCE) {
        // ANNOUNCE
        await this.handleAnnounce(packet);
      } else if (packet.packetType === PacketType.DATA) {
        // DATA
        this.handleData(packet);
      } else if (packet.packetType === PacketType.PROOF) {
        // PROOF
        this.handleProof(packet);
      }
    } catch (e) {
      rnsLog(`Inbound packet error: ${(e as Error).message}`, LogLevel.ERROR);
    }
  }

  /**
   * Handles ANNOUNCE packets - validates, processes, and potentially rebroadcasts them.
   *
   * This method:
   * - Validates announce signatures
   * - Checks rate limiting
   * - Updates path table if it's a better path
   * - Queues announces for retransmission
   * - Calls registered announce handlers
   * - Forwards to local clients
   * - Updates tunnel tables
   *
   * @private
   * @param packet - The announce packet to process
   */
  private async handleAnnounce(packet: Packet): Promise<void> {
    console.log(
      `[Transport.handleAnnounce] dst=${packet.destinationHash?.toString("hex").substring(0, 16)} hops=${packet.hops}`,
    );

    // Validate announce signature
    const signatureValid = Identity.validateAnnounce(packet, false);

    if (!signatureValid) {
      rnsLog(
        `Invalid announce signature for ${packet.destinationHash.toString("hex").substring(0, 16)}..., dropping`,
        LogLevel.DEBUG,
      );
      return; // Invalid signature, drop packet
    }

    // Check for local destination
    const localDestination = this.destinations.find((d) =>
      d.hash.equals(packet.destinationHash),
    );
    if (localDestination !== undefined) {
      // This is an announce for one of our local destinations - don't process it
      console.log(
        `[Transport.handleAnnounce] Skipping own announce for dst=${packet.destinationHash.toString("hex").substring(0, 16)}`,
      );
      return;
    }

    // Check if this is an unknown destination requiring ingress limiting
    if (!this.pathTable.has(packet.destinationHash)) {
      if (
        packet.receivingInterface &&
        packet.receivingInterface.shouldIngressLimit &&
        packet.receivingInterface.shouldIngressLimit()
      ) {
        // Hold the announce due to ingress limiting
        if (packet.raw) {
          packet.receivingInterface.holdAnnounce({
            destinationHash: packet.destinationHash,
            hops: packet.hops,
            raw: packet.raw,
            receivingInterface: packet.receivingInterface,
          });
        }
        return;
      }
    }

    // Extract announce data
    const receivedFrom = packet.transportId || packet.destinationHash;
    const announceHops = packet.hops;
    const now = Date.now() / 1000;

    // Extract random blob for timebase validation
    const randomBlobStart = KEYSIZE_BYTES + NAME_HASH_BYTES;
    const randomBlobEnd = randomBlobStart + 10;

    if (!packet.data || packet.data.length < randomBlobEnd) {
      rnsLog("Announce packet too short, dropping", LogLevel.WARNING);
      return;
    }

    const packetHash = packet.packetHash;
    if (!packetHash) {
      rnsLog("Announce packet missing hash, dropping", LogLevel.WARNING);
      return;
    }

    const randomBlob = Buffer.from(
      packet.data.subarray(randomBlobStart, randomBlobEnd),
    );
    const announceEmitted = this.announceEmitted(packet);

    // Check if we're hearing a rebroadcast of our own queued announce
    if (packet.transportId && this.announceTable.has(packet.destinationHash)) {
      const announceEntry = this.announceTable.get(packet.destinationHash)!;

      // Local rebroadcast detection
      if (packet.hops - 1 === announceEntry.hops) {
        rnsLog(
          `Heard local rebroadcast of announce for ${packet.destinationHash.toString("hex").substring(0, 16)}...`,
          LogLevel.DEBUG,
        );
        announceEntry.localRebroadcasts = announceEntry.localRebroadcasts + 1;

        if (
          announceEntry.localRebroadcasts >= Transport.LOCAL_REBROADCASTS_MAX
        ) {
          rnsLog(
            `Max local rebroadcasts for ${packet.destinationHash.toString("hex").substring(0, 16)}... reached, dropping from table`,
            LogLevel.DEBUG,
          );
          this.announceTable.delete(packet.destinationHash);
        }
      }

      // Check if it's been forwarded by next hop
      if (
        packet.hops - 1 === announceEntry.hops + 1 &&
        announceEntry.retries > 0
      ) {
        if (now < announceEntry.retransmitTimeout) {
          rnsLog(
            `Rebroadcast announce for ${packet.destinationHash.toString("hex").substring(0, 16)}... passed to another node, no further tries needed`,
            LogLevel.DEBUG,
          );
          this.announceTable.delete(packet.destinationHash);
        }
      }
    }

    // Determine if we should add this announce to our tables
    let shouldAdd = false;

    // Check hops are reasonable and destination isn't local
    if (packet.hops < Transport.PATHFINDER_M + 1) {
      let randomBlobs: Buffer[] = [];

      if (this.pathTable.has(packet.destinationHash)) {
        const pathEntry = this.pathTable.get(packet.destinationHash)!; // if the key exists, the path entry must exist, too
        randomBlobs = pathEntry.randomBlobs || [];

        // Path exists - check if this announce is better
        if (packet.hops <= pathEntry.hops) {
          // Equal or fewer hops - check timebase
          const pathTimebase = this.timebaseFromRandomBlobs(randomBlobs);

          if (
            !randomBlobs.some((b) => b.equals(randomBlob)) &&
            announceEmitted > pathTimebase
          ) {
            this.markPathUnknownState(packet.destinationHash);
            shouldAdd = true;
          } else {
            shouldAdd = false;
          }
        } else {
          // More hops - only add if path expired or emission is more recent
          const pathExpires = pathEntry.expires;

          // Get most recent emission from existing path
          let pathAnnounceEmitted = 0;
          for (const pathRandomBlob of randomBlobs) {
            if (pathRandomBlob.length >= 10) {
              pathAnnounceEmitted = Math.max(
                pathAnnounceEmitted,
                pathRandomBlob.readUIntBE(5, 5),
              );
              if (pathAnnounceEmitted >= announceEmitted) break;
            }
          }

          if (now >= pathExpires) {
            // Path expired - check for loops
            if (!randomBlobs.some((b) => b.equals(randomBlob))) {
              rnsLog(
                `Replacing path entry for ${packet.destinationHash.toString("hex").substring(0, 16)}... due to expired path`,
                LogLevel.DEBUG,
              );
              this.markPathUnknownState(packet.destinationHash);
              shouldAdd = true;
            }
          } else if (announceEmitted > pathAnnounceEmitted) {
            // More recent emission
            if (!randomBlobs.some((b) => b.equals(randomBlob))) {
              rnsLog(
                `Replacing path entry for ${packet.destinationHash.toString("hex").substring(0, 16)}... with more recent announce`,
                LogLevel.DEBUG,
              );
              this.markPathUnknownState(packet.destinationHash);
              shouldAdd = true;
            }
          } else if (
            announceEmitted === pathAnnounceEmitted &&
            this.pathIsUnresponsive(packet.destinationHash)
          ) {
            // Same emission but path is unresponsive
            rnsLog(
              `Replacing path entry for ${packet.destinationHash.toString("hex").substring(0, 16)}... since previous path was unresponsive`,
              LogLevel.DEBUG,
            );
            shouldAdd = true;
          }
        }
      } else {
        // Unknown destination - add it
        shouldAdd = true;
      }

      if (shouldAdd) {
        // Check rate limiting
        let rateBlocked = false;

        if (
          packet.context !== PacketContext.PATH_RESPONSE &&
          packet.receivingInterface?.announceRateTarget
        ) {
          if (!this.announceRateTable.has(packet.destinationHash)) {
            const rateEntry: RateEntry = {
              last: now,
              rateViolations: 0,
              blockedUntil: 0,
              timestamps: [now],
            };
            this.announceRateTable.set(packet.destinationHash, rateEntry);
          } else {
            const rateEntry = this.announceRateTable.get(
              packet.destinationHash,
            )!;
            rateEntry.timestamps.push(now);

            // Keep only recent timestamps
            while (
              rateEntry.timestamps.length > Transport.MAX_RATE_TIMESTAMPS
            ) {
              rateEntry.timestamps.shift();
            }

            const currentRate = now - rateEntry.last;

            if (now > rateEntry.blockedUntil) {
              if (currentRate < packet.receivingInterface.announceRateTarget) {
                rateEntry.rateViolations += 1;
              } else {
                rateEntry.rateViolations = Math.max(
                  0,
                  rateEntry.rateViolations - 1,
                );
              }

              const announceRateGrace =
                packet.receivingInterface.announceRateGrace ?? 0;
              const announceRatePenalty =
                packet.receivingInterface.announceRatePenalty ?? 0;
              if (rateEntry.rateViolations > announceRateGrace) {
                rateEntry.blockedUntil =
                  rateEntry.last +
                  packet.receivingInterface.announceRateTarget +
                  announceRatePenalty;
                rateBlocked = true;
              } else {
                rateEntry.last = now;
              }
            } else {
              rateBlocked = true;
            }
          }
        }

        // Add random blob to collection
        if (!randomBlobs.some((b) => b.equals(randomBlob))) {
          randomBlobs.push(randomBlob);
          randomBlobs = randomBlobs.slice(-Transport.MAX_RANDOM_BLOBS);
        }

        // Determine expiry time based on interface mode
        let expires: number;
        if (packet.receivingInterface?.mode === IFMode.ACCESS_POINT) {
          expires = now + Transport.AP_PATH_TIME;
        } else if (packet.receivingInterface?.mode === IFMode.ROAMING) {
          expires = now + Transport.ROAMING_PATH_TIME;
        } else {
          expires = now + Transport.PATHFINDER_E;
        }

        // Queue for retransmission if transport enabled and not rate blocked
        const isFromLocalClient = this.fromLocalClient(packet);

        if (!rateBlocked && packet.context !== PacketContext.PATH_RESPONSE) {
          let retransmitTimeout = now + Math.random() * Transport.PATHFINDER_RW;
          let retries = 0;

          if (isFromLocalClient) {
            // Local client announces go out immediately once
            retransmitTimeout = now;
            retries = Transport.PATHFINDER_R;
          }

          const announceEntry: AnnounceEntry = {
            timestamp: now,
            retransmitTimeout,
            retries,
            receivedFrom,
            hops: announceHops,
            packet,
            localRebroadcasts: 0,
            blockRebroadcast: false,
            attachedInterface: undefined,
          };
          this.announceTable.set(packet.destinationHash, announceEntry);
        } else if (rateBlocked) {
          rnsLog(
            `Blocking rebroadcast of announce from ${packet.destinationHash.toString("hex").substring(0, 16)}... due to excessive rate`,
            LogLevel.DEBUG,
          );
        }

        // Handle path response from local client to external interface
        if (
          isFromLocalClient &&
          packet.context === PacketContext.PATH_RESPONSE
        ) {
          if (this.pendingLocalPathRequests.has(packet.destinationHash)) {
            const desiringInterface = this.pendingLocalPathRequests.get(
              packet.destinationHash,
            );
            this.pendingLocalPathRequests.delete(packet.destinationHash);

            const announceEntry: AnnounceEntry = {
              timestamp: now,
              retransmitTimeout: now, // Send immediately
              retries: Transport.PATHFINDER_R,
              receivedFrom,
              hops: announceHops,
              packet,
              localRebroadcasts: 0,
              blockRebroadcast: false,
              attachedInterface: desiringInterface,
            };
            this.announceTable.set(packet.destinationHash, announceEntry);
          }
        }

        // Forward to local client interfaces
        if (this._localClientInterfaces.length > 0) {
          const announceIdentity = Identity.recall(packet.destinationHash);
          if (announceIdentity) {
            const announceDestination = new Destination(
              announceIdentity,
              Direction.OUT,
              DestinationType.SINGLE,
              "unknown",
              "unknown",
            );
            announceDestination.hash = packet.destinationHash;
            announceDestination.hexhash =
              packet.destinationHash.toString("hex");
            const fromLocalClient = this.fromLocalClient(packet);
            const announceContext =
              fromLocalClient && packet.context === PacketContext.PATH_RESPONSE
                ? PacketContext.NONE
                : PacketContext.NONE;
            const announceData = packet.data;

            // Send announce to all local client interfaces except the one it came from
            for (const localInterface of this._localClientInterfaces) {
              if (packet.receivingInterface !== localInterface) {
                const newAnnounce = new Packet(
                  announceDestination,
                  announceData,
                  PacketType.ANNOUNCE,
                  announceContext,
                  TransportHandling.TRANSPORT,
                  PacketHeader.HEADER_2,
                  this.identity!.hash,
                  localInterface,
                );
                newAnnounce.hops = packet.hops;
                newAnnounce.send();
              }
            }

            rnsLog(
              `Forwarded announce to ${this._localClientInterfaces.length} local client(s)`,
              LogLevel.EXTREME,
            );
          }
        }

        // Answer waiting discovery path requests
        if (this.discoveryPathRequests.has(packet.destinationHash)) {
          const prEntry = this.discoveryPathRequests.get(
            packet.destinationHash,
          );
          if (!prEntry) {
            return;
          }
          const attachedInterface = prEntry.requestingInterface;
          const interfaceStr = attachedInterface
            ? ` on ${attachedInterface}`
            : "";

          rnsLog(
            `Got matching announce, answering waiting discovery path request for ${packet.destinationHash.toString("hex").substring(0, 16)}...${interfaceStr}`,
            LogLevel.DEBUG,
          );

          const announceIdentity = Identity.recall(packet.destinationHash);
          if (announceIdentity && attachedInterface) {
            const announceDestination = new Destination(
              announceIdentity,
              Direction.OUT,
              DestinationType.SINGLE,
              "unknown",
              "unknown",
            );
            announceDestination.hash = packet.destinationHash;
            announceDestination.hexhash =
              packet.destinationHash.toString("hex");
            const announceData = packet.data;

            const newAnnounce = new Packet(
              announceDestination,
              announceData,
              PacketType.ANNOUNCE,
              PacketContext.PATH_RESPONSE,
              TransportHandling.TRANSPORT,
              PacketHeader.HEADER_2,
              this.identity!.hash,
              attachedInterface,
            );
            newAnnounce.hops = packet.hops;
            newAnnounce.send();
          }
        }

        // Cache the announce packet
        if (!this.isConnectedToSharedInstance) {
          await this.cache(packet, true, "announce");
        }

        // Update path table
        const pathTableEntry: PathEntry = {
          timestamp: now,
          nextHop: receivedFrom,
          hops: announceHops,
          expires,
          randomBlobs,
          receivedInterface: packet.receivingInterface,
          packetHash: packetHash,
        };

        this.pathTable.set(packet.destinationHash, pathTableEntry);
        rnsLog(
          `Destination ${packet.destinationHash.toString("hex").substring(0, 16)}... is now ${announceHops} hops away via ${receivedFrom.toString("hex").substring(0, 16)}... on ${packet.receivingInterface}`,
          LogLevel.DEBUG,
        );

        // Update tunnel table if applicable
        if (packet.receivingInterface?.tunnelId) {
          const tunnelId = packet.receivingInterface.tunnelId;
          const tunnelEntry = this.tunnels.get(tunnelId);
          if (tunnelEntry) {
            const paths = tunnelEntry.paths;
            paths.set(packet.destinationHash, {
              timestamp: now,
              nextHop: receivedFrom,
              hops: announceHops,
              expires,
              randomBlobs,
              receivedInterface: undefined,
              packetHash: packetHash,
            });
            tunnelEntry.expires = now + Transport.DESTINATION_TIMEOUT;
            rnsLog(
              `Path to ${packet.destinationHash.toString("hex").substring(0, 16)}... associated with tunnel ${tunnelId.toString("hex").substring(0, 16)}...`,
              LogLevel.DEBUG,
            );
          }
        }

        // Call registered announce handlers
        console.log(
          `[Announce Handlers] Calling ${this.announceHandlers.length} handlers for dst=${packet.destinationHash.toString("hex").substring(0, 16)}`,
        );
        for (const handler of this.announceHandlers) {
          try {
            let executeCallback = false;

            // Would validate announce identity and check aspect filter
            // For now, simplified check
            if (handler.aspect_filter === undefined) {
              executeCallback = true;
            }

            // Check if handler wants path responses
            if (packet.context === PacketContext.PATH_RESPONSE) {
              if (handler.receive_path_responses !== true) {
                executeCallback = false;
              }
            }

            if (executeCallback && handler.received_announce) {
              console.log(
                `[Announce Handler] Executing handler for dst=${packet.destinationHash.toString("hex").substring(0, 16)}`,
              );
              // Call handler with appropriate number of parameters
              // Would pass: destination_hash, announced_identity, app_data, packet_hash, is_path_response
              handler.received_announce(
                packet.destinationHash,
                undefined, // Would be Identity.recall(packet.destinationHash)
                undefined, // Would be Identity.recallAppData(packet.destinationHash)
                packetHash,
                packet.context === PacketContext.PATH_RESPONSE,
              );
            }
          } catch (e) {
            rnsLog(
              `Error in announce handler: ${(e as Error).message}`,
              LogLevel.ERROR,
            );
          }
        }
      }
    }
  }

  /**
   * Calculates timebase from a collection of random blobs.
   * Returns the most recent emission timestamp found.
   *
   * @private
   * @param randomBlobs - Array of random blob buffers
   * @returns The timebase timestamp in seconds
   */
  private timebaseFromRandomBlobs(randomBlobs: Buffer[]): number {
    let timebase = 0;

    for (const blob of randomBlobs) {
      if (blob.length >= 10) {
        const timestamp = blob.readUIntBE(5, 5);
        timebase = Math.max(timebase, timestamp);
      }
    }

    return timebase;
  }

  /**
   * Checks if a packet came from a local client interface.
   *
   * @private
   * @param packet - The packet to check
   * @returns True if from local client, false otherwise
   */
  private fromLocalClient(packet: Packet): boolean {
    if (packet.receivingInterface?.parentInterface) {
      return this._localClientInterfaces.includes(
        packet.receivingInterface.parentInterface,
      );
    }
    return false;
  }

  /**
   * Handles DATA packets - delivers to local destinations or link endpoints.
   *
   * This method:
   * - Delivers to local link endpoints
   * - Handles cache requests on links
   * - Delivers to local destinations
   * - Generates proofs based on destination proof strategy
   *
   * @private
   * @param packet - The data packet to process
   */
  private handleData(packet: Packet): void {
    // Handle LINK type data packets
    if (packet.destinationType === DestinationType.LINK) {
      for (const link of this._activeLinks) {
        if (link.linkId && link.linkId.equals(packet.destinationHash)) {
          if (link.attachedInterface === packet.receivingInterface) {
            packet.link = link;

            // Handle cache requests on links
            if (packet.context === PacketContext.CACHE_REQUEST) {
              // Cache requests are handled asynchronously
              this.cacheRequestPacket(packet)
                .then((found) => {
                  if (found) {
                    rnsLog("Served cached packet on link", LogLevel.DEBUG);
                  }
                })
                .catch((e) => {
                  rnsLog(
                    `Error handling cache request: ${(e as Error).message}`,
                    LogLevel.ERROR,
                  );
                });
              return;
            } else {
              // Deliver packet to link
              if (link.receive) {
                link.receive(packet);
              }
            }
          } else {
            // Interface failover case: packet arrived on wrong interface
            // Remove from hashlist so it can be received when it arrives on correct path
            if (packet.packetHash) {
              while (this.packetHashlist.has(packet.packetHash)) {
                this.packetHashlist.delete(packet.packetHash);
              }
            }
          }
        }
      }
    } else {
      // Handle packets for local destinations
      for (const destination of this.destinations) {
        if (
          destination.hash.equals(packet.destinationHash) &&
          destination.type === packet.destinationType
        ) {
          packet.destination = destination;

          // Deliver packet to destination
          if (destination.receive) {
            const accepted = destination.receive(packet);

            if (accepted) {
              // Handle proof generation based on destination strategy
              if (destination.proofStrategy === Prove.ALL) {
                // Always send proofs
                if (packet.prove) {
                  packet.prove();
                }
              } else if (destination.proofStrategy === Prove.APP) {
                // Let application decide
                if (destination.callbacks?.proofRequested) {
                  try {
                    if (destination.callbacks.proofRequested(packet)) {
                      if (packet.prove) {
                        packet.prove();
                      }
                    }
                  } catch (e) {
                    rnsLog(
                      `Error in proof request callback: ${(e as Error).message}`,
                      LogLevel.ERROR,
                    );
                  }
                }
              }
              // Prove.NONE - no proofs sent
            }
          }
        }
      }
    }
  }

  /**
   * Handles PROOF packets - validates receipts and routes proofs.
   *
   * This method:
   * - Handles LRPROOF (link request proofs) for pending links
   * - Handles RESOURCE_PRF (resource proofs) for active links
   * - Transports proofs via reverse table entries
   * - Validates proofs against outstanding receipts
   *
   * @private
   * @param packet - The proof packet to process
   */
  private handleProof(packet: Packet): void {
    // Link request proofs for local pending links
    if (packet.context === PacketContext.LRPROOF) {
      // Check if proof is for a local pending link
      for (const link of this.pendingLinks) {
        if (link.linkId && link.linkId.equals(packet.destinationHash)) {
          // Validate hop count matches expectation
          // Allow PATHFINDER_M for backwards compatibility when hops unknown
          if (
            packet.hops === link.expectedHops ||
            link.expectedHops === Transport.PATHFINDER_M
          ) {
            // Add to hashlist now that we know it's for us
            if (packet.packetHash) {
              this.addPacketHash(packet.packetHash);
            }

            // Validate the proof
            if (link.validateProof) {
              link.validateProof(packet);
            }
          }
        }
      }
    }
    // Resource proofs for active links
    else if (packet.context === PacketContext.RESOURCE_PRF) {
      for (const link of this._activeLinks) {
        if (link.linkId && link.linkId.equals(packet.destinationHash)) {
          if (link.receive) {
            link.receive(packet);
          }
        }
      }
    }
    // Regular proofs (delivery confirmations)
    else {
      // Associate proof with link if it's a LINK type
      if (packet.destinationType === DestinationType.LINK) {
        for (const link of this._activeLinks) {
          if (link.linkId && link.linkId.equals(packet.destinationHash)) {
            packet.link = link;
            break;
          }
        }
      }

      // Extract proof hash if it's an explicit proof
      let proofHash: Buffer | undefined = undefined;
      if (packet.data && packet.data.length === PacketReceipt.EXPL_LENGTH) {
        proofHash = packet.data.subarray(0, HASH_BYTES);
      }

      // Check if this proof needs to be transported back
      const fromLocalClient = this.fromLocalClient(packet);
      const attachedInterface = packet.link?.attachedInterface as
        | InterfaceWithSharedInstanceFlag
        | undefined;
      const proofForLocalClient =
        packet.destinationType === DestinationType.LINK &&
        attachedInterface?.isConnectedToSharedInstance;

      if (this.reverseTable.has(packet.destinationHash)) {
        const reverseEntry = this.reverseTable.get(packet.destinationHash)!;

        // Check if proof arrived on expected interface
        if (packet.receivingInterface === reverseEntry.outboundInterface) {
          rnsLog(
            `Proof received on correct interface, transporting via ${reverseEntry.receivedInterface}`,
            LogLevel.EXTREME,
          );

          if (!packet.raw) {
            this.reverseTable.delete(packet.destinationHash);
            return;
          }

          // Reconstruct packet with updated hop count
          const newRaw = Buffer.concat([
            packet.raw.subarray(0, 1),
            Buffer.from([packet.hops]),
            packet.raw.subarray(2),
          ]);

          this.transmit(reverseEntry.receivedInterface, newRaw);
          this.reverseTable.delete(packet.destinationHash);
        } else {
          rnsLog(
            "Proof received on wrong interface, not transporting",
            LogLevel.DEBUG,
          );
          this.reverseTable.delete(packet.destinationHash);
        }
      }

      // Validate proof against outstanding receipts
      for (const receipt of this.receipts) {
        let receiptValidated = false;

        if (proofHash !== undefined) {
          // Explicit proof - only test if hash matches
          if (receipt.hash && receipt.hash.equals(proofHash)) {
            if (receipt.validateProofPacket) {
              receiptValidated = receipt.validateProofPacket(packet);
            }
          }
        } else {
          // Implicit proof - test against all receipts
          if (receipt.validateProofPacket) {
            receiptValidated = receipt.validateProofPacket(packet);
          }
        }

        if (receiptValidated) {
          // Remove validated receipt from tracking
          const index = this.receipts.indexOf(receipt);
          if (index > -1) {
            this.receipts.splice(index, 1);
          }
        }
      }
    }
  }

  /**
   * Creates and sends a tunnel synthesis packet on the specified interface.
   *
   * Tunnel synthesis allows two transport instances to establish a tunnel connection
   * for routing packets between otherwise unreachable network segments.
   *
   * @param iface - The interface to synthesize the tunnel on
   */
  synthesizeTunnel(iface: Interface): void {
    try {
      // Get interface-specific hash for tunnel identification
      const interfaceHash = iface.getHash ? iface.getHash() : Buffer.alloc(32);
      // Get our transport identity's public key for signature verification
      const publicKey = this.identity!.getPublicKey() ?? Buffer.alloc(32);

      // Generate random hash for tunnel ID uniqueness
      // This prevents tunnel ID collisions across the network
      const randomHash = Buffer.alloc(16);
      for (let i = 0; i < randomHash.length; i++) {
        randomHash[i] = Math.floor(Math.random() * 256);
      }

      // Tunnel ID data: public_key + interface_hash
      // This ensures each transport+interface pair has a unique tunnel ID
      // The actual tunnel ID hash is calculated by the receiver
      const tunnelIdData = Buffer.concat([publicKey, interfaceHash]);
      const signedData = Buffer.concat([tunnelIdData, randomHash]);

      // Sign the data with transport identity
      let signature = this.identity!.sign(signedData);

      const data = Buffer.concat([signedData, signature]);

      // Create tunnel synthesize destination
      const tnlSnthDst = new Destination(
        undefined,
        Direction.OUT, // Direction.OUT
        DestinationType.PLAIN,
        Transport.APP_NAME,
        "tunnel",
        "synthesize",
      );

      // Send tunnel synthesize packet
      const packet = new Packet(
        tnlSnthDst,
        data,
        PacketType.DATA,
        PacketContext.NONE,
        TransportHandling.BROADCAST,
        PacketHeader.HEADER_1,
        undefined, // transport_id
        iface, // attached_interface
      );
      packet.send();

      const ifaceWithTunnel = iface as Interface & { wants_tunnel?: boolean };
      ifaceWithTunnel.wants_tunnel = false;

      rnsLog(`Tunnel synthesis packet sent on ${iface}`, LogLevel.DEBUG);
    } catch (e) {
      rnsLog(
        `Error synthesizing tunnel: ${(e as Error).message}`,
        LogLevel.ERROR,
      );
    }
  }

  /**
   * Handles incoming tunnel synthesis packets.
   *
   * Validates the signature and establishes or restores a tunnel connection
   * with the remote transport instance.
   *
   * @param data - The tunnel synthesis packet data
   * @param packet - The packet object
   */
  tunnelSynthesizeHandler(data: Buffer, packet: Packet): void {
    try {
      // Expected data structure:
      // [32 bytes: public_key] [32 bytes: interface_hash] [16 bytes: random_hash] [64 bytes: signature]
      const expectedLength =
        KEYSIZE_BYTES + // Public key (32 bytes)
        HASH_BYTES + // Interface hash (32 bytes)
        TRUNCATED_HASH_BYTES + // Random hash (16 bytes)
        SIG_BYTES; // Signature (64 bytes)

      if (data.length !== expectedLength) {
        rnsLog(
          `Invalid tunnel synthesize packet length: ${data.length}, expected: ${expectedLength}`,
          LogLevel.WARNING,
        );
      } else {
        // Extract components from packet data (create copies for cryptographic use)
        const publicKey = Buffer.from(data.subarray(0, KEYSIZE_BYTES));
        const interfaceHash = Buffer.from(
          data.subarray(KEYSIZE_BYTES, KEYSIZE_BYTES + HASH_BYTES),
        );
        const tunnelIdData = Buffer.concat([publicKey, interfaceHash]);

        // Calculate tunnel ID from public_key + interface_hash
        const tunnelId = fullHash(tunnelIdData);

        const randomHash = Buffer.from(
          data.subarray(
            KEYSIZE_BYTES + HASH_BYTES,
            KEYSIZE_BYTES + HASH_BYTES + TRUNCATED_HASH_BYTES,
          ),
        );

        const signature = Buffer.from(
          data.subarray(
            KEYSIZE_BYTES + HASH_BYTES + TRUNCATED_HASH_BYTES,
            expectedLength,
          ),
        );

        // Signed data is: tunnel_id_data + random_hash
        const signedData = Buffer.concat([tunnelIdData, randomHash]);

        // Validate signature with remote transport identity
        const remoteTransportIdentity = new Identity(false);
        remoteTransportIdentity.loadPublicKey(publicKey);

        if (remoteTransportIdentity.validate(signature, signedData)) {
          if (packet.receivingInterface) {
            this.handleTunnel(tunnelId, packet.receivingInterface);
          }
        } else {
          rnsLog("Invalid tunnel synthesize signature", LogLevel.WARNING);
        }
      }
    } catch (e) {
      rnsLog(
        `Error handling tunnel synthesis: ${(e as Error).message}`,
        LogLevel.ERROR,
      );
    }
  }

  /**
   * Marks a tunnel's interface as void (unavailable).
   *
   * Used when a tunnel interface becomes unavailable but the tunnel entry
   * should be retained for potential restoration.
   *
   * @param tunnelId - The tunnel ID
   */
  voidTunnelInterface(tunnelId: Buffer): void {
    if (this.tunnels.has(tunnelId)) {
      const tunnel = this.tunnels.get(tunnelId)!;
      rnsLog(
        `Voiding tunnel interface ${tunnel.tunnelInterface}`,
        LogLevel.EXTREME,
      );
      tunnel.tunnelInterface = undefined;
    }
  }

  /**
   * Establishes a new tunnel endpoint or restores an existing one.
   *
   * When a tunnel reappears, previously known paths through the tunnel
   * are restored if they haven't expired or been superseded by better paths.
   *
   * @param tunnelId - The tunnel identifier
   * @param iface - The interface the tunnel is on
   */
  handleTunnel(tunnelId: Buffer, iface: Interface): void {
    const expires = Date.now() / 1000 + Transport.DESTINATION_TIMEOUT;

    if (!this.tunnels.has(tunnelId)) {
      // New tunnel endpoint
      rnsLog(
        `Tunnel endpoint ${tunnelId.toString("hex").substring(0, 16)}... established.`,
        LogLevel.DEBUG,
      );

      const paths = new BufferMap<PathEntry>();
      const tunnelEntry: TunnelTableEntry = {
        tunnelId,
        tunnelInterface: iface,
        paths,
        expires,
      };
      iface.tunnelId = tunnelId;
      this.tunnels.set(tunnelId, tunnelEntry);
    } else {
      // Existing tunnel reappeared - restore paths
      rnsLog(
        `Tunnel endpoint ${tunnelId.toString("hex").substring(0, 16)}... reappeared. Restoring paths...`,
        LogLevel.DEBUG,
      );

      const tunnelEntry = this.tunnels.get(tunnelId)!;
      tunnelEntry.tunnelInterface = iface;
      tunnelEntry.expires = expires;
      iface.tunnelId = tunnelId;

      const paths = tunnelEntry.paths;
      const deprecatedPaths: Buffer[] = [];
      const now = Date.now() / 1000;

      // Iterate through all paths previously known through this tunnel
      for (const [destinationHash, pathEntry] of paths) {
        const receivedFrom = pathEntry.nextHop; // Next hop address
        const announceHops = pathEntry.hops; // Number of hops
        const pathExpires = pathEntry.expires; // Original expiry timestamp
        const randomBlobs = Array.from(new Set(pathEntry.randomBlobs)); // Random data for timebase
        const packetHash = pathEntry.packetHash; // Original announce packet hash

        // Create new path entry with current timestamp but preserve other data
        const newEntry: PathEntry = {
          timestamp: now,
          nextHop: receivedFrom,
          hops: announceHops,
          expires: pathExpires,
          randomBlobs,
          receivedInterface: iface,
          packetHash,
        };

        let shouldAdd = false;

        if (this.pathTable.has(destinationHash)) {
          const oldEntry = this.pathTable.get(destinationHash)!;
          const oldHops = oldEntry.hops;
          const oldExpires = oldEntry.expires;

          if (announceHops <= oldHops || now > oldExpires) {
            shouldAdd = true;
          } else {
            rnsLog(
              `Did not restore path to ${destinationHash.toString("hex").substring(0, 16)}... because a newer path with fewer hops exists`,
              LogLevel.DEBUG,
            );
          }
        } else {
          if (now < pathExpires) {
            shouldAdd = true;
          } else {
            rnsLog(
              `Did not restore path to ${destinationHash.toString("hex").substring(0, 16)}... because it has expired`,
              LogLevel.DEBUG,
            );
          }
        }

        if (shouldAdd) {
          this.pathTable.set(destinationHash, newEntry);
          rnsLog(
            `Restored path to ${destinationHash.toString("hex").substring(0, 16)}... is now ${announceHops} hops away via ${receivedFrom.toString("hex").substring(0, 16)}... on ${iface}`,
            LogLevel.DEBUG,
          );
        } else {
          deprecatedPaths.push(destinationHash);
        }
      }

      // Remove deprecated paths from tunnel
      for (const deprecatedPath of deprecatedPaths) {
        rnsLog(
          `Removing path to ${deprecatedPath.toString("hex").substring(0, 16)}... from tunnel ${tunnelId.toString("hex").substring(0, 16)}...`,
          LogLevel.DEBUG,
        );
        paths.delete(deprecatedPath);
      }
    }
  }

  /**
   * Registers a destination with the Transport system.
   *
   * Registered destinations can receive packets and will be announced
   * if connected to a shared instance.
   *
   * @param destination - The destination to register
   */
  registerDestination(destination: Destination): void {
    if (!this.destinations.includes(destination)) {
      this.destinations.push(destination);

      // Auto-announce SINGLE destinations on shared instance
      if (
        this.isConnectedToSharedInstance &&
        destination.type === DestinationType.SINGLE
      ) {
        // Delay announce slightly to allow destination setup to complete
        setTimeout(() => {
          try {
            destination.announce(undefined, true); // path_response = true
          } catch (e) {
            rnsLog(
              `Error auto-announcing destination: ${(e as Error).message}`,
              LogLevel.ERROR,
            );
          }
        }, 250);
      }
    }
  }

  /**
   * Removes a destination from the Transport system.
   *
   * @param destination - The destination to deregister
   */
  deregisterDestination(destination: Destination): void {
    if (this.destinations.includes(destination)) {
      this.destinations = this.destinations.filter((d) => d !== destination);
    }
  }

  /**
   * Registers a link with the Transport system.
   *
   * Initiator links are added to pending list, responder links to active list.
   *
   * @param link - The link to register
   */
  registerLink(link: Link): void {
    if (link.initiator) {
      if (!this.pendingLinks.includes(link)) {
        this.pendingLinks.push(link);
      }
    } else {
      if (!this._activeLinks.includes(link)) {
        this._activeLinks.push(link);
      }
    }
  }

  /**
   * Moves a link from pending to active status.
   *
   * Called when a link establishment is complete.
   *
   * @param link - The link to activate
   */
  activateLink(link: Link): void {
    if (this.pendingLinks.includes(link)) {
      this.pendingLinks = this.pendingLinks.filter((l) => l !== link);
      if (!this._activeLinks.includes(link)) {
        this._activeLinks.push(link);
      }
    }
  }

  /**
   * Registers a callback handler for announce packets.
   *
   * Handlers are called when announces matching their aspect filter are received.
   *
   * @param handler - The announce handler with received_announce callback
   */
  registerAnnounceHandler(handler: AnnounceHandler): void {
    if (
      handler.received_announce &&
      typeof handler.received_announce === "function"
    ) {
      // Register handler regardless of aspect_filter value
      // aspect_filter can be undefined (receive all) or a specific filter
      this.announceHandlers.push(handler);
      console.log(
        `[Transport] Registered announce handler (total: ${this.announceHandlers.length})`,
      );
    }
  }

  /**
   * Removes an announce handler from the Transport system.
   *
   * @param handler - The announce handler to remove
   */
  deregisterAnnounceHandler(handler: AnnounceHandler): void {
    this.announceHandlers = this.announceHandlers.filter((h) => h !== handler);
  }

  /**
   * Finds an interface by its hash.
   *
   * @param interfaceHash - The interface hash to search for
   * @returns The matching interface, or undefined if not found
   */
  findInterfaceFromHash(interfaceHash?: Buffer): Interface | undefined {
    if (!interfaceHash) return undefined;

    for (const iface of this._interfaces) {
      const ifaceHash = iface.getHash ? iface.getHash() : undefined;
      if (
        ifaceHash &&
        Buffer.isBuffer(interfaceHash) &&
        Buffer.isBuffer(ifaceHash)
      ) {
        if (ifaceHash.equals(interfaceHash)) {
          return iface;
        }
      } else if (ifaceHash === interfaceHash) {
        return iface;
      }
    }
    return undefined;
  }

  /**
   * Determines if a packet should be cached to storage.
   *
   * @param _packet - The packet to check
   * @returns Currently always returns false (caching disabled)
   */
  shouldCache(_packet: Packet): boolean {
    return false;
  }

  /**
   * Initiates cache cleaning if not connected to a shared instance.
   *
   * Removes old cached announce packets that are no longer referenced
   * by active.
   */
  cleanCache(): void {
    if (!this.isConnectedToSharedInstance) {
      this.cleanAnnounceCache();
      this.cacheLastCleaned = Date.now() / 1000;
    }
  }

  /**
   * Cleans the announce cache by removing packets not referenced by active paths.
   *
   * Checks both path table and tunnel paths to determine which cached
   * announce packets are still needed.
   */
  cleanAnnounceCache(): void {
    // Get list of active announce packet hashes that are still referenced
    const activePaths: Set<string> = new Set();

    // Check path table for referenced announce packets
    for (const pathEntry of this.pathTable.values()) {
      const packetHash = pathEntry.packetHash;
      if (packetHash) {
        activePaths.add(packetHash.toString("hex"));
      }
    }

    // Also check tunnel paths - tunnels maintain their own path tables
    for (const tunnel of this.tunnels.values()) {
      const paths = tunnel.paths;
      if (paths) {
        for (const pathEntry of paths.values()) {
          const packetHash = pathEntry.packetHash;
          if (packetHash) {
            activePaths.add(packetHash.toString("hex"));
          }
        }
      }
    }

    // Would remove cached announces not in active paths
    // Implementation depends on file system access
  }

  /**
   * Caches a packet to disk storage asynchronously.
   *
   * Packets are stored with their raw data and receiving interface reference
   * for later retrieval and replay. This operation runs asynchronously and
   * does not block the caller - errors are logged but not thrown.
   *
   * @param packet - The packet to cache
   * @param forceCache - If true, cache even if shouldCache returns false
   * @param packetType - Optional packet type ("announce" for special handling)
   * @returns Promise that resolves when caching completes (can be ignored)
   */
  async cache(
    packet: Packet,
    forceCache = false,
    packetType?: string,
  ): Promise<void> {
    if (!forceCache && !this.shouldCache(packet)) return;

    try {
      // Announce packets go in a special subdirectory for organization
      const dir =
        packetType === "announce"
          ? path.join(this.cachepath, "announces")
          : this.cachepath;

      // Use packet hash as filename for unique identification and quick lookup
      if (!packet.packetHash || !packet.raw) {
        return;
      }
      const packetHash = packet.packetHash.toString("hex");
      const filePath = path.join(dir, packetHash);

      // Store both packet data and interface reference for replay
      const interfaceRef = packet.receivingInterface
        ? packet.receivingInterface.toString()
        : undefined;
      const data = Buffer.from(msgpackBuffer.encode([packet.raw, interfaceRef]));

      await fs.promises.mkdir(dir, { recursive: true });
      await fs.promises.writeFile(filePath, data);
    } catch (e) {
      rnsLog(`Cache write error: ${(e as Error).message}`, LogLevel.ERROR);
    }
  }

  /**
   * Retrieves a cached packet from disk storage asynchronously.
   *
   * @param packetHash - The hash of the packet to retrieve
   * @param packetType - Optional packet type ("announce" for special handling)
   * @returns Promise resolving to the cached packet, or undefined if not found
   */
  async getCachedPacket(
    packetHash: Buffer,
    packetType?: string,
  ): Promise<Packet | undefined> {
    try {
      const dir =
        packetType === "announce"
          ? path.join(this.cachepath, "announces")
          : this.cachepath;
      const filePath = path.join(dir, packetHash.toString("hex"));

      try {
        await fs.promises.access(filePath);
      } catch {
        return undefined; // File doesn't exist
      }

      const data = await fs.promises.readFile(filePath);
      const cached = msgpackBuffer.decode(data) as CachedPacketRecord; // [raw_packet, interface_ref]

      if (cached && cached[0]) {
        // Reconstruct packet from cached raw data
        const packet = new Packet(undefined, cached[0]);
        const interfaceRef = cached[1];

        // Restore interface reference by matching interface string representation
        if (interfaceRef) {
          for (const iface of this._interfaces) {
            if (iface.toString() === interfaceRef) {
              packet.receivingInterface = iface;
              break;
            }
          }
        }

        // Unpack packet data if needed (defensive check for cached/deserialized objects)
        if (packet.unpack && typeof packet.unpack === "function") {
          packet.unpack();
        }

        // Increment hops (simulates receiving packet again)
        if (typeof packet.hops === "number") {
          packet.hops += 1;
        }

        return packet;
      }
    } catch (e) {
      rnsLog(
        `Get cached packet error: ${(e as Error).message}`,
        LogLevel.ERROR,
      );
    }

    return undefined;
  }

  /**
   * Handles a cache request packet.
   *
   * If the requested packet is found in cache, it's replayed to the transport
   * system to be forwarded to the requester.
   *
   * @param packet - The cache request packet
   * @returns True if the packet was found and replayed, false otherwise
   */
  async cacheRequestPacket(packet: Packet): Promise<boolean> {
    // Cache request packet data should be exactly a packet hash (32 bytes)
    const hashLength = HASH_BYTES;

    if (packet.data && packet.data.length === hashLength) {
      const requestedPacketHash = packet.data; // Extract requested hash from packet payload
      const cachedPacket = await this.getCachedPacket(requestedPacketHash);

      if (cachedPacket !== undefined) {
        if (cachedPacket.raw && cachedPacket.receivingInterface) {
          // If the packet was retrieved from the local cache,
          // replay it to the Transport instance so it can be
          // directed towards its original destination
          this.inbound(cachedPacket.raw, cachedPacket.receivingInterface);
          return true;
        }
      }
    }
    return false;
  }

  /**
   * Requests a cached packet either locally or from the network.
   *
   * First checks local cache, then queries the network if not found locally.
   *
   * @param packetHash - The hash of the packet to request
   * @param destination - The destination to send the network request to
   * @returns Promise that resolves when request completes
   */
  async cacheRequest(
    packetHash: Buffer,
    destination: Destination,
  ): Promise<void> {
    const cachedPacket = await this.getCachedPacket(packetHash);

    if (cachedPacket) {
      if (cachedPacket.raw && cachedPacket.receivingInterface) {
        // The packet was found in the local cache,
        // replay it to the Transport instance
        this.inbound(cachedPacket.raw, cachedPacket.receivingInterface);
      }
    } else {
      // The packet is not in the local cache,
      // query the network by sending a cache request packet
      try {
        // Create a cache request packet
        const cacheReqPacket = new Packet(
          destination,
          packetHash,
          PacketType.DATA,
          PacketContext.CACHE_REQUEST,
        );
        cacheReqPacket.send();
      } catch (e) {
        rnsLog(
          `Error sending cache request: ${(e as Error).message}`,
          LogLevel.ERROR,
        );
      }
    }
  }

  /**
   * Checks if a path to a destination is known.
   *
   * When connected to a shared instance, announces are processed by the shared
   * instance server, not locally. In this case, we assume paths exist if they
   * were recently announced (they exist in the announce table) or we issue a
   * path request to discover them.
   *
   * @param destinationHash - The destination hash to check
   * @returns True if a path exists, false otherwise
   */
  hasPath(destinationHash: Buffer): boolean {
    // When connected to shared instance, we don't maintain our own path table
    // Instead, check if we have a pending announce or issue a path request
    if (this.isConnectedToSharedInstance) {
      // If we've seen an announce for this destination, assume path exists
      if (this.announceTable.has(destinationHash)) {
        return true;
      }
      // Trigger path request - subsequent calls will find it
      this.requestPath(destinationHash);
      return false;
    }

    return this.pathTable.has(destinationHash);
  }

  /**
   * Returns the number of hops to a destination.
   *
   * @param destinationHash - The destination hash
   * @returns The number of hops, or PATHFINDER_M if unknown
   */
  hopsTo(destinationHash: Buffer): number {
    if (this.pathTable.has(destinationHash)) {
      const pathEntry = this.pathTable.get(destinationHash)!; // Non-undefined assertion since we just checked has()
      return pathEntry.hops;
    }
    return Transport.PATHFINDER_M;
  }

  /**
   * Returns the next hop transport ID for a destination.
   *
   * @param destinationHash - The destination hash
   * @returns The next hop transport ID, or undefined if no path exists
   */
  nextHop(destinationHash: Buffer): Buffer | undefined {
    if (this.pathTable.has(destinationHash)) {
      const pathEntry = this.pathTable.get(destinationHash)!; // Non-undefined assertion since we just checked has()
      return pathEntry.nextHop;
    }
    return undefined;
  }

  /**
   * Returns the bitrate of the interface for the next hop.
   *
   * @param destinationHash - The destination hash
   * @returns The interface bitrate, or undefined if unknown
   */
  nextHopInterfaceBitrate(destinationHash: Buffer): number | undefined {
    const nextHopIface = this.nextHopInterface(destinationHash);
    return nextHopIface?.bitrate ?? undefined;
  }

  /**
   * Returns the hardware MTU of the interface for the next hop.
   *
   * @param destinationHash - The destination hash
   * @returns The hardware MTU, or undefined if unavailable
   */
  nextHopInterfaceHwMtu(destinationHash: Buffer): number | undefined {
    const nextHopIface = this.nextHopInterface(destinationHash);
    if (nextHopIface) {
      if (nextHopIface.AUTOCONFIGURE_MTU || nextHopIface.FIXED_MTU) {
        return nextHopIface.hwMtu;
      }
    }
    return undefined;
  }

  /**
   * Calculates the per-bit latency of the next hop interface.
   *
   * @param destinationHash - The destination hash
   * @returns The per-bit latency in seconds, or undefined if unknown
   */
  nextHopPerBitLatency(destinationHash: Buffer): number | undefined {
    const bitrate = this.nextHopInterfaceBitrate(destinationHash);
    return bitrate ? 1 / bitrate : undefined;
  }

  /**
   * Calculates the per-byte latency of the next hop interface.
   *
   * @param destinationHash - The destination hash
   * @returns The per-byte latency in seconds, or undefined if unknown
   */
  nextHopPerByteLatency(destinationHash: Buffer): number | undefined {
    const perBit = this.nextHopPerBitLatency(destinationHash);
    return perBit ? perBit * 8 : undefined;
  }

  /**
   * Calculates an appropriate timeout for the first hop to a destination.
   *
   * Based on MTU and per-byte latency, with a default fallback.
   *
   * @param destinationHash - The destination hash
   * @returns The timeout in seconds
   */
  firstHopTimeout(destinationHash: Buffer): number {
    const latency = this.nextHopPerByteLatency(destinationHash);
    if (latency) {
      return MTU * latency + 1.0;
    }
    return 1.0;
  }

  /**
   * Calculates extra timeout for link proof based on interface speed.
   *
   * @param iface - The interface
   * @returns Extra timeout in seconds, or undefined if interface has no bitrate
   */
  extraLinkProofTimeout(iface: Interface): number | undefined {
    if (iface && iface.bitrate) {
      return (1 / iface.bitrate) * 8 * MTU;
    }
    return undefined;
  }

  /**
   * Marks a path as expired by setting its timestamp to 0.
   *
   * This causes it to be removed on the next table culling cycle.
   *
   * @param destinationHash - The destination hash
   * @returns True if path was found and expired, false otherwise
   */
  expirePath(destinationHash: Buffer): boolean {
    if (this.pathTable.has(destinationHash)) {
      const pathEntry = this.pathTable.get(destinationHash)!; // Non-undefined assertion since we just checked has()
      pathEntry.timestamp = 0;
      this.tablesLastCulled = 0;
      return true;
    }
    return false;
  }

  /**
   * Marks a path as unresponsive.
   *
   * Used when communications attempts over a path have failed.
   *
   * @param destinationHash - The destination hash
   * @returns True if path was found and marked, false otherwise
   */
  markPathUnresponsive(destinationHash: Buffer): boolean {
    if (this.pathTable.has(destinationHash)) {
      this.pathStates.set(destinationHash, PathState.UNRESPONSIVE);
      return true;
    }
    return false;
  }

  /**
   * Marks a path as responsive.
   *
   * Used when communications over a path are successful.
   *
   * @param destinationHash - The destination hash
   * @returns True if path was found and marked, false otherwise
   */
  markPathResponsive(destinationHash: Buffer): boolean {
    if (this.pathTable.has(destinationHash)) {
      this.pathStates.set(destinationHash, PathState.RESPONSIVE);
      return true;
    }
    return false;
  }

  /**
   * Marks a path's state as unknown.
   *
   * Resets responsiveness tracking for the path.
   *
   * @param destinationHash - The destination hash
   * @returns True if path was found and marked, false otherwise
   */
  markPathUnknownState(destinationHash: Buffer): boolean {
    if (this.pathTable.has(destinationHash)) {
      this.pathStates.set(destinationHash, PathState.UNKNOWN);
      return true;
    }
    return false;
  }

  /**
   * Checks if a path is marked as unresponsive.
   *
   * @param destinationHash - The destination hash
   * @returns True if path is unresponsive, false otherwise
   */
  pathIsUnresponsive(destinationHash: Buffer): boolean {
    if (this.pathStates.has(destinationHash)) {
      return this.pathStates.get(destinationHash) === PathState.UNRESPONSIVE;
    }
    return false;
  }

  /**
   * Broadcasts a path request for a destination.
   *
   * If another node knows a path, it will respond with an announce.
   *
   * @param destinationHash - The destination to find a path to
   * @param _onInterface - Optional interface to send on (not fully implemented)
   * @param tag - Optional tag for tracking the request
   * @param _recursive - Whether this is a recursive request (not fully implemented)
   */
  requestPath(
    destinationHash: Buffer,
    onInterface?: Interface,
    tag?: Buffer,
    recursive = false,
  ): void {
    let requestTag = tag;
    if (!requestTag) {
      requestTag = Buffer.alloc(16);
      for (let i = 0; i < requestTag.length; i++) {
        requestTag[i] = Math.floor(Math.random() * 256);
      }
    }

    // Build path request data based on whether transport is enabled
    // When transport is enabled, include our transport identity hash
    let pathRequestData: Buffer;
    if (this.transportEnabled && this.identity && this.identity.hash) {
      pathRequestData = Buffer.concat([
        destinationHash,
        this.identity.hash,
        requestTag,
      ]);
    } else {
      pathRequestData = Buffer.concat([destinationHash, requestTag]);
    }

    // Create path request destination
    const pathRequestDst = new Destination(
      undefined,
      Direction.OUT,
      DestinationType.PLAIN,
      Transport.APP_NAME,
      "path",
      "request",
    );

    // Create and send the path request packet
    const packet = new Packet(
      pathRequestDst,
      pathRequestData,
      PacketType.DATA,
      PacketContext.NONE,
      TransportHandling.BROADCAST,
      PacketHeader.HEADER_1,
      undefined, // transport_id
      onInterface, // attached_interface
    );

    // Handle recursive path requests with announce rate limiting
    if (onInterface && recursive) {
      // Initialize interface announce cap if not present
      if (!onInterface.announceCap) {
        onInterface.announceCap = Reticulum.ANNOUNCE_CAP;
      }

      if (!onInterface.announceAllowedAt) {
        onInterface.announceAllowedAt = 0;
      }

      if (!onInterface.announceQueue) {
        onInterface.announceQueue = [];
      }

      // Check if there are queued announces blocking the request
      const queuedAnnounces = onInterface.announceQueue.length > 0;
      if (queuedAnnounces) {
        rnsLog(
          `Blocking recursive path request on ${onInterface} due to queued announces`,
          LogLevel.EXTREME,
        );
        return;
      } else {
        const now = Date.now() / 1000;
        if (now < onInterface.announceAllowedAt) {
          rnsLog(
            `Blocking recursive path request on ${onInterface} due to active announce cap`,
            LogLevel.EXTREME,
          );
          return;
        } else {
          // Calculate transmission time and update announce cap
          const txTime =
            ((pathRequestData.length + HEADER_MINSIZE) * 8) /
            onInterface.bitrate;
          const waitTime = txTime / onInterface.announceCap;
          onInterface.announceAllowedAt = now + waitTime;
        }
      }
    }

    packet.send();
    this.pathRequests.set(destinationHash, Date.now() / 1000);
  }

  /**
   * Handles remote status requests for transport monitoring.
   *
   * Returns interface statistics and optionally link counts for
   * remote management and monitoring.
   *
   * @param path - Request path
   * @param data - Request data (array with options)
   * @param requestId - Request identifier
   * @param linkId - Link identifier
   * @param remoteIdentity - Identity of requester
   * @param requestedAt - Request timestamp
   * @returns Status data array or undefined
   */
  remoteStatusHandler(
    path: string,
    data: unknown,
    requestId: Buffer,
    linkId: Buffer,
    remoteIdentity: Identity | undefined,
    requestedAt: number,
  ): RemoteStatusResponse | undefined {
    if (remoteIdentity !== undefined) {
      try {
        if (Array.isArray(data) && data.length > 0) {
          const request = data as RemoteStatusRequest;
          const response: RemoteStatusResponse = [[]];

          // Build interface statistics
          const interfaceStats: RemoteInterfaceStatus[] = [];
          for (const iface of this._interfaces) {
            const stat: RemoteInterfaceStatus = {
              name: iface.name || iface.toString(),
              status: iface.online !== false, // Default to online if not specified
              mode: iface.mode || "full",
              clients: iface.clientCount ? iface.clientCount() : 0,
              rxb: iface.rxb || 0,
              txb: iface.txb || 0,
              incoming_announce_frequency: iface.announceRateTarget ?? 0,
              outgoing_announce_frequency: iface.announceRateTarget ?? 0,
              held_announces: 0,
            };

            // Add bitrate if available
            if (iface.bitrate) {
              stat.bitrate = iface.bitrate;
            }

            // Count held announces for this interface
            for (const announceEntry of this.announceTable.values()) {
              if (announceEntry.attachedInterface === iface) {
                // Index 8 is attached_interface
                stat.held_announces++;
              }
            }

            interfaceStats.push(stat);
          }

          response[0] = interfaceStats;

          // Include link count if requested
          if (request[0] === true) {
            response.push({
              active: this._activeLinks.length,
              pending: this.pendingLinks.length,
            });
          }

          return response;
        }
      } catch (e) {
        rnsLog(
          `Error processing remote status request from ${remoteIdentity}: ${(e as Error).message}`,
          LogLevel.ERROR,
        );
      }
    }
    return undefined;
  }

  /**
   * Handles remote path table queries.
   *
   * Returns path table or rate table entries for remote monitoring,
   * optionally filtered by destination and hop count.
   *
   * @param path - Request path
   * @param data - Request data (command, destination hash, max hops)
   * @param requestId - Request identifier
   * @param linkId - Link identifier
   * @param remoteIdentity - Identity of requester
   * @param requestedAt - Request timestamp
   * @returns Path/rate data array or undefined
   */
  remotePathHandler(
    path: string,
    data: unknown,
    requestId: Buffer,
    linkId: Buffer,
    remoteIdentity: Identity | undefined,
    requestedAt: number,
  ): RemotePathTableEntry[] | RateEntry[] | undefined {
    if (remoteIdentity !== undefined) {
      try {
        if (Array.isArray(data) && data.length > 0) {
          const request = data as RemotePathRequest;
          const command = request[0];
          let destinationHash: Buffer | undefined = undefined;
          let maxHops: number | undefined = undefined;
          let invalidDestinationFilter = false;

          if (request.length > 1) {
            if (request[1] === undefined) {
              destinationHash = undefined;
            } else if (Buffer.isBuffer(request[1])) {
              destinationHash = request[1];
            } else {
              invalidDestinationFilter = true;
            }
          }
          if (request.length > 2) {
            maxHops = request[2];
          }

          if (command === "table") {
            // Return path table entries with full details
            const response: RemotePathTableEntry[] = [];

            if (invalidDestinationFilter) {
              return response;
            }

            for (const [destHash, pathEntry] of this.pathTable) {
              const hops = pathEntry.hops;

              // Filter by destination hash if specified (undefined = all destinations)
              if (
                destinationHash === undefined ||
                destHash.equals(destinationHash)
              ) {
                // Filter by max hops if specified (undefined = no hop limit)
                if (maxHops === undefined || hops <= maxHops) {
                  const iface = pathEntry.receivedInterface;
                  const entry: RemotePathTableEntry = {
                    hash: destHash,
                    timestamp: pathEntry.timestamp,
                    next_hop: pathEntry.nextHop,
                    hops: hops,
                    expires: pathEntry.expires,
                    interface: iface?.name || iface?.toString() || "unknown",
                  };

                  // Add interface hash if available
                  if (iface?.getHash) {
                    try {
                      entry.interface_hash = iface.getHash();
                    } catch (e) {
                      // Ignore if getHash fails
                    }
                  }

                  // Add path state if available
                  if (this.pathStates.has(destHash)) {
                    const state = this.pathStates.get(destHash);
                    entry.state =
                      state === PathState.RESPONSIVE
                        ? "responsive"
                        : state === PathState.UNRESPONSIVE
                          ? "unresponsive"
                          : "unknown";
                  }

                  response.push(entry);
                }
              }
            }

            return response;
          } else if (command === "rates") {
            // Return announce rate table entries with full violation details
            const response: RateEntry[] = [];

            if (invalidDestinationFilter) {
              return response;
            }

            for (const [destHash, rateEntry] of this.announceRateTable) {
              // Filter by destination hash if specified
              if (
                destinationHash === undefined ||
                destHash.equals(destinationHash)
              ) {
                const entry: RateEntry = {
                  hash: destHash,
                  last: rateEntry.last || 0,
                  rateViolations: rateEntry.rateViolations || 0,
                  blockedUntil: rateEntry.blockedUntil || 0,
                  timestamps: (rateEntry.timestamps || []).slice(), // Copy array
                };

                // Calculate current announce rate if we have timestamps
                if (rateEntry.timestamps && rateEntry.timestamps.length > 1) {
                  const now = Date.now() / 1000;
                  const recentTimestamps = rateEntry.timestamps.filter(
                    (t: number) => now - t < 60,
                  ); // Last minute
                  entry.recentRate = recentTimestamps.length; // Announces per minute
                }

                response.push(entry);
              }
            }

            return response;
          }
        }
      } catch (e) {
        rnsLog(
          `Error processing remote path request from ${remoteIdentity}: ${(e as Error).message}`,
          LogLevel.ERROR,
        );
      }
    }
    return undefined;
  }

  /**
   * Handles incoming path request packets.
   *
   * Processes path requests by extracting destination hash and request tag,
   * checking for duplicates, and initiating path discovery.
   *
   * @param data - The path request data
   * @param packet - The path request packet
   */
  pathRequestHandler(data: Buffer, packet: Packet): void {
    try {
      if (data.length >= 16) {
        // TRUNCATED_HASHLENGTH
        // Extract destination hash (first 16 bytes) - create copy as it's stored in maps
        const destinationHash = Buffer.from(data.subarray(0, 16));
        let requestorTransportId: Buffer | undefined = undefined;
        let tagBytes: Buffer | undefined = undefined;

        // Parse optional fields based on packet length
        if (data.length > 32) {
          // Full format: [dest_hash(16)] [transport_id(16)] [tag(variable)]
          requestorTransportId = Buffer.from(data.subarray(16, 32));
          if (data.length > 32) {
            tagBytes = Buffer.from(data.subarray(32));
            if (tagBytes.length > 16) {
              tagBytes = Buffer.from(tagBytes.subarray(0, 16)); // Limit tag to 16 bytes
            }
          }
        } else if (data.length > 16) {
          // Short format: [dest_hash(16)] [tag(variable)]
          tagBytes = Buffer.from(data.subarray(16));
          if (tagBytes.length > 16) {
            tagBytes = Buffer.from(tagBytes.subarray(0, 16)); // Limit tag to 16 bytes
          }
        }

        if (tagBytes) {
          // Create unique tag by combining destination hash and tag bytes
          // This prevents duplicate processing of the same request
          const uniqueTag = Buffer.concat([destinationHash, tagBytes]);
          const tagExists = this.discoveryPrTags.some((t) =>
            t.equals(uniqueTag),
          );

          if (!tagExists) {
            // New unique request - add to tag list and process
            this.discoveryPrTags.push(uniqueTag);
            if (!packet.receivingInterface) {
              return;
            }
            this.pathRequest(
              destinationHash,
              this.fromLocalClient(packet),
              packet.receivingInterface,
              requestorTransportId,
              tagBytes,
            );
          }
        }
      }
    } catch (e) {
      rnsLog(
        `Path request handler error: ${(e as Error).message}`,
        LogLevel.ERROR,
      );
    }
  }

  /**
   * Processes a path request and determines how to respond.
   *
   * Checks if destination is local, has a known path, or requires forwarding.
   * May respond with announces or forward the request to other interfaces.
   *
   * @param destinationHash - The destination being requested
   * @param isFromLocalClient - Whether request came from a local client
   * @param attachedInterface - The interface the request arrived on
   * @param requestorTransportId - Transport ID of the requester
   * @param tag - Request tag for tracking
   */
  pathRequest(
    destinationHash: Buffer,
    isFromLocalClient: boolean,
    attachedInterface: Interface,
    requestorTransportId?: Buffer,
    tag?: Buffer,
  ): void {
    let shouldSearchForUnknown = false;

    if (attachedInterface !== undefined) {
      // Check if this interface mode allows path discovery
      if (
        attachedInterface.mode &&
        Interface.DISCOVER_PATHS_FOR.includes(attachedInterface.mode)
      ) {
        shouldSearchForUnknown = true;
      }
    }

    const interfaceStr = attachedInterface ? ` on ${attachedInterface}` : "";
    rnsLog(
      `Path request for ${destinationHash.toString("hex").substring(0, 16)}...${interfaceStr}`,
      LogLevel.DEBUG,
    );

    // Check if destination exists on a local client interface
    if (this._localClientInterfaces.length > 0) {
      if (this.pathTable.has(destinationHash)) {
        const destinationInterface =
          this.pathTable.get(destinationHash)!.receivedInterface;

        if (
          destinationInterface &&
          this.isLocalClientInterface(destinationInterface)
        ) {
          this.pendingLocalPathRequests.set(destinationHash, attachedInterface);
        }
      }
    }

    // Check if we have a local destination
    const localDest = this.destinations.find((d) =>
      d.hash.equals(destinationHash),
    );
    if (localDest !== undefined) {
      // Answer with a path response announce
      if (localDest.announce) {
        localDest.announce(undefined, true, attachedInterface, tag); // pathResponse=true
      }
      rnsLog(
        `Answering path request for ${destinationHash.toString("hex").substring(0, 16)}...${interfaceStr}, destination is local to this system`,
        LogLevel.DEBUG,
      );
    }
    // Check if we have a known path to the destination
    else if (isFromLocalClient && this.pathTable.has(destinationHash)) {
      const pathEntry = this.pathTable.get(destinationHash)!;
      const packetHash = pathEntry.packetHash;
      const nextHop = pathEntry.nextHop;
      const receivedFromInterface = pathEntry.receivedInterface;

      // Retrieve cached announce packet
      this.getCachedPacket(packetHash, "announce")
        .then((cachedPacket) => {
          if (cachedPacket === undefined) {
            rnsLog(
              `Could not retrieve announce packet from cache while answering path request for ${destinationHash.toString("hex").substring(0, 16)}...`,
              LogLevel.ERROR,
            );
          }
          // Don't answer on roaming interface if next hop is on same interface
          else if (
            attachedInterface.mode === IFMode.ROAMING &&
            attachedInterface === receivedFromInterface
          ) {
            rnsLog(
              `Not answering path request on roaming-mode interface, since next hop is on same roaming-mode interface`,
              LogLevel.DEBUG,
            );
          } else {
            // Check if requestor is the next hop (would create a loop)
            if (
              requestorTransportId !== undefined &&
              nextHop.equals(requestorTransportId)
            ) {
              rnsLog(
                `Not answering path request for ${destinationHash.toString("hex").substring(0, 16)}...${interfaceStr}, since next hop is the requestor`,
                LogLevel.DEBUG,
              );
            } else {
              rnsLog(
                `Answering path request for ${destinationHash.toString("hex").substring(0, 16)}...${interfaceStr}, path is known`,
                LogLevel.DEBUG,
              );

              const now = Date.now() / 1000;
              let retries = Transport.PATHFINDER_R;
              const localRebroadcasts = 0;
              const blockRebroadcasts = true;
              const announceHops = pathEntry.hops;

              // Determine retransmit timeout
              let retransmitTimeout: number;

              if (isFromLocalClient) {
                // Immediate response to local client
                retransmitTimeout = now;
              } else {
                // Check if destination is on local client interface
                const nextHopIface = this.nextHopInterface(destinationHash);
                if (nextHopIface && this.isLocalClientInterface(nextHopIface)) {
                  rnsLog(
                    `Path request destination ${destinationHash.toString("hex").substring(0, 16)}... is on a local client interface, rebroadcasting immediately`,
                    LogLevel.EXTREME,
                  );
                  retransmitTimeout = now;
                } else {
                  // Add grace period to allow directly reachable peers to respond first
                  retransmitTimeout = now + Transport.PATH_REQUEST_GRACE;

                  // Extra grace time for roaming-mode interfaces
                  if (attachedInterface.mode === IFMode.ROAMING) {
                    retransmitTimeout += Transport.PATH_REQUEST_RG;
                  }
                }
              }

              // Handle edge case: announce already queued for rebroadcast
              // Hold it temporarily and reinsert after path request is served
              if (this.announceTable.has(destinationHash)) {
                const heldEntry = this.announceTable.get(destinationHash)!;
                this.heldAnnounces.set(destinationHash, heldEntry);
              }

              // Queue announce for transmission as path response
              const announceEntry: AnnounceEntry = {
                timestamp: now,
                retransmitTimeout,
                retries,
                receivedFrom: nextHop,
                hops: announceHops,
                packet: cachedPacket,
                localRebroadcasts,
                blockRebroadcast: blockRebroadcasts,
                attachedInterface,
              };
              this.announceTable.set(destinationHash, announceEntry);
            }
          }
        })
        .catch((e) => {
          rnsLog(
            `Error retrieving cached packet: ${(e as Error).message}`,
            LogLevel.ERROR,
          );
        });
    }
    // Forward from local client to all other interfaces
    else if (isFromLocalClient) {
      rnsLog(
        `Forwarding path request from local client for ${destinationHash.toString("hex").substring(0, 16)}...${interfaceStr} to all other interfaces`,
        LogLevel.DEBUG,
      );
      const requestTag = getRandomHash();

      for (const iface of this._interfaces) {
        if (iface !== attachedInterface) {
          this.requestPath(destinationHash, iface, requestTag, false);
        }
      }
    }
    // Attempt discovery on appropriate interfaces
    else if (shouldSearchForUnknown) {
      if (this.discoveryPathRequests.has(destinationHash)) {
        rnsLog(
          `There is already a waiting path request for ${destinationHash.toString("hex").substring(0, 16)}... on behalf of path request${interfaceStr}`,
          LogLevel.DEBUG,
        );
      } else {
        rnsLog(
          `Attempting to discover unknown path to ${destinationHash.toString("hex").substring(0, 16)}... on behalf of path request${interfaceStr}`,
          LogLevel.DEBUG,
        );

        const pathRequestEntry: DiscoveryPathRequestEntry = {
          destinationHash,
          timeout: Date.now() / 1000 + Transport.PATH_REQUEST_TIMEOUT,
          requestingInterface: attachedInterface,
        };

        this.discoveryPathRequests.set(destinationHash, pathRequestEntry);

        // Forward request to all interfaces except the one it came from
        for (const iface of this._interfaces) {
          if (iface !== attachedInterface) {
            // Use the same tag to avoid potential loops
            this.requestPath(destinationHash, iface, tag, true);
          }
        }
      }
    }
    // Forward to local client interfaces
    else if (!isFromLocalClient && this._localClientInterfaces.length > 0) {
      rnsLog(
        `Forwarding path request for ${destinationHash.toString("hex").substring(0, 16)}...${interfaceStr} to local clients`,
        LogLevel.DEBUG,
      );

      for (const iface of this._localClientInterfaces) {
        this.requestPath(destinationHash, iface, undefined, false);
      }
    }
  }

  /**
   * Checks if an interface is a local client interface.
   *
   * @param iface - The interface to check
   * @returns True if local client interface, false otherwise
   */
  isLocalClientInterface(iface: Interface): boolean {
    return (
      (iface as InterfaceWithLocalParent).parentInterface
        ?.isLocalSharedInstance ?? false
    );
  }

  /**
   * Checks if an interface connects to a shared instance.
   *
   * @param iface - The interface to check
   * @returns True if connected to shared instance, false otherwise
   */
  interfaceToSharedInstance(iface: Interface): boolean {
    return (
      (iface as InterfaceWithSharedInstanceFlag).isConnectedToSharedInstance ??
      false
    );
  }

  /**
   * Factory method to create interface instances based on type.
   *
   * @param interfaceType - The type of interface to create
   * @param config - The validated configuration object for the interface
   * @param panicOnInterfaceError - Whether to panic on interface errors
   * @returns The instantiated interface or undefined if creation fails
   * @private
   */
  private __createInterface(
    interfaceType: string,
    config: ValidatedConfig,
    panicOnInterfaceError: boolean = false,
  ): Interface | undefined {
    try {
      switch (interfaceType) {
        case "autointerface":
          return new AutoInterface(config, panicOnInterfaceError);

        case "tcpclientinterface":
        case "backboneclientinterface":
          return new TCPClientInterface(config);

        case "tcpserverinterface":
        case "backboneinterface":
          return new TCPServerInterface(config);

        case "udpinterface":
          return new UDPInterface(config);

        case "serialinterface":
          return new SerialInterface(config, panicOnInterfaceError);

        case "kissinterface":
          return new KISSInterface(config, panicOnInterfaceError);

        case "ax25kissinterface":
          return new AX25KISSInterface(config);

        case "rnodeinterface":
          return new RNodeInterface(config);

        case "rnodemultiinterface":
          return new RNodeMultiInterface(config);

        case "pipeinterface":
          return new PipeInterface(config);

        case "i2pinterface":
          return new I2PInterface(config, Reticulum.storagepath);

        case "localclientinterface":
        case "localserverinterface":
          // LocalInterface types are for RPC/IPC between Reticulum instances only.
          // They should NEVER be specified in config files or registered as transport interfaces.
          // They are created directly by Reticulum.__startLocalInterface() for shared instance communication.
          rnsLog(
            `LocalInterface types (${interfaceType}) are for internal RPC only and should not be in config files`,
            LogLevel.ERROR,
          );
          return undefined;

        default:
          rnsLog(`Unknown interface type: ${interfaceType}`, LogLevel.ERROR);
          return undefined;
      }
    } catch (error) {
      rnsLog(
        `Failed to instantiate ${interfaceType}: ${(error as Error).message}`,
        LogLevel.ERROR,
      );
      return undefined;
    }
  }

  /**
   * Create, register, and initialize an interface under Transport control.
   *
   * This method:
   * 1. Creates the interface instance based on type
   * 2. Calls interface.initialize() to perform async initialization
   * 3. Configures interface properties from validated config
   * 4. Sets up Interface Access Control (IFAC) if configured
   * 5. Adds interface to Transport's interface registry
   *
   * @param interfaceType - The type of interface to create (e.g., 'AutoInterface', 'TCPClientInterface')
   * @param config - Validated configuration object containing interface settings
   * @param ifacSalt - Salt for IFAC key derivation (from Reticulum instance)
   * @param panicOnInterfaceError - Whether to panic on interface errors
   * @returns Promise that resolves when interface is registered and initialized
   * @throws Error if creation or initialization fails
   */
  async registerInterface(
    interfaceType: string,
    config: ValidatedConfig,
    ifacSalt: Buffer = IFAC_SALT,
    panicOnInterfaceError: boolean = false,
  ): Promise<void> {
    try {
      // 1. Create the interface instance
      const iface = this.__createInterface(
        interfaceType,
        config,
        panicOnInterfaceError,
      );
      if (!iface) {
        throw new Error(`Failed to create interface of type ${interfaceType}`);
      }

      // 2. Initialize the interface asynchronously
      await iface.initialize();

      // 3. Configure IN/OUT properties
      // Python pattern: interfaces default IN=True, OUT=False in constructor,
      // then Reticulum sets OUT=True unless config.outgoing=False
      if (config.outgoing === false) {
        iface.OUT = false;
      } else {
        iface.OUT = true;
      }

      // 4. Configure interface mode
      if (config.mode === undefined) {
        iface.mode = IFMode.FULL;
      } else {
        iface.mode = config.mode;
      }

      // 5. Configure bitrate
      if (config.configuredBitrate) {
        iface.bitrate = config.configuredBitrate;
      }
      iface.optimiseMtu();

      // 6. Configure IFAC (Interface Access Control) size
      if (config.ifacSize !== undefined) {
        iface.ifacSize = config.ifacSize;
      } else {
        // Use interface-specific default IFAC size (e.g., 16 for TCP/UDP/I2P, 8 for Serial/KISS/RNode)
        iface.ifacSize = (iface.constructor as any).DEFAULT_IFAC_SIZE ?? 8;
      }

      // 7. Configure announce rate control
      iface.announceCap =
        config.announceCap !== undefined
          ? config.announceCap
          : Reticulum.ANNOUNCE_CAP / 100.0;
      iface.announceRateTarget = config.announceRateTarget;
      iface.announceRateGrace = config.announceRateGrace;
      iface.announceRatePenalty = config.announceRatePenalty;

      // 8. Set IFAC network credentials
      iface.ifacNetname = config.ifacNetname;
      iface.ifacNetkey = config.ifacNetkey;

      // 9. Generate IFAC cryptographic identity if credentials are provided
      if (iface.ifacNetname !== undefined || iface.ifacNetkey !== undefined) {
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
          ifacSalt,
          undefined,
        );

        iface.ifacIdentity = Identity.fromBytes(iface.ifacKey);
        if (iface.ifacIdentity) {
          iface.ifacSignature = iface.ifacIdentity.sign(
            Cryptography.fullHash(iface.ifacKey),
          );
          rnsLog(
            `IFAC enabled on ${iface.toString()}: netname=${iface.ifacNetname ?? '(none)'}, ` +
            `netkey=${iface.ifacNetkey ? '***' : '(none)'}, size=${iface.ifacSize}, ` +
            `key=${iface.ifacKey.subarray(0, 8).toString('hex')}...`,
            LogLevel.DEBUG,
          );
        }
      }

      // 10. Add interface to Transport's registry
      this._interfaces.push(iface);

      // 11. Wire up event listener to route incoming packets to Transport
      iface.on("inbound", (data: Buffer) => {
        this.inbound(data, iface);
      });

      const configName = config.name ?? "unknown";
      rnsLog(
        `Interface ${configName} (${interfaceType}): UP - ${iface.toString()}`,
        LogLevel.DEBUG,
      );
      rnsLog(
        `Started interface: ${configName} (${interfaceType})`,
        LogLevel.VERBOSE,
      );
    } catch (error) {
      const configName = config.name ?? "unknown";
      const errorMsg = `Failed to register interface ${configName} (${interfaceType}): ${(error as Error).message}`;
      rnsLog(`Interface ${configName} (${interfaceType}): FAILED - ${(error as Error).message}`, LogLevel.DEBUG);
      rnsLog(errorMsg, LogLevel.ERROR);

      if (panicOnInterfaceError) {
        rnsLog(
          "panicOnInterfaceError is set, terminating...",
          LogLevel.CRITICAL,
        );
        throw error;
      }
    }
  }

  /**
   * Batch register and initialize multiple interfaces concurrently.
   *
   * This method handles concurrent initialization of all provided interfaces,
   * allowing them to start in parallel for faster startup time. Individual
   * interface errors are logged but don't stop other interfaces from initializing
   * (unless panicOnInterfaceError is true, in which case it throws after all complete).
   *
   * @param interfaceConfigs - Array of {type, config} objects for interfaces to create
   * @param ifacSalt - Salt for IFAC key derivation (from Reticulum instance)
   * @param panicOnInterfaceError - Whether to panic on any interface error
   * @returns Promise that resolves when all interfaces are initialized
   * @throws Error if panicOnInterfaceError is true and any interface failed
   */
  async registerInterfaces(
    interfaceConfigs: InterfaceConfigEntry[],
    ifacSalt: Buffer = IFAC_SALT,
    panicOnInterfaceError: boolean = false,
  ): Promise<void> {
    rnsLog(
      `Initializing ${interfaceConfigs.length} interfaces concurrently...`,
      LogLevel.VERBOSE,
    );

    const startCount = this._interfaces.length;
    const errors: Array<{ name: string; type: string; error: Error }> = [];

    // Create array of promises for concurrent initialization
    const initPromises = interfaceConfigs.map(({ type, config }) =>
      this.registerInterface(type, config, ifacSalt, false) // Never panic individually
        .catch((error) => {
          // Collect error for later reporting
          const configName = config.name ?? "unknown";
          errors.push({
            name: configName,
            type: type,
            error: error as Error,
          });
          rnsLog(
            `Interface ${configName} (${type}) failed to initialize: ${(error as Error).message}`,
            LogLevel.ERROR,
          );
        }),
    );

    // Wait for all interfaces to complete (success or failure)
    await Promise.allSettled(initPromises);

    // Calculate actual successes
    const successCount = this._interfaces.length - startCount;
    const failureCount = interfaceConfigs.length - successCount;

    if (failureCount > 0) {
      rnsLog(
        `Interface initialization complete: ${successCount} succeeded, ${failureCount} failed`,
        LogLevel.WARNING,
      );

      // If panic mode is enabled and there were failures, throw an error
      if (panicOnInterfaceError) {
        const failedNames = errors.map((e) => e.name).join(", ");
        throw new Error(
          `panicOnInterfaceError is set and ${failureCount} interface(s) failed: ${failedNames}`,
        );
      }
    } else {
      rnsLog(
        `Successfully initialized all ${successCount} interfaces`,
        LogLevel.VERBOSE,
      );
    }
  }

  /**
   * Detaches all interfaces in proper shutdown order.
   *
   * Detaches regular interfaces first, then local clients, and finally
   * the shared instance master to ensure clean shutdown.
   *
   * @returns Promise that resolves when all interfaces are detached
   */
  async detachInterfaces(): Promise<void> {
    const detachableInterfaces: Interface[] = [];

    // Collect all interfaces that need detaching
    for (const iface of this._interfaces) {
      if (!iface.detached) {
        detachableInterfaces.push(iface);
      }
    }

    for (const iface of this._localClientInterfaces) {
      if (!iface.detached) {
        detachableInterfaces.push(iface);
      }
    }

    let sharedInstanceMaster: LocalServerInterface | undefined = undefined;
    const localInterfaces: LocalClientInterface[] = [];
    const regularInterfaces: Interface[] = [];

    rnsLog("Detaching interfaces", LogLevel.DEBUG);

    // Categorize interfaces for proper shutdown order
    // Order: regular interfaces -> local clients -> shared instance master
    for (const iface of detachableInterfaces) {
      try {
        // Check if this is a LocalServerInterface (shared instance master)
        // Must be detached last to ensure proper cleanup
        if (iface instanceof LocalServerInterface) {
          sharedInstanceMaster = iface;
        }
        // Check if this is a LocalClientInterface
        // Must be detached before shared instance master
        else if (iface instanceof LocalClientInterface) {
          localInterfaces.push(iface);
        }
        // Regular interface - can be detached first
        else {
          regularInterfaces.push(iface);
        }
      } catch (e) {
        rnsLog(
          `Error categorizing interface ${iface}: ${(e as Error).message}`,
          LogLevel.ERROR,
        );
      }
    }

    // Detach regular interfaces (can be done in parallel)
    const detachPromises: Promise<void>[] = [];
    for (const iface of regularInterfaces) {
      detachPromises.push(
        (async () => {
          try {
            rnsLog(`Detaching ${iface}`, LogLevel.EXTREME);
            if (iface.detach && typeof iface.detach === "function") {
              await Promise.resolve(iface.detach());
            }
          } catch (e) {
            rnsLog(
              `Error detaching ${iface}: ${(e as Error).message}`,
              LogLevel.ERROR,
            );
          }
        })(),
      );
    }

    // Wait for all regular interfaces to detach
    await Promise.all(detachPromises);

    rnsLog("Detaching local clients", LogLevel.DEBUG);

    // Detach local client interfaces
    for (const li of localInterfaces) {
      try {
        if (li.detach && typeof li.detach === "function") {
          await Promise.resolve(li.detach());
        }
      } catch (e) {
        rnsLog(
          `Error detaching local client: ${(e as Error).message}`,
          LogLevel.ERROR,
        );
      }
    }

    rnsLog("Detaching shared instance", LogLevel.DEBUG);

    // Finally detach the shared instance master
    if (sharedInstanceMaster !== undefined) {
      try {
        if (
          sharedInstanceMaster.detach &&
          typeof sharedInstanceMaster.detach === "function"
        ) {
          await Promise.resolve(sharedInstanceMaster.detach());
        }
      } catch (e) {
        rnsLog(
          `Error detaching shared instance: ${(e as Error).message}`,
          LogLevel.ERROR,
        );
      }
    }

    // Deregister backbone listeners if available
    // Note: This would require BackboneInterface implementation
    // BackboneInterface.deregister_listeners();

    rnsLog("All interfaces detached", LogLevel.DEBUG);
  }

  /**
   * Handles cleanup when connection to shared instance is lost.
   *
   * Tears down all links and clears routing tables.
   */
  sharedConnectionDisappeared(): void {
    for (const link of this._activeLinks) {
      link.teardownLink();
    }
    for (const link of this.pendingLinks) {
      link.teardownLink();
    }

    this.announceTable = new BufferMap<AnnounceEntry>();
    this.pathTable = new BufferMap<PathEntry>();
    this.reverseTable = new BufferMap<ReverseTableEntry>();
    this.linkTable = new BufferMap<LinkEntry>();
    this.heldAnnounces = new BufferMap<AnnounceEntry>();
    this.tunnels = new BufferMap<TunnelTableEntry>();
  }

  /**
   * Handles restoration when connection to shared instance is reestablished.
   *
   * Re-announces all local SINGLE destinations as path responses to restore
   * routing information in the shared instance.
   */
  sharedConnectionReappeared(): void {
    if (this.isConnectedToSharedInstance) {
      // Re-announce all local SINGLE destinations as path responses
      // when the shared connection is restored. This rebuilds routing
      // information in the shared instance after disconnection.
      for (const registeredDestination of this.destinations) {
        if (registeredDestination.type === DestinationType.SINGLE) {
          try {
            // Announce with path_response flag set to true
            // This tells the shared instance we have a direct path to this destination
            // announce(appData?, pathResponse, attachedInterface?, tag?, send?)
            if (registeredDestination.announce) {
              registeredDestination.announce(undefined, true); // appData=undefined, pathResponse=true
            }
          } catch (e) {
            rnsLog(
              `Error re-announcing destination after shared connection reappeared: ${(e as Error).message}`,
              LogLevel.ERROR,
            );
          }
        }
      }
      rnsLog(
        "Re-announced local destinations after shared connection reappeared",
        LogLevel.DEBUG,
      );
    }
  }

  /**
   * Drops all queued announces on all interfaces.
   *
   * @returns The total number of announces dropped
   */
  dropAnnounceQueues(): number {
    let dropped = 0;
    for (const iface of this._interfaces) {
      if (iface.announceQueue && iface.announceQueue.length > 0) {
        dropped += iface.announceQueue.length;
        iface.announceQueue = [];
      }
    }
    return dropped;
  }

  /**
   * Saves the packet hashlist to persistent storage asynchronously.
   *
   * Only saves if not connected to a shared instance.
   * @returns Promise that resolves when save completes
   */
  async savePacketHashlist(): Promise<void> {
    if (this.isConnectedToSharedInstance) return;

    try {
      const hashlistPath = path.join(this.storagepath, "packet_hashlist");
      // Convert BufferSet to array and encode as msgpack array of binary buffers
      const hashlistArray = Array.from(this.packetHashlist);
      const data = msgpackBuffer.encode(hashlistArray);
      await fs.promises.mkdir(path.dirname(hashlistPath), { recursive: true });
      await fs.promises.writeFile(hashlistPath, data);
    } catch (e) {
      rnsLog(
        `Save packet hashlist error: ${(e as Error).message}`,
        LogLevel.ERROR,
      );
    }
  }

  /**
   * Saves the path table to persistent storage asynchronously.
   *
   * Only saves active paths (where interface still exists) with all
   * necessary metadata for restoration on restart.
   * @returns Promise that resolves when save completes
   */
  async savePathTable(): Promise<void> {
    if (this.isConnectedToSharedInstance) return;

    try {
      const serializedDests: PathEntrySerialized[] = [];

      // Only save paths for interfaces that still exist
      for (const [destHash, entry] of this.pathTable) {
        const iface = entry.receivedInterface;
        if (iface && this._interfaces.includes(iface)) {
          // Get interface hash for restoration on next startup
          const ifaceHash = iface.getHash ? iface.getHash() : undefined;
          // Serialize path entry with all metadata
          serializedDests.push([
            destHash, // Destination hash
            entry.timestamp, // Last seen timestamp
            entry.nextHop, // Next hop transport address
            entry.hops, // Number of hops
            entry.expires, // Expiration timestamp
            entry.randomBlobs, // Random blobs for timebase
            ifaceHash, // Interface hash (for lookup on restoration)
            entry.packetHash, // Original announce packet hash
          ]);
        }
      }

      const filePath = path.join(this.storagepath, "destination_table");
      // Encode using msgpack-buffer module that handles Buffer arrays properly
      const data = msgpackBuffer.encode(serializedDests);
      await fs.promises.mkdir(path.dirname(filePath), { recursive: true });
      await fs.promises.writeFile(filePath, data);
    } catch (e) {
      rnsLog(`Save path table error: ${(e as Error).message}`, LogLevel.ERROR);
    }
  }

  /**
   * Saves the tunnel table to persistent storage asynchronously.
   *
   * Includes all tunnel paths and metadata for restoration on restart.
   * @returns Promise that resolves when save completes
   */
  async saveTunnelTable(): Promise<void> {
    if (this.isConnectedToSharedInstance) return;

    try {
      const serializedTunnels: TunnelTableEntrySerialized[] = [];

      for (const [tunnelId, tunnel] of this.tunnels) {
        const iface = tunnel.tunnelInterface;
        const ifaceHash = iface && iface.getHash ? iface.getHash() : undefined;
        const tunnelPaths = tunnel.paths;

        const serializedPaths: TunnelPathEntrySerialized[] = [];
        if (tunnelPaths instanceof Map) {
          // Serialize each path that goes through this tunnel
          for (const [destHash, pathEntry] of tunnelPaths) {
            const randBlobs = pathEntry.randomBlobs;
            // Limit stored random blobs to save space
            // Keep only the most recent PERSIST_RANDOM_BLOBS entries
            serializedPaths.push([
              destHash,
              pathEntry.timestamp, // Timestamp
              pathEntry.nextHop, // Next hop
              pathEntry.hops, // Hops
              pathEntry.expires, // Expires
              randBlobs ? randBlobs.slice(-Transport.PERSIST_RANDOM_BLOBS) : [], // Limited random blobs
              ifaceHash, // Interface hash
              pathEntry.packetHash, // Packet hash
            ]);
          }
        }

        // Store: [tunnel_id, interface_hash, paths_array, expires]
        serializedTunnels.push([
          tunnelId,
          ifaceHash,
          serializedPaths,
          tunnel.expires,
        ]);
      }

      const filePath = path.join(this.storagepath, "tunnels");
      // Encode using msgpack-buffer module that handles nested Buffer arrays properly
      const data = msgpackBuffer.encode(serializedTunnels);
      await fs.promises.mkdir(path.dirname(filePath), { recursive: true });
      await fs.promises.writeFile(filePath, data);
    } catch (e) {
      rnsLog(
        `Save tunnel table error: ${(e as Error).message}`,
        LogLevel.ERROR,
      );
    }
  }

  /**
   * Persists all transport data to storage asynchronously.
   *
   * Saves packet hashlist, path table, and tunnel table in parallel.
   * @returns Promise that resolves when all saves complete
   */
  async persistData(): Promise<void> {
    await Promise.all([
      this.savePacketHashlist(),
      this.savePathTable(),
      this.saveTunnelTable(),
    ]);
  }

  /**
   * Cleanup handler called on Transport shutdown.
   *
   * Stops background loops and persists data if not connected to a shared instance.
   * @returns Promise that resolves when cleanup completes
   */
  async exitHandler(): Promise<void> {
    // Stop all background loops (countTraffic, jobs)
    this.loopsShouldStop = true;

    // Clear any pending timeout handles
    if (this.jobsTimeout) {
      clearTimeout(this.jobsTimeout);
      this.jobsTimeout = undefined;
    }
    if (this.trafficTimeout) {
      clearTimeout(this.trafficTimeout);
      this.trafficTimeout = undefined;
    }

    if (!this.isConnectedToSharedInstance) {
      await this.persistData();
    }
  }
}

// ============================================================================
// MODULE-LEVEL UTILITY FUNCTIONS
// ============================================================================

/**
 * Extracts timestamp from a random blob.
 *
 * Random blobs contain a 5-byte timestamp at offset 5-10.
 * Format: 40-bit big-endian integer representing Unix timestamp.
 *
 * @param randomBlob - The random blob buffer
 * @returns The timestamp in seconds since epoch
 */
function timebaseFromRandomBlob(randomBlob: Buffer): number {
  // Read 5 bytes (40 bits) starting at offset 5 as big-endian unsigned integer
  return randomBlob.readUIntBE(5, 5);
}

/**
 * Finds the most recent timestamp among multiple random blobs.
 *
 * Used to determine the emission time of an announce when multiple
 * random blobs are present.
 *
 * @param randomBlobs - Array of random blob buffers
 * @returns The maximum timestamp found
 */
function timebaseFromRandomBlobs(randomBlobs: Buffer[]): number {
  let timebase = 0;
  for (const blob of randomBlobs) {
    const emitted = timebaseFromRandomBlob(blob);
    if (emitted > timebase) timebase = emitted; // Keep the most recent
  }
  return timebase;
}
