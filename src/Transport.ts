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

import { MTU } from './Constants';
import { Interface } from './interfaces/Interface';
import { Destination } from './Destination';
import { Link } from './Link';
import { PacketReceipt } from './Packet';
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

/**
 * Through static methods of this class you can interact with the
 * Transport system of Reticulum.
 */
export class Transport {
  // Constants
  static readonly types = [TransportType.BROADCAST, TransportType.TRANSPORT, TransportType.RELAY, TransportType.TUNNEL];

  static readonly APP_NAME = "rnstransport";

  /** Maximum amount of hops that Reticulum will transport a packet. */
  static readonly PATHFINDER_M = 128;
  static readonly PATHFINDER_R = 1;
  static readonly PATHFINDER_G = 5;
  static readonly PATHFINDER_RW = 0.5;
  static readonly PATHFINDER_E = 60 * 60 * 24 * 7;
  static readonly AP_PATH_TIME = 60 * 60 * 24;
  static readonly ROAMING_PATH_TIME = 60 * 60 * 6;
  static readonly LOCAL_REBROADCASTS_MAX = 2;
  static readonly PATH_REQUEST_TIMEOUT = 15;
  static readonly PATH_REQUEST_GRACE = 0.4;
  static readonly PATH_REQUEST_RG = 1.5;
  static readonly PATH_REQUEST_MI = 20;

  static readonly LINK_TIMEOUT = 0; // RNS.Link.STALE_TIME * 1.25
  static readonly REVERSE_TIMEOUT = 8 * 60;
  static readonly DESTINATION_TIMEOUT = 60 * 60 * 24 * 7;
  static readonly MAX_RECEIPTS = 1024;
  static readonly MAX_RATE_TIMESTAMPS = 16;
  static readonly PERSIST_RANDOM_BLOBS = 32;
  static readonly MAX_RANDOM_BLOBS = 64;
  static readonly MAX_PR_TAGS = 32000;
  static readonly LOCAL_CLIENT_CACHE_MAXSIZE = 512;
  static readonly JOB_INTERVAL = 0.250;
  static readonly LINKS_CHECK_INTERVAL = 1.0;
  static readonly RECEIPTS_CHECK_INTERVAL = 1.0;
  static readonly ANNOUNCES_CHECK_INTERVAL = 1.0;
  static readonly PENDING_PRS_CHECK_INTERVAL = 30.0;
  static readonly CACHE_CLEAN_INTERVAL = 300.0;
  static readonly HASHLIST_MAXSIZE = 1000000;
  static readonly TABLES_CULL_INTERVAL = 5.0;
  static readonly INTERFACE_JOBS_INTERVAL = 5.0;

  // Path table entry indices
  static readonly IDX_PT_TIMESTAMP = 0;
  static readonly IDX_PT_NEXT_HOP = 1;
  static readonly IDX_PT_HOPS = 2;
  static readonly IDX_PT_EXPIRES = 3;
  static readonly IDX_PT_RANDBLOBS = 4;
  static readonly IDX_PT_RVCD_IF = 5;
  static readonly IDX_PT_PACKET_HASH = 6;

  static interfaces: Interface[] = [];
  static destinations: Destination[] = [];
  static pendingLinks: Link[] = [];
  static activeLinks: Link[] = [];
  static packetHashlist: Set<Buffer> = new Set();
  static packetHashlistPrev: Set<Buffer> = new Set();
  static receipts: PacketReceipt[] = [];

  static announceTable: Map<Buffer, any> = new Map();
  static pathTable: Map<Buffer, any> = new Map();
  static reverseTable: Map<Buffer, any> = new Map();
  static linkTable: Map<Buffer, any> = new Map();
  static heldAnnounces: Map<Buffer, any> = new Map();
  static announceHandlers: AnnounceHandler[] = [];
  static tunnels: Map<Buffer, any> = new Map();
  static announceRateTable: Map<Buffer, any> = new Map();
  static pathRequests: Map<Buffer, any> = new Map();
  static pathStates: Map<Buffer, PathState> = new Map();

