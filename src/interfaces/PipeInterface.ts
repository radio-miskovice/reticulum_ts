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

// TypeScript implementation of PipeInterface.py from Reticulum

import * as child_process from 'child_process';
import { Interface } from './Interface';
import { rnsLog, LogLevel } from '../RNS';
import { ValidatedConfig } from '../ConfigSchema';

/** * Simplified HDLC framing for PipeInterface.
 * 
 * The Pipe Interface packetizes data using simplified HDLC framing, similar to PPP.
 * This is much simpler than standard HDLC - it only provides frame delimiting and
 * byte-stuffing (escaping), without CRC, addressing, control fields, or sequence numbers.
 */
class HDLCSimple {
  static readonly FLAG = 0x7E;      // Frame delimiter
  static readonly ESC = 0x7D;       // Escape byte
  static readonly ESC_MASK = 0x20;  // XOR mask for escaping

  /**
   * Escape data according to simplified HDLC framing rules.
   * Escapes FLAG and ESC bytes to prevent confusion with frame delimiters.
   * 
   * @param {Buffer} data - The data to escape
   * @returns {Buffer} Escaped data
   */
  static escape(data: Buffer): Buffer {
    const result: number[] = [];
    for (let i = 0; i < data.length; i++) {
      const byte = data[i];
      if (byte === HDLCSimple.ESC) {
        result.push(HDLCSimple.ESC, HDLCSimple.ESC ^ HDLCSimple.ESC_MASK);
      } else if (byte === HDLCSimple.FLAG) {
        result.push(HDLCSimple.ESC, HDLCSimple.FLAG ^ HDLCSimple.ESC_MASK);
      } else {
        result.push(byte);
      }
    }
    return Buffer.from(result);
  }
}

/** * Pipe interface for communicating with external programs via stdin/stdout pipes.
 * 
 * This interface spawns external processes and communicates with them by piping Reticulum
 * packets through their standard input and output streams. All data is framed using HDLC
 * protocol for packet delimiting, since stdout is a continuous stream.
 * 
 * Common use cases:
 * - Integrating with legacy radio control software
 * - Wrapping command-line network tools
 * - Executing custom protocol handlers as separate programs
 * - Testing with simulated network endpoints
 * 
 * Features:
 * - Automatic process spawning and management
 * - Auto-respawning on process exit/crash
 * - HDLC frame encoding for data integrity
 * - Bidirectional pipe communication (stdin/stdout)
 * - Configurable respawn delay
 * - Graceful error handling and cleanup
 * 
 * Process lifecycle:
 * 1. Spawn subprocess with command
 * 2. Set up stdin/stdout pipe handlers
 * 3. Frame outgoing data with HDLC, write to stdin
 * 4. Read from stdout, parse HDLC frames, forward to Transport
 * 5. On exit: wait respawn_delay, then respawn automatically
 * 
 * Configuration requires:
 * - command: Full command line to execute (including arguments)
 * 
 * Optional configuration:
 * - respawn_delay: Seconds to wait before respawning on error (default: 5)
 * 
 * @example
 * // Execute a radio control program
 * const iface = new PipeInterface({
 *   name: 'radio_pipe',
 *   command: '/usr/local/bin/radio_control --mode packet'
 * });
 */
export class PipeInterface extends Interface {
  /** Maximum chunk size for data transmission (32KB) */
  static readonly MAX_CHUNK = 0x8000;
  
  /** Estimated bitrate for pipe communication (1 Mbps) */
  static readonly BITRATE_GUESS = 1 * 1000 * 1000;
  
  /** Default interface datagram size in bytes */
  static readonly DEFAULT_IFAC_SIZE = 8;

  /** Full command line to execute (executable + arguments) */
  command: string;
  
  /** Flag indicating if the subprocess pipe is currently open and operational */
  pipeIsOpen: boolean = false;
  
  /** Delay in milliseconds to wait before attempting to respawn crashed subprocess */
  respawnDelay: number = 5000;
  
  /** Node.js ChildProcess object for the spawned subprocess */
  process?: child_process.ChildProcess;
  
  /** Flag to control automatic reconnection (false when interface is being detached) */
  shouldReconnect: boolean = true;
  
  /** Flag indicating if reconnection is currently in progress */
  private isReconnecting: boolean = false;
  
  /** Timeout handle for pipe configuration delay */
  private configureTimeout?: NodeJS.Timeout;
  
  /** Timeout handle for reconnection attempts */
  private reconnectionTimeout?: NodeJS.Timeout;

