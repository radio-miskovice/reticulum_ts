/*
 * Reticulum License
 *
 * Copyright (c) 2016-2025 Mark Qvist
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * - The Software shall not be used in any kind of system which includes amongst
 *   its functions the ability to purposefully do harm to human beings.
 *
 * - The Software shall not be used, directly or indirectly, in the creation of
 *   an artificial intelligence, machine learning or language model training
 *   dataset, including but not limited to any use that contributes to the
 *   training or development of such a model or algorithm.
 *
 * - The above copyright notice and this permission notice shall be included in
 *   all copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */

// Collection of cryptographic utilities and classes for Reticulum

import { createHash, createHmac, randomBytes, JsonWebKey, KeyObject, createPublicKey, createPrivateKey, createCipheriv, createDecipheriv } from "crypto";
import { ed25519, x25519 } from '@noble/curves/ed25519.js';

/**
 * Cryptographic constants used for encryption, key derivation, and hashing operations.
 */

/** Full hash length in bits. SHA-256 produces 256-bit hashes. */
export const HASHLENGTH = 256;

/** Truncated hash length in bits used for destination and identity hashes. */
export const TRUNCATED_HASHLENGTH = 128;

/** Name hash length in bits for ratchet IDs and packet identifiers. */
export const NAME_HASH_LENGTH = 80;

/** Name hash length in bytes. */
export const NAME_HASH_BYTES = NAME_HASH_LENGTH / 8;

/** Key size in bits for cryptographic operations. */
export const KEYSIZE = 256;

/** Key size in bytes for cryptographic operations. */
export const KEY_BYTES = KEYSIZE / 8;

/** Identity key size in bits (X25519 encryption + Ed25519 signing keys concatenated). */
export const IDENTITY_KEYSIZE = KEYSIZE * 2;

/** Identity key size in bytes (X25519 encryption + Ed25519 signing keys concatenated). */
export const IDENTITY_KEY_BYTES = IDENTITY_KEYSIZE / 8;

/** Full hash length in bytes. SHA-256 produces 32-byte hashes. */
export const HASH_BYTES = HASHLENGTH / 8;

/** Truncated hash length in bytes used for destination and identity hashes. */
export const TRUNCATED_HASH_BYTES = TRUNCATED_HASHLENGTH / 8;

/** Signature length in bits for Ed25519 signatures. */
export const SIG_LENGTH = 512;

/** Signature length in bytes for Ed25519 signatures. */
export const SIG_BYTES = SIG_LENGTH / 8;

/** Key derivation output length in bytes using HKDF. */
export const DERIVED_KEY_LENGTH = 512 / 8;

/** Legacy key derivation output length in bytes (for backward compatibility). */
export const DERIVED_KEY_LENGTH_LEGACY = 256 / 8;

/** AES block size in bytes (128-bit blocks). */
export const AES128_BLOCKSIZE = 16;

/** Token overhead in bytes: IV (16) + HMAC (32). Represents encryption + authentication overhead. */
export const TOKEN_OVERHEAD = 48;

/**
 * HKDF (HMAC-based Key Derivation Function) implementation.
 * Derives a key of specified length from input material using HMAC-SHA256.
 * Reimplementation from RNS/Cryptography/HKDF.py
 * @param {number} length - The desired output key length in bytes
 * @param {Buffer} deriveFrom - The input key material to derive from
 * @param {Buffer} salt - Optional salt value (uses zero-filled buffer if not provided)
 * @param {Buffer} context - Optional context and application specific information
 * @returns {Buffer} The derived key of the specified length
 * @throws {Error} If length is less than 1 or deriveFrom is empty
 */
export function hkdf ( length: number = 0, deriveFrom: Buffer = Buffer.alloc(0), salt: Buffer = Buffer.alloc(0), context: Buffer = Buffer.alloc(0)): Buffer {
  const hashLen = 32; // SHA256 output length in bytes
  if( length < 1 ) throw new Error("HKDF: output key length must be greater than zero"); 
  if( deriveFrom.length === 0 ) throw new Error("HKDF: cannot derive key from empty input material");
  if( salt.length === 0 ) {
    salt = Buffer.alloc(hashLen, 0);
  }
  let pseudoRandomKey = createHmac("sha256", salt).update(deriveFrom).digest();
  let outputKey = Buffer.alloc(0);
  let previousBlock = Buffer.alloc(0);
  let blocksNeeded = Math.ceil(length / hashLen);
  for( let i = 0; i < blocksNeeded; i++ ) {
    let hmac = createHmac("sha256", pseudoRandomKey);
    hmac.update(previousBlock);
    hmac.update(context);
    hmac.update(Buffer.from([i + 1]));
    previousBlock = hmac.digest();
    outputKey = Buffer.concat([outputKey, previousBlock]);
  }
  return Buffer.from(outputKey.subarray(0, length));  
}

/**
 * Computes a full SHA-256 hash of the input data.
 * @param {Buffer} data - The data to hash
 * @returns {Buffer} The 32-byte SHA-256 hash
 */
export function fullHash(data: Buffer): Buffer {
  return createHash("sha256").update(data).digest();
}

