# Packet System Summary

## Overview

The Packet system is the fundamental unit of data transmission in Reticulum. Packets encapsulate data, handle encryption, manage addressing, and provide delivery confirmation through a proof system. Every piece of information transmitted over a Reticulum network is wrapped in a Packet instance.

### Key Features

- **Automatic Encryption**: Packets are automatically encrypted based on destination type
- **Flexible Addressing**: Support for single, group, and link destinations
- **Delivery Confirmation**: Optional proof system with explicit/implicit proofs
- **Header Formats**: Two header types for different routing scenarios
- **Context Types**: Rich context system for packet classification
- **Physical Statistics**: RSSI, SNR, and link quality tracking
- **MTU Awareness**: Automatic size checking against interface constraints
- **Receipt System**: Comprehensive delivery tracking with callbacks

### Architecture Context

Packets are the core transport primitive, interfacing with:

- **Destinations**: Addressing and identity-based encryption
- **Links**: Encrypted channels with derived keys
- **Transport**: Network routing and interface management
- **Identity**: Cryptographic operations (sign, verify, encrypt)
- **Interfaces**: Physical transmission and reception
- **Resources**: Large data transfers segmented into packets

![Packet Architecture](./Packet_Summary/architecture.png)

## Main Components

### Packet Class

The core class representing a network packet.

**Key Properties**:
- `raw`: Complete packet buffer (header + data)
- `header`: Packet header bytes
- `data`: Packet payload (plaintext or ciphertext)
- `packetType`: DATA, ANNOUNCE, LINKREQUEST, or PROOF
- `context`: Packet context (NONE, RESOURCE, REQUEST, etc.)
- `destination`: Target destination
- `hops`: Number of hops traversed
- `packed`: Whether packet has been assembled
- `sent`: Whether packet has been transmitted
- `receipt`: PacketReceipt for delivery tracking

### PacketReceipt Class

Tracks packet delivery and proof validation.

**Key Properties**:
- `status`: SENT, DELIVERED, FAILED, or CULLED
- `proved`: Whether proof has been validated
- `sentAt`: Timestamp when packet was sent
- `concludedAt`: Timestamp when delivery confirmed or timed out
- `timeout`: Delivery timeout in seconds
- `callbacks`: Delivery and timeout callback functions

### ProofDestination Class

Special destination type for routing proof packets back to sender.

**Key Properties**:
- `hash`: Derived from original packet hash
- `type`: Always SINGLE destination type

### Packet Lifecycle

Packets progress through well-defined states:

![Packet Lifecycle](./Packet_Summary/packet_lifecycle.png)

| State | Description | Transitions |
|-------|-------------|-------------|
| **CREATED** | Initial state after construction | → PACKED (pack()) or → UNPACKED (from raw) |
| **PACKED** | Header assembled, data encrypted | → SENT (send()) |
| **SENT** | Transmitted to network | → DELIVERED (proof) or → FAILED (timeout) |
| **DELIVERED** | Proof validated, receipt concluded | Terminal state |
| **FAILED** | Timeout expired, no proof received | Terminal state |
| **UNPACKED** | Received packet, header parsed | Terminal state (receiver side) |

## Packet Types and Contexts

### Packet Types

![Packet Types](./Packet_Summary/packet_types.png)

**PacketType Enumeration**:

| Type | Value | Description | Encryption |
|------|-------|-------------|------------|
| **DATA** | 0x00 | Generic data packets | Yes (based on destination) |
| **ANNOUNCE** | 0x01 | Destination announcements | No (plaintext) |
| **LINKREQUEST** | 0x02 | Link establishment requests | No (plaintext) |
| **PROOF** | 0x03 | Delivery confirmations | No (plaintext) |

**DATA Packet Contexts**:
DATA packets can have various contexts depending on their purpose:
- **NONE**: Generic data packet
- **REQUEST**: Request/response pattern
- **CHANNEL**: Typed messages over Link channels
- **RESOURCE**: Part of resource transfer system
- And many others (see PacketContext table below)

**PROOF Packet Types**:
PROOF packets confirm delivery of DATA packets:
- **Explicit**: Contains hash + signature (96 bytes)
- **Implicit**: Contains signature only (64 bytes)

### Packet Contexts

**PacketContext Enumeration**:

| Context | Value | Description |
|---------|-------|-------------|
| **NONE** | 0x00 | Generic data packet |
| **RESOURCE** | 0x01 | Part of resource transfer |
| **RESOURCE_ADV** | 0x02 | Resource advertisement |
| **RESOURCE_REQ** | 0x03 | Resource part request |
| **RESOURCE_HMU** | 0x04 | Resource hashmap update |
| **RESOURCE_PRF** | 0x05 | Resource proof |
| **RESOURCE_ICL** | 0x06 | Resource initiator cancel |
| **RESOURCE_RCL** | 0x07 | Resource receiver cancel |
| **CACHE_REQUEST** | 0x08 | Cache request |
| **REQUEST** | 0x09 | Generic request |
| **RESPONSE** | 0x0A | Response to request |
| **PATH_RESPONSE** | 0x0B | Path request response |
| **COMMAND** | 0x0C | Command packet |
| **COMMAND_STATUS** | 0x0D | Command status |
| **CHANNEL** | 0x0E | Link channel data |
| **KEEPALIVE** | 0xFA | Link keepalive |
| **LINKIDENTIFY** | 0xFB | Link peer identification |
| **LINKCLOSE** | 0xFC | Link close notification |
| **LINKPROOF** | 0xFD | Link packet proof |
| **LRRTT** | 0xFE | Link RTT measurement |
| **LRPROOF** | 0xFF | Link request proof |

