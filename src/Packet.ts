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

// TypeScript implementation of the original Packet.py from Reticulum

import { LogLevel, rnsLog, traceException } from "./RNS";
import {
  HEADER_MAXSIZE,
  MDU,
  MTU,
  
} from "./Constants";
import {TRUNCATED_HASH_BYTES,
  TOKEN_OVERHEAD,
  KEYSIZE,
  AES128_BLOCKSIZE,
  HASH_BYTES,
  SIG_BYTES,} from "./Cryptography";
import * as Cryptography from "./Cryptography";
import { Destination, DestinationType } from "./Destination";
import { Transport } from "./Transport";
import { Link, LinkState } from "./Link";
import { Reticulum } from "./Reticulum";
import { Interface } from "./interfaces/Interface";

/** Packet type enumeration */
export enum PacketType {
  DATA = 0x00, // Data packets
  ANNOUNCE = 0x01, // Announces
  LINKREQUEST = 0x02, // Link requests
  PROOF = 0x03, // Proofs
}

/**
 * Packet transport type - wire format only (1-bit field in packet header)
 * Used internally by Packet for encoding/decoding the transport type flag.
 * Exported for testing purposes only.
 */
export enum PacketTransportType {
  BROADCAST = 0x00, // Broadcast to all interfaces
  TRANSPORT = 0x01  // Route via transport ID (requires HEADER_2)
}

/** Packet header type enumeration */
export enum PacketHeader {
  HEADER_1 = 0x00, // Normal header format
  HEADER_2 = 0x01, // Header format used for packets in transport
}

/** Packet context flag enumeration */
export enum ContextFlag {
  UNSET = 0x00,
  SET = 0x01,
}

/** Packet context type enumeration */
export enum PacketContext {
  NONE = 0x00, // Generic data packet
  RESOURCE = 0x01, // Packet is part of a resource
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

/** Packet receipt status enumeration */
export enum PacketReceiptStatus {
  FAILED = 0x00,
  SENT = 0x01,
  DELIVERED = 0x02,
  CULLED = 0xff,
}

/**
 * The Packet class is used to create packet instances that can be sent
 * over a Reticulum network. Packets will automatically be encrypted if
 * they are addressed to a ``RNS.Destination.SINGLE`` destination,
 * ``RNS.Destination.GROUP`` destination or a :ref:`RNS.Link<api-link>`.
 *
 * For ``RNS.Destination.GROUP`` destinations, Reticulum will use the
 * pre-shared key configured for the destination. All packets to group
 * destinations are encrypted with the same AES-256 key.
 *
 * For ``RNS.Destination.SINGLE`` destinations, Reticulum will use a newly
 * derived ephemeral AES-256 key for every packet.
 *
 * For :ref:`RNS.Link<api-link>` destinations, Reticulum will use per-link
 * ephemeral keys, and offers **Forward Secrecy**.
 */
export class Packet {
  // Header size constants
  static readonly HEADER_MAXSIZE = HEADER_MAXSIZE;
  static readonly MDU = MDU;

  // With an MTU of 500, the maximum of data we can send in a single encrypted packet
  static readonly ENCRYPTED_MDU =
    Math.floor((MDU - TOKEN_OVERHEAD - KEYSIZE / 16) / AES128_BLOCKSIZE) *
      AES128_BLOCKSIZE -
    1;
  /** The maximum size of the payload data in a single encrypted packet */

  static readonly PLAIN_MDU = MDU;
  /** The maximum size of the payload data in a single unencrypted packet */

  static readonly TIMEOUT_PER_HOP = 6; // Default per hop timeout from Reticulum

