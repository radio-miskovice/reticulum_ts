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

// TypeScript implementation of WeaveInterface.py from Reticulum
// NOTE: Weave Device Communication Link (WDCL) for USB serial devices

import { Interface, IFMode } from './Interface';
import { rnsLog, LogLevel } from '../RNS';

/**
 * WDCL (Weave Device Communication Link) frame types
 */
export class WDCL {
  static readonly FEND = 0xC0;
  static readonly ESC = 0x7D;

  // Frame types
  static readonly WDCL_T_DISCOVER = 0x00;
  static readonly WDCL_T_CONNECT = 0x01;
  static readonly WDCL_T_CMD = 0x02;
  static readonly WDCL_T_LOG = 0x03;
  static readonly WDCL_T_DISP = 0x04;
  static readonly WDCL_T_ENDPOINT_PKT = 0x05;
  static readonly WDCL_T_ENCAP_PROTO = 0x06;

  static readonly WDCL_BROADCAST = Buffer.from([0xFF, 0xFF, 0xFF, 0xFF]);
  static readonly WDCL_HANDSHAKE_TIMEOUT = 2;
  static readonly HEADER_MINSIZE = 4 + 1;
  static readonly MAX_CHUNK = 32768;

  /**
   * Escapes data according to WDCL protocol
   * @param data The data to escape
   * @returns Escaped data
   */
  static escape(data: Buffer): Buffer {
    let result = data;
    // Replace ESC byte
    result = Buffer.from(
      result.toString('latin1').replace(
        new RegExp(String.fromCharCode(WDCL.ESC), 'g'),
        String.fromCharCode(WDCL.ESC, WDCL.ESC ^ 0x20)
      ),
      'latin1'
    );
    // Replace FEND byte
    result = Buffer.from(
      result.toString('latin1').replace(
        new RegExp(String.fromCharCode(WDCL.FEND), 'g'),
        String.fromCharCode(WDCL.ESC, WDCL.FEND ^ 0x20)
      ),
      'latin1'
    );
    return result;
  }

  /**
   * Unescapes WDCL protocol data
   * @param data The escaped data
   * @returns Unescaped data
   */
  static unescape(data: Buffer): Buffer {
    let result = data;
    // Replace escaped FEND byte
    result = Buffer.from(
      result.toString('latin1').replace(
        new RegExp(String.fromCharCode(WDCL.ESC) + String.fromCharCode(WDCL.FEND ^ 0x20), 'g'),
        String.fromCharCode(WDCL.FEND)
      ),
      'latin1'
    );
    // Replace escaped ESC byte
    result = Buffer.from(
      result.toString('latin1').replace(
        new RegExp(String.fromCharCode(WDCL.ESC) + String.fromCharCode(WDCL.ESC ^ 0x20), 'g'),
        String.fromCharCode(WDCL.ESC)
      ),
      'latin1'
    );
    return result;
  }
}

/**
 * Weave interface for USB serial devices with platform-specific drivers
 */
export class WeaveInterface extends Interface {
  static readonly HW_MTU = 1064;
  static readonly BITRATE_GUESS = 1_000_000; // 1 Mbps
  static readonly DEFAULT_IFAC_SIZE = 8;

  owner: any;
  port: string;
  baudrate: number = 115200;
  serial: any = null;
  framebuffer: Buffer = Buffer.alloc(0);
  timeout: number = 100;

  /**
   * Creates a WeaveInterface instance
   * @param owner The owning Reticulum instance
   * @param configuration Configuration object
   */
  constructor(owner: any, configuration: any) {
    super();

    this.owner = owner;
    this.hwMtu = WeaveInterface.HW_MTU;
    this.bitrate = WeaveInterface.BITRATE_GUESS;

    const config = Interface.getConfigObj(configuration);
    this.name = config.name || 'Weave';
    this.port = config.port || '/dev/ttyUSB0';
    this.baudrate = parseInt(config.speed) || 115200;

    rnsLog(
      `Initializing Weave interface on ${this.port} at ${this.baudrate} baud`,
      LogLevel.VERBOSE
    );

    this.openPort();
  }

  /**
   * Opens the serial port
   */
  private openPort(): void {
    try {
      rnsLog(`Opening Weave interface on ${this.port}...`, LogLevel.VERBOSE);

      // TODO: Detect USB driver type:
      // - FTDI (FT232/FT2232)
      // - SiLabs (CP2102/CP2104)
      // - CH34x (CH340/CH341)
      // - Android usbserial4a

      this.online = true;
      this.configureDevice();
    } catch (e) {
      rnsLog(`Error opening Weave interface: ${(e as Error).message}`, LogLevel.ERROR);
      this.online = false;
    }
  }

  /**
   * Configures the device
   */
  private configureDevice(): void {
    // TODO: Implement device discovery handshake
    // - Send discover frame
    // - Wait for device response
    // - Parse device info
    // - Configure endpoint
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
    if (!this.online || !this.serial) return;

    try {
      // Frame data with WDCL protocol
      const frameType = WDCL.WDCL_T_ENDPOINT_PKT;
      let frame = Buffer.concat([
        Buffer.from([frameType]),
        WDCL.escape(data)
      ]);

      // Add framing
      frame = Buffer.concat([
        Buffer.from([WDCL.FEND]),
        frame,
        Buffer.from([WDCL.FEND])
      ]);

      // TODO: Write to serial port
      this.txb += frame.length;
    } catch (e) {
      rnsLog(`Error transmitting via Weave: ${(e as Error).message}`, LogLevel.ERROR);
    }
  }

  /**
   * Main read loop
   */
  private readLoop(): void {
    try {
      let inFrame = false;
      let frameType = 0;
      let frameData = Buffer.alloc(0);
      let lastReadMs = Date.now();

      // TODO: Implement WDCL frame parsing
    } catch (e) {
      this.online = false;
      rnsLog(`Weave interface error: ${(e as Error).message}`, LogLevel.ERROR);
    }
  }

  /**
   * String representation
   */
  toString(): string {
    return `WeaveInterface[${this.name}:${this.port}]`;
  }
}