## Key Workflows

### 1. Packet Creation

Creating a new packet for transmission.

![Packet Creation](./Packet_Summary/packet_creation.png)

**Workflow**:

1. Application creates Packet instance
2. Specify destination (Destination, Link, or ProofDestination)
3. Provide data payload (plaintext bytes)
4. Set packet type (DATA, ANNOUNCE, LINKREQUEST, PROOF)
5. Set context (NONE, REQUEST, RESOURCE, etc.)
6. Configure transport type (BROADCAST, etc.)
7. Specify header type (HEADER_1 or HEADER_2)
8. Enable/disable receipt creation
9. Initialize packet state (hops=0, packed=false, sent=false)
10. Packet ready for packing and sending

**Example**:
```typescript
const packet = new Packet(
  destination,           // Target destination
  data,                  // Payload bytes
  PacketType.DATA,       // Packet type
  PacketContext.NONE,    // Context
  TransportType.DIRECT,  // Transport type
  PacketHeader.HEADER_1, // Header format
  undefined,             // Transport ID (optional)
  interface,             // Attached interface (optional)
  true                   // Create receipt
);
```

### 2. Packet Packing

Assembling packet header and encrypting data for transmission.

**High-Level Overview**:

![Packet Packing Overview](./Packet_Summary/packet_packing_overview.png)

**Workflow**:

1. pack() called
2. Get destination hash (10 bytes)
3. Create header buffer
4. Add flags byte (header type, context flag, transport type, destination type, packet type)
5. Add hops byte (initially 0)
6. Add destination/transport hash
7. Add context byte
8. Determine if encryption needed
9. If yes: Encrypt data with appropriate method
10. If no: Use plaintext (ANNOUNCE, LINKREQUEST, certain PROOF types)
11. Concatenate header + ciphertext → raw
12. Check size against MTU
13. If size > MTU: Throw error
14. Set packed = true
15. Update packet hash

**Detailed Packing Process**:

![Packet Packing Details](./Packet_Summary/packet_packing_details.png)

**Flags Byte Encoding**:
```
Bit 7-6: Header Type (00 = HEADER_1, 01 = HEADER_2)
Bit 5:   Context Flag (0 = UNSET, 1 = SET)
Bit 4:   Transport Type (0 = BROADCAST, 1 = DIRECT, etc.)
Bit 3-2: Destination Type (00 = SINGLE, 01 = GROUP, 10 = PLAIN, 11 = LINK)
Bit 1-0: Packet Type (00 = DATA, 01 = ANNOUNCE, 10 = LINKREQUEST, 11 = PROOF)
```

**Header Structures**:

**HEADER_1** (standard):
```
[flags: 1 byte]
[hops: 1 byte]
[destination_hash: 10 bytes]
[context: 1 byte]
[data: variable]
```

**HEADER_2** (transport):
```
[flags: 1 byte]
[hops: 1 byte]
[transport_id: 10 bytes]
[destination_hash: 10 bytes]
[context: 1 byte]
[data: variable]
```

**Encryption Decision Tree**:

| Packet Type | Context | Encryption |
|-------------|---------|------------|
| ANNOUNCE | Any | No (plaintext) |
| LINKREQUEST | Any | No (plaintext) |
| PROOF | RESOURCE_PRF | No (plaintext) |
| PROOF | Link destination | No (plaintext) |
| DATA | RESOURCE | No (Resource handles it) |
| DATA | KEEPALIVE | No (no data) |
| DATA | CACHE_REQUEST | No (plaintext) |
| DATA | Other | Yes (destination/link) |

### 3. Packet Encryption

Encrypting packet data based on destination type.

![Packet Encryption](./Packet_Summary/packet_encryption.png)

**Encryption Methods**:

#### SINGLE Destination
- **Method**: Ephemeral ECDH + Fernet
- **Process**:
  1. Generate ephemeral X25519 key pair
  2. Perform ECDH with recipient's public key
  3. Derive shared secret
  4. Derive encryption key via HKDF-SHA256
  5. Encrypt with Fernet (AES-128-CBC + HMAC-SHA256)
  6. Prepend ephemeral public key (32 bytes)
- **Properties**:
  - Perfect forward secrecy
  - Unique key per packet
  - Larger ciphertext (+32 bytes overhead)

#### GROUP Destination
- **Method**: Pre-shared key + Fernet
- **Process**:
  1. Use group's pre-configured key
  2. Encrypt with Fernet
- **Properties**:
  - Shared key for all group members
  - Efficient for multicast
  - No forward secrecy

