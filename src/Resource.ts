/**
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

// TypeScript implementation of the original Resource.py from Reticulum

import * as fs from 'fs';
import * as path from 'path';
import { encode, decode } from 'msgpack-buffer';
import * as compressjs from 'compressjs';
const bzip2 = compressjs.Bzip2;
import { Packet, PacketContext, PacketType } from './Packet';
import type { Link } from './Link';
import { LinkState } from './Link';
import { Transport } from './Transport';
import { rnsLog, LogLevel } from './RNS';
import { Reticulum } from './Reticulum';
import * as Cryptography from './Cryptography';
import { HASH_BYTES, TRUNCATED_HASH_BYTES } from "./Cryptography";
import { MDU, LINK_MDU, HEADER_MAXSIZE, IFAC_MIN_SIZE } from "./Constants";

/**
 * The Resource class allows transferring arbitrary amounts
 * of data over a link. It will automatically handle sequencing,
 * compression, coordination and checksumming.
 */

/**
 * Creates a resource advertisement packet for the given resource.
 * @param {Link} link - The link to send the advertisement on
 * @param {Resource} resource - The resource to advertise
 * @returns {Packet} The created advertisement packet
 * @throws {Error} If packet creation fails due to invalid parameters
 */
function createResourceAdvertisementPacket(link: Link, resource: Resource): Packet {
  try {
    if (!link) {
      const error = 'Cannot create advertisement packet: link is null or undefined';
      rnsLog(error, LogLevel.ERROR);
      throw new Error(error);
    }
    
    if (!resource) {
      const error = 'Cannot create advertisement packet: resource is null or undefined';
      rnsLog(error, LogLevel.ERROR);
      throw new Error(error);
    }
    
    // Create the advertisement data
    const advertisementData = new ResourceAdvertisement(resource).pack();
    
    if (!advertisementData || advertisementData.length === 0) {
      const error = 'Cannot create advertisement packet: advertisement data is empty';
      rnsLog(error, LogLevel.ERROR);
      throw new Error(error);
    }
    
    // Create and return the packet with appropriate parameters
    return new Packet(
      link,
      advertisementData,
      PacketType.DATA,
      PacketContext.RESOURCE_ADV,
      undefined,  // transport_type - will use default BROADCAST
      undefined,  // header_type - will use default HEADER_1
      undefined,  // transport_id
      undefined,  // attached_interface
      true,       // create_receipt
      undefined   // context_flag - will use default UNSET
    );
  } catch (e) {
    const error = `Failed to create resource advertisement packet: ${(e as Error).message}`;
    rnsLog(error, LogLevel.ERROR);
    throw new Error(error);
  }
}

/** Resource part for outgoing transfers - Packet with map_hash */
interface OutgoingResourcePart extends Packet {
  mapHash: Buffer;
}

/** Resource part for incoming transfers - null or Buffer data */
type IncomingResourcePart = Buffer | undefined;

/** Resource status enumeration */
export enum ResourceStatus {
  NONE = 0x00,
  QUEUED = 0x01,
  ADVERTISED = 0x02,
  TRANSFERRING = 0x03,
  AWAITING_PROOF = 0x04,
  ASSEMBLING = 0x05,
  COMPLETE = 0x06,
  FAILED = 0x07,
  CORRUPT = 0x08,
  REJECTED = 0x00
}

export class Resource {
  // Constants
  static readonly AUTO_COMPRESS_MAX_SIZE = 64 * 1024 * 1024; // Maximum size in bytes for auto-compression
  static readonly HASHMAP_IS_EXHAUSTED = 0xff; // Flag indicating hashmap is exhausted
  static readonly HASHMAP_IS_NOT_EXHAUSTED = 0x00; // Flag indicating hashmap is not exhausted
  static readonly MAPHASH_LEN = 4; // Length of each map hash in bytes
  static readonly MAX_ADV_RETRIES = 4; // Maximum advertisement retry attempts
  static readonly MAX_EFFICIENT_SIZE = 1 * 1024 * 1024 - 1; // Maximum efficient transfer size in bytes
  static readonly MAX_RETRIES = 16; // Maximum retry attempts for parts
  static readonly METADATA_MAX_SIZE = 16 * 1024 * 1024 - 1; // Maximum metadata size in bytes
  static readonly PART_TIMEOUT_FACTOR = 4; // Timeout multiplier for parts before RTT known
  static readonly PART_TIMEOUT_FACTOR_AFTER_RTT = 2; // Timeout multiplier for parts after RTT known
  static readonly PER_RETRY_DELAY = 0.5; // Delay in seconds between retries
  static readonly PROCESSING_GRACE = 1.0; // Grace time in seconds for processing
  static readonly PROOF_TIMEOUT_FACTOR = 3; // Timeout multiplier for proof packets
  static readonly RANDOM_HASH_SIZE = 4; // Size of random hash in bytes
  static readonly RATE_FAST = (50 * 1000) / 8; // Fast rate threshold in bytes per second (50 Kbps)
  static readonly RATE_VERY_SLOW = (2 * 1000) / 8; // Very slow rate threshold in bytes per second (2 Kbps)
  static readonly RESPONSE_MAX_GRACE_TIME = 10; // Maximum grace time in seconds for responses
  static readonly RETRY_GRACE_TIME = 0.25; // Grace time in seconds before retry
  static readonly SDU = MDU; // Segment Data Unit size in bytes (RNS.Packet.MDU equivalent)
  static readonly SENDER_GRACE_TIME = 10.0; // Grace time in seconds for sender
  static readonly VERY_SLOW_RATE_THRESHOLD = 2; // Number of rounds to trigger very slow rate cap
  static readonly WATCHDOG_MAX_SLEEP = 1; // Maximum watchdog sleep time in seconds
  static readonly WINDOW = 4; // Initial window size in parts
  static readonly WINDOW_FLEXIBILITY = 4; // Minimum difference between window_max and window_min
  static readonly WINDOW_MAX_FAST = 75; // Maximum window size for fast links in parts
  static readonly WINDOW_MAX = Resource.WINDOW_MAX_FAST; // Global maximum window size
  static readonly WINDOW_MAX_SLOW = 10; // Maximum window size for slow links in parts
  static readonly FAST_RATE_THRESHOLD = Resource.WINDOW_MAX_SLOW - Resource.WINDOW - 2; // Rounds to trigger fast rate
  static readonly WINDOW_MAX_VERY_SLOW = 4; // Maximum window size for very slow links in parts
  static readonly WINDOW_MIN = 2; // Absolute minimum window size in parts

  // Instance properties
  status: number; // Current transfer status (ResourceStatus enum value)
  link?: Link; // The link over which the resource is transferred
  sdu: number; // Segment Data Unit size in bytes
  size?: number; // Transfer size in bytes (encrypted, possibly compressed)
  totalSize?: number; // Total data size in bytes (uncompressed, with metadata)
  uncompressedSize?: number; // Size in bytes before compression
  hash?: Buffer; // Full SHA-256 hash of the resource
  originalHash?: Buffer; // Hash of the first segment in multi-segment transfers
  randomHash?: Buffer; // Random hash for collision avoidance
  truncatedHash?: Buffer; // Truncated version of the hash
  encrypted: boolean = false; // Whether the resource data is encrypted
  compressed: boolean = false; // Whether the resource data is compressed
  split: boolean = false; // Whether the resource is split into multiple segments
  hasMetadata: boolean = false; // Whether the resource contains metadata
  metadata?: Buffer; // Packed metadata with 3-byte size prefix
  metadataSize: number = 0; // Size of metadata in bytes
  segmentIndex: number = 1; // Current segment index (1-based)
  totalSegments: number = 1; // Total number of segments
  initiator: boolean = false; // True if this end initiated the transfer
  callback?: (resource: Resource) => void; // Called when transfer concludes
  progressCallback?: (resource: Resource) => void; // Called on transfer progress updates
  maxRetries: number = Resource.MAX_RETRIES; // Maximum retry attempts
  maxAdvRetries: number = Resource.MAX_ADV_RETRIES; // Maximum advertisement retry attempts
  retriesLeft: number = Resource.MAX_RETRIES; // Remaining retry attempts
  timeoutFactor: number = 3; // Multiplier for timeout calculations
  partTimeoutFactor: number = Resource.PART_TIMEOUT_FACTOR; // Multiplier for part timeout
  senderGraceTime: number = Resource.SENDER_GRACE_TIME; // Grace time in seconds for sender
  timeout: number; // Timeout value in seconds
  requestId?: Buffer; // Optional request ID for request/response pattern
  isResponse?: boolean; // True if this resource is a response to a request
  autoCompress: boolean; // Whether to automatically compress data
  autoCompressLimit: number; // Maximum size in bytes for auto-compression
  autoCompressOption: boolean | number; // User-specified auto-compress option
  
  // Data compression
  uncompressedData?: Buffer; // Original data before compression
  compressedData?: Buffer; // Data after compression
  compressedSize?: number; // Size in bytes after compression
  
  // Transfer state
  parts: Array<OutgoingResourcePart | IncomingResourcePart> = []; // Array of resource parts (packets or buffers)
  totalParts?: number; // Total number of parts in the transfer
  receivedCount: number = 0; // Number of parts received (incoming transfers)
  outstandingParts: number = 0; // Number of parts requested but not yet received
  sentParts: number = 0; // Number of parts sent (outgoing transfers)
  window: number = Resource.WINDOW; // Current window size (parts)
  windowMax: number = Resource.WINDOW_MAX_SLOW; // Maximum window size (parts)
  windowMin: number = Resource.WINDOW_MIN; // Minimum window size (parts)
  windowFlexibility: number = Resource.WINDOW_FLEXIBILITY; // Window size adjustment flexibility
  lastActivity: number; // Timestamp of last activity in seconds (Unix time)
  startedTransferring?: number; // Timestamp when transfer started in seconds (Unix time)
  
