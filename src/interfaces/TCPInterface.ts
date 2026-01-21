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

// TypeScript implementation of TCPInterface.py from Reticulum

import { Interface, IFMode, HDLC } from './Interface';
import { rnsLog, LogLevel } from '../RNS';
import * as net from 'net';
import { ValidatedConfig } from '../ConfigSchema';
import { TCPConnection, TCPConfig } from './PhysicalConnection';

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

  connection: TCPConnection | undefined = undefined;
  targetHost: string;
  targetPort: number;
  framebuffer: Buffer = Buffer.alloc(0);
  transmitBuffer: Buffer = Buffer.alloc(0);
  interfaceReady: boolean = true;
  private shouldReconnect: boolean = true;
  private reconnecting: boolean = false;
  private isSpawnedFromServer: boolean = false;

  /**
   * Creates a TCPClientInterface instance
   * @param config Validated configuration object
   * @param connectedSocket Already connected socket (from server)
   */
  constructor(config: ValidatedConfig, connectedSocket?: net.Socket) {
    super();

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
      
      // Note: Connection is started in finalInit() to avoid race conditions
      // where data arrives before the interface is fully registered with Transport
    }

    this.online = connectedSocket ? true : false;
  }

  /**
   * Complete initialization by connecting to server
   * Called after interface is registered with Transport
   */
  finalInit(): void {
    if (!this.connection) {
      this.connect();
    }
  }

  /**
   * Connects to the remote TCP server using TCPConnection
   */
  connect(): void {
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
      this.connection.open().then(() => {
        rnsLog(`Connected to ${this.targetHost}:${this.targetPort}`, LogLevel.INFO);
        this.online = true;
      }).catch(err => {
        rnsLog(`Failed to connect: ${err.message}`, LogLevel.ERROR);
        this.online = false;
      });
    } catch (e) {
      rnsLog(`Error connecting to TCP server: ${(e as Error).message}`, LogLevel.ERROR);
    }
  }

  /**
   * Sets up event handlers for the TCPConnection
   * @private
   */
  private setupConnectionHandlers(): void {
    if (!this.connection) return;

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
   * Attempts to reconnect to the TCP server
   * @private
   */
  private async reconnect(): Promise<void> {
    if (this.reconnecting) return;

    this.reconnecting = true;

    while (!this.online && this.shouldReconnect) {
      await new Promise(resolve => setTimeout(resolve, TCPClientInterface.RECONNECT_WAIT * 1000));
      
      rnsLog(`Attempting to reconnect to ${this.targetHost}:${this.targetPort}...`, LogLevel.VERBOSE);
      
      try {
        if (this.connection) {
          await this.connection.open();
          this.online = true;
        } else {
          this.connect();
        }
      } catch (e) {
        rnsLog(`Reconnect attempt failed: ${(e as Error).message}`, LogLevel.DEBUG);
      }
    }

    this.reconnecting = false;

    if (this.online) {
      rnsLog(`Successfully reconnected to ${this.targetHost}:${this.targetPort}`, LogLevel.INFO);
    }
  }

  /**
   * Handles incoming data
   * @param data The received data
   */
  private handleData(data: Buffer): void {
    this.framebuffer = Buffer.concat([this.framebuffer, data]);
    this.processFrames();
  }

  /**
   * Processes complete frames from the buffer
   */
  private processFrames(): void {
    // Standard HDLC framing
    let flagsRemaining = true;
    while (flagsRemaining) {
      const frameStart = this.framebuffer.indexOf(HDLC.FLAG);
      if (frameStart !== -1) {
        const frameEnd = this.framebuffer.indexOf(HDLC.FLAG, frameStart + 1);
        if (frameEnd !== -1) {
          // Extract frame between flags
          let frame = this.framebuffer.subarray(frameStart + 1, frameEnd);
          
          // Unescape HDLC sequences
          frame = HDLC.unescape(frame);
          
          // Process frame if it's large enough
          if (frame.length > 0) {
            this.processIncoming(frame);
          }
          
          // Remove processed frame from buffer
          this.framebuffer = this.framebuffer.subarray(frameEnd);
        } else {
          flagsRemaining = false;
        }
      } else {
        flagsRemaining = false;
      }
    }
  }

  /**
   * Processes incoming frame data
   * @param data The frame data to process
   */
  private processIncoming(data: Buffer): void {
    if (this.online) {
      this.rxb += data.length;
      // TODO: owner type is Transport but should support inbound() method - verify Transport.inbound() signature
      // the problem is that here we assume owner is Transport instance 
      // but Transport class has all members static only... 
      // it is not clear what Mark had in mind here
      // Python has peculiaritys with class and instance methods:
      // you may call static (class) methods on instances as well
      // TODO: need to figure out what was the intention here
      this.transport.inbound(data, this);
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
   * Processes outgoing data
   * @param data The data to transmit
   */
  processOutgoing(data: Buffer): void {
    if (!this.online || !this.connection || !this.connection.isConnected()) return;

    try {
      // Frame data with HDLC flags and escaping
      const escaped = HDLC.escape(data);
      const framed = Buffer.concat([
        Buffer.from([HDLC.FLAG]),
        escaped,
        Buffer.from([HDLC.FLAG])
      ]);
      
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

    if (this.connection) {
      try {
        rnsLog(`Detaching ${this}`, LogLevel.DEBUG);
        await this.connection.close();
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

  owner: any;
  bindAddress: string = '0.0.0.0';
  bindPort: number;
  server: net.Server | undefined = undefined;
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

    // Note: Server is started in finalInit() to avoid race conditions
    // where data arrives before the interface is fully registered with Transport
  }

  /**
   * Complete initialization by starting the server
   * Called after interface is registered with Transport
   */
  finalInit(): void {
    this.startServer();
  }

  /**
   * Starts the TCP server
   */
  private startServer(): void {
    try {
      this.server = net.createServer((socket) => {
        this.handleClientConnection(socket);
      });

      this.server.listen(this.bindPort, this.bindAddress, () => {
        rnsLog(`TCP server listening on ${this.bindAddress}:${this.bindPort}`, LogLevel.INFO);
        this.online = true;
      });

      this.server.on('error', (err) => {
        rnsLog(`Server error: ${err.message}`, LogLevel.ERROR);
      });
    } catch (e) {
      rnsLog(`Error starting TCP server: ${(e as Error).message}`, LogLevel.ERROR);
    }
  }

  /**
   * Handles new client connections
   * @param socket The client socket
   */
  private handleClientConnection(socket: net.Socket): void {
    const clientAddr = `${socket.remoteAddress}:${socket.remotePort}`;
    rnsLog(`New client connection from ${clientAddr}`, LogLevel.VERBOSE);

    // TODO: Create spawned interface for this client
  }

  /**
   * Processes outgoing data (no-op for server)
   * @param data The data to transmit
   */
  processOutgoing(data: Buffer): void {
    // Server doesn't send data directly
  }

  /**
   * String representation
   */
  toString(): string {
    return `TCPServerInterface[${this.name}:${this.bindAddress}:${this.bindPort}]`;
  }
}