#### LINK Destination
- **Method**: Link-derived key + Fernet
- **Process**:
  1. Use link's derived symmetric key
  2. Encrypt with Link.encrypt()
  3. Store ratchet ID if ratcheting enabled
- **Properties**:
  - Keys derived during link establishment
  - Forward secrecy via ratchet system
  - Most efficient encryption

**Fernet Encryption Structure**:
```
[version: 1 byte]      # 0x80
[timestamp: 8 bytes]    # Unix timestamp
[IV: 16 bytes]          # AES initialization vector
[ciphertext: variable]  # AES-128-CBC encrypted data
[HMAC: 32 bytes]        # SHA-256 HMAC
```

### 4. Packet Unpacking

Parsing received raw packet buffer.

![Packet Unpacking](./Packet_Summary/packet_unpacking.png)

**Workflow**:

1. Receive raw packet buffer from interface
2. Validate minimum length (>= 2 bytes)
3. Extract flags byte (raw[0])
4. Extract hops byte (raw[1])
5. Parse flags byte into components:
   - headerType = (flags & 0b01000000) >> 6
   - contextFlag = (flags & 0b00100000) >> 5
   - transportType = (flags & 0b00010000) >> 4
   - destinationType = (flags & 0b00001100) >> 2
   - packetType = flags & 0b00000011
6. Based on headerType:
   - **HEADER_2**: Extract transportId (10 bytes), destinationHash (10 bytes), context (1 byte), data (remainder)
   - **HEADER_1**: Extract destinationHash (10 bytes), context (1 byte), data (remainder)
7. Validate packet length for header type
8. Set packed = false
9. Update packet hash
10. Return true (success) or false (malformed)

**Error Handling**:
- Packet too short: Return false, log error
- Invalid header structure: Return false, log error
- Malformed data: Catch exception, return false

### 5. Packet Sending

Transmitting packet over the network.

![Packet Sending](./Packet_Summary/packet_sending.png)

**Workflow**:

1. send() called
2. Check if already sent → Throw error
3. If destination is Link:
   - Check link status
   - If CLOSED → Log error, return false
   - Update link statistics (last_outbound, tx, txbytes)
4. If not packed → Call pack()
5. Call Transport.outbound(packet)
6. Transport selects interface and transmits
7. If successful:
   - Set sent = true
   - Set sent_at timestamp
   - Return PacketReceipt
8. If failed:
   - Log "No interfaces could process packet"
   - Set sent = false
   - Clear receipt
   - Return false

**Transport Layer Responsibilities**:
- Interface selection based on destination
- Packet routing (local, broadcast, or relay)
- Queue management
- Retransmission if configured

### 6. Packet Resending

Re-transmitting a packet (generates new ciphertext).

![Packet Resending](./Packet_Summary/packet_resending.png)

**Workflow**:

1. resend() called
2. Check if packet was sent → Throw error if not
3. Call pack() again
   - Generates NEW ciphertext (important for ephemeral encryption)
   - Prevents replay detection
   - Creates fresh timestamp in Fernet token
4. Call Transport.outbound(packet)
5. If successful → Return receipt
6. If failed → Log error, return false

**Why Re-pack?**:
- SINGLE destinations use ephemeral keys → New key per send
- Fernet includes timestamp → Prevents replay attacks
- Link ratchets may advance → New encryption state

### 7. Proof Generation

Generating delivery confirmation proof.

**High-Level Overview**:

![Proof Generation Overview](./Packet_Summary/proof_generation_overview.png)

**Proof Types**:

**Explicit Proof** (96 bytes):
- Structure: `[packet_hash: 32 bytes][signature: 64 bytes]`
- Contains full packet hash + Ed25519 signature
- Default mode
- Larger but self-contained

**Implicit Proof** (64 bytes):
- Structure: `[signature: 64 bytes]`
- Contains only Ed25519 signature
- Receiver must know packet hash
- Smaller, more efficient
- Currently disabled in implementation

**Detailed Proof Generation**:

![Proof Generation Details](./Packet_Summary/proof_generation_details.png)

**Workflow**:

1. Packet delivered to destination
2. Application or destination calls prove()
3. Check packet is from unpacking (received packet)
4. Determine proof method:
   - **Has destination with identity**: Destination proof
   - **Has link**: Link proof
5. Generate ProofDestination (uses packet hash as address)
6. Create proof data:
   - **Explicit**: proof = packet_hash + signature
   - **Implicit**: proof = signature
7. Sign packet hash with identity/link signing key
8. Create PROOF packet:
   - packetType = PROOF
   - context = LRPROOF
   - destination = ProofDestination
   - data = proof
9. Send proof packet back to sender

**Proof Routing**:
- ProofDestination hash = truncated(packet_hash)
- Transport routes proof to original sender
- Proof travels reverse path through network

### 8. Proof Validation

Validating delivery proof at sender.

**High-Level Overview**:

![Proof Validation Overview](./Packet_Summary/proof_validation_overview.png)

**Workflow**:

1. Receive PROOF packet
2. Extract proof data from packet
3. Determine proof type by length:
   - 96 bytes → Explicit proof
   - 64 bytes → Implicit proof
