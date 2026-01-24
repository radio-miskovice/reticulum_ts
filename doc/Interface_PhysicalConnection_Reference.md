# PhysicalConnection Reference

## Quick Start

### Basic Serial Connection

```typescript
import { SerialConnection } from './interfaces/PhysicalConnection';

const serial = new SerialConnection({
  path: '/dev/ttyUSB0',
  baudRate: 115200
});

serial.on('connect', () => console.log('Connected'));
serial.on('data', (data: Buffer) => console.log('Received:', data));

await serial.open();
await serial.write(Buffer.from([0x01, 0x02, 0x03]));
```

### Basic TCP Connection

```typescript
import { TCPConnection } from './interfaces/PhysicalConnection';

const tcp = new TCPConnection({
  host: '192.168.1.100',
  port: 4242
});

tcp.on('data', (data) => handleData(data));
await tcp.open();
```

## Overview

PhysicalConnection provides a unified abstraction layer for physical transport mechanisms. It enables Reticulum interfaces to work with different connection types through a consistent API, supporting Serial, TCP, Unix sockets, and BLE.

### Core Benefits

- **Unified API**: Single interface for all connection types
- **Event-Driven**: Non-blocking asynchronous I/O
- **Reconnection**: Built-in reconnection support
- **Cross-Platform**: Works on Windows, Linux, macOS
- **Type Safety**: Full TypeScript support

## API Documentation

### Abstract Base Class: PhysicalConnection

Base class for all connection types.

#### Methods

##### open()

```typescript
abstract open(): Promise<void>
```

Establishes the physical connection. Must be called before data transfer.

**Returns**: Promise resolving when connected

**Throws**: Error if connection fails

**Example**:
```typescript
try {
  await connection.open();
  console.log('Connected');
} catch (err) {
  console.error('Connection failed:', err);
}
```

##### close()

```typescript
abstract close(): Promise<void>
```

Closes the connection and releases resources.

**Returns**: Promise resolving when closed

**Example**:
```typescript
await connection.close();
```

##### write()

```typescript
abstract write(data: Buffer): Promise<void>
```

Writes data to the connection.

**Parameters**:
- `data`: Buffer containing data to send

**Returns**: Promise resolving when written

**Throws**: Error if not connected or write fails

**Example**:
```typescript
await connection.write(Buffer.from([0xC0, 0x00, 0xC0]));
```

##### isConnected()

```typescript
isConnected(): boolean
```

Checks if connection is currently established.

**Returns**: true if connected, false otherwise

**Example**:
```typescript
if (connection.isConnected()) {
  await connection.write(data);
}
```

##### getStatus()

```typescript
getStatus(): ConnectionStatus
```

Gets current connection status.

**Returns**: ConnectionStatus enum value

**Example**:
```typescript
const status = connection.getStatus();
if (status === ConnectionStatus.CONNECTED) {
  // Connection ready
}
```

##### getType()

```typescript
getType(): ConnectionType
```

Gets connection type identifier.

**Returns**: ConnectionType enum value

##### getDescription()

```typescript
getDescription(): string
```

Gets human-readable connection description.

**Returns**: Description string (e.g., "Serial[/dev/ttyUSB0@115200]")

#### Events

##### 'connect'

Emitted when connection is established.

```typescript
connection.on('connect', () => {
  console.log('Connection established');
});
```

##### 'disconnect'

Emitted when connection is closed.

```typescript
connection.on('disconnect', () => {
  console.log('Connection closed');
});
```

##### 'data'

Emitted when data is received.

**Parameters**:
- `data`: Buffer containing received data

```typescript
connection.on('data', (data: Buffer) => {
  console.log('Received:', data.length, 'bytes');
});
```

##### 'error'

Emitted when an error occurs.

**Parameters**:
- `error`: Error object

```typescript
connection.on('error', (err: Error) => {
  console.error('Error:', err.message);
});
```

### Class: SerialConnection

Handles USB/UART serial port connections.

#### Constructor

```typescript
constructor(config: SerialConfig)
```

Creates serial connection instance.

**Configuration**:
```typescript
interface SerialConfig {
  path: string;              // Port path (required)
  baudRate?: number;         // Default: 115200
  dataBits?: 5|6|7|8;       // Default: 8
  parity?: 'none'|'even'|'odd'|'mark'|'space';  // Default: 'none'
  stopBits?: 1|2;           // Default: 1
  flowControl?: boolean;     // Default: false
}
```

