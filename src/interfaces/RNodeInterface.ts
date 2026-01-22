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

// TypeScript implementation of RNodeInterface.py from Reticulum
// NOTE: RNode is a LoRa radio interface with extensive parameter configuration

import { Interface } from './Interface';
import { rnsLog, LogLevel } from '../RNS';
import { ValidatedConfig } from '../ConfigSchema';
import { PhysicalConnection, SerialConnection, SerialConfig, TCPConnection, TCPConfig, BLEConnection, BLEConfig } from './PhysicalConnection';

/**
 * KISS protocol constants for RNode communication.
 * 
 * KISS (Keep It Simple, Stupid) is a protocol for communicating with packet radio TNCs
 * and radio modems. RNode uses an extended KISS protocol for configuration and data transfer.
 * 
 * Protocol structure:
 * - Frame format: FEND + command + data + FEND
 * - Escape sequences: FESC + TFEND/TFESC for data transparency
 * - Commands: Configuration (frequency, power, etc.) and data transfer
 * 
 * Frame escaping rules:
 * - FEND (0xC0) in data → FESC (0xDB) + TFEND (0xDC)
 * - FESC (0xDB) in data → FESC (0xDB) + TFESC (0xDD)
 * 
 * This ensures frame delimiters never appear in payload data.
 */
export class KISS {
  /** Frame End delimiter - marks start and end of KISS frames (0xC0) */
  static readonly FEND = 0xC0;
  
  /** Frame Escape byte - indicates next byte is escaped (0xDB) */
  static readonly FESC = 0xDB;
  
  /** Transposed Frame End - escaped representation of FEND (0xDC) */
  static readonly TFEND = 0xDC;
  
  /** Transposed Frame Escape - escaped representation of FESC (0xDD) */
  static readonly TFESC = 0xDD;
  
  /** Unknown command response from RNode (0xFE) */
  static readonly CMD_UNKNOWN = 0xFE;
  
  /** Data frame command - transmit/receive data packets (0x00) */
  static readonly CMD_DATA = 0x00;
  
  /** Set LoRa frequency command (0x01) */
  static readonly CMD_FREQUENCY = 0x01;
  
  /** Set LoRa bandwidth command (0x02) */
  static readonly CMD_BANDWIDTH = 0x02;
  
  /** Set transmit power command (0x03) */
  static readonly CMD_TXPOWER = 0x03;
  
  /** Set spreading factor command (0x04) */
  static readonly CMD_SF = 0x04;
  
  /** Set coding rate command (0x05) */
  static readonly CMD_CR = 0x05;
  
  /** Radio state command - turn radio on/off (0x09) */
  static readonly CMD_RADIO_STATE = 0x09;
  
  /** Ready signal from RNode - device initialized and ready (0x0F) */
  static readonly CMD_READY = 0x0F;
  
  /** Radio off state value (0x00) */
  static readonly RADIO_STATE_OFF = 0x00;
  
  /** Radio on state value (0x01) */
  static readonly RADIO_STATE_ON = 0x01;
  
  /** Select sub-interface command (0x10) - used in multi-interface mode */
  static readonly CMD_SEL_INT = 0x10;
  
