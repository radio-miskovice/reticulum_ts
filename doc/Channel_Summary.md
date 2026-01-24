# Channel Module Summary

## Overview

The Channel module provides reliable, ordered message delivery over Reticulum Links. It implements a sophisticated sliding window protocol with adaptive flow control, automatic retransmission, and RTT-based window sizing. The channel abstracts packet-level communication into a higher-level message-passing interface with type safety and guaranteed ordering.

**File**: `src/Channel.ts`  
**Lines of Code**: ~1072  
**Primary Class**: `Channel`  
**Key Dependencies**: `Packet`, `Link`, `RNS`

## Architecture

![Channel Architecture](./Channel_Summary/architecture.png)

### Component Hierarchy

```
Channel (Main orchestrator)
├── ChannelOutletBase (Abstract transport interface)
│   └── LinkChannelOutlet (Link-specific implementation)
├── Envelope (Message container)
├── MessageBase (Message base class)
└── Message Handlers (User callbacks)
```

### Core Components

1. **Channel**: Main class managing message transmission and reception
2. **ChannelOutletBase**: Abstract interface for packet outlets
3. **LinkChannelOutlet**: Concrete outlet implementation for Link transport
4. **Envelope**: Internal container wrapping messages with metadata
5. **MessageBase**: Abstract base class for all message types

## Main Components

### 1. Channel Class

**Purpose**: Orchestrates reliable message delivery with adaptive flow control

**Key Responsibilities**:
- Message sequencing and ordering
- Sliding window management (2-48 messages in flight)
- Automatic retransmission with exponential backoff
- RTT-based window adaptation
- Message type registration and routing
- Callback management

**State Management**:
- TX Ring: Outgoing messages awaiting acknowledgment
- RX Ring: Received messages awaiting contiguous delivery
- Window parameters: Current, min, max, flexibility
- Sequence numbers: Next TX (0-65535), next RX (0-65535)
- Message factories: Type ID → Constructor map

### 2. ChannelOutletBase

**Purpose**: Abstract interface for transport mechanisms

**Key Methods**:
- `send(raw)`: Create and send new packet
- `resend(packet)`: Retransmit existing packet
- `getPacketState(packet)`: Query delivery status
- `setPacketTimeoutCallback()`: Register timeout handler
- `setPacketDeliveredCallback()`: Register delivery handler
- `mdu`, `rtt`, `isUsable`: Transport properties

**Generic Type Parameter**: `TPacket` (defaults to `Packet`)

### 3. LinkChannelOutlet

**Purpose**: Bridges Channel to Link/Packet layer

**Implementation Details**:
- Uses dynamic `require()` to avoid circular dependencies
- Creates `Packet` instances with `PacketContext.CHANNEL`
- Only sends when Link is in `ACTIVE` state
- Maps `PacketReceiptStatus` to `MessageState`
- Wraps receipt callbacks to pass packet instead

### 4. Envelope

**Purpose**: Internal message container for tracking

**Properties**:
- `ts`: Creation timestamp (seconds since epoch)
- `id`: Random unique identifier
- `message`: The MessageBase instance
- `raw`: Serialized data with 6-byte header
- `packet`: Underlying transport packet
- `sequence`: 16-bit sequence number (0-65535)
- `tries`: Transmission attempt count
- `tracked`: Whether in TX/RX ring

**Channel Header Format** (6 bytes):
```
Offset | Size | Field
-------|------|---------------
0      | 2    | Message Type (uint16 BE)
2      | 2    | Sequence Number (uint16 BE)
4      | 2    | Payload Length (uint16 BE)
6      | N    | Message Data
```

### 5. MessageBase

**Purpose**: Base class for user-defined message types

**Contract**:
- Must define static `MSGTYPE` property (0x0000-0xEFFF)
- Must implement `pack()`: Serialize to Buffer
- Must implement `unpack(raw)`: Deserialize from Buffer
- Constructor must not throw exceptions