  // Instance properties
  hops: number = 0;
  header: Buffer = Buffer.alloc(0);
  headerType: PacketHeader;
  packetType: PacketType;
  transportType: number;
  context: number;
  contextFlag: ContextFlag;
  destination?: Destination;
  proofDestination?: ProofDestination;
  transportId?: Buffer;
  data: Buffer;
  flags: number = 0;
  raw?: Buffer;
  packed: boolean = false;
  sent: boolean = false;
  createReceipt: boolean;
  receipt?: PacketReceipt;
  fromPacked: boolean = false;
  MTU: number;
  sent_at?: number;
  packetHash?: Buffer;
  ratchetId?: Buffer;
  attachedInterface?: Interface;
  receivingInterface?: Interface;
  rssi?: number;
  snr?: number;
  q?: number;
  ciphertext: Buffer = Buffer.alloc(0);
  plaintext: Buffer = Buffer.alloc(0);
  destinationHash: Buffer = Buffer.alloc(0);
  destinationType: number = 0;
  link?: Link;
  mapHash?: Buffer;

  static createAnnouncePacket(
    destination: Destination,
    data: Buffer,
    isResponse: boolean = false,
    attachedInterface?: Interface,
    contextFlag: ContextFlag = ContextFlag.UNSET
  ): Packet {
    const announceContext = isResponse ? PacketContext.RESPONSE : PacketContext.NONE;
    return new Packet(
      destination, data, PacketType.ANNOUNCE, announceContext,
      PacketTransportType.BROADCAST, PacketHeader.HEADER_1, undefined, attachedInterface, true, contextFlag);
  }

  /**
   * Creates a new Packet instance.
   *
   * @param destination - A Destination, Link, or ProofDestination instance to which the packet will be sent, or null to create from raw data
   * @param data - The data payload to be included in the packet as bytes
   * @param packet_type - The type of packet
   * @param context - The context type of the packet
   * @param transport_type - The transport type
   * @param header_type - The header type
   * @param transport_id - The transport ID
   * @param attached_interface - The interface to attach to
   * @param create_receipt - Specifies whether a PacketReceipt should be created
   * @param context_flag - The context flag value
   */
  constructor(
    destination: Destination | Link | ProofDestination | undefined,
    data: Buffer,
    packet_type: PacketType = PacketType.DATA,
    context: PacketContext = PacketContext.NONE,
    transport_type: number = PacketTransportType.BROADCAST,
    header_type: PacketHeader = PacketHeader.HEADER_1,
    transport_id?: Buffer,
    attached_interface?: Interface,
    create_receipt: boolean = true,
    context_flag: ContextFlag = ContextFlag.UNSET
  ) {
    if (destination !== undefined) {
      if (transport_type === undefined) {
        transport_type = PacketTransportType.BROADCAST;
      }

      this.headerType = header_type;
      this.packetType = packet_type;
      this.transportType = transport_type;
      this.context = context;
      this.contextFlag = context_flag;

      this.hops = 0;
      // Distinguish between Link, Destination, and ProofDestination using property checks
      if ("linkId" in destination) {
        // It's a Link instance
        this.link = destination as Link;
      } else if ("identity" in destination) {
        // It's a full Destination
        this.destination = destination as Destination;
      } else {
        // It's a ProofDestination
        this.proofDestination = destination as ProofDestination;
      }
      this.transportId = transport_id;
      this.data = data;
      this.flags = this.getPackedFlags();

      this.packed = false;
      this.sent = false;
      this.createReceipt = create_receipt;
      this.fromPacked = false;
    } else {
      this.raw = data;
      this.packed = true;
      this.fromPacked = true;
      this.createReceipt = false;

      // Initialize required properties for unpacked packets
      this.headerType = PacketHeader.HEADER_1;
      this.packetType = PacketType.DATA;
      this.transportType = PacketTransportType.BROADCAST;
      this.context = PacketContext.NONE;
      this.contextFlag = ContextFlag.UNSET;
      this.data = Buffer.alloc(0);
    }

    if (this.link) {
      this.MTU = this.link.mtu ?? MTU;
    } else if (
      this.destination &&
      this.destination.type === DestinationType.LINK
    ) {
      this.MTU = this.destination.mtu ?? MTU;
    } else {
      this.MTU = MTU;
    }

    this.attachedInterface = attached_interface;
  }

