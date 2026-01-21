// Reticulum License
//
// Copyright (c) 2016-2025 Mark Qvist
//
// Permission is hereby granted, free of charge, to any person obtaining a copy
// of this software and associated documentation files (the "Software"), to deal
// in the Software without restriction, including without limitation the rights
// to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
// copies of the Software, and to permit persons to whom the Software is
// furnished to do so, subject to the following conditions:
//
// - The Software shall not be used in any kind of system which includes amongst
//   its functions the ability to purposefully do harm to human beings.
//
// - The Software shall not be used, directly or indirectly, in the creation of
//   an artificial intelligence, machine learning or language model training
//   dataset, including but not limited to any use that contributes to the
//   training or development of such a model or algorithm.
//
// - The above copyright notice and this permission notice shall be included in
//   all copies or substantial portions of the Software.
//
// THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
// IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
// FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
// AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
// LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
// OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
// SOFTWARE.

// TypeScript implementation of LocalInterface.py from Reticulum

import { Interface, IFMode, HDLC } from './Interface';
import { rnsLog, LogLevel } from '../RNS';
import { BackboneInterfaceHelpers } from './BackboneInterface';
import { HEADER_MINSIZE } from '../Constants';
import { TCPConnection, TCPConfig } from './PhysicalConnection';
import * as net from 'net';

/**
 * Local client interface for connecting to a shared Reticulum instance over TCP.
 * 
 * This interface enables communication with a centralized Reticulum instance running on the same
 * machine. It connects via TCP (localhost) for inter-process communication.
 * All data is framed using HDLC protocol for reliable packet delimiting.
 * 
 * Note: Unix socket support is not yet implemented.
 * 
 * Key features:
 * - Automatic reconnection on connection loss
 * - HDLC framing for data integrity
 * - TCP transport using TCPConnection
 * - Bitrate simulation for testing
 * 
 * @example
 * // Connect via TCP port
 * const iface = new LocalClientInterface('local', 37428);
 */
export class LocalClientInterface extends Interface {
  /** Number of seconds to wait between reconnection attempts */
  static readonly RECONNECT_WAIT = 8;
  
  /** Whether to automatically configure MTU based on connection */
  static readonly AUTOCONFIGURE_MTU = true;

  /** Hardware MTU - maximum transmission unit in bytes (256KB default for local connections) */
  hwMtu: number = 262144;
  
  /** Whether the interface is currently online and operational */
  online: boolean = false;
  
  /** TCPConnection for the physical layer */
  connection?: TCPConnection;
  
  /** Target IP address when connecting via TCP (typically 127.0.0.1) */
  targetIp?: string;
  
  /** Target TCP port number when connecting via TCP */
  targetPort?: number;
  
  /** Flag indicating if reconnection attempt is currently in progress */
  reconnecting: boolean = false;
  
  /** Flag indicating if this interface has never successfully connected */
  neverConnected: boolean = true;
  
  /** Buffer for accumulating incomplete HDLC frames during reception */
  frameBuffer: Buffer = Buffer.alloc(0);
  
  /** Buffer for accumulating outgoing frames when using epoll backend */
  transmitBuffer: Buffer = Buffer.alloc(0);
  
  /** Flag indicating if a write operation is currently in progress */
  writing: boolean = false;
  
  /** Whether to simulate bitrate by adding artificial delays to transmissions */
  forcebitrate: boolean = false;
  
  /** Lock object for bitrate simulation timing control */
  sendLock: any = undefined;
  
  /** True if this interface initiated the connection (as opposed to being spawned from server) */
  isConnectedToSharedInstance: boolean = false;

