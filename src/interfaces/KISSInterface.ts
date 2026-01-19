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

import { Interface, IFMode } from './Interface';
import { rnsLog, LogLevel } from '../RNS';
import { Reticulum } from '../Reticulum';

/**
 * KISS protocol constants and utilities
 */
export class KISS {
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

  /**
   * Escape data according to KISS protocol
   * @param data The data to escape
   * @returns Escaped data
   */
  static escape(data: Buffer): Buffer {
    // First replace FESC bytes
    let result = data;
    result = Buffer.from(
      result.toString('latin1').replace(
        new RegExp(String.fromCharCode(KISS.FESC), 'g'),
        String.fromCharCode(KISS.FESC, KISS.TFESC)
      ),
      'latin1'
    );

    // Then replace FEND bytes
    result = Buffer.from(
      result.toString('latin1').replace(
        new RegExp(String.fromCharCode(KISS.FEND), 'g'),
        String.fromCharCode(KISS.FESC, KISS.TFEND)
      ),
      'latin1'
    );

    return result;
  }

  /**
   * Unescape KISS protocol data
   * @param data The escaped data
   * @returns Unescaped data
   */
  static unescape(data: Buffer): Buffer {
    let result = data;

    // Replace escaped FEND bytes
    result = Buffer.from(
      result.toString('latin1').replace(
        new RegExp(String.fromCharCode(KISS.FESC) + String.fromCharCode(KISS.TFEND), 'g'),
        String.fromCharCode(KISS.FEND)
      ),
      'latin1'
    );

    // Replace escaped FESC bytes
    result = Buffer.from(
      result.toString('latin1').replace(
        new RegExp(String.fromCharCode(KISS.FESC) + String.fromCharCode(KISS.TFESC), 'g'),
        String.fromCharCode(KISS.FESC)
      ),
      'latin1'
    );

    return result;
  }
}

/**
 * KISS serial interface for modem/TNC devices
 */
export class KISSInterface extends Interface {
  static readonly MAX_CHUNK = 32768;
  static readonly BITRATE_GUESS = 1200;
  static readonly DEFAULT_IFAC_SIZE = 8;

  owner: any;
  port: string;
  speed: number = 9600;
  databits: number = 8;
  parity: string = 'N';
  stopbits: number = 1;
  timeout: number = 100;
  serial: any = null; // SerialPort instance from npm serialport package
  
  packetQueue: Buffer[] = [];
  flowControl: boolean = false;
  interfaceReady: boolean = false;
  flowControlTimeout: number = 5;
  flowControlLocked: number = 0;

  preamble: number = 350;
  txtail: number = 20;
  persistence: number = 64;
  slottime: number = 20;

  beaconInterval: number | null = null;
  beaconData: Buffer = Buffer.alloc(0);
  firstTx: number | null = null;

  reconnecting: boolean = false;

  /**
   * Creates a KISSInterface instance
   * @param owner The owning Reticulum instance
   * @param configuration Configuration object or dict
   */
  constructor(owner: any, configuration: any) {
    super();

    // Get configuration parameters
    const config = Interface.getConfigObj(configuration);
    const name = config.name || 'KISS';
    const preamble = config.preamble ? parseInt(config.preamble) : 350;
    const txtail = config.txtail ? parseInt(config.txtail) : 20;
    const persistence = config.persistence ? parseInt(config.persistence) : 64;
    const slottime = config.slottime ? parseInt(config.slottime) : 20;
    const flowControl = config.flow_control === true || config.flow_control === 'true';
    const port = config.port;
    const speed = config.speed ? parseInt(config.speed) : 9600;
    const databits = config.databits ? parseInt(config.databits) : 8;
    const parity = config.parity || 'N';
    const stopbits = config.stopbits ? parseInt(config.stopbits) : 1;
    const beaconInterval = config.id_interval ? parseInt(config.id_interval) : null;
    const beaconData = config.id_callsign || '';

    if (!port) {
      throw new Error('No port specified for KISS interface');
    }

    this.hwMtu = 564;
    this.owner = owner;
    this.name = name;
    this.port = port;
    this.speed = speed;
    this.databits = databits;
    this.parity = parity;
    this.stopbits = stopbits;
    this.online = false;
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

    try {
      this.openPort();
    } catch (e) {
      rnsLog(
        `Could not open serial port ${this.port}: ${(e as Error).message}`,
        LogLevel.ERROR
      );
      throw e;
    }

    if (this.serial?.isOpen || this.serial?.open) {
      this.configureDevice();
    } else {
      throw new Error('Could not open serial port');
    }
  }