**Example**:
```typescript
const serial = new SerialConnection({
  path: '/dev/ttyUSB0',
  baudRate: 115200,
  dataBits: 8,
  parity: 'none',
  stopBits: 1
});
```

#### Platform-Specific Paths

**Linux/macOS**:
- USB Serial: `/dev/ttyUSB0`, `/dev/ttyUSB1`, ...
- USB ACM: `/dev/ttyACM0`, `/dev/ttyACM1`, ...
- macOS USB: `/dev/cu.usbserial-*`, `/dev/tty.usbserial-*`

**Windows**:
- COM Ports: `COM1`, `COM3`, `COM10`, ...

### Class: TCPConnection

Manages TCP socket connections.

#### Constructor (Client Mode)

```typescript
constructor(config: TCPConfig)
```

Creates client-mode TCP connection.

**Configuration**:
```typescript
interface TCPConfig {
  host: string;              // Hostname or IP (required)
  port: number;              // Port number (required)
  timeout?: number;          // Connection timeout ms (default: 5000)
  keepAlive?: boolean;       // TCP keepalive (default: true)
  keepAliveDelay?: number;   // Keepalive delay ms (default: 1000)
}
```

**Example**:
```typescript
const tcp = new TCPConnection({
  host: '192.168.1.100',
  port: 4242,
  timeout: 5000,
  keepAlive: true
});

await tcp.open();  // Connect to server
```

#### Constructor (Server Mode)

```typescript
constructor(socket: net.Socket)
```

Wraps existing accepted socket (server-side).

**Example**:
```typescript
const server = net.createServer((socket) => {
  const client = new TCPConnection(socket);
  // Already connected - no open() call needed
  
  client.on('data', (data) => handleClientData(data));
});

server.listen(4242);
```

**Important**: Server-mode connections cannot reconnect after close().

### Class: UnixSocketConnection

Handles Unix domain sockets (Unix/Linux/macOS) and named pipes (Windows).

#### Constructor (Client Mode)

```typescript
constructor(config: UnixSocketConfig)
```

**Configuration**:
```typescript
interface UnixSocketConfig {
  path: string;              // Socket/pipe path (required)
  timeout?: number;          // Connection timeout ms (default: 5000)
}
```

**Example**:
```typescript
const unix = new UnixSocketConnection({
  path: '/tmp/reticulum.sock',
  timeout: 5000
});

await unix.open();
```

#### Path Normalization

Paths are automatically normalized for the current platform:

**Unix/Linux/macOS**:
- Input: `/tmp/app.sock`
- Used: `/tmp/app.sock` (unchanged)

**Windows**:
- Input: `/tmp/app.sock`
- Used: `\\.\pipe\app` (converted to named pipe)

### Class: BLEConnection

Handles Bluetooth Low Energy connections (requires @stoprocent/noble).

#### Constructor

```typescript
constructor(config: BLEConfig)
```

**Configuration**:
```typescript
interface BLEConfig {
  name?: string;             // Device name to connect to
  address?: string;          // MAC address to connect to
  timeout?: number;          // Scan timeout ms (default: 5000)
}
```

**Example**:
```typescript
const ble = new BLEConnection({
  name: 'RNode-A1B2',
  timeout: 10000
});

await ble.open();
```

#### Requirements

Install optional dependency:
```bash
npm install @stoprocent/noble
```

**Platform Requirements**:
- **Linux**: BlueZ bluetooth stack
- **macOS**: Core Bluetooth (built-in)
- **Windows**: Windows 10+ with BLE support

#### Nordic UART Service

BLEConnection uses Nordic UART Service (NUS) for data transfer:

- **Service UUID**: `6e400001-b5a3-f393-e0a9-e50e24dcca9e`
- **RX Characteristic**: `6e400003-b5a3-f393-e0a9-e50e24dcca9e` (device transmits)
- **TX Characteristic**: `6e400002-b5a3-f393-e0a9-e50e24dcca9e` (device receives)

#### MTU Handling

Data is automatically chunked to 20-byte packets (standard BLE MTU):

```typescript
await ble.write(Buffer.from([...largeData]));  // Automatically chunked
```

## Usage Examples

### Example 1: Serial RNode Interface

