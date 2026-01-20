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
import { Reticulum } from '../Reticulum';
import { rnsLog, LogLevel } from '../RNS';
import { BackboneInterfaceHelpers } from './BackboneInterface';
import { ConfigObj } from '../vendor/config_object';
import { validateConfig, LocalClientInterfaceSchema, LocalServerInterfaceSchema } from './InterfaceSchema';

/**
 * Local client interface for connecting to a shared Reticulum instance over TCP/Unix socket
 */
export class LocalClientInterface extends Interface {
  static readonly RECONNECT_WAIT = 8;
  static readonly AUTOCONFIGURE_MTU = true;

  /**
   * Create a LocalClientInterface from a configuration object
   * @param {any} owner - The owning Reticulum instance
   * @param {ConfigObj} configuration - Configuration from config file
   * @returns {LocalClientInterface} New interface instance
   */
  static fromConfig(configuration: ConfigObj): LocalClientInterface {
    const config = validateConfig(configuration, LocalClientInterfaceSchema, 'LocalClientInterface');
    return new LocalClientInterface(
      config.name,
      config.target_port,
      undefined,
      config.socket_path
    );
  }

  epollBackend: boolean = false;
  hwMtu: number = 262144;
  online: boolean = false;
  socketPath?: string;
  socket?: any; // Node.js Net.Socket or similar
  targetIp?: string;
  targetPort?: number;
  reconnecting: boolean = false;
  neverConnected: boolean = true;
  frameBuffer: Buffer = Buffer.alloc(0);
  transmitBuffer: Buffer = Buffer.alloc(0);
  writing: boolean = false;
  forcebitrate: boolean = false;
  sendLock: any = undefined; // For bitrate simulation
  isConnectedToSharedInstance: boolean = false;

  /**
   * Creates a LocalClientInterface instance
   * @param name Interface name
   * @param targetPort TCP port to connect to
   * @param connectedSocket Already connected socket (for accepted connections)
   * @param socketPath Unix socket path (if supported)
   */
  constructor(
    name: string,
    targetPort?: number,
    connectedSocket?: any,
    socketPath?: string
  ) {
    super();

    if (socketPath && Reticulum.getInstance()?.useAFUnix) {
      this.socketPath = `\0rns/${socketPath}`;
    } else {
      this.socketPath = undefined;
    }

    this.IN = true;
    this.OUT = false;
    this.name = name;
    this.mode = IFMode.FULL;
    this.online = false;
    this.detached = false;

    if (connectedSocket) {
      this.socket = connectedSocket;
      this.targetIp = undefined;
      this.targetPort = undefined;
      this.isConnectedToSharedInstance = false;
    } else if (this.socketPath) {
      this.targetIp = undefined;
      this.targetPort = undefined;
      this.connect();
    } else if (targetPort) {
      this.targetIp = '127.0.0.1';
      this.targetPort = targetPort;
      this.connect();
    }

    this.bitrate = 1_000_000_000;
    this.online = true;

    // Start read loop if not using epoll backend
    if (!connectedSocket && !this.epollBackend) {
      setImmediate(() => this.readLoop());
    }
  }

  /**
   * Checks if interface should apply ingress limiting
   * @returns Always false for local interfaces
   */
  shouldIngressLimit(): boolean {
    return false;
  }

  /**
   * Connects to the remote Reticulum instance
   */
  connect(): void {
    // TODO: Implement socket connection based on Node.js networking API
    // For now, placeholder implementation
    this.online = true;
    this.isConnectedToSharedInstance = true;
    this.neverConnected = false;
  }

  /**
   * Attempts to reconnect to the remote instance
   */
  async reconnect(): Promise<void> {
    if (!this.isConnectedToSharedInstance) {
      rnsLog(
        'Attempt to reconnect on a non-initiator shared local interface. This should not happen.',
        LogLevel.ERROR
      );
      throw new Error('Attempt to reconnect on a non-initiator local interface');
    }

    if (this.reconnecting) return;

    this.reconnecting = true;
    let attempts = 0;

    while (!this.online) {
      await new Promise(resolve => setTimeout(resolve, LocalClientInterface.RECONNECT_WAIT * 1000));
      attempts++;

      try {
        this.connect();
      } catch (e) {
        rnsLog(
          `Connection attempt for ${this} failed: ${(e as Error).message}`,
          LogLevel.DEBUG
        );
      }
    }

    if (!this.neverConnected) {
      rnsLog(`Reconnected socket for ${this}.`, LogLevel.INFO);
    }

    this.reconnecting = false;

    if (!this.epollBackend) {
      setImmediate(() => this.readLoop());
    }

    // Trigger shared connection reappeared event
    setTimeout(() => {
      this.owner.sharedConnectionReappeared();
    }, (LocalClientInterface.RECONNECT_WAIT + 2) * 1000);
  }

