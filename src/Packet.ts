// # Reticulum License
// #
// # Copyright (c) 2016-2025 Mark Qvist
// #
// # Permission is hereby granted, free of charge, to any person obtaining a copy
// # of this software and associated documentation files (the "Software"), to deal
// # in the Software without restriction, including without limitation the rights
// # to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
// # copies of the Software, and to permit persons to whom the Software is
// # furnished to do so, subject to the following conditions:
// #
// # - The Software shall not be used in any kind of system which includes amongst
// #   its functions the ability to purposefully do harm to human beings.
// #
// # - The Software shall not be used, directly or indirectly, in the creation of
// #   an artificial intelligence, machine learning or language model training
// #   dataset, including but not limited to any use that contributes to the
// #   training or development of such a model or algorithm.
// #
// # - The above copyright notice and this permission notice shall be included in
// #   all copies or substantial portions of the Software.
// #
// # THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
// # IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
// # FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
// # AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
// # LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
// # OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
// # SOFTWARE.

import {
  MTU,
  MDU,
  AES128_BLOCKSIZE,
  DEFAULT_PER_HOP_TIMEOUT,
  KEYSIZE,
  TOKEN_OVERHEAD,
  TRUNCATED_HASHBYTES,
  SIGLENGTH,
  HASHLENGTH,
  TRAFFIC_TIMEOUT_MIN_MS,
} from "./Constants";
import { fullHash, truncatedHash } from "./Cryptography";
import { Destination, DestinationType } from "./Destination";
import { TransportType } from "./Transport";
import { Reticulum } from "./Reticulum";

enum PacketType {
  DATA = 0,
  ACK = 1,
  LINK_REQUEST = 2,
  PROOF = 3,
}

enum HeaderType {
  STANDARD = 0,
  TRANSPORT = 1,
}

enum ContextType {
  NONE = 0,
  RESOURCE = 1,
  RESOURCE_ADV = 0x02, // Packet is a resource advertisement
  RESOURCE_REQ = 0x03, // Packet is a resource part request
  RESOURCE_HMU = 0x04, // Packet is a resource hashmap update
  RESOURCE_PRF = 0x05, // Packet is a resource proof
  RESOURCE_ICL = 0x06, // Packet is a resource initiator cancel message
  RESOURCE_RCL = 0x07, // Packet is a resource receiver cancel message
  CACHE_REQUEST = 0x08, // Packet is a cache request
  REQUEST = 0x09, // Packet is a request
  RESPONSE = 0x0a, // Packet is a response to a request
  PATH_RESPONSE = 0x0b, // Packet is a response to a path request
  COMMAND = 0x0c, // Packet is a command
  COMMAND_STATUS = 0x0d, // Packet is a status of an executed command
  CHANNEL = 0x0e, // Packet contains link channel data
  KEEPALIVE = 0xfa, // Packet is a keepalive packet
  LINKIDENTIFY = 0xfb, // Packet is a link peer identification proof
  LINKCLOSE = 0xfc, // Packet is a link close message
  LINKPROOF = 0xfd, // Packet is a link packet proof
  LRRTT = 0xfe, // Packet is a link request round-trip time measurement
  LRPROOF = 0xff, // Packet is a link request proof
}

enum ContextFlag {
  SET = 0x01,
  UNSET = 0x00,
}

enum ReceiptStatus {
  FAILED = 0,
  SENT = 1,
  DELIVERED = 2,
  CULLED = 0xFF
}

const IMPL_LENGTH = HASHLENGTH / 8 + SIGLENGTH / 8; // bytes
const EXPL_LENGTH = SIGLENGTH / 8 ; // bytes

// const HEADER_MAXSIZE = CONST.HEADER_MAXSIZE;
// const MDU = CONST.MDU;
export const PLAIN_MDU = MDU;
export const ENCRYPTED_MDU =
  Math.floor(
    (MDU - TOKEN_OVERHEAD - Math.floor(KEYSIZE / 16)) / AES128_BLOCKSIZE
  ) *
    AES128_BLOCKSIZE -
  1;
const TIMEOUT_PER_HOP = DEFAULT_PER_HOP_TIMEOUT;

export class Packet {
  hops: number = 0;
  header: Buffer;
  headerType: HeaderType = HeaderType.STANDARD;
  packetType: PacketType = PacketType.DATA;
  transportType: any;
  context: any;
  contextFlag: ContextFlag = ContextFlag.UNSET;
  destination: any;
  transportId: any;
  data: Buffer = Buffer.alloc(0);
  flags: any;
  raw: Buffer | null;
  isPacked: boolean = false;
  sent: boolean = false;
  createReceipt: boolean = true;
  receipt: any;
  fromPacked: boolean = false;
  mtu: number;
  sentAt: number | null;
  packetHash: Buffer | null;
  ratchetId: Buffer | null;
  attachedInterface: any;
  receivingInterface: any;
  rssi: number | null;
  snr: number | null;
  q: number | null;
  ciphertext: Buffer | null;
  plaintext: Buffer | null;
  destinationHash: Buffer | null;
  destinationType: any;
  link: any;
  mapHash: Buffer | null;

