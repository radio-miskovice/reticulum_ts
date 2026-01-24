# UDP Interface - Summary

## Overview

The UDP Interface provides low-latency, connectionless network connectivity for Reticulum over UDP/IP networks. It supports unicast, broadcast, and multicast communication modes, making it ideal for local network discovery, peer-to-peer communication, and scenarios where low latency is more important than guaranteed delivery.

The UDP Interface enables Reticulum networks to operate efficiently within local network segments through broadcast discovery, supports real-time applications where speed is critical, and provides a lightweight alternative to TCP for environments where packet loss is acceptable. Unlike TCP, UDP offers no connection state management, no retransmission, and no ordering guarantees—but compensates with minimal overhead and lower latency.

Key advantages include instant packet transmission without connection handshakes, efficient broadcast and multicast support for network discovery, configurable MTU for optimal packet sizing, and simple stateless operation suitable for embedded devices and resource-constrained environments. The UDP Interface is ideal for LAN-based mesh networks, broadcast-based peer discovery, real-time sensor data, and IoT deployments where low latency matters more than reliability.

## Architecture

![UDP Interface Architecture](Interfaces/udp_architecture.png)

The UDP Interface architecture follows a simple datagram model:

```
                    LAN / Local Network
                           ↕
        ┌──────────────────────────────────────┐
        │        UDP Interface                 │
        │  ┌────────────────────────────────┐  │
        │  │  Socket Configuration          │  │
        │  │  - Bind address/port           │  │
        │  │  - Forward address/port        │  │
        │  │  - Broadcast enable            │  │
        │  └────────────────────────────────┘  │
        │  ┌────────────────────────────────┐  │
        │  │  Transmission Modes            │  │
        │  │  - Unicast (point-to-point)    │  │
        │  │  - Broadcast (subnet-wide)     │  │
        │  │  - Multicast (group)           │  │
        │  └────────────────────────────────┘  │
        │  ┌────────────────────────────────┐  │
        │  │  dgram.Socket (UDP)            │  │
        │  │  - Send datagrams              │  │
        │  │  - Receive datagrams           │  │
        │  │  - No connection state         │  │
        │  └────────────────────────────────┘  │
        └──────────────────────────────────────┘
                           ↕
                  Reticulum Transport
```

### Component Interaction

- **UDPInterface**: Manages UDP socket lifecycle, handles datagram transmission and reception, configures broadcast/multicast modes.
- **Socket Configuration**: Binds to local address/port for receiving datagrams, configures destination address/port for sending datagrams.
- **Transmission Modes**: 
  - **Unicast**: Direct point-to-point communication to specific IP address
  - **Broadcast**: Send to all hosts on subnet (e.g., 255.255.255.255 or subnet broadcast)
  - **Multicast**: Send to specific multicast group address (e.g., 224.0.0.1)
- **Datagram Processing**: Stateless send/receive with no framing overhead, direct buffer transmission without encoding.

## Key Classes

### UDPInterface

**Purpose**: Provides connectionless UDP connectivity with support for unicast, broadcast, and multicast communication.

**Responsibilities**:
- Create and configure UDP socket for datagram transmission
- Bind to local address and port for receiving datagrams
- Enable broadcast mode for subnet-wide discovery
- Forward outgoing packets to configured destination address/port
- Process incoming datagrams and forward to Transport layer
- Handle socket errors and report status changes
- Manage interface lifecycle (initialization, operation, cleanup)

**Key Methods**:
- `constructor(configuration)`: Initialize interface with bind/forward address configuration
- `initialize()`: Perform async initialization and start UDP socket
- `processOutgoing(data)`: Send data as UDP datagram to forward address
- `processIncoming(data)`: Receive datagram and forward to Transport layer
- `detach()`: Close socket and cleanup resources

