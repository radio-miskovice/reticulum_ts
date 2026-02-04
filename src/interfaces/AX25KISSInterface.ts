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

// TypeScript implementation of the original AX25KISSInterface.py from Reticulum

import { Interface } from './Interface';
import { PhysicalConnection, TCPConnection, TCPConfig, SerialConnection, SerialConfig } from './PhysicalConnection';
import { ValidatedConfig } from '../ConfigSchema';
import { rnsLog, LogLevel } from '../RNS';
import { MiddlewarePipeline } from './middleware/FramingMiddleware';
import { KISSTNCFraming } from './middleware/KISSTNCFraming';
import { AX25Protocol, AX25Packet } from './middleware/AX25Protocol';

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
  static readonly MAX_RECONNECT_ATTEMPTS = 100;

  /** The physical connection (Serial or TCP) */
  private connection?: PhysicalConnection;
  
  /** Middleware pipeline for KISS framing + AX.25 protocol */
  private pipeline: MiddlewarePipeline;
  
  /** Direct reference to KISS middleware for command access */
  private kissMiddleware: KISSTNCFraming;
  
  /** Type of physical carrier: 'tcp' or 'serial' */
  private carrierType: 'tcp' | 'serial';
  
  /** TCP hostname (for TCP carrier) */
  private host?: string;
  
  /** TCP port number (for TCP carrier) */
  private port?: number;
  
  /** Serial device path (for serial carrier) */
  private serialPort?: string;
  
  /** Serial baud rate (for serial carrier) */
  private serialSpeed?: number;
  
  /** Interface name */
  name: string;
  
  /** Source callsign (AX.25) */
  private srcCall: Buffer;
  
  /** Source SSID (0-15) */
  private srcSsid: number;
  
  /** Destination callsign (default: APZRNS) */
  private dstCall: Buffer;
  
  /** Destination SSID (0-15) */
  private dstSsid: number;
  
  /** Frame timeout in milliseconds */
  private timeout: number;
  
  /** Whether the interface is online */
  online: boolean = false;
  
  /** Estimated bit rate */
  bitrate: number;
  
  /** Queue for packets awaiting transmission */
  private packetQueue: Buffer[] = [];
  
  /** Whether flow control is enabled */
  private flowControl: boolean;
  
  /** Whether the interface is ready to send */
  private interfaceReady: boolean = false;
  
  /** Flow control timeout in seconds */
  private flowControlTimeout: number = 5;
  
  /** Timestamp when flow control was locked */
  private flowControlLocked: number;
  
  /** Transmit preamble time */
  private preamble: number;
  
  /** Transmit tail time */
  private txtail: number;
  
  /** Carrier sense persistence */
  private persistence: number;
  
  /** Slot time (inter-frame delay) */
  private slottime: number;
  
  /** Whether event handlers have been set up */
  private handlersSetup: boolean = false;
  
  /** Reconnection attempt counter */
  private reconnectAttempts: number = 0;
  
  /** Whether reconnection is in progress */
  private reconnecting: boolean = false;
  
  /** Timeout handle for reconnection attempts */
  private reconnectionTimeout?: NodeJS.Timeout;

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
    
    // Initialize middleware pipeline: KISS framing + AX.25 protocol
    this.kissMiddleware = new KISSTNCFraming();
    const ax25Protocol = new AX25Protocol();
    this.pipeline = new MiddlewarePipeline();
    this.pipeline.add(this.kissMiddleware);
    this.pipeline.add(ax25Protocol);

    if (this.srcCall.length < 3 || this.srcCall.length > 6) {
      throw new Error(`Invalid callsign for ${this.toString()}`);
    }

    if (this.srcSsid < 0 || this.srcSsid > 15) {
      throw new Error(`Invalid SSID for ${this.toString()}`);
    }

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
   * Perform async initialization by opening connection
   * @returns {Promise<void>}
   * @override
   * @protected
   */
  protected async performInitialization(): Promise<void> {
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

    // Remove any existing handlers to prevent duplicates
    if (this.handlersSetup) {
      this.connection.removeAllListeners();
    }
    this.handlersSetup = true;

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
    await new Promise(resolve => setTimeout(resolve, 10));
    
    await this.setTxTail(this.txtail);
    await new Promise(resolve => setTimeout(resolve, 10));
    
    await this.setPersistence(this.persistence);
    await new Promise(resolve => setTimeout(resolve, 10));
    
    await this.setSlotTime(this.slottime);
    await new Promise(resolve => setTimeout(resolve, 10));
    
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
    const kissCommand = this.kissMiddleware.setTXDelay(preambleValue);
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

    const kissCommand = this.kissMiddleware.setTXTail(txtailValue);
    await this.writeConnection(kissCommand);
  }

  /**
   * Set the carrier sense persistence parameter on the TNC
   * @param {number} persistence - Persistence value (0-255)
   * @returns {Promise<void>}
   */
  private async setPersistence(persistence: number): Promise<void> {
    const persistenceValue = Math.max(0, Math.min(255, persistence));
    const kissCommand = this.kissMiddleware.setPersistence(persistenceValue);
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

    const kissCommand = this.kissMiddleware.setSlotTime(slottimeValue);
    await this.writeConnection(kissCommand);
  }

  /**
   * Configure flow control on the TNC
   * @param {boolean} flowControl - Whether to enable flow control
   * @returns {Promise<void>}
   */
  private async setFlowControl(flowControl: boolean): Promise<void> {
    // Flow control uses a simple command - not in standard TNC framing
    const kissCommand = Buffer.from([0xC0, 0x0F, 0x01, 0xC0]); // FEND + CMD_READY + value + FEND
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
    // Data already decoded by middleware pipeline
    this.rxb += data.length;
    this.emit('inbound', data);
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

      // Create AX.25 packet structure
      const packet: AX25Packet = {
        destination: {
          callsign: this.dstCall.toString('ascii'),
          ssid: this.dstSsid
        },
        source: {
          callsign: this.srcCall.toString('ascii'),
          ssid: this.srcSsid
        },
        digipeaters: [],
        control: 0x03, // UI frame
        pid: 0xF0,     // No layer 3
        info: data
      };
      
      // Encode through middleware pipeline (AX.25 -> KISS framing)
      // Pipeline will handle AX.25 encoding then KISS framing
      const ax25Protocol = new AX25Protocol();
      const ax25Frame = ax25Protocol.encode(packet);
      const kissFrame = this.kissMiddleware.encode(ax25Frame);

      this.connection?.write(kissFrame).catch(e => {
        rnsLog(`Error writing to ${this.toString()}: ${(e as Error).message}`, LogLevel.ERROR);
        this.online = false;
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
  private escapeKissData(data: Buffer): Buffer {
    const result: number[] = [];
    for (const byte of data) {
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
    try {
      // Decode KISS frames first
      const kissFrames = this.kissMiddleware.decode(chunk);
      
      // Then decode AX.25 from each KISS frame
      const ax25Protocol = new AX25Protocol();
      for (const kissFrame of kissFrames) {
        try {
          const ax25Packet = ax25Protocol.decode(kissFrame);
          if (ax25Packet) {
            this.processIncoming(ax25Packet.info);
          }
        } catch (e) {
          // Frame might not be valid AX.25, skip it
          rnsLog(`Invalid AX.25 frame: ${(e as Error).message}`, LogLevel.DEBUG);
        }
      }
    } catch (e) {
      rnsLog(`Error processing KISS data: ${(e as Error).message}`, LogLevel.ERROR);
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
   * Attempt to reconnect the connection
   * @returns {Promise<void>}
   */
  private async reconnect(): Promise<void> {
    // Initialize attempt counter on first call
    if (!this.reconnectAttempts) {
      this.reconnectAttempts = 0;
    }
    
    this.reconnectAttempts++;
    rnsLog(`Attempting to reconnect ${this.toString()} (attempt ${this.reconnectAttempts}/${AX25KISSInterface.MAX_RECONNECT_ATTEMPTS})...`, LogLevel.INFO);
    
    try {
      if (this.connection) {
        await this.connection.open();
        await this.configureDevice();
        this.reconnectAttempts = 0; // Reset on success
        rnsLog(`Reconnected ${this.toString()}`, LogLevel.INFO);
      } else {
        await this.openConnection();
      }
    } catch (e) {
      rnsLog(`Error while reconnecting ${this.toString()}: ${(e as Error).message}`, LogLevel.DEBUG);
      
      // Schedule next reconnection attempt if not online and haven't exceeded max attempts
      if (!this.online && this.reconnectAttempts < AX25KISSInterface.MAX_RECONNECT_ATTEMPTS) {
        this.reconnectionTimeout = setTimeout(() => {
          this.reconnect();
        }, 5000);
      } else if (this.reconnectAttempts >= AX25KISSInterface.MAX_RECONNECT_ATTEMPTS) {
        rnsLog(`Maximum reconnection attempts (${AX25KISSInterface.MAX_RECONNECT_ATTEMPTS}) reached for ${this.toString()}`, LogLevel.ERROR);
      }
    }
  }

  /**
   * Detaches the interface and closes the connection
   * @returns {Promise<void>}
   */
  async detach(): Promise<void> {
    this.online = false;
    this.interfaceReady = false;
    this.reconnecting = false;

    // Clear reconnection timeout
    if (this.reconnectionTimeout) {
      clearTimeout(this.reconnectionTimeout);
      this.reconnectionTimeout = undefined;
    }

    if (this.connection) {
      try {
        rnsLog(`Detaching ${this}`, LogLevel.DEBUG);
        
        // Remove all event handlers before closing
        if (this.handlersSetup) {
          this.connection.removeAllListeners();
          this.handlersSetup = false;
        }
        
        // Close with 5 second timeout
        await Promise.race([
          this.connection.close(),
          new Promise((_, reject) => 
            setTimeout(() => reject(new Error('Detach timeout')), 5000)
          )
        ]).catch(e => {
          rnsLog(`Error while closing connection for ${this}: ${(e as Error).message}`, LogLevel.DEBUG);
        });
        
        this.connection = undefined;
      } catch (e) {
        rnsLog(`Error while closing connection for ${this}: ${(e as Error).message}`, LogLevel.DEBUG);
      }
    }
    
    // Clear any queued packets
    this.packetQueue = [];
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