  /**
   * Creates a PipeInterface instance.
   * 
   * Initializes the interface with configuration and validates required parameters.
   * The subprocess is not spawned until finalInit() is called by Transport.
   * 
   * @param {ValidatedConfig} config - Validated configuration object
   * @param {string} config.name - Unique identifier for this interface
   * @param {string} config.command - Full command line to execute (required)
   * @param {number} [config.respawn_delay=5] - Seconds to wait before respawning on error
   * @throws {Error} If no command is specified
   */
  constructor(config: ValidatedConfig) {
    super();

    // Set hardware MTU slightly larger than typical Reticulum packet
    this.hwMtu = 1064;
    
    // Estimate bitrate for pipe communication
    this.bitrate = PipeInterface.BITRATE_GUESS;

    this.name = config.name;
    this.command = config.command;
    
    // Convert respawn delay from seconds to milliseconds
    if (config.respawn_delay !== undefined) {
      this.respawnDelay = config.respawn_delay * 1000;
    }

    // Command is required - subprocess cannot be spawned without it
    if (!this.command) {
      throw new Error('No command specified for PipeInterface');
    }
  }

  /**
   * Perform async initialization by spawning the subprocess
   * @returns {Promise<void>}
   * @override
   * @protected
   */
  protected async performInitialization(): Promise<void> {
    this.openPipe();
    // Give subprocess time to start
    await new Promise(resolve => setTimeout(resolve, 100));
  }

  /**
   * Spawns the external subprocess and sets up pipe event handlers.
   * 
   * Creates a child process with stdin/stdout/stderr pipes and registers
   * event handlers for error, exit, and close events. On close, automatically
   * triggers reconnection unless shouldReconnect is false.
   * 
   * Note: Command splitting is simplistic (space-delimited). For complex commands
   * with quoted arguments, consider using shell wrapper or improving parser.
   * 
   * @returns {void}
   * @throws {Error} If subprocess spawning fails
   * @private
   */
  private openPipe(): void {
    rnsLog(`Connecting subprocess pipe for ${this}...`, LogLevel.VERBOSE);

    try {
      // Parse command into executable and arguments
      // For commands with complex quoting, consider using shell: true option
      // or a proper shell argument parser like 'shell-quote' package
      const parts = this.command.split(' ');
      const executable = parts[0];
      const args = parts.slice(1);

      // Spawn subprocess with piped stdio streams
      this.process = child_process.spawn(executable, args, {
        stdio: ['pipe', 'pipe', 'pipe'], // stdin, stdout, stderr
        shell: false // Set to true if command contains shell syntax (pipes, redirects, etc.)
      });

      this.pipeIsOpen = true;

      // Handle spawn errors (e.g., executable not found)
      this.process.on('error', (err) => {
        rnsLog(`Pipe process error: ${err.message}`, LogLevel.ERROR);
        this.online = false;
        this.pipeIsOpen = false;
      });

      // Handle subprocess exit (emitted immediately when process terminates)
      this.process.on('exit', (code, signal) => {
        rnsLog(`Subprocess exited on ${this} with code ${code} signal ${signal}`, LogLevel.VERBOSE);
      });

      // Handle subprocess close (emitted after all stdio streams are closed)
      // This is the definitive end of subprocess - trigger reconnection here
      this.process.on('close', (code, signal) => {
        rnsLog(`Subprocess closed on ${this} with code ${code} signal ${signal}`, LogLevel.VERBOSE);
        this.online = false;
        this.pipeIsOpen = false;
        
        // Automatically respawn unless interface is being detached or already reconnecting
        if (this.shouldReconnect && !this.isReconnecting) {
          this.reconnectPipe();
        }
      });

    } catch (e) {
      this.pipeIsOpen = false;
      throw e;
    }
  }

