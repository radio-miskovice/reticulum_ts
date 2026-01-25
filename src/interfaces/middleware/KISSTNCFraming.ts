/**
 * KISS TNC (Terminal Node Controller) Framing
 * 
 * Extends base KISS with TNC-specific hardware control commands:
 * - TXDELAY: Transmitter keyup delay
 * - PERSISTENCE: P-persistent CSMA parameter
 * - SLOTTIME: Slot interval for CSMA
 * - TXTAIL: Time to hold TX after packet
 * - FULLDUPLEX: Full duplex mode
 */

import { KISSFraming } from './KISSFraming';

export class KISSTNCFraming extends KISSFraming {
  /**
   * Set TX delay (time to wait after keying transmitter)
   * @param ms Delay in milliseconds (0-2550)
   */
  setTXDelay(ms: number): Buffer {
    const value = Math.min(255, Math.floor(ms / 10));
    return this.createCommand(KISSFraming.CMD_TXDELAY, value);
  }

  /**
   * Set persistence parameter (p-persistent CSMA)
   * @param p Persistence value (0-255)
   */
  setPersistence(p: number): Buffer {
    return this.createCommand(KISSFraming.CMD_P, Math.min(255, p));
  }

  /**
   * Set slot time (interval for CSMA)
   * @param ms Slot time in milliseconds (0-2550)
   */
  setSlotTime(ms: number): Buffer {
    const value = Math.min(255, Math.floor(ms / 10));
    return this.createCommand(KISSFraming.CMD_SLOTTIME, value);
  }

  /**
   * Set TX tail (time to hold TX after packet)
   * @param ms TX tail in milliseconds (0-2550)
   */
  setTXTail(ms: number): Buffer {
    const value = Math.min(255, Math.floor(ms / 10));
    return this.createCommand(KISSFraming.CMD_TXTAIL, value);
  }

  /**
   * Set full duplex mode
   * @param enabled True for full duplex
   */
  setFullDuplex(enabled: boolean): Buffer {
    return this.createCommand(KISSFraming.CMD_FULLDUPLEX, enabled ? 1 : 0);
  }

  /**
   * Return to command mode
   */
  returnToCommandMode(): Buffer {
    return this.createCommand(KISSFraming.CMD_RETURN);
  }
}
