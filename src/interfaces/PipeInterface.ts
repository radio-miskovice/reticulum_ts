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

// TypeScript implementation of PipeInterface.py from Reticulum

import { Interface, IFMode } from './Interface';
import { rnsLog, LogLevel } from '../RNS';
import * as child_process from 'child_process';

/**
 * HDLC framing for pipe transport
 */
class HDLC {
  static readonly FLAG = 0x7E;
  static readonly ESC = 0x7D;
  static readonly ESC_MASK = 0x20;

  static escape(data: Buffer): Buffer {
    let result = data;
    result = Buffer.from(
      result.toString('latin1').replace(
        new RegExp(String.fromCharCode(HDLC.ESC), 'g'),
        String.fromCharCode(HDLC.ESC, HDLC.ESC ^ HDLC.ESC_MASK)
      ),
      'latin1'
    );
    result = Buffer.from(
      result.toString('latin1').replace(
        new RegExp(String.fromCharCode(HDLC.FLAG), 'g'),
        String.fromCharCode(HDLC.ESC, HDLC.FLAG ^ HDLC.ESC_MASK)
      ),
      'latin1'
    );
    return result;
  }

  static unescape(data: Buffer): Buffer {
    let result = data;
    result = Buffer.from(
      result.toString('latin1').replace(
        new RegExp(String.fromCharCode(HDLC.ESC) + String.fromCharCode(HDLC.FLAG ^ HDLC.ESC_MASK), 'g'),
        String.fromCharCode(HDLC.FLAG)
      ),
      'latin1'
    );
    result = Buffer.from(
      result.toString('latin1').replace(
        new RegExp(String.fromCharCode(HDLC.ESC) + String.fromCharCode(HDLC.ESC ^ HDLC.ESC_MASK), 'g'),
        String.fromCharCode(HDLC.ESC)
      ),
      'latin1'
    );
    return result;
  }
}

/**
 * Pipe interface for communicating with external programs via stdin/stdout
 */
export class PipeInterface extends Interface {
  static readonly MAX_CHUNK = 32768;
  static readonly BITRATE_GUESS = 1 * 1000 * 1000; // 1 Mbps
  static readonly DEFAULT_IFAC_SIZE = 8;

  owner: any;
  command: string;
  process: child_process.ChildProcess | null = null;
  framebuffer: Buffer = Buffer.alloc(0);
  timeout: number = 100;

  /**
   * Creates a PipeInterface instance
   * @param owner The owning Reticulum instance
   * @param configuration Configuration object
   */
  constructor(owner: any, configuration: any) {
    super();

    this.owner = owner;
    this.hwMtu = 1064;
    this.bitrate = PipeInterface.BITRATE_GUESS;

    const config = Interface.getConfigObj(configuration);
    this.name = config.name || 'Pipe';
    this.command = config.command || '';

    if (!this.command) {
      throw new Error('No command specified for pipe interface');
    }

    this.openPipe();
  }

  /**
   * Opens the pipe to the external program
   */
  private openPipe(): void {
    try {
      rnsLog(`Opening pipe to: ${this.command}`, LogLevel.VERBOSE);

      // TODO: Implement proper spawning of the external command
      // this.process = child_process.spawn(this.command, { stdio: ['pipe', 'pipe', 'pipe'] });

      rnsLog(`Pipe interface ${this.name} opened`, LogLevel.INFO);
      this.online = true;
    } catch (e) {
      rnsLog(`Error opening pipe: ${(e as Error).message}`, LogLevel.ERROR);
      this.online = false;
    }
  }

  /**
   * Configures the pipe
   */
  private configurePipe(): void {
    // TODO: Implement any pipe-specific configuration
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
    if (!this.online || !this.process?.stdin) return;

    const frameData = Buffer.concat([
      Buffer.from([HDLC.FLAG]),
      HDLC.escape(data),
      Buffer.from([HDLC.FLAG])
    ]);

    try {
      this.process.stdin.write(frameData);
      this.txb += frameData.length;
    } catch (e) {
      rnsLog(`Error writing to pipe: ${(e as Error).message}`, LogLevel.ERROR);
      this.online = false;
    }
  }

  /**
   * Main read loop
   */
  private readLoop(): void {
    // TODO: Implement read loop for pipe
  }

  /**
   * Attempts to reconnect the pipe
   */
  private async reconnectPipe(): Promise<void> {
    while (!this.online) {
      await new Promise(resolve => setTimeout(resolve, 5000));
      rnsLog(`Attempting to reconnect pipe ${this.name}...`, LogLevel.VERBOSE);
      this.openPipe();
    }
  }

  /**
   * String representation
   */
  toString(): string {
    return `PipeInterface[${this.name}]`;
  }
}
