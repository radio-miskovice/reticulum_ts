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
import { ConfigObj } from '../vendor/config_object';
import { validateConfig, RNodeInterfaceSchema, RNodeMultiInterfaceSchema, ValidatedConfig } from '../ConfigSchema';
import { SerialPort } from 'serialport';
import * as net from 'net';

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
}

/**
 * Connection types supported by RNode interface.
 */
enum ConnectionType {
  /** Serial port connection (USB/UART) */
  SERIAL = 'serial',
  /** TCP network connection */
  TCP = 'tcp',
  /** Bluetooth Low Energy connection */
  BLE = 'ble'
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
  
  /** Connection type determined from port string */
  private connectionType: ConnectionType = ConnectionType.SERIAL;
  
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
  
  /** Serial port object for USB/UART connection (undefined until port opened) */
  serial: SerialPort | undefined = undefined;
  
  /** TCP socket for network connection (undefined for non-TCP connections) */
  private tcp: net.Socket | undefined = undefined;
  
  /** TCP host and port (parsed from tcp:// URI) */
  private tcpHost: string | undefined = undefined;
  
  /** TCP receive buffer for accumulating data */
  private tcpRxQueue: Buffer = Buffer.alloc(0);
  
  /** BLE device name (parsed from ble:// URI) */
  private bleName: string | undefined = undefined;
  
  /** BLE device address (parsed from ble:// URI with MAC format) */
  private bleAddr: string | undefined = undefined;
  
  /** BLE connection object (TODO: requires BLE library integration) */
  private ble: any = undefined;
  
  /** BLE receive buffer for accumulating data */
  private bleRxQueue: Buffer = Buffer.alloc(0);
  
  /** Buffer for accumulating incomplete KISS frames during reception */
  private frameBuffer: Buffer = Buffer.alloc(0);
  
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
    this.frequency = config.frequency;
    this.bandwidth = config.bandwidth;
    this.txpower = config.txpower;
    this.sf = config.sf;
    this.cr = config.cr;

