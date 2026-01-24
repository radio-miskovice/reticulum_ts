# Pipe Interface Reference

## Quick Start

### Basic Usage

```typescript
import { PipeInterface } from './interfaces/PipeInterface';

// Create a pipe interface
const iface = new PipeInterface({
  name: 'my_pipe',
  command: '/usr/local/bin/radio_control --mode packet'
});

// The interface will automatically initialize when added to Transport
// No manual open() call is needed
```

### Complete Example

```typescript
import { Transport } from './Transport';
import { PipeInterface } from './interfaces/PipeInterface';

// Configure interface
const config = {
  name: 'radio_pipe',
  command: '/usr/local/bin/radio_control --device /dev/ttyUSB0 --speed 115200',
  respawn_delay: 5
};

// Create interface
const pipeInterface = new PipeInterface(config);

// Add to transport (triggers automatic initialization)
Transport.getInstance().addInterface(pipeInterface);

// Interface is now operational - Transport will route packets through it
```

## Overview

The **PipeInterface** enables Reticulum to communicate with external programs through standard input/output pipes. This powerful integration mechanism allows Reticulum to leverage existing command-line tools, legacy software, and custom protocol handlers without requiring source code modifications or recompilation.

### Key Concepts

1. **Process Spawning**: The interface spawns configured external programs as child processes
2. **Pipe Communication**: Data flows bidirectionally through stdin/stdout pipes
3. **HDLC Framing**: All data is framed using HDLC protocol for reliable packet delimiting
4. **Auto-Respawning**: Crashed or terminated processes are automatically restarted
5. **Event-Driven I/O**: Non-blocking, event-driven parsing of stdout data streams

### When to Use PipeInterface

**Ideal Use Cases**:
- Integrating with legacy radio control software that uses stdin/stdout
- Wrapping command-line network tools (netcat, socat, ssh)
- Executing custom protocol translation programs
- Testing with network simulators
- Interfacing with hardware control software (GNU Radio, etc.)

**Not Recommended For**:
- Direct hardware control (use SerialInterface instead)
- High-performance networking (use TCPInterface instead)
- Simple file I/O (use LocalInterface instead)

## Architecture

### Component Overview

The PipeInterface consists of four main architectural layers:

1. **Interface Layer**: Manages interface state, configuration, and Transport integration
2. **Process Manager**: Controls subprocess lifecycle including spawning, monitoring, and respawning
3. **HDLC Encoder/Decoder**: Provides frame delimiting for data integrity over pipes
4. **Pipe I/O Handler**: Manages bidirectional stdin/stdout stream communication

### Data Flow

**Outgoing Path** (Reticulum → External Process):
```
Transport.inbound(packet)
    ↓
PipeInterface.processOutgoing(data)
    ↓
HDLC.escape(data) → [FLAG + escaped_data + FLAG]
    ↓
process.stdin.write(frame)
    ↓
External Process reads stdin
```

**Incoming Path** (External Process → Reticulum):
```
External Process writes stdout
    ↓
process.stdout.on('data', chunk)
    ↓
HDLC state machine parser
    ↓
Frame complete → Buffer.from(dataBuffer)
    ↓
PipeInterface.processIncoming(data)
    ↓
Transport.inbound(data, interface)
```

### HDLC Protocol

HDLC (High-Level Data Link Control) provides robust frame delimiting:

**Special Bytes**:
- `FLAG` (0x7E): Frame boundary marker
- `ESC` (0x7D): Escape sequence indicator
- `ESC_MASK` (0x20): XOR mask for escaping

**Frame Structure**:
```
[0x7E] [escaped data bytes...] [0x7E]
```

**Encoding Algorithm**:
```typescript
function escapeData(data: Buffer): Buffer {
  const output: number[] = [];
  for (const byte of data) {
    if (byte === HDLC.FLAG || byte === HDLC.ESC) {
      output.push(HDLC.ESC);
      output.push(byte ^ HDLC.ESC_MASK);
    } else {
      output.push(byte);
    }
  }
  return Buffer.from(output);
}
```

**Decoding State Machine**:
```typescript
let inFrame = false;
let escape = false;
const dataBuffer: number[] = [];

for (const byte of chunk) {
  if (inFrame && byte === HDLC.FLAG) {
    // End of frame
    inFrame = false;
    if (dataBuffer.length > 0) {
      processFrame(Buffer.from(dataBuffer));
      dataBuffer.length = 0;
    }
  } else if (byte === HDLC.FLAG) {
    // Start of frame
    inFrame = true;
    dataBuffer.length = 0;
    escape = false;
  } else if (inFrame) {
    if (byte === HDLC.ESC) {
      escape = true;
    } else {
      if (escape) {
        // Unescape byte
        if (byte === (HDLC.FLAG ^ HDLC.ESC_MASK)) {
          dataBuffer.push(HDLC.FLAG);
        } else if (byte === (HDLC.ESC ^ HDLC.ESC_MASK)) {
          dataBuffer.push(HDLC.ESC);
        }
        escape = false;
      } else {
        dataBuffer.push(byte);
      }
    }
  }
}
```