**Key Properties**:
- `bindAddress`: Local IP address to bind socket to (default: 0.0.0.0)
- `bindPort`: Local UDP port to listen on (default: 4242)
- `forwardAddress`: Destination IP address for outgoing datagrams (broadcast/multicast/unicast)
- `forwardPort`: Destination UDP port for outgoing datagrams
- `socket`: Node.js dgram.Socket instance for UDP I/O
- `online`: Current socket status (boolean)
- `hwMtu`: Hardware MTU (1064 bytes)
- `bitrate`: Estimated bitrate (10 Mbps)

**Lifecycle**: Created → Initializing → Bound → Active → Detached

## Data Flow

### Broadcast Discovery Flow

![UDP Broadcast Flow](Interfaces/udp_broadcast_flow.png)

```
1. Interface Initialization
   Application creates UDPInterface
        ↓
   Constructor stores bind/forward configuration
        ↓
   initialize() creates dgram.Socket('udp4')
        ↓
   socket.bind(bindPort, bindAddress)
        ↓
   socket.setBroadcast(true) enables broadcast
        ↓
   Set online = true

2. Broadcast Announcement
   Transport layer has packet to announce
        ↓
   Selects UDPInterface for broadcast
        ↓
   processOutgoing(data) called
        ↓
   socket.send(data, forwardPort, broadcastAddress)
        ↓
   Datagram sent to all hosts on subnet
        ↓
   Update txb counter

3. Peer Discovery
   Remote peer receives broadcast datagram
        ↓
   socket 'message' event fires
        ↓
   processIncoming(data) called
        ↓
   Update rxb counter
        ↓
   transport.inbound(data, interface)
        ↓
   Transport processes announce packet
        ↓
   Peer discovered and added to routing table

4. Response Communication
   Transport has response packet for discovered peer
        ↓
   May use same UDP interface or switch to direct link
        ↓
   Bidirectional communication established
```

### Data Transmission Flow

![UDP Data Flow](Interfaces/udp_data_flow.png)

```
Outgoing Path:
Transport.outbound(packet, interface)
        ↓
UDPInterface.processOutgoing(data)
        ↓
Check online status and socket exists
        ↓
socket.send(data, forwardPort, forwardAddress, callback)
        ↓
On success: update txb counter
        ↓
On error: log error, set online = false
        ↓
Datagram transmitted to network

Incoming Path:
Socket receives UDP datagram
        ↓
socket emits 'message' event with buffer
        ↓
processIncoming(data) called
        ↓
Update rxb counter
        ↓
transport.inbound(data, interface)
        ↓
Transport layer processes packet
        ↓
Routing decision (local delivery or forward)
```

### Lifecycle Flow

```
1. Creation Phase
   new UDPInterface(config)
        ↓
   Store bindAddress, bindPort from config
        ↓
   Store forwardAddress, forwardPort from config
        ↓
   If no addresses specified, derive from interface name
        ↓
   Set hwMtu = 1064 bytes
        ↓
   Set bitrate = 10 Mbps (estimate)
        ↓
   Set mode = FULL (bidirectional)

2. Initialization Phase
   initialize() called by Reticulum
        ↓
   performInitialization() invokes startSocket()
        ↓
   Create dgram.Socket('udp4')
        ↓
   Register 'error' handler before bind
        ↓
   Register 'message' handler for incoming data
        ↓
   socket.bind(bindPort, bindAddress)
        ↓
   On bind callback: socket.setBroadcast(true)
        ↓
   Set online = true
        ↓
   Log: "UDP interface listening on {address}:{port}"

3. Operation Phase
   Interface ready for send/receive
        ↓
   processOutgoing() sends datagrams
        ↓
   'message' events receive datagrams
        ↓
   Track txb and rxb byte counters
        ↓
   online status reflects socket health

4. Error Handling
   Socket error occurs
        ↓
   'error' event handler fires
        ↓
   Log error message with LogLevel.ERROR
        ↓
   Set online = false
        ↓
   Interface becomes inactive
        ↓
   May require manual restart or detach

5. Cleanup Phase
   detach() called by application
        ↓
   Set online = false
        ↓
   Remove all event listeners
        ↓
   socket.close() with callback
        ↓
   Wait for close completion
        ↓
   Set socket = undefined
        ↓
   Log: "Detaching UDPInterface"
```

