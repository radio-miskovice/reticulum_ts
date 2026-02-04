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
 */

// This file is typescript implementation of the AutoInterface.py from the original Reticulum project.

import { Interface } from './Interface';
import { Identity } from '../Identity';
import { Reticulum } from '../Reticulum';
import * as Cryptography from '../Cryptography';
import { ConfigObj } from '../ConfigSchema';
import { rnsLog, LogLevel } from '../RNS';
import { IFAC_SALT } from '../Constants';
import * as dgram from 'dgram';
import * as os from 'os';
import { validateConfig, AutoInterfaceSchema, ValidatedConfig } from '../ConfigSchema';

/**
 * Get the interface index for a given interface name
 * 
 * On Windows, Node.js interface names can be UUIDs (like "{GUID}") which don't
 * work with socket operations that require numeric interface indexes. This function
 * extracts the scopeid from IPv6 addresses which provides the correct interface index.
 * 
 * On Unix-like systems, interface names can be used directly with %ifname syntax,
 * so this function returns 0 to indicate name-based resolution.
 * 
 * @param {string} ifname - Interface name
 * @returns {number} Interface index, or 0 if name-based resolution should be used
 */
function getInterfaceIndex(ifname: string): number {
  const networkInterfaces = os.networkInterfaces();
  
  // On Windows, Node.js provides scopeid in the address info
  if (os.platform() === 'win32') {
    for (const [name, addresses] of Object.entries(networkInterfaces)) {
      if (name === ifname && addresses) {
        // Find any IPv6 address with a scopeid
        for (const addr of addresses) {
          if (addr.family === 'IPv6' && addr.scopeid !== undefined) {
            return addr.scopeid;
          }
        }
      }
    }
    // If no scopeid found, return 0 (will cause issues, but better than crashing)
    return 0;
  }
  
  // On Unix-like systems, we can rely on the interface name directly
  // Node.js doesn't expose if_nametoindex, but for IPv6 zone IDs we can use the name
  // The actual index resolution happens in the kernel when using %ifname syntax
  return 0; // Return 0 to indicate name-based resolution should be used
}

/**
 * Get the IPv6 zone identifier for an interface
 * On Windows this returns the numeric interface index
 * On other platforms it returns the interface name
 * @param {string} ifname - Interface name  
 * @returns {string} Zone identifier (numeric index on Windows, name on Unix)
 */
function getIPv6ZoneId(ifname: string): string {
  if (os.platform() === 'win32') {
    const index = getInterfaceIndex(ifname);
    return index > 0 ? index.toString() : ifname;
  }
  return ifname;
}

/**
 * Format an IPv6 address with zone identifier for the current platform
 * @param {string} address - IPv6 address (without zone)
 * @param {string} ifname - Interface name
 * @returns {string} IPv6 address with proper zone identifier (e.g., "fe80::1%eth0" or "fe80::1%5")
 */
function formatIPv6WithZone(address: string, ifname: string): string {
  return `${address}%${getIPv6ZoneId(ifname)}`;
}

interface PeerInfo {
  ifname: string;
  lastHeard: number;
  lastOutbound: number;
}

type AutoInterfacePeerMap = Map<string, AutoInterfacePeer>;

/**
 * AutoInterface provides automatic network discovery and peer management.
 * 
 * This interface automatically discovers other Reticulum nodes on the local network
 * using multicast UDP discovery and establishes connections to nearby peers. It
 * supports both IPv4 and IPv6 networks and handles dynamic peer discovery without
 * manual configuration.
 * 
 * Features:
 * - Automatic peer discovery via multicast
 * - Dynamic interface spawning for detected peers
 * - Link-local and global IPv6 support
 * - Multicast echo filtering to prevent duplicate connections
 * - Configurable discovery intervals and timeouts
 * 
 * Configuration keys:
 * - port: Discovery multicast port (default: 29716)
 * - data_port: Data communication port (default: 42671)
 * - group_id: Group identifier for discovery (default: "reticulum")
 * - allowed_interfaces: List of interfaces to monitor (optional)
 * - ignored_interfaces: List of interfaces to exclude (optional)
 */
export class AutoInterface extends Interface {
  static readonly HW_MTU = 1196;
  static readonly FIXED_MTU = true;

  static readonly DEFAULT_DISCOVERY_PORT = 29716;
  static readonly DEFAULT_DATA_PORT = 42671;
  static readonly DEFAULT_GROUP_ID = Buffer.from("reticulum", "utf-8");
  static readonly DEFAULT_IFAC_SIZE = 16;

  static readonly SCOPE_LINK = "2";
  static readonly SCOPE_ADMIN = "4";
  static readonly SCOPE_SITE = "5";
  static readonly SCOPE_ORGANISATION = "8";
  static readonly SCOPE_GLOBAL = "e";

  static readonly MULTICAST_PERMANENT_ADDRESS_TYPE = "0";
  static readonly MULTICAST_TEMPORARY_ADDRESS_TYPE = "1";

  static readonly PEERING_TIMEOUT = 22.0;
  static readonly ANNOUNCE_INTERVAL = 1.6;
  static readonly PEER_JOB_INTERVAL = 4.0;
  static readonly MCAST_ECHO_TIMEOUT = 6.5;

  static readonly ALL_IGNORE_IFS = ["lo0"];
  static readonly DARWIN_IGNORE_IFS = ["awdl0", "llw0", "lo0", "en5"];
  static readonly ANDROID_IGNORE_IFS = ["dummy0", "lo", "tun0"];

  static readonly BITRATE_GUESS = 10 * 1000 * 1000;