**System Reserved**: Types 0xF000-0xFFFF (e.g., `SMT_STREAM_DATA = 0xFF00`)

## Key Workflows

### 1. Channel Initialization

![Channel Initialization](./Channel_Summary/initialization.png)

**Process**:
1. Create ChannelOutletBase (e.g., LinkChannelOutlet with Link)
2. Construct Channel with outlet
3. Determine initial window size based on RTT (very slow: 1, slow: 2-5)
4. Initialize TX/RX rings (empty arrays)
5. Set next sequence numbers to 0

### 2. Message Registration

![Message Registration](./Channel_Summary/message_registration.png)

**Process**:
1. User calls registerMessageType(MessageClass)
2. Validate MSGTYPE (not undefined, < 0xF000)
3. Test instantiation (constructor must not throw)
4. Add to _messageFactories map
5. Ready to send/receive messages of this type

### 3. Sending Messages

![Sending Flow](./Channel_Summary/sending_flow.png)

**Process**:
1. Check isReadyToSend() (outlet usable, outstanding < window)
2. Create Envelope with next sequence number (wraps at 0xFFFF)
3. Serialize message with 6-byte header + pack()
4. Validate size ≤ outlet.mdu
5. Send via outlet.send(raw)
6. Set up delivery and timeout callbacks
7. Add to TX ring for tracking
8. Update all packet timeouts based on queue depth

### 4. Receiving Messages

![Receiving Flow](./Channel_Summary/receiving_flow.png)

**Process**:
1. Outlet calls _receive(raw)
2. Unpack envelope (extract header, instantiate message, unpack payload)
3. Check sequence number (reject late/duplicate, handle wrap-around)
4. Emplace in RX ring (sorted order)
5. Extract contiguous messages starting at _nextRxSequence
6. Deliver to registered handlers in order (stop at first returning true)
7. Remove delivered envelopes from RX ring

### 5. Adaptive Window Sizing

![Window Adaptation](./Channel_Summary/window_adaptation.png)

**On Successful Delivery**:
1. Remove envelope from TX ring
2. Increase window (if < windowMax)
3. Check RTT and adapt:
   - RTT < 180ms (fast): After 10 rounds → windowMax=48, windowMin=16
   - 180ms ≤ RTT < 750ms (medium): After 10 rounds → windowMax=12, windowMin=5
   - RTT ≥ 750ms (slow): Reset counters, keep conservative limits

**On Timeout**:
1. Decrement window (if > windowMin)
2. Decrement windowMax (if room above windowMin)
3. Retry with exponential backoff

### 6. Timeout and Retry

![Timeout and Retry](./Channel_Summary/timeout_retry.png)

**Timeout Calculation**:
```
timeout = 1.5^(tries-1) × max(RTT × 2.5, 25ms) × (queue_size + 1.5)
```

**On Timeout**:
1. Check tries < maxTries (5)
2. If exceeded: shutdown channel, teardown outlet
3. Otherwise: increment tries, resend packet, set new timeout, reduce window, update all timeouts

## Data Structures

### MessageState Enum (Internal)

![Packet State Tracking](./Channel_Summary/packet_state_tracking.png)

| Value | Name      | Description |
|-------|-----------|-------------|
| 0     | NEW       | Message created, not yet sent |
| 1     | SENT      | Transmitted, awaiting acknowledgment |
| 2     | DELIVERED | Successfully acknowledged |
| 3     | FAILED    | Failed after max retries |

### ChnExcReason Enum

| Value | Name             | Description |
|-------|------------------|-------------|
| 0     | NO_MSG_TYPE      | Message class lacks MSGTYPE |
| 1     | INVALID_MSG_TYPE | Invalid or reserved MSGTYPE |
| 2     | NOT_REGISTERED   | Type not registered with channel |
| 3     | LINK_NOT_READY   | Link not ready for transmission |
| 4     | ALREADY_SENT     | Message already transmitted |
| 5     | TOO_BIG          | Packed message exceeds MDU |