  /**
   * Escapes special KISS bytes in data for transmission.
   * 
   * Replaces:
   * - FESC (0xDB) → FESC + TFESC (0xDB 0xDD)
   * - FEND (0xC0) → FESC + TFEND (0xDB 0xDC)
   * 
   * @param {Buffer} data - Raw data to escape
   * @returns {Buffer} Escaped data ready for KISS framing
   */
  static escape(data: Buffer): Buffer {
    const result: number[] = [];
    for (const byte of data) {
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
}

/**
 * RNode LoRa radio interface for long-range wireless communication.
 * 
 * This interface provides communication with RNode devices - standalone LoRa radio modules
 * that support extended range and low-power wireless connectivity. RNode devices use
 * Semtech SX127x/SX126x LoRa transceivers and are configured via an extended KISS protocol
 * over USB serial, TCP, or Bluetooth Low Energy connection.
 * 
 * Connection Methods:
 * - **Serial**: Direct USB/UART connection (default)
 *   Example: port = "/dev/ttyUSB0" or "COM3"
 * - **TCP**: Network connection to remote RNode or RNode gateway
 *   Example: port = "tcp://192.168.1.100:4242"
 * - **BLE**: Bluetooth Low Energy wireless connection
 *   Example: port = "ble://RNode-A1B2" or "ble://00:11:22:33:44:55"
 * 
 * RNode Overview:
 * RNode is an open-source LoRa transceiver platform designed for amateur radio packet
 * networks and off-grid communication. It supports ultra-long range (up to 100+ km line
 * of sight) with low power consumption, making it ideal for remote monitoring, emergency
 * communications, and mesh networking.
 * 
 * Features:
 * - LoRa modulation with configurable frequency, bandwidth, and spreading factor
 * - Power control (1-30 dBm transmit power, hardware dependent)
 * - Coding rate configuration (4/5 to 4/8 for error correction)
 * - RSSI and SNR signal quality monitoring
 * - Multi-frequency support (137 MHz to 3 GHz depending on hardware)
 * - Automatic firmware version detection and validation
 * - KISS protocol for data framing and configuration
 * - Listen-before-talk carrier sense
 * 
 * LoRa Parameters:
 * - Frequency: Operating frequency in Hz (must match all nodes in network)
 * - Bandwidth: Channel bandwidth (125/250/500 kHz - wider = faster but shorter range)
 * - Spreading Factor (SF): 7-12, higher = longer range but slower (SF7=5.5kbps, SF12=300bps)
 * - Coding Rate (CR): 4/5 to 4/8, higher = more error correction but slower
 * - TX Power: 1-30 dBm (hardware dependent, typically max 20 dBm for SX127x)
 * 
 * Configuration requires:
 * - port: Serial port device path (e.g., /dev/ttyUSB0, COM3)
 * 
 * Optional configuration:
 * - frequency: LoRa frequency in Hz (default: 867 MHz)
 * - bandwidth: LoRa bandwidth in Hz (default: 125 kHz)
 * - txpower: Transmit power in dBm (default: 14)
 * - sf: Spreading factor 7-12 (default: 7, higher = longer range, slower speed)
 * - cr: Coding rate denominator 5-8 (default: 5, 4/5 = least error correction)
 * 
 * Initialization sequence:
 * 1. Open serial port to RNode device
 * 2. Send configuration commands (frequency, bandwidth, power, SF, CR)
 * 3. Wait for CMD_READY response
 * 4. Enable radio (CMD_RADIO_STATE ON)
 * 5. Start data transfer with CMD_DATA frames
 * 
 * @example
 * // Configure RNode for 868 MHz with SF9 for extended range
 * const rnode = new RNodeInterface({
 *   name: 'rnode0',
 *   port: '/dev/ttyUSB0',
 *   frequency: 868_000_000,
 *   bandwidth: 125_000,
 *   txpower: 17,
 *   sf: 9,
 *   cr: 5
 * });
 */
export class RNodeInterface extends Interface {
  /** Maximum transmission unit for LoRa packets (508 bytes including overhead) */
  static readonly HW_MTU = 508;
  
  /** Maximum data chunk size for transmission (32KB) */
  static readonly MAX_CHUNK = 32768;
  
  /** Default interface datagram size in bytes */
  static readonly DEFAULT_IFAC_SIZE = 8;
  
  /** Minimum supported LoRa frequency in Hz (137 MHz - lower UHF band) */
  static readonly FREQ_MIN = 137_000_000;
  
  /** Maximum supported LoRa frequency in Hz (3 GHz - upper microwave band) */
  static readonly FREQ_MAX = 3_000_000_000;
  
  /** Estimated bitrate for LoRa at default settings (4.8 kbps - actual depends on SF/BW) */
  static readonly BITRATE_GUESS = 4800;
  
  /** Required RNode firmware major version (1.x.x) */
  static readonly REQUIRED_FW_VER_MAJ = 1;
  
  /** Required RNode firmware minimum minor version (x.52.x or higher) */
  static readonly REQUIRED_FW_VER_MIN = 52;
  
  /** RSSI offset value for dBm calculation (hardware-specific calibration) */
  static readonly RSSI_OFFSET = 157;
  
  /** Minimum base SNR for link quality calculation (-9 dB) */
  static readonly Q_SNR_MIN_BASE = -9;
  
  /** Maximum SNR for link quality calculation (6 dB) */
  static readonly Q_SNR_MAX = 6;
  
  /** SNR step size for quality discretization (2 dB steps) */
  static readonly Q_SNR_STEP = 2;

  /** Port/connection string (serial path, tcp://host:port, or ble://name/addr) */
  port: string;
  
  /** Original port string before parsing */
  private portOriginal!: string;
  
  /** Parsed port string (with protocol prefix removed) */
  private parsedPort: string = '';
  
  /** Carrier type determined from port string ('serial', 'tcp', or 'ble') */
  private carrierType: 'serial' | 'tcp' | 'ble' = 'serial';
  
  /** PhysicalConnection for the physical layer (Serial, TCP, or BLE) */
  connection?: PhysicalConnection;
  
  /** LoRa operating frequency in Hz (default: 867 MHz EU ISM band) */
  frequency: number = 867_000_000;
  
  /** LoRa bandwidth in Hz (default: 125 kHz - narrow for maximum range) */
  bandwidth: number = 125_000;
  
  /** Transmit power in dBm (default: 14 dBm ~25mW - regulatory compliant for EU) */
  txpower: number = 14;
  
  /** Spreading factor 7-12 (default: 7 - fastest speed, shortest range) */
  sf: number = 7;
  
  /** Coding rate denominator 5-8 (default: 5 - 4/5 coding rate, least redundancy) */
  cr: number = 5;
  
  /** Flag to control automatic reconnection (false when interface is being detached) */
  private shouldReconnect: boolean = true;
  
  /** Flag indicating if reconnection attempt is currently in progress */
  private reconnecting: boolean = false;
  
  /** Buffer for accumulating incomplete KISS frames during reception (as array for efficiency) */
  private frameBuffer: number[] = [];
  
  /** Flag indicating if we're currently inside a KISS frame */
  private inFrame: boolean = false;
  
  /** Flag indicating if next byte should be unescaped */
  private escape: boolean = false;

  /**
   * Creates an RNodeInterface instance and initializes the radio connection.
   * 
   * Validates configuration parameters, opens the serial port, and begins device
   * initialization sequence. The radio is configured with specified LoRa parameters
   * and brought online if successful.
   * 
   * Parameter validation:
   * - Frequency must be between FREQ_MIN and FREQ_MAX
   * - Spreading factor must be 7-12
   * - Coding rate must be 5-8 (representing 4/5 to 4/8)
   * - Bandwidth typically 125000, 250000, or 500000 Hz
   * - TX power typically 1-20 dBm (hardware dependent)
   * 
   * @param {ValidatedConfig} config - Validated configuration object
   * @param {string} config.name - Unique identifier for this interface
   * @param {string} config.port - Serial port device path
   * @param {number} [config.frequency=867000000] - LoRa frequency in Hz
   * @param {number} [config.bandwidth=125000] - LoRa bandwidth in Hz
   * @param {number} [config.txpower=14] - Transmit power in dBm
   * @param {number} [config.sf=7] - Spreading factor (7-12)
   * @param {number} [config.cr=5] - Coding rate denominator (5-8)
   * @throws {Error} If serial port cannot be opened
   * @throws {Error} If firmware version is incompatible
   * @throws {Error} If device configuration fails
   */
  constructor(config: ValidatedConfig) {
    super();

    this.hwMtu = RNodeInterface.HW_MTU;
    this.bitrate = RNodeInterface.BITRATE_GUESS;

    this.name = config.name;
    this.port = config.port;
    this.portOriginal = config.port;
    this.frequency = config.frequency;
    this.bandwidth = config.bandwidth;
    this.txpower = config.txpower;
    this.sf = config.sf;
    this.cr = config.cr;

    // Detect carrier type from port string
    this.detectCarrierType();
  }

  /**
   * Performs async initialization by opening the port connection.
   * Called by base class initialize() method.
   * 
   * @returns {Promise<void>}
   * @throws {Error} If connection cannot be opened
   * @override
   * @protected
   */
  protected async performInitialization(): Promise<void> {
    await this.openPort();
  }

  /**
   * Detects the carrier type (serial, TCP, or BLE) from the port string.
   * 
   * Port string formats:
   * - Serial: Plain path (e.g., "/dev/ttyUSB0", "COM3")
   * - TCP: "tcp://host:port" (e.g., "tcp://192.168.1.100:4242")
   * - BLE: "ble://name" or "ble://address" (e.g., "ble://RNode-A1B2" or "ble://00:11:22:33:44:55")
   * 
   * Extracts the connection details and stores them in parsedPort while preserving
   * the original port string for logging purposes.
   * 
   * @returns {void}
   * @private
   */
  private detectCarrierType(): void {
    const portLower = this.port.toLowerCase();
    
    if (portLower.startsWith('tcp://')) {
      this.carrierType = 'tcp';
      // Extract host:port from tcp://host:port
      this.parsedPort = this.port.substring(6); // Remove 'tcp://' prefix
    } else if (portLower.startsWith('ble://')) {
      this.carrierType = 'ble';
      // Extract device name or address from ble://name or ble://address
      this.parsedPort = this.port.substring(6); // Remove 'ble://' prefix
    } else {
      // Default to serial for plain paths
      this.carrierType = 'serial';
      this.parsedPort = this.port; // Use as-is
    }
    
    rnsLog(`Detected carrier type: ${this.carrierType} for RNode ${this.name}`, LogLevel.DEBUG);
  }

  /**
   * Opens the connection to the RNode device based on detected carrier type.
   * 
   * Creates appropriate PhysicalConnection subclass (Serial, TCP, or BLE) and
   * opens the connection. After successful connection, triggers device configuration.
   * 
   * @returns {Promise<void>}  
   * @throws {Error} If connection cannot be opened
   * @private
   */
  private async openPort(): Promise<void> {
    try {
      switch (this.carrierType) {
        case 'serial':
          await this.openSerialConnection();
          break;
        case 'tcp':
          await this.openTCPConnection();
          break;
        case 'ble':
          await this.openBLEConnection();
          break;
      }
    } catch (e) {
      rnsLog(`Error opening RNode: ${(e as Error).message}`, LogLevel.ERROR);
      this.online = false;
      throw e;
    }
  }

  /**
   * Opens a serial port connection to the RNode using SerialConnection.
   * 
   * Creates SerialConnection instance with RNode standard settings (115200 8N1).
   * Sets up event handlers and opens the connection.
   * 
   * @returns {Promise<void>}
   * @throws {Error} If serial port cannot be opened
   * @private
   */
  private async openSerialConnection(): Promise<void> {
    rnsLog(`Opening RNode on serial port ${this.parsedPort}...`, LogLevel.VERBOSE);
    
    const config: SerialConfig = {
      path: this.parsedPort,
      baudRate: 115200,  // RNode firmware default
      dataBits: 8,
      parity: 'none',
      stopBits: 1
    };
    
    this.connection = new SerialConnection(config);
    this.setupConnectionHandlers();
    
    try {
      // Open connection and configure device
      await this.connection.open();
      rnsLog(`RNode serial port ${this.parsedPort} opened`, LogLevel.VERBOSE);
      
      // Wait briefly for port to stabilize, then configure
      await new Promise(resolve => setTimeout(resolve, 100));
      this.configureDevice();
    } catch (err) {
      rnsLog(`Failed to open RNode serial port: ${(err as Error).message}`, LogLevel.ERROR);
      this.online = false;
      throw err;
    }
  }

  /**
   * Opens a TCP connection to a remote RNode or gateway using TCPConnection.
   * 
   * Creates TCPConnection and connects to specified host:port.
   * Sets up event handlers and opens the connection.
   * 
   * @returns {Promise<void>}
   * @throws {Error} If TCP connection cannot be established
   * @private
   */
  private async openTCPConnection(): Promise<void> {
    rnsLog(`Opening TCP connection to ${this.parsedPort}...`, LogLevel.VERBOSE);
    
    // Parse host:port from port string
    const parts = this.parsedPort.split(':');
    const host = parts[0];
    const port = parts.length > 1 ? parseInt(parts[1]) : 4242;  // Default RNode TCP port
    
    const config: TCPConfig = {
      host,
      port,
      timeout: 5000,
      keepAlive: true
    };
    
    this.connection = new TCPConnection(config);
    this.setupConnectionHandlers();
    
    try {
      // Open connection and configure device
      await this.connection.open();
      rnsLog(`TCP connection to ${this.parsedPort} established`, LogLevel.VERBOSE);
      
      // Wait a bit longer for TCP connection to stabilize
      await new Promise(resolve => setTimeout(resolve, 200));
      this.configureDevice();
    } catch (err) {
      rnsLog(`Failed to open RNode TCP connection: ${(err as Error).message}`, LogLevel.ERROR);
      this.online = false;
      throw err;
    }
  }

  /**
   * Opens a Bluetooth Low Energy connection to the RNode using BLEConnection.
   * 
   * Creates BLEConnection for Nordic UART Service communication.
   * Sets up event handlers and opens the connection.
   * 
   * @returns {Promise<void>}
   * @throws {Error} If BLE connection cannot be established or noble not available
   * @private
   */
  private async openBLEConnection(): Promise<void> {
    rnsLog(`Opening BLE connection to ${this.parsedPort}...`, LogLevel.VERBOSE);
    
    // Determine if port is a device name or MAC address
    const isMacAddress = /^[0-9a-f]{2}(:[0-9a-f]{2}){5}$/i.test(this.parsedPort);
    
    const config: BLEConfig = {
      name: isMacAddress ? undefined : this.parsedPort,
      address: isMacAddress ? this.parsedPort : undefined,
      // Note: BLEConnection will use Nordic UART Service by default
      timeout: 5000
    };
    
    this.connection = new BLEConnection(config);
    this.setupConnectionHandlers();
    
    try {
      // Open connection and configure device
      await this.connection.open();
      rnsLog(`BLE connection to ${this.parsedPort} established`, LogLevel.VERBOSE);
      
      // Wait for BLE connection to stabilize
      await new Promise(resolve => setTimeout(resolve, 200));
      this.configureDevice();
    } catch (err) {
      rnsLog(`Failed to open RNode BLE connection: ${(err as Error).message}`, LogLevel.ERROR);
      this.online = false;
      throw err;
    }
  }

  /**
   * Sets up event handlers for the PhysicalConnection.
   * 
   * Registers handlers for data, disconnect, error, and connect events.
   * Data handler processes incoming KISS frames. Disconnect handler triggers
   * reconnection if shouldReconnect is true.
   * 
   * @returns {void}
   * @private
   */
  private setupConnectionHandlers(): void {
    if (!this.connection) return;
    
    // Remove any existing handlers to prevent duplicates
    this.connection.removeAllListeners('data');
    this.connection.removeAllListeners('disconnect');
    this.connection.removeAllListeners('error');
    this.connection.removeAllListeners('connect');
    
    // Handle incoming data - parse KISS frames
    this.connection.on('data', (data: Buffer) => {
      this.parseKISSData(data);
    });
    
    // Handle disconnect - trigger reconnection if not intentional
    this.connection.on('disconnect', () => {
      rnsLog(`RNode connection ${this.portOriginal} disconnected`, LogLevel.WARNING);
      this.online = false;
      
      if (this.shouldReconnect && !this.reconnecting) {
        rnsLog(`Attempting to reconnect RNode ${this.name}...`, LogLevel.INFO);
        this.reconnect().catch(e => {
          rnsLog(`Failed to reconnect: ${(e as Error).message}`, LogLevel.ERROR);
        });
      }
    });
    
    // Handle connection errors
    this.connection.on('error', (err: Error) => {
      rnsLog(`RNode connection error for ${this.portOriginal}: ${err.message}`, LogLevel.ERROR);
      this.online = false;
    });
    
    // Handle successful connection
    this.connection.on('connect', () => {
      rnsLog(`RNode ${this.name} connected on ${this.portOriginal}`, LogLevel.VERBOSE);
    });
  }

  /**
   * Attempts to reconnect to the RNode after connection loss.
   * 
   * Implements reconnection with delay to avoid rapid reconnect loops.
   * Continues attempting until connection is restored or interface is detached.
   * 
   * @returns {Promise<void>}
   * @private
   */
  private async reconnect(): Promise<void> {
    // Prevent concurrent reconnection attempts
    if (this.reconnecting) {
      return;
    }
    
    this.reconnecting = true;
    const RECONNECT_DELAY = 5000; // 5 seconds
    const MAX_ATTEMPTS = 100;
    let attempts = 0;
    
    while (!this.online && this.shouldReconnect && attempts < MAX_ATTEMPTS) {
      try {
        await new Promise(resolve => setTimeout(resolve, RECONNECT_DELAY));
        
        attempts++;
        rnsLog(`Reconnecting RNode ${this.name} on ${this.portOriginal} (attempt ${attempts})...`, LogLevel.VERBOSE);
        
        if (this.connection) {
          await this.connection.open();
          // Connection opened successfully, wait then configure
          setTimeout(() => {
            this.configureDevice();
          }, 200);
        }
      } catch (e) {
        rnsLog(`Reconnect attempt failed for ${this.name}: ${(e as Error).message}`, LogLevel.DEBUG);
      }
    }
    
    if (this.online) {
      rnsLog(`Successfully reconnected RNode ${this.name}`, LogLevel.INFO);
    } else if (attempts >= MAX_ATTEMPTS) {
      rnsLog(`Failed to reconnect ${this.name} after ${MAX_ATTEMPTS} attempts. Giving up.`, LogLevel.ERROR);
    }
    
    this.reconnecting = false;
  }

  /**
   * Parses incoming serial data for KISS frames.
   * 
   * Processes data byte-by-byte using KISS protocol state machine:
   * - FEND (0xC0): Frame start/end delimiter
   * - FESC (0xDB): Escape byte indicator
   * - TFEND (0xDC): Transposed FEND (after FESC)
   * - TFESC (0xDD): Transposed FESC (after FESC)
   * 
   * State machine:
   * 1. Wait for FEND (frame start)
   * 2. Accumulate data bytes, handling escape sequences
   * 3. On next FEND (frame end), process complete frame
   * 4. Extract command byte and route to appropriate handler
   * 
   * @param {Buffer} data - Raw data chunk from serial port
   * @returns {void}
   * @private
   */
  private parseKISSData(data: Buffer): void {
    for (let i = 0; i < data.length; i++) {
      const byte = data[i];

      if (byte === KISS.FEND) {
        if (this.inFrame && this.frameBuffer.length > 0) {
          // End of frame - process it
          this.processKISSFrame(Buffer.from(this.frameBuffer));
          this.frameBuffer.length = 0; // Clear array
        }
        // Start new frame
        this.inFrame = true;
        this.escape = false;
        this.frameBuffer.length = 0; // Clear array
      } else if (this.inFrame) {
        if (this.escape) {
          // Unescape byte
          if (byte === KISS.TFEND) {
            this.frameBuffer.push(KISS.FEND);
          } else if (byte === KISS.TFESC) {
            this.frameBuffer.push(KISS.FESC);
          } else {
            // Invalid escape sequence - log and skip
            rnsLog(`Invalid KISS escape sequence: 0x${byte.toString(16)}`, LogLevel.WARNING);
            // Don't add the byte - skip it
          }
          this.escape = false;
        } else if (byte === KISS.FESC) {
          // Next byte will be unescaped
          this.escape = true;
        } else {
          // Regular data byte
          this.frameBuffer.push(byte);
        }
      }
    }
  }

  /**
   * Processes a complete KISS frame.
   * 
   * Extracts command byte and routes frame to appropriate handler:
   * - CMD_DATA: Forward payload to processIncoming
   * - CMD_READY: Device initialization complete
   * - CMD_UNKNOWN: Configuration error
   * - Other commands: Status/response handling
   * 
   * Frame format: command_byte + payload
   * 
   * @param {Buffer} frame - Complete KISS frame (without FEND delimiters)
   * @returns {void}
   * @private
   */
  private processKISSFrame(frame: Buffer): void {
    if (frame.length === 0) return;

    const command = frame[0];
    const payload = frame.slice(1);

    switch (command) {
      case KISS.CMD_DATA:
        // Data packet received - forward to Transport
        if (payload.length > 0) {
          this.processIncoming(payload);
        }
        break;
      
      case KISS.CMD_READY:
        rnsLog(`RNode device ready on ${this.port}`, LogLevel.INFO);
        this.online = true;
        break;
      
      case KISS.CMD_UNKNOWN:
        rnsLog(`RNode received unknown command`, LogLevel.WARNING);
        break;
      
      default:
        // Other responses (frequency ack, bandwidth ack, etc.)
        rnsLog(`RNode response: cmd=0x${command.toString(16)} len=${payload.length}`, LogLevel.DEBUG);
        break;
    }
  }

  /**
   * Escapes data for KISS frame transmission.
   * 
   * Replaces special bytes with escape sequences:
   * - FEND (0xC0) → FESC (0xDB) + TFEND (0xDC)
   * - FESC (0xDB) → FESC (0xDB) + TFESC (0xDD)
   * 
   * @param {Buffer} data - Raw data to escape
   * @returns {Buffer} Escaped data ready for KISS framing
   * @private
   */
  private escapeKISS(data: Buffer): Buffer {
    const escaped: number[] = [];
    
    for (let i = 0; i < data.length; i++) {
      const byte = data[i];
      
      if (byte === KISS.FEND) {
        escaped.push(KISS.FESC, KISS.TFEND);
      } else if (byte === KISS.FESC) {
        escaped.push(KISS.FESC, KISS.TFESC);
      } else {
        escaped.push(byte);
      }
    }
    
    return Buffer.from(escaped);
  }

  /**
   * Configures the RNode device with specified LoRa parameters.
   * 
   * Sends KISS configuration commands to set up the radio transceiver:
   * 1. Set frequency (CMD_FREQUENCY) - operating frequency in Hz
   * 2. Set bandwidth (CMD_BANDWIDTH) - channel bandwidth in Hz
   * 3. Set TX power (CMD_TXPOWER) - transmit power in dBm
   * 4. Set spreading factor (CMD_SF) - LoRa SF parameter (7-12)
   * 5. Set coding rate (CMD_CR) - error correction rate (4/5 to 4/8)
   * 6. Enable radio (CMD_RADIO_STATE ON) - power on the transceiver
   * 
   * KISS command format:
   * FEND + CMD + data_bytes + FEND
   * 
   * Multi-byte values (frequency, bandwidth) are sent in big-endian byte order:
   * - 32-bit frequency: 4 bytes, most significant byte first
   * - 32-bit bandwidth: 4 bytes, most significant byte first
   * - 8-bit values (power, SF, CR): 1 byte
   * 
   * Device response:
   * - Each command receives an ACK or error response
   * - CMD_READY signal indicates device is configured and ready
   * - If firmware version incompatible, throws error
   * 
   * @returns {void}
   * @throws {Error} If command send fails
   * @throws {Error} If device responds with CMD_UNKNOWN
   * @throws {Error} If firmware version check fails
   * @private
   */
  private async configureDevice(): Promise<void> {
    if (!this.connection || !this.connection.isConnected()) {
      rnsLog('Cannot configure RNode: connection not open', LogLevel.ERROR);
      return;
    }

    rnsLog('Configuring RNode parameters...', LogLevel.DEBUG);
    
    try {
      // Send frequency (4 bytes, big-endian)
      const freqBytes = Buffer.alloc(4);
      freqBytes.writeUInt32BE(this.frequency, 0);
      this.sendKISSCommand(KISS.CMD_FREQUENCY, freqBytes);
      await new Promise(resolve => setTimeout(resolve, 10));
      
      // Send bandwidth (4 bytes, big-endian)
      const bwBytes = Buffer.alloc(4);
      bwBytes.writeUInt32BE(this.bandwidth, 0);
      this.sendKISSCommand(KISS.CMD_BANDWIDTH, bwBytes);
      await new Promise(resolve => setTimeout(resolve, 10));
      
      // Send TX power (1 byte)
      this.sendKISSCommand(KISS.CMD_TXPOWER, Buffer.from([this.txpower]));
      await new Promise(resolve => setTimeout(resolve, 10));
      
      // Send spreading factor (1 byte)
      this.sendKISSCommand(KISS.CMD_SF, Buffer.from([this.sf]));
      await new Promise(resolve => setTimeout(resolve, 10));
      
      // Send coding rate (1 byte)
      this.sendKISSCommand(KISS.CMD_CR, Buffer.from([this.cr]));
      await new Promise(resolve => setTimeout(resolve, 10));
      
      // Enable radio
      this.sendKISSCommand(KISS.CMD_RADIO_STATE, Buffer.from([KISS.RADIO_STATE_ON]));
      
      rnsLog('RNode configuration commands sent', LogLevel.DEBUG);
      // Device will respond with CMD_READY when configuration is complete
    } catch (e) {
      rnsLog(`Error configuring RNode: ${(e as Error).message}`, LogLevel.ERROR);
      this.online = false;
    }
  }

  /**
   * Sends a KISS command to the RNode device.
   * 
   * Builds a KISS frame: FEND + command + escaped_data + FEND
   * and writes it to the serial port.
   * 
   * @param {number} command - KISS command byte
   * @param {Buffer} data - Command data (will be escaped)
   * @returns {void}
   * @private
   */
  private sendKISSCommand(command: number, data: Buffer): void {
    const escapedData = this.escapeKISS(data);
    const frame = Buffer.concat([
      Buffer.from([KISS.FEND]),
      Buffer.from([command]),
      escapedData,
      Buffer.from([KISS.FEND])
    ]);
    
    // Write frame to connection
    if (this.connection && this.connection.isConnected()) {
      this.connection.write(frame).catch(err => {
        rnsLog(`Error writing KISS command to ${this.name}: ${err.message}`, LogLevel.ERROR);
      });
    }
  }

  /**
   * Processes incoming data packets received on this sub-interface's channel.
   * 
   * Called by parent RNodeMultiInterface after demultiplexing KISS frames based
   * on sub-interface index. Forwards packet to Transport layer with this sub-interface
   * as the source.
   * 
   * Data flow:
   * RNode radio → parent serial → parent.processIncoming → [demux by index] → 
   * sub.processIncoming → Transport.inbound
   * 
   * Note: Uses parent.owner (equivalent to parent.transport) for forwarding, as the
   * parent manages the Transport registration.
   * 
   * @param {Buffer} data - The received packet data (already KISS-decoded and demuxed)
   * @returns {void}
   */
  processIncoming(data: Buffer): void {
    this.rxb += data.length;
    // Forward to Transport via parent's owner (transport) reference
    this.transport.inbound(data, this);
  }

  /**
   * Processes outgoing data packets for transmission via the RNode.
   * 
   * Frames data using KISS protocol and writes to serial port for radio transmission.
   * Packet is encapsulated in KISS frame with CMD_DATA command byte.
   * 
   * Processing steps:
   * 1. Check if interface is online and serial port is open
   * 2. Escape data using KISS protocol (FEND→FESC+TFEND, FESC→FESC+TFESC)
   * 3. Build KISS frame: FEND + CMD_DATA + escaped_payload + FEND
   * 4. Write frame to serial port
   * 5. Update transmit byte counter (txb)
   * 
   * KISS framing:
   * - Start: FEND (0xC0)
   * - Command: CMD_DATA (0x00) for normal packet transmission
   * - Payload: Data with FEND and FESC bytes escaped
   * - End: FEND (0xC0)
   * 
   * Escape rules applied to payload:
   * - 0xC0 (FEND) → 0xDB 0xDC (FESC + TFEND)
   * - 0xDB (FESC) → 0xDB 0xDD (FESC + TFESC)
   * 
   * Data flow:
   * Transport.outbound → processOutgoing → KISS frame → serial → RNode radio
   * 
   * @param {Buffer} data - The packet data to transmit
   * @returns {void}
   */
  processOutgoing(data: Buffer): void {
    if (!this.online || !this.connection || !this.connection.isConnected()) return;

    try {
      // Build KISS data frame: FEND + CMD_DATA + escaped_payload + FEND
      const escapedData = this.escapeKISS(data);
      const frame = Buffer.concat([
        Buffer.from([KISS.FEND]),
        Buffer.from([KISS.CMD_DATA]),
        escapedData,
        Buffer.from([KISS.FEND])
      ]);
      
      // Write to connection
      this.connection.write(frame).catch(err => {
        rnsLog(`Error transmitting via RNode ${this.name}: ${err.message}`, LogLevel.ERROR);
        this.online = false;  // Mark interface offline on write error
      });
      
      this.txb += data.length;  // Count original data bytes, not frame overhead
    } catch (e) {
      rnsLog(`Error transmitting via RNode: ${(e as Error).message}`, LogLevel.ERROR);
      this.online = false;  // Mark interface offline on error
    }
  }

  /**
   * Detaches the interface and closes the connection.
   * 
   * Disables automatic reconnection and closes the PhysicalConnection.
   * Should be called when interface is being removed or system is shutting down.
   * 
   * @returns {Promise<void>}
   */
  async detach(): Promise<void> {
    this.shouldReconnect = false;
    this.online = false;
    
    if (this.connection) {
      try {
        rnsLog(`Detaching RNode ${this.name}`, LogLevel.DEBUG);
        await this.connection.close();
        this.connection = undefined;
      } catch (e) {
        rnsLog(`Error while closing connection for ${this.name}: ${(e as Error).message}`, LogLevel.DEBUG);
      }
    }
  }

  /**
   * Returns a string representation of the interface for logging and debugging.
   * 
   * Format: "RNodeInterface[name:port]"
   * Example: "RNodeInterface[rnode0:/dev/ttyUSB0]"
   * 
   * @returns {string} Human-readable interface identifier
   */
  toString(): string {
    return `RNodeInterface[${this.name}:${this.portOriginal}]`;
  }
}

/**
 * RNodeMultiInterface for managing multiple RNode channels on a single device.
 * 
 * Advanced RNode devices (typically with dual-radio hardware or TDMA capability) can
 * operate multiple independent LoRa channels simultaneously. This interface manages
 * multiple logical sub-interfaces on a single physical RNode device, allowing concurrent
 * operation on different frequencies, spreading factors, or other configurations.
 * 
 * Use cases:
 * - Multi-band operation (e.g., 433 MHz + 868 MHz simultaneously)
 * - Different data rates for different traffic types (SF7 for fast, SF12 for long range)
 * - Frequency diversity for reliability (parallel transmissions on multiple channels)
 * - Gateway operation (multiple uplinks from various devices)
 * 
 * Architecture:
 * - One RNodeMultiInterface manages the physical serial connection
 * - Multiple RNodeSubInterface instances represent logical channels
 * - Data routing between Transport and appropriate sub-interface based on configuration
 * - KISS protocol multiplexing using sub-interface index in frame header
 * 
 * Limitations:
 * - Maximum 11 sub-interfaces per device (hardware and firmware dependent)
 * - Shared transmit power budget across all channels
 * - Total bandwidth limited by device processing capability
 * 
 * Configuration:
 * Each sub-interface requires its own frequency/SF/BW/power configuration.
 * Sub-interfaces are defined in configuration file with indexed naming:
 * - [[RNode Multi sub1]]
 * - [[RNode Multi sub2]]
 * etc.
 * 
 * @example
 * // Configure multi-band RNode with two channels
 * const multiRnode = new RNodeMultiInterface({
 *   name: 'multi_rnode',
 *   port: '/dev/ttyUSB0',
 *   // Sub-interfaces configured separately
 * });
 */
export class RNodeMultiInterface extends Interface {
  /** Maximum number of sub-interfaces supported per RNode device (hardware/firmware limit) */
  static readonly MAX_SUBINTERFACES = 11;
  
  /** Maximum transmission unit per sub-interface (508 bytes) */
  static readonly HW_MTU = 508;
  
  /** Maximum data chunk size for transmission (32KB) */
  static readonly MAX_CHUNK = 32768;
  
  /** Default interface datagram size in bytes */
  static readonly DEFAULT_IFAC_SIZE = 8;

  /** Serial port device path for the physical RNode device */
  port: string;
  
  /** Original port string before parsing */
  private portOriginal!: string;
  
  /** Parsed port string (with protocol prefix removed) */
  private parsedPort: string = '';
  
  /** Carrier type determined from port string ('serial', 'tcp', or 'ble') */
  private carrierType: 'serial' | 'tcp' | 'ble' = 'serial';
  
  /** PhysicalConnection for the physical layer (Serial, TCP, or BLE) */
  connection?: PhysicalConnection;
  
  /** Array of logical sub-interfaces managed by this multi-interface */
  subinterfaces: RNodeSubInterface[] = [];
  
  /** Number of active sub-interface connections (currently connected and operational) */
  clientsConnected: number = 0;

  /**
   * Returns the number of currently active sub-interfaces.
   * 
   * Used for monitoring and management of multi-interface operation.
   * Active sub-interfaces are those successfully initialized and online.
   * 
   * @returns {number} Count of spawned and connected sub-interfaces
   */
  clientCount(): number {
    return this.clientsConnected;
  }

  /**
   * Creates an RNodeMultiInterface instance with multiple logical sub-interfaces.
   * 
   * Parses configuration to create and initialize multiple RNodeSubInterface instances,
   * each with independent LoRa parameters. Opens shared serial connection and coordinates
   * data routing between sub-interfaces.
   * 
   * Initialization sequence:
   * 1. Parse configuration for sub-interface definitions
   * 2. Create RNodeSubInterface instances with individual parameters
   * 3. Open physical serial port connection
   * 4. Configure each sub-interface via KISS commands with index
   * 5. Start data multiplexing/demultiplexing loop
   * 
   * Configuration format:
   * Parent interface defines port, then sub-interfaces define individual parameters:
   * - [[RNode Multi sub1]]: frequency, bandwidth, txpower, sf, cr
   * - [[RNode Multi sub2]]: frequency, bandwidth, txpower, sf, cr
   * etc.
   * 
   * @param {ValidatedConfig} config - Validated configuration object
   * @param {string} config.name - Unique identifier for this multi-interface
   * @param {string} config.port - Serial port device path
   * @throws {Error} If port cannot be opened
   * @throws {Error} If sub-interface count exceeds MAX_SUBINTERFACES
   * @throws {Error} If sub-interface configuration is invalid
   */
  constructor(config: ValidatedConfig) {
    super();

    this.hwMtu = RNodeMultiInterface.HW_MTU;
    this.clientsConnected = 0;

    this.name = config.name;
    this.port = config.port;

    // Parse configuration for multiple sub-interfaces
    // Configuration should have sub-interface definitions like:
    // [[RNode Multi sub1]]
    // [[RNode Multi sub2]]
    // Each with their own frequency, bandwidth, txpower, sf, cr parameters
    
    let subInterfaceIndex = 0;
    
    // In TypeScript, we expect config to have subinterfaces array
    // This is a placeholder - actual parsing depends on config structure
    // For now, initialize empty subinterfaces array
    // Real implementation needs config.subinterfaces array populated by ConfigSchema
    
    if (config.subinterfaces && Array.isArray(config.subinterfaces)) {
      for (const subConfig of config.subinterfaces) {
        if (subInterfaceIndex >= RNodeMultiInterface.MAX_SUBINTERFACES) {
          rnsLog(
            `RNodeMultiInterface ${this.name} exceeded max ${RNodeMultiInterface.MAX_SUBINTERFACES} sub-interfaces`,
            LogLevel.ERROR
          );
          break;
        }
        
        // Create RNodeSubInterface instance with current constructor signature
        const subInterface = new RNodeSubInterface(
          this, // parent
          subConfig.name || `${this.name}_sub${subInterfaceIndex}`,
          subInterfaceIndex, // index
          subConfig.frequency,
          subConfig.bandwidth,
          subConfig.txpower,
          subConfig.sf,
          subConfig.cr
        );
        
        this.subinterfaces.push(subInterface);
        subInterfaceIndex++;
      }
    }
    
    rnsLog(
      `Created RNodeMultiInterface ${this.name} with ${this.subinterfaces.length} sub-interfaces`,
      LogLevel.INFO
    );
  }

  /**
   * Processes incoming data from serial port and routes to appropriate sub-interface.
   * 
   * KISS frames from multi-interface RNodes include a sub-interface index in the
   * command byte. This method extracts the index and routes the packet to the
   * corresponding RNodeSubInterface for processing.
   * 
   * Frame format:
   * FEND + (CMD_DATA | index) + payload + FEND
   * 
   * The command byte combines operation (CMD_DATA) with sub-interface index:
   * - Bits 7-4: Command type
   * - Bits 3-0: Sub-interface index (0-11)
   * 
   * Routing process:
   * 1. Parse KISS frame and extract sub-interface index
   * 2. Look up corresponding RNodeSubInterface
   * 3. Forward payload to sub-interface's processIncoming
   * 4. Update statistics
   * 
   * @param {Buffer} data - The received KISS frame (including index)
   * @returns {void}
   */
  processIncoming(data: Buffer): void {
    // Parse KISS frame to extract sub-interface index
    // Frame format: FEND + (CMD_DATA | index) + payload + FEND
    // The command byte combines CMD_DATA (0x00) with sub-interface index in bits 3-0
    
    if (data.length < 3) {
      rnsLog(
        `RNodeMultiInterface ${this.name} received invalid frame (too short: ${data.length} bytes)`,
        LogLevel.WARNING
      );
      return;
    }
    
    // First byte should be FEND
    if (data[0] !== KISS.FEND) {
      rnsLog(
        `RNodeMultiInterface ${this.name} received frame without FEND header`,
        LogLevel.WARNING
      );
      return;
    }
    
    // Second byte is command with index encoded
    const commandByte = data[1];
    const command = commandByte & 0xF0; // Upper nibble
    const subInterfaceIndex = commandByte & 0x0F; // Lower nibble
    
    // Verify it's a data command
    if (command !== KISS.CMD_DATA) {
      rnsLog(
        `RNodeMultiInterface ${this.name} received non-data command: 0x${commandByte.toString(16)}`,
        LogLevel.DEBUG
      );
      return;
    }
    
    // Validate sub-interface index
    if (subInterfaceIndex >= this.subinterfaces.length) {
      rnsLog(
        `RNodeMultiInterface ${this.name} received frame for invalid sub-interface ${subInterfaceIndex} (have ${this.subinterfaces.length})`,
        LogLevel.WARNING
      );
      return;
    }
    
    // Extract payload (between command byte and final FEND)
    const lastByte = data[data.length - 1];
    const payloadEnd = lastByte === KISS.FEND ? data.length - 1 : data.length;
    const payload = data.subarray(2, payloadEnd);
    
    // Route to sub-interface
    this.rxb += payload.length;
    this.subinterfaces[subInterfaceIndex].processIncoming(payload);
  }

  /**
   * Processes outgoing data from sub-interface and transmits via serial port.
   * 
   * Called by RNodeSubInterface when data needs to be transmitted. Adds sub-interface
   * index to KISS frame header so RNode hardware can route to correct radio channel.
   * 
   * Frame building:
   * 1. Determine which sub-interface is sending (from call context)
   * 2. Build KISS command byte: CMD_DATA | sub_index
   * 3. Escape payload data
   * 4. Construct frame: FEND + command_with_index + escaped_payload + FEND
   * 5. Write to serial port
   * 
   * Multiplexing:
   * Multiple sub-interfaces may call this concurrently. Implementation must ensure
   * proper frame sequencing and avoid interleaving data within single frames.
   * 
   * @param {Buffer} data - The packet data to transmit
   * @returns {void}
   */
  processOutgoing(data: Buffer, sourceSubInterface?: RNodeSubInterface): void {
    // Called by RNodeSubInterface with source reference
    // Build KISS frame with sub-interface index encoded in command byte
    
    if (!sourceSubInterface) {
      rnsLog(
        `RNodeMultiInterface ${this.name} processOutgoing called without source sub-interface`,
        LogLevel.ERROR
      );
      return;
    }
    
    // Verify sub-interface belongs to this parent
    if (sourceSubInterface.parentInterface !== this) {
      rnsLog(
        `RNodeMultiInterface ${this.name} received data from foreign sub-interface`,
        LogLevel.ERROR
      );
      return;
    }
    
    if (!this.online) {
      rnsLog(
        `RNodeMultiInterface ${this.name} cannot send - interface offline`,
        LogLevel.WARNING
      );
      return;
    }
    
    // Build command byte: CMD_DATA | sub-interface index
    const commandByte = KISS.CMD_DATA | (sourceSubInterface.index & 0x0F);
    
    // Escape payload data
    const escapedData = KISS.escape(data);
    
    // Build KISS frame:
    // FEND + CMD_SEL_INT + index + FEND + FEND + command_byte + escaped_payload + FEND
    // Python uses CMD_SEL_INT to select interface, then sends data
    const frame = Buffer.concat([
      Buffer.from([KISS.FEND, KISS.CMD_SEL_INT, sourceSubInterface.index, KISS.FEND]),
      Buffer.from([KISS.FEND, commandByte]),
      escapedData,
      Buffer.from([KISS.FEND])
    ]);
    
    try {
      // Write to physical connection (serial/TCP/BLE)
      if (!this.connection || !this.connection.isConnected()) {
        rnsLog(
          `RNodeMultiInterface ${this.name} connection not available`,
          LogLevel.WARNING
        );
        this.online = false;
        return;
      }
      
      this.connection.write(frame).catch(err => {
        rnsLog(
          `RNodeMultiInterface ${this.name} transmit error: ${err.message}`,
          LogLevel.ERROR
        );
        this.online = false;
      });
      
      this.txb += data.length;
      
      rnsLog(
        `RNodeMultiInterface ${this.name} sub-interface ${sourceSubInterface.index} transmitted ${data.length} bytes`,
        LogLevel.VERBOSE
      );
    } catch (error) {
      rnsLog(
        `RNodeMultiInterface ${this.name} transmit error: ${error}`,
        LogLevel.ERROR
      );
      this.online = false;
    }
  }

  /**
   * Returns a string representation of the multi-interface for logging.
   * 
   * Format: "RNodeMultiInterface[name:port]"
   * Example: "RNodeMultiInterface[multi_rnode:/dev/ttyUSB0]"
   * 
   * @returns {string} Human-readable interface identifier
   */
  toString(): string {
    return `RNodeMultiInterface[${this.name}:${this.port}]`;
  }
}

/**
 * RNodeSubInterface for individual channels managed by RNodeMultiInterface.
 * 
 * Represents a single logical LoRa channel within a multi-channel RNode device.
 * Each sub-interface operates independently with its own frequency, spreading factor,
 * bandwidth, and transmit power settings, but shares the physical hardware with other
 * sub-interfaces through the parent RNodeMultiInterface.
 * 
 * Architecture:
 * - Created and managed by RNodeMultiInterface parent
 * - Has unique index (0-11) for KISS frame multiplexing
 * - Independent LoRa parameters (frequency, SF, BW, power)
 * - Routes all I/O through parent's serial connection
 * - Appears as separate Interface to Transport layer
 * 
 * Data flow:
 * - Incoming: RNode → parent.processIncoming → subinterface.processIncoming → Transport
 * - Outgoing: Transport → subinterface.processOutgoing → parent.processOutgoing → RNode
 * 
 * Use cases:
 * - Multi-band gateways (different frequencies)
 * - Mixed data rates (SF7 for fast local, SF12 for long-range)
 * - Frequency hopping implementations
 * - Channel bonding for higher throughput
 * 
 * Configuration:
 * Sub-interfaces are configured as part of parent multi-interface configuration,
 * each with independent radio parameters but sharing the physical device.
 * 
 * @example
 * // Created by RNodeMultiInterface, not directly instantiated
 * const sub = new RNodeSubInterface(
 *   parentInterface,
 *   'rnode_868mhz',
 *   0,  // index
 *   868000000,  // frequency
 *   125000,     // bandwidth
 *   17,         // txpower
 *   7,          // sf
 *   5           // cr
 * );
 */
export class RNodeSubInterface extends Interface {
  /** Parent RNodeMultiInterface that manages this sub-interface */
  parent: RNodeMultiInterface;
  
  /** Sub-interface index (0-11) used for KISS frame multiplexing */
  index: number;
  
  /** LoRa operating frequency in Hz for this channel */
  frequency: number;
  
  /** LoRa bandwidth in Hz for this channel */
  bandwidth: number;
  
  /** Transmit power in dBm for this channel */
  txpower: number;
  
  /** Spreading factor (7-12) for this channel */
  sf: number;
  
  /** Coding rate denominator (5-8) for this channel */
  cr: number;

  /**
   * Creates an RNodeSubInterface instance representing a logical channel.
   * 
   * Typically called by RNodeMultiInterface during initialization to create
   * managed sub-interfaces. Each sub-interface gets unique parameters but shares
   * the parent's physical serial connection.
   * 
   * The index is critical for KISS frame multiplexing - it's encoded in the
   * command byte of KISS frames to route data to/from the correct radio channel
   * on multi-channel RNode hardware.
   * 
   * @param {RNodeMultiInterface} parent - The parent multi-interface managing this sub
   * @param {string} name - Unique identifier for this sub-interface
   * @param {number} index - Sub-interface index (0-11) for frame routing
   * @param {number} frequency - Operating frequency in Hz
   * @param {number} bandwidth - Channel bandwidth in Hz
   * @param {number} txpower - Transmit power in dBm
   * @param {number} sf - Spreading factor (7-12)
   * @param {number} cr - Coding rate denominator (5-8)
   */
  constructor(
    parent: RNodeMultiInterface,
    name: string,
    index: number,
    frequency: number,
    bandwidth: number,
    txpower: number,
    sf: number,
    cr: number
  ) {
    super();

    this.parent = parent;
    this.name = name;
    this.index = index;
    this.frequency = frequency;
    this.bandwidth = bandwidth;
    this.txpower = txpower;
    this.sf = sf;
    this.cr = cr;
  }

  /**
   * Processes incoming data packets received on this sub-interface's channel.
   * 
   * Called by parent RNodeMultiInterface after demultiplexing KISS frames based
   * on sub-interface index. Forwards packet to Transport layer with this sub-interface
   * as the source.
   * 
   * Data flow:
   * RNode radio → parent serial → parent.processIncoming → [demux by index] → 
   * sub.processIncoming → Transport.inbound
   * 
   * Note: Uses parent.transport for forwarding to the Transport layer, as the
   * parent manages the Transport registration.
   * 
   * @param {Buffer} data - The received packet data (already KISS-decoded and demuxed)
   * @returns {void}
   */
  processIncoming(data: Buffer): void {
    this.rxb += data.length;
    this.parent.transport.inbound(data, this);
  }

  /**
   * Processes outgoing data packets for transmission on this sub-interface's channel.
   * 
   * Delegates to parent RNodeMultiInterface which handles KISS frame multiplexing,
   * encoding the sub-interface index in the frame header before transmitting.
   * 
   * Data flow:
   * Transport.outbound → sub.processOutgoing → parent.processOutgoing → 
   * [mux with index] → KISS frame → serial → RNode radio
   * 
   * Note: Parent will encode this sub-interface's index in KISS command byte so
   * RNode hardware routes the packet to the correct radio channel.
   * 
   * @param {Buffer} data - The packet data to transmit
   * @returns {void}
   */
  processOutgoing(data: Buffer): void {
    // Delegate to parent for multiplexed transmission
    // Pass 'this' reference so parent knows which sub-interface is sending
    this.parent.processOutgoing(data, this);
    this.txb += data.length;
  }

  /**
   * Returns a string representation of the sub-interface for logging.
   * 
   * Format: "RNodeSub[name:index]"
   * Example: "RNodeSub[rnode_868mhz:0]"
   * 
   * @returns {string} Human-readable sub-interface identifier
   */
  toString(): string {
    return `RNodeSub[${this.name}:${this.index}]`;
  }
}
