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

// TypeScript implementation of the original Link.py from Reticulum

import * as crypto from "crypto";
import { EventEmitter } from "events";
import { encode, decode } from 'msgpack-buffer';
import { Identity } from "./Identity";
import {
  Destination,
  DestinationType,
  RequestAllow,
  Direction,
  Prove,
} from "./Destination";
import { Packet, PacketType, PacketContext, PacketReceiptStatus } from "./Packet";
import type { PacketReceipt } from "./Packet";
import { Resource, ResourceAdvertisement, ResourceStatus } from "./Resource";
import { Transport } from "./Transport";
import { Reticulum } from "./Reticulum";
import { Channel, LinkChannelOutlet } from "./Channel";
import { Token, hkdf, exportPublicBytes, publicKeyFromBytes, truncatedHash as cryptoTruncatedHash, TOKEN_OVERHEAD, AES128_BLOCKSIZE, HASHLENGTH, HASH_BYTES, SIG_BYTES, IDENTITY_KEY_BYTES } from "./Cryptography";
import { rnsLog, LogLevel, prettyHexrep } from "./RNS";
import { MTU, HEADER_MINSIZE, HEADER_MAXSIZE, IFAC_MIN_SIZE, DEFAULT_PER_HOP_TIMEOUT } from "./Constants";
import { Interface } from "./interfaces/Interface";

/**
 * Reticulum Link Implementation in TypeScript
 *
 * This class is used to establish and manage links to other peers. When a
 * link instance is created, Reticulum will attempt to establish verified
 * and encrypted connectivity with the specified destination.
 */

/**
 * Link state enumeration
 */
export enum LinkState {
  PENDING = 0x00,
  HANDSHAKE = 0x01,
  ACTIVE = 0x02,
  STALE = 0x03,
  CLOSED = 0x04,
}

/**
 * Request receipt status enumeration
 */
export enum RRStatus {
  FAILED = 0x00,
  SENT = 0x01,
  DELIVERED = 0x02,
  RECEIVING = 0x03,
  READY = 0x04,
}

/**
 * Link teardown reason enumeration
 */
export enum Reason {
  TIMEOUT = 0x01,
  INITIATOR_CLOSED = 0x02,
  DESTINATION_CLOSED = 0x03,
}

/**
 * Resource acceptance strategy enumeration
 */
export enum ResourceAccept {
  NONE = 0x00,
  APP = 0x01,
  ALL = 0x02,
}

/**
 * Link mode enumeration
 */
enum Mode {
  AES128_CBC = 0x00,
  AES256_CBC = 0x01,
  AES256_GCM = 0x02,
  OTP_RESERVED = 0x03,
  PQ_RESERVED_1 = 0x04,
  PQ_RESERVED_2 = 0x05,
  PQ_RESERVED_3 = 0x06,
  PQ_RESERVED_4 = 0x07,
}

/**
 * Keepalive packet data enumeration
 */
enum Keepalive {
  REQUEST = 0xff,
  RESPONSE = 0xfe,
}

// Placeholder imports - these would need to be implemented

interface LinkCallbacks {
  linkEstablished?: (link: Link) => void;
  linkClosed?: (link: Link) => void;
  packet?: (plaintext: Buffer, packet: Packet) => void;
  resource?: (resource: ResourceAdvertisement) => boolean;
  resourceStarted?: (resource: Resource) => void;
  resourceConcluded?: (resource: Resource) => void;
  remoteIdentified?: (link: Link, identity: Identity) => void;
}

interface RequestReceiptCallbacks {
  response?: (receipt: RequestReceipt) => void;
  failed?: (receipt: RequestReceipt) => void;
  progress?: (receipt: RequestReceipt) => void;
}

export class Link extends EventEmitter {
  // Constants
  static readonly RESOURCE_STRATEGIES = [
    ResourceAccept.NONE,
    ResourceAccept.APP,
    ResourceAccept.ALL,
  ];
  // Inlined to avoid circular dependency: Identity → Packet → Link → Identity
  static readonly CURVE = "Curve25519";
  static readonly ECPUBSIZE = 64;
  static readonly KEYSIZE = 32;
  static readonly LINK_MTU_SIZE = 3;
  static readonly TRAFFIC_TIMEOUT_MIN_MS = 5;
  static readonly TRAFFIC_TIMEOUT_FACTOR = 6;
  static readonly KEEPALIVE_MAX_RTT = 1.75;
  static readonly KEEPALIVE_TIMEOUT_FACTOR = 4;
  static readonly STALE_GRACE = 5;
  static readonly KEEPALIVE_MAX = 360;
  static readonly KEEPALIVE_MIN = 5;
  static readonly KEEPALIVE = Link.KEEPALIVE_MAX;
  static readonly STALE_FACTOR = 2;
  static readonly STALE_TIME = Link.STALE_FACTOR * Link.KEEPALIVE;
  static readonly WATCHDOG_MAX_SLEEP = 5;
  static readonly ESTABLISHMENT_TIMEOUT_PER_HOP = DEFAULT_PER_HOP_TIMEOUT;

  // Link mode configuration
  static readonly ENABLED_MODES = [Mode.AES256_CBC];
  static readonly MODE_DEFAULT = Mode.AES256_CBC;
  static readonly MODE_DESCRIPTIONS: Record<number, string> = {
    [Mode.AES128_CBC]: "AES_128_CBC",
    [Mode.AES256_CBC]: "AES_256_CBC",
    [Mode.AES256_GCM]: "AES_256_GCM",
    [Mode.OTP_RESERVED]: "OTP_RESERVED",
    [Mode.PQ_RESERVED_1]: "PQ_RESERVED_1",
    [Mode.PQ_RESERVED_2]: "PQ_RESERVED_2",
    [Mode.PQ_RESERVED_3]: "PQ_RESERVED_3",
    [Mode.PQ_RESERVED_4]: "PQ_RESERVED_4",
  };

  static readonly MTU_BYTEMASK = 0x1fffff;
  static readonly MODE_BYTEMASK = 0xe0;

  // Instance properties
  mode: number; // Encryption mode used by the link
  rtt?: number; // Round-trip time in seconds
  mtu: number; // Maximum transmission unit in bytes
  mdu: number = 0; // Maximum data unit in bytes
  establishmentCost = 0; // Resource cost to establish the link
  establishmentRate?: number; // Rate at which link was established (bits/second)
  expectedRate?: number; // Expected data rate (bits/second)
  callbacks: LinkCallbacks = {}; // Callback functions for link events
  resourceStrategy = ResourceAccept.NONE; // Strategy for accepting resources
  lastResourceWindow?: number; // Byte count of last completed resource
  lastResourceEifr?: number; // Effective isotropic frequency response of last resource
  outgoingResources: Resource[] = []; // Array of outgoing resource transfers
  incomingResources: Resource[] = []; // Array of incoming resource transfers
  pendingRequests: RequestReceipt[] = []; // Array of pending requests awaiting responses
  lastInbound = 0; // Timestamp of last inbound packet (seconds)
  lastOutbound = 0; // Timestamp of last outbound packet (seconds)
  lastKeepalive = 0; // Timestamp of last keepalive (seconds)
  lastProof = 0; // Timestamp of last proof (seconds)
  lastData = 0; // Timestamp of last data transmission (seconds)
  tx = 0; // Number of transmitted packets
  rx = 0; // Number of received packets
  txbytes = 0; // Total bytes transmitted
  rxbytes = 0; // Total bytes received
  rssi?: number; // Received signal strength indicator (dBm)
  snr?: number; // Signal-to-noise ratio (dB)
  q?: number; // Link quality (0.0 to 1.0)
  trafficTimeoutFactor = Link.TRAFFIC_TIMEOUT_FACTOR; // Multiplier for traffic timeout calculation
  keepaliveTimeoutFactor = Link.KEEPALIVE_TIMEOUT_FACTOR; // Multiplier for keepalive timeout
  keepalive = Link.KEEPALIVE; // Keepalive interval (seconds)
  staleTime = Link.STALE_TIME; // Time before link considered stale (seconds)
  watchdogLock = false; // Lock for watchdog timer operation
  status: LinkState = LinkState.PENDING; // Current link state
  activatedAt?: number; // Timestamp when link was activated (seconds)
  type: DestinationType = DestinationType.LINK; // Type of this destination
  owner?: Destination; // Owner destination for incoming links
  destination?: Destination; // Destination this link connects to
  expectedHops?: number; // Expected number of hops to destination
  attachedInterface?: Interface; // Interface through which link communicates
  linkId!: Buffer; // Unique link identifier (32 bytes)
  hash!: Buffer; // Hash of link (32 bytes)
  initiator: boolean; // Whether this side initiated the link
  prv?: crypto.KeyObject; // X25519 private key for ECDH
  sigPrv?: crypto.KeyObject; // Ed25519 private signing key
  pub?: crypto.KeyObject; // X25519 public key
  pubBytes?: Buffer; // X25519 public key bytes (32 bytes)
  sigPub?: crypto.KeyObject; // Ed25519 public signing key
  sigPubBytes?: Buffer; // Ed25519 public key bytes (32 bytes)
  peerPub?: crypto.KeyObject; // Peer's X25519 public key
  peerPubBytes?: Buffer; // Peer's X25519 public key bytes (32 bytes)
  peerSigPub?: crypto.KeyObject; // Peer's Ed25519 public signing key
  peerSigPubBytes?: Buffer; // Peer's Ed25519 public key bytes (32 bytes)
  token?: Token; // Shared token for key derivation
  sharedKey?: Buffer; // Shared key from key agreement (32 bytes)
  derivedKey?: Buffer; // Derived key for encryption
  establishmentTimeout!: number; // Timeout for link establishment (seconds)
  requestTime!: number; // Timestamp of link request (seconds)
  packet?: Packet; // The packet that initiated this link
  requestData?: Buffer; // Data payload from link request
  teardownReason?: number; // Reason code for link teardown
  private _remoteIdentity?: Identity; // Cached remote identity
  private _trackPhyStats = false; // Whether to track physical layer statistics
  private _channel?: Channel; // Channel instance for this link
  private watchdogTimer?: NodeJS.Timeout; // Timer handle for watchdog

