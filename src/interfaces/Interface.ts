/*
 * Reticulum License
 *
 * Copyright (c) 2016-2025 Mark Qvist
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * - The Software shall not be used in any kind of system which includes amongst
 *   its functions the ability to purposefully do harm to human beings.
 *
 * - The Software shall not be used, directly or indirectly, in the creation of
 *   an artificial intelligence, machine learning or language model training
 *   dataset, including but not limited to any use that contributes to the
 *   training or development of such a model or algorithm.
 *
 * - The above copyright notice and this permission notice shall be included in
 *   all copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */

// TypeScript implementation of the original Interface.py from Reticulum

import { EventEmitter } from 'events';
import * as Cryptography from '../Cryptography';
import { rnsLog, LogLevel } from '../RNS';
import { MTU, ANNOUNCE_CAP, QUEUED_ANNOUNCE_LIFE } from '../Constants';
import { Identity } from '../Identity';
import { BufferMap } from 'buffer-collections';

// Interface ingress control constants
const MAX_HELD_ANNOUNCES = 256; // Maximum amount of ingress limited announces to hold at any given time
const IC_NEW_TIME = 2 * 60 * 60; // How long a spawned interface is considered newly created (2 hours)
const IC_BURST_FREQ_NEW = 3.5; // Burst frequency for new interfaces
const IC_BURST_FREQ = 12; // Normal burst frequency
const IC_BURST_HOLD = 1 * 60; // Burst hold time in seconds
const IC_BURST_PENALTY = 5 * 60; // Burst penalty time in seconds
const IC_HELD_RELEASE_INTERVAL = 30; // Held announce release interval in seconds

/**
 * HDLC (High-Level Data Link Control) frame encoding/decoding utilities
 * 
 * Provides byte-stuffing protocol for framing data on serial and character-oriented
 * interfaces. HDLC uses special flag and escape sequences to delimit and protect
 * frame boundaries from data that might contain the same byte values.
 * 
 * Protocol specification:
 * - Frame delimiter (FLAG): 0x7E
 * - Escape character (ESC): 0x7D
 * - Escape mask: 0x20 (XOR with escaped byte)
 * 
 * When FLAG or ESC appears in data, it is replaced with ESC followed by
 * the original byte XORed with ESC_MASK.
 * 
 * @class
 */
export class HDLC {
  static readonly FLAG = 0x7E;
  static readonly ESC = 0x7D;
  static readonly ESC_MASK = 0x20;

  /**
   * Escape data according to HDLC framing rules
   * @param {Buffer} data - The data to escape
   * @returns {Buffer} Escaped data
   */
  static escape(data: Buffer): Buffer {
    const result: number[] = [];
    for (let i = 0; i < data.length; i++) {
      const byte = data[i];
      if (byte === HDLC.ESC) {
        result.push(HDLC.ESC, HDLC.ESC ^ HDLC.ESC_MASK);
      } else if (byte === HDLC.FLAG) {
        result.push(HDLC.ESC, HDLC.FLAG ^ HDLC.ESC_MASK);
      } else {
        result.push(byte);
      }
    }
    return Buffer.from(result);
  }

