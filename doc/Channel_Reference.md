# Channel API Reference

**Module**: `Channel.ts`  
**Version**: TypeScript port of Python RNS.Channel  
**Lines of Code**: 1072  
**Last Updated**: January 2026

## Table of Contents

1. [Overview](#overview)
2. [Quick Start](#quick-start)
3. [Classes](#classes)
4. [Enums](#enums)
5. [Types](#types)
6. [Constants](#constants)
7. [Method Reference](#method-reference)
8. [Error Handling](#error-handling)
9. [Usage Examples](#usage-examples)
10. [Performance Considerations](#performance-considerations)

---

## Overview

The Channel module provides reliable, ordered message delivery over Reticulum Links with:
- Automatic retransmission with exponential backoff
- Sliding window flow control (RTT-adaptive)
- Message sequencing and ordering (0-65535)
- Type-safe message registration
- Delivery confirmation callbacks

**Key Features**:
- **Window Adaptation**: 2-48 messages in flight based on RTT
- **Reliability**: Up to 5 retry attempts with exponential backoff
- **Ordering**: Contiguous message delivery only
- **Efficiency**: 6-byte header overhead per message

---

## Quick Start

### Basic Channel Setup

```typescript
import { Channel, MessageBase, LinkChannelOutlet } from './Channel';
import { Link } from './Link';

// Create channel over a Link
const link: Link = /* your established link */;
const outlet = new LinkChannelOutlet(link);
const channel = new Channel(outlet);

// Register message types
class ChatMessage extends MessageBase {
  static MSGTYPE = 0x0001;
  text: string = '';
  
  pack(): Buffer {
    return Buffer.from(this.text, 'utf-8');
  }
  
  unpack(raw: Buffer): void {
    this.text = raw.toString('utf-8');
  }
}

channel.registerMessageType(ChatMessage);

// Add message handler
channel.addMessageHandler((message: MessageBase) => {
  if (message instanceof ChatMessage) {
    console.log('Received:', message.text);
    return true; // Stop propagation
  }
  return false; // Continue to next handler
});

// Send messages
const msg = new ChatMessage();
msg.text = 'Hello, world!';
channel.send(msg);
```

---

## Classes

### Channel

**Purpose**: Main channel orchestrator for reliable message delivery.

**Constructor**:
```typescript
constructor(outlet: ChannelOutletBase)
```

**Properties**:
- All window management properties are private (internal state)

**Public Methods**:
| Method | Returns | Description |
|--------|---------|-------------|
| `registerMessageType(messageClass)` | `void` | Register message type (0x0000-0xEFFF) |
| `addMessageHandler(callback)` | `void` | Add message receive callback |
| `removeMessageHandler(callback)` | `void` | Remove message receive callback |
| `send(message)` | `Envelope` | Send message through channel |
| `isReadyToSend()` | `boolean` | Check if window has capacity |
| `close()` | `void` | Shut down channel, clear state |
| `get mdu()` | `number` | Get max message size (MDU - 6 bytes) |
| `[Symbol.dispose]()` | `void` | Disposable pattern support |

**Internal Methods** (used by Link/StreamBuffer):
| Method | Returns | Description |
|--------|---------|-------------|
| `_receive(raw: Buffer)` | `void` | Process received channel packet |
| `_registerMessageType(messageClass, isSystemType)` | `void` | Register with system type flag |

**Static Constants**:
| Constant | Value | Description |
|----------|-------|-------------|
| `WINDOW` | 2 | Default initial window size |
| `WINDOW_MIN` | 2 | Minimum window size |
| `WINDOW_MIN_LIMIT_SLOW` | 2 | Min limit for slow links |
| `WINDOW_MIN_LIMIT_MEDIUM` | 5 | Min limit for medium links |
| `WINDOW_MIN_LIMIT_FAST` | 16 | Min limit for fast links |
| `WINDOW_MAX_SLOW` | 5 | Max window for slow links (>750ms RTT) |
| `WINDOW_MAX_MEDIUM` | 12 | Max window for medium links (180-750ms) |
| `WINDOW_MAX_FAST` | 48 | Max window for fast links (<180ms) |
| `WINDOW_MAX` | 48 | Absolute maximum window size |
| `FAST_RATE_THRESHOLD` | 10 | Rounds before tier upgrade |
| `RTT_FAST` | 0.18 | Fast link threshold (180ms) |
| `RTT_MEDIUM` | 0.75 | Medium link threshold (750ms) |
| `RTT_SLOW` | 1.45 | Slow link threshold (1.45s) |
| `WINDOW_FLEXIBILITY` | 4 | Window variance allowance |
| `SEQ_MAX` | 0xFFFF | Maximum sequence number (65535) |
| `SEQ_MODULUS` | 0x10000 | Sequence wrap-around modulus |

---

### MessageBase

**Purpose**: Abstract base class for all channel messages.

**Required Static Property**:
```typescript
static MSGTYPE: number; // 0x0000-0xEFFF (user), 0xF000+ (system)
```

**Required Methods**:
```typescript
abstract pack(): Buffer;        // Serialize to bytes
abstract unpack(raw: Buffer): void;  // Deserialize from bytes
```

**Example Implementation**:
```typescript
class StatusMessage extends MessageBase {
  static MSGTYPE = 0x0042;
  
  status: string = '';
  timestamp: number = 0;
  
  pack(): Buffer {
    const statusBuf = Buffer.from(this.status, 'utf-8');
    const buf = Buffer.alloc(8 + statusBuf.length);
    buf.writeBigUInt64BE(BigInt(this.timestamp), 0);
    statusBuf.copy(buf, 8);
    return buf;
  }
  
  unpack(raw: Buffer): void {
    this.timestamp = Number(raw.readBigUInt64BE(0));
    this.status = raw.subarray(8).toString('utf-8');
  }
}
```

---

### ChannelOutletBase<TPacket>

**Purpose**: Abstract interface for channel transport mechanisms.

**Type Parameter**:
- `TPacket`: Packet type (defaults to `Packet`)

**Required Methods**:
| Method | Returns | Description |
|--------|---------|-------------|
| `send(raw: Buffer)` | `TPacket` | Send new packet |
| `resend(packet: TPacket)` | `TPacket` | Resend existing packet |
| `get mdu()` | `number` | Get Maximum Data Unit |
| `get rtt()` | `number` | Get Round-Trip Time (seconds) |
| `get isUsable()` | `boolean` | Check if outlet operational |
| `getPacketState(packet)` | `MessageState` | Get packet delivery state |
| `timedOut()` | `void` | Handle outlet timeout |
| `toString()` | `string` | String representation |
| `setPacketTimeoutCallback(packet, callback, timeout)` | `void` | Set timeout handler |
| `setPacketDeliveredCallback(packet, callback)` | `void` | Set delivery handler |
| `getPacketId(packet)` | `any` | Get unique packet identifier |

---

### LinkChannelOutlet

**Purpose**: ChannelOutletBase implementation for Reticulum Links.

**Constructor**:
```typescript
constructor(link: Link)
```

**Usage**:
```typescript
import { Link } from './Link';
import { LinkChannelOutlet, Channel } from './Channel';

const link = new Link(/* ... */);
const outlet = new LinkChannelOutlet(link);
const channel = new Channel(outlet);
```

**Implementation Notes**:
- Uses dynamic imports to avoid circular dependencies
- Maps Link packet states to Channel message states
- Automatically tears down Link on timeout

---

### ChannelException

**Purpose**: Exception thrown for channel operation failures.

**Constructor**:
```typescript
constructor(ceType: ChnExcReason, message?: string)
```

**Properties**:
| Property | Type | Description |
|----------|------|-------------|
| `type` | `ChnExcReason` | Exception reason code |
| `name` | `string` | Always "ChannelException" |
| `message` | `string` | Error description |

**Usage**:
```typescript
try {
  channel.send(message);
} catch (e) {
  if (e instanceof ChannelException) {
    switch (e.type) {
      case ChnExcReason.LINK_NOT_READY:
        console.log('Channel not ready, retry later');
        break;
      case ChnExcReason.TOO_BIG:
        console.log('Message exceeds MDU');
        break;
      default:
        console.error('Channel error:', e.message);
    }
  }
}
```

---

## Enums

### SystemMessageTypes

**Purpose**: System-reserved message types (0xF000+).

| Member | Value | Description |
|--------|-------|-------------|
| `SMT_STREAM_DATA` | 0xFF00 | Stream data (used by StreamBuffer) |

**Note**: User messages must use types 0x0000-0xEFFF.

---

### ChnExcReason

**Purpose**: Channel exception reason codes.

| Member | Value | Description | When Thrown |
|--------|-------|-------------|-------------|
| `NO_MSG_TYPE` | 0 | Message lacks MSGTYPE | Message class missing static MSGTYPE |
| `INVALID_MSG_TYPE` | 1 | Invalid/reserved MSGTYPE | MSGTYPE >= 0xF000 for user message |
| `NOT_REGISTERED` | 2 | Message type not registered | Received unregistered message type |
| `LINK_NOT_READY` | 3 | Link not ready to send | send() called when !isReadyToSend() |
| `ALREADY_SENT` | 4 | Message already sent | (Reserved for future use) |
| `TOO_BIG` | 5 | Message exceeds MDU | Packed message > outlet.mdu |

**Usage**:
```typescript
import { ChnExcReason, ChannelException } from './Channel';

if (e instanceof ChannelException) {
  if (e.type === ChnExcReason.TOO_BIG) {
    // Handle message too large
  }
}
```

---

## Types

### MessageCallbackType

**Purpose**: Type signature for message handlers.

**Definition**:
```typescript
type MessageCallbackType = (message: MessageBase) => boolean;
```

**Parameters**:
- `message`: The received message instance

**Returns**:
- `true`: Stop propagation (no more handlers called)
- `false`: Continue to next handler

**Example**:
```typescript
const handler: MessageCallbackType = (message: MessageBase) => {
  if (message instanceof ChatMessage) {
    console.log('Chat:', message.text);
    return true; // Stop here
  }
  return false; // Not a chat message, continue
};

channel.addMessageHandler(handler);
```

---

### Envelope<TPacket>

**Purpose**: Internal message container (not exported).

**Properties**:
| Property | Type | Description |
|----------|------|-------------|
| `ts` | `number` | Creation timestamp (seconds since epoch) |
| `id` | `number` | Random unique identifier |
| `message` | `MessageBase?` | The message being sent |
| `raw` | `Buffer?` | Serialized data with header |
| `packet` | `TPacket?` | Underlying packet object |
| `sequence` | `number?` | Sequence number (0-65535) |
| `outlet` | `ChannelOutletBase` | Outlet used for transmission |
| `tries` | `number` | Transmission attempt count |
| `unpacked` | `boolean` | Deserialization complete flag |
| `packed` | `boolean` | Serialization complete flag |
| `tracked` | `boolean` | Ring buffer tracking flag |

**Note**: This class is internal and not directly accessible to users.

---

## Constants

### Channel Header Format

**Size**: 6 bytes

**Structure**:
```
Offset | Size | Field
-------|------|-------
0      | 2    | Message Type (uint16 BE)
2      | 2    | Sequence Number (uint16 BE)
4      | 2    | Data Length (uint16 BE)
6      | N    | Message Data
```

**Implications**:
- Maximum message payload: `outlet.mdu - 6` bytes
- Maximum payload size: 65535 bytes (length field limit)
- Actual MDU: `min(outlet.mdu - 6, 0xFFFF)`

---

### Sequence Numbers

**Range**: 0 to 65535 (0x0000 to 0xFFFF)

**Wrap-around Behavior**:
- After 65535, next sequence is 0
- Channel handles wrap-around correctly
- Late/duplicate detection accounts for wrap-around

**Window Constraints**:
- Maximum window size: 48 messages
- Window always < 32768 (half of sequence space)
- Ensures unique sequence numbers in flight

---

### Timeout Calculation

**Formula**:
```
timeout = 1.5^(tries-1) × max(rtt × 2.5, 0.025) × (txRingSize + 1.5)
```

**Components**:
- `1.5^(tries-1)`: Exponential backoff
- `max(rtt × 2.5, 0.025)`: RTT-based baseline (min 25ms)
- `(txRingSize + 1.5)`: Queue depth factor

**Examples**:
| RTT | Tries | TX Ring | Timeout |
|-----|-------|---------|---------|
| 100ms | 1 | 0 | 375ms |
| 100ms | 2 | 0 | 562ms |
| 100ms | 1 | 10 | 2.875s |
| 500ms | 1 | 0 | 1.875s |

---

## Method Reference

### Channel.constructor(outlet)

**Signature**:
```typescript
constructor(outlet: ChannelOutletBase)
```

**Parameters**:
| Name | Type | Description |
|------|------|-------------|
| `outlet` | `ChannelOutletBase` | Transport outlet for packets |

**Behavior**:
- Initializes window based on outlet RTT
- If RTT > 1.45s: window = 1
- Otherwise: window = 2, windowMax = 5

**Example**:
```typescript
const outlet = new LinkChannelOutlet(link);
const channel = new Channel(outlet);
```

---

### Channel.registerMessageType(messageClass)

**Signature**:
```typescript
registerMessageType(messageClass: new () => MessageBase): void
```

**Parameters**:
| Name | Type | Description |
|------|------|-------------|
| `messageClass` | `new () => MessageBase` | Message class constructor |

**Requirements**:
- Class must have static `MSGTYPE` property
- MSGTYPE must be 0x0000-0xEFFF (user range)
- Class must be instantiable (no-arg constructor)

**Throws**:
- `ChnExcReason.INVALID_MSG_TYPE`: Missing or invalid MSGTYPE
- `ChnExcReason.INVALID_MSG_TYPE`: System-reserved type (>= 0xF000)
- `ChnExcReason.INVALID_MSG_TYPE`: Constructor throws exception

**Example**:
```typescript
class MyMessage extends MessageBase {
  static MSGTYPE = 0x1234;
  pack(): Buffer { /* ... */ }
  unpack(raw: Buffer): void { /* ... */ }
}

channel.registerMessageType(MyMessage);
```

---

### Channel.addMessageHandler(callback)

**Signature**:
```typescript
addMessageHandler(callback: MessageCallbackType): void
```

**Parameters**:
| Name | Type | Description |
|------|------|-------------|
| `callback` | `MessageCallbackType` | Handler function |

**Behavior**:
- Handlers called in registration order
- Stops at first handler returning `true`
- Exceptions in handlers are caught and logged

**Example**:
```typescript
channel.addMessageHandler((message) => {
  if (message instanceof ChatMessage) {
    console.log(message.text);
    return true; // Handled
  }
  return false; // Not handled
});
```

---

### Channel.removeMessageHandler(callback)

**Signature**:
```typescript
removeMessageHandler(callback: MessageCallbackType): void
```

**Parameters**:
| Name | Type | Description |
|------|------|-------------|
| `callback` | `MessageCallbackType` | Handler to remove |

**Behavior**:
- Removes first matching callback
- No-op if callback not registered

**Example**:
```typescript
const handler = (msg: MessageBase) => { /* ... */ };
channel.addMessageHandler(handler);
// Later...
channel.removeMessageHandler(handler);
```

---

### Channel.send(message)

**Signature**:
```typescript
send(message: MessageBase): Envelope
```

**Parameters**:
| Name | Type | Description |
|------|------|-------------|
| `message` | `MessageBase` | Message to send |

**Returns**:
- `Envelope`: Internal tracking object

**Throws**:
- `ChnExcReason.LINK_NOT_READY`: Channel not ready (check `isReadyToSend()`)
- `ChnExcReason.NO_MSG_TYPE`: Message class lacks MSGTYPE
- `ChnExcReason.TOO_BIG`: Packed message > outlet.mdu

**Behavior**:
1. Checks `isReadyToSend()`
2. Assigns sequence number
3. Serializes message with header
4. Validates size against MDU
5. Sends packet and sets up callbacks
6. Updates TX ring and timeouts

**Example**:
```typescript
if (channel.isReadyToSend()) {
  const msg = new ChatMessage();
  msg.text = 'Hello!';
  channel.send(msg);
}
```

---

### Channel.isReadyToSend()

**Signature**:
```typescript
isReadyToSend(): boolean
```

**Returns**:
- `true`: Channel can accept another message
- `false`: Window full or outlet unusable

**Behavior**:
- Counts outstanding packets in TX ring
- Returns `outstanding < window`

**Example**:
```typescript
if (channel.isReadyToSend()) {
  channel.send(message);
} else {
  console.log('Channel busy, wait...');
}
```

---

### Channel.close()

**Signature**:
```typescript
close(): void
```

**Behavior**:
- Clears all message handlers
- Cancels all packet callbacks
- Clears TX and RX rings
- Prepares channel for disposal

**Example**:
```typescript
channel.close();
// Or with disposable pattern:
using channel = new Channel(outlet);
// Auto-closes at end of scope
```

---

### Channel.mdu (getter)

**Signature**:
```typescript
get mdu(): number
```

**Returns**:
- Maximum message payload size in bytes

**Calculation**:
```typescript
mdu = min(outlet.mdu - 6, 0xFFFF)
```

**Example**:
```typescript
const maxSize = channel.mdu;
console.log(`Max message size: ${maxSize} bytes`);
```

---

### Channel._receive(raw)

**Signature**:
```typescript
_receive(raw: Buffer): void
```

**Parameters**:
| Name | Type | Description |
|------|------|-------------|
| `raw` | `Buffer` | Raw channel packet (header + data) |

**Behavior**:
1. Deserializes envelope and message
2. Checks for duplicates and late packets
3. Inserts into RX ring in sequence order
4. Extracts contiguous messages from next expected sequence
5. Delivers contiguous messages to handlers
6. Handles sequence wrap-around (0xFFFF → 0x0000)

**Note**: Called by Link, not directly by users.

---

### Channel._registerMessageType(messageClass, isSystemType)

**Signature**:
```typescript
_registerMessageType(
  messageClass: new () => MessageBase,
  isSystemType: boolean
): void
```

**Parameters**:
| Name | Type | Description |
|------|------|-------------|
| `messageClass` | `new () => MessageBase` | Message class constructor |
| `isSystemType` | `boolean` | Allow system-reserved types (>= 0xF000) |

**Behavior**:
- Same as `registerMessageType()` but allows system types when `isSystemType=true`

**Note**: Called by StreamBuffer for internal messages.

---

## Error Handling

### Exception Hierarchy

```
Error
 └─ ChannelException
     ├─ type: ChnExcReason
     └─ message: string
```

---

### Error Scenarios

#### Scenario 1: Message Too Large

**Cause**: Packed message exceeds outlet MDU

**Detection**:
```typescript
try {
  channel.send(hugeMessage);
} catch (e) {
  if (e instanceof ChannelException && e.type === ChnExcReason.TOO_BIG) {
    console.log('Message too large for MDU');
  }
}
```

**Prevention**:
```typescript
const maxSize = channel.mdu;
if (estimatedSize > maxSize) {
  // Split message or compress
}
```

---

#### Scenario 2: Channel Not Ready

**Cause**: Window full (too many unacknowledged messages)

**Detection**:
```typescript
if (!channel.isReadyToSend()) {
  console.log('Channel busy');
}
```

**Prevention**:
```typescript
// Use event-driven approach
function trySend(message: MessageBase) {
  if (channel.isReadyToSend()) {
    channel.send(message);
  } else {
    // Queue or retry later
    setTimeout(() => trySend(message), 100);
  }
}
```

---

#### Scenario 3: Invalid Message Type

**Cause**: Message class misconfigured

**Detection**:
```typescript
try {
  channel.registerMessageType(BadMessage);
} catch (e) {
  if (e instanceof ChannelException) {
    switch (e.type) {
      case ChnExcReason.NO_MSG_TYPE:
        console.log('Missing MSGTYPE property');
        break;
      case ChnExcReason.INVALID_MSG_TYPE:
        console.log('Invalid or reserved MSGTYPE');
        break;
    }
  }
}
```

**Prevention**:
```typescript
class GoodMessage extends MessageBase {
  static MSGTYPE = 0x0042; // Valid user type
  // ... implementation
}
```

---

#### Scenario 4: Unregistered Message Received

**Cause**: Remote sent message type not registered locally

**Detection**:
- Logged as error: "Error receiving data on channel"
- Message silently dropped

**Prevention**:
```typescript
// Register all message types both sides expect
channel.registerMessageType(MessageType1);
channel.registerMessageType(MessageType2);
channel.registerMessageType(MessageType3);
```

---

#### Scenario 5: Link Timeout

**Cause**: Too many retries (default 5 attempts)

**Behavior**:
- Channel calls `_shutdown()` (clears state)
- Outlet calls `timedOut()` (tears down Link)
- All pending messages lost

**Prevention**:
```typescript
// Monitor link quality
if (outlet.rtt > 2.0) {
  console.warn('Poor link quality, reduce send rate');
}
```

---

## Usage Examples

### Example 1: Simple Request-Response

```typescript
import { Channel, MessageBase, LinkChannelOutlet } from './Channel';

// Define message types
class RequestMessage extends MessageBase {
  static MSGTYPE = 0x0001;
  requestId: number = 0;
  
  pack(): Buffer {
    const buf = Buffer.alloc(4);
    buf.writeUInt32BE(this.requestId, 0);
    return buf;
  }
  
  unpack(raw: Buffer): void {
    this.requestId = raw.readUInt32BE(0);
  }
}

class ResponseMessage extends MessageBase {
  static MSGTYPE = 0x0002;
  requestId: number = 0;
  result: string = '';
  
  pack(): Buffer {
    const resultBuf = Buffer.from(this.result, 'utf-8');
    const buf = Buffer.alloc(4 + resultBuf.length);
    buf.writeUInt32BE(this.requestId, 0);
    resultBuf.copy(buf, 4);
    return buf;
  }
  
  unpack(raw: Buffer): void {
    this.requestId = raw.readUInt32BE(0);
    this.result = raw.subarray(4).toString('utf-8');
  }
}

// Setup channel
const channel = new Channel(new LinkChannelOutlet(link));
channel.registerMessageType(RequestMessage);
channel.registerMessageType(ResponseMessage);

// Client: Send request
const req = new RequestMessage();
req.requestId = 12345;
channel.send(req);

// Server: Handle request and respond
channel.addMessageHandler((message) => {
  if (message instanceof RequestMessage) {
    const resp = new ResponseMessage();
    resp.requestId = message.requestId;
    resp.result = 'Success!';
    channel.send(resp);
    return true;
  }
  return false;
});
```

---

### Example 2: Streaming Data

```typescript
class DataChunk extends MessageBase {
  static MSGTYPE = 0x0010;
  chunkId: number = 0;
  data: Buffer = Buffer.alloc(0);
  isLast: boolean = false;
  
  pack(): Buffer {
    const buf = Buffer.alloc(5 + this.data.length);
    buf.writeUInt32BE(this.chunkId, 0);
    buf.writeUInt8(this.isLast ? 1 : 0, 4);
    this.data.copy(buf, 5);
    return buf;
  }
  
  unpack(raw: Buffer): void {
    this.chunkId = raw.readUInt32BE(0);
    this.isLast = raw.readUInt8(4) === 1;
    this.data = raw.subarray(5);
  }
}

channel.registerMessageType(DataChunk);

// Sender: Stream large file
const chunkSize = channel.mdu - 10; // Leave room for overhead
const totalChunks = Math.ceil(fileData.length / chunkSize);

async function sendFile(data: Buffer) {
  for (let i = 0; i < totalChunks; i++) {
    // Wait for channel to be ready
    while (!channel.isReadyToSend()) {
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    
    const chunk = new DataChunk();
    chunk.chunkId = i;
    chunk.data = data.subarray(i * chunkSize, (i + 1) * chunkSize);
    chunk.isLast = (i === totalChunks - 1);
    
    channel.send(chunk);
  }
}

// Receiver: Reassemble file
const chunks: Map<number, Buffer> = new Map();
let expectedChunks = 0;

channel.addMessageHandler((message) => {
  if (message instanceof DataChunk) {
    chunks.set(message.chunkId, message.data);
    
    if (message.isLast) {
      expectedChunks = message.chunkId + 1;
      
      if (chunks.size === expectedChunks) {
        // All chunks received, reassemble
        const parts: Buffer[] = [];
        for (let i = 0; i < expectedChunks; i++) {
          parts.push(chunks.get(i)!);
        }
        const complete = Buffer.concat(parts);
        console.log('File received:', complete.length, 'bytes');
      }
    }
    
    return true;
  }
  return false;
});
```

---

### Example 3: Priority Messages

```typescript
enum Priority {
  LOW = 0,
  NORMAL = 1,
  HIGH = 2,
  URGENT = 3
}

class PriorityMessage extends MessageBase {
  static MSGTYPE = 0x0020;
  priority: Priority = Priority.NORMAL;
  payload: Buffer = Buffer.alloc(0);
  
  pack(): Buffer {
    const buf = Buffer.alloc(1 + this.payload.length);
    buf.writeUInt8(this.priority, 0);
    this.payload.copy(buf, 1);
    return buf;
  }
  
  unpack(raw: Buffer): void {
    this.priority = raw.readUInt8(0);
    this.payload = raw.subarray(1);
  }
}

// Queue manager for priority handling
class MessageQueue {
  private queues: Map<Priority, PriorityMessage[]> = new Map([
    [Priority.LOW, []],
    [Priority.NORMAL, []],
    [Priority.HIGH, []],
    [Priority.URGENT, []]
  ]);
  
  enqueue(message: PriorityMessage): void {
    this.queues.get(message.priority)!.push(message);
    this.procesQueue();
  }
  
  private processQueue(): void {
    // Process in priority order
    for (const priority of [Priority.URGENT, Priority.HIGH, Priority.NORMAL, Priority.LOW]) {
      const queue = this.queues.get(priority)!;
      
      while (queue.length > 0 && channel.isReadyToSend()) {
        const msg = queue.shift()!;
        channel.send(msg);
      }
      
      if (!channel.isReadyToSend()) break;
    }
  }
}

const msgQueue = new MessageQueue();

// Send urgent message
const urgent = new PriorityMessage();
urgent.priority = Priority.URGENT;
urgent.payload = Buffer.from('Emergency!', 'utf-8');
msgQueue.enqueue(urgent);
```

---

### Example 4: Message Acknowledgment

```typescript
class AckMessage extends MessageBase {
  static MSGTYPE = 0x0030;
  ackedMessageId: number = 0;
  
  pack(): Buffer {
    const buf = Buffer.alloc(4);
    buf.writeUInt32BE(this.ackedMessageId, 0);
    return buf;
  }
  
  unpack(raw: Buffer): void {
    this.ackedMessageId = raw.readUInt32BE(0);
  }
}

class DataMessage extends MessageBase {
  static MSGTYPE = 0x0031;
  messageId: number = 0;
  data: string = '';
  
  pack(): Buffer {
    const dataBuf = Buffer.from(this.data, 'utf-8');
    const buf = Buffer.alloc(4 + dataBuf.length);
    buf.writeUInt32BE(this.messageId, 0);
    dataBuf.copy(buf, 4);
    return buf;
  }
  
  unpack(raw: Buffer): void {
    this.messageId = raw.readUInt32BE(0);
    this.data = raw.subarray(4).toString('utf-8');
  }
}

channel.registerMessageType(AckMessage);
channel.registerMessageType(DataMessage);

// Sender with manual acknowledgment tracking
const pendingAcks = new Map<number, DataMessage>();
let nextMsgId = 1;

function sendWithAck(data: string): void {
  const msg = new DataMessage();
  msg.messageId = nextMsgId++;
  msg.data = data;
  
  pendingAcks.set(msg.messageId, msg);
  channel.send(msg);
  
  // Timeout for ack
  setTimeout(() => {
    if (pendingAcks.has(msg.messageId)) {
      console.log(`No ACK for message ${msg.messageId}, application-level retry needed`);
    }
  }, 5000);
}

// Handle acknowledgments
channel.addMessageHandler((message) => {
  if (message instanceof AckMessage) {
    pendingAcks.delete(message.ackedMessageId);
    console.log(`Message ${message.ackedMessageId} acknowledged`);
    return true;
  }
  return false;
});

// Receiver sends acks
channel.addMessageHandler((message) => {
  if (message instanceof DataMessage) {
    console.log('Received:', message.data);
    
    // Send acknowledgment
    const ack = new AckMessage();
    ack.ackedMessageId = message.messageId;
    channel.send(ack);
    
    return true;
  }
  return false;
});
```

---

### Example 5: Error Recovery

```typescript
import { ChnExcReason, ChannelException } from './Channel';

function safeSend(message: MessageBase): boolean {
  try {
    // Check readiness first
    if (!channel.isReadyToSend()) {
      console.log('Channel busy, queueing...');
      return false;
    }
    
    // Check size
    const estimatedSize = estimateMessageSize(message);
    if (estimatedSize > channel.mdu) {
      console.error('Message too large, splitting required');
      return false;
    }
    
    // Send
    channel.send(message);
    return true;
    
  } catch (e) {
    if (e instanceof ChannelException) {
      switch (e.type) {
        case ChnExcReason.LINK_NOT_READY:
          console.log('Link not ready, retry later');
          break;
          
        case ChnExcReason.TOO_BIG:
          console.error('Message exceeded MDU:', e.message);
          break;
          
        case ChnExcReason.NO_MSG_TYPE:
        case ChnExcReason.INVALID_MSG_TYPE:
          console.error('Message type error:', e.message);
          break;
          
        default:
          console.error('Channel error:', e.message);
      }
    } else {
      console.error('Unexpected error:', e);
    }
    return false;
  }
}

function estimateMessageSize(message: MessageBase): number {
  // Quick estimate without full serialization
  // Implement based on message structure
  return 100; // Placeholder
}
```

---

## Performance Considerations

### Throughput Optimization

**Maximum Throughput Formula**:
```
throughput = (window × MDU) / RTT
```

**Examples**:
| RTT | Window | MDU | Throughput |
|-----|--------|-----|------------|
| 100ms | 48 | 465 bytes | ~223 KB/s |
| 100ms | 12 | 465 bytes | ~56 KB/s |
| 500ms | 48 | 465 bytes | ~45 KB/s |

**Optimization Tips**:
1. **Maximize MDU**: Use efficient message serialization
2. **Maintain Low RTT**: Optimize network path
3. **Let Window Adapt**: Channel auto-tunes based on RTT
4. **Batch Small Messages**: Combine when possible

---

### Memory Usage

**Per Channel**:
```
base = 400 bytes (object overhead)
txRing = window × 200 bytes/envelope
rxRing ≈ window × 200 bytes/envelope
total ≈ 400 + (2 × window × 200)
```

**Examples**:
| Window | TX Ring | RX Ring | Total |
|--------|---------|---------|-------|
| 2 | 400 bytes | 400 bytes | 1.2 KB |
| 12 | 2.4 KB | 2.4 KB | 5.2 KB |
| 48 | 9.6 KB | 9.6 KB | 19.6 KB |

**Optimization**:
- Close channels when done: `channel.close()`
- Monitor ring sizes for memory leaks
- Use disposable pattern for automatic cleanup

---

### CPU Overhead

**Per Message Sent**:
1. Serialization: `O(message_size)`
2. Header creation: `O(1)`
3. Ring insertion: `O(window_size)` worst case
4. Timeout updates: `O(window_size)`

**Per Message Received**:
1. Deserialization: `O(message_size)`
2. Duplicate check: `O(window_size)`
3. Ring insertion: `O(window_size)`
4. Contiguous extraction: `O(window_size)`
5. Callback execution: `O(handlers)`

**Optimization**:
- Keep message handlers fast
- Minimize window size for low-latency
- Offload heavy processing to async handlers

---

### Network Efficiency

**Overhead Per Message**:
- Channel header: 6 bytes
- Link encryption: ~48 bytes (estimate)
- Network headers: ~40 bytes (IP+UDP)
- **Total overhead**: ~94 bytes per message

**Efficiency Calculation**:
```
efficiency = payload_size / (payload_size + 94)
```

**Examples**:
| Payload | Total | Efficiency |
|---------|-------|------------|
| 50 bytes | 144 bytes | 35% |
| 200 bytes | 294 bytes | 68% |
| 500 bytes | 594 bytes | 84% |

**Recommendation**: Use payloads > 200 bytes when possible.

---

### Latency Characteristics

**First Message Latency**:
```
latency = serialization + transmission + RTT + processing
        ≈ 0.1ms + 0.5ms + RTT + 0.2ms
        ≈ RTT + 1ms
```

**Sustained Delivery Rate**:
- Limited by window and RTT
- Full window: new message delivered every `RTT/window`
- Half window: new message every `2×RTT/window`

**Example** (RTT = 100ms, window = 12):
- Best case: 1 message per 8.3ms (120 msg/s)
- Worst case: 1 message per 16.7ms (60 msg/s)

---

## Related Documentation

- [Channel_Summary.md](./Channel_Summary.md) - Architecture and workflows
- [Link.py.md](./Link.py.md) - Link layer implementation
- [Packet.py.md](./Packet.py.md) - Packet structure and handling
- [StreamBuffer_Review.md](./STREAMBUFFER_REVIEW.md) - Stream-based channel usage

---

**Document Version**: 1.0  
**Last Updated**: January 23, 2026  
**Maintainer**: Reticulum TypeScript Project