4. For Explicit:
   - Extract packet_hash (32 bytes)
   - Extract signature (64 bytes)
   - Verify hash matches original packet
   - Validate signature with peer's public key
5. For Implicit:
   - Extract signature (64 bytes)
   - Validate signature against original packet hash
6. If valid:
   - Mark receipt as DELIVERED
   - Set proved = true
   - Set concludedAt timestamp
   - Store proofPacket
   - Call delivery callback
7. If invalid → Return false

**Detailed Validation Process**:

![Proof Validation Details](./Packet_Summary/proof_validation_details.png)

**Validation Steps**:

**Explicit Proof**:
1. proof_hash = proof[0:32]
2. signature = proof[32:96]
3. Verify proof_hash == receipt.hash
4. If has link → link.validate(signature, hash)
5. If has destination → identity.validate(signature, hash)
6. If valid → Update receipt status, invoke callbacks

**Implicit Proof**:
1. signature = proof[0:64]
2. Verify destination has identity
3. identity.validate(signature, hash)
4. If valid → Update receipt status, invoke callbacks

**Signature Validation**:
- Uses Ed25519 signature verification
- Public key from peer's identity or link
- Hash is SHA-256 of packet hashable part

### 9. Receipt Lifecycle

Tracking packet delivery and timeout.

![Receipt Lifecycle](./Packet_Summary/receipt_lifecycle.png)

**Receipt States**:

| State | Value | Description |
|-------|-------|-------------|
| **SENT** | 0x01 | Packet sent, awaiting proof |
| **DELIVERED** | 0x02 | Proof validated successfully |
| **FAILED** | 0x00 | Timeout expired, no proof |
| **CULLED** | 0xFF | Intentionally culled (special case) |

**State Transitions**:
- **SENT → DELIVERED**: Proof validated
- **SENT → FAILED**: Timeout expired
- **SENT → CULLED**: Timeout = -1 (special handling)

**Receipt Creation**:
```typescript
const receipt = new PacketReceipt(packet);
// Automatically created when packet sent with createReceipt = true
```

**Receipt Properties**:
- `hash`: Full packet hash (32 bytes)
- `truncatedHash`: Truncated hash (10 bytes)
- `sentAt`: Timestamp when sent
- `timeout`: Delivery timeout in seconds
- `status`: Current receipt status
- `proved`: Whether proof received
- `concludedAt`: When delivery confirmed or failed
- `proofPacket`: The proof packet (if received)

### 10. Receipt Timeout Monitoring

Monitoring receipt timeout and handling expiration.

![Receipt Timeout Monitoring](./Packet_Summary/receipt_timeout_monitoring.png)

**Timeout Calculation**:

**For Link Destinations**:
```typescript
timeout = rtt * traffic_timeout_factor;
timeout = Math.max(timeout, 5ms); // Minimum 5ms
```

**For Other Destinations**:
```typescript
timeout = first_hop_timeout + (per_hop_timeout * hops);
// Default per_hop_timeout = 6 seconds
// first_hop_timeout fetched asynchronously
```

**Monitoring Process**:

1. Receipt created with timeout value
2. Transport watchdog calls checkTimeout() periodically
3. If status == SENT:
   - Calculate elapsed = now - sentAt
   - If elapsed > timeout:
     - If timeout == -1 → status = CULLED
     - Else → status = FAILED
     - Set concludedAt = now
     - Invoke timeout callback (if set)
4. Monitoring stops when status != SENT

**Timeout Methods**:
```typescript
receipt.setTimeout(timeout);        // Set custom timeout
receipt.checkTimeout();             // Check if timed out
receipt.isTimedOut();               // Query timeout status
receipt.setTimeoutCallback(callback); // Register callback
```

### 11. Receipt Callbacks

Registering and invoking callbacks for delivery and timeout events.

![Receipt Callbacks](./Packet_Summary/receipt_callbacks.png)

**Callback Types**:

**Delivery Callback**:
- Called when proof validated
- Invoked synchronously during proof validation
- Receives receipt as parameter
- Can access: getRtt(), proofPacket, destination

**Timeout Callback**:
- Called when timeout expires
- Invoked via setImmediate() to avoid blocking
- Receives receipt as parameter
- Application can retry or handle failure

**Registration**:
```typescript
receipt.setDeliveryCallback((receipt) => {
  console.log('Delivered! RTT:', receipt.getRtt());
  console.log('Proof:', receipt.proofPacket);
});

receipt.setTimeoutCallback((receipt) => {
  console.log('Timeout! Packet failed.');
  // Retry logic
});
```

**Execution Flow**:

**Delivery Path**:
1. Proof packet received
2. validateProof() called
3. Signature verified
4. Status = DELIVERED
5. If has delivery callback → Invoke immediately
6. Callback errors caught and logged

**Timeout Path**:
1. checkTimeout() detects timeout
2. Status = FAILED
3. If has timeout callback → Schedule via setImmediate()
4. Callback errors caught and logged

**Error Handling**:
- Callback exceptions don't affect receipt status
- Errors logged with trace information
- Receipt conclusion proceeds regardless

### 12. Packet Hashing

Computing packet hash for identification and proofs.

