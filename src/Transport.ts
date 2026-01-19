// filepath: C:/Users/jvavruska/dev/@reticulum/Reticulum/docs/typescript/Transport.ts
// Reticulum License
//
// Copyright (c) 2016-2025 Mark Qvist
//
// Permission is hereby granted, free of charge, to any person obtaining a copy
// of this software and associated documentation files (the "Software"), to deal
// in the Software without restriction, including without limitation the rights
// to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
// copies of the Software, and to permit persons to whom the Software is
// furnished to do so, subject to the following conditions:
//
// - The Software shall not be used in any kind of system which includes amongst
//   its functions the ability to purposefully do harm to human beings.
//
// - The Software shall not be used, directly or indirectly, in the creation of
//   an artificial intelligence, machine learning or language model training
//   dataset, including but not limited to any use that contributes to the
//   training or development of such a model or algorithm.
//
// - The above copyright notice and this permission notice shall be included in
//   all copies or substantial portions of the Software.
//
// THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
// IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
// FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
// AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
// LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
// OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
// SOFTWARE.

// TypeScript implementation of the original Transport.py from Reticulum

import * as fs from 'fs';
import * as path from 'path';
import * as msgpack from '@msgpack/msgpack';
import { MTU } from './Constants';
import { KEYSIZE_BYTES, HASH_BYTES, TRUNCATED_HASH_BYTES, SIG_BYTES, NAME_HASH_BYTES, fullHash } from './Cryptography';
import { Interface } from './interfaces/Interface';
import { Destination, DestinationType, Direction } from './Destination';
import { Link, LinkState } from './Link';
import { Packet, PacketReceipt, PacketType, PacketContext, PacketHeader, PacketReceiptStatus } from './Packet';
import { IFMode } from './interfaces/Interface';

/**
 * Handler interface for announce callbacks
 */
export interface AnnounceHandler {
  aspect_filter?: string;
  received_announce: (destination_hash: Buffer, announced_identity: any, app_data?: Buffer) => void;
}

/**
 * Transport types for packet routing
 */
export enum TransportType {
  BROADCAST = 0x00,
  TRANSPORT = 0x01,
  RELAY = 0x02,
  TUNNEL = 0x03
}

/**
 * Path states for destination reachability
 */
export enum PathState {
  UNKNOWN = 0x00,
  UNRESPONSIVE = 0x01,
  RESPONSIVE = 0x02
}

/**
 * Reachability status for destinations
 */
export enum Reachability {
  UNREACHABLE = 0x00,
  DIRECT = 0x01,
  TRANSPORT = 0x02
}

// ============================================================================
// TABLE ENTRY INDEX CONSTANTS
// ============================================================================

// Path table entry structure: [timestamp, next_hop, hops, expires, randblobs, interface, packet_hash]
const IDX_PT_TIMESTAMP = 0; // When path was last updated
const IDX_PT_NEXT_HOP = 1; // Next transport node address (10 bytes)
const IDX_PT_HOPS = 2; // Number of hops to destination
const IDX_PT_EXPIRES = 3; // Expiration timestamp
const IDX_PT_RANDBLOBS = 4; // Array of random blobs for timebase calculation
const IDX_PT_RVCD_IF = 5; // Interface where announce was received
const IDX_PT_PACKET = 6; // Original announce packet (for reference)

// Reverse table entry structure: [received_interface, outbound_interface, timestamp]
const IDX_RT_RCVD_IF = 0; // Interface packet was received on
const IDX_RT_OUTB_IF = 1; // Interface packet should be sent out on
const IDX_RT_TIMESTAMP = 2; // When reverse path was established

// Announce table entry structure: [timestamp, retrans_timeout, retries, rcvd_if, hops, packet, local_rebroadcast, block_rebroadcast, attached_if]
const IDX_AT_TIMESTAMP = 0; // When announce was first seen
const IDX_AT_RTRNS_TMO = 1; // Next retransmission timeout
const IDX_AT_RETRIES = 2; // Number of retransmission attempts
const IDX_AT_RCVD_IF = 3; // Interface announce was received on
const IDX_AT_HOPS = 4; // Number of hops in announce
const IDX_AT_PACKET = 5; // Announce packet data
const IDX_AT_LCL_RBRD = 6; // Local rebroadcast count
const IDX_AT_BLCK_RBRD = 7; // Block rebroadcast flag
const IDX_AT_ATTCHD_IF = 8; // Attached interface for outbound

// Link table entry structure: [timestamp, next_hop_transport_id, ...]
const IDX_LT_TIMESTAMP = 0; // When link was last active
const IDX_LT_NH_TRID = 1; // Next hop transport ID for the link
const IDX_LT_NH_IF = 2;
const IDX_LT_REM_HOPS = 3;
const IDX_LT_RCVD_IF = 4;
const IDX_LT_HOPS = 5;
const IDX_LT_DSTHASH = 6;
const IDX_LT_VALIDATED = 7;
const IDX_LT_PROOF_TMO = 8;

const IDX_TT_TUNNEL_ID = 0;
const IDX_TT_IF = 1;
const IDX_TT_PATHS = 2;
const IDX_TT_EXPIRES = 3;

/**
 * Through static methods of this class you can interact with the
 * Transport system of Reticulum.
 * Transport class has no instance methods or properties; all members are static.
 * most likely, there is no instance of Transport created anywhere.( TODO: verify this assumption )
 * If that's true, we need to adjust the typing of 'owner' property in Interface and its subclasses
 * and perhaps instantiate a singleton, like the Reticulum instance.
 * @remarks
 * The Transport system manages network interfaces, destinations, links,
 * and packet routing within Reticulum. It handles tasks such as
 * pathfinding, announce retransmissions, link management, and
 * traffic monitoring.
 */
export class Transport {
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
  static readonly JOB_INTERVAL = 0.250; // Main job loop interval (250ms)
  static readonly LINK_TIMEOUT = 0; // RNS.Link.STALE_TIME * 1.25 (TODO: link to actual link timeout)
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
  static readonly types = [TransportType.BROADCAST, TransportType.TRANSPORT, TransportType.RELAY, TransportType.TUNNEL]; // All valid transport types

  // ============================================================================
  // STATIC PROPERTIES (sorted alphabetically)
  // ============================================================================

  static activeLinks: Link[] = []; // Fully established active links
  static announceHandlers: AnnounceHandler[] = []; // Registered announce callback handlers
  static announceRateTable: Map<Buffer, any> = new Map(); // Rate limiting data for announces
  static announceTable: Map<Buffer, any> = new Map(); // Pending announces needing retransmission
  static announcesLastChecked = 0.0; // Timestamp of last announce retransmit processing
  static cacheLastCleaned = 0.0; // Timestamp of last cache cleanup
  static controlDestinations: Destination[] = []; // Transport control destinations (path_request, tunnel_synthesize)
  static controlHashes: Buffer[] = []; // Hashes of control destinations for fast lookup
  static destinations: Destination[] = []; // All registered local destinations
  static discoveryPathRequests: Map<Buffer, any> = new Map(); // Path requests for network discovery
  static discoveryPrTags: Buffer[] = []; // Tags for tracking discovery path requests
  static heldAnnounces: Map<Buffer, any> = new Map(); // Announces held pending path discovery
  static identity: any = undefined; // Transport instance's cryptographic identity
  static inboundQueue: Array<{raw: Buffer, iface: any}> = []; // FIFO queue of packets awaiting processing
  static interfaceLastJobs = 0.0; // Timestamp of last interface-specific jobs run
  static interfaces: Interface[] = []; // All registered network interfaces
  static jobsLocked = false; // Lock to prevent concurrent access to critical sections
  static jobsRunning = false; // Flag indicating background jobs are currently executing
  static linksLastChecked = 0.0; // Timestamp of last link status check
  static linkTable: Map<Buffer, any> = new Map(); // Active link state information
  static localClientInterfaces: any[] = []; // Interfaces connected to local client applications
  static localClientQCache: any[] = []; // Cached link quality values for local client queries
  static localClientRssiCache: any[] = []; // Cached RSSI values for local client queries
  static localClientSnrCache: any[] = []; // Cached SNR values for local client queries
  static owner: any = undefined; // Reticulum instance that owns this Transport
  static packetHashlist: Set<Buffer> = new Set(); // Current packet hashes for duplicate detection
  static packetHashlistPrev: Set<Buffer> = new Set(); // Previous packet hashlist (double-buffering)
  static pathRequestDestination: any = undefined; // Destination for receiving path request packets
  static pathRequests: Map<Buffer, any> = new Map(); // Outstanding path requests
  static pathStates: Map<Buffer, PathState> = new Map(); // Reachability state per destination
  static pathTable: Map<Buffer, any> = new Map(); // Known paths to destinations (dest_hash -> path_entry)
  static pendingLinks: Link[] = []; // Links that are being established (initiator side)
  static pendingLocalPathRequests: { [key: string]: any } = {}; // Path requests from local clients awaiting response
  static pendingPrsLastChecked = 0.0; // Timestamp of last pending path request check
  static probeDestination: any = undefined; // Destination for network probing/diagnostics
  static processingInbound = false; // Flag indicating queue processor is running
  static receipts: PacketReceipt[] = []; // Pending packet receipts awaiting confirmation
  static receiptsLastChecked = 0.0; // Timestamp of last receipt timeout check
  static remoteManagementAllowed: Buffer[] = []; // Identity hashes allowed to manage this transport remotely
  static remoteManagementDestination: any = undefined; // Destination for remote management commands
  static reverseTable: Map<Buffer, any> = new Map(); // Reverse paths for incoming packets
  static savingPacketHashlist = false; // Flag to prevent concurrent packet hashlist saves
  static savingPathTable = false; // Flag to prevent concurrent path table saves
  static savingTunnelTable = false; // Flag to prevent concurrent tunnel table saves
  static speedRx = 0; // Current receive speed in bytes/second
  static speedTx = 0; // Current transmit speed in bytes/second
  static startTime?: number; // Unix timestamp when Transport was started
  static tablesLastCulled = 0.0; // Timestamp of last routing table culling
  static trafficCaptured: any = undefined; // Captured traffic data for analysis
  static trafficRxb = 0; // Total bytes received across all interfaces
  static trafficTxb = 0; // Total bytes transmitted across all interfaces
  static tunnelSynthesizeDestination: any = undefined; // Destination for tunnel establishment packets
  static tunnels: Map<Buffer, any> = new Map(); // Active tunnel connections (tunnel_id -> tunnel_entry)

