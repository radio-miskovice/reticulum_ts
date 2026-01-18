import * as fs from 'fs';
import * as RNS from './RNS';
import { LogLevel, rnsLog } from './RNS';
import { Token, fullHash as cryptoFullHash, truncatedHash as cryptoTruncatedHash, getRandomHash as cryptoGetRandomHash, NAME_HASH_LENGTH } from './Cryptography';
import { Identity } from './Identity';
import { Transport } from './Transport';
import { Packet, PacketType, ContextFlag } from './Packet';
import { Link } from './Link';
import * as msgpack from '@msgpack/msgpack';

import { TRUNCATED_HASH_BYTES } from './Constants';

// filepath: C:/Users/jvavruska/dev/@reticulum/Reticulum/docs/typescript/Destination.ts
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


interface Callbacks {
  linkEstablished?: (link: Link) => void;
  packet?: (data: Buffer, packet: Packet) => void;
  proofRequested?: (packet: Packet) => boolean;
}

type ResponseGenerator = (
  path: string,
  data: Buffer,
  requestId: Buffer,
  linkId: Buffer,
  remoteIdentity: Identity | undefined,
  requestedAt: number
) => Buffer | null;

type RequestHandler = [string, ResponseGenerator, number, Buffer[] | undefined, boolean | number];

export enum DestinationType {
  SINGLE = 0x00,
  GROUP = 0x01,
  PLAIN = 0x02,
  LINK = 0x03
}

export enum Prove {
  NONE = 0x21,
  APP = 0x22,
  ALL = 0x23
}

export enum RequestAllow {
  NONE = 0x00,
  ALL  = 0x01,
  LIST = 0x02
}

export enum Direction {
  IN = 0x11,
  OUT = 0x12
}

const DESTINATION_TYPES = [DestinationType.SINGLE, DestinationType.GROUP, DestinationType.PLAIN, DestinationType.LINK];
const PROOF_STRATEGIES = [Prove.NONE, Prove.APP, Prove.ALL];
const REQUEST_POLICIES = [RequestAllow.NONE, RequestAllow.ALL, RequestAllow.LIST];
const DIRECTIONS = [Direction.IN, Direction.OUT];

export class Destination {
  // Constants
  static readonly PR_TAG_WINDOW = 30;
  static readonly RATCHET_COUNT = 512;
  static readonly RATCHET_INTERVAL = 30 * 60;

  acceptLinkRequests: boolean = true;
  callbacks: Callbacks;
  requestHandlers: Map<string, RequestHandler> = new Map();
  type: DestinationType;
  direction: number;
  proofStrategy: number = Prove.NONE;
  ratchets?: any[];
  ratchetsPath?: string;
  ratchetInterval: number = Destination.RATCHET_INTERVAL;
  ratchetFileLock: boolean = false;
  retainedRatchets: number = Destination.RATCHET_COUNT;
  latestRatchetTime?: number;
  latestRatchetId?: Buffer;
  private __enforceRatchets: boolean = false;
  mtu: number = 0;

  pathResponses: Map<string, [number, Buffer]> = new Map();
  links: Link[] = [];
  
  identity?: Identity;
  name: string;
  hash: Buffer;
  nameHash: Buffer;
  hexhash: string;
  defaultAppData?: Buffer | (() => Buffer);
  callback?: Function;
  proofcallback?: Function;

  private prvBytes?: Buffer;
  private prv?: Token;

  /**
   * Expands a destination name to its full human-readable form.
   * @param identity - An Identity instance or null
   * @param appName - The application name
   * @param aspects - Any number of aspect strings
   * @returns A string containing the full human-readable name of the destination
   */
  static expandName(identity: Identity | undefined, appName: string, ...aspects: string[]): string {
    if (appName.includes('.')) {
      throw new Error("Dots can't be used in app names");
    }

    let name = appName;
    for (const aspect of aspects) {
      if (aspect.includes('.')) {
        throw new Error("Dots can't be used in aspects");
      }
      name += '.' + aspect;
    }

    if (identity !== undefined) {
      name += '.' + identity.hexhash;
    }

    return name;
  }