  /**
   * Creates a new Link instance to establish encrypted communication with a destination.
   * @param {Object} options - Configuration options for the link
   * @param {Destination} [options.destination] - The destination to establish a link with
   * @param {Function} [options.establishedCallback] - Callback invoked when link is established
   * @param {Function} [options.closedCallback] - Callback invoked when link is closed
   * @param {Destination} [options.owner] - The owner destination for incoming links
   * @param {Buffer} [options.peerPubBytes] - Public key bytes of the peer
   * @param {Buffer} [options.peerSigPubBytes] - Signature public key bytes of the peer
   * @param {number} [options.mode] - Link encryption mode
   */
  constructor(
    options: {
      destination?: Destination;
      establishedCallback?: (link: Link) => void;
      closedCallback?: (link: Link) => void;
      owner?: any;
      peerPubBytes?: Buffer;
      peerSigPubBytes?: Buffer;
      mode?: number;
    } = {}
  ) {
    super();

    const {
      destination = undefined,
      establishedCallback = undefined,
      closedCallback = undefined,
      owner = undefined,
      peerPubBytes = undefined,
      peerSigPubBytes = undefined,
      mode = Link.MODE_DEFAULT,
    } = options;

    if (destination && destination.type !== DestinationType.SINGLE) {
      throw new TypeError(
        'Links can only be established to the "single" destination type'
      );
    }

    this.mode = mode;
    this.mtu = MTU;
    this.destination = destination ?? undefined;
    this.owner = owner;

    if (!destination) {
      this.initiator = false;
      const keyPair = crypto.generateKeyPairSync("x25519");
      this.prv = keyPair.privateKey;
      this.pub = keyPair.publicKey;
      this.sigPrv = this.owner?.identity?.getSigningPrivateKey();
      if (this.sigPrv) {
        this.sigPub = crypto.createPublicKey(this.sigPrv);
      }
    } else {
      this.initiator = true;
      this.expectedHops = Transport.getInstance().hopsTo(destination.hash);
      // Set a reasonable default, will be updated after async initialization
      this.establishmentTimeout = Reticulum.DEFAULT_PER_HOP_TIMEOUT;
      this.establishmentTimeout +=
        Link.ESTABLISHMENT_TIMEOUT_PER_HOP *
        Math.max(1, Transport.getInstance().hopsTo(destination.hash));
      
      // Update establishment timeout asynchronously
      Reticulum.getInstance()!.getFirstHopTimeout(destination.hash).then(timeout => {
        this.establishmentTimeout = timeout +
          Link.ESTABLISHMENT_TIMEOUT_PER_HOP *
          Math.max(1, Transport.getInstance().hopsTo(destination.hash));
      }).catch(err => {
        rnsLog(`Failed to get first hop timeout: ${err.message}`, LogLevel.WARNING);
      });
      const keyPair = crypto.generateKeyPairSync("x25519");
      this.prv = keyPair.privateKey;
      this.pub = keyPair.publicKey;
      const sigKeyPair = crypto.generateKeyPairSync("ed25519");
      this.sigPrv = sigKeyPair.privateKey;
      this.sigPub = sigKeyPair.publicKey;
    }

    this.pubBytes = exportPublicBytes(this.pub);

    if (this.sigPub) {
      this.sigPubBytes = exportPublicBytes(this.sigPub);
    }

    if (peerPubBytes) {
      this.loadPeer(peerPubBytes, peerSigPubBytes!);
    }

    if (establishedCallback) {
      this.setLinkEstablishedCallback(establishedCallback);
    }

    if (closedCallback) {
      this.setLinkClosedCallback(closedCallback);
    }

    if (this.initiator) {
      let signallingBytes: Buffer;
      const nhHwMtu = Transport.getInstance().nextHopInterfaceHwMtu(destination!.hash);

      if (Reticulum.linkMtuDiscovery() && nhHwMtu) {
        signallingBytes = Link.signallingBytes(nhHwMtu, this.mode);
      } else {
        signallingBytes = Link.signallingBytes(MTU, this.mode);
      }

      if (!this.pubBytes || !this.sigPubBytes) {
        throw new Error("Public key bytes not initialized");
      }

      this.requestData = Buffer.concat([
        this.pubBytes,
        this.sigPubBytes,
        signallingBytes,
      ]);
      this.packet = new Packet(
        destination!,
        this.requestData,
        PacketType.LINKREQUEST
      );
      this.packet.pack();
      this.establishmentCost += this.packet.raw?.length ?? 0;
      this.setLinkId(this.packet);
      Transport.getInstance().registerLink(this);
      this.requestTime = Date.now() / 1000;
      this.startWatchdog();
      this.packet.send().catch((e) => {
        rnsLog(`Error while sending link request packet: ${(e as Error).message}`, LogLevel.ERROR);
      });
      this.hadOutbound();
    }
  }

  // Static methods
  /**
   * Generates signalling bytes containing MTU and mode information for link establishment.
   * @param {number} mtu - Maximum transmission unit size
   * @param {number} mode - Link encryption mode
   * @returns {Buffer} 3-byte buffer containing encoded MTU and mode
   */
  static signallingBytes(mtu: number, mode: number): Buffer {
    if (!Link.ENABLED_MODES.includes(mode)) {
      throw new TypeError(
        `Requested link mode ${Link.MODE_DESCRIPTIONS[mode]} not enabled`
      );
    }
    const signallingValue =
      (mtu & Link.MTU_BYTEMASK) + (((mode << 5) & Link.MODE_BYTEMASK) << 16);
    const buffer = Buffer.alloc(3);
    buffer.writeUIntBE(signallingValue, 0, 3);
    return buffer;
  }

  /**
   * Extracts MTU value from a link request packet.
   * @param {Packet} packet - The link request packet
   * @returns {number|undefined} The MTU value or undefined if not present
   */
  static mtuFromLrPacket(packet: Packet): number | undefined {
    if (packet.data.length === Link.ECPUBSIZE + Link.LINK_MTU_SIZE) {
      return (
        ((packet.data[Link.ECPUBSIZE] << 16) +
          (packet.data[Link.ECPUBSIZE + 1] << 8) +
          packet.data[Link.ECPUBSIZE + 2]) &
        Link.MTU_BYTEMASK
      );
    }
    return undefined;
  }

  /**
   * Extracts MTU value from a link proof packet.
   * @param {Packet} packet - The link proof packet
   * @returns {number|undefined} The MTU value or undefined if not present
   */
  static mtuFromLpPacket(packet: Packet): number | undefined {
    const expectedLen =
      SIG_BYTES +
      Math.floor(Link.ECPUBSIZE / 2) +
      Link.LINK_MTU_SIZE;
    if (packet.data.length === expectedLen) {
      const offset =
        SIG_BYTES + Math.floor(Link.ECPUBSIZE / 2);
      const mtuBytes = packet.data.subarray(
        offset,
        offset + Link.LINK_MTU_SIZE
      );
      return (
        ((mtuBytes[0] << 16) + (mtuBytes[1] << 8) + mtuBytes[2]) &
        Link.MTU_BYTEMASK
      );
    }
    return undefined;
  }

  /**
   * Converts a link mode to its byte representation.
   * @param {number} mode - The link mode
   * @returns {number} Mode encoded as a byte value
   */
  static modeByte(mode: number): number {
    if (Link.ENABLED_MODES.includes(mode)) {
      return (mode << 5) & Link.MODE_BYTEMASK;
    }
    throw new TypeError(`Requested link mode ${mode} not enabled`);
  }

  /**
   * Extracts link mode from a link request packet.
   * @param {Packet} packet - The link request packet
   * @returns {number} The link mode value
   */
  static modeFromLrPacket(packet: Packet): number {
    if (packet.data.length > Link.ECPUBSIZE) {
      return (packet.data[Link.ECPUBSIZE] & Link.MODE_BYTEMASK) >> 5;
    }
    return Link.MODE_DEFAULT;
  }

  /**
   * Extracts link mode from a link proof packet.
   * @param {Packet} packet - The link proof packet
   * @returns {number} The link mode value
   */
  static modeFromLpPacket(packet: Packet): number {
    const offset =
      SIG_BYTES + Math.floor(Link.ECPUBSIZE / 2);
    if (packet.data.length > offset) {
      return packet.data[offset] >> 5;
    }
    return Link.MODE_DEFAULT;
  }

  /**
   * Validates and creates a Link from an incoming link request.
   * @param {any} owner - The owner destination that received the request
   * @param {Buffer} data - The request data containing public keys
   * @param {Packet} packet - The link request packet
   * @returns {Link|undefined} A new Link instance if valid, undefined otherwise
   */
  static validateRequest(
    owner: any,
    data: Buffer,
    packet: Packet
  ): Link | undefined {
    if (
      data.length === Link.ECPUBSIZE ||
      data.length === Link.ECPUBSIZE + Link.LINK_MTU_SIZE
    ) {
      try {
        const link = new Link({
          owner,
          peerPubBytes: data.subarray(0, Math.floor(Link.ECPUBSIZE / 2)),
          peerSigPubBytes: data.subarray(
            Math.floor(Link.ECPUBSIZE / 2),
            Link.ECPUBSIZE
          ),
        });

        link.setLinkId(packet);

        if (data.length === Link.ECPUBSIZE + Link.LINK_MTU_SIZE) {
          rnsLog(
            "Link request includes MTU signalling",
            LogLevel.DEBUG
          );
          try {
            link.mtu = Link.mtuFromLrPacket(packet) || MTU;
          } catch (e) {
            rnsLog(
              `Error extracting MTU from link request: ${(e as Error).message}`,
              LogLevel.ERROR
            );
            link.mtu = MTU;
          }
        }

        link.mode = Link.modeFromLrPacket(packet);
        rnsLog(
          `Incoming link request with mode ${Link.MODE_DESCRIPTIONS[link.mode]}`,
          LogLevel.DEBUG
        );

        link.updateMdu();
        link.destination = packet.destination;
        link.establishmentTimeout =
          Link.ESTABLISHMENT_TIMEOUT_PER_HOP * Math.max(1, packet.hops) +
          Link.KEEPALIVE;
        link.establishmentCost += packet.raw?.length ?? 0;

        rnsLog(
          `Validating link request ${prettyHexrep(link.linkId)}`,
          LogLevel.DEBUG
        );
        rnsLog(
          `Link MTU configured to ${link.mtu} bytes`,
          LogLevel.EXTREME
        );
        rnsLog(
          `Establishment timeout is ${link.establishmentTimeout.toFixed(2)}s for incoming link request ${prettyHexrep(link.linkId)}`,
          LogLevel.EXTREME
        );

        link.handshake();
        link.attachedInterface = packet.receivingInterface;
        link.prove();
        link.requestTime = Date.now() / 1000;
        Transport.getInstance().registerLink(link);
        link.lastInbound = Date.now() / 1000;
        link.updatePhysicalStats(packet, true);
        link.startWatchdog();

        rnsLog(
          `Incoming link request ${link.toString()} accepted on ${link.attachedInterface?.toString() ?? "unknown interface"}`,
          LogLevel.DEBUG
        );

        return link;
      } catch (e) {
        rnsLog(
          `Validating link request failed: ${(e as Error).message}`,
          LogLevel.VERBOSE
        );
        return undefined;
      }
    } else {
      rnsLog(
        `Invalid link request payload size of ${data.length} bytes, dropping request`,
        LogLevel.DEBUG
      );
    }
    return undefined;
  }

