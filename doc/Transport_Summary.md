# Transport System Summary

## Overview

**Transport** is the core routing and forwarding layer of the Reticulum Network Stack. It operates as a singleton service that manages packet routing, path discovery, link establishment, and network topology maintenance across heterogeneous network interfaces.

## Main Purpose

Transport serves as the intelligent routing fabric that:
- Routes packets between nodes using discovered paths
- Maintains network topology through announce propagation
- Establishes and manages multi-hop links
- Handles packet forwarding and transport through intermediate nodes
- Manages delivery receipts and proof-of-delivery mechanisms

## Architecture

![Transport Architecture](Transport_Summary/architecture.png)

## Main Integrations

### 1. **Interfaces**
Physical and logical network connections that Transport routes packets through:
- **RNodeInterface** - Serial LoRa modems
- **TCPServerInterface** / **TCPClientInterface** - TCP/IP networking
- **I2PInterface** - I2P anonymous routing
- **AutoInterface** - Automatic local network discovery
- **LocalInterface** - Inter-process communication

### 2. **Identity**
Cryptographic identity system providing:
- Transport instance identification
- Announce signature validation
- Destination authentication

### 3. **Destinations**
Network endpoints (local and remote):
- Registration of local destinations
- Path discovery for remote destinations
- Proof strategy management

### 4. **Links**
Established encrypted connections:
- Multi-hop link establishment
- Link state tracking (pending → active)
- Link request forwarding
- Proof transport through link chains

### 5. **Packets**
Basic data units with types:
- **ANNOUNCE** - Network topology advertisements
- **DATA** - Application data
- **PROOF** - Delivery confirmations
- **LINKREQUEST** - Link establishment requests

## Main Features

### 1. Packet Routing

Routes packets to destinations using discovered paths:

![Packet Routing Flow](Transport_Summary/packet_routing.png)

**Key Components:**
- **Path Table** - Maps destination hashes to next-hop interfaces
- **Next Hop Selection** - Determines optimal forwarding interface
- **Transport Headers** - Adds routing information for multi-hop paths
- **Interface Selection** - Chooses interfaces based on bitrate priority

### 2. Announce Handling & Path Discovery

Processes network announcements to discover and maintain paths:

![Announce Handling](Transport_Summary/announce_handling.png)

**Features:**
- **Signature Validation** - Ensures announce authenticity
- **Rate Limiting** - Prevents announce flooding
- **Path Quality Assessment** - Prefers shorter, newer paths
- **Timebase Tracking** - Random blob timestamps for freshness
- **Retransmission Queue** - Automatic announce propagation

### 3. Link Transport

Forwards packets through established link chains:

![Link Transport](Transport_Summary/link_transport.png)

**Capabilities:**
- **Multi-hop Forwarding** - Routes packets through link chains
- **Bidirectional Transport** - Handles both directions
- **Hop Count Validation** - Verifies expected hop patterns
- **Proof Timeout Management** - Adapts to interface speed
- **MTU Clamping** - Adjusts MTU for path constraints

### 4. Path & Table Management

Maintains routing state through multiple tables:

| Table | Purpose | Key | Value |
|-------|---------|-----|-------|
| **pathTable** | Known paths to destinations | dest_hash | [timestamp, next_hop, interface, hops, expires, ...] |
| **linkTable** | Active link routing entries | link_id | [timestamp, next_hop_if, rcvd_if, hops, validated, ...] |
| **announceTable** | Pending announce retransmissions | dest_hash | [timestamp, retrans_timeout, retries, packet, ...] |
| **reverseTable** | Return paths for proofs | packet_hash | [timestamp, rcvd_if, outb_if, ...] |
| **tunnels** | Active tunnel connections | tunnel_id | [expires, paths, ...] |

**Maintenance:**
- **Table Culling** - Removes expired entries (every 5s)
- **Path Expiry** - Different lifetimes based on interface mode
  - Access Point: 24 hours
  - Roaming: 6 hours
  - Standard: 7 days
- **Link Timeout** - Removes stale links (Link.STALE_TIME × 1.25)

### 5. Receipt & Proof Management

Tracks packet delivery and generates proofs:

