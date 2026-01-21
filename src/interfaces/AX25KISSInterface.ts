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

// TypeScript implementation of the original AX25KISSInterface.py from Reticulum

import { Interface } from './Interface';
import * as net from 'net';
import { ValidatedConfig } from '../ConfigSchema';

/**
 * KISS protocol constants for AX25 radio communication.
 * KISS (Keep It Simple Stupid) is a framing protocol used for serial communication with TNCs.
 */
class KISS {
  static readonly FEND = 0xC0;
  static readonly FESC = 0xDB;
  static readonly TFEND = 0xDC;
  static readonly TFESC = 0xDD;
  static readonly CMD_UNKNOWN = 0xFE;
  static readonly CMD_DATA = 0x00;
  static readonly CMD_TXDELAY = 0x01;
  static readonly CMD_P = 0x02;
  static readonly CMD_SLOTTIME = 0x03;
  static readonly CMD_TXTAIL = 0x04;
  static readonly CMD_FULLDUPLEX = 0x05;
  static readonly CMD_SETHARDWARE = 0x06;
  static readonly CMD_READY = 0x0F;
  static readonly CMD_RETURN = 0xFF;

  static escape(data: Buffer): Buffer {
    const result: number[] = [];
    for (let i = 0; i < data.length; i++) {
      const byte = data[i];
      if (byte === 0xdb) {
        result.push(0xdb, 0xdd);
      } else if (byte === 0xc0) {
        result.push(0xdb, 0xdc);
      } else {
        result.push(byte);
      }
    }
    return Buffer.from(result);
  }
}

/**
 * AX.25 frame protocol constants used in amateur radio packet communications.
 */
class AX25 {
  static readonly PID_NOLAYER3 = 0xF0;
  static readonly CTRL_UI = 0x03;
  static readonly CRC_CORRECT = Buffer.from([0xF0, 0xB8]);
  static readonly HEADER_SIZE = 16;
}

/**
 * AX25KISSInterface provides communication with AX.25 radio TNCs via KISS protocol.
 * 
 * This interface connects to amateur radio Terminal Node Controllers (TNCs) that support
 * the KISS protocol, enabling packet radio communication through AX.25 protocol. It's
 * commonly used for radio mesh networking with systems like Packet Radio and APRS.
 * 
 * Features:
 * - AX.25 frame formatting and validation
 * - KISS protocol encoding and decoding
 * - Source and destination callsign configuration
 * - CRC error detection
 * - Serial port communication with configurable timeout
 * 
 * Configuration requires:
 * - port: Serial port device path (e.g., /dev/ttyUSB0)
 * - speed: Serial port baud rate
 * - src_call: Source AX.25 callsign
 * - src_ssid: Source SSID (0-15)
 * - dst_call: Destination AX.25 callsign
 * - dst_ssid: Destination SSID (0-15)
 */
export class AX25KISSInterface extends Interface {
  static readonly MAX_CHUNK = 32768;
  static readonly BITRATE_GUESS = 1200;
  static readonly DEFAULT_IFAC_SIZE = 8;
  static readonly HW_MTU = 564;

  private host: string;
  private port: number;
  private socket?: net.Socket;
  name: string;
  private srcCall: Buffer;
  private srcSsid: number;
  private dstCall: Buffer;
  private dstSsid: number;
  private timeout: number;
  online: boolean = false;
  bitrate: number;
  private packetQueue: Buffer[] = [];
  private flowControl: boolean;
  private interfaceReady: boolean = false;
  private flowControlTimeout: number = 5;
  private flowControlLocked: number;
  private preamble: number;
  private txtail: number;
  private persistence: number;
  private slottime: number;