  /**
   * Helper method to get the destination hash from link, destination, or proofDestination.
   * @returns {Buffer} The destination hash
   * @private
   */
  private getDestinationHash(): Buffer {
    return (this.link?.hash ??
      this.destination?.hash ??
      this.proofDestination?.hash)!;
  }

  /**
   * Helper method to get the destination type from link, destination, or proofDestination.
   * @returns {number} The destination type value
   * @private
   */
  private getDestinationType(): DestinationType | undefined{
    if (this.link) return DestinationType.LINK;
    if (this.destination && typeof this.destination === "object" && "type" in this.destination) {
      return this.destination.type;
    }
    if (this.proofDestination && typeof this.proofDestination === "object" && "type" in this.proofDestination) {
      return this.proofDestination.type;
    }
    return undefined;
  }

  /**
   * Gets the packed flags byte combining header type, context flag, transport type, destination type and packet type.
   * @returns {number} The packed flags byte
   * @private
   */
  private getPackedFlags(): number {
    const destinationType = this.getDestinationType();
    if(destinationType === undefined) { 
      rnsLog("Cannot determine destination type for packet flags", LogLevel.ERROR);
      throw new Error("Cannot determine destination type for packet flags");
    }
    if (this.context === PacketContext.LRPROOF) {
      return (
        (this.headerType << 6) |
        (this.contextFlag << 5) |
        (this.transportType << 4) |
        (DestinationType.LINK << 2) |
        this.packetType
      );
    } else {
      return (
        (this.headerType << 6) |
        (this.contextFlag << 5) |
        (this.transportType << 4) |
        (this.getDestinationType()! << 2) |
        this.packetType
      );
    }
  }

  /**
   * Packs the packet for transmission by creating header and encrypting data if necessary.
   * @returns {void}
   */
  pack(): void {
    this.destinationHash = this.getDestinationHash();
    this.header = Buffer.alloc(0);

    // Add flags and hops
    const flagsBuffer = Buffer.allocUnsafe(1);
    flagsBuffer.writeUInt8(this.flags, 0);
    this.header = Buffer.concat([this.header, flagsBuffer]);

    const hopsBuffer = Buffer.allocUnsafe(1);
    hopsBuffer.writeUInt8(this.hops, 0);
    this.header = Buffer.concat([this.header, hopsBuffer]);

    if (this.context === PacketContext.LRPROOF) {
      // LRPROOF context: use linkId if available, else proofDestination.hash
      if (this.link && this.link.linkId) {
        this.header = Buffer.concat([this.header, this.link.linkId]);
      } else if (this.proofDestination && this.proofDestination.hash) {
        this.header = Buffer.concat([this.header, this.proofDestination.hash]);
      } else {
        throw new Error("LRPROOF context requires linkId or proofDestination.hash");
      }
      this.ciphertext = this.data;
    } else {
      if (this.headerType === PacketHeader.HEADER_1) {
        this.header = Buffer.concat([this.header, this.getDestinationHash()]);

        if (this.packetType === PacketType.ANNOUNCE) {
          // Announce packets are not encrypted
          this.ciphertext = this.data;
        } else if (this.packetType === PacketType.LINKREQUEST) {
          // Link request packets are not encrypted
          this.ciphertext = this.data;
        } else if (
          this.packetType === PacketType.PROOF &&
          this.context === PacketContext.RESOURCE_PRF
        ) {
          // Resource proofs are not encrypted
          this.ciphertext = this.data;
        } else if (
          this.packetType === PacketType.PROOF &&
          (this.link || this.destination?.type === DestinationType.LINK)
        ) {
          // Packet proofs over links are not encrypted
          this.ciphertext = this.data;
        } else if (this.context === PacketContext.RESOURCE) {
          // A resource takes care of encryption by itself
          this.ciphertext = this.data;
        } else if (this.context === PacketContext.KEEPALIVE) {
          // Keepalive packets contain no actual data
          this.ciphertext = this.data;
        } else if (this.context === PacketContext.CACHE_REQUEST) {
          // Cache-requests are not encrypted
          this.ciphertext = this.data;
        } else {
          // In all other cases, we encrypt the packet with the destination's or link's encryption method
          const encryptor = this.link ?? this.destination ?? this.proofDestination;
          if (!encryptor || typeof encryptor.encrypt !== "function") {
            throw new Error("No valid encryptor found for packet");
          }
          this.ciphertext = encryptor.encrypt(this.data);
          if (encryptor && "latestRatchetId" in encryptor) {
            this.ratchetId = (encryptor as any).latestRatchetId;
          }
        }
      }

      if (this.headerType === PacketHeader.HEADER_2) {
        if (this.transportId) {
          this.header = Buffer.concat([this.header, this.transportId]);
          this.header = Buffer.concat([this.header, this.destination!.hash]);

          if (this.packetType === PacketType.ANNOUNCE) {
            // Announce packets are not encrypted
            this.ciphertext = this.data;
          }
        } else {
          throw new Error("Packet with header type 2 must have a transport ID");
        }
      }
    }

    const contextBuffer = Buffer.allocUnsafe(1);
    contextBuffer.writeUInt8(this.context, 0);
    this.header = Buffer.concat([this.header, contextBuffer]);
    this.raw = Buffer.concat([this.header, this.ciphertext]);

    if (this.raw.length > this.MTU) {
      throw new Error(
        `Packet size of ${this.raw.length} exceeds MTU of ${this.MTU} bytes`
      );
    }

    this.packed = true;
    this.updateHash();
  }