## Key Features

### Unicast Communication

**Point-to-Point Datagrams**: UDPInterface supports direct unicast communication by specifying a specific destination IP address in the `forward_ip` configuration. This enables efficient peer-to-peer links between known endpoints without broadcast overhead.

**Characteristics**:
- Lowest network overhead (only intended recipient processes packet)
- Suitable for stable peer relationships
- Requires prior knowledge of peer address
- No multicast/broadcast noise on network

**Configuration Example**:
```typescript
{
    name: "udp_unicast",
    address: "192.168.1.10",    // Local bind address
    port: 4242,                 // Local port
    forward_ip: "192.168.1.20", // Specific peer address
    forward_port: 4242          // Peer port
}
```

### Broadcast Discovery

**Subnet-Wide Announcements**: Broadcasting enables network-wide discovery by sending datagrams to the broadcast address (e.g., 255.255.255.255 or subnet broadcast like 192.168.1.255). All hosts on the subnet receive the packet, enabling automatic peer discovery without configuration.

**Characteristics**:
- Enables zero-configuration peer discovery
- All hosts on subnet receive broadcast packets
- Limited to local subnet (not routed)
- Higher network overhead than unicast

**Use Cases**:
- Initial network discovery
- Announcing services or resources
- Finding peers without prior configuration
- Dynamic mesh network formation

**Configuration Example**:
```typescript
{
    name: "udp_broadcast",
    address: "0.0.0.0",              // Listen on all interfaces
    port: 4242,
    forward_ip: "255.255.255.255",   // Broadcast address
    forward_port: 4242
}
```

### Multicast Support

**Group Communication**: Multicast allows sending to a specific multicast group address (224.0.0.0 to 239.255.255.255). Only hosts that have joined the multicast group receive the packets, providing more efficient group communication than broadcast.

**Characteristics**:
- More efficient than broadcast for group communication
- Requires explicit group membership (join operation)
- Can be routed across networks (with multicast-enabled routers)
- Reduces network load compared to multiple unicast sends

**Use Cases**:
- Group-based services (e.g., all sensors, all gateways)
- Efficient one-to-many communication
- Cross-subnet discovery (with proper network support)

**Configuration Example**:
```typescript
{
    name: "udp_multicast",
    address: "0.0.0.0",
    port: 4242,
    forward_ip: "224.0.0.1",    // Multicast group address
    forward_port: 4242
}
```

**Note**: Full multicast support including `socket.addMembership()` may require additional implementation beyond the current codebase.

### Peer Discovery

**Automatic Network Mapping**: UDP broadcast enables automatic discovery of Reticulum peers on the local network without manual configuration. Nodes announce their presence via broadcast, and other nodes receive and process these announcements.

**Discovery Process**:
1. Node starts with UDP interface in broadcast mode
2. Node periodically broadcasts announce packets
3. Other nodes receive broadcasts and learn about sender
4. Transport layer updates routing table with discovered peers
5. Direct communication can begin immediately

**Benefits**:
- Zero-configuration networking
- Dynamic topology adaptation
- Resilient to node join/leave events
- Rapid network convergence

### Low Latency

**Minimal Overhead**: UDP provides the lowest latency of any Reticulum interface because it eliminates TCP connection establishment, has no retransmission delays, avoids HDLC frame encoding overhead, and uses simple datagram-based transmission.

**Latency Characteristics**:
- No connection handshake (0 RTT startup)
- No acknowledgment delays
- No buffering for stream reassembly
- Direct datagram processing in kernel
- Typical LAN latency: < 1ms

**Tradeoffs**:
- No guaranteed delivery (packets may be lost)
- No ordering guarantees (packets may arrive out of order)
- No congestion control (can saturate network)
- Application must handle retransmission if needed

**Best Use Cases**:
- Real-time sensor data where latest value matters most
- Discovery/announcement traffic (tolerates occasional loss)
- High-frequency updates where some loss is acceptable
- Latency-sensitive control messages

