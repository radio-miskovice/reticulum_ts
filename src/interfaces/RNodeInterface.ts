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

// TypeScript implementation of RNodeInterface.py from Reticulum
// NOTE: RNode is a LoRa radio interface with extensive parameter configuration

import { Interface, PhysicalStats } from "./Interface";
import {
  KISSRNodeFraming,
  KISS_CONSTANTS as KISS,
} from "./middleware/KISSRNodeFraming";
import { rnsLog, LogLevel } from "../RNS";
import { ValidatedConfig } from "../ConfigSchema";
import {
  PhysicalConnection,
  SerialConnection,
  SerialConfig,
  TCPConnection,
  TCPConfig,
  BLEConnection,
  BLEConfig,
} from "./PhysicalConnection";

const RNodePlatform: { [key: number]: string } = {
  0x80: "ESP32",
  0x70: "nRF52",
};

const RNodeMCU: { [key: number]: string } = {
  0x91: "ATmega1284P",
  0x92: "ATmega2560",
  0x81: "ESP32",
  0x71: "nRF52",
};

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

  // Platform identifiers
  /** Unknown or undetected platform */
  static readonly PLATFORM_UNKNOWN = 0x00;
  /** AVR-based platform (Arduino Mega, etc.) */
  static readonly PLATFORM_AVR = 0xa0;
  /** ESP32-based platform */
  static readonly PLATFORM_ESP32 = 0x80;
  /** NRF52-based platform */
  static readonly PLATFORM_NRF52 = 0x70;

  // MCU identifiers
  /** Unknown MCU */
  static readonly MCU_UNKNOWN = 0x00;
  /** ATmega1284P */
  static readonly MCU_1284P = 0x91;
  /** ATmega2560 */
  static readonly MCU_2560 = 0x92;
  /** ESP32 */
  static readonly MCU_ESP32 = 0x81;
  /** NRF52840 */
  static readonly MCU_NRF52 = 0x71;

  // Configuration validation constants (new additions)
  static readonly TXPOWER_MIN = 0; // 0 dBm minimum
  static readonly TXPOWER_MAX = 37; // 37 dBm maximum (device may reject higher values)
  static readonly BANDWIDTH_MIN = 7800; // 7.8 kHz minimum
  static readonly BANDWIDTH_MAX = 1625000; // 1625 kHz maximum
  static readonly SF_MIN = 5; // SF5 minimum (rarely supported)
  static readonly SF_MAX = 12; // SF12 maximum
  static readonly CR_MIN = 5; // CR 4/5 minimum
  static readonly CR_MAX = 8; // CR 4/8 maximum
  static readonly ALOCK_MIN = 0.0; // 0% airtime minimum
  static readonly ALOCK_MAX = 100.0; // 100% airtime maximum

  // Battery state constants
  static readonly BATTERY_STATE_UNKNOWN = 0x00;
  static readonly BATTERY_STATE_DISCHARGING = 0x01;
  static readonly BATTERY_STATE_CHARGING = 0x02;
  static readonly BATTERY_STATE_CHARGED = 0x03;

  // Callsign/ID constants
  static readonly CALLSIGN_MAX_LEN = 32; // Maximum callsign length in bytes

  // Display constants (for ESP32 devices with displays)
  static readonly FB_PIXEL_WIDTH = 64; // Framebuffer width in pixels
  static readonly FB_BITS_PER_PIXEL = 1; // Monochrome display (1 bit per pixel)
  static readonly FB_PIXELS_PER_BYTE = 8; // 8 pixels per byte
  static readonly FB_BYTES_PER_LINE = 8; // 64 pixels / 8 = 8 bytes per line
  static readonly DISPLAY_READ_INTERVAL = 1.0; // Display polling interval in seconds

  /** Port/connection string (serial path, tcp://host:port, or ble://name/addr) */
  port: string;

  /** Original port string before parsing */
  private portOriginal!: string;

  /** Parsed port string (with protocol prefix removed) */
  private parsedPort: string = "";

  /** Carrier type determined from port string ('serial', 'tcp', or 'ble') */
  private carrierType: "serial" | "tcp" | "ble" = "serial";

  /** PhysicalConnection for the physical layer (Serial, TCP, or BLE) */
  connection?: PhysicalConnection;

  /** LoRa operating frequency in Hz (default: 434.5 MHz EU ISM band) */
  frequency: number = 434500000;

  /** LoRa bandwidth in Hz (default: 125 kHz - narrow for maximum range) */
  bandwidth: number = 125_000;

  /** Transmit power in dBm (default: 6 dBm ~4mW - regulatory compliant for EU) */
  txpower: number = 6;

  /** Spreading factor 7-12 (default: 7 - fastest speed, shortest range) */
  sf: number = 7;

  /** Coding rate denominator 5-8 (default: 5 - 4/5 coding rate, least redundancy) */
  cr: number = 5;

  /** Flag to control automatic reconnection (false when interface is being detached) */
  private shouldReconnect: boolean = true;

  /** Flag indicating if reconnection attempt is currently in progress */
  private reconnecting: boolean = false;

  /** KISS middleware for RNode frame encoding/decoding */
  private kiss: KISSRNodeFraming = new KISSRNodeFraming();

  /** Timeout handle for device configuration */
  private configureTimeout?: NodeJS.Timeout;

  /** Timeout handle for reconnection attempts */
  private reconnectionTimeout?: NodeJS.Timeout;

  // Radio state tracking (reported by device)
  private rFrequency?: number; // actual LoRa radio frequency
  private rBandwidth?: number; // actual LoRa bandwidth
  private rTxPower?: number; // actual TX power
  private rSf?: number; // actual spreading factor
  private rCr?: number; // actual coding rate denominator
  private rState?: number; // radio state (on/off)
  private rLock?: number; // radio lock status
  private majVersion?: number; // firmware major version
  private minVersion?: number; // firmware minor version
  private rStatRx?: number; // received packets count
  private rStatTx?: number; // transmitted packets count
  private rStAlock?: number; // sync word lock status
  private rLtAlock?: number; // listen-before-talk lock status
  private rAirtimeShort?: number; // short-term airtime usage
  private rAirtimeLong?: number; // long-term airtime usage
  private rChannelLoadShort?: number; // short-term channel load
  private rChannelLoadLong?: number; // long-term channel load
  private rCurrentRssi?: number; // current RSSI reading
  private rBattery?: number; // battery level
  private rTemperature?: number; // device temperature
  private platform?: number; // hardware platform identifier
  private mcu?: number; // microcontroller unit identifier

  // Command response parsing state
  private framedata: Buffer = Buffer.alloc(0);
  private commandBuffer: Buffer = Buffer.alloc(0);

  // KISS data processing: chunk queue → frame buffer → frame queue
  private chunkQueue: Buffer[] = []; // Raw chunks from serial (pushed by data handler)
  private frameQueue: Buffer[] = []; // Complete KISS-unescaped frames (pushed by KISS handler)
  private processingKISS: boolean = false; // Lock to prevent concurrent KISS processing

  // Device state flags
  private detected: boolean = false;
  private firmwareOk: boolean = false;
  private validcfg: boolean = true;

  // Flow control
  private flowControl: boolean = false;
  private interfaceReady: boolean = false;
  private packetQueue: Buffer[] = [];

  // Timeout detection
  private frameTimeout?: NodeJS.Timeout;
  private lastFrameTime: number = 0;
  private frameTimeoutMs: number = 5000; // 5 seconds for incomplete frames
  private heartbeatInterval?: NodeJS.Timeout;
  private lastHeartbeat: number = 0;
  private heartbeatTimeoutMs: number = 30000; // 30 seconds without any response

  // Platform capabilities
  private hasDisplay: boolean = false;
  private hasBluetooth: boolean = false;
  private hasBattery: boolean = false;
  private hasTemperature: boolean = false;
  private platformName: string = "Unknown";
  private mcuName: string = "Unknown";

  /** Short-term airtime limit (percentage) */
  private stAlock?: number;

  /** Long-term airtime limit (percentage) */
  private ltAlock?: number;

  /** Hardware error tracking */
  private hwErrors: string[] = [];

  // ID/Callsign beacon properties
  private shouldId: boolean = false; // Whether to send identification beacons
  private idInterval?: number; // Seconds between ID transmissions
  private idCallsign?: Buffer; // Encoded callsign for identification
  private lastId: number = 0; // Timestamp of last ID transmission
  private firstTx?: number; // Timestamp of first transmission

  // Display properties (ESP32 only)
  private rFramebuffer: Buffer = Buffer.alloc(0); // Framebuffer data from device
  private rFramebufferReadtime: number = 0; // Last framebuffer read time
  private rFramebufferLatency: number = 0; // Framebuffer read latency
  private rDisp: Buffer = Buffer.alloc(0); // Display content data
  private rDispReadtime: number = 0; // Last display read time
  private rDispLatency: number = 0; // Display read latency
  private shouldReadDisplay: boolean = false; // Display polling enabled flag
  private readDisplayInterval: number = RNodeInterface.DISPLAY_READ_INTERVAL;
  private displayReadJob?: NodeJS.Timeout; // Display polling interval handle
  private idBeaconJob?: NodeJS.Timeout; // ID beacon transmission interval handle

  // Battery state
  private rBatteryState: number = RNodeInterface.BATTERY_STATE_UNKNOWN;
  private rBatteryPercent: number = 0;

  // Note: announceRateTarget is inherited from Interface base class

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
    this.phyStats =
      PhysicalStats.RSSI | PhysicalStats.SNR | PhysicalStats.NOISE_FLOOR | PhysicalStats.Q;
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
    this.flowControl = config.flow_control || false;
    this.stAlock = config.st_alock;
    this.ltAlock = config.lt_alock;

    // Parse ID/callsign configuration
    if (config.id_interval && config.id_callsign) {
      const callsignBytes = Buffer.from(config.id_callsign, "utf-8");
      if (callsignBytes.length <= RNodeInterface.CALLSIGN_MAX_LEN) {
        this.shouldId = true;
        this.idCallsign = callsignBytes;
        this.idInterval = config.id_interval;
      } else {
        rnsLog(
          `ID callsign for ${config.name} exceeds maximum length of ${RNodeInterface.CALLSIGN_MAX_LEN} bytes`,
          LogLevel.ERROR,
        );
        this.validcfg = false;
      }
    }

    // Validate configuration
    this.validcfg = this.validateConfiguration();
    if (!this.validcfg) {
      throw new Error(
        `The configuration for ${this.name} contains errors, interface cannot start`,
      );
    }

    // Detect carrier type from port string
    this.detectCarrierType();
  }

  /**
   * Validates configuration parameters against hardware limits.
   *
   * Checks that all radio parameters are within valid ranges:
   * - Frequency: 137 MHz - 3 GHz
   * - TX Power: 0 - 37 dBm
   * - Bandwidth: 7.8 kHz - 1625 kHz
   * - Spreading Factor: 5 - 12
   * - Coding Rate: 5 - 8
   * - Airtime Limits: 0 - 100%
   *
   * @returns {boolean} True if all parameters valid, false otherwise
   * @private
   */
  private validateConfiguration(): boolean {
    let valid = true;

    // Validate frequency
    if (
      this.frequency < RNodeInterface.FREQ_MIN ||
      this.frequency > RNodeInterface.FREQ_MAX
    ) {
      rnsLog(
        `Invalid frequency configured for ${this.name}: ${this.frequency} Hz ` +
          `(must be ${RNodeInterface.FREQ_MIN}-${RNodeInterface.FREQ_MAX})`,
        LogLevel.ERROR,
      );
      valid = false;
    }

    // Validate TX power
    if (
      this.txpower < RNodeInterface.TXPOWER_MIN ||
      this.txpower > RNodeInterface.TXPOWER_MAX
    ) {
      rnsLog(
        `Invalid TX power configured for ${this.name}: ${this.txpower} dBm ` +
          `(must be ${RNodeInterface.TXPOWER_MIN}-${RNodeInterface.TXPOWER_MAX})`,
        LogLevel.ERROR,
      );
      valid = false;
    }

    // Validate bandwidth
    if (
      this.bandwidth < RNodeInterface.BANDWIDTH_MIN ||
      this.bandwidth > RNodeInterface.BANDWIDTH_MAX
    ) {
      rnsLog(
        `Invalid bandwidth configured for ${this.name}: ${this.bandwidth} Hz ` +
          `(must be ${RNodeInterface.BANDWIDTH_MIN}-${RNodeInterface.BANDWIDTH_MAX})`,
        LogLevel.ERROR,
      );
      valid = false;
    }

    // Validate spreading factor
    if (this.sf < RNodeInterface.SF_MIN || this.sf > RNodeInterface.SF_MAX) {
      rnsLog(
        `Invalid spreading factor configured for ${this.name}: ${this.sf} ` +
          `(must be ${RNodeInterface.SF_MIN}-${RNodeInterface.SF_MAX})`,
        LogLevel.ERROR,
      );
      valid = false;
    }

    // Validate coding rate
    if (this.cr < RNodeInterface.CR_MIN || this.cr > RNodeInterface.CR_MAX) {
      rnsLog(
        `Invalid coding rate configured for ${this.name}: ${this.cr} ` +
          `(must be ${RNodeInterface.CR_MIN}-${RNodeInterface.CR_MAX})`,
        LogLevel.ERROR,
      );
      valid = false;
    }

    // Validate short-term airtime lock
    if (
      this.stAlock !== undefined &&
      (this.stAlock < RNodeInterface.ALOCK_MIN ||
        this.stAlock > RNodeInterface.ALOCK_MAX)
    ) {
      rnsLog(
        `Invalid short-term airtime limit configured for ${this.name}: ${this.stAlock}% ` +
          `(must be ${RNodeInterface.ALOCK_MIN}-${RNodeInterface.ALOCK_MAX})`,
        LogLevel.ERROR,
      );
      valid = false;
    }

    // Validate long-term airtime lock
    if (
      this.ltAlock !== undefined &&
      (this.ltAlock < RNodeInterface.ALOCK_MIN ||
        this.ltAlock > RNodeInterface.ALOCK_MAX)
    ) {
      rnsLog(
        `Invalid long-term airtime limit configured for ${this.name}: ${this.ltAlock}% ` +
          `(must be ${RNodeInterface.ALOCK_MIN}-${RNodeInterface.ALOCK_MAX})`,
        LogLevel.ERROR,
      );
      valid = false;
    }

    if (valid) {
      rnsLog(`Configuration validated for ${this.name}`, LogLevel.DEBUG);
    }

    return valid;
  }
  /**
   * Set or query current LoRa radio frequency.
   * @param {number} freq Frequency in Hz (int32); 0 to query current value
   * @param {boolean} query if true, notify when the value arrives
   */
  async setAskFrequency(freq: number): Promise<void> {
    const data = Buffer.alloc(5);
    data[0] = KISS.CMD_FREQUENCY;
    data.writeUInt32BE(freq, 1);
    await this.sendCommand(data);
  }

  /**
   * Set or query current TX power.
   * @param {number} txp TX power in dBm; 0xFF to query current value. Must be in range 0-37 dBm.
   *    Values outside this range will be clamped by RNode device.
   */
  async setAskTxPower(txp: number): Promise<void> {
    const data = Buffer.from([KISS.CMD_TXPOWER, txp & 0xff]);
    await this.sendCommand(data);
  }

  /**
   * Set or query current LoRa bandwidth.
   * @param {number} bw Bandwidth in Hz (int32); 0 to query current value
   */
  async setAskBandwidth(bw: number): Promise<void> {
    const data = Buffer.alloc(5);
    data[0] = KISS.CMD_BANDWIDTH;
    data.writeUInt32BE(bw, 1);
    await this.sendCommand(data);
  }

  /**
   * Set or query current spreading factor.
   * @param {number} sf Spreading factor (7-12); 0xFF to query current value
   * If the spreading factor exceeds the range, RNode device will clamp it to valid values.
   */
  async setAskSpreadingFactor(sf: number): Promise<void> {
    await this.sendCommand(Buffer.from([KISS.CMD_SF, sf & 0xff]));
  }

  /**
   * Set or query current coding rate.
   * @param {number} cr Coding rate denominator (5-8); 0xFF to query current value
   * If the coding rate exceeds the range, RNode device will clamp it to valid values.
   */
  async setAskCodingRate(cr: number): Promise<void> {
    await this.sendCommand(Buffer.from([KISS.CMD_CR, cr & 0xff]));
  }

  /**
   * Set short-time airtime limits.
   * @param {number} staLock airtime limit in percent (float, 0.0-100.0)
   * 0.0 means no limit
   */
  async setAskShortAirtimeLimits(staLock: number): Promise<void> {
    staLock = staLock > 100 || staLock < 0 ? 0 : staLock * 100; // convert to int16 (x 0.01%)
    staLock = staLock & 0xffff;
    await this.sendCommand(
      Buffer.from([KISS.CMD_ST_ALOCK, staLock >> 8, staLock]),
    );
  }

  /**
   * Set long-time airtime limits.
   * @param {number} ltaLock airtime limit in percent (float, 0.0-100.0)
   * 0.0 means no limit
   */
  async setAskLongAirtimeLimits(ltaLock: number): Promise<void> {
    ltaLock = ltaLock > 100 || ltaLock < 0 ? 0 : ltaLock * 100; // convert to int16 (x 0.01%)
    ltaLock = ltaLock & 0xffff;
    await this.sendCommand(
      Buffer.from([KISS.CMD_LT_ALOCK, ltaLock >> 8, ltaLock]),
    );
  }

  /**
   * Query board/model ID from RNode device
   * @returns {Promise<void>}
   */
  async queryBoard(): Promise<void> {
    await this.sendCommand(Buffer.from([KISS.CMD_BOARD]));
  }

  /**
   * Sends a KISS command (fire-and-forget).
   *
   * Can accept Buffer - the full KISS frame to send as-is,
   *
   * Device may respond asynchronously to a request,
   * the response will be processed by processCompleteFrame().
   *
   * @param {Buffer} data - Command data to send (will be wrapped in KISS frame)
   * @returns {Promise<void>}
   * @throws {Error} If connection unavailable or write fails
   * @private
   */
  private async sendCommand(data: Buffer): Promise<void> {
    if (!this.connection || !this.connection.isConnected()) {
      throw new Error("Connection not available");
    }
    try {
      const frame = this.kiss.encode(data, true); // Wraps data in KISS frame and handles escaping
      await this.connection.write(frame);
      rnsLog(`Sent command 0x${frame[1].toString(16)}`, LogLevel.VERBOSE);
    } catch (error) {
      rnsLog(
        `Error sending command 0x${data[0].toString(16).padStart(2, "0")}: ${(error as Error).message}`,
        LogLevel.ERROR,
      );
      throw error;
    }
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

    if (portLower.startsWith("tcp://")) {
      this.carrierType = "tcp";
      // Extract host:port from tcp://host:port
      this.parsedPort = this.port.substring(6); // Remove 'tcp://' prefix
    } else if (portLower.startsWith("ble://")) {
      this.carrierType = "ble";
      // Extract device name or address from ble://name or ble://address
      this.parsedPort = this.port.substring(6); // Remove 'ble://' prefix
    } else {
      // Default to serial for plain paths
      this.carrierType = "serial";
      this.parsedPort = this.port; // Use as-is
    }

    rnsLog(
      `Detected carrier type: ${this.carrierType} for RNode ${this.name}`,
      LogLevel.DEBUG,
    );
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
        case "serial":
          await this.openSerialConnection();
          break;
        case "tcp":
          await this.openTCPConnection();
          break;
        case "ble":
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
    rnsLog(
      `Opening RNode on serial port ${this.parsedPort}...`,
      LogLevel.VERBOSE,
    );

    const config: SerialConfig = {
      path: this.parsedPort,
      baudRate: 115200, // RNode firmware default
      dataBits: 8,
      parity: "none",
      stopBits: 1,
    };

    this.connection = new SerialConnection(config);
    this.setupConnectionHandlers();

    try {
      // Open connection and configure device
      await this.connection.open();
      rnsLog(`RNode serial port ${this.parsedPort} opened`, LogLevel.VERBOSE);

      // Wait briefly for port to stabilize, then configure
      await new Promise((resolve) => setTimeout(resolve, 100));
      await this.initRadio();

      // Wait for configuration to complete and device to be ready
      await new Promise((resolve) => setTimeout(resolve, 500));
    } catch (err) {
      rnsLog(
        `Failed to open RNode serial port: ${(err as Error).message}`,
        LogLevel.ERROR,
      );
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
    const parts = this.parsedPort.split(":");
    const host = parts[0];
    const port = parts.length > 1 ? parseInt(parts[1]) : 4242; // Default RNode TCP port

    const config: TCPConfig = {
      host,
      port,
      timeout: 5000,
      keepAlive: true,
    };

    this.connection = new TCPConnection(config);
    this.setupConnectionHandlers();

    try {
      // Open connection and configure device
      await this.connection.open();
      rnsLog(
        `TCP connection to ${this.parsedPort} established`,
        LogLevel.VERBOSE,
      );

      // Wait a bit longer for TCP connection to stabilize
      await new Promise((resolve) => setTimeout(resolve, 200));
      await this.initRadio();

      // Wait for configuration to complete and device to be ready
      await new Promise((resolve) => setTimeout(resolve, 500));
    } catch (err) {
      rnsLog(
        `Failed to open RNode TCP connection: ${(err as Error).message}`,
        LogLevel.ERROR,
      );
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
    const isMacAddress = /^[0-9a-f]{2}(:[0-9a-f]{2}){5}$/i.test(
      this.parsedPort,
    );

    const config: BLEConfig = {
      name: isMacAddress ? undefined : this.parsedPort,
      address: isMacAddress ? this.parsedPort : undefined,
      // Note: BLEConnection will use Nordic UART Service by default
      timeout: 5000,
    };

    this.connection = new BLEConnection(config);
    this.setupConnectionHandlers();

    try {
      // Open connection and configure device
      await this.connection.open();
      rnsLog(
        `BLE connection to ${this.parsedPort} established`,
        LogLevel.VERBOSE,
      );

      // Wait for BLE connection to stabilize
      await new Promise((resolve) => setTimeout(resolve, 200));
      await this.initRadio();

      // Wait for configuration to complete and device to be ready
      await new Promise((resolve) => setTimeout(resolve, 500));
    } catch (err) {
      rnsLog(
        `Failed to open RNode BLE connection: ${(err as Error).message}`,
        LogLevel.ERROR,
      );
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
    this.connection.removeAllListeners("data");
    this.connection.removeAllListeners("disconnect");
    this.connection.removeAllListeners("error");
    this.connection.removeAllListeners("connect");

    // Handle incoming data - push to queue and schedule KISS processing
    this.connection.on("data", (data: Buffer) => {
      try {
        rnsLog(
          `RNode ${this.name} received ${data.length} bytes from serial`,
          LogLevel.EXTREME,
        );
        this.chunkQueue.push(data);
        setImmediate(() => this.processKISSData());
      } catch (e) {
        rnsLog(
          `Error handling incoming data: ${(e as Error).message}`,
          LogLevel.ERROR,
        );
      }
    });

    // Handle disconnect - trigger reconnection if not intentional
    this.connection.on("disconnect", () => {
      rnsLog(
        `RNode connection ${this.portOriginal} disconnected`,
        LogLevel.WARNING,
      );
      this.online = false;

      if (this.shouldReconnect && !this.reconnecting) {
        rnsLog(`Attempting to reconnect RNode ${this.name}...`, LogLevel.INFO);
        this.reconnect().catch((e) => {
          rnsLog(
            `Failed to reconnect: ${(e as Error).message}`,
            LogLevel.ERROR,
          );
        });
      }
    });

    // Handle connection errors
    this.connection.on("error", (err: Error) => {
      rnsLog(
        `RNode connection error for ${this.portOriginal}: ${err.message}`,
        LogLevel.ERROR,
      );
      this.online = false;
    });

    // Handle successful connection
    this.connection.on("connect", () => {
      rnsLog(
        `RNode ${this.name} connected on ${this.portOriginal}`,
        LogLevel.VERBOSE,
      );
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

    try {
      rnsLog(
        `Reconnecting RNode ${this.name} on ${this.portOriginal}...`,
        LogLevel.VERBOSE,
      );

      if (this.connection) {
        await this.connection.open();
        // Connection opened successfully, wait then configure
        this.configureTimeout = setTimeout(() => {
          this.initRadio();
        }, 200);

        rnsLog(`Successfully reconnected RNode ${this.name}`, LogLevel.INFO);
      }

      this.reconnecting = false;
    } catch (e) {
      rnsLog(
        `Reconnect attempt failed for ${this.name}: ${(e as Error).message}`,
        LogLevel.DEBUG,
      );

      this.reconnecting = false;

      // Schedule another reconnection attempt if we should keep trying
      if (this.shouldReconnect && !this.online) {
        this.reconnectionTimeout = setTimeout(() => {
          this.reconnect();
        }, RECONNECT_DELAY);
      }
    }
  }

  /**
   * Initializes the RNode radio device.
   *
   * Complete initialization sequence:
   * 1. Detect device and query capabilities
   * 2. Validate firmware version compatibility
   * 3. Configure radio parameters (frequency, bandwidth, power, SF, CR)
   * 4. Enable radio transceiver
   * 5. Validate configuration was accepted
   * 6. Set interface ready and emit 'ready' event
   *
   * This is the main entry point for device initialization, called after
   * physical connection is established. Uses event-driven async/await pattern
   * throughout for Node.js compatibility.
   *
   * @returns {Promise<void>}
   * @throws {Error} If device detection fails
   * @throws {Error} If firmware validation fails
   * @throws {Error} If radio configuration fails
   * @private
   */
  private async initRadio(): Promise<void> {
    if (!this.connection || !this.connection.isConnected()) {
      throw new Error("Cannot initialize RNode: connection not open");
    }

    try {
      // Step 1: Detect device
      await this.detectDevice();

      // Step 2: Validate firmware
      await this.checkFirmwareVersion();

      // Step 3: Configure radio parameters
      await this.setRadioParameters();

      // Step 4: Enable radio
      await this.enableRadio();

      // Step 5: Validate configuration
      await this.validateConfiguration();

      // Step 6: Calculate bitrate
      this.updateBitrate();

      // Step 7: Start monitoring
      this.startFrameTimeoutMonitoring();
      this.startHeartbeatMonitoring();

      // Step 8: Mark ready
      this.online = true;
      this.interfaceReady = true;

      // Start ID beacon timer if configured
      this.startIdBeacon();

      rnsLog(`${this.name} is initialized and ready`, LogLevel.INFO);
      this.emit("ready");
    } catch (error) {
      rnsLog(
        `Failed to initialize RNode ${this.name}: ${(error as Error).message}`,
        LogLevel.ERROR,
      );
      this.online = false;
      this.interfaceReady = false;
      throw error;
    }
  }

  /**
   * Detects RNode device and queries device information.
   *
   * Sends detection sequence and waits for device response:
   * - CMD_DETECT with DETECT_REQ
   * - CMD_FW_VERSION query
   * - CMD_PLATFORM query
   * - CMD_MCU query
   *
   * Sets detected flag when device responds with DETECT_RESP.
   * Firmware info is stored in majVersion/minVersion properties.
   *
   * @returns {Promise<void>}
   * @throws {Error} If device does not respond to detection sequence
   * @private
   */
  private async detectDevice(): Promise<void> {
    rnsLog(`Detecting RNode device ${this.name}...`, LogLevel.DEBUG);

    this.detected = false;
    this.detect();

    // Wait for detection response (500ms timeout)
    const startTime = Date.now();
    const timeout = 500;

    while (!this.detected && Date.now() - startTime < timeout) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }

    if (!this.detected) {
      throw new Error(`Device detection timeout on ${this.name}`);
    }

    // Wait a bit more for platform/MCU info to arrive
    await new Promise((resolve) => setTimeout(resolve, 100));

    // Detect platform capabilities if we have the info
    if (this.platform !== undefined && this.mcu !== undefined) {
      this.detectPlatformCapabilities();
    }

    rnsLog(`RNode device ${this.name} detected successfully`, LogLevel.DEBUG);
  }

  /**
   * Validates that firmware version meets minimum requirements.
   *
   * Checks that firmware is version 1.52 or higher.
   * Waits for firmware version response if not yet received.
   *
   * @returns {Promise<void>}
   * @throws {Error} If firmware version is incompatible
   * @private
   */
  private async checkFirmwareVersion(): Promise<void> {
    // Wait for firmware version to be received (500ms timeout)
    const startTime = Date.now();
    const timeout = 500;

    while (
      (!this.majVersion || !this.minVersion) &&
      Date.now() - startTime < timeout
    ) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }

    if (!this.majVersion || !this.minVersion) {
      throw new Error(`No firmware version received from ${this.name}`);
    }

    if (!this.firmwareOk) {
      throw new Error(
        `RNode ${this.name} firmware v${this.majVersion}.${this.minVersion} is incompatible. ` +
          `Required: v${RNodeInterface.REQUIRED_FW_VER_MAJ}.${RNodeInterface.REQUIRED_FW_VER_MIN} or higher`,
      );
    }

    rnsLog(
      `RNode ${this.name} firmware v${this.majVersion}.${this.minVersion} validated`,
      LogLevel.DEBUG,
    );
  }

  /**
   * Configures radio parameters on the RNode device.
   *
   * Sends KISS commands to set:
   * - Frequency (Hz)
   * - Bandwidth (Hz)
   * - TX Power (dBm)
   * - Spreading Factor (7-12)
   * - Coding Rate (5-8)
   *
   * Small delays between commands allow device to process each setting.
   *
   * @returns {Promise<void>}
   * @throws {Error} If command transmission fails
   * @private
   */
  private async setRadioParameters(): Promise<void> {
    if (!this.connection) {
      throw new Error("Connection not available");
    }

    rnsLog(`Configuring radio parameters for ${this.name}...`, LogLevel.DEBUG);

    try {
      // Set frequency
      await this.setAskFrequency(this.frequency);
      await this.delay(10);

      // Set bandwidth
      await this.setAskBandwidth(this.bandwidth);
      await this.delay(10);

      // Set TX power
      await this.setAskTxPower(this.txpower);
      await this.delay(10);

      // Set spreading factor
      await this.setAskSpreadingFactor(this.sf);
      await this.delay(10);

      // Set coding rate
      await this.setAskCodingRate(this.cr);
      await this.delay(10);

      // Set short-term airtime lock if configured
      if (this.stAlock !== undefined) {
        await this.setAskShortAirtimeLimits(this.stAlock);
        await this.delay(10);
      }

      // Set long-term airtime lock if configured
      if (this.ltAlock !== undefined) {
        await this.setAskLongAirtimeLimits(this.ltAlock);
        await this.delay(10);
      }

      rnsLog(`Radio parameters configured for ${this.name}`, LogLevel.DEBUG);
    } catch (error) {
      throw new Error(
        `Failed to set radio parameters: ${(error as Error).message}`,
      );
    }
  }

  /**
   * Enables the radio transceiver.
   *
   * Sends CMD_RADIO_STATE command to power on the LoRa transceiver.
   * Waits for device to acknowledge and report radio state.
   *
   * @returns {Promise<void>}
   * @throws {Error} If radio enable command fails
   * @private
   */
  private async enableRadio(): Promise<void> {
    const data = Buffer.from([KISS.CMD_RADIO_STATE, 0x01]); // 0x01 = enable
    await this.sendCommand(data);
    rnsLog(`Radio transceiver enabled for ${this.name}`, LogLevel.DEBUG);
  }

  /**
   * Disables the radio transceiver.
   *
   * Sends CMD_RADIO_STATE command to power off the LoRa transceiver.
   * Waits for device to acknowledge and report radio state.
   *
   * @returns {Promise<void>}
   * @throws {Error} If radio disable command fails
   * @private
   */
  private async disableRadio(): Promise<void> {
    const data = Buffer.from([KISS.CMD_RADIO_STATE, 0x00]); // 0x00 = disable
    await this.sendCommand(data);
    rnsLog(`Radio transceiver disabled for ${this.name}`, LogLevel.DEBUG);
  }

  /**
   * Sends a hard reset command to the RNode device.
   *
   * Forces the device to restart, reinitializing all hardware and firmware.
   * Use with caution - device will be offline for several seconds during reset.
   * Interface will need to be reconfigured after reset.
   *
   * @returns {Promise<void>}
   * @throws {Error} If command fails
   */
  async hardReset(): Promise<void> {
    const command = Buffer.from([KISS.FEND, KISS.CMD_RESET, 0xf8, KISS.FEND]);
    await this.sendCommand(command);

    // Device will be offline for ~2.25 seconds
    this.online = false;
    this.detected = false;
    this.firmwareOk = false;

    rnsLog(
      `Hard reset sent to ${this.name}, device restarting...`,
      LogLevel.INFO,
    );

    // Wait for device to restart
    await this.delay(2250);
  }

  /**
   * Sends leave command to notify device that host is disconnecting.
   *
   * Graceful disconnect notification allows device to clean up resources
   * and enter low-power state if appropriate. Should be called before
   * closing connection when possible.
   *
   * @returns {Promise<void>}
   */
  async leave(): Promise<void> {
    if (!this.connection || !this.connection.isConnected()) {
      return; // Silently return if already disconnected
    }

    try {
      rnsLog(`Sending leave command to ${this.name}`, LogLevel.DEBUG);
      const command = Buffer.from([KISS.FEND, KISS.CMD_LEAVE, 0xff, KISS.FEND]);
      await this.connection.write(command);
      await this.delay(100); // Give device time to process
    } catch (error) {
      rnsLog(
        `Error sending leave command to ${this.name}: ${(error as Error).message}`,
        LogLevel.WARNING,
      );
    }
  }

  /**
   * Enables external framebuffer mode on ESP32 devices with displays.
   *
   * Allows host to control display content directly by writing framebuffer data.
   * Device will stop updating display internally and wait for host commands.
   *
   * @returns {Promise<void>}
   * @throws {Error} If device has no display or command fails
   */
  async enableExternalFramebuffer(): Promise<void> {
    if (!this.hasDisplay) {
      throw new Error(`${this.name} does not have display support`);
    }

    if (!this.connection || !this.connection.isConnected()) {
      throw new Error("Connection not available");
    }

    const command = Buffer.from([KISS.FEND, KISS.CMD_FB_EXT, 0x01, KISS.FEND]);
    await this.connection.write(command);
    rnsLog(`Enabled external framebuffer on ${this.name}`, LogLevel.DEBUG);
  }

  /**
   * Disables external framebuffer mode, returning display control to device.
   *
   * Device will resume internal display updates (e.g., showing status info).
   *
   * @returns {Promise<void>}
   * @throws {Error} If device has no display or command fails
   */
  async disableExternalFramebuffer(): Promise<void> {
    if (!this.hasDisplay) {
      throw new Error(`${this.name} does not have display support`);
    }

    if (!this.connection || !this.connection.isConnected()) {
      throw new Error("Connection not available");
    }

    const command = Buffer.from([KISS.FEND, KISS.CMD_FB_EXT, 0x00, KISS.FEND]);
    await this.connection.write(command);
    rnsLog(`Disabled external framebuffer on ${this.name}`, LogLevel.DEBUG);
  }

  /**
   * Writes a single line to the device framebuffer.
   *
   * @param {number} line - Line number (0-based)
   * @param {Buffer} lineData - Line data (8 bytes for 64-pixel width, 1 bit per pixel)
   * @returns {Promise<void>}
   * @throws {Error} If device has no display or command fails
   */
  async writeFramebuffer(line: number, lineData: Buffer): Promise<void> {
    if (!this.hasDisplay) {
      throw new Error(`${this.name} does not have display support`);
    }

    if (!this.connection || !this.connection.isConnected()) {
      throw new Error("Connection not available");
    }

    if (lineData.length !== RNodeInterface.FB_BYTES_PER_LINE) {
      throw new Error(
        `Line data must be ${RNodeInterface.FB_BYTES_PER_LINE} bytes, got ${lineData.length}`,
      );
    }

    const lineByte = Buffer.from([line]);
    const data = Buffer.concat([lineByte, lineData]);
    const escapedData = KISS.escape(data);
    const command = Buffer.concat([
      Buffer.from([KISS.FEND, KISS.CMD_FB_WRITE]),
      escapedData,
      Buffer.from([KISS.FEND]),
    ]);

    await this.connection.write(command);
  }

  /**
   * Displays an image on the device screen.
   *
   * Image data should be in raw bitmap format (1 bit per pixel).
   * Each line is 8 bytes (64 pixels wide). Total size depends on display height.
   *
   * @param {Buffer} imageData - Image data in raw bitmap format
   * @returns {Promise<void>}
   * @throws {Error} If device has no display
   */
  async displayImage(imageData: Buffer): Promise<void> {
    if (!this.hasDisplay) {
      throw new Error(`${this.name} does not have display support`);
    }

    const lines = Math.floor(
      imageData.length / RNodeInterface.FB_BYTES_PER_LINE,
    );

    for (let line = 0; line < lines; line++) {
      const lineStart = line * RNodeInterface.FB_BYTES_PER_LINE;
      const lineEnd = lineStart + RNodeInterface.FB_BYTES_PER_LINE;
      const lineData = imageData.subarray(lineStart, lineEnd);
      await this.writeFramebuffer(line, lineData);
    }

    rnsLog(`Displayed ${lines}-line image on ${this.name}`, LogLevel.DEBUG);
  }

  /**
   * Requests framebuffer data from device.
   *
   * Device will respond with CMD_FB_READ containing current framebuffer content.
   * Response is stored in rFramebuffer property.
   *
   * @returns {Promise<void>}
   * @throws {Error} If device has no display or command fails
   */
  async readFramebuffer(): Promise<void> {
    if (!this.hasDisplay) {
      throw new Error(`${this.name} does not have display support`);
    }

    if (!this.connection || !this.connection.isConnected()) {
      throw new Error("Connection not available");
    }

    const command = Buffer.from([KISS.FEND, KISS.CMD_FB_READ, 0x01, KISS.FEND]);
    this.rFramebufferReadtime = Date.now();
    await this.connection.write(command);
  }

  /**
   * Requests display content from device.
   *
   * Device will respond with CMD_DISP_READ containing current display content.
   * Response is stored in rDisp property.
   *
   * @returns {Promise<void>}
   * @throws {Error} If device has no display or command fails
   */
  async readDisplay(): Promise<void> {
    if (!this.hasDisplay) {
      throw new Error(`${this.name} does not have display support`);
    }

    if (!this.connection || !this.connection.isConnected()) {
      throw new Error("Connection not available");
    }

    const command = Buffer.from([
      KISS.FEND,
      KISS.CMD_DISP_READ,
      0x01,
      KISS.FEND,
    ]);
    this.rDispReadtime = Date.now();
    await this.connection.write(command);
  }

  /**
   * Starts periodic display content polling.
   *
   * Reads display content at regular intervals (default 1 second).
   * Useful for monitoring what device is displaying.
   *
   * @returns {void}
   */
  startDisplayUpdates(): void {
    if (!this.hasDisplay) {
      rnsLog(`${this.name} does not have display support`, LogLevel.WARNING);
      return;
    }

    if (this.shouldReadDisplay) {
      return; // Already running
    }

    this.shouldReadDisplay = true;

    const displayReadJob = async () => {
      if (this.shouldReadDisplay) {
        try {
          await this.readDisplay();
        } catch (error) {
          rnsLog(
            `Error reading display on ${this.name}: ${(error as Error).message}`,
            LogLevel.WARNING,
          );
        }

        // Schedule next read
        if (this.shouldReadDisplay) {
          this.displayReadJob = setTimeout(
            displayReadJob,
            this.readDisplayInterval * 1000,
          );
        }
      }
    };

    // Start first read
    displayReadJob();

    rnsLog(`Started display updates for ${this.name}`, LogLevel.DEBUG);
  }

  /**
   * Stops periodic display content polling.
   *
   * @returns {void}
   */
  stopDisplayUpdates(): void {
    this.shouldReadDisplay = false;

    if (this.displayReadJob) {
      clearTimeout(this.displayReadJob);
      this.displayReadJob = undefined;
    }

    rnsLog(`Stopped display updates for ${this.name}`, LogLevel.DEBUG);
  }

  /**
   * Starts periodic ID beacon transmission.
   *
   * Monitors first_tx time and sends ID beacons at configured intervals.
   * Called automatically when interface comes online if ID is configured.
   *
   * @returns {void}
   * @private
   */
  private startIdBeacon(): void {
    if (!this.shouldId || !this.idInterval || !this.idCallsign) {
      return; // ID beacon not configured
    }

    // Stop any existing timer
    if (this.idBeaconJob) {
      clearInterval(this.idBeaconJob);
    }

    // Check every second if ID beacon needs to be sent
    this.idBeaconJob = setInterval(() => {
      if (this.online && this.firstTx && this.idInterval && this.idCallsign) {
        const now = Date.now() / 1000; // seconds

        // Check if interval has elapsed since first transmission
        if (now > this.firstTx + this.idInterval) {
          rnsLog(
            `Interface ${this.name} is transmitting beacon data: ${this.idCallsign.toString("utf-8")}`,
            LogLevel.DEBUG,
          );

          // Send ID beacon (this will reset firstTx in processOutgoing)
          this.processOutgoing(this.idCallsign);
        }
      }
    }, 1000); // Check every second

    rnsLog(`Started ID beacon timer for ${this.name}`, LogLevel.DEBUG);
  }

  /**
   * Stops periodic ID beacon transmission.
   *
   * @returns {void}
   * @private
   */
  private stopIdBeacon(): void {
    if (this.idBeaconJob) {
      clearInterval(this.idBeaconJob);
      this.idBeaconJob = undefined;
      rnsLog(`Stopped ID beacon timer for ${this.name}`, LogLevel.DEBUG);
    }
  }

  /**
   * Validates that device accepted the configuration.
   *
   * Waits for device to report back all configured parameters,
   * then compares them against requested values to ensure device
   * accepted the configuration.
   *
   * @returns {Promise<void>}
   * @throws {Error} If configuration validation fails
   * @private
   */
  private async validateRadioConfiguration(): Promise<void> {
    rnsLog(
      `Validating radio configuration for ${this.name}...`,
      LogLevel.VERBOSE,
    );

    // Wait for device to report configuration (1000ms)
    await this.delay(1000);

    if (!this.validateRadioState()) {
      throw new Error(
        `Radio configuration validation failed for ${this.name}. ` +
          "Device rejected or did not acknowledge configuration parameters.",
      );
    }

    rnsLog(`Radio configuration validated for ${this.name}`, LogLevel.DEBUG);
  }

  /**
   * Async delay helper.
   *
   * @param {number} ms - Milliseconds to delay
   * @returns {Promise<void>}
   * @private
   */
  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  /**
   * Calculates theoretical bitrate based on LoRa parameters.
   *
   * LoRa bitrate formula:
   * bitrate = SF * (BW / (2^SF)) * (4 / (4 + CR))
   *
   * Where:
   * - SF: Spreading Factor (7-12)
   * - BW: Bandwidth in Hz
   * - CR: Coding Rate denominator (5-8, representing 4/5 to 4/8)
   *
   * Higher SF = slower but longer range
   * Higher BW = faster but shorter range
   * Higher CR = more error correction but slower
   *
   * Example calculations:
   * - SF7, BW125kHz, CR4/5: ~5470 bps
   * - SF12, BW125kHz, CR4/5: ~293 bps
   *
   * Note: This is theoretical maximum. Actual throughput is lower due to:
   * - Preamble overhead
   * - Header overhead
   * - KISS protocol framing
   * - Listen-before-talk delays
   * - Retransmissions
   *
   * @returns {void}
   * @private
   */
  private updateBitrate(): void {
    try {
      // Get parameters from device reports if available, otherwise use configured values
      const sf = this.rSf ?? this.sf;
      const bw = this.rBandwidth ?? this.bandwidth;
      const cr = this.rCr ?? this.cr;

      // Validate parameters
      if (sf < 7 || sf > 12) {
        rnsLog(
          `Invalid spreading factor ${sf} for bitrate calculation`,
          LogLevel.WARNING,
        );
        return;
      }

      if (bw <= 0) {
        rnsLog(
          `Invalid bandwidth ${bw} for bitrate calculation`,
          LogLevel.WARNING,
        );
        return;
      }

      if (cr < 5 || cr > 8) {
        rnsLog(
          `Invalid coding rate ${cr} for bitrate calculation`,
          LogLevel.WARNING,
        );
        return;
      }

      // Calculate symbol rate: BW / (2^SF)
      const symbolRate = bw / Math.pow(2, sf);

      // Calculate bit rate per symbol: SF bits per symbol
      const bitsPerSymbol = sf;

      // Calculate coding rate factor: 4 / (4 + CR)
      // CR is the denominator, so CR=5 means 4/5, CR=6 means 4/6, etc.
      const codingRateFactor = 4 / (4 + cr);

      // Calculate theoretical bitrate
      const theoreticalBitrate = symbolRate * bitsPerSymbol * codingRateFactor;

      // Apply overhead factor (typically 80% efficiency with headers/preamble)
      const overheadFactor = 0.8;
      const effectiveBitrate = Math.floor(theoreticalBitrate * overheadFactor);

      // Update bitrate property
      this.bitrate = effectiveBitrate;

      rnsLog(
        `RNode ${this.name} bitrate updated: ${this.bitrate} bps ` +
          `(SF=${sf}, BW=${bw / 1000}kHz, CR=4/${cr})`,
        LogLevel.DEBUG,
      );
    } catch (error) {
      rnsLog(
        `Error calculating bitrate for ${this.name}: ${(error as Error).message}`,
        LogLevel.WARNING,
      );
    }
  }

  /**
   * Starts frame timeout monitoring.
   *
   * Monitors for incomplete KISS frames that never receive FEND terminator.
   * If a frame is started but not completed within frameTimeoutMs, the frame
   * is discarded and buffer is reset.
   *
   * Self-scheduling job that runs continuously while interface is active.
   *
   * @returns {void}
   * @private
   */
  private startFrameTimeoutMonitoring(): void {
    // Clear any existing timeout
    if (this.frameTimeout) {
      clearTimeout(this.frameTimeout);
    }

    // Schedule frame timeout check
    this.frameTimeout = setTimeout(() => {
      this.checkFrameTimeout();
    }, 1000); // Check every second
  }

  /**
   * Checks for incomplete frames that have timed out.
   *
   * If command buffer has data but hasn't been completed within timeout period,
   * assumes frame was corrupted or incomplete and resets the buffer.
   *
   * Self-schedules next check.
   *
   * @returns {void}
   * @private
   */
  private checkFrameTimeout(): void {
    const now = Date.now();

    // Check if we have an incomplete frame that has timed out
    if (this.commandBuffer.length > 0 && this.lastFrameTime > 0) {
      const frameAge = now - this.lastFrameTime;

      if (frameAge > this.frameTimeoutMs) {
        rnsLog(
          `RNode ${this.name} incomplete frame timeout (${frameAge}ms), ` +
            `discarding ${this.commandBuffer.length} bytes`,
          LogLevel.WARNING,
        );

        // Reset frame state
        this.commandBuffer = Buffer.alloc(0);
        this.lastFrameTime = 0;
      }
    }

    // Self-schedule next check if interface is online
    if (this.online && this.connection) {
      this.startFrameTimeoutMonitoring();
    }
  }

  /**
   * Starts heartbeat monitoring to detect unresponsive device.
   *
   * Monitors device responsiveness by tracking time since last received frame.
   * If no frames received within heartbeatTimeoutMs, assumes device is
   * unresponsive and triggers reconnection.
   *
   * Self-scheduling job that runs continuously while interface is active.
   *
   * @returns {void}
   * @private
   */
  private startHeartbeatMonitoring(): void {
    // Clear any existing interval
    if (this.heartbeatInterval) {
      clearInterval(this.heartbeatInterval);
    }

    // Update last heartbeat
    this.lastHeartbeat = Date.now();

    // Schedule heartbeat checks every 10 seconds
    this.heartbeatInterval = setInterval(() => {
      this.checkHeartbeat();
    }, 10000);
  }

  /**
   * Checks if device has responded recently.
   *
   * If no response received within heartbeatTimeoutMs, assumes device
   * is offline or unresponsive and initiates reconnection.
   *
   * @returns {void}
   * @private
   */
  private checkHeartbeat(): void {
    const now = Date.now();
    const timeSinceHeartbeat = now - this.lastHeartbeat;

    if (timeSinceHeartbeat > this.heartbeatTimeoutMs) {
      rnsLog(
        `RNode ${this.name} heartbeat timeout (${timeSinceHeartbeat}ms since last response)`,
        LogLevel.WARNING,
      );

      // Mark interface offline
      this.online = false;

      // Trigger reconnection if enabled
      if (this.shouldReconnect && !this.reconnecting) {
        this.reconnect().catch((err) => {
          rnsLog(
            `Reconnect after heartbeat timeout failed: ${err.message}`,
            LogLevel.DEBUG,
          );
        });
      }
    }
  }

  /**
   * Stops all timeout monitoring.
   *
   * Clears frame timeout and heartbeat monitoring timers.
   * Called when interface is being detached or going offline.
   *
   * @returns {void}
   * @private
   */
  private stopTimeoutMonitoring(): void {
    if (this.frameTimeout) {
      clearTimeout(this.frameTimeout);
      this.frameTimeout = undefined;
    }

    if (this.heartbeatInterval) {
      clearInterval(this.heartbeatInterval);
      this.heartbeatInterval = undefined;
    }
  }

  /**
   * Updates heartbeat timestamp.
   *
   * Called whenever any valid frame is received from device,
   * indicating device is responsive.
   *
   * @returns {void}
   * @private
   */
  private updateHeartbeat(): void {
    this.lastHeartbeat = Date.now();
  }

  /**
   * Detects platform capabilities based on platform and MCU identifiers.
   *
   * Different RNode hardware platforms have different capabilities:
   * - ESP32: Display, Bluetooth, battery monitoring, temperature sensor
   * - AVR (1284P): Basic LoRa only
   * - AVR (2560): Basic LoRa only
   * - NRF52: Bluetooth, battery monitoring
   *
   * Sets capability flags and readable platform/MCU names.
   * Called after platform and MCU are detected.
   *
   * @returns {void}
   * @private
   */
  private detectPlatformCapabilities(): void {
    // Reset capabilities
    this.hasDisplay = false;
    this.hasBluetooth = false;
    this.hasBattery = false;
    this.hasTemperature = false;

    // Detect platform capabilities
    if (this.platform === RNodeInterface.PLATFORM_ESP32) {
      this.platformName = "ESP32";
      this.hasDisplay = true;
      this.hasBluetooth = true;
      this.hasBattery = true;
      this.hasTemperature = true;

      if (this.mcu === RNodeInterface.MCU_ESP32) {
        this.mcuName = "ESP32";
      }
    } else if (this.platform === RNodeInterface.PLATFORM_AVR) {
      this.platformName = "AVR";

      if (this.mcu === RNodeInterface.MCU_1284P) {
        this.mcuName = "ATmega1284P";
      } else if (this.mcu === RNodeInterface.MCU_2560) {
        this.mcuName = "ATmega2560";
      }
    } else if (this.platform === RNodeInterface.PLATFORM_NRF52) {
      this.platformName = "NRF52";
      this.hasBluetooth = true;
      this.hasBattery = true;

      if (this.mcu === RNodeInterface.MCU_NRF52) {
        this.mcuName = "NRF52840";
      }
    } else {
      this.platformName = `Unknown (0x${(this.platform ?? 0).toString(16)})`;
      this.mcuName = `Unknown (0x${(this.mcu ?? 0).toString(16)})`;
    }

    rnsLog(
      `RNode ${this.name} platform detected: ${this.platformName} / ${this.mcuName}`,
      LogLevel.DEBUG,
    );

    if (this.hasDisplay) {
      rnsLog(`  - Display support available`, LogLevel.DEBUG);
    }
    if (this.hasBluetooth) {
      rnsLog(`  - Bluetooth support available`, LogLevel.DEBUG);
    }
    if (this.hasBattery) {
      rnsLog(`  - Battery monitoring available`, LogLevel.DEBUG);
    }
    if (this.hasTemperature) {
      rnsLog(`  - Temperature sensor available`, LogLevel.DEBUG);
    }
  }

  /**
   * Gets the platform name.
   *
   * @returns {string} Human-readable platform name
   */
  getPlatformName(): string {
    return this.platformName;
  }

  /**
   * Gets the MCU name.
   *
   * @returns {string} Human-readable MCU name
   */
  getMcuName(): string {
    return this.mcuName;
  }

  /**
   * Checks if device has display support.
   *
   * @returns {boolean} True if device has display
   */
  hasDisplaySupport(): boolean {
    return this.hasDisplay;
  }

  /**
   * Checks if device has Bluetooth support.
   *
   * @returns {boolean} True if device has Bluetooth
   */
  hasBluetoothSupport(): boolean {
    return this.hasBluetooth;
  }

  /**
   * Checks if device has battery monitoring.
   *
   * @returns {boolean} True if device has battery monitoring
   */
  hasBatteryMonitoring(): boolean {
    return this.hasBattery;
  }

  /**
   * Checks if device has temperature sensor.
   *
   * @returns {boolean} True if device has temperature sensor
   */
  hasTemperatureSensor(): boolean {
    return this.hasTemperature;
  }

  /**
   * Gets battery level if available.
   *
   * @returns {number | undefined} Battery level (0-255) or undefined if not available
   */
  getBatteryLevel(): number | undefined {
    return this.hasBattery ? this.rBattery : undefined;
  }

  /**
   * Gets device temperature if available.
   *
   * @returns {number | undefined} Temperature in Celsius or undefined if not available
   */
  getTemperature(): number | undefined {
    return this.hasTemperature ? this.rTemperature : undefined;
  }

  /**
   * Gets battery state code.
   *
   * @returns {number} Battery state constant (BATTERY_STATE_*)
   */
  getBatteryState(): number {
    return this.rBatteryState;
  }

  /**
   * Gets human-readable battery state string.
   *
   * @returns {string} Battery state: "Unknown", "Discharging", "Charging", or "Charged"
   */
  getBatteryStateString(): string {
    switch (this.rBatteryState) {
      case RNodeInterface.BATTERY_STATE_CHARGED:
        return "Charged";
      case RNodeInterface.BATTERY_STATE_CHARGING:
        return "Charging";
      case RNodeInterface.BATTERY_STATE_DISCHARGING:
        return "Discharging";
      default:
        return "Unknown";
    }
  }

  /**
   * Gets battery charge percentage.
   *
   * @returns {number} Battery charge percentage (0-100)
   */
  getBatteryPercent(): number {
    return this.rBatteryPercent;
  }

  /**
   * Gets the RSSI of the last received packet.
   *
   * @returns {number | undefined} RSSI in dB or undefined if not available
   */
  getLastRssi(): number | undefined {
    return this.rStatRssi;
  }

  /**
   * Gets the SNR of the last received packet.
   *
   * @returns {number | undefined} SNR or undefined if not available
   */
  getLastSnr(): number | undefined {
    return this.rStatSnr;
  }

  /**
   * Gets the current noise floor.
   *
   * @returns {number | undefined} Noise floor in dB or undefined if not available
   */
  getNoiseFloor(): number | undefined {
    return this.rNoiseFloor;
  }

  /**
   * Gets the current RSSI reading.
   *
   * @returns {number | undefined} Current RSSI in dB or undefined if not available
   */
  getCurrentRssi(): number | undefined {
    return this.rCurrentRssi;
  }

  /**
   * Sets the announce rate target for this interface.
   *
   * Called by Transport layer to configure rate limiting for announces.
   * The interface can use this information to prioritize traffic or
   * adjust transmission scheduling.
   *
   * @param {number} rateTarget - Target announce rate (announces per time unit)
   * @returns {void}
   */
  setAnnounceRateTarget(rateTarget: number): void {
    this.announceRateTarget = rateTarget;
    rnsLog(
      `RNode ${this.name} announce rate target set to ${rateTarget}`,
      LogLevel.DEBUG,
    );
  }

  /**
   * Gets the current announce rate target.
   *
   * @returns {number | undefined} Current announce rate target or undefined if not set
   */
  getAnnounceRateTarget(): number | undefined {
    return this.announceRateTarget;
  }

  /**
   * Legacy method for backward compatibility.
   * Calls initRadio() to perform full initialization sequence.
   *
   * @deprecated Use initRadio() instead
   * @private
   */
  private async configureDevice(): Promise<void> {
    await this.initRadio();
  }

  /**
   * Process KISS data from RNode device - extracts frames from chunk queue.
   *
   * This is the KISS handler that exclusively:
   * - Shifts chunks from chunkQueue (no one else can shift)
   * - Maintains the frame buffer (framedata) exclusively
   * - Extracts complete frames and pushes to frameQueue
   *
   * Process:
   * 1. Shift chunk from chunkQueue and append to frame buffer
   * 2. Extract all complete frames (data between FEND markers)
   * 3. KISS-unescape frames and push to frameQueue
   * 4. Schedule processCompleteFrame if frames are ready
   * 5. Schedule next processKISSData if more chunks queued
   */
  private processKISSData(): void {
    // Prevent concurrent execution (defensive, shouldn't happen in single-threaded Node.js)
    if (this.processingKISS) {
      return;
    }

    this.processingKISS = true;

    try {
      // C.1: Shift chunk from queue and append to frame buffer
      const chunk = this.chunkQueue.shift();
      if (!chunk) {
        return; // Queue empty, nothing to process
      }

      this.framedata = Buffer.concat([this.framedata, chunk]);

      // C.2: Extract all complete frames (up to FEND)
      let fendIndex = this.framedata.indexOf(KISS.FEND);
      while (fendIndex >= 0) {
        // Extract frame (everything before FEND, excluding FEND itself)
        const frame = this.framedata.subarray(0, fendIndex);

        // Remove frame and FEND from buffer, keep everything after FEND
        this.framedata = Buffer.from(this.framedata.subarray(fendIndex + 1));

        // KISS-unescape and push to frame queue
        if (frame.length > 0) {
          const unescapedFrame = this.kiss.unescape(frame);
          this.frameQueue.push(unescapedFrame);
        }

        // Check for more FENDs in the buffer
        fendIndex = this.framedata.indexOf(KISS.FEND);
      }

      // C.3: If frames are ready, trigger frame processing
      if (this.frameQueue.length > 0) {
        setImmediate(() => this.processCompleteFrame());
      }

      // If more chunks in queue, continue processing
      if (this.chunkQueue.length > 0) {
        setImmediate(() => this.processKISSData());
      }
    } finally {
      this.processingKISS = false;
    }
  }

  /**
   * Process complete KISS frames from the frame queue.
   *
   * Processes all frames currently in frameQueue. Each frame has already been
   * KISS-unescaped by processKISSData, so it's ready for command interpretation.
   *
   * Takes no parameters - reads directly from frameQueue which is populated by
   * the KISS handler.
   */
  private processCompleteFrame(): void {
    // Process all frames in queue
    while (this.frameQueue.length > 0) {
      const frame = this.frameQueue.shift()!;

      if (frame.length === 0) {
        continue; // Skip empty frames
      }

      const cmd = frame[0];
      const data = Buffer.from(frame.subarray(1));

      // Update heartbeat timestamp
      this.updateHeartbeat();

      switch (cmd) {
        case KISS.CMD_DATA:
          if (data.length > 0) {
            // Data frame - forward to application
            this.processIncoming(data);
          }
          break;

        case KISS.CMD_READY:
          rnsLog(`RNode ${this.name} reports ready`, LogLevel.DEBUG);
          // Process any queued packets
          // TODO: check impact, maybe we need to report ready state somewhere
          this.processQueue();
          break;

        case KISS.CMD_FREQUENCY:
          if (data.length === 4) {
            this.rFrequency =
              (data[0] << 24) | (data[1] << 16) | (data[2] << 8) | data[3];
            rnsLog(
              `RNode ${this.name} reports frequency ${this.rFrequency / 1000000} MHz`,
              LogLevel.DEBUG,
            );
          }
          break;

        case KISS.CMD_BANDWIDTH:
          if (data.length === 4) {
            this.rBandwidth =
              (data[0] << 24) | (data[1] << 16) | (data[2] << 8) | data[3];
            rnsLog(
              `RNode ${this.name} reports bandwidth ${this.rBandwidth / 1000} kHz`,
              LogLevel.DEBUG,
            );
          }
          break;

        case KISS.CMD_TXPOWER:
          if (data.length === 1) {
            this.rTxPower = data[0];
            rnsLog(
              `RNode ${this.name} reports TX power ${this.rTxPower} dBm`,
              LogLevel.DEBUG,
            );
          }
          break;

        case KISS.CMD_SF:
          if (data.length === 1) {
            this.rSf = data[0];
            rnsLog(
              `RNode ${this.name} reports spreading factor ${this.rSf}`,
              LogLevel.DEBUG,
            );
          }
          break;

        case KISS.CMD_CR:
          if (data.length === 1) {
            this.rCr = data[0];
            rnsLog(
              `RNode ${this.name} reports coding rate ${this.rCr}`,
              LogLevel.DEBUG,
            );
          }
          break;

        case KISS.CMD_RADIO_STATE:
          if (data.length === 1) {
            this.rState = data[0];
            if (this.rState) {
              rnsLog(`RNode ${this.name} radio is online`, LogLevel.DEBUG);
            } else {
              rnsLog(`RNode ${this.name} radio is offline`, LogLevel.DEBUG);
            }
          }
          break;

        case KISS.CMD_RADIO_LOCK:
          if (data.length === 1) {
            this.rLock = data[0];
          }
          break;

        case KISS.CMD_STAT_RX:
          if (data.length === 4) {
            this.rStatRx =
              (data[0] << 24) | (data[1] << 16) | (data[2] << 8) | data[3];
          }
          break;

        case KISS.CMD_STAT_TX:
          if (data.length === 4) {
            this.rStatTx =
              (data[0] << 24) | (data[1] << 16) | (data[2] << 8) | data[3];
          }
          break;

        case KISS.CMD_STAT_RSSI:
          if (data.length === 1) {
            this.rStatRssi = data[0] - 157; // RSSI_OFFSET
          }
          break;

        case KISS.CMD_STAT_SNR:
          if (data.length === 1) {
            // Convert to signed byte then multiply by 0.25
            this.rStatSnr = (data[0] > 127 ? data[0] - 256 : data[0]) * 0.25;
            try {
              const sfs = this.sf - 7;
              const snr = this.rStatSnr;
              const qSnrMin =
                RNodeInterface.Q_SNR_MIN_BASE - sfs * RNodeInterface.Q_SNR_STEP;
              const qSnrMax = RNodeInterface.Q_SNR_MAX;
              const qSnrSpan = qSnrMax - qSnrMin;
              const quality =
                Math.round(((snr - qSnrMin) / qSnrSpan) * 1000) / 10;
              this.rStatQ = Math.min(100, Math.max(0, quality));
            } catch (error) {}
          }
          break;

        case KISS.CMD_FW_VERSION:
          if (data.length === 2) {
            this.majVersion = data[0];
            this.minVersion = data[1];
            rnsLog(
              `RNode ${this.name} firmware v${this.majVersion}.${this.minVersion}`,
              LogLevel.DEBUG,
            );
            this.validateFirmware();
          }
          break;

        case KISS.CMD_PLATFORM:
          if (data.length === 1) {
            this.platform = data[0];
            // If we have both platform and MCU, detect capabilities
            if (this.mcu !== undefined) {
              this.detectPlatformCapabilities();
            }
          }
          break;

        case KISS.CMD_MCU:
          if (data.length === 1) {
            this.mcu = data[0];
            // If we have both platform and MCU, detect capabilities
            if (this.platform !== undefined) {
              this.detectPlatformCapabilities();
            }
          }
          break;

        case KISS.CMD_ST_ALOCK:
          if (data.length === 2) {
            const at = (data[0] << 8) | data[1];
            this.rStAlock = at / 100.0;
            rnsLog(
              `RNode ${this.name} short-term airtime limit ${this.rStAlock}%`,
              LogLevel.DEBUG,
            );
          }
          break;

        case KISS.CMD_LT_ALOCK:
          if (data.length === 2) {
            const at = (data[0] << 8) | data[1];
            this.rLtAlock = at / 100.0;
            rnsLog(
              `RNode ${this.name} long-term airtime limit ${this.rLtAlock}%`,
              LogLevel.DEBUG,
            );
          }
          break;

        case KISS.CMD_STAT_CHTM:
          if (data.length === 11) {
            const ats = (data[0] << 8) | data[1];
            const atl = (data[2] << 8) | data[3];
            const cus = (data[4] << 8) | data[5];
            const cul = (data[6] << 8) | data[7];
            const crs = data[8];
            const nfl = data[9];
            this.rAirtimeShort = ats / 100.0;
            this.rAirtimeLong = atl / 100.0;
            this.rChannelLoadShort = cus / 100.0;
            this.rChannelLoadLong = cul / 100.0;
            this.rCurrentRssi = crs - 157; // RSSI_OFFSET
            this.rNoiseFloor = nfl - 157; // RSSI_OFFSET
          }
          break;

        case KISS.CMD_STAT_BAT:
          if (data.length === 1) {
            this.rBattery = data[0];
          } else if (data.length === 2) {
            // Extended battery state with state + percentage
            this.rBatteryState = data[0];
            this.rBatteryPercent = data[1];
            rnsLog(
              `RNode ${this.name} battery: ${this.getBatteryStateString()} (${this.rBatteryPercent}%)`,
              LogLevel.DEBUG,
            );
          }
          break;

        case KISS.CMD_STAT_TEMP:
          if (data.length === 1) {
            this.rTemperature = data[0];
          }
          break;

        case KISS.CMD_FB_READ:
          if (data.length > 0) {
            this.rFramebuffer = data;
            this.rFramebufferLatency = Date.now() - this.rFramebufferReadtime;
            rnsLog(
              `RNode ${this.name} framebuffer read (${data.length} bytes, latency ${this.rFramebufferLatency}ms)`,
              LogLevel.DEBUG,
            );
          }
          break;

        case KISS.CMD_DISP_READ:
          if (data.length > 0) {
            this.rDisp = data;
            this.rDispLatency = Date.now() - this.rDispReadtime;
            rnsLog(
              `RNode ${this.name} display read (${data.length} bytes, latency ${this.rDispLatency}ms)`,
              LogLevel.DEBUG,
            );
          }
          break;

        case KISS.CMD_ERROR:
          if (data.length === 1) {
            const errorCode = data[0];
            const errorNames: Record<number, string> = {
              [KISS.ERROR_INITRADIO]: "INITRADIO",
              [KISS.ERROR_TXFAILED]: "TXFAILED",
              [KISS.ERROR_EEPROM_LOCKED]: "EEPROM_LOCKED",
              [KISS.ERROR_QUEUE_FULL]: "QUEUE_FULL",
              [KISS.ERROR_MEMORY_LOW]: "MEMORY_LOW",
              [KISS.ERROR_MODEM_TIMEOUT]: "MODEM_TIMEOUT",
            };
            const errorName = errorNames[errorCode] || `UNKNOWN(${errorCode})`;
            rnsLog(`RNode ${this.name} error: ${errorName}`, LogLevel.ERROR);
            this.online = false;
          }
          break;

        case KISS.CMD_DETECT:
          if (data.length === 1) {
            if (data[0] === KISS.DETECT_RESP) {
              this.detected = true;
              rnsLog(`RNode ${this.name} detected`, LogLevel.DEBUG);
            } else {
              this.detected = false;
            }
          }
          break;
      }
    } // end while loop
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
    this.emit("inbound", data);
  }

  /**
   * Adds a packet to the transmission queue.
   * Used when interface is not ready to send immediately.
   */
  private queue(data: Buffer): void {
    this.packetQueue.push(data);
  }

  /**
   * Processes queued packets when interface becomes ready.
   * Called automatically when CMD_READY is received from device.
   * Sends one packet from queue and re-queues itself if more packets remain.
   */
  private processQueue(): void {
    if (this.packetQueue.length > 0) {
      const data = this.packetQueue.shift()!;
      this.interfaceReady = true;
      this.processOutgoing(data);
    } else {
      this.interfaceReady = true;
    }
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
    if (!this.online || !this.connection || !this.connection.isConnected())
      return;

    // Flow control: queue packet if interface not ready
    if (!this.interfaceReady) {
      this.queue(data);
      return;
    }

    try {
      // Check if we need to send ID beacon
      // Python logic: tracks first_tx time and resets it when ID beacon is sent
      if (this.shouldId && this.idInterval && this.idCallsign) {
        // If this IS the ID beacon itself, reset first_tx
        if (data.equals(this.idCallsign)) {
          this.firstTx = undefined;
        } else {
          // For regular data, track first transmission time
          if (!this.firstTx) {
            this.firstTx = Date.now() / 1000; // seconds
          }
        }
      }

      // If flow control enabled, mark interface as busy until CMD_READY received
      if (this.flowControl) {
        this.interfaceReady = false;
      }

      rnsLog(`RNode ${this.name} sending ${data.length} bytes`, LogLevel.DEBUG);
      const frame = this.kiss.encode(data);
      rnsLog(
        `RNode ${this.name} KISS frame is ${frame.length} bytes`,
        LogLevel.DEBUG,
      );

      // Write to connection
      this.connection.write(frame).catch((err) => {
        rnsLog(
          `Error transmitting via RNode ${this.name}: ${err.message}`,
          LogLevel.ERROR,
        );
        this.online = false;
        this.interfaceReady = true; // Reset on error
      });

      this.txb += data.length;
    } catch (e) {
      rnsLog(
        `Error transmitting via RNode: ${(e as Error).message}`,
        LogLevel.ERROR,
      );
      this.online = false;
      this.interfaceReady = true; // Reset on error
    }
  }

  /**
   * Sends device detection sequence to identify RNode and query firmware/platform info.
   *
   * Detection sequence sends:
   * - CMD_DETECT with DETECT_REQ
   * - CMD_FW_VERSION query
   * - CMD_PLATFORM query
   * - CMD_MCU query
   *
   * Device responds with same commands containing the requested information.
   */
  private detect(): void {
    if (!this.connection || !this.connection.isConnected()) return;

    const detectSequence = Buffer.from([
      KISS.FEND,
      KISS.CMD_DETECT,
      KISS.DETECT_REQ,
      KISS.FEND,
      KISS.CMD_FW_VERSION,
      0x00,
      KISS.FEND,
      KISS.CMD_PLATFORM,
      0x00,
      KISS.FEND,
      KISS.CMD_MCU,
      0x00,
      KISS.FEND,
    ]);

    this.connection.write(detectSequence).catch((err) => {
      rnsLog(
        `Error sending detection sequence: ${err.message}`,
        LogLevel.ERROR,
      );
    });
  }

  /**
   * Validates that firmware version meets minimum requirements.
   *
   * Required firmware version: 1.52 or higher
   * Logs error and marks firmware as invalid if version is too old.
   */
  private validateFirmware(): void {
    const REQUIRED_FW_VER_MAJ = 1;
    const REQUIRED_FW_VER_MIN = 52;

    if (!this.majVersion || !this.minVersion) {
      this.firmwareOk = false;
      return;
    }

    if (this.majVersion > REQUIRED_FW_VER_MAJ) {
      this.firmwareOk = true;
    } else if (this.majVersion === REQUIRED_FW_VER_MAJ) {
      if (this.minVersion >= REQUIRED_FW_VER_MIN) {
        this.firmwareOk = true;
      } else {
        this.firmwareOk = false;
      }
    } else {
      this.firmwareOk = false;
    }

    if (!this.firmwareOk) {
      rnsLog(
        `RNode ${this.name} firmware v${this.majVersion}.${this.minVersion} is too old. ` +
          `Required: v${REQUIRED_FW_VER_MAJ}.${REQUIRED_FW_VER_MIN} or higher`,
        LogLevel.ERROR,
      );
      rnsLog(
        "Please update your RNode firmware with rnodeconf",
        LogLevel.ERROR,
      );
      this.online = false;
    } else {
      rnsLog(
        `RNode ${this.name} firmware v${this.majVersion}.${this.minVersion} validated`,
        LogLevel.DEBUG,
      );
    }
  }

  /**
   * Validates that the radio configuration matches what was requested.
   *
   * Compares configured parameters with values reported by the device:
   * - Frequency (±100 Hz tolerance)
   * - Bandwidth (exact match)
   * - TX Power (exact match)
   * - Spreading Factor (exact match)
   * - Radio State (exact match)
   *
   * @returns true if all parameters match, false otherwise
   */
  private validateRadioState(): boolean {
    rnsLog(
      `Validating radio configuration for ${this.name}...`,
      LogLevel.VERBOSE,
    );

    this.validcfg = true;

    // Check frequency (allow ±100 Hz tolerance)
    if (
      this.rFrequency !== undefined &&
      Math.abs(this.frequency - this.rFrequency) > 100
    ) {
      rnsLog(
        `Frequency mismatch: configured ${this.frequency} Hz, device reports ${this.rFrequency} Hz`,
        LogLevel.ERROR,
      );
      this.validcfg = false;
    }

    // Check bandwidth
    if (this.rBandwidth !== undefined && this.bandwidth !== this.rBandwidth) {
      rnsLog(
        `Bandwidth mismatch: configured ${this.bandwidth} Hz, device reports ${this.rBandwidth} Hz`,
        LogLevel.ERROR,
      );
      this.validcfg = false;
    }

    // Check TX power
    if (this.rTxPower !== undefined && this.txpower !== this.rTxPower) {
      rnsLog(
        `TX power mismatch: configured ${this.txpower} dBm, device reports ${this.rTxPower} dBm`,
        LogLevel.ERROR,
      );
      this.validcfg = false;
    }

    // Check spreading factor
    if (this.rSf !== undefined && this.sf !== this.rSf) {
      rnsLog(
        `Spreading factor mismatch: configured ${this.sf}, device reports ${this.rSf}`,
        LogLevel.ERROR,
      );
      this.validcfg = false;
    }

    // Check radio state
    if (this.rState !== undefined && this.rState !== 1) {
      // 1 = RADIO_STATE_ON
      rnsLog(
        `Radio state mismatch: expected online, device reports ${this.rState}`,
        LogLevel.ERROR,
      );
      this.validcfg = false;
    }

    if (!this.validcfg) {
      rnsLog(
        `Radio configuration validation failed for ${this.name}. ` +
          "Ensure your hardware supports the configured parameters.",
        LogLevel.ERROR,
      );
    } else {
      rnsLog(`Radio configuration validated for ${this.name}`, LogLevel.DEBUG);

      // Update bitrate with validated parameters
      this.updateBitrate();
    }

    return this.validcfg;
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
    this.reconnecting = false;

    // Stop timeout monitoring
    this.stopTimeoutMonitoring();

    // Stop display updates if running
    this.stopDisplayUpdates();

    // Stop ID beacon timer if running
    this.stopIdBeacon();

    // Clear all timeout handles
    if (this.configureTimeout) {
      clearTimeout(this.configureTimeout);
      this.configureTimeout = undefined;
    }
    if (this.reconnectionTimeout) {
      clearTimeout(this.reconnectionTimeout);
      this.reconnectionTimeout = undefined;
    }

    if (this.connection) {
      rnsLog(`Detaching RNode ${this.name}`, LogLevel.DEBUG);

      // Disable radio transceiver first
      try {
        // Create a promise that resolves when we receive radio state response
        const radioOffPromise = new Promise<void>((resolve, reject) => {
          const timeout = setTimeout(() => {
            reject(new Error("Radio disable timeout"));
          }, 3000);

          // Store the current rState to detect changes
          const checkRadioState = () => {
            if (this.rState !== undefined) {
              clearTimeout(timeout);
              if (this.rState === 0x00) {
                rnsLog(
                  `Radio transceiver disabled for ${this.name}`,
                  LogLevel.DEBUG,
                );
                resolve();
              } else {
                rnsLog(
                  `Radio transceiver failed to disable for ${this.name} (state: 0x${this.rState.toString(16)})`,
                  LogLevel.ERROR,
                );
                reject(new Error("Radio failed to turn OFF"));
              }
            }
          };

          // Monitor rState changes by checking periodically
          const interval = setInterval(() => {
            if (this.rState === 0x00) {
              clearInterval(interval);
              clearTimeout(timeout);
              rnsLog(
                `Radio transceiver disabled for ${this.name}`,
                LogLevel.DEBUG,
              );
              resolve();
            }
          }, 50);
        });

        // Send radio disable command
        await this.disableRadio();

        // Wait for radio to turn off (with 3 second timeout)
        await radioOffPromise;

        // Clear rState after successful disable
        this.rState = undefined;
      } catch (e) {
        rnsLog(
          `Failed to disable radio for ${this.name}: ${(e as Error).message}`,
          LogLevel.WARNING,
        );
        // Continue with detachment even if radio disable fails
      }

      // Send leave command to notify device
      await this.leave();

      try {
        // Close with 10 second timeout for RNode
        await Promise.race([
          this.connection.close(),
          new Promise((_, reject) =>
            setTimeout(
              () => reject(new Error("RNode detach timeout - forcing close")),
              10000,
            ),
          ),
        ]);

        rnsLog(
          `RNode ${this.name} connection closed successfully`,
          LogLevel.DEBUG,
        );
      } catch (e) {
        rnsLog(
          `Error while closing connection for ${this.name}: ${(e as Error).message}`,
          LogLevel.WARNING,
        );

        // On timeout, try to force close the underlying port
        if (e instanceof Error && e.message.includes("timeout")) {
          try {
            // Access the underlying port and force close if it exists
            const serialConn = this.connection as any;
            if (serialConn.port && serialConn.port.isOpen) {
              await new Promise<void>((resolve) => {
                serialConn.port.close(() => resolve());
              });
              rnsLog(
                `RNode ${this.name} port force-closed after timeout`,
                LogLevel.WARNING,
              );
            }
          } catch (forceErr) {
            rnsLog(
              `Failed to force-close port: ${(forceErr as Error).message}`,
              LogLevel.ERROR,
            );
          }
        }
      } finally {
        // Always clear the connection reference
        this.connection = undefined;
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
  private parsedPort: string = "";

  /** Carrier type determined from port string ('serial', 'tcp', or 'ble') */
  private carrierType: "serial" | "tcp" | "ble" = "serial";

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
            LogLevel.ERROR,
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
          subConfig.cr,
        );

        this.subinterfaces.push(subInterface);
        subInterfaceIndex++;
      }
    }

    rnsLog(
      `Created RNodeMultiInterface ${this.name} with ${this.subinterfaces.length} sub-interfaces`,
      LogLevel.INFO,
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
        LogLevel.WARNING,
      );
      return;
    }

    // First byte should be FEND
    if (data[0] !== KISS.FEND) {
      rnsLog(
        `RNodeMultiInterface ${this.name} received frame without FEND header`,
        LogLevel.WARNING,
      );
      return;
    }

    // Second byte is command with index encoded
    const commandByte = data[1];
    const command = commandByte & 0xf0; // Upper nibble
    const subInterfaceIndex = commandByte & 0x0f; // Lower nibble

    // Verify it's a data command
    if (command !== KISS.CMD_DATA) {
      rnsLog(
        `RNodeMultiInterface ${this.name} received non-data command: 0x${commandByte.toString(16)}`,
        LogLevel.DEBUG,
      );
      return;
    }

    // Validate sub-interface index
    if (subInterfaceIndex >= this.subinterfaces.length) {
      rnsLog(
        `RNodeMultiInterface ${this.name} received frame for invalid sub-interface ${subInterfaceIndex} (have ${this.subinterfaces.length})`,
        LogLevel.WARNING,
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
        LogLevel.ERROR,
      );
      return;
    }

    // Verify sub-interface belongs to this parent
    if (sourceSubInterface.parentInterface !== this) {
      rnsLog(
        `RNodeMultiInterface ${this.name} received data from foreign sub-interface`,
        LogLevel.ERROR,
      );
      return;
    }

    if (!this.online) {
      rnsLog(
        `RNodeMultiInterface ${this.name} cannot send - interface offline`,
        LogLevel.WARNING,
      );
      return;
    }

    // Build command byte: CMD_DATA | sub-interface index
    const commandByte = KISS.CMD_DATA | (sourceSubInterface.index & 0x0f);

    // Escape payload data
    const escapedData = KISS.escape(data);

    // Build KISS frame:
    // FEND + CMD_SEL_INT + index + FEND + FEND + command_byte + escaped_payload + FEND
    // Python uses CMD_SEL_INT to select interface, then sends data
    const frame = Buffer.concat([
      Buffer.from([
        KISS.FEND,
        KISS.CMD_SEL_INT,
        sourceSubInterface.index,
        KISS.FEND,
      ]),
      Buffer.from([KISS.FEND, commandByte]),
      escapedData,
      Buffer.from([KISS.FEND]),
    ]);

    try {
      // Write to physical connection (serial/TCP/BLE)
      if (!this.connection || !this.connection.isConnected()) {
        rnsLog(
          `RNodeMultiInterface ${this.name} connection not available`,
          LogLevel.WARNING,
        );
        this.online = false;
        return;
      }

      this.connection.write(frame).catch((err) => {
        rnsLog(
          `RNodeMultiInterface ${this.name} transmit error: ${err.message}`,
          LogLevel.ERROR,
        );
        this.online = false;
      });

      this.txb += data.length;

      rnsLog(
        `RNodeMultiInterface ${this.name} sub-interface ${sourceSubInterface.index} transmitted ${data.length} bytes`,
        LogLevel.VERBOSE,
      );
    } catch (error) {
      rnsLog(
        `RNodeMultiInterface ${this.name} transmit error: ${error}`,
        LogLevel.ERROR,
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
    cr: number,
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
    this.parent.emit("inbound", data);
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
