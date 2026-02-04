/*
 * Reticulum License
 *
 * Copyright (c) 2016-2025 Mark Qvist
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * - The Software shall not be used in any kind of system which includes amongst
 *   its functions the ability to purposefully do harm to human beings.
 *
 * - The Software shall not be used, directly or indirectly, in the creation of
 *   an artificial intelligence, machine learning or language model training
 *   dataset, including but not limited to any use that contributes to the
 *   training or development of such a model or algorithm.
 *
 * - The above copyright notice and this permission notice shall be included in
 *   all copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */

// TypeScript implementation of TCPInterface.py from Reticulum

import { Interface, IFMode, HDLC } from './Interface';
import { HDLCFraming } from './middleware/HDLCFraming';
import { rnsLog, LogLevel } from '../RNS';
import * as net from 'net';
import { ValidatedConfig } from '../ConfigSchema';
import { TCPConnection, TCPConfig } from './PhysicalConnection';
import { PacketType, PacketContext } from '../Packet';
import { TRUNCATED_HASH_BYTES } from '../Cryptography';

/**
 * TCP client interface for network connectivity.
 * 
 * This interface connects to a remote TCP server to establish Reticulum links over networks.
 * It supports automatic reconnection with configurable retry intervals and is suitable for
 * creating backbone links between Reticulum networks across the internet or LAN.
 * 
 * Features:
 * - Automatic reconnection on connection loss
 * - HDLC frame encoding for reliable packet delimiters
 * - Configurable connection timeouts and retry intervals
 * - Support for IPv4 and IPv6 addresses
 * - Connection status monitoring and heartbeat mechanism
 * 
 * Configuration requires:
 * - target_host: Hostname or IP address of the server
 * - target_port: TCP port number of the server
 * 
 * Optional configuration:
 * - reconnect_wait: Seconds to wait before reconnecting (default: 5)
 * - mtu: Maximum transmission unit (default: auto-computed)
 */
export class TCPClientInterface extends Interface {
  static readonly HW_MTU = 262144;
  static readonly BITRATE_GUESS = 10 * 1000 * 1000; // 10 Mbps
  static readonly DEFAULT_IFAC_SIZE = 16;
  static readonly RECONNECT_WAIT = 5;
  static readonly MAX_RECONNECT_ATTEMPTS = 100;
  static readonly HDLC_BUFFER_MAX = 1024 * 1024; // 1MB

  /** The underlying TCP connection (serial, TCP, or BLE carrier) */
  connection: TCPConnection | undefined = undefined;
  
  /** Remote hostname or IP address */
  targetHost: string;
  
  /** Remote TCP port number */
  targetPort: number;
  
  /** HDLC framing middleware for encoding/decoding frames */
  private framingMiddleware: HDLCFraming = new HDLCFraming();
  
  /** Whether to automatically reconnect on disconnect */
  private shouldReconnect: boolean = true;
  
  /** Whether a reconnection attempt is currently in progress */
  private reconnecting: boolean = false;
  
  /** Whether this interface was spawned from a server (not a client-initiated connection) */
  private isSpawnedFromServer: boolean = false;
  
  /** Whether event handlers have been set up (prevents duplicate registration) */
  private handlersSetup: boolean = false;
  
  /** Count of reconnection attempts (reset on successful connection) */
  private reconnectAttempts: number = 0;
  
  /** Whether a connection attempt is currently in progress */
  private isConnecting: boolean = false;
  
  /** Timeout handle for reconnection attempts */
  private reconnectionTimeout?: NodeJS.Timeout;

  /**
   * Creates a TCPClientInterface instance
   * @param config Validated configuration object
   * @param connectedSocket Already connected socket (from server)
   */
  constructor(config: ValidatedConfig, connectedSocket?: net.Socket) {
    super();

    this.IN = true;
    this.OUT = false;
    this.mode = IFMode.FULL;
    this.hwMtu = TCPClientInterface.HW_MTU;
    this.bitrate = TCPClientInterface.BITRATE_GUESS;

    if (connectedSocket) {
      // Spawned from server - wrap existing socket
      this.connection = new TCPConnection(connectedSocket);
      this.targetHost = connectedSocket.remoteAddress || 'unknown';
      this.targetPort = connectedSocket.remotePort || 0;
      this.isSpawnedFromServer = true;
      this.setupConnectionHandlers();
      this.online = true;
    } else {
      // Client initiating connection
      this.name = config.name;
      this.targetHost = config.host;
      this.targetPort = config.port;
      this.isSpawnedFromServer = false;
    }

    this.online = connectedSocket ? true : false;
  }

