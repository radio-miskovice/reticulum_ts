# Resource System Summary

## Table of Contents

1. [Overview](#overview)
2. [Architecture](#architecture)
3. [Core Components](#core-components)
4. [Resource Lifecycle](#resource-lifecycle)
5. [Transfer Workflows](#transfer-workflows)
6. [Hashmap System](#hashmap-system)
7. [Window Management](#window-management)
8. [Data Processing](#data-processing)
9. [Multi-Segment Transfers](#multi-segment-transfers)
10. [Proof System](#proof-system)
11. [Error Handling](#error-handling)
12. [Performance Characteristics](#performance-characteristics)

## Overview

The Resource system provides a robust, efficient mechanism for transferring large amounts of data over Reticulum links. It handles the complexities of segmentation, compression, encryption, flow control, and reliability, exposing a simple interface for applications.

### Key Features

- **Automatic Segmentation**: Data is split into fixed-size parts (SDU = 465 bytes) for efficient transmission
- **Optional Compression**: Automatic bzip2 compression for compressible data (up to 64 MB)
- **Link Encryption**: All resource data is encrypted using the established link
- **Hashmap-Based Parts**: 4-byte map hashes enable efficient part identification and collision detection
- **Adaptive Flow Control**: Window-based transmission with RTT-based adaptation (2-75 parts)
- **Multi-Segment Support**: Large files (> 1 MB) can be split into multiple linked transfers
- **Metadata Support**: First segment can carry metadata (filename, attributes, etc.)
- **Proof System**: Cryptographic proof confirms successful transfer
- **Automatic Retry**: Built-in retry logic with exponential backoff
- **Progress Tracking**: Real-time progress callbacks for applications

### Design Philosophy

Resources are designed to be:
1. **Reliable**: Automatic retry, proof validation, hash verification
2. **Efficient**: Compression, windowing, collision detection minimize overhead
3. **Adaptive**: Flow control adjusts to link characteristics
4. **Transparent**: Simple API hides complexity of transfer management

## Architecture

![Resource Architecture](Resource_Summary_architecture.png)

The Resource system consists of several collaborating components:

### Core Classes

**Resource**
- Main class managing file transfers
- Handles both outgoing and incoming transfers
- Manages lifecycle, flow control, error handling
- Coordinates with Link, Packet, Transport

**ResourceAdvertisement**
- Encapsulates resource metadata
- Sent as first packet to initiate transfer
- Contains size, flags, hashmap info
- Parsed by receiver to create Resource

### Dependencies

**Link**
- Provides reliable, encrypted channel
- Used for encryption/decryption
- RTT measurement for flow control
- Delivery confirmation

**Packet**
- Transport for all resource data
- Types: RESOURCE_ADV, RESOURCE, RESOURCE_REQ, RESOURCE_HMU, RESOURCE_PRF
- Handles packet creation and parsing

**Transport**
- Routes packets through network
- Manages packet delivery
- Provides network-level services

**Cryptography**
- Hash calculation (SHA-256)
- Random data generation
- Proof generation/validation

**Compression** (bzip2)
- Optional compression for data
- Automatic size-based decisions
- Compression ratio evaluation

**FileSystem**
- Persistent storage for large files
- Stream handling for efficient I/O
- Metadata file management

## Core Components

### Constants

```typescript
// Transfer Parameters
SDU = 465                          // Segment Data Unit (part size)
WINDOW = 4                         // Initial window size
WINDOW_MAX_FAST = 75               // Maximum window for fast links
WINDOW_MAX_SLOW = 10               // Maximum window for slow links
WINDOW_MAX_VERY_SLOW = 4           // Maximum window for very slow links
WINDOW_MIN = 2                     // Minimum window size
WINDOW_FLEXIBILITY = 4             // Window adjustment flexibility

// Retry Parameters
MAX_RETRIES = 16                   // Maximum part transfer retries
MAX_ADV_RETRIES = 4                // Maximum advertisement retries

// Size Limits
AUTO_COMPRESS_MAX_SIZE = 64 * 1024 * 1024  // 64 MB - max auto-compress
MAX_EFFICIENT_SIZE = 1024 * 1024 - 1       // 1 MB - 1 byte (segment size)
METADATA_MAX_SIZE = 16 * 1024 * 1024       // 16 MB - max metadata size

// Hashmap
MAPHASH_LEN = 4                    // Map hash length (bytes)
RANDOM_HASH_SIZE = 4               // Random hash size (bytes)
COLLISION_GUARD_SIZE = 2007        // Collision guard window
HASHMAP_IS_EXHAUSTED = 0xff        // Hashmap exhausted flag
HASHMAP_IS_NOT_EXHAUSTED = 0x00    // Hashmap not exhausted flag

// Rate Thresholds
FAST_RATE_THRESHOLD = 0.18         // Fast link RTT threshold (seconds)
MEDIUM_RATE_THRESHOLD = 0.75       // Medium link RTT threshold (seconds)
VERY_SLOW_THRESHOLD = 2000         // Very slow rate (bytes/second)
```

### ResourceStatus Enum

The lifecycle of a resource is tracked through distinct states:

```typescript
enum ResourceStatus {
  NONE = 0x00,           // Initial state
  QUEUED = 0x01,         // Outgoing: data loaded, not advertised
  ADVERTISED = 0x02,     // Advertisement sent/received
  TRANSFERRING = 0x03,   // Active part transmission
  AWAITING_PROOF = 0x04, // Sender waiting for proof
  ASSEMBLING = 0x05,     // Receiver assembling parts
  COMPLETE = 0x06,       // Transfer successful
  FAILED = 0x07,         // Transfer failed
  CORRUPT = 0x08,        // Data corruption detected
  REJECTED = 0x00        // Resource rejected by receiver
}
```

### Resource Properties

**Transfer State**
```typescript
status: ResourceStatus             // Current lifecycle state
initiator: boolean                 // True if sending, false if receiving
link: Link                         // Associated link
size: number                       // Total size (encrypted)
totalSize: number                  // Original size (unencrypted)
uncompressedSize: number           // Size before compression
compressedSize: number             // Size after compression
totalParts: number                 // Number of SDU parts
```

**Data Properties**
```typescript
data: Buffer | ReadStream          // Resource data
hash: Buffer                       // Resource hash (32 bytes)
randomHash: Buffer                 // Random hash (4 bytes)
expectedProof: Buffer              // Expected proof value
originalHash: Buffer               // Original hash (multi-segment)
encrypted: boolean                 // Encryption flag
compressed: boolean                // Compression flag
split: boolean                     // Multi-segment flag
hasMetadata: boolean               // Metadata present flag
metadata: any                      // Metadata object
```

**Hashmap Properties**
```typescript
hashmap: Buffer[]                  // Array of 4-byte map hashes
hashmapRawSize: number             // Raw hashmap size
hashmapHeight: number              // Current hashmap height
parts: (Buffer | undefined)[]      // Array of received parts
```

**Flow Control**
```typescript
window: number                     // Current window size
windowMax: number                  // Maximum window size
windowMin: number                  // Minimum window size
windowFlexibility: number          // Window adjustment flexibility
outstandingParts: number           // Parts awaiting acknowledgment
```

**Timing**
```typescript
rtt: number                        // Round-trip time (seconds)
rttRxdBytes: number                // Bytes received for RTT calculation
fastRateRounds: number             // Fast rate detection counter
lastActivity: number               // Last activity timestamp
reqSent: number                    // Request sent timestamp
advSent: number                    // Advertisement sent timestamp
```

**Retry Management**
```typescript
retriesLeft: number                // Remaining retry attempts
maxRetries: number                 // Maximum retry count
maxAdvRetries: number              // Maximum advertisement retries
```

**Progress Tracking**
```typescript
progress: number                   // Progress percentage (0-1)
receivedCount: number              // Parts received
sentParts: number                  // Parts sent
receiverMinConsecutiveHeight: number // Highest consecutive part at receiver
```

**Segment Management** (Multi-segment transfers)
```typescript
segmentIndex: number               // Current segment index (1-based)
totalSegments: number              // Total segments
grandTotalParts: number            // Total parts across all segments
grandReceivedCount: number         // Total parts received across segments
```

**Storage**
```typescript
storagepath?: string               // File storage path
metaStoragepath?: string           // Metadata storage path
inputFile?: string                 // Input file path (outgoing)
```

**Callbacks**
```typescript
callback?: (resource: Resource) => void         // Completion callback
progressCallback?: (resource: Resource) => void // Progress callback
```

## Resource Lifecycle

![Resource Lifecycle](Resource_Summary_resource_lifecycle.png)

### State Transitions

#### Outgoing Resource (Sender)
```
NONE → QUEUED → ADVERTISED → TRANSFERRING → AWAITING_PROOF → COMPLETE
                                                            ↓
                                                          FAILED
```

1. **NONE**: Resource object created
2. **QUEUED**: Constructor called, data loaded, awaiting `advertise()`
3. **ADVERTISED**: Advertisement packet sent, awaiting first request
4. **TRANSFERRING**: First request received, sending parts
5. **AWAITING_PROOF**: All parts sent, waiting for proof
6. **COMPLETE**: Valid proof received
7. **FAILED**: Timeout, error, or cancellation

#### Incoming Resource (Receiver)
```
NONE → ADVERTISED → TRANSFERRING → ASSEMBLING → COMPLETE
                                               ↓
                                            CORRUPT
                                               ↓
                                            FAILED
```

1. **NONE**: Resource object created
2. **ADVERTISED**: Advertisement received, `accept()` called
3. **TRANSFERRING**: Requesting and receiving parts
4. **ASSEMBLING**: All parts received, decrypting/decompressing/validating
5. **COMPLETE**: Assembly successful, proof sent
6. **CORRUPT**: Hash mismatch detected
7. **FAILED**: Error during assembly or transfer

### Lifecycle Events

**Creation**
- Allocate Resource instance
- Initialize state properties
- Load/prepare data (if outgoing)

**Advertisement**
- Generate hashmap (sender)
- Create advertisement packet
- Send/receive advertisement
- Start watchdog

**Active Transfer**
- Request parts (receiver)
- Send parts (sender)
- Update progress
- Adjust window size
- Handle retries

**Completion**
- Validate data integrity
- Send/validate proof
- Invoke callbacks
- Clean up resources

**Failure**
- Log error condition
- Invoke callbacks with failure state
- Release resources

## Transfer Workflows

### Outgoing Resource Creation

![Outgoing Resource Creation](Resource_Summary_outgoing_resource_creation.png)

#### Step-by-Step Process

1. **Instantiation**
   ```typescript
   const resource = new Resource(
     data,           // Buffer or file path
     link,           // Target link
     callback,       // Completion callback
     progressCallback, // Progress callback
     autoCompress    // Enable compression
   );
   ```

2. **Data Loading**
   - If `data` is a file path: Open file stream, get size
   - If `data` is a Buffer: Use directly
   - Set `totalSize`, `uncompressedSize`

3. **Compression** (if enabled)
   - Check `autoCompress` flag
   - Check size ≤ `AUTO_COMPRESS_MAX_SIZE` (64 MB)
   - Compress with bzip2
   - Compare compressed vs. original size
   - Use compressed if beneficial
   - Set `compressed` flag, update `compressedSize`

4. **Metadata Handling** (if present)
   - Pack metadata with msgpack
   - Create 3-byte size prefix
   - Prepend to data stream

5. **Encryption**
   - Add 4-byte random hash to beginning
   - Encrypt entire stream with `link.encrypt()`
   - Set `encrypted` flag
   - Update `size` to encrypted length

6. **Part Calculation**
   ```typescript
   totalParts = Math.ceil(size / SDU);
   ```

7. **Hashmap Generation** (see [Hashmap System](#hashmap-system))
   - Generate random hash
   - Calculate resource hash
   - Create parts and map hashes
   - Detect and resolve collisions
   - Build hashmap array

8. **State Update**
   ```typescript
   status = ResourceStatus.QUEUED;
   initiator = true;
   ```

### Incoming Resource Creation

![Incoming Resource Creation](Resource_Summary_incoming_resource_creation.png)

#### Step-by-Step Process

1. **Advertisement Reception**
   - Receive `RESOURCE_ADV` packet
   - Extract packet data

2. **Advertisement Parsing**
   ```typescript
   const adv = msgpack.decode(packet.data);
   // [t, d, h, r, flags, m, l, q]
   // t: transfer size (encrypted)
   // d: total size (unencrypted)
   // h: resource hash
   // r: random hash
   // flags: compressed, encrypted, hasMetadata, split
   // m: hashmap entries count
   // l: segment index
   // q: total segments
   ```

3. **Duplicate Check**
   - Check if resource with same hash already exists
   - If yes: log and ignore advertisement

4. **Resource Creation**
   ```typescript
   const resource = new Resource(null, link);
   resource.initiator = false;
   resource.status = ResourceStatus.ADVERTISED;
   ```

5. **Property Initialization**
   ```typescript
   resource.size = adv[0];                 // t
   resource.totalSize = adv[1];            // d
   resource.hash = adv[2];                 // h
   resource.randomHash = adv[3];           // r
   resource.compressed = (adv[4] & 0x01) !== 0;
   resource.encrypted = (adv[4] & 0x02) !== 0;
   resource.hasMetadata = (adv[4] & 0x04) !== 0;
   resource.split = (adv[4] & 0x08) !== 0;
   resource.totalParts = Math.ceil(resource.size / SDU);
   ```

6. **Parts Array Allocation**
   ```typescript
   resource.parts = new Array(resource.totalParts);
   resource.parts.fill(undefined);
   resource.receivedCount = 0;
   ```

7. **Hashmap Initialization**
   ```typescript
   resource.hashmap = [];
   resource.hashmapHeight = 0;
   ```

8. **Storage Setup** (if specified)
   ```typescript
   if (storagepath) {
     resource.storagepath = storagepath;
     if (hasMetadata) {
       resource.metaStoragepath = storagepath + '.metadata';
     }
   }
   ```

9. **Transfer Initiation**
   ```typescript
   resource.status = ResourceStatus.TRANSFERRING;
   resource.startWatchdog();
   resource.requestNext();  // Request first window of parts
   ```

### Advertisement Flow

![Advertisement Flow](Resource_Summary_advertisement_flow.png)

The advertisement is the initial packet that initiates a resource transfer.

#### Advertisement Structure

```typescript
interface ResourceAdvertisement {
  t: number;      // Transfer size (encrypted, compressed)
  d: number;      // Total size (original, unencrypted)
  h: Buffer;      // Resource hash (32 bytes)
  r: Buffer;      // Random hash (4 bytes)
  flags: number;  // Bit flags
  m: number;      // Hashmap entries (parts count)
  l: number;      // Segment index (1-based)
  q: number;      // Total segments
}
```

#### Flags Byte
```
Bit 0 (0x01): compressed
Bit 1 (0x02): encrypted
Bit 2 (0x04): hasMetadata
Bit 3 (0x08): split (multi-segment)
Bits 4-7: Reserved
```

#### Advertisement Process

1. **Create Advertisement Data**
   ```typescript
   const adv = [
     resource.size,           // t: encrypted size
     resource.totalSize,      // d: unencrypted size
     resource.hash,           // h: resource hash
     resource.randomHash,     // r: random hash
     flags,                   // flags byte
     resource.totalParts,     // m: hashmap entries
     resource.segmentIndex,   // l: segment index
     resource.totalSegments   // q: total segments
   ];
   ```

2. **Pack with msgpack**
   ```typescript
   const packed = msgpack.encode(adv);
   ```

3. **Create Packet**
   ```typescript
   const packet = new Packet(
     link,
     packed,
     PacketType.DATA,
     PacketContext.RESOURCE_ADV
   );
   ```

4. **Send Packet**
   ```typescript
   packet.send();
   resource.advertisementPacket = packet;
   resource.advSent = Date.now() / 1000;
   ```

5. **Update State**
   ```typescript
   resource.status = ResourceStatus.ADVERTISED;
   resource.retriesLeft = MAX_ADV_RETRIES;
   ```

### Part Request Flow

![Part Request Flow](Resource_Summary_part_request_flow.png)

The receiver requests specific parts by their map hashes.

#### Request Process

1. **Calculate Consecutive Height**
   ```typescript
   let consecutiveHeight = 0;
   for (let i = 0; i < totalParts; i++) {
     if (parts[i] !== undefined) {
       consecutiveHeight = i + 1;
     } else {
       break;
     }
   }
   receiverMinConsecutiveHeight = consecutiveHeight;
   ```

2. **Build Request**
   ```typescript
   const requestedHashes: Buffer[] = [];
   let outstanding = 0;
   let pn = consecutiveHeight;
   let i = 0;

   while (i < window && pn < totalParts) {
     if (parts[pn] === undefined) {
       if (pn < hashmap.length) {
         requestedHashes.push(hashmap[pn]);
         outstanding++;
         i++;
       } else {
         // Hashmap exhausted
         hashmapExhausted = HASHMAP_IS_EXHAUSTED;
         waitingForHmu = true;
         break;
       }
     }
     pn++;
   }
   ```

3. **Include Exhaustion Info** (if needed)
   ```typescript
   let exhaustionData = Buffer.alloc(0);
   if (hashmapExhausted === HASHMAP_IS_EXHAUSTED) {
     const lastHash = hashmap[hashmap.length - 1];
     exhaustionData = Buffer.concat([
       Buffer.from([HASHMAP_IS_EXHAUSTED]),
       lastHash
     ]);
   } else {
     exhaustionData = Buffer.from([HASHMAP_IS_NOT_EXHAUSTED]);
   }
   ```

4. **Build Request Packet**
   ```typescript
   const requestData = Buffer.concat([
     exhaustionData,
     resource.hash,
     ...requestedHashes
   ]);

   const packet = new Packet(
     link,
     requestData,
     PacketType.DATA,
     PacketContext.RESOURCE_REQ
   );
   ```

5. **Send Request**
   ```typescript
   packet.send();
   reqSent = Date.now() / 1000;
   outstandingParts = outstanding;
   ```

### Part Transmission Flow

![Part Transmission Flow](Resource_Summary_part_transmission_flow.png)

The sender responds to requests by sending the requested parts.

#### Transmission Process

1. **Receive Request**
   - Extract exhaustion flag (1 byte)
   - Extract resource hash (32 bytes)
   - Extract requested map hashes (N × 4 bytes)

2. **First Request Handling**
   ```typescript
   if (status === ResourceStatus.ADVERTISED) {
     // Calculate RTT
     rtt = Date.now() / 1000 - advSent;
     status = ResourceStatus.TRANSFERRING;
     startWatchdog();
   }
   ```

3. **Update Receiver Height**
   ```typescript
   // Can be inferred from request pattern
   receiverMinConsecutiveHeight = inferredHeight;
   ```

4. **Handle Hashmap Exhaustion**
   ```typescript
   if (exhausted === HASHMAP_IS_EXHAUSTED) {
     const lastMapHash = requestData.slice(1, 5);
     const lastIndex = hashmap.indexOf(lastMapHash);
     const chunk = hashmap.slice(lastIndex + 1, lastIndex + 1 + chunkSize);
     
     const hmuData = msgpack.encode([hash, chunk]);
     const hmuPacket = new Packet(
       link,
       hmuData,
       PacketType.DATA,
       PacketContext.RESOURCE_HMU
     );
     hmuPacket.send();
   }
   ```

5. **Match and Send Parts**
   ```typescript
   const searchStart = receiverMinConsecutiveHeight;
   const searchEnd = searchStart + COLLISION_GUARD_SIZE;

   for (const requestedHash of requestedHashes) {
     let partIndex = -1;
     
     // Search within collision guard window
     for (let i = searchStart; i < searchEnd && i < totalParts; i++) {
       if (hashmap[i].equals(requestedHash)) {
         partIndex = i;
         break;
       }
     }

     if (partIndex >= 0) {
       const part = parts[partIndex];
       const partPacket = new Packet(
         link,
         part,
         PacketType.DATA,
         PacketContext.RESOURCE
       );
       partPacket.send();
       sentParts++;
     }
   }
   ```

6. **Check Completion**
   ```typescript
   if (sentParts >= totalParts) {
     status = ResourceStatus.AWAITING_PROOF;
   }
   ```

### Part Reception Flow

![Part Reception Flow](Resource_Summary_part_reception_flow.png)

The receiver processes incoming parts.

#### Reception Process

1. **Receive Part Packet**
   ```typescript
   if (receiveLock) {
     // Drop packet - prevent concurrent processing
     return;
   }
   receiveLock = true;
   receivingPart = true;
   ```

2. **Calculate Map Hash**
   ```typescript
   const partData = packet.data;
   const mapHash = calculateMapHash(partData);
   ```

3. **Find Part Index**
   ```typescript
   let partIndex = -1;
   for (let i = 0; i < hashmap.length; i++) {
     if (hashmap[i].equals(mapHash)) {
       partIndex = i;
       break;
     }
   }

   if (partIndex === -1) {
     // Unknown part
     receiveLock = false;
     receivingPart = false;
     return;
   }
   ```

4. **Check Duplicate**
   ```typescript
   if (parts[partIndex] !== undefined) {
     // Duplicate part
     receiveLock = false;
     receivingPart = false;
     return;
   }
   ```

5. **Store Part**
   ```typescript
   parts[partIndex] = partData;
   receivedCount++;
   rttRxdBytes += partData.length;
   ```

6. **Update Progress**
   ```typescript
   progress = receivedCount / totalParts;
   if (progressCallback) {
     progressCallback(this);
   }
   ```

7. **Check Completion**
   ```typescript
   if (receivedCount === totalParts) {
     status = ResourceStatus.ASSEMBLING;
     assemble();
   }
   ```

8. **Release Lock**
   ```typescript
   receiveLock = false;
   receivingPart = false;
   ```

### Hashmap Update Flow

![Hashmap Update Flow](Resource_Summary_hashmap_update_flow.png)

When the receiver's hashmap is exhausted (doesn't have enough entries for requested parts), the sender provides more.

#### Update Process

1. **Receive Update Packet**
   ```typescript
   const hmuData = msgpack.decode(packet.data);
   const [segmentHash, hashmapChunk] = hmuData;
   ```

2. **Validate**
   ```typescript
   if (!segmentHash.equals(hash)) {
     // Hash mismatch
     cancel();
     return;
   }
   ```

3. **Extend Hashmap**
   ```typescript
   for (let i = 0; i < hashmapChunk.length; i += MAPHASH_LEN) {
     const mapHash = hashmapChunk.slice(i, i + MAPHASH_LEN);
     hashmap.push(mapHash);
     hashmapHeight++;
   }
   ```

4. **Update State**
   ```typescript
   waitingForHmu = false;
   hmuRetryOk = true;
   lastActivity = Date.now() / 1000;
   retriesLeft = MAX_RETRIES;
   ```

5. **Resume Requesting**
   ```typescript
   if (status !== ResourceStatus.ASSEMBLING) {
     requestNext();
   }
   ```

## Hashmap System

The hashmap is a critical component that enables efficient part identification without large overhead.

### Hashmap Structure

```typescript
// Each part has a 4-byte map hash
hashmap: Buffer[]  // Array of 4-byte buffers

// Example:
// Part 0: 0x12345678
// Part 1: 0xabcdef01
// Part 2: 0x9876fedc
// ...
```

### Map Hash Calculation

```typescript
function calculateMapHash(partData: Buffer): Buffer {
  const hash = crypto.createHash('sha256')
    .update(randomHash)
    .update(resourceHash)
    .update(partData)
    .digest();
  
  return hash.slice(0, MAPHASH_LEN);  // First 4 bytes
}
```

### Collision Detection

During hashmap generation, collisions are detected and resolved:

```typescript
let collisionOccurred = false;
const collisionGuard = new Set<string>();

for (let i = 0; i < totalParts; i++) {
  const partData = data.slice(i * SDU, (i + 1) * SDU);
  const mapHash = calculateMapHash(partData);
  const mapHashStr = mapHash.toString('hex');

  if (collisionGuard.has(mapHashStr)) {
    // Collision detected!
    collisionOccurred = true;
    break;
  }

  collisionGuard.add(mapHashStr);
  parts[i] = createPartPacket(partData, mapHash);
  hashmap.push(mapHash);
}

if (collisionOccurred) {
  // Regenerate with new random hash
  randomHash = crypto.randomBytes(RANDOM_HASH_SIZE);
  // Retry hashmap generation
}
```

### Collision Guard Window

When sending parts, the sender searches for requested map hashes within a limited window:

```typescript
const searchStart = receiverMinConsecutiveHeight;
const searchEnd = searchStart + COLLISION_GUARD_SIZE;  // 2007 parts

// Only search within this window
for (let i = searchStart; i < searchEnd && i < totalParts; i++) {
  if (hashmap[i].equals(requestedMapHash)) {
    return parts[i];
  }
}
```

This limits the scope where collisions could cause ambiguity.

### Hashmap Transmission

The hashmap is included in the advertisement for initial parts:

```typescript
// Advertisement includes hashmap for first N parts
const advertisement = [
  transferSize,
  totalSize,
  resourceHash,
  randomHash,
  flags,
  hashmapEntries,  // Total parts count
  segmentIndex,
  totalSegments
];
```

For parts beyond the initial advertisement, the receiver requests updates via `RESOURCE_HMU` packets.

### Efficiency Benefits

1. **Small Size**: 4 bytes per part vs. 32 bytes for full hash
2. **Fast Comparison**: Simple buffer equality check
3. **Low Collision Probability**: SHA-256 truncation + random hash
4. **Scalable**: Hashmap grows incrementally as needed

## Window Management

![Window Management Flow](Resource_Summary_window_management_flow.png)

The window controls how many parts can be in-flight simultaneously, adapting to link characteristics.

### Window Parameters

```typescript
window: number;           // Current window size (2-75)
windowMax: number;        // Maximum window (adaptive)
windowMin: number;        // Minimum window (2)
windowFlexibility: number; // Adjustment flexibility (4)
```

### Adaptive Windowing

Window size adjusts based on link performance:

#### Rate Categories

1. **Fast Link** (RTT < 180 ms)
   ```typescript
   if (rtt < FAST_RATE_THRESHOLD) {
     fastRateRounds++;
     if (fastRateRounds >= 10) {
       windowMax = WINDOW_MAX_FAST;     // 75
       windowMin = 16;
     }
   }
   ```

2. **Medium Link** (180 ms - 750 ms)
   ```typescript
   if (rtt >= FAST_RATE_THRESHOLD && rtt < MEDIUM_RATE_THRESHOLD) {
     windowMax = 12;
     windowMin = 5;
   }
   ```

3. **Slow Link** (> 750 ms)
   ```typescript
   if (rtt >= MEDIUM_RATE_THRESHOLD) {
     windowMax = WINDOW_MAX_SLOW;      // 10
     windowMin = WINDOW_MIN;            // 2
   }
   ```

4. **Very Slow Link** (< 2 KB/s)
   ```typescript
   const rate = rttRxdBytes / rtt;
   if (rate < VERY_SLOW_THRESHOLD) {
     windowMax = WINDOW_MAX_VERY_SLOW;  // 4
     windowMin = WINDOW_MIN;             // 2
   }
   ```

### Window Adjustment

#### Success - Increase Window
```typescript
if (partDelivered && window < windowMax) {
  window++;
}
```

#### Timeout/Retry - Decrease Window
```typescript
if (timeout && window > windowMin) {
  window--;
}

if (windowMax > windowMin + windowFlexibility) {
  windowMax--;
}
```

### Window Strategy

1. **Start Conservative**: `window = 4`
2. **Grow Gradually**: Increment on success
3. **Shrink on Failure**: Decrement on timeout
4. **Adapt Maximum**: Adjust `windowMax` based on observed RTT
5. **Respect Minimum**: Never go below `windowMin = 2`
6. **Maintain Flexibility**: Allow `windowFlexibility` range for adjustment

### Benefits

- **Efficiency**: Large windows on fast links maximize throughput
- **Reliability**: Small windows on slow links reduce congestion
- **Adaptability**: Automatic adjustment to link characteristics
- **Stability**: Gradual changes prevent oscillation

## Data Processing

### Compression Flow

![Compression Flow](Resource_Summary_compression_flow.png)

Compression is applied automatically when beneficial.

#### Compression Decision

```typescript
if (!autoCompress) {
  // Compression disabled
  compressed = false;
  return data;
}

if (dataSize > AUTO_COMPRESS_MAX_SIZE) {
  // Too large to compress
  compressed = false;
  return data;
}

// Attempt compression
const compressedData = bzip2.compress(data);
const compressedSize = compressedData.length;
const ratio = compressedSize / dataSize;

if (ratio < 1.0) {
  // Compression beneficial
  compressed = true;
  uncompressedSize = dataSize;
  return compressedData;
} else {
  // No benefit
  compressed = false;
  return data;
}
```

#### Compression Parameters

- **Algorithm**: bzip2 (block size 9)
- **Max Size**: 64 MB (configurable)
- **Decision**: Automatic based on size and ratio
- **Overhead**: Minimal CPU impact for typical files

#### Decompression

During assembly:
```typescript
if (compressed) {
  try {
    data = bzip2.decompress(data);
  } catch (error) {
    status = ResourceStatus.FAILED;
    throw new Error('Decompression failed');
  }
}
```

### Encryption

All resource data is encrypted using the link:

#### Encryption Process
```typescript
// Sender
const plaintext = Buffer.concat([randomHash, data]);
const ciphertext = link.encrypt(plaintext);
size = ciphertext.length;
encrypted = true;
```

#### Decryption Process
```typescript
// Receiver
if (encrypted) {
  try {
    const plaintext = link.decrypt(assembledData);
    randomHash = plaintext.slice(0, RANDOM_HASH_SIZE);
    data = plaintext.slice(RANDOM_HASH_SIZE);
  } catch (error) {
    status = ResourceStatus.FAILED;
    throw new Error('Decryption failed');
  }
}
```

### Assembly Flow

![Assembly Flow](Resource_Summary_assembly_flow.png)

Assembly combines all parts and validates the resource.

#### Assembly Process

1. **Trigger**
   ```typescript
   if (receivedCount === totalParts) {
     status = ResourceStatus.ASSEMBLING;
     assemble();
   }
   ```

2. **Concatenate Parts**
   ```typescript
   const stream = Buffer.concat(parts);
   ```

3. **Decrypt** (if encrypted)
   ```typescript
   if (encrypted) {
     data = link.decrypt(stream);
   }
   ```

4. **Extract Random Hash**
   ```typescript
   randomHash = data.slice(0, RANDOM_HASH_SIZE);
   data = data.slice(RANDOM_HASH_SIZE);
   ```

5. **Decompress** (if compressed)
   ```typescript
   if (compressed) {
     data = bzip2.decompress(data);
   }
   ```

6. **Validate Hash**
   ```typescript
   const calculatedHash = crypto.createHash('sha256')
     .update(data)
     .update(randomHash)
     .digest();

   if (!calculatedHash.equals(hash)) {
     status = ResourceStatus.CORRUPT;
     if (callback) callback(this);
     return;
   }
   ```

7. **Extract Metadata** (if present and first segment)
   ```typescript
   if (hasMetadata && segmentIndex === 1) {
     const metadataSize = data.readUIntBE(0, 3);
     const packedMetadata = data.slice(3, 3 + metadataSize);
     
     if (metaStoragepath) {
       fs.writeFileSync(metaStoragepath, packedMetadata);
     }
     
     metadata = msgpack.decode(packedMetadata);
     data = data.slice(3 + metadataSize);
   }
   ```

8. **Persist Data** (if storage path set)
   ```typescript
   if (storagepath) {
     fs.appendFileSync(storagepath, data);
     data = fs.createReadStream(storagepath);
   }
   ```

9. **Update State**
   ```typescript
   status = ResourceStatus.COMPLETE;
   concludedAt = Date.now() / 1000;
   ```

10. **Send Proof**
    ```typescript
    prove();
    ```

11. **Invoke Callback**
    ```typescript
    if (callback) {
      callback(this);
    }
    ```

## Multi-Segment Transfers

![Multi-Segment Flow](Resource_Summary_multi_segment_flow.png)

Large resources (> 1 MB - 1 byte) are split into multiple segments for efficiency.

### Segmentation Criteria

```typescript
if (dataSize > MAX_EFFICIENT_SIZE) {
  // Split into segments
  split = true;
  totalSegments = Math.ceil(dataSize / MAX_EFFICIENT_SIZE);
} else {
  split = false;
  totalSegments = 1;
}
```

### Segment Properties

Each segment is an independent resource transfer:

```typescript
interface Segment {
  segmentIndex: number;       // 1-based index
  totalSegments: number;      // Total segment count
  originalHash: Buffer;       // Hash of complete data
  size: number;               // Segment size (encrypted)
  totalSize: number;          // Segment size (unencrypted)
  hash: Buffer;               // Segment hash
  hasMetadata: boolean;       // true only for first segment
}
```

### Multi-Segment Transfer Flow

1. **Sender: Prepare Segments**
   ```typescript
   const segments: Resource[] = [];
   let offset = 0;

   for (let i = 1; i <= totalSegments; i++) {
     const segmentSize = Math.min(
       MAX_EFFICIENT_SIZE,
       dataSize - offset
     );
     const segmentData = data.slice(offset, offset + segmentSize);

     const segment = new Resource(
       segmentData,
       link,
       segmentCallback,
       progressCallback,
       autoCompress
     );

     segment.segmentIndex = i;
     segment.totalSegments = totalSegments;
     segment.originalHash = originalHash;
     segment.hasMetadata = (i === 1) && hasMetadata;

     segments.push(segment);
     offset += segmentSize;
   }
   ```

2. **Sender: Advertise Segments Sequentially**
   ```typescript
   function advertiseNextSegment() {
     if (currentSegmentIndex <= totalSegments) {
       segments[currentSegmentIndex - 1].advertise();
     }
   }

   // In segment callback
   if (segment.status === ResourceStatus.COMPLETE) {
     if (segment.segmentIndex < segment.totalSegments) {
       advertiseNextSegment();
     } else {
       // All segments complete
       if (finalCallback) finalCallback(resource);
     }
   }
   ```

3. **Receiver: Process Segments**
   ```typescript
   // Receive first segment advertisement
   const segment1 = createResourceFromAdvertisement(advPacket);
   segment1.accept();  // Start transfer

   // On segment completion
   if (segment.status === ResourceStatus.COMPLETE) {
     if (segment.segmentIndex < segment.totalSegments) {
       // Wait for next segment advertisement
     } else {
       // All segments complete
       // Combine segments if needed
       if (finalCallback) finalCallback(resource);
     }
   }
   ```

### Progress Tracking

Multi-segment progress is tracked across all segments:

```typescript
// Grand totals
grandTotalParts = sum(segment.totalParts for all segments);
grandReceivedCount = sum(segment.receivedCount for all segments);

// Overall progress
const overallProgress = grandReceivedCount / grandTotalParts;

if (progressCallback) {
  progressCallback(resource);
}
```

### Metadata Handling

Only the first segment carries metadata:

```typescript
if (segmentIndex === 1 && hasMetadata) {
  // First segment: include metadata
  segment.metadata = resource.metadata;
  segment.hasMetadata = true;
} else {
  // Subsequent segments: no metadata
  segment.hasMetadata = false;
}
```

### Benefits

1. **Efficiency**: Smaller transfers complete faster
2. **Resilience**: Segment failures don't affect other segments
3. **Progress**: Finer-grained progress updates
4. **Resource Management**: Lower memory footprint per transfer
5. **Flexibility**: Can pause/resume between segments

## Metadata Handling

![Metadata Handling Flow](Resource_Summary_metadata_handling_flow.png)

Metadata provides additional information about the resource (filename, attributes, etc.).

### Metadata Structure

Metadata is arbitrary data packed with msgpack:

```typescript
interface ResourceMetadata {
  filename?: string;      // Original filename
  mimetype?: string;      // MIME type
  size?: number;          // Original size
  timestamp?: number;     // Creation/modification time
  attributes?: any;       // Custom attributes
}
```

### Sender: Adding Metadata

```typescript
// Pack metadata
const packedMetadata = msgpack.encode(metadata);
const metadataSize = packedMetadata.length;

if (metadataSize > METADATA_MAX_SIZE) {
  throw new Error('Metadata too large');
}

// Create size prefix (3 bytes, big-endian)
const sizePrefix = Buffer.alloc(3);
sizePrefix.writeUIntBE(metadataSize, 0, 3);

// Prepend to data
data = Buffer.concat([sizePrefix, packedMetadata, data]);
hasMetadata = true;
```

### Receiver: Extracting Metadata

```typescript
if (hasMetadata && segmentIndex === 1) {
  // Read size (3 bytes)
  const metadataSize = data.readUIntBE(0, 3);

  // Extract packed metadata
  const packedMetadata = data.slice(3, 3 + metadataSize);

  // Save to file if path specified
  if (metaStoragepath) {
    fs.writeFileSync(metaStoragepath, packedMetadata);
  }

  // Decode
  metadata = msgpack.decode(packedMetadata);

  // Remove from data
  data = data.slice(3 + metadataSize);
}
```

### Metadata Limitations

- **Max Size**: 16 MB (configurable)
- **Position**: Always at beginning of first segment
- **Format**: msgpack-encoded object
- **Overhead**: 3-byte size prefix + packed size

### Use Cases

- **File Transfers**: Include filename, size, timestamps
- **Media**: MIME type, duration, resolution
- **Application Data**: Version info, checksums, signatures
- **Multi-Part Files**: Assembly instructions, part ordering

## Proof System

![Proof Flow](Resource_Summary_proof_flow.png)
![Proof Validation Flow](Resource_Summary_proof_validation_flow.png)

The proof system provides cryptographic confirmation of successful transfer.

### Proof Generation

The receiver generates a proof after successful assembly:

```typescript
// Calculate proof
const proof = crypto.createHash('sha256')
  .update(data)
  .update(hash)
  .digest();

// Create proof packet
const proofPacket = new Packet(
  link,
  proof,
  PacketType.DATA,
  PacketContext.RESOURCE_PRF
);

// Send proof
proofPacket.send();
```

### Proof Validation

The sender validates the received proof:

```typescript
// Receive proof
const receivedProof = proofPacket.data;

// Compare with expected proof
// (calculated during resource creation)
if (receivedProof.equals(expectedProof)) {
  // Proof valid
  status = ResourceStatus.COMPLETE;
  concludedAt = Date.now() / 1000;

  if (callback) {
    callback(this);
  }

  // Advertise next segment if multi-segment
  if (split && segmentIndex < totalSegments) {
    advertiseNextSegment();
  }
} else {
  // Proof invalid
  status = ResourceStatus.FAILED;
  if (callback) {
    callback(this);
  }
}
```

### Expected Proof Calculation

The sender calculates the expected proof during resource creation:

```typescript
// After compressing and before encrypting
const expectedProof = crypto.createHash('sha256')
  .update(data)
  .update(hash)
  .digest();
```

### Proof Timeout

The sender waits for proof with a timeout:

```typescript
const proofTimeout = calculateProofTimeout();

if (Date.now() / 1000 - lastActivity > proofTimeout) {
  // Proof timeout
  status = ResourceStatus.FAILED;
  if (callback) {
    callback(this);
  }
}
```

### Security Properties

1. **Authenticity**: Only receiver with correct data can generate valid proof
2. **Integrity**: Proof validates complete, correct assembly
3. **Non-Repudiation**: Sender has cryptographic confirmation of delivery
4. **Efficiency**: Single 32-byte hash vs. re-transmission

## Error Handling

![Error Handling Overview](Resource_Summary_error_handling_overview.png)

The Resource system includes comprehensive error handling for all failure modes.

### Error Categories

1. **Advertisement Errors**: Problems during initial advertisement
2. **Hashmap Errors**: Collision detection and resolution failures
3. **Transfer Errors**: Part transmission/reception failures
4. **Assembly Errors**: Decryption, decompression, validation errors
5. **Proof Errors**: Proof generation/validation failures
6. **Timeout Errors**: Transfer timeouts and retries

### Advertisement Errors

![Advertisement Errors](Resource_Summary_error_advertisement.png)

```typescript
// Link unavailable
if (!link || !link.status === LinkStatus.ACTIVE) {
  status = ResourceStatus.FAILED;
  throw new Error('Link unavailable');
}

// Advertisement too large
if (advertisementPacket.packedSize > link.mtu) {
  status = ResourceStatus.FAILED;
  throw new Error('Advertisement exceeds MTU');
}

// Hashmap not ready
if (!hashmap || hashmap.length === 0) {
  status = ResourceStatus.FAILED;
  throw new Error('Hashmap not generated');
}

// Send failure with retries
if (!advertisementPacket.send()) {
  retriesLeft--;
  if (retriesLeft > 0) {
    // Retry after delay
    setTimeout(() => advertise(), retryDelay);
  } else {
    status = ResourceStatus.FAILED;
    if (callback) callback(this);
  }
}
```

### Hashmap Errors

![Hashmap Errors](Resource_Summary_error_hashmap.png)

```typescript
// Collision detection
let collisionRetries = 0;
let collisionDetected = false;

do {
  const collisionGuard = new Set<string>();
  collisionDetected = false;

  for (let i = 0; i < totalParts; i++) {
    const mapHash = calculateMapHash(partData);
    const mapHashStr = mapHash.toString('hex');

    if (collisionGuard.has(mapHashStr)) {
      collisionDetected = true;
      collisionRetries++;
      
      if (collisionRetries > 100) {
        status = ResourceStatus.FAILED;
        throw new Error('Cannot resolve hashmap collisions');
      }

      // Regenerate with new random hash
      randomHash = crypto.randomBytes(RANDOM_HASH_SIZE);
      break;
    }

    collisionGuard.add(mapHashStr);
  }
} while (collisionDetected);

// Hashmap too large
if (totalParts > 1000000) {  // Arbitrary limit
  status = ResourceStatus.FAILED;
  throw new Error('Resource too large');
}
```

### Transfer Errors

![Transfer Errors](Resource_Summary_error_transfer.png)

```typescript
// Part send failure
if (!partPacket.send()) {
  // Log and continue - retry handled by watchdog
  console.error('Part send failed');
}

// Link closed during transfer
link.on('closed', () => {
  if (status === ResourceStatus.TRANSFERRING) {
    status = ResourceStatus.FAILED;
    if (callback) callback(this);
  }
});

// Timeout with retries
if (Date.now() / 1000 - lastActivity > timeout) {
  retriesLeft--;
  
  if (retriesLeft > 0) {
    // Retry
    if (initiator) {
      // Resend parts
      resendRequestedParts();
    } else {
      // Re-request parts
      requestNext();
    }
    
    // Exponential backoff
    timeout *= 1.5;
  } else {
    // Max retries exceeded
    status = ResourceStatus.FAILED;
    if (callback) callback(this);
  }
}

// Invalid part
if (partIndex === -1) {
  // Unknown map hash - drop packet
  console.error('Unknown part hash');
  return;
}

// Duplicate part
if (parts[partIndex] !== undefined) {
  // Already received - drop packet
  console.warn('Duplicate part received');
  return;
}
```

### Assembly Errors

![Assembly Errors](Resource_Summary_error_assembly.png)

```typescript
// Decryption failure
try {
  data = link.decrypt(stream);
} catch (error) {
  status = ResourceStatus.FAILED;
  console.error('Decryption failed:', error);
  if (callback) callback(this);
  return;
}

// Decompression failure
if (compressed) {
  try {
    data = bzip2.decompress(data);
  } catch (error) {
    status = ResourceStatus.FAILED;
    console.error('Decompression failed:', error);
    if (callback) callback(this);
    return;
  }
}

// Hash mismatch
const calculatedHash = crypto.createHash('sha256')
  .update(data)
  .update(randomHash)
  .digest();

if (!calculatedHash.equals(hash)) {
  status = ResourceStatus.CORRUPT;
  console.error('Data corruption detected');
  if (callback) callback(this);
  return;
}

// Metadata extraction failure
if (hasMetadata) {
  try {
    const metadataSize = data.readUIntBE(0, 3);
    const packedMetadata = data.slice(3, 3 + metadataSize);
    metadata = msgpack.decode(packedMetadata);
    data = data.slice(3 + metadataSize);
  } catch (error) {
    status = ResourceStatus.FAILED;
    console.error('Metadata extraction failed:', error);
    if (callback) callback(this);
    return;
  }
}

// File write failure
if (storagepath) {
  try {
    fs.appendFileSync(storagepath, data);
  } catch (error) {
    status = ResourceStatus.FAILED;
    console.error('Storage error:', error);
    if (callback) callback(this);
    return;
  }
}
```

### Proof Errors

![Proof Errors](Resource_Summary_error_proof.png)

```typescript
// Sender: Proof timeout
const proofTimeout = calculateProofTimeout();
if (Date.now() / 1000 - concludedAt > proofTimeout) {
  status = ResourceStatus.FAILED;
  console.error('Proof timeout');
  if (callback) callback(this);
  return;
}

// Sender: Invalid proof
if (!receivedProof.equals(expectedProof)) {
  status = ResourceStatus.FAILED;
  console.error('Proof validation failed');
  if (callback) callback(this);
  return;
}

// Receiver: Proof send failure
try {
  proofPacket.send();
} catch (error) {
  // Non-fatal: sender will timeout and may retry
  console.error('Proof send failed:', error);
}
```

### Timeout Errors

![Timeout Errors](Resource_Summary_error_timeout.png)

```typescript
function calculateTimeout(): number {
  // Base timeout on RTT, outstanding parts, retry count
  let timeout = 0;

  if (rtt > 0) {
    timeout = rtt * 2.5;
  } else {
    timeout = 10;  // Default 10 seconds
  }

  // Adjust for outstanding parts
  if (outstandingParts > 0) {
    timeout += (outstandingParts / window) * rtt;
  }

  // Exponential backoff
  const retryMultiplier = Math.pow(1.5, MAX_RETRIES - retriesLeft);
  timeout *= retryMultiplier;

  // Cap at reasonable maximum
  return Math.min(timeout, 300);  // Max 5 minutes
}

// Monitor timeout
if (Date.now() / 1000 - lastActivity > timeout) {
  retriesLeft--;

  if (retriesLeft > 0) {
    // Retry operation based on status
    switch (status) {
      case ResourceStatus.ADVERTISED:
        advertise();  // Resend advertisement
        break;

      case ResourceStatus.TRANSFERRING:
        if (initiator) {
          resendParts();  // Resend parts
        } else {
          requestNext();  // Re-request parts
        }
        break;

      case ResourceStatus.AWAITING_PROOF:
        // Wait longer for proof
        timeout *= 1.5;
        break;
    }

    lastActivity = Date.now() / 1000;
  } else {
    // Retries exhausted
    status = ResourceStatus.FAILED;
    console.error('Max retries exceeded');
    if (callback) callback(this);
  }
}
```

### Cancellation Flow

![Cancel Flow](Resource_Summary_cancel_flow.png)

```typescript
function cancel(): void {
  // Update status
  status = ResourceStatus.FAILED;

  // Notify peer
  if (initiator) {
    // Sender: send initiator cancel
    const cancelPacket = new Packet(
      link,
      hash,
      PacketType.DATA,
      PacketContext.RESOURCE_ICL
    );
    cancelPacket.send();
  } else {
    // Receiver: send receiver cancel
    const cancelPacket = new Packet(
      link,
      hash,
      PacketType.DATA,
      PacketContext.RESOURCE_RCL
    );
    cancelPacket.send();
  }

  // Close file handles
  if (data && typeof data !== 'Buffer') {
    data.close();
  }

  // Clear parts
  parts = [];

  // Stop watchdog
  watchdogJobId++;

  // Invoke callback
  if (callback) {
    callback(this);
  }
}
```

### Watchdog Flow

![Watchdog Flow](Resource_Summary_watchdog_flow.png)

```typescript
function watchdog(): void {
  const jobId = watchdogJobId;

  const watchdogLoop = () => {
    // Check if watchdog should stop
    if (jobId !== watchdogJobId) {
      return;
    }

    if (status === ResourceStatus.COMPLETE || 
        status === ResourceStatus.FAILED) {
      return;
    }

    // Check timeout
    const timeout = calculateTimeout();
    const elapsed = Date.now() / 1000 - lastActivity;

    if (elapsed > timeout) {
      // Handle timeout
      handleTimeout();
    }

    // Calculate sleep time
    let sleepTime = timeout - elapsed;
    if (sleepTime < 0) sleepTime = 1;

    // Schedule next check
    setTimeout(watchdogLoop, sleepTime * 1000);
  };

  // Start watchdog
  watchdogLoop();
}
```

## Performance Characteristics

### Transfer Throughput

Transfer throughput depends on several factors:

**Link RTT**
- Fast (< 180 ms): Up to 75 parts in-flight = ~34 KB per RTT
- Medium (180-750 ms): Up to 12 parts in-flight = ~5.5 KB per RTT
- Slow (> 750 ms): Up to 10 parts in-flight = ~4.6 KB per RTT

**Effective Throughput**
```
Throughput = (window × SDU) / RTT
```

Examples:
- Fast link (100ms RTT, window=75): 75 × 465 / 0.1 = 349 KB/s
- Medium link (400ms RTT, window=12): 12 × 465 / 0.4 = 14 KB/s
- Slow link (1s RTT, window=10): 10 × 465 / 1 = 4.6 KB/s

### Memory Usage

**Sender**
```
Memory = (totalParts × packedPartSize) + hashmapSize + overhead
       = (totalParts × ~500 bytes) + (totalParts × 4 bytes) + 1 KB
       ≈ totalParts × 504 bytes
```

For 1 MB file:
- totalParts = 1,000,000 / 465 ≈ 2,151 parts
- Memory ≈ 2,151 × 504 ≈ 1.04 MB

**Receiver**
```
Memory = (totalParts × SDU) + hashmapSize + overhead
       = (totalParts × 465 bytes) + (totalParts × 4 bytes) + 1 KB
       ≈ totalParts × 469 bytes
```

For 1 MB file (receiving):
- Memory ≈ 2,151 × 469 ≈ 985 KB

### CPU Usage

**Compression** (if enabled)
- bzip2 compression: ~10-50 MB/s (CPU-bound)
- Typically 10-30% CPU for large files

**Encryption**
- Link encryption: ~50-200 MB/s (depends on cipher)
- Typically 5-15% CPU

**Hashing**
- SHA-256: ~200-500 MB/s
- Typically 2-5% CPU for large files

**Hashmap Generation**
- Minimal overhead
- ~1-2% CPU

**Total CPU** (large file transfer)
- Sender: 15-35% (compression + encryption + hashing)
- Receiver: 10-25% (decryption + decompression + hashing)

### Latency

**Transfer Initiation**
```
Latency = 1 RTT (advertisement) + processing time
```

**Per-Window Transfer**
```
Latency = 1 RTT (request) + 1 RTT (parts) + processing time
        = 2 RTT + ~10-50ms processing
```

**Total Transfer Time**
```
Time = (totalParts / averageWindow) × 2 RTT + proofLatency
     + compression time + encryption time
```

Example (1 MB file, 400ms RTT, window=12):
```
Time = (2151 / 12) × 0.8s + 0.4s + 0.1s + 0.05s
     ≈ 144 seconds
```

### Scalability

**Small Files** (< 100 KB)
- Low overhead
- Fast transfer (< 1 second on fast links)
- Minimal memory usage

**Medium Files** (100 KB - 1 MB)
- Efficient transfer
- Moderate memory usage (< 2 MB)
- Good throughput

**Large Files** (> 1 MB)
- Multi-segment transfer
- Higher memory per segment (but bounded)
- Slower overall (sequential segments)
- Good progress granularity

**Very Large Files** (> 100 MB)
- Not recommended for current implementation
- Consider splitting into separate resources
- Or use higher-level chunking strategy

### Optimization Strategies

1. **Tune Window Size**: Adjust `WINDOW_MAX_*` constants for link characteristics
2. **Compression Threshold**: Set `AUTO_COMPRESS_MAX_SIZE` based on data type
3. **Segment Size**: Adjust `MAX_EFFICIENT_SIZE` for memory/latency tradeoff
4. **Buffer Size**: Use streaming for large files to reduce memory
5. **Concurrent Transfers**: Multiple resources can transfer in parallel on different links
6. **Prioritization**: Critical resources can use separate links or QoS

---

## Related Documentation

- **[Resource_Reference.md](Resource_Reference.md)**: Comprehensive API reference, usage examples, and integration guide
- **[Link_Summary.md](Link_Summary.md)**: Link establishment and management
- **[Packet_Summary.md](Packet_Summary.md)**: Packet structure and handling
- **[Transport_Implementation_Comparison.md](TRANSPORT_IMPLEMENTATION_COMPARISON.md)**: Network-level routing and delivery

---

*This document provides a comprehensive overview of the Resource system. For detailed API documentation, code examples, and integration patterns, refer to the Resource Reference documentation.*
