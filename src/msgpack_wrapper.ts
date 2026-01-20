/**
 * Wrapper for msgpack encode/decode to avoid BufferSource type issues.
 * The @msgpack/msgpack package uses BufferSource which is a Web API type
 * not available in Node.js, causing TypeScript compilation errors.
 */
import { encode as msgpackEncode, decode as msgpackDecode } from '@msgpack/msgpack';

/**
 * Encode data to msgpack format.
 * @param data The data to encode
 * @returns Encoded data as Uint8Array
 */
export function encode(data: any): Uint8Array {
  return msgpackEncode(data);
}

/**
 * Decode msgpack data.
 * @param buffer The buffer to decode
 * @returns Decoded data
 */
export function decode(buffer: Uint8Array | Buffer): any {
  return msgpackDecode(buffer as any);
}