## Performance Characteristics

### Throughput

**Estimated Bitrate**: 10 Mbps (10,000,000 bps) is the configured bitrate estimate for UDP interfaces. Actual throughput depends on network infrastructure, MTU size, and packet size distribution.

**Factors Affecting Throughput**:
- **MTU Size**: Default 1064 bytes limits packet size
- **Network Speed**: Limited by physical layer (100 Mbps Ethernet, 1 Gbps Ethernet, WiFi, etc.)
- **Packet Rate**: UDP overhead is ~28 bytes (20 IP + 8 UDP), so smaller packets have higher overhead percentage
- **Network Congestion**: UDP doesn't back off under congestion, but packets may be dropped by routers
- **CPU Processing**: Fast networks may be limited by packet processing speed

**Optimization Tips**:
- Use largest practical MTU to reduce per-packet overhead
- Batch small messages when possible
- Monitor dropped packet rate and adjust send rate accordingly
- Consider network capacity when configuring multiple interfaces

### Latency

**Low Latency Profile**: UDP typically achieves < 1ms latency on local Ethernet networks, making it the fastest interface option.

**Latency Components**:
- **Transmission Time**: Time to send bits on wire (depends on bitrate and packet size)
- **Propagation Delay**: Signal propagation time (negligible on LAN, ~1ms per 200km)
- **Processing Delay**: OS kernel processing (typically < 100μs)
- **Queueing Delay**: Time waiting in buffers (depends on network load)

**Comparison with TCP**:
- TCP adds 1-3 RTT for connection establishment
- TCP buffering adds variable latency
- UDP is consistently faster by 1-10ms on typical networks

### Reliability

**No Reliability Guarantees**: UDP is inherently unreliable—packets may be lost, duplicated, or reordered. Applications must implement their own reliability mechanisms if needed.

**Packet Loss Scenarios**:
- **Network Congestion**: Routers drop packets when buffers full
- **Wireless Interference**: WiFi packet loss due to signal issues
- **Buffer Overflow**: Receiver drops packets if processing too slow
- **Network Errors**: CRC errors, collisions on shared medium

**Typical Loss Rates**:
- Wired LAN: < 0.1% loss under normal conditions
- WiFi: 1-5% loss typical, higher with interference
- Congested networks: 5-20% loss possible

**Mitigation Strategies**:
- Use UDP for loss-tolerant traffic only
- Implement application-level acknowledgments if needed
- Use redundant transmission for critical messages
- Combine with TCP interfaces for reliable paths

### Resource Usage

**Lightweight Operation**: UDP interface uses minimal system resources compared to TCP.

**Memory Footprint**:
- No per-connection state (stateless protocol)
- Minimal buffering (single datagram receive buffer)
- No frame buffering or reassembly required
- Typical: < 10 KB per interface

**CPU Usage**:
- Minimal processing (no connection management, no retransmission logic)
- Direct datagram forwarding to Transport layer
- No HDLC encoding/decoding overhead
- Suitable for embedded devices and low-power systems

**Network Overhead**:
- 28-byte header per packet (20 IP + 8 UDP)
- No acknowledgment packets
- No keep-alive traffic
- Broadcast mode increases LAN traffic

## Use Cases

### LAN Networks

**Ideal Primary Interface**: UDP interfaces excel on local area networks where low latency and broadcast capability enable efficient mesh networking.

**LAN Advantages**:
- Broadcast reaches all nodes without configuration
- Low latency enables real-time interaction
- High reliability (low packet loss on wired LAN)
- Simple configuration (single broadcast interface reaches all peers)

**Deployment Scenarios**:
- Home automation mesh networks
- Office/campus mesh networks
- Industrial sensor networks
- Emergency communication systems

**Configuration Pattern**:
```typescript
// Single UDP broadcast interface covers entire LAN
const lanInterface = new UDPInterface({
    name: "lan_mesh",
    address: "0.0.0.0",             // Listen on all NICs
    port: 4242,
    forward_ip: "255.255.255.255",  // Broadcast to all
    forward_port: 4242
});
```

