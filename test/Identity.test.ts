import { Identity } from '../src/Identity';
import { IDENTITY_KEY_BYTES } from '../src/Cryptography';
import * as fs from 'fs';
import * as path from 'path';

describe('Identity - Unit Tests', () => {
  const tmpDir = path.join(__dirname, '..', 'tmp');
  
  beforeAll(() => {
    // Ensure tmp directory exists
    if (!fs.existsSync(tmpDir)) {
      fs.mkdirSync(tmpDir, { recursive: true });
    }
  });

  describe('Constructor and File I/O', () => {
    test('TC#1: Create identity, save to file, load from file, byte-compare', () => {
      const testFilePath = path.join(tmpDir, 'test_identity_1');
      
      // Create a new identity
      const originalIdentity = new Identity(true);
      
      // Get the private key bytes from the original identity
      const originalPrivateKey = originalIdentity.getPrivateKey();
      const originalPublicKey = originalIdentity.getPublicKey();
      const originalHash = originalIdentity.hash;
      
      // Save to file
      const saveSuccess = originalIdentity.toFile(testFilePath);
      expect(saveSuccess).toBe(true);
      expect(fs.existsSync(testFilePath)).toBe(true);
      
      // Load from file
      const loadedIdentity = Identity.fromFile(testFilePath);
      expect(loadedIdentity).toBeDefined();
      
      if (loadedIdentity) {
        // Get the private key bytes from the loaded identity
        const loadedPrivateKey = loadedIdentity.getPrivateKey();
        const loadedPublicKey = loadedIdentity.getPublicKey();
        const loadedHash = loadedIdentity.hash;
        
        // Byte-compare: private keys should be identical
        expect(loadedPrivateKey.equals(originalPrivateKey)).toBe(true);
        
        // Byte-compare: public keys should be identical
        expect(loadedPublicKey.equals(originalPublicKey)).toBe(true);
        
        // Byte-compare: hashes should be identical
        expect(loadedHash?.equals(originalHash!)).toBe(true);
        
        // Compare hex hashes
        expect(loadedIdentity.hexhash).toBe(originalIdentity.hexhash);
      }
      
      // Cleanup
      fs.unlinkSync(testFilePath);
    });

    test('TC#2: Load transport_identity, save to tmp, compare bytes with original', () => {
      const transportIdentityPath = path.join(
        'c:',
        'users',
        'jvavruska',
        '.reticulum',
        'storage',
        'transport_identity'
      );
      
      // Check if transport_identity exists
      if (!fs.existsSync(transportIdentityPath)) {
        console.warn(`Skipping TC#2: transport_identity not found at ${transportIdentityPath}`);
        return;
      }
      
      // Load the transport identity
      const transportIdentity = Identity.fromFile(transportIdentityPath);
      expect(transportIdentity).toBeDefined();
      
      if (transportIdentity) {
        const testFilePath = path.join(tmpDir, 'test_transport_identity');
        
        // Save to tmp/
        const saveSuccess = transportIdentity.toFile(testFilePath);
        expect(saveSuccess).toBe(true);
        expect(fs.existsSync(testFilePath)).toBe(true);
        
        // Read original file bytes
        const originalBytes = fs.readFileSync(transportIdentityPath);
        
        // Read saved file bytes
        const savedBytes = fs.readFileSync(testFilePath);
        
        // Byte-compare: files should be identical
        expect(savedBytes.equals(originalBytes)).toBe(true);
        
        // Cleanup
        fs.unlinkSync(testFilePath);
      }
    });
  });

  describe('Identity creation methods', () => {
    test('should create identity with constructor', () => {
      const identity = new Identity(true);
      
      expect(identity).toBeDefined();
      expect(identity.hash).toBeDefined();
      expect(identity.hexhash).toBeDefined();
      expect(identity.hasPrivateKey()).toBe(true);
      expect(identity.hasSigningPrivateKey()).toBe(true);
    });

    test('should create identity without keys', () => {
      const identity = new Identity(false);
      
      expect(identity).toBeDefined();
      expect(identity.hash).toBeUndefined();
      expect(identity.hexhash).toBeUndefined();
      expect(identity.hasPrivateKey()).toBe(false);
      expect(identity.hasSigningPrivateKey()).toBe(false);
    });

    test('should create identity from bytes', () => {
      // Create an identity and get its private key
      const original = new Identity(true);
      const privateKeyBytes = original.getPrivateKey();
      
      // Create new identity from those bytes
      const fromBytes = Identity.fromBytes(privateKeyBytes);
      
      expect(fromBytes).toBeDefined();
      expect(fromBytes?.hexhash).toBe(original.hexhash);
      expect(fromBytes?.getPrivateKey().equals(privateKeyBytes)).toBe(true);
    });

    test('should fail to create identity from invalid bytes', () => {
      const invalidBytes = Buffer.from('invalid');
      const identity = Identity.fromBytes(invalidBytes);
      
      expect(identity).toBeUndefined();
    });
  });

  describe('Key operations', () => {
    test('should get private and public keys', () => {
      const identity = new Identity(true);
      
      const privateKey = identity.getPrivateKey();
      const publicKey = identity.getPublicKey();
      
      expect(privateKey).toBeDefined();
      expect(publicKey).toBeDefined();
      expect(privateKey.length).toBe(IDENTITY_KEY_BYTES);
      expect(publicKey.length).toBe(IDENTITY_KEY_BYTES);
    });

    test('should throw when getting private key without keys', () => {
      const identity = new Identity(false);
      
      expect(() => identity.getPrivateKey()).toThrow('Private key not available');
    });

    test('should throw when getting public key without keys', () => {
      const identity = new Identity(false);
      
      expect(() => identity.getPublicKey()).toThrow('Public key not available');
    });

    test('should load public key', () => {
      const identity1 = new Identity(true);
      const publicKey = identity1.getPublicKey();
      
      const identity2 = new Identity(false);
      identity2.loadPublicKey(publicKey);
      
      expect(identity2.hexhash).toBe(identity1.hexhash);
      expect(identity2.hasPrivateKey()).toBe(false);
      expect(identity2.getPublicKey().equals(publicKey)).toBe(true);
    });
  });

  describe('Signing and validation', () => {
    test('should sign and validate message', () => {
      const identity = new Identity(true);
      const message = Buffer.from('Test message');
      
      const signature = identity.sign(message);
      
      expect(signature).toBeDefined();
      expect(signature.length).toBeGreaterThan(0);
      
      const isValid = identity.validate(signature, message);
      expect(isValid).toBe(true);
    });

    test('should fail validation with wrong message', () => {
      const identity = new Identity(true);
      const message = Buffer.from('Test message');
      const wrongMessage = Buffer.from('Wrong message');
      
      const signature = identity.sign(message);
      const isValid = identity.validate(signature, wrongMessage);
      
      expect(isValid).toBe(false);
    });

    test('should fail validation with wrong signature', () => {
      const identity = new Identity(true);
      const message = Buffer.from('Test message');
      const wrongSignature = Buffer.alloc(64); // Empty signature
      
      const isValid = identity.validate(wrongSignature, message);
      
      expect(isValid).toBe(false);
    });

    test('should validate signature from different identity instance', () => {
      const identity1 = new Identity(true);
      const message = Buffer.from('Test message');
      const signature = identity1.sign(message);
      
      // Create second identity with same public key
      const identity2 = new Identity(false);
      identity2.loadPublicKey(identity1.getPublicKey());
      
      const isValid = identity2.validate(signature, message);
      expect(isValid).toBe(true);
    });

    test('should throw when signing without private key', () => {
      const identity = new Identity(false);
      const message = Buffer.from('Test message');
      
      expect(() => identity.sign(message)).toThrow('does not hold a private key');
    });

    test('should throw when validating without public key', () => {
      const identity = new Identity(false);
      const message = Buffer.from('Test message');
      const signature = Buffer.alloc(64);
      
      expect(() => identity.validate(signature, message)).toThrow('does not hold a public key');
    });
  });

  describe('Encryption and decryption', () => {
    test('should encrypt and decrypt message', () => {
      const identity = new Identity(true);
      const plaintext = Buffer.from('Secret message');
      
      const ciphertext = identity.encrypt(plaintext);
      expect(ciphertext).toBeDefined();
      expect(ciphertext.length).toBeGreaterThan(plaintext.length); // Includes overhead
      
      const decrypted = identity.decrypt(ciphertext);
      expect(decrypted).toBeDefined();
      expect(decrypted?.equals(plaintext)).toBe(true);
    });

    test('should encrypt and decrypt with different identity instances', () => {
      const identity1 = new Identity(true);
      const plaintext = Buffer.from('Secret message');
      
      // Encrypt with identity1
      const ciphertext = identity1.encrypt(plaintext);
      
      // Create identity2 with same keys
      const identity2 = Identity.fromBytes(identity1.getPrivateKey());
      expect(identity2).toBeDefined();
      
      // Decrypt with identity2
      const decrypted = identity2?.decrypt(ciphertext);
      expect(decrypted?.equals(plaintext)).toBe(true);
    });

    test('should fail to decrypt with wrong key', () => {
      const identity1 = new Identity(true);
      const identity2 = new Identity(true);
      const plaintext = Buffer.from('Secret message');
      
      const ciphertext = identity1.encrypt(plaintext);
      const decrypted = identity2.decrypt(ciphertext);
      
      expect(decrypted).toBeUndefined();
    });

    test('should fail to decrypt invalid ciphertext', () => {
      const identity = new Identity(true);
      const invalidCiphertext = Buffer.from('invalid');
      
      const decrypted = identity.decrypt(invalidCiphertext);
      expect(decrypted).toBeUndefined();
    });

    test('should encrypt and decrypt empty message', () => {
      const identity = new Identity(true);
      const plaintext = Buffer.alloc(0);
      
      const ciphertext = identity.encrypt(plaintext);
      expect(ciphertext.length).toBeGreaterThan(0); // Still has overhead
      
      const decrypted = identity.decrypt(ciphertext);
      expect(decrypted).toBeDefined();
      expect(decrypted?.length).toBe(0);
    });
  });

  describe('Hash operations', () => {
    test('should generate consistent hash', () => {
      const identity = new Identity(true);
      const hash1 = identity.hash;
      const hexhash1 = identity.hexhash;
      
      // Update hashes manually
      identity.updateHashes();
      
      expect(identity.hash?.equals(hash1!)).toBe(true);
      expect(identity.hexhash).toBe(hexhash1);
    });

    test('should have same hash for same keys', () => {
      const identity1 = new Identity(true);
      const privateKey = identity1.getPrivateKey();
      
      const identity2 = Identity.fromBytes(privateKey);
      
      expect(identity2?.hexhash).toBe(identity1.hexhash);
      expect(identity2?.hash?.equals(identity1.hash!)).toBe(true);
    });

    test('should have different hashes for different identities', () => {
      const identity1 = new Identity(true);
      const identity2 = new Identity(true);
      
      expect(identity1.hexhash).not.toBe(identity2.hexhash);
      expect(identity1.hash?.equals(identity2.hash!)).toBe(false);
    });

    test('toString should return hexhash', () => {
      const identity = new Identity(true);
      
      expect(identity.toString()).toBe(identity.hexhash);
    });
  });
});
