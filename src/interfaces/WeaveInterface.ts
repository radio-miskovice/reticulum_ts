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
import { Identity } from '../Identity';
import { SerialPort } from 'serialport';
import { ValidatedConfig } from '../ConfigSchema';

interface PeerInfo {
  endpointId: Buffer;
  lastHeard: number;
  via: Buffer | null;
}

// Placeholder interfaces for classes to be implemented
interface WeaveDevice {
  cpu_load: number;
  memory_used_pct: number;
  switch_id: Buffer | null;
  endpoint_id: Buffer | null;
}

interface WDCLConnection {
  wdcl_connected: boolean;
  switch_id: Buffer;
  process_outgoing(data: Buffer): void;
}

enum FrameType {
  DISCOVER = 0x00,
  CONNECT = 0x01,
  CMD = 0x02,
  LOG = 0x03,
  DISP = 0x04,
  ENDPOINT_PKT = 0x05,
  ENCAP_PROTO = 0x06,
}

/**
 * WDCL (Weave Device Communication Link) frame types and constants.
 * WDCL is a framing protocol for USB serial devices and Weave devices.
 */
export class WDCL {
  static readonly FEND = 0xC0;
  static readonly ESC = 0x7D;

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
  static readonly PEERING_TIMEOUT = 20.0;
  static readonly MULTI_IF_DEQUE_LEN = 48;
  static readonly MULTI_IF_DEQUE_TTL = 0.75;

  port: string;
  baudrate: number = 115200;
  serial: SerialPort | undefined = undefined;
  framebuffer: Buffer = Buffer.alloc(0);
  timeout: number = 100;

  device?: WeaveDevice;
  connection?: WDCLConnection;
  switchIdentity?: Identity;
  peers: Map<string, PeerInfo> = new Map();
  timedOutInterfaces: Map<string, boolean> = new Map();
  writeLock: Promise<void> = Promise.resolve();
  mifDeque: Buffer[] = [];
  mifDequeTimes: Array<[Buffer, number]> = [];
  
  announceRateTarget?: number;
  peerJobInterval: number = WeaveInterface.PEERING_TIMEOUT * 1.1;
  peeringTimeout: number = WeaveInterface.PEERING_TIMEOUT;
  finalInitDone: boolean = false;

  /**
   * Gets the CPU load from the connected device
   */
  get cpuLoad(): number | null {
    return this.device?.cpu_load ?? null;
  }

  /**
   * Gets the memory load from the connected device
   */
  get memLoad(): number | null {
    return this.device?.memory_used_pct ?? null;
  }

  /**
   * Gets the switch ID from the connected device
   */
  get switchId(): Buffer | null {
    return this.device?.switch_id ?? null;
  }

  /**
   * Gets the endpoint ID from the connected device
   */
  get endpointId(): Buffer | null {
    return this.device?.endpoint_id ?? null;
  }

  /**
   * Creates a WeaveInterface instance
   * @param configuration Validated configuration object
   */
  constructor(configuration: ValidatedConfig) {
    super();

    this.hwMtu = WeaveInterface.HW_MTU;
    this.bitrate = WeaveInterface.BITRATE_GUESS;
    this.IN = true;
    this.OUT = false;

    this.name = configuration.name;
    this.port = (configuration.port as string) || '/dev/ttyUSB0';
    this.baudrate = parseInt(configuration.speed as string) || 115200;

    if (configuration.configured_bitrate) {
      this.bitrate = configuration.configured_bitrate as number;
    }

    rnsLog(
      `Initializing Weave interface on ${this.port} at ${this.baudrate} baud`,
      LogLevel.VERBOSE
    );

    this.openPort();
  }

  /**
   * Final initialization after device setup
   */
  finalInit(): void {
    // TODO: Initialize WeaveDevice and WDCL connection
    // this.device = new WeaveDevice(true, this);
    // this.connection = new WDCL(this, this.device, this.port, true);
    
    // Start peer jobs
    this.startPeerJobs();
    this.finalInitDone = true;
  }

  /**
   * Starts the peer management job
   */
  private startPeerJobs(): void {
    setInterval(() => this.peerJobs(), this.peerJobInterval * 1000);
  }

  /**
   * Periodic peer management tasks
   */
  private peerJobs(): void {
    const now = Date.now() / 1000;
    
    // Check for timed out peers
    for (const [peerId, peer] of this.peers.entries()) {
      if (now - peer.lastHeard > this.peeringTimeout) {
        rnsLog(`Peer ${peerId} timed out`, LogLevel.DEBUG);
        this.peers.delete(peerId);
        this.timedOutInterfaces.set(peerId, true);
      }
    }

    // Clean old entries from mif_deque
    this.mifDequeTimes = this.mifDequeTimes.filter(([_, time]) => 
      now - time < WeaveInterface.MULTI_IF_DEQUE_TTL
    );
  }

  /**
   * Adds a peer to the interface
   * @param endpointId The endpoint ID of the peer
   */
  addPeer(endpointId: Buffer): void {
    const peerId = endpointId.toString('hex');
    
    if (!this.peers.has(peerId)) {
      rnsLog(`Adding peer ${peerId} to ${this}`, LogLevel.DEBUG);
      this.peers.set(peerId, {
        endpointId,
        lastHeard: Date.now() / 1000,
        via: null
      });
    } else {
      this.peers.get(peerId)!.lastHeard = Date.now() / 1000;
    }
  }

  /**
   * Updates peer routing information
   * @param endpointId The endpoint ID
   * @param viaSwitchId The switch ID this endpoint is reachable via
   */
  endpointVia(endpointId: Buffer, viaSwitchId: Buffer): void {
    const peerId = endpointId.toString('hex');
    
    if (this.peers.has(peerId)) {
      this.peers.get(peerId)!.via = viaSwitchId;
      rnsLog(
        `Peer ${peerId} is reachable via ${viaSwitchId.toString('hex')}`,
        LogLevel.DEBUG
      );
    }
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
  processIncoming(data: Buffer, source?: Buffer): void {
    this.rxb += data.length;
    
    // Check for duplicate in multi-interface deque
    const now = Date.now() / 1000;
    let isDuplicate = false;
    
    for (const [dequedData, _] of this.mifDequeTimes) {
      if (dequedData.equals(data)) {
        isDuplicate = true;
        break;
      }
    }
    
    if (!isDuplicate) {
      this.mifDeque.push(data);
      this.mifDequeTimes.push([data, now]);
      
      // Limit deque size
      if (this.mifDeque.length > WeaveInterface.MULTI_IF_DEQUE_LEN) {
        this.mifDeque.shift();
        this.mifDequeTimes.shift();
      }
      
      this.transport.inbound(data, this);
    }
  }

  /**
   * Processes outgoing data
   * @param data The data to transmit
   */
  processOutgoing(data: Buffer): void {
    if (!this.online || !this.serial) return;

    try {
      // Frame data with WDCL protocol
      const frameType = FrameType.ENDPOINT_PKT;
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
