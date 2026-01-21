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

// TypeScript implementation of KISSInterface.py from Reticulum

import { Interface, IFMode, KISS } from './Interface';
import { rnsLog, LogLevel } from '../RNS';
import { ValidatedConfig } from '../ConfigSchema';
import { SerialPort } from 'serialport';

/**
 * KISS serial interface for modem and TNC (Terminal Node Controller) devices.
 * 
 * This interface provides communication with KISS-compatible serial devices like modems,
 * TNCs, and radio interfaces. KISS (Keep It Simple Stupid) is a simple framing protocol
 * that sends raw data frames with synchronization markers and byte-stuffing escape sequences.
 * 
 * Features:
 * - Serial port communication with configurable speed and parameters
 * - KISS frame encoding and decoding
 * - Automatic bitrate adjustment based on frame timing
 * - Configurable datagram size (ifac_size)
 * - Support for various serial parameters (databits, parity, stopbits)
 * 
 * Configuration requires:
 * - port: Serial port device path (e.g., /dev/ttyUSB0)
 * - speed: Serial port baud rate (default: 9600)
 * - databits: Number of data bits (default: 8)
 * - parity: Parity checking ('N'one, 'E'ven, 'O'dd) (default: 'N')
 * - stopbits: Number of stop bits (default: 1)
 * - ifac_size: Interface datagram size in bytes (optional)
 */
export class KISSInterface extends Interface {
  static readonly MAX_CHUNK = 32768;
  static readonly BITRATE_GUESS = 1200;
  static readonly DEFAULT_IFAC_SIZE = 8;

  port: string;
  speed: number = 9600;
  databits: number = 8;
  parity: string = 'N';
  stopbits: number = 1;
  timeout: number = 100;
  serial?: SerialPort;
  
  packetQueue: Buffer[] = [];
  flowControl: boolean = false;
  interfaceReady: boolean = false;
  flowControlTimeout: number = 5;
  flowControlLocked: number = 0;

  preamble: number = 350;
  txtail: number = 20;
  persistence: number = 64;
  slottime: number = 20;

  beaconInterval: number | undefined = undefined;
  beaconData: Buffer = Buffer.alloc(0);
  firstTx: number | undefined = undefined;

  reconnecting: boolean = false;
  panicOnInterfaceError: boolean;

  /**
   * Creates a KISSInterface instance
   * @param config Validated configuration object
   * @param panicOnInterfaceError Whether to panic on interface errors
   */
  constructor(config: ValidatedConfig, panicOnInterfaceError: boolean = false) {
    super();

    const name = config.name;
    const preamble = config.preamble;
    const txtail = config.txtail;
    const persistence = config.persistence;
    const slottime = config.slottime;
    const flowControl = config.flow_control;
    const port = config.port;
    const speed = config.speed;
    const databits = config.databits;
    const parity = config.parity;
    const stopbits = config.stopbits;
    const beaconInterval = config.id_interval;
    const beaconData = config.id_callsign;

    this.hwMtu = 564;
    this.name = name;
    this.port = port;
    this.speed = speed;
    this.databits = databits;
    this.parity = parity;
    this.stopbits = stopbits;
    this.online = false;
    this.panicOnInterfaceError = panicOnInterfaceError;
    this.beaconInterval = beaconInterval;
    this.beaconData = Buffer.from(beaconData, 'utf-8');
    this.bitrate = KISSInterface.BITRATE_GUESS;

    this.flowControl = flowControl;
    this.interfaceReady = false;
    this.flowControlLocked = Date.now() / 1000;

    this.preamble = preamble;
    this.txtail = txtail;
    this.persistence = persistence;
    this.slottime = slottime;
  }

  /**
   * Initialize the interface after registration
   * @returns {void}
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
   * Configures the KISS device
   */
  configureDevice(): void {
    // Allow time for interface to initialize
    setTimeout(() => {
      this.readLoop();
    }, 2000);

    this.online = true;
    rnsLog(`Serial port ${this.port} is now open`, LogLevel.INFO);
    rnsLog('Configuring KISS interface parameters...', LogLevel.DEBUG);

    this.setPreamble(this.preamble);
    this.setTxTail(this.txtail);
    this.setPersistence(this.persistence);
    this.setSlotTime(this.slottime);
    this.setFlowControl(this.flowControl);

    this.interfaceReady = true;
    rnsLog('KISS interface configured', LogLevel.INFO);
  }

