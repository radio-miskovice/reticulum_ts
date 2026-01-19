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

import { Interface, IFMode } from './Interface';
import { rnsLog, LogLevel } from '../RNS';
import { Reticulum } from '../Reticulum';

/**
 * HDLC framing for SerialInterface (PPP-like)
 */
export class HDLC {
  static readonly FLAG = 0x7E;
  static readonly ESC = 0x7D;
  static readonly ESC_MASK = 0x20;

  /**
   * Escape data according to HDLC framing rules
   * @param data The data to escape
   * @returns Escaped data
   */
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

  /**
   * Unescape HDLC frame data
   * @param data The escaped data
   * @returns Unescaped data
   */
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
 * Generic serial interface using HDLC framing
 */
export class SerialInterface extends Interface {
  static readonly MAX_CHUNK = 32768;
  static readonly DEFAULT_IFAC_SIZE = 8;

  owner: any;
  port: string;
  speed: number = 9600;
  databits: number = 8;
  parity: string = 'N';
  stopbits: number = 1;
  timeout: number = 100;
  serial: any = null;
  bitrate: number;

  /**
   * Creates a SerialInterface instance
   * @param owner The owning Reticulum instance
   * @param configuration Configuration object
   */
  constructor(owner: any, configuration: any) {
    super();

    const config = Interface.getConfigObj(configuration);
    const name = config.name || 'Serial';
    const port = config.port;
    const speed = config.speed ? parseInt(config.speed) : 9600;
    const databits = config.databits ? parseInt(config.databits) : 8;
    const parity = config.parity || 'N';
    const stopbits = config.stopbits ? parseInt(config.stopbits) : 1;

    if (!port) {
      throw new Error('No port specified for serial interface');
    }

    this.hwMtu = 564;
    this.owner = owner;
    this.name = name;
    this.port = port;
    this.speed = speed;
    this.databits = databits;
    this.parity = parity;
    this.stopbits = stopbits;
    this.bitrate = speed;
    this.online = false;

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
   */
  openPort(): void {
    rnsLog(`Opening serial port ${this.port}...`, LogLevel.VERBOSE);

    // TODO: Implement using npm serialport package
    // Set parity based on config
    let parityValue = 'none';
    if (this.parity.toLowerCase() === 'e' || this.parity.toLowerCase() === 'even') {
      parityValue = 'even';
    } else if (this.parity.toLowerCase() === 'o' || this.parity.toLowerCase() === 'odd') {
      parityValue = 'odd';
    }

    // TODO: Open serial port with serialport npm package
  }

  /**
   * Configures the device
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
    if (!this.online) return;

    const frameData = Buffer.concat([
      Buffer.from([HDLC.FLAG]),
      HDLC.escape(data),
      Buffer.from([HDLC.FLAG])
    ]);

    // TODO: Write to serial port
    this.txb += frameData.length;
  }

  /**
   * Main read loop
   */
  private readLoop(): void {
    try {
      let inFrame = false;
      let escape = false;
      let dataBuffer = Buffer.alloc(0);
      let lastReadMs = Date.now();

      const processLoop = () => {
        // TODO: Implement serial port read loop with event listeners
      };

      processLoop();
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

      rnsLog('Reticulum will attempt to reconnect the interface periodically.', LogLevel.ERROR);
    }

    this.online = false;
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