  static readonly MULTI_IF_DEQUE_LEN = 48;
  static readonly MULTI_IF_DEQUE_TTL = 0.75;

  /** Interface name */
  name: string;
  
  /** Whether the interface is currently online and operational */
  online: boolean = false;
  
  /** Map of discovered peers by IPv6 address */
  peers: Map<string, PeerInfo> = new Map();
  
  /** List of all link-local IPv6 addresses on adopted interfaces */
  linkLocalAddresses: string[] = [];
  
  /** Map of interface name to link-local address */
  adoptedInterfaces: Map<string, string> = new Map();
  
  /** Map of interface name to data server socket */
  interfaceServers: Map<string, dgram.Socket> = new Map();
  
  /** Map of interface name to unicast discovery sockets */
  unicastDiscoverySockets: Map<string, dgram.Socket> = new Map();
  
  /** Map of interface name to multicast discovery sockets */
  mcastDiscoverySockets: Map<string, dgram.Socket> = new Map();
  
  /** Map of interface name to last multicast echo timestamp */
  multicastEchoes: Map<string, number> = new Map();
  
  /** Map of interface name to initial echo timestamp (for warning detection) */
  initialEchoes: Map<string, number> = new Map();
  
  /** Map of interface name to timeout status */
  timedOutInterfaces: Map<string, boolean> = new Map();
  
  /** Promise chain for write serialization */
  writeLock: Promise<void> = Promise.resolve();
  
  /** Deduplication deque for multi-interface packet filtering */
  mifDeque: Buffer[] = [];
  
  /** Deduplication deque with timestamps for TTL enforcement */
  mifDequeTimes: Array<[Buffer, number]> = [];
  
  /** Flag indicating carrier status has changed */
  carrierChanged: boolean = false;

  /** Shared outbound UDP socket for all peers */
  outboundUdpSocket?: dgram.Socket;
  
  /** Map of interface names to announcement timeout handles */
  private announcementTimeouts: Map<string, NodeJS.Timeout> = new Map();
  
  /** Timeout handle for peer discovery jobs */
  private peerJobTimeout?: NodeJS.Timeout;

  announceRateTarget?: number;
  announceInterval: number = AutoInterface.ANNOUNCE_INTERVAL;
  peerJobInterval: number = AutoInterface.PEER_JOB_INTERVAL;
  peeringTimeout: number = AutoInterface.PEERING_TIMEOUT;
  multicastEchoTimeout: number = AutoInterface.MCAST_ECHO_TIMEOUT;
  reversePeeringInterval: number = this.announceInterval * 3.25;

  allowedInterfaces: string[];
  ignoredInterfaces: string[];
  groupId: Buffer;
  discoveryPort: number;
  unicastDiscoveryPort: number;
  multicastAddressType: string;
  dataPort: number;
  discoveryScope: string;
  groupHash: Buffer;
  mcastDiscoveryAddress: string;

  ifacSize?: number;
  ifacNetname?: string;
  ifacNetkey?: string;
  announceRateGrace?: number;
  announceRatePenalty?: number;
  mode?: number;
  receives: boolean = false;
  panicOnInterfaceError: boolean;

  constructor(c: ValidatedConfig, panicOnInterfaceError: boolean = false) {
    super();
    // Initialize spawnedInterfaces from base class
    this.spawnedInterfaces = new Map();

    this.hwMtu = AutoInterface.HW_MTU;
    this.IN = true;
    this.OUT = false;
    this.name = c.name;
    this.panicOnInterfaceError = panicOnInterfaceError;

    // Increase peering timeout on Android
    if (os.platform() === 'android') {
      this.peeringTimeout *= 1.25;
    }
    
    this.allowedInterfaces = c.devices || [];
    this.ignoredInterfaces = c.ignored_devices || [];

    this.groupId = c.group_id 
      ? Buffer.from(c.group_id, 'utf-8') 
      : AutoInterface.DEFAULT_GROUP_ID;

    this.discoveryPort = c.discovery_port || AutoInterface.DEFAULT_DISCOVERY_PORT;
    this.unicastDiscoveryPort = this.discoveryPort + 1;

    const matLower = c.multicast_address_type?.toLowerCase();
    if (matLower === "permanent") {
      this.multicastAddressType = AutoInterface.MULTICAST_PERMANENT_ADDRESS_TYPE;
    } else {
      this.multicastAddressType = AutoInterface.MULTICAST_TEMPORARY_ADDRESS_TYPE;
    }

    this.dataPort = c.data_port || AutoInterface.DEFAULT_DATA_PORT;

    const dsLower = c.discovery_scope?.toLowerCase();
    switch (dsLower) {
      case "admin": this.discoveryScope = AutoInterface.SCOPE_ADMIN; break;
      case "site": this.discoveryScope = AutoInterface.SCOPE_SITE; break;
      case "organisation": this.discoveryScope = AutoInterface.SCOPE_ORGANISATION; break;
      case "global": this.discoveryScope = AutoInterface.SCOPE_GLOBAL; break;
      default: this.discoveryScope = AutoInterface.SCOPE_LINK;
    }

    this.groupHash = Cryptography.fullHash(this.groupId);
    const g = this.groupHash;
    let gt = "0";
    gt += ":" + this.toHex(g.readUInt16BE(2));
    gt += ":" + this.toHex(g.readUInt16BE(4));
    gt += ":" + this.toHex(g.readUInt16BE(6));
    gt += ":" + this.toHex(g.readUInt16BE(8));
    gt += ":" + this.toHex(g.readUInt16BE(10));
    gt += ":" + this.toHex(g.readUInt16BE(12));
    this.mcastDiscoveryAddress = `ff${this.multicastAddressType}${this.discoveryScope}:${gt}`;

    let suitableInterfaces = 0;
    const networkInterfaces = os.networkInterfaces();

    for (const [ifname, addresses] of Object.entries(networkInterfaces)) {
      try {
        if (this.shouldSkipInterface(ifname)) {
          continue;
        }

        if (!addresses) continue;

        const ipv6Addresses = addresses.filter(addr => addr.family === 'IPv6');
        let linkLocalAddr: string | undefined;

        for (const address of ipv6Addresses) {
          if (address.address.startsWith('fe80:')) {
            linkLocalAddr = this.descopeLinklocal(address.address);
            this.linkLocalAddresses.push(linkLocalAddr);
            this.adoptedInterfaces.set(ifname, linkLocalAddr);
            this.multicastEchoes.set(ifname, Date.now() / 1000);
            
            rnsLog(`${this} Selecting link-local address ${linkLocalAddr} for interface ${ifname}`, LogLevel.EXTREME);
            break;
          }
        }

        if (!linkLocalAddr) {
          rnsLog(`${this} No link-local IPv6 address configured for ${ifname}, skipping interface`, LogLevel.EXTREME);
          continue;
        }

        this.setupDiscoveryListeners(ifname, linkLocalAddr);
        suitableInterfaces++;

      } catch (e) {
        rnsLog(`Could not configure the system interface ${ifname} for use with ${this}, skipping it. The contained exception was: ${(e as Error).message}`, LogLevel.ERROR);
      }
    }

    if (suitableInterfaces === 0) {
      rnsLog(`${this} could not autoconfigure. This interface currently provides no connectivity.`, LogLevel.WARNING);
    } else {
      this.receives = true;
      this.bitrate = c.configured_bitrate || AutoInterface.BITRATE_GUESS;
    }
  }

