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

// TypeScript implementation of BackboneInterface.py from Reticulum
// NOTE: Linux-only high-performance epoll-based interface
// TODO: Implement epoll-based socket multiplexing

import { Interface, IFMode } from './Interface';
import { Transport } from '../Transport';
import { rnsLog, LogLevel } from '../RNS';

/**
 * Backbone interface for Linux epoll-based high-performance I/O
 * This interface uses efficient epoll multiplexing to manage multiple sockets
 */
export class BackboneInterface extends Interface {
  static readonly HW_MTU = 1048576;
  static readonly BITRATE_GUESS = 1_000_000_000; // 1 Gbps
  static readonly DEFAULT_IFAC_SIZE = 16;
  static readonly AUTOCONFIGURE_MTU = true;

  // Static listener management for epoll backend
  private static listeners: BackboneInterface[] = [];
  private static epollFd: number | undefined = undefined;

  bindAddress: string;
  bindPort: number;

  /**
   * Creates a BackboneInterface instance
   * @param owner The owning Reticulum instance
   * @param configuration Configuration object
   */
  constructor(owner: any, configuration: any) {
    super();

    this.mode = IFMode.FULL;
    this.hwMtu = BackboneInterface.HW_MTU;
    this.bitrate = BackboneInterface.BITRATE_GUESS;
    this.IN = true;
    this.OUT = false;
    this.name = 'Backbone';

    const config = Interface.getConfigObj(configuration);
    this.bindAddress = config.address || '0.0.0.0';
    this.bindPort = parseInt(config.port) || 6377;

    rnsLog('BackboneInterface created (Linux epoll support required)', LogLevel.INFO);
    
    // TODO: Initialize epoll and start listening
    this.online = true;
  }

  /**
   * Adds a listener for the backbone interface
   * @param interface The interface to listen on
   * @param bindAddress Address to bind to
   * @param socketType Socket type (AF_INET or AF_UNIX)
   */
  static addListener(
    interface: BackboneInterface,
    bindAddress: string,
    socketType: number = AF_INET // AF_INET
  ): void {
    BackboneInterface.listeners.push(interface);
    rnsLog(`Added backbone listener: ${bindAddress}`, LogLevel.DEBUG);
    
    // TODO: Set up epoll listener for this interface
  }

  /**
   * Adds a client socket to the backbone
   * @param clientSocket The client socket
   * @param spawned The spawned interface
   */
  static addClientSocket(clientSocket: any, spawned: any): void {
    // TODO: Register socket with epoll backend
    rnsLog(`Added client socket to backbone`, LogLevel.DEBUG);
  }

  /**
   * Signals that interface is ready to transmit
   * @param iface The interface
   */
  static txReady(iface: any): void {
    // TODO: Mark interface as ready for transmission in epoll
  }

  /**
   * Deregisters listeners from backbone
   */
  static deregisterListeners(): void {
    rnsLog('Deregistering backbone listeners', LogLevel.DEBUG);
    BackboneInterface.listeners = [];
    // TODO: Clean up epoll resources
  }

  /**
   * Processes outgoing data (no-op for backbone)
   * @param data The data to transmit
   */
  processOutgoing(data: Buffer): void {
    // Backbone doesn't send data directly
  }

  /**
   * String representation
   */
  toString(): string {
    return `BackboneInterface[${this.bindAddress}:${this.bindPort}]`;
  }
}