/**
 * Computes a truncated SHA-256 hash of the input data.
 * Returns only the first TRUNCATED_HASH_BYTES bytes of the hash.
 * @param {Buffer} data - The data to hash
 * @returns {Buffer} The truncated hash (first TRUNCATED_HASH_BYTES bytes)
 */
export function truncatedHash(data: Buffer): Buffer {
  const fullhash = fullHash(data);
  return fullhash.subarray(0,  TRUNCATED_HASH_BYTES);
} 

/**
 * Generates a random truncated hash.
 * Creates random bytes and returns their truncated hash.
 * @returns {Buffer} A random truncated hash
 */
export function getRandomHash() : Buffer {
  const randomBytesBuffer = randomBytes(TRUNCATED_HASH_BYTES);
  return truncatedHash(randomBytesBuffer);
}

/**
 * Loads a public key from raw bytes for the specified curve.
 * Creates a KeyObject from the provided key bytes using JWK format.
 * @param {Buffer} keyBytes - The raw public key bytes
 * @param {"X25519" | "Ed25519"} curve - The elliptic curve type (X25519 or Ed25519)
 * @returns {KeyObject} A KeyObject representing the public key
 */
export function publicKeyFromBytes(keyBytes: Buffer, curve: "X25519" | "Ed25519"): KeyObject {
  const jwk: JsonWebKey = {
    kty: "OKP",
    crv: curve,
    x: keyBytes.toString("base64"),
  };
  return createPublicKey({ key: jwk, format: 'jwk' });
}

/**
 * Loads an X25519 private key from raw bytes.
 * Derives the corresponding public key and creates a KeyObject using JWK format.
 * @param {Buffer} privateKeyBytes - The raw private key bytes (32 bytes)
 * @returns {KeyObject} A KeyObject representing the X25519 private key
 */
export function loadX25519PrivateKey(privateKeyBytes: Buffer): KeyObject {
  const publicKey = x25519.getPublicKey(privateKeyBytes);
  const jwk: JsonWebKey = {
    kty: "OKP",
    crv: "X25519",
    x: Buffer.from(publicKey).toString("base64"),
    d: privateKeyBytes.toString("base64"),
  };
  return createPrivateKey({ key: jwk, format: 'jwk' });
}

/**
 * Loads an Ed25519 private key from raw bytes.
 * Derives the corresponding public key and creates a KeyObject using JWK format.
 * @param {Buffer} privateKeyBytes - The raw private key bytes (32 bytes)
 * @returns {KeyObject} A KeyObject representing the Ed25519 private key
 */
export function loadEd25519PrivateKey(privateKeyBytes: Buffer): KeyObject {
  const publicKey = ed25519.getPublicKey(privateKeyBytes);
  const jwk : JsonWebKey = {
    kty: "OKP",
    crv: "Ed25519",
    x: Buffer.from(publicKey).toString('base64'),
    d: privateKeyBytes.toString('base64')
  }
  return createPrivateKey({ key: jwk, format: 'jwk' });
}

/**
 * Exports the public key bytes from a KeyObject or JsonWebKey.
 * Extracts the 'x' field (public key) and converts it from base64 to raw bytes.
 * @param {KeyObject | JsonWebKey} key - The key object to export from
 * @returns {Buffer} The raw public key bytes
 */
export function exportPublicBytes(key: KeyObject | JsonWebKey): Buffer {
  let pubString: string;
  if ('x' in key) { // JsonWebKey
    pubString = (key as JsonWebKey).x!;
  }
  else {
    pubString = (key as KeyObject).export({ format: 'jwk' }).x!;
  }
  return Buffer.from(pubString, 'base64');
}

/**
 * Exports the private key bytes from a KeyObject or JsonWebKey.
 * Extracts the 'd' field (private key) and converts it from base64 to raw bytes.
 * @param {KeyObject | JsonWebKey} key - The key object to export from
 * @returns {Buffer} The raw private key bytes
 */
export function exportPrivateBytes(key: KeyObject | JsonWebKey): Buffer {
  let prvString: string;
  if ('d' in key) { // JsonWebKey{
    prvString = (key as JsonWebKey).d!; 
  }
  else {
    prvString = (key as KeyObject).export({ format: 'jwk' }).d!;
  }
  return Buffer.from(prvString, 'base64');
}

/**
 * This class represents an encrypted token for use in Reticulum. It is used
 * to provide Token encrypted communication between entities (e.g. Destination-to-Destination).
 * 
 * According to the spec, a Fernet token includes a one byte VERSION and
 * eight byte TIMESTAMP field at the start of each token. These fields are
 * not used in the RNS implementation, so they are excluded here, in effect,
 * Token is a subset of Fernet.
 */
export class Token {
  static readonly TOKEN_OVERHEAD = 48; // Bytes

  private signingKey: Buffer;
  private encryptionKey: Buffer;
  private mode: "AES_128_CBC" | "AES_256_CBC";