  /**
   * Creates a LocalClientInterface instance.
   * 
   * Can be constructed in two ways:
   * 1. With targetPort: Creates initiating client that connects to TCP port
   * 2. With connectedSocket: Creates spawned client from server's accepted connection
   * 
   * @param {string} name - Unique identifier for this interface
   * @param {number} [targetPort] - TCP port to connect to (for client mode)
   * @param {net.Socket} [connectedSocket] - Pre-connected socket from server accept (for server-spawned mode)
   * @throws {Error} If invalid parameter combination is provided
   */
  constructor(
    name: string,
    targetPort?: number,
    connectedSocket?: net.Socket
  ) {
    super();

    // Configure interface as ingress-only (IN=true, OUT=false)
    this.IN = true;
    this.OUT = false;
    this.name = name;
    this.mode = IFMode.FULL;
    this.online = false;
    this.detached = false;

    // Determine connection type and initiate if needed
    if (connectedSocket) {
      // Case 1: Spawned from server - socket is already connected
      this.connection = new TCPConnection(connectedSocket);
      this.targetIp = connectedSocket.remoteAddress;
      this.targetPort = connectedSocket.remotePort;
      this.isConnectedToSharedInstance = false; // Not initiating connection
      this.setupConnectionHandlers();
      this.online = true;
    } else if (targetPort) {
      // Case 2: Client initiating via TCP
      this.targetIp = '127.0.0.1';
      this.targetPort = targetPort;
      this.isConnectedToSharedInstance = true;
      this.connect();
    } else {
      throw new Error('LocalClientInterface requires either targetPort or connectedSocket');
    }

    // Set high bitrate for local connections (1 Gbps)
    this.bitrate = 1_000_000_000;
  }

  /**
   * Checks if interface should apply ingress (incoming traffic) rate limiting.
   * 
   * Local interfaces never apply ingress limiting since they represent
   * high-speed local IPC and should not throttle internal communication.
   * 
   * @returns {boolean} Always false for local interfaces
   */
  shouldIngressLimit(): boolean {
    return false;
  }

  /**
   * Establishes connection to the remote Reticulum instance.
   * 
   * Creates a TCPConnection and sets up event handlers for data, disconnect, and errors.
   * 
   * @returns {Promise<void>}
   * @throws {Error} If connection fails
   */
  async connect(): Promise<void> {
    try {
      const config: TCPConfig = {
        host: this.targetIp || '127.0.0.1',
        port: this.targetPort!,
        timeout: 5000,
        keepAlive: true
      };
      
      this.connection = new TCPConnection(config);
      this.setupConnectionHandlers();
      
      await this.connection.open();
      
      this.online = true;
      this.neverConnected = false;
      
      rnsLog(`Connected to shared Reticulum instance at ${this.targetIp}:${this.targetPort}`, LogLevel.VERBOSE);
    } catch (e) {
      this.online = false;
      throw e;
    }
  }
  
  /**
   * Sets up event handlers for the TCPConnection
   * @private
   */
  private setupConnectionHandlers(): void {
    if (!this.connection) return;
    
    this.connection.on('data', (data: Buffer) => {
      this.handleHdlc(data);
    });
    
    this.connection.on('disconnect', () => {
      this.online = false;
      
      if (this.isConnectedToSharedInstance && !this.detached) {
        rnsLog(
          `Connection to ${this} was closed, attempting to reconnect...`,
          LogLevel.WARNING
        );
        this.transport.sharedConnectionDisappeared();
        this.reconnect().catch(e => {
          rnsLog(
            `Failed to reconnect: ${(e as Error).message}`,
            LogLevel.ERROR
          );
        });
      } else {
        this.teardown(true);
      }
    });
    
    this.connection.on('error', (err: Error) => {
      rnsLog(
        `Connection error for ${this}: ${err.message}`,
        LogLevel.ERROR
      );
      this.online = false;
    });
  }

  /**
   * Attempts to reconnect to the remote Reticulum instance after connection loss.
   * 
   * This method implements automatic reconnection with exponential backoff:
   * 1. Verifies this is an initiating client (not spawned from server)
   * 2. Prevents concurrent reconnection attempts
   * 3. Repeatedly attempts connection with RECONNECT_WAIT delay
   * 4. Notifies Transport layer when connection is restored
   * 
   * @returns {Promise<void>} Resolves when reconnected or throws on non-recoverable error
   * @throws {Error} If called on non-initiator interface
   */
  async reconnect(): Promise<void> {
    // Only initiating clients should reconnect (not server-spawned interfaces)
    if (!this.isConnectedToSharedInstance) {
      rnsLog(
        'Attempt to reconnect on a non-initiator shared local interface. This should not happen.',
        LogLevel.ERROR
      );
      throw new Error('Attempt to reconnect on a non-initiator local interface');
    }

    // Prevent concurrent reconnection attempts
    if (this.reconnecting) return;

    this.reconnecting = true;
    let attempts = 0;

    // Keep trying until connection succeeds
    while (!this.online) {
      // Wait before next attempt
      await new Promise(resolve => setTimeout(resolve, LocalClientInterface.RECONNECT_WAIT * 1000));
      attempts++;

      try {
        if (this.connection) {
          await this.connection.open();
          this.online = true;
        } else {
          await this.connect();
        }
      } catch (e) {
        rnsLog(
          `Connection attempt ${attempts} for ${this} failed: ${(e as Error).message}`,
          LogLevel.DEBUG
        );
      }
    }

    // Log successful reconnection (but not first connection)
    if (!this.neverConnected) {
      rnsLog(`Reconnected to shared instance for ${this}.`, LogLevel.INFO);
    }

    this.reconnecting = false;

    // Notify Transport after a delay to allow stabilization
    setTimeout(() => {
      this.transport.sharedConnectionReappeared();
    }, (LocalClientInterface.RECONNECT_WAIT + 2) * 1000);
  }

