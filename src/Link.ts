import * as crypto from "crypto";
import { EventEmitter } from "events";
import { Identity } from "./Identity";
import {
  Destination,
  DestinationType,
  RequestAllow,
  Direction,
} from "./Destination";
import { Packet, PacketType, PacketContext, PacketReceipt, PacketReceiptStatus } from "./Packet";
import { Resource, ResourceAdvertisement, ResourceStatus } from "./Resource";
import { Transport } from "./Transport";
import { Reticulum } from "./Reticulum";
import { Channel, LinkChannelOutlet } from "./Channel";
import { Token, exportPublicBytes } from "./Cryptography";
import { rnsLog, LogLevel } from "./RNS";
import { MTU } from "./Constants";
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
enum Reason {
  TIMEOUT = 0x01,
  INITIATOR_CLOSED = 0x02,
  DESTINATION_CLOSED = 0x03,
}

/**
 * Resource acceptance strategy enumeration
 */
enum ResourceAccept {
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
  static readonly RESOURCE_STRATEGIES = [ResourceAccept.NONE, ResourceAccept.APP, ResourceAccept.ALL];
  static readonly CURVE = Identity.CURVE;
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
  static readonly ESTABLISHMENT_TIMEOUT_PER_HOP =
    Reticulum.DEFAULT_PER_HOP_TIMEOUT;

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
  mode: number;
  rtt?: number;
  mtu: number;
  mdu: number = 0;
  establishmentCost = 0;
  establishmentRate?: number;
  expectedRate?: number;
  callbacks: LinkCallbacks = {};
  resourceStrategy = ResourceAccept.NONE;
  lastResourceWindow?: number;
  lastResourceEifr?: number;
  outgoingResources: Resource[] = [];
  incomingResources: Resource[] = [];
  pendingRequests: RequestReceipt[] = [];
  lastInbound = 0;
  lastOutbound = 0;
  lastKeepalive = 0;
  lastProof = 0;
  lastData = 0;
  tx = 0;
  rx = 0;
  txbytes = 0;
  rxbytes = 0;
  rssi?: number;
  snr?: number;
  q?: number;
  trafficTimeoutFactor = Link.TRAFFIC_TIMEOUT_FACTOR;
  keepaliveTimeoutFactor = Link.KEEPALIVE_TIMEOUT_FACTOR;
  keepalive = Link.KEEPALIVE;
  staleTime = Link.STALE_TIME;
  watchdogLock = false;
  status: LinkState = LinkState.PENDING;
  activatedAt?: number;
  type: DestinationType = DestinationType.LINK;
  owner?: Destination;
  destination?: Destination;
  expectedHops?: number;
  attachedInterface?: Interface;
  linkId!: Buffer;
  hash!: Buffer;
  initiator: boolean;
  prv?: crypto.KeyObject;
  sigPrv?: crypto.KeyObject;
  pub?: crypto.KeyObject;
  pubBytes?: Buffer;
  sigPub?: crypto.KeyObject;
  sigPubBytes?: Buffer;
  peerPub?: crypto.KeyObject;
  peerPubBytes?: Buffer;
  peerSigPub?: crypto.KeyObject;
  peerSigPubBytes?: Buffer;
  token?: Token;
  sharedKey?: Buffer;
  derivedKey?: Buffer;
  establishmentTimeout!: number;
  requestTime!: number;
  packet?: Packet;
  requestData?: Buffer;
  teardownReason?: number;
  private __remoteIdentity?: Identity;
  private __trackPhyStats = false;
  private _channel?: Channel;
  private watchdogTimer?: NodeJS.Timeout;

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
    this.mtu = Reticulum.MTU;
    this.destination = destination ?? undefined;
    this.owner = owner;

    if (!destination) {
      this.initiator = false;
      this.prv = crypto.generateKeyPairSync("x25519").privateKey;
      this.sigPrv = this.owner?.identity?.sigPrv;
    } else {
      this.initiator = true;
      this.expectedHops = Transport.hopsTo(destination.hash);
      this.establishmentTimeout = Reticulum.getInstance()!.getFirstHopTimeout(
        destination.hash
      );
      this.establishmentTimeout +=
        Link.ESTABLISHMENT_TIMEOUT_PER_HOP *
        Math.max(1, Transport.hopsTo(destination.hash));
      this.prv = crypto.generateKeyPairSync("x25519").privateKey;
      this.sigPrv = crypto.generateKeyPairSync("ed25519").privateKey;
    }