  // Timing and rate tracking
  rtt?: number; // Round-trip time in seconds
  rttRxdBytes: number = 0; // Total bytes received for RTT calculation
  reqSent: number = 0; // Timestamp when request was sent in seconds (Unix time)
  reqResp?: number; // Timestamp when response was received in seconds (Unix time)
  reqSentBytes: number = 0; // Bytes sent in request packet
  reqRespRttRate: number = 0; // Request-response RTT rate in bytes per second
  rttRxdBytesAtPartReq: number = 0; // Received bytes at time of part request
  reqDataRttRate: number = 0; // Data request RTT rate in bytes per second
  eifr?: number; // Expected in-flight rate in bytes per second
  previousEifr?: number; // Previous expected in-flight rate in bytes per second
  fastRateRounds: number = 0; // Number of consecutive fast rate rounds
  verySlowRateRounds: number = 0; // Number of consecutive very slow rate rounds
  
  // Hashmap state
  hashmap?: Buffer[]; // Array of map hashes for all parts (4 bytes each)
  hashmapRaw?: Buffer; // Raw hashmap bytes from advertisement
  hashmapHeight: number = 0; // Number of hashmap entries received
  waitingForHmu: boolean = false; // Waiting for hashmap update packet
  hmuRetryOk: boolean = false; // HMU retry is allowed
  receivingPart: boolean = false; // Currently processing a received part
  consecutiveCompletedHeight: number = -1; // Index of highest consecutive completed part
  receiverMinConsecutiveHeight: number = 0; // Minimum consecutive height at receiver
  
  // File handling
  storagepath?: string; // Filesystem path for storing resource data
  metaStoragepath?: string; // Filesystem path for storing metadata
  inputFile?: fs.ReadStream; // Input file stream for reading data
  file?: fs.WriteStream; // Output file stream for writing data
  data?: Buffer | fs.ReadStream; // Resource data as buffer or file stream
  
  // Verification
  expectedProof?: Buffer; // Expected proof hash for verification
  
  // Synchronization
  assemblyLock: boolean = false; // Lock to prevent concurrent assembly
  receiveLock: boolean = false; // Lock to prevent concurrent part reception
  watchdogLock: boolean = false; // Lock for watchdog job synchronization
  preparingNextSegment: boolean = false; // Currently preparing next segment
  nextSegment?: Resource; // Next segment resource instance
  private watchdogJobId: number = 0; // Unique ID for current watchdog job
  
  // Request tracking
  reqHashlist: Buffer[] = []; // List of requested part hashes
  
  // Advertisement
  advertisementPacket?: any; // The advertisement packet sent
  advSent?: number; // Timestamp when advertisement was sent in seconds (Unix time)
  lastPartSent?: number; // Timestamp when last part was sent in seconds (Unix time)
  flags?: number; // Resource flags byte
  
  // Progress tracking
  processedParts: number = 0; // Number of parts processed for progress calculation
  progressTotalParts: number = 0; // Total parts for progress calculation

  /**
   * Rejects an advertised resource by sending a rejection packet.
   * @param {any} advertisementPacket - The advertisement packet to reject
   * @returns {void}
   */
  static reject(advertisementPacket: any): void {
    try {
      const adv = ResourceAdvertisement.unpack(advertisementPacket.plaintext);
      const resourceHash = adv.h!;
      const link = advertisementPacket.getLinkReference();
      const rejectPacket = new Packet(link, resourceHash, PacketType.DATA, PacketContext.RESOURCE_RCL);
      rejectPacket.send().catch((e: Error) => {
        rnsLog(`Error while sending resource reject packet: ${e.message}`, LogLevel.ERROR);
      });
    } catch (e) {
      rnsLog(`An error occurred while rejecting advertised resource: ${(e as Error).message}`, LogLevel.ERROR);
    }
  }

  /**
   * Accepts an advertised resource and begins receiving it.
   * @param {any} advertisementPacket - The advertisement packet containing resource information
   * @param {Function} [callback] - Optional callback function called when the resource transfer concludes
   * @param {Function} [progressCallback] - Optional callback function called when transfer progress is updated
   * @param {Buffer} [requestId] - Optional request ID to associate with this resource
   * @returns {Resource|undefined} The created Resource instance, or undefined if the advertisement is invalid or already transferring
   */
  static accept(
    advertisementPacket: any,
    callback?: (resource: Resource) => void,
    progressCallback?: (resource: Resource) => void,
    requestId?: Buffer
  ): Resource | undefined {
    try {
      const adv = ResourceAdvertisement.unpack(advertisementPacket.plaintext);
      
      const link = advertisementPacket.getLinkReference();
      const resource = new Resource(undefined, link, { requestId });
      resource.status = ResourceStatus.TRANSFERRING;
      
      resource.flags = adv.f;
      resource.size = adv.t;
      resource.totalSize = adv.d;
      resource.uncompressedSize = adv.d;
      resource.hash = adv.h;
      resource.originalHash = adv.o;
      resource.randomHash = adv.r;
      resource.hashmapRaw = adv.m;
      resource.encrypted = !!((resource.flags ?? 0) & 0x01);
      resource.compressed = !!(((resource.flags ?? 0) >>> 1) & 0x01);
      resource.initiator = false;
      resource.callback = callback;
      if (progressCallback) {
        resource.setProgressCallback(progressCallback);
      }
      resource.totalParts = Math.ceil((resource.size ?? 0) / resource.sdu);
      resource.receivedCount = 0;
      resource.outstandingParts = 0;
      resource.parts = new Array(resource.totalParts).fill(undefined);
      resource.window = Resource.WINDOW;
      resource.windowMax = Resource.WINDOW_MAX_SLOW;
      resource.windowMin = Resource.WINDOW_MIN;
      resource.windowFlexibility = Resource.WINDOW_FLEXIBILITY;
      resource.startedTransferring = resource.lastActivity;
      
      // Set storage paths using Reticulum's configured storage directory
      const resourcesPath = path.join(Reticulum.storagepath, 'resources');
      if( resource.originalHash === undefined ) {
        throw new Error('Original hash is undefined in resource advertisement');
      }
      resource.storagepath = path.join(resourcesPath, resource.originalHash.toString('hex'));
      resource.metaStoragepath = resource.storagepath + '.meta';
      if (adv.i === undefined || adv.l === undefined) {
        throw new Error('Segment index or total segments is undefined in resource advertisement');
      }
      resource.segmentIndex = adv.i;
      resource.totalSegments = adv.l;
      
      resource.split = adv.l > 1;
      resource.hasMetadata = !!adv.x;
      
      resource.hashmap = new Array(resource.totalParts).fill(undefined);
      resource.hashmapHeight = 0;
      resource.waitingForHmu = false;
      resource.receivingPart = false;
      resource.consecutiveCompletedHeight = -1;
      
      const previous_window = resource.link?.getLastResourceWindow?.();
      const previous_eifr = resource.link?.getLastResourceEifr?.();
      if (previous_window) resource.window = previous_window;
      if (previous_eifr) resource.previousEifr = previous_eifr;
      
      if (!resource.link?.hasIncomingResource(resource)) {
        resource.link?.registerIncomingResource(resource);
        
        console.log(`Accepting resource advertisement for ${resource.hash?.toString('hex')}. Transfer size is ${resource.size} in ${resource.totalParts} parts.`);
        
        if (resource.link?.callbacks?.resourceStarted) {
          try {
            resource.link.callbacks.resourceStarted(resource);
          } catch (e) {
            rnsLog(`Error while executing resource started callback: ${(e as Error).message}`, LogLevel.ERROR);
          }
        }
        
        resource.hashmapUpdate(0, resource.hashmapRaw!);
        resource.watchdogStart();
        return resource;
      } else {
        console.log(`Ignoring resource advertisement for ${resource.hash?.toString('hex')}, resource already transferring`);
        return undefined;
      }
    } catch (e) {
      console.log('Could not decode resource advertisement, dropping resource');
      return undefined;
    }
  }

