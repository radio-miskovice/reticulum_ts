/**
 * HDLC (High-Level Data Link Control) Framing Middleware
 * 
 * Implements standard HDLC framing with:
 * - Frame delimiter: 0x7E
 * - Escape character: 0x7D
 * - Escape XOR mask: 0x20
 */

import { FramingMiddleware } from './FramingMiddleware';

export class HDLCFraming implements FramingMiddleware {
  static readonly FLAG = 0x7E;
  static readonly ESC = 0x7D;
  static readonly ESC_MASK = 0x20;
  static readonly BUFFER_MAX = 1048576; // 1MB hard limit

  private frameBuffer: Buffer = Buffer.alloc(0);
  private inFrame: boolean = false;
  private escaped: boolean = false;

  /**
   * Encode data with HDLC framing
   */
  encode(data: Buffer): Buffer {
    const encoded: number[] = [HDLCFraming.FLAG];

    for (const byte of data) {
      if (byte === HDLCFraming.FLAG || byte === HDLCFraming.ESC) {
        encoded.push(HDLCFraming.ESC);
        encoded.push(byte ^ HDLCFraming.ESC_MASK);
      } else {
        encoded.push(byte);
      }
    }

    encoded.push(HDLCFraming.FLAG);
    return Buffer.from(encoded);
  }

  /**
   * Decode HDLC frames from incoming bytes
   */
  decode(chunk: Buffer): Buffer[] {
    const frames: Buffer[] = [];

    for (const byte of chunk) {
      // Frame delimiter
      if (byte === HDLCFraming.FLAG) {
        if (this.inFrame && this.frameBuffer.length > 0) {
          // Complete frame
          frames.push(Buffer.from(this.frameBuffer));
          this.frameBuffer = Buffer.alloc(0);
        }
        this.inFrame = true;
        this.escaped = false;
        continue;
      }

      if (!this.inFrame) continue;

      // Escape sequence
      if (byte === HDLCFraming.ESC) {
        this.escaped = true;
        continue;
      }

      // Add byte to frame buffer
      const actualByte = this.escaped ? (byte ^ HDLCFraming.ESC_MASK) : byte;
      this.escaped = false;

      this.frameBuffer = Buffer.concat([
        this.frameBuffer,
        Buffer.from([actualByte])
      ]);

      // Prevent buffer overflow
      if (this.frameBuffer.length > HDLCFraming.BUFFER_MAX) {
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
}
