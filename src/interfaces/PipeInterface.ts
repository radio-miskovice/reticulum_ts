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

import * as child_process from 'child_process';
import { Interface, HDLC } from './Interface';
import { rnsLog, LogLevel } from '../RNS';
import { ValidatedConfig } from '../ConfigSchema';

/**
 * Pipe interface for communicating with external programs via stdin/stdout.
 * 
 * This interface spawns and communicates with external programs by piping Reticulum frames
 * through their standard input and output streams. It's useful for integrating with legacy
 * systems or executing custom network protocols implemented as separate programs.
 * 
 * Features:
 * - Process spawning with automatic respawning on exit
 * - HDLC frame encoding for reliable packet boundaries
 * - Configurable command execution and timeout
 * - Bidirectional pipe communication
 * - Graceful error handling and process cleanup
 * 
 * Configuration requires:
 * - command: Full command line to execute (including arguments)
 * 
 * Optional configuration:
 * - timeout: Milliseconds to wait before respawning (default: 100)
 * - mtu: Maximum transmission unit (default: 32KB)
 * - respawn_delay: Milliseconds to wait before respawning on error (default: 5000)
 */
export class PipeInterface extends Interface {
  static readonly MAX_CHUNK = 0x8000;
  static readonly BITRATE_GUESS = 1 * 1000 * 1000; // 1 Mbps
  static readonly DEFAULT_IFAC_SIZE = 8;

  command: string;
  framebuffer: Buffer = Buffer.alloc(0);
  timeout: number = 100;
  pipeIsOpen: boolean = false;
  respawnDelay: number = 5000;
  process?: child_process.ChildProcess;
  shouldReconnect: boolean = true;

  /**
   * Creates a PipeInterface instance
   * @param {ValidatedConfig} config - Validated configuration object
   */
  constructor(config: ValidatedConfig) {
    super();

    this.hwMtu = 1064;
    this.bitrate = PipeInterface.BITRATE_GUESS;

    this.name = config.name;
    this.command = config.command;
    
    if (config.respawn_delay !== undefined) {
      this.respawnDelay = config.respawn_delay * 1000; // Convert to milliseconds
    }

    if (!this.command) {
      throw new Error('No command specified for PipeInterface');
    }
  }

  /**
   * Opens the pipe to the external program
   * @returns {void}
   */
  private openPipe(): void {
    rnsLog(`Connecting subprocess pipe for ${this}...`, LogLevel.VERBOSE);

    try {
      // Split command string into executable and args (simple space split)
      const parts = this.command.split(' ');
      const executable = parts[0];
      const args = parts.slice(1);

      this.process = child_process.spawn(executable, args, {
        stdio: ['pipe', 'pipe', 'pipe']
      });

      this.pipeIsOpen = true;

      // Set up error handler
      this.process.on('error', (err) => {
        rnsLog(`Pipe process error: ${err.message}`, LogLevel.ERROR);
        this.online = false;
        this.pipeIsOpen = false;
      });

      // Set up exit handler
      this.process.on('exit', (code, signal) => {
        rnsLog(`Subprocess exited on ${this} with code ${code} signal ${signal}`, LogLevel.VERBOSE);
      });

      // Set up close handler - emitted after exit when all stdio streams are closed
      this.process.on('close', (code, signal) => {
        rnsLog(`Subprocess closed on ${this} with code ${code} signal ${signal}`, LogLevel.VERBOSE);
        this.online = false;
        this.pipeIsOpen = false;
        if (this.shouldReconnect) {
          this.reconnectPipe();
        }
      });

    } catch (e) {
      this.pipeIsOpen = false;
      throw e;
    }
  }

  /**
   * Configures the pipe and starts the read loop
   * @returns {void}
   */
  private configurePipe(): void {
    // Give the process a moment to initialize
    setTimeout(() => {
      this.readLoop();
      this.online = true;
      rnsLog(`Subprocess pipe for ${this} is now connected`, LogLevel.VERBOSE);
    }, 10);
  }