![Receipt and Proof Management](Transport_Summary/receipt_proof.png)

**Features:**
- **Receipt Generation** - Creates receipts for DATA packets
- **Receipt Tracking** - Maintains up to 1024 receipts
- **Proof Validation** - Verifies cryptographic proofs
- **Timeout Management** - Fails receipts after timeout
- **Reverse Path Routing** - Uses reverse table for proof delivery

### 6. Background Services

Self-scheduling maintenance tasks:

#### **jobs() - Main Maintenance Loop** (250ms interval)
- Link status checking (closed link cleanup)
- Receipt timeout processing
- Announce retransmission scheduling
- Packet hashlist culling (duplicate detection)
- Path request tag management
- Table expiry and cleanup
- Cache cleaning

#### **countTraffic() - Traffic Statistics** (1s interval)
- Interface traffic aggregation
- RX/TX byte counting
- Speed calculation

**Implementation:**
- **Self-Scheduling Pattern** - Each loop schedules itself after completion
- **Exception Safety** - Errors logged but don't stop loops
- **Graceful Shutdown** - Stops when `loopsShouldStop = true`

### 7. Interface Speed Adaptation

Adjusts timeouts based on interface characteristics:

```typescript
// Slow interface detection (< 10 kbps, e.g., LoRa)
const slowInterfaceMargin = (bitrate < 10000) 
  ? remainingHops * 5  // Add 5s per hop
  : 0;

// Extra transmission time based on bitrate
extraLinkProofTimeout = (1 / bitrate) * 8 * MTU;

// Total timeout
proofTimeout = baseTimeout + slowInterfaceMargin + extraTime;
```

**Benefits:**
- LoRa links get extended timeouts (11+ seconds/hop)
- Fast links use standard timeout (6 seconds/hop)
- Accounts for duty cycle restrictions
- Handles physical layer retries

## Packet Flow Examples

### Example 1: Direct Path Transmission

```
[Sender] → [Transport] → [Interface] → [Destination]
         └─ Path exists in pathTable
         └─ Direct transmission (0-1 hops)
```

### Example 2: Multi-hop Transport

```
[Sender] → [Transport A] → [Interface] → [Transport B] → [Interface] → [Destination]
         └─ Add transport header with next_hop
         └─ Increment hop count
                        └─ Strip transport header
                        └─ Forward to destination
```

### Example 3: Link Establishment

```
[Initiator] → [Transport A] → [Transport B] → [Responder]
            └─ Create link table entry
            └─ Forward LINKREQUEST
                          └─ Process request
                          └─ Generate PROOF
                          └─ Return via link table
```

## Performance Characteristics

- **Job Interval**: 250ms (4 Hz maintenance)
- **Traffic Counter**: 1s (1 Hz statistics)
- **Max Receipts**: 1024 concurrent
- **Max Path Request Tags**: 32,000
- **Hashlist Size**: 1,000,000 packets (double-buffered)
- **Link Timeout**: ~90 seconds (STALE_TIME × 1.25)
- **Reverse Path Timeout**: 8 minutes

## Singleton Design

Transport uses the singleton pattern to ensure a single routing instance:

```typescript
// Initialization
Transport.start(reticulum);

// Access
const transport = Transport.getInstance();

// Shutdown
Transport.stop();
```

**Benefits:**
- Single source of truth for routing state
- Prevents duplicate maintenance loops
- Centralized interface management
- Consistent path table across application

## Error Handling

- **Graceful Degradation** - Errors logged but don't crash transport
- **Exception Safety** - Try/catch in background loops
- **Self-Healing** - Table culling removes invalid entries
- **Interface Resilience** - Continues with remaining interfaces if one fails

## Implemented Features (Complete)

- ✅ Full tunnel synthesis with persistence and auto-announce
- ✅ Network probe destination for diagnostics
- ✅ Remote management API with /status and /path handlers
- ✅ Path table persistence (loading/saving)
- ✅ Signal quality caching (RSSI/SNR/Q) for local clients
- ✅ Comprehensive routing table management

## Future Considerations

- Optimize announce propagation algorithms
- Add QoS/priority queuing for packets
- Implement additional diagnostic tools
- Enhanced network analytics and monitoring
