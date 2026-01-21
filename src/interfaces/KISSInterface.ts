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

import { Interface, KISS } from './Interface';
import { rnsLog, LogLevel, sleep } from '../RNS';
import { ValidatedConfig } from '../ConfigSchema';
import { SerialConnection, SerialConfig, TCPConnection, TCPConfig, PhysicalConnection } from './PhysicalConnection';

/**
 * KISS interface for modem and TNC (Terminal Node Controller) devices.
 * 
 * This interface provides communication with KISS-compatible devices over serial or TCP.
 * KISS (Keep It Simple Stupid) is a simple framing protocol that sends raw data frames
 * with synchronization markers and byte-stuffing escape sequences.
 * 
 * Supports two carrier types:
 * - Serial: Direct serial port connection (USB, UART)
 * - TCP: Network connection to KISS device or software TNC
 * 
 * Features:
 * - Serial or TCP communication with configurable parameters
 * - KISS frame encoding and decoding
 * - Automatic bitrate adjustment based on frame timing
 * - Configurable datagram size (ifac_size)
 * - Support for various serial parameters (databits, parity, stopbits)
 * 
 * Configuration:
 * - carrier: "serial" or "tcp" (auto-detected if not specified)
 * - For serial: serialport (or port), speed, databits, parity, stopbits
 * - For TCP: host, port (default: 8001)
 * - ifac_size: Interface datagram size in bytes (optional)
 */
export class KISSInterface extends Interface {
  static readonly MAX_CHUNK = 32768;
  static readonly BITRATE_GUESS = 1200;
  static readonly DEFAULT_IFAC_SIZE = 8;
  static readonly DEFAULT_TCP_PORT = 8001;

  carrier: string;  // "serial" or "tcp"
  
  // Serial-specific properties
  serialport?: string;
  speed: number = 9600;
  databits: number = 8;
  parity: string = 'N';
  stopbits: number = 1;
  
  // TCP-specific properties
  host?: string;
  port?: string | number;
  
  timeout: number = 100;
  connection?: PhysicalConnection;
  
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
  frameTimeoutHandle?: NodeJS.Timeout;
  flowControlTimeoutHandle?: NodeJS.Timeout;
  beaconTimeoutHandle?: NodeJS.Timeout;
  reconnectTimeoutHandle?: NodeJS.Timeout;

  /**
   * Creates a KISSInterface instance
   * @param config Validated configuration object
   * @param panicOnInterfaceError Whether to panic on interface errors
   */
  constructor(config: ValidatedConfig, panicOnInterfaceError: boolean = false) {
    super();

    this.hwMtu = 564;
    this.name = config.name;
    
    // Detect carrier type
    this.carrier = this.detectCarrierType(config);
    
    // Store carrier-specific configuration
    if (this.carrier === 'serial') {
      this.serialport = config.serialport || config.port;
      this.speed = config.speed ?? 9600;
      this.databits = config.databits ?? 8;
      this.parity = config.parity ?? 'N';
      this.stopbits = config.stopbits ?? 1;
      
      if (!this.serialport) {
        throw new Error('Serial carrier requires serialport or port configuration');
      }
    } else { // tcp
      this.host = config.host || 'localhost';
      this.port = config.port ?? KISSInterface.DEFAULT_TCP_PORT;
      
      // Convert string port to number if needed
      if (typeof this.port === 'string') {
        const portNum = parseInt(this.port, 10);
        if (!isNaN(portNum)) {
          this.port = portNum;
        }
      }
      
      if (typeof this.port !== 'number') {
        throw new Error('TCP carrier requires numeric port configuration');
      }
    }
    
    this.online = false;
    this.panicOnInterfaceError = panicOnInterfaceError;
    this.beaconInterval = config.idInterval;
    this.beaconData = Buffer.from(config.idCallsign ?? '', 'utf-8');
    this.bitrate = KISSInterface.BITRATE_GUESS;

    this.flowControl = config.flowControl ?? false;
    this.interfaceReady = false;
    this.flowControlLocked = Date.now() / 1000;

    this.preamble = config.preamble ?? 350;
    this.txtail = config.txtail ?? 20;
    this.persistence = config.persistence ?? 64;
    this.slottime = config.slottime ?? 20;

    // Interface configuration
    this.IN = true;
    this.OUT = true;
    this.ifacSize = config.ifacSize ?? KISSInterface.DEFAULT_IFAC_SIZE;
  }
  
