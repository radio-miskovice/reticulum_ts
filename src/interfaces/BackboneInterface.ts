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

/**
 * BackboneInterface compatibility layer
 * 
 * In the original Python implementation, BackboneInterface provides Linux-specific
 * epoll-based I/O multiplexing for high-performance networking. However, Node.js
 * already uses libuv which provides efficient event-driven I/O using epoll on Linux,
 * kqueue on macOS, and IOCP on Windows automatically.
 * 
 * Since Node.js handles async I/O efficiently by default, there's no need for a
 * separate epoll-based implementation. Instead, BackboneInterface and 
 * BackboneClientInterface are aliases to their TCP counterparts, providing API
 * compatibility while leveraging Node.js's built-in performance.
 * 
 * This approach:
 * - Maintains configuration compatibility with Python Reticulum
 * - Eliminates platform-specific code (BackboneInterface is Linux-only in Python)
 * - Leverages Node.js's cross-platform async I/O (libuv)
 * - Reduces code duplication and maintenance burden
 */

import { TCPServerInterface, TCPClientInterface } from './TCPInterface';
import { rnsLog, LogLevel } from '../RNS';
import { ValidatedConfig } from '../ConfigSchema';

/**
 * BackboneInterface is an alias for TCPServerInterface in the TypeScript implementation.
 * Node.js already provides efficient async I/O, so explicit epoll handling is unnecessary.
 */
export class BackboneInterface extends TCPServerInterface {
  constructor(configuration: ValidatedConfig) {
    super(configuration);
    rnsLog('BackboneInterface initialized (using Node.js libuv for efficient I/O)', LogLevel.DEBUG);
  }

  /**
   * String representation
   */
  toString(): string {
    return `BackboneInterface[${this.name}]`;
  }
}

/**
 * BackboneClientInterface is an alias for TCPClientInterface in the TypeScript implementation.
 * Node.js already provides efficient async I/O, so explicit epoll handling is unnecessary.
 */
export class BackboneClientInterface extends TCPClientInterface {
  constructor(configuration: ValidatedConfig, connectedSocket?: any) {
    super(configuration, connectedSocket);
  }

  /**
   * String representation
   */
  toString(): string {
    return `BackboneClientInterface[${this.name}:${this.targetHost}:${this.targetPort}]`;
  }
}

/**
 * Static helper methods for compatibility with Python BackboneInterface API.
 * These are no-op or minimal implementations since Node.js handles the underlying I/O.
 */
export class BackboneInterfaceHelpers {
  /**
   * Adds a listener (no-op in Node.js - handled by TCPServerInterface)
   */
  static addListener(_iface: any, _bindAddress: any, _socketType?: any): void {
    rnsLog('BackboneInterface.addListener called (no-op - Node.js handles I/O)', LogLevel.DEBUG);
  }

  /**
   * Adds a client socket (no-op in Node.js - handled by socket events)
   */
  static addClientSocket(_clientSocket: any, _spawned: any): void {
    rnsLog('BackboneInterface.addClientSocket called (no-op - Node.js handles I/O)', LogLevel.DEBUG);
  }

  /**
   * Signals TX ready (no-op in Node.js - handled by socket drain events)
   */
  static txReady(_iface: any): void {
    // Node.js socket 'drain' event handles backpressure automatically
  }

  /**
   * Deregisters listeners (no-op - handled by TCP interface cleanup)
   */
  static deregisterListeners(): void {
    rnsLog('BackboneInterface.deregisterListeners called (no-op)', LogLevel.DEBUG);
  }
}