## API Documentation

### Class: PipeInterface

Main interface class that extends `Interface`.

#### Constructor

```typescript
constructor(config: ValidatedConfig)
```

Creates a new PipeInterface instance.

**Parameters**:
- `config.name` (string, required): Unique identifier for this interface
- `config.command` (string, required): Full command line to execute
- `config.respawn_delay` (number, optional): Seconds to wait before respawning (default: 5)

**Throws**:
- `Error`: If no command is specified

**Example**:
```typescript
const iface = new PipeInterface({
  name: 'my_pipe',
  command: '/usr/local/bin/program --arg1 value1',
  respawn_delay: 10
});
```

#### Properties

##### command

```typescript
command: string
```

Full command line to execute, including executable path and all arguments.

**Example**:
```typescript
iface.command = '/usr/bin/socat - TCP:192.168.1.100:4242';
```

##### pipeIsOpen

```typescript
pipeIsOpen: boolean
```

Flag indicating if the subprocess pipe is currently open and operational.

**States**:
- `true`: Subprocess running, pipes connected
- `false`: Subprocess not running or pipes closed

##### respawnDelay

```typescript
respawnDelay: number
```

Delay in milliseconds to wait before attempting to respawn crashed subprocess.

**Default**: 5000 (5 seconds)

**Example**:
```typescript
// Set 10 second respawn delay
iface.respawnDelay = 10000;
```

##### process

```typescript
process?: child_process.ChildProcess
```

Node.js ChildProcess object for the spawned subprocess. `undefined` when not spawned.

**Properties Available**:
- `process.pid`: Process ID
- `process.stdin`: Standard input stream
- `process.stdout`: Standard output stream
- `process.stderr`: Standard error stream
- `process.killed`: Boolean indicating if process was killed

##### shouldReconnect

```typescript
shouldReconnect: boolean
```

Controls automatic reconnection behavior. Set to `false` to disable respawning.

**Default**: `true`

**Example**:
```typescript
// Disable automatic respawning
iface.shouldReconnect = false;
```

##### online

```typescript
online: boolean
```

Inherited from `Interface`. Indicates if interface is currently online and operational.

#### Methods

##### performInitialization()

```typescript
protected async performInitialization(): Promise<void>
```

Performs asynchronous initialization by spawning the subprocess. Called automatically by Transport layer.

**Returns**: Promise that resolves when subprocess is spawned and pipes are configured

**Internal Implementation**:
1. Calls `openPipe()` to spawn subprocess
2. Waits 100ms for subprocess to initialize
3. Returns control to Transport

##### processIncoming()

```typescript
processIncoming(data: Buffer): void
```

Processes incoming data packet from subprocess. Updates receive byte counter and forwards to Transport.

**Parameters**:
- `data`: The received packet data (already HDLC-decoded)

**Example**:
```typescript
// Called automatically by stdout event handler
processIncoming(Buffer.from([0x01, 0x02, 0x03]));
```

##### processOutgoing()

```typescript
processOutgoing(data: Buffer): void
```

Processes outgoing data packet for transmission to subprocess. Frames data using HDLC and writes to stdin.

**Parameters**:
- `data`: The packet data to transmit

**Behavior**:
- Returns immediately if interface offline or stdin unavailable
- Frames data: `[FLAG] + escape(data) + [FLAG]`
- Writes framed data to subprocess stdin
- Updates transmit byte counter

**Example**:
```typescript
// Called automatically by Transport
iface.processOutgoing(Buffer.from([0x01, 0x02, 0x03]));
```

##### detach()

```typescript
detach(): void
```

Detaches the interface and terminates the subprocess. Disables automatic reconnection.

**Behavior**:
1. Sets `shouldReconnect = false`
2. Marks interface offline
3. Terminates subprocess with SIGTERM
4. Cleans up event handlers

**Example**:
```typescript
// Gracefully shut down interface
iface.detach();
```

#### Constants

##### MAX_CHUNK

```typescript
static readonly MAX_CHUNK = 0x8000
```

Maximum chunk size for data transmission (32 KB).

##### BITRATE_GUESS

```typescript
static readonly BITRATE_GUESS = 1000000
```

Estimated bitrate for pipe communication (1 Mbps).

##### DEFAULT_IFAC_SIZE

```typescript
static readonly DEFAULT_IFAC_SIZE = 8
```

Default interface size parameter in bytes.

### Private Methods

These methods are internal implementation details and should not be called directly.

#### openPipe()

```typescript
private openPipe(): void
```

Spawns the external subprocess and sets up pipe event handlers.

**Process**:
1. Parse command into executable and arguments
2. Spawn subprocess with piped stdio
3. Register error, exit, and close event handlers
4. Set `pipeIsOpen = true`

