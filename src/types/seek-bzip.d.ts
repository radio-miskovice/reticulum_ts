declare module 'seek-bzip' {
  /**
   * Compress data using bzip2 algorithm
   * @param input - Input data as Buffer or Uint8Array
   * @returns Compressed data as Uint8Array
   */
  export function compressFile(input: Buffer | Uint8Array): Uint8Array;

  /**
   * Decompress bzip2 compressed data
   * @param input - Compressed data as Buffer or Uint8Array
   * @returns Decompressed data as Uint8Array
   */
  export function decompressFile(input: Buffer | Uint8Array): Uint8Array;
}