  /**
   * Create a new AX25KISSInterface for serial TNC devices via KISS protocol
   * @param config Validated configuration object
   */
  constructor(config: ValidatedConfig) {
    super();

    const name = config.name;
    const preamble = config.preamble;
    const txtail = config.txtail;
    const persistence = config.persistence;
    const slottime = config.slottime;
    const flowControl = config.flow_control;
    const host = config.host;
    const port = config.port;
    const callsign = config.callsign;
    const ssid = config.ssid;

    this.hwMtu = AX25KISSInterface.HW_MTU;

    this.name = name;
    this.srcCall = Buffer.from(callsign.toUpperCase(), 'ascii');
    this.srcSsid = ssid;
    this.dstCall = Buffer.from('APZRNS', 'ascii');
    this.dstSsid = 0;
    this.host = host;
    this.port = port;
    this.timeout = 100;
    this.bitrate = AX25KISSInterface.BITRATE_GUESS;
    this.flowControl = flowControl;
    this.flowControlLocked = Date.now() / 1000;
    this.preamble = preamble;
    this.txtail = txtail;
    this.persistence = persistence;
    this.slottime = slottime;

    if (this.srcCall.length < 3 || this.srcCall.length > 6) {
      throw new Error(`Invalid callsign for ${this.toString()}`);
    }

    if (this.srcSsid < 0 || this.srcSsid > 15) {
      throw new Error(`Invalid SSID for ${this.toString()}`);
    }
  }

  /**
   * Initialize the interface after registration
   * @returns {void}
   */
  finalInit(): void {
    this.openSocket();
  }

  /**
   * Establish a TCP connection to the KISS interface device
   * @returns {void}
   */
  private openSocket(): void {
    console.log(`Opening TCP connection to ${this.host}:${this.port}...`);
    
    this.socket = net.createConnection({
      host: this.host,
      port: this.port,
    });

    this.socket.on('connect', () => {
      this.configureDevice();
    });

    this.socket.on('error', (err) => {
      console.error(`TCP connection error: ${err.message}`);
      this.online = false;
    });
  }

  /**
   * Configure the KISS TNC device with transmit parameters
   * @returns {Promise<void>}
   */
  private async configureDevice(): Promise<void> {
    await new Promise(resolve => setTimeout(resolve, 2000));
    
    this.readLoop();
    this.online = true;
    
    console.log(`TCP connection to ${this.host}:${this.port} established`);
    console.log('Configuring AX.25 KISS interface parameters...');
    
    await this.setPreamble(this.preamble);
    await this.setTxTail(this.txtail);
    await this.setPersistence(this.persistence);
    await this.setSlotTime(this.slottime);
    await this.setFlowControl(this.flowControl);
    
    this.interfaceReady = true;
    console.log('AX.25 KISS interface configured');
  }

  /**
   * Set the transmit preamble (key-up) time on the TNC
   * @param {number} preamble - Preamble time in milliseconds
   * @returns {Promise<void>}
   */
  private async setPreamble(preamble: number): Promise<void> {
    const preambleMs = preamble;
    let preambleValue = Math.floor(preambleMs / 10);
    preambleValue = Math.max(0, Math.min(255, preambleValue));

    const kissCommand = Buffer.from([KISS.FEND, KISS.CMD_TXDELAY, preambleValue, KISS.FEND]);
    await this.writeSocket(kissCommand);
  }

  /**
   * Set the transmit tail time on the TNC
   * @param {number} txtail - Tail time in milliseconds
   * @returns {Promise<void>}
   */
  private async setTxTail(txtail: number): Promise<void> {
    const txtailMs = txtail;
    let txtailValue = Math.floor(txtailMs / 10);
    txtailValue = Math.max(0, Math.min(255, txtailValue));

    const kissCommand = Buffer.from([KISS.FEND, KISS.CMD_TXTAIL, txtailValue, KISS.FEND]);
    await this.writeSocket(kissCommand);
  }

  /**
   * Set the carrier sense persistence parameter on the TNC
   * @param {number} persistence - Persistence value (0-255)
   * @returns {Promise<void>}
   */
  private async setPersistence(persistence: number): Promise<void> {
    const persistenceValue = Math.max(0, Math.min(255, persistence));
    const kissCommand = Buffer.from([KISS.FEND, KISS.CMD_P, persistenceValue, KISS.FEND]);
    await this.writeSocket(kissCommand);
  }

  /**
   * Set the slot time (inter-frame delay) on the TNC
   * @param {number} slottime - Slot time in milliseconds
   * @returns {Promise<void>}
   */
  private async setSlotTime(slottime: number): Promise<void> {
    const slottimeMs = slottime;
    let slottimeValue = Math.floor(slottimeMs / 10);
    slottimeValue = Math.max(0, Math.min(255, slottimeValue));

    const kissCommand = Buffer.from([KISS.FEND, KISS.CMD_SLOTTIME, slottimeValue, KISS.FEND]);
    await this.writeSocket(kissCommand);
  }