**Error Handling**:
- Logs spawn errors
- Marks interface offline on error
- Triggers reconnection on close event

#### configurePipe()

```typescript
private configurePipe(): void
```

Configures the pipe and sets up stdout event handlers after initialization delay.

**Process**:
1. Wait 10ms for subprocess initialization
2. Check if process is still alive
3. Remove existing event handlers
4. Set up HDLC state machine parser on stdout
5. Mark interface online

**Event Handlers**:
- `stdout.on('data')`: Parse HDLC frames
- `stdout.on('end')`: Handle EOF
- `stdout.on('error')`: Handle errors

#### reconnectPipe()

```typescript
private async reconnectPipe(): Promise<void>
```

Attempts to reconnect the pipe by respawning subprocess after delay.

**Algorithm**:
```
while (!online && attempts < 100 && shouldReconnect) {
  wait respawnDelay
  attempts++
  openPipe()
  if (pipeIsOpen) configurePipe()
}
```

**Behavior**:
- Prevents concurrent reconnection attempts
- Retries up to 100 times
- Logs reconnection progress
- Gives up after max attempts

## Usage Examples

### Example 1: Basic Radio Control Integration

Integrate with a legacy radio control program that uses stdin/stdout:

```typescript
import { PipeInterface } from './interfaces/PipeInterface';
import { Transport } from './Transport';

// Create interface for radio control software
const radioInterface = new PipeInterface({
  name: 'legacy_radio',
  command: '/usr/local/bin/radio_control --device /dev/ttyUSB0 --mode packet',
  respawn_delay: 5
});

// Add to transport
const transport = Transport.getInstance();
transport.addInterface(radioInterface);

// Interface automatically spawns subprocess and begins communication
// Reticulum packets are automatically framed and piped to stdin
// Radio program output on stdout is parsed and forwarded to Transport
```

### Example 2: Network Tool Wrapper

Use netcat or socat for network bridging:

```typescript
import { PipeInterface } from './interfaces/PipeInterface';

// Bridge to remote Reticulum instance via TCP using socat
const tcpBridge = new PipeInterface({
  name: 'tcp_bridge',
  command: 'socat - TCP:192.168.1.100:4242',
  respawn_delay: 10
});

// The socat process:
// - Reads Reticulum frames from stdin
// - Forwards to TCP connection
// - Reads from TCP connection
// - Writes to stdout (parsed by PipeInterface)
```

### Example 3: SSH Tunnel

Create an SSH tunnel for secure remote communication:

```typescript
import { PipeInterface } from './interfaces/PipeInterface';

// SSH tunnel with port forwarding
const sshTunnel = new PipeInterface({
  name: 'ssh_tunnel',
  command: 'ssh -N -L 4242:localhost:4242 user@remote.example.com',
  respawn_delay: 15
});

// SSH process maintains encrypted tunnel
// Reticulum data flows through tunnel transparently
// Longer respawn_delay allows network stabilization
```

### Example 4: Protocol Translation

Execute a custom protocol translation script:

```typescript
import { PipeInterface } from './interfaces/PipeInterface';

// Python script that translates between Reticulum and AX.25
const ax25Bridge = new PipeInterface({
  name: 'ax25_bridge',
  command: 'python3 /opt/reticulum/ax25_translator.py --callsign KC0ABC',
  respawn_delay: 3
});

// Python script:
// - Reads HDLC-framed Reticulum packets from stdin
// - Converts to AX.25 protocol
// - Transmits via AX.25 interface
// - Receives AX.25 frames
// - Converts to Reticulum format
// - Writes HDLC-framed packets to stdout
```

### Example 5: GNU Radio Integration

Interface with GNU Radio flowgraph:

```typescript
import { PipeInterface } from './interfaces/PipeInterface';

// GNU Radio modem flowgraph
const gnuradioModem = new PipeInterface({
  name: 'gnuradio_modem',
  command: 'python3 /opt/gnuradio/reticulum_modem.py',
  respawn_delay: 5
});

// GNU Radio flowgraph:
// - Reads packets from stdin
// - Modulates to RF signal
// - Transmits via SDR
// - Receives RF signal
// - Demodulates and writes packets to stdout
```

### Example 6: Test Network Simulator

Create a network simulator for testing:

```typescript
import { PipeInterface } from './interfaces/PipeInterface';

// Network simulator with configurable characteristics
const simulator = new PipeInterface({
  name: 'network_sim',
  command: 'node test/network_simulator.js --latency 50 --jitter 10 --loss 0.01',
  respawn_delay: 1
});

// Simulator injects:
// - Artificial latency (50ms ±10ms jitter)
// - Packet loss (1%)
// - Out-of-order delivery (optional)
// Useful for testing Transport layer resilience
```

### Example 7: Logging Wrapper

Wrap another interface with logging:

