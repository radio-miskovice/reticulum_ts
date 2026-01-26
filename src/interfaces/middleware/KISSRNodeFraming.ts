/**
 * KISS RNode Framing
 * 
 * Extends base KISS with RNode-specific LoRa hardware control commands:
 * - Frequency settings
 * - Bandwidth configuration
 * - Spreading factor
 * - Coding rate
 * - TX power
 * - Radio state control
 */

import { KISSFraming } from './KISSFraming';

// Export KISS constants for use in RNodeMultiInterface
export const KISS_CONSTANTS = {
  FEND:             KISSFraming.FEND,     // 0xC0
  FESC:             KISSFraming.FESC,     // 0xDB
  TFEND:            KISSFraming.TFEND,    // 0xDC
  TFESC:            KISSFraming.TFESC,    // 0xDD
  CMD_DATA:         KISSFraming.CMD_DATA, // 0x00
  // CMD_SEL_INT: 0x10, // Select sub-interface command for multi-interface RNode
  CMD_UNKNOWN:      0xFE, // RNode reports unknown command
  CMD_FREQUENCY:    0x01, // set or query frequency
  CMD_BANDWIDTH:    0x02, // set or query bandwidth
  CMD_TXPOWER:      0x03, // set or query TX power
  CMD_SF:           0x04, // set or query spreading factor
  CMD_CR:           0x05, // set or query coding rate
  CMD_RADIO_STATE:  0x06, // set or query radio state (on/off)
  CMD_RADIO_LOCK:   0x07, // set and query radio lock state
  CMD_DETECT:       0x08, // detect command
  CMD_IMPLICIT:     0x09,
  CMD_LEAVE:        0x0A,
  CMD_ST_ALOCK:     0x0B,
  CMD_LT_ALOCK:     0x0C,
  CMD_PROMISC:      0x0E,
  CMD_READY:        0x0F, // request device ready status
  CMD_SEL_INT:      0x1F, // select sub-interface
  CMD_STAT_RX:      0x21, // request RX statistics
  CMD_STAT_TX:      0x22, // request TX statistics
  CMD_STAT_RSSI:    0x23, // request RSSI statistics
  CMD_STAT_SNR:     0x24, // request SNR statistics
  CMD_STAT_CHTM:    0x25, // request channel time statistics
  CMD_STAT_PHYPRM:  0x26, // request physical parameters statistics
  CMD_STAT_BAT:     0x27, // request battery statistics
  CMD_STAT_CSMA:    0x28, // request CSMA statistics
  CMD_STAT_TEMP:    0x29, // request temperature statistics (? not implemented in the actual FW)
  CMD_BLINK:        0x30, // blink LED
  CMD_RANDOM:       0x40,
  CMD_FB_EXT:       0x41,
  CMD_FB_READ:      0x42,
  CMD_FB_WRITE:     0x43,
  CMD_FB_READL:     0x44,
  CMD_DISP_INT:     0x45,
  CMD_BT_CTRL:      0x46,
  CMD_BOARD:        0x47,
  CMD_PLATFORM:     0x48,
  CMD_MCU:          0x49,
  CMD_DISP_ADDR:    0x63,
  CMD_DISP_BLNK:    0x64,
  CMD_DISP_READ:    0x66,
  CMD_DISP_ROT:     0x67,
  CMD_DISP_RCND:    0x68,
  CMD_NP_INT:       0x65,
  CMD_BT_UNPAIR:    0x70,
  CMD_BT_PIN:       0x62,
  CMD_FW_VERSION:   0x50,
  CMD_ROM_READ:     0x51,

  CMD_ROM_WRITE:    0x52,
  CMD_CONF_SAVE:    0x53,
  CMD_CONF_DELETE:  0x54,
  CMD_DEV_HASH:     0x56,
  CMD_DEV_SIG:      0x57,
  CMD_FW_HASH:      0x58,
  CMD_UNLOCK_ROM:   0x59,
  CMD_FW_HASHES:    0x60,
  CMD_INTERFACES:   0x64,

  CMD_DIS_IA:       0x69,
  CMD_RESET:        0x55,
  CMD_RESET_BYTE:   0xF8,
  CMD_LOG:          0x80,
  CMD_TIME:         0x81,
  CMD_MUX_CHAIN:    0x82,
  CMD_MUX_DSCVR:    0x83,
  CMD_ERROR:        0x90,
  CMD_GPS:          0xA0,
  DETECT_REQ:       0x73,
  DETECT_RESP:      0x46,
  // Radio state values
  RADIO_STATE_OFF:  0x00,
  RADIO_STATE_ON:   0x01,
  RADIO_STATE_ASK:  0xFF,
  // Error reasons
  ERROR_INITRADIO:  0x01,
  ERROR_TXFAILED:   0x02,
  ERROR_EEPROM_LOCKED: 0x03,
  ERROR_QUEUE_FULL: 0x04,
  ERROR_MEMORY_LOW: 0x05,
  ERROR_MODEM_TIMEOUT: 0x06,
  // Platform identifiers
  PLATFORM_AVR:     0x90,
  PLATFORM_ESP32:   0x80,
  PLATFORM_NRF52:   0x70,
  escape(data: Buffer): Buffer {
    const result: number[] = [];
    for (const byte of data) {
      if (byte === KISS_CONSTANTS.FESC) {
        result.push(KISS_CONSTANTS.FESC, KISS_CONSTANTS.TFESC);
      } else if (byte === KISS_CONSTANTS.FEND) {
        result.push(KISS_CONSTANTS.FESC, KISS_CONSTANTS.TFEND);
      } else {
        result.push(byte);
      }
    }
    return Buffer.from(result);
  },
  unescape(data: Buffer): Buffer {
    const result: number[] = [];
    let i = 0;
    while (i < data.length) {
      if (data[i] === KISS_CONSTANTS.FESC) {
        // Escape sequence found
        if (i + 1 < data.length) {
          if (data[i + 1] === KISS_CONSTANTS.TFESC) {
            // FESC + TFESC -> FESC
            result.push(KISS_CONSTANTS.FESC);
            i += 2;
          } else if (data[i + 1] === KISS_CONSTANTS.TFEND) {
            // FESC + TFEND -> FEND
            result.push(KISS_CONSTANTS.FEND);
            i += 2;
          } else {
            // Invalid escape sequence, keep as-is
            result.push(data[i]);
            i += 1;
          }
        } else {
          // FESC at end of buffer, keep as-is
          result.push(data[i]);
          i += 1;
        }
      } else {
        // Normal byte
        result.push(data[i]);
        i += 1;
      }
    }
    return Buffer.from(result);
  }
};