  /**
   * Unpacks a raw packet by parsing header and extracting data.
   * @returns {boolean} True if unpacking was successful, false otherwise
   */
  unpack(): boolean {
    try {
      if (!this.raw || this.raw.length < 2) {
        throw new Error("Packet too short");
      }

      this.flags = this.raw[0];
      this.hops = this.raw[1];

      this.headerType = (this.flags & 0b01000000) >> 6;
      this.contextFlag = (this.flags & 0b00100000) >> 5;
      this.transportType = (this.flags & 0b00010000) >> 4;
      this.destinationType = (this.flags & 0b00001100) >> 2;
      this.packetType = this.flags & 0b00000011;

      const DST_LEN = TRUNCATED_HASH_BYTES;

      if (this.headerType === PacketHeader.HEADER_2) {
        if (this.raw.length < 2 + DST_LEN * 2 + 1) {
          throw new Error("HEADER_2 packet too short");
        }
        this.transportId = this.raw.subarray(2, 2 + DST_LEN);
        this.destinationHash = this.raw.subarray(2 + DST_LEN, 2 + DST_LEN * 2);
        this.context = this.raw[2 + DST_LEN * 2];
        this.data = this.raw.subarray(2 + DST_LEN * 2 + 1);
      } else {
        if (this.raw.length < 2 + DST_LEN + 1) {
          throw new Error("HEADER_1 packet too short");
        }
        this.transportId = undefined;
        this.destinationHash = this.raw.subarray(2, 2 + DST_LEN);
        this.context = this.raw[2 + DST_LEN];
        this.data = this.raw.subarray(2 + DST_LEN + 1);
      }

      this.packed = false;
      this.updateHash();
      return true;
    } catch (e) {
      rnsLog(
        `Received malformed packet, dropping it. The contained exception was: ${(e as Error).message}`,
        LogLevel.EXTREME
      );
      return false;
    }
  }

  /**
   * Sends the packet over the network.
   * @returns {PacketReceipt | undefined | false} A PacketReceipt instance if create_receipt was set to true when the packet was instantiated,
   *          undefined if receipts are disabled, or false if the packet could not be sent
   */
  async send(): Promise<PacketReceipt | undefined | false> {
    if (!this.sent) {
      if (this.destination && this.destination.type === DestinationType.LINK) {
        if ((this.destination as any).status === LinkState.CLOSED) {
          rnsLog(
            "Attempt to transmit over a closed link, dropping packet",
            LogLevel.DEBUG
          );
          this.sent = false;
          this.receipt = undefined;
          return false;
        } else {
          (this.destination as any).last_outbound = Date.now() / 1000;
          (this.destination as any).tx += 1;
          (this.destination as any).txbytes += this.data.length;
        }
      }

      if (!this.packed) {
        this.pack();
      }

      const success = await Transport.getInstance().outbound(this);
      if (success) {
        return this.receipt;
      } else {
        rnsLog(
          "No interfaces could process the outbound packet",
          LogLevel.ERROR
        );
        this.sent = false;
        this.receipt = undefined;
        return false;
      }
    } else {
      throw new Error("Packet was already sent");
    }
  }