  /**
   * Generates a destination hash from identity, app name and aspects.
   * @param identity - An Identity instance, Buffer, or null
   * @param appName - The application name
   * @param aspects - Any number of aspect strings
   * @returns A destination name in addressable hash form
   */
  static hash(identity: Identity | Buffer | null | undefined, appName: string, ...aspects: string[]): Buffer {
    const nameHash = cryptoFullHash(
      Buffer.from(Destination.expandName(undefined, appName, ...aspects), 'utf-8')
    ).subarray(0, NAME_HASH_LENGTH / 8);

    let addrHashMaterial = nameHash;
    if ( identity != undefined) {
      if (identity instanceof Identity) {
        addrHashMaterial = Buffer.concat([addrHashMaterial, identity.hash!]);
      } else if (Buffer.isBuffer(identity) && identity.length === TRUNCATED_HASH_BYTES) {
        addrHashMaterial = Buffer.concat([addrHashMaterial, identity]);
      } else {
        throw new TypeError('Invalid material supplied for destination hash calculation');
      }
    }

    return cryptoFullHash(addrHashMaterial).subarray(0, TRUNCATED_HASH_BYTES);
  }

  /**
   * Extracts app name and aspects from a full destination name.
   * @param fullName - The full destination name string
   * @returns A tuple containing the app name and a list of aspects
   */
  static appAndAspectsFromName(fullName: string): [string, string[]] {
    const components = fullName.split('.');
    return [components[0], components.slice(1)];
  }

  /**
   * Generates a destination hash from a full name string and Identity instance.
   * @param fullName - The full destination name
   * @param identity - An Identity instance
   * @returns A destination name in addressable hash form
   */
  static hashFromNameAndIdentity(fullName: string, identity: Identity): Buffer {
    const [appName, aspects] = Destination.appAndAspectsFromName(fullName);
    return Destination.hash(identity, appName, ...aspects);
  }

  /**
   * Creates a new destination instance.
   * @param identity - An Identity instance or undefined for certain destination types
   * @param direction - Direction.IN or Direction.OUT
   * @param type - The destination type: SINGLE, GROUP, PLAIN, or LINK
   * @param appName - The application name for the destination
   * @param aspects - Any number of aspect strings for the destination
   */
  constructor(identity: Identity | undefined, direction: number, type: number, appName: string, ...aspects: string[]) {
    if (appName.includes('.')) {
      throw new Error("Dots can't be used in app names");
    }
    if (!DESTINATION_TYPES.includes(type)) {
      throw new Error('Unknown destination type');
    }
    if (!DIRECTIONS.includes(direction)) {
      throw new Error('Unknown destination direction');
    }

    this.callbacks = {};

    this.type = type;
    this.direction = direction;

    // For inbound non-PLAIN destinations without identity, create a new one
    // and append its hash as an aspect (makes the destination unique to this identity)
    if (identity === null && direction === Direction.IN && this.type !== DestinationType.PLAIN) {
      identity = new Identity();
      aspects = [...aspects, identity.hexhash!];
    }

    // Outbound SINGLE destinations require an identity to encrypt to
    if (identity === null && direction === Direction.OUT && this.type !== DestinationType.PLAIN) {
      throw new Error("Can't create outbound SINGLE destination without an identity");
    }

    // PLAIN destinations can't hold identities (they're unencrypted broadcasts)
    if (identity !== null && this.type === DestinationType.PLAIN) {
      throw new TypeError('Selected destination type PLAIN cannot hold an identity');
    }

    this.identity = identity ?? undefined;
    
    // Full name includes identity hash for SINGLE destinations
    this.name = Destination.expandName(identity, appName, ...aspects);
    
    // Hash is the addressable destination identifier
    this.hash = Destination.hash(this.identity, appName, ...aspects);
    
    // Name hash is just from app name + aspects (no identity)
    // Used for path lookup and announce validation
    this.nameHash = cryptoFullHash(
      Buffer.from(Destination.expandName(undefined, appName, ...aspects), 'utf-8')
    ).subarray(0, NAME_HASH_LENGTH / 8);
    this.hexhash = this.hash.toString('hex');

    Transport.registerDestination(this);
  }

