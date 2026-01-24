# Pipe Interface Summary

## Overview

The **PipeInterface** provides seamless integration between Reticulum and external programs through standard input/output pipes. It spawns child processes and communicates with them by piping HDLC-framed Reticulum packets through their stdin and stdout streams. This enables Reticulum to leverage existing command-line tools, legacy radio control software, and custom protocol handlers without requiring code modifications.

## Key Features

- **Process Management**: Automatic spawning and lifecycle management of external programs
- **Auto-Respawning**: Crashed or terminated processes are automatically restarted
- **HDLC Framing**: Robust frame delimiting ensures data integrity over pipes
- **Bidirectional Communication**: Full-duplex stdin/stdout pipe communication
- **Flexible Integration**: Works with any program that can read/write stdin/stdout
- **Error Recovery**: Graceful handling of process crashes with configurable retry delays

## Architecture

![Pipe Interface Architecture](Interfaces/pipe_architecture.png)

The PipeInterface acts as a bridge between Reticulum's Transport layer and external processes. The architecture consists of four main components:

1. **Interface Layer**: Manages interface state and Transport integration
2. **Process Manager**: Controls subprocess lifecycle (spawn, monitor, respawn)
3. **HDLC Encoder/Decoder**: Frames outgoing data and parses incoming streams
4. **Pipe I/O Handler**: Manages stdin/stdout stream communication

### Data Flow

![Pipe Data Flow](Interfaces/pipe_data_flow.png)

**Outgoing Path**:
```
Transport → processOutgoing() → HDLC.escape() → stdin pipe → External Process
```

**Incoming Path**:
```
External Process → stdout pipe → HDLC parser → processIncoming() → Transport
```

## Core Classes

### PipeInterface

Main interface class that extends the base `Interface` class.

**Key Properties**:
- `command`: Full command line to execute (executable + arguments)
- `pipeIsOpen`: Boolean flag indicating pipe operational status
- `respawnDelay`: Milliseconds to wait before respawning crashed process
- `process`: Node.js ChildProcess object for subprocess management
- `shouldReconnect`: Controls automatic reconnection behavior

**Key Methods**:
- `constructor(config)`: Initialize interface with command configuration
- `performInitialization()`: Spawn subprocess and set up pipes
- `processIncoming(data)`: Handle data received from subprocess
- `processOutgoing(data)`: Send HDLC-framed data to subprocess
- `detach()`: Terminate subprocess and clean up resources

**Constants**:
- `MAX_CHUNK`: 0x8000 (32KB) - Maximum data chunk size
- `BITRATE_GUESS`: 1,000,000 bps (1 Mbps) - Estimated pipe throughput
- `DEFAULT_IFAC_SIZE`: 8 bytes - Default interface size parameter

## Lifecycle Phases

### 1. Initialization Phase
```
constructor() → performInitialization() → openPipe() → configurePipe()
```

The interface parses the command configuration, spawns the subprocess with piped stdio streams, and sets up event handlers for error, exit, and close events.

### 2. Operational Phase
```
[online = true] ← stdout data → HDLC parse → processIncoming()
[stdin write] ← HDLC frame ← processOutgoing() ← Transport
```

During normal operation, the interface maintains bidirectional communication with the subprocess through HDLC-framed pipes.

### 3. Error/Exit Phase
```
Process crash/exit → close event → reconnectPipe() → wait respawnDelay → openPipe()
```

When the subprocess terminates unexpectedly, the interface waits for the configured delay period and automatically attempts to respawn the process.

### 4. Shutdown Phase
```
detach() → shouldReconnect = false → process.kill(SIGTERM) → cleanup
```

During graceful shutdown, automatic reconnection is disabled and the subprocess receives a SIGTERM signal.

## HDLC Frame Protocol

The PipeInterface uses HDLC (High-Level Data Link Control) framing to delimit packets and ensure data integrity:

**Frame Structure**:
```
[FLAG] [escaped data bytes] [FLAG]
```

**Special Bytes**:
- `FLAG` (0x7E): Frame boundary marker
- `ESC` (0x7D): Escape sequence indicator
- `ESC_MASK` (0x20): XOR mask for escaping

**Encoding Process**:
```javascript
// Escape special bytes in data
if (byte === FLAG || byte === ESC) {
  output.push(ESC);
  output.push(byte ^ ESC_MASK);
} else {
  output.push(byte);
}
```