### SystemMessageTypes Enum

| Value  | Name            | Description |
|--------|-----------------|-------------|
| 0xFF00 | SMT_STREAM_DATA | Stream buffer data message |

### Sequence Number Wrap-Around

![Sequence Wrap-Around Handling](./Channel_Summary/sequence_wrap.png)

**Key Points**:
- 16-bit sequence numbers (0x0000 - 0xFFFF)
- Wraps at 0x10000 back to 0x0000
- Special handling for out-of-order packets near wrap boundary
- RX ring maintains sorted order across wrap

### Window Configuration by Link Speed

| Link Speed | RTT Range | Window | Max  | Min | Flexibility |
|------------|-----------|--------|------|-----|-------------|
| Very Slow  | > 1.45s   | 1      | 1    | 1   | 1           |
| Slow       | 0.75-1.45s| 2      | 5    | 2   | 4           |
| Medium     | 0.18-0.75s| 2      | 12   | 5   | 4           |
| Fast       | < 0.18s   | 2      | 48   | 16  | 4           |

### TX Ring Structure

Array of `Envelope` objects representing messages in flight:
- Sorted by sequence number
- Contains packets awaiting delivery acknowledgment
- Size limited by current window size
- Entries removed on delivery or failure

### RX Ring Structure

Array of `Envelope` objects representing received messages:
- Sorted by sequence number
- Contains out-of-order messages awaiting gap fill
- Entries removed when delivered to callbacks
- Maximum size = WINDOW_MAX (48)

## Constants Catalog

### Channel Class Constants

| Constant                   | Value | Description |
|----------------------------|-------|-------------|
| WINDOW                     | 2     | Default initial window size |
| WINDOW_MIN                 | 2     | Minimum window size |
| WINDOW_MIN_LIMIT_SLOW      | 2     | Min window for slow links |
| WINDOW_MIN_LIMIT_MEDIUM    | 5     | Min window for medium links |
| WINDOW_MIN_LIMIT_FAST      | 16    | Min window for fast links |
| WINDOW_MAX_SLOW            | 5     | Max window for slow links |
| WINDOW_MAX_MEDIUM          | 12    | Max window for medium links |
| WINDOW_MAX_FAST            | 48    | Max window for fast links |
| WINDOW_MAX                 | 48    | Absolute max window |
| FAST_RATE_THRESHOLD        | 10    | Rounds before rate upgrade |
| RTT_FAST                   | 0.18  | Fast link threshold (180ms) |
| RTT_MEDIUM                 | 0.75  | Medium link threshold (750ms) |
| RTT_SLOW                   | 1.45  | Slow link threshold (1.45s) |
| WINDOW_FLEXIBILITY         | 4     | Window variance allowance |
| SEQ_MAX                    | 0xFFFF| Maximum sequence number |
| SEQ_MODULUS                | 0x10000| Sequence wrap modulus |

### Channel Instance Defaults

| Property     | Default | Description |
|--------------|---------|-------------|
| _maxTries    | 5       | Max retransmission attempts |
| Header Size  | 6       | Channel header overhead |
| MDU Limit    | 0xFFFF  | Max payload length field |

## Key Methods

### Public API

#### Channel Methods

| Method | Parameters | Returns | Description |
|--------|------------|---------|-------------|
| `constructor` | `outlet: ChannelOutletBase` | `Channel` | Creates channel over outlet |
| `registerMessageType` | `messageClass` | `void` | Registers user message type |
| `addMessageHandler` | `callback: MessageCallbackType` | `void` | Adds message handler |
| `removeMessageHandler` | `callback` | `void` | Removes message handler |
| `send` | `message: MessageBase` | `Envelope` | Sends message reliably |
| `isReadyToSend` | - | `boolean` | Checks if can send now |
| `close` | - | `void` | Shuts down channel |
| `[Symbol.dispose]` | - | `void` | Disposable interface |
| `mdu` (getter) | - | `number` | Max message payload size |