  /**
   * Returns a string representation of the destination.
   * @returns A formatted string with the destination name and hex hash
   */
  toString(): string {
    return `<${this.name}:${this.hexhash}>`;
  }

  /**
   * Cleans up old ratchets, keeping only the most recent retained count.
   * @private
   */
  private _cleanRatchets(): void {
    if (this.ratchets && this.ratchets.length > this.retainedRatchets) {
      this.ratchets = this.ratchets.slice(0, Destination.RATCHET_COUNT);
    }
  }

  /**
   * Persists the current ratchet state to disk with signature verification.
   * @private
   * @returns Promise that resolves when ratchets are persisted
   */
  private async _persistRatchets(): Promise<void> {
    try {
      // Wait for any concurrent file operations to complete
      while (this.ratchetFileLock) {
        await new Promise(resolve => setTimeout(resolve, 10));
      }
      this.ratchetFileLock = true;

      // Write to temp file first, then rename (atomic operation)
      const tempWritePath = this.ratchetsPath + '.tmp';
      
      // Pack ratchets and sign them to ensure integrity
      const packedRatchets = Buffer.from(msgpack.encode(this.ratchets));
      const persistedData = {
        signature: this.sign(packedRatchets),
        ratchets: packedRatchets
      };

      fs.writeFileSync(tempWritePath, Buffer.from(msgpack.encode(persistedData)));
      
      // Replace old file atomically
      if (fs.existsSync(this.ratchetsPath!)) {
        fs.unlinkSync(this.ratchetsPath!);
      }
      fs.renameSync(tempWritePath, this.ratchetsPath!);

      this.ratchetFileLock = false;
    } catch (e) {
      this.ratchetFileLock = false;
      this.ratchets = undefined;
      this.ratchetsPath = undefined;
      throw new Error(`Could not write ratchet file contents for ${this}. The contained exception was: ${e}`);
    }
  }

  /**
   * Rotates ratchet keys if the interval has elapsed.
   * @returns True if ratchets were rotated, throws error if ratchets not enabled
   */
  rotateRatchets(): boolean {
    if (this.ratchets) {
      const now = Date.now() / 1000;
      
      // Only rotate if the configured interval has elapsed since last rotation
      if (now > this.latestRatchetTime! + this.ratchetInterval) {
        RNS.rnsLog(`Rotating ratchets for ${this}`, LogLevel.DEBUG);
        
        // Generate new ratchet and add to front of list (newest first)
        const newRatchet = Identity._generateRatchet();
        this.ratchets.unshift(newRatchet);
        this.latestRatchetTime = now;
        
        // Clean up old ratchets beyond retention limit
        this._cleanRatchets();
        
        // Persist updated ratchet list to disk
        this._persistRatchets();
      }
      return true;
    } else {
      throw new Error(`Cannot rotate ratchet on ${this}, ratchets are not enabled`);
    }
  }