  constructor(
    data?: Buffer | fs.ReadStream,
    link?: any,
    options: {
      metadata?: any;
      advertise?: boolean;
      autoCompress?: boolean | number;
      callback?: (resource: Resource) => void;
      progressCallback?: (resource: Resource) => void;
      timeout?: number;
      segmentIndex?: number;
      originalHash?: Buffer;
      requestId?: Buffer;
      isResponse?: boolean;
      sentMetadataSize?: number;
    } = {}
  ) {
    const {
      metadata = undefined,
      advertise = true,
      autoCompress = true,
      callback,
      progressCallback,
      timeout,
      segmentIndex = 1,
      originalHash,
      requestId = undefined,
      isResponse = false,
      sentMetadataSize = 0
    } = options;

    let dataSize: number | undefined = undefined;
    let resourceData: Buffer | undefined = undefined;

    // Handle data size calculation and file/buffer processing
    if (data !== undefined) {
      if (Buffer.isBuffer(data)) {
        dataSize = data.length;
      } else if (typeof (data as any).read === 'function') {
        // File stream - get size from fs.stat
        const stats = fs.statSync((data as any).path);
        dataSize = stats.size;
      }
    }

    this.status = ResourceStatus.NONE;
    this.link = link;
    this.lastActivity = Date.now() / 1000;
    this.metadataSize = sentMetadataSize;
    this.segmentIndex = segmentIndex;
    this.callback = callback;
    if (progressCallback) {
      this.setProgressCallback(progressCallback);
    }
    this.requestId = requestId;
    this.isResponse = isResponse;

    this.sdu = this.link?.mtu ? this.link.mtu - HEADER_MAXSIZE - IFAC_MIN_SIZE : (this.link?.mdu || Resource.SDU);
    this.retriesLeft = this.maxRetries;
    this.timeoutFactor = this.link?.trafficTimeoutFactor ?? 3;

    if (typeof autoCompress === 'boolean') {
      this.autoCompress = autoCompress;
      this.autoCompressLimit = Resource.AUTO_COMPRESS_MAX_SIZE;
      this.autoCompressOption = autoCompress;
    } else {
      this.autoCompress = true;
      this.autoCompressLimit = autoCompress;
      this.autoCompressOption = autoCompress;
    }

    if (timeout !== undefined) {
      this.timeout = timeout;
    } else {
      this.timeout = (this.link?.rtt ?? 1) * (this.link?.trafficTimeoutFactor ?? 3);
    }

    // Handle metadata
    if (metadata !== undefined) {
      // Serialize metadata using msgpack for compact binary representation
      const packed_metadata = encode(metadata);
      const metadata_size = packed_metadata.length;
      
      if (metadata_size > Resource.METADATA_MAX_SIZE) {
        throw new Error('Resource metadata size exceeded');
      }
      
      // Prepend 3-byte size prefix (max ~16MB) to packed metadata
      // Format: [3 bytes size][packed metadata]
      const sizeBuffer = Buffer.alloc(3);
      sizeBuffer.writeUIntBE(metadata_size, 0, 3);
      this.metadata = Buffer.concat([sizeBuffer, packed_metadata]);
      this.metadataSize = this.metadata.length;
      this.hasMetadata = true;
    } else {
      this.metadata = Buffer.alloc(0);
      // For subsequent segments, metadata was sent with first segment
      if (sentMetadataSize > 0) this.hasMetadata = true;
    }

    // Process data and determine if splitting is needed
    if (data !== undefined) {
      // Check if we need to convert small buffer into temp file
      if (Buffer.isBuffer(data) && this.metadataSize + data.length > Resource.MAX_EFFICIENT_SIZE) {
        // For large buffers, we'd normally create a temp file
        // For now, we'll just use the buffer directly
        dataSize = data.length;
      }

      if (typeof (data as any).read === 'function') {
        // File stream handling
        if (dataSize === undefined) {
          const stats = fs.statSync((data as any).path);
          dataSize = stats.size;
        }
        this.totalSize = dataSize + this.metadataSize;

        if (this.totalSize <= Resource.MAX_EFFICIENT_SIZE) {
          this.totalSegments = 1;
          this.segmentIndex = 1;
          this.split = false;
          // Read entire file
          resourceData = fs.readFileSync((data as any).path);
        } else {
          // Multi-segment file transfer
          this.totalSegments = Math.ceil((this.totalSize - 1) / Resource.MAX_EFFICIENT_SIZE) + 1;
          this.segmentIndex = segmentIndex;
          this.split = true;
          const seekIndex = segmentIndex - 1;
          const firstReadSize = Resource.MAX_EFFICIENT_SIZE - this.metadataSize;

          let seekPosition: number;
          let segmentReadSize: number;

          if (segmentIndex === 1) {
            seekPosition = 0;
            segmentReadSize = firstReadSize;
          } else {
            seekPosition = firstReadSize + ((seekIndex - 1) * Resource.MAX_EFFICIENT_SIZE);
            segmentReadSize = Resource.MAX_EFFICIENT_SIZE;
          }

          // Read segment from file
          const fd = fs.openSync((data as any).path, 'r');
          const buffer = Buffer.alloc(segmentReadSize);
          fs.readSync(fd, buffer, 0, segmentReadSize, seekPosition);
          fs.closeSync(fd);
          resourceData = buffer;
          this.inputFile = data as fs.ReadStream;
        }
      } else if (Buffer.isBuffer(data)) {
        dataSize = data.length;
        this.totalSize = dataSize + this.metadataSize;
        resourceData = data;
        this.totalSegments = 1;
        this.segmentIndex = 1;
        this.split = false;
      }
    }

    // Prepend metadata if present
    if (resourceData !== undefined) {
      if (this.hasMetadata) {
        data = Buffer.concat([this.metadata!, resourceData]);
      } else {
        data = resourceData;
      }
    }

    // Initialize data if provided
    if (data !== undefined && Buffer.isBuffer(data)) {
      this.initiator = true;
      this.callback = callback;
      this.uncompressedData = data;

      const compressionBegan = Date.now();
      // Only compress if enabled and data is within size limit
      if (this.autoCompress && dataSize! <= this.autoCompressLimit) {
        rnsLog('Compressing resource data...', LogLevel.EXTREME);
        const compressed = bzip2.compressFile(this.uncompressedData);
        this.compressedData = Buffer.from(compressed);
        rnsLog(`Compression completed in ${((Date.now() - compressionBegan) / 1000).toFixed(3)} seconds`, LogLevel.EXTREME);
      } else {
        this.compressedData = this.uncompressedData;
      }

      this.uncompressedSize = this.uncompressedData.length;
      this.compressedSize = this.compressedData.length;

      // Only use compressed data if it actually saves space
      if (this.compressedSize < this.uncompressedSize && autoCompress) {
        const savedBytes = this.uncompressedSize - this.compressedSize;
        console.log(`Compression saved ${savedBytes} bytes, sending compressed`);

        // Prepend random hash (4 bytes) for collision avoidance in hashmap
        // Format: [4 bytes random][compressed data]
        this.data = Buffer.concat([
          Buffer.alloc(0), // Will be replaced with random hash from Identity
          this.compressedData
        ]);
        const randomHash = Cryptography.getRandomHash().subarray(0, Resource.RANDOM_HASH_SIZE);
        this.data = Buffer.concat([randomHash, this.compressedData]);

        this.compressed = true;
      } else {
        // Compression didn't help or wasn't attempted - send uncompressed
        const randomHash = Cryptography.getRandomHash().subarray(0, Resource.RANDOM_HASH_SIZE);
        this.data = Buffer.concat([randomHash, this.uncompressedData]);

        this.compressed = false;
        this.compressedData = undefined;
        if (this.autoCompress && dataSize! <= this.autoCompressLimit) {
          console.log('Compression did not decrease size, sending uncompressed');
        }
      }

      this.compressedData = undefined;
      this.uncompressedData = undefined;

      // Resources handle encryption directly to make optimal use of packet MTU
      // on an entire encrypted stream. The Resource instance will use its
      // underlying link directly to encrypt.
      if (!this.link) {
        throw new Error('Cannot encrypt resource data: link is undefined');
      }
      const encryptedData = this.link.encrypt(this.data!);
      this.encrypted = true;

      this.size = encryptedData.length;
      this.sentParts = 0;
      const hashmapEntries = Math.ceil(this.size! / this.sdu);
      this.totalParts = hashmapEntries;

      let hashmapOk = false;
      let hashmapBytes = Buffer.alloc(0);
      
      while (!hashmapOk) {
        const hashmapComputationBegan = Date.now();
        console.log(`Starting resource hashmap computation with ${hashmapEntries} entries...`);
        this.randomHash = Cryptography.getRandomHash().subarray(0, Resource.RANDOM_HASH_SIZE);
        this.hash = Cryptography.fullHash(Buffer.concat([data, this.randomHash]));
        this.expectedProof = Cryptography.fullHash(Buffer.concat([data, this.hash]));
        this.truncatedHash = this.hash.subarray(0, TRUNCATED_HASH_BYTES);

        if (originalHash === undefined) {
          this.originalHash = this.hash;
        } else {
          this.originalHash = originalHash;
        }

        this.parts = [];
        hashmapBytes = Buffer.alloc(0);
        const collisionGuardList: Buffer[] = [];

        for (let i = 0; i < hashmapEntries; i++) {
          const partData = encryptedData.subarray(i * this.sdu, (i + 1) * this.sdu);
          const mapHash = this.getMapHash(partData);

          if (collisionGuardList.some(h => h.equals(mapHash))) {
            console.log('Found hash collision in resource map, remapping...');
            hashmapOk = false;
            break;
          } else {
            hashmapOk = true;
            collisionGuardList.push(mapHash);
            if (collisionGuardList.length > ResourceAdvertisement.COLLISION_GUARD_SIZE) {
              collisionGuardList.shift();
            }

            const part = new Packet(link, partData, undefined, PacketContext.RESOURCE);
            part.pack();
            (part as any).mapHash = mapHash;

            hashmapBytes = Buffer.concat([hashmapBytes, mapHash]);
            this.parts.push(part as OutgoingResourcePart);
          }
        }

        console.log(`Hashmap computation concluded in ${((Date.now() - hashmapComputationBegan) / 1000).toFixed(3)} seconds`);
      }

      // Convert hashmap bytes to array format for later use
      this.hashmap = [];
      for (let i = 0; i < hashmapBytes.length / Resource.MAPHASH_LEN; i++) {
        this.hashmap.push(hashmapBytes.subarray(i * Resource.MAPHASH_LEN, (i + 1) * Resource.MAPHASH_LEN));
      }

      this.data = undefined;
      if (advertise) {
        this.advertise();
      }
    } else {
      this.receiveLock = false;
    }
  }

  /**
   * Checks if the resource transfer is complete.
   * @returns {boolean} True if the resource status is COMPLETE
   */
  isComplete() {
    return this.status === ResourceStatus.COMPLETE;
  }

  /**
   * Processes a hashmap update packet for an incoming resource.
   * @param {Buffer} plaintext - The decrypted packet plaintext containing hashmap data
   * @returns {void}
   */
  hashmapUpdatePacket(plaintext: Buffer): void {
    if (this.status !== ResourceStatus.FAILED) {
      this.lastActivity = Date.now() / 1000;
      this.retriesLeft = this.maxRetries;
      
      const hashLength = HASH_BYTES;
      const update = decode(plaintext.subarray(hashLength)) as any[];
      this.hashmapUpdate(update[0], update[1]);
    }
  }

