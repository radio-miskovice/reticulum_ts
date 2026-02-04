import { Destination, DestinationType, Direction } from '../src/Destination';
import { Identity } from '../src/Identity';
//  import { Transport } from '../src/Transport';
import { Reticulum } from '../src/Reticulum';
import * as fs from 'fs';
import * as path from 'path';

// Mock Transport to avoid initialization requirements
jest.mock('../src/Transport', () => {
  return {
    Transport: {
      getInstance: jest.fn().mockReturnValue({
        registerDestination: jest.fn()
      })
    }
  };
});

describe('Destination - Unit Tests', () => {
  const tmpDir = path.join(__dirname, '..', 'tmp');
  
  beforeAll(() => {
    // Mock Reticulum.storagepath for Identity.getRatchet()
    (Reticulum as any).storagepath = tmpDir;
    
    // Ensure ratchets directory exists
    const ratchetsDir = path.join(tmpDir, 'ratchets');
    if (!fs.existsSync(ratchetsDir)) {
      fs.mkdirSync(ratchetsDir, { recursive: true });
    }
  });

  describe('Static Utility Methods', () => {
    describe('expandName()', () => {
      test('should expand name with identity', () => {
        const identity = new Identity(true);
        const name = Destination.expandName(identity, 'testapp', 'aspect1');
        
        expect(name).toBe(`testapp.aspect1.${identity.hexhash}`);
      });

      test('should expand name without identity', () => {
        const name = Destination.expandName(undefined, 'testapp', 'aspect1', 'aspect2');
        
        expect(name).toBe('testapp.aspect1.aspect2');
      });

      test('should expand name with multiple aspects', () => {
        const identity = new Identity(true);
        const name = Destination.expandName(identity, 'testapp', 'a1', 'a2', 'a3');
        
        expect(name).toBe(`testapp.a1.a2.a3.${identity.hexhash}`);
      });

      test('should expand name with no aspects', () => {
        const identity = new Identity(true);
        const name = Destination.expandName(identity, 'testapp');
        
        expect(name).toBe(`testapp.${identity.hexhash}`);
      });

      test('should throw on dots in app name', () => {
        expect(() => {
          Destination.expandName(undefined, 'test.app', 'aspect1');
        }).toThrow("Dots can't be used in app names");
      });

      test('should throw on dots in aspects', () => {
        expect(() => {
          Destination.expandName(undefined, 'testapp', 'aspect.one');
        }).toThrow("Dots can't be used in aspects");
      });
    });

    describe('hash()', () => {
      test('should generate hash with Identity instance', () => {
        const identity = new Identity(true);
        const hash = Destination.hash(identity, 'testapp', 'aspect1');
        
        expect(hash).toBeDefined();
        expect(hash.length).toBe(16); // TRUNCATED_HASH_BYTES
        expect(Buffer.isBuffer(hash)).toBe(true);
      });

      test('should generate hash with Buffer identity hash', () => {
        const identity = new Identity(true);
        const identityHash = identity.hash!;
        const hash = Destination.hash(identityHash, 'testapp', 'aspect1');
        
        expect(hash).toBeDefined();
        expect(hash.length).toBe(16);
      });

      test('should generate hash with undefined identity', () => {
        const hash = Destination.hash(undefined, 'testapp', 'aspect1');
        
        expect(hash).toBeDefined();
        expect(hash.length).toBe(16);
      });

      test('should generate hash with multiple aspects', () => {
        const identity = new Identity(true);
        const hash = Destination.hash(identity, 'testapp', 'a1', 'a2', 'a3');
        
        expect(hash).toBeDefined();
        expect(hash.length).toBe(16);
      });

      test('should generate different hashes for different inputs', () => {
        const identity = new Identity(true);
        const hash1 = Destination.hash(identity, 'testapp', 'aspect1');
        const hash2 = Destination.hash(identity, 'testapp', 'aspect2');
        
        expect(hash1.equals(hash2)).toBe(false);
      });

      test('should generate same hash for same inputs', () => {
        const identity = new Identity(true);
        const hash1 = Destination.hash(identity, 'testapp', 'aspect1');
        const hash2 = Destination.hash(identity, 'testapp', 'aspect1');
        
        expect(hash1.equals(hash2)).toBe(true);
      });

      test('should throw on invalid identity type', () => {
        expect(() => {
          Destination.hash(Buffer.alloc(10) as any, 'testapp', 'aspect1');
        }).toThrow('Invalid material supplied for destination hash calculation');
      });
    });

    describe('appAndAspectsFromName()', () => {
      test('should parse name with single aspect', () => {
        const [app, aspects] = Destination.appAndAspectsFromName('testapp.aspect1');
        
        expect(app).toBe('testapp');
        expect(aspects).toEqual(['aspect1']);
      });

      test('should parse name with multiple aspects', () => {
        const [app, aspects] = Destination.appAndAspectsFromName('testapp.a1.a2.a3');
        
        expect(app).toBe('testapp');
        expect(aspects).toEqual(['a1', 'a2', 'a3']);
      });

      test('should parse name with no aspects', () => {
        const [app, aspects] = Destination.appAndAspectsFromName('testapp');
        
        expect(app).toBe('testapp');
        expect(aspects).toEqual([]);
      });

      test('should parse full destination name with identity hash', () => {
        const identity = new Identity(true);
        const fullName = `testapp.aspect1.${identity.hexhash}`;
        const [app, aspects] = Destination.appAndAspectsFromName(fullName);
        
        expect(app).toBe('testapp');
        expect(aspects).toEqual(['aspect1', identity.hexhash]);
      });
    });

    describe('hashFromNameAndIdentity()', () => {
      test('should generate hash from full name and identity', () => {
        const identity = new Identity(true);
        const fullName = 'testapp.aspect1.aspect2';
        const hash = Destination.hashFromNameAndIdentity(fullName, identity);
        
        expect(hash).toBeDefined();
        expect(hash.length).toBe(16);
        expect(Buffer.isBuffer(hash)).toBe(true);
      });

      test('should match hash() result', () => {
        const identity = new Identity(true);
        const fullName = 'testapp.aspect1.aspect2';
        
        const hash1 = Destination.hashFromNameAndIdentity(fullName, identity);
        const hash2 = Destination.hash(identity, 'testapp', 'aspect1', 'aspect2');
        
        expect(hash1.equals(hash2)).toBe(true);
      });

      test('should work with simple app name', () => {
        const identity = new Identity(true);
        const fullName = 'testapp';
        const hash = Destination.hashFromNameAndIdentity(fullName, identity);
        
        expect(hash).toBeDefined();
        expect(hash.length).toBe(16);
      });
    });
  });

  describe('Constructor', () => {
    test('should create a SINGLE IN destination with new identity', () => {
      const dest = new Destination(undefined, Direction.IN, DestinationType.SINGLE, 'testapp', 'aspect1');
      
      expect(dest).toBeDefined();
      expect(dest.type).toBe(DestinationType.SINGLE);
      expect(dest.direction).toBe(Direction.IN);
      expect(dest.identity).toBeDefined();
      expect(dest.hash).toBeDefined();
      expect(dest.hexhash).toBeDefined();
      expect(dest.name).toContain('testapp.aspect1');
    });

    test('should create a SINGLE IN destination with provided identity', () => {
      const identity = new Identity(true);
      const dest = new Destination(identity, Direction.IN, DestinationType.SINGLE, 'testapp');
      
      expect(dest).toBeDefined();
      expect(dest.type).toBe(DestinationType.SINGLE);
      expect(dest.direction).toBe(Direction.IN);
      expect(dest.identity).toBe(identity);
      expect(dest.name).toBe(`testapp.${identity.hexhash}`);
    });

    test('should create a SINGLE OUT destination with identity', () => {
      const identity = new Identity(true);
      const dest = new Destination(identity, Direction.OUT, DestinationType.SINGLE, 'testapp', 'aspect1');
      
      expect(dest).toBeDefined();
      expect(dest.type).toBe(DestinationType.SINGLE);
      expect(dest.direction).toBe(Direction.OUT);
      expect(dest.identity).toBe(identity);
    });

    test('should throw when creating OUT destination without identity', () => {
      expect(() => {
        new Destination(undefined, Direction.OUT, DestinationType.SINGLE, 'testapp');
      }).toThrow("Can't create outbound SINGLE destination without an identity");
    });

    test('should create PLAIN destination without identity', () => {
      const dest = new Destination(undefined, Direction.IN, DestinationType.PLAIN, 'testapp', 'aspect1');
      
      expect(dest).toBeDefined();
      expect(dest.type).toBe(DestinationType.PLAIN);
      expect(dest.identity).toBeUndefined();
      expect(dest.name).toBe('testapp.aspect1');
    });

    test('should throw when creating PLAIN destination with identity', () => {
      const identity = new Identity(true);
      
      expect(() => {
        new Destination(identity, Direction.IN, DestinationType.PLAIN, 'testapp');
      }).toThrow('Selected destination type PLAIN cannot hold an identity');
    });

    test('should throw when app name contains dots', () => {
      expect(() => {
        new Destination(undefined, Direction.IN, DestinationType.PLAIN, 'test.app');
      }).toThrow("Dots can't be used in app names");
    });

    test('should throw when aspect contains dots', () => {
      expect(() => {
        new Destination(undefined, Direction.IN, DestinationType.PLAIN, 'testapp', 'aspect.one');
      }).toThrow("Dots can't be used in aspects");
    });

    test('should throw for invalid destination type', () => {
      expect(() => {
        new Destination(undefined, Direction.IN, 99, 'testapp');
      }).toThrow('Unknown destination type');
    });

    test('should throw for invalid direction', () => {
      expect(() => {
        new Destination(undefined, 99, DestinationType.PLAIN, 'testapp');
      }).toThrow('Unknown destination direction');
    });

    test('should create destination with multiple aspects', () => {
      const identity = new Identity(true);
      const dest = new Destination(identity, Direction.IN, DestinationType.SINGLE, 'testapp', 'aspect1', 'aspect2', 'aspect3');
      
      expect(dest).toBeDefined();
      expect(dest.name).toContain('testapp.aspect1.aspect2.aspect3');
    });

    test('should create destination with no aspects', () => {
      const identity = new Identity(true);
      const dest = new Destination(identity, Direction.IN, DestinationType.SINGLE, 'testapp');
      
      expect(dest).toBeDefined();
      expect(dest.name).toBe(`testapp.${identity.hexhash}`);
    });

    test('should have valid hash length', () => {
      const dest = new Destination(undefined, Direction.IN, DestinationType.PLAIN, 'testapp');
      
      expect(dest.hash).toBeDefined();
      expect(dest.hash.length).toBe(16); // TRUNCATED_HASH_BYTES
    });

    test('should have matching hexhash', () => {
      const dest = new Destination(undefined, Direction.IN, DestinationType.PLAIN, 'testapp');
      
      expect(dest.hexhash).toBe(dest.hash.toString('hex'));
    });

    test('should have nameHash defined', () => {
      const dest = new Destination(undefined, Direction.IN, DestinationType.PLAIN, 'testapp', 'aspect1');
      
      expect(dest.nameHash).toBeDefined();
      expect(dest.nameHash.length).toBeGreaterThan(0);
    });

    test('should initialize with default properties', () => {
      const dest = new Destination(undefined, Direction.IN, DestinationType.PLAIN, 'testapp');
      
      expect(dest.acceptLinkRequests).toBe(true);
      expect(dest.callbacks).toEqual({});
      expect(dest.links).toEqual([]);
      expect(dest.pathResponses.size).toBe(0);
      expect(dest.requestHandlers.size).toBe(0);
    });
  });

  describe('Encryption and Decryption', () => {
    test('should encrypt and decrypt without ratchets', () => {
      const identity = new Identity(true);
      const dest = new Destination(identity, Direction.IN, DestinationType.SINGLE, 'testapp');
      
      const plaintext = Buffer.from('Hello, Reticulum! This is a test message without ratchets.');
      
      // Encrypt
      const ciphertext = dest.encrypt(plaintext);
      expect(ciphertext).toBeDefined();
      expect(ciphertext.length).toBeGreaterThan(plaintext.length);
      
      // Decrypt
      const decrypted = dest.decrypt(ciphertext);
      expect(decrypted).toBeDefined();
      expect(decrypted?.equals(plaintext)).toBe(true);
    });

    test('should encrypt and decrypt with ratchets', () => {
      const identity = new Identity(true);
      const dest = new Destination(identity, Direction.IN, DestinationType.SINGLE, 'testapp');
      
      // Enable ratchets with unique path for this test
      const ratchetPath = path.join(tmpDir, 'test_dest_ratchets_encrypt');
      dest.enableRatchets(ratchetPath);
      
      // Generate a ratchet
      dest.rotateRatchets();
      
      const plaintext = Buffer.from('Hello, Reticulum! This is a test message with ratchets for forward secrecy.');
      
      // Encrypt
      const ciphertext = dest.encrypt(plaintext);
      expect(ciphertext).toBeDefined();
      expect(ciphertext.length).toBeGreaterThan(plaintext.length);
      
      // Decrypt
      const decrypted = dest.decrypt(ciphertext);
      expect(decrypted).toBeDefined();
      expect(decrypted?.equals(plaintext)).toBe(true);
      
      // Cleanup
      if (fs.existsSync(ratchetPath)) {
        fs.unlinkSync(ratchetPath);
      }
    });

    test('should encrypt and decrypt empty message', () => {
      const identity = new Identity(true);
      const dest = new Destination(identity, Direction.IN, DestinationType.SINGLE, 'testapp');
      
      const plaintext = Buffer.alloc(0);
      
      const ciphertext = dest.encrypt(plaintext);
      expect(ciphertext.length).toBeGreaterThan(0); // Has overhead
      
      const decrypted = dest.decrypt(ciphertext);
      expect(decrypted).toBeDefined();
      expect(decrypted?.length).toBe(0);
    });

    test('should fail to decrypt with wrong identity', () => {
      const identity1 = new Identity(true);
      const identity2 = new Identity(true);
      const dest1 = new Destination(identity1, Direction.IN, DestinationType.SINGLE, 'testapp');
      const dest2 = new Destination(identity2, Direction.IN, DestinationType.SINGLE, 'testapp');
      
      const plaintext = Buffer.from('Secret message');
      
      const ciphertext = dest1.encrypt(plaintext);
      const decrypted = dest2.decrypt(ciphertext);
      
      expect(decrypted).toBeUndefined();
    });

    test('PLAIN destination should return plaintext unchanged', () => {
      const dest = new Destination(undefined, Direction.IN, DestinationType.PLAIN, 'testapp');
      
      const plaintext = Buffer.from('Unencrypted message');
      
      const encrypted = dest.encrypt(plaintext);
      expect(encrypted.equals(plaintext)).toBe(true);
      
      const decrypted = dest.decrypt(encrypted);
      expect(decrypted?.equals(plaintext)).toBe(true);
    });
  });

  describe('Ratchet Operations', () => {
    test('should enable ratchets and create file', () => {
      const identity = new Identity(true);
      const dest = new Destination(identity, Direction.IN, DestinationType.SINGLE, 'testapp');
      
      const ratchetPath = path.join(tmpDir, 'test_ratchets_enable');
      
      const result = dest.enableRatchets(ratchetPath);
      expect(result).toBe(true);
      expect(dest.ratchets).toBeDefined();
      expect(dest.ratchetsPath).toBe(ratchetPath);
      expect(fs.existsSync(ratchetPath)).toBe(true);
      
      // Cleanup
      fs.unlinkSync(ratchetPath);
    });

    test('should load existing ratchet file (empty)', () => {
      const ratchetPath = path.join(tmpDir, 'ratchets_empty');
      const identityPath = path.join(tmpDir, 'test_ratchet_identity');
      
      expect(fs.existsSync(ratchetPath)).toBe(true);
      expect(fs.existsSync(identityPath)).toBe(true);
      
      const identity = Identity.fromFile(identityPath);
      expect(identity).toBeDefined();
      
      const dest = new Destination(identity!, Direction.IN, DestinationType.SINGLE, 'testapp');
      dest.enableRatchets(ratchetPath);
      
      expect(dest.ratchets).toBeDefined();
      expect(dest.ratchets?.length).toBe(0);
    });

    test('should load existing ratchet file (single ratchet)', () => {
      const ratchetPath = path.join(tmpDir, 'ratchets_single');
      const identityPath = path.join(tmpDir, 'test_ratchet_identity');
      
      const identity = Identity.fromFile(identityPath);
      const dest = new Destination(identity!, Direction.IN, DestinationType.SINGLE, 'testapp');
      dest.enableRatchets(ratchetPath);
      
      expect(dest.ratchets?.length).toBe(1);
    });

    test('should load existing ratchet file (multiple ratchets)', () => {
      const ratchetPath = path.join(tmpDir, 'ratchets_multiple');
      const identityPath = path.join(tmpDir, 'test_ratchet_identity');
      
      const identity = Identity.fromFile(identityPath);
      const dest = new Destination(identity!, Direction.IN, DestinationType.SINGLE, 'testapp');
      dest.enableRatchets(ratchetPath);
      
      expect(dest.ratchets?.length).toBe(5);
    });

    test('should load existing ratchet file (full retention)', () => {
      const ratchetPath = path.join(tmpDir, 'ratchets_full');
      const identityPath = path.join(tmpDir, 'test_ratchet_identity');
      
      const identity = Identity.fromFile(identityPath);
      const dest = new Destination(identity!, Direction.IN, DestinationType.SINGLE, 'testapp');
      dest.enableRatchets(ratchetPath);
      
      expect(dest.ratchets?.length).toBe(512);
    });

    test('should throw on corrupted ratchet file', () => {
      const ratchetPath = path.join(tmpDir, 'ratchets_corrupted');
      const identityPath = path.join(tmpDir, 'test_ratchet_identity');
      
      const identity = Identity.fromFile(identityPath);
      const dest = new Destination(identity!, Direction.IN, DestinationType.SINGLE, 'testapp');
      
      expect(() => dest.enableRatchets(ratchetPath)).toThrow('Invalid ratchet file signature');
    });

    test('should rotate ratchets and persist', () => {
      const identity = new Identity(true);
      const dest = new Destination(identity, Direction.IN, DestinationType.SINGLE, 'testapp');
      
      const ratchetPath = path.join(tmpDir, 'test_ratchets_rotate');
      dest.enableRatchets(ratchetPath);
      
      const initialCount = dest.ratchets?.length || 0;
      
      // Force rotation by setting time to past
      dest.latestRatchetTime = 0;
      dest.rotateRatchets();
      
      expect(dest.ratchets?.length).toBe(initialCount + 1);
      expect(fs.existsSync(ratchetPath)).toBe(true);
      
      // Cleanup
      fs.unlinkSync(ratchetPath);
    });

    test('should not rotate if interval has not elapsed', () => {
      const identity = new Identity(true);
      const dest = new Destination(identity, Direction.IN, DestinationType.SINGLE, 'testapp');
      
      const ratchetPath = path.join(tmpDir, 'test_ratchets_no_rotate');
      dest.enableRatchets(ratchetPath);
      
      // Set recent rotation time
      dest.latestRatchetTime = Date.now() / 1000;
      
      const initialCount = dest.ratchets?.length || 0;
      dest.rotateRatchets();
      
      // Count should not increase
      expect(dest.ratchets?.length).toBe(initialCount);
      
      // Cleanup
      fs.unlinkSync(ratchetPath);
    });

    test('should throw when rotating ratchets without enabling', () => {
      const identity = new Identity(true);
      const dest = new Destination(identity, Direction.IN, DestinationType.SINGLE, 'testapp');
      
      expect(() => dest.rotateRatchets()).toThrow('ratchets are not enabled');
    });

    test('should set and get ratchet interval', () => {
      const identity = new Identity(true);
      const dest = new Destination(identity, Direction.IN, DestinationType.SINGLE, 'testapp');
      
      const newInterval = 60; // 60 seconds
      dest.setRatchetInterval(newInterval);
      
      expect(dest.ratchetInterval).toBe(newInterval);
    });

    test('should set and get retained ratchets', () => {
      const identity = new Identity(true);
      const dest = new Destination(identity, Direction.IN, DestinationType.SINGLE, 'testapp');
      
      const newCount = 256;
      dest.setRetainedRatchets(newCount);
      
      expect(dest.retainedRatchets).toBe(newCount);
    });
  });

  describe('Signing', () => {
    test('should sign message with SINGLE destination', () => {
      const identity = new Identity(true);
      const dest = new Destination(identity, Direction.IN, DestinationType.SINGLE, 'testapp');
      
      const message = Buffer.from('Test message');
      const signature = dest.sign(message);
      
      expect(signature).toBeDefined();
      expect(signature!.length).toBeGreaterThan(0);
      
      // Verify with identity
      const isValid = identity.validate(signature!, message);
      expect(isValid).toBe(true);
    });

    test('should not sign with PLAIN destination', () => {
      const dest = new Destination(undefined, Direction.IN, DestinationType.PLAIN, 'testapp');
      
      const message = Buffer.from('Test message');
      const signature = dest.sign(message);
      
      expect(signature).toBeUndefined();
    });
  });

  describe('GROUP Destinations', () => {
    test('should create keys for GROUP destination', () => {
      const dest = new Destination(undefined, Direction.IN, DestinationType.GROUP, 'testapp');
      
      dest.createKeys();
      
      const privateKey = dest.getPrivateKey();
      expect(privateKey).toBeDefined();
      expect(privateKey.length).toBeGreaterThan(0);
    });

    test('should throw when creating keys for PLAIN destination', () => {
      const dest = new Destination(undefined, Direction.IN, DestinationType.PLAIN, 'testapp');
      
      expect(() => dest.createKeys()).toThrow('A plain destination does not hold any keys');
    });

    test('should throw when creating keys for SINGLE destination', () => {
      const identity = new Identity(true);
      const dest = new Destination(identity, Direction.IN, DestinationType.SINGLE, 'testapp');
      
      expect(() => dest.createKeys()).toThrow('A single destination holds keys through an Identity instance');
    });

    test('should load private key for GROUP destination', () => {
      const dest = new Destination(undefined, Direction.IN, DestinationType.GROUP, 'testapp');
      
      // Create keys on one destination
      dest.createKeys();
      const key = dest.getPrivateKey();
      
      // Load key on another destination
      const dest2 = new Destination(undefined, Direction.IN, DestinationType.GROUP, 'testapp');
      dest2.loadPrivateKey(key);
      
      const key2 = dest2.getPrivateKey();
      expect(key2.equals(key)).toBe(true);
    });

    test('should encrypt and decrypt with GROUP destination', () => {
      const dest = new Destination(undefined, Direction.IN, DestinationType.GROUP, 'testapp');
      dest.createKeys();
      
      const plaintext = Buffer.from('Test message for GROUP destination');
      
      // Encrypt
      const ciphertext = dest.encrypt(plaintext);
      expect(ciphertext).toBeDefined();
      expect(ciphertext.length).toBeGreaterThan(0);
      expect(ciphertext.equals(plaintext)).toBe(false);
      
      // Decrypt
      const decrypted = dest.decrypt(ciphertext);
      expect(decrypted).toBeDefined();
      expect(decrypted!.equals(plaintext)).toBe(true);
    });

    test('should encrypt and decrypt between two GROUP destinations with same key', () => {
      const dest1 = new Destination(undefined, Direction.IN, DestinationType.GROUP, 'testapp');
      dest1.createKeys();
      const key = dest1.getPrivateKey();
      
      const dest2 = new Destination(undefined, Direction.IN, DestinationType.GROUP, 'testapp');
      dest2.loadPrivateKey(key);
      
      const plaintext = Buffer.from('Shared group message');
      
      // Encrypt with dest1
      const ciphertext = dest1.encrypt(plaintext);
      
      // Decrypt with dest2
      const decrypted = dest2.decrypt(ciphertext);
      expect(decrypted).toBeDefined();
      expect(decrypted!.equals(plaintext)).toBe(true);
    });

    test('should fail to decrypt with different GROUP key', () => {
      const dest1 = new Destination(undefined, Direction.IN, DestinationType.GROUP, 'testapp');
      dest1.createKeys();
      
      const dest2 = new Destination(undefined, Direction.IN, DestinationType.GROUP, 'testapp');
      dest2.createKeys();
      
      const plaintext = Buffer.from('Secret group message');
      const ciphertext = dest1.encrypt(plaintext);
      
      // Should throw when trying to decrypt with wrong key
      expect(() => dest2.decrypt(ciphertext)).toThrow();
    });

    test('should throw when encrypting without key', () => {
      const dest = new Destination(undefined, Direction.IN, DestinationType.GROUP, 'testapp');
      
      const plaintext = Buffer.from('Test message');
      
      expect(() => dest.encrypt(plaintext)).toThrow('No private key held by GROUP destination');
    });

    test('should throw when decrypting without key', () => {
      const dest = new Destination(undefined, Direction.IN, DestinationType.GROUP, 'testapp');
      
      const ciphertext = Buffer.from('fake ciphertext');
      
      expect(() => dest.decrypt(ciphertext)).toThrow('No private key held by GROUP destination');
    });

    test('should throw getPrivateKey on PLAIN destination', () => {
      const dest = new Destination(undefined, Direction.IN, DestinationType.PLAIN, 'testapp');
      
      expect(() => dest.getPrivateKey()).toThrow('A plain destination does not hold any keys');
    });

    test('should throw getPrivateKey on SINGLE destination', () => {
      const identity = new Identity(true);
      const dest = new Destination(identity, Direction.IN, DestinationType.SINGLE, 'testapp');
      
      expect(() => dest.getPrivateKey()).toThrow('A single destination holds keys through an Identity instance');
    });

    test('should throw loadPrivateKey on PLAIN destination', () => {
      const dest = new Destination(undefined, Direction.IN, DestinationType.PLAIN, 'testapp');
      const key = Buffer.alloc(32);
      
      expect(() => dest.loadPrivateKey(key)).toThrow('A plain destination does not hold any keys');
    });

    test('should throw loadPrivateKey on SINGLE destination', () => {
      const identity = new Identity(true);
      const dest = new Destination(identity, Direction.IN, DestinationType.SINGLE, 'testapp');
      const key = Buffer.alloc(32);
      
      expect(() => dest.loadPrivateKey(key)).toThrow('A single destination holds keys through an Identity instance');
    });
  });

  describe('Ratchet Advanced', () => {
    test('should enforce ratchets when enabled', () => {
      const identity = new Identity(true);
      const dest = new Destination(identity, Direction.IN, DestinationType.SINGLE, 'testapp');
      
      const ratchetPath = path.join(tmpDir, 'test_ratchets_enforce');
      dest.enableRatchets(ratchetPath);
      
      const result = dest.enforceRatchets();
      expect(result).toBe(true);
      
      // Cleanup
      if (fs.existsSync(ratchetPath)) {
        fs.unlinkSync(ratchetPath);
      }
    });

    test('should not enforce ratchets when not enabled', () => {
      const identity = new Identity(true);
      const dest = new Destination(identity, Direction.IN, DestinationType.SINGLE, 'testapp');
      
      const result = dest.enforceRatchets();
      expect(result).toBe(false);
    });

    test('should fail to decrypt with base identity key when ratchets enforced', () => {
      const identity = new Identity(true);
      const dest = new Destination(identity, Direction.IN, DestinationType.SINGLE, 'testapp');
      
      const ratchetPath = path.join(tmpDir, 'test_ratchets_enforce_decrypt');
      dest.enableRatchets(ratchetPath);
      dest.enforceRatchets();
      dest.rotateRatchets(); // Generate at least one ratchet
      
      const plaintext = Buffer.from('Message for enforcement test');
      
      // Encrypt with base identity key (not ratchet)
      const ciphertext = identity.encrypt(plaintext);
      
      // Should fail to decrypt because ratchets are enforced
      const decrypted = dest.decrypt(ciphertext);
      expect(decrypted).toBeUndefined();
      
      // Cleanup
      if (fs.existsSync(ratchetPath)) {
        fs.unlinkSync(ratchetPath);
      }
    });

    test('should successfully decrypt with ratchet when ratchets enforced', () => {
      const identity = new Identity(true);
      const dest = new Destination(identity, Direction.IN, DestinationType.SINGLE, 'testapp');
      
      const ratchetPath = path.join(tmpDir, `test_ratchets_enforce_success_${Date.now()}`);
      
      // Cleanup if exists from previous run
      if (fs.existsSync(ratchetPath)) {
        fs.unlinkSync(ratchetPath);
      }
      
      dest.enableRatchets(ratchetPath);
      dest.enforceRatchets();
      dest.rotateRatchets(); // Generate ratchet
      
      // Manually remember the ratchet (normally done in announce())
      const ratchetPubBytes = (Identity as any)._ratchetPublicBytes(dest.ratchets![0]);
      (Identity as any)._rememberRatchet(dest.hash, Buffer.from(ratchetPubBytes));
      
      const plaintext = Buffer.from('Message with ratchet encryption');
      
      // Encrypt with ratchet
      const ciphertext = dest.encrypt(plaintext);
      
      // Should succeed because we're using ratchet
      const decrypted = dest.decrypt(ciphertext);
      expect(decrypted).toBeDefined();
      expect(decrypted!.equals(plaintext)).toBe(true);
      
      // Cleanup
      if (fs.existsSync(ratchetPath)) {
        fs.unlinkSync(ratchetPath);
      }
    });

    test('should reload ratchets from disk on decryption failure', () => {
      const identity = new Identity(true);
      const ratchetPath = path.join(tmpDir, 'test_ratchets_reload');
      
      // Create first destination and encrypt
      const dest1 = new Destination(identity, Direction.IN, DestinationType.SINGLE, 'testapp');
      dest1.enableRatchets(ratchetPath);
      dest1.rotateRatchets();
      
      const plaintext = Buffer.from('Message for reload test');
      const ciphertext = dest1.encrypt(plaintext);
      
      // Create second destination with same ratchet file
      const dest2 = new Destination(identity, Direction.IN, DestinationType.SINGLE, 'testapp');
      dest2.enableRatchets(ratchetPath);
      
      // dest2 has loaded ratchets from disk, should decrypt successfully
      const decrypted = dest2.decrypt(ciphertext);
      expect(decrypted).toBeDefined();
      expect(decrypted!.equals(plaintext)).toBe(true);
      
      // Cleanup
      if (fs.existsSync(ratchetPath)) {
        fs.unlinkSync(ratchetPath);
      }
    });

    test('should handle ratchet retention limit', () => {
      const identity = new Identity(true);
      const dest = new Destination(identity, Direction.IN, DestinationType.SINGLE, 'testapp');
      
      const ratchetPath = path.join(tmpDir, `test_ratchets_retention_${Date.now()}`);
      
      // Cleanup if exists from previous run
      if (fs.existsSync(ratchetPath)) {
        fs.unlinkSync(ratchetPath);
      }
      
      dest.enableRatchets(ratchetPath);
      
      // Set retention to 3 ratchets
      dest.setRetainedRatchets(3);
      expect(dest.retainedRatchets).toBe(3);
      
      // Generate 5 ratchets
      dest.latestRatchetTime = 0; // Force rotation
      dest.rotateRatchets();
      dest.latestRatchetTime = 0;
      dest.rotateRatchets();
      dest.latestRatchetTime = 0;
      dest.rotateRatchets();
      dest.latestRatchetTime = 0;
      dest.rotateRatchets();
      dest.latestRatchetTime = 0;
      dest.rotateRatchets();
      
      // Should only retain 3
      expect(dest.ratchets!.length).toBe(3);
      
      // Cleanup
      if (fs.existsSync(ratchetPath)) {
        fs.unlinkSync(ratchetPath);
      }
    });

    test('should decrypt with older ratchet within retention window', () => {
      const identity = new Identity(true);
      const dest = new Destination(identity, Direction.IN, DestinationType.SINGLE, 'testapp');
      
      const ratchetPath = path.join(tmpDir, 'test_ratchets_old');
      dest.enableRatchets(ratchetPath);
      dest.setRetainedRatchets(5);
      
      // Generate first ratchet and encrypt
      dest.rotateRatchets();
      const plaintext = Buffer.from('Message with old ratchet');
      const ciphertext = dest.encrypt(plaintext);
      
      // Generate more ratchets (but keep old one in retention)
      dest.latestRatchetTime = 0;
      dest.rotateRatchets();
      dest.latestRatchetTime = 0;
      dest.rotateRatchets();
      
      // Should still decrypt with older ratchet
      const decrypted = dest.decrypt(ciphertext);
      expect(decrypted).toBeDefined();
      expect(decrypted!.equals(plaintext)).toBe(true);
      
      // Cleanup
      if (fs.existsSync(ratchetPath)) {
        fs.unlinkSync(ratchetPath);
      }
    });

    test('should fail to decrypt with ratchet beyond retention window', () => {
      const identity = new Identity(true);
      const dest = new Destination(identity, Direction.IN, DestinationType.SINGLE, 'testapp');
      
      const ratchetPath = path.join(tmpDir, `test_ratchets_expired_${Date.now()}`);
      
      // Cleanup if exists from previous run
      if (fs.existsSync(ratchetPath)) {
        fs.unlinkSync(ratchetPath);
      }
      
      dest.enableRatchets(ratchetPath);
      dest.setRetainedRatchets(2); // Very small retention
      
      // Generate first ratchet and encrypt
      dest.rotateRatchets();
      
      // Manually remember the ratchet for encryption
      const ratchetPubBytes = (Identity as any)._ratchetPublicBytes(dest.ratchets![0]);
      (Identity as any)._rememberRatchet(dest.hash, Buffer.from(ratchetPubBytes));
      
      const plaintext = Buffer.from('Message with expired ratchet');
      const ciphertext = dest.encrypt(plaintext);
      
      // Generate many more ratchets to push old one out
      dest.latestRatchetTime = 0;
      dest.rotateRatchets();
      dest.latestRatchetTime = 0;
      dest.rotateRatchets();
      dest.latestRatchetTime = 0;
      dest.rotateRatchets();
      
      // Old ratchet should be gone
      expect(dest.ratchets!.length).toBe(2);
      
      // Should fail to decrypt
      const decrypted = dest.decrypt(ciphertext);
      expect(decrypted).toBeUndefined();
      
      // Cleanup
      if (fs.existsSync(ratchetPath)) {
        fs.unlinkSync(ratchetPath);
      }
    });
  });
});