```typescript
import { PipeInterface } from './interfaces/PipeInterface';

// Wrapper script that logs all traffic
const loggedInterface = new PipeInterface({
  name: 'logged_serial',
  command: '/usr/local/bin/serial_logger.sh /dev/ttyUSB0 115200',
  respawn_delay: 5
});

// Bash script: serial_logger.sh
// #!/bin/bash
// PORT=$1
// SPEED=$2
// stty -F $PORT $SPEED raw -echo
// tee >(logger -t reticulum-rx) < $PORT | tee >(logger -t reticulum-tx)
```

### Example 8: Multi-Stage Processing Pipeline

Chain multiple processing stages:

```typescript
import { PipeInterface } from './interfaces/PipeInterface';

// Complex processing pipeline
const pipeline = new PipeInterface({
  name: 'pipeline',
  command: '/usr/local/bin/reticulum_pipeline.sh',
  respawn_delay: 5
});

// Bash script: reticulum_pipeline.sh
// #!/bin/bash
// # Read from stdin → encrypt → compress → forward to radio
// openssl enc -aes-256-cbc -pass pass:secret | \
//   gzip -c | \
//   /usr/local/bin/radio_tx
```

### Example 9: Dynamic Configuration

Create interface with dynamic configuration:

```typescript
import { PipeInterface } from './interfaces/PipeInterface';
import * as fs from 'fs';

// Generate wrapper script with current config
const generateConfig = (device: string, speed: number): string => {
  const script = `#!/bin/bash
stty -F ${device} ${speed} raw -echo
cat < ${device} &
cat > ${device}
wait
`;
  fs.writeFileSync('/tmp/serial_wrapper.sh', script);
  fs.chmodSync('/tmp/serial_wrapper.sh', 0o755);
  return '/tmp/serial_wrapper.sh';
};

// Create interface with generated script
const command = generateConfig('/dev/ttyUSB0', 115200);
const dynamicInterface = new PipeInterface({
  name: 'dynamic_serial',
  command: command,
  respawn_delay: 5
});
```

### Example 10: Error Recovery Testing

Test error recovery with intentional failures:

```typescript
import { PipeInterface } from './interfaces/PipeInterface';

// Program that crashes periodically for testing
const flakyInterface = new PipeInterface({
  name: 'flaky_test',
  command: 'node test/flaky_program.js --crash-probability 0.1',
  respawn_delay: 2
});

// Monitor recovery
let restartCount = 0;
const originalOpen = flakyInterface['openPipe'];
flakyInterface['openPipe'] = function() {
  restartCount++;
  console.log(`Interface restarted ${restartCount} times`);
  return originalOpen.call(this);
};
```

## Performance Optimization

### Minimizing Latency

**1. Disable Output Buffering in Subprocess**

Many programs buffer stdout by default. Force unbuffered mode:

```python
# Python subprocess
import sys
import os
sys.stdout = os.fdopen(sys.stdout.fileno(), 'wb', 0)  # Unbuffered binary
```

```c
// C program
setvbuf(stdout, NULL, _IONBF, 0);  // No buffering
```

**2. Reduce Respawn Delay for Stable Programs**

```typescript
const iface = new PipeInterface({
  name: 'fast_respawn',
  command: '/usr/local/bin/stable_program',
  respawn_delay: 1  // Quick recovery
});
```

**3. Use Efficient External Programs**

- Compiled languages (C, Rust, Go) over interpreted (Python, Ruby)
- Minimize subprocess initialization time
- Avoid loading unnecessary libraries

### Maximizing Throughput

**1. Increase Pipe Buffer Size (Linux)**

```bash
# Increase pipe size to 1MB (requires kernel 2.6.35+)
fcntl(pipe_fd, F_SETPIPE_SZ, 1048576);
```

**2. Process Data in Chunks**

```python
# Python subprocess - read in chunks
import sys
while True:
    chunk = sys.stdin.buffer.read(4096)  # 4KB chunks
    if not chunk:
        break
    process_chunk(chunk)
    sys.stdout.buffer.write(output_chunk)
    sys.stdout.buffer.flush()
```

**3. Minimize HDLC Overhead**

HDLC overhead depends on data content:
- Best case: ~1.5% (no special bytes)
- Worst case: ~100% (all bytes are FLAG/ESC)
- Average: ~2-4%

To minimize overhead:
- Use compression before framing
- Avoid patterns with 0x7E or 0x7D bytes

### Resource Management

**1. Limit Number of Pipe Interfaces**

```typescript
// Recommended: <10 pipe interfaces per system
const MAX_PIPES = 10;
let pipeCount = 0;

function createPipeInterface(config) {
  if (pipeCount >= MAX_PIPES) {
    throw new Error('Too many pipe interfaces');
  }
  pipeCount++;
  return new PipeInterface(config);
}
```

**2. Monitor Process Resource Usage**