export class KISSRNodeFraming extends KISSFraming {

  /**
   * Set radio frequency
   * @param {number} hz Frequency in Hz (int32). 
   *    If it is zero, the frequency will be queried.
   * @returns {Buffer} Encoded KISS command buffer
   */
  setFrequency(hz: number): Buffer {
    const freq = Math.floor(hz);
    return Buffer.from([
      KISSFraming.FEND,
      KISS_CONSTANTS.CMD_FREQUENCY,
      (freq >> 24) & 0xFF,
      (freq >> 16) & 0xFF,
      (freq >> 8) & 0xFF,
      freq & 0xFF,
      KISSFraming.FEND
    ]);
  }

  /**
   * Set radio bandwidth
   * @param {number} hz Bandwidth in Hz (int32). 
   *    If it is zero, the bandwidth will be queried.
   * @returns {Buffer} Encoded KISS command buffer
   */
  setBandwidth(hz: number): Buffer {
    const bw = Math.floor(hz);
    return Buffer.from([
      KISSFraming.FEND,
      KISS_CONSTANTS.CMD_BANDWIDTH,
      (bw >> 24) & 0xFF,
      (bw >> 16) & 0xFF,
      (bw >> 8) & 0xFF,
      bw & 0xFF,
      KISSFraming.FEND
    ]);
  }

  /**
   * Set TX power
   * @param {number} dbm Power in dBm (0-17). 
   *    If out of range, it will be clamped in RNode firmware. 
   *    Special value 0xFF to query current TX power. 
   * @returns {Buffer} Encoded KISS command buffer
   */
  setTXPower(dbm: number): Buffer {
    const power = Math.min(17, Math.max(0, dbm));
    return this.createCommand(KISS_CONSTANTS.CMD_TXPOWER, power);
  }

  /**
   * Set spreading factor
   * If the value is out of range, it will be clamped to valid range in RNode firmware.
   * Special value 0xFF to query current spreading factor.
   * @param sf Spreading factor (7-12)
   */
  setSpreadingFactor(sf: number): Buffer {
    const spreadingFactor = Math.min(12, Math.max(7, sf));
    return this.createCommand(KISS_CONSTANTS.CMD_SF, spreadingFactor);
  }

