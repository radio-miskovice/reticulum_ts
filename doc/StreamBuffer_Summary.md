# StreamBuffer Module - Summary

## Overview

The StreamBuffer module provides **file-like streaming I/O abstractions** over Reticulum Channels, enabling bidirectional data transfer with automatic buffering, compression, and chunking. It implements a robust streaming protocol on top of Channel's message-passing system.

**Core Purpose**: Transform Channel's message-based communication into continuous stream-based communication, similar to TCP sockets or file streams.

## Architecture

### Component Hierarchy

```
ChannelStream (Factory)
    ├── RawChannelReader (Input Stream)
    │   ├── Internal buffer
    │   ├── Callback system
    │   └── EOF detection
    │
    ├── RawChannelWriter (Output Stream)
    │   ├── Chunking engine
    │   ├── Compression logic
    │   └── EOF signaling
    │
    └── StreamDataMessage (Protocol)
        ├── Serialization
        ├── Stream ID (0-16383)
        └── Flags (EOF, Compressed)
```

### Key Classes

#### 1. **StreamDataMessage** (Protocol Layer)
System message type for streaming data over channels.

**Features**:
- 14-bit stream ID (0-16383) for multiplexing multiple streams
- EOF flag for stream termination signaling
- Compression flag (bz2) for bandwidth optimization
- 2-byte header + variable-length data payload
- Total overhead: 8 bytes (2 header + 6 channel envelope)

**Binary Format**:
```
[16-bit header: EOF|Compressed|Stream ID (14 bits)]
[Data payload (variable length)]
```

#### 2. **RawChannelReader** (Input Stream)
Buffered reader providing file-like interface for receiving data.

**Features**:
- Automatic buffering of incoming StreamDataMessage data
- Callback system for data arrival notifications
- Transparent decompression of compressed data
- EOF detection for clean stream termination
- Non-blocking read operations

**Key Methods**:
- `read(size)`: Read up to size bytes from buffer
- `addReadyCallback(cb)`: Register data arrival callback
- `close()`: Stop processing and cleanup

#### 3. **RawChannelWriter** (Output Stream)
Buffered writer providing file-like interface for sending data.

**Features**:
- Automatic chunking of large writes (max 16 KB per chunk)
- Adaptive compression (tries multiple segment sizes)
- MDU-aware transmission (respects channel limits)
- EOF signaling on close
- Waits for channel readiness before EOF

**Key Methods**:
- `write(data)`: Write data, returns bytes written
- `close()`: Send EOF and cleanup (async)

**Compression Strategy**:
```
For each write:
1. Try compressing full chunk
2. If too large, try half chunk
3. If still too large, try 1/3 chunk
4. If still too large, try 1/4 chunk
5. Only compress if: compressed < MDU AND compressed < original
6. Otherwise send uncompressed (up to MDU)
```

#### 4. **ChannelStream** (Factory)
Static factory for creating stream abstractions.

**Factory Methods**:
- `createReader(streamId, channel, callback?)`: Create input stream
- `createWriter(streamId, channel)`: Create output stream
- `createBidirectionalBuffer(rxId, txId, channel, callback?)`: Create both

### Reader vs Writer Features

**RawChannelReader (Input Stream)**:
- ✓ Buffered input - accumulates data automatically
- ✓ Callback-driven - notifies when data arrives
- ✓ Handles decompression - transparent to application
- ✓ EOF detection - knows when stream ends
- ✓ Non-blocking reads - returns immediately with available data

**RawChannelWriter (Output Stream)**:
- ✓ Chunked output - splits large writes into manageable pieces
- ✓ Adaptive compression - tries multiple strategies, uses best
- ✓ MDU-aware - respects channel size limits
- ✓ EOF signaling - cleanly closes stream
- ✓ Waits for readiness - ensures reliable delivery

## Data Flow