  /**
   * Processes incoming data
   * @param {Buffer} data - The received data
   * @returns {void}
   */
  processIncoming(data: Buffer): void {
    this.rxb += data.length;
    this.owner.inbound(data, this);
  }

  /**
   * Processes outgoing data
   * @param {Buffer} data - The data to transmit
   * @returns {void}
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
   * Main read loop for processing stdout data
   * @returns {void}
   */
  private readLoop(): void {
    if (!this.process?.stdout) {
      rnsLog(`Cannot start read loop: stdout not available`, LogLevel.ERROR);
      return;
    }

    let inFrame = false;
    let escape = false;
    let dataBuffer = Buffer.alloc(0);

    this.process.stdout.on('data', (chunk: Buffer) => {
      try {
        for (let i = 0; i < chunk.length; i++) {
          const byte = chunk[i];

          if (inFrame && byte === HDLC.FLAG) {
            // End of frame
            inFrame = false;
            if (dataBuffer.length > 0) {
              this.processIncoming(dataBuffer);
              dataBuffer = Buffer.alloc(0);
            }
          } else if (byte === HDLC.FLAG) {
            // Start of frame
            inFrame = true;
            dataBuffer = Buffer.alloc(0);
            escape = false;
          } else if (inFrame && dataBuffer.length < this.hwMtu) {
            if (byte === HDLC.ESC) {
              escape = true;
            } else {
              let actualByte = byte;
              if (escape) {
                if (byte === (HDLC.FLAG ^ HDLC.ESC_MASK)) {
                  actualByte = HDLC.FLAG;
                }
                if (byte === (HDLC.ESC ^ HDLC.ESC_MASK)) {
                  actualByte = HDLC.ESC;
                }
                escape = false;
              }
              dataBuffer = Buffer.concat([dataBuffer, Buffer.from([actualByte])]);
            }
          }
        }
      } catch (e) {
        rnsLog(`Error in read loop: ${(e as Error).message}`, LogLevel.ERROR);
        this.online = false;
      }
    });

    this.process.stdout.on('end', () => {
      rnsLog(`Subprocess stdout ended on ${this}`, LogLevel.VERBOSE);
      this.online = false;
      this.pipeIsOpen = false;
    });

    this.process.stdout.on('error', (err) => {
      rnsLog(`Pipe stdout error: ${err.message}`, LogLevel.ERROR);
      this.online = false;
      this.pipeIsOpen = false;
    });
  }

  /**
   * Attempts to reconnect the pipe
   * @returns {Promise<void>}
   */
  private async reconnectPipe(): Promise<void> {
    while (!this.online) {
      try {
        await new Promise(resolve => setTimeout(resolve, this.respawnDelay));
        rnsLog(`Attempting to respawn subprocess for ${this}...`, LogLevel.VERBOSE);
        this.openPipe();
        if (this.pipeIsOpen) {
          this.configurePipe();
        }
      } catch (e) {
        rnsLog(`Error while spawning subprocess: ${(e as Error).message}`, LogLevel.ERROR);
      }
    }
    rnsLog(`Reconnected pipe for ${this}`, LogLevel.INFO);
  }

  /**
   * Initialize the pipe after interface registration
   * @returns {void}
   */
  finalInit(): void {
    try {
      this.openPipe();

      if (!this.pipeIsOpen) {
        throw new Error('Could not connect pipe');
      }

      this.configurePipe();
    } catch (e) {
      rnsLog(`Could not connect pipe for interface ${this}: ${(e as Error).message}`, LogLevel.ERROR);
      throw e;
    }
  }

  /**
   * Detach the interface and clean up subprocess
   * @returns {void}
   */
  detach(): void {
    this.shouldReconnect = false;
    this.online = false;
    this.pipeIsOpen = false;

    if (this.process) {
      try {
        this.process.kill();
      } catch (e) {
        rnsLog(`Error killing subprocess: ${(e as Error).message}`, LogLevel.ERROR);
      }
    }
  }

  /**
   * String representation
   * @returns {string}
   */
  toString(): string {
    return `PipeInterface[${this.name}]`;
  }
}
