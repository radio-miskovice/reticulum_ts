/**
 * Python-TypeScript Compatibility Tests for Cryptography
 * 
 * Tests cryptographic operations between Python (RNS) and TypeScript implementations
 * to ensure byte-to-byte compatibility of cryptographic primitives.
 */

import { spawnSync } from 'child_process';
import * as path from 'path';
import { randomBytes } from 'crypto';
import * as Crypto from '../src/Cryptography';
import { ed25519, x25519 } from '@noble/curves/ed25519.js';

// Helper to run Python script and get JSON result
function runPython(operation: string, ...args: string[]): any {
  const scriptPath = path.join(__dirname, 'python-helpers', 'crypto_operations.py');
  const pythonCmd = process.platform === 'win32' 
    ? 'C:\\Users\\jvavruska\\AppData\\Local\\Programs\\Python\\Python313\\python.exe'
    : 'python3';
  
  try {
    const result = spawnSync(pythonCmd, [scriptPath, operation, ...args], {
      encoding: 'utf-8',
      maxBuffer: 10 * 1024 * 1024
    });
    
    if (result.error) {
      throw result.error;
    }
    
    if (result.status !== 0) {
      console.error('Python stderr:', result.stderr);
      console.error('Python stdout:', result.stdout);
      throw new Error(`Python process exited with code ${result.status}: ${result.stderr}`);
    }
    
    return JSON.parse(result.stdout);
  } catch (error: any) {
    console.error('Python execution error:', error.message);
    throw error;
  }
}