### Write Flow (Sending Data)
```
Application
    ↓ write(data)
RawChannelWriter
    ↓ chunk (max 16KB)
    ↓ try compression (adaptive)
    ↓ create StreamDataMessage
    ↓ respect MDU limits
Channel
    ↓ transmit
Remote Channel
    ↓ receive
RawChannelReader
    ↓ decompress if needed
    ↓ buffer data
    ↓ invoke callbacks
Remote Application
    ↓ read(size)
Data consumed
```

### Read Flow (Receiving Data)
```
Remote sends StreamDataMessage
    ↓
Channel receives message
    ↓
RawChannelReader._handleMessage()
    ↓ check streamId matches
    ↓ append data to buffer
    ↓ check EOF flag
    ↓ invoke all registered callbacks
Application callback invoked
    ↓ readyBytes count provided
Application calls read(size)
    ↓ extract bytes from buffer
    ↓ return data or undefined
Data processed
```

## Stream Lifecycle

### Reader Lifecycle
1. **Created**: `createReader()` registers message handler with Channel
2. **Listening**: Waits for StreamDataMessage with matching stream ID
3. **Receiving**: Buffers data, invokes callbacks on each message
4. **EOF Detected**: Sets internal EOF flag when EOF message arrives
5. **Closed**: `close()` unregisters handler, clears callbacks

### Writer Lifecycle
1. **Created**: `createWriter()` calculates MDU (Channel.mdu - 8)
2. **Writing**: Chunks and optionally compresses data
3. **Sending**: Transmits via Channel as StreamDataMessage
4. **Closing**: Waits for channel ready, sends EOF message
5. **Closed**: No more writes allowed

## Key Features

### 1. **Stream Multiplexing**
Multiple independent streams can coexist on a single Channel using different stream IDs (0-16383).

**Example**:
- Stream 0: Control messages
- Stream 1: File transfer
- Stream 2: Video stream
- Stream 3: Audio stream

### 2. **Adaptive Compression**
Writer attempts compression with multiple strategies:
- Compresses different segment sizes
- Only uses compression if beneficial (smaller than original AND fits MDU)
- Automatically decompressed by reader
- Uses bz2 algorithm

### 3. **MDU Awareness**
Automatically respects Maximum Data Unit of the underlying channel:
- Writer calculates: `_mdu = channel.mdu - StreamDataMessage.OVERHEAD`
- Ensures each message fits within channel limits
- Prevents fragmentation at channel layer

### 4. **Callback-Driven I/O**
Non-blocking operation model:
- Reader invokes callbacks when data arrives
- Application reads when ready
- No polling required

### 5. **Clean Stream Termination**
EOF (End-of-File) signaling:
- Writer sends EOF message on close
- Reader detects EOF and stops expecting more data
- Enables proper resource cleanup

### 6. **Error Isolation**
Robust error handling:
- Callback exceptions logged but don't stop stream
- Channel not ready errors return 0 bytes written
- Stream ID validation on creation

## Constants

```typescript
StreamDataMessage.STREAM_ID_MAX = 0x3fff  // 16383
StreamDataMessage.OVERHEAD = 8            // 2 header + 6 channel
StreamDataMessage.MAX_DATA_LEN = 16KB     // Default max per message

RawChannelWriter.MAX_CHUNK_LEN = 16KB     // Max write chunk size
RawChannelWriter.COMPRESSION_TRIES = 4    // Compression attempts
```

## Performance Characteristics

### Memory Usage
- **Reader**: Buffer grows as data arrives, shrinks as application reads
- **Writer**: Processes chunks (max 16KB) one at a time
- **Overhead**: 8 bytes per StreamDataMessage

### Compression Efficiency
- **Best case**: 50-90% reduction for text/logs
- **Worst case**: No compression (data sent uncompressed)
- **Adaptive**: Only compresses when beneficial

### Throughput
- Limited by Channel MDU and Link RTT
- Chunking enables large transfers over small MDU channels
- Compression can improve effective throughput on slow links

## Use Cases

