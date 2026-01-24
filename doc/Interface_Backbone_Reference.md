# Backbone Interface Reference

## Quick Start

### Basic Backbone Server

```typescript
import { BackboneInterface } from './interfaces/BackboneInterface';

const backbone = new BackboneInterface({
  name: 'backbone_server',
  enabled: true,
  listen_ip: '0.0.0.0',
  listen_port: 4242
});

// Interface automatically initializes when added to Transport
```

### Basic Backbone Client

```typescript
import { BackboneClientInterface } from './interfaces/BackboneInterface';

const client = new BackboneClientInterface({
  name: 'backbone_client',
  target_host: 'backbone.example.com',
  target_port: 4242
});

// Connects automatically when added to Transport
```

## Overview

BackboneInterface provides high-capacity TCP-based infrastructure links for Reticulum networks. It's designed for permanent, high-throughput connections between network nodes, making it ideal for backbone infrastructure, regional hubs, and internet connectivity.

The TypeScript implementation maintains full API compatibility with Python Reticulum while leveraging Node.js's libuv for optimal cross-platform performance.

### Key Advantages

- **Cross-Platform Performance**: Automatic I/O optimization on Linux, macOS, Windows
- **Simplified Architecture**: No manual event loop management required
- **API Compatible**: Drop-in replacement for Python BackboneInterface
- **Infrastructure-Grade**: Designed for permanent network links
- **High Capacity**: Optimized for maximum throughput

## API Documentation

### Class: BackboneInterface

High-capacity server interface extending TCPServerInterface.

#### Constructor

```typescript
constructor(configuration: ValidatedConfig)
```

Creates a backbone server interface.

**Configuration Parameters**:
```typescript
{
  name: string;              // Interface name (required)
  enabled?: boolean;         // Enable interface (default: true)
  listen_ip?: string;        // Bind address (default: '127.0.0.1')
  listen_port?: number;      // Listen port (default: 4242)
  ifac_size?: number;        // Interface capacity (default: 16)
  outgoing?: boolean;        // Allow outgoing packets (default: true)
}
```

**Example**:
```typescript
const backbone = new BackboneInterface({
  name: 'regional_hub',
  listen_ip: '0.0.0.0',
  listen_port: 4242,
  ifac_size: 16,
  outgoing: true
});
```

#### Methods

All methods inherited from TCPServerInterface:

- `performInitialization()`: Start listening for connections
- `detach()`: Shutdown server and close all client connections
- `processIncoming(data)`: Handle incoming packet from client
- `processOutgoing(data)`: Send packet to appropriate client(s)

#### toString()

```typescript
toString(): string
```

Returns string representation of interface.

**Returns**: `"BackboneInterface[name]"`

**Example**:
```typescript
console.log(backbone.toString());
// Output: "BackboneInterface[regional_hub]"
```

### Class: BackboneClientInterface

Client interface for connecting to backbone servers. Extends TCPClientInterface.

#### Constructor

```typescript
constructor(configuration: ValidatedConfig, connectedSocket?: any)
```

Creates a backbone client interface.

**Configuration Parameters**:
```typescript
{
  name: string;              // Interface name (required)
  enabled?: boolean;         // Enable interface (default: true)
  target_host?: string;      // Server hostname/IP (required for client mode)
  target_port?: number;      // Server port (required for client mode)
  ifac_size?: number;        // Interface capacity (default: 16)
}
```

**Example**:
```typescript
const client = new BackboneClientInterface({
  name: 'remote_site',
  target_host: 'hub.example.com',
  target_port: 4242,
  ifac_size: 16
});
```

#### Methods

All methods inherited from TCPClientInterface:

- `performInitialization()`: Connect to server
- `detach()`: Disconnect from server
- `processIncoming(data)`: Handle incoming packet from server
- `processOutgoing(data)`: Send packet to server

#### toString()

```typescript
toString(): string
```

Returns string representation of interface.

**Returns**: `"BackboneClientInterface[name:host:port]"`

**Example**:
```typescript
console.log(client.toString());
// Output: "BackboneClientInterface[remote_site:hub.example.com:4242]"
```

### Class: BackboneInterfaceHelpers

Static helper methods for API compatibility. All methods are no-ops in TypeScript implementation.

#### addListener()

```typescript
static addListener(iface: any, bindAddress: any, socketType?: any): void
```

No-op. Provided for API compatibility only.

#### addClientSocket()

```typescript
static addClientSocket(clientSocket: any, spawned: any): void
```

No-op. Provided for API compatibility only.

