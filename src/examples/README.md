# Reticulum TypeScript Examples

This directory contains TypeScript examples that demonstrate various features and capabilities of the Reticulum Network Stack. These examples are ports of the original Python examples found in `python/Examples/`.

## Fully Implemented Examples

### 1. **Minimal.ts**
A minimal setup that initializes Reticulum, creates a destination, and allows manual announces.

**Usage:**
```bash
ts-node src/examples/Minimal.ts [--config PATH]
```

### 2. **CreateTestIdentity.ts**
Simple utility to create a persistent test identity file.

**Usage:**
```bash
ts-node src/examples/CreateTestIdentity.ts
```

### 3. **Broadcast.ts**
Demonstrates broadcasting unencrypted information to any listening destinations using PLAIN destinations.

**Usage:**
```bash
ts-node src/examples/Broadcast.ts [--config PATH] [--channel CHANNEL_NAME]
```

### 4. **Announce.ts**
Demonstrates setting up announce callbacks to receive notifications when relevant announces arrive on the network.

**Usage:**
```bash
ts-node src/examples/Announce.ts [--config PATH]
```

### 5. **Echo.ts**
A simple client/server echo utility. The client sends echo requests, and the server responds with proofs.

**Usage:**
```bash
# Server mode
ts-node src/examples/Echo.ts --server [--config PATH]

# Client mode
ts-node src/examples/Echo.ts [--config PATH] [--timeout SECONDS] DESTINATION_HASH
```

### 6. **Link.ts**
Demonstrates how to establish links between destinations and pass data bidirectionally over them.

**Usage:**
```bash
# Server mode
ts-node src/examples/Link.ts --server [--config PATH]

# Client mode
ts-node src/examples/Link.ts [--config PATH] DESTINATION_HASH
```

## Partially Implemented / Placeholder Examples

The following examples are included as placeholders to document the full Python example suite. They require additional TypeScript infrastructure to be fully functional:

- **Identify.ts** - Link peer identification (requires remote identity callbacks)
- **Request.ts** - Request/response pattern over links (requires request handlers)
- **Buffer.ts** - Streaming binary data using channel buffers
- **Channel.ts** - Structured messages over channels
- **Resource.ts** - Large data transfer using Resources
- **Filetransfer.ts** - File serving and download
- **Speedtest.ts** - Link throughput measurement
- **Ratchets.ts** - Forward secrecy with key ratcheting
- **ExampleInterface.ts** - Custom interface creation

These placeholders indicate what functionality would be needed and reference the original Python implementations for developers wanting to extend the TypeScript port.

## Key Concepts Demonstrated

### Destinations
- **SINGLE**: Encrypted endpoint with unique identity
- **GROUP**: Shared-key encrypted endpoint
- **PLAIN**: Unencrypted broadcast endpoint
- **LINK**: Connection between two single destinations

### Direction
- **IN**: Receives packets
- **OUT**: Sends packets

### Proof Strategies
- **PROVE_ALL**: Automatically prove all incoming packets
- **PROVE_APP**: Application decides when to prove
- **PROVE_NONE**: No automatic proofs

### Links
Encrypted, verified connections between destinations that provide:
- Forward secrecy
- Identity verification
- Reliable delivery
- MDU (Maximum Data Unit) handling

## Running Examples

### Prerequisites
1. Install dependencies: `npm install`
2. Build the project: `npm run build`
3. Ensure Reticulum configuration exists or will be created

### Configuration
By default, examples use the Reticulum configuration from:
- Linux/macOS: `~/.reticulum/`
- Windows: `%USERPROFILE%\.reticulum\`

Use `--config PATH` to specify an alternative configuration directory.

### Example Workflow

1. **Start a server:**
   ```bash
   ts-node src/examples/Link.ts --server
   ```

2. **Note the destination hash** printed by the server

3. **Connect a client:**
   ```bash
   ts-node src/examples/Link.ts <destination_hash>
   ```

## Development Notes

These examples use the TypeScript Reticulum implementation and follow the same patterns as the original Python examples where possible. Key differences:

1. **Async/Await**: TypeScript examples use promises and async/await instead of synchronous blocking
2. **Type Safety**: Strong typing provides compile-time checks
3. **Module System**: ES modules instead of Python imports
4. **readline**: Uses Node.js readline for interactive input

## Contributing

When porting additional examples or adding new functionality:

1. Use exact type names from the TypeScript codebase (never guess)
2. Follow the existing example structure
3. Include inline documentation explaining Reticulum concepts
4. Test thoroughly with multiple clients/servers
5. Update this README with usage information

## Reference

For more information about Reticulum concepts and APIs, refer to:
- [Reticulum Documentation](https://markqvist.github.io/Reticulum/manual/)
- Python examples in `python/Examples/`
- TypeScript source code in `src/`