![Packet Hashing](./Packet_Summary/packet_hashing.png)

**Hash Types**:

**Full Hash** (32 bytes):
- SHA-256 of hashable part
- Used for packet identification
- Used in proof generation
- Used in proof validation

**Truncated Hash** (10 bytes):
- First 10 bytes of full hash
- Used for transport routing
- Used for destination addressing
- Saves bandwidth

**Hashable Part Extraction**:

1. Get first byte with masked flags:
   ```typescript
   first_byte = raw[0] & 0b00001111;
   // Keeps: transport type, dest type, packet type
   // Removes: header type, context flag
   ```

2. Based on header type:
   - **HEADER_2**: hashable = first_byte + raw[12:]
     - Skips transport ID (10 bytes)
   - **HEADER_1**: hashable = first_byte + raw[2:]
     - Skips flags and hops

3. Compute hashes:
   ```typescript
   packetHash = SHA256(hashable);           // 32 bytes
   truncatedHash = packetHash.slice(0, 10); // 10 bytes
   ```

**Why Mask Flags?**:
- Header type and context flag don't affect packet identity
- Allows same packet to be routed differently
- Enables hop count to change without affecting hash

**Update Trigger**:
- Called automatically after pack()
- Called automatically after unpack()
- Can be called manually via updateHash()

### 13. Physical Statistics Tracking

Tracking physical layer metrics (RSSI, SNR, Q).

![Physical Stats Tracking](./Packet_Summary/physical_stats_tracking.png)

**Statistics Types**:

**RSSI** (Received Signal Strength Indicator):
- Unit: dBm (decibel-milliwatts)
- Range: Typically -120 to 0 dBm
- Example: -60 dBm (strong signal), -90 dBm (weak signal)
- Higher (less negative) is better

**SNR** (Signal-to-Noise Ratio):
- Unit: dB (decibels)
- Range: Can be negative (noise > signal) to positive
- Example: 20 dB (good), 5 dB (marginal)
- Higher is better

**Q** (Link Quality):
- Unit: Percentage
- Range: 0-100
- Example: 90 (excellent), 50 (poor)
- Higher is better

**Tracking Process**:

1. Packet received by interface
2. If interface supports physical stats:
   - Extract RSSI from interface
   - Extract SNR from interface
   - Extract Q from interface
3. Store in packet instance:
   ```typescript
   packet.rssi = rssi;
   packet.snr = snr;
   packet.q = q;
   ```
4. Store in Reticulum cache (keyed by packet hash)
5. Application queries stats:
   ```typescript
   const rssi = await packet.getRssi();
   const snr = await packet.getSnr();
   const q = await packet.getQ();
   ```
6. If stats in packet → Return from packet
7. Else → Query Reticulum cache
8. Return value or undefined

**Use Cases**:
- Link quality monitoring
- Interface selection (prefer higher quality)
- Adaptive rate control
- Network diagnostics
- Coverage analysis

### 14. Announce Packet Flow

Handling destination announcement packets.

![Announce Packet Flow](./Packet_Summary/announce_packet_flow.png)

**Announce Packet Properties**:
- **packetType**: ANNOUNCE (0x01)
- **context**: NONE or RESPONSE
- **transportType**: BROADCAST
- **headerType**: HEADER_1
- **Encryption**: None (plaintext)

**Creation**:
```typescript
const announcePacket = Packet.createAnnouncePacket(
  destination,
  announceData,
  isResponse,
  attachedInterface,
  contextFlag
);
```

**Announce Data Structure**:
- Identity public keys (64 bytes)
- Name hash (10 bytes)
- Random hash (10 bytes)
- App data (variable)
- Signature (64 bytes)

**Workflow**:

1. Create announce packet via Packet.createAnnouncePacket()
2. Pack packet (no encryption)
3. Send via Transport.outbound()
4. Interface broadcasts packet
5. Packet propagates through network
6. Peers receive announce
7. Validate announce:
   - Check signature
   - Verify destination hash
   - Validate identity
8. If valid:
   - Store in path table
   - Update destination knowledge
   - Register route to announcer
9. If should rebroadcast:
   - Increment hops
   - Rebroadcast packet
   - Continue propagation

**Announce Validation**:
- Signature verified with included public key
- Destination hash matches identity hash
- Name hash matches destination name
- Prevents announce spoofing

## Error Handling

Comprehensive error handling across all packet operations.

### Error Handling Overview

![Error Handling Overview](./Packet_Summary/error_handling_overview.png)

**Error Categories**:

1. **Packing Errors**: Header assembly, encryption failures, MTU violations
2. **Encryption Errors**: Missing encryptor, encryption failure
3. **Sending Errors**: Already sent, closed link, no interfaces
4. **Unpacking Errors**: Malformed packet, invalid length, parsing errors
5. **Proof Validation Errors**: Invalid proof, signature failure, hash mismatch
6. **Timeout Errors**: Receipt timeout, delivery failure

### Category 1: Packing Errors

![Packing Errors](./Packet_Summary/error_packing.png)

**Error Conditions**:

1. **No destination hash**:
   - Cause: Cannot determine destination
   - Action: Throw "Cannot determine destination"

