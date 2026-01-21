# I2P Interface Implementation Notes

## Overview

The TypeScript I2PInterface implementation differs significantly from the Python version in its approach to I2P tunnel management. While both achieve the same goal of providing anonymous networking through I2P, they use different architectural patterns.

## Key Architectural Differences

### 1. I2P Library vs. Raw SAM Protocol

**Python Implementation:**
- Uses the high-level `i2plib` Python library
- Provides `ClientTunnel` and `ServerTunnel` abstractions
- Manages asyncio event loops automatically
- Status checking via `tunnel.status` dictionary
- Rich exception hierarchy for error handling

**TypeScript Implementation:**
- Implements **raw SAM (Simple Anonymous Messaging) protocol**
- Direct socket communication with I2P daemon
- Manual command/response parsing
- Promise-based async/await patterns
- Generic error handling from SAM response codes

### 2. Event Loop Management

**Python:**
```python
asyncio.set_event_loop(asyncio.new_event_loop())
self.loop = asyncio.get_event_loop()
self.loop.run_forever()
```
- Dedicated event loop per I2PController
- `asyncio.run_coroutine_threadsafe()` for cross-thread execution
- Tasks can be cancelled via `asyncio.Task.all_tasks()`

**TypeScript:**
```typescript
async start(destinationPrivateKey?: string): Promise<void>
await this.connectToSAM()
await this.samHello()
await this.samSessionCreate(destinationPrivateKey)
```
- Native Node.js event loop
- Direct Promise/async-await patterns
- No separate event loop management needed

### 3. Destination Key Persistence

Both implementations now support persistent I2P destinations:

**Python:**
```python
# Old format: hash(hash(name))
i2p_dest_hash_of = RNS.Identity.full_hash(RNS.Identity.full_hash(owner.name.encode("utf-8")))

# New format: hash(hash(name) + hash(transport_identity))
i2p_dest_hash_nf = RNS.Identity.full_hash(
    RNS.Identity.full_hash(owner.name.encode("utf-8")) + 
    RNS.Identity.full_hash(RNS.Transport.identity.hash)
)
```

**TypeScript:**
```typescript
// Matches Python logic with old/new format support
private getDestinationKeyPath(interfaceName: string): string {
  const nameHash = Cryptography.fullHash(nameBuffer);
  const destHashOldFormat = Cryptography.fullHash(nameHash);
  // Check for old format first, fall back to new format
  if (Transport.identity) {
    const combinedHash = Buffer.concat([nameHash, Cryptography.fullHash(transportIdentityHash)]);
    const destHashNewFormat = Cryptography.fullHash(combinedHash);
  }
}
```

### 4. Tunnel Setup Process

**Python ClientTunnel:**
```python
tunnel = self.i2plib.ClientTunnel(
    i2p_destination, 
    owner.local_addr, 
    sam_address=self.sam_address, 
    loop=self.loop
)
await tunnel.run()
```

**TypeScript ClientTunnel:**
```typescript
// Create SAM socket
const tunnelSocket = net.createConnection({ host: samAddress, port: samPort });

// Send STREAM CONNECT command
const command = `STREAM CONNECT ID=${id} DESTINATION=${destination} SILENT=false\n`;
tunnelSocket.write(command);

// Parse response: "STREAM STATUS RESULT=OK"
const response = await waitForResponse(tunnelSocket);

// Create local proxy server that pipes to tunnel
const server = net.createServer((clientSocket) => {
  clientSocket.pipe(tunnelSocket);
  tunnelSocket.pipe(clientSocket);
});
```

### 5. Error Handling

**Python Exception Types:**
- `CantReachPeer` - I2P daemon can't reach destination
- `DuplicatedDest` - Destination already in use
- `DuplicatedId` - Session ID already exists
- `InvalidId` - Stream session ID doesn't exist
- `InvalidKey` - Invalid destination key
- `KeyNotFound` - Destination key not found
- `PeerNotFound` - Peer not found
- `Timeout` - SAM operation timeout
- `I2PError` - Generic I2P error

**TypeScript Error Handling:**
```typescript
// Parse SAM response
const resultMatch = response.match(/RESULT=(\w+)/);
if (!resultMatch || resultMatch[1] !== 'OK') {
  throw new Error(`SAM command failed: ${resultMatch ? resultMatch[1] : 'unknown'}`);
}
```

Generic error parsing from SAM response codes. Does not have the rich exception taxonomy of i2plib.

### 6. Status Monitoring

**Python:**
```python
while not tn.status["setup_ran"]:
    time.sleep(0.1)

if tn.status["setup_failed"]:
    self.stop_tunnel(tn)
    raise tn.status["exception"]
```

Continuous polling of `tunnel.status` dictionary provided by i2plib.

