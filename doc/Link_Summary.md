# Link System Summary

## Overview

The Link system provides encrypted, bidirectional communication channels between two Reticulum peers. Links enable secure, authenticated communication over the Reticulum network with built-in features for keepalive monitoring, request-response patterns, resource transfers, and channel integration. Links manage their own encryption keys, handle proof validation, and maintain state throughout their lifecycle.

### Key Features

- **Encrypted Communication**: All traffic over a Link is encrypted using derived symmetric keys
- **Bidirectional**: Both peers can initiate requests and responses
- **State Management**: Links progress through well-defined states (PENDING → HANDSHAKE → ACTIVE → STALE → CLOSED)
- **Keepalive Monitoring**: Automatic keepalive packets maintain link health
- **Request-Response Pattern**: Built-in request/response mechanism with timeout handling
- **Resource Transfer**: Automatic segmentation and assembly of large data transfers
- **Channel Integration**: Seamless integration with Channel abstraction for typed messaging
- **MTU Discovery**: Automatic negotiation of optimal packet sizes
- **Physical Statistics**: Tracking of RSSI, SNQ, and link quality metrics

### Architecture Context

Links operate at the session layer, sitting between the Transport layer (for routing) and application-level abstractions (Channels, Resources). They manage:

- **Cryptographic State**: Derived encryption keys, signing keys, and token management
- **Network State**: RTT measurements, keepalive timers, traffic timeouts
- **Transfer State**: Pending requests, active resources, channel messages
- **Identity State**: Peer identity tracking and validation

### Diagram

![Link Architecture](./Link_Summary/architecture.png)

## Main Components

### Link States

Links progress through a well-defined state machine:

| State | Description | Transitions |
|-------|-------------|-------------|
| **PENDING** | Initial state after creation, waiting for proof | → HANDSHAKE (on proof validation) |
| **HANDSHAKE** | Proof validated, exchanging RTT packets | → ACTIVE (on RTT completion) |
| **ACTIVE** | Fully operational, can send/receive data | → STALE (on traffic timeout) |
| **STALE** | No recent traffic, attempting recovery | → ACTIVE (on traffic) / → CLOSED (on timeout) |
| **CLOSED** | Link terminated, no longer usable | Terminal state |

**Diagram**: ![Link States](./Link_Summary/link_states.png)

### Core Components

#### 1. **LinkIdentity**
- Wraps peer's Identity
- Tracks public key and signature validation
- Manages identity exchange for outgoing links

#### 2. **LinkEncryption**
- Manages derived encryption keys (Token)
- Handles message encryption/decryption
- Tracks encryption failures for security

#### 3. **LinkKeepalive**
- Monitors link health
- Sends periodic keepalive packets
- Calculates traffic timeout thresholds

#### 4. **LinkRequest**
- Manages request/response tracking
- Handles request IDs and callbacks
- Coordinates resource transfers for large requests

#### 5. **LinkResource**
- Manages incoming/outgoing resource transfers
- Handles segmentation and reassembly
- Tracks transfer progress and timeouts

#### 6. **LinkChannel**
- Integrates with Channel abstraction
- Routes channel messages over link
- Manages channel lifecycle

#### 7. **LinkWatchdog**
- Periodic health checks (5-second interval)
- Monitors stale transitions
- Cleans up timed-out resources

### Data Structures

```typescript
class Link {
  // Identification
  public link_id: Buffer;           // 128-bit random identifier
  public destination: Destination;   // Target destination (hash)
  public peer_identity?: Identity;   // Peer's validated identity
  
  // State
  public status: LinkState;          // Current link state
  public type: LinkType;             // BIDIRECTIONAL
  
  // Cryptography
  private derived_key: Buffer;       // Derived symmetric key
  private fernet: Token;             // Encryption token
  private signing_key: Buffer;       // Link signing key
  
  // Network Metrics
  public rtt: number;                // Round-trip time (ms)
  public traffic_timeout_factor: number;  // Timeout multiplier
  public keepalive_timeout_factor: number; // Keepalive multiplier
  
  // Physical Statistics
  public rssi?: number;              // Signal strength (dBm)
  public snr?: number;               // Signal-to-noise ratio
  public q?: number;                 // Link quality (0-100)
  
  // Transfer State
  private pending_requests: Map;     // Active request tracking
  private resource_strategy: string; // ACCEPT_NONE | ACCEPT_APP | ACCEPT_ALL
  private outgoing_resources: Resource[];
  private incoming_resources: Resource[];
  
  // Monitoring
  private keepalive: number;         // Keepalive interval (ms)
  private watchdog_lock: boolean;    // Watchdog execution guard
  private stale_grace: number;       // Grace period before STALE
}
```