2. **LRPROOF without linkId/proofDest**:
   - Cause: LRPROOF context requires link ID or proof destination
   - Action: Throw "LRPROOF requires linkId or proofDestination"

3. **HEADER_2 without transportId**:
   - Cause: Header type 2 must have transport ID
   - Action: Throw "Header type 2 must have transport ID"

4. **No valid encryptor**:
   - Cause: No destination, link, or proof destination for encryption
   - Action: Throw "No valid encryptor found"

5. **Encryption failure**:
   - Cause: Encryption operation failed
   - Action: Throw encryption error with details

6. **Size exceeds MTU**:
   - Cause: Assembled packet larger than interface MTU
   - Action: Throw "Packet size exceeds MTU"
   - Details: Includes packet size and MTU value

**Prevention**:
- Validate destination before packing
- Check MTU before creating large payloads
- Use appropriate header type for routing scenario

### Category 2: Unpacking Errors

![Unpacking Errors](./Packet_Summary/error_unpacking.png)

**Error Conditions**:

1. **Packet too short**:
   - Cause: raw.length < 2 (minimum for flags + hops)
   - Action: Log error, return false

2. **HEADER_2 packet too short**:
   - Cause: length < 2 + 10 + 10 + 1 (flags + hops + transportId + destHash + context)
   - Action: Log error, return false

3. **HEADER_1 packet too short**:
   - Cause: length < 2 + 10 + 1 (flags + hops + destHash + context)
   - Action: Log error, return false

4. **Parsing error**:
   - Cause: Exception during field extraction
   - Action: Log "Malformed packet", return false

**Handling**:
- Unpacking returns boolean (success/failure)
- Errors logged at EXTREME level
- Malformed packets dropped silently
- No exceptions thrown (safe to call on untrusted data)

### Category 3: Sending Errors

![Sending Errors](./Packet_Summary/error_sending.png)

**Error Conditions**:

1. **Already sent**:
   - Cause: send() called on already-sent packet
   - Action: Throw "Packet was already sent"
   - Prevention: Use resend() for retransmission

2. **Closed link**:
   - Cause: Destination is Link with status CLOSED
   - Action: Log warning, return false
   - Result: Receipt undefined

3. **Pack failure**:
   - Cause: pack() throws exception
   - Action: Return false
   - Result: Packet not transmitted

4. **No interfaces available**:
   - Cause: Transport has no suitable interface
   - Action: Log "No interfaces could process packet", return false
   - Result: sent = false, receipt = undefined

**Recovery**:
- Check link status before sending
- Catch send() return value (false = failed)
- Use receipt callbacks for delivery confirmation

### Category 4: Proof Validation Errors

![Proof Validation Errors](./Packet_Summary/error_proof_validation.png)

**Error Conditions**:

1. **Invalid proof length**:
   - Cause: Proof neither 96 bytes (explicit) nor 64 bytes (implicit)
   - Action: Log error, return false

2. **Proof hash mismatch**:
   - Cause: proof_hash != receipt.hash (explicit proof)
   - Action: Log error, return false

3. **No identity for validation**:
   - Cause: No destination/link identity available
   - Action: Log error, return false

4. **Signature validation failed**:
   - Cause: identity.validate() returns false
   - Action: Log error, return false

5. **Callback execution error**:
   - Cause: Exception in delivery callback
   - Action: Log error with trace, continue
   - Result: Proof validation still succeeds

**Validation Guarantees**:
- Proof must be exact length (96 or 64 bytes)
- Hash must match original packet (explicit)
- Signature must be cryptographically valid
- Callback errors don't affect validation result

### Category 5: Timeout Handling

![Timeout Handling](./Packet_Summary/error_timeout_handling.png)

**Timeout Logic**:

1. Receipt monitoring loop
2. checkTimeout() called periodically (by Transport watchdog)
3. If status == SENT:
   - Calculate elapsed = now - sentAt
   - If elapsed > timeout:
     - **timeout == -1**: status = CULLED (special case)
     - **normal timeout**: status = FAILED
     - Set concludedAt = now
     - If has timeout callback:
       - Schedule via setImmediate() (non-blocking)
       - Execute callback
       - Catch and log callback errors

**Timeout Values**:

**Link Destination**:
```typescript
timeout = rtt * traffic_timeout_factor;
timeout = Math.max(timeout, 0.005); // 5ms minimum
```

**Other Destination**:
```typescript
timeout = first_hop_timeout + (per_hop_timeout * hops);
// Default per_hop = 6 seconds
```

**Special Cases**:
- `timeout = -1`: Marks receipt as CULLED (not FAILED)
- `timeout = 0`: Immediate timeout
- Custom timeout via `receipt.setTimeout()`

**Callback Error Handling**:
- Exceptions in timeout callback caught
- Errors logged with stack trace
- Receipt status unchanged by callback errors
- Monitoring continues for other receipts

## Data Structures

### Packet Structure