  /**
   * Sets the preamble (TX delay) value
   * @param {number} preamble - Preamble time in milliseconds
   * @returns {void}
   */
  setPreamble(preamble: number): void {
    const preambleMs = preamble;
    let preambleValue = Math.floor(preambleMs / 10);

    if (preambleValue < 0) preambleValue = 0;
    if (preambleValue > 255) preambleValue = 255;

    const kissCommand = Buffer.concat([
      Buffer.from([KISS.FEND]),
      Buffer.from([KISS.CMD_TXDELAY]),
      Buffer.from([preambleValue]),
      Buffer.from([KISS.FEND])
    ]);

    if (this.serial?.isOpen) {
      this.serial.write(kissCommand, (err) => {
        if (err) {
          rnsLog(`Could not configure KISS interface preamble to ${preambleMs}: ${err.message}`, LogLevel.ERROR);
        }
      });
    }
  }

  /**
   * Sets the TX tail value
   * @param {number} txtail - TX tail time in milliseconds
   * @returns {void}
   */
  setTxTail(txtail: number): void {
    const txtailMs = txtail;
    let txtailValue = Math.floor(txtailMs / 10);

    if (txtailValue < 0) txtailValue = 0;
    if (txtailValue > 255) txtailValue = 255;

    const kissCommand = Buffer.concat([
      Buffer.from([KISS.FEND]),
      Buffer.from([KISS.CMD_TXTAIL]),
      Buffer.from([txtailValue]),
      Buffer.from([KISS.FEND])
    ]);

    if (this.serial?.isOpen) {
      this.serial.write(kissCommand, (err) => {
        if (err) {
          rnsLog(`Could not configure KISS interface TX tail to ${txtailMs}: ${err.message}`, LogLevel.ERROR);
        }
      });
    }
  }

  /**
   * Sets the persistence value
   * @param {number} persistence - Persistence value (0-255)
   * @returns {void}
   */
  setPersistence(persistence: number): void {
    if (persistence < 0) persistence = 0;
    if (persistence > 255) persistence = 255;

    const kissCommand = Buffer.concat([
      Buffer.from([KISS.FEND]),
      Buffer.from([KISS.CMD_P]),
      Buffer.from([persistence]),
      Buffer.from([KISS.FEND])
    ]);

    if (this.serial?.isOpen) {
      this.serial.write(kissCommand, (err) => {
        if (err) {
          rnsLog(`Could not configure KISS interface persistence to ${persistence}: ${err.message}`, LogLevel.ERROR);
        }
      });
    }
  }

  /**
   * Sets the slot time value
   * @param {number} slottime - Slot time in milliseconds
   * @returns {void}
   */
  setSlotTime(slottime: number): void {
    const slottimeMs = slottime;
    let slottimeValue = Math.floor(slottimeMs / 10);

    if (slottimeValue < 0) slottimeValue = 0;
    if (slottimeValue > 255) slottimeValue = 255;

    const kissCommand = Buffer.concat([
      Buffer.from([KISS.FEND]),
      Buffer.from([KISS.CMD_SLOTTIME]),
      Buffer.from([slottimeValue]),
      Buffer.from([KISS.FEND])
    ]);

    if (this.serial?.isOpen) {
      this.serial.write(kissCommand, (err) => {
        if (err) {
          rnsLog(`Could not configure KISS interface slot time to ${slottimeMs}: ${err.message}`, LogLevel.ERROR);
        }
      });
    }
  }