```typescript
import * as os from 'os';

// Check system resources before spawning
const loadAverage = os.loadavg()[0];
const freeMemory = os.freemem();

if (loadAverage > 10 || freeMemory < 100 * 1024 * 1024) {
  console.warn('System resources constrained, delaying spawn');
  // Increase respawn_delay dynamically
}
```

**3. Implement Backoff Strategy**

```typescript
class AdaptivePipeInterface extends PipeInterface {
  private consecutiveFails = 0;
  
  async reconnectPipe(): Promise<void> {
    // Exponential backoff
    const delay = Math.min(
      this.respawnDelay * Math.pow(2, this.consecutiveFails),
      60000  // Max 60 seconds
    );
    
    await new Promise(resolve => setTimeout(resolve, delay));
    
    try {
      this.openPipe();
      this.consecutiveFails = 0;  // Reset on success
    } catch (e) {
      this.consecutiveFails++;
      throw e;
    }
  }
}
```

## Error Handling

### Common Errors

#### 1. Command Not Found

**Error**: `Error: spawn ENOENT`

**Cause**: Executable not in PATH or doesn't exist

**Solutions**:
```typescript
// Use absolute path
command: '/usr/local/bin/program'  // ✓ Good

// Check if executable exists first
import * as fs from 'fs';
const execPath = '/usr/local/bin/program';
if (!fs.existsSync(execPath)) {
  throw new Error(`Executable not found: ${execPath}`);
}
```

#### 2. Permission Denied

**Error**: `Error: spawn EACCES`

**Cause**: Insufficient permissions to execute file

**Solutions**:
```bash
# Make executable
chmod +x /usr/local/bin/program

# Check permissions
ls -la /usr/local/bin/program
# Should show: -rwxr-xr-x
```

#### 3. Broken Pipe

**Error**: `Error writing to pipe: EPIPE`

**Cause**: Subprocess closed stdin before write completed

**Handling**:
```typescript
// Error is caught automatically
// Interface marks itself offline
// Reconnection logic triggers
// No manual intervention needed
```

#### 4. Process Crashes Immediately

**Symptom**: Rapid spawn/crash loop

**Debugging**:
```typescript
// Capture stderr
import * as child_process from 'child_process';

const proc = child_process.spawn('/usr/local/bin/program', args, {
  stdio: ['pipe', 'pipe', 'pipe']
});

proc.stderr.on('data', (data) => {
  console.error('Subprocess stderr:', data.toString());
});
```

**Solutions**:
- Check subprocess dependencies
- Verify configuration files exist
- Test command manually in terminal
- Increase respawn_delay to prevent resource exhaustion

#### 5. HDLC Framing Errors

**Error**: `Error parsing HDLC data: Invalid frame structure`

**Cause**: Subprocess writing non-HDLC data to stdout

**Debugging**:
```bash
# Test subprocess output format
/usr/local/bin/program | xxd | head
# Should show: 7e [data bytes] 7e
```

**Solutions**:
- Ensure subprocess implements HDLC framing correctly
- Redirect non-HDLC output to stderr
- Use wrapper script to filter output

### Error Recovery Strategies

#### Automatic Recovery

The PipeInterface implements automatic recovery for common failures:

```typescript
// Automatic recovery flow
process.on('close', (code, signal) => {
  if (shouldReconnect && !isReconnecting) {
    reconnectPipe();  // Automatic respawn after delay
  }
});
```

#### Manual Intervention

For persistent failures, implement manual recovery:

```typescript
class RobustPipeInterface extends PipeInterface {
  private maxConsecutiveFails = 5;
  private failCount = 0;
  
  async reconnectPipe(): Promise<void> {
    try {
      await super.reconnectPipe();
      this.failCount = 0;  // Reset on success
    } catch (e) {
      this.failCount++;
      
      if (this.failCount >= this.maxConsecutiveFails) {
        // Alert administrator
        console.error(`Interface ${this.name} failed ${this.failCount} times`);
        // Disable automatic reconnection
        this.shouldReconnect = false;
        // Send notification
        this.notifyAdmin(e);
      }
      
      throw e;
    }
  }
  
  private notifyAdmin(error: Error): void {
    // Send email, log to monitoring system, etc.
  }
}
```

#### Circuit Breaker Pattern

Prevent cascade failures:

```typescript
class CircuitBreakerPipe extends PipeInterface {
  private circuitOpen = false;
  private failureThreshold = 3;
  private resetTimeout = 60000;  // 1 minute
  private failures = 0;
  
  processOutgoing(data: Buffer): void {
    if (this.circuitOpen) {
      console.warn('Circuit breaker open, dropping packet');
      return;  // Drop packet instead of attempting send
    }
    
    try {
      super.processOutgoing(data);
      this.failures = 0;  // Reset on success
    } catch (e) {
      this.failures++;
      
      if (this.failures >= this.failureThreshold) {
        this.openCircuit();
      }
      
      throw e;
    }
  }
  
  private openCircuit(): void {
    this.circuitOpen = true;
    console.error(`Circuit breaker opened for ${this.name}`);
    
    // Attempt to close circuit after timeout
    setTimeout(() => {
      this.circuitOpen = false;
      this.failures = 0;
      console.log(`Circuit breaker reset for ${this.name}`);
    }, this.resetTimeout);
  }
}
```