#### LinkChannelOutlet Methods

| Method | Parameters | Returns | Description |
|--------|------------|---------|-------------|
| `constructor` | `link: any` | `LinkChannelOutlet` | Creates outlet for link |
| `send` | `raw: Buffer` | `Packet` | Sends new packet |
| `resend` | `packet` | `Packet` | Retransmits packet |
| `getPacketState` | `packet` | `MessageState` | Queries packet status |
| `timedOut` | - | `void` | Tears down link |
| `setPacketTimeoutCallback` | `packet, callback, timeout` | `void` | Sets timeout handler |
| `setPacketDeliveredCallback` | `packet, callback` | `void` | Sets delivery handler |
| `getPacketId` | `packet` | `any` | Gets packet hash |
| `mdu` (getter) | - | `number` | Link MDU |
| `rtt` (getter) | - | `number` | Link RTT |
| `isUsable` (getter) | - | `boolean` | Always true |
| `toString` | - | `string` | String representation |

### Internal Methods

#### Channel Private Methods

| Method | Purpose |
|--------|---------|
| `_registerMessageType` | Validates and registers message type |
| `_shutdown` | Cleans up channel resources |
| `_clearRings` | Empties TX/RX rings, cancels callbacks |
| `_emplaceEnvelope` | Inserts envelope in sorted order |
| `_runCallbacks` | Invokes message handlers |
| `_receive` | Processes received channel data |
| `_packetDelivered` | Handles successful delivery |
| `_packetTimeout` | Handles transmission timeout |
| `_packetTxOp` | Performs operation on packet envelope |
| `_getPacketTimeoutTime` | Calculates timeout duration |
| `_updatePacketTimeouts` | Recalculates all packet timeouts |

#### Envelope Methods

| Method | Purpose |
|--------|---------|
| `pack` | Serializes message with header |
| `unpack` | Deserializes message from raw data |

## Integration Points

### Dependencies

1. **Packet Module**: Creates and manages packets
   - `Packet` class: Transport packet
   - `PacketContext.CHANNEL`: Channel packet context
   - `PacketReceiptStatus`: Delivery status enum
   - Uses `import type` to avoid circular dependency

2. **Link Module**: Provides transport layer
   - `Link` class: Connection management
   - `LinkState`: Link status (ACTIVE, etc.)
   - Accessed via `LinkChannelOutlet.link`

3. **RNS Module**: Logging utilities
   - `rnsLog()`: Structured logging
   - `LogLevel`: ERROR level for failed sends

### Integration Patterns

**From Link.ts**:
```typescript
// Link creates channel when needed
this._channel = new Channel(new LinkChannelOutlet(this));
```

**From StreamBuffer.ts**:
```typescript
// StreamBuffer uses channel for reliable streaming
import { Channel, MessageBase, SystemMessageTypes, ChnExcReason } from './Channel';
```

**User Code**:
```typescript
// Define custom message
class MyMessage extends MessageBase {
  static MSGTYPE = 0x0100;
  data: string;
  
  pack(): Buffer {
    return Buffer.from(this.data, 'utf-8');
  }
  
  unpack(raw: Buffer): void {
    this.data = raw.toString('utf-8');
  }
}

// Use channel
const outlet = new LinkChannelOutlet(link);
const channel = new Channel(outlet);
channel.registerMessageType(MyMessage);
channel.addMessageHandler((msg) => {
  if (msg instanceof MyMessage) {
    console.log('Received:', msg.data);
    return true; // Stop propagation
  }
  return false; // Continue to next handler
});

const message = new MyMessage();
message.data = 'Hello';
channel.send(message);
```

## Error Handling

### Exception Types

**ChannelException**: Thrown for channel operation failures
- Contains `type: ChnExcReason` for specific error
- Thrown by: `send()`, `registerMessageType()`