  /**
   * Sets flow control state
   * @param {boolean} flowControl - Whether to enable flow control
   * @returns {void}
   */
  setFlowControl(flowControl: boolean): void {
    const kissCommand = Buffer.concat([
      Buffer.from([KISS.FEND]),
      Buffer.from([KISS.CMD_READY]),
      Buffer.from([0x01]),
      Buffer.from([KISS.FEND])
    ]);

    if (this.serial?.isOpen) {
      this.serial.write(kissCommand, (err) => {
        if (err) {
          rnsLog(`Could not enable KISS interface flow control: ${err.message}`, LogLevel.ERROR);
        }
      });
    }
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
   * Processes outgoing data for transmission
   * @param {Buffer} data - The data to transmit
   * @returns {void}
   */
  processOutgoing(data: Buffer): void {
    const datalen = data.length;

    if (!this.online) return;

    if (this.interfaceReady) {
      if (this.flowControl) {
        this.interfaceReady = false;
        this.flowControlLocked = Date.now() / 1000;
      }

      let frameData = KISS.escape(data);
      const frame = Buffer.concat([
        Buffer.from([KISS.FEND]),
        Buffer.from([0x00]),
        frameData,
        Buffer.from([KISS.FEND])
      ]);

      if (this.serial?.isOpen) {
        this.serial.write(frame, (err) => {
          if (err) {
            rnsLog(`Error writing to serial port: ${err.message}`, LogLevel.ERROR);
            this.online = false;
          }
        });
      }
      this.txb += datalen;

      if (data.equals(this.beaconData)) {
        this.firstTx = undefined;
      } else {
        if (this.firstTx === undefined) {
          this.firstTx = Date.now() / 1000;
        }
      }
    } else {
      this.queue(data);
    }
  }

  /**
   * Queues data for transmission
   * @param {Buffer} data - The data to queue
   * @returns {void}
   */
  queue(data: Buffer): void {
    this.packetQueue.push(data);
  }

  /**
   * Processes queued packets
   * @returns {void}
   */
  processQueue(): void {
    if (this.packetQueue.length > 0) {
      const data = this.packetQueue.shift()!;
      this.interfaceReady = true;
      this.processOutgoing(data);
    } else {
      this.interfaceReady = true;
    }
  }

  /**
   * Main read loop for receiving data
   * @returns {void}
   */
  private readLoop(): void {
    if (!this.serial) {
      rnsLog('Cannot start read loop: serial port not available', LogLevel.ERROR);
      return;
    }

    let inFrame = false;
    let escape = false;
    let command = KISS.CMD_UNKNOWN;
    let dataBuffer = Buffer.alloc(0);
    let lastReadMs = Date.now();

    this.serial.on('data', (chunk: Buffer) => {
      try {
        lastReadMs = Date.now();

        for (let i = 0; i < chunk.length; i++) {
          const byte = chunk[i];

          if (inFrame && byte === KISS.FEND) {
            // End of frame
            inFrame = false;
            if (command === KISS.CMD_DATA) {
              if (dataBuffer.length > 0) {
                this.processIncoming(dataBuffer);
                dataBuffer = Buffer.alloc(0);
              }
            } else if (command === KISS.CMD_READY) {
              // Flow control - interface ready
              this.processQueue();
            }
          } else if (byte === KISS.FEND) {
            // Start of frame
            inFrame = true;
            command = KISS.CMD_UNKNOWN;
            dataBuffer = Buffer.alloc(0);
          } else if (inFrame && command === KISS.CMD_UNKNOWN) {
            // First byte after FEND is command
            command = byte;
          } else if (inFrame && command === KISS.CMD_DATA) {
            // Data byte
            if (byte === KISS.FESC) {
              escape = true;
            } else {
              let actualByte = byte;
              if (escape) {
                if (byte === KISS.TFEND) {
                  actualByte = KISS.FEND;
                } else if (byte === KISS.TFESC) {
                  actualByte = KISS.FESC;
                }
                escape = false;
              }
              dataBuffer = Buffer.concat([dataBuffer, Buffer.from([actualByte])]);
            }
          }
        }

        // Flow control timeout check
        if (this.flowControl) {
          const now = Date.now() / 1000;
          if (now > this.flowControlLocked + this.flowControlTimeout) {
            this.processQueue();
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
   * @returns {boolean} Always false for KISS interfaces
   */
  shouldIngressLimit(): boolean {
    return false;
  }

  /**
   * String representation of the interface
   * @returns {string}
   */
  toString(): string {
    return `KISSInterface[${this.name}]`;
  }
}
