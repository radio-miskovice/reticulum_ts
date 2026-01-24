# Resource System Reference

## Table of Contents

1. [Quick Start](#quick-start)
2. [Overview](#overview)
3. [Core Classes](#core-classes)
4. [Enumerations](#enumerations)
5. [Resource Class API](#resource-class-api)
6. [ResourceAdvertisement Class API](#resourceadvertisement-class-api)
7. [Static Methods and Constants](#static-methods-and-constants)
8. [Usage Examples](#usage-examples)
9. [Security Considerations](#security-considerations)
10. [Performance Optimization](#performance-optimization)
11. [Error Handling](#error-handling)
12. [Integration Guide](#integration-guide)
13. [Best Practices](#best-practices)
14. [Troubleshooting](#troubleshooting)
15. [Migration Notes](#migration-notes)

## Quick Start

### Sending a File Over a Link

```typescript
import { Resource, ResourceStatus } from './Resource';
import * as fs from 'fs';

// Read file data
const fileData = fs.readFileSync('./document.pdf');

// Create resource for file transfer
const resource = new Resource(
  fileData,
  link,
  (res: Resource) => {
    if (res.status === ResourceStatus.COMPLETE) {
      console.log('File sent successfully!');
    } else {
      console.error('Transfer failed:', res.status);
    }
  }
);

// Advertise and start transfer
resource.advertise();
```

### Receiving a File

```typescript
import { Resource, ResourceStatus } from './Resource';

// Handle incoming resource advertisement
link.on('resource', (resource: Resource) => {
  console.log(`Incoming file: ${resource.getTransferSize()} bytes`);
  
  // Set storage path for received file
  resource.setCallback((res: Resource) => {
    if (res.status === ResourceStatus.COMPLETE) {
      console.log('File received!');
      console.log('Saved to:', res.storagepath);
    } else {
      console.error('Transfer failed:', res.status);
    }
  });
  
  // Accept the transfer
  Resource.accept(resource, './received_file.pdf');
});
```

### Transferring with Progress Tracking

```typescript
const resource = new Resource(
  largeData,
  link,
  (res: Resource) => {
    console.log('Transfer complete!');
  },
  (res: Resource) => {
    // Progress callback
    const progress = res.getProgress();
    const percent = (progress * 100).toFixed(1);
    console.log(`Progress: ${percent}%`);
  }
);

resource.advertise();
```

### Sending Data with Metadata

```typescript
import { encode } from '@msgpack/msgpack';

// Pack metadata
const metadata = {
  filename: 'report.pdf',
  timestamp: Date.now(),
  author: 'Alice',
  version: '1.0'
};

const packedMetadata = Buffer.from(encode(metadata));

// Create 3-byte size prefix
const sizePrefix = Buffer.alloc(3);
sizePrefix.writeUIntBE(packedMetadata.length, 0, 3);

// Prepend metadata to data
const dataWithMetadata = Buffer.concat([
  sizePrefix,
  packedMetadata,
  fileData
]);

// Create resource with metadata
const resource = new Resource(
  dataWithMetadata,
  link,
  callback,
  undefined,  // no progress callback
  true        // auto-compress
);

resource.hasMetadata = true;
resource.advertise();
```

## Overview

The Resource system provides a robust, efficient mechanism for transferring large amounts of data over Reticulum links. It handles all the complexities of segmentation, compression, encryption, flow control, and reliability while exposing a simple, straightforward API.

### Key Features

**Automatic Segmentation**
- Data automatically split into fixed-size parts (465 bytes each)
- Efficient transmission without manual chunking
- Optimal part size for network conditions

**Compression**
- Automatic bzip2 compression for compressible data
- Configurable size threshold (default: 64 MB max)
- Intelligent compression decision based on benefit

**Link Encryption**
- All resource data encrypted using established link
- No additional encryption configuration needed
- Leverages link's authenticated encryption

**Hashmap-Based Parts**
- 4-byte map hashes enable efficient part identification
- Collision detection and automatic resolution
- Minimal overhead compared to full hashes

**Adaptive Flow Control**
- Window-based transmission (2-75 parts in-flight)
- RTT-based window adaptation
- Automatic adjustment to link characteristics

**Multi-Segment Support**
- Large files (> 1 MB) split into multiple segments
- Sequential segment transfer
- Granular progress tracking

**Metadata Support**
- First segment can carry metadata
- Application-specific information
- Filename, attributes, timestamps, etc.

**Proof System**
- Cryptographic proof confirms successful transfer
- Non-repudiation of delivery
- Hash-based validation

**Automatic Retry**
- Built-in retry logic with exponential backoff
- Configurable retry limits
- Watchdog monitoring

**Progress Tracking**
- Real-time progress callbacks
- Percentage completion
- Segment-level and overall progress

### Architecture

The Resource system consists of several collaborating components:

```
┌─────────────────────────────────────────────────────────┐
│                    Application Layer                     │
│  ┌─────────────────────────────────────────────────┐   │
│  │         Resource Creation & Callbacks            │   │
│  └─────────────────────────────────────────────────┘   │
└───────────────────────────┬─────────────────────────────┘
                            │
┌───────────────────────────▼─────────────────────────────┐
│                      Resource Class                      │
│  ┌───────────────┐  ┌─────────────┐  ┌──────────────┐ │
│  │   Hashmap     │  │   Window    │  │   Watchdog   │ │
│  │  Generation   │  │  Management │  │  Monitoring  │ │
│  └───────────────┘  └─────────────┘  └──────────────┘ │
│  ┌───────────────┐  ┌─────────────┐  ┌──────────────┐ │
│  │  Compression  │  │  Encryption │  │   Assembly   │ │
│  │    (bzip2)    │  │    (Link)   │  │  Validation  │ │
│  └───────────────┘  └─────────────┘  └──────────────┘ │
└───────────────────────────┬─────────────────────────────┘
                            │
┌───────────────────────────▼─────────────────────────────┐
│                         Link Layer                       │
│         Reliable, Encrypted, Authenticated Channel       │
└───────────────────────────┬─────────────────────────────┘
                            │
┌───────────────────────────▼─────────────────────────────┐
│                      Packet Layer                        │
│    RESOURCE_ADV, RESOURCE, RESOURCE_REQ, RESOURCE_HMU,  │
│              RESOURCE_PRF, RESOURCE_ICL, RESOURCE_RCL    │
└───────────────────────────┬─────────────────────────────┘
                            │
┌───────────────────────────▼─────────────────────────────┐
│                     Transport Layer                      │
│              Network Routing and Delivery                │
└──────────────────────────────────────────────────────────┘
```

### Transfer Flow

**Outgoing Resource (Sender)**
1. Create Resource with data and link
2. Optional: Compress data if beneficial
3. Add random hash and encrypt with link
4. Generate hashmap with 4-byte map hashes
5. Advertise resource to receiver
6. Wait for part requests from receiver
7. Send requested parts
8. Wait for proof of successful transfer

**Incoming Resource (Receiver)**
1. Receive resource advertisement
2. Accept or reject the transfer
3. Request parts in windows
4. Receive and store parts
5. Assemble complete resource
6. Decrypt and decompress
7. Validate hash
8. Extract metadata (if present)
9. Send proof to sender

## Core Classes

### Resource

The main class for managing file transfers over links.

**Purpose**: Handles sequencing, compression, encryption, flow control, and validation of large data transfers.

**Key Responsibilities**:
- Data preparation (compression, encryption)
- Hashmap generation
- Advertisement creation
- Part transmission/reception
- Flow control (windowing)
- Progress tracking
- Assembly and validation
- Proof generation/verification

**Lifecycle States**: `NONE` → `QUEUED` → `ADVERTISED` → `TRANSFERRING` → `AWAITING_PROOF/ASSEMBLING` → `COMPLETE/FAILED/CORRUPT`

### ResourceAdvertisement

Helper class for advertisement packet data.

**Purpose**: Encapsulates resource metadata sent in the initial advertisement.

**Structure**:
```typescript
interface ResourceAdvertisementData {
  t: number;      // Transfer size (encrypted, compressed)
  d: number;      // Total size (original, unencrypted)
  h: Buffer;      // Resource hash (32 bytes)
  r: Buffer;      // Random hash (4 bytes)
  flags: number;  // Bit flags (compressed, encrypted, hasMetadata, split)
  m: number;      // Hashmap entries (total parts)
  l: number;      // Segment index (1-based)
  q: number;      // Total segments
}
```

**Flags Byte**:
- Bit 0 (0x01): `compressed`
- Bit 1 (0x02): `encrypted`
- Bit 2 (0x04): `hasMetadata`
- Bit 3 (0x08): `split` (multi-segment)
- Bits 4-7: Reserved

## Enumerations

### ResourceStatus

Tracks the lifecycle state of a resource transfer.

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

**State Descriptions**:

**NONE (0x00)**
- Initial state when Resource object created
- No data loaded or processing started
- Used for both sender and receiver initialization

**QUEUED (0x01)**
- Outgoing resource only
- Data loaded and prepared
- Awaiting `advertise()` call
- Compression, encryption, hashmap generation complete

**ADVERTISED (0x02)**
- Advertisement packet sent (sender) or received (receiver)
- Sender: waiting for first part request
- Receiver: ready to start requesting parts
- Watchdog started

**TRANSFERRING (0x03)**
- Active transfer in progress
- Parts being requested and sent
- Window control active
- RTT measurement ongoing
- Retry management active

**AWAITING_PROOF (0x04)**
- Sender only
- All parts sent successfully
- Waiting for receiver's proof packet
- Proof timeout monitoring active

**ASSEMBLING (0x05)**
- Receiver only
- All parts received
- Decrypting, decompressing, validating
- Hash verification in progress

**COMPLETE (0x06)**
- Transfer successful
- Sender: valid proof received
- Receiver: assembly successful, proof sent
- Callbacks invoked

**FAILED (0x07)**
- Transfer failed
- Reasons: timeout, max retries exceeded, link closed, cancellation
- Callbacks invoked with failure indication

**CORRUPT (0x08)**
- Receiver only
- Hash mismatch detected during assembly
- Data integrity violated
- Callbacks invoked

**REJECTED (0x00)**
- Receiver explicitly rejected the transfer
- Not started

## Resource Class API

### Constructor

```typescript
constructor(
  data: Buffer | string | null,
  link: Link,
  callback?: (resource: Resource) => void,
  progressCallback?: (resource: Resource) => void,
  autoCompress: boolean | number = true,
  timeout?: number
)
```

**Parameters**:

- **data**: `Buffer | string | null`
  - Buffer: Raw data to transfer
  - string: File path to read
  - null: Incoming resource (receiver)

- **link**: `Link`
  - The link over which to transfer the resource
  - Must be in ACTIVE state

- **callback**: `(resource: Resource) => void` (optional)
  - Called when transfer completes (success or failure)
  - Check `resource.status` to determine outcome

- **progressCallback**: `(resource: Resource) => void` (optional)
  - Called periodically during transfer
  - Use `resource.getProgress()` for percentage

- **autoCompress**: `boolean | number` (default: `true`)
  - `true`: Enable automatic compression up to 64 MB
  - `false`: Disable compression
  - `number`: Custom size limit in bytes

- **timeout**: `number` (optional)
  - Custom timeout in seconds
  - Default: calculated based on RTT and transfer size

**Example**:
```typescript
// Create resource for file transfer with progress
const resource = new Resource(
  './large_file.zip',
  link,
  (res) => {
    if (res.status === ResourceStatus.COMPLETE) {
      console.log('Transfer complete!');
    } else {
      console.error('Transfer failed');
    }
  },
  (res) => {
    console.log(`Progress: ${(res.getProgress() * 100).toFixed(1)}%`);
  },
  true,  // auto-compress
  300    // 5 minute timeout
);
```

### Static Methods

#### accept()

```typescript
static accept(
  resource: Resource,
  storagePath?: string,
  metaStoragePath?: string
): void
```

Accepts an incoming resource advertisement and begins transfer.

**Parameters**:
- **resource**: Resource to accept
- **storagePath**: File path to save received data (optional)
- **metaStoragePath**: File path to save metadata (optional)

**Usage**:
```typescript
link.on('resource', (resource: Resource) => {
  // Accept and save to file
  Resource.accept(
    resource,
    './downloads/received_file.dat',
    './downloads/received_file.metadata'
  );
});
```

#### reject()

```typescript
static reject(resource: Resource): void
```

Rejects an incoming resource advertisement.

**Parameters**:
- **resource**: Resource to reject

**Usage**:
```typescript
link.on('resource', (resource: Resource) => {
  if (resource.getTransferSize() > MAX_SIZE) {
    console.log('File too large, rejecting');
    Resource.reject(resource);
  }
});
```

### Instance Methods

#### advertise()

```typescript
advertise(): void
```

Advertises the resource to begin transfer. Must be called on outgoing resources after creation.

**Throws**: Error if resource already advertised or if link is not active.

**Usage**:
```typescript
const resource = new Resource(data, link, callback);
resource.advertise();  // Start transfer
```

#### cancel()

```typescript
cancel(): void
```

Cancels an ongoing transfer.

**Effects**:
- Sets status to FAILED
- Sends cancellation packet to peer
- Stops watchdog
- Invokes callback with failure status

**Usage**:
```typescript
if (userCancelled) {
  resource.cancel();
}
```

#### getProgress()

```typescript
getProgress(): number
```

Returns overall transfer progress including all segments.

**Returns**: `number` - Progress as float between 0.0 and 1.0

**Usage**:
```typescript
const progress = resource.getProgress();
console.log(`${(progress * 100).toFixed(1)}% complete`);
```

#### getSegmentProgress()

```typescript
getSegmentProgress(): number
```

Returns progress of current segment only.

**Returns**: `number` - Segment progress as float between 0.0 and 1.0

**Usage**:
```typescript
console.log(`Segment ${resource.segmentIndex}/${resource.totalSegments}`);
console.log(`Progress: ${(resource.getSegmentProgress() * 100).toFixed(1)}%`);
```

#### getTransferSize()

```typescript
getTransferSize(): number
```

Returns the number of bytes to be transferred (encrypted, possibly compressed).

**Returns**: `number` - Transfer size in bytes

**Usage**:
```typescript
const transferBytes = resource.getTransferSize();
console.log(`Transferring ${transferBytes} bytes`);
```

#### getDataSize()

```typescript
getDataSize(): number
```

Returns the total uncompressed data size.

**Returns**: `number` - Data size in bytes

**Usage**:
```typescript
const originalSize = resource.getDataSize();
const transferSize = resource.getTransferSize();
const ratio = transferSize / originalSize;
console.log(`Compression ratio: ${ratio.toFixed(2)}`);
```

#### getParts()

```typescript
getParts(): number
```

Returns the total number of parts in the transfer.

**Returns**: `number` - Number of parts

**Usage**:
```typescript
const totalParts = resource.getParts();
console.log(`Transfer will use ${totalParts} parts`);
```

#### getSegments()

```typescript
getSegments(): number
```

Returns the total number of segments.

**Returns**: `number` - Number of segments

**Usage**:
```typescript
if (resource.getSegments() > 1) {
  console.log('Multi-segment transfer');
}
```

#### getHash()

```typescript
getHash(): Buffer | undefined
```

Returns the resource hash.

**Returns**: `Buffer | undefined` - 32-byte SHA-256 hash

**Usage**:
```typescript
const hash = resource.getHash();
if (hash) {
  console.log(`Resource hash: ${hash.toString('hex')}`);
}
```

#### isCompressed()

```typescript
isCompressed(): boolean
```

Returns whether the resource is compressed.

**Returns**: `boolean` - True if compressed

**Usage**:
```typescript
if (resource.isCompressed()) {
  console.log('Data is compressed');
}
```

#### setCallback()

```typescript
setCallback(callback: (resource: Resource) => void): void
```

Sets or updates the completion callback.

**Parameters**:
- **callback**: Function to call on completion

**Usage**:
```typescript
resource.setCallback((res) => {
  if (res.status === ResourceStatus.COMPLETE) {
    processReceivedData(res);
  }
});
```

#### setProgressCallback()

```typescript
setProgressCallback(callback: (resource: Resource) => void): void
```

Sets or updates the progress callback.

**Parameters**:
- **callback**: Function to call on progress updates

**Usage**:
```typescript
resource.setProgressCallback((res) => {
  updateProgressBar(res.getProgress());
});
```

### Properties

#### Status Properties

```typescript
status: ResourceStatus          // Current transfer status
```

#### Link Properties

```typescript
link?: Link                     // Associated link
```

#### Size Properties

```typescript
size?: number                   // Transfer size (encrypted)
totalSize?: number              // Total size (unencrypted)
uncompressedSize?: number       // Size before compression
compressedSize?: number         // Size after compression
metadataSize: number            // Metadata size
```

#### Hash Properties

```typescript
hash?: Buffer                   // Resource hash (32 bytes)
randomHash?: Buffer             // Random hash (4 bytes)
originalHash?: Buffer           // Original hash (multi-segment)
truncatedHash?: Buffer          // Truncated hash (10 bytes)
```

#### Flag Properties

```typescript
encrypted: boolean              // Encryption flag
compressed: boolean             // Compression flag
split: boolean                  // Multi-segment flag
hasMetadata: boolean            // Metadata present flag
initiator: boolean              // True if sender
```

#### Transfer Properties

```typescript
totalParts?: number             // Total parts count
receivedCount: number           // Parts received (receiver)
sentParts: number               // Parts sent (sender)
outstandingParts: number        // Parts awaiting response
```

#### Window Properties

```typescript
window: number                  // Current window size
windowMax: number               // Maximum window
windowMin: number               // Minimum window
```

#### Timing Properties

```typescript
rtt: number                     // Round-trip time (seconds)
timeout: number                 // Timeout value (seconds)
lastActivity: number            // Last activity timestamp
advSent: number                 // Advertisement sent time
reqSent: number                 // Request sent time
```

#### Retry Properties

```typescript
retriesLeft: number             // Remaining retries
maxRetries: number              // Maximum retries
maxAdvRetries: number           // Max advertisement retries
```

#### Segment Properties

```typescript
segmentIndex: number            // Current segment (1-based)
totalSegments: number           // Total segments
```

#### Storage Properties

```typescript
storagepath?: string            // Storage file path
metaStoragepath?: string        // Metadata file path
inputFile?: string              // Input file (sender)
```

#### Data Properties

```typescript
data?: Buffer                   // Resource data
metadata?: Buffer               // Packed metadata
parts: Array<Packet | Buffer>   // Part data/packets
hashmap: Buffer[]               // Array of 4-byte map hashes
```

#### Callback Properties

```typescript
callback?: (resource: Resource) => void          // Completion callback
progressCallback?: (resource: Resource) => void  // Progress callback
```

## ResourceAdvertisement Class API

### Constructor

```typescript
constructor(resource: Resource)
```

Creates an advertisement from a Resource instance.

**Parameters**:
- **resource**: Resource to advertise

### Methods

#### pack()

```typescript
pack(): Buffer
```

Packs the advertisement into a msgpack-encoded buffer.

**Returns**: `Buffer` - Packed advertisement data

**Structure**:
```typescript
[
  transferSize,     // t: number
  totalSize,        // d: number
  resourceHash,     // h: Buffer (32 bytes)
  randomHash,       // r: Buffer (4 bytes)
  flags,            // flags: number (1 byte)
  hashmapEntries,   // m: number
  segmentIndex,     // l: number
  totalSegments     // q: number
]
```

#### unpack()

```typescript
static unpack(data: Buffer, resource: Resource): void
```

Unpacks an advertisement and applies it to a Resource.

**Parameters**:
- **data**: Packed advertisement data
- **resource**: Resource to populate

### Properties

```typescript
transferSize: number       // Encrypted, compressed size
totalSize: number          // Unencrypted size
resourceHash: Buffer       // SHA-256 hash (32 bytes)
randomHash: Buffer         // Random hash (4 bytes)
flags: number              // Bit flags
hashmapEntries: number     // Total parts count
segmentIndex: number       // Segment index (1-based)
totalSegments: number      // Total segments
```

## Static Methods and Constants

### Constants

#### Size Constants

```typescript
static readonly SDU = 465;                              // Segment Data Unit size
static readonly MAX_EFFICIENT_SIZE = 1048575;           // Max efficient size (1 MB - 1)
static readonly AUTO_COMPRESS_MAX_SIZE = 67108864;      // Max auto-compress (64 MB)
static readonly METADATA_MAX_SIZE = 16777215;           // Max metadata (16 MB - 1)
```

#### Window Constants

```typescript
static readonly WINDOW = 4;                  // Initial window size
static readonly WINDOW_MIN = 2;              // Minimum window
static readonly WINDOW_MAX = 75;             // Maximum window
static readonly WINDOW_MAX_FAST = 75;        // Fast link max window
static readonly WINDOW_MAX_SLOW = 10;        // Slow link max window
static readonly WINDOW_MAX_VERY_SLOW = 4;    // Very slow link max window
static readonly WINDOW_FLEXIBILITY = 4;      // Window adjustment flexibility
```

#### Retry Constants

```typescript
static readonly MAX_RETRIES = 16;            // Maximum part retries
static readonly MAX_ADV_RETRIES = 4;         // Maximum advertisement retries
static readonly RETRY_GRACE_TIME = 0.25;     // Grace time before retry
```

#### Timeout Constants

```typescript
static readonly PART_TIMEOUT_FACTOR = 4;            // Timeout before RTT known
static readonly PART_TIMEOUT_FACTOR_AFTER_RTT = 2;  // Timeout after RTT known
static readonly PROOF_TIMEOUT_FACTOR = 3;           // Proof timeout multiplier
static readonly SENDER_GRACE_TIME = 10.0;           // Sender grace time
static readonly RESPONSE_MAX_GRACE_TIME = 10;       // Max response grace time
static readonly PROCESSING_GRACE = 1.0;             // Processing grace time
static readonly WATCHDOG_MAX_SLEEP = 1;             // Max watchdog sleep
```

#### Rate Constants

```typescript
static readonly RATE_FAST = 6250;            // Fast rate (50 Kbps)
static readonly RATE_VERY_SLOW = 250;        // Very slow rate (2 Kbps)
static readonly FAST_RATE_THRESHOLD = 4;     // Rounds to trigger fast rate
static readonly VERY_SLOW_RATE_THRESHOLD = 2; // Rounds to trigger very slow cap
```

#### Hash Constants

```typescript
static readonly MAPHASH_LEN = 4;                   // Map hash length
static readonly RANDOM_HASH_SIZE = 4;              // Random hash size
static readonly HASHMAP_IS_EXHAUSTED = 0xff;       // Exhaustion flag
static readonly HASHMAP_IS_NOT_EXHAUSTED = 0x00;   // Not exhausted flag
```

#### Miscellaneous Constants

```typescript
static readonly PER_RETRY_DELAY = 0.5;       // Delay between retries
```

## Usage Examples

### Example 1: Simple File Transfer

```typescript
import { Resource, ResourceStatus } from './Resource';
import * as fs from 'fs';

async function sendFile(link: Link, filePath: string): Promise<void> {
  return new Promise((resolve, reject) => {
    try {
      // Read file
      const data = fs.readFileSync(filePath);
      
      // Create resource
      const resource = new Resource(
        data,
        link,
        (res) => {
          if (res.status === ResourceStatus.COMPLETE) {
            console.log('File sent successfully');
            resolve();
          } else {
            console.error('Transfer failed:', res.status);
            reject(new Error(`Transfer failed with status ${res.status}`));
          }
        }
      );
      
      // Start transfer
      resource.advertise();
    } catch (error) {
      reject(error);
    }
  });
}

// Usage
sendFile(link, './document.pdf')
  .then(() => console.log('Done'))
  .catch(err => console.error('Error:', err));
```

### Example 2: Receiving Files with Progress

```typescript
import { Resource, ResourceStatus } from './Resource';

// Setup resource handler
link.on('resource', (resource: Resource) => {
  const sizeKB = (resource.getTransferSize() / 1024).toFixed(1);
  console.log(`Incoming file: ${sizeKB} KB`);
  
  // Set progress callback
  resource.setProgressCallback((res) => {
    const progress = res.getProgress();
    const percent = (progress * 100).toFixed(1);
    process.stdout.write(`\rProgress: ${percent}%`);
  });
  
  // Set completion callback
  resource.setCallback((res) => {
    process.stdout.write('\n');
    if (res.status === ResourceStatus.COMPLETE) {
      console.log('File received successfully');
      console.log('Saved to:', res.storagepath);
    } else {
      console.error('Transfer failed');
    }
  });
  
  // Accept and save
  const filename = `received_${Date.now()}.dat`;
  Resource.accept(resource, `./downloads/${filename}`);
});
```

### Example 3: Large File with Compression

```typescript
import { Resource, ResourceStatus } from './Resource';
import * as fs from 'fs';

async function sendLargeFile(
  link: Link,
  filePath: string,
  compress: boolean = true
): Promise<void> {
  return new Promise((resolve, reject) => {
    const stats = fs.statSync(filePath);
    const fileSizeMB = (stats.size / (1024 * 1024)).toFixed(2);
    
    console.log(`Preparing to send ${fileSizeMB} MB file`);
    
    // Create resource with compression
    const resource = new Resource(
      filePath,  // Can pass file path directly
      link,
      (res) => {
        if (res.status === ResourceStatus.COMPLETE) {
          const transferSizeMB = (res.getTransferSize() / (1024 * 1024)).toFixed(2);
          const ratio = ((res.getTransferSize() / res.getDataSize()) * 100).toFixed(1);
          
          console.log(`Transfer complete!`);
          console.log(`Original: ${fileSizeMB} MB`);
          console.log(`Transferred: ${transferSizeMB} MB (${ratio}% of original)`);
          
          if (res.isCompressed()) {
            console.log('Compression was applied');
          }
          
          resolve();
        } else {
          reject(new Error(`Transfer failed: ${res.status}`));
        }
      },
      (res) => {
        const progress = res.getProgress();
        const percent = (progress * 100).toFixed(1);
        
        if (res.getSegments() > 1) {
          const segProg = res.getSegmentProgress();
          const segPercent = (segProg * 100).toFixed(1);
          console.log(
            `Overall: ${percent}% | ` +
            `Segment ${res.segmentIndex}/${res.totalSegments}: ${segPercent}%`
          );
        } else {
          console.log(`Progress: ${percent}%`);
        }
      },
      compress ? true : false  // Enable/disable compression
    );
    
    resource.advertise();
  });
}

// Usage
sendLargeFile(link, './large_video.mp4', false)  // Don't compress video
  .then(() => console.log('Done'))
  .catch(err => console.error('Error:', err));
```

### Example 4: Transfer with Metadata

```typescript
import { Resource, ResourceStatus } from './Resource';
import { encode, decode } from '@msgpack/msgpack';
import * as fs from 'fs';
import * as path from 'path';

interface FileMetadata {
  filename: string;
  originalPath: string;
  size: number;
  timestamp: number;
  checksum?: string;
  mimeType?: string;
}

async function sendFileWithMetadata(
  link: Link,
  filePath: string
): Promise<void> {
  return new Promise((resolve, reject) => {
    const fileData = fs.readFileSync(filePath);
    const stats = fs.statSync(filePath);
    
    // Prepare metadata
    const metadata: FileMetadata = {
      filename: path.basename(filePath),
      originalPath: filePath,
      size: stats.size,
      timestamp: stats.mtimeMs,
      mimeType: getMimeType(filePath)
    };
    
    // Pack metadata
    const packedMetadata = Buffer.from(encode(metadata));
    
    // Create 3-byte size prefix
    const sizePrefix = Buffer.alloc(3);
    sizePrefix.writeUIntBE(packedMetadata.length, 0, 3);
    
    // Prepend metadata to data
    const dataWithMetadata = Buffer.concat([
      sizePrefix,
      packedMetadata,
      fileData
    ]);
    
    // Create resource
    const resource = new Resource(
      dataWithMetadata,
      link,
      (res) => {
        if (res.status === ResourceStatus.COMPLETE) {
          console.log('File sent with metadata');
          resolve();
        } else {
          reject(new Error('Transfer failed'));
        }
      }
    );
    
    resource.hasMetadata = true;
    resource.advertise();
  });
}

// Receiving side
link.on('resource', (resource: Resource) => {
  if (resource.hasMetadata) {
    const metaPath = './downloads/metadata.dat';
    
    resource.setCallback((res) => {
      if (res.status === ResourceStatus.COMPLETE && res.metaStoragepath) {
        // Read and parse metadata
        const metaData = fs.readFileSync(res.metaStoragepath);
        const metadata = decode(metaData) as FileMetadata;
        
        console.log('Received file metadata:');
        console.log(`  Filename: ${metadata.filename}`);
        console.log(`  Size: ${metadata.size} bytes`);
        console.log(`  Date: ${new Date(metadata.timestamp).toISOString()}`);
        console.log(`  MIME: ${metadata.mimeType}`);
        
        // Rename file to original name
        const newPath = path.join('./downloads', metadata.filename);
        fs.renameSync(res.storagepath!, newPath);
        console.log(`Saved as: ${newPath}`);
      }
    });
    
    Resource.accept(resource, './downloads/temp.dat', metaPath);
  } else {
    Resource.accept(resource, './downloads/received.dat');
  }
});

function getMimeType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  const mimeTypes: Record<string, string> = {
    '.pdf': 'application/pdf',
    '.zip': 'application/zip',
    '.jpg': 'image/jpeg',
    '.png': 'image/png',
    '.mp4': 'video/mp4',
    '.txt': 'text/plain'
  };
  return mimeTypes[ext] || 'application/octet-stream';
}
```

### Example 5: Request-Response Pattern

```typescript
import { Resource, ResourceStatus } from './Resource';
import { randomBytes } from 'crypto';

async function requestData(
  link: Link,
  request: Buffer
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    // Generate unique request ID
    const requestId = randomBytes(16);
    
    // Create request resource
    const requestResource = new Resource(
      request,
      link,
      (res) => {
        if (res.status !== ResourceStatus.COMPLETE) {
          reject(new Error('Request failed'));
        }
      }
    );
    
    requestResource.requestId = requestId;
    
    // Setup response handler
    const responseHandler = (resource: Resource) => {
      // Check if this is the response we're waiting for
      if (resource.isResponse && 
          resource.requestId?.equals(requestId)) {
        
        resource.setCallback((res) => {
          if (res.status === ResourceStatus.COMPLETE) {
            // Return the received data
            resolve(res.data!);
          } else {
            reject(new Error('Response transfer failed'));
          }
        });
        
        // Accept response in memory
        Resource.accept(resource);
        
        // Remove handler
        link.off('resource', responseHandler);
      }
    };
    
    link.on('resource', responseHandler);
    
    // Send request
    requestResource.advertise();
    
    // Set timeout
    setTimeout(() => {
      link.off('resource', responseHandler);
      reject(new Error('Request timeout'));
    }, 60000);  // 60 second timeout
  });
}

// Server side handling requests
link.on('resource', async (resource: Resource) => {
  if (resource.requestId && !resource.isResponse) {
    // This is a request
    resource.setCallback(async (req) => {
      if (req.status === ResourceStatus.COMPLETE) {
        // Process request
        const requestData = req.data!;
        const responseData = await processRequest(requestData);
        
        // Send response
        const response = new Resource(
          responseData,
          link,
          (res) => {
            if (res.status === ResourceStatus.COMPLETE) {
              console.log('Response sent');
            }
          }
        );
        
        response.isResponse = true;
        response.requestId = req.requestId;
        response.advertise();
      }
    });
    
    Resource.accept(resource);  // Accept in memory
  }
});
```

### Example 6: Conditional Accept/Reject

```typescript
import { Resource, ResourceStatus } from './Resource';

// Configuration
const MAX_FILE_SIZE = 100 * 1024 * 1024;  // 100 MB
const ALLOWED_EXTENSIONS = ['.pdf', '.jpg', '.png', '.txt'];
const MAX_CONCURRENT_TRANSFERS = 3;

let activeTransfers = 0;

link.on('resource', (resource: Resource) => {
  // Check concurrent transfers
  if (activeTransfers >= MAX_CONCURRENT_TRANSFERS) {
    console.log('Too many concurrent transfers, rejecting');
    Resource.reject(resource);
    return;
  }
  
  // Check file size
  if (resource.getTransferSize() > MAX_FILE_SIZE) {
    console.log(`File too large (${resource.getTransferSize()} bytes), rejecting`);
    Resource.reject(resource);
    return;
  }
  
  // If metadata present, check filename
  if (resource.hasMetadata) {
    resource.setCallback((res) => {
      if (res.status === ResourceStatus.COMPLETE && res.metadata) {
        // Parse metadata to get filename
        const metadata = decode(res.metadata) as any;
        const ext = path.extname(metadata.filename).toLowerCase();
        
        if (!ALLOWED_EXTENSIONS.includes(ext)) {
          console.log(`Invalid file type: ${ext}`);
          // File already received, just delete it
          if (res.storagepath) {
            fs.unlinkSync(res.storagepath);
          }
          return;
        }
        
        console.log(`Received valid file: ${metadata.filename}`);
      }
      
      activeTransfers--;
    });
  } else {
    resource.setCallback(() => {
      activeTransfers--;
    });
  }
  
  // Accept the transfer
  activeTransfers++;
  const filename = `transfer_${Date.now()}.dat`;
  Resource.accept(resource, `./downloads/${filename}`);
});
```

### Example 7: Monitoring Transfer Statistics

```typescript
import { Resource, ResourceStatus } from './Resource';

interface TransferStats {
  startTime: number;
  endTime?: number;
  duration?: number;
  dataSize: number;
  transferSize: number;
  parts: number;
  segments: number;
  compressed: boolean;
  compressionRatio?: number;
  avgThroughput?: number;
  rtt?: number;
}

function monitorTransfer(resource: Resource): TransferStats {
  const stats: TransferStats = {
    startTime: Date.now() / 1000,
    dataSize: resource.getDataSize(),
    transferSize: resource.getTransferSize(),
    parts: resource.getParts(),
    segments: resource.getSegments(),
    compressed: resource.isCompressed()
  };
  
  if (stats.compressed) {
    stats.compressionRatio = stats.transferSize / stats.dataSize;
  }
  
  // Update stats on completion
  const originalCallback = resource.callback;
  resource.setCallback((res) => {
    stats.endTime = Date.now() / 1000;
    stats.duration = stats.endTime - stats.startTime;
    
    if (res.status === ResourceStatus.COMPLETE) {
      if (stats.duration > 0) {
        stats.avgThroughput = stats.transferSize / stats.duration;
      }
      
      if (res.rtt > 0) {
        stats.rtt = res.rtt;
      }
      
      // Print statistics
      console.log('\n=== Transfer Statistics ===');
      console.log(`Status: ${ResourceStatus[res.status]}`);
      console.log(`Duration: ${stats.duration.toFixed(2)}s`);
      console.log(`Data Size: ${(stats.dataSize / 1024).toFixed(1)} KB`);
      console.log(`Transfer Size: ${(stats.transferSize / 1024).toFixed(1)} KB`);
      console.log(`Parts: ${stats.parts}`);
      console.log(`Segments: ${stats.segments}`);
      
      if (stats.compressed && stats.compressionRatio) {
        console.log(`Compression: ${(stats.compressionRatio * 100).toFixed(1)}%`);
      }
      
      if (stats.avgThroughput) {
        console.log(`Avg Throughput: ${(stats.avgThroughput / 1024).toFixed(1)} KB/s`);
      }
      
      if (stats.rtt) {
        console.log(`RTT: ${(stats.rtt * 1000).toFixed(1)}ms`);
      }
      console.log('========================\n');
    }
    
    // Call original callback
    if (originalCallback) {
      originalCallback(res);
    }
  });
  
  return stats;
}

// Usage
const resource = new Resource(data, link, callback);
const stats = monitorTransfer(resource);
resource.advertise();
```

### Example 8: Custom Timeout and Retry Configuration

```typescript
import { Resource, ResourceStatus } from './Resource';

async function sendWithCustomSettings(
  link: Link,
  data: Buffer,
  options: {
    timeout?: number,
    maxRetries?: number,
    maxAdvRetries?: number,
    compress?: boolean
  } = {}
): Promise<void> {
  return new Promise((resolve, reject) => {
    const resource = new Resource(
      data,
      link,
      (res) => {
        if (res.status === ResourceStatus.COMPLETE) {
          resolve();
        } else {
          reject(new Error(`Transfer failed: ${ResourceStatus[res.status]}`));
        }
      },
      undefined,  // no progress callback
      options.compress ?? true,
      options.timeout
    );
    
    // Set retry limits
    if (options.maxRetries !== undefined) {
      resource.maxRetries = options.maxRetries;
      resource.retriesLeft = options.maxRetries;
    }
    
    if (options.maxAdvRetries !== undefined) {
      resource.maxAdvRetries = options.maxAdvRetries;
    }
    
    resource.advertise();
  });
}

// Usage for unreliable link
sendWithCustomSettings(link, data, {
  timeout: 600,        // 10 minute timeout
  maxRetries: 32,      // More retries
  maxAdvRetries: 8,    // More advertisement retries
  compress: true
})
  .then(() => console.log('Sent successfully'))
  .catch(err => console.error('Failed:', err));

// Usage for fast, reliable link
sendWithCustomSettings(link, data, {
  timeout: 60,         // 1 minute timeout
  maxRetries: 4,       // Fewer retries
  maxAdvRetries: 2,    // Fewer advertisement retries
  compress: false
})
  .then(() => console.log('Sent successfully'))
  .catch(err => console.error('Failed:', err));
```

## Security Considerations

### Encryption

**Link-Based Encryption**
- All resource data encrypted with established link's encryption
- Uses link's authenticated encryption (AES + HMAC or similar)
- No additional encryption configuration needed
- Encryption is transparent to application

**Encryption Properties**:
```typescript
resource.encrypted = true;  // Always true for link transfers
```

**Key Management**:
- Keys derived from link establishment
- Automatic key rotation per link
- No manual key handling required

**Encryption Scope**:
- Covers all resource data
- Includes random hash prefix
- Does not cover hashmap (4-byte map hashes only)
- Advertisement packet encrypted as part of link

### Authentication

**Proof System**
- Receiver generates proof after successful assembly
- Proof = SHA-256(data + resourceHash)
- Only receiver with correct data can generate valid proof
- Sender validates proof before marking transfer complete

**Proof Properties**:
```typescript
// Sender calculates expected proof during creation
const expectedProof = hash(data + resourceHash);

// Receiver generates proof after assembly
const proof = hash(assembledData + resourceHash);

// Sender validates
if (receivedProof.equals(expectedProof)) {
  // Transfer confirmed
}
```

**Non-Repudiation**:
- Proof provides cryptographic confirmation of delivery
- Sender has proof that receiver successfully assembled data
- Cannot be forged without having complete, correct data

### Integrity

**Hash Validation**
- Resource hash calculated before encryption
- Hash = SHA-256(data + randomHash)
- Receiver validates hash after decryption/decompression
- Mismatched hash triggers CORRUPT status

**Multi-Layer Integrity**:
1. **Part-Level**: Map hashes identify individual parts
2. **Resource-Level**: Resource hash validates complete assembly
3. **Link-Level**: Link provides packet-level integrity
4. **Proof-Level**: Proof confirms end-to-end integrity

**Corruption Detection**:
```typescript
const calculatedHash = crypto.createHash('sha256')
  .update(data)
  .update(randomHash)
  .digest();

if (!calculatedHash.equals(advertisedHash)) {
  resource.status = ResourceStatus.CORRUPT;
  // Invoke callback with corruption indication
}
```

### Collision Resistance

**Hashmap Collision Prevention**
- Random hash (4 bytes) provides collision resistance
- Collision detection during hashmap generation
- Automatic regeneration on collision
- Collision guard window limits ambiguity scope

**Collision Detection**:
```typescript
const collisionGuard = new Set<string>();

for (const part of parts) {
  const mapHash = calculateMapHash(part);
  const mapHashStr = mapHash.toString('hex');
  
  if (collisionGuard.has(mapHashStr)) {
    // Collision detected - regenerate with new random hash
    randomHash = crypto.randomBytes(4);
    // Retry hashmap generation
  }
  
  collisionGuard.add(mapHashStr);
}
```

**Collision Probability**:
- 4-byte map hash = 2^32 possibilities
- With random hash, collision probability very low
- Multiple regeneration attempts ensure success

### Privacy

**Metadata Privacy**
- Metadata encrypted as part of resource data
- Only readable by link endpoints
- Cannot be inspected in transit

**Traffic Analysis Resistance**:
- Fixed-size parts (465 bytes) reduce size leakage
- Compression applied before encryption (known limitation)
- Multiple segments appear as separate transfers

**Information Leakage**:
- Advertisement reveals transfer size (encrypted size)
- Number of parts reveals approximate data size
- Compression flag visible in advertisement
- Consider these when privacy is critical

### Threat Mitigation

**Man-in-the-Middle (MITM)**
- Prevented by link establishment (Identity verification)
- All resource data encrypted with link keys
- Tampering detected by integrity checks

**Replay Attacks**
- Link-level sequence numbers prevent replay
- Resource hash includes random component
- Each transfer has unique hash

**Denial of Service (DoS)**
- Resource acceptance requires explicit approval
- Size limits can be enforced before acceptance
- Concurrent transfer limits can be imposed
- Cancellation available at any time

**Data Corruption**
- Hash validation detects corruption
- Status set to CORRUPT on mismatch
- Application can decide on retry/reject

**Eavesdropping**
- Link encryption protects confidentiality
- Only link endpoints can decrypt data
- Transport-level encryption also applies

### Best Practices

**1. Validate Before Accept**
```typescript
link.on('resource', (resource) => {
  // Check size
  if (resource.getTransferSize() > MAX_SIZE) {
    Resource.reject(resource);
    return;
  }
  
  // Check concurrent transfers
  if (activeTransfers >= MAX_CONCURRENT) {
    Resource.reject(resource);
    return;
  }
  
  // Accept
  Resource.accept(resource, storagePath);
});
```

**2. Handle Sensitive Data**
```typescript
// Wipe sensitive data after transfer
resource.setCallback((res) => {
  if (res.status === ResourceStatus.COMPLETE) {
    // Process data
    processData(res.data);
    
    // Wipe from memory
    if (res.data) {
      res.data.fill(0);
    }
    
    // Delete temporary file
    if (res.storagepath) {
      fs.unlinkSync(res.storagepath);
    }
  }
});
```

**3. Verify Link Identity**
```typescript
// Only accept resources from known identities
link.on('resource', (resource) => {
  const remoteIdentity = link.destination?.identity;
  
  if (!isKnownIdentity(remoteIdentity)) {
    console.warn('Resource from unknown identity, rejecting');
    Resource.reject(resource);
    return;
  }
  
  Resource.accept(resource, storagePath);
});
```

**4. Use Metadata Validation**
```typescript
// Validate metadata before processing
resource.setCallback((res) => {
  if (res.status === ResourceStatus.COMPLETE && res.metadata) {
    const metadata = decode(res.metadata) as any;
    
    // Validate filename
    if (!isValidFilename(metadata.filename)) {
      console.error('Invalid filename in metadata');
      if (res.storagepath) fs.unlinkSync(res.storagepath);
      return;
    }
    
    // Validate size matches
    if (res.getDataSize() !== metadata.size) {
      console.error('Size mismatch');
      if (res.storagepath) fs.unlinkSync(res.storagepath);
      return;
    }
    
    // Process valid file
    processFile(res);
  }
});
```

**5. Implement Rate Limiting**
```typescript
const transferLog: Map<string, number[]> = new Map();

link.on('resource', (resource) => {
  const remoteHash = link.destination?.hash.toString('hex');
  if (!remoteHash) {
    Resource.reject(resource);
    return;
  }
  
  const now = Date.now();
  const transfers = transferLog.get(remoteHash) || [];
  
  // Remove transfers older than 1 hour
  const recentTransfers = transfers.filter(t => now - t < 3600000);
  
  // Check rate
  if (recentTransfers.length >= MAX_TRANSFERS_PER_HOUR) {
    console.warn('Rate limit exceeded');
    Resource.reject(resource);
    return;
  }
  
  // Update log
  recentTransfers.push(now);
  transferLog.set(remoteHash, recentTransfers);
  
  // Accept
  Resource.accept(resource, storagePath);
});
```

## Performance Optimization

### Transfer Throughput

**Optimize Window Size**
```typescript
// For fast, low-latency links
resource.windowMax = Resource.WINDOW_MAX_FAST;  // 75
resource.windowMin = 16;

// For slow, high-latency links
resource.windowMax = Resource.WINDOW_MAX_SLOW;  // 10
resource.windowMin = Resource.WINDOW_MIN;       // 2
```

**Throughput Calculation**:
```
Throughput = (window × SDU) / RTT

Examples:
- Fast link (100ms RTT, window=75): 75 × 465 / 0.1 = 349 KB/s
- Slow link (1s RTT, window=10): 10 × 465 / 1 = 4.6 KB/s
```

**Throughput Optimization Tips**:
1. Start with larger initial window for known fast links
2. Monitor RTT and adjust window limits
3. Use multiple concurrent links for parallel transfers
4. Consider link aggregation for high throughput

### Compression Strategies

**When to Compress**:
```typescript
// Compress text, documents, logs
const textResource = new Resource(
  textData,
  link,
  callback,
  undefined,
  true  // Enable compression
);

// Don't compress already-compressed data
const videoResource = new Resource(
  videoData,
  link,
  callback,
  undefined,
  false  // Disable compression
);

// Custom threshold for large files
const largeResource = new Resource(
  data,
  link,
  callback,
  undefined,
  10 * 1024 * 1024  // Only compress if < 10 MB
);
```

**Compression Effectiveness**:
- Text files: 50-80% reduction
- JSON/XML: 60-90% reduction
- Binary data: 0-20% reduction
- Compressed files: No benefit (may increase size)
- Encrypted data: No benefit

**Compression CPU Cost**:
- bzip2 compression: ~10-50 MB/s (CPU-bound)
- Typically 10-30% CPU for large files
- Consider disabling for CPU-constrained devices

### Memory Management

**Stream Large Files**:
```typescript
// For very large files, use file path instead of buffer
const resource = new Resource(
  './large_file.dat',  // File path - streamed
  link,
  callback
);

// Instead of:
// const data = fs.readFileSync('./large_file.dat');  // Loads into memory
// const resource = new Resource(data, link, callback);
```

**Memory Usage Estimates**:
- **Sender**: `totalParts × 500 bytes` (packed parts + hashmap)
- **Receiver**: `totalParts × 469 bytes` (part data + hashmap)
- **Example (1 MB file)**: ~1 MB memory per endpoint

**Memory Optimization Tips**:
1. Use file paths for large files instead of buffers
2. Set storage paths for received files
3. Clean up completed resources promptly
4. Limit concurrent transfers

### Latency Optimization

**Minimize Transfer Initiation**:
```typescript
// Pre-establish link before transfer
await link.identify(remoteIdentity);
// Link now established, transfers will start immediately
```

**Reduce RTT Impact**:
- Window-based transmission amortizes RTT
- Larger windows reduce total time
- Consider link with lower RTT for critical transfers

**Latency Breakdown**:
```
Total Time = (advertisement RTT) + 
             (parts RTT × ceil(totalParts / avgWindow)) +
             (proof RTT) +
             (processing time)
```

### CPU Optimization

**Reduce Hashing Overhead**:
```typescript
// Disable compression for pre-compressed data
const resource = new Resource(data, link, callback, undefined, false);
```

**CPU Usage Breakdown**:
- Compression (bzip2): 10-30% CPU
- Encryption (link): 5-15% CPU
- Hashing (SHA-256): 2-5% CPU
- Hashmap generation: 1-2% CPU

**CPU Optimization Tips**:
1. Disable compression for already-compressed data
2. Use larger segments to amortize overhead
3. Consider hardware encryption acceleration
4. Batch multiple small files instead of many resources

### Segment Size Tuning

**Default Segment Size**: 1 MB - 1 byte

**Adjust for Use Case**:
```typescript
// Smaller segments for frequent progress updates
Resource.MAX_EFFICIENT_SIZE = 512 * 1024;  // 512 KB

// Larger segments for fewer but bigger transfers
Resource.MAX_EFFICIENT_SIZE = 5 * 1024 * 1024;  // 5 MB
```

**Segment Size Trade-offs**:
- **Smaller**: More granular progress, more overhead, slower overall
- **Larger**: Less granular progress, less overhead, faster overall

### Concurrent Transfers

**Parallel Transfers on Multiple Links**:
```typescript
// Transfer different files on different links simultaneously
Promise.all([
  sendFile(link1, file1),
  sendFile(link2, file2),
  sendFile(link3, file3)
])
  .then(() => console.log('All transfers complete'))
  .catch(err => console.error('Some transfers failed:', err));
```

**Concurrent Transfer Limits**:
```typescript
const MAX_CONCURRENT = 5;
let activeSends = 0;

async function sendWithLimit(link: Link, data: Buffer): Promise<void> {
  while (activeSends >= MAX_CONCURRENT) {
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  
  activeSends++;
  try {
    await sendResource(link, data);
  } finally {
    activeSends--;
  }
}
```

### Monitoring and Profiling

**Track Transfer Performance**:
```typescript
interface PerformanceMetrics {
  avgThroughput: number;
  avgRTT: number;
  avgWindow: number;
  compressionRatio: number;
  successRate: number;
}

const metrics: PerformanceMetrics = {
  avgThroughput: 0,
  avgRTT: 0,
  avgWindow: 0,
  compressionRatio: 0,
  successRate: 0
};

let transferCount = 0;
let successCount = 0;

function updateMetrics(resource: Resource): void {
  transferCount++;
  
  if (resource.status === ResourceStatus.COMPLETE) {
    successCount++;
    
    const duration = resource.concludedAt - resource.startTime;
    const throughput = resource.getTransferSize() / duration;
    
    // Running average
    metrics.avgThroughput = 
      (metrics.avgThroughput * (transferCount - 1) + throughput) / transferCount;
    
    metrics.avgRTT = 
      (metrics.avgRTT * (transferCount - 1) + resource.rtt) / transferCount;
    
    metrics.avgWindow = 
      (metrics.avgWindow * (transferCount - 1) + resource.window) / transferCount;
    
    if (resource.isCompressed()) {
      const ratio = resource.getTransferSize() / resource.getDataSize();
      metrics.compressionRatio = 
        (metrics.compressionRatio * (transferCount - 1) + ratio) / transferCount;
    }
  }
  
  metrics.successRate = successCount / transferCount;
  
  // Log periodically
  if (transferCount % 10 === 0) {
    console.log('Performance Metrics:', metrics);
  }
}
```

## Error Handling

### Common Errors

#### 1. Link Not Active

**Symptom**: Error when calling `advertise()` or receiving resource.

**Cause**: Link is not in ACTIVE state.

**Solution**:
```typescript
// Check link state before creating resource
if (link.status !== LinkState.ACTIVE) {
  console.error('Link not active');
  return;
}

const resource = new Resource(data, link, callback);
resource.advertise();
```

#### 2. Transfer Timeout

**Symptom**: Resource status becomes FAILED after long wait.

**Cause**: Parts not received/acknowledged within timeout.

**Solution**:
```typescript
// Increase timeout for slow links
const resource = new Resource(
  data,
  link,
  callback,
  undefined,
  true,
  600  // 10 minute timeout
);

// Or adjust retry settings
resource.maxRetries = 32;
resource.retriesLeft = 32;
```

#### 3. Hash Mismatch (CORRUPT)

**Symptom**: Resource status becomes CORRUPT.

**Cause**: Data corruption during transfer or assembly.

**Solution**:
```typescript
resource.setCallback((res) => {
  if (res.status === ResourceStatus.CORRUPT) {
    console.error('Data corruption detected');
    
    // Retry transfer
    retryTransfer(link, originalData);
  }
});

function retryTransfer(link: Link, data: Buffer): void {
  const resource = new Resource(data, link, callback);
  resource.advertise();
}
```

#### 4. Max Retries Exceeded

**Symptom**: Resource status becomes FAILED after multiple retry attempts.

**Cause**: Persistent link issues preventing part delivery.

**Solution**:
```typescript
resource.setCallback((res) => {
  if (res.status === ResourceStatus.FAILED) {
    if (res.retriesLeft === 0) {
      console.error('Max retries exceeded');
      
      // Check link health
      if (link.status !== LinkState.ACTIVE) {
        console.error('Link is not active');
        // Wait for link to recover
        link.once('active', () => {
          retryTransfer(link, data);
        });
      } else {
        // Link is active but transfer failing
        // May indicate severe network issues
        console.error('Link active but transfer failing');
      }
    }
  }
});
```

#### 5. File Too Large

**Symptom**: Resource creation fails or receiver rejects.

**Cause**: File exceeds reasonable size limits.

**Solution**:
```typescript
// Sender: Check size before creating resource
const MAX_SIZE = 100 * 1024 * 1024;  // 100 MB

if (data.length > MAX_SIZE) {
  console.error('File too large');
  // Split into multiple files or use alternative method
  return;
}

// Receiver: Reject if too large
link.on('resource', (resource) => {
  if (resource.getTransferSize() > MAX_SIZE) {
    console.log('File too large, rejecting');
    Resource.reject(resource);
  } else {
    Resource.accept(resource, storagePath);
  }
});
```

#### 6. Proof Timeout

**Symptom**: Sender resource status becomes FAILED while in AWAITING_PROOF state.

**Cause**: Receiver failed to send proof or proof lost.

**Solution**:
```typescript
// Sender: Increase proof timeout factor
resource.timeoutFactor = Resource.PROOF_TIMEOUT_FACTOR * 2;  // Double timeout

// Receiver: Ensure proof is sent
resource.setCallback((res) => {
  if (res.status === ResourceStatus.COMPLETE) {
    // Proof should be sent automatically
    // If custom flow, ensure prove() is called
    res.prove();
  }
});
```

### Error Recovery Strategies

**Automatic Retry**:
```typescript
async function sendWithRetry(
  link: Link,
  data: Buffer,
  maxAttempts: number = 3
): Promise<void> {
  let attempt = 0;
  
  while (attempt < maxAttempts) {
    attempt++;
    
    try {
      await new Promise<void>((resolve, reject) => {
        const resource = new Resource(
          data,
          link,
          (res) => {
            if (res.status === ResourceStatus.COMPLETE) {
              resolve();
            } else {
              reject(new Error(`Transfer failed: ${res.status}`));
            }
          }
        );
        
        resource.advertise();
      });
      
      // Success
      return;
      
    } catch (error) {
      console.error(`Attempt ${attempt} failed:`, error);
      
      if (attempt < maxAttempts) {
        // Wait before retry
        const delay = Math.pow(2, attempt) * 1000;  // Exponential backoff
        await new Promise(resolve => setTimeout(resolve, delay));
      }
    }
  }
  
  throw new Error(`Failed after ${maxAttempts} attempts`);
}
```

**Link Health Check**:
```typescript
async function sendWithHealthCheck(
  link: Link,
  data: Buffer
): Promise<void> {
  // Check link before transfer
  if (link.status !== LinkState.ACTIVE) {
    throw new Error('Link not active');
  }
  
  // Monitor link during transfer
  const linkClosedHandler = () => {
    console.error('Link closed during transfer');
    resource.cancel();
  };
  
  link.once('closed', linkClosedHandler);
  
  try {
    await new Promise<void>((resolve, reject) => {
      const resource = new Resource(data, link, (res) => {
        if (res.status === ResourceStatus.COMPLETE) {
          resolve();
        } else {
          reject(new Error('Transfer failed'));
        }
      });
      
      resource.advertise();
    });
  } finally {
    link.off('closed', linkClosedHandler);
  }
}
```

**Fallback Strategy**:
```typescript
async function sendWithFallback(
  primaryLink: Link,
  fallbackLink: Link,
  data: Buffer
): Promise<void> {
  try {
    // Try primary link
    await sendResource(primaryLink, data);
  } catch (error) {
    console.warn('Primary link failed, trying fallback');
    
    // Try fallback link
    try {
      await sendResource(fallbackLink, data);
    } catch (fallbackError) {
      throw new Error('Both links failed');
    }
  }
}
```

### Validation Helpers

**Pre-Transfer Validation**:
```typescript
function validateResourceCreation(
  data: Buffer,
  link: Link
): { valid: boolean; error?: string } {
  // Check data
  if (!data || data.length === 0) {
    return { valid: false, error: 'Data is empty' };
  }
  
  // Check link
  if (!link) {
    return { valid: false, error: 'Link is null' };
  }
  
  if (link.status !== LinkState.ACTIVE) {
    return { valid: false, error: 'Link not active' };
  }
  
  // Check size
  if (data.length > 1024 * 1024 * 1024) {  // 1 GB
    return { valid: false, error: 'Data too large' };
  }
  
  return { valid: true };
}

// Usage
const validation = validateResourceCreation(data, link);
if (!validation.valid) {
  console.error('Validation failed:', validation.error);
  return;
}

const resource = new Resource(data, link, callback);
resource.advertise();
```

**Post-Transfer Validation**:
```typescript
function validateCompletedResource(
  resource: Resource
): { valid: boolean; error?: string } {
  if (resource.status !== ResourceStatus.COMPLETE) {
    return { valid: false, error: `Invalid status: ${resource.status}` };
  }
  
  if (!resource.data) {
    return { valid: false, error: 'No data present' };
  }
  
  // Validate hash
  const hash = crypto.createHash('sha256')
    .update(resource.data)
    .update(resource.randomHash!)
    .digest();
  
  if (!hash.equals(resource.hash!)) {
    return { valid: false, error: 'Hash mismatch' };
  }
  
  return { valid: true };
}

// Usage
resource.setCallback((res) => {
  const validation = validateCompletedResource(res);
  if (!validation.valid) {
    console.error('Validation failed:', validation.error);
    return;
  }
  
  // Process validated resource
  processData(res.data!);
});
```

### Logging and Debugging

**Comprehensive Logging**:
```typescript
function createResourceWithLogging(
  data: Buffer,
  link: Link,
  callback: (res: Resource) => void
): Resource {
  console.log('[Resource] Creating resource');
  console.log(`  Data size: ${data.length} bytes`);
  console.log(`  Link: ${link.linkId?.toString('hex')}`);
  
  const resource = new Resource(
    data,
    link,
    (res) => {
      console.log('[Resource] Transfer complete');
      console.log(`  Status: ${ResourceStatus[res.status]}`);
      console.log(`  Parts: ${res.sentParts}/${res.totalParts}`);
      console.log(`  RTT: ${(res.rtt * 1000).toFixed(1)}ms`);
      console.log(`  Window: ${res.window}`);
      
      callback(res);
    },
    (res) => {
      const progress = res.getProgress();
      const percent = (progress * 100).toFixed(1);
      
      if (res.getSegments() > 1) {
        const segProgress = res.getSegmentProgress();
        const segPercent = (segProgress * 100).toFixed(1);
        console.log(
          `[Resource] Progress: ${percent}% ` +
          `(Segment ${res.segmentIndex}/${res.totalSegments}: ${segPercent}%)`
        );
      } else {
        console.log(`[Resource] Progress: ${percent}%`);
      }
    }
  );
  
  console.log('[Resource] Resource created');
  console.log(`  Hash: ${resource.hash?.toString('hex')}`);
  console.log(`  Parts: ${resource.totalParts}`);
  console.log(`  Segments: ${resource.totalSegments}`);
  console.log(`  Compressed: ${resource.compressed}`);
  
  return resource;
}
```

## Integration Guide

### With Link System

**Link Lifecycle Integration**:
```typescript
import { Link, LinkState } from './Link';
import { Resource, ResourceStatus } from './Resource';

// Setup link resource handler
link.on('resource', (resource: Resource) => {
  console.log('Incoming resource');
  Resource.accept(resource, storagePath);
});

// Wait for link to be active
link.on('established', () => {
  console.log('Link established, ready for transfers');
  
  // Now safe to send resources
  const resource = new Resource(data, link, callback);
  resource.advertise();
});

// Handle link closure
link.on('closed', () => {
  console.log('Link closed');
  // Any ongoing transfers will fail
});
```

### With Destination System

**Destination-Based Transfers**:
```typescript
import { Destination } from './Destination';
import { Link } from './Link';
import { Resource } from './Resource';

async function sendToDestination(
  destination: Destination,
  data: Buffer
): Promise<void> {
  // Establish link to destination
  const link = await new Promise<Link>((resolve, reject) => {
    const link = destination.createLink((lnk, established) => {
      if (established) {
        resolve(lnk);
      } else {
        reject(new Error('Link establishment failed'));
      }
    });
  });
  
  // Send resource over established link
  await new Promise<void>((resolve, reject) => {
    const resource = new Resource(data, link, (res) => {
      if (res.status === ResourceStatus.COMPLETE) {
        resolve();
      } else {
        reject(new Error('Transfer failed'));
      }
    });
    
    resource.advertise();
  });
}
```

### With Transport Layer

**Transport Integration** (typically automatic):
```typescript
// Resource packets automatically routed through Transport
// No explicit Transport integration needed

// However, can access transport-level information
resource.setCallback((res) => {
  if (res.status === ResourceStatus.COMPLETE) {
    // Check transport statistics
    const stats = Transport.getStatistics();
    console.log('Transport sent:', stats.totalSent);
    console.log('Transport received:', stats.totalReceived);
  }
});
```

### With Packet System

**Custom Packet Contexts** (advanced):
```typescript
// Resources use specific packet contexts:
// - RESOURCE_ADV: Advertisement
// - RESOURCE: Part data
// - RESOURCE_REQ: Part request
// - RESOURCE_HMU: Hashmap update
// - RESOURCE_PRF: Proof
// - RESOURCE_ICL: Initiator cancel
// - RESOURCE_RCL: Receiver cancel

// Can monitor resource packets
link.on('packet', (packet: Packet) => {
  switch (packet.context) {
    case PacketContext.RESOURCE_ADV:
      console.log('Resource advertisement received');
      break;
    case PacketContext.RESOURCE:
      console.log('Resource part received');
      break;
    case PacketContext.RESOURCE_PRF:
      console.log('Resource proof received');
      break;
  }
});
```

### With Channel System

**Resource over Channel** (higher-level abstraction):
```typescript
import { Channel } from './Channel';
import { Resource } from './Resource';

// Channels can use resources for bulk data transfer
channel.on('message', async (message: any) => {
  if (message.type === 'file_request') {
    // Send file as resource
    const fileData = fs.readFileSync(message.filename);
    
    const resource = new Resource(
      fileData,
      channel.link,
      (res) => {
        if (res.status === ResourceStatus.COMPLETE) {
          channel.send({ type: 'file_complete', filename: message.filename });
        }
      }
    );
    
    resource.advertise();
  }
});
```

### Application-Level Integration

**RESTful API Integration**:
```typescript
import express from 'express';
import multer from 'multer';

const app = express();
const upload = multer({ dest: 'uploads/' });

// Send file endpoint
app.post('/send/:linkId', upload.single('file'), async (req, res) => {
  const linkId = req.params.linkId;
  const link = findLink(linkId);
  
  if (!link) {
    return res.status(404).json({ error: 'Link not found' });
  }
  
  const fileData = fs.readFileSync(req.file!.path);
  
  try {
    await sendResource(link, fileData);
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  } finally {
    fs.unlinkSync(req.file!.path);
  }
});

// Status endpoint
app.get('/resource/:hash', (req, res) => {
  const hash = Buffer.from(req.params.hash, 'hex');
  const resource = findResource(hash);
  
  if (!resource) {
    return res.status(404).json({ error: 'Resource not found' });
  }
  
  res.json({
    status: ResourceStatus[resource.status],
    progress: resource.getProgress(),
    size: resource.getTransferSize(),
    parts: resource.getParts(),
    compressed: resource.isCompressed()
  });
});
```

## Best Practices

### 1. Resource Lifecycle Management

**Create Resources On-Demand**:
```typescript
// Good: Create when needed
function sendWhenReady(link: Link, data: Buffer): void {
  if (link.status === LinkState.ACTIVE) {
    const resource = new Resource(data, link, callback);
    resource.advertise();
  } else {
    link.once('established', () => {
      const resource = new Resource(data, link, callback);
      resource.advertise();
    });
  }
}

// Avoid: Creating resources in advance
const resource = new Resource(data, link, callback);  // Link may not be ready
// Wait...
resource.advertise();  // May fail if link not active
```

**Clean Up Completed Resources**:
```typescript
const activeResources = new Map<string, Resource>();

function startTransfer(link: Link, data: Buffer): void {
  const resource = new Resource(
    data,
    link,
    (res) => {
      // Process completion
      handleCompletion(res);
      
      // Remove from active tracking
      const hash = res.hash!.toString('hex');
      activeResources.delete(hash);
    }
  );
  
  const hash = resource.hash!.toString('hex');
  activeResources.set(hash, resource);
  
  resource.advertise();
}
```

### 2. Error Handling Patterns

**Always Check Status in Callback**:
```typescript
const resource = new Resource(data, link, (res) => {
  switch (res.status) {
    case ResourceStatus.COMPLETE:
      console.log('Success');
      break;
      
    case ResourceStatus.FAILED:
      console.error('Failed');
      retryOrNotify(res);
      break;
      
    case ResourceStatus.CORRUPT:
      console.error('Corruption detected');
      retryTransfer(link, data);
      break;
      
    default:
      console.error('Unexpected status:', res.status);
  }
});
```

**Implement Timeout Safety**:
```typescript
async function sendWithTimeout(
  link: Link,
  data: Buffer,
  timeoutMs: number = 300000  // 5 minutes
): Promise<void> {
  return new Promise((resolve, reject) => {
    let completed = false;
    
    const timeoutId = setTimeout(() => {
      if (!completed) {
        completed = true;
        reject(new Error('Transfer timeout'));
      }
    }, timeoutMs);
    
    const resource = new Resource(data, link, (res) => {
      if (!completed) {
        completed = true;
        clearTimeout(timeoutId);
        
        if (res.status === ResourceStatus.COMPLETE) {
          resolve();
        } else {
          reject(new Error('Transfer failed'));
        }
      }
    });
    
    resource.advertise();
  });
}
```

### 3. Progress Reporting

**Throttle Progress Updates**:
```typescript
function createWithThrottledProgress(
  data: Buffer,
  link: Link,
  onProgress: (progress: number) => void
): Resource {
  let lastUpdate = 0;
  const updateInterval = 500;  // 500ms
  
  return new Resource(
    data,
    link,
    callback,
    (res) => {
      const now = Date.now();
      if (now - lastUpdate >= updateInterval) {
        lastUpdate = now;
        onProgress(res.getProgress());
      }
    }
  );
}
```

**Meaningful Progress Display**:
```typescript
function displayProgress(resource: Resource): void {
  const progress = resource.getProgress();
  const percent = (progress * 100).toFixed(1);
  
  const transferredKB = (resource.getTransferSize() * progress / 1024).toFixed(1);
  const totalKB = (resource.getTransferSize() / 1024).toFixed(1);
  
  const bar = '█'.repeat(Math.floor(progress * 20)) + 
              '░'.repeat(20 - Math.floor(progress * 20));
  
  process.stdout.write(
    `\r[${bar}] ${percent}% (${transferredKB}/${totalKB} KB)`
  );
}
```

### 4. Compression Configuration

**Choose Compression Wisely**:
```typescript
function shouldCompress(data: Buffer, filename?: string): boolean {
  // Check file extension
  if (filename) {
    const ext = path.extname(filename).toLowerCase();
    const compressedExts = ['.zip', '.gz', '.jpg', '.png', '.mp4', '.mp3'];
    if (compressedExts.includes(ext)) {
      return false;  // Already compressed
    }
  }
  
  // Check data size
  if (data.length > 64 * 1024 * 1024) {
    return false;  // Too large
  }
  
  // Check data entropy (simplified)
  const uniqueBytes = new Set(data).size;
  if (uniqueBytes / data.length > 0.9) {
    return false;  // High entropy, probably already compressed/encrypted
  }
  
  return true;
}

// Usage
const compress = shouldCompress(data, filename);
const resource = new Resource(data, link, callback, undefined, compress);
```

### 5. Concurrent Transfer Management

**Limit Concurrent Transfers**:
```typescript
class TransferQueue {
  private queue: Array<() => Promise<void>> = [];
  private active = 0;
  private maxConcurrent: number;
  
  constructor(maxConcurrent: number = 3) {
    this.maxConcurrent = maxConcurrent;
  }
  
  async add(transfer: () => Promise<void>): Promise<void> {
    if (this.active >= this.maxConcurrent) {
      await new Promise<void>(resolve => {
        this.queue.push(async () => {
          await transfer();
          resolve();
        });
      });
    } else {
      this.active++;
      try {
        await transfer();
      } finally {
        this.active--;
        this.processQueue();
      }
    }
  }
  
  private async processQueue(): Promise<void> {
    if (this.queue.length > 0 && this.active < this.maxConcurrent) {
      this.active++;
      const transfer = this.queue.shift()!;
      try {
        await transfer();
      } finally {
        this.active--;
        this.processQueue();
      }
    }
  }
}

// Usage
const queue = new TransferQueue(3);

for (const file of files) {
  await queue.add(() => sendFile(link, file));
}
```

### 6. Metadata Best Practices

**Standardize Metadata Format**:
```typescript
interface StandardMetadata {
  filename: string;
  size: number;
  timestamp: number;
  mimeType: string;
  checksum?: string;
  version?: string;
}

function packStandardMetadata(metadata: StandardMetadata, data: Buffer): Buffer {
  const packed = Buffer.from(encode(metadata));
  const sizePrefix = Buffer.alloc(3);
  sizePrefix.writeUIntBE(packed.length, 0, 3);
  
  return Buffer.concat([sizePrefix, packed, data]);
}

function unpackStandardMetadata(data: Buffer): { metadata: StandardMetadata; data: Buffer } {
  const size = data.readUIntBE(0, 3);
  const packed = data.slice(3, 3 + size);
  const metadata = decode(packed) as StandardMetadata;
  const content = data.slice(3 + size);
  
  return { metadata, data: content };
}
```

### 7. Security Practices

**Validate All Inputs**:
```typescript
link.on('resource', (resource: Resource) => {
  // Validate size
  if (resource.getTransferSize() > MAX_ALLOWED_SIZE) {
    Resource.reject(resource);
    return;
  }
  
  // Validate sender identity
  if (!isTrustedIdentity(link.destination?.identity)) {
    Resource.reject(resource);
    return;
  }
  
  // Validate metadata if present
  if (resource.hasMetadata) {
    resource.setCallback((res) => {
      if (res.status === ResourceStatus.COMPLETE) {
        if (!validateMetadata(res.metadata)) {
          // Delete invalid file
          if (res.storagepath) fs.unlinkSync(res.storagepath);
          return;
        }
        processFile(res);
      }
    });
  }
  
  Resource.accept(resource, storagePath);
});
```

### 8. Testing Strategies

**Unit Test Resource Creation**:
```typescript
import { describe, it, expect } from '@jest/globals';

describe('Resource', () => {
  it('should create resource with valid data', () => {
    const data = Buffer.from('test data');
    const resource = new Resource(data, link, callback);
    
    expect(resource.status).toBe(ResourceStatus.QUEUED);
    expect(resource.totalParts).toBeGreaterThan(0);
    expect(resource.hash).toBeDefined();
  });
  
  it('should handle compression correctly', () => {
    const data = Buffer.alloc(1024, 'a');
    const resource = new Resource(data, link, callback, undefined, true);
    
    expect(resource.compressed).toBe(true);
    expect(resource.compressedSize).toBeLessThan(data.length);
  });
});
```

**Integration Test Transfers**:
```typescript
describe('Resource Transfer', () => {
  it('should transfer data successfully', async () => {
    const data = Buffer.from('test data');
    
    // Setup receiver
    const receivePromise = new Promise<Buffer>((resolve) => {
      link2.on('resource', (resource: Resource) => {
        resource.setCallback((res) => {
          if (res.status === ResourceStatus.COMPLETE) {
            resolve(res.data!);
          }
        });
        Resource.accept(resource);
      });
    });
    
    // Send resource
    const sendPromise = new Promise<void>((resolve, reject) => {
      const resource = new Resource(data, link1, (res) => {
        if (res.status === ResourceStatus.COMPLETE) {
          resolve();
        } else {
          reject(new Error('Send failed'));
        }
      });
      resource.advertise();
    });
    
    await Promise.all([sendPromise, receivePromise]);
    const received = await receivePromise;
    
    expect(received.equals(data)).toBe(true);
  });
});
```

## Troubleshooting

### Issue 1: Resource Won't Advertise

**Symptoms**:
- `advertise()` throws error
- No advertisement packet sent
- Resource stays in QUEUED state

**Diagnostic Steps**:
```typescript
// Check link state
console.log('Link status:', link.status);
console.log('Link active:', link.status === LinkState.ACTIVE);

// Check resource state
console.log('Resource status:', ResourceStatus[resource.status]);
console.log('Already advertised:', resource.advertisementPacket !== undefined);

// Check data
console.log('Has data:', resource.data !== undefined);
console.log('Has hash:', resource.hash !== undefined);
console.log('Has hashmap:', resource.hashmap.length > 0);
```

**Solutions**:
1. Ensure link is in ACTIVE state
2. Don't call `advertise()` multiple times
3. Verify data was loaded correctly
4. Check for errors during resource creation

### Issue 2: Slow Transfer Speed

**Symptoms**:
- Transfer takes much longer than expected
- Low throughput
- Progress updates very slow

**Diagnostic Steps**:
```typescript
// Check window size
console.log('Current window:', resource.window);
console.log('Window max:', resource.windowMax);
console.log('Window min:', resource.windowMin);

// Check RTT
console.log('RTT:', resource.rtt, 'seconds');

// Check rate
const rate = resource.rttRxdBytes / resource.rtt;
console.log('Rate:', rate, 'bytes/second');

// Check retries
console.log('Retries left:', resource.retriesLeft);
console.log('Max retries:', resource.maxRetries);
```

**Solutions**:
1. Increase window max for fast links
2. Check link quality (RTT, packet loss)
3. Disable compression for already-compressed data
4. Use file path instead of buffer for large files

### Issue 3: Transfer Stalls

**Symptoms**:
- Progress stops updating
- Transfer neither completes nor fails
- Watchdog seems inactive

**Diagnostic Steps**:
```typescript
// Check transfer state
console.log('Status:', ResourceStatus[resource.status]);
console.log('Sent parts:', resource.sentParts);
console.log('Total parts:', resource.totalParts);
console.log('Outstanding:', resource.outstandingParts);

// Check timing
console.log('Last activity:', Date.now() / 1000 - resource.lastActivity, 'seconds ago');
console.log('Timeout:', resource.timeout, 'seconds');

// Check watchdog
console.log('Watchdog ID:', resource.watchdogJobId);
```

**Solutions**:
1. Check if watchdog is running
2. Verify link is still active
3. Check for network issues
4. Manually cancel and retry transfer

### Issue 4: Hash Mismatch (CORRUPT)

**Symptoms**:
- Transfer completes but status is CORRUPT
- Receiver cannot validate hash
- Data integrity check fails

**Diagnostic Steps**:
```typescript
// Check hashes
console.log('Advertised hash:', resource.hash?.toString('hex'));
console.log('Random hash:', resource.randomHash?.toString('hex'));

// Manually validate
const calculatedHash = crypto.createHash('sha256')
  .update(resource.data!)
  .update(resource.randomHash!)
  .digest();
  
console.log('Calculated hash:', calculatedHash.toString('hex'));
console.log('Match:', calculatedHash.equals(resource.hash!));

// Check for corruption indicators
console.log('Data size:', resource.data?.length);
console.log('Expected size:', resource.totalSize);
```

**Solutions**:
1. Retry transfer
2. Check for link encryption issues
3. Verify decompression worked correctly
4. Check for memory corruption

### Issue 5: Out of Memory

**Symptoms**:
- Process crashes with OOM error
- High memory usage during transfers
- System becomes unresponsive

**Diagnostic Steps**:
```typescript
// Check memory usage
console.log('Process memory:', process.memoryUsage());

// Check resource sizes
console.log('Data size:', resource.data?.length);
console.log('Parts count:', resource.parts.length);
console.log('Hashmap size:', resource.hashmap.length * 4);

// Check concurrent transfers
console.log('Active resources:', activeResources.size);
```

**Solutions**:
1. Use file paths instead of buffers
2. Set storage paths for received files
3. Limit concurrent transfers
4. Split very large files into multiple resources

### Issue 6: Receiver Not Getting Advertisement

**Symptoms**:
- Sender advertises but receiver doesn't trigger 'resource' event
- No resource handler called
- Transfer never starts

**Diagnostic Steps**:
```typescript
// Sender: Check advertisement sent
console.log('Advertisement sent:', resource.advSent);
console.log('Advertisement packet:', resource.advertisementPacket);

// Receiver: Check event handlers
console.log('Resource handlers:', link.listenerCount('resource'));

// Check packet reception
link.on('packet', (packet) => {
  if (packet.context === PacketContext.RESOURCE_ADV) {
    console.log('Advertisement packet received');
  }
});
```

**Solutions**:
1. Verify link is established on both ends
2. Check that receiver has 'resource' event handler
3. Verify packet routing (Transport layer)
4. Check for firewall/network issues

### Diagnostic Tools

**Resource Inspector**:
```typescript
function inspectResource(resource: Resource): void {
  console.log('=== Resource Inspection ===');
  console.log('Status:', ResourceStatus[resource.status]);
  console.log('Initiator:', resource.initiator);
  console.log('Hash:', resource.hash?.toString('hex'));
  console.log('Size:', resource.size, 'bytes');
  console.log('Data Size:', resource.totalSize, 'bytes');
  console.log('Parts:', resource.sentParts ?? resource.receivedCount, '/', resource.totalParts);
  console.log('Progress:', (resource.getProgress() * 100).toFixed(1), '%');
  console.log('Window:', resource.window, '(max:', resource.windowMax, ')');
  console.log('RTT:', resource.rtt, 'seconds');
  console.log('Retries:', resource.retriesLeft, '/', resource.maxRetries);
  console.log('Compressed:', resource.compressed);
  console.log('Encrypted:', resource.encrypted);
  console.log('Segments:', resource.segmentIndex, '/', resource.totalSegments);
  console.log('Last Activity:', Date.now() / 1000 - resource.lastActivity, 'seconds ago');
  console.log('========================');
}
```

**Link Health Check**:
```typescript
function checkLinkHealth(link: Link): void {
  console.log('=== Link Health ===');
  console.log('Status:', link.status);
  console.log('RTT:', link.rtt, 'seconds');
  console.log('Quality:', link.quality);
  console.log('Packets sent:', link.sentPackets);
  console.log('Packets received:', link.receivedPackets);
  console.log('Active:', link.status === LinkState.ACTIVE);
  console.log('==================');
}
```

**Performance Monitor**:
```typescript
class ResourceMonitor {
  private startTime: number;
  private checkpoints: Array<{ time: number; progress: number }> = [];
  
  constructor(private resource: Resource) {
    this.startTime = Date.now();
    this.setupMonitoring();
  }
  
  private setupMonitoring(): void {
    const interval = setInterval(() => {
      const progress = this.resource.getProgress();
      this.checkpoints.push({
        time: Date.now(),
        progress
      });
      
      if (this.resource.status === ResourceStatus.COMPLETE ||
          this.resource.status === ResourceStatus.FAILED ||
          this.resource.status === ResourceStatus.CORRUPT) {
        clearInterval(interval);
        this.printReport();
      }
    }, 1000);
  }
  
  private printReport(): void {
    console.log('\n=== Transfer Report ===');
    console.log('Status:', ResourceStatus[this.resource.status]);
    console.log('Duration:', (Date.now() - this.startTime) / 1000, 'seconds');
    console.log('Final progress:', (this.resource.getProgress() * 100).toFixed(1), '%');
    
    if (this.checkpoints.length > 1) {
      const avgSpeed = this.calculateAvgSpeed();
      console.log('Avg speed:', avgSpeed.toFixed(1), 'KB/s');
    }
    
    console.log('====================\n');
  }
  
  private calculateAvgSpeed(): number {
    const duration = (Date.now() - this.startTime) / 1000;
    const bytes = this.resource.getTransferSize() * this.resource.getProgress();
    return (bytes / 1024) / duration;
  }
}

// Usage
const monitor = new ResourceMonitor(resource);
resource.advertise();
```

## Migration Notes

### From Python to TypeScript

**Key Differences**:

1. **Constructor Signature**:
```python
# Python
resource = RNS.Resource(
    data,
    link,
    callback=callback,
    progress_callback=progress_callback,
    auto_compress=True,
    timeout=None
)
```

```typescript
// TypeScript
const resource = new Resource(
    data,
    link,
    callback,
    progressCallback,
    true,      // auto_compress
    undefined  // timeout
);
```

2. **Status Enum**:
```python
# Python
if resource.status == RNS.Resource.COMPLETE:
    print("Done")
```

```typescript
// TypeScript
if (resource.status === ResourceStatus.COMPLETE) {
    console.log("Done");
}
```

3. **Async/Promise Pattern**:
```python
# Python (synchronous callback)
def callback(resource):
    if resource.status == RNS.Resource.COMPLETE:
        print("Done")

resource = RNS.Resource(data, link, callback=callback)
resource.advertise()
```

```typescript
// TypeScript (can use Promises)
async function sendResource(link: Link, data: Buffer): Promise<void> {
    return new Promise((resolve, reject) => {
        const resource = new Resource(data, link, (res) => {
            if (res.status === ResourceStatus.COMPLETE) {
                resolve();
            } else {
                reject(new Error('Failed'));
            }
        });
        resource.advertise();
    });
}

await sendResource(link, data);
```

4. **File Handling**:
```python
# Python - automatically handles file paths
resource = RNS.Resource("/path/to/file", link)
```

```typescript
// TypeScript - can pass file path or read manually
const resource = new Resource("/path/to/file", link, callback);
// Or
const data = fs.readFileSync("/path/to/file");
const resource = new Resource(data, link, callback);
```

5. **Static Methods**:
```python
# Python
RNS.Resource.accept(resource)
```

```typescript
// TypeScript
Resource.accept(resource);
```

6. **Event Handling**:
```python
# Python
def resource_callback(resource):
    print("Resource:", resource)

link.resource_callback = resource_callback
```

```typescript
// TypeScript
link.on('resource', (resource: Resource) => {
    console.log('Resource:', resource);
});
```

### Migration Checklist

- [ ] Update import statements to TypeScript modules
- [ ] Change callback registration from properties to event emitters
- [ ] Convert status checks to use `ResourceStatus` enum
- [ ] Update error handling to use TypeScript error types
- [ ] Use TypeScript type annotations for parameters
- [ ] Replace synchronous callbacks with async/Promise patterns where appropriate
- [ ] Update file I/O to use `fs` module methods
- [ ] Convert property access to match TypeScript naming conventions
- [ ] Add type guards for optional properties
- [ ] Update unit tests to TypeScript testing framework

### Example Migration

**Python Code**:
```python
import RNS

def send_file(destination, file_path):
    def on_complete(resource):
        if resource.status == RNS.Resource.COMPLETE:
            print("File sent successfully")
        else:
            print("Transfer failed")
    
    link = RNS.Link(destination)
    
    def on_link_established(link):
        with open(file_path, 'rb') as f:
            data = f.read()
        
        resource = RNS.Resource(
            data,
            link,
            callback=on_complete,
            auto_compress=True
        )
        resource.advertise()
    
    link.set_link_established_callback(on_link_established)

# Receive
def on_resource(resource):
    RNS.Resource.accept(resource, "/tmp/received_file")

link.resource_callback = on_resource
```

**TypeScript Code**:
```typescript
import { Destination } from './Destination';
import { Link } from './Link';
import { Resource, ResourceStatus } from './Resource';
import * as fs from 'fs';

async function sendFile(
    destination: Destination,
    filePath: string
): Promise<void> {
    return new Promise((resolve, reject) => {
        const link = destination.createLink((lnk, established) => {
            if (!established) {
                reject(new Error('Link establishment failed'));
                return;
            }
            
            const data = fs.readFileSync(filePath);
            
            const resource = new Resource(
                data,
                lnk,
                (res) => {
                    if (res.status === ResourceStatus.COMPLETE) {
                        console.log('File sent successfully');
                        resolve();
                    } else {
                        console.log('Transfer failed');
                        reject(new Error('Transfer failed'));
                    }
                },
                undefined,  // progress callback
                true        // auto_compress
            );
            
            resource.advertise();
        });
    });
}

// Receive
link.on('resource', (resource: Resource) => {
    Resource.accept(resource, '/tmp/received_file');
});
```

---

## See Also

- **[Resource_Summary.md](Resource_Summary.md)**: Architecture overview, workflows, and diagrams
- **[Link_Reference.md](Link_Reference.md)**: Link establishment and management
- **[Packet_Reference.md](Packet_Reference.md)**: Packet structure and handling
- **[Channel_Reference.md](Channel_Reference.md)**: Higher-level messaging over links

---

*This reference provides comprehensive documentation for the Resource system. For conceptual overviews and architectural diagrams, see the Resource Summary documentation.*
