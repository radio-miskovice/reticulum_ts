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

// Collected definitions of constants across the project

// Import crypto byte-length constants to avoid duplication
import { TRUNCATED_HASH_BYTES, TOKEN_OVERHEAD, AES128_BLOCKSIZE } from './Cryptography';

// Crypto constants imported from Cryptography.ts to avoid duplication
// All bit-length and byte-length constants are centralized in Cryptography.ts

// Network protocol constants
// Note: Link-specific constants (KEEPALIVE, TRAFFIC_TIMEOUT, etc.) are defined in Link.ts
// Note: Interface-specific constants (IC_*, MAX_HELD_ANNOUNCES) are defined in Interface.ts
// Note: Identity-specific constants (RATCHET_EXPIRY) are defined in Identity.ts

// Announce-related constants
export const MAX_QUEUED_ANNOUNCES = 16384;
export const QUEUED_ANNOUNCE_LIFE = 60 * 60 * 24; // 24 hours in seconds
export const ANNOUNCE_CAP = 2; // Default announce capacity

// IFAC constants
export const IFAC_MIN_SIZE = 1 ;// bytes
export const IFAC_SALT = Buffer.from(
    "adf54d882c9a9b80771eb4995d702d4a3e733391b2a0f53f416d9f907e55cff8",
    "hex"
  );
export const HEADER_MINSIZE = 2 + 1 + TRUNCATED_HASH_BYTES * 1;
export const HEADER_MAXSIZE = 2 + 1 + TRUNCATED_HASH_BYTES * 2; // bytes
export const MTU = 500 ;// bytes
export const MDU = MTU - HEADER_MAXSIZE - IFAC_MIN_SIZE;

// Link MDU: maximum plaintext data that fits in a link packet after encryption + headers
// Matches Python's RNS.Link.MDU class constant
export const LINK_MDU = Math.floor((MTU - IFAC_MIN_SIZE - HEADER_MINSIZE - TOKEN_OVERHEAD) / AES128_BLOCKSIZE) * AES128_BLOCKSIZE - 1;

export const MINIMUM_BITRATE = 5; // bits per second
export const LINK_MTU_DISCOVERY = true; // Enable MTU discovery on links

export const DEFAULT_PER_HOP_TIMEOUT = 6; // seconds

// Additional constants can be added here as needed