  /**
   * Updates the resource hashmap with a new segment.
   * @param {number} segment - The segment index being updated
   * @param {Buffer} hashmap - The hashmap data for this segment
   * @returns {void}
   */
  hashmapUpdate(segment: number, hashmap: Buffer): void {
    if (this.status !== ResourceStatus.FAILED) {
      this.status = ResourceStatus.TRANSFERRING;
      const seg_len = ResourceAdvertisement.HASHMAP_MAX_LEN;
      const hashes = Math.floor(hashmap.length / Resource.MAPHASH_LEN);
      
      for (let i = 0; i < hashes; i++) {
        const idx = i + segment * seg_len;
        if (this.hashmap![idx] === undefined) {
          this.hashmapHeight++;
        }
        this.hashmap![idx] = hashmap.subarray(
          i * Resource.MAPHASH_LEN,
          (i + 1) * Resource.MAPHASH_LEN
        );
      }
      
      this.waitingForHmu = false;
      this.requestNext().catch((e: Error) => {
        rnsLog(`Error in requestNext: ${e.message}`, LogLevel.ERROR);
      });
    }
  }

  /**
   * Calculates the map hash for a data part.
   * @param {Buffer} data - The data to hash
   * @returns {Buffer} The truncated hash of the data
   */
  getMapHash(data: Buffer): Buffer {
    return Cryptography.fullHash(Buffer.concat([data, this.randomHash!])).subarray(0, Resource.MAPHASH_LEN);
  }

  /**
   * Advertises the resource on the link, notifying the remote peer that data is available.
   * @returns {void}
   */
  advertise(): void {
    this.advertiseJob();
    
    if (this.segmentIndex < this.totalSegments) {
      setTimeout(() => this.prepareNextSegment(), 0);
    }
  }

  /**
   * Internal method that handles the actual advertisement process.
   * Waits for the link to be ready, sends the advertisement packet, and starts the watchdog.
   * Called by advertise() to perform the asynchronous advertisement operations.
   * @private
   * @returns {Promise<void>}
   */
  private async advertiseJob(): Promise<void> {
    try {
      this.advertisementPacket = createResourceAdvertisementPacket(this.link!, this);
      
      // Wait until link is ready for new resource
      while (!this.link?.readyForNewResource()) {
        this.status = ResourceStatus.QUEUED;
        await this.sleep(250);
      }
      
      await this.advertisementPacket.send();
      this.lastActivity = Date.now() / 1000;
      this.startedTransferring = this.lastActivity;
      this.advSent = this.lastActivity;
      this.rtt = undefined;
      this.status = ResourceStatus.ADVERTISED;
      this.retriesLeft = this.maxAdvRetries;
      this.link?.registerOutgoingResource(this);
      
      rnsLog(`Sent resource advertisement for ${this.hash?.toString('hex')}`, LogLevel.EXTREME);
      
      this.watchdogStart();
    } catch (e) {
      rnsLog(`Could not advertise resource: ${(e as Error).message}`, LogLevel.ERROR);
      this.cancel();
    }
  }

  /**
   * Prepares the next segment for multi-segment file transfers.
   * Creates a new Resource instance for the next segment with proper parameters inheritance.
   * The next segment is created with advertise=false and will be advertised after the current
   * segment's proof is validated. Metadata is only sent in the first segment.
   * @private
   * @returns {void}
   */
  private prepareNextSegment(): void {
    if (!this.inputFile) {
      rnsLog('Cannot prepare next segment: input file is not available', LogLevel.ERROR);
      return;
    }
    
    rnsLog(`Preparing segment ${this.segmentIndex + 1} of ${this.totalSegments}`, LogLevel.DEBUG);
    this.preparingNextSegment = true;
    
    try {
      // Create next segment resource with incremented segment index
      this.nextSegment = new Resource(
        this.inputFile,
        this.link,
        {
          advertise: false, // Subsequent segments are not auto-advertised
          segmentIndex: this.segmentIndex + 1,
          originalHash: this.originalHash,
          callback: this.callback,
          progressCallback: this.progressCallback,
          requestId: this.requestId,
          isResponse: this.isResponse,
          autoCompress: this.autoCompressOption,
          timeout: this.timeout,
          sentMetadataSize: this.metadataSize // Metadata already sent in first segment
        }
      );
      
      rnsLog(`Next segment resource prepared: ${this.nextSegment.hash?.toString('hex')}`, LogLevel.DEBUG);
    } catch (e) {
      rnsLog(`Error preparing next segment: ${(e as Error).message}`, LogLevel.ERROR);
      this.preparingNextSegment = false;
    }
  }

  /**
   * Updates the expected in-flight rate (EIFR) based on current transfer metrics.
   * @returns {void}
   */
  updateEifr(): void {
    const rtt = this.rtt ?? this.link?.rtt ?? 1;
    
    let expectedInflightRate: number;
    if (this.reqDataRttRate !== 0) {
      expectedInflightRate = this.reqDataRttRate * 8;
    } else if (this.previousEifr !== undefined) {
      expectedInflightRate = this.previousEifr;
    } else {
      const establishmentCost = this.link?.establishmentCost ?? 1000;
      expectedInflightRate = (establishmentCost * 8) / rtt;
    }
    
    this.eifr = expectedInflightRate;
    if (this.link) this.link.expectedRate = this.eifr;
  }

  /**
   * Starts the watchdog job that monitors the resource transfer for timeouts and stalls.
   * @returns {void}
   */
  watchdogStart(): void {
    setTimeout(() => this.watchdogJob(), 0);
  }

  /**
   * Internal watchdog job that monitors resource transfer for timeouts and stalls.
   * Handles different states: ADVERTISED, TRANSFERRING, AWAITING_PROOF, and REJECTED.
   * Implements retry logic, timeout calculations based on RTT and EIFR, and automatic
   * recovery through retransmission or cancellation. Each watchdog job has a unique ID
   * to allow cancellation when a new transfer is initiated.
   * @private
   * @returns {Promise<void>}
   */
  private async watchdogJob(): Promise<void> {
    this.watchdogJobId++;
    const this_job_id = this.watchdogJobId;
    
    while (this.status < ResourceStatus.ASSEMBLING && this_job_id === this.watchdogJobId) {
      // Wait for watchdog lock to release
      while (this.watchdogLock) {
        await this.sleep(25);
      }
      
      let sleepTime: number | undefined = undefined;
      
      if (this.status === ResourceStatus.ADVERTISED) {
        // Handle advertisement timeout and retries
        // Wait for: initial timeout + processing grace period
        sleepTime = ((this.advSent ?? 0) + this.timeout + Resource.PROCESSING_GRACE) - Date.now() / 1000;
        
        if (sleepTime < 0) {
          // Timeout expired - either retry or give up
          if (this.retriesLeft <= 0) {
            rnsLog('Resource transfer timeout after sending advertisement', LogLevel.DEBUG);
            this.cancel();
            sleepTime = 0.001;
          } else {
            // Resend advertisement in case it was lost
            try {
              rnsLog('No part requests received, retrying resource advertisement...', LogLevel.DEBUG);
              this.retriesLeft--;
              this.advertisementPacket = createResourceAdvertisementPacket(this.link!, this);
              await this.advertisementPacket.send();
              this.lastActivity = Date.now() / 1000;
              this.advSent = this.lastActivity;
              sleepTime = 0.001;
            } catch (e) {
              rnsLog(`Could not resend advertisement packet, cancelling resource: ${(e as Error).message}`, LogLevel.VERBOSE);
              this.cancel();
              sleepTime = 0.001;
            }
          }
        }
        
      } else if (this.status === ResourceStatus.TRANSFERRING) {
        if (!this.initiator) {
          // Receiver side timeout logic
          const retriesUsed = this.maxRetries - this.retriesLeft;
          const extraWait = retriesUsed * Resource.PER_RETRY_DELAY;
          
          this.updateEifr();
          const expectedTofRemaining = (this.outstandingParts * this.sdu * 8) / (this.eifr ?? 1);
          
          if (this.reqRespRttRate !== 0) {
            sleepTime = this.lastActivity + this.partTimeoutFactor * expectedTofRemaining + 
                       Resource.RETRY_GRACE_TIME + extraWait - Date.now() / 1000;
          } else {
            sleepTime = this.lastActivity + this.partTimeoutFactor * ((3 * this.sdu) / (this.eifr ?? 1)) + 
                       Resource.RETRY_GRACE_TIME + extraWait - Date.now() / 1000;
          }
          
          if (sleepTime < 0) {
            if (this.retriesLeft > 0) {
              const ms = this.outstandingParts === 1 ? '' : 's';
              rnsLog(
                `Timed out waiting for ${this.outstandingParts} part${ms}, requesting retry on ${this}`,
                LogLevel.DEBUG
              );
              
              // Reduce window size on timeout
              if (this.window > this.windowMin) {
                this.window--;
                if (this.windowMax > this.windowMin) {
                  this.windowMax--;
                  if ((this.windowMax - this.window) > (Resource.WINDOW_FLEXIBILITY - 1)) {
                    this.windowMax--;
                  }
                }
              }
              
              sleepTime = 0.001;
              this.retriesLeft--;
              this.waitingForHmu = false;
              this.requestNext();
            } else {
              this.cancel();
              sleepTime = 0.001;
            }
          }
        } else {
          // Sender side timeout logic
          const maxExtraWait = Array.from({ length: Resource.MAX_RETRIES }, (_, r) => (r + 1) * Resource.PER_RETRY_DELAY)
            .reduce((sum, val) => sum + val, 0);
          const maxWait = (this.rtt ?? this.link?.rtt ?? 1) * this.timeoutFactor * this.maxRetries + 
                         this.senderGraceTime + maxExtraWait;
          sleepTime = this.lastActivity + maxWait - Date.now() / 1000;
          
          if (sleepTime < 0) {
            rnsLog('Resource timed out waiting for part requests', LogLevel.DEBUG);
            this.cancel();
            sleepTime = 0.001;
          }
        }
        
      } else if (this.status === ResourceStatus.AWAITING_PROOF) {
        // Decrease timeout factor since proof packets are significantly smaller
        this.timeoutFactor = Resource.PROOF_TIMEOUT_FACTOR;
        
        sleepTime = (this.lastPartSent ?? 0) + ((this.rtt ?? 1) * this.timeoutFactor + this.senderGraceTime) - 
                   Date.now() / 1000;
        
        if (sleepTime < 0) {
          if (this.retriesLeft <= 0) {
            rnsLog('Resource timed out waiting for proof', LogLevel.DEBUG);
            this.cancel();
            sleepTime = 0.001;
          } else {
            rnsLog('All parts sent, but no resource proof received, querying network cache...', LogLevel.DEBUG);
            this.retriesLeft--;
            
            // Create expected proof packet and request from cache
            const expectedData = Buffer.concat([this.hash!, this.expectedProof!]);
            const expectedProofPacket = new Packet(
              this.link!,
              expectedData,
              PacketType.PROOF,
              PacketContext.RESOURCE_PRF
            );
            expectedProofPacket.pack();
            
            // Request proof packet from network cache
            Transport.getInstance().cacheRequest(expectedProofPacket.packetHash!, this.link!.destination!);
            
            this.lastPartSent = Date.now() / 1000;
            sleepTime = 0.001;
          }
        }
        
      } else if (this.status === ResourceStatus.REJECTED) {
        sleepTime = 0.001;
      }
      
      // Validation and sleep
      if (sleepTime === 0) {
        rnsLog('Warning! Link watchdog sleep time of 0!', LogLevel.DEBUG);
      }
      if (sleepTime === undefined || sleepTime < 0) {
        rnsLog('Timing error, cancelling resource transfer.', LogLevel.ERROR);
        this.cancel();
      }
      
      if (sleepTime !== undefined) {
        await this.sleep(Math.min(sleepTime * 1000, Resource.WATCHDOG_MAX_SLEEP * 1000));
      }
    }
  }

