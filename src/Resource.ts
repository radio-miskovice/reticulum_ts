import * as fs from 'fs';
import * as path from 'path';
import * as msgpack from '@msgpack/msgpack';
import { Packet, PacketContext, PacketType } from './Packet';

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
  link: any;
  sdu: number;
  size?: number;
  totalSize?: number;
  uncompressedSize?: number;
  hash?: Buffer;
  originalHash?: Buffer;
  randomHash?: Buffer;
  truncatedHash?: Buffer;
  encrypted: boolean;
  compressed: boolean;
  split: boolean;
  hasMetadata: boolean;
  metadata?: Buffer;
  metadataSize: number;
  segmentIndex: number;
  totalSegments: number;
  initiator: boolean;
  callback?: (resource: Resource) => void;
  maxRetries: number;
  maxAdvRetries: number;
  retriesLeft: number;
  timeoutFactor: number;
  partTimeoutFactor: number;
  senderGraceTime: number;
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
  parts?: any[];
  totalParts?: number;
  receivedCount: number;
  outstandingParts: number;
  sentParts: number;
  window: number;
  windowMax: number;
  windowMin: number;
  windowFlexibility: number;
  lastActivity: number;
  startedTransferring?: number;
  
  // Timing and rate tracking
  rtt?: number;
  rttRxdBytes: number;
  reqSent: number;
  reqResp?: number;
  reqSentBytes: number;
  reqRespRttRate: number;
  rttRxdBytesAtPartReq: number;
  reqDataRttRate: number;
  eifr?: number;
  previousEifr?: number;
  fastRateRounds: number;
  verySlowRateRounds: number;
  
  // Hashmap state
  hashmap?: Buffer[];
  hashmapRaw?: Buffer;
  hashmapHeight: number;
  waitingForHmu: boolean;
  hmuRetryOk: boolean;
  receivingPart: boolean;
  consecutiveCompletedHeight: number;
  receiverMinConsecutiveHeight: number;
  
  // File handling
  storagepath?: string;
  metaStoragepath?: string;
  inputFile?: fs.ReadStream;
  file?: fs.WriteStream;
  data?: Buffer | fs.ReadStream;
  
  // Verification
  expectedProof?: Buffer;
  
  // Synchronization
  assemblyLock: boolean;
  receiveLock: boolean;
  watchdogLock: boolean;
  preparingNextSegment: boolean;
  nextSegment?: Resource;
  private __watchdog_job_id: number;
  
  // Request tracking
  reqHashlist: Buffer[];
  
  // Advertisement
  advertisementPacket?: any;
  advSent?: number;
  lastPartSent?: number;
  flags?: number;
  
  // Progress tracking
  processedParts: number;
  progressTotalParts: number;

  static reject(advertisementPacket: any): void {
    try {
      const adv = ResourceAdvertisement.unpack(advertisementPacket.plaintext);
      const resourceHash = adv.h!;
      const rejectPacket = new Packet(advertisementPacket.link, resourceHash, PacketType.DATA, PacketContext.RESOURCE_RCL);
      rejectPacket.send().catch(e => {
        console.error(`Error while sending resource reject packet: ${e}`);
      });
    } catch (e) {
      console.error(`An error occurred while rejecting advertised resource: ${e}`);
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
      resource.lastActivity = Date.now() / 1000;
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
      
      const previous_window = resource.link.get_last_resource_window?.();
      const previous_eifr = resource.link.get_last_resource_eifr?.();
      if (previous_window) resource.window = previous_window;
      if (previous_eifr) resource.previousEifr = previous_eifr;
      
      if (!resource.link.has_incoming_resource(resource)) {
        resource.link.register_incoming_resource(resource);
        
        console.log(`Accepting resource advertisement for ${resource.hash?.toString('hex')}. Transfer size is ${resource.size} in ${resource.totalParts} parts.`);
        
        if (resource.link.callbacks?.resource_started) {
          try {
            resource.link.callbacks.resource_started(resource);
          } catch (e) {
            console.error(`Error while executing resource started callback: ${e}`);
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
      autoCompress?: boolean | number;
      callback?: (resource: Resource) => void;
      progressCallback?: (resource: Resource) => void;
      timeout?: number;
      segmentIndex?: number;
      requestId?: Buffer;
      isResponse?: boolean;
      sentMetadataSize?: number;
    } = {}
  ) {
    const {
      metadata = null,
      autoCompress: auto_compress = true,
      callback,
      progressCallback,
      timeout,
      segmentIndex: segment_index = 1,
      requestId: request_id,
      isResponse: is_response = false,
      sentMetadataSize: sent_metadata_size = 0
    } = options;

    this.status = ResourceStatus.NONE;
    this.link = link;
    this.assemblyLock = false;
    this.preparingNextSegment = false;
    this.metadataSize = sent_metadata_size;
    this.hasMetadata = false;
    this.encrypted = false;
    this.compressed = false;
    this.split = false;
    this.segmentIndex = segment_index;
    this.totalSegments = 1;
    this.initiator = false;
    this.callback = callback;
    if (progressCallback) {
      this.setProgressCallback(progressCallback);
    }
    this.receivedCount = 0;
    this.outstandingParts = 0;
    this.sentParts = 0;
    this.window = Resource.WINDOW;
    this.windowMax = Resource.WINDOW_MAX_SLOW;
    this.windowMin = Resource.WINDOW_MIN;
    this.windowFlexibility = Resource.WINDOW_FLEXIBILITY;
    this.lastActivity = Date.now() / 1000;
    this.rttRxdBytes = 0;
    this.reqSent = 0;
    this.reqSentBytes = 0;
    this.reqRespRttRate = 0;
    this.rttRxdBytesAtPartReq = 0;
    this.reqDataRttRate = 0;
    this.fastRateRounds = 0;
    this.verySlowRateRounds = 0;
    this.requestId = request_id;
    this.isResponse = is_response;
    this.hashmapHeight = 0;
    this.waitingForHmu = false;
    this.receivingPart = false;
    this.consecutiveCompletedHeight = -1;
    this.receiveLock = false;
    this.watchdogLock = false;
    this.__watchdog_job_id = 0;
    this.receiverMinConsecutiveHeight = 0;
    this.reqHashlist = [];
    this.hmuRetryOk = false;
    this.processedParts = 0;
    this.progressTotalParts = 0;

    this.sdu = this.link?.mtu ? this.link.mtu - 100 : Resource.SDU;
    this.maxRetries = Resource.MAX_RETRIES;
    this.maxAdvRetries = Resource.MAX_ADV_RETRIES;
    this.retriesLeft = this.maxRetries;
    this.timeoutFactor = this.link?.traffic_timeout_factor || 3;
    this.partTimeoutFactor = Resource.PART_TIMEOUT_FACTOR;
    this.senderGraceTime = Resource.SENDER_GRACE_TIME;

    if (typeof auto_compress === 'boolean') {
      this.autoCompress = auto_compress;
      this.autoCompressLimit = Resource.AUTO_COMPRESS_MAX_SIZE;
      this.autoCompressOption = auto_compress;
    } else {
      this.autoCompress = true;
      this.autoCompressLimit = auto_compress;
      this.autoCompressOption = auto_compress;
    }

    if (timeout !== undefined) {
      this.timeout = timeout;
    } else {
      this.timeout = (this.link?.rtt || 1) * this.link?.traffic_timeout_factor || 3;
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
      if (sent_metadata_size > 0) this.hasMetadata = true;
    }

    // Initialize data if provided
    if (data !== undefined && data !== null) {
      this.initiator = true;
      this.data = data;

      // Implementation for handling data would go here
      // This is a complex section involving compression, encryption, etc.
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
      this.requestNext();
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
      const establishmentCost = this.link?.establishment_cost || 1000;
      expectedInflightRate = (establishmentCost * 8) / rtt;
    }
    
    this.eifr = expectedInflightRate;
    if (this.link) this.link.expected_rate = this.eifr;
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
      console.error('Error while assembling received resource:', e);
      this.status = ResourceStatus.CORRUPT;
    }
    
    this.link?.resource_concluded(this);
  }

  prove(): void {
    if (this.status === ResourceStatus.FAILED) return;
    
    try {
      // Create and send proof packet
    } catch (e) {
      console.error('Could not send proof packet, cancelling resource:', e);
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
        this.link?.resource_concluded(this);
        
        if (this.segmentIndex === this.totalSegments) {
          this.callback?.(this);
          this.inputFile?.close();
        } else {
          // Handle next segment
        }
      }
    }
  }

  receivePart(_packet: any): void {
    // Lock implementation
    this.receivingPart = true;
    this.lastActivity = Date.now() / 1000;
    this.retriesLeft = this.maxRetries;
    
    // Process received part
    // Implementation details would go here
    
    this.receivingPart = false;
  }

  requestNext(): void {
    while (this.receivingPart) {
      // Wait
    }
    
    if (this.status === ResourceStatus.FAILED) return;
  }

  cancel(): void {
    if (this.status < ResourceStatus.COMPLETE) {
      this.status = ResourceStatus.FAILED;
      
      if (this.initiator) {
        this.link?.cancel_outgoing_resource(this);
      } else {
        this.link?.cancel_incoming_resource(this);
      }
      
      this.callback?.(this);
    }
  }

  _rejected(): void {
    if (this.status < ResourceStatus.COMPLETE && this.initiator) {
      this.status = ResourceStatus.REJECTED;
      this.link?.cancel_outgoing_resource(this);
      this.link?.resource_concluded(this);
      this.callback?.(this);
    }
  }

  setCallback(callback: (resource: Resource) => void): void {
    this.callback = callback;
  }

  setProgressCallback(callback: (resource: Resource) => void): void {
    this.callback = callback;
  }

  getProgress(): number {
    if (this.status === ResourceStatus.COMPLETE && this.segmentIndex === this.totalSegments) {
      return 1.0;
    }
    
    // Calculate progress based on parts sent/received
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
    return this.size || 0;
  }

  getDataSize(): number {
    return this.totalSize || 0;
  }

  getParts(): number {
    return this.totalParts || 0;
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
    const hashStr = this.hash?.toString('hex').substring(0, 8) || '';
    const linkStr = this.link?.link_id?.toString('hex').substring(0, 8) || '';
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

  constructor(resource?: Resource, _request_id?: Buffer, _is_response: boolean = false) {
    if (resource) {
      this.t = resource.size;
      this.d = resource.totalSize;
      this.n = resource.parts?.length ?? 0  ;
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
    const hashmap_end = Math.min((segment + 1) * ResourceAdvertisement.HASHMAP_MAX_LEN, this.n || 0);
    
    const hashmap = this.m?.subarray(
      hashmap_start * Resource.MAPHASH_LEN,
      hashmap_end * Resource.MAPHASH_LEN
    ) || Buffer.alloc(0);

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