**TypeScript:**
```typescript
// Circuit breaker pattern with consecutive failure tracking
let consecutiveFailures = 0;
while (running && consecutiveFailures < MAX_ACCEPT_FAILURES) {
  try {
    // Accept connection
    consecutiveFailures = 0; // Reset on success
  } catch (error) {
    consecutiveFailures++;
    if (consecutiveFailures >= MAX_ACCEPT_FAILURES) {
      // Terminate accept loop
    }
  }
}
```

Implements circuit breaker pattern instead of status polling. No equivalent to i2plib's status dictionary.

## SAM Protocol Commands

The TypeScript implementation directly implements these SAM commands:

### HELLO
```
HELLO VERSION MIN=3.0 MAX=3.3
→ HELLO REPLY RESULT=OK VERSION=3.1
```

### SESSION CREATE
```
SESSION CREATE STYLE=STREAM ID=<session_id> DESTINATION=<base64_key_or_TRANSIENT>
→ SESSION STATUS RESULT=OK DESTINATION=<base64_destination>
```

### STREAM CONNECT (Client)
```
STREAM CONNECT ID=<id> DESTINATION=<i2p_dest> SILENT=false
→ STREAM STATUS RESULT=OK
```

### STREAM ACCEPT (Server)
```
STREAM ACCEPT ID=<id> SILENT=false
→ STREAM STATUS RESULT=OK
```

### DEST GENERATE (Key Generation)
```
DEST GENERATE
→ DEST REPLY PUB=<public_key> PRIV=<private_key>
```

## Limitations and Trade-offs

### Python Advantages:
- ✅ Higher-level abstractions via i2plib
- ✅ Rich exception taxonomy for debugging
- ✅ Automatic tunnel lifecycle management
- ✅ Mature, battle-tested i2plib library

### TypeScript Advantages:
- ✅ No external I2P library dependency (i2plib)
- ✅ Direct control over SAM protocol
- ✅ Simpler to understand (no hidden abstractions)
- ✅ Native Node.js async patterns
- ✅ Better integration with other TypeScript interfaces

### TypeScript Limitations:
- ❌ No automatic retry logic for I2P errors (must implement manually)
- ❌ Simpler error messages (no specific exception types)
- ❌ Must handle SAM protocol details directly
- ❌ No tunnel status monitoring (uses circuit breaker instead)

## Implementation Status

### ✅ Implemented Features:
1. Raw SAM protocol communication
2. Client tunnel creation (STREAM CONNECT)
3. Server tunnel creation (STREAM ACCEPT)
4. Persistent destination key storage (matching Python's old/new format)
5. Accept loop with circuit breaker
6. Reconnection limits (MAX_RECONNECT_ATTEMPTS)
7. HDLC and KISS framing
8. Connection watchdog for tunnel health
9. Bidirectional data piping through tunnels

### 📋 Future Enhancements:
1. SAM response parsing improvements
2. Better error messages matching Python's exception types
3. Tunnel statistics collection
4. Advanced SAM features (circuit control, bandwidth limits)

## Testing Recommendations

1. **Destination Persistence:** Verify key files are created in `{rnsStoragePath}/i2p/{hash}.i2p`
2. **Old/New Format Migration:** Test that old format keys are recognized
3. **SAM Protocol:** Manually test SAM commands with `nc localhost 7656`
4. **Circuit Breaker:** Verify accept loop terminates after MAX_ACCEPT_FAILURES
5. **Reconnection:** Test MAX_RECONNECT_ATTEMPTS limit works correctly
6. **Cross-Platform:** Test on Linux, macOS, and Windows

## References

- [SAM Protocol Specification](https://geti2p.net/en/docs/api/samv3)
- [Python i2plib](https://github.com/l-n-s/i2plib)
- [Reticulum Python Implementation](https://github.com/markqvist/Reticulum)

## Migration Guide (Python → TypeScript)

If you're familiar with the Python implementation:

| Python Concept | TypeScript Equivalent |
|---------------|----------------------|
| `i2plib.ClientTunnel` | Manual `STREAM CONNECT` via SAM socket |
| `i2plib.ServerTunnel` | Manual `STREAM ACCEPT` via SAM socket |
| `tunnel.status["setup_ran"]` | No equivalent - uses try/catch and circuit breaker |
| `asyncio.run_coroutine_threadsafe()` | Direct `await` with Promise |
| `tunnel.stop()` | `socket.destroy()` on tunnel socket |
| Exception types | Generic Error with SAM RESULT parsing |

## Summary

The TypeScript implementation achieves functional parity with Python using a lower-level approach. While it lacks the convenience of i2plib abstractions, it gains simplicity, transparency, and eliminates an external dependency. Both implementations now support persistent destinations and achieve the same goal: anonymous networking through I2P.