  /**
   * Perform async initialization by connecting to server
   * @returns {Promise<void>}
   * @override
   * @protected
   */
  protected async performInitialization(): Promise<void> {
    if (!this.connection) {
      await this.connectAsync();
    }
  }

  /**
   * Connects to the remote TCP server using TCPConnection (async version)
   * @returns {Promise<void>}
   * @private
   */
  private async connectAsync(): Promise<void> {
    if (this.isConnecting) {
      rnsLog(`Connection already in progress to ${this.targetHost}:${this.targetPort}`, LogLevel.DEBUG);
      return;
    }

    this.isConnecting = true;

    try {
      rnsLog(`Connecting to TCP server at ${this.targetHost}:${this.targetPort}...`, LogLevel.VERBOSE);

      const config: TCPConfig = {
        host: this.targetHost,
        port: this.targetPort,
        timeout: 5000,
        keepAlive: true
      };

      this.connection = new TCPConnection(config);
      this.setupConnectionHandlers();

      // Open connection
      await this.connection.open();
      rnsLog(`Connected to ${this.targetHost}:${this.targetPort}`, LogLevel.INFO);
      this.online = true;
      this.isConnecting = false;
    } catch (err) {
      rnsLog(`Failed to connect: ${(err as Error).message}`, LogLevel.ERROR);
      this.online = false;
      this.isConnecting = false;
      throw err;
    }
  }

  /**
   * Connects to the remote TCP server using TCPConnection (legacy sync wrapper)
   */
  connect(): void {
    this.connectAsync().catch(err => {
      rnsLog(`Connection failed: ${err.message}`, LogLevel.ERROR);
    });
  }

  /**
   * Sets up event handlers for the TCPConnection
   * @private
   */
  private setupConnectionHandlers(): void {
    if (!this.connection) return;

    // Remove any existing handlers to prevent duplicates
    if (this.handlersSetup) {
      this.connection.removeAllListeners();
    }
    this.handlersSetup = true;

    // Handle incoming data - process HDLC frames
    this.connection.on('data', (data: Buffer) => {
      this.handleData(data);
    });

    // Handle disconnect - trigger reconnection if not spawned from server
    this.connection.on('disconnect', () => {
      rnsLog(`Connection closed to ${this.targetHost}:${this.targetPort}`, LogLevel.WARNING);
      this.online = false;

      if (!this.isSpawnedFromServer && this.shouldReconnect && !this.reconnecting) {
        this.reconnect();
      }
    });

    // Handle connection errors
    this.connection.on('error', (err: Error) => {
      rnsLog(`Socket error: ${err.message}`, LogLevel.ERROR);
      this.online = false;
    });

    // Handle successful connection
    this.connection.on('connect', () => {
      rnsLog(`TCP connection established to ${this.targetHost}:${this.targetPort}`, LogLevel.VERBOSE);
    });
  }

  /**
   * Initiates reconnection to the TCP server.
   * Schedules reconnection attempts recursively without blocking.
   * @private
   */
  private reconnect(): void {
    if (this.reconnecting) return;

    this.reconnecting = true;
    this.attemptReconnect();
  }