**Decoding Process**:
```javascript
// State machine parser
if (byte === FLAG) {
  if (inFrame) endFrame(); // Second FLAG = end
  else startFrame();        // First FLAG = start
} else if (byte === ESC) {
  escape = true;            // Next byte is escaped
} else if (escape) {
  actualByte = byte ^ ESC_MASK;
  escape = false;
}
```

## Use Cases

### 1. Legacy Radio Control Software

Wrap existing radio control programs that communicate via stdin/stdout:

```typescript
const radioInterface = new PipeInterface({
  name: 'legacy_radio',
  command: '/usr/local/bin/radio_control --mode packet --port /dev/ttyUSB0',
  respawn_delay: 5
});
```

**Advantages**:
- No modifications required to existing software
- Maintains separate process isolation
- Easy debugging with command-line tools

### 2. Custom Protocol Handlers

Execute custom protocol translation programs:

```typescript
const protocolBridge = new PipeInterface({
  name: 'protocol_bridge',
  command: 'python3 /opt/reticulum/ax25_bridge.py',
  respawn_delay: 3
});
```

**Use Case**: Translate between Reticulum frames and AX.25 packets for amateur radio integration.

### 3. Network Tool Integration

Leverage command-line network utilities:

```typescript
const tunnelInterface = new PipeInterface({
  name: 'ssh_tunnel',
  command: 'ssh -N -L 4242:localhost:4242 user@remote.host',
  respawn_delay: 10
});
```

**Use Case**: Create SSH tunnels or integrate with netcat, socat, or other network tools.

### 4. Testing and Simulation

Create virtual network endpoints for testing:

```typescript
const testInterface = new PipeInterface({
  name: 'test_pipe',
  command: 'node test/network_simulator.js --latency 50 --packet-loss 0.01',
  respawn_delay: 1
});
```

**Advantages**:
- Inject artificial network conditions
- Simulate various transport scenarios
- Reproducible test environments

### 5. Hardware Control Integration

Interface with hardware control software:

```typescript
const gnuradioInterface = new PipeInterface({
  name: 'gnuradio_modem',
  command: '/usr/local/bin/gnuradio-companion --run modem_flowgraph.py',
  respawn_delay: 5
});
```

**Use Case**: Integrate with GNU Radio flowgraphs or other SDR control software.

## Performance Characteristics

### Throughput

- **Estimated Bitrate**: 1 Mbps (configurable via `BITRATE_GUESS`)
- **Maximum Chunk Size**: 32 KB per write operation
- **Hardware MTU**: 1064 bytes (typical Reticulum packet size + overhead)
- **Actual Throughput**: Depends on external process performance and system pipes

### Latency

- **Process Spawn Time**: ~10-100ms (depends on program complexity)
- **Pipe Write Latency**: ~1-5ms (kernel pipe buffers)
- **HDLC Overhead**: ~2-4% (worst case with many special bytes)
- **Event Loop Delay**: <1ms (Node.js event-driven I/O)

### Resource Usage

- **Memory**: ~5-20 MB per interface (subprocess dependent)
- **CPU**: Minimal overhead (~1-2% per interface during idle)
- **File Descriptors**: 3 per interface (stdin, stdout, stderr)
- **Process Count**: 1 additional process per interface

### Scalability

- **Maximum Concurrent Interfaces**: Limited by OS process limits (~1000+)
- **Frame Processing**: Event-driven, non-blocking I/O
- **Buffer Management**: Automatic back-pressure via Node.js streams
- **Error Recovery**: Exponential backoff prevents resource exhaustion

## Configuration

### Required Parameters

**`command`** (string): Full command line to execute, including all arguments.

```typescript
{
  name: 'my_pipe',
  command: '/usr/bin/program --arg1 value1 --arg2 value2'
}
```

**Important Notes**:
- Command parsing is space-delimited (does not handle complex quoting)
- For commands with quoted arguments, use a shell wrapper script
- Executable must be in PATH or specified as absolute path

### Optional Parameters

**`respawn_delay`** (number): Seconds to wait before respawning crashed process.

```typescript
{
  name: 'my_pipe',
  command: '/usr/bin/program',
  respawn_delay: 5  // Default: 5 seconds
}
```

**Guidelines**:
- Lower values (1-3s): Quick recovery for stable programs
- Medium values (5-10s): Balance between recovery speed and system load
- Higher values (15-30s): Rate limiting for frequently crashing programs

### Configuration Examples

#### Basic Configuration

```typescript
const iface = new PipeInterface({
  name: 'simple_pipe',
  command: '/usr/local/bin/radio_control'
});
```