  /**
   * Creates an announce packet for this destination and broadcasts it on all relevant interfaces.
   * Application specific data can be added to the announce.
   * @param appData - Bytes containing the app_data
   * @param pathResponse - Internal flag used by Transport. Ignore.
   * @param attachedInterface - Optional interface to send on
   * @param tag - Optional tag for path responses
   * @param send - Whether to send the packet immediately or return it
   * @returns The announce packet if send is false, otherwise void
   */
  announce(
    appData?: Buffer,
    pathResponse: boolean = false,
    attachedInterface: any = null,
    tag?: Buffer,
    send: boolean = true
  ): Packet | void {
    if (this.type !== DestinationType.SINGLE) {
      throw new TypeError('Only SINGLE destination types can be announced');
    }

    if (this.direction !== Direction.IN) {
      throw new TypeError('Only IN destination types can be announced');
    }

    let ratchet = Buffer.alloc(0);
    const now = Date.now() / 1000;
    const staleResponses: string[] = [];

    // Clean up old cached path responses that have expired
    // Path responses are cached to avoid recomputing signatures for repeated requests
    for (const [entryTag, entry] of this.pathResponses.entries()) {
      if (now > entry[0] + Destination.PR_TAG_WINDOW) {
        staleResponses.push(entryTag);
      }
    }

    for (const entryTag of staleResponses) {
      this.pathResponses.delete(entryTag);
    }

    let announceData: Buffer;
    const tagStr = tag?.toString('hex') || '';

    // Check if we have a cached announce for this path response tag
    if (pathResponse && tag !== undefined && this.pathResponses.has(tagStr)) {
      RNS.rnsLog(`Using cached announce data for answering path request with tag ${tag.toString('hex')}`, LogLevel.EXTREME);
      announceData = this.pathResponses.get(tagStr)![1];
    } else {
      // Create new announce data with timestamp and random hash
      // Format: [5 bytes random][5 bytes timestamp]
      const btime = Buffer.alloc(5)
      btime.writeUIntBE(Math.floor(Date.now() / 1000), 0, 5);
      const randomHash = Buffer.concat([
        cryptoGetRandomHash().subarray(0, 5),
        btime
      ]);

      // Include latest ratchet public key if ratchets are enabled
      // This allows receivers to decrypt with forward secrecy
      if (this.ratchets) {
        this.rotateRatchets(); // Rotate if interval elapsed
        ratchet = Buffer.from(Identity._ratchetPublicBytes(this.ratchets[0]));
        Identity._rememberRatchet(this.hash, ratchet); // Cache for encryption
      }

      // Use default app_data if none provided and default is set
      if (appData === null && this.defaultAppData) {
        if (Buffer.isBuffer(this.defaultAppData)) {
          appData = this.defaultAppData;
        } else if (typeof this.defaultAppData === 'function') {
          const returnedAppData = this.defaultAppData();
          if (Buffer.isBuffer(returnedAppData)) {
            appData = returnedAppData;
          }
        }
      }

      // Build data to be signed: hash + public_key + name_hash + random + ratchet [+ app_data]
      let signedData = Buffer.concat([
        this.hash,
        this.identity!.getPublicKey(),
        this.nameHash,
        randomHash,
        ratchet
      ]);

      if (appData !== undefined) {
        signedData = Buffer.concat([signedData, appData]);
      }

      // Sign the complete data to prove ownership of the identity
      const signature = this.identity!.sign(signedData);
      
      // Build announce packet: public_key + name_hash + random + ratchet + signature [+ app_data]
      announceData = Buffer.concat([
        this.identity!.getPublicKey(),
        this.nameHash,
        randomHash,
        ratchet,
        signature
      ]);

      if (appData !== undefined) {
        announceData = Buffer.concat([announceData, appData]);
      }

      // Cache announce data for potential path responses
      this.pathResponses.set(tagStr, [Date.now() / 1000, announceData]);
    }

    const contextFlag = ratchet.length > 0 ? ContextFlag.SET : ContextFlag.UNSET;
    const announcePacket = Packet.createAnnouncePacket(
      this, announceData, pathResponse, attachedInterface, contextFlag);

    if (send) {
      announcePacket.send().catch(e => {
        rnsLog(`Failed to send announce packet: ${e}`, LogLevel.ERROR);
      });
    } else {
      return announcePacket;
    }
  }

  /**
   * Set or query whether the destination accepts incoming link requests.
   * @param accepts - If true or false, sets whether the destination accepts incoming link requests.
   *                  If not provided, returns whether the destination currently accepts link requests.
   * @returns True or false depending on whether the destination accepts incoming link requests, if accepts parameter is not provided
   */
  accepts(accepts?: boolean): boolean | void {
    if (accepts === undefined) {
      return this.acceptLinkRequests;
    }
    this.acceptLinkRequests = accepts;
  }