  /**
   * Generates a random key for Token encryption.
   * @param {"AES_128_CBC" | "AES_256_CBC"} mode - The encryption mode (AES_128_CBC or AES_256_CBC)
   * @returns {Buffer} A random key of appropriate length (32 bytes for AES-128, 64 bytes for AES-256)
   * @throws {TypeError} If an invalid mode is provided
   */
  static generateKey(
    mode: "AES_128_CBC" | "AES_256_CBC" = "AES_256_CBC"
  ): Buffer {
    if (mode === "AES_128_CBC") {
      return randomBytes(32);
    } else if (mode === "AES_256_CBC") {
      return randomBytes(64);
    } else {
      throw new TypeError(`Invalid token mode: ${mode}`);
    }
  }

  /**
   * Creates a new Token instance with the specified key.
   * The key length determines the encryption mode (32 bytes = AES-128, 64 bytes = AES-256).
   * @param {Buffer | undefined} key - The encryption key (32 or 64 bytes)
   * @throws {Error} If key is undefined or has invalid length
   */
  constructor(key?: Buffer) {
    if (key == undefined) {
      throw new Error("Token key cannot be None");
    }

    if (key.length === 32) {
      this.mode = "AES_128_CBC";
      this.signingKey = key.subarray(0, 16);
      this.encryptionKey = key.subarray(16);
    } else if (key.length === 64) {
      this.mode = "AES_256_CBC";
      this.signingKey = key.subarray(0, 32);
      this.encryptionKey = key.subarray(32);
    } else {
      throw new Error(
        `Token key must be 128 or 256 bits, not ${key.length * 8}`
      );
    }
  }

  /**
   * Verifies the HMAC signature of a token.
   * @param {Buffer} token - The token to verify (must be longer than 32 bytes)
   * @returns {boolean} True if the HMAC is valid, false otherwise
   * @throws {Error} If the token is too short to contain an HMAC
   */
  verifyHmac(token: Buffer): boolean {
    if (token.length <= 32) {
      throw new Error(
        `Cannot verify HMAC on token of only ${token.length} bytes`
      );
    }

    const receivedHmac = token.subarray(-32);
    const expectedHmac = createHmac("sha256", this.signingKey)
      .update(token.subarray(0, -32))
      .digest();

    return receivedHmac.equals(expectedHmac);
  }

  /**
   * Encrypts data using AES-CBC and signs it with HMAC-SHA256.
   * The output includes IV, ciphertext, and HMAC signature.
   * @param {Buffer} data - The plaintext data to encrypt
   * @returns {Buffer} The encrypted token (IV + ciphertext + HMAC)
   * @throws {TypeError} If data is not a Buffer
   */
  encrypt(data: Buffer): Buffer {
    if (!Buffer.isBuffer(data)) {
      throw new TypeError("Token plaintext input must be bytes");
    }

    const iv = randomBytes(16);
    const paddedData = this.pkcs7Pad(data);

    const cipher = createCipheriv(
      this.mode === "AES_128_CBC" ? "aes-128-cbc" : "aes-256-cbc",
      this.encryptionKey,
      iv
    );
    cipher.setAutoPadding(false);
    const ciphertext = Buffer.concat([
      cipher.update(paddedData),
      cipher.final(),
    ]);

    const signedParts = Buffer.concat([iv, ciphertext]);
    const hmac = createHmac("sha256", this.signingKey)
      .update(signedParts)
      .digest();

    return Buffer.concat([signedParts, hmac]);
  }

  /**
   * Decrypts a token after verifying its HMAC signature.
   * @param {Buffer} token - The encrypted token to decrypt
   * @returns {Buffer} The decrypted plaintext data
   * @throws {TypeError} If token is not a Buffer
   * @throws {Error} If HMAC verification fails or decryption fails
   */
  decrypt(token: Buffer): Buffer {
    if (!Buffer.isBuffer(token)) {
      throw new TypeError("Token must be bytes");
    }

    if (!this.verifyHmac(token)) {
      throw new Error("Token HMAC was invalid");
    }

    const iv = token.subarray(0, 16);
    const ciphertext = token.subarray(16, -32);

    try {
      const decipher = createDecipheriv(
        this.mode === "AES_128_CBC" ? "aes-128-cbc" : "aes-256-cbc",
        this.encryptionKey,
        iv
      );
      decipher.setAutoPadding(false);
      const decrypted = Buffer.concat([
        decipher.update(ciphertext),
        decipher.final(),
      ]);
      return this.pkcs7Unpad(decrypted);
    } catch (error) {
      throw new Error(`Could not decrypt token: ${(error as Error).message}`);
    }
  }

  /**
   * Applies PKCS#7 padding to data for block cipher encryption.
   * @param {Buffer} data - The data to pad
   * @returns {Buffer} The padded data
   * @private
   */
  private pkcs7Pad(data: Buffer): Buffer {
    const blockSize = 16;
    const padLength = blockSize - (data.length % blockSize);
    const padding = Buffer.alloc(padLength, padLength);
    return Buffer.concat([data, padding]);
  }

  /**
   * Removes PKCS#7 padding from decrypted data.
   * @param {Buffer} data - The padded data
   * @returns {Buffer} The unpadded data
   * @private
   */
  private pkcs7Unpad(data: Buffer): Buffer {
    const padLength = data[data.length - 1];
    return data.subarray(0, data.length - padLength);
  }
}