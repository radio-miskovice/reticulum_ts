/**
 * KISS (Keep It Simple, Stupid) Protocol Framing
 * 
 * Base KISS framing with:
 * - Frame delimiter: 0xC0 (FEND)
 * - Escape character: 0xDB (FESC)
 * - FEND transposed: 0xDC (TFEND)
 * - FESC transposed: 0xDD (TFESC)
 */

import { FramingMiddleware } from './FramingMiddleware';

export class KISSFraming implements FramingMiddleware {
  static readonly FEND = 0xC0;
  static readonly FESC = 0xDB;
  static readonly TFEND = 0xDC;
  static readonly TFESC = 0xDD;
  static readonly BUFFER_MAX = 1048576; // 1MB

  // KISS command codes (common to all KISS variants)
  static readonly CMD_DATA = 0x00;
  static readonly CMD_TXDELAY = 0x01;
  static readonly CMD_P = 0x02;
  static readonly CMD_SLOTTIME = 0x03;
  static readonly CMD_TXTAIL = 0x04;
  static readonly CMD_FULLDUPLEX = 0x05;
  static readonly CMD_SETHARDWARE = 0x06;
  static readonly CMD_RETURN = 0xFF;

  private frameBuffer: Buffer = Buffer.alloc(0);
  private inFrame: boolean = false;
  private escaped: boolean = false;

  /**
   * Encode data with KISS framing
   */
  encode(data: Buffer, hasCommand: boolean = false): Buffer {
    const encoded: number[] = [KISSFraming.FEND];
    if(!hasCommand) {
      // Prepend command byte for data frame
      encoded.push(KISSFraming.CMD_DATA);
    }

    for (const byte of data) {
      if (byte === KISSFraming.FEND) {
        encoded.push(KISSFraming.FESC, KISSFraming.TFEND);
      } else if (byte === KISSFraming.FESC) {
        encoded.push(KISSFraming.FESC, KISSFraming.TFESC);
      } else {
        encoded.push(byte);
      }
    }
    encoded.push(KISSFraming.FEND);
    return Buffer.from(encoded);
  }

  /**
   * Decode KISS frames from incoming bytes
   */
  decode(chunk: Buffer): Buffer[] {
    const frames: Buffer[] = [];

    for (const byte of chunk) {
      if (byte === KISSFraming.FEND) {
        if (this.inFrame && this.frameBuffer.length > 1) {
          // Remove command byte and extract data
          const command = this.frameBuffer[0];
          if ((command & 0x0F) === KISSFraming.CMD_DATA) {
            frames.push(this.frameBuffer.subarray(1));
          }
          this.frameBuffer = Buffer.alloc(0);
        }
        this.inFrame = true;
        this.escaped = false;
        continue;
      }

      if (!this.inFrame) continue;

      if (byte === KISSFraming.FESC) {
        this.escaped = true;
        continue;
      }

      let actualByte = byte;
      if (this.escaped) {
        if (byte === KISSFraming.TFEND) {
          actualByte = KISSFraming.FEND;
        } else if (byte === KISSFraming.TFESC) {
          actualByte = KISSFraming.FESC;
        }
        this.escaped = false;
      }

      this.frameBuffer = Buffer.concat([
        this.frameBuffer,
        Buffer.from([actualByte])
      ]);

      if (this.frameBuffer.length > KISSFraming.BUFFER_MAX) {
        this.reset();
      }
    }

    return frames;
  }

  /**
   * Reset decoder state
   */
  reset(): void {
    this.frameBuffer = Buffer.alloc(0);
    this.inFrame = false;
    this.escaped = false;
  }

  /**
   * Create a KISS command frame
   */
  protected createCommand(command: number, value?: number): Buffer {
    const frame = [KISSFraming.FEND, command];
    if (value !== undefined) {
      frame.push(value);
    }
    frame.push(KISSFraming.FEND);
    return Buffer.from(frame);
  }
}
