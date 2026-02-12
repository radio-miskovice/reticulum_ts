declare module 'compressjs' {
  export const Bzip2: {
    compressFile(data: Buffer | Uint8Array): Uint8Array;
    decompressFile(data: Buffer | Uint8Array): Uint8Array;
  };
}