  static discoveryPathRequests: Map<Buffer, any> = new Map();
  static discoveryPrTags: Buffer[] = [];

  static controlDestinations: Destination[] = [];
  static controlHashes: Buffer[] = [];
  static remoteManagementAllowed: Buffer[] = [];

  static localClientInterfaces: any[] = [];
  static localClientRssiCache: any[] = [];
  static localClientSnrCache: any[] = [];
  static localClientQCache: any[] = [];

  static pendingLocalPathRequests: { [key: string]: any } = {};

  static startTime?: number;
  static jobsLocked = false;
  static jobsRunning = false;
  static linksLastChecked = 0.0;
  static receiptsLastChecked = 0.0;
  static announcesLastChecked = 0.0;
  static pendingPrsLastChecked = 0.0;
  static cacheLastCleaned = 0.0;
  static tablesLastCulled = 0.0;
  static interfaceLastJobs = 0.0;

  static trafficRxb = 0;
  static trafficTxb = 0;
  static speedRx = 0;
  static speedTx = 0;
  static trafficCaptured: any = null;

  static identity: any = null;
  static owner: any = null;
  static pathRequestDestination: any = null;
  static tunnelSynthesizeDestination: any = null;
  static remoteManagementDestination: any = null;
  static probeDestination: any = null;

  static savingPacketHashlist = false;
  static savingPathTable = false;
  static savingTunnelTable = false;

  static start(reticulumInstance: any): void {
    // Implementation would go here
    // This is a complex method that would need significant adaptation to TypeScript
  }

  static prioritizeInterfaces(): void {
    try {
      Transport.interfaces.sort((a, b) => b.bitrate - a.bitrate);
    } catch (e) {
      console.error(`Could not prioritize interfaces according to bitrate. The contained exception was: ${e}`);
    }
  }

  static countTrafficLoop(): void {
    setInterval(() => {
      try {
        let rxb = 0, txb = 0;
        let rxs = 0, txs = 0;
        for (const iface of Transport.interfaces) {
          if (!iface.parentInterface || iface.parentInterface === null) {
            // Process interface stats
          }
        }
        Transport.trafficRxb += rxb;
        Transport.trafficTxb += txb;
        Transport.speedRx = rxs;
        Transport.speedTx = txs;
      } catch (e) {
        console.error(`An error occurred while counting interface traffic: ${e}`);
      }
    }, 1000);
  }

  static jobloop(): void {
    setInterval(() => {
      Transport.jobs();
    }, Transport.JOB_INTERVAL * 1000);
  }

  static jobs(): void {
    // Implementation would go here
  }

  static transmit(iface: any, raw: Buffer): void {
    try {
      iface.processOutgoing(raw);
    } catch (e) {
      console.error(`Error while transmitting on ${iface}. The contained exception was: ${e}`);
    }
  }