  /**
   * Extracts the link ID from a link request packet.
   * @param {Packet} packet - The link request packet
   * @returns {Buffer} The truncated hash serving as link ID
   */
  static linkIdFromLrPacket(packet: Packet): Buffer {
    let hashablePart = packet.getHashablePart();
    if (packet.data.length > Link.ECPUBSIZE) {
      const diff = packet.data.length - Link.ECPUBSIZE;
      hashablePart = hashablePart.subarray(0, hashablePart.length - diff);
    }
    return cryptoTruncatedHash(hashablePart);
  }

  // Instance methods
  /**
   * Loads peer's public keys for the link.
   * @param {Buffer} peerPubBytes - Peer's public encryption key bytes (X25519, 32 bytes)
   * @param {Buffer} peerSigPubBytes - Peer's public signature key bytes (Ed25519, 32 bytes)
   * @returns {void}
   */
  loadPeer(peerPubBytes: Buffer, peerSigPubBytes: Buffer): void {
    this.peerPubBytes = peerPubBytes;
    this.peerPub = publicKeyFromBytes(peerPubBytes, "X25519");

    this.peerSigPubBytes = peerSigPubBytes;
    this.peerSigPub = publicKeyFromBytes(peerSigPubBytes, "Ed25519");
  }

  /**
   * Sets the link ID from a link request packet.
   * @param {Packet} packet - The link request packet
   * @returns {void}
   */
  setLinkId(packet: Packet): void {
    this.linkId = Link.linkIdFromLrPacket(packet);
    this.hash = this.linkId;
  }

  /**
   * Performs the Diffie-Hellman key exchange to establish shared encryption keys.
   * @returns {void}
   */
  handshake(): void {
    if (this.status === LinkState.PENDING && this.prv) {
      this.status = LinkState.HANDSHAKE;
      // Perform ECDH using X25519: compute shared secret from our private key and peer's public key
      this.sharedKey = crypto.diffieHellman({
        privateKey: this.prv,
        publicKey: this.peerPub!,
      });

      // Determine key length based on encryption mode (AES-128 needs 32 bytes, AES-256 needs 64 bytes)
      let derivedKeyLength: number;
      if (this.mode === Mode.AES128_CBC) {
        derivedKeyLength = 32;
      } else if (this.mode === Mode.AES256_CBC) {
        derivedKeyLength = 64;
      } else {
        throw new TypeError(`Invalid link mode ${this.mode}`);
      }

      // Use HKDF-SHA256 to derive encryption key from shared secret
      // This extracts entropy from the shared secret and expands it to the required length
      this.derivedKey = hkdf(
        derivedKeyLength,
        this.sharedKey,
        this.getSalt(),
        this.getContext() || Buffer.alloc(0)
      );
    } else {
      rnsLog(
        `Handshake attempt on ${this.toString()} with invalid state ${this.status}`,
        LogLevel.ERROR
      );
    }
  }

  /**
   * Sends a link proof packet to verify link establishment.
   * @returns {Promise<void>}
   */
  async prove(): Promise<void> {
    try {
      const signallingBytes = Link.signallingBytes(this.mtu, this.mode);
      if (this.pubBytes === undefined || this.sigPubBytes === undefined) {
        throw new Error("Public key bytes not defined");
      }
      const signedData = Buffer.concat([
        this.linkId,
        this.pubBytes,
        this.sigPubBytes,
        signallingBytes,
      ]);
      const signature = this.owner?.identity?.sign(signedData);

      if (!signature) {
        throw new Error(
          "Failed to sign proof data: owner or identity not available"
        );
      }

      const proofData = Buffer.concat([
        signature,
        this.pubBytes,
        signallingBytes,
      ]);
      const proof = new Packet(
        this,
        proofData,
        PacketType.PROOF,
        PacketContext.LRPROOF
      );
      // Ensure packet is correctly set up for Link
      proof.link = this;
      proof.destination = undefined;
      await proof.send();
      this.establishmentCost += proof.raw?.length ?? 0;
      this.hadOutbound();
    } catch (e) {
      rnsLog(`Error while sending link proof: ${(e as Error).message}`, LogLevel.ERROR);
    }
  }

  /**
   * Generates and sends a proof packet for a received packet.
   * @param {Packet} packet - The packet to prove
   * @returns {void}
   */
  provePacket(packet: Packet): void {
    const signature = this.sign(packet.packetHash!);
    const proofData = Buffer.concat([packet.packetHash!, signature]);
    const proof = new Packet(this, proofData, PacketType.PROOF);
    // Ensure packet is correctly set up for Link
    proof.link = this;
    proof.destination = undefined;
    proof.send().catch((e) => {
      rnsLog(`Error while sending packet proof: ${(e as Error).message}`, LogLevel.ERROR);
    });
    this.hadOutbound();
  }

  /**
   * Validates a link proof packet and activates the link if valid.
   * @param {Packet} packet - The proof packet to validate
   * @returns {void}
   */
  validateProof(packet: Packet): void {
    try {
      if (this.status === LinkState.PENDING) {
        let signallingBytes: Buffer<ArrayBufferLike> = Buffer.alloc(0);
        let confirmedMtu: number | undefined;
        const mode = Link.modeFromLpPacket(packet);

        rnsLog(
          `Validating link request proof with mode ${Link.MODE_DESCRIPTIONS[mode]}`,
          LogLevel.DEBUG
        );

        if (mode !== this.mode) {
          throw new TypeError(
            `Invalid link mode ${mode} in link request proof`
          );
        }

        const sigLen = SIG_BYTES;
        const ecHalf = Math.floor(Link.ECPUBSIZE / 2);

        // Check if peer included MTU negotiation in proof (extra Link.LINK_MTU_SIZE bytes after signature+pubkey)
        // If present, extract and confirm MTU, otherwise use default
        if (packet.data.length === sigLen + ecHalf + Link.LINK_MTU_SIZE) {
          confirmedMtu = Link.mtuFromLpPacket(packet) ?? MTU;
          signallingBytes = Link.signallingBytes(confirmedMtu!, mode);
          packet.data = packet.data.subarray(0, sigLen + ecHalf);
          rnsLog(
            `Destination confirmed link MTU of ${confirmedMtu} bytes`,
            LogLevel.DEBUG
          );
        }

        if (this.initiator && packet.data.length === sigLen + ecHalf) {
          // Extract peer's X25519 public key (second half of proof data)
          const peerPubBytes = packet.data.subarray(sigLen, sigLen + ecHalf);
          // Extract peer's Ed25519 signing key from their destination identity
          const peerSigPubBytes =
            this.destination!.identity!.getPublicKey().subarray(
              ecHalf,
              Link.ECPUBSIZE
            );
          this.loadPeer(peerPubBytes, peerSigPubBytes!);
          this.handshake(); // as a side effect, this.status is set to HANDSHAKE!

          this.establishmentCost += packet.raw?.length ?? 0;
          // Reconstruct signed data for signature verification (order matters for crypto)
          const signedData = Buffer.concat([
            this.linkId,
            this.peerPubBytes!,
            this.peerSigPubBytes!,
            signallingBytes,
          ]);
          const signature = packet.data.subarray(0, sigLen);

          // Verify Ed25519 signature using peer's signing key to ensure authenticity and prevent MITM
          if (this.destination!.identity!.validate(signature, signedData)) {
            // if (this.status !== LinkState.HANDSHAKE) {
            //   throw new Error("Invalid link state for proof validation");
            // }

            this.rtt = Date.now() / 1000 - this.requestTime;
            this.attachedInterface = packet.receivingInterface;
            this._remoteIdentity = this.destination!.identity;
            this.mtu = confirmedMtu ?? MTU;
            this.updateMdu();
            // Transition to ACTIVE state after successful proof verification
            this.status = LinkState.ACTIVE;
            this.activatedAt = Date.now() / 1000;
            this.lastProof = this.activatedAt;
            // Register with Transport layer so packets to our destination can be routed through this link
            Transport.getInstance().activateLink(this);

            rnsLog(
              `Link ${this} established with ${this.destination}, RTT is ${(this.rtt * 1000).toFixed(1)}ms`,
              LogLevel.DEBUG
            );

            // Calculate establishment rate (cost per RTT) for link quality metrics
            if (
              this.rtt &&
              this.establishmentCost &&
              this.rtt > 0 &&
              this.establishmentCost > 0
            ) {
              this.establishmentRate = this.establishmentCost / this.rtt;
            }

            this.updateKeepalive();

            // Send RTT packet for peer to confirm link establishment is bidirectional
            const rttData = encode(this.rtt);
            const rttPacket = new Packet(
              this,
              rttData,
              PacketType.DATA,
              PacketContext.LRRTT
            );
            // Ensure packet is correctly set up for Link
            rttPacket.link = this;
            rttPacket.destination = undefined;
            rttPacket.send().catch((e) => {
              rnsLog(
                `LINK[825] Error while sending RTT packet: ${(e as Error).message}`,
                LogLevel.ERROR
              );
            });
            this.hadOutbound();
            this.updatePhysicalStats(packet);

            if (this.callbacks.linkEstablished) {
              setImmediate(() => this.callbacks.linkEstablished!(this));
            }
          } else {
            rnsLog(
              `Invalid link proof signature received by ${this.toString()}. Ignoring.`,
              LogLevel.DEBUG
            );
          }
        }
      }
    } catch (e) {
      this.status = LinkState.CLOSED;
      rnsLog(
        `An error occurred while validating link request proof on ${this.toString()}.`,
        LogLevel.ERROR
      );
      rnsLog(
        `The contained exception was: ${(e as Error).message}`,
        LogLevel.ERROR
      );
    }
  }