### Error Scenarios

1. **Send Failures**:
   - `LINK_NOT_READY`: Outlet not usable or window full
   - `TOO_BIG`: Packed message exceeds outlet MDU
   - Solution: Check `isReadyToSend()` before sending

2. **Registration Failures**:
   - `NO_MSG_TYPE`: Message class lacks MSGTYPE
   - `INVALID_MSG_TYPE`: MSGTYPE undefined or ≥ 0xF000
   - `INVALID_MSG_TYPE`: Constructor throws exception
   - Solution: Validate message class before registration

3. **Reception Failures**:
   - `NOT_REGISTERED`: Received unknown message type
   - Logged but doesn't interrupt channel
   - Solution: Register all expected message types

4. **Timeout Handling**:
   - After `_maxTries` (5) attempts: Channel shutdown
   - Calls `outlet.timedOut()` (Link teardown)
   - No recovery - channel must be recreated

### Callback Error Handling

Message handler exceptions are caught and logged:
```typescript
try {
  if (cb(message)) return;
} catch (e) {
  console.error(`Channel error in message callback: ${e.message}`);
}
```

## Design Patterns

### Message Handler Dispatch

![Message Handler Dispatch](./Channel_Summary/message_handlers.png)

**Handler Behavior**:
- Handlers called in registration order
- First handler returning `true` stops dispatch
- Allows layered message processing
- Exceptions caught and logged

### 1. Abstract Factory Pattern

**ChannelOutletBase** defines interface, **LinkChannelOutlet** provides implementation:
- Allows different transport mechanisms
- Channel is transport-agnostic
- Future outlets: UDP, TCP, WebSocket

### 2. Strategy Pattern

Message types registered as constructors in map:
- Runtime selection of message deserializer
- Type-safe message handling
- Extensible without modifying Channel

### 3. Observer Pattern

Message handlers registered as callbacks:
- Multiple observers for received messages
- Early termination on handler return true
- Decouples message processing from reception

### 4. Sliding Window Protocol

Classic flow control algorithm:
- Send up to window size packets without acknowledgment
- Advance window on delivery
- Retransmit on timeout
- Adapt window to network conditions

### 5. Template Method Pattern

**MessageBase** defines contract:
- Subclasses implement `pack()` and `unpack()`
- Channel handles serialization framework
- Users focus on message-specific logic

### 6. Disposable Pattern

Implements `Symbol.dispose`:
- Enables `using` keyword (TC39 proposal)
- Automatic cleanup on scope exit
- Resource management safety

## Performance Considerations

### RTT-Based Performance Tiers

![RTT Performance Tiers](./Channel_Summary/rtt_performance_tiers.png)

- Channel adapts window size based on observed RTT
- Fast rate rounds accumulate after 10 consecutive
  deliveries with RTT < 180ms
- Timeouts reset counters and reduce window


### 1. Window Sizing

**Throughput** = Window Size × (Packet Size / RTT)

Example calculations:
- Fast link (100ms RTT, 48 window, 1KB packets): ~480 KB/s
- Medium link (400ms RTT, 12 window, 1KB packets): ~30 KB/s
- Slow link (1s RTT, 5 window, 1KB packets): ~5 KB/s

### 2. Timeout Calculation

Formula: `1.5^(tries-1) × max(RTT × 2.5, 25ms) × (queue + 1.5)`

Accounts for:
- **Exponential backoff**: Reduces congestion on retry
- **RTT multiplier**: 2.5× ensures acknowledgment roundtrip
- **Queue depth**: Longer queue = longer wait
- **Minimum timeout**: 25ms prevents premature timeouts

### 3. Memory Usage

Per message in flight:
- Envelope: ~200 bytes
- Packed raw data: Message size + 6 bytes
- Packet object: ~500 bytes (in Packet module)
- Total: ~700 bytes + message size

Maximum memory (48 window × 1KB messages): ~80 KB