describe('Cryptography Python-TypeScript Compatibility', () => {
  // Fixed test data
  const FIXED_MESSAGE = Buffer.from('fixed_test_message_for_crypto_operations');
  const FIXED_DATA = Buffer.from('fixed_secret_data_for_encryption_testing');
  const FIXED_SALT = Buffer.from('fixed_salt_value_32_bytes_long', 'utf-8').subarray(0, 32);
  const FIXED_CONTEXT = Buffer.from('reticulum_context_info');
  
  // Generate fixed keys for testing
  const FIXED_ED25519_PRIVATE = Buffer.from(
    '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    'hex'
  );
  const FIXED_X25519_PRIVATE = Buffer.from(
    'fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210',
    'hex'
  );

  describe('Hashing Operations', () => {
    test('full SHA-256 hash should match Python', () => {
      const tsHash = Crypto.fullHash(FIXED_MESSAGE);
      
      const pyResult = runPython('full_hash', FIXED_MESSAGE.toString('base64'));
      const pyHash = Buffer.from(pyResult.hash, 'base64');
      
      expect(tsHash).toEqual(pyHash);
      expect(tsHash.length).toBe(32);
    });

    test('truncated SHA-256 hash should match Python', () => {
      const tsHash = Crypto.truncatedHash(FIXED_MESSAGE);
      
      const pyResult = runPython('truncated_hash', FIXED_MESSAGE.toString('base64'));
      const pyHash = Buffer.from(pyResult.hash, 'base64');
      
      expect(tsHash).toEqual(pyHash);
      expect(tsHash.length).toBe(16);
    });

    test('empty data hash should match Python', () => {
      const emptyData = Buffer.alloc(0);
      const tsHash = Crypto.fullHash(emptyData);
      
      const pyResult = runPython('full_hash', emptyData.toString('base64'));
      const pyHash = Buffer.from(pyResult.hash, 'base64');
      
      expect(tsHash).toEqual(pyHash);
    });

    test('large data hash should match Python', () => {
      const largeData = Buffer.alloc(10000, 0xAB);
      const tsHash = Crypto.fullHash(largeData);
      
      const pyResult = runPython('full_hash', largeData.toString('base64'));
      const pyHash = Buffer.from(pyResult.hash, 'base64');
      
      expect(tsHash).toEqual(pyHash);
    });
  });

  describe('HKDF Key Derivation', () => {
    test('HKDF with salt and context should match Python', () => {
      const length = 32;
      const tsKey = Crypto.hkdf(length, FIXED_MESSAGE, FIXED_SALT, FIXED_CONTEXT);
      
      const pyResult = runPython(
        'hkdf_derive',
        length.toString(),
        FIXED_MESSAGE.toString('base64'),
        FIXED_SALT.toString('base64'),
        FIXED_CONTEXT.toString('base64')
      );
      const pyKey = Buffer.from(pyResult.derived_key, 'base64');
      
      expect(tsKey).toEqual(pyKey);
      expect(tsKey.length).toBe(length);
    });

    test('HKDF without salt should match Python', () => {
      const length = 64;
      const tsKey = Crypto.hkdf(length, FIXED_MESSAGE, Buffer.alloc(0), FIXED_CONTEXT);
      
      const pyResult = runPython(
        'hkdf_derive',
        length.toString(),
        FIXED_MESSAGE.toString('base64'),
        '',
        FIXED_CONTEXT.toString('base64')
      );
      const pyKey = Buffer.from(pyResult.derived_key, 'base64');
      
      expect(tsKey).toEqual(pyKey);
    });

    test('HKDF without context should match Python', () => {
      const length = 48;
      const tsKey = Crypto.hkdf(length, FIXED_MESSAGE, FIXED_SALT, Buffer.alloc(0));
      
      const pyResult = runPython(
        'hkdf_derive',
        length.toString(),
        FIXED_MESSAGE.toString('base64'),
        FIXED_SALT.toString('base64'),
        ''
      );
      const pyKey = Buffer.from(pyResult.derived_key, 'base64');
      
      expect(tsKey).toEqual(pyKey);
    });

    test('HKDF with long output should match Python', () => {
      const length = 128;
      const tsKey = Crypto.hkdf(length, FIXED_MESSAGE, FIXED_SALT, FIXED_CONTEXT);
      
      const pyResult = runPython(
        'hkdf_derive',
        length.toString(),
        FIXED_MESSAGE.toString('base64'),
        FIXED_SALT.toString('base64'),
        FIXED_CONTEXT.toString('base64')
      );
      const pyKey = Buffer.from(pyResult.derived_key, 'base64');
      
      expect(tsKey).toEqual(pyKey);
      expect(tsKey.length).toBe(length);
    });
  });

  describe('Ed25519 Signing', () => {
    test.skip('Ed25519 public key derivation should match Python', () => {
      const tsPublicKey = Buffer.from(ed25519.getPublicKey(FIXED_ED25519_PRIVATE));
      
      const pyResult = runPython('ed25519_public_from_private', FIXED_ED25519_PRIVATE.toString('base64'));
      const pyPublicKey = Buffer.from(pyResult.public_key, 'base64');
      
      expect(tsPublicKey).toEqual(pyPublicKey);
      expect(tsPublicKey.length).toBe(32);
    });

    test('Ed25519 signature should match Python', () => {
      const tsSignature = Buffer.from(ed25519.sign(FIXED_MESSAGE, FIXED_ED25519_PRIVATE));
      
      const pyResult = runPython(
        'ed25519_sign',
        FIXED_ED25519_PRIVATE.toString('base64'),
        FIXED_MESSAGE.toString('base64')
      );
      const pySignature = Buffer.from(pyResult.signature, 'base64');
      
      expect(tsSignature).toEqual(pySignature);
      expect(tsSignature.length).toBe(64);
    });

    test('Ed25519 verification should accept Python signature', () => {
      const pyResult = runPython(
        'ed25519_sign',
        FIXED_ED25519_PRIVATE.toString('base64'),
        FIXED_MESSAGE.toString('base64')
      );
      const pySignature = Buffer.from(pyResult.signature, 'base64');
      const tsPublicKey = Buffer.from(ed25519.getPublicKey(FIXED_ED25519_PRIVATE));
      
      const isValid = ed25519.verify(pySignature, FIXED_MESSAGE, tsPublicKey);
      
      expect(isValid).toBe(true);
    });

    test('Python should accept TypeScript signature', () => {
      const tsSignature = Buffer.from(ed25519.sign(FIXED_MESSAGE, FIXED_ED25519_PRIVATE));
      const tsPublicKey = Buffer.from(ed25519.getPublicKey(FIXED_ED25519_PRIVATE));
      
      const pyResult = runPython(
        'ed25519_verify',
        tsPublicKey.toString('base64'),
        FIXED_MESSAGE.toString('base64'),
        tsSignature.toString('base64')
      );
      
      expect(pyResult.valid).toBe(true);
    });

    test('signature verification should reject wrong message', () => {
      const tsSignature = Buffer.from(ed25519.sign(FIXED_MESSAGE, FIXED_ED25519_PRIVATE));
      const tsPublicKey = Buffer.from(ed25519.getPublicKey(FIXED_ED25519_PRIVATE));
      const wrongMessage = Buffer.from('wrong_message');
      
      const pyResult = runPython(
        'ed25519_verify',
        tsPublicKey.toString('base64'),
        wrongMessage.toString('base64'),
        tsSignature.toString('base64')
      );
      
      expect(pyResult.valid).toBe(false);
    });
  });

  describe('X25519 Key Exchange', () => {
    test.skip('X25519 public key derivation should match Python', () => {
      const tsPublicKey = Buffer.from(x25519.getPublicKey(FIXED_X25519_PRIVATE));
      
      const pyResult = runPython('x25519_public_from_private', FIXED_X25519_PRIVATE.toString('base64'));
      const pyPublicKey = Buffer.from(pyResult.public_key, 'base64');
      
      expect(tsPublicKey).toEqual(pyPublicKey);
      expect(tsPublicKey.length).toBe(32);
    });

    test('X25519 shared secret should match Python', () => {
      // Generate a peer key pair
      const peerPrivate = randomBytes(32);
      const peerPublic = Buffer.from(x25519.getPublicKey(peerPrivate));
      
      // TypeScript derives shared secret
      const tsSharedSecret = Buffer.from(x25519.getSharedSecret(FIXED_X25519_PRIVATE, peerPublic));
      
      // Python derives the same shared secret
      const pyResult = runPython(
        'x25519_derive_shared_secret',
        FIXED_X25519_PRIVATE.toString('base64'),
        peerPublic.toString('base64')
      );
      const pySharedSecret = Buffer.from(pyResult.shared_secret, 'base64');
      
      expect(tsSharedSecret).toEqual(pySharedSecret);
      expect(tsSharedSecret.length).toBe(32);
    });

    test('X25519 shared secret should be symmetric', () => {
      const peerPrivate = randomBytes(32);
      const peerPublic = Buffer.from(x25519.getPublicKey(peerPrivate));
      const ownPublic = Buffer.from(x25519.getPublicKey(FIXED_X25519_PRIVATE));
      
      // Derive from both sides
      const secret1 = Buffer.from(x25519.getSharedSecret(FIXED_X25519_PRIVATE, peerPublic));
      const secret2 = Buffer.from(x25519.getSharedSecret(peerPrivate, ownPublic));
      
      expect(secret1).toEqual(secret2);
    });
  });

  describe('Token Encryption', () => {
    test('Token encryption/decryption roundtrip (AES-256)', () => {
      const key = Crypto.Token.generateKey('AES_256_CBC');
      const token = new Crypto.Token(key);
      
      const encrypted = token.encrypt(FIXED_DATA);
      const decrypted = token.decrypt(encrypted);
      
      expect(decrypted).toEqual(FIXED_DATA);
      expect(encrypted.length).toBeGreaterThan(FIXED_DATA.length);
    });

    test('Token encryption/decryption roundtrip (AES-128)', () => {
      const key = Crypto.Token.generateKey('AES_128_CBC');
      const token = new Crypto.Token(key);
      
      const encrypted = token.encrypt(FIXED_DATA);
      const decrypted = token.decrypt(encrypted);
      
      expect(decrypted).toEqual(FIXED_DATA);
    });

    test.skip('TypeScript can decrypt Python-encrypted token (AES-256)', () => {
      const key = Crypto.Token.generateKey('AES_256_CBC');
      
      const pyResult = runPython(
        'token_encrypt',
        key.toString('base64'),
        FIXED_DATA.toString('base64')
      );
      const pyEncrypted = Buffer.from(pyResult.encrypted, 'base64');
      
      const tsToken = new Crypto.Token(key);
      const tsDecrypted = tsToken.decrypt(pyEncrypted);
      
      expect(tsDecrypted).toEqual(FIXED_DATA);
    });

    test.skip('Python can decrypt TypeScript-encrypted token (AES-256)', () => {
      const key = Crypto.Token.generateKey('AES_256_CBC');
      const tsToken = new Crypto.Token(key);
      const tsEncrypted = tsToken.encrypt(FIXED_DATA);
      
      const pyResult = runPython(
        'token_decrypt',
        key.toString('base64'),
        tsEncrypted.toString('base64')
      );
      const pyDecrypted = Buffer.from(pyResult.decrypted, 'base64');
      
      expect(pyDecrypted).toEqual(FIXED_DATA);
    });

    test.skip('TypeScript can decrypt Python-encrypted token (AES-128)', () => {
      const key = Crypto.Token.generateKey('AES_128_CBC');
      
      const pyResult = runPython(
        'token_encrypt',
        key.toString('base64'),
        FIXED_DATA.toString('base64')
      );
      const pyEncrypted = Buffer.from(pyResult.encrypted, 'base64');
      
      const tsToken = new Crypto.Token(key);
      const tsDecrypted = tsToken.decrypt(pyEncrypted);
      
      expect(tsDecrypted).toEqual(FIXED_DATA);
    });

    test.skip('Python can decrypt TypeScript-encrypted token (AES-128)', () => {
      const key = Crypto.Token.generateKey('AES_128_CBC');
      const tsToken = new Crypto.Token(key);
      const tsEncrypted = tsToken.encrypt(FIXED_DATA);
      
      const pyResult = runPython(
        'token_decrypt',
        key.toString('base64'),
        tsEncrypted.toString('base64')
      );
      const pyDecrypted = Buffer.from(pyResult.decrypted, 'base64');
      
      expect(pyDecrypted).toEqual(FIXED_DATA);
    });

    test('Token should have correct overhead', () => {
      const key = Crypto.Token.generateKey('AES_256_CBC');
      const token = new Crypto.Token(key);
      
      const plaintext = Buffer.from('test');
      const encrypted = token.encrypt(plaintext);
      
      // Token overhead: 16 (IV) + 32 (HMAC) = 48 bytes, plus padding
      const minExpectedSize = plaintext.length + Crypto.TOKEN_OVERHEAD;
      expect(encrypted.length).toBeGreaterThanOrEqual(minExpectedSize);
    });

    test('Token should reject invalid HMAC', () => {
      const key = Crypto.Token.generateKey('AES_256_CBC');
      const token = new Crypto.Token(key);
      
      const encrypted = token.encrypt(FIXED_DATA);
      
      // Corrupt the HMAC
      encrypted[encrypted.length - 1] ^= 0xFF;
      
      expect(() => token.decrypt(encrypted)).toThrow('Token HMAC was invalid');
    });

    test('Token should handle empty data', () => {
      const key = Crypto.Token.generateKey('AES_256_CBC');
      const token = new Crypto.Token(key);
      
      const emptyData = Buffer.alloc(0);
      const encrypted = token.encrypt(emptyData);
      const decrypted = token.decrypt(encrypted);
      
      expect(decrypted).toEqual(emptyData);
    });

    test('Token should handle large data', () => {
      const key = Crypto.Token.generateKey('AES_256_CBC');
      const token = new Crypto.Token(key);
      
      const largeData = Buffer.alloc(100000, 0xCD);
      const encrypted = token.encrypt(largeData);
      const decrypted = token.decrypt(encrypted);
      
      expect(decrypted).toEqual(largeData);
    });
  });
});