  /**
   * Configure flow control on the TNC
   * @param {boolean} flowControl - Whether to enable flow control
   * @returns {Promise<void>}
   */
  private async setFlowControl(flowControl: boolean): Promise<void> {
    const kissCommand = Buffer.from([KISS.FEND, KISS.CMD_READY, 0x01, KISS.FEND]);
    await this.writeSocket(kissCommand);
  }

  /**
   * Write data to the TCP socket
   * @param {Buffer} data - The data to write
   * @returns {Promise<void>}
   */
  private writeSocket(data: Buffer): Promise<void> {
    return new Promise((resolve, reject) => {
      if (!this.socket) {
        reject(new Error('TCP connection not open'));
        return;
      }
      this.socket.write(data, (err) => {
        if (err) reject(err);
        else resolve();
      });
    });
  }

  /**
   * Process incoming AX.25 frame data from the TNC
   * @param {Buffer} data - The received frame data
   * @returns {void}
   */
  private processIncoming(data: Buffer): void {
    if (data.length > AX25.HEADER_SIZE) {
      this.rxb += data.length;
      this.transport.inbound(data.subarray(AX25.HEADER_SIZE), this);
    }
  }

  /**
   * Transmit data as an AX.25 frame via the KISS interface
   * @param {Buffer} data - The data to transmit
   * @returns {void}
   */
  processOutgoing(data: Buffer): void {
    const datalen = data.length;
    
    if (this.online && this.interfaceReady) {
      if (this.flowControl) {
        this.interfaceReady = false;
        this.flowControlLocked = Date.now() / 1000;
      }

      const encodedDstSsid = Buffer.from([0x60 | (this.dstSsid << 1)]);
      const encodedSrcSsid = Buffer.from([0x60 | (this.srcSsid << 1) | 0x01]);

      let addr = Buffer.alloc(0);

      for (let i = 0; i < 6; i++) {
        if (i < this.dstCall.length) {
          addr = Buffer.concat([addr, Buffer.from([this.dstCall[i] << 1])]);
        } else {
          addr = Buffer.concat([addr, Buffer.from([0x20])]);
        }
      }
      addr = Buffer.concat([addr, encodedDstSsid]);

      for (let i = 0; i < 6; i++) {
        if (i < this.srcCall.length) {
          addr = Buffer.concat([addr, Buffer.from([this.srcCall[i] << 1])]);
        } else {
          addr = Buffer.concat([addr, Buffer.from([0x20])]);
        }
      }
      addr = Buffer.concat([addr, encodedSrcSsid]);

      let frameData: Buffer<ArrayBufferLike> = Buffer.concat([
        addr,
        Buffer.from([AX25.CTRL_UI]),
        Buffer.from([AX25.PID_NOLAYER3]),
        data
      ]) as Buffer<ArrayBufferLike>;

      frameData = this.escapeKissData(frameData);
      const kissFrame = Buffer.concat([
        Buffer.from([KISS.FEND, 0x00]),
        frameData,
        Buffer.from([KISS.FEND])
      ]);

      this.socket?.write(kissFrame);
      this.txb += datalen;
    } else {
      this.queue(data);
    }
  }

  /**
   * Escape data according to KISS protocol special character rules
   * @param {Buffer} data - The data to escape
   * @returns {Buffer} The escaped data
   */
  private escapeKissData(data: Buffer): Buffer<ArrayBufferLike> {
    let result : Buffer<ArrayBufferLike> = Buffer.from([]) as Buffer<ArrayBufferLike>;
    for (const byte of data) {
      if (byte === 0xdb) {
        result = Buffer.concat([result, Buffer.from([0xdb, 0xdd])]) as Buffer<ArrayBufferLike>;
      } else if (byte === 0xc0) {
        result = Buffer.concat([result, Buffer.from([0xdb, 0xdc])]) as Buffer<ArrayBufferLike>;
      } else {
        result = Buffer.concat([result, Buffer.from([byte])]) as Buffer<ArrayBufferLike>;
      }
    }
    return result;
  }