  /**
   * Sends an identity proof over the link.
   * @param {Identity} identity - The identity to identify with
   * @returns {void}
   */
  identify(identity: Identity): void {
    if (this.initiator && this.status === LinkState.ACTIVE) {
      const signedData = Buffer.concat([this.linkId, identity.getPublicKey()]);
      const signature = identity.sign(signedData);
      const proofData = Buffer.concat([identity.getPublicKey(), signature]);

      const proof = new Packet(
        this,
        proofData,
        PacketType.DATA,
        PacketContext.LINKIDENTIFY
      );
      // Ensure packet is correctly set up for Link
      proof.link = this;
      proof.destination = undefined;
      proof.send().catch((e) => {
        rnsLog(`LINK[874] Error while sending proof packet: ${(e as Error).message}`, LogLevel.ERROR);
      });
      this.hadOutbound();
    }
  }

  /**
   * Sends a request over the link and returns a receipt to track the response.
   * @param {string} path - The request path
   * @param {any} [data=null] - Optional request data
   * @param {Function} [responseCallback] - Callback invoked when response is received
   * @param {Function} [failedCallback] - Callback invoked if request fails
   * @param {Function} [progressCallback] - Callback invoked for progress updates
   * @param {number} [timeout] - Request timeout in seconds
   * @returns {Promise<RequestReceipt|false>} Request receipt for tracking or false if sending failed
   */
  async request(
    path: string,
    data: any = undefined,
    responseCallback?: (receipt: RequestReceipt) => void,
    failedCallback?: (receipt: RequestReceipt) => void,
    progressCallback?: (receipt: RequestReceipt) => void,
    timeout?: number
  ): Promise<RequestReceipt | false> {
    try {
      const requestPathHash = cryptoTruncatedHash(
        Buffer.from(path, "utf-8")
      );
      const unpackedRequest = [Date.now() / 1000, requestPathHash, data];
      const packedRequest = Buffer.from(JSON.stringify(unpackedRequest));

      timeout ??=
        this.rtt! * this.trafficTimeoutFactor +
        Resource.RESPONSE_MAX_GRACE_TIME * 1.125;

      if (packedRequest.length <= this.mdu) {
        const requestPacket = new Packet(
          this,
          packedRequest,
          PacketType.DATA,
          PacketContext.REQUEST
        );
        // Ensure packet is correctly set up for Link
        requestPacket.link = this;
        requestPacket.destination = undefined;
        const packetReceipt = await requestPacket.send();

        if (!packetReceipt) {
          return false;
        }

        packetReceipt.setTimeout(timeout);
        return new RequestReceipt({
          link: this,
          packetReceipt,
          responseCallback,
          failedCallback,
          progressCallback,
          timeout,
          requestSize: packedRequest.length,
        });
      } else {
        const requestId = cryptoTruncatedHash(packedRequest);
        rnsLog(
          `Sending request ${prettyHexrep(requestId)} as resource.`,
          LogLevel.DEBUG
        );
        const requestResource = new Resource(packedRequest, this, {
          requestId,
          isResponse: false,
          timeout,
        });

        return new RequestReceipt({
          link: this,
          resource: requestResource,
          responseCallback,
          failedCallback,
          progressCallback,
          timeout,
          requestSize: packedRequest.length,
        });
      }
    } catch (e) {
      rnsLog(`Error while sending request: ${(e as Error).message}`, LogLevel.ERROR);
      return false;
    }
  }

  /**
   * Updates the Maximum Data Unit size based on current MTU.
   * @returns {void}
   */
  updateMdu(): void {
    this.mdu = this.mtu - HEADER_MAXSIZE - IFAC_MIN_SIZE;
    this.mdu =
      Math.floor(
        (this.mtu -
          IFAC_MIN_SIZE -
          HEADER_MINSIZE -
          TOKEN_OVERHEAD) /
          AES128_BLOCKSIZE
      ) *
        AES128_BLOCKSIZE -
      1;
  }

  /**
   * Processes a round-trip-time packet and activates the link.
   * @param {Packet} packet - The RTT packet
   * @returns {void}
   */
  rttPacket(packet: Packet): void {
    try {
      const measuredRtt = Date.now() / 1000 - this.requestTime;
      const plaintext = this.decrypt(packet.data);
      if (plaintext) {
        const rtt = decode(plaintext) as number;
        this.rtt = Math.max(measuredRtt, rtt);
        this.status = LinkState.ACTIVE;
        this.activatedAt = Date.now() / 1000;

        if (
          this.rtt &&
          this.establishmentCost &&
          this.rtt > 0 &&
          this.establishmentCost > 0
        ) {
          this.establishmentRate = this.establishmentCost / this.rtt;
        }

        this.updateKeepalive();

        if (this.owner?.callbacks.linkEstablished) {
          try {
            this.owner.callbacks.linkEstablished(this);
          } catch (e) {
            rnsLog(
              `Error occurred in external link establishment callback: ${
                (e as Error).message
              }`,
              LogLevel.ERROR
            );
          }
        }
      }
    } catch (e) {
      this.teardownLink();
    }
  }

  /**
   * Enables or disables tracking of physical layer statistics.
   * @param {boolean} track - Whether to track physical stats
   * @returns {void}
   */
  trackPhyStats(track: boolean): void {
    this._trackPhyStats = track;
  }

  /**
   * Gets the received signal strength indicator if tracking is enabled.
   * @returns {number|undefined} RSSI value or undefined if not tracked
   */
  getRssi(): number | undefined {
    return this._trackPhyStats ? this.rssi : undefined;
  }

  /**
   * Gets the signal-to-noise ratio if tracking is enabled.
   * @returns {number|undefined} SNR value or undefined if not tracked
   */
  getSnr(): number | undefined {
    return this._trackPhyStats ? this.snr : undefined;
  }

  /**
   * Gets the link quality metric if tracking is enabled.
   * @returns {number|undefined} Quality metric or undefined if not tracked
   */
  getQ(): number | undefined {
    return this._trackPhyStats ? this.q : undefined;
  }

  /**
   * Gets the link establishment rate in bits per second.
   * @returns {number|undefined} Establishment rate in bps or undefined
   */
  getEstablishmentRate(): number | undefined {
    return this.establishmentRate ? this.establishmentRate * 8 : undefined;
  }

  /**
   * Gets the maximum transmission unit size if link is active.
   * @returns {number|undefined} MTU size or undefined if link inactive
   */
  getMtu(): number | undefined {
    return this.status === LinkState.ACTIVE ? this.mtu : undefined;
  }

  /**
   * Gets the maximum data unit size if link is active.
   * @returns {number|undefined} MDU size or undefined if link inactive
   */
  getMdu(): number | undefined {
    return this.status === LinkState.ACTIVE ? this.mdu : undefined;
  }

  /**
   * Gets the expected transfer rate if link is active.
   * @returns {number|undefined} Expected rate or undefined if link inactive
   */
  getExpectedRate(): number | undefined {
    return this.status === LinkState.ACTIVE ? this.expectedRate : undefined;
  }

  /**
   * Gets the link encryption mode.
   * @returns {number} The link mode
   */
  getMode(): number {
    return this.mode;
  }

  /**
   * Gets the salt used for key derivation.
   * @returns {Buffer} The link ID used as salt
   */
  getSalt(): Buffer {
    return this.linkId;
  }

  /**
   * Gets the context used for key derivation.
   * @returns {Buffer|undefined} Context buffer or undefined
   */
  getContext(): Buffer | undefined {
    return undefined;
  }

  /**
   * Gets the age of the link since activation.
   * @returns {number|undefined} Age in seconds or undefined if not activated
   */
  getAge(): number | undefined {
    return this.activatedAt ? Date.now() / 1000 - this.activatedAt : undefined;
  }

  /**
   * Gets the time elapsed since last inbound traffic.
   * @returns {number} Seconds since last inbound traffic
   */
  noInboundFor(): number {
    const activatedAt = this.activatedAt || 0;
    const lastInbound = Math.max(this.lastInbound, activatedAt);
    return Date.now() / 1000 - lastInbound;
  }

  /**
   * Gets the time elapsed since last outbound traffic.
   * @returns {number} Seconds since last outbound traffic
   */
  noOutboundFor(): number {
    return Date.now() / 1000 - this.lastOutbound;
  }

  /**
   * Gets the time elapsed since last data transmission.
   * @returns {number} Seconds since last data transmission
   */
  noDataFor(): number {
    return Date.now() / 1000 - this.lastData;
  }

  /**
   * Gets the minimum time elapsed since last activity (inbound or outbound).
   * @returns {number} Seconds since last activity
   */
  inactiveFor(): number {
    return Math.min(this.noInboundFor(), this.noOutboundFor());
  }

  /**
   * Gets the remote peer's identity.
   * @returns {Identity|undefined} The remote identity or undefined
   */
  getRemoteIdentity(): Identity | undefined {
    return this._remoteIdentity;
  }

  /**
   * Records that outbound traffic occurred on the link.
   * @param {boolean} [isKeepalive=false] - Whether this was a keepalive packet
   * @returns {void}
   */
  hadOutbound(isKeepalive = false): void {
    this.lastOutbound = Date.now() / 1000;
    if (!isKeepalive) {
      this.lastData = this.lastOutbound;
    } else {
      this.lastKeepalive = this.lastOutbound;
    }
  }

  /**
   * Sends a teardown packet to close the link.
   * implements original python method __teardown_packet
   * @private
   * @returns {void}
   */
  private sendTeardownPacket(): void {
    const teardownPacket = new Packet(
      this,
      this.linkId,
      PacketType.DATA,
      PacketContext.LINKCLOSE
    );
    // Ensure packet is correctly set up for Link
    teardownPacket.link = this;
    teardownPacket.destination = undefined;
    teardownPacket.send().catch((e) => {
      rnsLog(`LINK[1189] Error while sending link teardown packet: ${(e as Error).message}`, LogLevel.ERROR);
    });
    this.hadOutbound();
  }

  /**
   * Tears down the link, closes the connection
   * and purges encryption keys. New keys will
   * be used if a new link to the same destination is established.
   * original method name in python: teardown()
   * @returns {void}
   */
  teardownLink(): void {
    if (this.status !== LinkState.PENDING && this.status !== LinkState.CLOSED) {
      this.sendTeardownPacket();
    }
    this.status = LinkState.CLOSED;
    this.teardownReason = this.initiator
      ? Reason.INITIATOR_CLOSED
      : Reason.DESTINATION_CLOSED;
    this.linkClosed();
  }