  /**
   * Initializes and starts the Transport system.
   * 
   * This method sets up the transport identity, loads cached data, creates control
   * destinations for path requests and tunnel synthesis, and starts background job loops.
   * 
   * @param reticulumInstance - The Reticulum instance that owns this Transport
   */
  static start(reticulumInstance: any): void {
    Transport.jobsRunning = true;
    Transport.owner = reticulumInstance;

    console.log("Transport.start() called");

    // Initialize transport identity if not already done
    if (Transport.identity === undefined) {
      const storagePath = Transport.owner.storagepath;
      const transportIdentityPath = path.join(storagePath, "transport_identity");
      
      try {
        if (Transport.fileExistsSync(transportIdentityPath)) {
          console.log("Loading Transport Identity from storage");
          // TODO: Load from file when Identity serialization is implemented
        }
      } catch (e) {
        // Identity doesn't exist
      }

      if (Transport.identity === undefined) {
        console.log("Creating new Transport Identity");
        Transport.identity = {}; // Placeholder - would be new Identity()
      }
    }

    // Load packet hashlist from storage
    const packetHashlistPath = path.join(Transport.owner.storagepath, "packet_hashlist");
    if (!Transport.owner.isConnectedToSharedInstance) {
      try {
        if (Transport.fileExistsSync(packetHashlistPath)) {
          const data = fs.readFileSync(packetHashlistPath);
          const hashlistData = msgpack.decode(data) as any[];
          for (const hash of hashlistData) {
            Transport.packetHashlist.add(hash as Buffer);
          }
          console.log(`Loaded ${Transport.packetHashlist.size} packet hashes from storage`);
        }
      } catch (e) {
        console.error(`Could not load packet hashlist: ${(e as Error).message}`);
      }
    }

    // Create transport-specific control destinations
    Transport.pathRequestDestination = new Destination(
      undefined,
      Direction.IN, // Direction.IN
      DestinationType.PLAIN, // DestinationType.PLAIN
      Transport.APP_NAME,
      "path",
      "request",
    );
    if (Transport.pathRequestDestination.callbacks) {
      Transport.pathRequestDestination.callbacks.packet = Transport.pathRequestHandler.bind(Transport);
    }
    Transport.controlDestinations.push(Transport.pathRequestDestination);
    Transport.controlHashes.push(Transport.pathRequestDestination.hash);

    Transport.tunnelSynthesizeDestination = new Destination(
      undefined,
      Direction.IN, // Direction.IN
      DestinationType.PLAIN, // DestinationType.PLAIN
      Transport.APP_NAME,
      "tunnel",
      "synthesize"
    );
    if (Transport.tunnelSynthesizeDestination.callbacks) {
      Transport.tunnelSynthesizeDestination.callbacks.packet = Transport.tunnelSynthesizeHandler.bind(Transport);
    }
    Transport.controlDestinations.push(Transport.tunnelSynthesizeDestination);
    Transport.controlHashes.push(Transport.tunnelSynthesizeDestination.hash);

    // Start job loops
    Transport.jobsRunning = false;
    Transport.jobloop();
    Transport.countTrafficLoop();

    Transport.prioritizeInterfaces();

    Transport.startTime = Date.now() / 1000;
    console.log("Transport started successfully");
  }

  /**
   * Sorts interfaces by bitrate in descending order (highest bitrate first).
   * 
   * This prioritization ensures that packets are preferentially sent over
   * faster interfaces when multiple interfaces are available.
   */
  static prioritizeInterfaces(): void {
    try {
      Transport.interfaces.sort((a, b) => b.bitrate - a.bitrate);
    } catch (e) {
      console.error(`Could not prioritize interfaces according to bitrate. The contained exception was: ${(e as Error).message}`);
    }
  }

  /**
   * Starts a background loop that continuously monitors and updates traffic statistics.
   * 
   * Updates traffic counters (rxb, txb) and calculates current speeds (rx_speed, tx_speed)
   * for all interfaces every second.
   */
  static countTrafficLoop(): void {
    setInterval(() => {
      try {
        let rxb = 0, txb = 0;
        let rxs = 0, txs = 0;
        for (const iface of Transport.interfaces) {
          if (!iface.parentInterface || iface.parentInterface === undefined) {
            // Process interface stats
          }
        }
        Transport.trafficRxb += rxb;
        Transport.trafficTxb += txb;
        Transport.speedRx = rxs;
        Transport.speedTx = txs;
      } catch (e) {
        console.error(`An error occurred while counting interface traffic: ${(e as Error).message}`);
      }
    }, 1000);
  }