  /**
   * Detects carrier type from configuration
   * @param config Configuration object
   * @returns "serial" or "tcp"
   * @throws {Error} If configuration is ambiguous
   */
  private detectCarrierType(config: ValidatedConfig): string {
    // Explicit carrier specification
    if (config.carrier) {
      return config.carrier;
    }
    
    // Check for serial indicators
    const hasSerialIndicators = !!(config.serialport || config.speed || 
                                   config.databits || config.parity || config.stopbits);
    
    // Check for TCP indicators
    const hasTCPIndicators = !!config.host;
    
    // Check if port is numeric (TCP) or device path (serial)
    let portIsNumeric = false;
    let portIsDevicePath = false;
    if (config.port) {
      const portNum = parseInt(config.port, 10);
      portIsNumeric = !isNaN(portNum);
      portIsDevicePath = config.port.includes('/') || config.port.includes('COM');
    }
    
    // Detect ambiguous configurations
    if (hasSerialIndicators && hasTCPIndicators) {
      throw new Error(
        `Ambiguous configuration for interface ${config.name}: ` +
        `both serial options (serialport/speed/databits/parity/stopbits) and TCP options (host) are specified. ` +
        `Please specify 'carrier' explicitly as "serial" or "tcp".`
      );
    }
    
    if (portIsDevicePath && config.host) {
      throw new Error(
        `Ambiguous configuration for interface ${config.name}: ` +
        `port appears to be a device path but host is also specified. ` +
        `Please specify 'carrier' explicitly as "serial" or "tcp".`
      );
    }
    
    // Auto-detect from configuration
    if (hasSerialIndicators) {
      return 'serial';
    }
    
    if (hasTCPIndicators || portIsNumeric) {
      return 'tcp';
    }
    
    if (portIsDevicePath) {
      return 'serial';
    }
    
    // No clear indicators - require explicit carrier specification
    throw new Error(
      `Cannot auto-detect carrier type for interface ${config.name}. ` +
      `Please specify 'carrier' as "serial" or "tcp" in configuration.`
    );
  }

  /**
   * Initialize the interface after registration
   * @returns {Promise<void>}
   */
  async finalInit(): Promise<void> {
    try {
      await this.openPort();
    } catch (e) {
      rnsLog(`Could not initialize ${this.carrier} connection for interface ${this}: ${(e as Error).message}`, LogLevel.ERROR);
      throw e;
    }
  }

  /**
   * Opens the physical connection (serial or TCP) and sets up event handlers
   * @returns {Promise<void>}
   */
  async openPort(): Promise<void> {
    if (this.carrier === 'serial') {
      await this.openSerialConnection();
    } else {
      await this.openTCPConnection();
    }
  }
  
  /**
   * Opens a serial connection
   * @returns {Promise<void>}
   */
  private async openSerialConnection(): Promise<void> {
    rnsLog(`Opening serial port ${this.serialport}...`, LogLevel.VERBOSE);

    // Convert parity character to serialport format
    let parityValue: 'none' | 'even' | 'odd' = 'none';
    const parityChar = this.parity.toUpperCase();
    if (parityChar === 'E') {
      parityValue = 'even';
    } else if (parityChar === 'O') {
      parityValue = 'odd';
    }

    // Create SerialConnection if it doesn't exist
    if (!this.connection) {
      const serialConfig: SerialConfig = {
        path: this.serialport!,
        baudRate: this.speed,
        dataBits: this.databits as 5 | 6 | 7 | 8,
        parity: parityValue,
        stopBits: this.stopbits as 1 | 2
      };
      
      this.connection = new SerialConnection(serialConfig);
      this.setupConnectionHandlers();
    }

    try {
      // Open the connection
      await this.connection.open();
      
      rnsLog(`Serial port ${this.serialport} opened`, LogLevel.VERBOSE);
      this.reconnecting = false;
      
      // Configure the device
      await this.configureDevice();
    } catch (e) {
      rnsLog(`Error opening/configuring serial port: ${(e as Error).message}`, LogLevel.ERROR);
      this.online = false;
      throw e;
    }
  }
  
