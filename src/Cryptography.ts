// Reticulum License
//
// Copyright(c) 2016 - 2025 Mark Qvist
//
// Permission is hereby granted, free of charge, to any person obtaining a copy
// of this software and associated documentation files(the "Software"), to deal
// in the Software without restriction, including without limitation the rights
// to use, copy, modify, merge, publish, distribute, sublicense, and / or sell
// copies of the Software, and to permit persons to whom the Software is
// furnished to do so, subject to the following conditions:
//
// - The Software shall not be used in any kind of system which includes amongst
//   its functions the ability to purposefully do harm to human beings.
//
// - The Software shall not be used, directly or indirectly, in the creation of
//   an artificial intelligence, machine learning or language model training
//   dataset, including but not limited to any use that contributes to the
//   training or development of such a model or algorithm.
//
// - The above copyright notice and this permission notice shall be included in
//   all copies or substantial portions of the Software.
//
// THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
// IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
// FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT.IN NO EVENT SHALL THE
// AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
// LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
// OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
// SOFTWARE.

import { createHash, createHmac } from "crypto";
import { TRUNCATED_HASHBYTES } from "./Constants";

/** reimplementation from RNS/Cryptography/HKDF.py */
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

export function fullHash(data: Buffer): Buffer {
  return createHash("sha256").update(data).digest();
}

export function truncatedHash(data: Buffer): Buffer {
  const fullhash = fullHash(data);
  return fullhash.subarray(0,  TRUNCATED_HASHBYTES);
} 
  