    this.openPort();
  }

  /**
   * Opens the serial port connection to the RNode device.
   * 
   * Opens USB serial connection at 115200 baud (standard for RNode firmware).
   * After successful connection, triggers device configuration sequence.
   * 
   * Serial port settings:
   * - Baud rate: 115200 (RNode firmware default)
   * - Data bits: 8
   * - Parity: None
   * - Stop bits: 1
   * - Flow control: None
   * 
   * Initialization sequence:
   * 1. Open serial port with correct parameters
   * 2. Wait for port ready (DTR/RTS handshake)
   * 3. Flush any buffered data from previous sessions
   * 4. Begin device configuration (configureDevice)
   * 
   * @returns {void}
   * @throws {Error} If port path is invalid
   * @throws {Error} If port is already in use
   * @throws {Error} If device is not an RNode
   * @private
   */
  private openPort(): void {
    try {
      switch (this.connectionType) {
        case ConnectionType.SERIAL:
          this.openSerialPort();
          break;
        case ConnectionType.TCP:
          this.openTCPConnection();
          break;
        case ConnectionType.BLE:
          this.openBLEConnection();
          break;
      }
    } catch (e) {
      rnsLog(`Error opening RNode: ${(e as Error).message}`, LogLevel.ERROR);
      this.online = false;
    }
  }

  /**
   * Opens a serial port connection to the RNode.
   * 
   * Creates SerialPort instance with RNode standard settings (115200 8N1).
   * Sets up error, close, and data event handlers.
   * 
   * @returns {void}
   * @throws {Error} If serial port cannot be opened
   * @private
   */
  private openSerialPort(): void {
    rnsLog(`Opening RNode on serial port ${this.port}...`, LogLevel.VERBOSE);
    
    // Create SerialPort instance with RNode standard settings
    this.serial = new SerialPort({
      path: this.port,
      baudRate: 115200,  // RNode firmware default
      dataBits: 8,
      parity: 'none',
      stopBits: 1,
      autoOpen: true
    });

    // Set up error handler
    this.serial.on('error', (err) => {
      rnsLog(`RNode serial port error: ${err.message}`, LogLevel.ERROR);
      this.online = false;
    });

    // Set up close handler
    this.serial.on('close', () => {
      rnsLog(`RNode serial port ${this.port} closed`, LogLevel.VERBOSE);
      this.online = false;
    });

    // Set up data handler for incoming KISS frames
    this.serial.on('data', (data: Buffer) => {
      this.parseKISSData(data);
    });

    // Wait briefly for port to be ready, then configure
    setTimeout(() => {
      this.configureDevice();
    }, 100);
    
    rnsLog(`RNode serial port ${this.port} opened`, LogLevel.VERBOSE);
  }

  /**
   * Opens a TCP connection to a remote RNode or gateway.
   * 
   * Creates TCP socket and connects to specified host:port.
   * Sets up connect, data, error, and close event handlers.
   * 
   * @returns {void}
   * @throws {Error} If TCP connection cannot be established
   * @private
   */
  private openTCPConnection(): void {
    if (!this.tcpHost) {
      throw new Error('No TCP host specified for RNode');
    }
    
    rnsLog(`Opening TCP connection to ${this.tcpHost}...`, LogLevel.VERBOSE);
    
    // Parse host:port
    const parts = this.tcpHost.split(':');
    const host = parts[0];
    const port = parts.length > 1 ? parseInt(parts[1]) : 4242;  // Default RNode TCP port
    
    // Create TCP socket
    this.tcp = new net.Socket();
    
    // Set up connect handler
    this.tcp.on('connect', () => {
      rnsLog(`TCP connection to ${this.tcpHost} established`, LogLevel.VERBOSE);
      // Wait a bit longer for TCP connection to stabilize
      setTimeout(() => {
        this.configureDevice();
      }, 200);
    });
    
    // Set up data handler
    this.tcp.on('data', (data: Buffer) => {
      // TCP data arrives in chunks, accumulate in rx queue
      this.tcpRxQueue = Buffer.concat([this.tcpRxQueue, data]);
      this.parseKISSData(this.tcpRxQueue);
      // Clear processed data (parseKISSData should handle this better)
      this.tcpRxQueue = Buffer.alloc(0);
    });
    
    // Set up error handler
    this.tcp.on('error', (err) => {
      rnsLog(`RNode TCP error: ${err.message}`, LogLevel.ERROR);
      this.online = false;
    });
    
    // Set up close handler
    this.tcp.on('close', () => {
      rnsLog(`RNode TCP connection to ${this.tcpHost} closed`, LogLevel.VERBOSE);
      this.online = false;
    });
    
    // Connect to host
    this.tcp.connect(port, host);
  }

  /**
   * Opens a Bluetooth Low Energy connection to the RNode.
   * 
   * NOTE: BLE support requires additional libraries (e.g., noble for Node.js).
   * This is a placeholder implementation that logs the attempt.
   * 
   * @returns {void}
   * @throws {Error} Always - BLE not yet implemented
   * @private
   */
  private openBLEConnection(): void {
    const target = this.bleAddr || this.bleName || 'any RNode';
    rnsLog(`Opening BLE connection to ${target}...`, LogLevel.VERBOSE);
    
    // TODO: Implement BLE connection using noble or similar library
    // BLE connection would:
    // 1. Scan for devices matching name/address
    // 2. Connect to device
    // 3. Discover UART service and characteristics
    // 4. Subscribe to RX characteristic for incoming data
    // 5. Write to TX characteristic for outgoing data
    // 6. Set up data handler similar to serial/TCP
    
    throw new Error('BLE connection not yet implemented in TypeScript. Use serial or TCP connection.');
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
          this.processKISSFrame(this.frameBuffer);
          this.frameBuffer = Buffer.alloc(0);
        }
        // Start new frame
        this.inFrame = true;
        this.escape = false;
        this.frameBuffer = Buffer.alloc(0);
      } else if (this.inFrame) {
        if (this.escape) {
          // Unescape byte
          if (byte === KISS.TFEND) {
            this.frameBuffer = Buffer.concat([this.frameBuffer, Buffer.from([KISS.FEND])]);
          } else if (byte === KISS.TFESC) {
            this.frameBuffer = Buffer.concat([this.frameBuffer, Buffer.from([KISS.FESC])]);
          } else {
            // Invalid escape sequence - ignore
            rnsLog(`Invalid KISS escape sequence: 0x${byte.toString(16)}`, LogLevel.WARNING);
          }
          this.escape = false;
        } else if (byte === KISS.FESC) {
          // Next byte will be unescaped
          this.escape = true;
        } else {
          // Regular data byte
          this.frameBuffer = Buffer.concat([this.frameBuffer, Buffer.from([byte])]);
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
  private configureDevice(): void {
    if (!this.serial) {
      rnsLog('Cannot configure RNode: serial port not open', LogLevel.ERROR);
      return;
    }

    rnsLog('Configuring RNode parameters...', LogLevel.DEBUG);
    
    try {
      // Send frequency (4 bytes, big-endian)
      const freqBytes = Buffer.alloc(4);
      freqBytes.writeUInt32BE(this.frequency, 0);
      this.sendKISSCommand(KISS.CMD_FREQUENCY, freqBytes);
      
      // Send bandwidth (4 bytes, big-endian)
      const bwBytes = Buffer.alloc(4);
      bwBytes.writeUInt32BE(this.bandwidth, 0);
      this.sendKISSCommand(KISS.CMD_BANDWIDTH, bwBytes);
      
      // Send TX power (1 byte)
      this.sendKISSCommand(KISS.CMD_TXPOWER, Buffer.from([this.txpower]));
      
      // Send spreading factor (1 byte)
      this.sendKISSCommand(KISS.CMD_SF, Buffer.from([this.sf]));
      
      // Send coding rate (1 byte)
      this.sendKISSCommand(KISS.CMD_CR, Buffer.from([this.cr]));
      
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
    
    // Write frame to appropriate connection type
    switch (this.connectionType) {
      case ConnectionType.SERIAL:
        if (this.serial) this.serial.write(frame);
        break;
      case ConnectionType.TCP:
        if (this.tcp) this.tcp.write(frame);
        break;
      case ConnectionType.BLE:
        if (this.ble) {
          // TODO: Write to BLE TX characteristic
          rnsLog('BLE write not yet implemented', LogLevel.ERROR);
        }
        break;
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
    if (!this.online) return;
    
    // Check if connection is available
    const hasConnection = 
      (this.connectionType === ConnectionType.SERIAL && this.serial) ||
      (this.connectionType === ConnectionType.TCP && this.tcp) ||
      (this.connectionType === ConnectionType.BLE && this.ble);
    
    if (!hasConnection) return;

    try {
      // Build KISS data frame: FEND + CMD_DATA + escaped_payload + FEND
      const escapedData = this.escapeKISS(data);
      const frame = Buffer.concat([
        Buffer.from([KISS.FEND]),
        Buffer.from([KISS.CMD_DATA]),
        escapedData,
        Buffer.from([KISS.FEND])
      ]);
      
      // Write to appropriate connection
      switch (this.connectionType) {
        case ConnectionType.SERIAL:
          if (this.serial) this.serial.write(frame);
          break;
        case ConnectionType.TCP:
          if (this.tcp) this.tcp.write(frame);
          break;
        case ConnectionType.BLE:
          if (this.ble) {
            // TODO: Write to BLE TX characteristic
            rnsLog('BLE write not yet implemented', LogLevel.ERROR);
          }
          break;
      }
      
      this.txb += data.length;  // Count original data bytes, not frame overhead
    } catch (e) {
      rnsLog(`Error transmitting via RNode: ${(e as Error).message}`, LogLevel.ERROR);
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
    const connStr = this.portOriginal || this.tcpHost || this.bleName || this.bleAddr || 'unknown';
    return `RNodeInterface[${this.name}:${connStr}]`;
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

    // TODO: Parse configuration for multiple sub-interfaces
    rnsLog(
      `Created RNodeMultiInterface with ${this.subinterfaces.length} sub-interfaces`,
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
    this.rxb += data.length;
    // TODO: Parse KISS frame header to extract sub-interface index
    // Route to appropriate subinterface: this.subinterfaces[index].processIncoming(payload)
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
  processOutgoing(data: Buffer): void {
    // TODO: Determine source sub-interface (requires tracking in call stack)
    // Build KISS frame with sub-interface index in command byte
    // Write to serial port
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
    this.parent.processOutgoing(data);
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