### Key Constants

```typescript
// Packet Types
LINKIDENTIFY = 0x08      // Link request packet
LINKREQUEST = 0x0A       // Link request/response
LINKPROOF = 0x0B         // Link establishment proof
LINKRTT = 0x0C           // RTT measurement packet
LINKKEEPALIVE = 0x0D     // Keepalive packet
LINKCLOSE = 0x0E         // Link teardown notification

// Timing Constants
DEFAULT_KEEPALIVE = 360_000      // 6 minutes
STALE_GRACE = 2_000              // 2 seconds
KEEPALIVE_TIMEOUT_FACTOR = 4     // Keepalive multiplier
TRAFFIC_TIMEOUT_FACTOR = 6       // Traffic timeout multiplier
WATCHDOG_INTERVAL = 5_000        // 5 seconds

// Resource Strategy
ACCEPT_NONE = "accept_none"      // Reject all resources
ACCEPT_APP = "accept_app"        // Accept advertised only
ACCEPT_ALL = "accept_all"        // Accept all resources

// MTU
HEADER_MAXSIZE = 146            // Maximum Link header size
MIN_AVAILABLE_MTU = 334         // Minimum usable MTU
```

## Key Workflows

### 1. Link Establishment

Link establishment is a multi-phase handshake between client and server:

![Link Establishment Overview](./Link_Summary/link_establishment_overview.png)

1. **Client**: Creates Link instance with target destination
2. **Client**: Generates link_id and derives encryption keys
3. **Client**: Sends LINKIDENTIFY packet to initiate
4. **Server**: Validates incoming link request
5. **Server**: Generates and sends LINKPROOF packet
6. **Client**: Validates proof and transitions to HANDSHAKE
7. **Client**: Sends RTT measurement packet
8. **Server**: Processes RTT packet, activates link
9. **Server**: Sends RTT response packet
10. **Client**: Calculates RTT, transitions to ACTIVE
11. **Both**: Start keepalive monitoring
12. **Both**: Link ready for data transfer

#### Phase 1: Client Link Request

When initiating a link, the client prepares and sends a link request packet.

![Link Request](./Link_Summary/link_request.png)

1. Create Link instance with destination
2. Generate 128-bit random link_id
3. Derive symmetric keys from local identity + peer pub key
4. Create signing_key for link-specific signatures
5. Create encryption Token (Fernet) from derived_key
6. Set state to PENDING
7. Construct LINKIDENTIFY packet data
8. Create Packet with LINKIDENTIFY type
9. Send packet through Transport
10. Start proof timeout monitoring
11. Wait for LINKPROOF response

**Key Data**:
- Packet contains: link_id, public key (if not announced), signature
- Timeout: Waits for proof or times out after traffic_timeout

#### Phase 2: Client Proof Validation

When receiving a proof from the server, the client validates and establishes encryption.

![Link Proof Validation](./Link_Summary/link_proof_validation.png)

1. Receive LINKPROOF packet
2. Check link exists and state is PENDING
3. Extract proof data from packet
4. Validate proof signature with peer's public key
5. Verify link_id matches
6. Derive shared key from proof
7. Update encryption Token with new key
8. Transition state to HANDSHAKE
9. Calculate and send RTT measurement packet
10. Update last_inbound timestamp
11. Start keepalive timer

**Validation Checks**:
- Proof signature must be valid
- Link_id must match original request
- Link must be in PENDING state
- Peer identity must be known or provided

#### Phase 3: Server Link Validation

When receiving a link request, the server validates the request and peer identity.

![Server Link Validation](./Link_Summary/server_link_validation.png)

