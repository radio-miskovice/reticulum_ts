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
  CMD_READY: 0x0F,
  CMD_UNKNOWN: 0xFE,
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
  // RNode-specific command codes
  static readonly CMD_FREQUENCY = 0x01;
  static readonly CMD_BANDWIDTH = 0x02;
  static readonly CMD_TXPOWER = 0x03;
  static readonly CMD_SF = 0x04;
  static readonly CMD_CR = 0x05;
  static readonly CMD_RADIO_STATE = 0x06;
  static readonly CMD_RADIO_LOCK = 0x07;
  static readonly CMD_DETECT = 0x08;
  static readonly CMD_READY = 0x0F;
  static readonly CMD_STAT_RX = 0x21;
  static readonly CMD_STAT_TX = 0x22;
  static readonly CMD_STAT_RSSI = 0x23;
  static readonly CMD_STAT_SNR = 0x24;
  static readonly CMD_BLINK = 0x30;
  static readonly CMD_RANDOM = 0x40;
  static readonly CMD_FB_EXT = 0x41;
  static readonly CMD_FB_READ = 0x42;
  static readonly CMD_FB_WRITE = 0x43;

  /**
   * Set radio frequency
   * @param hz Frequency in Hz
   */
  setFrequency(hz: number): Buffer {
    const freq = Math.floor(hz);
    return Buffer.from([
      KISSFraming.FEND,
      KISSRNodeFraming.CMD_FREQUENCY,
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
      KISSRNodeFraming.CMD_BANDWIDTH,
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
    return this.createCommand(KISSRNodeFraming.CMD_TXPOWER, power);
  }

  /**
   * Set spreading factor
   * @param sf Spreading factor (7-12)
   */
  setSpreadingFactor(sf: number): Buffer {
    const spreadingFactor = Math.min(12, Math.max(7, sf));
    return this.createCommand(KISSRNodeFraming.CMD_SF, spreadingFactor);
  }

  /**
   * Set coding rate
   * @param cr Coding rate (5-8)
   */
  setCodingRate(cr: number): Buffer {
    const codingRate = Math.min(8, Math.max(5, cr));
    return this.createCommand(KISSRNodeFraming.CMD_CR, codingRate);
  }

  /**
   * Set radio state (on/off)
   * @param enabled True to enable radio
   */
  setRadioState(enabled: boolean): Buffer {
    return this.createCommand(KISSRNodeFraming.CMD_RADIO_STATE, enabled ? 1 : 0);
  }

  /**
   * Detect RNode device
   */
  detect(): Buffer {
    return this.createCommand(KISSRNodeFraming.CMD_DETECT);
  }
}
