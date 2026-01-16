import * as fs from 'fs';
import * as path from 'path';
import * as msgpack from '@msgpack/msgpack';
import { Packet, PacketContext, PacketType } from './Packet';
import type { Link } from './Link';
import { LinkState } from './Link';
import { Identity } from './Identity';
import { TRUNCATED_HASH_BYTES } from './Constants';
import { rnsLog, LogLevel } from './RNS';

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


/**
 * The Resource class allows transferring arbitrary amounts
 * of data over a link. It will automatically handle sequencing,
 * compression, coordination and checksumming.
 */

/** Resource part for outgoing transfers - Packet with map_hash */
interface OutgoingResourcePart extends Packet {
  mapHash: Buffer;
}

/** Resource part for incoming transfers - null or Buffer data */
type IncomingResourcePart = Buffer | null;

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
  static readonly AUTO_COMPRESS_MAX_SIZE = 64 * 1024 * 1024;
  static readonly HASHMAP_IS_EXHAUSTED = 0xff;
  static readonly HASHMAP_IS_NOT_EXHAUSTED = 0x00;
  static readonly MAPHASH_LEN = 4;
  static readonly MAX_ADV_RETRIES = 4;
  static readonly MAX_EFFICIENT_SIZE = 1 * 1024 * 1024 - 1;
  static readonly MAX_RETRIES = 16;
  static readonly METADATA_MAX_SIZE = 16 * 1024 * 1024 - 1;
  static readonly PART_TIMEOUT_FACTOR = 4;
  static readonly PART_TIMEOUT_FACTOR_AFTER_RTT = 2;
  static readonly PER_RETRY_DELAY = 0.5;
  static readonly PROCESSING_GRACE = 1.0;
  static readonly PROOF_TIMEOUT_FACTOR = 3;
  static readonly RANDOM_HASH_SIZE = 4;
  static readonly RATE_FAST = (50 * 1000) / 8;
  static readonly RATE_VERY_SLOW = (2 * 1000) / 8;
  static readonly RESPONSE_MAX_GRACE_TIME = 10;
  static readonly RETRY_GRACE_TIME = 0.25;
  static readonly SDU = 465; // RNS.Packet.MDU equivalent
  static readonly SENDER_GRACE_TIME = 10.0;
  static readonly VERY_SLOW_RATE_THRESHOLD = 2;
  static readonly WATCHDOG_MAX_SLEEP = 1;
  static readonly WINDOW = 4;
  static readonly WINDOW_FLEXIBILITY = 4;
  static readonly WINDOW_MAX_FAST = 75;
  static readonly WINDOW_MAX = Resource.WINDOW_MAX_FAST;
  static readonly WINDOW_MAX_SLOW = 10;
  static readonly FAST_RATE_THRESHOLD = Resource.WINDOW_MAX_SLOW - Resource.WINDOW - 2;
  static readonly WINDOW_MAX_VERY_SLOW = 4;
  static readonly WINDOW_MIN = 2;

  // Instance properties
  status: number;
  link?: Link;
  sdu: number;
  size?: number;
  totalSize?: number;
  uncompressedSize?: number;
  hash?: Buffer;
  originalHash?: Buffer;
  randomHash?: Buffer;
  truncatedHash?: Buffer;
  encrypted: boolean = false;
  compressed: boolean = false;
  split: boolean = false;
  hasMetadata: boolean = false;
  metadata?: Buffer;
  metadataSize: number = 0;
  segmentIndex: number = 1;
  totalSegments: number = 1;
  initiator: boolean = false;
  callback?: (resource: Resource) => void;
  progressCallback?: (resource: Resource) => void;
  maxRetries: number = Resource.MAX_RETRIES;
  maxAdvRetries: number = Resource.MAX_ADV_RETRIES;
  retriesLeft: number = Resource.MAX_RETRIES;
  timeoutFactor: number = 3;
  partTimeoutFactor: number = Resource.PART_TIMEOUT_FACTOR;
  senderGraceTime: number = Resource.SENDER_GRACE_TIME;
  timeout: number;
  requestId?: Buffer;
  isResponse?: boolean;
  autoCompress: boolean;
  autoCompressLimit: number;
  autoCompressOption: boolean | number;
  
  // Data compression
  uncompressedData?: Buffer;
  compressedData?: Buffer;
  compressedSize?: number;
  
  // Transfer state
  parts: Array<OutgoingResourcePart | IncomingResourcePart> = [];
  totalParts?: number;
  receivedCount: number = 0;
  outstandingParts: number = 0;
  sentParts: number = 0;
  window: number = Resource.WINDOW;
  windowMax: number = Resource.WINDOW_MAX_SLOW;
  windowMin: number = Resource.WINDOW_MIN;
  windowFlexibility: number = Resource.WINDOW_FLEXIBILITY;
  lastActivity: number;
  startedTransferring?: number;
  
  // Timing and rate tracking
  rtt?: number;
  rttRxdBytes: number = 0;
  reqSent: number = 0;
  reqResp?: number;
  reqSentBytes: number = 0;
  reqRespRttRate: number = 0;
  rttRxdBytesAtPartReq: number = 0;
  reqDataRttRate: number = 0;
  eifr?: number;
  previousEifr?: number;
  fastRateRounds: number = 0;
  verySlowRateRounds: number = 0;
  
  // Hashmap state
  hashmap?: Buffer[];
  hashmapRaw?: Buffer;
  hashmapHeight: number = 0;
  waitingForHmu: boolean = false;
  hmuRetryOk: boolean = false;
  receivingPart: boolean = false;
  consecutiveCompletedHeight: number = -1;
  receiverMinConsecutiveHeight: number = 0;
  
  // File handling
  storagepath?: string;
  metaStoragepath?: string;
  inputFile?: fs.ReadStream;
  file?: fs.WriteStream;
  data?: Buffer | fs.ReadStream;
  
  // Verification
  expectedProof?: Buffer;
  
  // Synchronization
  assemblyLock: boolean = false;
  receiveLock: boolean = false;
  watchdogLock: boolean = false;
  preparingNextSegment: boolean = false;
  nextSegment?: Resource;
  private __watchdog_job_id: number = 0;
  
  // Request tracking
  reqHashlist: Buffer[] = [];
  
  // Advertisement
  advertisementPacket?: any;
  advSent?: number;
  lastPartSent?: number;
  flags?: number;
  
  // Progress tracking
  processedParts: number = 0;
  progressTotalParts: number = 0;

  static reject(advertisementPacket: any): void {
    try {
      const adv = ResourceAdvertisement.unpack(advertisementPacket.plaintext);
      const resourceHash = adv.h!;
      const rejectPacket = new Packet(advertisementPacket.link, resourceHash, PacketType.DATA, PacketContext.RESOURCE_RCL);
      rejectPacket.send().catch((e: Error) => {
        rnsLog(`Error while sending resource reject packet: ${e.message}`, LogLevel.ERROR);
      });
    } catch (e) {
      rnsLog(`An error occurred while rejecting advertised resource: ${(e as Error).message}`, LogLevel.ERROR);
    }
  }

  static accept(
    advertisementPacket: any,
    callback?: (resource: Resource) => void,
    progressCallback?: (resource: Resource) => void,
    requestId?: Buffer
  ): Resource | null {
    try {
      const adv = ResourceAdvertisement.unpack(advertisementPacket.plaintext);
      
      const resource = new Resource(undefined, advertisementPacket.link, { requestId });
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
      resource.parts = new Array(resource.totalParts).fill(null);
      resource.window = Resource.WINDOW;
      resource.windowMax = Resource.WINDOW_MAX_SLOW;
      resource.windowMin = Resource.WINDOW_MIN;
      resource.windowFlexibility = Resource.WINDOW_FLEXIBILITY;
      resource.startedTransferring = resource.lastActivity;
      
      // Set storage paths (adjust for your file system)
      const resourcesPath = './resources'; // Replace with actual path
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
      
      resource.hashmap = new Array(resource.totalParts).fill(null);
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
        resource.watchdogJob();
        return resource;
      } else {
        console.log(`Ignoring resource advertisement for ${resource.hash?.toString('hex')}, resource already transferring`);
        return null;
      }
    } catch (e) {
      console.log('Could not decode resource advertisement, dropping resource');
      return null;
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
      metadata = null,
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
    if (data !== undefined && data !== null) {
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

    this.sdu = this.link?.mtu ? this.link.mtu - 100 : Resource.SDU;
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
    if (metadata !== null) {
      const packed_metadata = msgpack.encode(metadata);
      const metadata_size = packed_metadata.length;
      
      if (metadata_size > Resource.METADATA_MAX_SIZE) {
        throw new Error('Resource metadata size exceeded');
      }
      
      const sizeBuffer = Buffer.alloc(3);
      sizeBuffer.writeUIntBE(metadata_size, 0, 3);
      this.metadata = Buffer.concat([sizeBuffer, packed_metadata]);
      this.metadataSize = this.metadata.length;
      this.hasMetadata = true;
    } else {
      this.metadata = Buffer.alloc(0);
      if (sentMetadataSize > 0) this.hasMetadata = true;
    }

    // Process data and determine if splitting is needed
    if (data !== undefined && data !== null) {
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
    if (data !== undefined && data !== null && Buffer.isBuffer(data)) {
      this.initiator = true;
      this.callback = callback;
      this.uncompressedData = data;

      const compressionBegan = Date.now();
      if (this.autoCompress && dataSize! <= this.autoCompressLimit) {
        console.log('Compressing resource data...');
        // TODO: Implement bz2 compression - for now using uncompressed
        // this.compressedData = bz2.compress(this.uncompressedData);
        this.compressedData = this.uncompressedData;
        console.log(`Compression completed in ${((Date.now() - compressionBegan) / 1000).toFixed(3)} seconds`);
      } else {
        this.compressedData = this.uncompressedData;
      }

      this.uncompressedSize = this.uncompressedData.length;
      this.compressedSize = this.compressedData.length;

      if (this.compressedSize < this.uncompressedSize && autoCompress) {
        const savedBytes = this.uncompressedSize - this.compressedSize;
        console.log(`Compression saved ${savedBytes} bytes, sending compressed`);

        this.data = Buffer.concat([
          Buffer.alloc(0), // Will be replaced with random hash from Identity
          this.compressedData
        ]);
        // TODO: Get random hash from Identity.get_random_hash()
        const randomHash = Buffer.alloc(Resource.RANDOM_HASH_SIZE);
        this.data = Buffer.concat([randomHash, this.compressedData]);

        this.compressed = true;
      } else {
        // TODO: Get random hash from Identity.get_random_hash()
        const randomHash = Buffer.alloc(Resource.RANDOM_HASH_SIZE);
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
      const encryptedData = this.link.encrypt(data as Buffer);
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
        this.randomHash = Identity.getRandomHash().subarray(0, Resource.RANDOM_HASH_SIZE);
        // TODO: Get full_hash from Identity.full_hash()
        this.hash = Identity.fullHash(Buffer.concat([data, this.randomHash]));
        this.expectedProof = Buffer.from(this.hash);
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

  isComplete() {
    return this.status === ResourceStatus.COMPLETE;
  }

  hashmapUpdatePacket(plaintext: Buffer): void {
    if (this.status !== ResourceStatus.FAILED) {
      this.lastActivity = Date.now() / 1000;
      this.retriesLeft = this.maxRetries;
      
      const hashLength = 32; // Identity.HASHLENGTH / 8
      const update = msgpack.decode(plaintext.subarray(hashLength)) as any[];
      this.hashmapUpdate(update[0], update[1]);
    }
  }

  hashmapUpdate(segment: number, hashmap: Buffer): void {
    if (this.status !== ResourceStatus.FAILED) {
      this.status = ResourceStatus.TRANSFERRING;
      const seg_len = ResourceAdvertisement.HASHMAP_MAX_LEN;
      const hashes = Math.floor(hashmap.length / Resource.MAPHASH_LEN);
      
      for (let i = 0; i < hashes; i++) {
        const idx = i + segment * seg_len;
        if (this.hashmap![idx] === null) {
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

  getMapHash(_data: Buffer): Buffer {
    // Implement hash function
    // return full_hash(data + this.random_hash).slice(0, Resource.MAPHASH_LEN)
    return Buffer.alloc(Resource.MAPHASH_LEN);
  }

  advertise(): void {
    setTimeout(() => this.__advertise_job(), 0);
    
    if (this.segmentIndex < this.totalSegments) {
      setTimeout(() => this.__prepare_next_segment(), 0);
    }
  }

  private __advertise_job(): void {
    // Implementation would create and send advertisement packet
  }

  private __prepare_next_segment(): void {
    console.log(`Preparing segment ${this.segmentIndex + 1} of ${this.totalSegments}`);
    this.preparingNextSegment = true;
    // Create next segment resource
  }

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

  watchdogJob(): void {
    setTimeout(() => this.__watchdog_job(), 0);
  }

  private async __watchdog_job(): Promise<void> {
    this.__watchdog_job_id++;
    const this_job_id = this.__watchdog_job_id;
    
    while (this.status < ResourceStatus.ASSEMBLING && this_job_id === this.__watchdog_job_id) {
      while (this.watchdogLock) {
        await this.sleep(25);
      }
      
      // Watchdog logic implementation
      await this.sleep(Math.min(1000, Resource.WATCHDOG_MAX_SLEEP * 1000));
    }
  }

  async assemble(): Promise<void> {
    if (this.status === ResourceStatus.FAILED) return;
    
    try {
      this.status = ResourceStatus.ASSEMBLING;
      const assembledData = Buffer.concat(this.parts as Buffer[]);
      
      // Decrypt, decompress, and save
      // Implementation details would go here
      this.data = assembledData;
      
      this.status = ResourceStatus.COMPLETE;
      this.prove();
    } catch (e) {
      rnsLog(`Error while assembling received resource: ${(e as Error).message}`, LogLevel.ERROR);
      this.status = ResourceStatus.CORRUPT;
    }
    
    this.link?.resourceConcluded(this);
  }

  prove(): void {
    if (this.status === ResourceStatus.FAILED) return;
    
    try {
      // Create and send proof packet
    } catch (e) {
      rnsLog(`Could not send proof packet, cancelling resource: ${(e as Error).message}`, LogLevel.ERROR);
      this.cancel();
    }
  }

  validateProof(proof_data: Buffer): void {
    if (this.status === ResourceStatus.FAILED) return;
    
    const hashLength = 32; // Identity.HASHLENGTH / 8
    if (proof_data.length === hashLength * 2) {
      const proof = proof_data.subarray(hashLength);
      if (proof.equals(this.expectedProof!)) {
        this.status = ResourceStatus.COMPLETE;
        this.link?.resourceConcluded(this);
        
        if (this.segmentIndex === this.totalSegments) {
          this.callback?.(this);
          this.inputFile?.close();
        } else {
          // Handle next segment
        }
      }
    }
  }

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

      if (this.reqResp === undefined) {
        this.reqResp = this.lastActivity;
        const rtt = this.reqResp - this.reqSent;
        
        this.partTimeoutFactor = Resource.PART_TIMEOUT_FACTOR_AFTER_RTT;
        if (this.rtt === undefined) {
          this.rtt = this.link?.rtt;
          this.watchdogJob();
        } else if (rtt < this.rtt) {
          this.rtt = Math.max(this.rtt - this.rtt * 0.05, rtt);
        } else if (rtt > this.rtt) {
          this.rtt = Math.min(this.rtt + this.rtt * 0.05, rtt);
        }

        if (rtt > 0) {
          const reqRespCost = (packet.raw?.length ?? 0) + this.reqSentBytes;
          this.reqRespRttRate = reqRespCost / rtt;

          if (this.reqRespRttRate > Resource.RATE_FAST && this.fastRateRounds < Resource.FAST_RATE_THRESHOLD) {
            this.fastRateRounds += 1;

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
            if (this.parts[i] === null) {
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
              while (cp < this.parts.length && this.parts[cp] !== null) {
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
            const rtt = Date.now() / 1000 - this.reqSent;
            const reqTransferred = this.rttRxdBytes - this.rttRxdBytesAtPartReq;

            if (rtt !== 0) {
              this.reqDataRttRate = reqTransferred / rtt;
              this.updateEifr();
              this.rttRxdBytesAtPartReq = this.rttRxdBytes;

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

  // Called on incoming resource to send a request for more data
  async requestNext(): Promise<void> {
    // Wait for receiving_part to complete without blocking
    while (this.receivingPart) {
      await new Promise(resolve => setTimeout(resolve, 1));
    }
    
    if (this.status === ResourceStatus.FAILED) return;
    
    if (!this.waitingForHmu) {
      this.outstandingParts = 0;
      let hashmapExhausted = Resource.HASHMAP_IS_NOT_EXHAUSTED;
      let requestedHashes = Buffer.alloc(0);
      
      let i = 0;
      let pn = this.consecutiveCompletedHeight + 1;
      const searchStart = pn;
      const searchSize = this.window;
      
      for (const part of this.parts.slice(searchStart, searchStart + searchSize)) {
        if (part === null) {
          const partHash = this.hashmap![pn];
          if (partHash !== null && partHash !== undefined) {
            requestedHashes = Buffer.concat([requestedHashes, partHash]);
            this.outstandingParts++;
            i++;
          } else {
            hashmapExhausted = Resource.HASHMAP_IS_EXHAUSTED;
          }
        }
        
        pn++;
        if (i >= this.window || hashmapExhausted === Resource.HASHMAP_IS_EXHAUSTED) {
          break;
        }
      }
      
      let hmuPart = Buffer.from([hashmapExhausted]);
      if (hashmapExhausted === Resource.HASHMAP_IS_EXHAUSTED) {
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

  // Called on outgoing resource to make it send more data
  request(requestData: Buffer): void {
    if (this.status === ResourceStatus.FAILED) return;

    const rtt = Date.now() / 1000 - (this.advSent ?? 0);
    if (this.rtt === undefined) {
      this.rtt = rtt;
    }

    if (this.status !== ResourceStatus.TRANSFERRING) {
      this.status = ResourceStatus.TRANSFERRING;
      this.watchdogJob();
    }

    this.retriesLeft = this.maxRetries;

    const wantsMoreHashmap = requestData[0] === Resource.HASHMAP_IS_EXHAUSTED;
    const pad = wantsMoreHashmap ? 1 + Resource.MAPHASH_LEN : 1;

    const hashLength = 32; // Identity.HASHLENGTH / 8
    const requestedHashes = requestData.subarray(pad + hashLength);

    // Define the search scope
    const searchStart = this.receiverMinConsecutiveHeight;
    const searchEnd = this.receiverMinConsecutiveHeight + ResourceAdvertisement.COLLISION_GUARD_SIZE;

    const mapHashes: Buffer[] = [];
    for (let i = 0; i < requestedHashes.length / Resource.MAPHASH_LEN; i++) {
      const mapHash = requestedHashes.subarray(
        i * Resource.MAPHASH_LEN,
        (i + 1) * Resource.MAPHASH_LEN
      );
      mapHashes.push(mapHash);
    }

    const searchScope = this.parts.slice(searchStart, searchEnd) as OutgoingResourcePart[];
    const requestedParts = searchScope.filter((part: OutgoingResourcePart) => 
      mapHashes.some(hash => hash.equals(part.mapHash))
    );

    for (const part of requestedParts) {
      try {
        if (!part.sent) {
          part.send();
          this.sentParts++;
        } else {
          part.resend();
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
      const lastMapHash = requestData.subarray(1, Resource.MAPHASH_LEN + 1);

      let partIndex = this.receiverMinConsecutiveHeight;
      const hmSearchStart = partIndex;
      const hmSearchEnd = this.receiverMinConsecutiveHeight + ResourceAdvertisement.COLLISION_GUARD_SIZE;
      
      for (const part of this.parts.slice(hmSearchStart, hmSearchEnd) as OutgoingResourcePart[]) {
        partIndex++;
        if (part.mapHash.equals(lastMapHash)) {
          break;
        }
      }

      this.receiverMinConsecutiveHeight = Math.max(partIndex - 1 - Resource.WINDOW_MAX, 0);

      if (partIndex % ResourceAdvertisement.HASHMAP_MAX_LEN !== 0) {
        rnsLog('Resource sequencing error, cancelling transfer!', LogLevel.ERROR);
        this.cancel();
        return;
      } else {
        const segment = Math.floor(partIndex / ResourceAdvertisement.HASHMAP_MAX_LEN);

        const hashmapStart = segment * ResourceAdvertisement.HASHMAP_MAX_LEN;
        const hashmapEnd = Math.min((segment + 1) * ResourceAdvertisement.HASHMAP_MAX_LEN, this.parts.length);

        let hashmap = Buffer.alloc(0);
        for (let i = hashmapStart; i < hashmapEnd; i++) {
          hashmap = Buffer.concat([
            hashmap,
            this.hashmap![i * Resource.MAPHASH_LEN] !== undefined 
              ? this.hashmap![i * Resource.MAPHASH_LEN] as Buffer
              : Buffer.alloc(Resource.MAPHASH_LEN)
          ]);
        }

        const hmu = Buffer.concat([
          this.hash!,
          Buffer.from(msgpack.encode([segment, hashmap]))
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

  setCallback(callback: (resource: Resource) => void): void {
    this.callback = callback;
  }

  setProgressCallback(callback: (resource: Resource) => void): void {
    this.progressCallback = callback;
  }

  getProgress(): number {
    if (this.status === ResourceStatus.COMPLETE && this.segmentIndex === this.totalSegments) {
      return 1.0;
    }
    
    if (this.initiator) {
      if (!this.split) {
        this.processedParts = this.sentParts;
        this.progressTotalParts = this.totalParts ?? 0;
      } else {
        const processedSegments = this.segmentIndex - 1;
        
        const currentSegmentParts = this.totalParts || 0;
        const maxPartsPerSegment = Math.ceil(Resource.MAX_EFFICIENT_SIZE / this.sdu);
        
        const previouslyProcessedParts = processedSegments * maxPartsPerSegment;
        
        let currentSegmentFactor: number;
        if (currentSegmentParts < maxPartsPerSegment) {
          currentSegmentFactor = maxPartsPerSegment / currentSegmentParts;
        } else {
          currentSegmentFactor = 1;
        }
        
        this.processedParts = previouslyProcessedParts + this.sentParts * currentSegmentFactor;
        this.progressTotalParts = this.totalSegments * maxPartsPerSegment;
      }
    } else {
      if (!this.split) {
        this.processedParts = this.receivedCount;
        this.progressTotalParts = this.totalParts ?? 0;
      } else {
        const processedSegments = this.segmentIndex - 1;
        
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

  getSegmentProgress(): number {
    if (this.status === ResourceStatus.COMPLETE && this.segmentIndex === this.totalSegments) {
      return 1.0;
    }
    const processedParts = this.initiator ? this.sentParts : this.receivedCount;
    return Math.min(1.0, processedParts / (this.totalParts || 1));
  }

  getTransferSize(): number {
    return this.size ?? 0;
  }

  getDataSize(): number {
    return this.totalSize ?? 0;
  }

  getParts(): number {
    return this.totalParts ?? 0;
  }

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
  static readonly OVERHEAD = 134;
  static readonly HASHMAP_MAX_LEN = Math.floor((465 - ResourceAdvertisement.OVERHEAD) / Resource.MAPHASH_LEN);
  static readonly COLLISION_GUARD_SIZE = 2 * Resource.WINDOW_MAX + ResourceAdvertisement.HASHMAP_MAX_LEN;

  t?: number;  // Transfer size
  d?: number;  // Data size
  n?: number;  // Number of parts
  h?: Buffer;  // Resource hash
  r?: Buffer;  // Random hash
  o?: Buffer;  // Original hash
  m?: Buffer;  // Hashmap
  f?: number;  // Flags
  i?: number;  // Segment index
  l?: number;  // Total segments
  q?: Buffer;  // Request ID
  c?: boolean; // Compressed
  e?: boolean; // Encrypted
  s?: boolean; // Split
  x?: boolean; // Has metadata
  u?: boolean; // Is request
  p?: boolean; // Is response
  link?: any;

  static isRequest(advertisement_packet: any): boolean {
    const adv = ResourceAdvertisement.unpack(advertisement_packet.plaintext);
    return adv.q !== undefined && adv.u === true;
  }

  static isResponse(advertisement_packet: any): boolean {
    const adv = ResourceAdvertisement.unpack(advertisement_packet.plaintext);
    return adv.q !== undefined && adv.p === true;
  }

  static readRequestId(advertisement_packet: any): Buffer | undefined {
    const adv = ResourceAdvertisement.unpack(advertisement_packet.plaintext);
    return adv.q;
  }

  static readTransferSize(advertisement_packet: any): number | undefined {
    const adv = ResourceAdvertisement.unpack(advertisement_packet.plaintext);
    return adv.t;
  }

  static readSize(advertisement_packet: any): number | undefined {
    const adv = ResourceAdvertisement.unpack(advertisement_packet.plaintext);
    return adv.d;
  }

  getTransferSize(): number | undefined {
    return this.t;
  }

  getDataSize(): number | undefined {
    return this.d;
  }

  getParts(): number | undefined {
    return this.n;
  }

  getSegments(): number | undefined {
    return this.l;
  }

  getHash(): Buffer | undefined {
    return this.h;
  }

  isCompressed(): boolean {
    return this.c ?? false;
  }

  hasMetadata(): boolean {
    return this.x ?? false;
  }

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

    return Buffer.from(msgpack.encode(dictionary));
  }

  static unpack(data: Buffer): ResourceAdvertisement {
    const dictionary = msgpack.decode(data) as any;
    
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