```typescript
import { SerialConnection } from './interfaces/PhysicalConnection';
import { Interface } from './interfaces/Interface';

class SimpleRNodeInterface extends Interface {
  private connection: SerialConnection;
  
  constructor(port: string) {
    super();
    this.connection = new SerialConnection({
      path: port,
      baudRate: 115200
    });
    
    this.connection.on('connect', () => {
      this.online = true;
    });
    
    this.connection.on('data', (data) => {
      this.processIncoming(data);
    });
  }
  
  async performInitialization() {
    await this.connection.open();
  }
  
  processOutgoing(data: Buffer) {
    if (this.connection.isConnected()) {
      this.connection.write(data);
    }
  }
  
  detach() {
    this.connection.close();
  }
}
```

### Example 2: TCP Client with Reconnection

```typescript
import { TCPConnection } from './interfaces/PhysicalConnection';

class RobustTCPClient {
  private connection: TCPConnection;
  private reconnectDelay = 5000;
  private shouldReconnect = true;
  
  constructor(host: string, port: number) {
    this.connection = new TCPConnection({
      host,
      port,
      keepAlive: true
    });
    
    this.setupHandlers();
  }
  
  private setupHandlers() {
    this.connection.on('connect', () => {
      console.log('Connected');
    });
    
    this.connection.on('disconnect', () => {
      console.log('Disconnected');
      if (this.shouldReconnect) {
        this.scheduleReconnect();
      }
    });
    
    this.connection.on('error', (err) => {
      console.error('Error:', err.message);
    });
  }
  
  private scheduleReconnect() {
    setTimeout(async () => {
      if (!this.shouldReconnect) return;
      
      try {
        await this.connection.open();
      } catch (err) {
        console.error('Reconnect failed:', err);
        this.scheduleReconnect();
      }
    }, this.reconnectDelay);
  }
  
  async connect() {
    await this.connection.open();
  }
  
  async send(data: Buffer) {
    await this.connection.write(data);
  }
  
  async disconnect() {
    this.shouldReconnect = false;
    await this.connection.close();
  }
}
```

### Example 3: TCP Server with Multiple Clients

```typescript
import * as net from 'net';
import { TCPConnection } from './interfaces/PhysicalConnection';

class TCPServer {
  private server: net.Server;
  private clients: Map<string, TCPConnection> = new Map();
  
  constructor(port: number) {
    this.server = net.createServer((socket) => {
      this.handleNewClient(socket);
    });
    
    this.server.listen(port, () => {
      console.log(`Server listening on port ${port}`);
    });
  }
  
  private handleNewClient(socket: net.Socket) {
    const clientId = `${socket.remoteAddress}:${socket.remotePort}`;
    const connection = new TCPConnection(socket);
    
    this.clients.set(clientId, connection);
    console.log(`Client connected: ${clientId}`);
    
    connection.on('data', (data) => {
      console.log(`Data from ${clientId}:`, data.length, 'bytes');
      this.broadcast(data, clientId);
    });
    
    connection.on('disconnect', () => {
      console.log(`Client disconnected: ${clientId}`);
      this.clients.delete(clientId);
    });
    
    connection.on('error', (err) => {
      console.error(`Client ${clientId} error:`, err.message);
    });
  }
  
  private broadcast(data: Buffer, exceptClientId: string) {
    this.clients.forEach((connection, clientId) => {
      if (clientId !== exceptClientId && connection.isConnected()) {
        connection.write(data).catch(err => {
          console.error(`Broadcast to ${clientId} failed:`, err);
        });
      }
    });
  }
  
  async close() {
    // Close all client connections
    await Promise.all(
      Array.from(this.clients.values()).map(c => c.close())
    );
    
    // Close server
    return new Promise<void>((resolve) => {
      this.server.close(() => resolve());
    });
  }
}
```

### Example 4: Unix Socket IPC

```typescript
import { UnixSocketConnection } from './interfaces/PhysicalConnection';

class IPCClient {
  private connection: UnixSocketConnection;
  
  constructor(socketPath: string) {
    this.connection = new UnixSocketConnection({
      path: socketPath,
      timeout: 3000
    });
    
    this.connection.on('data', (data) => {
      this.handleMessage(data);
    });
  }
  
  async connect() {
    await this.connection.open();
  }
  
  async sendMessage(message: string) {
    const data = Buffer.from(JSON.stringify({
      timestamp: Date.now(),
      message
    }));
    
    await this.connection.write(data);
  }
  
  private handleMessage(data: Buffer) {
    const msg = JSON.parse(data.toString());
    console.log('Received:', msg);
  }
  
  async disconnect() {
    await this.connection.close();
  }
}

// Usage
const ipc = new IPCClient('/tmp/myapp.sock');
await ipc.connect();
await ipc.sendMessage('Hello from client');
```