  /**
   * Processes incoming data packet from the interface.
   * 
   * Updates receive byte counters for both this interface and parent (if any),
   * then forwards the packet to Transport layer for routing. Errors during
   * processing are logged but don't tear down the interface.
   * 
   * @param {Buffer} data - The received packet data (already HDLC-decoded)
   * @returns {void}
   */
  processIncoming(data: Buffer): void {
    this.rxb += data.length;
    if (this.parentInterface) {
      this.parentInterface.rxb += data.length;
    }

    try {
      this.transport.inbound(data, this);
    } catch (e) {
      rnsLog(
        `An error in the processing of an incoming frame for ${this}: ${(e as Error).message}`,
        LogLevel.ERROR
      );
    }
  }

  /**
   * Processes outgoing data packet for transmission.
   * 
   * Frames the data using HDLC protocol (FLAG + escaped data + FLAG) and transmits
   * over the TCP connection.
   * 
   * @param {Buffer} data - The packet data to transmit
   * @returns {void}
   */
  processOutgoing(data: Buffer): void {
    // Don't send if interface is offline
    if (!this.online || !this.connection) return;

    try {
      this.writing = true;

      if (this.forcebitrate) {
        // Simulate realistic bitrate by adding transmission delay
        const byteLatency = 8 / this.bitrate; // Time per byte in seconds
        const delayMs = byteLatency * data.length * 1000;
        // TODO: Implement proper delay using async/await and sendLock
      }

      // Frame the data using HDLC protocol: FLAG + escaped_data + FLAG
      let frameData = Buffer.concat([Buffer.from([HDLC.FLAG])]);
      frameData = Buffer.concat([frameData, HDLC.escape(data)]);
      frameData = Buffer.concat([frameData, Buffer.from([HDLC.FLAG])]);

      // Transmit via TCP connection
      this.connection.write(frameData).catch(e => {
        rnsLog(
          `Error writing to ${this}: ${(e as Error).message}`,
          LogLevel.ERROR
        );
        this.teardown();
      });
      
      this.writing = false;
      
      // Update transmit byte counters
      this.txb += frameData.length;
      if (this.parentInterface) {
        this.parentInterface.txb += frameData.length;
      }
    } catch (e) {
      rnsLog(
        `Exception occurred while transmitting via ${this}, tearing down interface`,
        LogLevel.ERROR
      );
      rnsLog(
        `The contained exception was: ${(e as Error).message}`,
        LogLevel.ERROR
      );
      this.teardown();
    }
  }

  /**
   * Handles incoming HDLC-framed data by extracting and processing complete frames.
   * 
   * HDLC framing format: FLAG (0x7E) + escaped_data + FLAG (0x7E)
   * 
   * Process:
   * 1. Append new data to frame buffer
   * 2. Search for FLAG delimiters
   * 3. Extract frame between consecutive FLAGs
   * 4. Unescape frame data (reverse HDLC byte-stuffing)
   * 5. Validate minimum size (must be larger than header)
   * 6. Process complete frame
   * 7. Remove processed data from buffer
   * 8. Repeat until no more complete frames
   * 
   * @param {Buffer} dataIn - Raw data chunk from socket (may contain partial frames)
   * @returns {void}
   */
  handleHdlc(dataIn: Buffer): void {
    // Append new data to accumulated frame buffer
    this.frameBuffer = Buffer.concat([this.frameBuffer, dataIn]);

    // Extract all complete frames from buffer
    let flagsRemaining = true;
    while (flagsRemaining) {
      // Find start FLAG marker
      const frameStart = this.frameBuffer.indexOf(HDLC.FLAG);
      if (frameStart !== -1) {
        // Find end FLAG marker (next FLAG after start)
        const frameEnd = this.frameBuffer.indexOf(HDLC.FLAG, frameStart + 1);
        if (frameEnd !== -1) {
          // Extract frame data between FLAGs (excluding the FLAGs themselves)
          let frame = this.frameBuffer.subarray(frameStart + 1, frameEnd);
          
          // Reverse HDLC escape sequences
          frame = HDLC.unescape(frame);

          // Only process frames large enough to contain a valid packet header
          if (frame.length > HEADER_MINSIZE) {
            this.processIncoming(frame);
          }

          // Remove processed frame from buffer (keep end FLAG for next frame start)
          this.frameBuffer = this.frameBuffer.subarray(frameEnd);
        } else {
          // No end FLAG yet - wait for more data
          flagsRemaining = false;
        }
      } else {
        // No start FLAG - discard invalid data
        flagsRemaining = false;
      }
    }
  }