### Broadcast Discovery

**Zero-Configuration Peer Finding**: UDP broadcast enables automatic peer discovery without pre-configured peer lists or DNS servers.

**Discovery Workflows**:
1. **Initial Announcement**: New node broadcasts presence on network join
2. **Periodic Beacons**: Nodes periodically reannounce to handle packet loss
3. **Response Handling**: Receiving nodes learn sender identity and add to routing table
4. **Bidirectional Communication**: Direct links established after discovery

**Benefits**:
- No manual configuration required
- Adapts to dynamic topology changes
- Discovers nodes joining at any time
- Works without infrastructure (no DHCP/DNS required)

**Limitations**:
- Limited to single subnet (broadcast not routed)
- Higher network traffic than unicast
- All nodes must be on same Layer 2 network

### Real-Time Applications

**Latency-Sensitive Communication**: UDP's low latency makes it ideal for applications where speed matters more than guaranteed delivery.

**Real-Time Scenarios**:
- **Sensor Data Streaming**: High-frequency sensor readings where latest value is most important
- **Telemetry**: System status updates that are superseded by next update
- **Control Messages**: Time-sensitive commands where retry is handled at application level
- **Voice/Video**: Real-time media where lost packets cause brief glitches but delay is unacceptable

**Implementation Considerations**:
- Accept that some packets will be lost
- Use sequence numbers to detect loss
- Implement timeout-based retransmission if critical
- Prefer fresh data over retransmitting stale data

### IoT Deployments

**Resource-Constrained Devices**: UDP's lightweight operation and stateless design make it suitable for IoT devices with limited memory and processing power.

**IoT Advantages**:
- Minimal memory footprint (no connection state)
- Low CPU usage (simple datagram processing)
- Battery-friendly (no keep-alive traffic)
- Broadcast discovery reduces configuration burden

**IoT Use Cases**:
- Environmental sensors (temperature, humidity, air quality)
- Motion detectors and security sensors
- Smart switches and actuators
- Battery-powered sensor nodes

**Design Pattern**:
```typescript
// Minimalist IoT sensor interface
const sensorInterface = new UDPInterface({
    name: "sensor",
    address: "192.168.1.100",  // Static IP for sensor
    port: 4242,
    forward_ip: "192.168.1.1", // Gateway address
    forward_port: 4242
});

// Sensor sends periodic updates, no acknowledgment required
// Gateway can query sensor via same interface
```

## Best Practices

### Configuration

**Choose Appropriate Addresses**:
- Use `0.0.0.0` as bind address to listen on all network interfaces
- Use subnet broadcast address (e.g., 192.168.1.255) instead of 255.255.255.255 for better targeting
- Specify exact peer address for unicast when peers are known
- Use consistent port numbers across all nodes for easier discovery

**MTU Considerations**:
- Default MTU of 1064 bytes balances packet size and overhead
- Reduce MTU if network has lower limits (e.g., VPN, tunnels)
- Increase MTU on high-performance LAN if supported (jumbo frames)
- Never exceed network MTU to avoid fragmentation

**Port Selection**:
- Use non-privileged ports (> 1024) to avoid requiring root/admin
- Avoid well-known ports (e.g., 53 for DNS, 80 for HTTP)
- Use consistent port across network for broadcast discovery
- Document port usage for firewall configuration

### Network Design

**Broadcast vs. Unicast**:
- Use broadcast for initial discovery and announcements
- Switch to unicast for ongoing peer-to-peer communication
- Limit broadcast frequency to reduce network overhead
- Consider multicast for group-based communication patterns

**Multiple Interfaces**:
- Run separate UDP interfaces on different subnets
- Use unicast interfaces for known stable peers
- Combine UDP (discovery) with TCP (reliable bulk transfer)
- Segregate traffic by function (control vs. data)