  /**
   * Re-sends the packet by re-packing and sending it again.
   * @returns {Promise<PacketReceipt | undefined | false>} A PacketReceipt instance if create_receipt was set to true when the packet was instantiated,
   *          undefined if receipts are disabled, or false if the packet could not be sent
   */
  async resend(): Promise<PacketReceipt | undefined | false> {
    if (this.sent) {
      // Re-pack the packet to obtain new ciphertext for encrypted destinations
      this.pack();

      const success = await Transport.getInstance().outbound(this);
      if (success) {
        return this.receipt;
      } else {
        rnsLog(
          "No interfaces could process the outbound packet",
          LogLevel.ERROR
        );
        this.sent = false;
        this.receipt = undefined;
        return false;
      }
    } else {
      throw new Error("Packet was not sent yet");
    }
  }

  /**
   * Generates a special destination that allows Reticulum to direct the proof back to the proved packet's sender.
   * @returns {ProofDestination} A ProofDestination instance for this packet
   */
  generateProofDestination(): ProofDestination {
    return new ProofDestination(this);
  }

  /**
   * Generates a proof for the packet using the destination's identity or link.
   * @param {Destination} [destination] - Optional destination to send the proof to
   * @returns {void}
   */
  prove(destination?: Destination): void {
    if (this.fromPacked && this.destination?.identity?.hasPrivateKey()) {
      this.destination.identity.prove(this, destination);
    } else if (this.fromPacked && this.link) {
      this.link.provePacket(this);
    } else {
      rnsLog(
        "Could not prove packet associated with neither a destination nor a link",
        LogLevel.ERROR
      );
    }
  }

  /**
   * Validates a proof packet against this packet.
   * @param {Packet} proofPacket - The proof packet to validate
   * @returns {boolean} True if the proof is valid, false otherwise
   */
  validateProofPacket(proofPacket: Packet): boolean {
    if (this.receipt) {
      return this.receipt.validateProofPacket(proofPacket);
    }
    return false;
  }

  /**
   * Validates a raw proof buffer against this packet.
   * @param {Buffer} proof - The raw proof data to validate
   * @returns {boolean} True if the proof is valid, false otherwise
   */
  validateProof(proof: Buffer): boolean {
    if (this.receipt) {
      return this.receipt.validateProof(proof);
    }
    return false;
  }

  /**
   * Updates the packet hash by computing it from the packet data.
   * @returns {void}
   */
  updateHash(): void {
    this.packetHash = this.getHash();
  }

  /**
   * Gets the full SHA-256 hash of the packet.
   * @returns {Buffer} The 32-byte hash of the packet
   */
  getHash(): Buffer {
    return Cryptography.fullHash(this.getHashablePart());
  }

  /**
   * Gets the truncated hash of the packet.
   * @returns {Buffer} The truncated hash (first TRUNCATED_HASH_BYTES bytes)
   */
  getTruncatedHash(): Buffer {
    return Cryptography.truncatedHash(this.getHashablePart());
  }

  /**
   * Gets the hashable part of the packet by extracting relevant data from the raw packet.
   * @returns {Buffer} The hashable portion of the packet data
   */
  getHashablePart(): Buffer {
    if (!this.raw) {
      return Buffer.alloc(0);
    }

    const firstByte = Buffer.from([this.raw[0] & 0b00001111]);

    if (this.headerType === PacketHeader.HEADER_2) {
      return Buffer.concat([
        firstByte,
        this.raw.subarray(TRUNCATED_HASH_BYTES + 2),
      ]);
    } else {
      return Buffer.concat([firstByte, this.raw.subarray(2)]);
    }
  }