  /**
   * Attempts one reconnection cycle.
   * Recursively schedules itself until connected or max attempts reached.
   * @returns {void}
   * @private
   */
  private attemptReconnect(): void {
    // Check if reconnected
    if (this.online) {
      rnsLog(`Successfully reconnected to ${this.targetHost}:${this.targetPort}`, LogLevel.INFO);
      this.reconnecting = false;
      this.reconnectAttempts = 0; // Reset counter on successful connection
      return;
    }

    // Check if should stop
    if (!this.shouldReconnect) {
      this.reconnecting = false;
      return;
    }

    // Check if max attempts reached
    if (this.reconnectAttempts >= TCPClientInterface.MAX_RECONNECT_ATTEMPTS) {
      rnsLog(`Maximum reconnection attempts (${TCPClientInterface.MAX_RECONNECT_ATTEMPTS}) reached for ${this.targetHost}:${this.targetPort}`, LogLevel.ERROR);
      this.reconnecting = false;
      return;
    }

    // Schedule reconnection attempt after delay
    this.reconnectionTimeout = setTimeout(async () => {
      this.reconnectAttempts++;
      rnsLog(`Attempting to reconnect to ${this.targetHost}:${this.targetPort} (attempt ${this.reconnectAttempts}/${TCPClientInterface.MAX_RECONNECT_ATTEMPTS})...`, LogLevel.VERBOSE);
      
      try {
        if (this.connection) {
          await this.connection.open();
          this.online = true;
        } else {
          this.connect();
        }
        // Check status immediately
        setImmediate(() => this.attemptReconnect());
      } catch (e) {
        rnsLog(`Reconnect attempt failed: ${(e as Error).message}`, LogLevel.DEBUG);
        // Schedule next attempt
        this.reconnectionTimeout = setTimeout(() => this.attemptReconnect(), TCPClientInterface.RECONNECT_WAIT * 1000);
      }
    }, this.reconnectAttempts === 0 ? 0 : TCPClientInterface.RECONNECT_WAIT * 1000);
  }

  /**
   * Handles incoming data using HDLCFraming middleware.
   * Decodes HDLC frames and processes each complete frame.
   * @param data The received data
   */
  private handleData(data: Buffer): void {
    // Use middleware to decode frames
    const frames = this.framingMiddleware.decode(data);
    
    // Process each complete frame
    for (const frame of frames) {
      this.processIncoming(frame);
    }
  }

  /**
   * Processes incoming frame data
   * @param data The frame data to process
   */
  private processIncoming(data: Buffer): void {
    if (this.online) {
      this.rxb += data.length;
      
      // Debug: Parse and log packet header info
      if (data.length >= 2 + TRUNCATED_HASH_BYTES + 1) {
        const flags = data[0];
        const hops = data[1];
        const packetType = flags & 0b00000011;
        const contextFlag = (flags & 0b00100000) >> 5;
        const headerType = (flags & 0b01000000) >> 6;
        
        // Extract destination hash (position depends on header type)
        const DST_LEN = TRUNCATED_HASH_BYTES;
        let destHash: Buffer;
        let context: number;
        
        if (headerType === 1) { // HEADER_2
          destHash = data.subarray(2 + DST_LEN, 2 + DST_LEN * 2);
          context = data[2 + DST_LEN * 2];
        } else { // HEADER_1
          destHash = data.subarray(2, 2 + DST_LEN);
          context = data[2 + DST_LEN];
        }
        
        const packetTypeNames = ['DATA', 'ANNOUNCE', 'LINKREQUEST', 'PROOF'];
        const contextNames: {[key: number]: string} = {
          0x00: 'NONE', 0x01: 'RESOURCE', 0x02: 'RESOURCE_ADV', 0x03: 'RESOURCE_REQ',
          0x04: 'RESOURCE_HMU', 0x05: 'RESOURCE_PRF', 0x06: 'RESOURCE_ICL', 
          0x07: 'RESOURCE_RCL', 0x08: 'CACHE_REQUEST', 0x09: 'REQUEST',
          0x0a: 'RESPONSE', 0x0b: 'PATH_RESPONSE', 0x0c: 'COMMAND',
          0x0d: 'COMMAND_STATUS', 0x0e: 'CHANNEL', 0xfa: 'KEEPALIVE', 0xfb: 'LRPROOF'
        };
        
        console.log(
          `[TCP-RX] [${this.name}] ${packetTypeNames[packetType] || 'UNKNOWN'} ` +
          `ctx=${contextNames[context] || context.toString(16)} ` +
          `dst=${destHash.toString('hex')} ` +
          `hops=${hops} len=${data.length}`
        );
      }
      
      // Emit data event for Transport to handle
      this.emit('inbound', data);
    }
  }