  constructor(
    destination: Destination | undefined,
    data: Buffer = Buffer.alloc(0),
    packetType: PacketType = PacketType.DATA,
    context: ContextType = ContextType.NONE,
    transportType: TransportType = TransportType.BROADCAST,
    headerType: HeaderType = HeaderType.STANDARD,
    transportId: Buffer | null = null,
    attachedInterface: any = null,
    createReceipt: boolean = true,
    contextFlag: ContextFlag = ContextFlag.UNSET
  ) {
    if (destination != undefined) {
      if (transportType == null) {
        transportType = TransportType.BROADCAST;
      }
      this.headerType = headerType;
      this.packetType = packetType;
      this.transportType = transportType;
      this.context = context;
      this.contextFlag = contextFlag;

      this.hops = 0;
      this.destination = destination;
      this.transportId = transportId;
      this.data = data;
      this.flags = this.getPackedFlags();

      this.raw = null;
      this.isPacked = false; // TODO: remove, redundant with this.raw
      this.createReceipt = createReceipt;
      this.receipt = null;
      this.fromPacked = false;
    } else {
      this.raw = data;
      this.isPacked = true;
      this.fromPacked = true;
      this.createReceipt = false;
    }
    this.header = Buffer.alloc(0);
    if (destination != undefined && destination.type == DestinationType.LINK) {
      this.mtu = destination.mtu;
    } else {
      this.mtu = MTU;
    }

    this.sent = false;
    this.mtu = ENCRYPTED_MDU;
    this.sentAt = null;
    this.packetHash = null;
    this.ratchetId = null;
    this.attachedInterface = attachedInterface;
    this.receivingInterface = null;
    this.rssi = null;
    this.snr = null;
    this.q = null;
    this.ciphertext = null;
    this.plaintext = null;
    this.destinationHash = null;
    this.destinationType = null;
    this.link = null;
    this.mapHash = null;
  }

  getPackedFlags(): number {
    let packedFlags = 0;
    if (this.context != ContextType.LRPROOF) {
      packedFlags =
        (this.headerType << 6) |
        (this.contextFlag << 5) |
        (this.transportType << 4) |
        (DestinationType.LINK << 2) |
        this.packetType;
    } else {
      packedFlags =
        (this.headerType << 6) |
        (this.contextFlag << 5) |
        (this.transportType << 4) |
        (this.destination.type << 2) |
        this.packetType;
    }
    return packedFlags;
  }

  pack(): void {
    this.destinationHash = this.destination.getHash();
    let headerData = [this.flags, this.hops];
    if (this.context == ContextType.LRPROOF) {
      headerData = headerData.concat(Array.from(this.destination.getLinkId()));
    }
    let header = Uint8Array.from(headerData);
    this.header = Buffer.from(header);
    this.raw = Buffer.concat([this.header, this.data]);
    this.isPacked = true;
    // TODO: continue implementation
  }

  getHashablePart(): Buffer {
    let raw = Uint8Array.from(this.raw!);
    let part = [raw[0] & 0x0f]; // Clear header type and context flag bits
    if (this.headerType == HeaderType.TRANSPORT) {
      part.push(...raw.slice(TRUNCATED_HASHBYTES + 2)); // Skip transport header part
    } else {
      part.push(...raw.slice(2)); // Skip standard header part
    }
    return Buffer.from(part);
  }

  getHash(): Buffer {
    return fullHash(this.getHashablePart());
  }

  getTruncatedHash(): Buffer {
    return truncatedHash(this.getHashablePart());
  }

  updateHash(): void {
    this.packetHash = this.getHash();
  }
}

class PacketReceipt {
  hash: Buffer;
  truncatedHash: Buffer;
  sent: boolean;
  sentAt: number | null;
  proved: boolean;
  status: ReceiptStatus
  destination: Destination;
  timeout: number;
  callbacks: Array<Function>
  concludedAt: number | null;
  proofPacket: Packet | null;
  constructor (packet: Packet) {
    this.hash = packet.getHash();
    this.truncatedHash = packet.getTruncatedHash();
    this.sent = true ;
    this.sentAt = Date.now();
    this.proved = false ;
    this.status = ReceiptStatus.SENT ;
    this.destination = packet.destination ;
    this.callbacks = [] ;
    this.concludedAt = null ;
    this.proofPacket = null ;
    if( packet.destination.type == DestinationType.LINK ){
      this.timeout = Math.max(packet.destination.rtt * packet.destination.trafficTimeoutFactor, TRAFFIC_TIMEOUT_MIN_MS) ;
    }
    else {
      this.timeout = Reticulum.getInstance()!.getFirstHopTimeout( this.destination.hash) +
        TIMEOUT_PER_HOP * Transport.hopsTo( this.destination.hash ) ;
    }
  }
}