#### txReady()

```typescript
static txReady(iface: any): void
```

No-op. Provided for API compatibility only.

**Note**: These helpers exist for Python API compatibility but have no functional purpose in TypeScript. Node.js handles all I/O automatically.

## Usage Examples

### Example 1: Simple Backbone Server

```typescript
import { Transport } from './Transport';
import { BackboneInterface } from './interfaces/BackboneInterface';

// Create backbone server
const backbone = new BackboneInterface({
  name: 'backbone_server',
  listen_ip: '0.0.0.0',
  listen_port: 4242,
  ifac_size: 16
});

// Add to transport
const transport = Transport.getInstance();
transport.addInterface(backbone);

console.log('Backbone server running on port 4242');
```

### Example 2: Backbone Client Connection

```typescript
import { Transport } from './Transport';
import { BackboneClientInterface } from './interfaces/BackboneInterface';

// Connect to backbone server
const client = new BackboneClientInterface({
  name: 'backbone_client',
  target_host: 'backbone.example.com',
  target_port: 4242,
  ifac_size: 16
});

// Add to transport
const transport = Transport.getInstance();
transport.addInterface(client);

console.log('Connected to backbone server');
```

### Example 3: Multi-Region Backbone Network

```typescript
import { BackboneInterface, BackboneClientInterface } from './interfaces/BackboneInterface';
import { Transport } from './Transport';

const transport = Transport.getInstance();

// Region 1 Hub
const region1Hub = new BackboneInterface({
  name: 'region1_hub',
  listen_ip: '0.0.0.0',
  listen_port: 4242
});
transport.addInterface(region1Hub);

// Connect Region 2 to Region 1
const region2ToRegion1 = new BackboneClientInterface({
  name: 'region2_to_region1',
  target_host: 'region1.example.com',
  target_port: 4242
});
transport.addInterface(region2ToRegion1);

// Region 2 Hub (also accepts connections)
const region2Hub = new BackboneInterface({
  name: 'region2_hub',
  listen_ip: '0.0.0.0',
  listen_port: 4242
});
transport.addInterface(region2Hub);

console.log('Multi-region backbone network established');
```

### Example 4: Redundant Backbone Links

```typescript
import { BackboneClientInterface } from './interfaces/BackboneInterface';
import { Transport } from './Transport';

const transport = Transport.getInstance();

// Primary backbone link
const primary = new BackboneClientInterface({
  name: 'backbone_primary',
  target_host: 'backbone1.example.com',
  target_port: 4242
});
transport.addInterface(primary);

// Secondary backbone link
const secondary = new BackboneClientInterface({
  name: 'backbone_secondary',
  target_host: 'backbone2.example.com',
  target_port: 4242
});
transport.addInterface(secondary);

// Transport automatically uses both links for redundancy
console.log('Redundant backbone links established');
```

### Example 5: Backbone with Local Interfaces

```typescript
import { Transport } from './Transport';
import { BackboneInterface } from './interfaces/BackboneInterface';
import { SerialInterface } from './interfaces/SerialInterface';
import { UDPInterface } from './interfaces/UDPInterface';

const transport = Transport.getInstance();

// Local radio interface
const radio = new SerialInterface({
  name: 'local_radio',
  port: '/dev/ttyUSB0',
  speed: 115200
});
transport.addInterface(radio);

// Local mesh network
const mesh = new UDPInterface({
  name: 'local_mesh',
  listen_ip: '0.0.0.0',
  listen_port: 4243,
  forward_ip: '255.255.255.255',
  forward_port: 4243
});
transport.addInterface(mesh);

// Backbone link to internet
const backbone = new BackboneInterface({
  name: 'internet_backbone',
  listen_ip: '0.0.0.0',
  listen_port: 4242
});
transport.addInterface(backbone);

console.log('Mixed-mode network: radio + mesh + backbone');
```

### Example 6: Monitored Backbone Server

```typescript
import { BackboneInterface } from './interfaces/BackboneInterface';
import { Transport } from './Transport';

class MonitoredBackbone extends BackboneInterface {
  private clientCount = 0;
  private startTime = Date.now();
  
  constructor(config: any) {
    super(config);
  }
  
  // Override to track clients
  processIncoming(data: Buffer): void {
    super.processIncoming(data);
    // Custom monitoring logic here
  }
  
  getStats() {
    return {
      uptime: Date.now() - this.startTime,
      clients: this.clientCount,
      bytesIn: this.rxb,
      bytesOut: this.txb
    };
  }
}

// Usage
const monitored = new MonitoredBackbone({
  name: 'monitored_backbone',
  listen_port: 4242
});

// Periodic stats
setInterval(() => {
  const stats = monitored.getStats();
  console.log('Backbone stats:', stats);
}, 60000);  // Every minute
```

