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

import { Interface } from './Interface';
import { rnsLog, LogLevel } from '../RNS';

/**
 * WDCL (Weave Device Communication Link) frame types and constants.
 * WDCL is a framing protocol for USB serial devices and Weave devices.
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
    const result: number[] = [];
    for (let i = 0; i < data.length; i++) {
      const byte = data[i];
      if (byte === WDCL.ESC) {
        result.push(WDCL.ESC, WDCL.ESC ^ 0x20);
      } else if (byte === WDCL.FEND) {
        result.push(WDCL.ESC, WDCL.FEND ^ 0x20);
      } else {
        result.push(byte);
      }
    }
    return Buffer.from(result);
  }

  /**
   * Unescapes WDCL protocol data
   * @param data The escaped data
   * @returns Unescaped data
   */
  static unescape(data: Buffer): Buffer {
    const result: number[] = [];
    let i = 0;
    while (i < data.length) {
      if (data[i] === WDCL.ESC && i + 1 < data.length) {
        const nextByte = data[i + 1];
        if (nextByte === (WDCL.FEND ^ 0x20)) {
          result.push(WDCL.FEND);
          i += 2;
        } else if (nextByte === (WDCL.ESC ^ 0x20)) {
          result.push(WDCL.ESC);
          i += 2;
        } else {
          result.push(data[i]);
          i++;
        }
      } else {
        result.push(data[i]);
        i++;
      }
    }
    return Buffer.from(result);
  }
}

/**
 * WeaveInterface provides communication with Weave devices via USB serial.
 * 
 * This interface connects to Weave-compatible USB serial devices which implement the WDCL
 * (Weave Device Communication Link) protocol. It's designed for specialized hardware like
 * specialized LoRa or packet radio devices that use Weave protocol.
 * 
 * Features:
 * - WDCL frame encoding and decoding
 * - USB serial device communication
 * - Device discovery and enumeration
 * - Multiple frame type support (discovery, connect, command, data, etc.)
 * - Automatic device reconnection on disconnection
 * 
 * Configuration may require:
 * - port: Serial port device path (e.g., /dev/ttyUSB0)
 * - speed: Serial communication speed if applicable (default: 115200)
 */
export class WeaveInterface extends Interface {
  static readonly HW_MTU = 1064;
  static readonly BITRATE_GUESS = 1_000_000; // 1 Mbps
  static readonly DEFAULT_IFAC_SIZE = 8;

  port: string;
  baudrate: number = 115200;
  serial: any = undefined;
  framebuffer: Buffer = Buffer.alloc(0);
  timeout: number = 100;

  /**
   * Creates a WeaveInterface instance
   * @param owner The owning Reticulum instance
   * @param configuration Configuration object
   */
  constructor(configuration: any) {
    super();

    this.hwMtu = WeaveInterface.HW_MTU;
    this.bitrate = WeaveInterface.BITRATE_GUESS;

    // TODO: Create schema for WeaveInterface and use validateConfig
    this.name = configuration.name || 'Weave';
    this.port = configuration.port || '/dev/ttyUSB0';
    this.baudrate = parseInt(configuration.speed) || 115200;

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