## Integration Guide

### Integration with Transport Layer

The PipeInterface integrates seamlessly with Reticulum's Transport layer:

```typescript
import { Transport } from './Transport';
import { PipeInterface } from './interfaces/PipeInterface';

// Create and configure interface
const pipeIface = new PipeInterface({
  name: 'my_pipe',
  command: '/usr/local/bin/program'
});

// Add to Transport
const transport = Transport.getInstance();
transport.addInterface(pipeIface);

// Transport automatically:
// 1. Calls performInitialization() to spawn subprocess
// 2. Routes appropriate packets to interface via processOutgoing()
// 3. Receives packets via processIncoming()
// 4. Manages interface lifecycle
```

### Multi-Interface Configurations

Combine PipeInterface with other interface types:

```typescript
import { Transport } from './Transport';
import { PipeInterface } from './interfaces/PipeInterface';
import { TCPClientInterface } from './interfaces/TCPInterface';
import { SerialInterface } from './interfaces/SerialInterface';

const transport = Transport.getInstance();

// Local radio via pipe wrapper
const radio = new PipeInterface({
  name: 'radio',
  command: '/usr/local/bin/radio_control --device /dev/ttyUSB0'
});
transport.addInterface(radio);

// Internet backbone via TCP
const backbone = new TCPClientInterface({
  name: 'backbone',
  target_host: 'backbone.reticulum.network',
  target_port: 4242
});
transport.addInterface(backbone);

// Direct serial device
const rnode = new SerialInterface({
  name: 'rnode',
  port: '/dev/ttyUSB1',
  speed: 115200
});
transport.addInterface(rnode);

// Transport automatically routes packets across all interfaces
```

### Creating Wrapper Scripts

For complex subprocess configurations, use wrapper scripts:

**serial_wrapper.sh**:
```bash
#!/bin/bash
# Serial port wrapper with error handling and logging

DEVICE="/dev/ttyUSB0"
SPEED="115200"
LOGFILE="/var/log/reticulum_serial.log"

# Configure serial port
stty -F $DEVICE $SPEED raw -echo -echoe -echok

# Set up error handling
trap 'echo "$(date): Serial wrapper terminated" >> $LOGFILE; exit' INT TERM

# Log startup
echo "$(date): Starting serial wrapper for $DEVICE at $SPEED" >> $LOGFILE

# Bidirectional pipe with error recovery
while true; do
  (cat < $DEVICE 2>> $LOGFILE &)
  cat > $DEVICE 2>> $LOGFILE
  
  # If we get here, something failed
  echo "$(date): Serial pipe broken, restarting in 1 second" >> $LOGFILE
  sleep 1
done
```

**Usage**:
```typescript
const iface = new PipeInterface({
  name: 'wrapped_serial',
  command: '/usr/local/bin/serial_wrapper.sh',
  respawn_delay: 5
});
```

### Subprocess Implementation Guidelines

When implementing subprocess programs for PipeInterface:

**1. HDLC Framing Requirements**

```python
# Python example
import sys

HDLC_FLAG = 0x7E
HDLC_ESC = 0x7D
HDLC_ESC_MASK = 0x20

def escape_byte(byte):
    """Escape special HDLC bytes"""
    if byte == HDLC_FLAG or byte == HDLC_ESC:
        return bytes([HDLC_ESC, byte ^ HDLC_ESC_MASK])
    return bytes([byte])

def write_frame(data):
    """Write HDLC-framed data to stdout"""
    sys.stdout.buffer.write(bytes([HDLC_FLAG]))
    for byte in data:
        sys.stdout.buffer.write(escape_byte(byte))
    sys.stdout.buffer.write(bytes([HDLC_FLAG]))
    sys.stdout.buffer.flush()  # Important!

def read_frame():
    """Read HDLC-framed data from stdin"""
    in_frame = False
    escape = False
    frame_data = bytearray()
    
    while True:
        byte = sys.stdin.buffer.read(1)
        if not byte:
            break
            
        byte = byte[0]
        
        if byte == HDLC_FLAG:
            if in_frame and len(frame_data) > 0:
                return bytes(frame_data)
            else:
                in_frame = True
                frame_data = bytearray()
                escape = False
        elif in_frame:
            if byte == HDLC_ESC:
                escape = True
            else:
                if escape:
                    if byte == (HDLC_FLAG ^ HDLC_ESC_MASK):
                        frame_data.append(HDLC_FLAG)
                    elif byte == (HDLC_ESC ^ HDLC_ESC_MASK):
                        frame_data.append(HDLC_ESC)
                    escape = False
                else:
                    frame_data.append(byte)
    
    return None

# Main loop
while True:
    frame = read_frame()
    if frame is None:
        break
    
    # Process frame
    result = process_data(frame)
    
    # Write result
    write_frame(result)
```