1. Receive LINKIDENTIFY packet
2. Extract link_id and peer public key
3. Check if destination accepts link
4. Validate peer identity (signature verification)
5. Check destination callbacks (link_established_callback)
6. Derive shared encryption key
7. Create Link instance (state = HANDSHAKE)
8. Store in active_links table
9. Prepare for proof generation
10. Continue to proof response

**Server Checks**:
- Destination must be registered
- Peer signature must be valid
- Identity must be acceptable (not blocked)
- Sufficient resources available

#### Phase 4: Server Proof Generation

After validation, the server generates and sends a proof to complete establishment.

![Server Link Proof](./Link_Summary/server_link_proof.png)

1. Link validated and created
2. Generate proof data with link_id
3. Sign proof with local identity
4. Create LINKPROOF packet
5. Send proof to peer
6. Set link state to HANDSHAKE
7. Wait for RTT packet
8. Monitor for proof timeout

**Proof Contents**:
- link_id (128-bit identifier)
- Signature over link_id with server identity
- Encrypted with derived shared key

#### Phase 5: RTT Packet Handling

The server processes the RTT measurement packet and activates the link.

![RTT Packet Handling](./Link_Summary/rtt_packet_handling.png)

1. Receive LINKRTT packet from client
2. Validate link is in HANDSHAKE state
3. Extract RTT challenge data
4. Calculate current RTT estimate
5. Transition link to ACTIVE state
6. Send RTT response packet
7. Start keepalive monitoring
8. Update last_inbound timestamp
9. Invoke link_established_callback if set
10. Link ready for data transfer

**RTT Calculation**:
- RTT = (current_time - challenge_timestamp)
- Used for timeout calculations
- Updated throughout link lifetime

### 2. Link Encryption and Decryption

All data transmitted over a link is encrypted using Fernet (symmetric encryption).

#### Encryption Flow

![Encryption Flow](./Link_Summary/encryption_flow.png)

1. Application provides plaintext data
2. Check link is ACTIVE or HANDSHAKE
3. Get encryption Token (Fernet instance)
4. Encrypt plaintext → ciphertext
5. Construct link packet with encrypted payload
6. Add link header (link_id, context)
7. Create Packet with LINKREQUEST type
8. Send through Transport layer
9. Update last_outbound timestamp

**Encryption Details**:
- Algorithm: Fernet (AES-128-CBC + HMAC-SHA256)
- Key: Derived from ECDH shared secret
- Each message includes timestamp and MAC

#### Decryption Flow

![Decryption Flow](./Link_Summary/decryption_flow.png)

1. Receive encrypted packet
2. Extract link_id from packet header
3. Look up Link instance
4. Validate link state (must be ACTIVE)
5. Get decryption Token
6. Attempt decryption → plaintext
7. If decryption fails, increment failure counter
8. If too many failures, close link (security)
9. If successful, reset failure counter
10. Update last_inbound timestamp
11. Route plaintext to appropriate handler

**Security Features**:
- Decryption failures tracked per link
- Excessive failures trigger link closure (10 consecutive)
- Prevents padding oracle attacks
- TTL validation prevents replay attacks

#### Signing and Verification

Links can sign and verify messages for additional authentication.

![Signing and Verification](./Link_Summary/signing_verification.png)

**Signing Partition**:
1. Application provides message to sign
2. Check link is ACTIVE
3. Use link's signing_key
4. Generate signature with local identity
5. Attach signature to message
6. Return signed message

**Verification Partition**:
1. Receive signed message
2. Extract signature and message
3. Get peer's public key
4. Verify signature against message
5. If valid, return message
6. If invalid, raise verification error

**Use Cases**:
- Request authentication
- Identity verification
- Critical commands requiring non-repudiation

### 3. Keepalive System

The keepalive system monitors link health and prevents timeout due to inactivity.

![Keepalive System](./Link_Summary/keepalive_system.png)

```
repeat
  1. Check time since last_inbound
  2. Calculate keepalive_timeout threshold
  3. If elapsed > keepalive_timeout:
     - Send LINKKEEPALIVE packet
     - Update last_outbound timestamp
  4. Sleep for keepalive interval (default: 6 minutes)
repeat while (link.status === ACTIVE or HANDSHAKE)
```

