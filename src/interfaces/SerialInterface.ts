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

// TypeScript implementation of SerialInterface.py from Reticulum

import { Interface } from './Interface';
import { rnsLog, LogLevel } from '../RNS';
import { ValidatedConfig } from '../ConfigSchema';
import { SerialConnection, SerialConfig } from './PhysicalConnection';
import { HDLCFraming } from './middleware/HDLCFraming';

/**
 * Generic serial interface using HDLC framing protocol.
 * 
 * This interface provides communication over serial ports (COM ports, /dev/ttyXXX) using
 * HDLC (High-Level Data Link Control) frame encoding. It's a versatile interface suitable
 * for most serial devices and modems that accept raw data without protocol-specific requirements.
 * 
 * Features:
 * - Serial port communication with configurable speed and parameters
 * - HDLC frame encoding and byte-stuffing for reliable packet delimiters
 * - Support for various serial parameters (databits, parity, stopbits)
 * - Connection monitoring and automatic reconnection
 * 
 * Configuration requires:
 * - port: Serial port device path (e.g., COM1 or /dev/ttyUSB0)
 * - speed: Serial port baud rate (default: 9600)
 * 
 * Optional configuration:
 * - databits: Number of data bits (default: 8)
 * - parity: Parity checking ('N'one, 'E'ven, 'O'dd) (default: 'N')
 * - stopbits: Number of stop bits (default: 1)
 * - timeout: Serial read timeout in milliseconds (default: 100)
 * - ifac_size: Interface datagram size in bytes (optional)
 */
export class SerialInterface extends Interface {
  static readonly MAX_CHUNK = 32768;
  static readonly DEFAULT_IFAC_SIZE = 8;

  port: string;
  speed: number = 9600;
  databits: number = 8;
  parity: string = 'N';
  stopbits: number = 1;
  timeout: number = 100;
  connection?: SerialConnection;
  bitrate: number;
  panicOnInterfaceError: boolean;
  private shouldReconnect: boolean = true;
  private reconnecting: boolean = false;
  private handlersSetup: boolean = false;
  private hdlc: HDLCFraming = new HDLCFraming();
  private reconnectionTimeout?: NodeJS.Timeout;

  /**
   * Creates a SerialInterface instance
   * @param config Validated configuration object
   * @param panicOnInterfaceError Whether to panic on interface errors
   */
  constructor(config: ValidatedConfig, panicOnInterfaceError: boolean = false) {
    super();

    this.hwMtu = 564;
    this.name = config.name;
    this.port = config.port;
    this.speed = config.speed;
    this.databits = config.databits;
    this.parity = config.parity;
    this.stopbits = config.stopbits;
    this.bitrate = this.speed;
    this.online = false;
    this.panicOnInterfaceError = panicOnInterfaceError;
  }

  /**
   * Perform async initialization by opening the serial port
   * @returns {Promise<void>}
   * @override
   * @protected
   */
  protected async performInitialization(): Promise<void> {
    await this.openPort();
    // Wait for connection to be established
    await new Promise(resolve => setTimeout(resolve, 100));
    
    if (this.connection?.isConnected()) {
      this.configureDevice();
    } else {
      throw new Error('Could not open serial port');
    }
  }

  /**
   * Opens the serial port using SerialConnection
   * @returns {Promise<void>}
   */
  async openPort(): Promise<void> {
    rnsLog(`Opening serial port ${this.port}...`, LogLevel.VERBOSE);

    // Convert parity character to serialport format
    let parityValue: 'none' | 'even' | 'odd' = 'none';
    const parityChar = this.parity.toUpperCase();
    if (parityChar === 'E') {
      parityValue = 'even';
    } else if (parityChar === 'O') {
      parityValue = 'odd';
    }

    const config: SerialConfig = {
      path: this.port,
      baudRate: this.speed,
      dataBits: this.databits as 5 | 6 | 7 | 8,
      parity: parityValue,
      stopBits: this.stopbits as 1 | 2
    };

    this.connection = new SerialConnection(config);
    this.setupConnectionHandlers();

    // Open connection
    try {
      await this.connection.open();
      rnsLog(`Serial port ${this.port} opened`, LogLevel.VERBOSE);
    } catch (err) {
      rnsLog(`Failed to open serial port: ${(err as Error).message}`, LogLevel.ERROR);
      this.online = false;
      throw err;
    }
  }

  /**
   * Sets up event handlers for the SerialConnection
   * @returns {void}
   * @private
   */
  private setupConnectionHandlers(): void {
    if (!this.connection) return;
    
    // Prevent duplicate handler registration
    if (this.handlersSetup) {
      rnsLog(`Event handlers already set up for ${this}`, LogLevel.DEBUG);
      return;
    }
    
    // Clean up any existing handlers before registering new ones
    this.connection.removeAllListeners();
    this.handlersSetup = true;

    // Handle incoming data - decode HDLC frames
    this.connection.on('data', (chunk: Buffer) => {
      const frames = this.hdlc.decode(chunk);
      for (const frame of frames) {
        this.processIncoming(frame);
      }
    });

    // Handle disconnect - trigger reconnection
    this.connection.on('disconnect', () => {
      rnsLog(`Serial port ${this.port} disconnected`, LogLevel.WARNING);
      this.online = false;

      if (this.shouldReconnect && !this.reconnecting) {
        this.reconnectPort();
      }
    });

    // Handle connection errors
    this.connection.on('error', (err: Error) => {
      rnsLog(`Serial port error: ${err.message}`, LogLevel.ERROR);
      this.online = false;
    });

    // Handle successful connection
    this.connection.on('connect', () => {
      rnsLog(`Serial connection established for ${this}`, LogLevel.VERBOSE);
    });
  }

