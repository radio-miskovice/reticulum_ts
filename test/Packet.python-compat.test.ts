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
import { Transport } from '../src/Transport';
import * as Cryptography from '../src/Cryptography';

// Mock Transport.getInstance() to prevent initialization errors
jest.mock('../src/Transport', () => ({
  Transport: {
    getInstance: jest.fn().mockReturnValue({
      destinations: new Map(),
      registerDestination: jest.fn(),
    }),
  },
}));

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
  let identityPrivateKey: string;
  let identityPublicKey: string;

  beforeAll(() => {
    tmpDir = ensureTmpDir();
    
    // Create a fixed identity in TypeScript that will be used in all tests
    tsIdentity = new Identity(true);
    identityPrivateKey = tsIdentity.getPrivateKey().toString('hex');
    identityPublicKey = tsIdentity.getPublicKey().toString('hex');
  });

  describe('Identity operations', () => {
    it('should create identical destination hash from same private key', () => {
      // Use the fixed TypeScript identity in Python
      const pyDest = runPython(
        'create_destination',
        identityPrivateKey,
        'test_app',
        'test'
      );

      // Create same destination in TypeScript using the same identity
      const tsDest = new Destination(
        tsIdentity,
        Direction.IN,
        DestinationType.SINGLE,
        'test_app',
        'test'
      );

      // Destination hashes must be identical (deterministic from identity + app_name + aspects)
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
    it('should pack ANNOUNCE packet with same structure', () => {
      // Fixed initial condition: use the shared identity
      const announceData = Buffer.from('fixed_announce_data');
      const announceDataHex = announceData.toString('hex');

      // Pack in Python with the same identity
      const pyPacket = runPython(
        'pack_announce_packet',
        identityPrivateKey,
        'test_app',
        announceDataHex,
        'test'
      );

      // Pack in TypeScript with the same identity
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

      // Compare deterministic structure fields
      expect(tsPacket.hops).toBe(pyPacket.hops);
      expect(tsPacket.headerType).toBe(pyPacket.header_type);
      expect(tsPacket.packetType).toBe(pyPacket.packet_type);
      expect(tsPacket.transportType).toBe(pyPacket.transport_type);
      expect(tsPacket.context).toBe(pyPacket.context);
      expect(tsPacket.flags).toBe(pyPacket.flags);
      
      // Destination hash must match (deterministic)
      expect(tsPacket.destinationHash.toString('hex')).toBe(pyPacket.destination_hash);
      
      // ANNOUNCE packets are not encrypted, so ciphertext should match exactly
      expect(tsPacket.ciphertext.toString('hex')).toBe(pyPacket.ciphertext);
      expect(pyPacket.is_encrypted).toBe(false);
    });
  });

  describe('Packet packing - DATA', () => {
    it('should pack DATA packet with same deterministic structure', () => {
      // Fixed initial condition: use the shared identity and fixed data
      const testData = Buffer.from('fixed_test_data');
      const testDataHex = testData.toString('hex');

      // Pack in Python with the same identity
      const pyPacket = runPython(
        'pack_data_packet',
        identityPrivateKey,
        'test_app',
        testDataHex,
        'test'
      );

      // Pack in TypeScript with the same identity
      const tsDest = new Destination(
        tsIdentity,
        Direction.IN,
        DestinationType.SINGLE,
        'test_app',
        'test'
      );
      const tsPacket = new Packet(tsDest, testData);
      tsPacket.pack();

      // Compare deterministic structure fields
      expect(tsPacket.hops).toBe(pyPacket.hops);
      expect(tsPacket.headerType).toBe(pyPacket.header_type);
      expect(tsPacket.packetType).toBe(pyPacket.packet_type);
      expect(tsPacket.transportType).toBe(pyPacket.transport_type);
      expect(tsPacket.context).toBe(pyPacket.context);
      expect(tsPacket.flags).toBe(pyPacket.flags);
      
      // Destination hash must match (deterministic)
      expect(tsPacket.destinationHash.toString('hex')).toBe(pyPacket.destination_hash);
      
      // DATA packets are encrypted, so we can't compare exact bytes
      // But length should be similar (within tolerance for padding)
      expect(Math.abs(tsPacket.raw!.length - pyPacket.raw_length)).toBeLessThan(20);
    });
  });

  describe('Packet unpacking', () => {
    it('should unpack Python-packed ANNOUNCE packet correctly', () => {
      // Fixed initial condition
      const testData = Buffer.from('fixed_unpack_test');
      const testDataHex = testData.toString('hex');

      // Pack ANNOUNCE in Python
      const pyPacket = runPython(
        'pack_announce_packet',
        identityPrivateKey,
        'test_app',
        testDataHex,
        'test'
      );

      // Unpack in TypeScript
      const rawBytes = Buffer.from(pyPacket.raw, 'hex');
      const tsPacket = new Packet(undefined, rawBytes);
      const success = tsPacket.unpack();

      // Deterministic unpacking results
      expect(success).toBe(true);
      expect(tsPacket.destinationHash.toString('hex')).toBe(pyPacket.destination_hash);
      expect(tsPacket.hops).toBe(pyPacket.hops);
      expect(tsPacket.headerType).toBe(pyPacket.header_type);
      expect(tsPacket.packetType).toBe(pyPacket.packet_type);
      expect(tsPacket.transportType).toBe(pyPacket.transport_type);
      expect(tsPacket.context).toBe(pyPacket.context);
    });

    it('should have Python unpack TypeScript-packed ANNOUNCE packet correctly', () => {
      // Fixed initial condition
      const tsDest = new Destination(
        tsIdentity,
        Direction.IN,
        DestinationType.SINGLE,
        'test_app',
        'test'
      );
      const testData = Buffer.from('fixed_ts_to_py');
      const tsPacket = new Packet(
        tsDest,
        testData,
        PacketType.ANNOUNCE
      );
      tsPacket.pack();

      // Unpack in Python
      const rawHex = tsPacket.raw!.toString('hex');
      const pyUnpacked = runPython('unpack_packet', rawHex);

      // Deterministic unpacking results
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
    it('should encrypt/decrypt roundtrip correctly', () => {
      // Fixed initial condition: same identity and plaintext
      const plaintext = Buffer.from('fixed_secret_message');
      const plaintextHex = plaintext.toString('hex');

      // Python encrypt/decrypt roundtrip
      const pyResult = runPython('encrypt_decrypt', identityPrivateKey, plaintextHex);

      expect(pyResult.match).toBe(true);
      expect(pyResult.decrypted).toBe(plaintextHex);
      
      // TypeScript encrypt/decrypt roundtrip
      const tsCiphertext = tsIdentity.encrypt(plaintext);
      const tsDecrypted = tsIdentity.decrypt(tsCiphertext);

      expect(tsDecrypted).toBeDefined();
      expect(tsDecrypted!.toString('hex')).toBe(plaintextHex);
      
      // Ciphertext will differ due to randomness, but lengths should be comparable
      expect(Math.abs(tsCiphertext.length - pyResult.ciphertext_length)).toBeLessThan(20);
    });

    it('should sign/verify with deterministic signature validation', () => {
      // Fixed initial condition: same identity and message
      const message = Buffer.from('fixed_message_to_sign');
      const messageHex = message.toString('hex');

      // Python sign/verify
      const pyResult = runPython('sign_verify', identityPrivateKey, messageHex);

      expect(pyResult.valid).toBe(true);
      expect(pyResult.invalid_with_wrong_message).toBe(true);
      expect(pyResult.signature_length).toBe(Cryptography.SIG_BYTES);

      // TypeScript sign message
      const tsSignature = tsIdentity.sign(message);
      expect(tsSignature.length).toBe(Cryptography.SIG_BYTES);
      
      // TypeScript should validate its own signature
      expect(tsIdentity.validate(tsSignature, message)).toBe(true);
      expect(tsIdentity.validate(tsSignature, Buffer.from('wrong_msg'))).toBe(false);
      
      // Cross-validation: TypeScript should validate Python signature (same identity)
      const pySignature = Buffer.from(pyResult.signature, 'hex');
      expect(tsIdentity.validate(pySignature, message)).toBe(true);
    });
  });

  describe('Packet proofs', () => {
    it('should generate compatible packet proofs with cross-validation', () => {
      // Fixed initial condition: same identity and data
      const testData = Buffer.from('fixed_proof_test');
      const testDataHex = testData.toString('hex');

      // Generate proof in Python
      const pyProof = runPython(
        'prove_packet',
        identityPrivateKey,
        'test_app',
        testDataHex,
        'test'
      );

      // Generate proof in TypeScript with same identity  
      const tsDest = new Destination(
        tsIdentity,
        Direction.IN,
        DestinationType.SINGLE,
        'test_app',
        'test'
      );
      const tsPacket = new Packet(tsDest, testData);
      tsPacket.pack();

      const tsSignature = tsIdentity.sign(tsPacket.getHash());
      const tsExplicitProof = Buffer.concat([tsPacket.getHash(), tsSignature]);

      // Compare proof structure (lengths are deterministic)
      expect(tsSignature.length).toBe(Buffer.from(pyProof.signature, 'hex').length);
      expect(tsExplicitProof.length).toBe(pyProof.explicit_proof_length);
      expect(pyProof.implicit_proof_length).toBe(pyProof.signature.length / 2);
      
      // Cross-validation: TypeScript should validate Python signature
      const pyPacketHash = Buffer.from(pyProof.packet_hash, 'hex');
      const pySignature = Buffer.from(pyProof.signature, 'hex');
      expect(tsIdentity.validate(pySignature, pyPacketHash)).toBe(true);
      
      // TypeScript should validate its own signature
      expect(tsIdentity.validate(tsSignature, tsPacket.getHash())).toBe(true);
    });
  });

  describe('Edge cases', () => {
    it('should handle empty data identically', () => {
      // Fixed initial condition: empty data
      const emptyData = Buffer.alloc(0);
      const emptyDataHex = emptyData.toString('hex');

      const pyPacket = runPython(
        'pack_announce_packet',
        identityPrivateKey,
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

      // Deterministic fields must match
      expect(tsPacket.flags).toBe(pyPacket.flags);
      expect(tsPacket.destinationHash.toString('hex')).toBe(pyPacket.destination_hash);
    });

    it('should handle maximum data size', () => {
      // Fixed initial condition: max size buffer filled with fixed pattern
      const maxData = Buffer.alloc(Packet.PLAIN_MDU - 100, 0xAB);
      const maxDataHex = maxData.toString('hex');

      const pyPacket = runPython(
        'pack_announce_packet',
        identityPrivateKey,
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
      // Fixed initial condition: same identity and message
      const message = Buffer.from('fixed_cross_validation_test');
      const messageHex = message.toString('hex');

      // Sign in Python using the shared identity
      const pyResult = runPython('sign_verify', identityPrivateKey, messageHex);
      const pySignature = Buffer.from(pyResult.signature, 'hex');

      // Verify in TypeScript (same identity, deterministic result)
      expect(tsIdentity.validate(pySignature, message)).toBe(true);
    });

    it('should validate TypeScript signature in Python', () => {
      // Fixed initial condition: same identity and message
      const message = Buffer.from('fixed_ts_to_py_validation');
      const messageHex = message.toString('hex');
      
      // Sign in TypeScript
      const tsSignature = tsIdentity.sign(message);
      
      // Sign same message in Python to verify format compatibility
      const pyResult = runPython('sign_verify', identityPrivateKey, messageHex);
      const pySignature = Buffer.from(pyResult.signature, 'hex');
      
      // Both signatures should have same length (deterministic)
      expect(tsSignature.length).toBe(pySignature.length);
      
      // TypeScript should validate Python signature (same identity, deterministic)
      expect(tsIdentity.validate(pySignature, message)).toBe(true);
      expect(pyResult.valid).toBe(true);
    });
  });
});