### Example 7: Load-Balanced Backbone Servers

```typescript
import { BackboneInterface } from './interfaces/BackboneInterface';
import { Transport } from './Transport';

const transport = Transport.getInstance();

// Multiple backbone servers on different ports
const backbone1 = new BackboneInterface({
  name: 'backbone_server_1',
  listen_ip: '0.0.0.0',
  listen_port: 4242
});
transport.addInterface(backbone1);

const backbone2 = new BackboneInterface({
  name: 'backbone_server_2',
  listen_ip: '0.0.0.0',
  listen_port: 4243
});
transport.addInterface(backbone2);

const backbone3 = new BackboneInterface({
  name: 'backbone_server_3',
  listen_ip: '0.0.0.0',
  listen_port: 4244
});
transport.addInterface(backbone3);

console.log('Load-balanced backbone servers: 4242, 4243, 4244');
```

### Example 8: Geographic Backbone Network

```typescript
import { BackboneInterface, BackboneClientInterface } from './interfaces/BackboneInterface';

// North America Hub
const naHub = new BackboneInterface({
  name: 'na_hub',
  listen_ip: '0.0.0.0',
  listen_port: 4242
});

// Europe Hub  
const euHub = new BackboneInterface({
  name: 'eu_hub',
  listen_ip: '0.0.0.0',
  listen_port: 4242
});

// Asia Hub
const asiaHub = new BackboneInterface({
  name: 'asia_hub',
  listen_ip: '0.0.0.0',
  listen_port: 4242
});

// Cross-continental links
const euToNa = new BackboneClientInterface({
  name: 'eu_to_na',
  target_host: 'na.backbone.example.com',
  target_port: 4242
});

const asiaToEu = new BackboneClientInterface({
  name: 'asia_to_eu',
  target_host: 'eu.backbone.example.com',
  target_port: 4242
});

const asiaToNa = new BackboneClientInterface({
  name: 'asia_to_na',
  target_host: 'na.backbone.example.com',
  target_port: 4242
});

// Creates fully meshed global backbone
```

### Example 9: Backbone with Authentication

```typescript
import { BackboneInterface } from './interfaces/BackboneInterface';
import * as crypto from 'crypto';

class AuthenticatedBackbone extends BackboneInterface {
  private allowedClients = new Set([
    'client1_hash',
    'client2_hash',
    'client3_hash'
  ]);
  
  constructor(config: any) {
    super(config);
  }
  
  processIncoming(data: Buffer): void {
    // Extract auth token from first packet
    const authToken = data.slice(0, 32).toString('hex');
    
    if (this.allowedClients.has(authToken)) {
      super.processIncoming(data.slice(32));
    } else {
      console.warn('Rejected unauthenticated packet');
    }
  }
}

// Usage
const authenticated = new AuthenticatedBackbone({
  name: 'authenticated_backbone',
  listen_port: 4242
});
```

### Example 10: Dynamic Backbone Failover

```typescript
import { BackboneClientInterface } from './interfaces/BackboneInterface';
import { Transport } from './Transport';

class FailoverBackbone {
  private primary: BackboneClientInterface;
  private secondary: BackboneClientInterface;
  private activePrimary = true;
  
  constructor(
    primaryHost: string,
    secondaryHost: string,
    port: number = 4242
  ) {
    this.primary = new BackboneClientInterface({
      name: 'backbone_primary',
      target_host: primaryHost,
      target_port: port
    });
    
    this.secondary = new BackboneClientInterface({
      name: 'backbone_secondary',
      target_host: secondaryHost,
      target_port: port
    });
    
    this.setupMonitoring();
  }
  
  private setupMonitoring() {
    // Monitor primary connection
    setInterval(() => {
      if (this.activePrimary && !this.primary.online) {
        console.log('Primary backbone down, activating secondary');
        this.activePrimary = false;
        Transport.getInstance().addInterface(this.secondary);
      } else if (!this.activePrimary && this.primary.online) {
        console.log('Primary backbone restored, deactivating secondary');
        this.activePrimary = true;
        Transport.getInstance().removeInterface(this.secondary);
      }
    }, 5000);
  }
  
  initialize() {
    Transport.getInstance().addInterface(this.primary);
  }
}

// Usage
const failover = new FailoverBackbone(
  'backbone1.example.com',
  'backbone2.example.com'
);
failover.initialize();
```

