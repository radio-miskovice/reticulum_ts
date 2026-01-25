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
  FEND: KISSFraming.FEND,
  FESC: KISSFraming.FESC,
  TFEND: KISSFraming.TFEND,
  TFESC: KISSFraming.TFESC,
  CMD_DATA: KISSFraming.CMD_DATA,
  CMD_SEL_INT: 0x10, // Select sub-interface command for multi-interface RNode
  CMD_UNKNOWN: 0xFE,
  CMD_FREQUENCY: 0x01,
  CMD_BANDWIDTH: 0x02,
  CMD_TXPOWER: 0x03,
  CMD_SF: 0x04,
  CMD_CR: 0x05,
  CMD_RADIO_STATE: 0x06,
  CMD_RADIO_LOCK: 0x07,
  CMD_DETECT: 0x08,
  CMD_LEAVE: 0x0A,
  CMD_ST_ALOCK: 0x0B,
  CMD_LT_ALOCK: 0x0C,
  CMD_READY: 0x0F,
  CMD_STAT_RX: 0x21,
  CMD_STAT_TX: 0x22,
  CMD_STAT_RSSI: 0x23,
  CMD_STAT_SNR: 0x24,
  CMD_STAT_CHTM: 0x25,
  CMD_STAT_PHYPRM: 0x26,
  CMD_STAT_BAT: 0x27,
  CMD_STAT_CSMA: 0x28,
  CMD_STAT_TEMP: 0x29,
  CMD_BLINK: 0x30,
  CMD_RANDOM: 0x40,
  CMD_FB_EXT: 0x41,
  CMD_FB_READ: 0x42,
  CMD_FB_WRITE: 0x43,
  CMD_BT_CTRL: 0x46,
  CMD_PLATFORM: 0x48,
  CMD_MCU: 0x49,
  CMD_FW_VERSION: 0x50,
  CMD_ROM_READ: 0x51,
  CMD_DISP_READ: 0x66,
  CMD_RESET: 0x55,
  CMD_ERROR: 0x90,
  DETECT_REQ: 0x73,
  DETECT_RESP: 0x46,
  RADIO_STATE_OFF: 0x00,
  RADIO_STATE_ON: 0x01,
  RADIO_STATE_ASK: 0xFF,
  ERROR_INITRADIO: 0x01,
  ERROR_TXFAILED: 0x02,
  ERROR_EEPROM_LOCKED: 0x03,
  ERROR_QUEUE_FULL: 0x04,
  ERROR_MEMORY_LOW: 0x05,
  ERROR_MODEM_TIMEOUT: 0x06,
  PLATFORM_AVR: 0x90,
  PLATFORM_ESP32: 0x80,
  PLATFORM_NRF52: 0x70,
  escape(data: Buffer): Buffer {
    const result: number[] = [];
    for (const byte of data) {
      if (byte === KISSFraming.FESC) {
        result.push(KISSFraming.FESC, KISSFraming.TFESC);
      } else if (byte === KISSFraming.FEND) {
        result.push(KISSFraming.FESC, KISSFraming.TFEND);
      } else {
        result.push(byte);
      }
    }
    return Buffer.from(result);
  }
};

export class KISSRNodeFraming extends KISSFraming {

  /**
   * Set radio frequency
   * @param hz Frequency in Hz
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
   * @param hz Bandwidth in Hz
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
   * @param dbm Power in dBm (0-17)
   */
  setTXPower(dbm: number): Buffer {
    const power = Math.min(17, Math.max(0, dbm));
    return this.createCommand(KISS_CONSTANTS.CMD_TXPOWER, power);
  }

  /**
   * Set spreading factor
   * @param sf Spreading factor (7-12)
   */
  setSpreadingFactor(sf: number): Buffer {
    const spreadingFactor = Math.min(12, Math.max(7, sf));
    return this.createCommand(KISS_CONSTANTS.CMD_SF, spreadingFactor);
  }

  /**
   * Set coding rate
   * @param cr Coding rate (5-8)
   */
  setCodingRate(cr: number): Buffer {
    const codingRate = Math.min(8, Math.max(5, cr));
    return this.createCommand(KISS_CONSTANTS.CMD_CR, codingRate);
  }

  /**
   * Set radio state (on/off)
   * @param enabled True to enable radio
   */
  setRadioState(enabled: boolean): Buffer {
    return this.createCommand(KISS_CONSTANTS.CMD_RADIO_STATE, enabled ? 1 : 0);
  }

  /**
   * Detect RNode device
   */
  detect(): Buffer {
    return this.createCommand(KISS_CONSTANTS.CMD_DETECT);
  }
}
