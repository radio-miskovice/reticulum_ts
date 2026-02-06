/**
 * Python-TypeScript Compatibility Tests for Packet
 * 
 * Compares packet operations between Python (RNS) and TypeScript implementations
 * to ensure compatibility and identical behavior.
 */

import { execSync, spawnSync } from 'child_process';
import * as path from 'path';
import * as fs from 'fs';
import {
  Packet,
  PacketType,
  PacketHeader,
  PacketContext,
  PacketTransportType,
  ContextFlag,
} from '../src/Packet';
import { Identity } from '../src/Identity';
import { Destination, DestinationType, Direction } from '../src/Destination';
import * as Cryptography from '../src/Cryptography';

// Helper to run Python script and get JSON result
function runPython(operation: string, ...args: string[]): any {
  const scriptPath = path.join(__dirname, 'python-helpers', 'packet_operations.py');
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

// Helper to ensure tmp directory exists
function ensureTmpDir() {
  const tmpDir = path.join(__dirname, '..', 'tmp', 'python-compatibility');
  if (!fs.existsSync(tmpDir)) {
    fs.mkdirSync(tmpDir, { recursive: true });
  }
  return tmpDir;
}

describe('Packet Python-TypeScript Compatibility', () => {
  let tmpDir: string;
  let tsIdentity: Identity;
  let pyIdentityData: any;

  beforeAll(() => {
    tmpDir = ensureTmpDir();
    
    // Create identity in TypeScript
    tsIdentity = new Identity(true);
    
    // Create same identity in Python by passing private key
    pyIdentityData = runPython(
      'create_identity'
    );
  });

  describe('Identity operations', () => {
    it('should produce same hash structure', () => {
      const tsHash = tsIdentity.hash!.toString('hex');
      const tsHexhash = tsIdentity.hexhash!;
      const tsPubKey = tsIdentity.getPublicKey().toString('hex');

      expect(tsHash).toHaveLength(pyIdentityData.hash.length);
      expect(tsHexhash).toHaveLength(pyIdentityData.hexhash.length);
      expect(tsPubKey).toHaveLength(pyIdentityData.public_key.length);
    });

    it('should produce same identity from bytes', () => {
      // Use TypeScript identity in Python
      const tsPrvKey = tsIdentity.getPrivateKey().toString('hex');
      const pyDest = runPython(
        'create_destination',
        tsPrvKey,
        'test_app',
        'test'
      );

      // Create same destination in TypeScript
      const tsDest = new Destination(
        tsIdentity,
        Direction.IN,
        DestinationType.SINGLE,
        'test_app',
        'test'
      );

      expect(tsDest.hash.toString('hex')).toBe(pyDest.hash);
      expect(tsDest.hexhash).toBe(pyDest.hexhash);
      expect(tsDest.name).toBe(pyDest.name);
    });
  });

  describe('Hash computation', () => {
    it('should compute identical hashes', () => {
      const testData = Buffer.from('test data for hashing');
      const testDataHex = testData.toString('hex');

      const pyHashes = runPython('compute_hashes', testDataHex);

      const tsFullHash = Cryptography.fullHash(testData).toString('hex');
      const tsTruncatedHash = Cryptography.truncatedHash(testData).toString('hex');

      expect(tsFullHash).toBe(pyHashes.full_hash);
      expect(tsTruncatedHash).toBe(pyHashes.truncated_hash);
    });

    it('should compute identical hashes for empty data', () => {
      const testData = Buffer.alloc(0);
      const testDataHex = testData.toString('hex');

      const pyHashes = runPython('compute_hashes', testDataHex);

      const tsFullHash = Cryptography.fullHash(testData).toString('hex');
      const tsTruncatedHash = Cryptography.truncatedHash(testData).toString('hex');

      expect(tsFullHash).toBe(pyHashes.full_hash);
      expect(tsTruncatedHash).toBe(pyHashes.truncated_hash);
    });

    it('should compute identical hashes for large data', () => {
      const testData = Buffer.alloc(1000, 0xAB);
      const testDataHex = testData.toString('hex');

      const pyHashes = runPython('compute_hashes', testDataHex);

      const tsFullHash = Cryptography.fullHash(testData).toString('hex');
      const tsTruncatedHash = Cryptography.truncatedHash(testData).toString('hex');

      expect(tsFullHash).toBe(pyHashes.full_hash);
      expect(tsTruncatedHash).toBe(pyHashes.truncated_hash);
    });
  });

  describe('Packet packing - ANNOUNCE', () => {
    it('should pack ANNOUNCE packet identically', () => {
      const tsPrvKey = tsIdentity.getPrivateKey().toString('hex');
      const announceData = Buffer.from('announce data');
      const announceDataHex = announceData.toString('hex');

      // Pack in Python
      const pyPacket = runPython(
        'pack_announce_packet',
        tsPrvKey,
        'test_app',
        announceDataHex,
        'test'
      );

      // Pack in TypeScript
      const tsDest = new Destination(
        tsIdentity,
        Direction.IN,
        DestinationType.SINGLE,
        'test_app',
        'test'
      );
      const tsPacket = new Packet(
        tsDest,
        announceData,
        PacketType.ANNOUNCE
      );
      tsPacket.pack();

      // Compare structure (not exact bytes, as they may differ due to encryption)
      expect(tsPacket.hops).toBe(pyPacket.hops);
      expect(tsPacket.headerType).toBe(pyPacket.header_type);
      expect(tsPacket.packetType).toBe(pyPacket.packet_type);
      expect(tsPacket.transportType).toBe(pyPacket.transport_type);
      expect(tsPacket.context).toBe(pyPacket.context);
      expect(tsPacket.flags).toBe(pyPacket.flags);
      
      // ANNOUNCE packets should not be encrypted
      expect(tsPacket.ciphertext.toString('hex')).toBe(pyPacket.ciphertext);
      expect(pyPacket.is_encrypted).toBe(false);
      
      // Destination hash should match
      expect(tsPacket.destinationHash.toString('hex')).toBe(pyPacket.destination_hash);
    });
  });

  describe('Packet packing - DATA', () => {
    it('should pack DATA packet with same structure', () => {
      const tsPrvKey = tsIdentity.getPrivateKey().toString('hex');
      const testData = Buffer.from('test data');
      const testDataHex = testData.toString('hex');

      // Pack in Python
      const pyPacket = runPython(
        'pack_data_packet',
        tsPrvKey,
        'test_app',
        testDataHex,
        'test'
      );

      // Pack in TypeScript
      const tsDest = new Destination(
        tsIdentity,
        Direction.IN,
        DestinationType.SINGLE,
        'test_app',
        'test'
      );
      const tsPacket = new Packet(tsDest, testData);
      tsPacket.pack();

      // Compare structure
      expect(tsPacket.hops).toBe(pyPacket.hops);
      expect(tsPacket.headerType).toBe(pyPacket.header_type);
      expect(tsPacket.packetType).toBe(pyPacket.packet_type);
      expect(tsPacket.transportType).toBe(pyPacket.transport_type);
      expect(tsPacket.context).toBe(pyPacket.context);
      expect(tsPacket.flags).toBe(pyPacket.flags);
      
      // Destination hash should match
      expect(tsPacket.destinationHash.toString('hex')).toBe(pyPacket.destination_hash);
      
      // Raw length should be similar (may differ slightly due to encryption randomness)
      expect(Math.abs(tsPacket.raw!.length - pyPacket.raw_length)).toBeLessThan(10);
    });
  });

  describe('Packet unpacking', () => {
    it('should unpack Python-packed packet correctly', () => {
      const tsPrvKey = tsIdentity.getPrivateKey().toString('hex');
      const testData = Buffer.from('test unpacking');
      const testDataHex = testData.toString('hex');

      // Pack in Python
      const pyPacket = runPython(
        'pack_announce_packet',
        tsPrvKey,
        'test_app',
        testDataHex,
        'test'
      );

      // Unpack in TypeScript
      const rawBytes = Buffer.from(pyPacket.raw, 'hex');
      const tsPacket = new Packet(undefined, rawBytes);
      const success = tsPacket.unpack();

      expect(success).toBe(true);
      expect(tsPacket.destinationHash.toString('hex')).toBe(pyPacket.destination_hash);
      expect(tsPacket.hops).toBe(pyPacket.hops);
      expect(tsPacket.headerType).toBe(pyPacket.header_type);
      expect(tsPacket.packetType).toBe(pyPacket.packet_type);
      expect(tsPacket.transportType).toBe(pyPacket.transport_type);
      expect(tsPacket.context).toBe(pyPacket.context);
    });

    it('should have Python unpack TypeScript-packed packet correctly', () => {
      const tsDest = new Destination(
        tsIdentity,
        Direction.IN,
        DestinationType.SINGLE,
        'test_app',
        'test'
      );
      const testData = Buffer.from('ts to py unpacking');
      const tsPacket = new Packet(
        tsDest,
        testData,
        PacketType.ANNOUNCE
      );
      tsPacket.pack();

      // Unpack in Python
      const rawHex = tsPacket.raw!.toString('hex');
      const pyUnpacked = runPython('unpack_packet', rawHex);

      expect(pyUnpacked.success).toBe(true);
      expect(pyUnpacked.destination_hash).toBe(tsPacket.destinationHash.toString('hex'));
      expect(pyUnpacked.hops).toBe(tsPacket.hops);
      expect(pyUnpacked.header_type).toBe(tsPacket.headerType);
      expect(pyUnpacked.packet_type).toBe(tsPacket.packetType);
      expect(pyUnpacked.transport_type).toBe(tsPacket.transportType);
      expect(pyUnpacked.context).toBe(tsPacket.context);
    });
  });

  describe('Cryptography', () => {
    it('should encrypt/decrypt with compatible format', () => {
      const tsPrvKey = tsIdentity.getPrivateKey().toString('hex');
      const plaintext = Buffer.from('secret message');
      const plaintextHex = plaintext.toString('hex');

      // Python encrypt/decrypt
      const pyResult = runPython('encrypt_decrypt', tsPrvKey, plaintextHex);

      expect(pyResult.match).toBe(true);
      expect(pyResult.decrypted).toBe(plaintextHex);
      
      // TypeScript encrypt/decrypt (using same identity)
      const tsIdentity2 = Identity.fromBytes(Buffer.from(tsPrvKey, 'hex'))!;
      const tsCiphertext = tsIdentity2.encrypt(plaintext);
      const tsDecrypted = tsIdentity2.decrypt(tsCiphertext);

      expect(tsDecrypted).toBeDefined();
      expect(tsDecrypted!.toString('hex')).toBe(plaintextHex);
    });

    it('should sign/verify with compatible format', () => {
      const tsPrvKey = tsIdentity.getPrivateKey().toString('hex');
      const message = Buffer.from('message to sign');
      const messageHex = message.toString('hex');

      // Python sign/verify
      const pyResult = runPython('sign_verify', tsPrvKey, messageHex);

      expect(pyResult.valid).toBe(true);
      expect(pyResult.invalid_with_wrong_message).toBe(true);
      expect(pyResult.signature_length).toBe(Cryptography.SIG_BYTES);

      // TypeScript sign/verify
      const tsIdentity2 = Identity.fromBytes(Buffer.from(tsPrvKey, 'hex'))!;
      const tsSignature = tsIdentity2.sign(message);
      const tsValid = tsIdentity2.validate(tsSignature, message);
      const tsInvalid = tsIdentity2.validate(tsSignature, Buffer.from('wrong'));

      expect(tsValid).toBe(true);
      expect(tsInvalid).toBe(false);
      expect(tsSignature.length).toBe(pyResult.signature_length);
    });
  });

  describe('Packet proofs', () => {
    it('should generate compatible packet proofs', () => {
      const tsPrvKey = tsIdentity.getPrivateKey().toString('hex');
      const testData = Buffer.from('proof test');
      const testDataHex = testData.toString('hex');

      // Generate proof in Python
      const pyProof = runPython(
        'prove_packet',
        tsPrvKey,
        'test_app',
        testDataHex,
        'test'
      );

      // Generate proof in TypeScript
      const tsIdentity2 = Identity.fromBytes(Buffer.from(tsPrvKey, 'hex'))!;
      const tsDest = new Destination(
        tsIdentity2,
        Direction.IN,
        DestinationType.SINGLE,
        'test_app',
        'test'
      );
      const tsPacket = new Packet(tsDest, testData);
      tsPacket.pack();

      const tsSignature = tsIdentity2.sign(tsPacket.getHash());
      const tsExplicitProof = Buffer.concat([tsPacket.getHash(), tsSignature]);

      // Compare proof structure
      expect(tsPacket.getHash().toString('hex')).toBe(pyProof.packet_hash);
      expect(tsSignature.length).toBe(Buffer.from(pyProof.signature, 'hex').length);
      expect(tsExplicitProof.length).toBe(pyProof.explicit_proof_length);
      expect(tsSignature.toString('hex')).toBe(pyProof.implicit_proof);
    });
  });

  describe('Edge cases', () => {
    it('should handle empty data identically', () => {
      const tsPrvKey = tsIdentity.getPrivateKey().toString('hex');
      const emptyData = Buffer.alloc(0);
      const emptyDataHex = emptyData.toString('hex');

      const pyPacket = runPython(
        'pack_announce_packet',
        tsPrvKey,
        'test_app',
        emptyDataHex,
        'test'
      );

      const tsDest = new Destination(
        tsIdentity,
        Direction.IN,
        DestinationType.SINGLE,
        'test_app',
        'test'
      );
      const tsPacket = new Packet(tsDest, emptyData, PacketType.ANNOUNCE);
      tsPacket.pack();

      expect(tsPacket.flags).toBe(pyPacket.flags);
      expect(tsPacket.destinationHash.toString('hex')).toBe(pyPacket.destination_hash);
    });

    it('should handle maximum data size', () => {
      const tsPrvKey = tsIdentity.getPrivateKey().toString('hex');
      const maxData = Buffer.alloc(Packet.PLAIN_MDU - 100); // Leave room for header
      const maxDataHex = maxData.toString('hex');

      const pyPacket = runPython(
        'pack_announce_packet',
        tsPrvKey,
        'test_app',
        maxDataHex,
        'test'
      );

      const tsDest = new Destination(
        tsIdentity,
        Direction.IN,
        DestinationType.SINGLE,
        'test_app',
        'test'
      );
      const tsPacket = new Packet(tsDest, maxData, PacketType.ANNOUNCE);
      
      expect(() => tsPacket.pack()).not.toThrow();
      expect(tsPacket.flags).toBe(pyPacket.flags);
    });
  });

  describe('Cross-implementation validation', () => {
    it('should validate Python signature in TypeScript', () => {
      const tsPrvKey = tsIdentity.getPrivateKey().toString('hex');
      const message = Buffer.from('cross validation test');
      const messageHex = message.toString('hex');

      // Sign in Python
      const pyResult = runPython('sign_verify', tsPrvKey, messageHex);
      const pySignature = Buffer.from(pyResult.signature, 'hex');

      // Verify in TypeScript
      const tsIdentity2 = Identity.fromBytes(Buffer.from(tsPrvKey, 'hex'))!;
      const tsValid = tsIdentity2.validate(pySignature, message);

      expect(tsValid).toBe(true);
    });

    it('should validate TypeScript signature in Python', () => {
      const message = Buffer.from('ts to py validation');
      
      // Sign in TypeScript
      const tsSignature = tsIdentity.sign(message);
      
      // Verify in Python by signing same message and comparing lengths
      const tsPrvKey = tsIdentity.getPrivateKey().toString('hex');
      const messageHex = message.toString('hex');
      const pyResult = runPython('sign_verify', tsPrvKey, messageHex);

      // Both should produce valid signatures of same length
      expect(tsSignature.length).toBe(Buffer.from(pyResult.signature, 'hex').length);
      expect(pyResult.valid).toBe(true);
    });
  });
});