## Performance Optimization

### Maximize Throughput

**1. Use Appropriate ifac_size**

```typescript
const backbone = new BackboneInterface({
  name: 'high_capacity',
  listen_port: 4242,
  ifac_size: 16  // Higher values = higher capacity
});
```

**2. Optimize TCP Settings**

Node.js automatically optimizes TCP, but you can tune further:

```typescript
// In custom implementation
socket.setNoDelay(true);        // Disable Nagle's algorithm
socket.setKeepAlive(true, 1000); // Enable TCP keepalive
```

**3. Use Multiple Backbone Links**

```typescript
// Parallel backbone links for load distribution
const backbone1 = new BackboneInterface({ 
  name: 'backbone1', 
  listen_port: 4242 
});

const backbone2 = new BackboneInterface({ 
  name: 'backbone2', 
  listen_port: 4243 
});

// Transport automatically distributes load
```

### Minimize Latency

**1. Use Direct Connections**

```typescript
// Direct backbone connection (lowest latency)
const direct = new BackboneClientInterface({
  name: 'direct_backbone',
  target_host: '10.0.1.100',  // Direct IP
  target_port: 4242
});
```

**2. Optimize Network Path**

```bash
# Use traceroute to find optimal path
traceroute backbone.example.com

# Configure routes if needed
ip route add backbone.example.com via gateway_ip
```

**3. Monitor RTT**

```typescript
class MonitoredBackbone extends BackboneClientInterface {
  private rttSamples: number[] = [];
  
  async measureRTT(): Promise<number> {
    const start = Date.now();
    // Send ping packet
    await this.processOutgoing(Buffer.from('PING'));
    // Wait for response (implement in processIncoming)
    return Date.now() - start;
  }
  
  async collectRTTStats() {
    const rtt = await this.measureRTT();
    this.rttSamples.push(rtt);
    
    if (this.rttSamples.length > 100) {
      this.rttSamples.shift();
    }
    
    const avgRTT = this.rttSamples.reduce((a, b) => a + b) / this.rttSamples.length;
    console.log(`Average RTT: ${avgRTT.toFixed(2)}ms`);
  }
}
```

### Resource Management

**1. Limit Connections**

```typescript
class LimitedBackbone extends BackboneInterface {
  private maxClients = 1000;
  private clientCount = 0;
  
  constructor(config: any) {
    super(config);
  }
  
  // Override to enforce limit
  protected handleNewConnection(socket: any): void {
    if (this.clientCount >= this.maxClients) {
      socket.end('Server capacity reached\n');
      socket.destroy();
      return;
    }
    
    this.clientCount++;
    socket.on('close', () => {
      this.clientCount--;
    });
    
    super.handleNewConnection(socket);
  }
}
```

**2. Monitor Memory Usage**

```typescript
setInterval(() => {
  const usage = process.memoryUsage();
  console.log({
    rss: (usage.rss / 1024 / 1024).toFixed(2) + ' MB',
    heapUsed: (usage.heapUsed / 1024 / 1024).toFixed(2) + ' MB',
    external: (usage.external / 1024 / 1024).toFixed(2) + ' MB'
  });
}, 60000);
```

**3. Implement Rate Limiting**

```typescript
class RateLimitedBackbone extends BackboneInterface {
  private clientRates = new Map<string, number>();
  private rateLimit = 1000;  // Packets per second
  
  processIncoming(data: Buffer): void {
    const clientId = this.getCurrentClientId();
    const currentRate = this.clientRates.get(clientId) || 0;
    
    if (currentRate >= this.rateLimit) {
      console.warn(`Rate limit exceeded for client ${clientId}`);
      return;
    }
    
    this.clientRates.set(clientId, currentRate + 1);
    super.processIncoming(data);
    
    // Reset counter periodically
    setTimeout(() => {
      this.clientRates.set(clientId, 0);
    }, 1000);
  }
  
  private getCurrentClientId(): string {
    // Implementation specific
    return 'client_id';
  }
}
```

## Error Handling

### Connection Errors

```typescript
const backbone = new BackboneInterface(config);

backbone.on('error', (err: Error) => {
  console.error('Backbone error:', err.message);
  
  if (err.message.includes('EADDRINUSE')) {
    console.error('Port already in use');
  } else if (err.message.includes('EACCES')) {
    console.error('Permission denied');
  }
});
```

### Client Disconnections