  /**
   * Registers a function to be called when a link has been established to this destination.
   * @param callback - A function with signature callback(link) to be called
   */
  setLinkEstablishedCallback(callback: (link: Link) => void): void {
    this.callbacks.linkEstablished = callback;
  }

  /**
   * Registers a function to be called when a packet has been received by this destination.
   * @param callback - A function with signature callback(data, packet) to be called
   */
  setPacketCallback(callback: (data: Buffer, packet: Packet) => void): void {
    this.callbacks.packet = callback;
  }

  /**
   * Registers a function to be called when a proof has been requested for a packet sent to this destination.
   * Allows control over when and if proofs should be returned for received packets.
   * @param callback - A function with signature callback(packet) that returns true to send proof, false otherwise
   */
  setProofRequestedCallback(callback: (packet: Packet) => boolean): void {
    this.callbacks.proofRequested = callback;
  }

  /**
   * Sets the destination's proof strategy.
   * @param proofStrategy - One of Prove.NONE, Prove.ALL or Prove.APP.
   *                        If Prove.APP is set, the proof_requested_callback will be called
   *                        to determine whether a proof should be sent or not.
   */
  setProofStrategy(proofStrategy: number): void {
    if (!PROOF_STRATEGIES.includes(proofStrategy)) {
      throw new TypeError('Unsupported proof strategy');
    }
    this.proofStrategy = proofStrategy;
  }

  /**
   * Registers a request handler for a specific path on this destination.
   * @param path - The path to register the handler for
   * @param responseGenerator - A function that generates responses for requests on this path
   * @param allow - The request policy: RequestAllow.NONE, RequestAllow.ALL, or RequestAllow.LIST
   * @param allowedList - Optional list of allowed identity hashes if using RequestAllow.LIST
   * @param autoCompress - Whether to automatically compress responses (true/false or compression level)
   */
  registerRequestHandler(
    path: string,
    responseGenerator?: ResponseGenerator,
    allow: number = RequestAllow.NONE,
    allowedList?: Buffer[],
    autoCompress: boolean | number = true
  ): void {
    if (!path || path === '') {
      throw new Error('Invalid path specified');
    }
    if (!responseGenerator || typeof responseGenerator !== 'function') {
      throw new Error('Invalid response generator specified');
    }
    if (!REQUEST_POLICIES.includes(allow)) {
      throw new Error('Invalid request policy');
    }

    const pathHash = cryptoTruncatedHash(Buffer.from(path, 'utf-8')).toString('hex');
    const requestHandler: RequestHandler = [path, responseGenerator, allow, allowedList, autoCompress];
    this.requestHandlers.set(pathHash, requestHandler);
  }

  /**
   * Deregisters a request handler.
   * @param path - The path for the request handler to be deregistered
   * @returns True if the handler was deregistered, otherwise false
   */
  deregisterRequestHandler(path: string): boolean {
    const pathHash = cryptoTruncatedHash(Buffer.from(path, 'utf-8')).toString('hex');
    if (this.requestHandlers.has(pathHash)) {
      this.requestHandlers.delete(pathHash);
      return true;
    }
    return false;
  }

  /**
   * Handles incoming packets for this destination.
   * @param packet - The received packet
   * @returns True if the packet was processed successfully, false otherwise
   */
  receive(packet: Packet): boolean {
    if (packet.packetType === PacketType.LINKREQUEST) {
      const plaintext = packet.data;
      this.incomingLinkRequest(plaintext, packet);
      return true;
    } else {
      const plaintext = this.decrypt(packet.data);
      packet.ratchetId = this.latestRatchetId ?? undefined;
      if (plaintext === null) {
        return false;
      }

      if (packet.packetType === PacketType.DATA) {
        if (this.callbacks.packet) {
          try {
            this.callbacks.packet(plaintext, packet);
          } catch (e) {
            RNS.rnsLog(`Error while executing receive callback from ${this}. The contained exception was: ${e}`, LogLevel.ERROR);
          }
        }
      }

      return true;
    }
  }