    this.pub = crypto.createPublicKey(this.prv);
    this.pubBytes = exportPublicBytes(this.pub);

    if (this.sigPrv) {
      this.sigPub = crypto.createPublicKey(this.sigPrv);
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
      const nhHwMtu = Transport.nextHopInterfaceHwMtu(destination!.hash);

      if (Reticulum.linkMtuDiscovery() && nhHwMtu) {
        signallingBytes = Link.signallingBytes(nhHwMtu, this.mode);
      } else {
        signallingBytes = Link.signallingBytes(Reticulum.MTU, this.mode);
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
      Transport.registerLink(this);
      this.requestTime = Date.now() / 1000;
      this.startWatchdog();
      this.packet.send().catch(e => {
        rnsLog(`Error while sending link request packet: ${e}`, LogLevel.ERROR);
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
      Math.floor(Identity.SIGLENGTH / 8) +
      Math.floor(Link.ECPUBSIZE / 2) +
      Link.LINK_MTU_SIZE;
    if (packet.data.length === expectedLen) {
      const offset =
        Math.floor(Identity.SIGLENGTH / 8) + Math.floor(Link.ECPUBSIZE / 2);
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
      Math.floor(Identity.SIGLENGTH / 8) + Math.floor(Link.ECPUBSIZE / 2);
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
          link.mtu = Link.mtuFromLrPacket(packet) || Reticulum.MTU;
        }

        link.mode = Link.modeFromLrPacket(packet);
        link.updateMdu();
        link.destination = packet.destination;
        link.establishmentTimeout =
          Link.ESTABLISHMENT_TIMEOUT_PER_HOP * Math.max(1, packet.hops) +
          Link.KEEPALIVE;
        link.establishmentCost += packet.raw?.length ?? 0;
        link.handshake();
        link.attachedInterface = packet.receivingInterface;
        link.prove();
        link.requestTime = Date.now() / 1000;
        Transport.registerLink(link);
        link.lastInbound = Date.now() / 1000;
        link.__updatePhyStats(packet, true);
        link.startWatchdog();

        return link;
      } catch (e) {
        return undefined;
      }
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
    return Identity.truncatedHash(hashablePart);
  }

  // Instance methods
  /**
   * Loads peer's public keys for the link.
   * @param {Buffer} peerPubBytes - Peer's public encryption key bytes
   * @param {Buffer} peerSigPubBytes - Peer's public signature key bytes
   * @returns {void}
   */
  loadPeer(peerPubBytes: Buffer, peerSigPubBytes: Buffer): void {
    this.peerPubBytes = peerPubBytes;
    this.peerPub = crypto.createPublicKey({
      key: peerPubBytes,
      format: "der",
      type: "spki",
    });

    this.peerSigPubBytes = peerSigPubBytes;
    this.peerSigPub = crypto.createPublicKey({
      key: peerSigPubBytes,
      format: "der",
      type: "spki",
    });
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
      this.sharedKey = crypto.diffieHellman({
        privateKey: this.prv,
        publicKey: this.peerPub!,
      });

      let derivedKeyLength: number;
      if (this.mode === Mode.AES128_CBC) {
        derivedKeyLength = 32;
      } else if (this.mode === Mode.AES256_CBC) {
        derivedKeyLength = 64;
      } else {
        throw new TypeError(`Invalid link mode ${this.mode}`);
      }

      this.derivedKey = Buffer.from(
        crypto.hkdfSync(
          "sha256",
          this.sharedKey,
          this.getSalt(),
          this.getContext() || Buffer.alloc(0),
          derivedKeyLength
        )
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
        throw new Error("Failed to sign proof data: owner or identity not available");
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
      await proof.send();
      this.establishmentCost += proof.raw?.length ?? 0;
      this.hadOutbound();
    } catch (e) {
      rnsLog(`Error while sending link proof: ${e}`, LogLevel.ERROR);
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
    proof.send().catch(e => {
      rnsLog(`Error while sending packet proof: ${e}`, LogLevel.ERROR);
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

        if (mode !== this.mode) {
          throw new TypeError(
            `Invalid link mode ${mode} in link request proof`
          );
        }

        const sigLen = Math.floor(Identity.SIGLENGTH / 8);
        const ecHalf = Math.floor(Link.ECPUBSIZE / 2);

        if (packet.data.length === sigLen + ecHalf + Link.LINK_MTU_SIZE) {
          confirmedMtu = Link.mtuFromLpPacket(packet) ?? MTU;
          signallingBytes = Link.signallingBytes(confirmedMtu!, mode);
          packet.data = packet.data.subarray(0, sigLen + ecHalf);
        }

        if (this.initiator && packet.data.length === sigLen + ecHalf) {
          const peerPubBytes = packet.data.subarray(sigLen, sigLen + ecHalf);
          const peerSigPubBytes =
            this.destination!.identity!.getPublicKey().subarray(
              ecHalf,
              Link.ECPUBSIZE
            );
          this.loadPeer(peerPubBytes, peerSigPubBytes!);
          this.handshake();

          this.establishmentCost += packet.raw?.length ?? 0;
          const signedData = Buffer.concat([
            this.linkId,
            this.peerPubBytes!,
            this.peerSigPubBytes!,
            signallingBytes,
          ]);
          const signature = packet.data.subarray(0, sigLen);

          if (this.destination!.identity!.validate(signature, signedData)) {
            // after previous invocation of this.handshake() the status is now
            // guaranteed to be LinkState.HANDSHAKE
            // -- the following code is commented out to avoid TypeScript error --
            // -- although it is part of the original python implementation --
            // if (this.status !== LinkState.HANDSHAKE) {
            //   throw new Error('Invalid link state for proof validation');
            // }

            this.rtt = Date.now() / 1000 - this.requestTime;
            this.attachedInterface = packet.receivingInterface;
            this.__remoteIdentity = this.destination!.identity;
            this.mtu = confirmedMtu ?? MTU;
            this.updateMdu();
            this.status = LinkState.ACTIVE;
            this.activatedAt = Date.now() / 1000;
            this.lastProof = this.activatedAt;
            Transport.activateLink(this);

            if (
              this.rtt &&
              this.establishmentCost &&
              this.rtt > 0 &&
              this.establishmentCost > 0
            ) {
              this.establishmentRate = this.establishmentCost / this.rtt;
            }

            this.__updateKeepalive();

            // Send RTT packet
            const rttData = Buffer.from(JSON.stringify(this.rtt));
            const rttPacket = new Packet(this, rttData, PacketContext.LRRTT);
            rttPacket.send().catch(e => {
              rnsLog(`Error while sending RTT packet: ${e}`, LogLevel.ERROR);
            });
            this.hadOutbound();
            this.__updatePhyStats(packet);

            if (this.callbacks.linkEstablished) {
              setImmediate(() => this.callbacks.linkEstablished!(this));
            }
          }
        }
      }
    } catch (e) {
      this.status = LinkState.CLOSED;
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
      proof.send().catch(e => {
        rnsLog(`Error while sending proof packet: ${e}`, LogLevel.ERROR);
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
    data: any = null,
    responseCallback?: (receipt: RequestReceipt) => void,
    failedCallback?: (receipt: RequestReceipt) => void,
    progressCallback?: (receipt: RequestReceipt) => void,
    timeout?: number
  ): Promise<RequestReceipt | false> {
    try {
      const requestPathHash = Identity.truncatedHash(Buffer.from(path, "utf-8"));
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
        const requestId = Identity.truncatedHash(packedRequest);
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
      rnsLog(`Error while sending request: ${e}`, LogLevel.ERROR);
      return false;
    }
  }

  /**
   * Updates the Maximum Data Unit size based on current MTU.
   * @returns {void}
   */
  updateMdu(): void {
    this.mdu = this.mtu - Reticulum.HEADER_MAXSIZE - Reticulum.IFAC_MIN_SIZE;
    this.mdu =
      Math.floor(
        (this.mtu -
          Reticulum.IFAC_MIN_SIZE -
          Reticulum.HEADER_MINSIZE -
          Identity.TOKEN_OVERHEAD) /
          Identity.AES128_BLOCKSIZE
      ) *
        Identity.AES128_BLOCKSIZE -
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
        const rtt = JSON.parse(plaintext.toString());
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

        this.__updateKeepalive();

        if (this.owner?.callbacks.linkEstablished) {
          this.owner.callbacks.linkEstablished(this);
        }
      }
    } catch (e) {
      this.teardown();
    }
  }

  /**
   * Enables or disables tracking of physical layer statistics.
   * @param {boolean} track - Whether to track physical stats
   * @returns {void}
   */
  trackPhyStats(track: boolean): void {
    this.__trackPhyStats = track;
  }

  /**
   * Gets the received signal strength indicator if tracking is enabled.
   * @returns {number|undefined} RSSI value or undefined if not tracked
   */
  getRssi(): number | undefined {
    return this.__trackPhyStats ? this.rssi : undefined;
  }

  /**
   * Gets the signal-to-noise ratio if tracking is enabled.
   * @returns {number|undefined} SNR value or undefined if not tracked
   */
  getSnr(): number | undefined {
    return this.__trackPhyStats ? this.snr : undefined;
  }

  /**
   * Gets the link quality metric if tracking is enabled.
   * @returns {number|undefined} Quality metric or undefined if not tracked
   */
  getQ(): number | undefined {
    return this.__trackPhyStats ? this.q : undefined;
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
    return this.__remoteIdentity;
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
   * @private
   * @returns {void}
   */
  private __teardownPacket(): void {
    const teardownPacket = new Packet(
      this,
      this.linkId,
      PacketContext.LINKCLOSE
    );
    teardownPacket.send().catch(e => {
      rnsLog(`Error while sending link teardown packet: ${e}`, LogLevel.ERROR);
    });
    this.hadOutbound();
  }

  /**
   * Tears down the link and closes the connection.
   * @returns {void}
   */
  teardown(): void {
    if (this.status !== LinkState.PENDING && this.status !== LinkState.CLOSED) {
      this.__teardownPacket();
    }
    this.status = LinkState.CLOSED;
    this.teardownReason = this.initiator
      ? Reason.INITIATOR_CLOSED
      : Reason.DESTINATION_CLOSED;
    this.linkClosed();
  }

  /**
   * Processes a received teardown packet from the remote peer.
   * @param {Packet} packet - The teardown packet
   * @returns {void}
   */
  teardownPacket(packet: Packet): void {
    try {
      const plaintext = this.decrypt(packet.data);
      if (plaintext && plaintext.equals(this.linkId)) {
        this.status = LinkState.CLOSED;
        this.teardownReason = this.initiator
          ? Reason.DESTINATION_CLOSED
          : Reason.INITIATOR_CLOSED;
        this.__updatePhyStats(packet);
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
      this._channel._shutdown();
    }

    this.prv = undefined;
    this.pub = undefined;
    this.pubBytes = undefined;
    this.sharedKey = undefined;
    this.derivedKey = undefined;

    if (this.destination?.direction === Direction.IN) {
      const index = this.destination.links.indexOf(this);
      if (index > -1) {
        this.destination.links.splice(index, 1);
      }
    }

    if (this.callbacks.linkClosed) {
      try {
        this.callbacks.linkClosed(this);
      } catch (e) {
        // Log error
      }
    }
  }

  /**
   * Starts the watchdog timer to monitor link health.
   * @returns {void}
   */
  startWatchdog(): void {
    this.watchdogTimer = setInterval(() => this.__watchdogJob(), 100);
  }

  /**
   * Periodic job to monitor link state and handle timeouts.
   * @private
   * @returns {void}
   */
  private __watchdogJob(): void {
    if (this.status === LinkState.CLOSED) {
      if (this.watchdogTimer) {
        clearInterval(this.watchdogTimer);
      }
      return;
    }

    if (this.watchdogLock) {
      return;
    }

    if (
      this.status === LinkState.PENDING ||
      this.status === LinkState.HANDSHAKE
    ) {
      if (Date.now() / 1000 >= this.requestTime + this.establishmentTimeout) {
        this.status = LinkState.CLOSED;
        this.teardownReason = Reason.TIMEOUT;
        this.linkClosed();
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
          this.status = LinkState.STALE;
        }
      }
    } else if (this.status === LinkState.STALE) {
      this.__teardownPacket();
      this.status = LinkState.CLOSED;
      this.teardownReason = Reason.TIMEOUT;
      this.linkClosed();
    }

    if (!this.__trackPhyStats) {
      this.rssi = undefined;
      this.snr = undefined;
      this.q = undefined;
    }
  }

  /**
   * Updates physical layer statistics from a received packet.
   * @private
   * @param {Packet} packet - The received packet
   * @param {boolean} [forceUpdate=false] - Whether to force update even if not tracking
   * @returns {void}
   */
  private __updatePhyStats(packet: Packet, forceUpdate = false): void {
    if (this.__trackPhyStats || forceUpdate) {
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
  private __updateKeepalive(): void {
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
      Buffer.from([0xff]),
      PacketContext.KEEPALIVE
    );
    keepalivePacket.send().catch(e => {
      rnsLog(`Error while sending keepalive packet: ${e}`, LogLevel.ERROR);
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
            this.__remoteIdentity &&
            this.__remoteIdentity.hash &&
            allowedList &&
            allowedList.includes(this.__remoteIdentity.hash)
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
            this.__remoteIdentity,
            requestedAt
          );

          if (response !== null) {
            const packedResponse = Buffer.from(
              JSON.stringify([requestId, response])
            );
            if (packedResponse.length <= this.mdu) {
              new Packet(
                this,
                packedResponse,
                PacketType.DATA,
                PacketContext.RESPONSE
              ).send().catch(e => {
                rnsLog(`Error while sending packet: ${e}`, LogLevel.ERROR);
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
    metadata: any = null
  ): void {
    if (this.status === LinkState.ACTIVE) {
      const pending = this.pendingRequests.find((pr) =>
        pr.requestId?.equals(requestId)
      );
      if (pending) {
        try {
          pending.responseSize = responseSize;
          if (pending.responseTransferSize === null) {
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
    this.watchdogLock = true;

    if (
      this.status !== LinkState.CLOSED &&
      !(
        this.initiator &&
        packet.context === PacketContext.KEEPALIVE &&
        packet.data.equals(Buffer.from([0xff]))
      )
    ) {
      if (packet.receivingInterface !== this.attachedInterface) {
        // Log warning
      } else {
        this.lastInbound = Date.now() / 1000;
        if (packet.context !== PacketContext.KEEPALIVE) {
          this.lastData = this.lastInbound;
        }
        this.rx++;
        this.rxbytes += packet.data.length;

        if (this.status === LinkState.STALE) {
          this.status = LinkState.ACTIVE;
        }

        // Handle different packet types and contexts
        if (packet.context === PacketContext.RESOURCE) {
          for (const resource of this.incomingResources) {
            resource.receivePart(packet).catch((e: Error) => {
              rnsLog(`Error processing resource part: ${e.message}`, LogLevel.ERROR);
            });
          }
        }
        // TODO: Add handling for other packet contexts (RESOURCE_ADV, RESOURCE_REQ, etc.)
      }
    }

    this.watchdogLock = false;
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

  /************* FIX crypto stuff below *****************/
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
      if (resource.size && resource.startedTransferring) {
        this.expectedRate =
          (resource.size * 8) /
          Math.max(concludedAt - resource.startedTransferring, 0.0001);
      }
    }

    if (this.outgoingResources.includes(resource)) {
      const index = this.outgoingResources.indexOf(resource);
      if (index > -1) this.outgoingResources.splice(index, 1);
      if (resource.size && resource.startedTransferring) {
        this.expectedRate =
          (resource.size * 8) /
          Math.max(concludedAt - resource.startedTransferring, 0.0001);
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
    // if resource has no hash, return false
    // oherwise check if any incoming resource has the same hash
    return (resource.hash != undefined) && 
      this.incomingResources.some((r) => r.hash && r.hash.equals(resource.hash!));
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
    return this.linkId.toString("hex");
  }
}

/**
 * RequestReceipt tracks the status of a request sent over a link.
 */
export class RequestReceipt {
  callbacks: RequestReceiptCallbacks = {};
  concludedAt?: number;
  hash?: Buffer;
  link: Link;
  metadata?: any ;
  packetReceipt?: PacketReceipt;
  progress = 0;
  requestId?: Buffer;
  requestSize: number;
  resource?: Resource;
  response: any = null;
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
      if (this.startedAt === null) {
        this.startedAt = Date.now() / 1000;
      }
      this.status = RRStatus.DELIVERED;
      this.__resourceResponseTimeout = Date.now() / 1000 + this.timeout;
      setInterval(() => this.__responseTimeoutJob(), 100);
    } else {
      this.status = RRStatus.FAILED;
      this.concludedAt = Date.now() / 1000;
      const index = this.link.pendingRequests.indexOf(this);
      if (index > -1) this.link.pendingRequests.splice(index, 1);

      if (this.callbacks.failed) {
        try {
          this.callbacks.failed(this);
        } catch (e) {
          // Log error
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
        rnsLog("Error in requestTimedOut failed callback: " + e);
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
          // Log error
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
  responseReceived(response: any, metadata: any = null): void {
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
          // Log error
        }
      }

      if (this.callbacks.response) {
        try {
          this.callbacks.response(this);
        } catch (e) {
          // Log error
        }
      }
    }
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
