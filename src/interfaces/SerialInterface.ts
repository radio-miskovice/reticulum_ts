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

// TypeScript implementation of SerialInterface.py from Reticulum

import { Interface, HDLC } from './Interface';
import { rnsLog, LogLevel } from '../RNS';
import { ValidatedConfig } from '../ConfigSchema';
import { SerialConnection, SerialConfig } from './PhysicalConnection';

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
  static readonly HDLC_BUFFER_MAX = 1048576; // 1MB hard limit for HDLC frame buffer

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

    // Note: Port is opened in finalInit() to avoid race conditions
    // where data arrives before the interface is fully registered with Transport
  }

  /**
   * Complete initialization by opening the serial port
   * Called after interface is registered with Transport
   */
  async finalInit(): Promise<void> {
    try {
      await this.openPort();
      // Wait for connection to be established
      await new Promise(resolve => setTimeout(resolve, 100));
      
      if (this.connection?.isConnected()) {
        this.configureDevice();
      } else {
        throw new Error('Could not open serial port');
      }
    } catch (e) {
      rnsLog(`Could not open serial port for interface ${this}`, LogLevel.ERROR);
      throw e;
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

    // Handle incoming data - parse HDLC frames
    this.connection.on('data', (chunk: Buffer) => {
      this.handleHdlcData(chunk);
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
    this.transport.inbound(data, this);
  }

  /**
   * Processes outgoing data
   * @param {Buffer} data - The data to transmit
   * @returns {void}
   */
  processOutgoing(data: Buffer): void {
    if (!this.online || !this.connection || !this.connection.isConnected()) return;

    const frameData = Buffer.concat([
      Buffer.from([HDLC.FLAG]),
      HDLC.escape(data),
      Buffer.from([HDLC.FLAG])
    ]);

    this.connection.write(frameData).catch(err => {
      rnsLog(`Error writing to serial port: ${err.message}`, LogLevel.ERROR);
      this.online = false;
    });

    this.txb += data.length;  // Count original data bytes, not frame overhead
  }

  // State machine variables for HDLC parsing (persisted across chunks)
  private inFrame: boolean = false;
  private escape: boolean = false;
  private dataBuffer: number[] = [];

  /**
   * Handles incoming HDLC data chunks from connection
   * @param {Buffer} chunk - Data chunk received from serial connection
   * @returns {void}
   * @private
   */
  private handleHdlcData(chunk: Buffer): void {
    try {
      for (let i = 0; i < chunk.length; i++) {
        const byte = chunk[i];

        if (this.inFrame && byte === HDLC.FLAG) {
          // End of frame
          this.inFrame = false;
          if (this.dataBuffer.length > 0) {
            this.processIncoming(Buffer.from(this.dataBuffer));
            this.dataBuffer = [];
          }
        } else if (byte === HDLC.FLAG) {
          // Start of frame
          this.inFrame = true;
          this.dataBuffer = [];
          this.escape = false;
        } else if (this.inFrame) {
          // Check buffer size limits
          if (this.dataBuffer.length >= SerialInterface.HDLC_BUFFER_MAX) {
            // Discard oversized frame
            rnsLog(
              `Discarding oversized HDLC frame (${this.dataBuffer.length} bytes) for ${this}`,
              LogLevel.WARNING
            );
            this.inFrame = false;
            this.dataBuffer = [];
            this.escape = false;
          } else if (this.dataBuffer.length < this.hwMtu) {
            // Normal processing within MTU
            if (byte === HDLC.ESC) {
              this.escape = true;
            } else {
              let actualByte = byte;
              if (this.escape) {
                if (byte === (HDLC.FLAG ^ HDLC.ESC_MASK)) {
                  actualByte = HDLC.FLAG;
                } else if (byte === (HDLC.ESC ^ HDLC.ESC_MASK)) {
                  actualByte = HDLC.ESC;
                }
                this.escape = false;
              }
              this.dataBuffer.push(actualByte);
            }
          }
          // If dataBuffer.length >= hwMtu but < HDLC_BUFFER_MAX, continue buffering
          // (frame may be slightly over MTU due to escape expansion)
        }
      }
    } catch (e) {
      rnsLog(`Error processing HDLC data: ${(e as Error).message}`, LogLevel.ERROR);
      this.online = false;
      // Reset state machine on error
      this.inFrame = false;
      this.escape = false;
      this.dataBuffer = [];
    }
  }

  /**
   * Attempts to reconnect the serial port
   * @returns {Promise<void>}
   */
  private async reconnectPort(): Promise<void> {
    if (this.reconnecting) return;

    this.reconnecting = true;
    const RECONNECT_DELAY = 5000; // 5 seconds
    const MAX_RECONNECT_ATTEMPTS = 100;
    let attempts = 0;

    while (!this.online && this.shouldReconnect && attempts < MAX_RECONNECT_ATTEMPTS) {
      attempts++;
      
      try {
        await new Promise(resolve => setTimeout(resolve, RECONNECT_DELAY));

        rnsLog(
          `Attempting to reconnect serial port ${this.port} for ${this} (attempt ${attempts}/${MAX_RECONNECT_ATTEMPTS})...`,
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
      } catch (e) {
        rnsLog(
          `Error while reconnecting port (attempt ${attempts}): ${(e as Error).message}`,
          LogLevel.DEBUG
        );
      }
    }

    this.reconnecting = false;

    if (this.online) {
      rnsLog(`Reconnected serial port for ${this} after ${attempts} attempts`, LogLevel.INFO);
    } else if (attempts >= MAX_RECONNECT_ATTEMPTS) {
      rnsLog(`Failed to reconnect serial port for ${this} after ${MAX_RECONNECT_ATTEMPTS} attempts`, LogLevel.ERROR);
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