  /**
   * Unescape HDLC frame data
   * @param {Buffer} data - The escaped data
   * @returns {Buffer} Unescaped data
   */
  static unescape(data: Buffer): Buffer {
    const result: number[] = [];
    let i = 0;
    while (i < data.length) {
      if (data[i] === HDLC.ESC && i + 1 < data.length) {
        const nextByte = data[i + 1];
        if (nextByte === (HDLC.FLAG ^ HDLC.ESC_MASK)) {
          result.push(HDLC.FLAG);
          i += 2;
        } else if (nextByte === (HDLC.ESC ^ HDLC.ESC_MASK)) {
          result.push(HDLC.ESC);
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
 * Represents a queued announce packet waiting to be transmitted
 * @internal
 */
interface AnnounceQueueEntry {
  /** Destination hash for the announce */
  destination: Buffer;
  /** Timestamp when queued (seconds since epoch) */
  time: number;
  /** Number of hops the announce has traversed */
  hops: number;
  /** Timestamp when emitted (seconds since epoch) */
  emitted: number;
  /** Raw packet data */
  raw: Buffer;
}

/**
 * Represents an announce packet received from the network
 * Used for ingress control and announce processing
 * @internal
 */
interface AnnouncePacket {
  /** Hash of the destination announcing */
  destinationHash: Buffer;
  /** Number of hops the announce has traversed */
  hops: number;
  /** Raw packet data */
  raw: Buffer;
  /** Interface that received this announce */
  receivingInterface: Interface;
}

/**
 * Interface lifecycle states
 * Tracks the current initialization and operational state of an interface
 */
export enum InterfaceState {
  /** Constructor completed, interface object created */
  CREATED = 0,
  /** Async initialization in progress (e.g., opening serial port, connecting to TCP) */
  INITIALIZING = 1,
  /** Ready to send and receive packets */
  ONLINE = 2,
  /** Temporarily offline but may recover */
  OFFLINE = 3,
  /** Initialization failed, interface cannot be used */
  FAILED = 4
}

/**
 * Interface operation modes
 * Defines how an interface behaves in the network topology
 */
export enum IFMode {
  /** Full mesh interface - can route and relay packets */
  FULL = 0x01,
  /** Point-to-point connection between two nodes */
  POINT_TO_POINT = 0x02,
  /** Access point - provides network access to clients */
  ACCESS_POINT = 0x03,
  /** Roaming interface - mobile client that switches between access points */
  ROAMING = 0x04,
  /** Boundary interface - marks network boundaries */
  BOUNDARY = 0x05,
  /** Gateway interface - connects different networks */
  GATEWAY = 0x06
}

export enum PhysicalStats {
  NONE = 0x00,
  RSSI = 0x01,
  SNR = 0x02,
  NOISE_FLOOR = 0x04,
  Q = 0x08
}
/**
 * Base class for all Reticulum network interfaces
 * 
 * An Interface represents a communication channel for sending and receiving packets.
 * All concrete interface implementations (TCP, UDP, Serial, etc.) inherit from this class
 * and implement the required abstract methods.
 * 
 * Features:
 * - Ingress control to prevent network flooding
 * - Announce rate limiting and queuing
 * - Automatic MTU optimization based on bitrate
 * - Interface authentication (IFAC)
 * - Multi-interface deduplication support
 * 
 * @class
 */
/**
 * Base class for all Reticulum network interfaces
 * 
 * An Interface represents a communication channel for sending and receiving packets.
 * All concrete interface implementations (TCP, UDP, Serial, etc.) inherit from this class.
 * 
 * Extends EventEmitter to emit lifecycle and data events:
 * - 'ready': Interface is initialized and operational
 * - 'data': Incoming packet data received (payload: Buffer)
 * - 'error': Error occurred (payload: Error)
 * - 'offline': Interface went offline
 * 
 * Features:
 * - Event-driven architecture for decoupling from Transport
 * - Ingress control to prevent network flooding
 * - Announce rate limiting and queuing
 * - Automatic MTU optimization based on bitrate
 * - Interface authentication (IFAC)
 * - Multi-interface deduplication support
 * 
 * @class
 */
export class Interface extends EventEmitter {
  IN: boolean = false;
  OUT: boolean = false;
  FWD: boolean = false;
  RPT: boolean = false;
  receives: boolean = false;
  name?: string;

  // Which interface modes a Transport Node should actively discover paths for.
  static readonly DISCOVER_PATHS_FOR = [
    IFMode.ACCESS_POINT,
    IFMode.GATEWAY,
    IFMode.ROAMING,
  ];

  // How many samples to use for announce frequency calculations
  static readonly IA_FREQ_SAMPLES = 6;
  static readonly OA_FREQ_SAMPLES = 6;

  AUTOCONFIGURE_MTU: boolean = false;
  FIXED_MTU: boolean = false;

  rxb: number = 0;
  txb: number = 0;
  created: number;
  detached: boolean = false;
  online: boolean = false;
  state: InterfaceState = InterfaceState.CREATED;
  initializationError?: Error;
  bitrate: number = 62500;
  hwMtu: number = MTU; // use default MTU in base class to prevent `undefined` issues
  // the actual value will be set in subclasses

  parentInterface?: Interface;
  spawnedInterfaces?: Map<string, Interface>;
  tunnelId?: Buffer;
  ingressControl: boolean = true;
  icMaxHeldAnnounces: number = MAX_HELD_ANNOUNCES;
  icBurstHold: number = IC_BURST_HOLD;
  icBurstActive: boolean = false;
  icBurstActivated: number = 0;
  icHeldRelease: number = 0;
  icBurstFreqNew: number = IC_BURST_FREQ_NEW;
  icBurstFreq: number = IC_BURST_FREQ;
  icNewTime: number = IC_NEW_TIME;
  icBurstPenalty: number = IC_BURST_PENALTY;
  icHeldReleaseInterval: number = IC_HELD_RELEASE_INTERVAL;
  heldAnnounces: BufferMap<AnnouncePacket> = new BufferMap();

  iaFreqDeque: number[] = [];
  oaFreqDeque: number[] = [];

  announceQueue: AnnounceQueueEntry[] = [];
  announceCap: number = ANNOUNCE_CAP;
  announceAllowedAt: number = 0;

  // Interface mode
  mode?: IFMode;

  phyStats: number = PhysicalStats.NONE;
  rStatRssi?: number; // received signal strength indicator; used only when phyStats flag RSSI is set
  rStatSnr?: number; // signal-to-noise ratio; used only when phyStats flag SNR is set
  rNoiseFloor?: number; // noise floor level; used only when phyStats flag NOISE_FLOOR is set
  rStatQ?: number; // link quality; used only when phyStats flag Q is set  

  // Interface Access Control properties
  ifacSize?: number;
  ifacNetname?: string;
  ifacNetkey?: string;
  ifacKey?: Buffer;
  ifacIdentity?: Identity;
  ifacSignature?: Buffer;

  // Announce rate control
  announceRateTarget?: number;
  announceRateGrace?: number;
  announceRatePenalty?: number;

  // Interface-specific properties (used by some interface types)
  peers?: Map<string, any>; // TODO: determine specific value types!

  /**
   * Creates a new Interface instance
   * Interfaces are now independent EventEmitters that emit lifecycle and data events
   */
  constructor() {
    super(); // Initialize EventEmitter
    this.created = Date.now() / 1000;
  }

  /**
   * Get the number of connected clients for this interface
   * Server interfaces should override this to return actual client count
   * @returns {number} Number of connected clients (default: 0)
   */
  clientCount(): number {
    return 0;
  }

  /**
   * Get a cryptographic hash of this interface
   * @returns {Buffer} The interface hash
   */
  getHash(): Buffer {
    return Cryptography.fullHash(Buffer.from(this.toString(), "utf-8"));
  }

  /**
   * Determine if incoming announces should be ingress limited based on frequency
   * @returns {boolean} True if ingress limiting should be applied
   */
  shouldIngressLimit(): boolean {
    if (this.ingressControl) {
      const freqThreshold =
        this.age() < this.icNewTime ? this.icBurstFreqNew : this.icBurstFreq;
      const iaFreq = this.incomingAnnounceFrequency();

      if (this.icBurstActive) {
        if (
          iaFreq < freqThreshold &&
          Date.now() / 1000 > this.icBurstActivated + this.icBurstHold
        ) {
          this.icBurstActive = false;
          this.icHeldRelease = Date.now() / 1000 + this.icBurstPenalty;
        }
        return true;
      } else {
        if (iaFreq > freqThreshold) {
          this.icBurstActive = true;
          this.icBurstActivated = Date.now() / 1000;
          return true;
        } else {
          return false;
        }
      }
    } else {
      return false;
    }
  }

  /**
   * Automatically adjust MTU based on interface bitrate
   * @returns {void}
   */
  optimiseMtu(): void {
    if (this.AUTOCONFIGURE_MTU) {
      if (this.bitrate >= 1_000_000_000) {
        this.hwMtu = 524288;
      } else if (this.bitrate > 750_000_000) {
        this.hwMtu = 262144;
      } else if (this.bitrate > 400_000_000) {
        this.hwMtu = 131072;
      } else if (this.bitrate > 200_000_000) {
        this.hwMtu = 65536;
      } else if (this.bitrate > 100_000_000) {
        this.hwMtu = 32768;
      } else if (this.bitrate > 10_000_000) {
        this.hwMtu = 16384;
      } else if (this.bitrate > 5_000_000) {
        this.hwMtu = 8192;
      } else if (this.bitrate > 2_000_000) {
        this.hwMtu = 4096;
      } else if (this.bitrate > 1_000_000) {
        this.hwMtu = 2048;
      } else if (this.bitrate > 62_500) {
        this.hwMtu = 1024;
      }
    }
    rnsLog(
      `${this.toString()} hardware MTU set to ${this.hwMtu}`,
      LogLevel.DEBUG,
    );
  }

  /**
   * Get the age of this interface in seconds since creation
   * @returns {number} Age in seconds
   */
  age(): number {
    return Date.now() / 1000 - this.created;
  }

  /**
   * Hold an announce packet for later processing under ingress control
   * @param {AnnouncePacket} announcePacket - The announce packet to hold
   * @returns {void}
   */
  holdAnnounce(announcePacket: AnnouncePacket): void {
    if (this.heldAnnounces.has(announcePacket.destinationHash)) {
      this.heldAnnounces.set(announcePacket.destinationHash, announcePacket);
    } else if (this.heldAnnounces.size < this.icMaxHeldAnnounces) {
      this.heldAnnounces.set(announcePacket.destinationHash, announcePacket);
    }
  }

  /**
   * Process held announce packets when ingress limits allow
   * @returns {void}
   */
  processHeldAnnounces(): void {
    try {
      if (
        !this.shouldIngressLimit() &&
        this.heldAnnounces.size > 0 &&
        Date.now() / 1000 > this.icHeldRelease
      ) {
        const freqThreshold =
          this.age() < this.icNewTime ? this.icBurstFreqNew : this.icBurstFreq;
        const iaFreq = this.incomingAnnounceFrequency();

        if (iaFreq < freqThreshold) {
          let selectedAnnouncePacket: AnnouncePacket | undefined = undefined;
          // Use a large constant for PATHFINDER_M (avoid Transport dependency)
          let minHops = 128; // Transport.PATHFINDER_M equivalent

          for (const [, announcePacket] of this.heldAnnounces) {
            if (announcePacket.hops < minHops) {
              minHops = announcePacket.hops;
              selectedAnnouncePacket = announcePacket;
            }
          }

          if (selectedAnnouncePacket !== undefined) {
            rnsLog(
              `Releasing held announce packet ${selectedAnnouncePacket} from ${this}`,
              LogLevel.EXTREME,
            );
            this.icHeldRelease = Date.now() / 1000 + this.icHeldReleaseInterval;
            this.heldAnnounces.delete(selectedAnnouncePacket.destinationHash);

            setImmediate(() => {
              // Emit data event instead of calling transport.inbound directly
              this.emit("inbound", selectedAnnouncePacket!.raw);
            });
          }
        }
      }
    } catch (e) {
      rnsLog(
        `Error processing held announces: ${(e as Error).message}`,
        LogLevel.ERROR,
      );
    }
  }

  /**
   * Record that an announce was received for frequency tracking
   * @param {boolean} fromSpawned - Whether this came from a spawned interface
   * @returns {void}
   */
  receivedAnnounce(fromSpawned: boolean = false): void {
    this.iaFreqDeque.push(Date.now() / 1000);
    if (this.iaFreqDeque.length > Interface.IA_FREQ_SAMPLES) {
      this.iaFreqDeque.shift();
    }

    if (this.parentInterface != undefined) {
      this.parentInterface.receivedAnnounce(true);
    }
  }

  /**
   * Record that an announce was sent for frequency tracking
   * @param {boolean} fromSpawned - Whether this came from a spawned interface
   * @returns {void}
   */
  sentAnnounce(fromSpawned: boolean = false): void {
    this.oaFreqDeque.push(Date.now() / 1000);
    if (this.oaFreqDeque.length > Interface.OA_FREQ_SAMPLES) {
      this.oaFreqDeque.shift();
    }

    if (this.parentInterface !== undefined) {
      this.parentInterface.sentAnnounce(true);
    }
  }

  /**
   * Calculate the frequency of incoming announces (announces per second)
   * @returns {number} Frequency in announces per second
   */
  incomingAnnounceFrequency(): number {
    if (this.iaFreqDeque.length <= 1) {
      return 0;
    } else {
      const dqLen = this.iaFreqDeque.length;
      let deltaSum = 0;

      for (let i = 1; i < dqLen; i++) {
        deltaSum += this.iaFreqDeque[i] - this.iaFreqDeque[i - 1];
      }
      deltaSum += Date.now() / 1000 - this.iaFreqDeque[dqLen - 1];

      if (deltaSum === 0) {
        return 0;
      } else {
        return 1 / (deltaSum / dqLen);
      }
    }
  }

  /**
   * Calculate the frequency of outgoing announces (announces per second)
   * @returns {number} Frequency in announces per second
   */
  outgoingAnnounceFrequency(): number {
    if (this.oaFreqDeque.length <= 1) {
      return 0;
    } else {
      const dqLen = this.oaFreqDeque.length;
      let deltaSum = 0;

      for (let i = 1; i < dqLen; i++) {
        deltaSum += this.oaFreqDeque[i] - this.oaFreqDeque[i - 1];
      }
      deltaSum += Date.now() / 1000 - this.oaFreqDeque[dqLen - 1];

      if (deltaSum === 0) {
        return 0;
      } else {
        return 1 / (deltaSum / dqLen);
      }
    }
  }

  /**
   * Process the announce queue and transmit the next announce if allowed
   * @returns {void}
   */
  processAnnounceQueue(): void {
    try {
      const now = Date.now() / 1000;
      const stale: AnnounceQueueEntry[] = [];

      for (const a of this.announceQueue) {
        if (now > a.time + QUEUED_ANNOUNCE_LIFE) {
          stale.push(a);
        }
      }

      for (const s of stale) {
        const index = this.announceQueue.indexOf(s);
        if (index > -1) {
          this.announceQueue.splice(index, 1);
        }
      }

      if (this.announceQueue.length > 0) {
        const minHops = Math.min(...this.announceQueue.map((e) => e.hops));
        const entries = this.announceQueue
          .filter((e) => e.hops === minHops)
          .sort((a, b) => a.time - b.time);
        const selected = entries[0];

        const txTime = (selected.raw.length * 8) / this.bitrate;
        const waitTime = txTime / this.announceCap;
        this.announceAllowedAt = now + waitTime;

        this.processOutgoing(selected.raw);
        this.sentAnnounce();

        const index = this.announceQueue.indexOf(selected);
        if (index > -1) {
          this.announceQueue.splice(index, 1);
        }

        if (this.announceQueue.length > 0) {
          setTimeout(() => this.processAnnounceQueue(), waitTime * 1000);
        }
      }
    } catch (e) {
      this.announceQueue = [];
      rnsLog(
        `Error while processing announce queue on ${this}. The contained exception was: ${(e as Error).message}`,
        LogLevel.ERROR,
      );
      rnsLog(
        "The announce queue for this interface has been cleared.",
        LogLevel.ERROR,
      );
    }
  }

  /**
   * Async initialization pattern for interfaces requiring async setup.
   * Called after constructor to perform async operations like:
   * - Opening serial ports
   * - Establishing TCP connections
   * - Connecting to I2P routers
   * - BLE device pairing
   *
   * This method handles state transitions and error handling.
   * Subclasses should override performInitialization() instead.
   *
   * @returns Promise that resolves when initialization completes
   * @throws Error if initialization fails
   */
  async initialize(): Promise<void> {
    if (this.state !== InterfaceState.CREATED) {
      throw new Error(
        `Cannot initialize interface ${this.name} - current state: ${this.state}`,
      );
    }

    this.state = InterfaceState.INITIALIZING;

    try {
      await this.performInitialization();
      this.state = InterfaceState.ONLINE;
      this.online = true;
      rnsLog(
        `Interface ${this.name} initialized successfully`,
        LogLevel.VERBOSE,
      );
      this.emit("ready");
    } catch (e) {
      this.state = InterfaceState.FAILED;
      this.online = false;
      this.initializationError = e as Error;
      rnsLog(
        `Interface ${this.name} initialization failed: ${(e as Error).message}`,
        LogLevel.ERROR,
      );
      throw e;
    }
  }

  /**
   * Perform async initialization operations.
   * Override in subclasses that require async setup.
   * Default implementation is a no-op for synchronous interfaces.
   *
   * Examples:
   * - RNodeInterface: detectCarrierType(), openPort(), configureDevice()
   * - TCPClientInterface: connect to remote host
   * - I2PInterface: connect to I2P router
   *
   * @returns Promise that resolves when initialization completes
   * @protected
   */
  protected async performInitialization(): Promise<void> {
    // Default: no-op for synchronous interfaces (UDP, LocalInterface, etc.)
    // Override in subclasses that need async initialization
  }

  /**
   * Detach the interface (mark offline but don't destroy resources)
   * Override in subclasses as needed
   * @returns {void}
   */
  detach(): void {
    // Override in subclasses
  }

  /**
   * Transmit data through the interface
   * Must be implemented by subclasses
   * @param {Buffer} data - The data to transmit
   * @returns {void}
   */
  processOutgoing(data: Buffer): void {
    // Override in subclasses
    throw new Error("processOutgoing must be implemented by subclass");
  }

  /**
   * Get string representation of the interface
   * @returns {string} String representation (default: name or 'Interface')
   */
  toString(): string {
    return this.name || "Interface";
  }
}


/**
 * KISS (Keep It Simple, Stupid) protocol implementation
 * 
 * KISS is a protocol for communicating with TNCs (Terminal Node Controllers)
 * and other packet radio equipment. It provides a simple framing mechanism
 * for encapsulating data with special byte-stuffing for frame delimiters.
 * 
 * Protocol specification:
 * - Frame delimiter: 0xC0 (FEND)
 * - Escape character: 0xDB (FESC)
 * - Escaped FEND: 0xDC (TFEND)
 * - Escaped FESC: 0xDD (TFESC)
 * 
 * @class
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
   * @param {Buffer} data - The data to escape
   * @returns {Buffer} Escaped data
   */
  static escape(data: Buffer): Buffer {
    const result: number[] = [];
    for (let i = 0; i < data.length; i++) {
      const byte = data[i];
      if (byte === KISS.FESC) {
        result.push(KISS.FESC, KISS.TFESC);
      } else if (byte === KISS.FEND) {
        result.push(KISS.FESC, KISS.TFEND);
      } else {
        result.push(byte);
      }
    }
    return Buffer.from(result);
  }

  /**
   * Unescape KISS protocol data
   * @param {Buffer} data - The escaped data
   * @returns {Buffer} Unescaped data
   */
  static unescape(data: Buffer): Buffer {
    const result: number[] = [];
    let i = 0;
    while (i < data.length) {
      if (data[i] === KISS.FESC && i + 1 < data.length) {
        const nextByte = data[i + 1];
        if (nextByte === KISS.TFEND) {
          result.push(KISS.FEND);
          i += 2;
        } else if (nextByte === KISS.TFESC) {
          result.push(KISS.FESC);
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