  static async outbound(packet: any): Promise<boolean> {
    while (Transport.jobsRunning) {
      // Sleep for 0.5ms using setTimeout
      await new Promise(resolve => setTimeout(resolve, 0.5));
    }

    Transport.jobsLocked = true;

    let sent = false;
    const outboundTime = Date.now() / 1000;

    let generateReceipt = false;
    if (packet.createReceipt === true &&
        // Only generate receipts for DATA packets
        packet.packetType === 0x00 && // PacketType.DATA
        // Don't generate receipts for PLAIN destinations
        packet.destination.type !== 0x01 && // DestinationType.PLAIN
        // Don't generate receipts for link-related packets
        !(packet.context >= 0xFA && packet.context <= 0xFF) && // KEEPALIVE to LRPROOF
        // Don't generate receipts for resource packets
        !(packet.context >= 0x01 && packet.context <= 0x07)) { // RESOURCE to RESOURCE_RCL
      
      generateReceipt = true;
    }

    const packetSent = (pkt: any) => {
      pkt.sent = true;
      pkt.sent_at = Date.now() / 1000;

      if (generateReceipt) {
        // pkt.receipt = new PacketReceipt(pkt);
        // Transport.receipts.push(pkt.receipt);
      }
    };

    // Check if we have a known path for the destination in the path table
    if (packet.packetType !== 0x01 && // PacketType.ANNOUNCE
        packet.destination.type !== 0x01 && // DestinationType.PLAIN
        packet.destination.type !== 0x02 && // DestinationType.GROUP
        Transport.pathTable.has(packet.destinationHash)) {
      
      const pathEntry = Transport.pathTable.get(packet.destinationHash);
      const outboundInterface = pathEntry[Transport.IDX_PT_RVCD_IF];

      // If there's more than one hop to the destination, and we know
      // a path, we insert the packet into transport by adding the next
      // transport nodes address to the header, and modifying the flags.
      if (pathEntry[Transport.IDX_PT_HOPS] > 1) {
        if (packet.headerType === 0x00) { // PacketHeader.HEADER_1
          // Insert packet into transport
          const newFlags = (0x01 << 6) | (TransportType.TRANSPORT << 4) | (packet.flags & 0b00001111);
          let newRaw = Buffer.alloc(1);
          newRaw.writeUInt8(newFlags, 0);
          newRaw = Buffer.concat([newRaw, packet.raw.subarray(1, 2)]);
          newRaw = Buffer.concat([newRaw, pathEntry[Transport.IDX_PT_NEXT_HOP]]);
          newRaw = Buffer.concat([newRaw, packet.raw.subarray(2)]);
          packetSent(packet);
          Transport.transmit(outboundInterface, newRaw);
          pathEntry[Transport.IDX_PT_TIMESTAMP] = Date.now() / 1000;
          sent = true;
        }
      }
      // In the special case where we are connected to a local shared
      // Reticulum instance, and the destination is one hop away, we
      // also add transport headers to inject the packet into transport
      // via the shared instance.
      else if (pathEntry[Transport.IDX_PT_HOPS] === 1 && Transport.owner.isConnectedToSharedInstance) {
        if (packet.headerType === 0x00) { // PacketHeader.HEADER_1
          // Insert packet into transport
          const newFlags = (0x01 << 6) | (TransportType.TRANSPORT << 4) | (packet.flags & 0b00001111);
          let newRaw = Buffer.alloc(1);
          newRaw.writeUInt8(newFlags, 0);
          newRaw = Buffer.concat([newRaw, packet.raw.subarray(1, 2)]);
          newRaw = Buffer.concat([newRaw, pathEntry[Transport.IDX_PT_NEXT_HOP]]);
          newRaw = Buffer.concat([newRaw, packet.raw.subarray(2)]);
          packetSent(packet);
          Transport.transmit(outboundInterface, newRaw);
          pathEntry[Transport.IDX_PT_TIMESTAMP] = Date.now() / 1000;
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
      for (const iface of Transport.interfaces) {
        if (iface.OUT) {
          let shouldTransmit = true;

          if (packet.destination.type === 0x03) { // DestinationType.LINK
            if (packet.destination.status === 3) { // LinkState.CLOSED
              shouldTransmit = false;
            }
            if (iface !== packet.destination.attachedInterface) {
              shouldTransmit = false;
            }
          }

          if (packet.attachedInterface !== null && packet.attachedInterface !== undefined && 
              iface !== packet.attachedInterface) {
            shouldTransmit = false;
          }

          if (packet.packetType === 0x01) { // PacketType.ANNOUNCE
            if (packet.attachedInterface === null || packet.attachedInterface === undefined) {
              if (iface.mode === IFMode.ACCESS_POINT) {
                // RNS.log("Blocking announce broadcast on "+str(iface)+" due to AP mode", RNS.LOG_EXTREME)
                shouldTransmit = false;
              }
              else if (iface.mode === IFMode.ROAMING) {
                const localDestination = Transport.destinations.find(d => 
                  d.hash.equals(packet.destinationHash));
                if (localDestination !== undefined) {
                  // Allow local destination announces
                } else {
                  const fromInterface = Transport.nextHopInterface(packet.destinationHash);
                  if (fromInterface === undefined || !fromInterface.mode) {
                    shouldTransmit = false;
                  } else {
                    if (fromInterface.mode === IFMode.ROAMING || fromInterface.mode === IFMode.BOUNDARY) {
                      shouldTransmit = false;
                    }
                  }
                }
              }
              else if (iface.mode === IFMode.BOUNDARY) {
                const localDestination = Transport.destinations.find(d => 
                  d.hash.equals(packet.destinationHash));
                if (localDestination !== undefined) {
                  // Allow local destination announces
                } else {
                  const fromInterface = Transport.nextHopInterface(packet.destinationHash);
                  if (fromInterface === undefined || !fromInterface.mode) {
                    shouldTransmit = false;
                  } else {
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
                      iface.bitrate !== null && iface.bitrate !== 0) {
                    const txTime = (packet.raw.length * 8) / iface.bitrate;
                    const waitTime = txTime / iface.announceCap;
                    iface.announceAllowedAt = outboundTime + waitTime;
                  } else {
                    shouldTransmit = false;
                    if (iface.announceQueue.length < 16) { // RNS.Reticulum.MAX_QUEUED_ANNOUNCES
                      let shouldQueue = true;
                      let alreadyQueued = false;
                      let existingEntry = null;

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
            if (packet.packetType === 0x01) { // PacketType.ANNOUNCE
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

  static announceEmitted(packet: any): number {
    // Extract emission timestamp from announce packet
    // This is a placeholder - actual implementation would parse the packet
    return 0;
  }

  static nextHopInterface(destinationHash: Buffer): Interface | undefined  {
    if (Transport.pathTable.has(destinationHash)) {
      const pathEntry = Transport.pathTable.get(destinationHash);
      return pathEntry[Transport.IDX_PT_RVCD_IF];
    }
    return undefined;
  }

  static addPacketHash(packetHash: any): void {
    if (!Transport.owner.is_connected_to_shared_instance) {
      Transport.packetHashlist.add(packetHash);
    }
  }

  static packetFilter(packet: any): boolean {
    // Implementation would go here
    return true;
  }

  static inbound(raw: Buffer, iface?: any): void {
    // Implementation would go here
  }

  static synthesizeTunnel(iface: any): void {
    // Implementation would go here
  }

  static tunnelSynthesizeHandler(data: Buffer, packet: any): void {
    // Implementation would go here
  }

  static voidTunnelInterface(tunnelId: any): void {
    if (Transport.tunnels.has(tunnelId)) {
      const tunnel = Transport.tunnels.get(tunnelId);
      console.log(`Voiding tunnel interface ${tunnel[IDX_TT_IF]}`);
      tunnel[IDX_TT_IF] = null;
    }
  }

  static handleTunnel(tunnelId: any, iface: any): void {
    // Implementation would go here
  }

  static registerDestination(destination: any): void {
    // Implementation would go here
  }

  static deregisterDestination(destination: any): void {
    if (Transport.destinations.includes(destination)) {
      Transport.destinations = Transport.destinations.filter(d => d !== destination);
    }
  }

  static registerLink(link: any): void {
    // Implementation would go here
  }

  static activateLink(link: any): void {
    // Implementation would go here
  }

  static registerAnnounceHandler(handler: any): void {
    if (handler.received_announce && typeof handler.received_announce === 'function') {
      if (handler.aspect_filter) {
        Transport.announceHandlers.push(handler);
      }
    }
  }

  static deregisterAnnounceHandler(handler: any): void {
    Transport.announceHandlers = Transport.announceHandlers.filter(h => h !== handler);
  }

  static findInterfaceFromHash(interfaceHash: any): any {
    for (const iface of Transport.interfaces) {
      if (iface.getHash() === interfaceHash) {
        return iface;
      }
    }
    return null;
  }

  static shouldCache(packet: any): boolean {
    return false;
  }

  static cleanCache(): void {
    if (!Transport.owner.is_connected_to_shared_instance) {
      Transport.cleanAnnounceCache();
      Transport.cacheLastCleaned = Date.now() / 1000;
    }
  }

  static cleanAnnounceCache(): void {
    // Implementation would go here
  }

  static cache(packet: any, forceCache = false, packetType?: string): void {
    // Implementation would go here
  }

  static getCachedPacket(packetHash: any, packetType?: string): any {
    // Implementation would go here
    return null;
  }

  static cacheRequestPacket(packet: any): boolean {
    // Implementation would go here
    return false;
  }

  static cacheRequest(packetHash: any, destination: any): void {
    // Implementation would go here
  }

  static hasPath(destinationHash: any): boolean {
    return Transport.pathTable.has(destinationHash);
  }

  static hopsTo(destinationHash: any): number {
    if (Transport.pathTable.has(destinationHash)) {
      const pathEntry = Transport.pathTable.get(destinationHash);
      return pathEntry[Transport.IDX_PT_HOPS];
    }
    return Transport.PATHFINDER_M;
  }

  static nextHop(destinationHash: any): any {
    if (Transport.pathTable.has(destinationHash)) {
      const pathEntry = Transport.pathTable.get(destinationHash);
      return pathEntry[Transport.IDX_PT_NEXT_HOP];
    }
    return null;
  }

  static nextHopInterfaceBitrate(destinationHash: any): number | null {
    const nextHopIface = Transport.nextHopInterface(destinationHash);
    return nextHopIface?.bitrate ?? null;
  }

  static nextHopInterfaceHwMtu(destinationHash: any): number | null {
    const nextHopIface = Transport.nextHopInterface(destinationHash);
    if (nextHopIface) {
      if (nextHopIface.AUTOCONFIGURE_MTU || nextHopIface.FIXED_MTU) {
        return nextHopIface.hwMtu;
      }
    }
    return null;
  }

  static nextHopPerBitLatency(destinationHash: any): number | null {
    const bitrate = Transport.nextHopInterfaceBitrate(destinationHash);
    return bitrate ? 1 / bitrate : null;
  }

  static nextHopPerByteLatency(destinationHash: any): number | null {
    const perBit = Transport.nextHopPerBitLatency(destinationHash);
    return perBit ? perBit * 8 : null;
  }

  static firstHopTimeout(destinationHash: any): number {
    // Implementation would need RNS.Reticulum constants
    return 0;
  }

  static extraLinkProofTimeout(iface: any): number {
    return iface ? (1 / iface.bitrate) * 8 * MTU : 0;
  }

  static expirePath(destinationHash: any): boolean {
    if (Transport.pathTable.has(destinationHash)) {
      const pathEntry = Transport.pathTable.get(destinationHash);
      pathEntry[Transport.IDX_PT_TIMESTAMP] = 0;
      Transport.tablesLastCulled = 0;
      return true;
    }
    return false;
  }

  static markPathUnresponsive(destinationHash: any): boolean {
    if (Transport.pathTable.has(destinationHash)) {
      Transport.pathStates.set(destinationHash, PathState.UNRESPONSIVE);
      return true;
    }
    return false;
  }

  static markPathResponsive(destinationHash: any): boolean {
    if (Transport.pathTable.has(destinationHash)) {
      Transport.pathStates.set(destinationHash, PathState.RESPONSIVE);
      return true;
    }
    return false;
  }

  static markPathUnknownState(destinationHash: any): boolean {
    if (Transport.pathTable.has(destinationHash)) {
      Transport.pathStates.set(destinationHash, PathState.UNKNOWN);
      return true;
    }
    return false;
  }

  static pathIsUnresponsive(destinationHash: any): boolean {
    if (Transport.pathStates.has(destinationHash)) {
      return Transport.pathStates.get(destinationHash) === PathState.UNRESPONSIVE;
    }
    return false;
  }

  static requestPath(destinationHash: any, onInterface?: any, tag?: any, recursive = false): void {
    // Implementation would go here
  }

  static remoteStatusHandler(path: any, data: any, requestId: any, linkId: any, remoteIdentity: any, requestedAt: any): any {
    // Implementation would go here
    return null;
  }

  static remotePathHandler(path: any, data: any, requestId: any, linkId: any, remoteIdentity: any, requestedAt: any): any {
    // Implementation would go here
    return null;
  }

  static pathRequestHandler(data: Buffer, packet: any): void {
    // Implementation would go here
  }

  static pathRequest(destinationHash: any, isFromLocalClient: boolean, attachedInterface: any, requestorTransportId?: any, tag?: any): void {
    // Implementation would go here
  }

  static fromLocalClient(packet: any): boolean {
    if (packet.receiving_interface?.parentInterface) {
      return Transport.isLocalClientInterface(packet.receiving_interface);
    }
    return false;
  }

  static isLocalClientInterface(iface: any): boolean {
    return iface?.parentInterface?.is_local_shared_instance ?? false;
  }

  static interfaceToSharedInstance(iface: any): boolean {
    return iface?.is_connected_to_shared_instance ?? false;
  }

  static detachInterfaces(): void {
    // Implementation would go here
  }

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

  static sharedConnectionReappeared(): void {
    // Implementation would go here
  }

  static dropAnnounceQueues(): number {
    // Implementation would go here
    return 0;
  }

  static timebaseFromRandomBlob(randomBlob: Buffer): number {
    return randomBlob.readUIntBE(5, 5);
  }

  static timebaseFromRandomBlobs(randomBlobs: Buffer[]): number {
    let timebase = 0;
    for (const blob of randomBlobs) {
      const emitted = Transport.timebaseFromRandomBlob(blob);
      if (emitted > timebase) timebase = emitted;
    }
    return timebase;
  }

  static savePacketHashlist(): void {
    // Implementation would go here
  }

  static savePathTable(): void {
    // Implementation would go here
  }

  static saveTunnelTable(): void {
    // Implementation would go here
  }

  static persistData(): void {
    Transport.savePacketHashlist();
    Transport.savePathTable();
    Transport.saveTunnelTable();
  }

  static exitHandler(): void {
    if (!Transport.owner.is_connected_to_shared_instance) {
      Transport.persistData();
    }
  }
}

// Table entry indices
export const IDX_PT_TIMESTAMP = 0;
export const IDX_PT_NEXT_HOP = 1;
export const IDX_PT_HOPS = 2;
export const IDX_PT_EXPIRES = 3;
export const IDX_PT_RANDBLOBS = 4;
export const IDX_PT_RVCD_IF = 5;
export const IDX_PT_PACKET = 6;

export const IDX_RT_RCVD_IF = 0;
export const IDX_RT_OUTB_IF = 1;
export const IDX_RT_TIMESTAMP = 2;

export const IDX_AT_TIMESTAMP = 0;
export const IDX_AT_RTRNS_TMO = 1;
export const IDX_AT_RETRIES = 2;
export const IDX_AT_RCVD_IF = 3;
export const IDX_AT_HOPS = 4;
export const IDX_AT_PACKET = 5;
export const IDX_AT_LCL_RBRD = 6;
export const IDX_AT_BLCK_RBRD = 7;
export const IDX_AT_ATTCHD_IF = 8;

export const IDX_LT_TIMESTAMP = 0;
export const IDX_LT_NH_TRID = 1;
export const IDX_LT_NH_IF = 2;
export const IDX_LT_REM_HOPS = 3;
export const IDX_LT_RCVD_IF = 4;
export const IDX_LT_HOPS = 5;
export const IDX_LT_DSTHASH = 6;
export const IDX_LT_VALIDATED = 7;
export const IDX_LT_PROOF_TMO = 8;

export const IDX_TT_TUNNEL_ID = 0;
export const IDX_TT_IF = 1;
export const IDX_TT_PATHS = 2;
export const IDX_TT_EXPIRES = 3;