  /**
   * Gets the physical layer Received Signal Strength Indication if available.
   * @returns {Promise<number | undefined>} The RSSI value in dBm, or undefined if not available
   */
  async getRssi(): Promise<number | undefined> {
    if (this.rssi !== undefined) {
      return this.rssi;
    } else {
      const reticulum = Reticulum.getInstance();
      if (reticulum && this.packetHash) {
        return await reticulum.getPacketRssi(this.packetHash);
      }
      return undefined;
    }
  }

  /**
   * Gets the physical layer Signal-to-Noise Ratio if available.
   * @returns {Promise<number | undefined>} The SNR value in dB, or undefined if not available
   */
  async getSnr(): Promise<number | undefined> {
    if (this.snr !== undefined) {
      return this.snr;
    } else {
      const reticulum = Reticulum.getInstance();
      if (reticulum && this.packetHash) {
        return await reticulum.getPacketSnr(this.packetHash);
      }
      return undefined;
    }
  }

  /**
   * Gets the physical layer Link Quality if available.
   * @returns {Promise<number | undefined>} The link quality value, or undefined if not available
   */
  async getQ(): Promise<number | undefined> {
    if (this.q !== undefined) {
      return this.q;
    } else {
      const reticulum = Reticulum.getInstance();
      if (reticulum && this.packetHash) {
        return await reticulum.getPacketQ(this.packetHash);
      }
      return undefined;
    }
  }
}

/**
 * Special destination class for proof packets.
 */
export class ProofDestination {
  hash: Buffer;
  type: number;

  /**
   * Creates a new ProofDestination from a packet.
   * @param {Packet} packet - The packet to create a proof destination for
   */
  constructor(packet: Packet) {
    this.hash = packet.getHash().subarray(0, TRUNCATED_HASH_BYTES);
    this.type = DestinationType.SINGLE;
  }

  /**
   * Encrypts data (no-op for proof destinations as they don't encrypt).
   * @param {Buffer} plaintext - The data to encrypt
   * @returns {Buffer} The plaintext unchanged
   */
  encrypt(plaintext: Buffer): Buffer {
    return plaintext;
  }
}

/**
 * The PacketReceipt class is used to receive notifications about
 * Packet instances sent over the network. Instances of this class are
 * never created manually, but always returned from the send() method
 * of a Packet instance.
 */
export class PacketReceipt {
  static readonly EXPL_LENGTH = HASH_BYTES + SIG_BYTES;
  static readonly IMPL_LENGTH = SIG_BYTES;

  hash: Buffer;
  truncatedHash: Buffer;
  sent: boolean = true;
  sentAt: number;
  proved: boolean = false;
  status: number = PacketReceiptStatus.SENT;
  destination: Destination;
  callbacks: PacketReceiptCallbacks;
  concludedAt?: number;
  proofPacket?: Packet;
  timeout: number;

  /**
   * Creates a new packet receipt from a sent packet.
   * @param {Packet} packet - The packet that was sent
   */
  constructor(packet: Packet) {
    if (!packet.destination) {
      throw new Error(
        "Cannot create PacketReceipt for packet without a full Destination"
      );
    }

    this.hash = packet.getHash();
    this.truncatedHash = packet.getTruncatedHash();
    this.sent = true;
    this.sentAt = Date.now() / 1000;
    this.proved = false;
    this.status = PacketReceiptStatus.SENT;
    this.destination = packet.destination;
    this.callbacks = new PacketReceiptCallbacks();
    this.concludedAt = undefined;
    this.proofPacket = undefined;

    if (packet.destination.type === DestinationType.LINK) {
      const link = packet.destination as any;
      this.timeout = Math.max(
        link.rtt * link.traffic_timeout_factor,
        5 / 1000 // TRAFFIC_TIMEOUT_MIN_MS
      );
    } else {
      // Set reasonable default, update asynchronously
      this.timeout = Reticulum.DEFAULT_PER_HOP_TIMEOUT;
      this.timeout +=
        Packet.TIMEOUT_PER_HOP * Transport.getInstance().hopsTo(this.destination.hash);
      
      // Update timeout asynchronously
      Reticulum.getInstance()!.getFirstHopTimeout(this.destination.hash).then(timeout => {
        this.timeout = timeout +
          Packet.TIMEOUT_PER_HOP * Transport.getInstance().hopsTo(this.destination.hash);
      }).catch(err => {
        rnsLog(`Failed to get first hop timeout: ${err.message}`, LogLevel.WARNING);
      });
    }
  }