**Keepalive Logic**:
- **keepalive_timeout** = RTT × keepalive_timeout_factor (default: 4)
- Minimum keepalive: 1 second
- Default interval: 6 minutes (360 seconds)
- Stops when link enters STALE or CLOSED

**Purpose**:
- Maintains link presence in NAT/firewall tables
- Detects silent peer failures
- Prevents premature stale transitions

### 4. Request-Response Pattern

Links provide a built-in request-response mechanism for application-level communication.

#### Sending Requests

![Request Response Send](./Link_Summary/request_response_send.png)

**Request Timeout**:
- Timeout = traffic_timeout (RTT × traffic_timeout_factor)
- On timeout, invoke callback with null
- Remove from pending_requests

#### Receiving Requests

![Request Response Receive](./Link_Summary/request_response_receive.png)

**Request Handlers**:
- Registered via link.set_request_handler(path, callback)
- Path-based routing (similar to HTTP endpoints)
- Handlers receive: path, data, request_id, link_id, remote_identity

### 5. Resource Transfer

Links automatically handle large data transfers through the Resource system.

#### Outgoing Resource Transfer

![Resource Transfer Outgoing](./Link_Summary/resource_transfer_outgoing.png)

**Resource Advertisement**:
- Contains: resource hash, size, segment count
- Peer decides acceptance based on resource_strategy
- Timeout if no response

#### Incoming Resource Transfer

![Resource Transfer Incoming](./Link_Summary/resource_transfer_incoming.png)

**Security Checks**:
- Hash validation on completion
- Size limits enforced
- Segment timeout prevents DoS
- Invalid segments rejected

### 6. Channel Integration

Links seamlessly integrate with the Channel abstraction for typed messaging.

![Channel Integration](./Link_Summary/channel_integration.png)

**Channel Features**:
- Type-safe messaging (TypeScript types preserved)
- Automatic serialization/deserialization
- Message ordering guarantees
- Backpressure handling
- Graceful close semantics

**Channel Types**:
- Bidirectional message channels
- Synchronous message patterns
- Asynchronous streaming

### 7. Link Teardown

Links can be explicitly closed or automatically torn down on timeout.



![Link Teardown](./Link_Summary/link_teardown.png)

**Teardown Triggers**:
- Explicit: Application calls link.teardown()
- Timeout: No traffic for traffic_timeout period
- Stale Timeout: STALE state timeout expires
- Security: Too many decryption failures
- Network: Peer sends LINKCLOSE packet

**Cleanup Actions**:
- All callbacks invoked with error/null
- Resources freed
- Timers cancelled
- State cleared

### 8. Identity Exchange

Links can exchange and validate peer identities during communication.

![Identity Exchange](./Link_Summary/identity_exchange.png)

**Use Cases**:
- Late identity binding (anonymous links)
- Identity rotation/update
- Multi-identity scenarios
- Identity verification requirements

### 9. MTU Negotiation

Links automatically discover and negotiate optimal MTU for the path.

![MTU Negotiation](./Link_Summary/mtu_negotiation.png)

**MTU Calculation**:
```
HEADER_MAXSIZE = 146 bytes
  - Link header: link_id (16) + context (4) + overhead
  - Transport header: addresses, hops, etc.
  - Interface overhead: varies by interface type

available_mtu = interface_mtu - HEADER_MAXSIZE
minimum_usable_mtu = 334 bytes
```

**Dynamic Adjustment**:
- Detects fragmentation via packet loss patterns
- Reduces MTU if consistent failures
- Probes for larger MTU periodically
- Balances throughput vs. reliability

### 10. Physical Statistics Tracking

Links track physical layer statistics for monitoring and optimization.

![Physical Stats](./Link_Summary/physical_stats.png)

**Statistics Meaning**:
- **RSSI**: Signal strength in dBm (e.g., -60 dBm = strong, -90 dBm = weak)
- **SNR**: Signal-to-noise ratio in dB (higher is better)
- **Q**: Link quality percentage (0-100, 100 = perfect)

**Use Cases**:
- Interface selection (prefer higher quality links)
- Adaptive rate control
- Network diagnostics
- Coverage analysis