  /**
   * Opens a TCP connection
   * @returns {Promise<void>}
   */
  private async openTCPConnection(): Promise<void> {
    rnsLog(`Opening TCP connection to ${this.host}:${this.port}...`, LogLevel.VERBOSE);

    // Create TCPConnection if it doesn't exist
    if (!this.connection) {
      const tcpConfig: TCPConfig = {
        host: this.host!,
        port: this.port as number,
        timeout: 5000,
        keepAlive: true
      };
      
      this.connection = new TCPConnection(tcpConfig);
      this.setupConnectionHandlers();
    }

    try {
      // Open the connection
      await this.connection.open();
      
      rnsLog(`TCP connection to ${this.host}:${this.port} established`, LogLevel.VERBOSE);
      this.reconnecting = false;
      
      // Configure the device
      await this.configureDevice();
    } catch (e) {
      rnsLog(`Error opening/configuring TCP connection: ${(e as Error).message}`, LogLevel.ERROR);
      this.online = false;
      throw e;
    }
  }

  /**
   * Sets up event handlers for the PhysicalConnection
   * @returns {void}
   */
  private setupConnectionHandlers(): void {
    if (!this.connection) return;

    // Handle connection events
    this.connection.on('connect', () => {
      const desc = this.carrier === 'serial' ? this.serialport : `${this.host}:${this.port}`;
      rnsLog(`${this.carrier} connection ${desc} established`, LogLevel.VERBOSE);
    });

    this.connection.on('disconnect', () => {
      const desc = this.carrier === 'serial' ? this.serialport : `${this.host}:${this.port}`;
      rnsLog(`${this.carrier} connection ${desc} disconnected`, LogLevel.VERBOSE);
      this.online = false;
      if (!this.detached && !this.reconnecting) {
        this.reconnecting = true;
        this.reconnectPort();
      }
    });

    this.connection.on('error', (err) => {
      rnsLog(`${this.carrier} connection error: ${err.message}`, LogLevel.ERROR);
      this.online = false;
    });

    // Handle incoming data with KISS frame parsing
    let inFrame = false;
    let escape = false;
    let command = KISS.CMD_UNKNOWN;
    let dataBuffer = Buffer.alloc(0);

    const clearFrameTimeout = () => {
      if (this.frameTimeoutHandle) {
        clearTimeout(this.frameTimeoutHandle);
        this.frameTimeoutHandle = undefined;
      }
    };

    const startFrameTimeout = () => {
      clearFrameTimeout();
      this.frameTimeoutHandle = setTimeout(() => {
        if (dataBuffer.length > 0) {
          rnsLog('Clearing stale incomplete KISS frame', LogLevel.DEBUG);
          dataBuffer = Buffer.alloc(0);
          inFrame = false;
          command = KISS.CMD_UNKNOWN;
          escape = false;
        }
      }, this.timeout);
    };

    this.connection.on('data', (chunk: Buffer) => {
      try {
        // Start/reset timeout for incomplete frames
        if (dataBuffer.length > 0) {
          startFrameTimeout();
        }

        for (let i = 0; i < chunk.length; i++) {
          const byte = chunk[i];

          if (inFrame && byte === KISS.FEND) {
            // End of frame
            clearFrameTimeout();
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
            clearFrameTimeout();
            inFrame = true;
            command = KISS.CMD_UNKNOWN;
            dataBuffer = Buffer.alloc(0);
          } else if (inFrame && command === KISS.CMD_UNKNOWN) {
            // First byte after FEND is command
            command = byte;
            startFrameTimeout();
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
      } catch (e) {
        rnsLog(`Error in data handler: ${(e as Error).message}`, LogLevel.ERROR);
        this.online = false;
      }
    });
  }

  /**
   * Configures the KISS device
   * @returns {Promise<void>}
   */
  async configureDevice(): Promise<void> {
    // Allow time for interface to initialize before configuration
    await sleep(2);

    this.online = true;
    rnsLog(`Serial port ${this.port} is now open`, LogLevel.INFO);
    rnsLog('Configuring KISS interface parameters...', LogLevel.DEBUG);

    // Send KISS configuration commands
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

    const kissCommand = Buffer.from([KISS.FEND, KISS.CMD_TXDELAY, preambleValue, KISS.FEND]);

    if (this.connection?.isConnected()) {
      this.connection.write(kissCommand).catch(err => {
        rnsLog(`Could not configure KISS interface preamble to ${preambleMs}: ${err.message}`, LogLevel.ERROR);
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

    const kissCommand = Buffer.from([KISS.FEND, KISS.CMD_TXTAIL, txtailValue, KISS.FEND]);

    if (this.connection?.isConnected()) {
      this.connection.write(kissCommand).catch(err => {
        rnsLog(`Could not configure KISS interface TX tail to ${txtailMs}: ${err.message}`, LogLevel.ERROR);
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

    const kissCommand = Buffer.from([KISS.FEND, KISS.CMD_P, persistence, KISS.FEND]);

    if (this.connection?.isConnected()) {
      this.connection.write(kissCommand).catch(err => {
        rnsLog(`Could not configure KISS interface persistence to ${persistence}: ${err.message}`, LogLevel.ERROR);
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

    const kissCommand = Buffer.from([KISS.FEND, KISS.CMD_SLOTTIME, slottimeValue, KISS.FEND]);

    if (this.connection?.isConnected()) {
      this.connection.write(kissCommand).catch(err => {
        rnsLog(`Could not configure KISS interface slot time to ${slottimeMs}: ${err.message}`, LogLevel.ERROR);
      });
    }
  }

  /**
   * Sets flow control state
   * @param {boolean} flowControl - Whether to enable flow control
   * @returns {void}
   */
  setFlowControl(flowControl: boolean): void {
    const kissCommand = Buffer.from([KISS.FEND, KISS.CMD_READY, 0x01, KISS.FEND]);

    if (this.connection?.isConnected()) {
      this.connection.write(kissCommand).catch(err => {
        rnsLog(`Could not enable KISS interface flow control: ${err.message}`, LogLevel.ERROR);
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
    this.transport.inbound(data, this);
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
        
        // Set up flow control timeout
        if (this.flowControlTimeoutHandle) {
          clearTimeout(this.flowControlTimeoutHandle);
        }
        this.flowControlTimeoutHandle = setTimeout(() => {
          rnsLog(
            `Interface ${this} is unlocking flow control due to time-out. This should not happen. ` +
            `Your hardware might have missed a flow-control READY command, or maybe it does not support flow-control.`,
            LogLevel.WARNING
          );
          this.processQueue();
        }, this.flowControlTimeout * 1000);
      }

      let frameData = KISS.escape(data);
      const frame = Buffer.concat([
        Buffer.from([KISS.FEND, 0x00]),
        frameData,
        Buffer.from([KISS.FEND])
      ]);

      if (this.connection?.isConnected()) {
        this.connection.write(frame).catch(err => {
          rnsLog(`Error writing to serial port: ${err.message}`, LogLevel.ERROR);
          this.online = false;
        });
      }
      this.txb += datalen;

      if (data.equals(this.beaconData)) {
        // This was a beacon transmission, don't update firstTx
        this.firstTx = undefined;
      } else {
        if (this.firstTx === undefined) {
          this.firstTx = Date.now() / 1000;
          // Schedule first beacon after data transmission
          this.scheduleBeacon();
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
    // Clear flow control timeout since we're processing the queue
    if (this.flowControlTimeoutHandle) {
      clearTimeout(this.flowControlTimeoutHandle);
      this.flowControlTimeoutHandle = undefined;
    }

    if (this.packetQueue.length > 0) {
      const data = this.packetQueue.shift()!;
      this.interfaceReady = true;
      this.processOutgoing(data);
    } else {
      this.interfaceReady = true;
    }
  }

  /**
   * Schedules the next beacon transmission
   * @returns {void}
   */
  private scheduleBeacon(): void {
    if (this.beaconTimeoutHandle) {
      clearTimeout(this.beaconTimeoutHandle);
      this.beaconTimeoutHandle = undefined;
    }

    if (this.beaconInterval !== undefined && this.beaconData.length > 0) {
      this.beaconTimeoutHandle = setTimeout(() => {
        if (this.online) {
          rnsLog(
            `Interface ${this} is transmitting beacon data: ${this.beaconData.toString('utf-8')}`,
            LogLevel.DEBUG
          );

          // Pad to minimum length
          const frame = Buffer.alloc(Math.max(this.beaconData.length, 15));
          this.beaconData.copy(frame);
          this.processOutgoing(frame);

          // Schedule next beacon
          this.scheduleBeacon();
        }
      }, this.beaconInterval * 1000);
    }
  }

  /**
   * Attempts to reconnect the serial port
   * @returns {void}
   */
  private reconnectPort(): void {
    // Clear any existing reconnect timeout
    if (this.reconnectTimeoutHandle) {
      clearTimeout(this.reconnectTimeoutHandle);
      this.reconnectTimeoutHandle = undefined;
    }

    // Schedule reconnection attempt
    this.reconnectTimeoutHandle = setTimeout(() => {
      if (this.online || this.detached) {
        // Successfully reconnected or interface was detached
        return;
      }

      const desc = this.carrier === 'serial' ? this.serialport : `${this.host}:${this.port}`;
      rnsLog(
        `Attempting to reconnect ${this.carrier} connection ${desc} for ${this}...`,
        LogLevel.VERBOSE
      );

      this.openPort().catch(e => {
        rnsLog(
          `Error while reconnecting port: ${(e as Error).message}`,
          LogLevel.ERROR
        );
        // Try again after delay
        this.reconnectPort();
      });
    }, 5000);
  }

  /**
   * Checks if interface should apply ingress limiting
   * @returns {boolean} Always false for KISS interfaces
   */
  shouldIngressLimit(): boolean {
    return false;
  }

  /**
   * Detaches the interface and closes the serial port
   * @returns {void}
   */
  async detach(): Promise<void> {
    this.detached = true;
    this.online = false;
    this.reconnecting = false;
    
    // Clear all timeout handles
    if (this.frameTimeoutHandle) {
      clearTimeout(this.frameTimeoutHandle);
      this.frameTimeoutHandle = undefined;
    }
    if (this.flowControlTimeoutHandle) {
      clearTimeout(this.flowControlTimeoutHandle);
      this.flowControlTimeoutHandle = undefined;
    }
    if (this.beaconTimeoutHandle) {
      clearTimeout(this.beaconTimeoutHandle);
      this.beaconTimeoutHandle = undefined;
    }
    if (this.reconnectTimeoutHandle) {
      clearTimeout(this.reconnectTimeoutHandle);
      this.reconnectTimeoutHandle = undefined;
    }
    
    if (this.connection) {
      try {
        await this.connection.close();
        this.connection = undefined;
      } catch (e) {
        rnsLog(`Error closing ${this.carrier} connection during detach: ${(e as Error).message}`, LogLevel.ERROR);
      }
    }
  }

  /**
   * String representation of the interface
   * @returns {string}
   */
  toString(): string {
    return `KISSInterface[${this.name}]`;
  }
}