#### Advanced Configuration

```typescript
const iface = new PipeInterface({
  name: 'advanced_pipe',
  command: 'python3 /opt/scripts/protocol_bridge.py --verbose --buffer-size 4096',
  respawn_delay: 10
});
```

#### Shell Command (via wrapper)

```bash
#!/bin/bash
# /usr/local/bin/complex_command.sh
exec myprogram --option="value with spaces" --flag
```

```typescript
const iface = new PipeInterface({
  name: 'complex_pipe',
  command: '/usr/local/bin/complex_command.sh'
});
```

## Error Handling

### Process Spawn Errors

**Scenario**: Executable not found or insufficient permissions

```
Error: spawn ENOENT
```

**Resolution**:
- Verify executable exists and is in PATH
- Check file permissions (execute bit set)
- Use absolute paths for non-standard locations

### Process Crash Recovery

**Scenario**: Subprocess exits unexpectedly (segfault, uncaught exception)

```
Subprocess exited on PipeInterface[my_pipe] with code 1 signal null
Attempting to respawn subprocess...
```

**Automatic Recovery**:
1. Wait `respawn_delay` milliseconds
2. Attempt to spawn subprocess again
3. Retry up to 100 times
4. Log error if max attempts exceeded

### HDLC Parsing Errors

**Scenario**: Corrupted or invalid frame data

```
Error parsing HDLC data: Invalid frame structure
```

**Recovery**:
- Interface automatically resets parser state
- Waits for next FLAG byte to start new frame
- Corrupted frame is discarded, no impact on subsequent frames

### Pipe Write Errors

**Scenario**: Subprocess stdin closed or write fails

```
Error writing to pipe: EPIPE (Broken pipe)
```

**Recovery**:
- Interface marks itself offline
- Automatic reconnection triggers
- Subprocess respawns after delay

## Best Practices

### Command Design

1. **Use Absolute Paths**: Avoid PATH ambiguity
   ```typescript
   command: '/usr/local/bin/program'  // Good
   command: 'program'                 // Risky
   ```

2. **Wrapper Scripts**: For complex commands with quoting
   ```bash
   #!/bin/bash
   exec /path/to/program --arg="complex value"
   ```

3. **Error Output**: Redirect stderr to log file for debugging
   ```bash
   #!/bin/bash
   exec /path/to/program 2>/var/log/program_errors.log
   ```

4. **Buffering**: Disable output buffering in subprocess
   ```python
   # Python subprocess
   import sys
   sys.stdout = os.fdopen(sys.stdout.fileno(), 'wb', 0)  # Unbuffered
   ```

### Respawn Configuration

1. **Stable Programs**: Short delay (1-3s)
   ```typescript
   respawn_delay: 2  // Quick recovery
   ```

2. **Network-Dependent**: Medium delay (5-10s)
   ```typescript
   respawn_delay: 7  // Allow network stabilization
   ```

3. **Resource-Intensive**: Longer delay (15-30s)
   ```typescript
   respawn_delay: 20  // Prevent resource exhaustion
   ```

### Resource Management

1. **Limit Concurrent Interfaces**: Monitor system resources
   ```typescript
   // Recommended: <10 pipe interfaces per system
   ```

2. **Monitor Process Count**: Check for zombie processes
   ```bash
   ps aux | grep [p]rogram_name
   ```

3. **Log Rotation**: Prevent disk space exhaustion
   ```bash
   # logrotate config for subprocess logs
   ```

### Debugging

1. **Test Command Manually**: Verify command works standalone
   ```bash
   /usr/local/bin/program --args < test_input.dat
   ```

2. **Check Subprocess Output**: Examine stderr for errors
   ```bash
   /usr/local/bin/program 2>&1 | tee debug.log
   ```

3. **Monitor Interface State**: Enable verbose logging
   ```typescript
   rnsLog('Pipe state: ' + JSON.stringify(iface), LogLevel.VERBOSE);
   ```

4. **Test HDLC Framing**: Verify frame structure
   ```javascript
   // Frame should be: [0x7E] [data] [0x7E]
   const frame = Buffer.concat([
     Buffer.from([0x7E]),
     HDLC.escape(data),
     Buffer.from([0x7E])
   ]);
   ```

## Security Considerations

### Command Injection

**Risk**: If command string contains user input, command injection is possible

```typescript
// DANGEROUS - never do this
const command = `/usr/bin/program --file ${userInput}`;
```

