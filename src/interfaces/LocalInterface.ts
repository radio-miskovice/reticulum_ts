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
import { PhysicalConnection, TCPConnection, TCPConfig, UnixSocketConnection, UnixSocketConfig } from './PhysicalConnection';
import * as net from 'net';

/**
 * Local client interface for connecting to a shared Reticulum instance.
 * 
 * This interface enables communication with a centralized Reticulum instance running on the same
 * machine. It supports two transport mechanisms:
 * - TCP (localhost) - Cross-platform, configurable port
 * - Unix domain sockets - Lower overhead, Unix/Linux/macOS only
 * - Windows named pipes - Efficient IPC on Windows
 * 
 * All data is framed using HDLC protocol for reliable packet delimiting.
 * 
 * Key features:
 * - Automatic reconnection on connection loss
 * - HDLC framing for data integrity
 * - TCP or Unix socket transport using PhysicalConnection
 * - Bitrate simulation for testing
 * 
 * @example
 * // Connect via TCP port
 * const iface = new LocalClientInterface('local', 37428);
 * 
 * @example
 * // Connect via Unix socket path
 * const iface = new LocalClientInterface('local', undefined, undefined, '/tmp/reticulum.sock');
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
  
  /** PhysicalConnection for the physical layer (TCP or Unix socket) */
  connection?: PhysicalConnection;
  
  /** Target IP address when connecting via TCP (typically 127.0.0.1) */
  targetIp?: string;
  
  /** Target TCP port number when connecting via TCP */
  targetPort?: number;
  
  /** Target Unix socket path when connecting via Unix socket */
  targetSocketPath?: string;
  
  /** Flag indicating if reconnection attempt is currently in progress */
  reconnecting: boolean = false;
  
  /** Flag indicating if connection attempt is currently in progress */
  isConnecting: boolean = false;
  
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
  
  /** Promise queue for serializing outgoing transmissions with bitrate simulation */
  private sendQueue: Promise<void> = Promise.resolve();
  
  /** Flag indicating if connection event handlers have been set up */
  private handlersSetup: boolean = false;
  
  /** True if this interface initiated the connection (as opposed to being spawned from server) */
  isConnectedToSharedInstance: boolean = false;

  /**
   * Creates a LocalClientInterface instance.
   * 
   * Can be constructed in multiple ways:
   * 1. With targetPort: Creates initiating client that connects to TCP port
   * 2. With targetSocketPath: Creates initiating client that connects to Unix socket
   * 3. With connectedSocket: Creates spawned client from server's accepted connection
   * 
   * @param {string} name - Unique identifier for this interface
   * @param {number} [targetPort] - TCP port to connect to (for TCP client mode)
   * @param {net.Socket} [connectedSocket] - Pre-connected socket from server accept (for server-spawned mode)
   * @param {string} [targetSocketPath] - Unix socket path to connect to (for Unix socket client mode)
   * @throws {Error} If invalid parameter combination is provided
   */
  constructor(
    name: string,
    targetPort?: number,
    connectedSocket?: net.Socket,
    targetSocketPath?: string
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
      // Detect if this is a Unix socket or TCP connection
      if (connectedSocket.remoteAddress === undefined || connectedSocket.remoteAddress === '') {
        // Unix domain socket (no remote address)
        this.connection = new UnixSocketConnection(connectedSocket);
        this.targetSocketPath = 'client';
      } else {
        // TCP connection - wrap the connected socket
        this.connection = new TCPConnection(connectedSocket);
        this.targetIp = connectedSocket.remoteAddress;
        this.targetPort = connectedSocket.remotePort;
      }
      this.isConnectedToSharedInstance = false; // Not initiating connection
      this.online = true;
      this.neverConnected = false;
      this.setupConnectionHandlers();
    } else if (targetSocketPath) {
      // Case 2: Client initiating via Unix socket
      this.targetSocketPath = targetSocketPath;
      this.isConnectedToSharedInstance = true;
      // Connection happens in performInitialization()
    } else if (targetPort) {
      // Case 3: Client initiating via TCP
      this.targetIp = '127.0.0.1';
      this.targetPort = targetPort;
      this.isConnectedToSharedInstance = true;
      // Connection happens in performInitialization()
    } else {
      throw new Error('LocalClientInterface requires either targetPort, targetSocketPath, or connectedSocket');
    }

    // Set high bitrate for local connections (1 Gbps)
    this.bitrate = 1_000_000_000;
  }

  /**
   * Perform async initialization by connecting to shared instance
   * @returns {Promise<void>}
   * @override
   * @protected
   */
  protected async performInitialization(): Promise<void> {
    // Only connect if this is a client initiating connection
    if (this.isConnectedToSharedInstance && !this.connection) {
      await this.connect();
    }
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
   * Creates either a TCPConnection or UnixSocketConnection based on configuration,
   * and sets up event handlers for data, disconnect, and errors.
   * 
   * @returns {Promise<void>}
   * @throws {Error} If connection fails
   */
  async connect(): Promise<void> {
    // Prevent concurrent connection attempts
    if (this.isConnecting || this.online) {
      return;
    }
    
    this.isConnecting = true;
    
    try {
      if (this.targetSocketPath) {
        // Connect via Unix socket
        const config: UnixSocketConfig = {
          path: this.targetSocketPath,
          timeout: 5000
        };
        
        this.connection = new UnixSocketConnection(config);
        this.setupConnectionHandlers();
        
        await this.connection.open();
        
        this.online = true;
        this.neverConnected = false;
        
        rnsLog(`Connected to shared Reticulum instance at ${this.targetSocketPath}`, LogLevel.VERBOSE);
      } else if (this.targetPort) {
        // Connect via TCP
        const config: TCPConfig = {
          host: this.targetIp || '127.0.0.1',
          port: this.targetPort,
          timeout: 5000,
          keepAlive: true
        };
        
        this.connection = new TCPConnection(config);
        this.setupConnectionHandlers();
        
        await this.connection.open();
        
        this.online = true;
        this.neverConnected = false;
        
        rnsLog(`Connected to shared Reticulum instance at ${this.targetIp}:${this.targetPort}`, LogLevel.VERBOSE);
      } else {
        throw new Error('No target port or socket path specified');
      }
      
      this.isConnecting = false;
    } catch (e) {
      this.online = false;
      this.isConnecting = false;
      throw e;
    }
  }
  
  /**
   * Sets up event handlers for the PhysicalConnection.
   * This should only be called once per connection lifecycle.
   * @private
   */
  private setupConnectionHandlers(): void {
    if (!this.connection) return;
    
    // Warn if handlers are being set up multiple times
    if (this.handlersSetup) {
      rnsLog(
        `Warning: setupConnectionHandlers() called multiple times on ${this}. This may indicate a logic error.`,
        LogLevel.WARNING
      );
    }
    
    // Prevent duplicate handler registration
    this.connection.removeAllListeners();
    this.handlersSetup = true;
    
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
    const maxAttempts = 100; // Limit reconnection attempts
    const wasNeverConnected = this.neverConnected;

    // Keep trying until connection succeeds or max attempts reached
    while (!this.online && attempts < maxAttempts) {
      // Wait before next attempt (but not before first attempt)
      if (attempts > 0) {
        await new Promise(resolve => setTimeout(resolve, LocalClientInterface.RECONNECT_WAIT * 1000));
      }
      attempts++;

      try {
        if (this.connection && !this.isConnecting) {
          await this.connection.open();
          this.online = true;
        } else if (!this.isConnecting) {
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
    if (this.online && !wasNeverConnected) {
      rnsLog(`Reconnected to shared instance for ${this}.`, LogLevel.INFO);
    }
    
    // Log failure if max attempts reached
    if (!this.online && attempts >= maxAttempts) {
      rnsLog(
        `Failed to reconnect ${this} after ${maxAttempts} attempts. Giving up.`,
        LogLevel.ERROR
      );
    }

    this.reconnecting = false;

    // Notify Transport after a delay to allow stabilization (only if reconnected)
    if (this.online) {
      setTimeout(() => {
        this.transport.sharedConnectionReappeared();
      }, (LocalClientInterface.RECONNECT_WAIT + 2) * 1000);
    }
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
   * over the TCP connection. If bitrate simulation is enabled, adds artificial delay
   * based on configured bitrate and serializes transmissions to prevent overlap.
   * 
   * @param {Buffer} data - The packet data to transmit
   * @returns {void}
   */
  processOutgoing(data: Buffer): void {
    // Don't send if interface is offline or no connection
    if (!this.online || !this.connection || !this.connection.isConnected()) {
      return;
    }

    // Chain this transmission onto the queue to ensure serialization
    this.sendQueue = this.sendQueue.then(async () => {
      try {
        this.writing = true;

        // Frame the data using HDLC protocol: FLAG + escaped_data + FLAG
        let frameData = Buffer.concat([Buffer.from([HDLC.FLAG])]);
        frameData = Buffer.concat([frameData, HDLC.escape(data)]);
        frameData = Buffer.concat([frameData, Buffer.from([HDLC.FLAG])]);

        if (this.forcebitrate) {
          // Simulate realistic bitrate by adding transmission delay
          // Calculate time to transmit at configured bitrate (bits per second)
          const byteLatency = 8 / this.bitrate; // Time per byte in seconds (8 bits per byte)
          const delayMs = byteLatency * frameData.length * 1000; // Convert to milliseconds
          
          if (delayMs > 0.001) { // Only delay if meaningful (> 1 microsecond)
            await new Promise(resolve => setTimeout(resolve, delayMs));
          }
        }

        // Transmit via connection
        if (this.connection) {
          await this.connection.write(frameData);
        } else {
          throw new Error('Connection lost during transmission');
        }
        
        this.writing = false;
        
        // Update transmit byte counters
        this.txb += frameData.length;
        if (this.parentInterface) {
          this.parentInterface.txb += frameData.length;
        }
      } catch (e) {
        this.writing = false;
        rnsLog(
          `Error writing to ${this}: ${(e as Error).message}`,
          LogLevel.ERROR
        );
        this.teardown();
      }
    }).catch(e => {
      // Catch any unhandled errors in the queue chain
      rnsLog(
        `Exception in send queue for ${this}: ${(e as Error).message}`,
        LogLevel.ERROR
      );
    });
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
          
          // Early size check: skip frames that are too small even when escaped
          // Escaped data is always >= unescaped data, so this is a valid optimization
          if (frame.length > HEADER_MINSIZE) {
            try {
              // Reverse HDLC escape sequences
              frame = HDLC.unescape(frame);

              // Validate unescaped frame size
              if (frame.length > HEADER_MINSIZE) {
                this.processIncoming(frame);
              }
            } catch (e) {
              rnsLog(
                `Invalid HDLC frame received on ${this}: ${(e as Error).message}`,
                LogLevel.WARNING
              );
            }
          }

          // Remove processed frame from buffer (use slice to release memory)
          this.frameBuffer = Buffer.from(this.frameBuffer.subarray(frameEnd));
        } else {
          // No end FLAG yet - wait for more data
          // Prevent unbounded buffer growth by limiting size
          if (this.frameBuffer.length > 1048576) { // 1MB limit
            rnsLog(
              `Frame buffer exceeded 1MB on ${this}, discarding data`,
              LogLevel.WARNING
            );
            this.frameBuffer = Buffer.alloc(0);
          }
          flagsRemaining = false;
        }
      } else {
        // No start FLAG - discard invalid data and reset buffer
        if (frameStart === -1 && this.frameBuffer.length > 0) {
          this.frameBuffer = Buffer.alloc(0);
        }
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
   * @returns {Promise<void>}
   */
  async detach(): Promise<void> {
    if (this.connection) {
      try {
        rnsLog(`Detaching ${this}`, LogLevel.DEBUG);
        this.detached = true;

        await this.connection.close();
        this.connection = undefined;
        this.handlersSetup = false;
      } catch (e) {
        rnsLog(`Error while closing connection for ${this}: ${(e as Error).message}`, LogLevel.DEBUG);
      }
    }
  }

  /**
   * Tears down the interface and removes it from Transport layer.
   * 
   * Cleanup process:
   * 1. Close connection gracefully (async)
   * 2. Mark interface offline and disable I/O
   * 3. Remove from transport.interfaces array
   * 4. Remove from transport.localClientInterfaces array
   * 5. Decrement parent server's client count if applicable
   * 6. Log error unless noWarning is true
   * 7. Exit process if connection to shared instance is lost permanently
   * 
   * @param {boolean} [noWarning=false] - If true, suppress error logging (for graceful shutdowns)
   * @returns {Promise<void>}
   */
  async teardown(noWarning: boolean = false): Promise<void> {
    // Close connection first to ensure cleanup
    if (this.connection) {
      await this.detach();
    }
    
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
      if (this.transport) {
        // TODO: Trigger persistence check on transport (e.g., save state if no clients remain)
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
    if (this.targetSocketPath) {
      return `LocalInterface[${this.targetSocketPath}]`;
    }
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
 * Supports two transport mechanisms:
 * - TCP sockets - Cross-platform, configurable port
 * - Unix domain sockets - Lower overhead on Unix/Linux/macOS
 * - Windows named pipes - Efficient IPC on Windows
 * 
 * Key features:
 * - Accepts TCP or Unix socket connections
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
 * 
 * @example
 * // Create Unix socket server
 * const server = new LocalServerInterface(undefined, '/tmp/reticulum.sock');
 */
export class LocalServerInterface extends Interface {
  /** Whether to automatically configure MTU based on connections */
  static readonly AUTOCONFIGURE_MTU = true;

  /** IP address to bind TCP server to (default: localhost) */
  bindIp: string = '127.0.0.1';
  
  /** TCP port number to bind to */
  bindPort?: number;
  
  /** Unix socket path to bind to */
  bindSocketPath?: string;
  
  /** Current number of connected clients */
  clientsConnected: number = 0;
  
  /** Node.js TCP/Unix server object */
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
   * Creates either a TCP server or Unix socket server based on parameters.
   * The server automatically spawns LocalClientInterface instances for each
   * accepted connection and registers them with Transport.
   * 
   * @param {number} [bindPort] - TCP port to bind to (for TCP mode)
   * @param {string} [bindSocketPath] - Unix socket path to bind to (for Unix socket mode)
   * @throws {Error} If server creation fails or invalid parameters
   */
  constructor(bindPort?: number, bindSocketPath?: string) {
    super();

    this.online = false;
    this.clientsConnected = 0;
    this.bindPort = bindPort;
    this.bindSocketPath = bindSocketPath;

    // Configure as ingress-only interface (server doesn't send directly)
    this.IN = true;
    this.OUT = false;
    this.name = 'Reticulum';
    this.mode = IFMode.FULL;

    // Mark as shared instance server
    this.isLocalSharedInstance = true;

    // Create server (TCP or Unix socket)
    this.server = net.createServer((socket: net.Socket) => {
      this.incomingConnection(socket);
    });

    // Set up error handler before listen to catch bind failures
    this.server.on('error', (err: Error) => {
      rnsLog(`Server error: ${err.message}`, LogLevel.ERROR);
      this.online = false;
      
      // Handle specific error cases
      if ((err as any).code === 'EADDRINUSE') {
        const target = bindSocketPath || `${this.bindIp}:${bindPort}`;
        rnsLog(
          `Address ${target} is already in use. Another Reticulum instance may be running.`,
          LogLevel.CRITICAL
        );
      } else if ((err as any).code === 'EACCES') {
        const target = bindSocketPath || `${this.bindIp}:${bindPort}`;
        rnsLog(
          `Permission denied to bind to ${target}. Try using a different port or running with elevated privileges.`,
          LogLevel.CRITICAL
        );
      }
    });

    if (bindSocketPath) {
      // Unix socket server
      this.server.listen(bindSocketPath, () => {
        rnsLog(`Local server listening on ${bindSocketPath}`, LogLevel.INFO);
        this.online = true;
      });
    } else if (bindPort) {
      // TCP server
      this.server.listen(bindPort, this.bindIp, () => {
        rnsLog(`Local server listening on ${this.bindIp}:${bindPort}`, LogLevel.INFO);
        this.online = true;
      });
    } else {
      throw new Error('LocalServerInterface requires either bindPort or bindSocketPath');
    }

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
    if (this.bindSocketPath) {
      return `Shared Instance[${this.bindSocketPath}]`;
    }
    return `Shared Instance[${this.bindIp}:${this.bindPort}]`;
  }
}