  /**
   * Set coding rate
   * If the value is out of range, it will be clamped to valid range in RNode firmware.
   * Special value 0xFF to query current coding rate.
   * @param cr Coding rate (5-8)
   */
  setCodingRate(cr: number): Buffer {
    const codingRate = Math.min(8, Math.max(5, cr));
    return this.createCommand(KISS_CONSTANTS.CMD_CR, codingRate);
  }

  /**
   * Set radio state (on/off)
   * @param {boolean} enabled (optional) true to enable radio, false to disable, 
   *    undefined to query state
   *    The value is translated to:
   *    - true: 0x01 (on)
   *    - false: 0x00 (off)
   *    - undefined: 0xFF (ask)
   * @returns {Buffer} Encoded KISS command buffer
   */
  setRadioState(enabled?: boolean): Buffer {
    const arg = (enabled === undefined) ? KISS_CONSTANTS.RADIO_STATE_ASK : (enabled ? KISS_CONSTANTS.RADIO_STATE_ON : KISS_CONSTANTS.RADIO_STATE_OFF);
    return this.createCommand(KISS_CONSTANTS.CMD_RADIO_STATE, arg);
  }

  /**
   * Set or query short-term airtime lock
   * @param {number} percent Airtime limit percentage (0-100). 
   *    Special value 0xFF to query current value.
   * @returns {Buffer} Encoded KISS command buffer
   */
  setShortAirtimeLock(percent: number): Buffer {
    // Encode as 16-bit value (percent * 100)
    const value = percent === 0xFF ? 0xFFFF : Math.floor(percent * 100);
    return Buffer.from([
      KISSFraming.FEND,
      KISS_CONSTANTS.CMD_ST_ALOCK,
      (value >> 8) & 0xFF,
      value & 0xFF,
      KISSFraming.FEND
    ]);
  }

  /**
   * Set or query long-term airtime lock
   * @param {number} percent Airtime limit percentage (0-100). 
   *    Special value 0xFF to query current value.
   * @returns {Buffer} Encoded KISS command buffer
   */
  setLongAirtimeLock(percent: number): Buffer {
    // Encode as 16-bit value (percent * 100)
    const value = percent === 0xFF ? 0xFFFF : Math.floor(percent * 100);
    return Buffer.from([
      KISSFraming.FEND,
      KISS_CONSTANTS.CMD_LT_ALOCK,
      (value >> 8) & 0xFF,
      value & 0xFF,
      KISSFraming.FEND
    ]);
  }

  /**
   * Query board/model ID
   * @returns {Buffer} Encoded KISS command buffer
   */
  queryBoard(): Buffer {
    return this.createCommand(KISS_CONSTANTS.CMD_BOARD, 0x00);
  }

  /**
   * Detect RNode device
   * @returns {Buffer} Encoded KISS command buffer 
   */
  detect(): Buffer {
    return this.createCommand(KISS_CONSTANTS.CMD_DETECT);
  }

  /**
   * KISS-unescape data buffer
   * Reverses KISS escaping:
   * - FESC + TFESC -> FESC
   * - FESC + TFEND -> FEND
   * @param {Buffer} data Escaped data buffer
   * @returns {Buffer} Unescaped data buffer
   */
  unescape(data: Buffer): Buffer {
    const result: number[] = [];
    let i = 0;
    while (i < data.length) {
      if (data[i] === KISS_CONSTANTS.FESC) {
        // Escape sequence found
        if (i + 1 < data.length) {
          if (data[i + 1] === KISS_CONSTANTS.TFESC) {
            // FESC + TFESC -> FESC
            result.push(KISS_CONSTANTS.FESC);
            i += 2;
          } else if (data[i + 1] === KISS_CONSTANTS.TFEND) {
            // FESC + TFEND -> FEND
            result.push(KISS_CONSTANTS.FEND);
            i += 2;
          } else {
            // Invalid escape sequence, keep as-is
            result.push(data[i]);
            i += 1;
          }
        } else {
          // FESC at end of buffer, keep as-is
          result.push(data[i]);
          i += 1;
        }
      } else {
        // Normal byte
        result.push(data[i]);
        i += 1;
      }
    }
    return Buffer.from(result);
  }
}