  /**
   * Processes incoming data from the interface
   * @param data The received data
   */
  processIncoming(data: Buffer): void {
    this.rxb += data.length;
    if (this.parentInterface) {
      this.parentInterface.rxb += data.length;
    }

    try {
      this.owner.inbound(data, this);
    } catch (e) {
      rnsLog(
        `An error in the processing of an incoming frame for ${this}: ${(e as Error).message}`,
        LogLevel.ERROR
      );
    }
  }

  /**
   * Processes outgoing data to be transmitted
   * @param data The data to transmit
   */
  processOutgoing(data: Buffer): void {
    if (!this.online) return;

    try {
      if (this.epollBackend) {
        // Use transmit buffer for epoll backend
        let frameData = Buffer.concat([Buffer.from([HDLC.FLAG])]);
        frameData = Buffer.concat([frameData, HDLC.escape(data)]);
        frameData = Buffer.concat([frameData, Buffer.from([HDLC.FLAG])]);
        this.transmitBuffer = Buffer.concat([this.transmitBuffer, frameData]);
        // TODO: Signal to BackboneInterface that data is ready
      } else {
        this.writing = true;

        if (this.forcebitrate) {
          // Simulate bitrate by calculating send delay
          const byteLatency = 8 / this.bitrate;
          const delayMs = byteLatency * data.length * 1000;
          // TODO: Implement proper delay using async/await
        }

        // Frame the data with HDLC
        let frameData = Buffer.concat([Buffer.from([HDLC.FLAG])]);
        frameData = Buffer.concat([frameData, HDLC.escape(data)]);
        frameData = Buffer.concat([frameData, Buffer.from([HDLC.FLAG])]);

        // TODO: Send via socket
        this.writing = false;
        this.txb += frameData.length;
        if (this.parentInterface) {
          this.parentInterface.txb += frameData.length;
        }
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
   * Handles incoming HDLC-framed data
   * @param dataIn Raw frame data
   */
  handleHdlc(dataIn: Buffer): void {
    this.frameBuffer = Buffer.concat([this.frameBuffer, dataIn]);

    let flagsRemaining = true;
    while (flagsRemaining) {
      const frameStart = this.frameBuffer.indexOf(HDLC.FLAG);
      if (frameStart !== -1) {
        const frameEnd = this.frameBuffer.indexOf(HDLC.FLAG, frameStart + 1);
        if (frameEnd !== -1) {
          let frame = this.frameBuffer.subarray(frameStart + 1, frameEnd);
          frame = HDLC.unescape(frame);

          // Validate minimum header size
          if (frame.length > (Reticulum.HEADER_MINSIZE || 19)) {
            this.processIncoming(frame);
          }

          this.frameBuffer = this.frameBuffer.subarray(frameEnd);
        } else {
          flagsRemaining = false;
        }
      } else {
        flagsRemaining = false;
      }
    }
  }

  /**
   * Receives and processes data
   * @param dataIn Raw data from socket
   */
  receive(dataIn: Buffer): void {
    try {
      if (dataIn.length > 0) {
        this.handleHdlc(dataIn);
      } else {
        this.online = false;
        if (this.isConnectedToSharedInstance && !this.detached) {
          rnsLog(
            `Socket for ${this} was closed, attempting to reconnect...`,
            LogLevel.WARNING
          );
          this.owner.sharedConnectionDisappeared();
          this.reconnect().catch(e => {
            rnsLog(
              `Failed to reconnect: ${(e as Error).message}`,
              LogLevel.ERROR
            );
          });
        } else {
          this.teardown(true);
        }
      }
    } catch (e) {
      this.online = false;
      rnsLog(
        `An interface error occurred, the contained exception was: ${(e as Error).message}`,
        LogLevel.ERROR
      );
      rnsLog(`Tearing down ${this}`, LogLevel.ERROR);
      this.teardown();
    }
  }

  /**
   * Main read loop for receiving data
   */
  private async readLoop(): Promise<void> {
    try {
      this.frameBuffer = Buffer.alloc(0);
      
      while (true) {
        // TODO: Implement socket recv equivalent
        // For now, this is a placeholder
        const dataIn = Buffer.alloc(4096);
        
        if (dataIn.length > 0) {
          this.handleHdlc(dataIn);
        } else {
          this.online = false;
          if (this.isConnectedToSharedInstance && !this.detached) {
            rnsLog(
              `Socket for ${this} was closed, attempting to reconnect...`,
              LogLevel.WARNING
            );
            this.owner.sharedConnectionDisappeared();
            await this.reconnect();
          } else {
            this.teardown(true);
          }
          break;
        }
      }
    } catch (e) {
      this.online = false;
      rnsLog(
        `An interface error occurred, the contained exception was: ${(e as Error).message}`,
        LogLevel.ERROR
      );
      rnsLog(`Tearing down ${this}`, LogLevel.ERROR);
      this.teardown();
    }
  }

  /**
   * Detaches the interface and closes the socket
   */
  detach(): void {
    if (this.socket) {
      try {
        rnsLog(`Detaching ${this}`, LogLevel.DEBUG);
        this.detached = true;

        try {
          if (this.socket.destroy) {
            this.socket.destroy();
          }
        } catch (e) {
          rnsLog(`Error while closing socket for ${this}: ${(e as Error).message}`, LogLevel.DEBUG);
        }

        this.socket = undefined;
      } catch (e) {
        rnsLog(`Error in detach: ${(e as Error).message}`, LogLevel.DEBUG);
      }
    }
  }

  /**
   * Tears down the interface and removes it from Transport
   * @param noWarning If true, don't log tear down warning
   */
  teardown(noWarning: boolean = false): void {
    this.online = false;
    this.OUT = false;
    this.IN = false;

    // Remove from transport interfaces
    this.owner.interfaces = this.owner.interfaces.filter(i => i !== this);
    this.owner.localClientInterfaces = this.owner.localClientInterfaces.filter(i => i !== this);

    if (this.parentInterface && this.parentInterface instanceof LocalServerInterface) {
      this.parentInterface.clientsConnected = Math.max(0, this.parentInterface.clientsConnected - 1);
      if (this.owner.owner) {
        // TODO: Call _should_persist_data on owner
      }
    }

    if (!noWarning) {
      rnsLog(
        `The interface ${this} experienced an unrecoverable error and is being torn down. ` +
        `Restart Reticulum to attempt to open this interface again.`,
        LogLevel.ERROR
      );
    }

    if (this.isConnectedToSharedInstance) {
      if (!noWarning) {
        rnsLog(
          'Permanently lost connection to local shared RNS instance. Exiting now.',
          LogLevel.CRITICAL
        );
      }
      // TODO: RNS.exit()
    }
  }

  /**
   * String representation of the interface
   */
  toString(): string {
    if (this.socketPath) {
      return `LocalInterface[${this.socketPath.replace('\0', '')}]`;
    } else {
      return `LocalInterface[${this.targetPort}]`;
    }
  }
}

/**
 * Local server interface for accepting connections from local clients
 */
export class LocalServerInterface extends Interface {
  static readonly AUTOCONFIGURE_MTU = true;

  /**
   * Create a LocalServerInterface from a configuration object
   * @param {ConfigObj} configuration - Configuration from config file
   * @returns {LocalServerInterface} New interface instance
   */
  static fromConfig(configuration: ConfigObj): LocalServerInterface {
    const config = validateConfig(configuration, LocalServerInterfaceSchema, 'LocalServerInterface');
    return new LocalServerInterface(
      config.bind_port,
      config.socket_path
    );
  }

  epollBackend: boolean = false;
  bindIp: string = '127.0.0.1';
  bindPort: number | undefined = undefined;
  socketPath: string | undefined = undefined;
  clientsConnected: number = 0;
  server: any = undefined;
  isLocalSharedInstance: boolean = false;
  forceBitrate?: boolean;

  /**
   * Returns the number of connected clients
   */
  clientCount(): number {
    return this.clientsConnected;
  }

  /**
   * Creates a LocalServerInterface instance
   * @param bindPort TCP port to bind to
   * @param socketPath Unix socket path
   */
  constructor(bindPort?: number, socketPath?: string) {
    super();

    this.online = false;
    this.clientsConnected = 0;

    if (socketPath && Reticulum.getInstance()?.useAFUnix) {
      this.socketPath = `\0rns/${socketPath}`;
    } else {
      this.socketPath = undefined;
    }

    this.IN = true;
    this.OUT = false;
    this.name = 'Reticulum';
    this.mode = IFMode.FULL;

    this.isLocalSharedInstance = true;

    if (socketPath && this.epollBackend) {
      this.bindPort = undefined;
      // TODO: Use BackboneInterface.add_listener
    } else if (bindPort) {
      this.bindPort = bindPort;
      // TODO: Start TCP server
    }

    this.bitrate = 1_000_000_000;
    this.online = true;
  }

  /**
   * Handles an incoming client connection
   * @param handler Connection handler or socket
   */
  incomingConnection(handler: any): boolean {
    if (this.epollBackend) {
      // Handler is the client socket
      const clientSocket = handler;
      let interfaceName: string;

      if (clientSocket.remoteFamily === 'IPv4' || clientSocket.remoteFamily === 'IPv6') {
        interfaceName = String(clientSocket.remotePort);
      } else {
        // Unix socket
        interfaceName = `${this.clientsConnected}@${this.socketPath}`;
      }

      const spawnedInterface = new LocalClientInterface(
        interfaceName,
        undefined,
        clientSocket,
        undefined
      );
      spawnedInterface.OUT = this.OUT;
      spawnedInterface.IN = this.IN;
      spawnedInterface.socket = clientSocket;
      spawnedInterface.parentInterface = this;
      spawnedInterface.bitrate = this.bitrate;

      if (clientSocket.remoteFamily === 'IPv4' || clientSocket.remoteFamily === 'IPv6') {
        spawnedInterface.targetIp = clientSocket.remoteAddress;
        spawnedInterface.targetPort = clientSocket.remotePort;
      } else {
        // Unix socket
        spawnedInterface.targetIp = undefined;
        spawnedInterface.targetPort = undefined;
        spawnedInterface.socketPath = this.socketPath;
      }

      if (this.forceBitrate) {
        spawnedInterface.forcebitrate = this.forceBitrate;
      }

      this.owner.interfaces.push(spawnedInterface);
      this.owner.localClientInterfaces.push(spawnedInterface);
      BackboneInterfaceHelpers.addClientSocket(clientSocket, spawnedInterface);
      this.clientsConnected++;
      return true;
    } else {
      // Non-epoll backend (handler is a request handler with client_address)
      const interfaceName = String(handler.client_address[1]);
      const spawnedInterface = new LocalClientInterface(
        interfaceName,
        undefined,
        handler.request,
        undefined
      );
      spawnedInterface.OUT = this.OUT;
      spawnedInterface.IN = this.IN;
      spawnedInterface.targetIp = handler.client_address[0];
      spawnedInterface.targetPort = handler.client_address[1];
      spawnedInterface.parentInterface = this;
      spawnedInterface.bitrate = this.bitrate;

      if (this.forceBitrate) {
        spawnedInterface.forcebitrate = this.forceBitrate;
      }

      this.owner.interfaces.push(spawnedInterface);
      this.owner.localClientInterfaces.push(spawnedInterface);
      this.clientsConnected++;
      // Note: No need to call readLoop() - Node.js sockets are event-driven
      // and automatically emit 'data' events when data arrives
      return true;
    }
  }

  /**
   * Processes outgoing data (no-op for server)
   * @param data Data to send
   */
  processOutgoing(data: Buffer): void {
    // Server interface doesn't send data directly
  }

  /**
   * String representation of the interface
   */
  toString(): string {
    if (this.socketPath) {
      return `Shared Instance[${this.socketPath.replace('\0', '')}]`;
    } else {
      return `Shared Instance[${this.bindPort}]`;
    }
  }
}