```typescript
class Packet {
  // Identification
  packetHash?: Buffer;           // SHA-256 hash (32 bytes)
  destinationHash: Buffer;       // Destination hash (10 bytes)
  
  // Header
  header: Buffer;                // Complete header
  headerType: PacketHeader;      // HEADER_1 or HEADER_2
  flags: number;                 // Packed flags byte
  hops: number;                  // Hop count
  
  // Addressing
  destination?: Destination;     // Target destination
  proofDestination?: ProofDestination; // Proof routing
  transportId?: Buffer;          // Transport ID (HEADER_2)
  link?: Link;                   // Link destination
  
  // Type and Context
  packetType: PacketType;        // DATA, ANNOUNCE, LINKREQUEST, PROOF
  context: number;               // PacketContext value
  contextFlag: ContextFlag;      // UNSET or SET
  transportType: number;         // BROADCAST, DIRECT, etc.
  destinationType: number;       // SINGLE, GROUP, PLAIN, LINK
  
  // Data
  data: Buffer;                  // Payload (plaintext or ciphertext)
  plaintext: Buffer;             // Decrypted data
  ciphertext: Buffer;            // Encrypted data
  raw?: Buffer;                  // Complete packet buffer
  
  // State
  packed: boolean;               // Whether packed for transmission
  sent: boolean;                 // Whether transmitted
  fromPacked: boolean;           // Whether unpacked from raw
  sent_at?: number;              // Timestamp when sent
  
  // Receipt
  createReceipt: boolean;        // Whether to create receipt
  receipt?: PacketReceipt;       // Delivery tracking
  
  // Physical Layer
  rssi?: number;                 // Signal strength (dBm)
  snr?: number;                  // Signal-to-noise ratio (dB)
  q?: number;                    // Link quality (0-100)
  attachedInterface?: Interface; // Attached interface
  receivingInterface?: Interface; // Receiving interface
  
  // Encryption
  ratchetId?: Buffer;            // Ratchet ID if ratcheting
  
  // Other
  MTU: number;                   // Maximum transmission unit
  mapHash?: Buffer;              // Map hash
}
```

### PacketReceipt Structure

```typescript
class PacketReceipt {
  // Identification
  hash: Buffer;                  // Full packet hash (32 bytes)
  truncatedHash: Buffer;         // Truncated hash (10 bytes)
  
  // Status
  sent: boolean;                 // Whether packet was sent
  proved: boolean;               // Whether proof received
  status: PacketReceiptStatus;   // SENT, DELIVERED, FAILED, CULLED
  
  // Timing
  sentAt: number;                // Timestamp when sent (seconds)
  concludedAt?: number;          // Timestamp when concluded (seconds)
  timeout: number;               // Delivery timeout (seconds)
  
  // Destination
  destination: Destination;      // Target destination
  
  // Proof
  proofPacket?: Packet;          // The proof packet (if received)
  
  // Callbacks
  callbacks: PacketReceiptCallbacks; // Delivery and timeout callbacks
}
```

### Constants

```typescript
// Packet Type Values
PacketType.DATA = 0x00;
PacketType.ANNOUNCE = 0x01;
PacketType.LINKREQUEST = 0x02;
PacketType.PROOF = 0x03;

// Header Type Values
PacketHeader.HEADER_1 = 0x00;
PacketHeader.HEADER_2 = 0x01;

// Context Flag Values
ContextFlag.UNSET = 0x00;
ContextFlag.SET = 0x01;

// Receipt Status Values
PacketReceiptStatus.FAILED = 0x00;
PacketReceiptStatus.SENT = 0x01;
PacketReceiptStatus.DELIVERED = 0x02;
PacketReceiptStatus.CULLED = 0xFF;

// Size Constants
HEADER_MAXSIZE = 146;          // Maximum header size (bytes)
MDU = 500;                     // Maximum data unit (bytes)
ENCRYPTED_MDU = 464;           // Maximum encrypted payload (bytes)
PLAIN_MDU = 500;               // Maximum plaintext payload (bytes)
TRUNCATED_HASH_BYTES = 10;     // Truncated hash size
HASH_BYTES = 32;               // Full hash size
SIG_BYTES = 64;                // Signature size
KEYSIZE = 32;                  // Encryption key size
TOKEN_OVERHEAD = 58;           // Fernet token overhead
AES128_BLOCKSIZE = 16;         // AES block size

// Timeout Constants
TIMEOUT_PER_HOP = 6;           // Default per-hop timeout (seconds)
TRAFFIC_TIMEOUT_MIN_MS = 5;    // Minimum traffic timeout (ms)

// Proof Lengths
PacketReceipt.EXPL_LENGTH = 96;  // Explicit proof (hash + sig)
PacketReceipt.IMPL_LENGTH = 64;  // Implicit proof (sig only)
```

## Performance Characteristics

### Packet Sizes

**Header Sizes**:
- HEADER_1: 13 bytes (flags + hops + dest_hash + context)
- HEADER_2: 23 bytes (flags + hops + transport_id + dest_hash + context)

**Encryption Overhead**:
- **Fernet**: 58 bytes (version + timestamp + IV + HMAC)
- **SINGLE destination**: +32 bytes (ephemeral public key)
- **GROUP destination**: 58 bytes only
- **LINK destination**: 58 bytes only