### Example 5: BLE Device Communication

```typescript
import { BLEConnection } from './interfaces/PhysicalConnection';

class BLERNodeInterface {
  private connection: BLEConnection;
  
  constructor(deviceName: string) {
    this.connection = new BLEConnection({
      name: deviceName,
      timeout: 15000
    });
    
    this.setupHandlers();
  }
  
  private setupHandlers() {
    this.connection.on('connect', () => {
      console.log('BLE device connected');
      this.initializeDevice();
    });
    
    this.connection.on('data', (data) => {
      console.log('Received from device:', data);
    });
    
    this.connection.on('disconnect', () => {
      console.log('BLE device disconnected');
    });
  }
  
  private async initializeDevice() {
    // Send initialization command
    const initCmd = Buffer.from([0xC0, 0x00, 0x00, 0xC0]);
    await this.connection.write(initCmd);
  }
  
  async connect() {
    console.log('Scanning for BLE device...');
    await this.connection.open();
  }
  
  async sendData(data: Buffer) {
    await this.connection.write(data);
  }
  
  async disconnect() {
    await this.connection.close();
  }
}
```

### Example 6: Connection Pool

```typescript
import { PhysicalConnection, TCPConnection } from './interfaces/PhysicalConnection';

class ConnectionPool {
  private connections: PhysicalConnection[] = [];
  private available: PhysicalConnection[] = [];
  private inUse: Set<PhysicalConnection> = new Set();
  private maxConnections: number;
  
  constructor(
    private host: string,
    private port: number,
    maxConnections: number = 10
  ) {
    this.maxConnections = maxConnections;
  }
  
  async acquire(): Promise<PhysicalConnection> {
    // Try to get available connection
    if (this.available.length > 0) {
      const conn = this.available.pop()!;
      this.inUse.add(conn);
      return conn;
    }
    
    // Create new if under limit
    if (this.connections.length < this.maxConnections) {
      const conn = new TCPConnection({
        host: this.host,
        port: this.port
      });
      
      await conn.open();
      this.connections.push(conn);
      this.inUse.add(conn);
      return conn;
    }
    
    // Wait for available connection
    return new Promise((resolve) => {
      const checkInterval = setInterval(() => {
        if (this.available.length > 0) {
          clearInterval(checkInterval);
          const conn = this.available.pop()!;
          this.inUse.add(conn);
          resolve(conn);
        }
      }, 100);
    });
  }
  
  release(connection: PhysicalConnection) {
    if (this.inUse.has(connection)) {
      this.inUse.delete(connection);
      if (connection.isConnected()) {
        this.available.push(connection);
      }
    }
  }
  
  async closeAll() {
    await Promise.all(
      this.connections.map(conn => conn.close())
    );
    this.connections = [];
    this.available = [];
    this.inUse.clear();
  }
}

// Usage
const pool = new ConnectionPool('192.168.1.100', 4242, 5);

async function sendData(data: Buffer) {
  const conn = await pool.acquire();
  try {
    await conn.write(data);
  } finally {
    pool.release(conn);
  }
}
```

### Example 7: Multi-Transport Interface

```typescript
import { PhysicalConnection, SerialConnection, TCPConnection } from './interfaces/PhysicalConnection';

class MultiTransportInterface {
  private connection: PhysicalConnection;
  
  constructor(config: any) {
    if (config.type === 'serial') {
      this.connection = new SerialConnection({
        path: config.path,
        baudRate: config.baudRate
      });
    } else if (config.type === 'tcp') {
      this.connection = new TCPConnection({
        host: config.host,
        port: config.port
      });
    } else {
      throw new Error(`Unsupported transport type: ${config.type}`);
    }
    
    this.setupHandlers();
  }
  
  private setupHandlers() {
    this.connection.on('data', (data) => {
      console.log('Received:', data.length, 'bytes');
    });
    
    this.connection.on('error', (err) => {
      console.error('Transport error:', err);
    });
  }
  
  async connect() {
    await this.connection.open();
    console.log(`Connected via ${this.connection.getType()}`);
  }
  
  async send(data: Buffer) {
    await this.connection.write(data);
  }
  
  async disconnect() {
    await this.connection.close();
  }
}

// Usage - same interface for different transports
const serialIface = new MultiTransportInterface({
  type: 'serial',
  path: '/dev/ttyUSB0',
  baudRate: 115200
});

const tcpIface = new MultiTransportInterface({
  type: 'tcp',
  host: '192.168.1.100',
  port: 4242
});
```