### 11. Traffic Timeout Calculation

Links calculate dynamic timeouts based on RTT and configured factors.

![Traffic Timeout](./Link_Summary/traffic_timeout.png)

**Timeout Hierarchy**:
```
RTT = 100ms (measured)
keepalive_timeout = 100ms × 4 = 400ms
traffic_timeout = 100ms × 6 = 600ms

Timeline:
  0ms: Last inbound packet
  400ms: Send keepalive (no recent traffic)
  600ms: Transition to STALE (no response)
  600ms + stale_grace: Close link
```

**Factors**:
- keepalive_timeout_factor: Default 4, range [1, 10]
- traffic_timeout_factor: Default 6, range [2, 20]
- stale_grace: Default 2 seconds, fixed

### 12. Watchdog Timer

The watchdog timer performs periodic health checks and cleanup.

![Watchdog Timer](./Link_Summary/watchdog_timer.png)

**Watchdog Responsibilities**:
- State transitions (ACTIVE → STALE → CLOSED)
- Request timeout enforcement
- Resource timeout enforcement
- Periodic cleanup of stale data
- Logging and monitoring

**Interval**: 5 seconds (WATCHDOG_INTERVAL constant)

## Error Handling

The Link system implements comprehensive error handling across all phases.

### Error Handling Overview

![Error Handling Overview](./Link_Summary/error_handling_overview.png)

### Category 1: Establishment Errors

![Establishment Errors](./Link_Summary/error_establishment.png)

### Category 2: Cryptographic Errors

![Cryptographic Errors](./Link_Summary/error_cryptographic.png)

### Category 3: Timeout Errors

![Timeout Errors](./Link_Summary/error_timeout.png)

**Timeout Hierarchy**:
```
keepalive_timeout < traffic_timeout < (traffic_timeout + stale_grace)
   360s                600s                    602s
```

**Recovery**:
- Traffic timeout: Enter STALE, attempt recovery
- Keepalive failure: Automatic retry
- Stale timeout: Close link, re-establish if needed
- Request timeout: Application handles null response

### Category 4: Resource Errors

![Resource Errors](./Link_Summary/error_resource.png)

**Recovery**:
- Segment timeout: Retransmit missing segments
- Hash mismatch: Request full retransmission
- Size limit: Application can increase limit or reject
- Invalid segment: Drop and continue

### Error Logging

All errors are logged with context:

```typescript
logger.error("Link error", {
  link_id: link.link_id.toString('hex'),
  status: link.status,
  error_type: "DECRYPTION_FAILURE",
  error_message: "Invalid MAC",
  peer_identity: link.peer_identity?.hash,
  timestamp: Date.now()
});
```

**Log Levels**:
- ERROR: Critical errors requiring attention (security, crashes)
- WARN: Non-critical errors (timeouts, dropped packets)
- INFO: Normal error recovery (retransmissions, stale transitions)
- DEBUG: Detailed error context (for troubleshooting)

### Error Callbacks

Applications can register callbacks for error notifications:

```typescript
link.set_link_closed_callback((link_instance) => {
  console.log("Link closed:", link_instance.link_id);
  // Handle reconnection, cleanup, etc.
});

link.set_packet_callback((message, packet) => {
  // Handle successful packets
}, (error, packet) => {
  // Handle packet errors
  console.error("Packet error:", error);
});
```

## Performance Characteristics

### Throughput

- **Single Packet Throughput**: Depends on MTU and RTT
  - With 1500-byte MTU, ~1450 bytes payload per packet
  - With 100ms RTT, ~14.5 KB/s per request-response round
- **Resource Throughput**: Higher with pipelining
  - Multiple segments in flight concurrently
  - Achieves ~50-80% of interface bandwidth
- **Encryption Overhead**: ~5-10% CPU overhead for Fernet
- **Serialization Overhead**: ~2-5% for MessagePack

### Latency

- **Link Establishment**: 2-3 RTTs
  - RTT 1: LINKIDENTIFY → LINKPROOF
  - RTT 2: LINKRTT → RTT response
  - RTT 3: First data packet
- **Request-Response**: 1 RTT minimum
  - Request sent, response received
  - Plus encryption/decryption overhead (~1-2ms)