**Maximum Payload**:
- **Unencrypted**: 500 bytes (MDU)
- **Encrypted (SINGLE)**: 464 - 32 = 432 bytes
- **Encrypted (GROUP/LINK)**: 464 bytes

**Proof Sizes**:
- **Explicit**: 96 bytes
- **Implicit**: 64 bytes

### Throughput

**Packing Performance**:
- Header assembly: ~0.1ms
- Encryption (SINGLE): ~1-2ms
- Encryption (GROUP/LINK): ~0.5-1ms
- Hash computation: ~0.1ms
- **Total pack time**: ~1-3ms per packet

**Unpacking Performance**:
- Header parsing: ~0.05ms
- Flag extraction: ~0.01ms
- Hash computation: ~0.1ms
- **Total unpack time**: ~0.2ms per packet

**Sending Performance**:
- Transport routing: ~0.5-1ms
- Interface transmission: Hardware-dependent
- Receipt creation: ~0.1ms
- **Total send time**: ~1-2ms + transmission time

### Latency

**Proof Round-Trip**:
- Packet send: 1-3ms
- Network transit: Variable (depends on hops and interfaces)
- Proof generation: 1-2ms
- Proof send: 1-3ms
- Proof validation: 1-2ms
- **Total**: ~10ms + (2 × network_transit_time)

**Receipt Timeout**:
- Link destination: RTT × 6 (default)
- Other destination: 6 seconds per hop + first hop timeout
- Minimum timeout: 5ms

### Memory Usage

**Per Packet**:
- Base instance: ~1 KB
- Header: 13-23 bytes
- Data: Variable (up to MDU)
- Raw buffer: Header + data
- **Total**: ~1-2 KB + data size

**Per Receipt**:
- Base instance: ~500 bytes
- Callbacks: ~200 bytes
- **Total**: ~700 bytes

### Optimization Tips

1. **Reuse Destinations**: Create destination once, send multiple packets
2. **Batch Small Data**: Combine multiple small messages into one packet
3. **Use Appropriate Destination Type**:
   - SINGLE: Secure but higher overhead
   - GROUP: Efficient for multicast
   - LINK: Best for repeated communication
4. **Monitor MTU**: Keep payloads under ENCRYPTED_MDU
5. **Receipt Management**: Only create receipts when delivery confirmation needed
6. **Proof Strategy**: Use implicit proofs when possible (future optimization)

## Diagram Reference

All diagrams are available in [Packet_Summary.plantuml](Packet_Summary.plantuml):

### Architecture & Lifecycle
- **architecture**: Component diagram of Packet system integration
- **packet_lifecycle**: State machine (CREATED → PACKED → SENT → DELIVERED/FAILED)
- **packet_types**: Packet types and contexts enumeration
- **receipt_lifecycle**: Receipt state machine (SENT → DELIVERED/FAILED/CULLED)

### Packet Operations
- **packet_creation**: Creating new packet instance
- **packet_packing_overview**: High-level packing process
- **packet_packing_details**: Detailed packing with encryption decisions
- **packet_unpacking**: Parsing received raw packets
- **packet_encryption**: Encryption methods by destination type
- **packet_sending**: Transmitting packet over network
- **packet_resending**: Re-transmitting packet (new ciphertext)

### Proof System
- **proof_generation_overview**: High-level proof generation flow
- **proof_generation_details**: Detailed proof creation (explicit/implicit)
- **proof_validation_overview**: High-level proof validation flow
- **proof_validation_details**: Detailed validation with signature checks

### Receipt Management
- **receipt_timeout_monitoring**: Timeout calculation and monitoring loop
- **receipt_callbacks**: Delivery and timeout callback handling

### Utilities
- **packet_hashing**: Hash computation (full and truncated)
- **physical_stats_tracking**: RSSI, SNR, Q tracking and queries
- **announce_packet_flow**: Announcement packet creation and propagation

### Error Handling (5 diagrams)
- **error_handling_overview**: High-level error categorization
- **error_packing**: Packing errors (MTU, encryption, validation)
- **error_unpacking**: Unpacking errors (malformed, length, parsing)
- **error_sending**: Sending errors (already sent, closed link, no interfaces)
- **error_proof_validation**: Proof validation errors (length, hash, signature)
- **error_timeout_handling**: Timeout monitoring and callback errors

---

## Summary

The Packet system provides the fundamental data transmission mechanism in Reticulum. Key capabilities:

- **Flexible Addressing**: Support for SINGLE, GROUP, PLAIN, and LINK destinations
- **Automatic Encryption**: Transparent encryption based on destination type
- **Delivery Confirmation**: Comprehensive proof system with explicit/implicit proofs
- **Receipt Tracking**: Full delivery lifecycle with callbacks and timeout handling
- **Context System**: Rich packet classification for different use cases
- **Physical Statistics**: RSSI, SNR, and link quality tracking
- **Error Handling**: Robust error handling across all operations
- **MTU Awareness**: Automatic size checking and validation

Packets form the foundation of Reticulum's communication layer, providing applications with a simple yet powerful API for reliable, encrypted data transmission with delivery confirmation.
