// Reticulum License
//
// Copyright(c) 2016 - 2025 Mark Qvist
//
// Permission is hereby granted, free of charge, to any person obtaining a copy
// of this software and associated documentation files(the "Software"), to deal
// in the Software without restriction, including without limitation the rights
// to use, copy, modify, merge, publish, distribute, sublicense, and / or sell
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
// FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT.IN NO EVENT SHALL THE
// AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
// LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
// OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
// SOFTWARE.


import { Reticulum, Identity, Link, LOGLEVEL } from "./RNS";
import * as RNS from "./RNS";
import * as path from "path";
import * as fs from "fs";

/** Through static methods of this class you can interact with the
    Transport system of Reticulum.
 */

export enum TransportType {
  BROADCAST = 0x00,
  TRANSPORT = 0x01,
  RELAY = 0x02,
  TUNNEL = 0x03,
}

enum Reachability {
  UNREACHABLE = 0x00,
  DIRECT = 0x01,
  TRANSPORT = 0x02,
}

export class Transport {
  static persistData() {
    throw new Error("Method not implemented.");
  }
  static detachInterfaces() {
    throw new Error("Method not implemented.");
  }
  static APP_NAME = "rnstransport";
  static PATHFINDER_M = 128; // maximum number of hops that reticulum will transport a packet
  static PATHFINDER_R = 1; // retransmit retries
  static PATHFINDER_G = 5; // Retry grace period
  static PATHFINDER_RW = 0.5; // Random window for announce rebroadcast
  static PATHFINDER_E = 60 * 60 * 24 * 7; // Path expiration of one week
  static AP_PATH_TIME = 60 * 60 * 24; // Path expiration of one day for Access Point paths
  static ROAMING_PATH_TIME = 60 * 60 * 6; // Path expiration of 6 hours for Roaming paths

  static LOCAL_REBROADCASTS_MAX = 2; //    How many local rebroadcasts of an announce is allowed

  static PATH_REQUEST_TIMEOUT = 15; // Default timeout for client path requests in seconds
  static PATH_REQUEST_GRACE = 0.4; // Grace time before a path announcement is made, allows directly reachable peers to respond first
  static PATH_REQUEST_RG = 1.5; // Extra grace time for roaming-mode interfaces to allow more suitable peers to respond first
  static PATH_REQUEST_MI = 20; // Minimum interval in seconds for automated path requests

  static STATE_UNKNOWN = 0x00;
  static STATE_UNRESPONSIVE = 0x01;
  static STATE_RESPONSIVE = 0x02;
  static LINK_TIMEOUT = Link.STALE_TIME * 1.25;

  static REVERSE_TIMEOUT = 8 * 60; // Reverse table entries are removed after 8 minutes
  static DESTINATION_TIMEOUT = 60 * 60 * 24 * 7; // Destination table entries are removed if unused for one week
  static MAX_RECEIPTS = 1024; // Maximum number of receipts to keep track of
  static MAX_RATE_TIMESTAMPS = 16; // Maximum number of announce timestamps to keep per destination
  static PERSIST_RANDOM_BLOBS = 32; // Maximum number of random blobs per destination to persist to disk
  static MAX_RANDOM_BLOBS = 64; // Maximum number of random blobs per destination to keep in memory

  static interfaces = []; // All active interfaces
  static destinations = []; // All active destinations
  static pending_links = []; // Links that are being established
  static active_links = []; // Links that are active
  static packet_hashlist: Set<any> = new Set(); // A list of packet hashes for duplicate detection
  static packet_hashlist_prev: Set<any> = new Set();
  static receipts = []; // Receipts of all outgoing packets for proof processing

  // Notes on memory usage: 1 megabyte of memory can store approximately
  // 55,100 path table entries or approximately 22,300 link table entries.

  static announce_table = {}; // A table for storing announces currently waiting to be retransmitted
  static path_table = {}; // A lookup table containing the next hop to a given destination
  static reverse_table = {}; // A lookup table for storing packet hashes used to return proofs and replies
  static link_table = {}; // A lookup table containing hops for links
  static held_announces = {}; // A table containing temporarily held announce-table entries
  static announce_handlers = []; // A table storing externally registered announce handlers
  static tunnels = {}; // A table storing tunnels to other transport instances
  static announce_rate_table = {}; // A table for keeping track of announce rates
  static path_requests = {}; // A table for storing path request timestamps
  static path_states = {}; // A table for keeping track of path states

  static discovery_path_requests = {}; // A table for keeping track of path requests on behalf of other nodes
  static discovery_pr_tags = []; // A table for keeping track of tagged path requests
  static max_pr_tags = 32000; // Maximum amount of unique path request tags to remember
  // Transport control destinations are used
  // for control purposes like path requests
  static control_destinations = [];
  static control_hashes = [];
  static remote_management_allowed = [];

  // Interfaces for communicating with
  // local clients connected to a shared
  // Reticulum instance
  static local_client_interfaces = [];

  static local_client_rssi_cache = [];
  static local_client_snr_cache = [];
  static local_client_q_cache = [];
  static LOCAL_CLIENT_CACHE_MAXSIZE = 512;

  static pending_local_path_requests = {};

  static start_time = undefined;
  static jobs_locked = false;
  static jobs_running = false;
  static job_interval = 0.25;
  static links_last_checked = 0.0;
  static links_check_interval = 1.0;
  static receipts_last_checked = 0.0;
  static receipts_check_interval = 1.0;
  static announces_last_checked = 0.0;
  static announces_check_interval = 1.0;
  static pending_prs_last_checked = 0.0;
  static pending_prs_check_interval = 30.0;
  static cache_last_cleaned = 0.0;
  static cache_clean_interval = 300.0;
  static hashlist_maxsize = 1000000;
  static tables_last_culled = 0.0;
  static tables_cull_interval = 5.0;
  static interface_last_jobs = 0.0;
  static interface_jobs_interval = 5.0;

  static traffic_rxb = 0;
  static traffic_txb = 0;
  static speed_rx = 0;
  static speed_tx = 0;
  static traffic_captured = undefined;
  static owner: Reticulum | undefined = undefined;
  static identity: Identity | undefined = undefined;

  static start(reticulum_instance: Reticulum) {
    // Start transport system
    Transport.jobs_running = true;
    Transport.owner = reticulum_instance;
    if (Transport.identity == undefined && Reticulum.storagePath) {
      let transportIdentityPath = path.join(
        Reticulum.storagePath,
        "transport_identity"
      );
      if (
        fs.existsSync(transportIdentityPath) &&
        fs.statSync(transportIdentityPath).isFile()
      ) {
        Transport.identity = Identity.loadFromFile(transportIdentityPath);
        if (Transport.identity == undefined) {
          RNS.log(
            "No valid Transport Identity in storage, creating...",
            LOGLEVEL.VERBOSE
          );
          Transport.identity = new Identity();
          Transport.identity.saveToFile(transportIdentityPath);
        }
      } else {
        RNS.log("Loaded Transport Identity from storage", LOGLEVEL.VERBOSE);
      }
    }
    const packetHashlistPath = path.join( Reticulum.storagePath || "", "packet_hashlist");
    // TODO: continue recoding here RNS/Transport.py line #183
    if( Transport.owner?.isConnectedToSharedInstance){
      RNS.log("Reticulum is connected to a shared instance, Transport disabled", LOGLEVEL.INFO);
      return;
    }
  }
}
