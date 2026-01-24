# StreamBuffer Module - API Reference

## Table of Contents
1. [Quick Start](#quick-start)
2. [Overview](#overview)
3. [Core Classes](#core-classes)
4. [StreamDataMessage API](#streamdatamessage-api)
5. [RawChannelReader API](#rawchannelreader-api)
6. [RawChannelWriter API](#rawchannelwriter-api)
7. [ChannelStream API](#channelstream-api)
8. [Constants](#constants)
9. [Usage Examples](#usage-examples)
10. [Performance Optimization](#performance-optimization)
11. [Error Handling](#error-handling)
12. [Integration Guide](#integration-guide)
13. [Best Practices](#best-practices)
14. [Troubleshooting](#troubleshooting)
15. [Migration Notes](#migration-notes)
16. [See Also](#see-also)

---

## Quick Start

```typescript
import { ChannelStream, RawChannelReader, RawChannelWriter } from './StreamBuffer';
import { Channel } from './Channel';

// Create bidirectional stream
const channel: Channel = /* your channel */;
const { reader, writer } = ChannelStream.createBidirectionalBuffer(
    0,  // receive on stream 0
    1,  // send on stream 1
    channel,
    (readyBytes) => {
        console.log(`${readyBytes} bytes ready to read`);
    }
);

// Write data
const data = Buffer.from("Hello, streaming world!");
const written = writer.write(data);

// Read data (in callback or later)
const received = reader.read(1024);
if (received) {
    console.log(`Received: ${received.toString()}`);
}

// Clean shutdown
await writer.close();  // Sends EOF
reader.close();
```

---

## Overview

### Purpose

The StreamBuffer module transforms Reticulum's message-based Channels into **continuous stream-based communication**, providing:
- **File-like I/O interface** for sending and receiving data
- **Automatic buffering** on both input and output
- **Transparent compression** (bz2) when beneficial
- **Chunking** of large data into MDU-compliant messages
- **Stream multiplexing** using 14-bit stream IDs (0-16383)
- **Clean stream termination** with EOF signaling

### Design Philosophy

**Stream Abstraction**: Present familiar file-like `read()` and `write()` operations over packet-based networking.

**Automatic Optimization**: Handle compression, chunking, and buffering transparently without application intervention.

**Multiplexing**: Support multiple independent streams over a single Channel using stream IDs.

**Non-Blocking**: Callback-driven architecture for asynchronous data arrival.

### Architecture

```
Application Layer
    ↓ read() / write()
┌─────────────────────────────────┐
│  RawChannelReader / Writer      │  ← Stream abstraction
│  - Buffering                    │
│  - Compression                  │
│  - Chunking                     │
└─────────────────────────────────┘
    ↓ StreamDataMessage
┌─────────────────────────────────┐
│  Channel                        │  ← Message passing
│  - Reliability                  │
│  - Ordering                     │
└─────────────────────────────────┘
    ↓ Packets
┌─────────────────────────────────┐
│  Link                           │  ← Transport
└─────────────────────────────────┘
```

---

## Core Classes

### StreamDataMessage

System message type carrying stream data over Channels.

**Purpose**: Protocol message encapsulating stream data with metadata (stream ID, EOF flag, compression flag).

**Key Features**:
- 14-bit stream ID (0-16383)
- EOF flag for stream termination
- Compression flag (bz2)
- 2-byte header + variable data
- 8-byte total overhead (2 header + 6 channel envelope)

### RawChannelReader

Buffered input stream for receiving data from a Channel.

**Purpose**: Accumulate incoming StreamDataMessage data and provide file-like read interface.

**Key Features**:
- Internal buffer with automatic accumulation
- Callback system for data arrival notifications
- Transparent decompression
- EOF detection
- Non-blocking reads

### RawChannelWriter

Buffered output stream for sending data over a Channel.

**Purpose**: Convert application writes into appropriately-sized StreamDataMessage with optional compression.

**Key Features**:
- Automatic chunking (max 16 KB per chunk)
- Adaptive compression (tries multiple segment sizes)
- MDU-aware transmission
- EOF signaling on close
- Waits for channel readiness

### ChannelStream

Static factory for creating stream abstractions.

**Purpose**: Simplify creation of readers, writers, and bidirectional streams.

**Key Features**:
- Factory pattern for consistent creation
- Bidirectional stream support
- Optional callback registration

---

## StreamDataMessage API

### Constructor

#### `constructor()`

Create a StreamDataMessage for deserialization (internal use).

**Usage**: Internal only. Use `StreamDataMessage.create()` to construct messages for transmission.

```typescript
const message = new StreamDataMessage();  // For unpacking only
```

### Static Methods

#### `static create(streamId: number, data?: Buffer, eof?: boolean, compressed?: boolean): StreamDataMessage`

Factory method to create a StreamDataMessage for transmission.

**Parameters**:
- `streamId` (number): Unique stream identifier (0-16383)
- `data` (Buffer, optional): Data payload (defaults to empty buffer)
- `eof` (boolean, optional): End-of-file flag (defaults to false)
- `compressed` (boolean, optional): Whether data is bz2 compressed (defaults to false)

**Returns**: StreamDataMessage instance ready to send

**Throws**: Error if streamId is out of range (0-16383)

**Example**:
```typescript
// Create message with data
const msg = StreamDataMessage.create(42, Buffer.from("Hello"), false, false);

// Create EOF message
const eofMsg = StreamDataMessage.create(42, Buffer.alloc(0), true, false);

// Create compressed message
const compressedData = bz2.compress(Buffer.from("Large data..."));
const compMsg = StreamDataMessage.create(42, compressedData, false, true);
```

### Instance Methods

#### `pack(): Buffer`

Serialize the message into binary format for transmission.

**Returns**: Buffer containing packed binary message

**Throws**: Error if streamId has not been set

**Binary Format**:
```
Bytes 0-1: Header (16 bits)
  - Bit 15: EOF flag (1 = EOF)
  - Bit 14: Compressed flag (1 = compressed)
  - Bits 0-13: Stream ID (0-16383)
Bytes 2+: Data payload
```

**Example**:
```typescript
const msg = StreamDataMessage.create(100, Buffer.from("Test"));
const packed = msg.pack();
// packed = <02 64 54 65 73 74> (0x0264 = stream 100, "Test")
```

#### `unpack(raw: Buffer): void`

Deserialize binary data into message properties.

**Parameters**:
- `raw` (Buffer): Raw binary data to deserialize

**Behavior**:
- Decodes 2-byte header
- Extracts stream ID, EOF flag, compression flag
- Decompresses data if compression flag is set
- Populates message properties

**Example**:
```typescript
const message = new StreamDataMessage();
message.unpack(rawData);
console.log(`Stream ${message.streamId}, EOF: ${message.eof}, Data: ${message.data.length} bytes`);
```

### Properties

#### `streamId: number | undefined`

Stream identifier (0-16383). Undefined until set or unpacked.

#### `compressed: boolean`

Whether the data payload is bz2 compressed.

#### `data: Buffer`

Data payload (decompressed if received compressed).

#### `eof: boolean`

End-of-file flag. True indicates no more data will be sent on this stream.

### Static Properties

#### `static MSGTYPE: SystemMessageTypes`

Message type identifier for Channel registration (SystemMessageTypes.SMT_STREAM_DATA).

#### `static STREAM_ID_MAX: 0x3fff`

Maximum valid stream ID (16383).

#### `static OVERHEAD: 8`

Total overhead per message (2 header + 6 channel envelope).

#### `static MAX_DATA_LEN: 16384`

Default maximum data length per message (16 KB - overhead).

---

## RawChannelReader API

### Constructor

#### `constructor(streamId: number, channel: Channel)`

Create a RawChannelReader for receiving data from a Channel.

**Parameters**:
- `streamId` (number): Unique stream identifier (0-16383)
- `channel` (Channel): The Channel to receive data from

**Throws**: Error if streamId is out of valid range

**Behavior**:
- Registers StreamDataMessage type with Channel
- Adds message handler to process incoming messages
- Initializes internal buffer

**Example**:
```typescript
const reader = new RawChannelReader(0, channel);
```

**Note**: Prefer using `ChannelStream.createReader()` factory method.

### Instance Methods

#### `addReadyCallback(cb: (readyBytes: number) => void): void`

Register a callback to be invoked when data becomes available.

**Parameters**:
- `cb` (function): Callback function receiving the number of bytes ready to read

**Behavior**:
- Callback invoked on every incoming StreamDataMessage
- Multiple callbacks can be registered
- Callbacks execute asynchronously (via setImmediate)
- Exceptions in callbacks are logged but don't stop stream

**Example**:
```typescript
reader.addReadyCallback((readyBytes) => {
    console.log(`${readyBytes} bytes ready`);
    const data = reader.read(readyBytes);
    processData(data);
});
```

#### `removeReadyCallback(cb: (readyBytes: number) => void): void`

Unregister a previously registered callback.

**Parameters**:
- `cb` (function): The callback function to remove

**Example**:
```typescript
const onData = (bytes) => console.log(bytes);
reader.addReadyCallback(onData);
// Later...
reader.removeReadyCallback(onData);
```

#### `read(size: number): Buffer | undefined`

Read up to `size` bytes from the internal buffer.

**Parameters**:
- `size` (number): Maximum number of bytes to read

**Returns**: 
- `Buffer`: The requested bytes (may be less than size if buffer has fewer bytes)
- `undefined`: If no data available and EOF not reached

**Behavior**:
- Non-blocking operation
- Returns immediately with available data
- Reduces internal buffer by returned bytes
- Returns empty Buffer if EOF reached and no data available

**Example**:
```typescript
// Read specific amount
const chunk = reader.read(1024);
if (chunk) {
    console.log(`Read ${chunk.length} bytes`);
}

// Read all available
const allData = reader.read(Number.MAX_SAFE_INTEGER);

// Check for EOF
const data = reader.read(1024);
if (data !== undefined && data.length === 0) {
    console.log("EOF reached");
}
```

#### `close(): void`

Close the reader and stop processing messages.

**Behavior**:
- Removes message handler from Channel
- Clears all registered callbacks
- Marks reader as closed
- Further operations are no-ops

**Example**:
```typescript
reader.close();
```

### Private Properties

- `_streamId`: Stream identifier
- `_channel`: Associated Channel
- `_buffer`: Internal accumulation buffer
- `_eof`: EOF flag
- `_listeners`: Array of registered callbacks
- `_closed`: Closed state flag
- `_boundMessageHandler`: Bound message handler function

---

## RawChannelWriter API

### Constructor

#### `constructor(streamId: number, channel: Channel)`

Create a RawChannelWriter for sending data over a Channel.

**Parameters**:
- `streamId` (number): Unique stream identifier (0-16383)
- `channel` (Channel): The Channel to send data through

**Behavior**:
- Calculates MDU: `channel.mdu - StreamDataMessage.OVERHEAD`
- Initializes write state

**Example**:
```typescript
const writer = new RawChannelWriter(1, channel);
```

**Note**: Prefer using `ChannelStream.createWriter()` factory method.

### Instance Methods

#### `write(data: Buffer): number`

Write data to the channel, automatically chunking and compressing if beneficial.

**Parameters**:
- `data` (Buffer): Data to write

**Returns**: Number of bytes actually written (may be less than data.length)

**Behavior**:
1. Truncates to MAX_CHUNK_LEN (16 KB) if necessary
2. Attempts compression with multiple segment sizes (1, 1/2, 1/3, 1/4 of chunk)
3. Uses compression only if: `compressed < MDU AND compressed < original`
4. Otherwise sends uncompressed data (up to MDU limit)
5. Creates and sends StreamDataMessage via Channel
6. Returns number of bytes processed from input

**Throws**: Error if channel not ready (unless ChnExcReason.LINK_NOT_READY)

**Example**:
```typescript
const data = Buffer.from("Hello, world!");
const written = writer.write(data);
console.log(`Wrote ${written} bytes`);

// Large data
const largeData = Buffer.alloc(64 * 1024, 'A');
let offset = 0;
while (offset < largeData.length) {
    const written = writer.write(largeData.subarray(offset));
    offset += written;
}
```

**Compression Algorithm**:
```typescript
// Pseudocode
for (try = 1; try < 4; try++) {
    segmentSize = chunkLen / try;
    compressed = bz2.compress(data[0:segmentSize]);
    if (compressed.length < MDU && compressed.length < segmentSize) {
        // Use compressed
        send(compressed, compressed=true);
        return segmentSize;
    }
}
// Use uncompressed
send(data[0:MDU], compressed=false);
return min(MDU, data.length);
```

#### `close(): Promise<void>`

Close the writer and send EOF marker.

**Returns**: Promise that resolves when EOF has been sent

**Behavior**:
1. Waits for channel to be ready (polls with 50ms intervals)
2. Calculates timeout: `RTT × TX_RING_LEN` (default: 15 seconds)
3. Sets internal EOF flag
4. Sends empty StreamDataMessage with EOF=true
5. Marks writer as closed

**Example**:
```typescript
// Send final data and close
writer.write(Buffer.from("Final message"));
await writer.close();
console.log("Stream closed, EOF sent");

// With error handling
try {
    await writer.close();
} catch (e) {
    console.error("Failed to close:", e);
}
```

**Timeout Calculation**:
```typescript
// Attempts to use link RTT if available
timeout = (link.rtt || 0.1) * (txRing.length || 10) * 1000;
// Falls back to 15 seconds if unavailable
```

### Static Properties

#### `static MAX_CHUNK_LEN: 16384`

Maximum chunk size per write operation (16 KB).

**Purpose**: Prevent excessive memory usage and allow incremental compression attempts.

#### `static COMPRESSION_TRIES: 4`

Number of compression attempts with different segment sizes.

**Purpose**: Balance compression effectiveness vs. CPU overhead.

### Private Properties

- `_streamId`: Stream identifier
- `_channel`: Associated Channel
- `_mdu`: Maximum data unit (channel.mdu - 8)
- `_eof`: EOF flag
- `_closed`: Closed state flag

---

## ChannelStream API

### Static Methods

#### `static createReader(streamId: number, channel: Channel, readyCallback?: (readyBytes: number) => void): RawChannelReader`

Create a buffered reader for receiving stream data.

**Parameters**:
- `streamId` (number): Stream identifier (0-16383)
- `channel` (Channel): The Channel to receive from
- `readyCallback` (function, optional): Callback invoked when data arrives

**Returns**: RawChannelReader instance

**Throws**: Error if streamId out of range

**Example**:
```typescript
// Without callback
const reader = ChannelStream.createReader(0, channel);

// With callback
const reader = ChannelStream.createReader(0, channel, (readyBytes) => {
    console.log(`Data ready: ${readyBytes} bytes`);
    const data = reader.read(readyBytes);
    handleData(data);
});
```

#### `static createWriter(streamId: number, channel: Channel): RawChannelWriter`

Create a buffered writer for sending stream data.

**Parameters**:
- `streamId` (number): Stream identifier (0-16383)
- `channel` (Channel): The Channel to send through

**Returns**: RawChannelWriter instance

**Throws**: Error if streamId out of range

**Example**:
```typescript
const writer = ChannelStream.createWriter(1, channel);
writer.write(Buffer.from("Hello"));
await writer.close();
```

#### `static createBidirectionalBuffer(receiveStreamId: number, sendStreamId: number, channel: Channel, readyCallback?: (readyBytes: number) => void): { reader: RawChannelReader; writer: RawChannelWriter }`

Create matched reader and writer for bidirectional communication.

**Parameters**:
- `receiveStreamId` (number): Stream ID for receiving (0-16383)
- `sendStreamId` (number): Stream ID for sending (0-16383)
- `channel` (Channel): The Channel for communication
- `readyCallback` (function, optional): Callback for reader data arrival

**Returns**: Object with `reader` and `writer` properties

**Throws**: Error if stream IDs out of range

**Example**:
```typescript
// Create bidirectional stream
const { reader, writer } = ChannelStream.createBidirectionalBuffer(
    0,  // receive on stream 0
    1,  // send on stream 1
    channel,
    (readyBytes) => {
        const data = reader.read(readyBytes);
        console.log(`Received: ${data?.toString()}`);
    }
);

// Use both directions
writer.write(Buffer.from("Request"));
// Response arrives via callback
```

**Best Practice**: Use different stream IDs for each direction (e.g., 0 for RX, 1 for TX) to prevent confusion and enable clear separation of data flows.

---

## Constants

### StreamDataMessage Constants

```typescript
StreamDataMessage.MSGTYPE = SystemMessageTypes.SMT_STREAM_DATA
    // Message type for Channel registration

StreamDataMessage.STREAM_ID_MAX = 0x3fff  // 16383
    // Maximum valid stream ID (14-bit value)

StreamDataMessage.OVERHEAD = 8
    // Total overhead per message:
    //   - 2 bytes: stream header (ID + flags)
    //   - 6 bytes: channel envelope

StreamDataMessage.MAX_DATA_LEN = 16 * 1024 - 8  // 16376
    // Default maximum data length per message
    // Actual limit depends on Link MDU at runtime
```

### RawChannelWriter Constants

```typescript
RawChannelWriter.MAX_CHUNK_LEN = 16 * 1024  // 16384
    // Maximum chunk size per write
    // Prevents excessive memory usage
    // Enables incremental compression

RawChannelWriter.COMPRESSION_TRIES = 4
    // Number of compression attempts:
    //   1. Full chunk
    //   2. Half chunk
    //   3. Third chunk
    //   4. Quarter chunk
```

### Usage Guidelines

**Stream IDs**:
- Range: 0-16383 (14-bit)
- Use consistent IDs across sender/receiver
- Reserve low numbers (0-9) for control streams
- Use higher numbers for data streams

**MDU Calculation**:
```typescript
const availableDataBytes = channel.mdu - StreamDataMessage.OVERHEAD;
// Typically: 465 - 8 = 457 bytes for default Link MDU
```

**Chunk Size**:
```typescript
// Maximum single write
const maxWrite = RawChannelWriter.MAX_CHUNK_LEN;  // 16 KB

// For larger data, loop:
let offset = 0;
while (offset < data.length) {
    const written = writer.write(data.subarray(offset));
    offset += written;
}
```

---

## Usage Examples

### Example 1: Simple File-Like Stream

```typescript
import { ChannelStream } from './StreamBuffer';
import { Channel } from './Channel';

async function streamData(channel: Channel) {
    // Create writer
    const writer = ChannelStream.createWriter(1, channel);
    
    // Write data
    const messages = [
        "First message",
        "Second message",
        "Third message"
    ];
    
    for (const msg of messages) {
        const written = writer.write(Buffer.from(msg));
        console.log(`Wrote ${written} bytes`);
    }
    
    // Close with EOF
    await writer.close();
    console.log("Stream closed");
}

// Receiving side
function receiveData(channel: Channel) {
    const reader = ChannelStream.createReader(1, channel, (readyBytes) => {
        const data = reader.read(readyBytes);
        if (data && data.length > 0) {
            console.log(`Received: ${data.toString()}`);
        } else if (data !== undefined) {
            console.log("EOF reached");
            reader.close();
        }
    });
}
```

### Example 2: Bidirectional Communication

```typescript
import { ChannelStream } from './StreamBuffer';

async function setupBidirectionalStream(channel: Channel) {
    // Create bidirectional streams
    const { reader, writer } = ChannelStream.createBidirectionalBuffer(
        0,  // receive on stream 0
        1,  // send on stream 1
        channel,
        (readyBytes) => {
            const data = reader.read(readyBytes);
            if (data && data.length > 0) {
                console.log(`Received: ${data.toString()}`);
                
                // Echo back
                const response = Buffer.from(`Echo: ${data.toString()}`);
                writer.write(response);
            }
        }
    );
    
    // Send initial message
    writer.write(Buffer.from("Hello, server!"));
    
    // Cleanup on exit
    process.on('SIGINT', async () => {
        await writer.close();
        reader.close();
        process.exit(0);
    });
}
```

### Example 3: Large File Transfer

```typescript
import * as fs from 'fs';
import { ChannelStream } from './StreamBuffer';

async function sendFile(filePath: string, channel: Channel) {
    const writer = ChannelStream.createWriter(2, channel);
    const fileStream = fs.createReadStream(filePath, { highWaterMark: 16 * 1024 });
    
    let totalWritten = 0;
    
    for await (const chunk of fileStream) {
        let offset = 0;
        while (offset < chunk.length) {
            const written = writer.write(chunk.subarray(offset) as Buffer);
            offset += written;
            totalWritten += written;
            
            // Rate limiting (optional)
            await new Promise(resolve => setTimeout(resolve, 10));
        }
    }
    
    await writer.close();
    console.log(`Sent ${totalWritten} bytes`);
}

async function receiveFile(savePath: string, channel: Channel) {
    const writer = fs.createWriteStream(savePath);
    let totalReceived = 0;
    
    const reader = ChannelStream.createReader(2, channel, (readyBytes) => {
        const data = reader.read(readyBytes);
        
        if (data && data.length > 0) {
            writer.write(data);
            totalReceived += data.length;
            console.log(`Progress: ${totalReceived} bytes`);
        } else if (data !== undefined) {
            // EOF
            writer.end();
            reader.close();
            console.log(`File saved: ${totalReceived} bytes`);
        }
    });
}
```

### Example 4: Request-Response Protocol

```typescript
import { ChannelStream } from './StreamBuffer';

interface Request {
    id: number;
    method: string;
    params: any;
}

interface Response {
    id: number;
    result?: any;
    error?: string;
}

class RpcClient {
    private writer: RawChannelWriter;
    private reader: RawChannelReader;
    private pendingRequests = new Map<number, (response: Response) => void>();
    private nextId = 1;
    
    constructor(channel: Channel) {
        const { reader, writer } = ChannelStream.createBidirectionalBuffer(
            10,  // receive responses on stream 10
            11,  // send requests on stream 11
            channel,
            (readyBytes) => this.handleResponse(readyBytes)
        );
        this.reader = reader;
        this.writer = writer;
    }
    
    async call(method: string, params: any): Promise<any> {
        const id = this.nextId++;
        const request: Request = { id, method, params };
        
        return new Promise((resolve, reject) => {
            this.pendingRequests.set(id, (response) => {
                if (response.error) {
                    reject(new Error(response.error));
                } else {
                    resolve(response.result);
                }
            });
            
            const requestData = Buffer.from(JSON.stringify(request));
            this.writer.write(requestData);
            
            // Timeout
            setTimeout(() => {
                if (this.pendingRequests.has(id)) {
                    this.pendingRequests.delete(id);
                    reject(new Error("Request timeout"));
                }
            }, 30000);
        });
    }
    
    private handleResponse(readyBytes: number): void {
        const data = this.reader.read(readyBytes);
        if (!data || data.length === 0) return;
        
        try {
            const response: Response = JSON.parse(data.toString());
            const handler = this.pendingRequests.get(response.id);
            if (handler) {
                this.pendingRequests.delete(response.id);
                handler(response);
            }
        } catch (e) {
            console.error("Failed to parse response:", e);
        }
    }
    
    async close(): Promise<void> {
        await this.writer.close();
        this.reader.close();
    }
}

// Usage
const client = new RpcClient(channel);
try {
    const result = await client.call("getStatus", {});
    console.log("Status:", result);
} finally {
    await client.close();
}
```

### Example 5: Streaming Log Aggregator

```typescript
import { ChannelStream } from './StreamBuffer';

class LogStreamer {
    private writer: RawChannelWriter;
    private buffer: string[] = [];
    private flushTimer?: NodeJS.Timeout;
    
    constructor(channel: Channel, streamId: number) {
        this.writer = ChannelStream.createWriter(streamId, channel);
        this.startPeriodicFlush();
    }
    
    log(level: string, message: string): void {
        const timestamp = new Date().toISOString();
        const logEntry = `[${timestamp}] [${level}] ${message}\n`;
        this.buffer.push(logEntry);
        
        // Flush if buffer getting large
        if (this.buffer.length >= 100) {
            this.flush();
        }
    }
    
    private flush(): void {
        if (this.buffer.length === 0) return;
        
        const data = Buffer.from(this.buffer.join(''));
        this.buffer = [];
        
        try {
            this.writer.write(data);
        } catch (e) {
            console.error("Failed to send logs:", e);
            // Restore to buffer on failure
            this.buffer.unshift(data.toString());
        }
    }
    
    private startPeriodicFlush(): void {
        this.flushTimer = setInterval(() => {
            this.flush();
        }, 5000);  // Flush every 5 seconds
    }
    
    async close(): Promise<void> {
        if (this.flushTimer) {
            clearInterval(this.flushTimer);
        }
        this.flush();  // Final flush
        await this.writer.close();
    }
}

// Receiving side
class LogReceiver {
    private reader: RawChannelReader;
    private logBuffer = '';
    
    constructor(channel: Channel, streamId: number) {
        this.reader = ChannelStream.createReader(streamId, channel, (readyBytes) => {
            this.processLogs(readyBytes);
        });
    }
    
    private processLogs(readyBytes: number): void {
        const data = this.reader.read(readyBytes);
        if (!data || data.length === 0) {
            if (data !== undefined) {
                // EOF - process remaining buffer
                this.processLogLine(this.logBuffer);
            }
            return;
        }
        
        this.logBuffer += data.toString();
        
        // Process complete lines
        const lines = this.logBuffer.split('\n');
        this.logBuffer = lines.pop() || '';  // Keep incomplete line
        
        for (const line of lines) {
            this.processLogLine(line);
        }
    }
    
    private processLogLine(line: string): void {
        if (line.trim()) {
            console.log(`Remote log: ${line}`);
        }
    }
    
    close(): void {
        this.reader.close();
    }
}
```

### Example 6: Multiplexed Streams

```typescript
import { ChannelStream } from './StreamBuffer';

interface StreamConfig {
    id: number;
    name: string;
    onData: (data: Buffer) => void;
}

class StreamMultiplexer {
    private readers = new Map<number, RawChannelReader>();
    private writers = new Map<number, RawChannelWriter>();
    private channel: Channel;
    
    constructor(channel: Channel, configs: StreamConfig[]) {
        this.channel = channel;
        
        for (const config of configs) {
            this.createStream(config);
        }
    }
    
    private createStream(config: StreamConfig): void {
        const reader = ChannelStream.createReader(
            config.id,
            this.channel,
            (readyBytes) => {
                const data = reader.read(readyBytes);
                if (data && data.length > 0) {
                    config.onData(data);
                }
            }
        );
        
        const writer = ChannelStream.createWriter(config.id, this.channel);
        
        this.readers.set(config.id, reader);
        this.writers.set(config.id, writer);
    }
    
    write(streamId: number, data: Buffer): number {
        const writer = this.writers.get(streamId);
        if (!writer) {
            throw new Error(`No writer for stream ${streamId}`);
        }
        return writer.write(data);
    }
    
    async closeStream(streamId: number): Promise<void> {
        const writer = this.writers.get(streamId);
        const reader = this.readers.get(streamId);
        
        if (writer) {
            await writer.close();
            this.writers.delete(streamId);
        }
        if (reader) {
            reader.close();
            this.readers.delete(streamId);
        }
    }
    
    async closeAll(): Promise<void> {
        for (const streamId of this.writers.keys()) {
            await this.closeStream(streamId);
        }
    }
}

// Usage
const mux = new StreamMultiplexer(channel, [
    { id: 0, name: "control", onData: (data) => handleControl(data) },
    { id: 1, name: "data", onData: (data) => handleData(data) },
    { id: 2, name: "logs", onData: (data) => handleLogs(data) }
]);

// Send on different streams
mux.write(0, Buffer.from("PING"));
mux.write(1, Buffer.from("Important data"));
mux.write(2, Buffer.from("Log entry"));
```

### Example 7: Compression-Aware Transfer

```typescript
import { ChannelStream, RawChannelWriter } from './StreamBuffer';
const bz2 = require('bz2');

class SmartTransfer {
    private writer: RawChannelWriter;
    private stats = {
        bytesSent: 0,
        bytesCompressed: 0,
        compressionRatio: 1.0
    };
    
    constructor(channel: Channel, streamId: number) {
        this.writer = ChannelStream.createWriter(streamId, channel);
    }
    
    async sendWithStats(data: Buffer): Promise<void> {
        const originalSize = data.length;
        
        // Try manual compression to get stats
        let compressed: Buffer | null = null;
        try {
            const compressedData = bz2.compress(data);
            if (compressedData.length < originalSize) {
                compressed = compressedData;
            }
        } catch (e) {
            // Compression failed, send uncompressed
        }
        
        let offset = 0;
        while (offset < data.length) {
            const written = this.writer.write(data.subarray(offset));
            offset += written;
            this.stats.bytesSent += written;
        }
        
        if (compressed) {
            this.stats.bytesCompressed += compressed.length;
            this.stats.compressionRatio = this.stats.bytesCompressed / this.stats.bytesSent;
        }
    }
    
    getStats() {
        return {
            ...this.stats,
            compressionSavings: 1 - this.stats.compressionRatio
        };
    }
    
    async close(): Promise<void> {
        await this.writer.close();
        console.log("Transfer stats:", this.getStats());
    }
}

// Usage
const transfer = new SmartTransfer(channel, 5);
await transfer.sendWithStats(Buffer.from("A".repeat(10000)));  // Highly compressible
await transfer.sendWithStats(randomBytes(10000));  // Not compressible
await transfer.close();
// Stats show compression effectiveness
```

### Example 8: Rate-Limited Streaming

```typescript
import { ChannelStream } from './StreamBuffer';

class RateLimitedStream {
    private writer: RawChannelWriter;
    private bytesPerSecond: number;
    private lastWriteTime = Date.now();
    private bytesThisSecond = 0;
    
    constructor(channel: Channel, streamId: number, bytesPerSecond: number) {
        this.writer = ChannelStream.createWriter(streamId, channel);
        this.bytesPerSecond = bytesPerSecond;
    }
    
    async write(data: Buffer): Promise<void> {
        let offset = 0;
        
        while (offset < data.length) {
            const now = Date.now();
            const elapsed = (now - this.lastWriteTime) / 1000;
            
            if (elapsed >= 1.0) {
                // Reset counter for new second
                this.bytesThisSecond = 0;
                this.lastWriteTime = now;
            }
            
            const allowance = this.bytesPerSecond - this.bytesThisSecond;
            if (allowance <= 0) {
                // Wait until next second
                const waitTime = 1000 - (elapsed * 1000);
                await new Promise(resolve => setTimeout(resolve, waitTime));
                continue;
            }
            
            const chunk = data.subarray(offset, offset + allowance);
            const written = this.writer.write(chunk);
            offset += written;
            this.bytesThisSecond += written;
        }
    }
    
    async close(): Promise<void> {
        await this.writer.close();
    }
}

// Usage: limit to 10 KB/s
const rateLimited = new RateLimitedStream(channel, 6, 10 * 1024);
const largeData = Buffer.alloc(100 * 1024);
await rateLimited.write(largeData);  // Takes ~10 seconds
await rateLimited.close();
```

---

## Performance Optimization

### 1. Compression Optimization

**Understand Compression Behavior**:
```typescript
// Writer tries compression with decreasing segment sizes
const compressionAttempts = [
    { segmentSize: chunkLen / 1, description: "Full chunk" },
    { segmentSize: chunkLen / 2, description: "Half chunk" },
    { segmentSize: chunkLen / 3, description: "Third chunk" },
    { segmentSize: chunkLen / 4, description: "Quarter chunk" }
];
```

**Pre-compress for Known Data**:
```typescript
import bz2 from 'bz2';

// For highly compressible data, pre-compress
function sendCompressedData(data: Buffer, writer: RawChannelWriter): void {
    if (data.length > 1024) {  // Worth compressing
        const compressed = bz2.compress(data);
        if (compressed.length < data.length * 0.8) {
            // Compression saves >20%, use it
            // Note: Writer will try to compress again, but pre-compression
            // can help if you want control
        }
    }
    writer.write(data);
}
```

**Disable Compression for Incompressible Data**:
```typescript
// For already-compressed data (images, video), compression wastes CPU
// Writer will detect this and not compress, but you can help by sending
// in smaller chunks to avoid compression attempts
function sendBinaryData(data: Buffer, writer: RawChannelWriter): void {
    const chunkSize = 512;  // Small enough to skip compression attempts
    let offset = 0;
    while (offset < data.length) {
        const chunk = data.subarray(offset, offset + chunkSize);
        writer.write(chunk);
        offset += chunkSize;
    }
}
```

### 2. Buffering Strategy

**Reader Buffer Management**:
```typescript
// Read frequently to prevent buffer growth
function efficientReader(channel: Channel): void {
    const reader = ChannelStream.createReader(0, channel, (readyBytes) => {
        // Read immediately when data arrives
        const data = reader.read(readyBytes);
        processImmediately(data);  // Don't let buffer accumulate
    });
}

// Monitor buffer size
function monitoredReader(channel: Channel): void {
    let bufferSizeEstimate = 0;
    const reader = ChannelStream.createReader(0, channel, (readyBytes) => {
        bufferSizeEstimate = readyBytes;
        
        if (bufferSizeEstimate > 64 * 1024) {
            console.warn("Buffer growing large, read faster!");
        }
        
        const data = reader.read(readyBytes);
        bufferSizeEstimate -= data?.length || 0;
        process(data);
    });
}
```

**Writer Chunking**:
```typescript
// Optimal chunk size for throughput
const optimalChunkSize = Math.min(
    RawChannelWriter.MAX_CHUNK_LEN,  // 16 KB max
    channel.mdu * 10  // 10x MDU for good pipelining
);

async function optimizedWrite(data: Buffer, writer: RawChannelWriter): Promise<void> {
    let offset = 0;
    while (offset < data.length) {
        const chunk = data.subarray(offset, offset + optimalChunkSize);
        const written = writer.write(chunk);
        offset += written;
        
        // Small delay to allow other operations
        if (offset < data.length) {
            await new Promise(resolve => setImmediate(resolve));
        }
    }
}
```

### 3. Stream Multiplexing Efficiency

**Stream ID Assignment Strategy**:
```typescript
// Reserve ranges for different purposes
enum StreamRanges {
    CONTROL = 0,          // 0-9: Control streams
    DATA_LOW = 10,        // 10-99: Low priority data
    DATA_HIGH = 100,      // 100-999: High priority data
    BULK = 1000           // 1000+: Bulk transfers
}

// Priority-based multiplexing
class PriorityMultiplexer {
    private streamPriorities = new Map<number, number>();
    
    assignStream(priority: 'control' | 'high' | 'low' | 'bulk'): number {
        let baseId: number;
        switch (priority) {
            case 'control': baseId = StreamRanges.CONTROL; break;
            case 'high': baseId = StreamRanges.DATA_HIGH; break;
            case 'low': baseId = StreamRanges.DATA_LOW; break;
            case 'bulk': baseId = StreamRanges.BULK; break;
        }
        return baseId + Math.floor(Math.random() * 10);
    }
}
```

### 4. Memory Optimization

**Streaming Large Files Without Full Load**:
```typescript
import * as fs from 'fs';

async function streamFileEfficiently(path: string, writer: RawChannelWriter): Promise<void> {
    const stream = fs.createReadStream(path, {
        highWaterMark: 16 * 1024  // 16 KB chunks
    });
    
    for await (const chunk of stream) {
        let offset = 0;
        while (offset < chunk.length) {
            const written = writer.write((chunk as Buffer).subarray(offset));
            offset += written;
            
            // Backpressure handling
            if (written === 0) {
                await new Promise(resolve => setTimeout(resolve, 100));
            }
        }
    }
}
```

### 5. Throughput Optimization

**Calculate Expected Throughput**:
```typescript
function calculateThroughput(channel: Channel, link: Link): number {
    const mdu = channel.mdu - StreamDataMessage.OVERHEAD;
    const rtt = link.rtt || 0.1;
    const windowSize = 1;  // Channel sends one message at a time
    
    // Bytes per second
    return (mdu * windowSize) / rtt;
}

// Example: MDU=465, RTT=0.1s -> ~4.5 KB/s
```

**Optimize for High-Latency Links**:
```typescript
async function highLatencyOptimization(writer: RawChannelWriter, data: Buffer): Promise<void> {
    // Send in larger chunks to reduce round trips
    const chunkSize = RawChannelWriter.MAX_CHUNK_LEN;
    
    let offset = 0;
    while (offset < data.length) {
        const chunk = data.subarray(offset, offset + chunkSize);
        writer.write(chunk);
        offset += chunk.length;
        
        // Don't wait between chunks on high-latency links
        // Let channel buffer them
    }
}
```

### 6. CPU Optimization

**Minimize Compression Attempts**:
```typescript
class CompressionProfiler {
    private compressibleRatio = 0.5;
    private samplesChecked = 0;
    
    shouldAttemptCompression(data: Buffer): boolean {
        // After 100 samples, decide based on history
        if (this.samplesChecked > 100) {
            return this.compressibleRatio > 0.3;  // >30% compression rate
        }
        
        // Early samples: always try
        this.samplesChecked++;
        return true;
    }
    
    recordCompressionResult(original: number, compressed: number): void {
        const ratio = compressed / original;
        this.compressibleRatio = 
            (this.compressibleRatio * 0.9) + (ratio * 0.1);  // Exponential average
    }
}
```

---

## Error Handling

### Common Errors

#### 1. Stream ID Out of Range

**Error**: `stream_id must be 0-16383`

**Cause**: Attempting to create stream with invalid ID

**Solution**:
```typescript
function validateStreamId(id: number): void {
    if (id < 0 || id > StreamDataMessage.STREAM_ID_MAX) {
        throw new Error(`Invalid stream ID: ${id}`);
    }
}

// Safe creation
try {
    const reader = ChannelStream.createReader(streamId, channel);
} catch (e) {
    console.error("Failed to create reader:", e.message);
    // Use valid stream ID
}
```

#### 2. Channel Not Ready

**Error**: Writer returns 0 bytes written

**Cause**: Channel not in ready state for sending

**Diagnosis**:
```typescript
function diagnoseChannel(channel: Channel): void {
    console.log("Channel ready:", channel.isReadyToSend());
    console.log("Link state:", (channel as any)._outlet?.link?.status);
}
```

**Solution**:
```typescript
async function writeWithRetry(data: Buffer, writer: RawChannelWriter, maxRetries: number = 5): Promise<void> {
    let offset = 0;
    let retries = 0;
    
    while (offset < data.length && retries < maxRetries) {
        const written = writer.write(data.subarray(offset));
        
        if (written === 0) {
            retries++;
            await new Promise(resolve => setTimeout(resolve, 100 * retries));
        } else {
            offset += written;
            retries = 0;
        }
    }
    
    if (offset < data.length) {
        throw new Error(`Failed to write all data after ${maxRetries} retries`);
    }
}
```

#### 3. EOF Not Received

**Symptom**: Reader keeps waiting for data after sender closed

**Cause**: Writer didn't call `close()` or EOF message lost

**Diagnosis**:
```typescript
class DiagnosticReader {
    private reader: RawChannelReader;
    private lastDataTime = Date.now();
    private timeoutId?: NodeJS.Timeout;
    
    constructor(streamId: number, channel: Channel, timeoutMs: number = 30000) {
        this.reader = ChannelStream.createReader(streamId, channel, (readyBytes) => {
            this.lastDataTime = Date.now();
            this.handleData(readyBytes);
        });
        
        this.startTimeoutMonitor(timeoutMs);
    }
    
    private startTimeoutMonitor(timeoutMs: number): void {
        this.timeoutId = setInterval(() => {
            const elapsed = Date.now() - this.lastDataTime;
            if (elapsed > timeoutMs) {
                console.error("No data received for", elapsed, "ms - possible missing EOF");
                this.close();
            }
        }, 5000);
    }
    
    private handleData(readyBytes: number): void {
        const data = this.reader.read(readyBytes);
        if (data !== undefined && data.length === 0) {
            console.log("EOF received");
            this.close();
        }
    }
    
    close(): void {
        if (this.timeoutId) clearInterval(this.timeoutId);
        this.reader.close();
    }
}
```

#### 4. Callback Exceptions

**Error**: Exceptions in callbacks logged but don't stop stream

**Best Practice**:
```typescript
function safeCallback(readyBytes: number): void {
    try {
        const data = reader.read(readyBytes);
        processData(data);  // Might throw
    } catch (e) {
        console.error("Error in callback:", e);
        // Handle error appropriately
        // Stream continues functioning
    }
}

reader.addReadyCallback(safeCallback);
```

#### 5. Memory Exhaustion

**Symptom**: Buffer grows unbounded, application runs out of memory

**Cause**: Reading slower than data arrival rate

**Solution**:
```typescript
class BackpressureReader {
    private reader: RawChannelReader;
    private processing = false;
    private maxBufferSize = 1024 * 1024;  // 1 MB
    
    constructor(streamId: number, channel: Channel) {
        this.reader = ChannelStream.createReader(streamId, channel, (readyBytes) => {
            if (readyBytes > this.maxBufferSize) {
                console.warn("Buffer overflow risk, applying backpressure");
                // Process immediately
                this.processAll();
            } else if (!this.processing) {
                this.processAll();
            }
        });
    }
    
    private async processAll(): Promise<void> {
        this.processing = true;
        try {
            while (true) {
                const data = this.reader.read(4096);
                if (!data || data.length === 0) break;
                
                await this.processChunk(data);  // Async processing
            }
        } finally {
            this.processing = false;
        }
    }
    
    private async processChunk(data: Buffer): Promise<void> {
        // Slow processing (I/O, computation, etc.)
        await heavyProcessing(data);
    }
}
```

### Error Recovery Strategies

**1. Automatic Retry**:
```typescript
class RobustWriter {
    private writer: RawChannelWriter;
    
    async writeWithRetry(data: Buffer, maxAttempts: number = 3): Promise<void> {
        for (let attempt = 1; attempt <= maxAttempts; attempt++) {
            try {
                let offset = 0;
                while (offset < data.length) {
                    const written = this.writer.write(data.subarray(offset));
                    if (written === 0) {
                        throw new Error("Channel not ready");
                    }
                    offset += written;
                }
                return;  // Success
            } catch (e) {
                console.warn(`Write attempt ${attempt} failed:`, e);
                if (attempt === maxAttempts) throw e;
                await new Promise(resolve => setTimeout(resolve, 1000 * attempt));
            }
        }
    }
}
```

**2. Stream Reset**:
```typescript
class ResettableStream {
    private reader?: RawChannelReader;
    private writer?: RawChannelWriter;
    private channel: Channel;
    private streamId: number;
    
    constructor(channel: Channel, streamId: number) {
        this.channel = channel;
        this.streamId = streamId;
        this.initialize();
    }
    
    private initialize(): void {
        this.reader = ChannelStream.createReader(this.streamId, this.channel);
        this.writer = ChannelStream.createWriter(this.streamId, this.channel);
    }
    
    async reset(): Promise<void> {
        // Close existing streams
        if (this.reader) this.reader.close();
        if (this.writer) await this.writer.close();
        
        // Reinitialize
        this.initialize();
    }
}
```

---

## Integration Guide

### Integration with Channel

**Channel Setup**:
```typescript
import { Channel } from './Channel';
import { ChannelStream } from './StreamBuffer';

async function setupStreamOverChannel(link: Link): Promise<void> {
    // Create channel
    const channel = new Channel(link);
    
    // Wait for channel establishment
    await new Promise<void>((resolve) => {
        channel.addMethod("ready", () => resolve());
    });
    
    // Create streams
    const { reader, writer } = ChannelStream.createBidirectionalBuffer(0, 1, channel);
    
    // Use streams
    writer.write(Buffer.from("Hello"));
}
```

**Channel Lifecycle Integration**:
```typescript
class ManagedStream {
    private channel: Channel;
    private reader?: RawChannelReader;
    private writer?: RawChannelWriter;
    
    constructor(link: Link) {
        this.channel = new Channel(link);
        
        this.channel.addMethod("ready", () => this.onChannelReady());
        this.channel.addMethod("closed", () => this.onChannelClosed());
    }
    
    private onChannelReady(): void {
        const { reader, writer } = ChannelStream.createBidirectionalBuffer(0, 1, this.channel);
        this.reader = reader;
        this.writer = writer;
    }
    
    private onChannelClosed(): void {
        this.reader?.close();
        this.writer?.close();
    }
}
```

### Integration with Link

**Link Event Handling**:
```typescript
import { Link } from './Link';

class LinkStreamManager {
    private streams = new Map<number, { reader: RawChannelReader; writer: RawChannelWriter }>();
    
    constructor(private link: Link) {
        link.setLinkClosedCallback(() => this.handleLinkClosed());
    }
    
    createStream(streamId: number, channel: Channel): void {
        const streams = ChannelStream.createBidirectionalBuffer(streamId, streamId + 1, channel);
        this.streams.set(streamId, streams);
    }
    
    private async handleLinkClosed(): Promise<void> {
        // Close all streams
        for (const [id, streams] of this.streams) {
            streams.reader.close();
            await streams.writer.close();
        }
        this.streams.clear();
    }
}
```

### Integration with Destination

**Destination-Based Streaming**:
```typescript
import { Destination } from './Destination';
import { Link } from './Link';

async function streamToDestination(destination: Destination, data: Buffer): Promise<void> {
    // Establish link
    const link = new Link(destination);
    await new Promise<void>((resolve) => {
        link.setLinkEstablishedCallback(() => resolve());
    });
    
    // Create channel
    const channel = new Channel(link);
    await new Promise<void>((resolve) => {
        channel.addMethod("ready", () => resolve());
    });
    
    // Stream data
    const writer = ChannelStream.createWriter(0, channel);
    let offset = 0;
    while (offset < data.length) {
        const written = writer.write(data.subarray(offset));
        offset += written;
    }
    await writer.close();
    
    // Cleanup
    link.teardown();
}
```

### Application-Level Integration

**Express.js-Style API Server**:
```typescript
import express from 'express';
import { ChannelStream } from './StreamBuffer';

class StreamingApiServer {
    private handlers = new Map<string, (req: any, res: any) => void>();
    
    constructor(private channel: Channel) {
        this.setupRequestHandler();
    }
    
    private setupRequestHandler(): void {
        const reader = ChannelStream.createReader(0, this.channel, (readyBytes) => {
            const data = reader.read(readyBytes);
            if (data && data.length > 0) {
                this.handleRequest(JSON.parse(data.toString()));
            }
        });
    }
    
    route(path: string, handler: (req: any, res: any) => void): void {
        this.handlers.set(path, handler);
    }
    
    private handleRequest(request: any): void {
        const handler = this.handlers.get(request.path);
        if (handler) {
            const writer = ChannelStream.createWriter(1, this.channel);
            const res = {
                send: (data: any) => {
                    writer.write(Buffer.from(JSON.stringify(data)));
                    writer.close();
                }
            };
            handler(request, res);
        }
    }
}

// Usage
const server = new StreamingApiServer(channel);
server.route('/status', (req, res) => {
    res.send({ status: 'ok', uptime: process.uptime() });
});
```

---

## Best Practices

### 1. Stream Lifecycle Management

**Always Close Streams**:
```typescript
async function properStreamUsage(channel: Channel): Promise<void> {
    const { reader, writer } = ChannelStream.createBidirectionalBuffer(0, 1, channel);
    
    try {
        // Use streams
        writer.write(Buffer.from("Data"));
    } finally {
        // Always cleanup
        await writer.close();
        reader.close();
    }
}
```

**Use Try-Finally Pattern**:
```typescript
class StreamSession {
    private reader: RawChannelReader;
    private writer: RawChannelWriter;
    
    constructor(channel: Channel) {
        const streams = ChannelStream.createBidirectionalBuffer(0, 1, channel);
        this.reader = streams.reader;
        this.writer = streams.writer;
    }
    
    async execute(fn: (reader: RawChannelReader, writer: RawChannelWriter) => Promise<void>): Promise<void> {
        try {
            await fn(this.reader, this.writer);
        } finally {
            await this.cleanup();
        }
    }
    
    private async cleanup(): Promise<void> {
        await this.writer.close();
        this.reader.close();
    }
}
```

### 2. Callback Management

**Keep Callbacks Fast**:
```typescript
// BAD: Slow callback blocks event loop
reader.addReadyCallback((readyBytes) => {
    const data = reader.read(readyBytes);
    expensiveProcessing(data);  // Blocks other callbacks
});

// GOOD: Offload heavy work
reader.addReadyCallback((readyBytes) => {
    const data = reader.read(readyBytes);
    setImmediate(() => expensiveProcessing(data));  // Doesn't block
});

// BETTER: Use async queue
const queue = new AsyncQueue();
reader.addReadyCallback((readyBytes) => {
    const data = reader.read(readyBytes);
    queue.push(() => expensiveProcessing(data));
});
```

**Error Handling in Callbacks**:
```typescript
function robustCallback(readyBytes: number): void {
    try {
        const data = reader.read(readyBytes);
        if (data && data.length > 0) {
            processData(data);
        }
    } catch (e) {
        console.error("Callback error:", e);
        // Don't let errors crash stream
    }
}
```

### 3. Stream ID Management

**Consistent ID Assignment**:
```typescript
enum AppStreamIds {
    CONTROL = 0,
    TELEMETRY = 1,
    FILE_TRANSFER = 2,
    VIDEO = 3,
    AUDIO = 4
}

// Both sides use same IDs
function createApplicationStreams(channel: Channel) {
    return {
        control: ChannelStream.createBidirectionalBuffer(
            AppStreamIds.CONTROL, 
            AppStreamIds.CONTROL + 100,  // +100 for reverse direction
            channel
        ),
        telemetry: ChannelStream.createWriter(AppStreamIds.TELEMETRY, channel),
        fileTransfer: ChannelStream.createBidirectionalBuffer(
            AppStreamIds.FILE_TRANSFER,
            AppStreamIds.FILE_TRANSFER + 100,
            channel
        )
    };
}
```

**Avoid ID Collisions**:
```typescript
class StreamIdAllocator {
    private used = new Set<number>();
    
    allocate(hint?: number): number {
        if (hint !== undefined && !this.used.has(hint)) {
            this.used.add(hint);
            return hint;
        }
        
        for (let id = 0; id <= StreamDataMessage.STREAM_ID_MAX; id++) {
            if (!this.used.has(id)) {
                this.used.add(id);
                return id;
            }
        }
        
        throw new Error("No available stream IDs");
    }
    
    release(id: number): void {
        this.used.delete(id);
    }
}
```

### 4. Buffer Size Management

**Monitor Buffer Growth**:
```typescript
class MonitoredReader {
    private reader: RawChannelReader;
    private bufferSizeEstimate = 0;
    private maxBufferSize = 1024 * 1024;  // 1 MB warning threshold
    
    constructor(streamId: number, channel: Channel) {
        this.reader = ChannelStream.createReader(streamId, channel, (readyBytes) => {
            this.bufferSizeEstimate = readyBytes;
            
            if (this.bufferSizeEstimate > this.maxBufferSize) {
                console.warn(`Buffer size: ${this.bufferSizeEstimate} bytes - consider reading faster`);
            }
            
            this.handleData(readyBytes);
        });
    }
    
    private handleData(readyBytes: number): void {
        // Process immediately to reduce buffer
        const data = this.reader.read(readyBytes);
        this.bufferSizeEstimate -= data?.length || 0;
        process(data);
    }
}
```

### 5. Compression Strategy

**Pre-analyze Compressibility**:
```typescript
function shouldCompress(data: Buffer): boolean {
    // Quick entropy check for first 256 bytes
    const sample = data.subarray(0, Math.min(256, data.length));
    const entropy = calculateEntropy(sample);
    
    // High entropy = not compressible (random, encrypted, already compressed)
    // Low entropy = compressible (text, logs, structured data)
    return entropy < 7.0;  // Threshold for bz2 effectiveness
}

function calculateEntropy(data: Buffer): number {
    const freq = new Array(256).fill(0);
    for (const byte of data) {
        freq[byte]++;
    }
    
    let entropy = 0;
    for (const count of freq) {
        if (count > 0) {
            const p = count / data.length;
            entropy -= p * Math.log2(p);
        }
    }
    
    return entropy;
}
```

### 6. Error Recovery

**Implement Heartbeat**:
```typescript
class HeartbeatStream {
    private writer: RawChannelWriter;
    private lastHeartbeat = Date.now();
    private heartbeatInterval?: NodeJS.Timeout;
    
    constructor(streamId: number, channel: Channel) {
        this.writer = ChannelStream.createWriter(streamId, channel);
        this.startHeartbeat();
    }
    
    private startHeartbeat(): void {
        this.heartbeatInterval = setInterval(() => {
            const now = Date.now();
            if (now - this.lastHeartbeat > 30000) {
                console.warn("No heartbeat sent for 30s");
            }
            
            try {
                this.writer.write(Buffer.from("HEARTBEAT"));
                this.lastHeartbeat = now;
            } catch (e) {
                console.error("Heartbeat failed:", e);
            }
        }, 10000);
    }
    
    async close(): Promise<void> {
        if (this.heartbeatInterval) {
            clearInterval(this.heartbeatInterval);
        }
        await this.writer.close();
    }
}
```

### 7. Testing Strategies

**Unit Test Example**:
```typescript
import { describe, test, expect } from '@jest/globals';
import { StreamDataMessage } from './StreamBuffer';

describe('StreamDataMessage', () => {
    test('should pack and unpack correctly', () => {
        const original = StreamDataMessage.create(
            42,
            Buffer.from("Test data"),
            false,
            false
        );
        
        const packed = original.pack();
        
        const unpacked = new StreamDataMessage();
        unpacked.unpack(packed);
        
        expect(unpacked.streamId).toBe(42);
        expect(unpacked.data.toString()).toBe("Test data");
        expect(unpacked.eof).toBe(false);
        expect(unpacked.compressed).toBe(false);
    });
    
    test('should handle EOF flag', () => {
        const msg = StreamDataMessage.create(1, Buffer.alloc(0), true, false);
        const packed = msg.pack();
        
        const unpacked = new StreamDataMessage();
        unpacked.unpack(packed);
        
        expect(unpacked.eof).toBe(true);
    });
});
```

**Integration Test Pattern**:
```typescript
async function testBidirectionalStream(): Promise<void> {
    const { channel1, channel2 } = createMockChannelPair();
    
    // Sender
    const writer = ChannelStream.createWriter(0, channel1);
    const testData = Buffer.from("Hello, world!");
    writer.write(testData);
    await writer.close();
    
    // Receiver
    const received: Buffer[] = [];
    const reader = ChannelStream.createReader(0, channel2, (readyBytes) => {
        const data = reader.read(readyBytes);
        if (data && data.length > 0) {
            received.push(data);
        }
    });
    
    // Wait for EOF
    await new Promise(resolve => setTimeout(resolve, 100));
    
    const combined = Buffer.concat(received);
    expect(combined.toString()).toBe(testData.toString());
    
    reader.close();
}
```

---

## Troubleshooting

### Issue 1: Data Not Arriving

**Symptoms**: Callback not invoked, no data in buffer

**Diagnostic Steps**:
1. Verify Channel is ready
2. Check stream ID matches on both ends
3. Confirm message handler registered
4. Verify Link is active

**Debugging**:
```typescript
function debugReader(streamId: number, channel: Channel): void {
    console.log("Creating reader for stream", streamId);
    console.log("Channel ready:", channel.isReadyToSend());
    console.log("Channel state:", (channel as any)._state);
    
    const reader = ChannelStream.createReader(streamId, channel, (readyBytes) => {
        console.log(`Callback invoked: ${readyBytes} bytes ready`);
        const data = reader.read(readyBytes);
        console.log("Read data:", data?.length, "bytes");
    });
    
    // Log internal state
    setTimeout(() => {
        console.log("Reader buffer:", (reader as any)._buffer.length);
        console.log("Reader EOF:", (reader as any)._eof);
        console.log("Reader closed:", (reader as any)._closed);
    }, 5000);
}
```

**Solutions**:
```typescript
// Ensure stream IDs match
const STREAM_ID = 42;  // Define constant both sides use

// Sender
const writer = ChannelStream.createWriter(STREAM_ID, senderChannel);

// Receiver
const reader = ChannelStream.createReader(STREAM_ID, receiverChannel);
```

### Issue 2: Write Returns 0 Bytes

**Symptoms**: `writer.write()` returns 0, no data sent

**Cause**: Channel not ready to send

**Diagnosis**:
```typescript
function diagnoseWriteFailure(writer: RawChannelWriter, channel: Channel): void {
    console.log("Channel ready:", channel.isReadyToSend());
    console.log("MDU:", (writer as any)._mdu);
    console.log("Writer EOF:", (writer as any)._eof);
    console.log("Writer closed:", (writer as any)._closed);
    
    const link = (channel as any)._outlet?.link;
    if (link) {
        console.log("Link status:", link.status);
        console.log("Link RTT:", link.rtt);
    }
}
```

**Solutions**:
```typescript
// Wait for channel to be ready
async function waitForReady(channel: Channel, timeoutMs: number = 5000): Promise<void> {
    const start = Date.now();
    while (!channel.isReadyToSend()) {
        if (Date.now() - start > timeoutMs) {
            throw new Error("Channel not ready timeout");
        }
        await new Promise(resolve => setTimeout(resolve, 100));
    }
}

// Use before writing
await waitForReady(channel);
const written = writer.write(data);
```

### Issue 3: Slow Transfer Speed

**Symptoms**: Data transfers slowly, lower than expected throughput

**Diagnosis**:
```typescript
class ThroughputMonitor {
    private bytesTransferred = 0;
    private startTime = Date.now();
    
    recordWrite(bytes: number): void {
        this.bytesTransferred += bytes;
        
        const elapsed = (Date.now() - this.startTime) / 1000;
        const throughput = this.bytesTransferred / elapsed;
        
        console.log(`Throughput: ${(throughput / 1024).toFixed(2)} KB/s`);
    }
    
    getStats() {
        const elapsed = (Date.now() - this.startTime) / 1000;
        return {
            bytes: this.bytesTransferred,
            duration: elapsed,
            throughput: this.bytesTransferred / elapsed
        };
    }
}
```

**Solutions**:
```typescript
// 1. Increase chunk size
const largerChunks = Buffer.alloc(16 * 1024);  // 16 KB chunks

// 2. Reduce compression attempts for incompressible data
// Pre-check if data is compressible

// 3. Use pipelining
async function pipelinedWrite(data: Buffer, writer: RawChannelWriter): Promise<void> {
    const promises: Promise<void>[] = [];
    let offset = 0;
    
    while (offset < data.length) {
        const chunk = data.subarray(offset, offset + 16384);
        promises.push(
            new Promise<void>(resolve => {
                writer.write(chunk);
                resolve();
            })
        );
        offset += 16384;
        
        // Don't queue too many
        if (promises.length >= 10) {
            await Promise.all(promises);
            promises.length = 0;
        }
    }
    
    await Promise.all(promises);
}
```

### Issue 4: Memory Leak

**Symptoms**: Memory usage grows over time, doesn't stabilize

**Diagnosis**:
```typescript
class MemoryMonitor {
    private baseline = process.memoryUsage();
    
    check(label: string): void {
        const current = process.memoryUsage();
        const delta = {
            heapUsed: (current.heapUsed - this.baseline.heapUsed) / 1024 / 1024,
            external: (current.external - this.baseline.external) / 1024 / 1024
        };
        
        console.log(`${label}: Heap +${delta.heapUsed.toFixed(2)} MB, External +${delta.external.toFixed(2)} MB`);
    }
}

// Usage
const monitor = new MemoryMonitor();
monitor.check("After stream creation");
// ... operations ...
monitor.check("After 1000 writes");
```

**Common Causes and Solutions**:
```typescript
// 1. Callback not removed
const callback = (bytes) => console.log(bytes);
reader.addReadyCallback(callback);
// Later, must remove:
reader.removeReadyCallback(callback);

// 2. Reader not closed
reader.close();  // MUST call this

// 3. Writer not closed
await writer.close();  // MUST call this

// 4. Buffer accumulating faster than processing
// Read more frequently or increase processing speed
reader.addReadyCallback((readyBytes) => {
    const data = reader.read(readyBytes);  // Read immediately
    setImmediate(() => process(data));  // Process async
});
```

### Issue 5: Compression Not Working

**Symptoms**: Data sent uncompressed even though it should compress well

**Diagnosis**:
```typescript
function testCompression(data: Buffer): void {
    const bz2 = require('bz2');
    
    try {
        const compressed = bz2.compress(data);
        const ratio = compressed.length / data.length;
        
        console.log("Original:", data.length, "bytes");
        console.log("Compressed:", compressed.length, "bytes");
        console.log("Ratio:", (ratio * 100).toFixed(1), "%");
        console.log("MDU:", (writer as any)._mdu);
        
        if (compressed.length >= data.length) {
            console.log("Compression not beneficial");
        } else if (compressed.length > (writer as any)._mdu) {
            console.log("Compressed data exceeds MDU");
        } else {
            console.log("Compression should work");
        }
    } catch (e) {
        console.error("Compression failed:", e);
    }
}
```

**Solutions**:
```typescript
// 1. Ensure data is large enough (>32 bytes triggers compression attempts)
const data = Buffer.alloc(1024, 'A');  // Compressible

// 2. Check MDU is sufficient
console.log("MDU:", channel.mdu - StreamDataMessage.OVERHEAD);

// 3. Data might already be compressed (images, video, encrypted)
// These won't compress further - this is expected behavior
```

### Issue 6: EOF Not Detected

**Symptoms**: Reader never sees EOF, keeps waiting

**Diagnosis**:
```typescript
class EOFDebugger {
    private eofExpected = false;
    private eofReceived = false;
    private timeoutId: NodeJS.Timeout;
    
    constructor(private reader: RawChannelReader, timeoutMs: number = 30000) {
        this.reader.addReadyCallback((readyBytes) => {
            const data = this.reader.read(readyBytes);
            if (data !== undefined && data.length === 0) {
                this.eofReceived = true;
                console.log("EOF received");
            }
        });
        
        this.timeoutId = setTimeout(() => {
            if (this.eofExpected && !this.eofReceived) {
                console.error("EOF expected but not received!");
                console.log("Reader state:", {
                    eof: (this.reader as any)._eof,
                    buffer: (this.reader as any)._buffer.length,
                    closed: (this.reader as any)._closed
                });
            }
        }, timeoutMs);
    }
    
    expectEOF(): void {
        this.eofExpected = true;
    }
    
    cleanup(): void {
        clearTimeout(this.timeoutId);
    }
}
```

**Solutions**:
```typescript
// Ensure writer calls close()
async function properClose(writer: RawChannelWriter): Promise<void> {
    try {
        await writer.close();
        console.log("EOF sent");
    } catch (e) {
        console.error("Failed to send EOF:", e);
        // Might need to retry
    }
}

// Implement timeout on reader side
function readerWithTimeout(streamId: number, channel: Channel, timeoutMs: number): void {
    let lastDataTime = Date.now();
    
    const reader = ChannelStream.createReader(streamId, channel, (readyBytes) => {
        lastDataTime = Date.now();
        const data = reader.read(readyBytes);
        handleData(data);
    });
    
    const timeoutCheck = setInterval(() => {
        if (Date.now() - lastDataTime > timeoutMs) {
            console.warn("No data for", timeoutMs, "ms - assuming EOF");
            reader.close();
            clearInterval(timeoutCheck);
        }
    }, 1000);
}
```

---

## Migration Notes

### Python to TypeScript

**Key Differences**:

1. **Imports**:
   - Python: `from RNS.Buffer import *`
   - TypeScript: `import { ChannelStream, RawChannelReader, RawChannelWriter } from './StreamBuffer'`

2. **Factory Methods**:
   - Python: `RNS.RawChannelReader(stream_id, channel)`
   - TypeScript: `ChannelStream.createReader(streamId, channel)`

3. **Async/Await**:
   - Python: `writer.close()` (synchronous)
   - TypeScript: `await writer.close()` (asynchronous)

4. **Buffer Type**:
   - Python: `bytes` type
   - TypeScript: `Buffer` type (Node.js)

5. **Callback Pattern**:
   - Python: Callbacks are optional
   - TypeScript: Same, but use arrow functions

6. **Property Naming**:
   - Python: Snake_case (`stream_id`, `ready_callback`)
   - TypeScript: CamelCase (`streamId`, `readyCallback`)

**Migration Checklist**:
- [ ] Update import statements
- [ ] Change factory calls to use ChannelStream methods
- [ ] Add `await` to `writer.close()` calls
- [ ] Convert `bytes` to `Buffer`
- [ ] Update callback syntax to arrow functions
- [ ] Change property names to camelCase
- [ ] Update error handling (try/catch)
- [ ] Test compression behavior
- [ ] Verify EOF handling
- [ ] Update stream ID validation

**Example Migration**:

**Python**:
```python
import RNS

# Create streams
reader = RNS.RawChannelReader(0, channel)
writer = RNS.RawChannelWriter(1, channel)

# Add callback
def on_data(ready_bytes):
    data = reader.read(ready_bytes)
    print(f"Received: {data.decode()}")

reader.add_ready_callback(on_data)

# Write data
writer.write(b"Hello")
writer.close()
```

**TypeScript**:
```typescript
import { ChannelStream } from './StreamBuffer';

// Create streams
const reader = ChannelStream.createReader(0, channel, (readyBytes) => {
    const data = reader.read(readyBytes);
    if (data && data.length > 0) {
        console.log(`Received: ${data.toString()}`);
    }
});
const writer = ChannelStream.createWriter(1, channel);

// Write data
writer.write(Buffer.from("Hello"));
await writer.close();
```

---

## See Also

- [StreamBuffer_Summary.md](StreamBuffer_Summary.md) - Architectural overview
- [StreamBuffer_Summary.plantuml](StreamBuffer_Summary.plantuml) - Visual diagrams (19 diagrams)
- [Channel_Reference.md](Channel_Reference.md) - Underlying message-passing system
- [Link_Reference.md](Link_Reference.md) - Transport layer
- [Resource_Reference.md](Resource_Reference.md) - Alternative for large file transfers