  /**
   * Get all addresses for a specific interface
   * @param {string} ifname - The interface name
   * @returns {os.NetworkInterfaceInfo[]} Array of network interface addresses
   */
  private listAddresses(ifname: string): os.NetworkInterfaceInfo[] {
    const allInterfaces = os.networkInterfaces();
    return allInterfaces[ifname] || [];
  }

  /**
   * Convert a number to hexadecimal string representation
   * @param {number} value - The value to convert
   * @returns {string} Hexadecimal string padded to 2 characters
   */
  private toHex(value: number): string {
    return value.toString(16).padStart(2, '0');
  }

  /**
   * Determine if an interface should be skipped based on platform and configuration
   * @param {string} ifname - The interface name
   * @returns {boolean} True if the interface should be skipped, false otherwise
   */
  private shouldSkipInterface(ifname: string): boolean {
    if (os.platform() === 'darwin' && AutoInterface.DARWIN_IGNORE_IFS.includes(ifname) && !this.allowedInterfaces.includes(ifname)) {
      rnsLog(`${this} skipping Darwin AWDL or tethering interface ${ifname}`, LogLevel.EXTREME);
      return true;
    }
    
    if (os.platform() === 'android' && AutoInterface.ANDROID_IGNORE_IFS.includes(ifname) && !this.allowedInterfaces.includes(ifname)) {
      rnsLog(`${this} skipping Android system interface ${ifname}`, LogLevel.EXTREME);
      return true;
    }

    if (this.ignoredInterfaces.includes(ifname)) {
      rnsLog(`${this} ignoring disallowed interface ${ifname}`, LogLevel.EXTREME);
      return true;
    }

    if (AutoInterface.ALL_IGNORE_IFS.includes(ifname)) {
      rnsLog(`${this} skipping interface ${ifname}`, LogLevel.EXTREME);
      return true;
    }

    if (this.allowedInterfaces.length > 0 && !this.allowedInterfaces.includes(ifname)) {
      rnsLog(`${this} ignoring interface ${ifname} since it was not allowed`, LogLevel.EXTREME);
      return true;
    }

    return false;
  }

  /**
   * Remove scope specifier from link-local IPv6 address
   * @param {string} linkLocalAddr - The link-local address with scope
   * @returns {string} The address with scope specifier removed
   */
  private descopeLinklocal(linkLocalAddr: string): string {
    // Drop scope specifier expressed as %ifname
    linkLocalAddr = linkLocalAddr.split('%')[0];
    // Drop embedded scope specifier
    linkLocalAddr = linkLocalAddr.replace(/fe80:[0-9a-f]*::/, 'fe80::');
    return linkLocalAddr;
  }

