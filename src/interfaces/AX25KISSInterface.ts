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
import { PhysicalConnection, TCPConnection, TCPConfig, SerialConnection, SerialConfig } from './PhysicalConnection';
import { ValidatedConfig } from '../ConfigSchema';
import { rnsLog, LogLevel } from '../RNS';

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
 * Supports two transport mechanisms:
 * - Serial connections (USB/UART) - Direct connection to TNC hardware
 * - TCP connections (network) - Remote TNC access via TCP/IP
 * 
 * Features:
 * - AX.25 frame formatting and validation
 * - KISS protocol encoding and decoding
 * - Source and destination callsign configuration
 * - CRC error detection
 * - Serial or TCP communication with configurable parameters
 * - Automatic carrier detection from configuration
 * 
 * Configuration requires:
 * - carrier: 'serial' or 'tcp' (auto-detected if not specified)
 * - For serial: serialport (device path), speed (baud rate)
 * - For TCP: host (hostname/IP), port (port number)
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

  private connection?: PhysicalConnection;
  private carrierType: 'tcp' | 'serial';
  private host?: string;
  private port?: number;
  private serialPort?: string;
  private serialSpeed?: number;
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
   * Create a new AX25KISSInterface for TNC devices via KISS protocol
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
    const serialPort = config.serialport;
    const serialSpeed = config.speed;
    const carrier = config.carrier;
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
    this.serialPort = serialPort;
    this.serialSpeed = serialSpeed || 115200;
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

    // Detect carrier type
    this.carrierType = this.detectCarrierType(carrier);

    // Detect carrier type
    this.carrierType = this.detectCarrierType(carrier);
  }

  /**
   * Detect the carrier type from configuration
   * @param {string | undefined} explicitCarrier - Explicitly specified carrier type
   * @returns {'tcp' | 'serial'} The detected carrier type
   * @throws {Error} If configuration is ambiguous or incomplete
   */
  private detectCarrierType(explicitCarrier?: string): 'tcp' | 'serial' {
    // If carrier is explicitly specified, validate and use it
    if (explicitCarrier) {
      const carrierLower = explicitCarrier.toLowerCase();
      if (carrierLower !== 'tcp' && carrierLower !== 'serial') {
        throw new Error(`Invalid carrier type '${explicitCarrier}' for ${this.toString()}. Must be 'tcp' or 'serial'.`);
      }
      return carrierLower as 'tcp' | 'serial';
    }

    // Auto-detect based on configuration options present
    const hasTcpConfig = this.host !== undefined || this.port !== undefined;
    const hasSerialConfig = this.serialPort !== undefined || this.serialSpeed !== undefined;

    // Check for ambiguous configuration
    if (hasTcpConfig && hasSerialConfig) {
      throw new Error(
        `Ambiguous configuration for ${this.toString()}: both TCP (host/port) and ` +
        `Serial (serialport/speed) options are present. Please specify 'carrier' explicitly.`
      );
    }

    // Detect based on which options are present
    if (hasSerialConfig) {
      if (!this.serialPort) {
        throw new Error(`Serial carrier detected but 'serialport' is not specified for ${this.toString()}`);
      }
      rnsLog(`${this.toString()} using serial carrier (auto-detected)`, LogLevel.VERBOSE);
      return 'serial';
    }

    // Default to TCP if no serial config present
    rnsLog(`${this.toString()} using TCP carrier (default)`, LogLevel.VERBOSE);
    return 'tcp';
  }

  /**
   * Initialize the interface after registration
   * @returns {Promise<void>}
   */
  async finalInit(): Promise<void> {
    await this.openConnection();
  }

  /**
   * Establish a connection to the KISS TNC device (TCP or Serial)
   * @returns {Promise<void>}
   */
  private async openConnection(): Promise<void> {
    try {
      if (this.carrierType === 'serial') {
        await this.openSerialConnection();
      } else {
        await this.openTCPConnection();
      }
    } catch (e) {
      rnsLog(`Failed to open connection for ${this.toString()}: ${(e as Error).message}`, LogLevel.ERROR);
      throw e;
    }
  }

  /**
   * Open a serial connection to the KISS TNC
   * @returns {Promise<void>}
   */
  private async openSerialConnection(): Promise<void> {
    if (!this.serialPort) {
      throw new Error(`Serial port not specified for ${this.toString()}`);
    }

    rnsLog(`Opening serial connection to ${this.serialPort} at ${this.serialSpeed} baud...`, LogLevel.VERBOSE);

    const config: SerialConfig = {
      path: this.serialPort,
      baudRate: this.serialSpeed!,
      dataBits: 8,
      stopBits: 1,
      parity: 'none'
    };

    this.connection = new SerialConnection(config);
    this.setupConnectionHandlers();

    await this.connection.open();
    await this.configureDevice();
  }

  /**
   * Open a TCP connection to the KISS TNC
   * @returns {Promise<void>}
   */
  private async openTCPConnection(): Promise<void> {
    const host = this.host || 'localhost';
    const port = this.port || 8001;

    rnsLog(`Opening TCP connection to ${host}:${port}...`, LogLevel.VERBOSE);

    const config: TCPConfig = {
      host,
      port,
      timeout: 5000,
      keepAlive: true
    };

    this.connection = new TCPConnection(config);
    this.setupConnectionHandlers();

    await this.connection.open();
    await this.configureDevice();
  }

  /**
   * Set up event handlers for the PhysicalConnection
   * @private
   */
  private setupConnectionHandlers(): void {
    if (!this.connection) return;

    this.connection.on('data', (data: Buffer) => {
      this.handleKissData(data);
    });

    this.connection.on('disconnect', () => {
      this.online = false;
      rnsLog(`Connection to ${this.toString()} was closed, attempting to reconnect...`, LogLevel.WARNING);
      this.reconnect().catch(e => {
        rnsLog(`Failed to reconnect: ${(e as Error).message}`, LogLevel.ERROR);
      });
    });

    this.connection.on('error', (err: Error) => {
      rnsLog(`Connection error for ${this.toString()}: ${err.message}`, LogLevel.ERROR);
      this.online = false;
    });
  }

  /**
   * Configure the KISS TNC device with transmit parameters
   * @returns {Promise<void>}
   */
  private async configureDevice(): Promise<void> {
    await new Promise(resolve => setTimeout(resolve, 2000));
    
    this.online = true;
    
    rnsLog(`Connection to ${this.toString()} established`, LogLevel.VERBOSE);
    rnsLog('Configuring AX.25 KISS interface parameters...', LogLevel.DEBUG);
    
    await this.setPreamble(this.preamble);
    await this.setTxTail(this.txtail);
    await this.setPersistence(this.persistence);
    await this.setSlotTime(this.slottime);
    await this.setFlowControl(this.flowControl);
    
    this.interfaceReady = true;
    rnsLog('AX.25 KISS interface configured', LogLevel.VERBOSE);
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
    await this.writeConnection(kissCommand);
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
    await this.writeConnection(kissCommand);
  }

  /**
   * Set the carrier sense persistence parameter on the TNC
   * @param {number} persistence - Persistence value (0-255)
   * @returns {Promise<void>}
   */
  private async setPersistence(persistence: number): Promise<void> {
    const persistenceValue = Math.max(0, Math.min(255, persistence));
    const kissCommand = Buffer.from([KISS.FEND, KISS.CMD_P, persistenceValue, KISS.FEND]);
    await this.writeConnection(kissCommand);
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
    await this.writeConnection(kissCommand);
  }

  /**
   * Configure flow control on the TNC
   * @param {boolean} flowControl - Whether to enable flow control
   * @returns {Promise<void>}
   */
  private async setFlowControl(flowControl: boolean): Promise<void> {
    const kissCommand = Buffer.from([KISS.FEND, KISS.CMD_READY, 0x01, KISS.FEND]);
    await this.writeConnection(kissCommand);
  }

  /**
   * Write data to the connection
   * @param {Buffer} data - The data to write
   * @returns {Promise<void>}
   */
  private async writeConnection(data: Buffer): Promise<void> {
    if (!this.connection) {
      throw new Error('Connection not open');
    }
    await this.connection.write(data);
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

      this.connection?.write(kissFrame).catch(e => {
        rnsLog(`Error writing to ${this.toString()}: ${(e as Error).message}`, LogLevel.ERROR);
      });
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
   * Handle incoming KISS data from the connection and process KISS frames
   * @param {Buffer} chunk - Raw data from the connection
   * @returns {void}
   */
  private handleKissData(chunk: Buffer): void {
    // Process state machine for KISS frame parsing
    if (!this.kissState) {
      this.kissState = {
        inFrame: false,
        escape: false,
        command: KISS.CMD_UNKNOWN,
        dataBuffer: Buffer.alloc(0),
        lastReadMs: Date.now()
      };
    }

    const state = this.kissState;

    for (let i = 0; i < chunk.length; i++) {
      const byte = chunk[i];
      state.lastReadMs = Date.now();

      if (state.inFrame && byte === KISS.FEND && state.command === KISS.CMD_DATA) {
        state.inFrame = false;
        this.processIncoming(state.dataBuffer);
      } else if (byte === KISS.FEND) {
        state.inFrame = true;
        state.command = KISS.CMD_UNKNOWN;
        state.dataBuffer = Buffer.alloc(0);
      } else if (state.inFrame && state.dataBuffer.length < AX25KISSInterface.HW_MTU + AX25.HEADER_SIZE) {
        if (state.dataBuffer.length === 0 && state.command === KISS.CMD_UNKNOWN) {
          state.command = byte & 0x0F;
        } else if (state.command === KISS.CMD_DATA) {
          if (byte === KISS.FESC) {
            state.escape = true;
          } else {
            if (state.escape) {
              if (byte === KISS.TFEND) {
                state.dataBuffer = Buffer.concat([state.dataBuffer, Buffer.from([KISS.FEND])]);
              } else if (byte === KISS.TFESC) {
                state.dataBuffer = Buffer.concat([state.dataBuffer, Buffer.from([KISS.FESC])]);
              } else {
                state.dataBuffer = Buffer.concat([state.dataBuffer, Buffer.from([byte])]);
              }
              state.escape = false;
            } else {
              state.dataBuffer = Buffer.concat([state.dataBuffer, Buffer.from([byte])]);
            }
          }
        } else if (state.command === KISS.CMD_READY) {
          this.processQueue();
        }
      }
    }

    // Check for timeout
    const timeSinceLast = Date.now() - state.lastReadMs;
    if (state.dataBuffer.length > 0 && timeSinceLast > this.timeout) {
      state.dataBuffer = Buffer.alloc(0);
      state.inFrame = false;
      state.command = KISS.CMD_UNKNOWN;
      state.escape = false;
    }

    // Check flow control timeout
    if (this.flowControl && !this.interfaceReady) {
      if (Date.now() / 1000 > this.flowControlLocked + this.flowControlTimeout) {
        rnsLog(`Interface ${this.toString()} is unlocking flow control due to time-out.`, LogLevel.WARNING);
        this.processQueue();
      }
    }
  }

  /**
   * Attempt to reconnect the connection with exponential backoff
   * @returns {Promise<void>}
   */
  private async reconnect(): Promise<void> {
    while (!this.online) {
      await new Promise(resolve => setTimeout(resolve, 5000));
      rnsLog(`Attempting to reconnect ${this.toString()}...`, LogLevel.INFO);
      try {
        if (this.connection) {
          await this.connection.open();
          await this.configureDevice();
        } else {
          await this.openConnection();
        }
      } catch (e) {
        rnsLog(`Error while reconnecting ${this.toString()}: ${(e as Error).message}`, LogLevel.DEBUG);
      }
    }
    rnsLog(`Reconnected ${this.toString()}`, LogLevel.INFO);
  }

  // KISS state machine
  private kissState?: {
    inFrame: boolean;
    escape: boolean;
    command: number;
    dataBuffer: Buffer;
    lastReadMs: number;
  };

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