**2. Output Buffering**

Always disable output buffering:

```python
# Python
sys.stdout = os.fdopen(sys.stdout.fileno(), 'wb', 0)
```

```c
// C
setvbuf(stdout, NULL, _IONBF, 0);
```

```javascript
// Node.js subprocess - already unbuffered by default
```

**3. Error Handling**

Redirect errors to stderr, not stdout:

```python
import sys

try:
    # Processing
    result = process_data(frame)
except Exception as e:
    # Log to stderr
    print(f"Error: {e}", file=sys.stderr)
    sys.stderr.flush()
    # Don't write to stdout - would corrupt HDLC stream
```

**4. Signal Handling**

Handle graceful shutdown:

```python
import signal
import sys

def signal_handler(sig, frame):
    print("Shutting down gracefully", file=sys.stderr)
    cleanup_resources()
    sys.exit(0)

signal.signal(signal.SIGTERM, signal_handler)
signal.signal(signal.SIGINT, signal_handler)
```

## Best Practices

### Configuration Management

**1. Use Absolute Paths**

```typescript
// Good: Explicit, unambiguous
command: '/usr/local/bin/program'

// Risky: Depends on PATH environment
command: 'program'
```

**2. Separate Configuration from Code**

```typescript
import * as config from './config.json';

const iface = new PipeInterface({
  name: config.interfaces.pipe.name,
  command: config.interfaces.pipe.command,
  respawn_delay: config.interfaces.pipe.respawn_delay
});
```

**3. Environment-Specific Configuration**

```typescript
const isDevelopment = process.env.NODE_ENV === 'development';

const command = isDevelopment
  ? 'node test/mock_program.js'  // Mock for testing
  : '/usr/local/bin/production_program';

const iface = new PipeInterface({
  name: 'env_aware',
  command: command
});
```

### Monitoring and Logging

**1. Track Respawn Events**

```typescript
class MonitoredPipeInterface extends PipeInterface {
  private respawnCount = 0;
  private lastRespawn?: Date;
  
  async reconnectPipe(): Promise<void> {
    this.respawnCount++;
    this.lastRespawn = new Date();
    
    console.log(`[${this.name}] Respawn #${this.respawnCount} at ${this.lastRespawn}`);
    
    await super.reconnectPipe();
  }
  
  getStats() {
    return {
      respawnCount: this.respawnCount,
      lastRespawn: this.lastRespawn,
      isOnline: this.online
    };
  }
}
```

**2. Implement Health Checks**

```typescript
class HealthCheckPipeInterface extends PipeInterface {
  private lastDataReceived?: Date;
  private healthCheckInterval = 30000;  // 30 seconds
  
  constructor(config) {
    super(config);
    this.startHealthCheck();
  }
  
  processIncoming(data: Buffer): void {
    this.lastDataReceived = new Date();
    super.processIncoming(data);
  }
  
  private startHealthCheck(): void {
    setInterval(() => {
      if (this.lastDataReceived) {
        const timeSinceData = Date.now() - this.lastDataReceived.getTime();
        
        if (timeSinceData > this.healthCheckInterval * 2) {
          console.warn(`[${this.name}] No data for ${timeSinceData}ms`);
          // Consider interface unhealthy
          this.handleUnhealthy();
        }
      }
    }, this.healthCheckInterval);
  }
  
  private handleUnhealthy(): void {
    // Force reconnection
    if (this.process) {
      this.process.kill();
    }
  }
}
```

**3. Metrics Collection**

```typescript
interface PipeMetrics {
  bytesTransmitted: number;
  bytesReceived: number;
  framesTransmitted: number;
  framesReceived: number;
  respawnEvents: number;
  errors: number;
}

class MetricsPipeInterface extends PipeInterface {
  private metrics: PipeMetrics = {
    bytesTransmitted: 0,
    bytesReceived: 0,
    framesTransmitted: 0,
    framesReceived: 0,
    respawnEvents: 0,
    errors: 0
  };
  
  processOutgoing(data: Buffer): void {
    this.metrics.framesTransmitted++;
    this.metrics.bytesTransmitted += data.length;
    super.processOutgoing(data);
  }
  
  processIncoming(data: Buffer): void {
    this.metrics.framesReceived++;
    this.metrics.bytesReceived += data.length;
    super.processIncoming(data);
  }
  
  getMetrics(): PipeMetrics {
    return { ...this.metrics };
  }
  
  resetMetrics(): void {
    this.metrics = {
      bytesTransmitted: 0,
      bytesReceived: 0,
      framesTransmitted: 0,
      framesReceived: 0,
      respawnEvents: 0,
      errors: 0
    };
  }
}
```

### Testing Strategies

**1. Unit Testing with Mock Subprocess**

```typescript
import { PipeInterface } from './PipeInterface';
import * as child_process from 'child_process';