  /**
   * Setup unicast and multicast discovery listener sockets for an interface
   * @param {string} ifname - The interface name
   * @param {string} linkLocalAddr - The link-local address for the interface
   * @returns {void}
   */
  private setupDiscoveryListeners(ifname: string, linkLocalAddr: string): void {
    // Setup unicast discovery socket
    const unicastSocket = dgram.createSocket({ type: 'udp6', reuseAddr: true });
    this.unicastDiscoverySockets.set(ifname, unicastSocket);
    
    unicastSocket.on('error', (err) => {
      rnsLog(`Unicast discovery socket error on ${ifname}: ${err.message}`, LogLevel.ERROR);
      this.online = false;
    });
    
    unicastSocket.bind(this.unicastDiscoveryPort, linkLocalAddr, () => {
      rnsLog(`${this} Creating unicast discovery listener on ${ifname} with address ${linkLocalAddr}`, LogLevel.EXTREME);
      this.discoveryHandler(unicastSocket, ifname, false);
    });

    // Setup multicast discovery socket
    const mcastSocket = dgram.createSocket({ type: 'udp6', reuseAddr: true });
    this.mcastDiscoverySockets.set(ifname, mcastSocket);
    
    mcastSocket.on('error', (err) => {
      rnsLog(`Multicast discovery socket error on ${ifname}: ${err.message}`, LogLevel.ERROR);
      this.online = false;
    });
    
    mcastSocket.bind(this.discoveryPort, () => {
      rnsLog(`${this} Creating multicast discovery listener on ${ifname} with address ${this.mcastDiscoveryAddress}`, LogLevel.EXTREME);
      try {
        mcastSocket.addMembership(this.mcastDiscoveryAddress, linkLocalAddr);
        const zoneId = getIPv6ZoneId(ifname);
        mcastSocket.setMulticastInterface(`::%${zoneId}`);
      } catch (e) {
        rnsLog(`Error setting up multicast on ${ifname}: ${(e as Error).message}`, LogLevel.ERROR);
        this.online = false;
      }
      this.discoveryHandler(mcastSocket, ifname, true);
    });
  }

  /**
   * Handle incoming discovery messages and authenticate peers based on group hash
   * @param {dgram.Socket} socket - The UDP socket receiving messages
   * @param {string} ifname - The interface name
   * @param {boolean} announce - Whether this is for announcement
   * @returns {void}
   */
  private discoveryHandler(socket: dgram.Socket, ifname: string, announce: boolean): void {
    if (announce) {
      this.announceHandler(ifname);
    }

    socket.on('message', (data, rinfo) => {
      const peeringHash = data.subarray(0, Cryptography.HASH_BYTES);
      // Descope the address before hashing, as the sender uses descoped addresses
      const descopedAddress = this.descopeLinklocal(rinfo.address);
      const expectedHash = Cryptography.fullHash(Buffer.concat([this.groupId, Buffer.from(descopedAddress, 'utf-8')]));
      
      if (peeringHash.equals(expectedHash)) {
        this.addPeer(rinfo.address, ifname);
      } else {
        rnsLog(`${this} received peering packet on ${ifname} from ${rinfo.address}, but authentication hash was incorrect.`, LogLevel.DEBUG);
      }
    });

    socket.on('error', (err) => {
      rnsLog(`Discovery socket error on ${ifname}: ${err}`, LogLevel.ERROR);
    });
  }

  /**
   * Continuously announce presence on an interface at regular intervals
   * @param {string} ifname - The interface name
   * @returns {Promise<void>}
   */
  private async announceHandler(ifname: string): Promise<void> {
    try {
      await this.peerAnnounce(ifname);
    } catch (e) {
      rnsLog(`Error in announce handler for ${ifname}: ${(e as Error).message}`, LogLevel.ERROR);
    }
    
    // Schedule next announcement if interface is still online
    if (this.online) {
      const timeout = setTimeout(() => {
        this.announceHandler(ifname);
      }, this.announceInterval * 1000);
      this.announcementTimeouts.set(ifname, timeout);
    }
  }

  /**
   * Send a single peer announcement on the specified interface
   * @param {string} ifname - The interface name
   * @returns {Promise<void>}
   */
  private async peerAnnounce(ifname: string): Promise<void> {
    let announceSocket: dgram.Socket | undefined;
    try {
      const linkLocalAddress = this.adoptedInterfaces.get(ifname);
      if (!linkLocalAddress) return;

      const discoveryToken = Cryptography.fullHash(Buffer.concat([this.groupId, Buffer.from(linkLocalAddress, 'utf-8')]));
      announceSocket = dgram.createSocket('udp6');
      
      const zoneId = getIPv6ZoneId(ifname);
      announceSocket.setMulticastInterface(`::%${zoneId}`);
      const sendPromise = new Promise<void>((resolve, reject) => {
        announceSocket!.send(discoveryToken, 0, discoveryToken.length, this.discoveryPort, this.mcastDiscoveryAddress, (err) => {
          if (err) reject(err);
          else resolve();
        });
      });
      await sendPromise;
    } catch (e) {
      if (!this.timedOutInterfaces.get(ifname)) {
        rnsLog(`${this} Detected possible carrier loss on ${ifname}: ${(e as Error).message}`, LogLevel.WARNING);
      }
    } finally {
      // Always close the socket
      if (announceSocket) {
        announceSocket.close();
      }
    }
  }

  /**
   * Send a unicast reverse announcement to a specific peer
   * @param {string} ifname - The interface name
   * @param {string} peerAddr - The peer's IPv6 address
   * @returns {Promise<void>}
   */
  private async reverseAnnounce(ifname: string, peerAddr: string): Promise<void> {
    try {
      const linkLocalAddress = this.adoptedInterfaces.get(ifname);
      if (!linkLocalAddress) return;

      const discoveryToken = Cryptography.fullHash(Buffer.concat([this.groupId, Buffer.from(linkLocalAddress, 'utf-8')]));
      const announceSocket = dgram.createSocket('udp6');
      
      // peerAddr from rinfo.address already includes the correct zone index (e.g., fe80::1234%13)
      // Use it directly - don't modify it
      const sendPromise = new Promise<void>((resolve, reject) => {
        announceSocket.send(discoveryToken, 0, discoveryToken.length, this.unicastDiscoveryPort, peerAddr, (err) => {
          if (err) reject(err);
          else resolve();
        });
      });
      await sendPromise;
      announceSocket.close();
    } catch (e) {
      rnsLog(`Could not send reverse peering packet to ${peerAddr} on ${ifname}: ${(e as Error).message}`, LogLevel.ERROR);
    }
  }