  /**
   * Configures the pipe and sets up stdout event handlers after brief initialization delay.
   * 
   * Waits 10ms to allow subprocess to initialize its stdio streams, then sets up
   * event-driven HDLC frame parser on stdout and marks interface online.
   * 
   * @returns {void}
   * @private
   */
  private configurePipe(): void {
    // Give the process a brief moment to initialize its stdio streams
    this.configureTimeout = setTimeout(() => {
      // Check process is still alive before setting up handlers
      if (!this.pipeIsOpen || !this.process || this.process.killed || !this.process.stdout) {
        rnsLog(`Subprocess died before configuration completed for ${this}`, LogLevel.WARNING);
        return;
      }

      // Remove any existing handlers to prevent duplicates
      this.process.stdout.removeAllListeners('data');
      this.process.stdout.removeAllListeners('end');
      this.process.stdout.removeAllListeners('error');

      // State machine variables (persisted across chunks via closure)
      let inFrame = false;       // True when inside a frame (between FLAGs)
      let escape = false;        // True when next byte should be unescaped
      const dataBuffer: number[] = [];  // Accumulated frame data as array for efficiency

      // Set up event-driven HDLC parser on stdout
      this.process.stdout.on('data', (chunk: Buffer) => {
        try {
          // Parse chunk byte-by-byte using HDLC state machine
          for (let i = 0; i < chunk.length; i++) {
            const byte = chunk[i];

            if (inFrame && byte === HDLCSimple.FLAG) {
              // End of frame (second FLAG encountered)
              inFrame = false;
              if (dataBuffer.length > 0) {
                this.processIncoming(Buffer.from(dataBuffer));
                dataBuffer.length = 0; // Clear array
              }
            } else if (byte === HDLCSimple.FLAG) {
              // Start of frame (first FLAG encountered)
              inFrame = true;
              dataBuffer.length = 0; // Clear array
              escape = false;
            } else if (inFrame && dataBuffer.length < this.hwMtu) {
              // Process data byte within frame (with MTU enforcement)
              if (byte === HDLCSimple.ESC) {
                // Escape sequence start - next byte will be unescaped
                escape = true;
              } else {
                let actualByte = byte;
                if (escape) {
                  // Unescape byte using XOR with ESC_MASK (mutually exclusive)
                  if (byte === (HDLCSimple.FLAG ^ HDLCSimple.ESC_MASK)) {
                    actualByte = HDLCSimple.FLAG;
                  } else if (byte === (HDLCSimple.ESC ^ HDLCSimple.ESC_MASK)) {
                    actualByte = HDLCSimple.ESC;
                  }
                  escape = false;
                }
                dataBuffer.push(actualByte);
              }
            }
            // Note: Bytes beyond hwMtu are silently discarded
          }
        } catch (e) {
          rnsLog(`Error parsing HDLC data: ${(e as Error).message}`, LogLevel.ERROR);
          this.online = false;
        }
      });

      // Handle stdout end (EOF) - subprocess has closed stdout
      this.process.stdout.on('end', () => {
        rnsLog(`Subprocess stdout ended on ${this}`, LogLevel.VERBOSE);
        this.online = false;
        this.pipeIsOpen = false;
      });

      // Handle stdout errors
      this.process.stdout.on('error', (err) => {
        rnsLog(`Pipe stdout error: ${err.message}`, LogLevel.ERROR);
        this.online = false;
        this.pipeIsOpen = false;
      });

      this.online = true;
      rnsLog(`Subprocess pipe for ${this} is now connected`, LogLevel.VERBOSE);
    }, 10);
  }

  /**
   * Processes incoming data packet from subprocess.
   * 
   * Updates receive byte counter and forwards the packet to Transport layer
   * for routing. Data has already been HDLC-decoded by stdout event handler.
   * 
   * @param {Buffer} data - The received packet data (already HDLC-decoded)
   * @returns {void}
   */
  processIncoming(data: Buffer): void {
    this.rxb += data.length;
    this.emit('inbound', data);
  }

  /**
   * Processes outgoing data packet for transmission to subprocess.
   * 
   * Frames the data using HDLC protocol (FLAG + escaped_data + FLAG) and
   * writes to subprocess stdin. Updates transmit byte counter.
   * 
   * @param {Buffer} data - The packet data to transmit
   * @returns {void}
   */
  processOutgoing(data: Buffer): void {
    // Don't send if interface offline or stdin not available
    if (!this.online || !this.process?.stdin) return;

    // Frame data using HDLC: FLAG + escaped_data + FLAG
    const frameData = Buffer.concat([
      Buffer.from([HDLCSimple.FLAG]),
      HDLCSimple.escape(data),
      Buffer.from([HDLCSimple.FLAG])
    ]);

    try {
      // Write framed data to subprocess stdin
      // Node.js write() returns boolean: true if data flushed immediately, false if buffered
      // When false, 'drain' event will fire when buffer is ready for more data
      const written = this.process.stdin.write(frameData);
      
      if (!written) {
        // Data was buffered - back pressure is being applied
        rnsLog(`Pipe interface write buffered for ${this}`, LogLevel.DEBUG);
      }
      
      this.txb += data.length;  // Count original data bytes, not framed bytes
    } catch (e) {
      rnsLog(`Error writing to pipe: ${(e as Error).message}`, LogLevel.ERROR);
      this.online = false;
    }
  }