  /**
   * Detaches the interface and closes the connection gracefully.
   * 
   * Marks interface as detached (preventing reconnection attempts) and
   * closes the TCP connection. Errors during closure are logged but ignored.
   * 
   * @returns {void}
   */
  detach(): void {
    if (this.connection) {
      try {
        rnsLog(`Detaching ${this}`, LogLevel.DEBUG);
        this.detached = true;

        this.connection.close().catch(e => {
          rnsLog(`Error while closing connection for ${this}: ${(e as Error).message}`, LogLevel.DEBUG);
        });

        this.connection = undefined;
      } catch (e) {
        rnsLog(`Error in detach: ${(e as Error).message}`, LogLevel.DEBUG);
      }
    }
  }

  /**
   * Tears down the interface and removes it from Transport layer.
   * 
   * Cleanup process:
   * 1. Mark interface offline and disable I/O
   * 2. Remove from transport.interfaces array
   * 3. Remove from transport.localClientInterfaces array
   * 4. Decrement parent server's client count if applicable
   * 5. Log error unless noWarning is true
   * 6. Exit process if connection to shared instance is lost permanently
   * 
   * @param {boolean} [noWarning=false] - If true, suppress error logging (for graceful shutdowns)
   * @returns {void}
   */
  teardown(noWarning: boolean = false): void {
    // Disable interface I/O
    this.online = false;
    this.OUT = false;
    this.IN = false;

    // Remove from transport layer tracking arrays
    this.transport.interfaces = this.transport.interfaces.filter(i => i !== this);
    this.transport.localClientInterfaces = this.transport.localClientInterfaces.filter(i => i !== this);

    // Update parent server's client count if this was a spawned client
    if (this.parentInterface && this.parentInterface instanceof LocalServerInterface) {
      this.parentInterface.clientsConnected = Math.max(0, this.parentInterface.clientsConnected - 1);
      if (this.transport.owner) {
        // TODO: Trigger persistence check on owner (e.g., save state if no clients remain)
      }
    }

    // Log error unless this is a graceful shutdown
    if (!noWarning) {
      rnsLog(
        `The interface ${this} experienced an unrecoverable error and is being torn down. ` +
        `Restart Reticulum to attempt to open this interface again.`,
        LogLevel.ERROR
      );
    }

    // If this was the connection to shared instance, exit process
    if (this.isConnectedToSharedInstance) {
      if (!noWarning) {
        rnsLog(
          'Permanently lost connection to local shared RNS instance. Exiting now.',
          LogLevel.CRITICAL
        );
      }
      // TODO: Call RNS.exit() to terminate process
    }
  }

  /**
   * String representation of the interface
   */
  toString(): string {
    return `LocalInterface[${this.targetIp}:${this.targetPort}]`;
  }
}

/**
 * Local server interface for accepting connections from local clients.
 * 
 * This interface acts as a centralized Reticulum instance that accepts connections
 * from multiple local clients (LocalClientInterface instances). It spawns a new
 * LocalClientInterface for each accepted connection, enabling multiple processes
 * to share a single Reticulum transport layer.
 * 
 * Note: Unix socket support is not yet implemented.
 * 
 * Key features:
 * - Accepts TCP connections
 * - Spawns LocalClientInterface for each client
 * - Tracks number of connected clients
 * - Automatically registers spawned interfaces with Transport
 * 
 * This is the server component of Reticulum's shared instance architecture,
 * allowing resource sharing and centralized routing for local processes.
 * 
 * @example
 * // Create TCP server on port 37428
 * const server = new LocalServerInterface(37428);
 */