  /**
   * Perform async initialization: set up data sockets and start peer management
   * @returns {Promise<void>}
   * @override
   * @protected
   */
  protected async performInitialization(): Promise<void> {
    const peeringWait = this.announceInterval * 1.2;
    rnsLog(`${this} discovering peers for ${peeringWait.toFixed(2)} seconds...`, LogLevel.VERBOSE);

    for (const [ifname, localAddr] of this.adoptedInterfaces) {
      const dataSocket = dgram.createSocket({ type: 'udp6', reuseAddr: true });
      dataSocket.bind(this.dataPort, localAddr, () => {
        rnsLog(`${this} Data server listening on ${localAddr}:${this.dataPort}`, LogLevel.EXTREME);
      });

      dataSocket.on('message', (data, rinfo) => {
        this.processIncoming(data, rinfo.address);
      });

      dataSocket.on('error', (err) => {
        rnsLog(`Data socket error on ${ifname}: ${err}`, LogLevel.ERROR);
      });

      this.interfaceServers.set(ifname, dataSocket);
    }

    // Wait for initial peer discovery
    await new Promise(resolve => setTimeout(resolve, peeringWait * 1000));
    this.online = true;
    
    // Start background peer management
    this.startBackgroundJobs();
    rnsLog(`${this} started on ${this.adoptedInterfaces.size} devices`, LogLevel.INFO);
  }

  /**
   * Start background peer management jobs
   * @private
   */
  private startBackgroundJobs(): void {
    this.peerJobs().catch(e => {
      rnsLog(`Peer jobs error: ${(e as Error).message}`, LogLevel.ERROR);
    });
  }

  /**
   * Background task for managing peers: check timeouts, reverse announcements, address changes, and multicast echoes
   * @returns {Promise<void>}
   */
  private async peerJobs(): Promise<void> {
    try {
      const now = Date.now() / 1000;
      const timedOutPeers: string[] = [];

      // Check for timed out peers
      for (const [peerAddr, peer] of this.peers) {
        if (now > peer.lastHeard + this.peeringTimeout) {
          timedOutPeers.push(peerAddr);
        }
      }

      // Remove timed out peers
      for (const peerAddr of timedOutPeers) {
        const removedPeer = this.peers.get(peerAddr);
        this.peers.delete(peerAddr);
        
        const spawnedInterface = (this.spawnedInterfaces! as AutoInterfacePeerMap).get(peerAddr);
        if (spawnedInterface) {
          spawnedInterface.detach();
          spawnedInterface.teardown();
        }
        
        rnsLog(`${this} removed peer ${peerAddr} on ${removedPeer?.ifname}`, LogLevel.DEBUG);
      }

      // Send reverse peering packets
      for (const [peerAddr, peer] of this.peers) {
        try {
          if (now > peer.lastOutbound + this.reversePeeringInterval) {
            await this.reverseAnnounce(peer.ifname, peerAddr);
            peer.lastOutbound = Date.now() / 1000;
          }
        } catch (e) {
          rnsLog(`Error while sending reverse peering packet to ${peerAddr}: ${(e as Error).message}`, LogLevel.ERROR);
        }
      }

      // Check for link-local address changes
      for (const [ifname] of this.adoptedInterfaces) {
        try {
          const addresses = this.listAddresses(ifname);
          const ipv6Addresses = addresses.filter(addr => addr.family === 'IPv6');
          let linkLocalAddr: string | undefined;

          for (const address of ipv6Addresses) {
            if (address.address.startsWith('fe80:')) {
              linkLocalAddr = this.descopeLinklocal(address.address);
              const currentAddress = this.adoptedInterfaces.get(ifname);

              if (linkLocalAddr !== currentAddress) {
                const oldLinkLocalAddress = currentAddress;
                rnsLog(`Replacing link-local address ${oldLinkLocalAddress} for ${ifname} with ${linkLocalAddr}`, LogLevel.DEBUG);
                
                this.adoptedInterfaces.set(ifname, linkLocalAddr);
                this.linkLocalAddresses.push(linkLocalAddr);

                if (oldLinkLocalAddress && this.linkLocalAddresses.includes(oldLinkLocalAddress)) {
                  const idx = this.linkLocalAddresses.indexOf(oldLinkLocalAddress);
                  if (idx >= 0) {
                    this.linkLocalAddresses.splice(idx, 1);
                  }
                }

                // Shutdown old server and start new one
                const oldServer = this.interfaceServers.get(ifname);
                if (oldServer) {
                  rnsLog(`Shutting down previous UDP listener for ${this} ${ifname}`, LogLevel.DEBUG);
                  oldServer.close();
                }

                rnsLog(`Starting new UDP listener for ${this} ${ifname}`, LogLevel.DEBUG);

                const newDataSocket = dgram.createSocket({ type: 'udp6', reuseAddr: true });
                newDataSocket.bind(this.dataPort, linkLocalAddr, () => {
                  rnsLog(`${this} Data server listening on ${linkLocalAddr}:${this.dataPort}`, LogLevel.EXTREME);
                });

                newDataSocket.on('message', (data, rinfo) => {
                  this.processIncoming(data, rinfo.address);
                });

                newDataSocket.on('error', (err) => {
                  rnsLog(`Data socket error on ${ifname}: ${err}`, LogLevel.ERROR);
                });

                this.interfaceServers.set(ifname, newDataSocket);
                this.carrierChanged = true;
              }
              break;
            }
          }
        } catch (e) {
          rnsLog(`Could not get device information while updating link-local addresses for ${this}. The contained exception was: ${(e as Error).message}`, LogLevel.ERROR);
        }
      }

      // Check multicast echo timeouts
      for (const [ifname] of this.adoptedInterfaces) {
        const lastMulticastEcho = this.multicastEchoes.get(ifname) || 0;
        const multicastEchoReceived = this.initialEchoes.has(ifname);

        if (now - lastMulticastEcho > this.multicastEchoTimeout) {
          if (this.timedOutInterfaces.get(ifname) === false) {
            this.carrierChanged = true;
            rnsLog(`Multicast echo timeout for ${ifname}. Carrier lost.`, LogLevel.WARNING);
          }
          this.timedOutInterfaces.set(ifname, true);
        } else {
          if (this.timedOutInterfaces.get(ifname) === true) {
            this.carrierChanged = true;
            rnsLog(`${this} Carrier recovered on ${ifname}`, LogLevel.WARNING);
          }
          this.timedOutInterfaces.set(ifname, false);
        }

        if (!multicastEchoReceived) {
          rnsLog(`${this} No multicast echoes received on ${ifname}. The networking hardware or a firewall may be blocking multicast traffic.`, LogLevel.DEBUG);
        }
      }
      
      // Reset carrierChanged flag after processing
      if (this.carrierChanged) {
        rnsLog(`${this} Carrier status changed, resetting flag`, LogLevel.DEBUG);
        this.carrierChanged = false;
      }
    } catch (e) {
      rnsLog(`Error in peer jobs: ${(e as Error).message}`, LogLevel.ERROR);
    }
    
    // Schedule next peer job run if interface is still online
    if (this.online) {
      this.peerJobTimeout = setTimeout(() => {
        this.peerJobs();
      }, this.peerJobInterval * 1000);
    }
  }