  /**
   * Processes a received teardown packet from the remote peer.
   * Original method name in python: teardown_packet()
   * @param {Packet} packet - The teardown packet
   * @returns {void}
   */
  teardownPacketReceived(packet: Packet): void {
    try {
      const plaintext = this.decrypt(packet.data);
      if (plaintext && plaintext.equals(this.linkId)) {
        this.status = LinkState.CLOSED;
        this.teardownReason = this.initiator
          ? Reason.DESTINATION_CLOSED
          : Reason.INITIATOR_CLOSED;
        this.updatePhysicalStats(packet);
        this.linkClosed();
      }
    } catch (e) {
      // Ignore
    }
  }

  /**
   * Performs cleanup when a link is closed.
   * @returns {void}
   */
  linkClosed(): void {
    this.incomingResources.forEach((r) => r.cancel());
    this.outgoingResources.forEach((r) => r.cancel());

    if (this._channel) {
      this._channel.close();
    }

    this.prv = undefined;
    this.pub = undefined;
    this.pubBytes = undefined;
    this.sharedKey = undefined;
    this.derivedKey = undefined;

    if (this.destination !== undefined) {
      if (this.destination.direction === Direction.IN) {
        const index = this.destination.links.indexOf(this);
        if (index > -1) {
          this.destination.links.splice(index, 1);
        }
      }
    }

    if (this.callbacks.linkClosed) {
      try {
        this.callbacks.linkClosed(this);
      } catch (e) {
        rnsLog(
          `Error while executing link closed callback from ${this}: ${
            (e as Error).message
          }`,
          LogLevel.ERROR
        );
      }
    }
  }

  /**
   * Starts the watchdog timer to monitor link health.
   * @returns {void}
   */
  startWatchdog(): void {
    this.watchdogJob();
  }

  /**
   * Periodic job to monitor link state and handle timeouts.
   * @private
   * @returns {Promise<void>}
   */
  private watchdogJob(): void {
    if (this.status === LinkState.CLOSED) {
      return; // if the link is closed, the watchdog job will not be scheduled again
    }

    // Wait if watchdog lock is set (during packet processing)
    if (this.watchdogLock) {
      const rttWait = this.rtt || 0.025; // Use RTT if available, otherwise 25ms minimum
      setTimeout(() => this.watchdogJob(), Math.max(rttWait, 0.025) * 1000);
      return;
    }

    let sleepTime: number | undefined;

    if (
      this.status === LinkState.PENDING ||
      this.status === LinkState.HANDSHAKE
    ) {
      const nextCheck = this.requestTime + this.establishmentTimeout;
      sleepTime = nextCheck - Date.now() / 1000;
      if (Date.now() / 1000 >= nextCheck) {
        this.status = LinkState.CLOSED;
        this.teardownReason = Reason.TIMEOUT;
        this.linkClosed();
        sleepTime = 0.001;
      }
    } else if (this.status === LinkState.ACTIVE) {
      const activatedAt = this.activatedAt || 0;
      const lastInbound = Math.max(
        Math.max(this.lastInbound, this.lastProof),
        activatedAt
      );
      const now = Date.now() / 1000;

      if (now >= lastInbound + this.keepalive) {
        if (this.initiator && now >= this.lastKeepalive + this.keepalive) {
          this.sendKeepalive();
        }

        if (now >= lastInbound + this.staleTime) {
          const rttValue = this.rtt || 0;
          sleepTime =
            rttValue * Link.KEEPALIVE_TIMEOUT_FACTOR + Link.STALE_GRACE;
          this.status = LinkState.STALE;
        } else {
          sleepTime = this.keepalive;
        }
      } else {
        sleepTime = lastInbound + this.keepalive - now;
      }
    } else if (this.status === LinkState.STALE) {
      sleepTime = 0.001;
      this.sendTeardownPacket();
      this.status = LinkState.CLOSED;
      this.teardownReason = Reason.TIMEOUT;
      this.linkClosed();
    }

    // Validate sleep time
    if (sleepTime === 0) {
      rnsLog("Warning! Link watchdog sleep time of 0!", LogLevel.ERROR);
    }
    if (sleepTime === undefined || sleepTime < 0) {
      rnsLog(`Timing error! Tearing down link ${this} now.`, LogLevel.ERROR);
      this.teardownLink();
      sleepTime = 0.1;
    }

    // Cap sleep time to maximum
    sleepTime = Math.min(sleepTime, Link.WATCHDOG_MAX_SLEEP);

    // Clear physical stats if not tracking
    if (!this._trackPhyStats) {
      this.rssi = undefined;
      this.snr = undefined;
      this.q = undefined;
    }

    // Schedule next watchdog run
    setTimeout(() => this.watchdogJob(), sleepTime * 1000);
  }

  /**
   * Updates physical layer statistics from a received packet.
   * @private
   * @param {Packet} packet - The received packet
   * @param {boolean} [forceUpdate=false] - Whether to force update even if not tracking
   * @returns {void}
   */
  private updatePhysicalStats(packet: Packet, forceUpdate = false): void {
    if (this._trackPhyStats || forceUpdate) {
      if (packet.rssi !== undefined) this.rssi = packet.rssi;
      if (packet.snr !== undefined) this.snr = packet.snr;
      if (packet.q !== undefined) this.q = packet.q;
    }
  }

  /**
   * Updates keepalive interval based on current RTT.
   * @private
   * @returns {void}
   */
  private updateKeepalive(): void {
    this.keepalive = Math.max(
      Math.min(
        this.rtt! * (Link.KEEPALIVE_MAX / Link.KEEPALIVE_MAX_RTT),
        Link.KEEPALIVE_MAX
      ),
      Link.KEEPALIVE_MIN
    );
    this.staleTime = this.keepalive * Link.STALE_FACTOR;
  }

  /**
   * Sends a keepalive packet to maintain the link.
   * @returns {void}
   */
  sendKeepalive(): void {
    const keepalivePacket = new Packet(
      this,
      Buffer.from([Keepalive.REQUEST]),
      PacketType.DATA,
      PacketContext.KEEPALIVE
    );
    // Ensure packet is correctly set up for Link
    keepalivePacket.link = this;
    keepalivePacket.destination = undefined;
    keepalivePacket.send().catch((e) => {
      rnsLog(`LINK[1413] Error while sending keepalive packet: ${(e as Error).message}`, LogLevel.ERROR);
    });
    this.hadOutbound(true);
  }

  /**
   * Handles an incoming request on the link.
   * @param {Buffer} requestId - Unique identifier for the request
   * @param {any[]} unpackedRequest - Unpacked request data array
   * @returns {void}
   */
  handleRequest(requestId: Buffer, unpackedRequest: any[]): void {
    if (this.status === LinkState.ACTIVE) {
      const requestedAt = unpackedRequest[0] as number;
      const pathHash = unpackedRequest[1];
      const requestData = unpackedRequest[2];

      if (this.destination!.requestHandlers.has(pathHash)) {
        const requestHandler = this.destination!.requestHandlers.get(pathHash)!;
        const [path, responseGenerator, allow, allowedList, autoCompress] =
          requestHandler;

        let allowed = false;
        if (allow === RequestAllow.ALL) {
          allowed = true;
        } else if (allow === RequestAllow.LIST) {
          if (
            this._remoteIdentity &&
            this._remoteIdentity.hash &&
            allowedList &&
            allowedList.includes(this._remoteIdentity.hash)
          ) {
            allowed = true;
          }
        }

        if (allowed) {
          const response = responseGenerator(
            path,
            requestData,
            requestId,
            this.linkId,
            this._remoteIdentity,
            requestedAt
          );

          if (response !== undefined) {
            const packedResponse = Buffer.from(
              JSON.stringify([requestId, response])
            );
            if (packedResponse.length <= this.mdu) {
              const responsePacket = new Packet(
                this,
                packedResponse,
                PacketType.DATA,
                PacketContext.RESPONSE
              );
              // Ensure packet is correctly set up for Link
              responsePacket.link = this;
              responsePacket.destination = undefined;
              responsePacket.send()
                .catch((e) => {
                  rnsLog(`Error while sending packet: ${(e as Error).message}`, LogLevel.ERROR);
                });
            } else {
              new Resource(packedResponse, this, {
                requestId,
                isResponse: true,
                autoCompress,
              });
            }
          }
        }
      }
    }
  }

  /**
   * Handles an incoming response to a previous request.
   * @param {Buffer} requestId - Unique identifier for the original request
   * @param {any} responseData - The response data
   * @param {number} responseSize - Size of the response
   * @param {number} responseTransferSize - Transfer size of the response
   * @param {any} [metadata=null] - Optional metadata
   * @returns {void}
   */
  handleResponse(
    requestId: Buffer,
    responseData: any,
    responseSize: number,
    responseTransferSize: number,
    metadata: any = undefined
  ): void {
    if (this.status === LinkState.ACTIVE) {
      const pending = this.pendingRequests.find((pr) =>
        pr.requestId?.equals(requestId)
      );
      if (pending) {
        try {
          pending.responseSize = responseSize;
          if (pending.responseTransferSize === undefined) {
            pending.responseTransferSize = 0;
          }
          pending.responseTransferSize ??= 0;
          pending.responseTransferSize += responseTransferSize;
          pending.responseReceived(responseData, metadata);
        } catch (e) {
          // Log error
        }

        const index = this.pendingRequests.indexOf(pending);
        if (index > -1) {
          this.pendingRequests.splice(index, 1);
        }
      }
    }
  }

  /**
   * Gets or creates a Channel for this link.
   * @returns {Channel} The channel instance for this link
   */
  getChannel(): Channel {
    if (!this._channel) {
      this._channel = new Channel(new LinkChannelOutlet(this));
    }
    return this._channel;
  }