  /**
   * Handles incoming link requests to this destination.
   * @param data - The link request data
   * @param packet - The packet containing the link request
   */
  incomingLinkRequest(data: Buffer, packet: Packet): void {
    if (this.acceptLinkRequests) {
      const link = Link.validateRequest(this, data, packet);
      if (link !== undefined) {
        this.links.push(link);
      }
    }
  }

  /**
   * Reloads ratchet data from the specified file path with signature verification.
   * @private
   * @param ratchetsPath - The path to the ratchet data file
   * @returns Promise that resolves when ratchets are reloaded
   */
  private async _reloadRatchets(ratchetsPath: string): Promise<void> {
    if (fs.existsSync(ratchetsPath)) {
      // Wait for any concurrent file operations to complete
      while (this.ratchetFileLock) {
        await new Promise(resolve => setTimeout(resolve, 10));
      }
      this.ratchetFileLock = true;

      const loadAttempt = () => {
        const fileData = fs.readFileSync(ratchetsPath);
        const persistedData = msgpack.decode(fileData) as any;

        // Verify signature to ensure ratchet data hasn't been tampered with
        if (persistedData.signature && persistedData.ratchets) {
          if (this.identity!.validate(persistedData.signature, persistedData.ratchets)) {
            // Signature valid - unpack ratchet list
            this.ratchets = msgpack.decode(persistedData.ratchets) as any[];
            this.ratchetsPath = ratchetsPath;
          } else {
            throw new Error('Invalid ratchet file signature');
          }
        }
      };

      try {
        try {
          loadAttempt();
        } catch (e) {
          // Retry once in case of I/O conflict (e.g., concurrent persist operation)
          RNS.rnsLog(`First ratchet reload attempt for ${this} failed. Possible I/O conflict. Retrying in 500ms.`, LogLevel.ERROR);
          await new Promise(resolve => setTimeout(resolve, 500));
          loadAttempt();
          RNS.rnsLog('Ratchet reload retry succeeded', LogLevel.DEBUG);
        }
      } catch (e) {
        this.ratchets = undefined;
        this.ratchetsPath = undefined;
        throw new Error(`Could not read ratchet file contents for ${this}. The contained exception was: ${e}`);
      } finally {
        this.ratchetFileLock = false;
      }
    } else {
      // No existing file - initialize empty ratchet list
      RNS.rnsLog(`No existing ratchet data found, initialising new ratchet file for ${this}`, LogLevel.DEBUG);
      this.ratchets = [];
      this.ratchetsPath = ratchetsPath;
      await this._persistRatchets();
    }
  }

  /**
   * Enables ratchets on the destination. When ratchets are enabled, Reticulum will automatically rotate
   * the keys used to encrypt packets to this destination, and include the latest ratchet key in announces.
   * 
   * Enabling ratchets on a destination will provide forward secrecy for packets sent to that destination,
   * even when sent outside a Link. The normal Reticulum Link establishment procedure already performs
   * its own ephemeral key exchange for each link establishment, which means that ratchets are not necessary
   * to provide forward secrecy for links.
   * 
   * Enabling ratchets will have a small impact on announce size, adding 32 bytes to every sent announce.
   * @param ratchetsPath - The path to a file to store ratchet data in
   * @returns True if the operation succeeded, otherwise false
   */
  async enableRatchets(ratchetsPath: string): Promise<boolean> {
    if (ratchetsPath !== null) {
      this.latestRatchetTime = 0;
      await this._reloadRatchets(ratchetsPath);
      RNS.rnsLog(`Ratchets enabled on ${this}`, LogLevel.DEBUG);
      return true;
    } else {
      throw new Error(`No ratchet file path specified for ${this}`);
    }
  }