  // `read loop` makes no sense in typescript with event-based socket handling
  // unlike in python where it is a real loop running in a separate thread.
  // keep the method for reference only
  // /**
  //  * Starts the read loop
  //  */
  // private startReadLoop(): void {
  //   // TODO: Complex - requires implementing Transport.synthesize_tunnel() and coordination with Transport layer
  //   // Event-based data handling via socket.on('data') is already functioning
  // }

  /**
   * Processes outgoing data using HDLCFraming middleware.
   * Encodes data with HDLC framing before transmission.
   * @param data The data to transmit
   */
  processOutgoing(data: Buffer): void {
    if (!this.online || !this.connection || !this.connection.isConnected()) return;

    try {
      // Use middleware to encode frame
      const framed = this.framingMiddleware.encode(data);
      
      this.connection.write(framed).catch(err => {
        rnsLog(`Error sending data: ${err.message}`, LogLevel.ERROR);
        this.online = false;
      });
      
      this.txb += data.length;
    } catch (e) {
      rnsLog(`Error sending data: ${(e as Error).message}`, LogLevel.ERROR);
      this.online = false;
    }
  }

  /**
   * Detaches the interface and closes the connection
   * @returns {Promise<void>}
   */
  async detach(): Promise<void> {
    this.shouldReconnect = false;
    this.online = false;
    this.reconnecting = false;
    
    // Clear reconnection timeout
    if (this.reconnectionTimeout) {
      clearTimeout(this.reconnectionTimeout);
      this.reconnectionTimeout = undefined;
    }

    if (this.connection) {
      try {
        rnsLog(`Detaching ${this}`, LogLevel.DEBUG);
        
        // Remove all event handlers before closing
        if (this.handlersSetup) {
          this.connection.removeAllListeners();
          this.handlersSetup = false;
        }
        
        // Close with 5 second timeout
        await Promise.race([
          this.connection.close(),
          new Promise((_, reject) => 
            setTimeout(() => reject(new Error('TCP detach timeout')), 5000)
          )
        ]).catch(e => {
          rnsLog(`Error while closing connection for ${this}: ${(e as Error).message}`, LogLevel.DEBUG);
        });
        
        this.connection = undefined;
      } catch (e) {
        rnsLog(`Error while closing connection for ${this}: ${(e as Error).message}`, LogLevel.DEBUG);
      }
    }
  }

  /**
   * String representation
   */
  toString(): string {
    return `TCPClientInterface[${this.name}:${this.targetHost}:${this.targetPort}]`;
  }
}

/**
 * TCP server interface for accepting incoming connections.
 * 
 * This interface listens on a TCP port and accepts incoming connections from remote Reticulum
 * nodes. Each accepted connection is wrapped in a TCPClientInterface instance for communication.
 * 
 * Features:
 * - Server socket listening on configurable host and port
 * - Automatic client interface creation for accepted connections
 * - Configurable backlog and connection handling
 * - Support for IPv4 and IPv6 addresses
 * - Client connection lifecycle management
 * 
 * Configuration requires:
 * - listen_address: IP address to listen on (default: 0.0.0.0)
 * - listen_port: TCP port number to listen on
 * 
 * Optional configuration:
 * - mtu: Maximum transmission unit for connections (default: auto-computed)
 */
export class TCPServerInterface extends Interface {
  static readonly HW_MTU = 262144;
  static readonly BITRATE_GUESS = 10 * 1000 * 1000;
  static readonly DEFAULT_IFAC_SIZE = 16;

  /** Local IP address to bind to (default: 0.0.0.0 for all interfaces) */
  bindAddress: string = '0.0.0.0';
  
  /** Local TCP port to listen on */
  bindPort: number;
  
  /** The Node.js TCP server instance */
  server: net.Server | undefined = undefined;
  
  /** Map of spawned client interfaces by client address (remoteAddr:remotePort) */
  spawnedInterfaces: Map<string, TCPClientInterface> = new Map();

  /**
   * Returns the number of connected clients
   */
  clientCount(): number {
    return this.spawnedInterfaces.size;
  }