  /**
   * Assembles received parts into the complete resource data.
   * Performs decryption, decompression, hash validation, metadata extraction (first segment only),
   * and persists data to the storage file. For multi-segment transfers, data is appended to the
   * storage file. After assembly, the data Buffer is replaced with a ReadStream for memory efficiency.
   * Calls prove() to send the proof packet upon successful assembly.
   * @returns {Promise<void>}
   */
  async assemble(): Promise<void> {
    if (this.status === ResourceStatus.FAILED) return;
    
    try {
      this.status = ResourceStatus.ASSEMBLING;
      const stream = Buffer.concat(this.parts as Buffer[]);
      
      // Decrypt if encrypted
      let data: Buffer;
      if (this.encrypted && this.link) {
        const decrypted = this.link.decrypt(stream);
        if (!decrypted) {
          throw new Error('Failed to decrypt resource data');
        }
        data = decrypted;
      } else {
        data = stream;
      }
      
      // Strip off random hash prefix from decrypted data.
      // Note: do NOT overwrite this.randomHash here — it was already correctly
      // set from the resource advertisement and is a different value than
      // the prefix prepended to the data before encryption.
      data = data.subarray(Resource.RANDOM_HASH_SIZE);
      
      // Decompress if compressed
      if (this.compressed) {
        const decompressed = bzip2.decompressFile(data);
        this.data = Buffer.from(decompressed);
      } else {
        this.data = data;
      }
      
      // Validate hash: hash(data + randomHash) should equal advertised hash
      const calculatedHash = Cryptography.fullHash(Buffer.concat([this.data, this.randomHash!]));
      if (calculatedHash.equals(this.hash!)) {
        // Hash validated - handle metadata extraction if this is the first segment
        // Note: this.data must NOT be modified here, as prove() needs the full data
        // (including metadata) to compute the correct proof. Only the local fileData
        // variable gets metadata stripped for writing to disk.
        let fileData: Buffer;
        if (this.hasMetadata && this.segmentIndex === 1) {
          // Metadata format: [3 bytes size][packed msgpack data]
          // First 3 bytes contain metadata size (big-endian)
          const metadataSize = (this.data as Buffer).readUIntBE(0, 3);
          
          // Extract packed metadata (without size prefix)
          const packedMetadata = (this.data as Buffer).subarray(3, 3 + metadataSize);
          
          // Persist metadata to separate file for later access
          if (this.metaStoragepath) {
            try {
              fs.writeFileSync(this.metaStoragepath, packedMetadata);
            } catch (e) {
              rnsLog(`Error writing metadata to ${this.metaStoragepath}: ${(e as Error).message}`, LogLevel.ERROR);
              throw e;
            }
          }
          
          // Strip metadata for file storage only (this.data retains metadata for proof)
          fileData = (this.data as Buffer).subarray(3 + metadataSize);
        } else {
          fileData = this.data as Buffer;
        }
        
        // Persist data to storage file
        if (this.storagepath) {
          try {
            // Use appendFileSync for multi-segment support (subsequent segments append)
            fs.appendFileSync(this.storagepath, fileData);
          } catch (e) {
            rnsLog(`Error writing data to ${this.storagepath}: ${(e as Error).message}`, LogLevel.ERROR);
            throw e;
          }
        }
        
        this.status = ResourceStatus.COMPLETE;
        this.prove(); // Send proof packet to confirm successful receipt
      } else {
        // Hash mismatch - data is corrupted
        this.status = ResourceStatus.CORRUPT;
      }
    } catch (e) {
      rnsLog(`Error while assembling received resource: ${(e as Error).message}`, LogLevel.ERROR);
      this.status = ResourceStatus.CORRUPT;
    }
    
    this.link?.resourceConcluded(this);

    if (this.segmentIndex === this.totalSegments) {
      if (this.callback) {
        // Load metadata from storage if available
        if (this.metaStoragepath && fs.existsSync(this.metaStoragepath)) {
          try {
            const metaData = fs.readFileSync(this.metaStoragepath);
            this.metadata = decode(metaData);
          } catch (e) {
            rnsLog(`Error reading metadata file: ${(e as Error).message}`, LogLevel.ERROR);
            this.metadata = undefined;
          }
          try { fs.unlinkSync(this.metaStoragepath); } catch {}
        } else {
          this.metadata = undefined;
        }

        try {
          this.callback(this);
        } catch (e) {
          rnsLog(`Error while executing resource assembled callback from ${this}. The contained exception was: ${(e as Error).message}`, LogLevel.ERROR);
        }
      }

      // Clean up storage files (if the callback didn't already move/delete them)
      try {
        if (this.storagepath && fs.existsSync(this.storagepath)) {
          fs.unlinkSync(this.storagepath);
        }
      } catch (e) {
        rnsLog(`Error while cleaning up resource files: ${(e as Error).message}`, LogLevel.ERROR);
      }
    } else {
      rnsLog(`Resource segment ${this.segmentIndex} of ${this.totalSegments} received, waiting for next segment to be announced`, LogLevel.DEBUG);
    }
  }

  /**
   * Sends a proof packet to confirm successful receipt of the resource.
   * Reads data from the storage file if available, or uses the in-memory buffer.
   * The proof is calculated as fullHash(data + hash) and sent along with the resource hash.
   * The proof packet is also cached in Transport for network-wide availability, allowing
   * the sender to retrieve it even if direct communication fails.
   * @returns {void}
   */
  prove(): void {
    if (this.status === ResourceStatus.FAILED) return;
    
    try {
      if (!this.hash) {
        throw new Error('Cannot generate proof: hash is missing');
      }
      
      // Use this.data directly for proof computation.
      // this.data includes metadata (if any) - matching Python's behavior
      // where self.data is not modified after metadata extraction.
      if (!this.data || !Buffer.isBuffer(this.data)) {
        throw new Error('Cannot generate proof: no data available');
      }
      
      const proof = Cryptography.fullHash(Buffer.concat([this.data as Buffer, this.hash]));
      const proofData = Buffer.concat([this.hash, proof]);
      const proofPacket = new Packet(
        this.link!,
        proofData,
        PacketType.PROOF,
        PacketContext.RESOURCE_PRF
      );
      proofPacket.send().catch((e: Error) => {
        rnsLog(`Error while sending resource proof packet: ${e.message}`, LogLevel.ERROR);
      });
      
      // Cache proof packet for network-wide retrieval
      Transport.getInstance().cache(proofPacket, true);
    } catch (e) {
      rnsLog(`Could not send proof packet, cancelling resource: ${(e as Error).message}`, LogLevel.DEBUG);
      this.cancel();
    }
  }

  /**
   * Validates a received proof packet to confirm the remote peer received the resource.
   * For single-segment transfers, invokes the completion callback and closes the input file.
   * For multi-segment transfers, waits for the next segment to be prepared (with 10s timeout),
   * then advertises it and cleans up the current segment's resources. This enables seamless
   * chaining of multiple segments for large file transfers.
   * @param {Buffer} proof_data - The proof packet data (hash + proof, 64 bytes total)
   * @returns {void}
   */
  validateProof(proof_data: Buffer): void {
    if (this.status === ResourceStatus.FAILED) return;
    
    const hashLength = HASH_BYTES;
    if (proof_data.length === hashLength * 2) {
      const proof = proof_data.subarray(hashLength);
      if (proof.equals(this.expectedProof!)) {
        this.status = ResourceStatus.COMPLETE;
        this.link?.resourceConcluded(this);
        
        if (this.segmentIndex === this.totalSegments) {
          // All segments complete - invoke final callback
          this.callback?.(this);
          this.inputFile?.close();
        } else {
          // Multi-segment transfer - handle next segment
          rnsLog(`Segment ${this.segmentIndex}/${this.totalSegments} delivered successfully`, LogLevel.DEBUG);
          
          // Wait for next segment preparation with timeout
          const maxWaitTime = 10; // seconds
          const startTime = Date.now() / 1000;
          const checkInterval = 0.1; // seconds
          
          const waitForNextSegment = () => {
            if (this.nextSegment !== undefined) {
              // Next segment is ready - advertise it
              rnsLog(`Advertising next segment ${this.nextSegment.segmentIndex}/${this.nextSegment.totalSegments}`, LogLevel.DEBUG);
              this.nextSegment.advertise();
              
              // Clean up current segment resources
              this.parts = [];
              this.hashmap = undefined;
            } else if (Date.now() / 1000 - startTime < maxWaitTime) {
              // Still waiting - check again
              setTimeout(waitForNextSegment, checkInterval * 1000);
            } else {
              // Timeout waiting for next segment
              rnsLog(`Timed out waiting for next segment preparation`, LogLevel.ERROR);
              this.cancel();
            }
          };
          
          // Start waiting for next segment
          setTimeout(waitForNextSegment, checkInterval * 1000);
        }
      }
    }
  }

