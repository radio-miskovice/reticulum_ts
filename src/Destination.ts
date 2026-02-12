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

// TypeScript implementation of the original Destination.py from Reticulum

import * as fs from 'fs';
import { LogLevel, rnsLog } from './RNS';
import { Token, 
  fullHash as cryptoFullHash, 
  truncatedHash as cryptoTruncatedHash, 
  getRandomHash as cryptoGetRandomHash, 
  NAME_HASH_BYTES, TRUNCATED_HASH_BYTES} from './Cryptography';
import { Identity } from './Identity';
import { Transport } from './Transport';
import { Packet, PacketType, ContextFlag } from './Packet';
import { Link } from './Link';
import { encode, decode } from 'msgpack-buffer';
import { BufferMap } from 'buffer-collections';

interface Callbacks {
  linkEstablished?: (link: Link) => void;
  packet?: (data: Buffer, packet: Packet) => void;
  proofRequested?: (packet: Packet) => boolean;
}

type ResponseGenerator = (
  path: string,
  data: Buffer | string | undefined,
  requestId: Buffer,
  linkId: Buffer,
  remoteIdentity: Identity | undefined,
  requestedAt: number
) => unknown;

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
  static readonly PR_TAG_WINDOW = 30; // Time window in seconds for caching path responses
  static readonly RATCHET_COUNT = 512; // Default number of ratchet keys to retain
  static readonly RATCHET_INTERVAL = 30 * 60; // Default ratchet rotation interval in seconds (30 minutes)

  acceptLinkRequests: boolean = true; // Whether this destination accepts incoming link establishment requests
  callbacks: Callbacks; // User-defined callbacks for link establishment, packet receipt, and proof requests
  requestHandlers: Map<string, RequestHandler> = new Map(); // Registered request/response handlers (path -> handler)
  type: DestinationType; // SINGLE, GROUP, PLAIN, or LINK - determines encryption and addressing behavior
  direction: number; // IN or OUT - whether this destination receives or sends
  proofStrategy: number = Prove.NONE; // Controls automatic proof generation: NONE, APP, or ALL
  ratchets?: Buffer[]; // List of ratchet keys for forward secrecy (newest first)
  ratchetsPath?: string; // File path where ratchet state is persisted
  ratchetInterval: number = Destination.RATCHET_INTERVAL; // Minimum seconds between ratchet rotations
  retainedRatchets: number = Destination.RATCHET_COUNT; // Maximum number of ratchets to keep in memory/disk
  latestRatchetTime?: number; // Unix timestamp of last ratchet rotation
  latestRatchetId?: Buffer; // ID of the most recently used ratchet for decryption tracking
  private __enforceRatchets: boolean = false; // If true, reject packets encrypted with base identity key
  mtu: number = 0; // Maximum transmission unit for this destination

  pathResponses: BufferMap<[number, Buffer]> = new BufferMap(); // Cache of announce data by tag: tag -> [timestamp, data]
  links: Link[] = []; // Active Link instances connected to this destination
  
  identity?: Identity; // Cryptographic identity (required for SINGLE destinations)
  name: string; // Full human-readable name (app.aspect1.aspect2[.identityHash])
  hash: Buffer; // 16-byte truncated hash - the network address of this destination
  nameHash: Buffer; // Hash of name without identity - used for path lookups
  hexhash: string; // Hexadecimal string representation of hash
  defaultAppData?: Buffer | (() => Buffer); // Default application data to include in announces
  callback?: Function; // Legacy callback (deprecated - use callbacks object)
  proofcallback?: Function; // Legacy proof callback (deprecated - use callbacks object)

  private prvBytes?: Buffer; // Symmetric private key bytes (GROUP destinations only)
  private prv?: Token; // Symmetric encryption token (GROUP destinations only)

  /**
   * Expands a destination name to its full human-readable form.
   * @param identity - An Identity instance or undefined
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
   * @param identity - An Identity instance, Buffer, or undefined
   * @param appName - The application name
   * @param aspects - Any number of aspect strings
   * @returns A destination name in addressable hash form
   */
  static hash(identity: Identity | Buffer | undefined, appName: string, ...aspects: string[]): Buffer {
    const nameHash = cryptoFullHash(
      Buffer.from(Destination.expandName(undefined, appName, ...aspects), 'utf-8')
    ).subarray(0, NAME_HASH_BYTES);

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
    // This allows creating server-side destinations without pre-generating identities
    if (identity === undefined && direction === Direction.IN && this.type !== DestinationType.PLAIN) {
      identity = new Identity();
      aspects = [...aspects, identity.hexhash!]; // Append identity hash to make destination unique
    }

    // Outbound SINGLE destinations require an identity to encrypt to
    // (You must know the recipient's identity to send encrypted data)
    if (identity === undefined && direction === Direction.OUT && this.type !== DestinationType.PLAIN) {
      throw new Error("Can't create outbound SINGLE destination without an identity");
    }

    // PLAIN destinations can't hold identities (they're unencrypted broadcasts)
    // PLAIN is for public announcements visible to everyone on the network
    if (identity !== undefined && this.type === DestinationType.PLAIN) {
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
    ).subarray(0, NAME_HASH_BYTES);
    this.hexhash = this.hash.toString('hex');

    Transport.getInstance().registerDestination(this);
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
    if (this.ratchets) {
      this.ratchets = this.ratchets.slice(0, this.retainedRatchets);
    }
  }

  /**
   * Persists the current ratchet state to disk with signature verification.
   * 
   * Writes ratchets to a temporary file first, then atomically renames it to the
   * target path. This ensures data integrity in case of process interruption.
   * 
   * The data is also signed using the destination's identity to verify integrity
   * on subsequent loads, protecting against file tampering.
   * 
   * Note: Unlike Python's implementation, no file locking is needed because:
   * 1. Node.js is single-threaded - no concurrent execution within the process
   * 2. Transport queues packets sequentially, providing serialization
   * 3. File operations are async but executed serially by the event loop
   * 
   * @private
   */
  private _persistRatchets(): void {
    try {
      // Write to temp file first, then rename (atomic operation)
      const tempWritePath = this.ratchetsPath + '.tmp';
      
      // Pack ratchets and sign them to ensure integrity
      const packedRatchets = encode(this.ratchets);
      const persistedData = {
        signature: this.sign(packedRatchets),
        ratchets: packedRatchets
      };

      fs.writeFileSync(tempWritePath, encode(persistedData));
      
      // Replace old file atomically
      if (fs.statSync(this.ratchetsPath!, { throwIfNoEntry: false })?.isFile()) {
        fs.unlinkSync(this.ratchetsPath!);
      }
      fs.renameSync(tempWritePath, this.ratchetsPath!);

    } catch (e) {
      this.ratchets = undefined;
      this.ratchetsPath = undefined;
      throw new Error(`Could not write ratchet file contents for ${this}. The contained exception was: ${(e as Error).message}`);
    }
  }

  /**
   * Rotates ratchet keys if the configured interval has elapsed since the last rotation.
   * 
   * When called, this method checks if enough time has passed since the last ratchet rotation
   * (see setRatchetInterval). If so, a new ratchet key is generated and added to the front
   * of the ratchet list (newest first), old ratchets beyond the retention limit are cleaned up,
   * and the updated ratchet list is persisted to disk.
   * 
   * The new ratchet will be included in the next announce packet, providing forward secrecy
   * to future communications.
   * 
   * This method is automatically called by the announce() method, so manual calls are
   * typically not necessary.
   * 
   * @returns True if ratchets are enabled (regardless of whether rotation occurred)
   * @throws Error if ratchets are not enabled on this destination
   */
  rotateRatchets(): boolean {
    if (this.ratchets) {
      const now = Date.now() / 1000;
      
      // Only rotate if the configured interval has elapsed since last rotation
      if (now > this.latestRatchetTime! + this.ratchetInterval) {
        rnsLog(`Rotating ratchets for ${this}`, LogLevel.DEBUG);
        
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
   * Creates and broadcasts an announce packet for this SINGLE destination.
   * 
   * An announce broadcasts this destination's public key and identity information across
   * the Reticulum network, allowing remote peers to establish encrypted communication with it.
   * Announces are cryptographically signed to prove ownership of the identity.
   * 
   * The announce packet structure includes:
   * - The destination's public key (for encryption)
   * - The destination's name hash (for routing)
   * - A random hash with timestamp (for uniqueness and freshness validation)
   * - The latest ratchet key if ratchets are enabled (for forward secrecy)
   * - A cryptographic signature proving identity ownership
   * - Optional application-specific data
   * 
   * Path responses: If this is responding to a path request (pathResponse=true), the
   * announce data is cached for the PR_TAG_WINDOW period to avoid recomputing signatures
   * for repeated path requests with the same tag.
   * 
   * Ratchet rotation: If ratchets are enabled, rotateRatchets() is called before building
   * the announce to ensure the latest ratchet is included if the rotation interval has elapsed.
   * 
   * @param appData - Optional bytes containing application-specific data to include in the announce
   * @param pathResponse - Internal flag used by Transport. Set to true if this is responding to a path request.
   * @param attachedInterface - Optional interface to send the announce on (if undefined, broadcasts on all interfaces)
   * @param tag - Optional tag used to cache announce responses for path requests
   * @param send - If true (default), sends the packet immediately. If false, returns the packet without sending.
   * @returns The announce packet if send is false, otherwise void
   * @throws TypeError if called on non-SINGLE destinations or OUT direction destinations
   */
  announce(
    appData?: Buffer,
    pathResponse: boolean = false,
    attachedInterface: any = undefined,
    tag?: Buffer,
    send: boolean = true
  ): Packet | void {
    if (this.type !== DestinationType.SINGLE) {
      throw new TypeError('Only SINGLE destination types can be announced');
    }

    if (this.direction !== Direction.IN) {
      throw new TypeError('Only IN destination types can be announced');
    }

    let ratchet = Buffer.alloc(0); // Will hold latest ratchet public key if ratchets enabled
    const now = Date.now() / 1000; // Current time in seconds
    const staleResponses: Buffer[] = []; // Tags of expired cached responses

    // Clean up old cached path responses that have expired
    // Path responses are cached to avoid recomputing signatures for repeated requests
    // Each entry: tag -> [timestamp, announceData]
    for (const [entryTag, entry] of this.pathResponses.entries()) {
      if (now > entry[0] + Destination.PR_TAG_WINDOW) { // Older than 30 seconds
        staleResponses.push(entryTag);
      }
    }

    // Remove stale entries (done in separate loop to avoid modifying map during iteration)
    for (const entryTag of staleResponses) {
      this.pathResponses.delete(entryTag);
    }

    let announceData: Buffer;

    // Check if we have a cached announce for this path response tag
    if (pathResponse && tag !== undefined && this.pathResponses.has(tag)) {
      rnsLog(`Using cached announce data for answering path request with tag ${tag.toString('hex')}`, LogLevel.EXTREME);
      announceData = this.pathResponses.get(tag)![1];
    } else {
      // Create new announce data with timestamp and random hash
      // Random hash prevents replay attacks; timestamp proves freshness
      // Format: [5 bytes random][5 bytes timestamp]
      const btime = Buffer.alloc(5); // 5 bytes = 40 bits for Unix timestamp (good until year 36812)
      btime.writeUIntBE(Math.floor(Date.now() / 1000), 0, 5); // Write timestamp as big-endian unsigned int
      const randomHash = Buffer.concat([
        cryptoGetRandomHash().subarray(0, 5), // 5 random bytes for uniqueness
        btime // 5 timestamp bytes for freshness validation
      ]); // Total: 10 bytes

      // Include latest ratchet public key if ratchets are enabled
      // This allows receivers to decrypt with forward secrecy
      if (this.ratchets) {
        this.rotateRatchets(); // Rotate if interval elapsed (checks internally)
        ratchet = Buffer.from(Identity._ratchetPublicBytes(this.ratchets[0])); // Get public key from newest ratchet
        Identity._rememberRatchet(this.hash, ratchet); // Cache for encryption (identity lookup)
      }

      // Use default app_data if none provided and default is set
      if (appData === undefined && this.defaultAppData) {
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
      // Signature covers the destination hash to bind it to this specific destination
      let signedData = Buffer.concat([
        this.hash,           // 16 bytes - destination address
        this.identity!.getPublicKey(), // 64 bytes - X25519 (32) + Ed25519 (32) public keys
        this.nameHash,       // 10 bytes - hash of app name + aspects
        randomHash,          // 10 bytes - random (5) + timestamp (5)
        ratchet              // 0 or 32 bytes - latest ratchet public key if enabled
      ]);

      if (appData !== undefined) {
        signedData = Buffer.concat([signedData, appData]); // Include app data in signature
      }

      // Sign the complete data to prove ownership of the identity
      // Signature uses Ed25519 (64 bytes)
      const signature = this.identity!.sign(signedData);
      
      // Build announce packet: public_key + name_hash + random + ratchet + signature [+ app_data]
      // Note: hash is NOT included (receiver computes it from public_key + name_hash)
      announceData = Buffer.concat([
        this.identity!.getPublicKey(), // 64 bytes - public keys for encryption/verification
        this.nameHash,       // 10 bytes - for path-based lookups
        randomHash,          // 10 bytes - freshness proof
        ratchet,             // 0 or 32 bytes - forward secrecy key
        signature            // 64 bytes - proves identity ownership
      ]); // Total: 148 bytes (180 with ratchet) + optional app data

      if (appData !== undefined) {
        announceData = Buffer.concat([announceData, appData]);
      }

      // Cache announce data for potential path responses (saves CPU on repeated requests)
      // Use tag as Buffer key for Python compatibility (Python uses bytes as dict keys)
      if (tag !== undefined) {
        this.pathResponses.set(tag, [Date.now() / 1000, announceData]);
      }
    }

    const contextFlag = ratchet.length > 0 ? ContextFlag.SET : ContextFlag.UNSET;
    const announcePacket = Packet.createAnnouncePacket(
      this, announceData, pathResponse, attachedInterface, contextFlag);

    if (send) {
      announcePacket.send().catch(e => {
        rnsLog(`Failed to send announce packet: ${(e as Error).message}`, LogLevel.ERROR);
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
  acceptsLinks(accepts?: boolean): boolean | void {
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
    // Note: TypeScript's type system validates the function signature at compile time.
    // No need for runtime .length check which would incorrectly reject valid functions
    // with default parameters, rest parameters, or arrow functions.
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
   * 
   * For LINKREQUEST packets:
   * - Validates the request and creates a new Link if accepted
   * - Returns false (link requests don't need proof generation)
   * 
   * For other packet types:
   * - Decrypts the packet data using the destination's keys
   * - For DATA packets, invokes the registered packet callback if set
   * - Updates the ratchet ID tracking for proof generation
   * - Returns false if decryption fails, true on success
   * 
   * Errors in callback execution are logged but don't prevent processing.
   * 
   * @param packet - The received Packet instance
   * @returns True if the packet was successfully processed, false if it's a link request or decryption failed
   */
  receive(packet: Packet): boolean {
    if (packet.packetType === PacketType.LINKREQUEST) {
      const plaintext = packet.data;
      this.incomingLinkRequest(plaintext, packet, this);
      return false; // Link requests don't require proof logic
    } else {
      const plaintext = this.decrypt(packet.data);
      packet.ratchetId = this.latestRatchetId ?? undefined;
      if (plaintext === undefined) {
        return false;
      }
      if (packet.packetType === PacketType.DATA) {
        if (this.callbacks.packet) {
          try {
            this.callbacks.packet(plaintext, packet);
          } catch (e) {
            rnsLog(`Error while executing receive callback from ${this}. The contained exception was: ${(e as Error).message}`, LogLevel.ERROR);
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
   * @param destination - The destination this link request is for
   */
  incomingLinkRequest(data: Buffer, packet: Packet, destination: Destination): void {
    if (this.acceptLinkRequests) {
      const link = Link.validateRequest(this, data, packet, destination);
      if (link !== undefined) {
        this.links.push(link);
      }
    }
  }

  /**
   * Reloads ratchet data from the specified file path with signature verification.
   * 
   * Verifies that the persisted data has a valid signature before using it,
   * ensuring the ratchet file hasn't been tampered with. On signature validation
   * failure, throws an error and discards the corrupted data.
   * 
   * If the file doesn't exist, initializes an empty ratchet list and persists it.
   * 
   * Note: Unlike Python's implementation which uses file locking and retry logic:
   * 1. No locking needed - Node.js single-threaded execution prevents race conditions
   * 2. No retry logic needed - no I/O conflicts possible in single-threaded environment
   * 3. Transport serialization provides additional ordering guarantee
   * 
   * @private
   * @param ratchetsPath - The path to the ratchet data file
   * @throws Error if the file exists but is corrupted, has invalid signature, or cannot be read
   */
  private _reloadRatchets(ratchetsPath: string): void {
    if (fs.statSync(ratchetsPath, { throwIfNoEntry: false })?.isFile()) {
      try {
        const fileData = fs.readFileSync(ratchetsPath);
        const persistedData = decode(fileData) as any;

        // Verify signature to ensure ratchet data hasn't been tampered with
        if (persistedData.signature && persistedData.ratchets) {
          if (this.identity!.validate(persistedData.signature, persistedData.ratchets)) {
            // Signature valid - unpack ratchet list
            this.ratchets = decode(persistedData.ratchets) as Buffer[];
            this.ratchetsPath = ratchetsPath;
          } else {
            throw new Error('Invalid ratchet file signature');
          }
        }
      } catch (e) {
        this.ratchets = undefined;
        this.ratchetsPath = undefined;
        throw new Error(`Could not read ratchet file contents for ${this}. The contained exception was: ${(e as Error).message}`);
      }
    } else {
      // No existing file - initialize empty ratchet list
      rnsLog(`No existing ratchet data found, initialising new ratchet file for ${this}`, LogLevel.DEBUG);
      this.ratchets = [];
      this.ratchetsPath = ratchetsPath;
      this._persistRatchets();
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
   * 
   * After enabling, ratchets are automatically rotated at the configured interval (see setRatchetInterval).
   * The ratchet state is persisted to disk and can be reloaded on subsequent application starts.
   * 
   * @param ratchetsPath - The path to a file to store ratchet data in. The file will be created if it doesn't exist.
   * @returns Promise that resolves to true if the operation succeeded
   * @throws Error if ratchetsPath is undefined or if the ratchet file cannot be initialized
   */
  enableRatchets(ratchetsPath: string): boolean {
    if (ratchetsPath !== undefined) {
      this.latestRatchetTime = 0;
      this._reloadRatchets(ratchetsPath);
      rnsLog(`Ratchets enabled on ${this}`, LogLevel.DEBUG);
      return true;
    } else {
      throw new Error(`No ratchet file path specified for ${this}`);
    }
  }

  /**
   * Enables enforcement of ratchet keys for this destination.
   * 
   * When ratchet enforcement is enabled, this destination will never accept packets that use
   * its base Identity key for encryption, but will only accept packets encrypted with one of
   * the retained ratchet keys.
   * 
   * This provides stronger forward secrecy guarantees by preventing fallback to the base key.
   * However, it also means that only recent ratchet keys can decrypt incoming packets, which
   * may cause issues if the ratchet state becomes out of sync (e.g., if the destination is
   * offline for long periods and misses ratchet rotations).
   * 
   * Ratchet enforcement can only be enabled if ratchets are already enabled on the destination.
   * 
   * @returns True if ratchets were enforced, false if ratchets are not enabled on this destination
   */
  enforceRatchets(): boolean {
    if (this.ratchets) {
      this.__enforceRatchets = true;
      rnsLog(`Ratchets enforced on ${this}`, LogLevel.DEBUG);
      return true;
    }
    return false;
  }

  /**
   * Sets the number of ratchets to retain in memory and on disk.
   * 
   * Defaults to RATCHET_COUNT (512). If the current ratchet list exceeds this
   * limit after changing the retention value, old ratchets are immediately cleaned up.
   * 
   * Fewer retained ratchets means less memory usage but reduced tolerance for
   * out-of-order or delayed packets. More retained ratchets increases overhead
   * but provides better tolerance for network delays and reordering.
   * 
   * @param retainedRatchets - The number of ratchets to retain (must be a positive integer)
   * @returns True if successfully set, false if the parameter is invalid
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
   * Sets the minimum interval in seconds between ratchet key rotations.
   * 
   * Defaults to RATCHET_INTERVAL (30 * 60 = 1800 seconds = 30 minutes).
   * Ratchets are only rotated if this interval has elapsed since the last rotation,
   * even if rotateRatchets() is called more frequently.
   * 
   * A shorter interval provides stronger forward secrecy but increases announce size overhead.
   * A longer interval reduces overhead but provides weaker forward secrecy for old packets.
   * 
   * @param interval - The minimum interval in seconds (must be a positive integer)
   * @returns True if successfully set, false if the parameter is invalid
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
   * Encrypts information for SINGLE or GROUP type destinations.
   * 
   * For SINGLE destinations with an identity:
   * - First attempts to use the latest ratchet key if available (for forward secrecy)
   * - Falls back to the identity's public key if no ratchet is available
   * - Tracks which ratchet was used so the receiver can decrypt with the correct key
   * 
   * For GROUP destinations:
   * - Uses symmetric encryption with the destination's private key
   * 
   * For PLAIN destinations:
   * - Returns plaintext unchanged (no encryption)
   * 
   * @param plaintext - A Buffer containing the plaintext to be encrypted
   * @returns The encrypted ciphertext as a Buffer
   * @throws Error if destination does not hold a necessary key for encryption
   * @throws Error if GROUP destination has no private key set (create or load one first)
   */
  encrypt(plaintext: Buffer): Buffer {
    if (this.type === DestinationType.PLAIN) {
      return plaintext; // PLAIN destinations don't encrypt
    }

    if (this.type === DestinationType.SINGLE && this.identity) {
      // Try to use the latest ratchet key for forward secrecy
      // getRatchet() looks up the most recent ratchet announced for this destination hash
      const selectedRatchet = Identity.getRatchet(this.hash);
      if (selectedRatchet) {
        // Track which ratchet was used (receiver needs this to decrypt)
        // Ratchet ID is included in packet to help receiver find correct key
        this.latestRatchetId = Identity._getRatchetId(selectedRatchet);
      }
      // Falls back to identity key if no ratchet available (backward compatibility)
      // Identity.encrypt() will use selectedRatchet if provided, otherwise uses base identity key
      return this.identity.encrypt(plaintext, selectedRatchet ?? undefined);
    }

    if (this.type === DestinationType.GROUP) {
      // GROUP destinations use symmetric encryption
      if (this.prv) {
        try {
          return this.prv.encrypt(plaintext);
        } catch (e) {
          rnsLog('The GROUP destination could not encrypt data', LogLevel.ERROR);
          rnsLog(`The contained exception was: ${(e as Error).message}`, LogLevel.ERROR);
          throw e;
        }
      } else {
        throw new Error('No private key held by GROUP destination. Did you create or load one?');
      }
    }
    throw new Error('Unsupported destination type for encryption');
  }

  /**
   * Decrypts information for SINGLE or GROUP type destinations.
   * 
   * For SINGLE destinations with ratchets enabled:
   * - Attempts decryption using the retained ratchet keys (newest to oldest)
   * - If decryption fails, reloads ratchets from disk and retries (handles out-of-sync ratchet state)
   * - Respects ratchet enforcement if enabled (rejects base identity key for decryption)
   * - Returns undefined if decryption fails even after ratchet reload
   * 
   * For SINGLE destinations without ratchets:
   * - Uses the identity's private key to decrypt
   * - Respects ratchet enforcement if enabled
   * 
   * For GROUP destinations:
   * - Uses symmetric decryption with the destination's private key
   * 
   * For PLAIN destinations:
   * - Returns ciphertext unchanged (no decryption)
   * 
   * @param ciphertext - Bytes containing the ciphertext to be decrypted
   * @returns Promise that resolves to the decrypted plaintext as a Buffer, or undefined if decryption failed
   * @throws Error if destination does not hold a necessary key for decryption
   * @throws Error if GROUP destination has no private key set
   * @throws Error if ratchet file is corrupted and cannot be reloaded
   */
  decrypt(ciphertext: Buffer): Buffer | undefined {
    if (this.type === DestinationType.PLAIN) {
      return ciphertext; // PLAIN destinations don't decrypt
    }

    if (this.type === DestinationType.SINGLE && this.identity) {
      if (this.ratchets) {
        // Try to decrypt with ratchet keys (newest to oldest)
        // Identity.decrypt() will iterate through the ratchet list until one works
        let decrypted: Buffer | undefined ;
        try {
          decrypted = this.identity.decrypt(ciphertext, this.ratchets, this.__enforceRatchets, this);
        } catch {
          decrypted = undefined; // Decryption failed with all ratchets
        }

        // If decryption failed, ratchet list may be out of sync - reload from disk
        // This can happen if:
        // 1. Another process/instance updated the ratchet file
        // 2. Sender used a ratchet we haven't seen yet
        // 3. Memory ratchet list is stale
        if (!decrypted) {
          try {
            rnsLog(`Decryption with ratchets failed on ${this}, reloading ratchets from storage and retrying`, LogLevel.ERROR);
            this._reloadRatchets(this.ratchetsPath!); // Reload from disk (may have newer ratchets)
            decrypted = this.identity.decrypt(ciphertext, this.ratchets, this.__enforceRatchets, this); // Retry with fresh ratchets
          } catch (e) {
            rnsLog(`Decryption still failing after ratchet reload. The contained exception was: ${(e as Error).message}`, LogLevel.ERROR);
            throw e; // Rethrow - decryption truly failed
          }

          if (decrypted) {
            rnsLog('Decryption succeeded after ratchet reload', LogLevel.NOTICE); // Ratchet reload fixed the issue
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
          rnsLog('The GROUP destination could not decrypt data', LogLevel.ERROR);
          rnsLog(`The contained exception was: ${(e as Error).message}`, LogLevel.ERROR);
          throw e;
        }
      } else {
        throw new Error('No private key held by GROUP destination. Did you create or load one?');
      }
    }
    return undefined;
  }

  /**
   * Signs information for SINGLE type destination.
   * @param message - Bytes containing the message to be signed
   * @returns A Buffer containing the message signature, or undefined if the destination could not sign the message
   */
  sign(message: Buffer): Buffer | undefined {
    if (this.type === DestinationType.SINGLE && this.identity) {
      return this.identity.sign(message);
    }
    return undefined;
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