  /**
   * When ratchet enforcement is enabled, this destination will never accept packets that use its
   * base Identity key for encryption, but only accept packets encrypted with one of the retained
   * ratchet keys.
   * @returns True if ratchets were enforced, false if ratchets are not enabled
   */
  enforceRatchets(): boolean {
    if (this.ratchets) {
      this.__enforceRatchets = true;
      RNS.rnsLog(`Ratchets enforced on ${this}`, LogLevel.DEBUG);
      return true;
    }
    return false;
  }

  /**
   * Sets the number of ratchets to retain in memory.
   * @param retainedRatchets - The number of ratchets to retain (must be a positive integer)
   * @returns True if successfully set, false otherwise
   */
  setRetainedRatchets(retainedRatchets: number): boolean {
    if (Number.isInteger(retainedRatchets) && retainedRatchets > 0) {
      this.retainedRatchets = retainedRatchets;
      this._cleanRatchets();
      return true;
    }
    return false;
  }

  /**
   * Sets the interval in seconds between ratchet rotations.
   * @param interval - The interval in seconds (must be a positive integer)
   * @returns True if successfully set, false otherwise
   */
  setRatchetInterval(interval: number): boolean {
    if (Number.isInteger(interval) && interval > 0) {
      this.ratchetInterval = interval;
      return true;
    }
    return false;
  }

  /**
   * Generates a new symmetric key for GROUP type destinations.
   * @throws TypeError if called on PLAIN or SINGLE type destinations
   */
  createKeys(): void {
    if (this.type === DestinationType.PLAIN) {
      throw new TypeError('A plain destination does not hold any keys');
    }

    if (this.type === DestinationType.SINGLE) {
      throw new TypeError('A single destination holds keys through an Identity instance');
    }

    if (this.type === DestinationType.GROUP) {
      this.prvBytes = Token.generateKey();
      this.prv = new Token(this.prvBytes);
    }
  }

  /**
   * For a GROUP type destination, returns the symmetric private key.
   * @returns The private key as a Buffer
   * @throws TypeError if called on an incompatible type of destination
   */
  getPrivateKey(): Buffer {
    if (this.type === DestinationType.PLAIN) {
      throw new TypeError('A plain destination does not hold any keys');
    }
    if (this.type === DestinationType.SINGLE) {
      throw new TypeError('A single destination holds keys through an Identity instance');
    }
    return this.prvBytes!;
  }

  /**
   * For a GROUP type destination, loads a symmetric private key.
   * @param key - A Buffer containing the symmetric key
   * @throws TypeError if called on an incompatible type of destination
   */
  loadPrivateKey(key: Buffer): void {
    if (this.type === DestinationType.PLAIN) {
      throw new TypeError('A plain destination does not hold any keys');
    }
    if (this.type === DestinationType.SINGLE) {
      throw new TypeError('A single destination holds keys through an Identity instance');
    }
    if (this.type === DestinationType.GROUP) {
      this.prvBytes = key;
      this.prv = new Token(this.prvBytes);
    }
  }

  /**
   * This method is not implemented as single destinations hold keys through an Identity instance.
   * @param key - A Buffer containing the public key
   * @throws TypeError always
   */
  loadPublicKey(key: Buffer): void {
    if (this.type !== DestinationType.SINGLE) {
      throw new TypeError('Only the "single" destination type can hold a public key');
    }
    throw new TypeError('A single destination holds keys through an Identity instance');
  }