  /**
   * Add a discovered peer or update multicast echo tracking
   * @param {string} addr - The peer's IPv6 address
   * @param {string} ifname - The interface name where peer was discovered
   * @returns {void}
   */
  addPeer(addr: string, ifname: string): void {
    if (this.linkLocalAddresses.includes(addr)) {
      const matchedIfname = Array.from(this.adoptedInterfaces.entries())
        .find(([_, address]) => address === addr)?.[0];

      if (matchedIfname) {
        this.multicastEchoes.set(matchedIfname, Date.now() / 1000);
        if (!this.initialEchoes.has(matchedIfname)) {
          this.initialEchoes.set(matchedIfname, Date.now() / 1000);
        }
      } else {
        rnsLog(`${this} received multicast echo on unexpected interface ${ifname}`, LogLevel.WARNING);
      }
    } else {
      if (!this.peers.has(addr)) {
        this.peers.set(addr, {
          ifname,
          lastHeard: Date.now() / 1000,
          lastOutbound: Date.now() / 1000
        });

        const spawnedInterface = new AutoInterfacePeer(this, addr, ifname);
        spawnedInterface.OUT = this.OUT;
        spawnedInterface.IN = this.IN;
        spawnedInterface.parentInterface = this;
        spawnedInterface.bitrate = this.bitrate;

        spawnedInterface.ifacSize = this.ifacSize;
        spawnedInterface.ifacNetname = this.ifacNetname;
        spawnedInterface.ifacNetkey = this.ifacNetkey;

        if (spawnedInterface.ifacNetname || spawnedInterface.ifacNetkey) {
          let ifacOrigin = Buffer.alloc(0);
          if (spawnedInterface.ifacNetname) {
            ifacOrigin = Buffer.concat([ifacOrigin, Cryptography.fullHash(Buffer.from(spawnedInterface.ifacNetname, 'utf-8'))]);
          }
          if (spawnedInterface.ifacNetkey) {
            ifacOrigin = Buffer.concat([ifacOrigin, Cryptography.fullHash(Buffer.from(spawnedInterface.ifacNetkey, 'utf-8'))]);
          }

          const ifacOriginHash = Cryptography.fullHash(ifacOrigin);
          spawnedInterface.ifacKey = Cryptography.hkdf(
            64,
            ifacOriginHash,
            IFAC_SALT
          );
          spawnedInterface.ifacIdentity = Identity.fromBytes(spawnedInterface.ifacKey);
          spawnedInterface.ifacSignature = spawnedInterface.ifacIdentity?.sign(Cryptography.fullHash(spawnedInterface.ifacKey));
        }

        spawnedInterface.announceRateTarget = this.announceRateTarget;
        spawnedInterface.announceRateGrace = this.announceRateGrace;
        spawnedInterface.announceRatePenalty = this.announceRatePenalty;
        spawnedInterface.mode = this.mode;
        spawnedInterface.hwMtu = this.hwMtu;
        spawnedInterface.online = true;

        this.emit('interface-spawned', spawnedInterface);

        const existingInterface = (this.spawnedInterfaces! as AutoInterfacePeerMap).get(addr);
        if (existingInterface) {
          existingInterface.detach();
          existingInterface.teardown();
        }
        (this.spawnedInterfaces! as AutoInterfacePeerMap).set(addr, spawnedInterface);

        rnsLog(`${this} added peer ${addr} on ${ifname}`, LogLevel.NOTICE);
      } else {
        this.refreshPeer(addr);
      }
    }
  }