  /**
   * Creates a TCPServerInterface instance
   * @param config Validated configuration object
   */
  constructor(config: ValidatedConfig) {
    super();

    this.mode = IFMode.FULL;
    this.hwMtu = TCPServerInterface.HW_MTU;
    this.bitrate = TCPServerInterface.BITRATE_GUESS;

    this.name = config.name;
    this.bindAddress = config.address;
    this.bindPort = config.port;
  }

  /**
   * Performs async initialization by starting the TCP server.
   * Called by base class initialize() method.
   * 
   * @returns {Promise<void>}
   * @throws {Error} If server cannot bind to the specified address/port
   * @override
   * @protected
   */
  protected async performInitialization(): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      try {
        this.server = net.createServer((socket) => {
          this.handleClientConnection(socket);
        });

        // Register error handler BEFORE listen() to catch immediate errors
        this.server.on('error', (err) => {
          rnsLog(`Server error: ${err.message}`, LogLevel.ERROR);
          this.online = false;
          reject(err);
        });

        // Start listening - only resolve when actually listening
        this.server.listen(this.bindPort, this.bindAddress, () => {
          rnsLog(`TCP server listening on ${this.bindAddress}:${this.bindPort}`, LogLevel.INFO);
          this.online = true;
          resolve();
        });
      } catch (e) {
        rnsLog(`Error starting TCP server: ${(e as Error).message}`, LogLevel.ERROR);
        this.online = false;
        reject(e);
      }
    });
  }

  /**
   * Handles new client connections
   * @param socket The client socket
   */
  private handleClientConnection(socket: net.Socket): void {
    const clientAddr = `${socket.remoteAddress}:${socket.remotePort}`;
    rnsLog(`New client connection from ${clientAddr}`, LogLevel.VERBOSE);

    try {
      // Create a minimal config for spawned interface
      const clientConfig: ValidatedConfig = {
        name: `${this.name}_client_${clientAddr}`,
        host: socket.remoteAddress || 'unknown',
        port: socket.remotePort || 0
      };

      // Create spawned client interface with existing socket
      const clientInterface = new TCPClientInterface(clientConfig, socket);
      
      // Track spawned interface
      this.spawnedInterfaces.set(clientAddr, clientInterface);

      // Remove from map when client disconnects
      socket.on('close', () => {
        rnsLog(`Client ${clientAddr} disconnected`, LogLevel.VERBOSE);
        this.spawnedInterfaces.delete(clientAddr);
      });
    } catch (e) {
      rnsLog(`Error spawning client interface for ${clientAddr}: ${(e as Error).message}`, LogLevel.ERROR);
      socket.destroy();
    }
  }

  /**
   * Processes outgoing data (no-op for server)
   * @param data The data to transmit
   */
  processOutgoing(data: Buffer): void {
    // Server doesn't send data directly
  }

  /**
   * Detaches the interface and closes the server
   * @returns {Promise<void>}
   */
  async detach(): Promise<void> {
    this.online = false;

    // Close all spawned client interfaces
    for (const [clientAddr, clientInterface] of this.spawnedInterfaces) {
      try {
        rnsLog(`Detaching client interface ${clientAddr}`, LogLevel.DEBUG);
        await clientInterface.detach();
      } catch (e) {
        rnsLog(`Error detaching client ${clientAddr}: ${(e as Error).message}`, LogLevel.DEBUG);
      }
    }
    this.spawnedInterfaces.clear();

    // Close the server
    if (this.server) {
      try {
        rnsLog(`Detaching ${this}`, LogLevel.DEBUG);
        
        // Close with 5 second timeout
        await Promise.race([
          new Promise<void>((resolve, reject) => {
            this.server!.close((err) => {
              if (err) reject(err);
              else resolve();
            });
          }),
          new Promise((_, reject) => 
            setTimeout(() => reject(new Error('TCP server detach timeout')), 5000)
          )
        ]).catch(e => {
          rnsLog(`Error while closing server for ${this}: ${(e as Error).message}`, LogLevel.DEBUG);
        });
        
        this.server = undefined;
      } catch (e) {
        rnsLog(`Error while closing server for ${this}: ${(e as Error).message}`, LogLevel.DEBUG);
      }
    }
  }

  /**
   * String representation
   */
  toString(): string {
    return `TCPServerInterface[${this.name}:${this.bindAddress}:${this.bindPort}]`;
  }
}