  /**
   * Receives and processes an incoming packet on the link.
   * @param {Packet} packet - The incoming packet
   * @returns {void}
   */
  receive(packet: Packet): void {
    // Lock to prevent concurrent modifications during packet processing
    this.watchdogLock = true;

    if (
      this.status !== LinkState.CLOSED &&
      !(  
        // Skip processing keepalive requests from peer in responder mode (they don't need handling)
        this.initiator &&
        packet.context === PacketContext.KEEPALIVE &&
        packet.data.equals(Buffer.from([Keepalive.REQUEST]))
      )
    ) {
      if (packet.receivingInterface !== this.attachedInterface) {
        // Log warning
      } else {
        // Update link activity timestamps for keepalive/stale detection
        this.lastInbound = Date.now() / 1000;
        if (packet.context !== PacketContext.KEEPALIVE) {
          this.lastData = this.lastInbound;
        }
        this.rx++;
        this.rxbytes += packet.data.length;

        // Transition from STALE back to ACTIVE if we receive data
        if (this.status === LinkState.STALE) {
          this.status = LinkState.ACTIVE;
        }

        // Route packet to appropriate handler based on context type
        switch (packet.context) {
          // Link lifecycle management
          case PacketContext.LINKIDENTIFY:
            this.handleLinkIdentify(packet);
            break;
          case PacketContext.KEEPALIVE:
            this.handleKeepalive(packet);
            break;
          case PacketContext.LINKCLOSE:
            this.teardownPacketReceived(packet);
            this.updatePhysicalStats(packet);
            break;

          // Data and channel messages
          case PacketContext.NONE:
            this.handlePacketData(packet);
            break;
          case PacketContext.CHANNEL:
            this.handleChannel(packet);
            break;

          // Request/Response handling
          case PacketContext.REQUEST:
            this.handleRequestPacket(packet);
            break;
          case PacketContext.RESPONSE:
            this.handleResponsePacket(packet);
            break;

          // Link measurements
          case PacketContext.LRRTT:
            this.handleLrrtt(packet);
            break;

          // Resource operations
          case PacketContext.RESOURCE:
            this.handleResource(packet);
            break;
          case PacketContext.RESOURCE_ADV:
            this.handleResourceAdv(packet);
            break;
          case PacketContext.RESOURCE_REQ:
            this.handleResourceReq(packet);
            break;
          case PacketContext.RESOURCE_HMU:
            this.handleResourceHmu(packet);
            break;
          case PacketContext.RESOURCE_ICL:
            this.handleResourceIcl(packet);
            break;
          case PacketContext.RESOURCE_RCL:
            this.handleResourceRcl(packet);
            break;
        }
      }
    }

    // Handle PROOF packet type
    if (
      packet.packetType === PacketType.PROOF &&
      packet.context === PacketContext.RESOURCE_PRF
    ) {
      this.handleResourcePrf(packet);
    }

    this.watchdogLock = false;
  }

  /**
   * Handles RESOURCE packet context - distributes packet to incoming resources.
   * @param {Packet} packet - The packet containing resource data
   */
  private handleResource(packet: Packet): void {
    for (const resource of this.incomingResources) {
      resource.receivePart(packet).catch((e: Error) => {
        rnsLog(`Error processing resource part: ${e.message}`, LogLevel.ERROR);
      });
    }
  }

  /**
   * Handles PacketContext.NONE - regular data packets received over the link.
   * @param {Packet} packet - The data packet
   */
  private handlePacketData(packet: Packet): void {
    const plaintext = this.decrypt(packet.data);
    if (plaintext !== undefined) {
      packet.ratchetId = this.linkId;
      this.updatePhysicalStats(packet, true);

      // Call packet callback if registered
      if (this.callbacks.packet) {
        try {
          this.callbacks.packet(plaintext, packet);
        } catch (error) {
          rnsLog(
            `Error while executing packet callback from ${this}: ${
              (error as Error).message
            }`,
            LogLevel.ERROR
          );
        }
      }

      // Handle proof strategy
      if (this.destination) {
        if (this.destination.proofStrategy === Prove.ALL) {
          packet.prove();
        } else if (this.destination.proofStrategy === Prove.APP) {
          if (this.destination.callbacks.proofRequested) {
            try {
              if (this.destination.callbacks.proofRequested(packet)) {
                packet.prove();
              }
            } catch (error) {
              rnsLog(
                `Error while executing proof request callback from ${this}: ${
                  (error as Error).message
                }`,
                LogLevel.ERROR
              );
            }
          }
        }
      }
    }
  }

  /**
   * Handles KEEPALIVE packet context - responds to keepalive requests.
   * @param {Packet} packet - The keepalive packet
   */
  private handleKeepalive(packet: Packet): void {
    if (
      !this.initiator &&
      packet.data.equals(Buffer.from([Keepalive.REQUEST]))
    ) {
      const keepalivePacket = new Packet(
        this,
        Buffer.from([Keepalive.RESPONSE]),
        PacketType.DATA,
        PacketContext.KEEPALIVE
      );
      // Ensure packet is correctly set up for Link
      keepalivePacket.link = this;
      keepalivePacket.destination = undefined;
      keepalivePacket.send().catch((e) => {
        rnsLog(`Error while sending keepalive response: ${(e as Error).message}`, LogLevel.ERROR);
      });
      this.hadOutbound(true);
    }
  }

  /**
   * Handles REQUEST packet context - processes incoming requests.
   * @param {Packet} packet - The packet containing the request
   */
  private handleRequestPacket(packet: Packet): void {
    try {
      const requestId = packet.getTruncatedHash();
      const packedRequest = this.decrypt(packet.data);
      if (packedRequest !== undefined) {
        const unpackedRequest = decode(packedRequest) as any[];
        this.handleRequest(requestId, unpackedRequest);
        this.updatePhysicalStats(packet, true);
      }
    } catch (error) {
      rnsLog(
        `Error occurred while handling request: ${(error as Error).message}`,
        LogLevel.ERROR
      );
    }
  }

  /**
   * Handles RESPONSE packet context - processes incoming responses.
   * @param {Packet} packet - The packet containing the response
   */
  private handleResponsePacket(packet: Packet): void {
    try {
      const packedResponse = this.decrypt(packet.data);
      if (packedResponse !== undefined) {
        const unpackedResponse = decode(packedResponse) as any[];
        const requestId = unpackedResponse[0] as Buffer;
        const responseData = unpackedResponse[1];
        const transferSize =
          encode(responseData).length - 2;
        this.handleResponse(
          requestId,
          responseData,
          transferSize,
          transferSize
        );
        this.updatePhysicalStats(packet, true);
      }
    } catch (error) {
      rnsLog(
        `Error occurred while handling response: ${(error as Error).message}`,
        LogLevel.ERROR
      );
    }
  }

  /**
   * Handles LRRTT packet context - Link Round-Trip Time measurement.
   * @param {Packet} packet - The RTT packet
   */
  private handleLrrtt(packet: Packet): void {
    if (!this.initiator) {
      this.rttPacket(packet);
      this.updatePhysicalStats(packet, true);
    }
  }

  /**
   * Handles RESOURCE_ADV packet context - Resource advertisement.
   * @param {Packet} packet - The packet containing resource advertisement
   */
  private handleResourceAdv(packet: Packet): void {
    const plaintext = this.decrypt(packet.data);
    if (plaintext !== undefined) {
      packet.plaintext = plaintext;
      this.updatePhysicalStats(packet, true);

      if (ResourceAdvertisement.isRequest(packet)) {
        Resource.accept(packet, this.resourceConcluded.bind(this));
      } else if (ResourceAdvertisement.isResponse(packet)) {
        const requestId = ResourceAdvertisement.readRequestId(packet);
        for (const pendingRequest of this.pendingRequests) {
          if (pendingRequest.requestId?.equals(requestId!)) {
            const responseResource = Resource.accept(
              packet,
              this.responseResourceConcluded.bind(this),
              pendingRequest.responseResourceProgress?.bind(pendingRequest),
              requestId
            );
            if (responseResource) {
              if (pendingRequest.responseSize === undefined) {
                pendingRequest.responseSize =
                  ResourceAdvertisement.readSize(packet);
              }
              if (pendingRequest.responseTransferSize === undefined) {
                pendingRequest.responseTransferSize = 0;
              }
              pendingRequest.responseTransferSize! +=
                ResourceAdvertisement.readTransferSize(packet)!;
              if (pendingRequest.startedAt === undefined) {
                pendingRequest.startedAt = Date.now() / 1000;
              }
              if (pendingRequest.responseResourceProgress) {
                pendingRequest.responseResourceProgress(responseResource);
              }
            }
          }
        }
      } else if (this.resourceStrategy === ResourceAccept.NONE) {
        // Do nothing
      } else if (this.resourceStrategy === ResourceAccept.APP) {
        if (this.callbacks.resource) {
          try {
            const resourceAdvertisement = ResourceAdvertisement.unpack(
              packet.plaintext
            );
            resourceAdvertisement.link = this;
            if (this.callbacks.resource(resourceAdvertisement)) {
              Resource.accept(packet, this.callbacks.resourceConcluded);
            } else {
              Resource.reject(packet);
            }
          } catch (error) {
            rnsLog(
              `Error while executing resource accept callback from ${this}: ${
                (error as Error).message
              }`,
              LogLevel.ERROR
            );
          }
        }
      } else if (this.resourceStrategy === ResourceAccept.ALL) {
        Resource.accept(packet, this.callbacks.resourceConcluded);
      }
    }
  }

  /**
   * Handles RESOURCE_REQ packet context - Resource request from remote peer.
   * @param {Packet} packet - The packet containing resource request
   */
  private handleResourceReq(packet: Packet): void {
    const plaintext = this.decrypt(packet.data);
    if (plaintext !== undefined) {
      this.updatePhysicalStats(packet, true);

      let resourceHash: Buffer;
      if (plaintext[0] === Resource.HASHMAP_IS_EXHAUSTED) {
        resourceHash = plaintext.subarray(
          1 + Resource.MAPHASH_LEN,
          HASH_BYTES + 1 + Resource.MAPHASH_LEN
        );
      } else {
        resourceHash = plaintext.subarray(1, HASH_BYTES + 1);
      }

      for (const resource of this.outgoingResources) {
        if (resource.hash?.equals(resourceHash)) {
          // Check that this request has not been received before to avoid sequencing errors
          if (
            !resource.reqHashlist.some((hash) =>
              hash.equals(packet.packetHash!)
            )
          ) {
            resource.reqHashlist.push(packet.packetHash!);
            resource.request(plaintext);
          }
        }
      }
    }
  }

  /**
   * Handles RESOURCE_HMU packet context - Resource hashmap update.
   * @param {Packet} packet - The packet containing hashmap update
   */
  private handleResourceHmu(packet: Packet): void {
    const plaintext = this.decrypt(packet.data);
    if (plaintext !== undefined) {
      this.updatePhysicalStats(packet, true);
      const resourceHash = plaintext.subarray(0, HASH_BYTES);
      for (const resource of this.incomingResources) {
        if (resourceHash.equals(resource.hash!)) {
          resource.hashmapUpdatePacket(plaintext);
        }
      }
    }
  }