- **Keepalive Overhead**: Minimal
  - 1 packet every 6 minutes (default)
  - ~0.3% overhead at 10 KB/s sustained rate

### Memory Usage

- **Per Link**: ~10-50 KB
  - Link state: ~2 KB
  - Encryption keys: ~1 KB
  - Buffers: ~5-10 KB
  - Pending requests: ~100 bytes × count
  - Resources: Variable (depends on transfer size)
- **Scaling**: Can handle 1000s of concurrent links
  - Memory: ~50 MB for 1000 links
  - CPU: ~10-20% for keepalive processing

### Optimization Tips

1. **Increase MTU**: Larger packets = higher throughput
   - Ensure path MTU discovery enabled
   - Use jumbo frames on local networks

2. **Tune Keepalive**: Balance responsiveness vs. overhead
   - Decrease keepalive for faster failure detection
   - Increase keepalive to reduce overhead

3. **Resource Strategy**: Control resource acceptance
   - ACCEPT_NONE: Lowest overhead (no resources)
   - ACCEPT_APP: Medium (only expected resources)
   - ACCEPT_ALL: Highest flexibility, more memory

4. **Request Coalescing**: Batch small requests
   - Combine multiple small requests into one
   - Reduces RTT overhead

5. **Channel Pipelining**: Send multiple messages without waiting
   - Channel supports asynchronous sends
   - Maximizes throughput

## Diagram Reference

### Architecture & State
- **link_architecture**: Component diagram of Link layer integration
- **link_states**: State machine (PENDING → HANDSHAKE → ACTIVE → STALE → CLOSED)

### Link Establishment (5 diagrams)
- **link_establishment_overview**: High-level 12-step overview
- **link_request**: Client-side link request (11 steps)
- **link_proof_validation**: Client-side proof validation
- **server_link_validation**: Server-side request validation
- **server_link_proof**: Server-side proof generation
- **rtt_packet_handling**: RTT measurement and activation

### Cryptography (3 diagrams)
- **encryption_flow**: Link encryption process
- **decryption_flow**: Link decryption with validation
- **signing_verification**: Message signing and verification (2 partitions)

### Monitoring (3 diagrams)
- **keepalive_system**: Keepalive monitoring loop
- **traffic_timeout**: Timeout calculation formulas
- **watchdog_timer**: Watchdog periodic checks

### Request-Response (2 diagrams)
- **request_response_send**: Send request workflow
- **request_response_receive**: Receive and handle request

### Resource Transfer (2 diagrams)
- **resource_transfer_outgoing**: Outgoing resource transfer
- **resource_transfer_incoming**: Incoming resource assembly

### Integration & Lifecycle
- **channel_integration**: Channel/Link interaction
- **link_teardown**: Link teardown process
- **identity_exchange**: Remote identity exchange (2 flows)
- **mtu_negotiation**: MTU discovery and negotiation
- **physical_stats**: Physical layer statistics tracking

### Error Handling (5 diagrams)
- **error_handling_overview**: High-level error handling flow
- **error_establishment**: Establishment errors (4 checks)
- **error_cryptographic**: Cryptographic errors (3 types)
- **error_timeout**: Timeout errors (4 scenarios)
- **error_resource**: Resource transfer errors (4 types)

---

## Summary

The Link system provides the foundation for secure, reliable communication in Reticulum. Key capabilities:

- **Encrypted Bidirectional Communication**: All traffic encrypted with derived keys
- **State Management**: Well-defined lifecycle (PENDING → HANDSHAKE → ACTIVE → STALE → CLOSED)
- **Automatic Keepalive**: Maintains link health without application involvement
- **Request-Response**: Built-in pattern for application-level communication
- **Resource Transfer**: Automatic segmentation and reassembly of large data
- **Channel Integration**: Seamless typed messaging abstraction
- **Comprehensive Error Handling**: Robust recovery from establishment, cryptographic, timeout, and resource errors
- **Performance Monitoring**: RTT, RSSI, SNR, MTU tracking and optimization

Links form the session layer of Reticulum, abstracting away the complexities of encryption, state management, and reliable delivery, while providing applications with a simple, powerful API for secure communication.