  /**
   * Marks the interface as online after connection is established.
   * Generic serial interfaces don't require device-specific configuration.
   * @returns {void}
   */
  configureDevice(): void {
    if (!this.connection || !this.connection.isConnected()) {
      rnsLog('Cannot configure device: connection not open', LogLevel.ERROR);
      return;
    }

    this.online = true;
    rnsLog(`Serial port ${this.port} is now online`, LogLevel.VERBOSE);
  }

  /**
   * Processes incoming data
   * @param {Buffer} data - The received data
   * @returns {void}
   */
  processIncoming(data: Buffer): void {
    this.rxb += data.length;
    this.emit('inbound', data);
  }

  /**
   * Processes outgoing data
   * @param {Buffer} data - The data to transmit
   * @returns {void}
   */
  processOutgoing(data: Buffer): void {
    if (!this.online || !this.connection || !this.connection.isConnected()) return;

    const frameData = this.hdlc.encode(data);

    this.connection.write(frameData).catch(err => {
      rnsLog(`Error writing to serial port: ${err.message}`, LogLevel.ERROR);
      this.online = false;
    });

    this.txb += data.length;  // Count original data bytes, not frame overhead
  }

  /**
   * Initiates serial port reconnection.
   * Schedules reconnection attempts recursively without blocking.
   * @returns {void}
   * @private
   */
  private reconnectPort(): void {
    if (this.reconnecting) return;

    this.reconnecting = true;
    this.attemptPortReconnect(0);
  }

  /**
   * Attempts one port reconnection cycle.
   * Recursively schedules itself until connected or max attempts reached.
   * @param {number} attempts Current attempt count
   * @returns {void}
   * @private
   */
  private attemptPortReconnect(attempts: number): void {
    const RECONNECT_DELAY = 5000; // 5 seconds
    const MAX_RECONNECT_ATTEMPTS = 100;

    // Check if reconnected or should stop
    if (this.online) {
      rnsLog(`Reconnected serial port for ${this} after ${attempts} attempts`, LogLevel.INFO);
      this.reconnecting = false;
      return;
    }

    if (!this.shouldReconnect) {
      rnsLog(`Reconnection cancelled for ${this}`, LogLevel.DEBUG);
      this.reconnecting = false;
      return;
    }

    // Check if max attempts reached
    if (attempts >= MAX_RECONNECT_ATTEMPTS) {
      rnsLog(`Failed to reconnect serial port for ${this} after ${MAX_RECONNECT_ATTEMPTS} attempts`, LogLevel.ERROR);
      this.reconnecting = false;
      return;
    }

    // Schedule reconnection attempt after delay
    this.reconnectionTimeout = setTimeout(async () => {
      try {
        rnsLog(
          `Attempting to reconnect serial port ${this.port} for ${this} (attempt ${attempts + 1}/${MAX_RECONNECT_ATTEMPTS})...`,
          LogLevel.VERBOSE
        );

        if (this.connection) {
          await this.connection.open();
          // Wait briefly for connection to stabilize
          await new Promise(resolve => setTimeout(resolve, 100));
          
          if (this.connection.isConnected()) {
            this.configureDevice();
          }
        }

        // Schedule next check immediately to see if we're online
        setImmediate(() => this.attemptPortReconnect(attempts + 1));
      } catch (e) {
        rnsLog(
          `Error while reconnecting port (attempt ${attempts + 1}): ${(e as Error).message}`,
          LogLevel.DEBUG
        );
        // Schedule next attempt after delay
        this.reconnectionTimeout = setTimeout(() => this.attemptPortReconnect(attempts + 1), RECONNECT_DELAY);
      }
    }, attempts === 0 ? 0 : RECONNECT_DELAY);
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
          this.connection.removeAllListeners('data');
          this.connection.removeAllListeners('disconnect');
          this.connection.removeAllListeners('error');
          this.connection.removeAllListeners('connect');
          this.connection.removeAllListeners();
          this.handlersSetup = false;
        }
        
        // Close with 5 second timeout
        await Promise.race([
          this.connection.close(),
          new Promise((_, reject) => 
            setTimeout(() => reject(new Error('Serial detach timeout')), 5000)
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
   * Checks if interface should apply ingress limiting
   * @returns Always false for serial interfaces
   */
  shouldIngressLimit(): boolean {
    return false;
  }

  /**
   * String representation
   */
  toString(): string {
    return `SerialInterface[${this.name}]`;
  }
}