  /**
   * Encrypts information for SINGLE or GROUP type destination.
   * @param plaintext - A Buffer containing the plaintext to be encrypted
   * @returns The encrypted ciphertext
   * @throws ValueError if destination does not hold a necessary key for encryption
   */
  encrypt(plaintext: Buffer): Buffer {
    if (this.type === DestinationType.PLAIN) {
      return plaintext; // PLAIN destinations don't encrypt
    }

    if (this.type === DestinationType.SINGLE && this.identity) {
      // Try to use the latest ratchet key for forward secrecy
      const selectedRatchet = Identity.getRatchet(this.hash);
      if (selectedRatchet) {
        // Track which ratchet was used (receiver needs this to decrypt)
        this.latestRatchetId = Identity._getRatchetId(selectedRatchet);
      }
      // Falls back to identity key if no ratchet available
      return this.identity.encrypt(plaintext, selectedRatchet ?? undefined);
    }

    if (this.type === DestinationType.GROUP) {
      // GROUP destinations use symmetric encryption
      if (this.prv) {
        try {
          return this.prv.encrypt(plaintext);
        } catch (e) {
          RNS.rnsLog('The GROUP destination could not encrypt data', LogLevel.ERROR);
          RNS.rnsLog(`The contained exception was: ${e}`, LogLevel.ERROR);
          throw e;
        }
      } else {
        throw new Error('No private key held by GROUP destination. Did you create or load one?');
      }
    }

    throw new Error('Unsupported destination type for encryption');
  }

  /**
   * Decrypts information for SINGLE or GROUP type destination.
   * @param ciphertext - Bytes containing the ciphertext to be decrypted
   * @returns The decrypted plaintext or null if decryption failed
   * @throws ValueError if destination does not hold a necessary key for decryption
   */
  decrypt(ciphertext: Buffer): Buffer | null {
    if (this.type === DestinationType.PLAIN) {
      return ciphertext; // PLAIN destinations don't decrypt
    }

    if (this.type === DestinationType.SINGLE && this.identity) {
      if (this.ratchets) {
        // Try to decrypt with ratchet keys (newest to oldest)
        let decrypted: Buffer | null = null;
        try {
          decrypted = this.identity.decrypt(ciphertext, this.ratchets, this.__enforceRatchets, this);
        } catch {
          decrypted = null;
        }

        // If decryption failed, ratchet list may be out of sync - reload from disk
        if (!decrypted) {
          try {
            RNS.rnsLog(`Decryption with ratchets failed on ${this}, reloading ratchets from storage and retrying`, LogLevel.ERROR);
            this._reloadRatchets(this.ratchetsPath!);
            decrypted = this.identity.decrypt(ciphertext, this.ratchets, this.__enforceRatchets, this);
          } catch (e) {
            RNS.rnsLog(`Decryption still failing after ratchet reload. The contained exception was: ${e}`, LogLevel.ERROR);
            throw e;
          }

          if (decrypted) {
            RNS.rnsLog('Decryption succeeded after ratchet reload', LogLevel.NOTICE);
          }
        }

        return decrypted;
      } else {
        // No ratchets - use identity key directly
        return this.identity.decrypt(ciphertext, undefined, this.__enforceRatchets, this);
      }
    }

    if (this.type === DestinationType.GROUP) {
      // GROUP destinations use symmetric decryption
      if (this.prv) {
        try {
          return this.prv.decrypt(ciphertext);
        } catch (e) {
          RNS.rnsLog('The GROUP destination could not decrypt data', LogLevel.ERROR);
          RNS.rnsLog(`The contained exception was: ${e}`, LogLevel.ERROR);
          throw e;
        }
      } else {
        throw new Error('No private key held by GROUP destination. Did you create or load one?');
      }
    }

    return null;
  }

  /**
   * Signs information for SINGLE type destination.
   * @param message - Bytes containing the message to be signed
   * @returns A Buffer containing the message signature, or null if the destination could not sign the message
   */
  sign(message: Buffer): Buffer | null {
    if (this.type === DestinationType.SINGLE && this.identity) {
      return this.identity.sign(message);
    }
    return null;
  }

  /**
   * Sets the default app_data for the destination. If set, the default
   * app_data will be included in every announce sent by the destination,
   * unless other app_data is specified in the announce method.
   * @param appData - A Buffer containing the default app_data, or a callable returning a Buffer containing the app_data
   */
  setDefaultAppData(appData?: Buffer | (() => Buffer)): void {
    this.defaultAppData = appData;
  }

  /**
   * Clears default app_data previously set for the destination.
   */
  clearDefaultAppData(): void {
    this.setDefaultAppData(undefined);
  }
}