  /**
   * Gets the status of the associated Packet instance.
   * @returns {number} The status (SENT, DELIVERED, FAILED, or CULLED)
   */
  getStatus(): number {
    return this.status;
  }

  /**
   * Validates a proof packet against the original packet.
   * @param {Packet} proofPacket - The proof packet to validate
   * @returns {boolean} True if the proof is valid, false otherwise
   */
  validateProofPacket(proofPacket: Packet): boolean {
    if (proofPacket.link) {
      return this.validateLinkProof(
        proofPacket.data,
        proofPacket.link,
        proofPacket
      );
    } else {
      return this.validateProof(proofPacket.data, proofPacket);
    }
  }

  /**
   * Validates a raw proof for a link.
   * @param {Buffer} proof - The raw proof data
   * @param {Link} link - The link to validate against
   * @param {Packet | undefined} [proofPacket=undefined] - The proof packet if available
   * @returns {boolean} True if the proof is valid, false otherwise
   */
  validateLinkProof(proof: Buffer, link: Link, proofPacket?: Packet): boolean {
    // TODO: Hardcoded as explicit proofs for now
    if (true || proof.length === PacketReceipt.EXPL_LENGTH) {
      // This is an explicit proof
      const proof_hash = proof.subarray(0, HASH_BYTES);
      const signature = proof.subarray(HASH_BYTES, HASH_BYTES + SIG_BYTES);

      if (proof_hash.equals(this.hash)) {
        const proof_valid = link.validate(signature, this.hash);
        if (proof_valid) {
          this.status = PacketReceiptStatus.DELIVERED;
          this.proved = true;
          this.concludedAt = Date.now() / 1000;
          this.proofPacket = proofPacket;
          (link as any).last_proof = this.concludedAt;

          if (this.callbacks.delivery != undefined) {
            try {
              this.callbacks.delivery(this);
            } catch (e) {
              rnsLog(
                `An error occurred while evaluating external delivery callback for ${link}`,
                LogLevel.ERROR
              );
              rnsLog(`The contained exception was: ${(e as Error).message}`, LogLevel.ERROR);
              traceException(e as Error);
            }
          }
          return true;
        } else {
          return false;
        }
      } else {
        return false;
      }
    } else if (proof.length === PacketReceipt.IMPL_LENGTH) {
      // TODO: Implicit proofs disabled for now
      return false;
    } else {
      return false;
    }
  }

