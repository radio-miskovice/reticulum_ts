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

import { Interface, IFMode } from './Interface';
import { rnsLog, LogLevel } from '../RNS';
import * as net from 'net';
// import * as os from 'os';
import { Transport } from '../Transport';
import type { ConfigItem } from '../vendor/config_object';

/**
 * KISS protocol constants for TCP transport
 */
class KISS {
  static readonly FEND = 0xC0;
  static readonly FESC = 0xDB;
  static readonly TFEND = 0xDC;
  static readonly TFESC = 0xDD;
  static readonly CMD_DATA = 0x00;
}

/**
 * HDLC framing for TCP transport
 */
class HDLC {
  static readonly FLAG = 0x7E;
  static readonly ESC = 0x7D;
  static readonly ESC_MASK = 0x20;

  static escape(data: Buffer): Buffer {
    const result: number[] = [];
    for (let i = 0; i < data.length; i++) {
      const byte = data[i];
      if (byte === HDLC.ESC) {
        result.push(HDLC.ESC, HDLC.ESC ^ HDLC.ESC_MASK);
      } else if (byte === HDLC.FLAG) {
        result.push(HDLC.ESC, HDLC.FLAG ^ HDLC.ESC_MASK);
      } else {
        result.push(byte);
      }
    }
    return Buffer.from(result);
  }

  static unescape(data: Buffer): Buffer {
    const result: number[] = [];
    let i = 0;
    while (i < data.length) {
      if (data[i] === HDLC.ESC && i + 1 < data.length) {
        const nextByte = data[i + 1];
        if (nextByte === (HDLC.FLAG ^ HDLC.ESC_MASK)) {
          result.push(HDLC.FLAG);
          i += 2;
        } else if (nextByte === (HDLC.ESC ^ HDLC.ESC_MASK)) {
          result.push(HDLC.ESC);
          i += 2;
        } else {
          result.push(data[i]);
          i++;
        }
      } else {
        result.push(data[i]);
        i++;
      }
    }
    return Buffer.from(result);
  }
}

/**
 * TCP client interface for network connectivity
 */
export class TCPClientInterface extends Interface {
  static readonly HW_MTU = 262144;
  static readonly BITRATE_GUESS = 10 * 1000 * 1000; // 10 Mbps
  static readonly DEFAULT_IFAC_SIZE = 16;
  static readonly RECONNECT_WAIT = 5;

  owner: Transport;
  socket: net.Socket | undefined = undefined;
  targetHost: string;
  targetPort: number;
  framebuffer: Buffer = Buffer.alloc(0);
  transmitBuffer: Buffer = Buffer.alloc(0);
  interfaceReady: boolean = true;

  /**
   * Creates a TCPClientInterface instance
   * @param owner The owning Reticulum instance
   * @param configuration Configuration object
   * @param connectedSocket Already connected socket
   */
  constructor(owner: any, configuration: ConfigItem, connectedSocket?: net.Socket) {
    super();

    this.owner = owner;
    this.mode = IFMode.FULL;
    this.hwMtu = TCPClientInterface.HW_MTU;
    this.bitrate = TCPClientInterface.BITRATE_GUESS;

    if (connectedSocket) {
      this.socket = connectedSocket;
      this.targetHost = 'unknown';
      this.targetPort = 0;
      // TODO: Get actual peer address
    } else {
      const config = Interface.getConfigObj(configuration);
      this.name = config.name || 'TCP';
      this.targetHost = config.host || 'localhost';
      this.targetPort = parseInt(config.port) || 5000;
      
      this.connect();
    }

    this.online = this.socket ? true : false;
  }

  /**
   * Connects to the remote TCP server
   */
  connect(): void {
    try {
      rnsLog(`Connecting to TCP server at ${this.targetHost}:${this.targetPort}...`, LogLevel.VERBOSE);

      this.socket = net.createConnection({
        host: this.targetHost,
        port: this.targetPort
      });

      this.socket.on('connect', () => {
        rnsLog(`Connected to ${this.targetHost}:${this.targetPort}`, LogLevel.INFO);
        this.online = true;
        // this is not needed with event-based data handling
        // kept only for reference
        // this.startReadLoop();
      });

      this.socket.on('data', (data) => {
        this.handleData(data); // this event replaces read loop
      });

      this.socket.on('close', () => {
        rnsLog(`Connection closed to ${this.targetHost}:${this.targetPort}`, LogLevel.WARNING);
        this.online = false;
        this.reconnect();
      });

      this.socket.on('error', (err) => {
        rnsLog(`Socket error: ${err.message}`, LogLevel.ERROR);
        this.online = false;
      });
    } catch (e) {
      rnsLog(`Error connecting to TCP server: ${(e as Error).message}`, LogLevel.ERROR);
    }
  }

  /**
   * Attempts to reconnect
   */
  private async reconnect(): Promise<void> {
    if (this.online) return;

    await new Promise(resolve => setTimeout(resolve, TCPClientInterface.RECONNECT_WAIT * 1000));
    rnsLog(`Attempting to reconnect to ${this.targetHost}:${this.targetPort}...`, LogLevel.VERBOSE);
    this.connect();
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
      this.owner.inbound(data, this);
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
    if (!this.online || !this.socket) return;

    try {
      // Frame data with HDLC flags and escaping
      const escaped = HDLC.escape(data);
      const framed = Buffer.concat([
        Buffer.from([HDLC.FLAG]),
        escaped,
        Buffer.from([HDLC.FLAG])
      ]);
      
      this.socket.write(framed);
      this.txb += data.length;
    } catch (e) {
      rnsLog(`Error sending data: ${(e as Error).message}`, LogLevel.ERROR);
      this.online = false;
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
 * TCP server interface for accepting remote connections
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
   * Gets the number of connected clients (computed property like Python)
   */
  get clients(): number {
    return this.spawnedInterfaces.size;
  }

  /**
   * Creates a TCPServerInterface instance
   * @param owner The owning Reticulum instance
   * @param configuration Configuration object
   */
  constructor(owner: any, configuration: ConfigItem) {
    super();

    this.owner = owner;
    this.mode = IFMode.FULL;
    this.hwMtu = TCPServerInterface.HW_MTU;
    this.bitrate = TCPServerInterface.BITRATE_GUESS;

    const config = Interface.getConfigObj(configuration);
    this.name = config.name || 'TCPServer';
    this.bindAddress = config.address || '0.0.0.0';
    this.bindPort = parseInt(config.port) || 5000;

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