  /**
   * Opens the serial port
   */
  openPort(): void {
    rnsLog(`Opening serial port ${this.port}...`, LogLevel.VERBOSE);

    // TODO: Implement using npm serialport package
    // const SerialPort = require('serialport');
    // this.serial = new SerialPort({
    //   path: this.port,
    //   baudRate: this.speed,
    //   dataBits: this.databits,
    //   parity: this.parity,
    //   stopBits: this.stopbits,
    //   xon: false,
    //   xoff: false,
    //   timeout: 0,
    //   dtrRts: false,
    // });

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
   * @param preamble Preamble time in milliseconds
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

    // TODO: Write to serial port
    // const written = this.serial.write(kissCommand);
    // if (written !== kissCommand.length) {
    //   throw new Error(`Could not configure KISS interface preamble to ${preambleMs}`);
    // }
  }

  /**
   * Sets the TX tail value
   * @param txtail TX tail time in milliseconds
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

    // TODO: Write to serial port
    // const written = this.serial.write(kissCommand);
    // if (written !== kissCommand.length) {
    //   throw new Error(`Could not configure KISS interface TX tail to ${txtailMs}`);
    // }
  }

  /**
   * Sets the persistence value
   * @param persistence Persistence value (0-255)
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

    // TODO: Write to serial port
    // const written = this.serial.write(kissCommand);
    // if (written !== kissCommand.length) {
    //   throw new Error(`Could not configure KISS interface persistence to ${persistence}`);
    // }
  }

  /**
   * Sets the slot time value
   * @param slottime Slot time in milliseconds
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

    // TODO: Write to serial port
    // const written = this.serial.write(kissCommand);
    // if (written !== kissCommand.length) {
    //   throw new Error(`Could not configure KISS interface slot time to ${slottimeMs}`);
    // }
  }

  /**
   * Sets flow control state
   * @param flowControl Whether to enable flow control
   */
  setFlowControl(flowControl: boolean): void {
    const kissCommand = Buffer.concat([
      Buffer.from([KISS.FEND]),
      Buffer.from([KISS.CMD_READY]),
      Buffer.from([0x01]),
      Buffer.from([KISS.FEND])
    ]);

    // TODO: Write to serial port
    // const written = this.serial.write(kissCommand);
    // if (written !== kissCommand.length) {
    //   throw new Error('Could not enable KISS interface flow control');
    // }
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
   * Processes outgoing data for transmission
   * @param data The data to transmit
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

      // TODO: Write to serial port
      // const written = this.serial.write(frame);
      this.txb += datalen;

      if (data.equals(this.beaconData)) {
        this.firstTx = null;
      } else {
        if (this.firstTx === null) {
          this.firstTx = Date.now() / 1000;
        }
      }
    } else {
      this.queue(data);
    }
  }

  /**
   * Queues data for transmission
   * @param data The data to queue
   */
  queue(data: Buffer): void {
    this.packetQueue.push(data);
  }

  /**
   * Processes queued packets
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
   */
  private readLoop(): void {
    try {
      let inFrame = false;
      let escape = false;
      let command = KISS.CMD_UNKNOWN;
      let dataBuffer = Buffer.alloc(0);
      let lastReadMs = Date.now();

      const processIncomingLoop = () => {
        // TODO: Implement serial port read loop
        // This would involve setting up event listeners on the serial port
        // and processing incoming bytes according to KISS protocol

        // Placeholder for read loop implementation
      };

      processIncomingLoop();
    } catch (e) {
      this.online = false;
      rnsLog(
        `A serial port error occurred, the contained exception was: ${(e as Error).message}`,
        LogLevel.ERROR
      );
      rnsLog(
        `The interface ${this} experienced an unrecoverable error and is now offline.`,
        LogLevel.ERROR
      );

      if (Reticulum.panicOnInterfaceError) {
        // TODO: RNS.panic()
      }

      rnsLog(
        'Reticulum will attempt to reconnect the interface periodically.',
        LogLevel.ERROR
      );
    }

    this.online = false;
    // TODO: Close serial port
    this.reconnectPort();
  }

  /**
   * Attempts to reconnect the serial port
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
        if (this.serial?.isOpen || this.serial?.open) {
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
   * @returns Always false for KISS interfaces
   */
  shouldIngressLimit(): boolean {
    return false;
  }

  /**
   * String representation of the interface
   */
  toString(): string {
    return `KISSInterface[${this.name}]`;
  }
}