### 4. CPU Overhead

Operations per message:
- **Send**: O(log n) insert, O(n) timeout updates
- **Receive**: O(log n) insert, O(n) contiguous scan
- **Delivery**: O(n) find envelope
- **Sequence validation**: O(1)

For typical window sizes (< 50), overhead is negligible.

### 5. Optimization Strategies

1. **Lazy timeout updates**: Only recalculate when queue size changes significantly
2. **Batch contiguous processing**: Process multiple deliveries together
3. **Callback optimization**: Use indexed map for single-handler case
4. **Ring buffer pruning**: Remove delivered envelopes immediately

## Security Considerations

### 1. Sequence Number Protection

- **Wrap-around handling**: Prevents 16-bit overflow attacks
- **Duplicate detection**: Rejects replayed messages
- **Out-of-order tolerance**: Accepts reasonable reordering

### 2. Message Type Validation

- **Range checking**: User types 0x0000-0xEFFF only
- **Registration required**: Unknown types rejected
- **Constructor testing**: Malformed classes caught early

### 3. Size Limits

- **MDU enforcement**: Prevents oversized messages (max 65535 bytes)
- **Header validation**: Requires minimum 6 bytes
- **Length field**: Checked against actual payload

### 4. Resource Limits

- **Window size cap**: Maximum 48 messages in flight
- **Retry limit**: Maximum 5 attempts prevents infinite loops
- **Ring size bounds**: Implicit limit from window size

### 5. Error Isolation

- **Callback exceptions**: Caught and logged, don't crash channel
- **Reception errors**: Logged but don't stop processing
- **Validation failures**: Clean exceptions with reason codes

### 6. Transport Security

Channel operates above Link layer:
- Link provides encryption (Curve25519 + AES-128)
- Channel inherits Link's authentication
- No additional encryption needed

## Future Enhancements

### Channel Lifecycle

![Channel Lifecycle](./Channel_Summary/channel_lifecycle.png)

**Lifecycle Phases**:
1. Creation (Link → Outlet → Channel)
2. Registration (message types and handlers)
3. Operation (concurrent send/receive)
4. Shutdown (cleanup and teardown)

### 1. Performance Improvements

- **Selective Acknowledgment (SACK)**: Skip known gaps
- **Fast Retransmit**: Detect loss from duplicate ACKs
- **Congestion Avoidance**: Proactive window reduction
- **Pipelining**: Parallel message serialization

### 2. Feature Additions

- **Priority Queues**: High-priority message lanes
- **Message Fragmentation**: Split large messages automatically
- **Compression**: Optional per-message compression
- **Flow Control API**: Backpressure signals to sender

### 3. Reliability Enhancements

- **Persistent State**: Survive channel restart
- **Multi-path**: Use multiple outlets simultaneously
- **Forward Error Correction**: Reduce retransmissions
- **Adaptive Timeout**: Machine learning for timeout prediction

### 4. Developer Experience

- **TypeScript Strict Mode**: Full null safety
- **Metrics API**: Expose throughput, latency, loss rate
- **Debug Mode**: Detailed logging and tracing
- **Testing Utilities**: Mock outlets, deterministic timers

### 5. Protocol Evolution

- **Variable Header**: Optimize for small messages
- **Batch Acknowledgments**: ACK multiple messages together
- **Negotiated Extensions**: Capability exchange
- **Backwards Compatibility**: Protocol versioning

## Related Documentation

- [Reticulum_Summary.md](./Reticulum_Summary.md) - System orchestrator
- [Link_Summary.md](./LINK_REVIEW.md) - Transport layer
- [Packet_Summary.md](./PACKET_REVIEW.md) - Network layer
- [StreamBuffer_Summary.md](./STREAMBUFFER_REVIEW.md) - Channel-based streaming
- [Channel_Implementation_Review.md](./reviews/Channel_Implementation_Review.md) - Implementation verification