1. **File Transfer**: Stream files over Channel with automatic chunking
2. **Log Streaming**: Send application logs to remote destination
3. **Media Streaming**: Audio/video data transmission
4. **Command/Response**: Bidirectional RPC-style communication
5. **Tunneling**: Forward data from one protocol over Reticulum

## Integration with Channel

StreamBuffer builds on Channel's message-passing system:
- Registers `StreamDataMessage` type with Channel
- Uses Channel's send/receive infrastructure
- Respects Channel's MDU limits
- Inherits Channel's reliability and ordering

## Comparison with Other Approaches

| Aspect | StreamBuffer | Raw Channel Messages | Resource Transfer |
|--------|--------------|---------------------|-------------------|
| Use Case | Continuous streams | Discrete messages | Large file transfers |
| Buffering | Automatic | Manual | Automatic |
| Chunking | Automatic | Manual | Automatic |
| Compression | Adaptive | Manual | Configurable |
| EOF Handling | Built-in | Manual | Automatic |
| Multiplexing | Yes (stream IDs) | No | No |
| Complexity | Low | Low | High |

## Best Practices

1. **Stream ID Assignment**: Use consistent IDs across sender/receiver
2. **Bidirectional Streams**: Use separate IDs for TX/RX (e.g., 0/1)
3. **Callback Handling**: Keep callbacks fast, offload heavy work
4. **Buffer Management**: Read frequently to prevent memory growth
5. **Clean Closure**: Always call `close()` to send EOF
6. **Error Handling**: Check return value of `write()` for partial writes

## Visual Diagrams

### Architecture and Structure
- ![Architecture Overview](StreamBuffer_Summary/StreamBuffer_Architecture.png) - Component relationships
- ![Class Diagram](StreamBuffer_Summary/StreamBuffer_Classes.png) - All classes with methods and properties

### Lifecycles and State Machines
- ![Reader Lifecycle](StreamBuffer_Summary/StreamBuffer_Lifecycle.png) - Reader state transitions
- ![Writer Lifecycle](StreamBuffer_Summary/StreamBuffer_WriterLifecycle.png) - Writer state transitions
- ![Memory Management](StreamBuffer_Summary/StreamBuffer_MemoryManagement.png) - Memory states and backpressure

### Data Flow and Sequences
- ![Bidirectional Communication](StreamBuffer_Summary/StreamBuffer_Bidirectional.png) - Full-duplex sequence
- ![Write Flow](StreamBuffer_Summary/StreamBuffer_WriteFlow.png) - Write operation with compression
- ![Read Flow](StreamBuffer_Summary/StreamBuffer_ReadFlow.png) - Message reception and buffering
- ![Close Sequence](StreamBuffer_Summary/StreamBuffer_CloseSequence.png) - EOF signaling
- ![Usage Pattern](StreamBuffer_Summary/StreamBuffer_UsagePattern.png) - Typical usage scenario

### Protocol and Algorithms
- ![Message Format](StreamBuffer_Summary/StreamBuffer_MessageFormat.png) - Binary format specification
- ![Compression Algorithm](StreamBuffer_Summary/StreamBuffer_Compression.png) - 4-trial compression strategy
- ![Buffer Management](StreamBuffer_Summary/StreamBuffer_BufferManagement.png) - Buffer lifecycle
- ![Error Handling](StreamBuffer_Summary/StreamBuffer_ErrorHandling.png) - Error scenarios and handling

### Technical Details
- ![MDU Calculation](StreamBuffer_Summary/StreamBuffer_MDU_Calculation.png) - Overhead breakdown
- ![Stream ID](StreamBuffer_Summary/StreamBuffer_StreamID.png) - Stream ID range and multiplexing

## See Also

- **Channel Module**: Underlying message-passing infrastructure
- **Resource Module**: Alternative for large file transfers
- **Link Module**: Provides the transport layer

---

**Related Files**:
- Implementation: [src/StreamBuffer.ts](../src/StreamBuffer.ts)
- Channel Integration: [src/Channel.ts](../src/Channel.ts)
- Usage Examples: See StreamBuffer_Reference.md (to be created)