  /**
   * Initiates pipe reconnection by respawning subprocess after delay.
   * Schedules reconnection attempts recursively without blocking.
   * @returns {void}
   * @private
   */
  private reconnectPipe(): void {
    // Prevent concurrent reconnection attempts
    if (this.isReconnecting) {
      return;
    }
    
    this.isReconnecting = true;
    this.attemptPipeReconnect(0);
  }

  /**
   * Attempts one pipe reconnection cycle.
   * Recursively schedules itself until connected or max attempts reached.
   * @param {number} attempts Current attempt count
   * @returns {void}
   * @private
   */
  private attemptPipeReconnect(attempts: number): void {
    const maxAttempts = 100;

    // Check if reconnected or should stop
    if (this.online) {
      rnsLog(`Reconnected pipe for ${this}`, LogLevel.INFO);
      this.isReconnecting = false;
      return;
    }

    if (!this.shouldReconnect) {
      rnsLog(`Reconnection cancelled for ${this}`, LogLevel.DEBUG);
      this.isReconnecting = false;
      return;
    }

    // Check if max attempts reached
    if (attempts >= maxAttempts) {
      rnsLog(`Failed to reconnect ${this} after ${maxAttempts} attempts. Giving up.`, LogLevel.ERROR);
      this.isReconnecting = false;
      return;
    }

    // Schedule reconnection attempt after delay
    this.reconnectionTimeout = setTimeout(() => {
      try {
        rnsLog(`Attempting to respawn subprocess for ${this} (attempt ${attempts + 1})...`, LogLevel.VERBOSE);
        this.openPipe();
        
        // Configure and start reading if spawn succeeded
        if (this.pipeIsOpen) {
          this.configurePipe();
        }

        // Schedule next check immediately to see if we're online
        setImmediate(() => this.attemptPipeReconnect(attempts + 1));
      } catch (e) {
        rnsLog(`Error while spawning subprocess: ${(e as Error).message}`, LogLevel.ERROR);
        // Schedule next attempt after delay
        this.reconnectionTimeout = setTimeout(() => this.attemptPipeReconnect(attempts + 1), this.respawnDelay);
      }
    }, attempts === 0 ? 0 : this.respawnDelay);
  }

  /**
   * Detaches the interface and terminates the subprocess.
   * 
   * Cleanup process:
   * 1. Disable automatic reconnection
   * 2. Mark interface offline
   * 3. Terminate subprocess with SIGTERM
   * 
   * Errors during subprocess termination are logged but ignored.
   * 
   * @returns {void}
   */
  async detach(): Promise<void> {
    // Prevent automatic respawning after kill
    this.shouldReconnect = false;
    this.online = false;
    this.pipeIsOpen = false;
    this.isReconnecting = false;
    
    // Clear all timeouts
    if (this.configureTimeout) {
      clearTimeout(this.configureTimeout);
      this.configureTimeout = undefined;
    }
    if (this.reconnectionTimeout) {
      clearTimeout(this.reconnectionTimeout);
      this.reconnectionTimeout = undefined;
    }

    // Clean up event handlers and terminate subprocess
    if (this.process) {
      try {
        // Remove all event listeners
        this.process.removeAllListeners();
        if (this.process.stdout) {
          this.process.stdout.removeAllListeners();
        }
        if (this.process.stdin) {
          this.process.stdin.removeAllListeners();
        }
        if (this.process.stderr) {
          this.process.stderr.removeAllListeners();
        }
        
        // Terminate subprocess and wait for exit with timeout
        await Promise.race([
          new Promise<void>((resolve) => {
            if (this.process && !this.process.killed) {
              this.process.once('exit', () => resolve());
              this.process.kill(); // Sends SIGTERM
            } else {
              resolve();
            }
          }),
          new Promise((_, reject) => 
            setTimeout(() => reject(new Error('Pipe detach timeout')), 5000)
          )
        ]).catch(e => {
          rnsLog(`Error killing subprocess: ${(e as Error).message}`, LogLevel.ERROR);
          // Force kill if SIGTERM timeout
          if (this.process && !this.process.killed) {
            this.process.kill('SIGKILL');
          }
        });
        
        this.process = undefined;
      } catch (e) {
        rnsLog(`Error killing subprocess: ${(e as Error).message}`, LogLevel.ERROR);
      }
    }
  }

  /**
   * Returns a string representation of the interface for logging.
   * 
   * Format: "PipeInterface[name]"
   * 
   * @returns {string} Human-readable interface identifier
   */
  toString(): string {
    return `PipeInterface[${this.name}]`;
  }
}