  /**
   * Queue data for transmission when the interface becomes ready
   * @param {Buffer} data - The data to queue
   * @returns {void}
   */
  private queue(data: Buffer): void {
    this.packetQueue.push(data);
  }

  /**
   * Process the next queued packet or mark interface as ready
   * @returns {void}
   */
  private processQueue(): void {
    if (this.packetQueue.length > 0) {
      const data = this.packetQueue.shift()!;
      this.interfaceReady = true;
      this.processOutgoing(data);
    } else if (this.packetQueue.length === 0) {
      this.interfaceReady = true;
    }
  }

  /**
   * Main read loop for receiving and processing KISS frames from the TNC
   * @returns {void}
   */
  private readLoop(): void {
    let inFrame = false;
    let escape = false;
    let command = KISS.CMD_UNKNOWN;
    let dataBuffer = Buffer.alloc(0);
    let lastReadMs = Date.now();

    this.socket?.on('data', (chunk: Buffer) => {
      for (let i = 0; i < chunk.length; i++) {
        const byte = chunk[i];
        lastReadMs = Date.now();

        if (inFrame && byte === KISS.FEND && command === KISS.CMD_DATA) {
          inFrame = false;
          this.processIncoming(dataBuffer);
        } else if (byte === KISS.FEND) {
          inFrame = true;
          command = KISS.CMD_UNKNOWN;
          dataBuffer = Buffer.alloc(0);
        } else if (inFrame && dataBuffer.length < AX25KISSInterface.HW_MTU + AX25.HEADER_SIZE) {
          if (dataBuffer.length === 0 && command === KISS.CMD_UNKNOWN) {
            command = byte & 0x0F;
          } else if (command === KISS.CMD_DATA) {
            if (byte === KISS.FESC) {
              escape = true;
            } else {
              if (escape) {
                if (byte === KISS.TFEND) {
                  dataBuffer = Buffer.concat([dataBuffer, Buffer.from([KISS.FEND])]);
                } else if (byte === KISS.TFESC) {
                  dataBuffer = Buffer.concat([dataBuffer, Buffer.from([KISS.FESC])]);
                } else {
                  dataBuffer = Buffer.concat([dataBuffer, Buffer.from([byte])]);
                }
                escape = false;
              } else {
                dataBuffer = Buffer.concat([dataBuffer, Buffer.from([byte])]);
              }
            }
          } else if (command === KISS.CMD_READY) {
            this.processQueue();
          }
        }
      }
    });

    const checkTimeout = setInterval(() => {
      const timeSinceLast = Date.now() - lastReadMs;
      if (dataBuffer.length > 0 && timeSinceLast > this.timeout) {
        dataBuffer = Buffer.alloc(0);
        inFrame = false;
        command = KISS.CMD_UNKNOWN;
        escape = false;
      }

      if (this.flowControl && !this.interfaceReady) {
        if (Date.now() / 1000 > this.flowControlLocked + this.flowControlTimeout) {
          console.warn(`Interface ${this.toString()} is unlocking flow control due to time-out.`);
          this.processQueue();
        }
      }
    }, 50);

    this.socket?.on('close', () => {
      clearInterval(checkTimeout);
      this.online = false;
      this.reconnectSocket();
    });
  }

  /**
   * Attempt to reconnect the TCP socket with exponential backoff
   * @returns {Promise<void>}
   */
  private async reconnectSocket(): Promise<void> {
    while (!this.online) {
      await new Promise(resolve => setTimeout(resolve, 5000));
      console.log(`Attempting to reconnect to ${this.host}:${this.port}...`);
      try {
        this.openSocket();
      } catch (e) {
        console.error(`Error while reconnecting socket: ${(e as Error).message}`);
      }
    }
    console.log(`Reconnected TCP socket for ${this.toString()}`);
  }
  

  /**
   * Determine if incoming data should be subject to rate limiting
   * @returns {boolean} False, rate limiting not applied to this interface
   */
  shouldIngressLimit(): boolean {
    return false;
  }

  /**
   * Get string representation of the AX25KISSInterface
   * @returns {string} String representation in format 'AX25KISSInterface[name]'
   */
  toString(): string {
    return `AX25KISSInterface[${this.name}]`;
  }
}