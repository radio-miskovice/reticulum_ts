/**
 * Base interface for framing middleware
 * 
 * Framing middleware handles the low-level byte-level encoding/decoding
 * of data streams, providing frame boundaries and escape sequences.
 */
export interface FramingMiddleware {
  /**
   * Encode a data packet into a framed byte stream
   * @param data The raw data to frame
   * @returns The framed data ready for transmission
   */
  encode(data: Buffer): Buffer;

  /**
   * Decode incoming bytes and extract complete frames
   * @param chunk Incoming data chunk
   * @returns Array of complete frames (may be empty if frame incomplete)
   */
  decode(chunk: Buffer): Buffer[];

  /**
   * Reset the decoder state (e.g., clear frame buffer)
   */
  reset(): void;
}

/**
 * Base interface for protocol middleware
 * 
 * Protocol middleware handles higher-level packet structures
 * that sit on top of framing layers (e.g., AX.25 headers)
 */
export interface ProtocolMiddleware {
  /**
   * Encode a protocol packet into raw bytes
   * @param packet Protocol-specific packet structure
   * @returns Raw bytes
   */
  encode(packet: any): Buffer;

  /**
   * Decode raw bytes into protocol packet structure
   * @param data Raw bytes
   * @returns Protocol-specific packet structure or null if invalid
   */
  decode(data: Buffer): any;
}

/**
 * Middleware pipeline for composing multiple layers
 */
export class MiddlewarePipeline {
  private layers: (FramingMiddleware | ProtocolMiddleware)[] = [];

  /**
   * Add a middleware layer to the pipeline
   */
  add(middleware: FramingMiddleware | ProtocolMiddleware): void {
    this.layers.push(middleware);
  }

  /**
   * Encode data through all middleware layers
   */
  encode(data: Buffer): Buffer {
    let result = data;
    // Apply layers in reverse order for encoding
    for (let i = this.layers.length - 1; i >= 0; i--) {
      result = this.layers[i].encode(result);
    }
    return result;
  }

  /**
   * Decode data through all middleware layers
   * @returns Array of decoded frames
   */
  decode(chunk: Buffer): Buffer[] {
    // For framing layers, decode returns multiple frames
    // For protocol layers, it processes individual frames
    let frames = [chunk];
    
    for (const layer of this.layers) {
      if ('decode' in layer && typeof layer.decode === 'function') {
        const newFrames: Buffer[] = [];
        for (const frame of frames) {
          const decoded = layer.decode(frame);
          if (Array.isArray(decoded)) {
            newFrames.push(...decoded);
          } else if (decoded) {
            newFrames.push(decoded);
          }
        }
        frames = newFrames;
      }
    }
    
    return frames;
  }

  /**
   * Reset all middleware layers
   */
  reset(): void {
    for (const layer of this.layers) {
      if ('reset' in layer) {
        layer.reset();
      }
    }
  }
}