  /**
   * Update the last heard timestamp for a peer
   * @param {string} addr - The peer's IPv6 address
   * @returns {void}
   */
  refreshPeer(addr: string): void {
    try {
      const peer = this.peers.get(addr);
      if (peer) {
        peer.lastHeard = Date.now() / 1000;
      }
    } catch (e) {
      rnsLog(`An error occurred while refreshing peer ${addr} on ${this}: ${(e as Error).message}`, LogLevel.ERROR);
    }
  }

  /**
   * Route incoming data to the appropriate peer interface
   * @param {Buffer} data - The received data
   * @param {string} addr - The source peer address
   * @returns {void}
   */
  processIncoming(data: Buffer, addr?: string): void {
    if (this.online && addr && (this.spawnedInterfaces! as AutoInterfacePeerMap).has(addr)) {
      (this.spawnedInterfaces! as AutoInterfacePeerMap).get(addr)?.processIncoming(data, addr);
    }
  }

  /**
   * Handle outgoing data (override point for subclasses)
   * @param {Buffer} _data - The data to transmit
   * @returns {void}
   */
  processOutgoing(_data: Buffer): void {
    // Override if needed
  }

  shouldIngressLimit(): boolean {
    return false;
  }

  /**
   * Detaches the interface and closes all sockets
   * @returns {Promise<void>}
   */
  async detach(): Promise<void> {
    this.online = false;
    
    // Clear all announcement timeouts
    for (const [ifname, timeout] of this.announcementTimeouts) {
      clearTimeout(timeout);
    }
    this.announcementTimeouts.clear();
    
    // Clear peer job timeout
    if (this.peerJobTimeout) {
      clearTimeout(this.peerJobTimeout);
      this.peerJobTimeout = undefined;
    }

    // Close unicast discovery sockets first (close immediately, then remove listeners)
    for (const [ifname, socket] of this.unicastDiscoverySockets) {
      try {
        socket.close();
      } catch (e) {
        rnsLog(`Error closing unicast discovery socket for ${ifname}: ${(e as Error).message}`, LogLevel.DEBUG);
      }
    }
    for (const [ifname, socket] of this.unicastDiscoverySockets) {
      try {
        socket.removeAllListeners();
      } catch (e) {
        rnsLog(`Error removing unicast discovery listeners for ${ifname}: ${(e as Error).message}`, LogLevel.DEBUG);
      }
    }
    this.unicastDiscoverySockets.clear();

    // Close multicast discovery sockets
    for (const [ifname, socket] of this.mcastDiscoverySockets) {
      try {
        socket.close();
      } catch (e) {
        rnsLog(`Error closing multicast discovery socket for ${ifname}: ${(e as Error).message}`, LogLevel.DEBUG);
      }
    }
    for (const [ifname, socket] of this.mcastDiscoverySockets) {
      try {
        socket.removeAllListeners();
      } catch (e) {
        rnsLog(`Error removing multicast discovery listeners for ${ifname}: ${(e as Error).message}`, LogLevel.DEBUG);
      }
    }
    this.mcastDiscoverySockets.clear();

    // Close all interface servers (data sockets)
    for (const [ifname, socket] of this.interfaceServers) {
      try {
        socket.removeAllListeners('message');
        socket.removeAllListeners('error');
        socket.removeAllListeners();
        socket.close();
        rnsLog(`Closed data socket for ${ifname}`, LogLevel.DEBUG);
      } catch (e) {
        rnsLog(`Error closing data socket for ${ifname}: ${(e as Error).message}`, LogLevel.DEBUG);
      }
    }
    this.interfaceServers.clear();

    // Close outbound UDP socket if it exists
    if (this.outboundUdpSocket) {
      try {
        this.outboundUdpSocket.removeAllListeners('message');
        this.outboundUdpSocket.removeAllListeners('error');
        this.outboundUdpSocket.removeAllListeners();
        this.outboundUdpSocket.close();
        this.outboundUdpSocket = undefined;
      } catch (e) {
        rnsLog(`Error closing outbound UDP socket: ${(e as Error).message}`, LogLevel.DEBUG);
      }
    }

    // Detach all spawned peer interfaces
    for (const [_, peerInterface] of this.spawnedInterfaces!) {
      try {
        (peerInterface as AutoInterfacePeer).detach();
        (peerInterface as AutoInterfacePeer).teardown();
      } catch (e) {
        rnsLog(`Error detaching peer interface: ${(e as Error).message}`, LogLevel.DEBUG);
      }
    }
    this.spawnedInterfaces!.clear();

    rnsLog(`${this} detached`, LogLevel.DEBUG);
  }

  /**
   * Sleep for a specified number of milliseconds
   * @param {number} ms - The number of milliseconds to sleep
   * @returns {Promise<void>}
   */
  private sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  toString(): string {
    return `AutoInterface[${this.name}]`;
  }
}

export class AutoInterfacePeer extends Interface {
  /** Peer's IPv6 address */
  addr: string;
  
  /** Interface name where peer was discovered */
  ifname: string;
  
  /** Cached peer address with scope (addr%ifname) */
  peerAddr?: string;
  
  /** Interface access size for authentication */
  ifacSize?: number;
  
  /** Network name for interface authentication */
  ifacNetname?: string;
  
  /** Network key for interface authentication */
  ifacNetkey?: string;
  
  /** Derived interface key for authentication */
  ifacKey?: Buffer;
  
  /** Interface identity for authentication */
  ifacIdentity?: Identity;
  
  /** Interface signature for authentication */
  ifacSignature?: Buffer;
  
  /** Target announce rate for rate limiting */
  announceRateTarget?: number;
  
  /** Grace period for announce rate limiting */
  announceRateGrace?: number;
  
  /** Penalty for announce rate violations */
  announceRatePenalty?: number;
  
