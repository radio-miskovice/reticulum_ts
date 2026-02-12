/**
 * Comprehensive unit tests for Packet.ts
 * 
 * Tests packet creation, packing, unpacking, encryption, proofs, and receipts
 */

import {
  Packet,
  PacketType,
  PacketHeader,
  PacketContext,
  PacketTransportType,
  ContextFlag,
  PacketReceipt,
  PacketReceiptStatus,
  ProofDestination,
} from '../src/Packet';
import { Identity } from '../src/Identity';
import { Destination, DestinationType, Direction } from '../src/Destination';
import { Link, LinkState } from '../src/Link';
import { Reticulum } from '../src/Reticulum';
import { Transport } from '../src/Transport';
import * as Cryptography from '../src/Cryptography';

// Mock dependencies
jest.mock('../src/Transport');
jest.mock('../src/Reticulum');

describe('Packet', () => {
  let identity: Identity;
  let destination: Destination;
  let reticulum: jest.Mocked<Reticulum>;
  let transport: jest.Mocked<Transport>;

  beforeAll(() => {
    // Create identity for tests
    identity = new Identity(true);
  });

  beforeEach(() => {
    // Setup mocked Reticulum
    reticulum = {
      shouldUseImplicitProof: jest.fn().mockReturnValue(false),
      getPacketRssi: jest.fn().mockResolvedValue(-50),
      getPacketSnr: jest.fn().mockResolvedValue(10),
      getPacketQ: jest.fn().mockResolvedValue(0.9),
      getFirstHopTimeout: jest.fn().mockResolvedValue(3),
    } as any;
    (Reticulum.getInstance as jest.Mock).mockReturnValue(reticulum);
    (Reticulum.shouldUseImplicitProof as jest.Mock).mockReturnValue(false);

    // Setup mocked Transport - must be before Destination creation
    // since Destination constructor calls Transport.getInstance().registerDestination()
    transport = {
      outbound: jest.fn().mockImplementation(async (pkt: any) => {
        // Simulate what real Transport.outbound's packetSent callback does
        pkt.sent = true;
        pkt.sent_at = Date.now() / 1000;
        if (pkt.createReceipt && pkt.packetType === PacketType.DATA) {
          pkt.receipt = new PacketReceipt(pkt);
        }
        return true;
      }),
      hopsTo: jest.fn().mockReturnValue(0),
      destinations: new Map(),
      isConnectedToSharedInstance: false,
      registerDestination: jest.fn(),
    } as any;
    (Transport.getInstance as jest.Mock).mockReturnValue(transport);

    // Create destination for each test
    destination = new Destination(
      identity,
      Direction.IN,
      DestinationType.SINGLE,
      'test_app',
      'test'
    );
  });

  describe('Constructor', () => {
    it('should create a packet with destination', () => {
      const data = Buffer.from('test data');
      const packet = new Packet(destination, data);

      expect(packet.destination).toBe(destination);
      expect(packet.data).toBe(data);
      expect(packet.packetType).toBe(PacketType.DATA);
      expect(packet.context).toBe(PacketContext.NONE);
      expect(packet.headerType).toBe(PacketHeader.HEADER_1);
      expect(packet.sent).toBe(false);
      expect(packet.packed).toBe(false);
    });

    it('should create a packet from raw data', () => {
      const rawData = Buffer.from([0x00, 0x01, 0x02]);
      const packet = new Packet(undefined, rawData);

      expect(packet.raw).toBe(rawData);
      expect(packet.packed).toBe(true);
      expect(packet.fromPacked).toBe(true);
      expect(packet.createReceipt).toBe(false);
    });

    it('should create an announce packet', () => {
      const data = Buffer.from('announce data');
      const packet = Packet.createAnnouncePacket(destination, data);

      expect(packet.packetType).toBe(PacketType.ANNOUNCE);
      expect(packet.transportType).toBe(PacketTransportType.BROADCAST);
      expect(packet.context).toBe(PacketContext.NONE);
    });

    it('should create a response announce packet', () => {
      const data = Buffer.from('response data');
      const packet = Packet.createAnnouncePacket(destination, data, true);

      expect(packet.packetType).toBe(PacketType.ANNOUNCE);
      expect(packet.context).toBe(PacketContext.RESPONSE);
    });

    it('should set context flag correctly', () => {
      const data = Buffer.from('test');
      const packet = new Packet(
        destination,
        data,
        PacketType.ANNOUNCE,
        PacketContext.NONE,
        PacketTransportType.BROADCAST,
        PacketHeader.HEADER_1,
        undefined,
        undefined,
        true,
        ContextFlag.SET
      );

      expect(packet.contextFlag).toBe(ContextFlag.SET);
    });
  });

  describe('pack()', () => {
    it('should pack a DATA packet with encryption', () => {
      const data = Buffer.from('test data');
      const packet = new Packet(destination, data);

      packet.pack();

      expect(packet.packed).toBe(true);
      expect(packet.raw).toBeDefined();
      expect(packet.header).toBeDefined();
      expect(packet.ciphertext).toBeDefined();
      expect(packet.packetHash).toBeDefined();
      expect(packet.raw!.length).toBeGreaterThan(data.length);
    });

    it('should pack an ANNOUNCE packet without encryption', () => {
      const data = Buffer.from('announce data');
      const packet = new Packet(
        destination,
        data,
        PacketType.ANNOUNCE,
        PacketContext.NONE,
        PacketTransportType.BROADCAST
      );

      packet.pack();

      expect(packet.packed).toBe(true);
      expect(packet.ciphertext).toEqual(data);
    });

    it('should pack a LINKREQUEST packet without encryption', () => {
      const data = Buffer.from('link request');
      const packet = new Packet(
        destination,
        data,
        PacketType.LINKREQUEST
      );

      packet.pack();

      expect(packet.packed).toBe(true);
      expect(packet.ciphertext).toEqual(data);
    });

    it('should throw error if packet exceeds MTU', () => {
      const largeData = Buffer.alloc(600);
      const packet = new Packet(destination, largeData);

      expect(() => packet.pack()).toThrow(/exceeds MTU/);
    });

    it('should pack HEADER_2 packet with transport ID', () => {
      const data = Buffer.from('transport data');
      const transportId = Buffer.alloc(16, 0xAA);
      const packet = new Packet(
        destination,
        data,
        PacketType.DATA,
        PacketContext.NONE,
        PacketTransportType.TRANSPORT,
        PacketHeader.HEADER_2,
        transportId
      );

      packet.pack();

      expect(packet.packed).toBe(true);
      expect(Buffer.isBuffer(packet.header)).toBe(true);
      expect(packet.header!.includes(transportId)).toBe(true);
    });

    it('should throw error for HEADER_2 without transport ID', () => {
      const data = Buffer.from('data');
      const packet = new Packet(
        destination,
        data,
        PacketType.DATA,
        PacketContext.NONE,
        PacketTransportType.TRANSPORT,
        PacketHeader.HEADER_2
      );

      expect(() => packet.pack()).toThrow(/must have a transport ID/);
    });
  });

  describe('unpack()', () => {
    it('should unpack a valid HEADER_1 packet', () => {
      const data = Buffer.from('test data');
      const packet = new Packet(destination, data);
      packet.pack();
      const raw = packet.raw!;

      const unpackedPacket = new Packet(undefined, raw);
      const success = unpackedPacket.unpack();

      expect(success).toBe(true);
      expect(unpackedPacket.headerType).toBe(PacketHeader.HEADER_1);
      expect(unpackedPacket.packetType).toBe(PacketType.DATA);
      expect(unpackedPacket.destinationHash).toEqual(destination.hash);
      expect(unpackedPacket.hops).toBe(0);
    });

    it('should fail to unpack packet that is too short', () => {
      const shortPacket = Buffer.from([0x00]);
      const packet = new Packet(undefined, shortPacket);

      const success = packet.unpack();

      expect(success).toBe(false);
    });

    it('should extract flags correctly', () => {
      const data = Buffer.from('test');
      const packet = new Packet(
        destination,
        data,
        PacketType.PROOF,
        PacketContext.RESOURCE_PRF,
        PacketTransportType.TRANSPORT,
        PacketHeader.HEADER_2
      );

      const flags = (packet as any).getPackedFlags();
      const headerType = (flags & 0b01000000) >> 6;
      const transportType = (flags & 0b00010000) >> 4;
      const packetType = flags & 0b00000011;

      expect(headerType).toBe(PacketHeader.HEADER_2);
      expect(transportType).toBe(PacketTransportType.TRANSPORT);
      expect(packetType).toBe(PacketType.PROOF);
    });
  });

  describe('send() and resend()', () => {
    it('should send a packet successfully', async () => {
      const data = Buffer.from('test data');
      const packet = new Packet(destination, data);

      const result = await packet.send();

      expect(packet.sent).toBe(true);
      expect(packet.packed).toBe(true);
      expect(transport.outbound).toHaveBeenCalledWith(packet);
      expect(result).toBeInstanceOf(PacketReceipt);
    });

    it('should return false if transport fails', async () => {
      transport.outbound.mockResolvedValue(false);
      const data = Buffer.from('test data');
      const packet = new Packet(destination, data);

      const result = await packet.send();

      expect(result).toBe(false);
      expect(packet.sent).toBe(false);
    });

    it('should throw error if already sent', async () => {
      const data = Buffer.from('test');
      const packet = new Packet(destination, data);
      await packet.send();

      await expect(packet.send()).rejects.toThrow(/already sent/);
    });

    it('should resend a packet', async () => {
      const data = Buffer.from('test');
      const packet = new Packet(destination, data);
      await packet.send();

      const result = await packet.resend();

      expect(transport.outbound).toHaveBeenCalledTimes(2);
      expect(result).toBeInstanceOf(PacketReceipt);
    });

    it('should throw error if resending unsent packet', async () => {
      const data = Buffer.from('test');
      const packet = new Packet(destination, data);

      await expect(packet.resend()).rejects.toThrow(/not sent yet/);
    });

    it('should not send over closed link', async () => {
      const linkDestination = { ...destination, type: DestinationType.LINK, status: LinkState.CLOSED } as any;
      const packet = new Packet(linkDestination, Buffer.from('test'));

      const result = await packet.send();

      expect(result).toBe(false);
      expect(packet.sent).toBe(false);
    });
  });

  describe('Hash functions', () => {
    it('should compute packet hash', () => {
      const data = Buffer.from('test data');
      const packet = new Packet(destination, data);
      packet.pack();

      const hash = packet.getHash();

      expect(hash).toBeInstanceOf(Buffer);
      expect(hash.length).toBe(32); // SHA-256 produces 32 bytes
    });

    it('should compute truncated hash', () => {
      const data = Buffer.from('test data');
      const packet = new Packet(destination, data);
      packet.pack();

      const truncatedHash = packet.getTruncatedHash();

      expect(truncatedHash).toBeInstanceOf(Buffer);
      expect(truncatedHash.length).toBe(Cryptography.TRUNCATED_HASH_BYTES);
    });

    it('should update hash when packing', () => {
      const data = Buffer.from('test data');
      const packet = new Packet(destination, data);

      expect(packet.packetHash).toBeUndefined();

      packet.pack();

      expect(packet.packetHash).toBeDefined();
      expect(packet.packetHash).toEqual(packet.getHash());
    });

    it('should get hashable part correctly', () => {
      const data = Buffer.from('test');
      const packet = new Packet(destination, data);
      packet.pack();

      const hashable = packet.getHashablePart();

      expect(hashable).toBeInstanceOf(Buffer);
      expect(hashable.length).toBeGreaterThan(0);
    });
  });

  describe('Prove and validate', () => {
    it('should generate proof destination', () => {
      const data = Buffer.from('test');
      const packet = new Packet(destination, data);
      packet.pack();

      const proofDest = packet.generateProofDestination();

      expect(proofDest).toBeInstanceOf(ProofDestination);
      expect(proofDest.hash).toEqual(packet.getHash().subarray(0, Cryptography.TRUNCATED_HASH_BYTES));
      expect(proofDest.type).toBe(DestinationType.SINGLE);
    });

    it('should prove packet with destination identity', () => {
      const data = Buffer.from('test');
      const packet = new Packet(destination, data);
      packet.pack();
      packet.fromPacked = true;
      packet.destination = destination;

      const proveSpy = jest.spyOn(destination.identity!, 'prove');

      packet.prove();

      expect(proveSpy).toHaveBeenCalledWith(packet, undefined);
    });
  });

  describe('Physical layer info', () => {
    it('should get RSSI from packet', async () => {
      const packet = new Packet(destination, Buffer.from('test'));
      packet.rssi = -60;

      const rssi = await packet.getRssi();

      expect(rssi).toBe(-60);
    });

    it('should get RSSI from Reticulum if not set', async () => {
      const packet = new Packet(destination, Buffer.from('test'));
      packet.pack();

      const rssi = await packet.getRssi();

      expect(reticulum.getPacketRssi).toHaveBeenCalledWith(packet.packetHash);
      expect(rssi).toBe(-50);
    });

    it('should get SNR from packet', async () => {
      const packet = new Packet(destination, Buffer.from('test'));
      packet.snr = 12;

      const snr = await packet.getSnr();

      expect(snr).toBe(12);
    });

    it('should get Q from packet', async () => {
      const packet = new Packet(destination, Buffer.from('test'));
      packet.q = 0.95;

      const q = await packet.getQ();

      expect(q).toBe(0.95);
    });
  });

  describe('ProofDestination', () => {
    it('should create proof destination from packet', () => {
      const data = Buffer.from('test');
      const packet = new Packet(destination, data);
      packet.pack();

      const proofDest = new ProofDestination(packet);

      expect(proofDest.hash).toEqual(packet.getHash().subarray(0, Cryptography.TRUNCATED_HASH_BYTES));
      expect(proofDest.type).toBe(DestinationType.SINGLE);
    });

    it('should not encrypt data', () => {
      const packet = new Packet(destination, Buffer.from('test'));
      packet.pack();
      const proofDest = new ProofDestination(packet);

      const plaintext = Buffer.from('plaintext');
      const result = proofDest.encrypt(plaintext);

      expect(result).toBe(plaintext);
    });
  });

  describe('PacketReceipt', () => {
    let packet: Packet;

    beforeEach(() => {
      packet = new Packet(destination, Buffer.from('test'));
      packet.pack();
    });

    it('should create receipt from packet', () => {
      const receipt = new PacketReceipt(packet);

      expect(receipt.hash).toEqual(packet.getHash());
      expect(receipt.truncatedHash).toEqual(packet.getTruncatedHash());
      expect(receipt.sent).toBe(true);
      expect(receipt.status).toBe(PacketReceiptStatus.SENT);
      expect(receipt.proved).toBe(false);
    });

    it('should throw error if destination is missing', () => {
      const packetWithoutDest = new Packet(undefined, Buffer.from('test'));

      expect(() => new PacketReceipt(packetWithoutDest as any)).toThrow(/without a Destination or Link/);
    });

    it('should get status', () => {
      const receipt = new PacketReceipt(packet);

      expect(receipt.getStatus()).toBe(PacketReceiptStatus.SENT);
    });

    it('should validate explicit proof', () => {
      const receipt = new PacketReceipt(packet);
      const signature = identity.sign(packet.getHash());
      const proof = Buffer.concat([packet.getHash(), signature]);

      const valid = receipt.validateProof(proof);

      expect(valid).toBe(true);
      expect(receipt.status).toBe(PacketReceiptStatus.DELIVERED);
      expect(receipt.proved).toBe(true);
      expect(receipt.concludedAt).toBeDefined();
    });

    it('should reject invalid explicit proof signature', () => {
      const receipt = new PacketReceipt(packet);
      const wrongHash = Buffer.alloc(32, 0xFF);
      const signature = identity.sign(wrongHash);
      const proof = Buffer.concat([packet.getHash(), signature]);

      const valid = receipt.validateProof(proof);

      expect(valid).toBe(false);
      expect(receipt.proved).toBe(false);
    });

    it('should reject proof with wrong hash', () => {
      const receipt = new PacketReceipt(packet);
      const wrongHash = Buffer.alloc(32, 0xFF);
      const signature = identity.sign(packet.getHash());
      const proof = Buffer.concat([wrongHash, signature]);

      const valid = receipt.validateProof(proof);

      expect(valid).toBe(false);
    });

    it('should validate implicit proof', () => {
      const receipt = new PacketReceipt(packet);
      const signature = identity.sign(packet.getHash());

      const valid = receipt.validateProof(signature);

      expect(valid).toBe(true);
      expect(receipt.status).toBe(PacketReceiptStatus.DELIVERED);
    });

    it('should calculate RTT', () => {
      const receipt = new PacketReceipt(packet);
      receipt.sentAt = 100;
      receipt.concludedAt = 105;

      const rtt = receipt.getRtt();

      expect(rtt).toBe(5);
    });

    it('should check timeout', () => {
      jest.spyOn(Date, 'now').mockReturnValue(200000);
      const receipt = new PacketReceipt(packet);
      receipt.sentAt = 100;
      receipt.timeout = 10;

      expect(receipt.isTimedOut()).toBe(true);
    });

    it('should update status on timeout', () => {
      jest.spyOn(Date, 'now').mockReturnValue(200000);
      const receipt = new PacketReceipt(packet);
      receipt.sentAt = 100;
      receipt.timeout = 10;

      receipt.checkTimeout();

      expect(receipt.status).toBe(PacketReceiptStatus.FAILED);
      expect(receipt.concludedAt).toBeDefined();
    });

    it('should call timeout callback', (done) => {
      jest.spyOn(Date, 'now').mockReturnValue(200000);
      const receipt = new PacketReceipt(packet);
      receipt.sentAt = 100;
      receipt.timeout = 10;

      receipt.setTimeoutCallback((r) => {
        expect(r).toBe(receipt);
        done();
      });

      receipt.checkTimeout();
    });

    it('should call delivery callback on proof', () => {
      const receipt = new PacketReceipt(packet);
      const deliveryCallback = jest.fn();
      receipt.setDeliveryCallback(deliveryCallback);

      const signature = identity.sign(packet.getHash());
      const proof = Buffer.concat([packet.getHash(), signature]);

      receipt.validateProof(proof);

      expect(deliveryCallback).toHaveBeenCalledWith(receipt);
    });

    it('should set custom timeout', () => {
      const receipt = new PacketReceipt(packet);

      receipt.setTimeout(30);

      expect(receipt.timeout).toBe(30);
    });

    it('should mark as culled when timeout is -1', () => {
      jest.spyOn(Date, 'now').mockReturnValue(200000);
      const receipt = new PacketReceipt(packet);
      receipt.sentAt = 100;
      receipt.timeout = -1;

      receipt.checkTimeout();

      expect(receipt.status).toBe(PacketReceiptStatus.CULLED);
    });
  });

  describe('Edge cases and error handling', () => {
    it('should handle empty data', () => {
      const emptyData = Buffer.alloc(0);
      const packet = new Packet(destination, emptyData);

      expect(() => packet.pack()).not.toThrow();
      expect(packet.data).toEqual(emptyData);
    });

    it('should handle maximum allowed data size', () => {
      const maxData = Buffer.alloc(Packet.PLAIN_MDU);
      const packet = new Packet(destination, maxData, PacketType.ANNOUNCE);

      expect(() => packet.pack()).not.toThrow();
    });

    it('should handle context flag in unpacking', () => {
      const data = Buffer.from('test');
      const packet = new Packet(
        destination,
        data,
        PacketType.ANNOUNCE,
        PacketContext.NONE,
        PacketTransportType.BROADCAST,
        PacketHeader.HEADER_1,
        undefined,
        undefined,
        true,
        ContextFlag.SET
      );
      packet.pack();

      const unpackedPacket = new Packet(undefined, packet.raw!);
      unpackedPacket.unpack();

      expect(unpackedPacket.contextFlag).toBe(ContextFlag.SET);
    });

    it('should handle missing identity gracefully', () => {
      const destWithoutIdentity = { ...destination, identity: undefined } as any;
      const packet = new Packet(destWithoutIdentity, Buffer.from('test'));
      packet.fromPacked = true;
      packet.destination = destWithoutIdentity;

      // Should not throw, just not create proof
      expect(() => packet.prove()).not.toThrow();
    });
  });

  describe('Packet types and contexts', () => {
    it('should create RESOURCE packet', () => {
      const packet = new Packet(
        destination,
        Buffer.from('resource data'),
        PacketType.DATA,
        PacketContext.RESOURCE
      );

      packet.pack();

      expect(packet.context).toBe(PacketContext.RESOURCE);
      expect(packet.ciphertext).toEqual(Buffer.from('resource data'));
    });

    it('should create KEEPALIVE packet', () => {
      const packet = new Packet(
        destination,
        Buffer.from(''),
        PacketType.DATA,
        PacketContext.KEEPALIVE
      );

      packet.pack();

      expect(packet.context).toBe(PacketContext.KEEPALIVE);
    });

    it('should create CACHE_REQUEST packet', () => {
      const packet = new Packet(
        destination,
        Buffer.from('cache request'),
        PacketType.DATA,
        PacketContext.CACHE_REQUEST
      );

      packet.pack();

      expect(packet.context).toBe(PacketContext.CACHE_REQUEST);
      expect(packet.ciphertext).toEqual(Buffer.from('cache request'));
    });

    it('should create RESOURCE_PRF proof without encryption', () => {
      const packet = new Packet(
        destination,
        Buffer.from('proof'),
        PacketType.PROOF,
        PacketContext.RESOURCE_PRF
      );

      packet.pack();

      expect(packet.ciphertext).toEqual(Buffer.from('proof'));
    });
  });

  describe('Encryption behavior', () => {
    it('should encrypt DATA packets to SINGLE destinations', () => {
      const data = Buffer.from('secret data');
      const packet = new Packet(destination, data);

      packet.pack();

      expect(packet.ciphertext).not.toEqual(data);
      expect(packet.ciphertext.length).toBeGreaterThan(data.length);
    });

    it('should not encrypt ANNOUNCE packets', () => {
      const data = Buffer.from('announce');
      const packet = new Packet(
        destination,
        data,
        PacketType.ANNOUNCE
      );

      packet.pack();

      expect(packet.ciphertext).toEqual(data);
    });

    it('should not encrypt LINKREQUEST packets', () => {
      const data = Buffer.from('link request');
      const packet = new Packet(
        destination,
        data,
        PacketType.LINKREQUEST
      );

      packet.pack();

      expect(packet.ciphertext).toEqual(data);
    });
  });
});
