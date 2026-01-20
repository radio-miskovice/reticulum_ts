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

// TypeScript implementation of I2PInterface.py from Reticulum
// NOTE: I2P tunnel management with async event loop support

import { Interface, IFMode } from './Interface';
import { rnsLog, LogLevel } from '../RNS';
import { Reticulum } from '../Reticulum';

/**
 * I2P controller for managing tunnels
 */
export class I2PController {
  rnsStoragePath: string;
  running: boolean = false;

  /**
   * Creates an I2PController instance
   * @param rnsStoragePath Path to RNS storage directory
   */
  constructor(rnsStoragePath: string) {
    this.rnsStoragePath = rnsStoragePath;
    rnsLog('I2PController initialized', LogLevel.DEBUG);
  }

  /**
   * Starts the I2P controller
   */
  start(): void {
    this.running = true;
    // TODO: Initialize I2P tunneling
    rnsLog('I2PController started', LogLevel.DEBUG);
  }

  /**
   * Stops the I2P controller
   */
  stop(): void {
    this.running = false;
    // TODO: Shutdown I2P tunnels
    rnsLog('I2PController stopped', LogLevel.DEBUG);
  }

  /**
   * Gets a free local port
   * @returns An available port number
   */
  getFrePort(): number {
    // TODO: Implement port allocation
    return 7000;
  }

  /**
   * Creates a client tunnel to an I2P destination
   * @param owner The owning interface
   * @param i2pDestination Target I2P destination
   */
  clientTunnel(owner: any, i2pDestination: string): void {
    // TODO: Create I2P client tunnel
    rnsLog(`Creating client tunnel to ${i2pDestination}`, LogLevel.DEBUG);
  }

  /**
   * Creates a server tunnel
   * @param owner The owning interface
   */
  serverTunnel(owner: any): void {
    // TODO: Create I2P server tunnel
    rnsLog('Creating server tunnel', LogLevel.DEBUG);
  }
}

/**
 * I2P interface peer connection
 */
export class I2PInterfacePeer extends Interface {
  static readonly RECONNECT_WAIT = 15;
  static readonly I2P_USER_TIMEOUT = 45;
  static readonly I2P_PROBE_AFTER = 10;
  static readonly I2P_PROBE_INTERVAL = 9;
  static readonly I2P_PROBES = 5;

  parentInterface: any;
  name: string;
  targetI2pDest: string | undefined = undefined;
  socket: any = undefined;

  /**
   * Creates an I2PInterfacePeer instance
   * @param parentInterface The parent I2P interface
   * @param owner The owning Reticulum instance
   * @param name Peer name
   * @param targetI2pDest Target I2P destination
   * @param connectedSocket Existing socket
   */
  constructor(
    parentInterface: any,
    owner: any,
    name: string,
    targetI2pDest?: string,
    connectedSocket?: any
  ) {
    super();

    this.parentInterface = parentInterface;
    this.name = name;
    this.mode = IFMode.FULL;
    this.targetI2pDest = targetI2pDest || undefined;
    this.socket = connectedSocket || undefined;
  }

  /**
   * Processes incoming data
   * @param data The received data
   */
  processIncoming(data: Buffer): void {
    this.rxb += data.length;
    this.owner.inbound(data, this);
  }

  /**
   * Processes outgoing data
   * @param data The data to transmit
   */
  processOutgoing(data: Buffer): void {
    if (!this.socket) return;

    try {
      this.socket.write(data);
      this.txb += data.length;
    } catch (e) {
      rnsLog(`Error sending I2P data: ${(e as Error).message}`, LogLevel.ERROR);
    }
  }

  /**
   * String representation
   */
  toString(): string {
    return `I2PPeer[${this.name}]`;
  }
}

/**
 * I2P interface for anonymous network connectivity
 */
export class I2PInterface extends Interface {
  static readonly HW_MTU = 262144;
  static readonly BITRATE_GUESS = 1_000_000; // ~1 Mbps over I2P
  static readonly DEFAULT_IFAC_SIZE = 16;

  i2pController: I2PController;
  peers: Map<string, I2PInterfacePeer> = new Map();

  /**
   * Creates an I2PInterface instance
   * @param owner The owning Reticulum instance
   * @param configuration Configuration object
   */
  constructor(configuration: any) {
    super();

    this.hwMtu = I2PInterface.HW_MTU;
    this.bitrate = I2PInterface.BITRATE_GUESS;
    this.IN = true;
    this.OUT = true;

    // TODO: Create schema for I2PInterface and use validateConfig
    this.name = configuration.name || 'I2P';

    // Initialize I2P controller
    // const reticulum = Reticulum.getInstance();
    const rnsStoragePath = Reticulum.storagepath ?? './rns_storage';
    this.i2pController = new I2PController(rnsStoragePath);
    this.i2pController.start();

    this.online = true;
    rnsLog('I2PInterface initialized', LogLevel.INFO);
  }

  /**
   * Processes incoming data
   * @param data The received data
   */
  processIncoming(data: Buffer): void {
    this.rxb += data.length;
    try {
      this.owner.inbound(data, this);
    } catch (e) {
      rnsLog(`Error processing I2P data: ${(e as Error).message}`, LogLevel.ERROR);
    }
  }

  /**
   * Processes outgoing data
   * @param data The data to transmit
   */
  processOutgoing(data: Buffer): void {
    // Route to appropriate peer
    for (const peer of this.peers.values()) {
      peer.processOutgoing(data);
    }
    this.txb += data.length;
  }

  /**
   * String representation
   */
  toString(): string {
    return `I2PInterface[${this.name}]`;
  }
}