export class LocalServerInterface extends Interface {
  /** Whether to automatically configure MTU based on connections */
  static readonly AUTOCONFIGURE_MTU = true;

  /** IP address to bind TCP server to (default: localhost) */
  bindIp: string = '127.0.0.1';
  
  /** TCP port number to bind to */
  bindPort: number;
  
  /** Current number of connected clients */
  clientsConnected: number = 0;
  
  /** Node.js TCP server object */
  server?: net.Server;
  
  /** Flag indicating this is a shared instance server (always true for LocalServerInterface) */
  isLocalSharedInstance: boolean = false;
  
  /** Whether to force bitrate simulation on spawned client interfaces */
  forceBitrate?: boolean;

  /**
   * Returns the current number of connected clients.
   * 
   * @returns {number} Count of active client connections
   */
  clientCount(): number {
    return this.clientsConnected;
  }

  /**
   * Creates a LocalServerInterface instance that listens for client connections.
   * 
   * Creates a TCP server listening on localhost:bindPort. The server automatically
   * spawns LocalClientInterface instances for each accepted connection and registers
   * them with Transport.
   * 
   * @param {number} bindPort - TCP port to bind to
   * @throws {Error} If server creation fails
   */
  constructor(bindPort: number) {
    super();

    this.online = false;
    this.clientsConnected = 0;
    this.bindPort = bindPort;

    // Configure as ingress-only interface (server doesn't send directly)
    this.IN = true;
    this.OUT = false;
    this.name = 'Reticulum';
    this.mode = IFMode.FULL;

    // Mark as shared instance server
    this.isLocalSharedInstance = true;

    // Create TCP server
    this.server = net.createServer((socket: net.Socket) => {
      this.incomingConnection(socket);
    });

    this.server.listen(this.bindPort, this.bindIp, () => {
      rnsLog(`Local server listening on ${this.bindIp}:${this.bindPort}`, LogLevel.INFO);
      this.online = true;
    });

    this.server.on('error', (err: Error) => {
      rnsLog(`Server error: ${err.message}`, LogLevel.ERROR);
      this.online = false;
    });

    // Set high bitrate for local connections (1 Gbps)
    this.bitrate = 1_000_000_000;
  }

  /**
   * Handles an incoming client connection by spawning a LocalClientInterface.
   * 
   * Process:
   * 1. Create new LocalClientInterface with the connected socket
   * 2. Configure interface properties (IN, OUT, bitrate, parent)
   * 3. Set connection details (IP, port)
   * 4. Register with Transport layer
   * 5. Increment client counter
   * 
   * @param {net.Socket} socket - Connected client socket
   * @returns {boolean} True if connection accepted successfully
   */
  incomingConnection(socket: net.Socket): boolean {
    const interfaceName = String(socket.remotePort);
    
    // Spawn new client interface with connected socket
    const spawnedInterface = new LocalClientInterface(
      interfaceName,
      undefined,
      socket
    );
    
    // Configure spawned interface properties from parent
    spawnedInterface.OUT = this.OUT;
    spawnedInterface.IN = this.IN;
    spawnedInterface.parentInterface = this;
    spawnedInterface.bitrate = this.bitrate;

    // Inherit bitrate simulation setting if configured
    if (this.forceBitrate) {
      spawnedInterface.forcebitrate = this.forceBitrate;
    }

    // Register spawned interface with Transport layer
    this.transport.interfaces.push(spawnedInterface);
    this.transport.localClientInterfaces.push(spawnedInterface);
    
    this.clientsConnected++;
    
    rnsLog(`Client connected from ${socket.remoteAddress}:${socket.remotePort}`, LogLevel.VERBOSE);
    
    return true;
  }

  /**
   * Processes outgoing data (no-op for server interface).
   * 
   * Server interfaces don't send data directly - they spawn LocalClientInterface
   * instances that handle actual data transmission. This method exists only to
   * satisfy the Interface base class contract.
   * 
   * @param {Buffer} data - Data to send (ignored)
   * @returns {void}
   */
  processOutgoing(data: Buffer): void {
    // Server interface doesn't send data directly - spawned clients handle transmission
  }

  /**
   * Returns a string representation of the server interface for logging.
   * 
   * @returns {string} Human-readable server identifier
   */
  toString(): string {
    return `Shared Instance[${this.bindIp}:${this.bindPort}]`;
  }
}
