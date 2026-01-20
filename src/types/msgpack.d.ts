/**
 * Type definitions to fix BufferSource issue in @msgpack/msgpack.
 * BufferSource is a Web API type that doesn't exist in Node.js.
 */

// Define BufferSource globally for msgpack compatibility
declare global {
  type BufferSource = ArrayBufferView | ArrayBuffer;
}

export {};