### Example 8: Connection Health Monitor

```typescript
import { PhysicalConnection } from './interfaces/PhysicalConnection';

class ConnectionHealthMonitor {
  private lastDataTime?: Date;
  private healthCheckInterval: NodeJS.Timer;
  private timeoutMs = 30000;  // 30 seconds
  
  constructor(private connection: PhysicalConnection) {
    this.connection.on('data', () => {
      this.lastDataTime = new Date();
    });
    
    this.healthCheckInterval = setInterval(() => {
      this.checkHealth();
    }, 10000);  // Check every 10 seconds
  }
  
  private checkHealth() {
    if (!this.connection.isConnected()) {
      console.warn('Connection is not connected');
      return;
    }
    
    if (this.lastDataTime) {
      const timeSinceData = Date.now() - this.lastDataTime.getTime();
      
      if (timeSinceData > this.timeoutMs) {
        console.error(`No data for ${timeSinceData}ms - connection may be stale`);
        this.handleUnhealthy();
      }
    }
  }
  
  private async handleUnhealthy() {
    console.log('Attempting to recover connection');
    try {
      await this.connection.close();
      await this.connection.open();
      console.log('Connection recovered');
    } catch (err) {
      console.error('Recovery failed:', err);
    }
  }
  
  stop() {
    clearInterval(this.healthCheckInterval);
  }
}
```

## Performance Optimization

### Minimize Latency

**1. Disable Nagle's Algorithm (TCP)**

Already disabled by default in TCPConnection:

```typescript
socket.setNoDelay(true);  // Automatic
```

**2. Use Unix Sockets for Local IPC**

Unix sockets have lower overhead than TCP for local communication:

```typescript
// Prefer Unix socket for local services
const unix = new UnixSocketConnection({
  path: '/tmp/reticulum.sock'
});

// Instead of TCP localhost
const tcp = new TCPConnection({
  host: '127.0.0.1',
  port: 4242
});
```

**3. Optimize Serial Baud Rate**

Use highest baud rate supported by device:

```typescript
const serial = new SerialConnection({
  path: '/dev/ttyUSB0',
  baudRate: 921600  // 921.6 Kbps if supported
});
```

### Maximize Throughput

**1. Batch Writes**

Combine multiple small writes into larger ones:

```typescript
// Less efficient
await connection.write(Buffer.from([0x01]));
await connection.write(Buffer.from([0x02]));
await connection.write(Buffer.from([0x03]));

// More efficient
await connection.write(Buffer.from([0x01, 0x02, 0x03]));
```

**2. Use Connection Pooling**

Reuse connections instead of creating new ones:

```typescript
const pool = new ConnectionPool(host, port, 10);
// Connections are reused automatically
```

**3. Enable TCP Keepalive**

Prevents connection drops during idle periods:

```typescript
const tcp = new TCPConnection({
  host: 'server.example.com',
  port: 4242,
  keepAlive: true,
  keepAliveDelay: 1000
});
```

### Resource Management

**1. Limit Maximum Connections**

```typescript
class LimitedServer {
  private maxClients = 100;
  private clients: Map<string, TCPConnection> = new Map();
  
  private handleNewClient(socket: net.Socket) {
    if (this.clients.size >= this.maxClients) {
      socket.end('Server full\n');
      socket.destroy();
      return;
    }
    
    // Accept client...
  }
}
```

**2. Implement Connection Timeouts**

```typescript
const connection = new TCPConnection({
  host: 'server.example.com',
  port: 4242,
  timeout: 10000  // 10 second timeout
});
```

**3. Clean Up Event Listeners**

```typescript
const dataHandler = (data: Buffer) => console.log(data);
connection.on('data', dataHandler);

// Later...
connection.removeListener('data', dataHandler);
```