**Firewall Configuration**:
- Allow inbound UDP on configured port
- Allow outbound UDP to broadcast/multicast addresses
- Consider rate limiting to prevent abuse
- Document firewall rules for deployment

### Error Handling

**Monitor Online Status**:
- Check `online` property before sending packets
- Handle socket errors gracefully
- Log errors for debugging but don't crash application
- Consider implementing health checks

**Handle Packet Loss**:
- Don't assume all packets arrive
- Implement retries at application level if needed
- Use sequence numbers to detect missing packets
- Design protocols to be loss-tolerant

**Resource Cleanup**:
- Always call `detach()` when shutting down
- Remove event listeners to prevent memory leaks
- Close sockets explicitly rather than relying on garbage collection
- Handle cleanup errors gracefully

### Performance Tuning

**Optimize Packet Size**:
- Use full MTU for bulk transfers
- Batch small messages to reduce per-packet overhead
- Avoid sending many small packets (increases overhead)
- Monitor packet size distribution

**Control Send Rate**:
- Don't saturate network (UDP has no congestion control)
- Implement application-level rate limiting
- Monitor network utilization
- Back off if high loss rate detected

**Reduce Broadcast Traffic**:
- Minimize broadcast frequency
- Use directed communication after discovery
- Cache discovered peers to avoid redundant discovery
- Consider periodic beacon schedule

**Buffer Management**:
- Process incoming packets quickly to avoid buffer overflow
- Monitor receive queue depth
- Increase buffer sizes if needed (OS-level tuning)
- Handle backpressure gracefully

### Security Considerations

**Authentication Required**:
- UDP provides no authentication—any host can send packets
- Implement application-level authentication
- Use Reticulum's identity verification
- Don't trust sender address (can be spoofed)

**Encryption**:
- UDP provides no encryption
- Rely on Reticulum's encryption for data protection
- Broadcast packets are visible to all on subnet
- Secure sensitive data at application layer

**Rate Limiting**:
- Implement receive rate limiting to prevent DoS
- Limit broadcast packet processing
- Consider source address filtering
- Monitor for anomalous traffic patterns

**Network Segmentation**:
- Isolate untrusted networks with separate interfaces
- Use VLANs to segment broadcast domains
- Implement firewall rules between zones
- Consider VPN for Internet-facing UDP interfaces

## Integration with Reticulum

### Interface Registration

UDPInterface follows the standard Reticulum interface lifecycle:

```typescript
import { Reticulum } from './Reticulum';
import { UDPInterface } from './interfaces/UDPInterface';

// Initialize Reticulum
const reticulum = new Reticulum();
await reticulum.initialize();

// Create UDP interface
const udpInterface = new UDPInterface({
    name: "udp_lan",
    address: "0.0.0.0",
    port: 4242,
    forward_ip: "255.255.255.255",
    forward_port: 4242
});

// Register interface (triggers initialization)
reticulum.registerInterface(udpInterface);

// Interface is now active and processing packets
```

### Transport Integration

UDPInterface integrates with the Transport layer for routing and packet processing:

**Outbound Path**:
1. Transport layer decides packet should go via UDP interface
2. Calls `interface.processOutgoing(packet)`
3. UDPInterface sends datagram to forward address
4. Updates transmit byte counter

**Inbound Path**:
1. Socket receives UDP datagram
2. UDPInterface calls `transport.inbound(packet, interface)`
3. Transport processes packet (routing, delivery, etc.)
4. Updates receive byte counter

### Configuration Loading

UDPInterface configuration is loaded from Reticulum config file:

```ini
[[Interface UDP LAN]]
type = UDP
enabled = yes
address = 0.0.0.0
port = 4242
forward_ip = 255.255.255.255
forward_port = 4242
```

Configuration schema validation ensures all required fields are present and valid.

## Troubleshooting

### Interface Not Coming Online

**Symptoms**: Interface shows `online = false` after initialization.