  /**
   * Handles LINKIDENTIFY packet context - validates and stores remote peer identity.
   * @param {Packet} packet - The packet containing the identity data
   */
  private handleLinkIdentify(packet: Packet): void {
    const plaintext = this.decrypt(packet.data);
    if (plaintext !== undefined) {
      if (
        !this.initiator &&
        plaintext.length === IDENTITY_KEY_BYTES + SIG_BYTES
      ) {
        const publicKey = plaintext.subarray(0, IDENTITY_KEY_BYTES);
        const signedData = Buffer.concat([this.linkId, publicKey]);
        const signature = plaintext.subarray(
          IDENTITY_KEY_BYTES,
          IDENTITY_KEY_BYTES + SIG_BYTES
        );

        const identity = new Identity(false);
        identity.loadPublicKey(publicKey);

        if (identity.validate(signature, signedData)) {
          this._remoteIdentity = identity;
          if (this.callbacks.remoteIdentified) {
            try {
              this.callbacks.remoteIdentified(this, this._remoteIdentity);
            } catch (error) {
              rnsLog(
                `Error while executing remote identified callback from ${this}: ${
                  (error as Error).message
                }`,
                LogLevel.ERROR
              );
            }
          }
          this.updatePhysicalStats(packet, true);
        }
      }
    }
  }

  /**
   * Handles RESOURCE_ICL packet context - Incoming resource cancel.
   * @param {Packet} packet - The packet containing resource cancel request
   */
  private handleResourceIcl(packet: Packet): void {
    const plaintext = this.decrypt(packet.data);
    if (plaintext !== undefined) {
      this.updatePhysicalStats(packet);
      const resourceHash = plaintext.subarray(0, HASH_BYTES);
      for (const resource of this.incomingResources) {
        if (resourceHash.equals(resource.hash!)) {
          resource.cancel();
        }
      }
    }
  }

  /**
   * Handles RESOURCE_RCL packet context - Remote resource cancel/reject.
   * @param {Packet} packet - The packet containing resource rejection
   */
  private handleResourceRcl(packet: Packet): void {
    const plaintext = this.decrypt(packet.data);
    if (plaintext !== undefined) {
      this.updatePhysicalStats(packet);
      const resourceHash = plaintext.subarray(0, HASH_BYTES);
      for (const resource of this.outgoingResources) {
        if (resourceHash.equals(resource.hash!)) {
          resource._rejected();
        }
      }
    }
  }

  /**
   * Handles CHANNEL packet context - Channel message data.
   * @param {Packet} packet - The packet containing channel data
   */
  private handleChannel(packet: Packet): void {
    if (!this._channel) {
      rnsLog(`Channel data received without open channel`, LogLevel.DEBUG);
    } else {
      packet.prove();
      const plaintext = this.decrypt(packet.data);
      if (plaintext !== undefined) {
        this.updatePhysicalStats(packet);
        this._channel._receive(plaintext);
      }
    }
  }

  /**
   * Handles RESOURCE_PRF packet context - Resource proof for outgoing resources.
   * @param {Packet} packet - The PROOF packet containing resource proof
   */
  private handleResourcePrf(packet: Packet): void {
    const resourceHash = packet.data.subarray(0, HASH_BYTES);
    for (const resource of this.outgoingResources) {
      if (resourceHash.equals(resource.hash!)) {
        resource.validateProof(packet.data);
        this.updatePhysicalStats(packet, true);
      }
    }
  }

  /**
   * Encrypts plaintext data for transmission over the link.
   * @param {Buffer} plaintext - The plaintext data to encrypt
   * @returns {Buffer} The encrypted ciphertext
   */
  encrypt(plaintext: Buffer): Buffer {
    if (!this.token) {
      this.token = new Token(this.derivedKey!);
    }
    return this.token.encrypt(plaintext);
  }

  /**
   * Decrypts ciphertext data received over the link.
   * @param {Buffer} ciphertext - The ciphertext to decrypt
   * @returns {Buffer|undefined} The decrypted plaintext or undefined on failure
   */
  decrypt(ciphertext: Buffer): Buffer | undefined {
    try {
      if (!this.token) {
        this.token = new Token(this.derivedKey!);
      }
      return this.token.decrypt(ciphertext);
    } catch (e) {
      return undefined;
    }
  }

  /**
   * Signs a message using the link's signature private key.
   * @param {Buffer} message - The message to sign
   * @returns {Buffer} The signature
   */
  sign(message: Buffer): Buffer {
    if (!this.sigPrv) {
      throw new Error("Signature private key not initialized");
    }
    return crypto.sign(undefined, message, this.sigPrv);
  }

  /**
   * Validates a signature against a message using the peer's public key.
   * @param {Buffer} signature - The signature to validate
   * @param {Buffer} message - The message that was signed
   * @returns {boolean} True if signature is valid, false otherwise
   */
  validate(signature: Buffer, message: Buffer): boolean {
    try {
      return crypto.verify(undefined, message, this.peerSigPub!, signature);
    } catch (e) {
      return false;
    }
  }

  /**
   * Sets the callback to be invoked when the link is established.
   * @param {Function} callback - The callback function
   * @returns {void}
   */
  setLinkEstablishedCallback(callback: (link: Link) => void): void {
    this.callbacks.linkEstablished = callback;
  }

  /**
   * Sets the callback to be invoked when the link is closed.
   * @param {Function} callback - The callback function
   * @returns {void}
   */
  setLinkClosedCallback(callback: (link: Link) => void): void {
    this.callbacks.linkClosed = callback;
  }

  /**
   * Sets the callback to be invoked when a packet is received.
   * @param {Function} callback - The callback function
   * @returns {void}
   */
  setPacketCallback(callback: (message: Buffer, packet: Packet) => void): void {
    this.callbacks.packet = callback;
  }

  /**
   * Sets the callback to determine if a resource should be accepted.
   * @param {Function} callback - The callback function returning boolean
   * @returns {void}
   */
  setResourceCallback(
    callback: (resource: ResourceAdvertisement) => boolean
  ): void {
    this.callbacks.resource = callback;
  }

  /**
   * Sets the callback to be invoked when a resource transfer starts.
   * @param {Function} callback - The callback function
   * @returns {void}
   */
  setResourceStartedCallback(callback: (resource: Resource) => void): void {
    this.callbacks.resourceStarted = callback;
  }

  /**
   * Sets the callback to be invoked when a resource transfer concludes.
   * @param {Function} callback - The callback function
   * @returns {void}
   */
  setResourceConcludedCallback(callback: (resource: Resource) => void): void {
    this.callbacks.resourceConcluded = callback;
  }

  /**
   * Sets the callback to be invoked when the remote peer is identified.
   * @param {Function} callback - The callback function
   * @returns {void}
   */
  setRemoteIdentifiedCallback(
    callback: (link: Link, identity: Identity) => void
  ): void {
    this.callbacks.remoteIdentified = callback;
  }

  /**
   * Handles the conclusion of a resource transfer.
   * @param {Resource} resource - The completed resource
   * @returns {void}
   */
  resourceConcluded(resource: Resource): void {
    const concludedAt = Date.now() / 1000;

    if (this.incomingResources.includes(resource)) {
      this.lastResourceWindow = resource.window;
      this.lastResourceEifr = resource.eifr;
      const index = this.incomingResources.indexOf(resource);
      if (index > -1) this.incomingResources.splice(index, 1);
      this.expectedRate =
        (resource.size! * 8) /
        Math.max(concludedAt - resource.startedTransferring!, 0.0001);
    }

    if (this.outgoingResources.includes(resource)) {
      const index = this.outgoingResources.indexOf(resource);
      if (index > -1) this.outgoingResources.splice(index, 1);
      this.expectedRate =
        (resource.size! * 8) /
        Math.max(concludedAt - resource.startedTransferring!, 0.0001);
    }
  }

  /**
   * Handles conclusion of a response resource transfer.
   * @param {Resource} resource - The concluded response resource
   * @returns {void}
   */
  responseResourceConcluded(resource: Resource): void {
    if (resource.status === ResourceStatus.COMPLETE) {
      // If the response resource has metadata, this is a file response
      if (resource.hasMetadata) {
        this.handleResponse(
          resource.requestId!,
          resource.data,
          resource.totalSize!,
          resource.size!,
          resource.metadata
        );
      } else {
        // Unpack the response data and pass to handler
        if (resource.data && Buffer.isBuffer(resource.data)) {
          const packedResponse = resource.data;
          const unpackedResponse = decode(packedResponse) as any[];
          const requestId = unpackedResponse[0] as Buffer;
          const responseData = unpackedResponse[1];
          this.handleResponse(requestId, responseData, resource.totalSize!, resource.size!);
        }
      }
    } else {
      rnsLog(
        `Incoming response resource failed with status: ${resource.status.toString(16)}`,
        LogLevel.DEBUG
      );
      for (const pendingRequest of this.pendingRequests) {
        if (pendingRequest.requestId?.equals(resource.requestId!)) {
          pendingRequest.requestTimedOut();
        }
      }
    }
  }

  /**
   * Sets the resource acceptance strategy for the link.
   * @param {number} resourceStrategy - The resource strategy to set
   * @returns {void}
   */
  setResourceStrategy(resourceStrategy: number): void {
    if (!Link.RESOURCE_STRATEGIES.includes(resourceStrategy)) {
      throw new TypeError("Unsupported resource strategy");
    }
    this.resourceStrategy = resourceStrategy;
  }

  /**
   * Registers an outgoing resource transfer on the link.
   * @param {Resource} resource - The resource to register
   * @returns {void}
   */
  registerOutgoingResource(resource: Resource): void {
    this.outgoingResources.push(resource);
  }

  /**
   * Registers an incoming resource transfer on the link.
   * @param {Resource} resource - The resource to register
   * @returns {void}
   */
  registerIncomingResource(resource: Resource): void {
    this.incomingResources.push(resource);
  }

  /**
   * Checks if a resource is already being received on the link.
   * @param {Resource} resource - The resource to check
   * @returns {boolean} True if resource is already incoming
   */
  hasIncomingResource(resource: Resource): boolean {
    for (const incomingResource of this.incomingResources) {
      if (
        incomingResource.hash &&
        resource.hash &&
        incomingResource.hash.equals(resource.hash)
      ) {
        return true;
      }
    }
    return false;
  }