jest.mock('child_process');

describe('PipeInterface', () => {
  it('should spawn subprocess with correct command', async () => {
    const mockSpawn = jest.spyOn(child_process, 'spawn');
    
    const iface = new PipeInterface({
      name: 'test',
      command: '/usr/bin/test --arg1 value1'
    });
    
    await iface['performInitialization']();
    
    expect(mockSpawn).toHaveBeenCalledWith(
      '/usr/bin/test',
      ['--arg1', 'value1'],
      expect.any(Object)
    );
  });
});
```

**2. Integration Testing**

```typescript
describe('PipeInterface Integration', () => {
  it('should communicate bidirectionally', async () => {
    // Create echo subprocess for testing
    const iface = new PipeInterface({
      name: 'echo_test',
      command: 'node test/echo_subprocess.js'
    });
    
    await iface['performInitialization']();
    
    // Wait for subprocess to be ready
    await new Promise(resolve => setTimeout(resolve, 100));
    
    // Send data
    const testData = Buffer.from([0x01, 0x02, 0x03]);
    let receivedData: Buffer | undefined;
    
    iface.processIncoming = (data: Buffer) => {
      receivedData = data;
    };
    
    iface.processOutgoing(testData);
    
    // Wait for echo
    await new Promise(resolve => setTimeout(resolve, 100));
    
    expect(receivedData).toEqual(testData);
    
    iface.detach();
  });
});
```

**3. Error Recovery Testing**

```typescript
describe('PipeInterface Error Recovery', () => {
  it('should respawn after subprocess crash', async () => {
    const iface = new PipeInterface({
      name: 'crash_test',
      command: 'node test/crashing_subprocess.js',
      respawn_delay: 1
    });
    
    await iface['performInitialization']();
    
    expect(iface.online).toBe(true);
    
    // Kill subprocess
    iface.process?.kill();
    
    // Wait for close event
    await new Promise(resolve => setTimeout(resolve, 100));
    expect(iface.online).toBe(false);
    
    // Wait for respawn
    await new Promise(resolve => setTimeout(resolve, 1500));
    expect(iface.online).toBe(true);
    
    iface.detach();
  });
});
```

## Troubleshooting

### Diagnostic Commands

**Check if subprocess is running**:
```bash
ps aux | grep [p]rogram_name
```

**Monitor subprocess output**:
```bash
# Run command manually
/usr/local/bin/program | xxd
# Should see HDLC frames: 7e [data] 7e
```

**Test HDLC framing**:
```bash
# Send test frame
echo -ne '\x7E\x01\x02\x03\x7E' | /usr/local/bin/program | xxd
```

**Check file descriptors**:
```bash
# Count open file descriptors
lsof -p $(pgrep -f reticulum-ts) | wc -l
```

### Common Issues

**Issue**: Interface starts but no data flows

**Debugging**:
1. Check subprocess buffering (should be unbuffered)
2. Verify HDLC framing in subprocess output
3. Test subprocess manually with sample data
4. Check for deadlocks (subprocess waiting for input)

**Issue**: High CPU usage

**Debugging**:
1. Check for infinite loops in HDLC parser
2. Monitor subprocess CPU usage separately
3. Look for excessive logging
4. Profile with Node.js profiler

**Issue**: Memory leaks

**Debugging**:
1. Monitor Node.js heap usage
2. Check for event listener leaks
3. Verify subprocess cleanup on detach
4. Use heapdump for analysis

### Debug Logging

Enable verbose logging:

```typescript
import { rnsLog, LogLevel, setLogLevel } from './RNS';

// Enable debug logging
setLogLevel(LogLevel.VERBOSE);

// Now all PipeInterface operations are logged
const iface = new PipeInterface({
  name: 'debug_pipe',
  command: '/usr/local/bin/program'
});
```

## See Also

- [Interface Base Reference](Interface_Base_Reference.md) - Base interface functionality
- [Serial Interface Reference](Interface_Serial_Reference.md) - Direct serial communication
- [TCP Interface Reference](Interface_TCP_Reference.md) - Network socket communication
- [Transport Layer](Transport_Reference.md) - Packet routing and interface management
- [HDLC Protocol](https://en.wikipedia.org/wiki/High-Level_Data_Link_Control) - Frame protocol specification
- [Node.js Child Process](https://nodejs.org/api/child_process.html) - Subprocess API documentation
- [Node.js Streams](https://nodejs.org/api/stream.html) - Stream API documentation

## References

- Source Code: [PipeInterface.ts](../src/interfaces/PipeInterface.ts)
- Reticulum Protocol: [Reticulum Documentation](https://reticulum.network)
- Python Reference: [Reticulum Python Implementation](https://github.com/markqvist/Reticulum)