  /**
   * Validates a raw proof buffer.
   * @param {Buffer} proof - The raw proof data
   * @param {Packet | undefined} [proofPacket=undefined] - The proof packet if available
   * @returns {boolean} True if the proof is valid, false otherwise
   */
  validateProof(proof: Buffer, proofPacket?: Packet): boolean {
    if (proof.length === PacketReceipt.EXPL_LENGTH) {
      // This is an explicit proof
      const proof_hash = proof.subarray(0, HASH_BYTES);
      const signature = proof.subarray(HASH_BYTES, HASH_BYTES + SIG_BYTES);

      if (
        proof_hash.equals(this.hash) &&
        this.destination &&
        typeof this.destination === "object" &&
        "identity" in this.destination &&
        this.destination.identity &&
        typeof this.destination.identity.validate === "function"
      ) {
        const proof_valid = this.destination.identity.validate(
          signature,
          this.hash
        );
        if (proof_valid) {
          this.status = PacketReceiptStatus.DELIVERED;
          this.proved = true;
          this.concludedAt = Date.now() / 1000;
          this.proofPacket = proofPacket;

          if (this.callbacks.delivery) {
            try {
              this.callbacks.delivery(this);
            } catch (e) {
              rnsLog(
                `Error while executing proof validated callback. The contained exception was: ${(e as Error).message}`,
                LogLevel.ERROR
              );
            }
          }
          return true;
        } else {
          return false;
        }
      } else {
        return false;
      }
    } else if (proof.length === PacketReceipt.IMPL_LENGTH) {
      // This is an implicit proof
      if (
        !this.destination ||
        typeof this.destination !== "object" ||
        !("identity" in this.destination) ||
        !this.destination.identity ||
        typeof this.destination.identity.validate !== "function"
      ) {
        return false;
      }

      const signature = proof.subarray(0, SIG_BYTES);
      const proof_valid = this.destination.identity.validate(
        signature,
        this.hash
      );

      if (proof_valid) {
        this.status = PacketReceiptStatus.DELIVERED;
        this.proved = true;
        this.concludedAt = Date.now() / 1000;
        this.proofPacket = proofPacket;

        if (this.callbacks.delivery) {
          try {
            this.callbacks.delivery(this);
          } catch (e) {
            rnsLog(
              `Error while executing proof validated callback. The contained exception was: ${(e as Error).message}`,
              LogLevel.ERROR
            );
          }
        }
        return true;
      } else {
        return false;
      }
    } else {
      return false;
    }
  }

  /**
   * Gets the round-trip-time in seconds.
   * @returns {number} The RTT in seconds, or 0 if not yet concluded
   */
  getRtt(): number {
    if (this.concludedAt !== undefined && this.sentAt !== undefined) {
      return this.concludedAt - this.sentAt;
    }
    // Warn if receipt is incomplete
    rnsLog("PacketReceipt.getRtt called before receipt was concluded.", LogLevel.DEBUG);
    return 0;
  }

  /**
   * Checks if the receipt has timed out.
   * @returns {boolean} True if timed out, false otherwise
   */
  isTimedOut(): boolean {
    return this.sentAt + this.timeout < Date.now() / 1000;
  }

  /**
   * Checks for timeout and updates status accordingly.
   * Calls timeout callback if the receipt has timed out.
   * @returns {void}
   */
  checkTimeout(): void {
    if (this.status === PacketReceiptStatus.SENT && this.isTimedOut()) {
      if (this.timeout === -1) {
        this.status = PacketReceiptStatus.CULLED;
      } else {
        this.status = PacketReceiptStatus.FAILED;
      }

      this.concludedAt = Date.now() / 1000;

      if (this.callbacks.timeout) {
        // Run timeout callback in next tick to avoid blocking
        setImmediate(() => {
          if (this.callbacks.timeout) {
            this.callbacks.timeout(this);
          }
        });
      }
    }
  }

  /**
   * Sets a timeout in seconds.
   * @param {number} timeout - The timeout in seconds
   * @returns {void}
   */
  setTimeout(timeout: number): void {
    this.timeout = timeout;
  }

  /**
   * Sets a function that gets called if a successful delivery has been proven.
   * @param {(receipt: PacketReceipt) => void} callback - A callable with the signature callback(packet_receipt)
   * @returns {void}
   */
  setDeliveryCallback(callback: (receipt: PacketReceipt) => void): void {
    this.callbacks.delivery = callback;
  }

  /**
   * Sets a function that gets called if the delivery times out.
   * @param {(receipt: PacketReceipt) => void} callback - A callable with the signature callback(packet_receipt)
   * @returns {void}
   */
  setTimeoutCallback(callback: (receipt: PacketReceipt) => void): void {
    this.callbacks.timeout = callback;
  }
}

/**
 * Callback container for PacketReceipt.
 */
export class PacketReceiptCallbacks {
  delivery?: (receipt: PacketReceipt) => void;
  timeout?: (receipt: PacketReceipt) => void;
}