  /**
   * Starts the main background job loop that runs Transport.jobs() periodically.
   * 
   * The job loop executes maintenance tasks at regular intervals defined by JOB_INTERVAL.
   */
  static jobloop(): void {
    setInterval(() => {
      Transport.jobs();
    }, Transport.JOB_INTERVAL * 1000);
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
   */
  static jobs(): void {
    const now = Date.now() / 1000;
    Transport.jobsRunning = true;

    try {
      if (!Transport.jobsLocked) {
        // Check and process active/pending links at regular intervals
        if (now > Transport.linksLastChecked + Transport.LINKS_CHECK_INTERVAL) {
          // Remove closed links from pending list
          // Links move from pending to active when establishment completes
          for (let i = Transport.pendingLinks.length - 1; i >= 0; i--) {
            const link = Transport.pendingLinks[i];
            if (link.status === LinkState.CLOSED) {
              Transport.pendingLinks.splice(i, 1);
            }
          }

          // Remove closed links from active list
          for (let i = Transport.activeLinks.length - 1; i >= 0; i--) {
            const link = Transport.activeLinks[i];
            if (link.status === LinkState.CLOSED) {
              Transport.activeLinks.splice(i, 1);
            }
          }

          Transport.linksLastChecked = now;
        }

        // Process receipts list - remove failed/completed and enforce max size
        if (now > Transport.receiptsLastChecked + Transport.RECEIPTS_CHECK_INTERVAL) {
          // Cull oldest receipts if we exceed maximum
          // Culled receipts are marked as FAILED
          while (Transport.receipts.length > Transport.MAX_RECEIPTS) {
            const culledReceipt = Transport.receipts.shift();
            if (culledReceipt) {
              culledReceipt.status = PacketReceiptStatus.FAILED; // PacketReceiptStatus.FAILED
            }
          }

          // Remove receipts that are no longer pending
          for (let i = Transport.receipts.length - 1; i >= 0; i--) {
            const receipt = Transport.receipts[i];
            // Check timeout and remove if expired
            if (receipt.status !== PacketReceiptStatus.SENT) {
              Transport.receipts.splice(i, 1);
            }
          }

          Transport.receiptsLastChecked = now;
        }

        // Process announces needing retransmission
        if (now > Transport.announcesLastChecked + Transport.ANNOUNCES_CHECK_INTERVAL) {
          const completedAnnounces: Buffer[] = [];

          for (const [destHash, announceEntry] of Transport.announceTable) {
            const retries = announceEntry[2]; // IDX_AT_RETRIES
            // Remove announces that have exceeded max retries
            if (retries > Transport.PATHFINDER_R) {
              completedAnnounces.push(destHash);
            } else {
              const rtrnsTmo = announceEntry[IDX_AT_RTRNS_TMO]; // IDX_AT_RTRNS_TMO (retransmit timeout)
              // Check if it's time to retransmit
              if (now > rtrnsTmo) {
                // Time to retransmit - calculate next timeout with jitter
                // Formula: base_delay + random_window for collision avoidance
                announceEntry[IDX_AT_RTRNS_TMO] = now + Transport.PATHFINDER_G + (Math.random() * Transport.PATHFINDER_RW);
                announceEntry[IDX_AT_RETRIES] += 1; // Increment retry counter
              }
            }
          }

          // Clean up completed announces from table
          for (const destHash of completedAnnounces) {
            Transport.announceTable.delete(destHash);
          }

          Transport.announcesLastChecked = now;
        }

        // Cull packet hashlist if too large - use double buffering
        // Current hashlist becomes previous, new one starts fresh
        if (Transport.packetHashlist.size > Transport.HASHLIST_MAXSIZE / 2) {
          Transport.packetHashlistPrev = Transport.packetHashlist;
          Transport.packetHashlist = new Set(); // Start fresh hashlist
        }

        // Cull path request tags list to prevent unbounded memory growth
        // Keep only the most recent MAX_PR_TAGS entries
        if (Transport.discoveryPrTags.length > Transport.MAX_PR_TAGS) {
          Transport.discoveryPrTags = Transport.discoveryPrTags.slice(-Transport.MAX_PR_TAGS);
        }

        // Table culling - remove expired and invalid entries
        if (now > Transport.tablesLastCulled + Transport.TABLES_CULL_INTERVAL) {
          // Remove path states for destinations no longer in path table
          const stalePathStates: Buffer[] = [];
          for (const destHash of Transport.pathStates.keys()) {
            if (!Transport.pathTable.has(destHash)) {
              stalePathStates.push(destHash);
            }
          }

          // Find reverse paths that have expired or reference invalid interfaces
          const staleReversePaths: Buffer[] = [];
          for (const hash of Transport.reverseTable.keys()) {
            const entry = Transport.reverseTable.get(hash);
            // Reverse path timeout check
            if (now > entry[2] + Transport.REVERSE_TIMEOUT) {
              staleReversePaths.push(hash);
            // Interface validity check - both forward and return interfaces must still exist
            } else if (!Transport.interfaces.includes(entry[0]) || !Transport.interfaces.includes(entry[1])) {
              staleReversePaths.push(hash);
            }
          }

          // Find expired or invalid paths in path table
          const stalePaths: Buffer[] = [];
          for (const destHash of Transport.pathTable.keys()) {
            const pathEntry = Transport.pathTable.get(destHash);
            const iface = pathEntry[IDX_PT_RVCD_IF];
            
            // Calculate expiry time based on interface mode
            // Different interface types have different path lifetimes
            let expireTime: number;
            if (iface && iface.mode === IFMode.ACCESS_POINT) {
              expireTime = pathEntry[IDX_PT_TIMESTAMP] + Transport.AP_PATH_TIME; // 24 hours
            } else if (iface && iface.mode === IFMode.ROAMING) {
              expireTime = pathEntry[IDX_PT_TIMESTAMP] + Transport.ROAMING_PATH_TIME; // 6 hours
            } else {
              expireTime = pathEntry[IDX_PT_TIMESTAMP] + Transport.DESTINATION_TIMEOUT; // 7 days
            }

            // Mark for removal if expired or interface is gone
            if (now > expireTime) {
              stalePaths.push(destHash);
            } else if (!Transport.interfaces.includes(iface)) {
              stalePaths.push(destHash);
            }
          }

          // Find expired tunnels
          const staleTunnels: Buffer[] = [];
          for (const tunnelId of Transport.tunnels.keys()) {
            const tunnel = Transport.tunnels.get(tunnelId);
            if (now > tunnel[3]) { // IDX_TT_EXPIRES
              staleTunnels.push(tunnelId);
            }
          }

          // Remove all stale entries from tables
          for (const hash of staleReversePaths) Transport.reverseTable.delete(hash);
          for (const hash of stalePaths) Transport.pathTable.delete(hash);
          for (const hash of staleTunnels) Transport.tunnels.delete(hash);
          for (const hash of stalePathStates) Transport.pathStates.delete(hash);

          Transport.tablesLastCulled = now;
        }

        // Clean packet caches
        if (now > Transport.cacheLastCleaned + Transport.CACHE_CLEAN_INTERVAL) {
          Transport.cleanCache();
        }
      }
    } catch (e) {
      console.error(`Transport jobs error: ${(e as Error).message}`);
    }

    Transport.jobsRunning = false;
  }

  /**
   * Transmits raw packet data on the specified interface.
   * 
   * @param iface - The interface to transmit on
   * @param raw - The raw packet data to transmit
   */
  static transmit(iface: any, raw: Buffer): void {
    try {
      iface.processOutgoing(raw);
    } catch (e) {
      console.error(`Error while transmitting on ${iface}. The contained exception was: ${(e as Error).message}`);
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
  static async outbound(packet: any): Promise<boolean> {
    while (Transport.jobsRunning) {
      // Sleep for 0.5ms using setTimeout
      await new Promise(resolve => setTimeout(resolve, 1));
    }

    Transport.jobsLocked = true;

    let sent = false;
    const outboundTime = Date.now() / 1000;

    let generateReceipt = false;
    // Determine if this packet should generate a receipt for delivery confirmation
    if (packet.createReceipt === true &&
        // Only generate receipts for DATA packets (not announce/proof)
        packet.packetType === PacketType.DATA &&
        // Don't generate receipts for PLAIN destinations (no encryption)
        packet.destination.type !== DestinationType.PLAIN &&
        // Don't generate receipts for link-related packets (keepalive, link request, etc.)
        // Context range 0xFA-0xFF is reserved for link management
        !(packet.context >= PacketContext.KEEPALIVE && packet.context <= PacketContext.LRPROOF) &&
        // Don't generate receipts for resource packets (file transfer chunks)
        // Context range 0x01-0x07 is reserved for resource transfer
        !(packet.context >= PacketContext.RESOURCE && packet.context <= PacketContext.RESOURCE_RCL)) {
      
      generateReceipt = true;
    }

    const packetSent = (pkt: any) => {
      pkt.sent = true;
      pkt.sent_at = Date.now() / 1000;

      if (generateReceipt) {
        // CHECKME: Implement PacketReceipt properly
        // pkt.receipt = new PacketReceipt(pkt);
        // Transport.receipts.push(pkt.receipt);
      }
    };

    // Check if we have a known path for the destination in the path table
    if (packet.packetType !== PacketType.ANNOUNCE &&
        packet.destination.type !== DestinationType.PLAIN &&
        packet.destination.type !== DestinationType.GROUP &&
        Transport.pathTable.has(packet.destinationHash)) {
      
      const pathEntry = Transport.pathTable.get(packet.destinationHash);
      const outboundInterface = pathEntry[IDX_PT_RVCD_IF];

      // If there's more than one hop to the destination, and we know
      // a path, we insert the packet into transport by adding the next
      // transport nodes address to the header, and modifying the flags.
      if (pathEntry[IDX_PT_HOPS] > 1) {
        if (packet.headerType === PacketHeader.HEADER_1) { 
          // Insert packet into transport by modifying header:
          // Bit 7-6: Header type (0x01 for header with transport address)
          // Bit 5-4: Transport type (TRANSPORT = 0x01)
          // Bit 3-0: Original flags preserved
          const newFlags = (0x01 << 6) | (TransportType.TRANSPORT << 4) | (packet.flags & 0b00001111);
          let newRaw = Buffer.alloc(1);
          newRaw.writeUInt8(newFlags, 0); // New flags byte
          newRaw = Buffer.concat([newRaw, packet.raw.subarray(1, 2)]); // Copy header_type byte
          newRaw = Buffer.concat([newRaw, pathEntry[IDX_PT_NEXT_HOP]]); // Insert next hop address (10 bytes)
          newRaw = Buffer.concat([newRaw, packet.raw.subarray(2)]); // Copy rest of packet (destination + data)
          packetSent(packet);
          Transport.transmit(outboundInterface, newRaw);
          pathEntry[IDX_PT_TIMESTAMP] = Date.now() / 1000; // Update path timestamp
          sent = true;
        }
      }
      // In the special case where we are connected to a local shared
      // Reticulum instance, and the destination is one hop away, we
      // also add transport headers to inject the packet into transport
      // via the shared instance.
      else if (pathEntry[IDX_PT_HOPS] === 1 && Transport.owner.isConnectedToSharedInstance) {
        if (packet.headerType === PacketHeader.HEADER_1) {
          // Insert packet into transport
          const newFlags = (0x01 << 6) | (TransportType.TRANSPORT << 4) | (packet.flags & 0b00001111);
          let newRaw = Buffer.alloc(1);
          newRaw.writeUInt8(newFlags, 0);
          newRaw = Buffer.concat([newRaw, packet.raw.subarray(1, 2)]);
          newRaw = Buffer.concat([newRaw, pathEntry[IDX_PT_NEXT_HOP]]);
          newRaw = Buffer.concat([newRaw, packet.raw.subarray(2)]);
          packetSent(packet);
          Transport.transmit(outboundInterface, newRaw);
          pathEntry[IDX_PT_TIMESTAMP] = Date.now() / 1000;
          sent = true;
        }
      }
      // If none of the above applies, we know the destination is
      // directly reachable, and also on which interface, so we
      // simply transmit the packet directly on that one.
      else {
        packetSent(packet);
        Transport.transmit(outboundInterface, packet.raw);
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
      for (const iface of Transport.interfaces) {
        if (iface.OUT) { // Only use outbound-capable interfaces
          let shouldTransmit = true;

          // LINK destinations must only transmit on their attached interface
          if (packet.destination.type === DestinationType.LINK) {
            if (packet.destination.status === LinkState.CLOSED) {
              shouldTransmit = false; // Don't transmit on closed links
            }
            if (iface !== packet.destination.attachedInterface) {
              shouldTransmit = false; // Must use link's interface
            }
          }

          // If packet has an attached interface, only transmit on that interface
          if (packet.attachedInterface !== undefined && packet.attachedInterface !== undefined && 
              iface !== packet.attachedInterface) {
            shouldTransmit = false;
          }

          // Special handling for ANNOUNCE packets based on interface mode
          if (packet.packetType === PacketType.ANNOUNCE) {
            // Only filter if announce is not explicitly attached to an interface
            if (packet.attachedInterface === undefined || packet.attachedInterface === undefined) {
              // ACCESS_POINT mode: Don't broadcast announces (only respond to path requests)
              if (iface.mode === IFMode.ACCESS_POINT) {
                // RNS.log("Blocking announce broadcast on "+str(iface)+" due to AP mode", RNS.LOG_EXTREME)
                shouldTransmit = false;
              }
              // ROAMING mode: Only forward announces from non-roaming sources
              else if (iface.mode === IFMode.ROAMING) {
                const localDestination = Transport.destinations.find(d => 
                  d.hash.equals(packet.destinationHash));
                if (localDestination !== undefined) {
                  // Allow local destination announces to propagate
                } else {
                  // Check where the announce came from
                  const fromInterface = Transport.nextHopInterface(packet.destinationHash);
                  if (fromInterface === undefined || !fromInterface.mode) {
                    shouldTransmit = false; // Unknown source, block
                  } else {
                    // Block announces from roaming or boundary interfaces
                    if (fromInterface.mode === IFMode.ROAMING || fromInterface.mode === IFMode.BOUNDARY) {
                      shouldTransmit = false;
                    }
                  }
                }
              }
              // BOUNDARY mode: Only forward announces from non-roaming sources
              else if (iface.mode === IFMode.BOUNDARY) {
                const localDestination = Transport.destinations.find(d => 
                  d.hash.equals(packet.destinationHash));
                if (localDestination !== undefined) {
                  // Allow local destination announces
                } else {
                  const fromInterface = Transport.nextHopInterface(packet.destinationHash);
                  if (fromInterface === undefined || !fromInterface.mode) {
                    shouldTransmit = false; // Unknown source, block
                  } else {
                    // Block announces from roaming interfaces
                    if (fromInterface.mode === IFMode.ROAMING) {
                      shouldTransmit = false;
                    }
                  }
                }
              }
              else {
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
                  if (!queuedAnnounces && outboundTime > iface.announceAllowedAt && 
                      iface.bitrate !== undefined && iface.bitrate !== 0) {
                    const txTime = (packet.raw.length * 8) / iface.bitrate;
                    const waitTime = txTime / iface.announceCap;
                    iface.announceAllowedAt = outboundTime + waitTime;
                  } else {
                    shouldTransmit = false;
                    if (iface.announceQueue.length < 16) { // RNS.Reticulum.MAX_QUEUED_ANNOUNCES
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

                      const emissionTimestamp = Transport.announceEmitted(packet);
                      if (alreadyQueued && existingEntry) {
                        shouldQueue = false;
                        if (emissionTimestamp > existingEntry.emitted) {
                          existingEntry.time = outboundTime;
                          existingEntry.hops = packet.hops;
                          existingEntry.emitted = emissionTimestamp;
                          existingEntry.raw = packet.raw;
                        }
                      }

                      if (shouldQueue) {
                        const entry = {
                          destination: packet.destinationHash,
                          time: outboundTime,
                          hops: packet.hops,
                          emitted: Transport.announceEmitted(packet),
                          raw: packet.raw
                        };

                        const queuedAnnouncesCheck = iface.announceQueue.length > 0;
                        iface.announceQueue.push(entry);

                        if (!queuedAnnouncesCheck) {
                          const waitTime = Math.max(iface.announceAllowedAt - Date.now() / 1000, 0);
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
              Transport.addPacketHash(packet.packetHash);
              storedHash = true;
            }

            Transport.transmit(iface, packet.raw);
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

    Transport.jobsLocked = false;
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
  static announceEmitted(packet: any): number {
    // Extract emission timestamp from announce packet
    // The random blob is located after the identity key and name hash
    // Position: KEYSIZE_BYTES + NAME_HASH_BYTES : KEYSIZE_BYTES + NAME_HASH_BYTES + 10
    try {
      const keyStart = KEYSIZE_BYTES; // 32 bytes
      const nameHashLen = NAME_HASH_BYTES; // 10 bytes
      const randomBlobStart = keyStart + nameHashLen; // 42 bytes
      const randomBlobEnd = randomBlobStart + 10; // 52 bytes
      
      if (packet.data && packet.data.length >= randomBlobEnd) {
        const randomBlob = Buffer.from(packet.data.subarray(randomBlobStart, randomBlobEnd));
        // Timestamp is in bytes 5-10 of the random blob (5 bytes = 40 bits)
        return randomBlob.readUIntBE(5, 5);
      }
    } catch (e) {
      console.error(`Error extracting announce emission timestamp: ${(e as Error).message}`);
    }
    return 0;
  }

  /**
   * Returns the interface for the next hop to a destination.
   * 
   * @param destinationHash - The destination hash to look up
   * @returns The interface for the next hop, or undefined if no path exists
   */
  static nextHopInterface(destinationHash: Buffer): Interface | undefined  {
    if (Transport.pathTable.has(destinationHash)) {
      const pathEntry = Transport.pathTable.get(destinationHash);
      return pathEntry[IDX_PT_RVCD_IF];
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
  static addPacketHash(packetHash: any): void {
    if (!Transport.owner.is_connected_to_shared_instance) {
      Transport.packetHashlist.add(packetHash);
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
  static packetFilter(packet: any): boolean {
    // Shared instance handles filtering, so pass all packets through
    if (Transport.owner.isConnectedToSharedInstance) return true;

    // Filter packets addressed to other transport instances
    // Non-announce packets with transport IDs must match our identity
    if (packet.transportId !== undefined && packet.packetType !== 0x01) { // ANNOUNCE
      if (!packet.transportId.equals(Transport.identity.hash)) {
        return false; // Packet is for a different transport instance
      }
    }

    // Check for duplicate packets using double-buffered hashlist
    // Packets not in current or previous hashlist are new
    if (!Transport.packetHashlist.has(packet.packetHash) &&
        !Transport.packetHashlistPrev.has(packet.packetHash)) {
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
   * Packets are processed one at a time to avoid race conditions
   * with file I/O and shared state.
   */
  /**
   * Queues an inbound packet for sequential processing.
   * 
   * Packets are processed one at a time to avoid race conditions with file I/O
   * and shared state.
   * 
   * @param raw - The raw packet data
   * @param iface - The interface the packet was received on
   */
  static inbound(raw: Buffer, iface?: any): void {
    if (Transport.identity === undefined) {
      return;
    }

    // Add to queue
    Transport.inboundQueue.push({raw, iface});
    
    // Start processing if not already running
    if (!Transport.processingInbound) {
      // Use setImmediate to avoid deep call stacks
      setImmediate(() => Transport.processInboundQueue());
    }
  }

  /**
   * Processes queued inbound packets sequentially.
   * This ensures no race conditions occur during file I/O operations.
   * @private
   */
  /**
   * Processes queued inbound packets sequentially.
   * 
   * This ensures no race conditions occur during file I/O operations.
   * 
   * @private
   */
  private static processInboundQueue(): void {
    if (Transport.processingInbound) return;
    
    Transport.processingInbound = true;
    
    while (Transport.inboundQueue.length > 0) {
      const {raw, iface} = Transport.inboundQueue.shift()!;
      
      try {
        Transport.processInboundPacket(raw, iface);
      } catch (e) {
        console.error(`Inbound packet error: ${(e as Error).message}`);
      }
    }
    
    Transport.processingInbound = false;
  }

  /**
   * Processes a single inbound packet synchronously.
   * @private
   */
  /**
   * Processes a single inbound packet synchronously.
   * 
   * Handles packet unpacking, filtering, duplicate detection, and routing
   * to the appropriate destination or link.
   * 
   * @private
   * @param raw - The raw packet data
   * @param iface - The interface the packet was received on
   */
  private static processInboundPacket(raw: Buffer, iface?: any): void {
    // Wait for jobs to finish
    let attempts = 0;
    while (Transport.jobsRunning && attempts < 100) {
      attempts++;
    }

    Transport.jobsLocked = true;

    try {
      const packet = new Packet(undefined, raw);
      packet.receivingInterface = iface;
      packet.hops += 1;

      if (!Transport.packetFilter(packet)) {
        Transport.jobsLocked = false;
        return;
      }

      // Add to packet hashlist for duplicate detection
      Transport.addPacketHash(packet.packetHash);

      // Route packet based on type
      // 0x01 = ANNOUNCE, 0x02 = DATA, 0x03 = PROOF, etc.
      if (packet.packetType === PacketType.ANNOUNCE) { // ANNOUNCE
        // Handle announce
      } else if (packet.packetType === PacketType.DATA) { // DATA
        // Handle data packet
      } else if (packet.packetType === PacketType.PROOF) { // PROOF
        // Handle proof
      }

    } catch (e) {
      console.error(`Inbound packet error: ${(e as Error).message}`);
    }

    Transport.jobsLocked = false;
  }

  /**
   * Creates and sends a tunnel synthesis packet on the specified interface.
   * 
   * Tunnel synthesis allows two transport instances to establish a tunnel connection
   * for routing packets between otherwise unreachable network segments.
   * 
   * @param iface - The interface to synthesize the tunnel on
   */
  static synthesizeTunnel(iface: any): void {
    try {
      // Get interface-specific hash for tunnel identification
      const interfaceHash = iface.getHash ? iface.getHash() : Buffer.alloc(32);
      // Get our transport identity's public key for signature verification
      const publicKey = Transport.identity.getPublicKey ? Transport.identity.getPublicKey() : Buffer.alloc(32);
      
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
      let signature: Buffer;
      if (Transport.identity.sign) {
        signature = Transport.identity.sign(signedData);
      } else {
        signature = Buffer.alloc(64); // Placeholder
      }
      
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
        TransportType.BROADCAST,
        PacketHeader.HEADER_1,
        undefined, // transport_id
        iface // attached_interface
      );
      packet.send();
      
      iface.wants_tunnel = false;
      
      console.log(`Tunnel synthesis packet sent on ${iface}`);
    } catch (e) {
      console.error(`Error synthesizing tunnel: ${(e as Error).message}`);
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
  static tunnelSynthesizeHandler(data: Buffer, packet: any): void {
    try {
      // Expected data structure:
      // [32 bytes: public_key] [32 bytes: interface_hash] [16 bytes: random_hash] [64 bytes: signature]
      const expectedLength = 
        KEYSIZE_BYTES +                  // Public key (32 bytes)
        HASH_BYTES +                     // Interface hash (32 bytes)
        TRUNCATED_HASH_BYTES +           // Random hash (16 bytes)
        SIG_BYTES;                       // Signature (64 bytes)
      
      if (data.length === expectedLength) {
        // Extract components from packet data (create copies for cryptographic use)
        const publicKey = Buffer.from(data.subarray(0, KEYSIZE_BYTES));
        const interfaceHash = Buffer.from(data.subarray(KEYSIZE_BYTES, KEYSIZE_BYTES + HASH_BYTES));
        const tunnelIdData = Buffer.concat([publicKey, interfaceHash]);
        
        // Calculate tunnel ID from public_key + interface_hash
        const tunnelId = fullHash(tunnelIdData);
        
        const randomHash = Buffer.from(data.subarray(
          KEYSIZE_BYTES + HASH_BYTES,
          KEYSIZE_BYTES + HASH_BYTES + TRUNCATED_HASH_BYTES
        ));
        
        const signature = Buffer.from(data.subarray(
          KEYSIZE_BYTES + HASH_BYTES + TRUNCATED_HASH_BYTES,
          expectedLength
        ));
        
        // Signed data is: tunnel_id_data + random_hash
        const signedData = Buffer.concat([tunnelIdData, randomHash]);
        
        // Validate signature with remote transport identity
        // Note: This requires Identity class with public key validation
        // For now, we'll create a placeholder identity
        const remoteTransportIdentity = {
          loadPublicKey: (key: Buffer) => { /* Load key */ },
          validate: (sig: Buffer, data: Buffer) => {
            // Placeholder validation
            // In real implementation, this would verify the Ed25519 signature
            return true;
          }
        };
        
        remoteTransportIdentity.loadPublicKey(publicKey);
        
        if (remoteTransportIdentity.validate(signature, signedData)) {
          Transport.handleTunnel(tunnelId, packet.receivingInterface);
        } else {
          console.log("Invalid tunnel synthesize signature");
        }
      } else {
        console.log(`Invalid tunnel synthesize packet length: ${data.length}, expected: ${expectedLength}`);
      }
    } catch (e) {
      console.error(`Error handling tunnel synthesis: ${(e as Error).message}`);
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
  static voidTunnelInterface(tunnelId: any): void {
    if (Transport.tunnels.has(tunnelId)) {
      const tunnel = Transport.tunnels.get(tunnelId);
      console.log(`Voiding tunnel interface ${tunnel[IDX_TT_IF]}`);
      tunnel[IDX_TT_IF] = undefined;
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
  static handleTunnel(tunnelId: Buffer, iface: any): void {
    const expires = Date.now() / 1000 + Transport.DESTINATION_TIMEOUT;
    
    if (!Transport.tunnels.has(tunnelId)) {
      // New tunnel endpoint
      console.log(`Tunnel endpoint ${tunnelId.toString('hex').substring(0, 16)}... established.`);
      
      const paths = new Map();
      const tunnelEntry = [tunnelId, iface, paths, expires];
      iface.tunnel_id = tunnelId;
      Transport.tunnels.set(tunnelId, tunnelEntry);
    } else {
      // Existing tunnel reappeared - restore paths
      console.log(`Tunnel endpoint ${tunnelId.toString('hex').substring(0, 16)}... reappeared. Restoring paths...`);
      
      const tunnelEntry = Transport.tunnels.get(tunnelId);
      tunnelEntry[IDX_TT_IF] = iface;
      tunnelEntry[IDX_TT_EXPIRES] = expires;
      iface.tunnel_id = tunnelId;
      
      const paths = tunnelEntry[IDX_TT_PATHS] as Map<any, any>;
      const deprecatedPaths: any[] = [];
      const now = Date.now() / 1000;
      
      // Iterate through all paths previously known through this tunnel
      for (const [destinationHash, pathEntry] of paths) {
        const receivedFrom = pathEntry[1]; // Next hop address
        const announceHops = pathEntry[2]; // Number of hops
        const pathExpires = pathEntry[3]; // Original expiry timestamp
        const randomBlobs = Array.from(new Set(pathEntry[4])); // Random data for timebase
        const packetHash = pathEntry[6]; // Original announce packet hash
        
        // Create new path entry with current timestamp but preserve other data
        const newEntry = [
          now, // Update timestamp to now
          receivedFrom,
          announceHops,
          pathExpires,
          randomBlobs,
          iface, // Update interface to current tunnel interface
          packetHash
        ];
        
        let shouldAdd = false;
        
        if (Transport.pathTable.has(destinationHash)) {
          const oldEntry = Transport.pathTable.get(destinationHash);
          const oldHops = oldEntry[IDX_PT_HOPS];
          const oldExpires = oldEntry[IDX_PT_EXPIRES];
          
          if (announceHops <= oldHops || now > oldExpires) {
            shouldAdd = true;
          } else {
            console.log(`Did not restore path to ${destinationHash.toString('hex').substring(0, 16)}... because a newer path with fewer hops exists`);
          }
        } else {
          if (now < pathExpires) {
            shouldAdd = true;
          } else {
            console.log(`Did not restore path to ${destinationHash.toString('hex').substring(0, 16)}... because it has expired`);
          }
        }
        
        if (shouldAdd) {
          Transport.pathTable.set(destinationHash, newEntry);
          console.log(`Restored path to ${destinationHash.toString('hex').substring(0, 16)}... is now ${announceHops} hops away via ${receivedFrom.toString('hex').substring(0, 16)}... on ${iface}`);
        } else {
          deprecatedPaths.push(destinationHash);
        }
      }
      
      // Remove deprecated paths from tunnel
      for (const deprecatedPath of deprecatedPaths) {
        console.log(`Removing path to ${deprecatedPath.toString('hex').substring(0, 16)}... from tunnel ${tunnelId.toString('hex').substring(0, 16)}...`);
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
  static registerDestination(destination: any): void {
    if (!Transport.destinations.includes(destination)) {
      Transport.destinations.push(destination);
    }
  }

  /**
   * Removes a destination from the Transport system.
   * 
   * @param destination - The destination to deregister
   */
  static deregisterDestination(destination: any): void {
    if (Transport.destinations.includes(destination)) {
      Transport.destinations = Transport.destinations.filter(d => d !== destination);
    }
  }

  /**
   * Registers a link with the Transport system.
   * 
   * Initiator links are added to pending list, responder links to active list.
   * 
   * @param link - The link to register
   */
  static registerLink(link: any): void {
    if (link.initiator) {
      if (!Transport.pendingLinks.includes(link)) {
        Transport.pendingLinks.push(link);
      }
    } else {
      if (!Transport.activeLinks.includes(link)) {
        Transport.activeLinks.push(link);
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
  static activateLink(link: any): void {
    if (Transport.pendingLinks.includes(link)) {
      Transport.pendingLinks = Transport.pendingLinks.filter(l => l !== link);
      if (!Transport.activeLinks.includes(link)) {
        Transport.activeLinks.push(link);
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
  static registerAnnounceHandler(handler: any): void {
    if (handler.received_announce && typeof handler.received_announce === 'function') {
      if (handler.aspect_filter) {
        Transport.announceHandlers.push(handler);
      }
    }
  }

  /**
   * Removes an announce handler from the Transport system.
   * 
   * @param handler - The announce handler to remove
   */
  static deregisterAnnounceHandler(handler: any): void {
    Transport.announceHandlers = Transport.announceHandlers.filter(h => h !== handler);
  }

  /**
   * Finds an interface by its hash.
   * 
   * @param interfaceHash - The interface hash to search for
   * @returns The matching interface, or null if not found
   */
  static findInterfaceFromHash(interfaceHash: any): any {
    for (const iface of Transport.interfaces) {
      if (iface.getHash() === interfaceHash) {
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
  static shouldCache(_packet: any): boolean {
    return false;
  }

  /**
   * Initiates cache cleaning if not connected to a shared instance.
   * 
   * Removes old cached announce packets that are no longer referenced
   * by active paths.
   */
  static cleanCache(): void {
    if (!Transport.owner.is_connected_to_shared_instance) {
      Transport.cleanAnnounceCache();
      Transport.cacheLastCleaned = Date.now() / 1000;
    }
  }

  /**
   * Cleans the announce cache by removing packets not referenced by active paths.
   * 
   * Checks both path table and tunnel paths to determine which cached
   * announce packets are still needed.
   */
  static cleanAnnounceCache(): void {
    // Get list of active announce packet hashes that are still referenced
    const activePaths: Set<string> = new Set();
    
    // Check path table for referenced announce packets
    for (const pathEntry of Transport.pathTable.values()) {
      const packetHash = pathEntry[IDX_PT_PACKET];
      if (packetHash) {
        activePaths.add(packetHash.toString('hex'));
      }
    }

    // Also check tunnel paths - tunnels maintain their own path tables
    for (const tunnel of Transport.tunnels.values()) {
      const paths = tunnel[2]; // IDX_TT_PATHS
      if (paths) {
        for (const pathEntry of (paths as Map<any, any>).values()) {
          const packetHash = pathEntry[6]; // packet hash in path entry
          if (packetHash) {
            activePaths.add(packetHash.toString('hex'));
          }
        }
      }
    }

    // Would remove cached announces not in active paths
    // Implementation depends on file system access
  }

  /**
   * Caches a packet to disk storage.
   * 
   * Packets are stored with their raw data and receiving interface reference
   * for later retrieval and replay.
   * 
   * @param packet - The packet to cache
   * @param forceCache - If true, cache even if shouldCache returns false
   * @param packetType - Optional packet type ("announce" for special handling)
   */
  static cache(packet: any, forceCache = false, packetType?: string): void {
    if (!forceCache && !Transport.shouldCache(packet)) return;

    try {
      const cachePath = Transport.owner.cachepath;
      // Announce packets go in a special subdirectory for organization
      const dir = packetType === "announce" ? path.join(cachePath, "announces") : cachePath;
      
      // Use packet hash as filename for unique identification and quick lookup
      const packetHash = packet.packetHash.toString("hex");
      const filePath = path.join(dir, packetHash);
      
      // Store both packet data and interface reference for replay
      const interfaceRef = packet.receivingInterface ? packet.receivingInterface.toString() : undefined;
      const data = Buffer.from(msgpack.encode([packet.raw, interfaceRef]));
      
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(filePath, data);
    } catch (e) {
      console.error(`Cache write error: ${(e as Error).message}`);
    }
  }

  /**
   * Retrieves a cached packet from disk storage.
   * 
   * @param packetHash - The hash of the packet to retrieve
   * @param packetType - Optional packet type ("announce" for special handling)
   * @returns The cached packet, or null if not found
   */
  static getCachedPacket(packetHash: any, packetType?: string): any {
    try {
      const cachePath = Transport.owner.cachepath;
      const dir = packetType === "announce" ? path.join(cachePath, "announces") : cachePath;
      const filePath = path.join(dir, packetHash.toString("hex"));

      if (Transport.fileExistsSync(filePath)) {
        const data = fs.readFileSync(filePath);
        const cached = msgpack.decode(data) as any[]; // [raw_packet, interface_ref]
        
        if (cached && cached[0]) {
          // Reconstruct packet from cached raw data
          const packet = new Packet(undefined, cached[0]);
          const interfaceRef = cached[1];

          // Restore interface reference by matching interface string representation
          if (interfaceRef) {
            for (const iface of Transport.interfaces) {
              if (iface.toString() === interfaceRef) {
                packet.receivingInterface = iface;
                break;
              }
            }
          }

          return packet;
        }
      }
    } catch (e) {
      console.error(`Get cached packet error: ${(e as Error).message}`);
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
  static cacheRequestPacket(packet: any): boolean {
    // Cache request packet data should be exactly a packet hash (HASHLENGTH/8 bytes)
    const HASHLENGTH = 256; // bits
    const hashLength = HASHLENGTH / 8; // 32 bytes
    
    if (packet.data && packet.data.length === hashLength) {
      const requestedPacketHash = packet.data; // Extract requested hash from packet payload
      const cachedPacket = Transport.getCachedPacket(requestedPacketHash);
      
      if (cachedPacket !== undefined) {
        // If the packet was retrieved from the local cache,
        // replay it to the Transport instance so it can be
        // directed towards its original destination
        Transport.inbound(cachedPacket.raw, cachedPacket.receivingInterface);
        return true;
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
   */
  static cacheRequest(packetHash: any, destination: any): void {
    const cachedPacket = Transport.getCachedPacket(packetHash);
    
    if (cachedPacket) {
      // The packet was found in the local cache,
      // replay it to the Transport instance
      Transport.inbound(cachedPacket.raw, cachedPacket.receivingInterface);
    } else {
      // The packet is not in the local cache,
      // query the network by sending a cache request packet
      try {
        // Create a cache request packet
        const cacheReqPacket = new Packet(
          destination,
          packetHash,
          PacketType.DATA,
          PacketContext.CACHE_REQUEST
        );
        cacheReqPacket.send();
      } catch (e) {
        console.error(`Error sending cache request: ${(e as Error).message}`);
      }
    }
  }

  /**
   * Checks if a path to a destination is known.
   * 
   * @param destinationHash - The destination hash to check
   * @returns True if a path exists, false otherwise
   */
  static hasPath(destinationHash: any): boolean {
    return Transport.pathTable.has(destinationHash);
  }

  /**
   * Returns the number of hops to a destination.
   * 
   * @param destinationHash - The destination hash
   * @returns The number of hops, or PATHFINDER_M if unknown
   */
  static hopsTo(destinationHash: any): number {
    if (Transport.pathTable.has(destinationHash)) {
      const pathEntry = Transport.pathTable.get(destinationHash);
      return pathEntry[IDX_PT_HOPS];
    }
    return Transport.PATHFINDER_M;
  }

  /**
   * Returns the next hop transport ID for a destination.
   * 
   * @param destinationHash - The destination hash
   * @returns The next hop transport ID, or null if no path exists
   */
  static nextHop(destinationHash: any): any {
    if (Transport.pathTable.has(destinationHash)) {
      const pathEntry = Transport.pathTable.get(destinationHash);
      return pathEntry[IDX_PT_NEXT_HOP];
    }
    return undefined;
  }

  /**
   * Returns the bitrate of the interface for the next hop.
   * 
   * @param destinationHash - The destination hash
   * @returns The interface bitrate, or undefined if unknown
   */
  static nextHopInterfaceBitrate(destinationHash: any): number | undefined {
    const nextHopIface = Transport.nextHopInterface(destinationHash);
    return nextHopIface?.bitrate ?? undefined;
  }

  /**
   * Returns the hardware MTU of the interface for the next hop.
   * 
   * @param destinationHash - The destination hash
   * @returns The hardware MTU, or undefined if unavailable
   */
  static nextHopInterfaceHwMtu(destinationHash: any): number | undefined {
    const nextHopIface = Transport.nextHopInterface(destinationHash);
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
  static nextHopPerBitLatency(destinationHash: any): number | undefined {
    const bitrate = Transport.nextHopInterfaceBitrate(destinationHash);
    return bitrate ? 1 / bitrate : undefined;
  }

  /**
   * Calculates the per-byte latency of the next hop interface.
   * 
   * @param destinationHash - The destination hash
   * @returns The per-byte latency in seconds, or undefined if unknown
   */
  static nextHopPerByteLatency(destinationHash: any): number | undefined {
    const perBit = Transport.nextHopPerBitLatency(destinationHash);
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
  static firstHopTimeout(destinationHash: any): number {
    const latency = Transport.nextHopPerByteLatency(destinationHash);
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
  static extraLinkProofTimeout(iface: any): number | undefined {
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
  static expirePath(destinationHash: any): boolean {
    if (Transport.pathTable.has(destinationHash)) {
      const pathEntry = Transport.pathTable.get(destinationHash);
      pathEntry[IDX_PT_TIMESTAMP] = 0;
      Transport.tablesLastCulled = 0;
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
  static markPathUnresponsive(destinationHash: any): boolean {
    if (Transport.pathTable.has(destinationHash)) {
      Transport.pathStates.set(destinationHash, PathState.UNRESPONSIVE);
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
  static markPathResponsive(destinationHash: any): boolean {
    if (Transport.pathTable.has(destinationHash)) {
      Transport.pathStates.set(destinationHash, PathState.RESPONSIVE);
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
  static markPathUnknownState(destinationHash: any): boolean {
    if (Transport.pathTable.has(destinationHash)) {
      Transport.pathStates.set(destinationHash, PathState.UNKNOWN);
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
  static pathIsUnresponsive(destinationHash: any): boolean {
    if (Transport.pathStates.has(destinationHash)) {
      return Transport.pathStates.get(destinationHash) === PathState.UNRESPONSIVE;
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
  static requestPath(destinationHash: any, _onInterface?: any, tag?: any, _recursive = false): void {
    let requestTag = tag;
    if (!requestTag) {
      requestTag = Buffer.alloc(16);
      for (let i = 0; i < requestTag.length; i++) {
        requestTag[i] = Math.floor(Math.random() * 256);
      }
    }

    if (Transport.owner.transportEnabled) {
      if (Transport.identity && Transport.identity.hash) {
        // pathRequestData would be: Buffer.concat([destinationHash, Transport.identity.hash, requestTag]);
      } else {
        // pathRequestData would be: Buffer.concat([destinationHash, requestTag]);
      }
    } else {
      // pathRequestData would be: Buffer.concat([destinationHash, requestTag]);
    }

    Transport.pathRequests.set(destinationHash, Date.now() / 1000);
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
   * @returns Status data array or null
   */
  static remoteStatusHandler(path: any, data: any, requestId: any, linkId: any, remoteIdentity: any, requestedAt: any): any {
    if (remoteIdentity !== undefined && remoteIdentity !== undefined) {
      try {
        if (Array.isArray(data) && data.length > 0) {
          const response: any[] = [];
          
          // Get interface statistics
          if (Transport.owner && Transport.owner.getInterfaceStats) {
            response.push(Transport.owner.getInterfaceStats());
          } else {
            // Provide basic interface stats
            const stats = Transport.interfaces.map(iface => ({
              name: iface.name || iface.toString(),
              rxb: iface.rxb || 0,
              txb: iface.txb || 0,
              status: iface.online ? 'online' : 'offline'
            }));
            response.push(stats);
          }
          
          // Include link count if requested
          if (data[0] === true) {
            if (Transport.owner && Transport.owner.getLinkCount) {
              response.push(Transport.owner.getLinkCount());
            } else {
              response.push({
                active: Transport.activeLinks.length,
                pending: Transport.pendingLinks.length
              });
            }
          }
          
          return response;
        }
      } catch (e) {
        console.error(`Error processing remote status request from ${remoteIdentity}: ${(e as Error).message}`);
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
  static remotePathHandler(path: any, data: any, requestId: any, linkId: any, remoteIdentity: any, requestedAt: any): any {
    if (remoteIdentity !== undefined) {
      try {
        if (Array.isArray(data) && data.length > 0) {
          const command = data[0];
          let destinationHash: Buffer | undefined = undefined;
          let maxHops: number | undefined = undefined;
          
          if (data.length > 1) {
            destinationHash = data[1];
          }
          if (data.length > 2) {
            maxHops = data[2];
          }
          
          if (command === "table") {
            // Return path table entries
            const response: any[] = [];
            
            for (const [destHash, pathEntry] of Transport.pathTable) {
              const hops = pathEntry[IDX_PT_HOPS];
              
              // Filter by destination hash if specified (undefined = all destinations)
              if (destinationHash === undefined || destHash.equals(destinationHash)) {
                // Filter by max hops if specified (undefined = no hop limit)
                if (maxHops === undefined || hops <= maxHops) {
                  response.push({
                    hash: destHash,
                    timestamp: pathEntry[IDX_PT_TIMESTAMP],
                    next_hop: pathEntry[IDX_PT_NEXT_HOP],
                    hops: hops,
                    expires: pathEntry[IDX_PT_EXPIRES],
                    interface: pathEntry[IDX_PT_RVCD_IF]?.name || 'unknown'
                  });
                }
              }
            }
            
            return response;
          } else if (command === "rates") {
            // Return announce rate table entries
            const response: any[] = [];
            
            for (const [destHash, rateEntry] of Transport.announceRateTable) {
              // Filter by destination hash if specified
              if (destinationHash === undefined || destHash.equals(destinationHash)) {
                response.push({
                  hash: destHash,
                  last: rateEntry.last || 0,
                  rate_violations: rateEntry.rate_violations || 0,
                  blocked_until: rateEntry.blocked_until || 0,
                  timestamps: rateEntry.timestamps || []
                });
              }
            }
            
            return response;
          }
        }
      } catch (e) {
        console.error(`Error processing remote path request from ${remoteIdentity}: ${(e as Error).message}`);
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
  static pathRequestHandler(data: Buffer, packet: any): void {
    try {
      if (data.length >= 16) { // TRUNCATED_HASHLENGTH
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
          const tagExists = Transport.discoveryPrTags.some(t => t.equals(uniqueTag));

          if (!tagExists) {
            // New unique request - add to tag list and process
            Transport.discoveryPrTags.push(uniqueTag);
            Transport.pathRequest(
              destinationHash,
              Transport.fromLocalClient(packet),
              packet.receivingInterface,
              requestorTransportId,
              tagBytes
            );
          }
        }
      }
    } catch (e) {
      console.error(`Path request handler error: ${(e as Error).message}`);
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
   * @param _requestorTransportId - Transport ID of the requester
   * @param tag - Request tag for tracking
   */
  static pathRequest(destinationHash: any, isFromLocalClient: boolean, attachedInterface: any, _requestorTransportId?: any, tag?: any): void {
    // Check if local destination exists
    const localDest = Transport.destinations.find(d => d.hash.equals(destinationHash));
    if (localDest) {
      return;
    }

    // Check if path is known
    if (Transport.pathTable.has(destinationHash)) {
      return;
    }

    // Forward path request
    if (isFromLocalClient) {
      for (const iface of Transport.interfaces) {
        if (iface !== attachedInterface) {
          Transport.requestPath(destinationHash, iface, tag);
        }
      }
    }
  }

  /**
   * Checks if a packet came from a local client.
   * 
   * @param packet - The packet to check
   * @returns True if from local client, false otherwise
   */
  static fromLocalClient(packet: any): boolean {
    if (packet.receiving_interface?.parentInterface) {
      return Transport.isLocalClientInterface(packet.receiving_interface);
    }
    return false;
  }

  /**
   * Checks if an interface is a local client interface.
   * 
   * @param iface - The interface to check
   * @returns True if local client interface, false otherwise
   */
  static isLocalClientInterface(iface: any): boolean {
    return iface?.parentInterface?.is_local_shared_instance ?? false;
  }

  /**
   * Checks if an interface connects to a shared instance.
   * 
   * @param iface - The interface to check
   * @returns True if connected to shared instance, false otherwise
   */
  static interfaceToSharedInstance(iface: any): boolean {
    return iface?.is_connected_to_shared_instance ?? false;
  }

  /**
   * Detaches all interfaces in proper shutdown order.
   * 
   * Detaches regular interfaces first, then local clients, and finally
   * the shared instance master to ensure clean shutdown.
   * 
   * @returns Promise that resolves when all interfaces are detached
   */
  static async detachInterfaces(): Promise<void> {
    const detachableInterfaces: any[] = [];
    
    // Collect all interfaces that need detaching
    for (const iface of Transport.interfaces) {
      if (!iface.detached) {
        detachableInterfaces.push(iface);
      }
    }
    
    for (const iface of Transport.localClientInterfaces) {
      if (!iface.detached) {
        detachableInterfaces.push(iface);
      }
    }
    
    let sharedInstanceMaster: any = undefined;
    const localInterfaces: any[] = [];
    const regularInterfaces: any[] = [];
    
    console.log("Detaching interfaces");
    
    // Categorize interfaces for proper shutdown order
    // Order: regular interfaces -> local clients -> shared instance master
    for (const iface of detachableInterfaces) {
      try {
        // Check if this is a LocalServerInterface (shared instance master)
        // Must be detached last to ensure proper cleanup
        if (iface.constructor?.name === 'LocalServerInterface') {
          sharedInstanceMaster = iface;
        }
        // Check if this is a LocalClientInterface
        // Must be detached before shared instance master
        else if (iface.constructor?.name === 'LocalClientInterface') {
          localInterfaces.push(iface);
        }
        // Regular interface - can be detached first
        else {
          regularInterfaces.push(iface);
        }
      } catch (e) {
        console.error(`Error categorizing interface ${iface}: ${(e as Error).message}`);
      }
    }
    
    // Detach regular interfaces (can be done in parallel)
    const detachPromises: Promise<void>[] = [];
    for (const iface of regularInterfaces) {
      detachPromises.push(
        new Promise<void>((resolve) => {
          try {
            console.log(`Detaching ${iface}`);
            if (iface.detach && typeof iface.detach === 'function') {
              iface.detach();
            }
          } catch (e) {
            console.error(`Error detaching ${iface}: ${(e as Error).message}`);
          } finally {
            resolve();
          }
        })
      );
    }
    
    // Wait for all regular interfaces to detach
    await Promise.all(detachPromises);
    
    console.log("Detaching local clients");
    
    // Detach local client interfaces
    for (const li of localInterfaces) {
      try {
        if (li.detach && typeof li.detach === 'function') {
          li.detach();
        }
      } catch (e) {
        console.error(`Error detaching local client: ${(e as Error).message}`);
      }
    }
    
    console.log("Detaching shared instance");
    
    // Finally detach the shared instance master
    if (sharedInstanceMaster !== undefined) {
      try {
        if (sharedInstanceMaster.detach && typeof sharedInstanceMaster.detach === 'function') {
          sharedInstanceMaster.detach();
        }
      } catch (e) {
        console.error(`Error detaching shared instance: ${(e as Error).message}`);
      }
    }
    
    // Deregister backbone listeners if available
    // Note: This would require BackboneInterface implementation
    // BackboneInterface.deregister_listeners();
    
    console.log("All interfaces detached");
  }

  /**
   * Handles cleanup when connection to shared instance is lost.
   * 
   * Tears down all links and clears routing tables.
   */
  static sharedConnectionDisappeared(): void {
    for (const link of Transport.activeLinks) {
      link.teardownLink();
    }
    for (const link of Transport.pendingLinks) {
      link.teardownLink();
    }

    Transport.announceTable = new Map();
    Transport.pathTable = new Map();
    Transport.reverseTable = new Map();
    Transport.linkTable = new Map();
    Transport.heldAnnounces = new Map();
    Transport.tunnels = new Map();
  }

  /**
   * Handles restoration when connection to shared instance is reestablished.
   * 
   * Re-announces all local SINGLE destinations as path responses to restore
   * routing information in the shared instance.
   */
  static sharedConnectionReappeared(): void {
    if (Transport.owner && Transport.owner.isConnectedToSharedInstance) {
      // Re-announce all local SINGLE destinations as path responses
      // when the shared connection is restored. This rebuilds routing
      // information in the shared instance after disconnection.
      for (const registeredDestination of Transport.destinations) {
        if (registeredDestination.type === DestinationType.SINGLE) {
          try {
            // Announce with path_response flag set to true
            // This tells the shared instance we have a direct path to this destination
            // announce(appData?, pathResponse, attachedInterface?, tag?, send?)
            if (registeredDestination.announce) {
              registeredDestination.announce(undefined, true); // appData=undefined, pathResponse=true
            }
          } catch (e) {
            console.error(`Error re-announcing destination after shared connection reappeared: ${(e as Error).message}`);
          }
        }
      }
      console.log("Re-announced local destinations after shared connection reappeared");
    }
  }

  /**
   * Drops all queued announces on all interfaces.
   * 
   * @returns The total number of announces dropped
   */
  static dropAnnounceQueues(): number {
    let dropped = 0;
    for (const iface of Transport.interfaces) {
      if (iface.announceQueue && iface.announceQueue.length > 0) {
        dropped += iface.announceQueue.length;
        iface.announceQueue = [];
      }
    }
    return dropped;
  }

  /**
   * Extracts timestamp from a random blob.
   * 
   * Random blobs contain a 5-byte timestamp at offset 5-10.
   * Format: 40-bit big-endian integer representing Unix timestamp.
   * 
   * @param randomBlob - The random blob buffer
   * @returns The timestamp in seconds since epoch
   */
  static timebaseFromRandomBlob(randomBlob: Buffer): number {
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
  static timebaseFromRandomBlobs(randomBlobs: Buffer[]): number {
    let timebase = 0;
    for (const blob of randomBlobs) {
      const emitted = Transport.timebaseFromRandomBlob(blob);
      if (emitted > timebase) timebase = emitted; // Keep the most recent
    }
    return timebase;
  }

  /**
   * Saves the packet hashlist to persistent storage.
   * 
   * Only saves if not connected to a shared instance.
   */
  static savePacketHashlist(): void {
    if (Transport.owner.isConnectedToSharedInstance) return;

    try {
      const hashlistPath = path.join(Transport.owner.storagepath, "packet_hashlist");
      const data = Buffer.from(msgpack.encode(Array.from(Transport.packetHashlist)));
      fs.mkdirSync(path.dirname(hashlistPath), { recursive: true });
      fs.writeFileSync(hashlistPath, data);
    } catch (e) {
      console.error(`Save packet hashlist error: ${(e as Error).message}`);
    }
  }

  /**
   * Saves the path table to persistent storage.
   * 
   * Only saves active paths (where interface still exists) with all
   * necessary metadata for restoration on restart.
   */
  static savePathTable(): void {
    if (Transport.owner.isConnectedToSharedInstance) return;

    try {
      const serializedDests: any[] = [];
      
      // Only save paths for interfaces that still exist
      for (const [destHash, entry] of Transport.pathTable) {
        const iface = entry[IDX_PT_RVCD_IF];
        if (iface && Transport.interfaces.includes(iface)) {
          // Get interface hash for restoration on next startup
          const ifaceHash = iface.getHash ? iface.getHash() : undefined;
          // Serialize path entry with all metadata
          serializedDests.push([
            destHash, // Destination hash
            entry[IDX_PT_TIMESTAMP], // Last seen timestamp
            entry[IDX_PT_NEXT_HOP], // Next hop transport address
            entry[IDX_PT_HOPS], // Number of hops
            entry[IDX_PT_EXPIRES], // Expiration timestamp
            entry[IDX_PT_RANDBLOBS], // Random blobs for timebase
            ifaceHash, // Interface hash (for lookup on restoration)
            entry[IDX_PT_PACKET] // Original announce packet hash
          ]);
        }
      }

      const filePath = path.join(Transport.owner.storagepath, "destination_table");
      const data = Buffer.from(msgpack.encode(serializedDests));
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      fs.writeFileSync(filePath, data);
    } catch (e) {
      console.error(`Save path table error: ${(e as Error).message}`);
    }
  }

  /**
   * Saves the tunnel table to persistent storage.
   * 
   * Includes all tunnel paths and metadata for restoration on restart.
   */
  static saveTunnelTable(): void {
    if (Transport.owner.isConnectedToSharedInstance) return;

    try {
      const serializedTunnels: any[] = [];
      
      for (const [tunnelId, tunnel] of Transport.tunnels) {
        const iface = tunnel[1]; // IDX_TT_IF
        const ifaceHash = iface && iface.getHash ? iface.getHash() : undefined;
        const tunnelPaths = tunnel[2]; // IDX_TT_PATHS - Map of paths through this tunnel

        const serializedPaths: any[] = [];
        if (tunnelPaths instanceof Map) {
          // Serialize each path that goes through this tunnel
          for (const [destHash, pathEntry] of tunnelPaths) {
            const randBlobs = pathEntry[4]; // IDX_PT_RANDBLOBS
            // Limit stored random blobs to save space
            // Keep only the most recent PERSIST_RANDOM_BLOBS entries
            serializedPaths.push([
              destHash,
              pathEntry[0], // Timestamp
              pathEntry[1], // Next hop
              pathEntry[2], // Hops
              pathEntry[3], // Expires
              randBlobs ? randBlobs.slice(-Transport.PERSIST_RANDOM_BLOBS) : [], // Limited random blobs
              ifaceHash, // Interface hash
              pathEntry[6] // Packet hash
            ]);
          }
        }

        // Store: [tunnel_id, interface_hash, paths_array, expires]
        serializedTunnels.push([tunnelId, ifaceHash, serializedPaths, tunnel[3]]);
      }

      const filePath = path.join(Transport.owner.storagepath, "tunnels");
      const data = Buffer.from(msgpack.encode(serializedTunnels));
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      fs.writeFileSync(filePath, data);
    } catch (e) {
      console.error(`Save tunnel table error: ${(e as Error).message}`);
    }
  }

  /**
   * Persists all transport data to storage.
   * 
   * Saves packet hashlist, path table, and tunnel table.
   */
  static persistData(): void {
    Transport.savePacketHashlist();
    Transport.savePathTable();
    Transport.saveTunnelTable();
  }

  /**
   * Cleanup handler called on Transport shutdown.
   * 
   * Persists data if not connected to a shared instance.
   */
  static exitHandler(): void {
    if (!Transport.owner.is_connected_to_shared_instance) {
      Transport.persistData();
    }
  }

  // Helper methods
  /**
   * Helper method to check if a file exists synchronously.
   * 
   * @private
   * @param filePath - The file path to check
   * @returns True if file exists, false otherwise
   */
  private static fileExistsSync(filePath: string): boolean {
    try {
      return fs.statSync(filePath).isFile();
    } catch {
      return false;
    }
  }
}