## Error Handling

### Connection Errors

```typescript
try {
  await connection.open();
} catch (err) {
  if (err.message.includes('ENOENT')) {
    console.error('Device not found');
  } else if (err.message.includes('EACCES')) {
    console.error('Permission denied');
  } else if (err.message.includes('ECONNREFUSED')) {
    console.error('Connection refused');
  } else if (err.message.includes('timeout')) {
    console.error('Connection timeout');
  } else {
    console.error('Unknown error:', err);
  }
}
```

### Error Recovery

```typescript
class ResilientConnection {
  private connection: PhysicalConnection;
  private maxRetries = 5;
  private retryDelay = 5000;
  
  constructor(connection: PhysicalConnection) {
    this.connection = connection;
    
    this.connection.on('error', (err) => {
      console.error('Connection error:', err);
      this.handleError(err);
    });
    
    this.connection.on('disconnect', () => {
      this.attemptReconnect();
    });
  }
  
  private handleError(err: Error) {
    // Log error details
    console.error('Error details:', {
      message: err.message,
      stack: err.stack,
      time: new Date()
    });
    
    // Attempt recovery
    this.attemptReconnect();
  }
  
  private async attemptReconnect(retries = 0) {
    if (retries >= this.maxRetries) {
      console.error('Max retries exceeded');
      return;
    }
    
    console.log(`Reconnect attempt ${retries + 1}/${this.maxRetries}`);
    
    await new Promise(resolve => setTimeout(resolve, this.retryDelay));
    
    try {
      await this.connection.open();
      console.log('Reconnection successful');
    } catch (err) {
      console.error('Reconnection failed:', err);
      await this.attemptReconnect(retries + 1);
    }
  }
}
```

## Best Practices

### 1. Always Handle Events

```typescript
connection.on('error', (err) => {
  // Always handle errors
  console.error('Connection error:', err);
});

connection.on('disconnect', () => {
  // Always handle disconnects
  console.log('Disconnected');
});
```

### 2. Clean Up Resources

```typescript
async function useConnection() {
  const connection = new SerialConnection(config);
  
  try {
    await connection.open();
    // Use connection...
  } finally {
    await connection.close();
  }
}
```

### 3. Use Appropriate Timeouts

```typescript
// Short timeout for LAN
const lan = new TCPConnection({
  host: '192.168.1.100',
  port: 4242,
  timeout: 2000
});

// Long timeout for WAN
const wan = new TCPConnection({
  host: 'remote.example.com',
  port: 4242,
  timeout: 15000
});
```

### 4. Log Connection Events

```typescript
connection.on('connect', () => {
  console.log(`[${new Date().toISOString()}] Connected: ${connection.getDescription()}`);
});

connection.on('disconnect', () => {
  console.log(`[${new Date().toISOString()}] Disconnected: ${connection.getDescription()}`);
});
```

## Troubleshooting

### Serial Port Issues

**Problem**: `Error: ENOENT: no such file or directory`

**Solution**:
```bash
# List available serial ports
ls /dev/tty* | grep USB

# Check permissions
ls -la /dev/ttyUSB0

# Add user to dialout group (Linux)
sudo usermod -a -G dialout $USER
```

### TCP Connection Issues

**Problem**: `Error: ECONNREFUSED`

**Solution**:
```bash
# Check if server is listening
netstat -an | grep 4242

# Test with telnet
telnet localhost 4242
```

### BLE Issues

**Problem**: `Error: BLE not available`

**Solution**:
```bash
# Install noble
npm install @stoprocent/noble

# Linux: Check bluetooth
sudo systemctl status bluetooth

# Linux: Grant permissions
sudo setcap cap_net_raw+eip $(eval readlink -f `which node`)
```

## See Also

- [Serial Interface Reference](Interface_Serial_Reference.md)
- [TCP Interface Reference](Interface_TCP_Reference.md)
- [RNode Interface Reference](Interface_RNode_Reference.md)
- [Interface Base Reference](Interface_Base_Reference.md)

## References

- Source: [PhysicalConnection.ts](../src/interfaces/PhysicalConnection.ts)
- SerialPort: [https://serialport.io/](https://serialport.io/)
- Noble: [https://www.npmjs.com/package/@stoprocent/noble](https://www.npmjs.com/package/@stoprocent/noble)