  /**
   * Processes a received data part for an incoming resource transfer.
   * Updates RTT metrics, matches part hashes, and triggers assembly when complete.
   * @param {Packet} packet - The packet containing the resource part data
   * @returns {Promise<void>}
   */
  async receivePart(packet: Packet): Promise<void> {
    // Non-blocking wait for lock release
    while (this.receiveLock) {
      await new Promise(resolve => setTimeout(resolve, 1));
    }
    this.receiveLock = true;

    try {
      this.receivingPart = true;
      this.lastActivity = Date.now() / 1000;
      this.retriesLeft = this.maxRetries;

      // Calculate RTT on first response to initial request
      if (this.reqResp === undefined) {
        this.reqResp = this.lastActivity;
        const rtt = this.reqResp - this.reqSent; // Time from request to first response
        
        // Now that we have RTT, use tighter timeout factor
        this.partTimeoutFactor = Resource.PART_TIMEOUT_FACTOR_AFTER_RTT;
        
        if (this.rtt === undefined) {
          // First RTT measurement - use link's RTT or this measurement
          this.rtt = this.link?.rtt;
          this.watchdogStart();
        } else if (rtt < this.rtt) {
          // RTT improved - gradually decrease our estimate (5% step)
          this.rtt = Math.max(this.rtt - this.rtt * 0.05, rtt);
        } else if (rtt > this.rtt) {
          // RTT degraded - gradually increase our estimate (5% step)
          this.rtt = Math.min(this.rtt + this.rtt * 0.05, rtt);
        }

        if (rtt > 0) {
          // Calculate transfer rate: (request_size + response_size) / rtt
          const reqRespCost = (packet.raw?.length ?? 0) + this.reqSentBytes;
          this.reqRespRttRate = reqRespCost / rtt;

          // Track fast rate rounds to increase window size on fast links
          if (this.reqRespRttRate > Resource.RATE_FAST && this.fastRateRounds < Resource.FAST_RATE_THRESHOLD) {
            this.fastRateRounds += 1;

            // After enough fast rounds, increase max window for better throughput
            if (this.fastRateRounds === Resource.FAST_RATE_THRESHOLD) {
              this.windowMax = Resource.WINDOW_MAX_FAST;
            }
          }
        }
      }

      if (this.status !== ResourceStatus.FAILED) {
        this.status = ResourceStatus.TRANSFERRING;
        const partData = packet.data;
        const partHash = this.getMapHash(partData);

        const consecutiveIndex = this.consecutiveCompletedHeight >= 0 ? this.consecutiveCompletedHeight : 0;
        let i = consecutiveIndex;
        
        for (const mapHash of this.hashmap!.slice(consecutiveIndex, consecutiveIndex + this.window)) {
          if (mapHash && mapHash.equals(partHash)) {
            if (this.parts[i] === undefined) {
              // Insert data into parts list
              this.parts[i] = partData;
              this.rttRxdBytes += partData.length;
              this.receivedCount += 1;
              this.outstandingParts -= 1;

              // Update consecutive completed pointer
              if (i === this.consecutiveCompletedHeight + 1) {
                this.consecutiveCompletedHeight = i;
              }
              
              let cp = this.consecutiveCompletedHeight + 1;
              while (cp < this.parts.length && this.parts[cp] !== undefined) {
                this.consecutiveCompletedHeight = cp;
                cp += 1;
              }

              if (this.progressCallback) {
                try {
                  this.progressCallback(this);
                } catch (e) {
                  rnsLog(`Error while executing progress callback from ${this}. The contained exception was: ${(e as Error).message}`, LogLevel.ERROR);
                }
              }
            }
          }
          i += 1;
        }

        this.receivingPart = false;

        if (this.receivedCount === this.totalParts && !this.assemblyLock) {
          this.assemblyLock = true;
          this.assemble();
        } else if (this.outstandingParts === 0) {
          // Adjust window
          if (this.window < this.windowMax) {
            this.window += 1;
            if ((this.window - this.windowMin) > (this.windowFlexibility - 1)) {
              this.windowMin += 1;
            }
          }

          if (this.reqSent !== 0) {
            // Calculate data transfer rate since last request
            const rtt = Date.now() / 1000 - this.reqSent;
            const reqTransferred = this.rttRxdBytes - this.rttRxdBytesAtPartReq;

            if (rtt !== 0) {
              // Calculate rate: bytes_transferred / time
              this.reqDataRttRate = reqTransferred / rtt;
              this.updateEifr(); // Update expected in-flight rate
              this.rttRxdBytesAtPartReq = this.rttRxdBytes;

              // Track fast rate to potentially increase window
              if (this.reqDataRttRate > Resource.RATE_FAST && this.fastRateRounds < Resource.FAST_RATE_THRESHOLD) {
                this.fastRateRounds += 1;

                if (this.fastRateRounds === Resource.FAST_RATE_THRESHOLD) {
                  this.windowMax = Resource.WINDOW_MAX_FAST;
                }
              }

              if (this.fastRateRounds === 0 && this.reqDataRttRate < Resource.RATE_VERY_SLOW && this.verySlowRateRounds < Resource.VERY_SLOW_RATE_THRESHOLD) {
                this.verySlowRateRounds += 1;

                if (this.verySlowRateRounds === Resource.VERY_SLOW_RATE_THRESHOLD) {
                  this.windowMax = Resource.WINDOW_MAX_VERY_SLOW;
                }
              }
            }
          }

          this.requestNext();
        }
      } else {
        this.receivingPart = false;
      }
    } finally {
      this.receiveLock = false;
    }
  }

  /**
   * Requests the next batch of parts from the remote peer for an incoming resource.
   * @returns {Promise<void>}
   */
  async requestNext(): Promise<void> {
    // Wait for receiving_part to complete without blocking
    while (this.receivingPart) {
      await new Promise(resolve => setTimeout(resolve, 1));
    }
    
    if (this.status === ResourceStatus.FAILED) return;
    
    if (!this.waitingForHmu) {
      this.outstandingParts = 0;
      // Build list of parts to request
      let hashmapExhausted = Resource.HASHMAP_IS_NOT_EXHAUSTED;
      let requestedHashes = Buffer.alloc(0);
      
      let i = 0;
      let pn = this.consecutiveCompletedHeight + 1; // Start after last consecutive completed
      const searchStart = pn;
      const searchSize = this.window;
      
      // Scan through window to find missing parts
      for (const part of this.parts.slice(searchStart, searchStart + searchSize)) {
        if (part === undefined) {
          // This part is missing - check if we have its hash in hashmap
          const partHash = this.hashmap![pn];
          if (partHash !== undefined) {
            // We have the hash - request this part
            requestedHashes = Buffer.concat([requestedHashes, partHash]);
            this.outstandingParts++;
            i++;
          } else {
            // We don't have the hash - need hashmap update from sender
            hashmapExhausted = Resource.HASHMAP_IS_EXHAUSTED;
          }
        }
        
        pn++;
        if (i >= this.window || hashmapExhausted === Resource.HASHMAP_IS_EXHAUSTED) {
          break; // Requested enough parts or hit hashmap boundary
        }
      }
      
      // Prepare hashmap update request if needed
      let hmuPart = Buffer.from([hashmapExhausted]);
      if (hashmapExhausted === Resource.HASHMAP_IS_EXHAUSTED) {
        // Include last known map hash so sender knows where we are
        const lastMapHash = this.hashmap![this.hashmapHeight - 1] as Buffer;
        hmuPart = Buffer.concat([hmuPart, lastMapHash]);
        this.waitingForHmu = true;
      }
      
      const requestData = Buffer.concat([hmuPart, this.hash!, requestedHashes]);
      if (!this.link) {
        throw new Error('Cannot send request: link is undefined');
      }
      const requestPacket = new Packet(this.link, requestData, undefined, PacketContext.RESOURCE_REQ);
      
      try {
        await requestPacket.send();
        this.lastActivity = Date.now() / 1000;
        this.reqSent = this.lastActivity;
        this.reqSentBytes = requestPacket.raw?.length ?? 0;
        this.reqResp = undefined;
      } catch (e) {
        rnsLog(`Could not send resource request packet, cancelling resource: ${(e as Error).message}`, LogLevel.ERROR);
        this.cancel();
      }
    }
  }