**Mitigation**:
- Never construct commands from untrusted input
- Use whitelist validation for allowed commands
- Consider using wrapper scripts with fixed arguments

### Process Isolation

**Current**: Subprocess inherits environment and permissions

**Recommendations**:
1. Run Reticulum with minimal privileges
2. Use dedicated user accounts for pipe subprocesses
3. Consider containerization (Docker, systemd-nspawn)
4. Apply AppArmor/SELinux policies

### Resource Limits

**Risk**: Runaway subprocess consumes system resources

**Mitigation**:
```bash
#!/bin/bash
# Wrapper with ulimit
ulimit -v 104857600  # 100MB virtual memory
ulimit -t 300        # 5 minute CPU time
exec /path/to/program
```

## Integration Guide

### With Serial Interfaces

PipeInterface can wrap serial communication programs:

```typescript
// Instead of direct serial
const serialIface = new SerialInterface({
  name: 'direct_serial',
  port: '/dev/ttyUSB0',
  speed: 115200
});

// Use pipe wrapper for additional processing
const pipeIface = new PipeInterface({
  name: 'wrapped_serial',
  command: '/usr/local/bin/serial_preprocessor /dev/ttyUSB0 115200'
});
```

### With Network Interfaces

Bridge network protocols via pipes:

```typescript
const tcpBridge = new PipeInterface({
  name: 'tcp_bridge',
  command: 'socat - TCP:192.168.1.100:4242'
});
```

### With RNode Interfaces

Wrap RNode communication for additional features:

```typescript
const rnodePipe = new PipeInterface({
  name: 'rnode_logger',
  command: '/usr/local/bin/rnode_wrapper --device /dev/ttyUSB0 --log'
});
```

## Comparison with Other Interfaces

| Feature | PipeInterface | SerialInterface | TCPClientInterface |
|---------|--------------|-----------------|-------------------|
| Transport | stdin/stdout pipes | Direct serial port | TCP socket |
| Process isolation | ✓ Separate process | ✗ In-process | ✗ In-process |
| Auto-respawn | ✓ Built-in | ✗ Manual | ✗ Manual |
| Flexibility | ✓ Any program | ✗ Serial only | ✗ TCP only |
| Performance | ~1 Mbps | Up to device speed | Up to network speed |
| Complexity | Medium | Low | Low |
| Use case | Tool integration | Hardware control | Network communication |

## Troubleshooting

### Interface Won't Start

**Symptom**: `Subprocess died before configuration completed`

**Possible Causes**:
1. Command not found
2. Insufficient permissions
3. Missing dependencies

**Debugging**:
```bash
# Test command manually
/usr/local/bin/program --args

# Check exit code
echo $?

# Check permissions
ls -la /usr/local/bin/program
```

### Constant Respawning

**Symptom**: Interface repeatedly spawns and crashes

**Possible Causes**:
1. Configuration error in subprocess
2. Missing required files
3. Port/resource conflicts

**Resolution**:
1. Increase `respawn_delay` to prevent rapid spawning
2. Examine subprocess stderr output
3. Test command with sample data manually

### No Data Received

**Symptom**: Interface online but no data flows

**Possible Causes**:
1. Subprocess buffering output
2. HDLC framing mismatch
3. Process hung or deadlocked

**Debugging**:
```bash
# Test with echo
echo -ne '\x7E\x01\x02\x03\x7E' | /usr/local/bin/program

# Check subprocess status
ps aux | grep [p]rogram
```

### High CPU Usage

**Symptom**: Node.js process consuming excessive CPU

**Possible Causes**:
1. Subprocess generating excessive output
2. HDLC parser stuck in tight loop
3. Memory leak in subprocess

**Resolution**:
1. Monitor subprocess output rate
2. Add rate limiting to subprocess
3. Restart interface periodically

## See Also

- [Interface Base Reference](Interface_Base_Reference.md) - Base interface functionality
- [Serial Interface](Interface_Serial_Summary.md) - Direct serial communication
- [TCP Interface](Interface_TCP_Summary.md) - Network socket communication
- [RNode Interface](Interface_RNode_Summary.md) - RNode device integration
- [HDLC Protocol](https://en.wikipedia.org/wiki/High-Level_Data_Link_Control) - Frame protocol details

## References

- [Reticulum Documentation](../README.md)
- [Node.js Child Process](https://nodejs.org/api/child_process.html)
- [Node.js Streams](https://nodejs.org/api/stream.html)
- Source: [PipeInterface.ts](../src/interfaces/PipeInterface.ts)
