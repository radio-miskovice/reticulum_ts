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
import { SerialPort } from 'serialport';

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
 * - Automatic bitrate calculation from frame timing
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
  serial?: SerialPort;
  bitrate: number;
  panicOnInterfaceError: boolean;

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
  finalInit(): void {
    try {
      this.openPort();
    } catch (e) {
      rnsLog(`Could not open serial port for interface ${this}`, LogLevel.ERROR);
      throw e;
    }

    if (this.serial?.isOpen) {
      this.configureDevice();
    } else {
      throw new Error('Could not open serial port');
    }
  }

  /**
   * Opens the serial port
   * @returns {void}
   */
  openPort(): void {
    rnsLog(`Opening serial port ${this.port}...`, LogLevel.VERBOSE);

    // Convert parity character to serialport format
    let parityValue: 'none' | 'even' | 'odd' = 'none';
    const parityChar = this.parity.toUpperCase();
    if (parityChar === 'E') {
      parityValue = 'even';
    } else if (parityChar === 'O') {
      parityValue = 'odd';
    }

    this.serial = new SerialPort({
      path: this.port,
      baudRate: this.speed,
      dataBits: this.databits as 5 | 6 | 7 | 8,
      parity: parityValue,
      stopBits: this.stopbits as 1 | 2,
      autoOpen: true
    });

    // Set up error handler
    this.serial.on('error', (err) => {
      rnsLog(`Serial port error: ${err.message}`, LogLevel.ERROR);
      this.online = false;
    });

    // Set up close handler
    this.serial.on('close', () => {
      rnsLog(`Serial port ${this.port} closed`, LogLevel.VERBOSE);
      this.online = false;
      this.reconnectPort();
    });

    rnsLog(`Serial port ${this.port} opened`, LogLevel.VERBOSE);
  }

  /**
   * Configures the device
   * @returns {void}
   */
  configureDevice(): void {
    setTimeout(() => {
      this.readLoop();
    }, 500);

    this.online = true;
    rnsLog(`Serial port ${this.port} is now open`, LogLevel.VERBOSE);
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
    if (!this.online) return;

    const frameData = Buffer.concat([
      Buffer.from([HDLC.FLAG]),
      HDLC.escape(data),
      Buffer.from([HDLC.FLAG])
    ]);

    if (this.serial?.isOpen) {
      this.serial.write(frameData, (err) => {
        if (err) {
          rnsLog(`Error writing to serial port: ${err.message}`, LogLevel.ERROR);
          this.online = false;
        }
      });
    }
    this.txb += frameData.length;
  }

  /**
   * Main read loop
   * @returns {void}
   */
  private readLoop(): void {
    if (!this.serial) {
      rnsLog('Cannot start read loop: serial port not available', LogLevel.ERROR);
      return;
    }

    let inFrame = false;
    let escape = false;
    let dataBuffer = Buffer.alloc(0);

    this.serial.on('data', (chunk: Buffer) => {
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
  }

  /**
   * Attempts to reconnect the serial port
   * @returns {Promise<void>}
   */
  private async reconnectPort(): Promise<void> {
    while (!this.online) {
      await new Promise(resolve => setTimeout(resolve, 5000));
      rnsLog(
        `Attempting to reconnect serial port ${this.port} for ${this}...`,
        LogLevel.VERBOSE
      );

      try {
        this.openPort();
        if (this.serial?.isOpen) {
          this.configureDevice();
        }
      } catch (e) {
        rnsLog(
          `Error while reconnecting port, the contained exception was: ${(e as Error).message}`,
          LogLevel.ERROR
        );
      }
    }

    rnsLog(`Reconnected serial port for ${this}`, LogLevel.INFO);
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