  /**
   * Processes a request from the remote peer and sends the requested parts for an outgoing resource.
   * @param {Buffer} requestData - The request data containing requested part hashes
   * @returns {void}
   */
  request(requestData: Buffer): void {
    if (this.status === ResourceStatus.FAILED) return;

    const rtt = Date.now() / 1000 - (this.advSent ?? 0);
    if (this.rtt === undefined) {
      this.rtt = rtt;
    }

    if (this.status !== ResourceStatus.TRANSFERRING) {
      this.status = ResourceStatus.TRANSFERRING;
      this.watchdogStart();
    }

    this.retriesLeft = this.maxRetries;

    // Parse request packet structure:
    // [1 byte: hashmap_exhausted_flag][4 bytes: last_map_hash (if exhausted)][32 bytes: resource_hash][N*4 bytes: requested_part_hashes]
    const wantsMoreHashmap = requestData[0] === Resource.HASHMAP_IS_EXHAUSTED;
    const pad = wantsMoreHashmap ? 1 + Resource.MAPHASH_LEN : 1; // Skip flag and optional last map hash

    const hashLength = HASH_BYTES;
    const requestedHashes = requestData.subarray(pad + hashLength); // Extract requested part hashes

    // Define search scope to avoid re-scanning old parts
    // Only search within collision guard window starting from receiver's minimum height
    const searchStart = this.receiverMinConsecutiveHeight;
    const searchEnd = this.receiverMinConsecutiveHeight + ResourceAdvertisement.COLLISION_GUARD_SIZE;

    // Extract individual map hashes from request
    const mapHashes: Buffer[] = [];
    for (let i = 0; i < requestedHashes.length / Resource.MAPHASH_LEN; i++) {
      const mapHash = requestedHashes.subarray(
        i * Resource.MAPHASH_LEN,
        (i + 1) * Resource.MAPHASH_LEN
      );
      mapHashes.push(mapHash);
    }

    // Find matching parts within search scope
    const searchScope = this.parts.slice(searchStart, searchEnd) as OutgoingResourcePart[];
    const requestedParts = searchScope.filter((part: OutgoingResourcePart) => 
      mapHashes.some(hash => hash.equals(part.mapHash))
    );

    // Send each requested part
    for (const part of requestedParts) {
      try {
        if (!part.sent) {
          // First time sending this part
          part.send().catch((e: Error) => {
            rnsLog(`Error while sending resource part: ${e.message}`, LogLevel.ERROR);
          });
          this.sentParts++;
        } else {
          // Retransmit previously sent part
          part.resend().catch((e: Error) => {
            rnsLog(`Error while resending resource part: ${e.message}`, LogLevel.ERROR);
          });
        }

        this.lastActivity = Date.now() / 1000;
        this.lastPartSent = this.lastActivity;

      } catch (e) {
        rnsLog(`Resource could not send parts, cancelling transfer! ${(e as Error).message}`, LogLevel.ERROR);
        this.cancel();
        return;
      }
    }

    if (wantsMoreHashmap) {
      // Receiver needs more hashmap entries - they've caught up to what they have
      // Extract last known map hash from request to determine receiver's position
      const lastMapHash = requestData.subarray(1, Resource.MAPHASH_LEN + 1);

      // Find which part corresponds to the last map hash receiver has
      let partIndex = this.receiverMinConsecutiveHeight;
      const hmSearchStart = partIndex;
      const hmSearchEnd = this.receiverMinConsecutiveHeight + ResourceAdvertisement.COLLISION_GUARD_SIZE;
      
      for (const part of this.parts.slice(hmSearchStart, hmSearchEnd) as OutgoingResourcePart[]) {
        partIndex++;
        if (part.mapHash.equals(lastMapHash)) {
          break; // Found receiver's position
        }
      }

      // Update minimum consecutive height to avoid re-scanning old parts
      this.receiverMinConsecutiveHeight = Math.max(partIndex - 1 - Resource.WINDOW_MAX, 0);

      // Validate that partIndex aligns with segment boundary
      if (partIndex % ResourceAdvertisement.HASHMAP_MAX_LEN !== 0) {
        // Receiver is requesting from middle of segment - protocol error
        rnsLog('Resource sequencing error, cancelling transfer!', LogLevel.ERROR);
        this.cancel();
        return;
      } else {
        // Calculate which hashmap segment to send
        const segment = Math.floor(partIndex / ResourceAdvertisement.HASHMAP_MAX_LEN);

        // Build hashmap for this segment
        const hashmapStart = segment * ResourceAdvertisement.HASHMAP_MAX_LEN;
        const hashmapEnd = Math.min((segment + 1) * ResourceAdvertisement.HASHMAP_MAX_LEN, this.parts.length);

        let hashmap = Buffer.alloc(0);
        for (let i = hashmapStart; i < hashmapEnd; i++) {
          // Concatenate all map hashes for parts in this segment
          hashmap = Buffer.concat([
            hashmap,
            this.hashmap![i] !== undefined 
              ? this.hashmap![i] as Buffer
              : Buffer.alloc(Resource.MAPHASH_LEN)
          ]);
        }

        // Package hashmap update: [resource_hash][msgpack([segment_index, hashmap_bytes])]
        const hmu = Buffer.concat([
          this.hash!,
          Buffer.from(encode([segment, hashmap]))
        ]);
        if (!this.link) {
          throw new Error('Cannot send HMU packet: link is undefined');
        }
        const hmuPacket = new Packet(this.link, hmu, undefined, PacketContext.RESOURCE_HMU);

        try {
          hmuPacket.send().catch((e: Error) => {
            rnsLog(`Could not send resource HMU packet, cancelling resource: ${e.message}`, LogLevel.ERROR);
            this.cancel();
          });
          this.lastActivity = Date.now() / 1000;
        } catch (e) {
          rnsLog(`Could not send resource HMU packet, cancelling resource: ${(e as Error).message}`, LogLevel.ERROR);
          this.cancel();
          return;
        }
      }
    }

    if (this.sentParts === this.parts.length) {
      this.status = ResourceStatus.AWAITING_PROOF;
      this.retriesLeft = 3;
    }

    if (this.progressCallback) {
      try {
        this.progressCallback(this);
      } catch (e) {
        rnsLog(`Error while executing progress callback from ${this}. The contained exception was: ${(e as Error).message}`, LogLevel.ERROR);
      }
    }
  }

  /**
   * Cancels transferring the resource. For initiators, sends a cancel packet to notify the remote peer.
   * @returns {void}
   */
  cancel(): void {
    if (this.status < ResourceStatus.COMPLETE) {
      this.status = ResourceStatus.FAILED;
      
      if (this.initiator) {
        if (this.link && (this.link as any).status === LinkState.ACTIVE) {
          try {
            const cancelPacket = new Packet(this.link, this.hash!, undefined, PacketContext.RESOURCE_ICL);
            cancelPacket.send().catch((e: Error) => {
              rnsLog(`Could not send resource cancel packet, the contained exception was: ${e.message}`, LogLevel.ERROR);
            });
          } catch (e) {
            rnsLog(`Could not send resource cancel packet, the contained exception was: ${(e as Error).message}`, LogLevel.ERROR);
          }
        }
        this.link?.cancelOutgoingResource(this);
      } else {
        this.link?.cancelIncomingResource(this);
      }
      
      if (this.callback) {
        try {
          this.link?.resourceConcluded(this);
          this.callback(this);
        } catch (e) {
          rnsLog(`Error while executing callbacks on resource cancel from ${this}. The contained exception was: ${(e as Error).message}`, LogLevel.ERROR);
        }
      }
    }
  }

  _rejected(): void {
    if (this.status < ResourceStatus.COMPLETE) {
      if (this.initiator) {
        this.status = ResourceStatus.REJECTED;
        this.link?.cancelOutgoingResource(this);
        if (this.callback) {
          try {
            this.link?.resourceConcluded(this);
            this.callback(this);
          } catch (e) {
            rnsLog(`Error while executing callbacks on resource reject from ${this}. The contained exception was: ${(e as Error).message}`, LogLevel.ERROR);
          }
        }
      }
    }
  }

  /**
   * Sets the callback function to be called when the resource transfer concludes.
   * @param {Function} callback - The callback function with signature callback(resource)
   * @returns {void}
   */
  setCallback(callback: (resource: Resource) => void): void {
    this.callback = callback;
  }

  /**
   * Sets the progress callback function to be called when the resource transfer progress is updated.
   * @param {Function} callback - The callback function with signature callback(resource)
   * @returns {void}
   */
  setProgressCallback(callback: (resource: Resource) => void): void {
    this.progressCallback = callback;
  }

  /**
   * Gets the current progress of the resource transfer.
   * @returns {number} The current progress as a float between 0.0 and 1.0
   */
  getProgress(): number {
    if (this.status === ResourceStatus.COMPLETE && this.segmentIndex === this.totalSegments) {
      return 1.0;
    }
    
    if (this.initiator) {
      // Calculate progress for sender side
      if (!this.split) {
        // Single segment - progress is straightforward
        this.processedParts = this.sentParts;
        this.progressTotalParts = this.totalParts ?? 0;
      } else {
        // Multi-segment transfer - normalize progress across all segments
        const processedSegments = this.segmentIndex - 1; // Completed segments
        
        const currentSegmentParts = this.totalParts || 0;
        const maxPartsPerSegment = Math.ceil(Resource.MAX_EFFICIENT_SIZE / this.sdu);
        
        // Parts from all completed segments
        const previouslyProcessedParts = processedSegments * maxPartsPerSegment;
        
        // Normalize current segment's progress if it's smaller than max
        let currentSegmentFactor: number;
        if (currentSegmentParts < maxPartsPerSegment) {
          // Scale up small segment progress to match standard segment size
          currentSegmentFactor = maxPartsPerSegment / currentSegmentParts;
        } else {
          currentSegmentFactor = 1;
        }
        
        // Total progress = completed segments + scaled current segment progress
        this.processedParts = previouslyProcessedParts + this.sentParts * currentSegmentFactor;
        this.progressTotalParts = this.totalSegments * maxPartsPerSegment;
      }
    } else {
      // Calculate progress for receiver side
      if (!this.split) {
        // Single segment - progress is straightforward
        this.processedParts = this.receivedCount;
        this.progressTotalParts = this.totalParts ?? 0;
      } else {
        // Multi-segment transfer - normalize progress across all segments
        const processedSegments = this.segmentIndex - 1; // Completed segments
        
        const currentSegmentParts = this.totalParts ?? 0;
        const maxPartsPerSegment = Math.ceil(Resource.MAX_EFFICIENT_SIZE / this.sdu);
        
        const previouslyProcessedParts = processedSegments * maxPartsPerSegment;
        
        let currentSegmentFactor: number;
        if (currentSegmentParts < maxPartsPerSegment) {
          currentSegmentFactor = maxPartsPerSegment / currentSegmentParts;
        } else {
          currentSegmentFactor = 1;
        }
        
        this.processedParts = previouslyProcessedParts + this.receivedCount * currentSegmentFactor;
        this.progressTotalParts = this.totalSegments * maxPartsPerSegment;
      }
    }
    
    const progress = Math.min(1.0, this.processedParts / this.progressTotalParts);
    return progress;
  }