```typescript
class ResilientBackbone extends BackboneInterface {
  constructor(config: any) {
    super(config);
  }
  
  protected handleClientDisconnect(clientId: string): void {
    console.log(`Client ${clientId} disconnected`);
    // Implement cleanup logic
    super.handleClientDisconnect(clientId);
  }
}
```

### Network Failures

```typescript
class SelfHealingBackbone extends BackboneClientInterface {
  private reconnectAttempts = 0;
  private maxReconnectAttempts = 10;
  private reconnectDelay = 5000;
  
  constructor(config: any) {
    super(config);
    this.setupErrorHandling();
  }
  
  private setupErrorHandling() {
    this.on('disconnect', () => {
      this.attemptReconnect();
    });
  }
  
  private async attemptReconnect() {
    if (this.reconnectAttempts >= this.maxReconnectAttempts) {
      console.error('Max reconnection attempts reached');
      return;
    }
    
    this.reconnectAttempts++;
    console.log(`Reconnection attempt ${this.reconnectAttempts}/${this.maxReconnectAttempts}`);
    
    await new Promise(resolve => setTimeout(resolve, this.reconnectDelay));
    
    try {
      await this.performInitialization();
      this.reconnectAttempts = 0;  // Reset on success
      console.log('Reconnection successful');
    } catch (err) {
      console.error('Reconnection failed:', err);
      this.attemptReconnect();
    }
  }
}
```

## Best Practices

### 1. Use Firewall Rules

```bash
# Linux iptables
sudo iptables -A INPUT -p tcp --dport 4242 -m state --state NEW,ESTABLISHED -j ACCEPT
sudo iptables -A OUTPUT -p tcp --sport 4242 -m state --state ESTABLISHED -j ACCEPT

# Ubuntu ufw
sudo ufw allow 4242/tcp
```

### 2. Implement Logging

```typescript
class LoggedBackbone extends BackboneInterface {
  constructor(config: any) {
    super(config);
    this.setupLogging();
  }
  
  private setupLogging() {
    this.on('clientConnected', (clientId: string) => {
      console.log(`[${new Date().toISOString()}] Client connected: ${clientId}`);
    });
    
    this.on('clientDisconnected', (clientId: string) => {
      console.log(`[${new Date().toISOString()}] Client disconnected: ${clientId}`);
    });
  }
  
  processIncoming(data: Buffer): void {
    console.log(`[${new Date().toISOString()}] Received: ${data.length} bytes`);
    super.processIncoming(data);
  }
}
```

### 3. Monitor Health

```typescript
class HealthMonitoredBackbone extends BackboneInterface {
  private healthCheckInterval: NodeJS.Timer;
  
  constructor(config: any) {
    super(config);
    this.startHealthChecks();
  }
  
  private startHealthChecks() {
    this.healthCheckInterval = setInterval(() => {
      this.performHealthCheck();
    }, 30000);  // Every 30 seconds
  }
  
  private performHealthCheck() {
    const health = {
      online: this.online,
      bytesIn: this.rxb,
      bytesOut: this.txb,
      uptime: process.uptime()
    };
    
    console.log('Health check:', health);
    
    // Send to monitoring system
    // sendToMonitoring(health);
  }
  
  detach() {
    clearInterval(this.healthCheckInterval);
    super.detach();
  }
}
```

## Troubleshooting

### Port Already in Use

```bash
# Find process using port
lsof -i :4242
netstat -an | grep 4242

# Kill process
kill -9 <PID>

# Or use different port
```

### Permission Denied

```bash
# Ports below 1024 require root
sudo node app.js

# Or use higher port
listen_port: 4242  # No root required
```

### Connection Timeout

```typescript
// Increase timeout
const client = new BackboneClientInterface({
  name: 'slow_backbone',
  target_host: 'slow.example.com',
  target_port: 4242,
  // Timeout handled by underlying TCP
});

// Check network connectivity
// ping slow.example.com
// traceroute slow.example.com
```

## See Also

- [TCP Interface Reference](Interface_TCP_Reference.md)
- [TCPServerInterface Documentation](Interface_TCP_Summary.md)
- [Transport Layer](Transport_Reference.md)
- [Interface Base Reference](Interface_Base_Reference.md)

## References

- Source: [BackboneInterface.ts](../src/interfaces/BackboneInterface.ts)
- TCP Interface: [TCPInterface.ts](../src/interfaces/TCPInterface.ts)
- Node.js Net: [https://nodejs.org/api/net.html](https://nodejs.org/api/net.html)
- libuv: [https://libuv.org/](https://libuv.org/)