**Possible Causes**:
- Port already in use by another process
- Insufficient permissions to bind to port (ports < 1024 require root/admin)
- Invalid bind address (address not assigned to any local interface)
- Firewall blocking UDP port

**Solutions**:
- Check for port conflicts: `netstat -an | grep :4242` (Linux/Mac) or `netstat -an | findstr :4242` (Windows)
- Use port > 1024 to avoid permission issues
- Verify bind address with `ifconfig` or `ipconfig`
- Check firewall rules and add exception if needed
- Review error logs for specific socket error messages

### Packets Not Being Received

**Symptoms**: No 'message' events fired, rxb counter not increasing.

**Possible Causes**:
- Firewall blocking inbound UDP
- Wrong bind address (not reachable from sender)
- Sender using wrong destination port
- Network routing issues

**Solutions**:
- Test with `netcat`: `nc -u <ip> <port>` or `ncat -u <ip> <port>`
- Verify firewall allows inbound UDP on port
- Use packet capture to verify packets reaching host: `tcpdump -i any udp port 4242`
- Check bind address is reachable: `ping <bind_address>`
- Verify sender configuration matches receiver port

### Broadcast Not Working

**Symptoms**: Broadcast packets not received by other hosts on network.

**Possible Causes**:
- Broadcast not enabled on socket
- Wrong broadcast address (not matching subnet)
- Network doesn't support broadcast (some WiFi configurations)
- Switch/router filtering broadcast traffic

**Solutions**:
- Verify `socket.setBroadcast(true)` called successfully
- Use subnet broadcast (e.g., 192.168.1.255) instead of 255.255.255.255
- Test with broadcast ping: `ping -b 192.168.1.255` (Linux) or `ping 192.168.1.255` (Windows)
- Check switch/router configuration for broadcast filtering
- Try unicast to specific peer as workaround

### High Packet Loss

**Symptoms**: Many packets sent but few received, high loss percentage.

**Possible Causes**:
- Network congestion (UDP doesn't back off)
- Sender transmitting too fast for receiver to process
- Wireless interference (WiFi)
- Network equipment buffer overflow

**Solutions**:
- Reduce send rate at application level
- Increase receive buffer size: `socket.setRecvBufferSize(size)`
- Monitor network utilization and reduce load
- Check for WiFi interference and change channels
- Consider switching to TCP for reliable delivery
- Implement application-level acknowledgments

### Address Already in Use

**Symptoms**: Error "EADDRINUSE" when binding socket.

**Possible Causes**:
- Another process using the same port
- Previous instance not cleaned up properly
- Multiple interfaces trying to bind to same port

**Solutions**:
- Find conflicting process: `lsof -i :4242` (Linux/Mac) or `netstat -ano | findstr :4242` (Windows)
- Use different port for each interface
- Enable `SO_REUSEADDR` option (may require code change)
- Wait for TIME_WAIT timeout from previous connection
- Kill conflicting process if safe to do so

### Cannot Send to Broadcast Address

**Symptoms**: Error when sending to broadcast address, packets not transmitted.

**Possible Causes**:
- Broadcast not enabled on socket
- OS blocking broadcast for security
- Wrong address format

**Solutions**:
- Ensure `socket.setBroadcast(true)` called after bind
- Check for OS-level broadcast restrictions
- Verify broadcast address format (e.g., 255.255.255.255 or 192.168.1.255)
- Review socket error message for specific cause
- Test with explicit IP address first to rule out addressing issues

## See Also

- [Interface Base Reference](Interface_Base_Reference.md) - Base interface class and common functionality
- [TCP Interface Summary](Interface_TCP_Summary.md) - TCP interface for reliable connections
- [TCP Interface Reference](Interface_TCP_Reference.md) - Complete TCP API documentation
- [Transport Summary](Transport_Summary.md) - Transport layer packet routing
- [Reticulum Summary](Reticulum_Summary.md) - Core Reticulum network functionality
- [RNS Reference](RNS_Reference.md) - Global RNS namespace and utilities
- [Configuration Guide](config.md) - Interface configuration in Reticulum config files