  /**
   * Gets the progress of the current segment.
   * @returns {number} The segment progress as a float between 0.0 and 1.0
   */
  getSegmentProgress(): number {
    if (this.status === ResourceStatus.COMPLETE && this.segmentIndex === this.totalSegments) {
      return 1.0;
    }
    const processedParts = this.initiator ? this.sentParts : this.receivedCount;
    return Math.min(1.0, processedParts / (this.totalParts || 1));
  }

  /**
   * Gets the number of bytes needed to transfer the resource.
   * @returns {number} The transfer size in bytes
   */
  getTransferSize(): number {
    return this.size ?? 0;
  }

  /**
   * Gets the total data size of the resource.
   * @returns {number} The total uncompressed data size in bytes
   */
  getDataSize(): number {
    return this.totalSize ?? 0;
  }

  /**
   * Gets the number of parts the resource will be transferred in.
   * @returns {number} The total number of parts
   */
  getParts(): number {
    return this.totalParts ?? 0;
  }

  /**
   * Gets the number of segments the resource is divided into.
   * @returns {number} The total number of segments
   */
  getSegments(): number {
    return this.totalSegments;
  }

  getHash(): Buffer | undefined {
    return this.hash;
  }

  isCompressed(): boolean {
    return this.compressed;
  }

  toString(): string {
    const hashStr = this.hash?.toString('hex') ?? '';
    const linkStr = this.link?.linkId?.toString('hex') ?? '';
    return `<${hashStr}/${linkStr}>`;
  }

  private sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}

export class ResourceAdvertisement {
  static readonly OVERHEAD = 134; // Overhead bytes in advertisement packet
  static readonly HASHMAP_MAX_LEN = Math.floor((LINK_MDU - ResourceAdvertisement.OVERHEAD) / Resource.MAPHASH_LEN); // Max hashmap entries per packet
  static readonly COLLISION_GUARD_SIZE = 2 * Resource.WINDOW_MAX + ResourceAdvertisement.HASHMAP_MAX_LEN; // Size for collision detection

  t?: number;  // Transfer size in bytes (encrypted, possibly compressed)
  d?: number;  // Data size in bytes (uncompressed, with metadata)
  n?: number;  // Number of parts in the transfer
  h?: Buffer;  // Resource hash (SHA-256)
  r?: Buffer;  // Random hash for collision avoidance
  o?: Buffer;  // Original hash (first segment in multi-segment transfers)
  m?: Buffer;  // Hashmap data (concatenated 4-byte hashes)
  f?: number;  // Flags byte (bit-packed: x|p|u|s|c|e)
  i?: number;  // Segment index (1-based)
  l?: number;  // Total segments
  q?: Buffer;  // Request ID for request/response pattern
  c?: boolean; // Compressed flag (extracted from flags byte)
  e?: boolean; // Encrypted flag (extracted from flags byte)
  s?: boolean; // Split flag (extracted from flags byte)
  x?: boolean; // Has metadata flag (extracted from flags byte)
  u?: boolean; // Is request flag (extracted from flags byte)
  p?: boolean; // Is response flag (extracted from flags byte)
  link?: any;  // Associated link instance

  /**
   * Checks if an advertisement packet is a resource request.
   * @param {any} advertisement_packet - The advertisement packet to check
   * @returns {boolean} True if the packet is a resource request
   */
  static isRequest(advertisement_packet: any): boolean {
    const adv = ResourceAdvertisement.unpack(advertisement_packet.plaintext);
    return adv.q !== undefined && adv.u === true;
  }

  /**
   * Checks if an advertisement packet is a resource response.
   * @param {any} advertisement_packet - The advertisement packet to check
   * @returns {boolean} True if the packet is a resource response
   */
  static isResponse(advertisement_packet: any): boolean {
    const adv = ResourceAdvertisement.unpack(advertisement_packet.plaintext);
    return adv.q !== undefined && adv.p === true;
  }

  /**
   * Extracts the request ID from an advertisement packet.
   * @param {any} advertisement_packet - The advertisement packet
   * @returns {Buffer|undefined} The request ID if present
   */
  static readRequestId(advertisement_packet: any): Buffer | undefined {
    const adv = ResourceAdvertisement.unpack(advertisement_packet.plaintext);
    return adv.q;
  }

  /**
   * Extracts the transfer size from an advertisement packet.
   * @param {any} advertisement_packet - The advertisement packet
   * @returns {number|undefined} The transfer size in bytes
   */
  static readTransferSize(advertisement_packet: any): number | undefined {
    const adv = ResourceAdvertisement.unpack(advertisement_packet.plaintext);
    return adv.t;
  }

  /**
   * Extracts the data size from an advertisement packet.
   * @param {any} advertisement_packet - The advertisement packet
   * @returns {number|undefined} The total uncompressed data size in bytes
   */
  static readSize(advertisement_packet: any): number | undefined {
    const adv = ResourceAdvertisement.unpack(advertisement_packet.plaintext);
    return adv.d;
  }

  /**
   * Gets the transfer size from this advertisement.
   * @returns {number|undefined} The transfer size in bytes
   */
  getTransferSize(): number | undefined {
    return this.t;
  }

  /**
   * Gets the data size from this advertisement.
   * @returns {number|undefined} The total uncompressed data size in bytes
   */
  getDataSize(): number | undefined {
    return this.d;
  }

  /**
   * Gets the number of parts from this advertisement.
   * @returns {number|undefined} The total number of parts
   */
  getParts(): number | undefined {
    return this.n;
  }

  /**
   * Gets the number of segments from this advertisement.
   * @returns {number|undefined} The total number of segments
   */
  getSegments(): number | undefined {
    return this.l;
  }

  /**
   * Gets the resource hash from this advertisement.
   * @returns {Buffer|undefined} The resource hash
   */
  getHash(): Buffer | undefined {
    return this.h;
  }

  /**
   * Checks if the advertised resource is compressed.
   * @returns {boolean} True if the resource is compressed
   */
  isCompressed(): boolean {
    return this.c ?? false;
  }

  /**
   * Checks if the advertised resource has metadata.
   * @returns {boolean} True if the resource has metadata
   */
  hasMetadata(): boolean {
    return this.x ?? false;
  }

  /**
   * Gets the associated link for this advertisement.
   * @returns {any} The associated link instance
   */
  getLink(): any {
    return this.link;
  }

  constructor(resource?: Resource, _request_id?: Buffer, _is_response: boolean = false) {
    if (resource) {
      this.t = resource.size;
      this.d = resource.totalSize;
      this.n = resource.parts.length;
      this.h = resource.hash;
      this.r = resource.randomHash;
      this.o = resource.originalHash;
      this.m = resource.hashmap ? Buffer.concat(resource.hashmap as Buffer[]) : Buffer.alloc(0);
      this.c = resource.compressed;
      this.e = resource.encrypted;
      this.s = resource.split;
      this.x = resource.hasMetadata;
      this.i = resource.segmentIndex;
      this.l = resource.totalSegments ?? 0;
      this.q = resource.requestId;
      this.u = false;
      this.p = false;

      if (this.q) {
        if (!resource.isResponse) {
          this.u = true;
        } else {
          this.p = true;
        }
      }

      // Build flags
      this.f = 0x00 |
        ((this.x ? 1 : 0) << 5) |
        ((this.p ? 1 : 0) << 4) |
        ((this.u ? 1 : 0) << 3) |
        ((this.s ? 1 : 0) << 2) |
        ((this.c ? 1 : 0) << 1) |
        (this.e ? 1 : 0);
    }
  }

  /**
   * Packs the advertisement into a binary format for transmission.
   * @param {number} [segment=0] - The segment index to pack
   * @returns {Buffer} The packed advertisement data
   */
  pack(segment: number = 0): Buffer {
    const hashmap_start = segment * ResourceAdvertisement.HASHMAP_MAX_LEN;
    const hashmap_end = Math.min((segment + 1) * ResourceAdvertisement.HASHMAP_MAX_LEN, this.n ?? 0);
    
    const hashmap = this.m?.subarray(
      hashmap_start * Resource.MAPHASH_LEN,
      hashmap_end * Resource.MAPHASH_LEN
    ) ?? Buffer.alloc(0);

    const dictionary = {
      t: this.t,
      d: this.d,
      n: this.n,
      h: this.h,
      r: this.r,
      o: this.o,
      i: this.i,
      l: this.l,
      q: this.q,
      f: this.f,
      m: hashmap
    };

    return Buffer.from(encode(dictionary));
  }

  /**
   * Unpacks binary advertisement data into a ResourceAdvertisement instance.
   * @param {Buffer} data - The packed advertisement data
   * @returns {ResourceAdvertisement} The unpacked advertisement
   */
  static unpack(data: Buffer): ResourceAdvertisement {
    const dictionary = decode(data) as any;
    
    const adv = new ResourceAdvertisement();
    adv.t = dictionary.t;
    adv.d = dictionary.d;
    adv.n = dictionary.n;
    adv.h = dictionary.h;
    adv.r = dictionary.r;
    adv.o = dictionary.o;
    adv.m = dictionary.m;
    adv.f = dictionary.f;
    adv.i = dictionary.i;
    adv.l = dictionary.l;
    adv.q = dictionary.q;
    adv.e = (adv.f! & 0x01) === 0x01;
    adv.c = ((adv.f! >> 1) & 0x01) === 0x01;
    adv.s = ((adv.f! >> 2) & 0x01) === 0x01;
    adv.u = ((adv.f! >> 3) & 0x01) === 0x01;
    adv.p = ((adv.f! >> 4) & 0x01) === 0x01;
    adv.x = ((adv.f! >> 5) & 0x01) === 0x01;

    return adv;
  }
}