  /** Interface mode (access control) */
  mode?: number;
  
  /** Promise chain for write serialization */
  writeLock: Promise<void> = Promise.resolve();

  /**
   * Create a new AutoInterfacePeer for communicating with a specific peer
   * @param {AutoInterface} owner - The parent AutoInterface
   * @param {string} addr - The peer's IPv6 address
   * @param {string} ifname - The interface name
   */
  constructor(owner: AutoInterface, addr: string, ifname: string) {
    super();
    this.parentInterface = owner;
    this.addr = addr;
    this.ifname = ifname;
    this.hwMtu = owner.hwMtu;
    this.FIXED_MTU = AutoInterface.FIXED_MTU;
    this.writeLock = Promise.resolve();
  }

  /**
   * Get string representation of the AutoInterfacePeer
   * @returns {string} String representation in format 'AutoInterfacePeer[ifname/addr]'
   */
  toString(): string {
    return `AutoInterfacePeer[${this.ifname}/${this.addr}]`;
  }

  /**
   * Process incoming data from the peer, deduplicating across interfaces
   * @param {Buffer} _data - The received data
   * @param {string} _addr - The source address (optional)
   * @returns {void}
   */
  processIncoming(_data: Buffer, _addr?: string): void {
    if (this.online && (this.parentInterface as AutoInterface).online) {
      const dataHash = Cryptography.fullHash(_data);
      let dequeHit = false;

      const hashIndex = (this.parentInterface as AutoInterface).mifDeque.findIndex(h => h.equals(dataHash));
      if (hashIndex !== -1) {
        for (const [hash, time] of (this.parentInterface as AutoInterface).mifDequeTimes) {
          if (hash.equals(dataHash) && Date.now() / 1000 < time + AutoInterface.MULTI_IF_DEQUE_TTL) {
            dequeHit = true;
            break;
          }
        }
      }

      if (!dequeHit) {
        (this.parentInterface as AutoInterface).refreshPeer(this.addr);
        
        (this.parentInterface as AutoInterface).mifDeque.push(dataHash);
        if ((this.parentInterface as AutoInterface).mifDeque.length > AutoInterface.MULTI_IF_DEQUE_LEN) {
          (this.parentInterface as AutoInterface).mifDeque.shift();
        }
        
        (this.parentInterface as AutoInterface).mifDequeTimes.push([dataHash, Date.now() / 1000]);
        if ((this.parentInterface as AutoInterface).mifDequeTimes.length > AutoInterface.MULTI_IF_DEQUE_LEN) {
          (this.parentInterface as AutoInterface).mifDequeTimes.shift();
        }

        this.rxb += _data.length;
        (this.parentInterface as AutoInterface).rxb += _data.length;
        this.emit('inbound', _data);
      }
    }
  }

  /**
   * Send outgoing data to the peer via UDP
   * @param {Buffer} data - The data to transmit
   * @returns {void}
   */
  processOutgoing(data: Buffer): void {
    if (this.online) {
      // Isolate each write operation's promise chain to prevent error propagation
      const writeOperation = (async () => {
        try {
          if (!(this.parentInterface as AutoInterface).outboundUdpSocket) {
            (this.parentInterface as AutoInterface).outboundUdpSocket = dgram.createSocket('udp6');
            
            // Add error handler to prevent uncaught errors
            (this.parentInterface as AutoInterface).outboundUdpSocket!.on('error', (err) => {
              rnsLog(`Outbound UDP socket error: ${err.message}`, LogLevel.ERROR);
              this.online = false;
            });
          }
          
          if (!this.peerAddr) {
            this.peerAddr = formatIPv6WithZone(this.addr, this.ifname);
          }

          const sendPromise = new Promise<void>((resolve, reject) => {
            (this.parentInterface as AutoInterface).outboundUdpSocket!.send(data, 0, data.length, (this.parentInterface as AutoInterface).dataPort, this.peerAddr, (err) => {
              if (err) reject(err);
              else resolve();
            });
          });
          await sendPromise;

          this.txb += data.length;
          (this.parentInterface as AutoInterface).txb += data.length;
        } catch (e) {
          rnsLog(`Could not transmit on ${this}. The contained exception was: ${(e as Error).message}`, LogLevel.ERROR);
          this.online = false;
        }
      })();
      
      // Chain to writeLock but isolate errors
      this.writeLock = this.writeLock.then(() => writeOperation).catch(() => {
        // Error already logged in writeOperation, just prevent chain break
      });
    }
  }

  /**
   * Mark the peer interface as offline
   * @returns {void}
   */
  detach(): void {
    this.online = false;
    this.detached = true;
  }

  /**
   * Completely tear down the peer interface and remove it from the system
   * @returns {void}
   */
  teardown(): void {
    if (!this.detached) {
      rnsLog(`The interface ${this} experienced an unrecoverable error and is being torn down.`, LogLevel.ERROR);
      if ((this.parentInterface as AutoInterface)?.panicOnInterfaceError) {
        // Implement panic if needed
      }
    } else {
      rnsLog(`The interface ${this} is being torn down.`, LogLevel.VERBOSE);
    }

    this.online = false;
    this.OUT = false;
    this.IN = false;

    (this.parentInterface as AutoInterface).spawnedInterfaces!.delete(this.addr);

    this.emit('offline', 'teardown');
  }

  /**
   * Determine if incoming data should be subject to rate limiting (delegated to parent)
   * @returns {boolean} False, ingress control is handled by parent AutoInterface
   */
  shouldIngressLimit(): boolean {
    return false;
  }
}