  /**
   * Gets the window size from the last resource transfer.
   * @returns {number|undefined} Window size or undefined
   */
  getLastResourceWindow(): number | undefined {
    return this.lastResourceWindow;
  }

  /**
   * Gets the effective inter-frame rate from the last resource transfer.
   * @returns {number|undefined} EIFR value or undefined
   */
  getLastResourceEifr(): number | undefined {
    return this.lastResourceEifr;
  }

  /**
   * Cancels an outgoing resource transfer.
   * @param {Resource} resource - The resource to cancel
   * @returns {void}
   */
  cancelOutgoingResource(resource: Resource): void {
    const index = this.outgoingResources.indexOf(resource);
    if (index > -1) {
      this.outgoingResources.splice(index, 1);
    } else {
      rnsLog(
        "Attempt to cancel a non-existing outgoing resource",
        LogLevel.ERROR
      );
    }
  }

  /**
   * Cancels an incoming resource transfer.
   * @param {Resource} resource - The resource to cancel
   * @returns {void}
   */
  cancelIncomingResource(resource: Resource): void {
    const index = this.incomingResources.indexOf(resource);
    if (index > -1) {
      this.incomingResources.splice(index, 1);
    } else {
      rnsLog(
        "Attempt to cancel a non-existing incoming resource",
        LogLevel.ERROR
      );
    }
  }

  /**
   * Checks if the link is ready to handle a new outgoing resource.
   * @returns {boolean} True if no outgoing resources are active
   */
  readyForNewResource(): boolean {
    return this.outgoingResources.length === 0;
  }

  toString(): string {
    return prettyHexrep(this.linkId);
  }
}

/**
 * RequestReceipt tracks the status of a request sent over a link.
 */
export class RequestReceipt {
  callbacks: RequestReceiptCallbacks;
  concludedAt?: number;
  hash?: Buffer;
  link: Link;
  metadata?: any ;
  packetReceipt?: PacketReceipt;
  progress = 0;
  requestId?: Buffer;
  requestSize: number;
  resource?: Resource;
  response: any = undefined;
  responseConcludedAt?: number;
  responseSize?: number;
  responseTransferSize?: number;
  sentAt: number;
  startedAt?: number;
  status = RRStatus.SENT;
  timeout: number;
  private __resourceResponseTimeout?: number;

  /**
   * Creates a new RequestReceipt for tracking a request.
   * @param {Object} options - Configuration options
   * @param {Link} options.link - The link on which the request is sent
   * @param {PacketReceipt} [options.packetReceipt] - Receipt for packet-based requests
   * @param {Resource} [options.resource] - Resource for large requests
   * @param {Function} [options.responseCallback] - Callback when response received
   * @param {Function} [options.failedCallback] - Callback when request fails
   * @param {Function} [options.progressCallback] - Callback for progress updates
   * @param {number} options.timeout - Request timeout in seconds
   * @param {number} options.requestSize - Size of the request in bytes
   */
  constructor(options: {
    link: Link;
    packetReceipt?: any;
    resource?: Resource;
    responseCallback?: (receipt: RequestReceipt) => void;
    failedCallback?: (receipt: RequestReceipt) => void;
    progressCallback?: (receipt: RequestReceipt) => void;
    timeout: number;
    requestSize: number;
  }) {
    this.link = options.link;
    this.packetReceipt = options.packetReceipt ;
    this.resource = options.resource ;
    this.timeout = options.timeout;
    this.requestSize = options.requestSize;
    this.sentAt = Date.now() / 1000;
    this.callbacks = {} as RequestReceiptCallbacks;

    if (this.packetReceipt) {
      this.hash = this.packetReceipt.truncatedHash;
      this.packetReceipt.setTimeoutCallback(this.requestTimedOut.bind(this));
      this.startedAt = Date.now() / 1000;
    } else if (this.resource) {
      this.hash = this.resource.requestId;
      this.resource.setCallback(this.requestResourceConcluded.bind(this));
    }

    this.requestId = this.hash;
    this.callbacks.response = options.responseCallback;
    this.callbacks.failed = options.failedCallback;
    this.callbacks.progress = options.progressCallback;

    this.link.pendingRequests.push(this);
  }

  /**
   * Handles conclusion of a request sent as a resource.
   * @param {Resource} resource - The concluded resource
   * @returns {void}
   */
  requestResourceConcluded(resource: Resource): void {
    if (resource.status === ResourceStatus.COMPLETE) {
      rnsLog(
        `Request ${prettyHexrep(this.requestId!)} successfully sent as resource.`,
        LogLevel.DEBUG
      );
      if (this.startedAt === undefined) {
        this.startedAt = Date.now() / 1000;
      }
      this.status = RRStatus.DELIVERED;
      this.__resourceResponseTimeout = Date.now() / 1000 + this.timeout;
      const timeoutHandle = setInterval(() => this.__responseTimeoutJob(), 100);
      // Store handle for potential cleanup if needed
      (this as any).__timeoutHandle = timeoutHandle;
    } else {
      rnsLog(
        `Sending request ${prettyHexrep(this.requestId!)} as resource failed with status: ${resource.status.toString(16)}`,
        LogLevel.DEBUG
      );
      this.status = RRStatus.FAILED;
      this.concludedAt = Date.now() / 1000;
      const index = this.link.pendingRequests.indexOf(this);
      if (index > -1) this.link.pendingRequests.splice(index, 1);

      if (this.callbacks.failed) {
        try {
          this.callbacks.failed(this);
        } catch (e) {
          rnsLog(
            `Error while executing request failed callback from ${this.toString()}. The contained exception was: ${(e as Error).message}`,
            LogLevel.ERROR
          );
        }
      }
    }
  }

  /**
   * Periodic job to check for response timeout.
   * @private
   * @returns {void}
   */
  private __responseTimeoutJob(): void {
    if (this.status === RRStatus.DELIVERED) {
      const now = Date.now() / 1000;
      if (now > this.__resourceResponseTimeout!) {
        this.requestTimedOut();
      }
    }
  }

  /**
   * Handles a request timeout.
   * @returns {void}
   */
  requestTimedOut(): void {
    this.status = RRStatus.FAILED;
    this.concludedAt = Date.now() / 1000;
    const index = this.link.pendingRequests.indexOf(this);
    if (index > -1) this.link.pendingRequests.splice(index, 1);

    if (this.callbacks.failed) {
      try {
        this.callbacks.failed(this);
      } catch (e) {
        rnsLog(
          `Error while executing request timed out callback from ${this.toString()}. The contained exception was: ${(e as Error).message}`,
          LogLevel.ERROR
        );
      }
    }
  }

  /**
   * Updates progress for a response being received as a resource.
   * @param {Resource} resource - The resource with progress update
   * @returns {void}
   */
  responseResourceProgress(resource: Resource): void {
    if (resource && this.status !== RRStatus.FAILED) {
      this.status = RRStatus.RECEIVING;

      if (this.packetReceipt) {
        if (this.packetReceipt.status !== RRStatus.DELIVERED && resource.isComplete()) {
          this.packetReceipt.status = RRStatus.DELIVERED;
          this.packetReceipt.proved = true;
          this.packetReceipt.concludedAt = Date.now() / 1000;
          if (this.packetReceipt.callbacks.delivery) {
            this.packetReceipt.callbacks.delivery(this.packetReceipt);
          }
        }
      }

      this.progress = resource.getProgress();

      if (this.callbacks.progress) {
        try {
          this.callbacks.progress(this);
        } catch (e) {
          rnsLog(
            `Error while executing response progress callback from ${this.toString()}. The contained exception was: ${(e as Error).message}`,
            LogLevel.ERROR
          );
        }
      }
    } else if (resource) {
      resource.cancel();
    }
  }

  /**
   * Handles receipt of a response to the request.
   * @param {any} response - The response data
   * @param {any} [metadata=null] - Optional metadata
   * @returns {void}
   */
  responseReceived(response: any, metadata: any = undefined): void {
    if (this.status !== RRStatus.FAILED) {
      this.progress = 1.0;
      this.response = response;
      this.metadata = metadata;
      this.status = RRStatus.READY;
      this.responseConcludedAt = Date.now() / 1000;

      if (this.packetReceipt) {
        this.packetReceipt.status = PacketReceiptStatus.DELIVERED;
        this.packetReceipt.proved = true;
        this.packetReceipt.concludedAt = Date.now() / 1000;
        if (this.packetReceipt.callbacks.delivery) {
          this.packetReceipt.callbacks.delivery(this.packetReceipt);
        }
      }

      if (this.callbacks.progress) {
        try {
          this.callbacks.progress(this);
        } catch (e) {
          rnsLog(
            `Error while executing response progress callback from ${this.toString()}. The contained exception was: ${(e as Error).message}`,
            LogLevel.ERROR
          );
        }
      }

      if (this.callbacks.response) {
        try {
          this.callbacks.response(this);
        } catch (e) {
          rnsLog(
            `Error while executing response received callback from ${this.toString()}. The contained exception was: ${(e as Error).message}`,
            LogLevel.ERROR
          );
        }
      }
    }
  }

  /**
   * Gets a string representation of this request receipt.
   * @returns {string} String representation
   */
  toString(): string {
    return prettyHexrep(this.requestId!);
  }

  /**
   * Gets the unique request identifier.
   * @returns {Buffer|undefined} The request ID or undefined
   */
  getRequestId(): Buffer | undefined {
    return this.requestId;
  }

  /**
   * Gets the current status of the request.
   * @returns {number} The request status
   */
  getStatus(): number {
    return this.status;
  }

  /**
   * Gets the progress of the request (0.0 to 1.0).
   * @returns {number} The progress value
   */
  getProgress(): number {
    return this.progress;
  }

  /**
   * Gets the response data if available.
   * @returns {any} The response or undefined if not ready
   */
  getResponse(): any {
    return this.status === RRStatus.READY ? this.response : undefined;
  }

  /**
   * Gets the total response time in seconds.
   * @returns {number|undefined} Response time or undefined if not complete
   */
  getResponseTime(): number | undefined {
    if (this.status === RRStatus.READY && this.startedAt) {
      return this.responseConcludedAt! - this.startedAt;
    }
    return undefined;
  }

  /**
   * Checks if the request has concluded (either succeeded or failed).
   * @returns {boolean} True if request is complete
   */
  concluded(): boolean {
    return (
      this.status === RRStatus.READY ||
      this.status === RRStatus.FAILED
    );
  }
}
