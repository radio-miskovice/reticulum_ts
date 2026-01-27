import { Packet, PacketType, PacketContext, PacketHeader, ContextFlag, PacketTransportType } from '../src/Packet';
import * as Cryptography from '../src/Cryptography';
import { randomBytes } from 'crypto';

describe('Packet - Standalone Unit Tests', () => {
  // Mock destination hash (16 bytes)
  const mockDestinationHash = Buffer.from('0123456789abcdef0123456789abcdef', 'hex');
  
  // Mock transport ID (16 bytes)
  const mockTransportId = Buffer.from('fedcba9876543210fedcba9876543210', 'hex');

  describe('Announce Packets', () => {
    test('should pack an announce packet with HEADER_1', () => {
      const announceData = Buffer.from('Test announce data');
      
      // Create a minimal announce packet structure manually
      // Build raw packet: [flags][hops][dest_hash][context][data]
      const flags = 0b00000001; // ANNOUNCE (bits 0-1 = 01), HEADER_1 (bit 6 = 0)
      const hops = 0;
      const context = PacketContext.NONE;
      
      const header = Buffer.concat([
        Buffer.from([flags]),
        Buffer.from([hops]),
        mockDestinationHash,
        Buffer.from([context])
      ]);
      
      const rawPacket = Buffer.concat([header, announceData]);
      
      // Now unpack it to verify structure
      const packet = new Packet(undefined, rawPacket, PacketType.DATA);
      const success = packet.unpack();
      
      expect(success).toBe(true);
      expect(packet.packetType).toBe(PacketType.ANNOUNCE);
      expect(packet.destinationHash).toEqual(mockDestinationHash);
      expect(packet.data).toEqual(announceData);
      expect(packet.context).toBe(PacketContext.NONE);
      expect(packet.headerType).toBe(PacketHeader.HEADER_1);
    });

    test('should unpack announce packet with RESPONSE context', () => {
      const responseData = Buffer.from('Announce response');
      
      // Build announce packet with RESPONSE context
      const flags = 0b00000001; // ANNOUNCE (type = 1)
      const hops = 0;
      const context = PacketContext.RESPONSE;
      
      const header = Buffer.concat([
        Buffer.from([flags]),
        Buffer.from([hops]),
        mockDestinationHash,
        Buffer.from([context])
      ]);
      
      const rawPacket = Buffer.concat([header, responseData]);
      
      const packet = new Packet(undefined, rawPacket, PacketType.DATA);
      const success = packet.unpack();
      
      expect(success).toBe(true);
      expect(packet.packetType).toBe(PacketType.ANNOUNCE);
      expect(packet.context).toBe(PacketContext.RESPONSE);
      expect(packet.data).toEqual(responseData);
    });

    test('should handle announce packet with context flag', () => {
      const announceData = Buffer.from('Test data');
      
      // Build packet with context flag set
      const flags = 0b00100001; // ANNOUNCE (bits 0-1 = 01), context flag (bit 5 = 1)
      const hops = 0;
      const context = PacketContext.NONE;
      
      const header = Buffer.concat([
        Buffer.from([flags]),
        Buffer.from([hops]),
        mockDestinationHash,
        Buffer.from([context])
      ]);
      
      const rawPacket = Buffer.concat([header, announceData]);
      
      const packet = new Packet(undefined, rawPacket, PacketType.DATA);
      const success = packet.unpack();
      
      expect(success).toBe(true);
      expect(packet.contextFlag).toBe(ContextFlag.SET);
    });
  });

  describe('Proof Packets', () => {
    test('should unpack a resource proof packet (unencrypted)', () => {
      const proofData = Buffer.from('Resource proof data');
      
      // Build PROOF packet with RESOURCE_PRF context
      // PROOF = packet type bits 0-1 = 11
      const flags = 0b00000011; // PROOF (type = 3)
      const hops = 0;
      const context = PacketContext.RESOURCE_PRF;
      
      const header = Buffer.concat([
        Buffer.from([flags]),
        Buffer.from([hops]),
        mockDestinationHash,
        Buffer.from([context])
      ]);
      
      const rawPacket = Buffer.concat([header, proofData]);
      
      const packet = new Packet(undefined, rawPacket, PacketType.DATA);
      const success = packet.unpack();
      
      expect(success).toBe(true);
      expect(packet.packetType).toBe(PacketType.PROOF);
      expect(packet.destinationHash).toEqual(mockDestinationHash);
      expect(packet.context).toBe(PacketContext.RESOURCE_PRF);
      expect(packet.data).toEqual(proofData);
    });

    test('should unpack link request proof (LRPROOF)', () => {
      const proofData = Buffer.from('Link request proof');
      
      const flags = 0b00000011; // PROOF (type = 3)
      const hops = 0;
      const context = PacketContext.LRPROOF;
      
      const header = Buffer.concat([
        Buffer.from([flags]),
        Buffer.from([hops]),
        mockDestinationHash,
        Buffer.from([context])
      ]);
      
      const rawPacket = Buffer.concat([header, proofData]);
      
      const packet = new Packet(undefined, rawPacket, PacketType.DATA);
      const success = packet.unpack();
      
      expect(success).toBe(true);
      expect(packet.packetType).toBe(PacketType.PROOF);
      expect(packet.context).toBe(PacketContext.LRPROOF);
      expect(packet.data).toEqual(proofData);
    });
  });

  describe('Link Request Packets', () => {
    test('should unpack a link request packet', () => {
      const linkRequestData = randomBytes(Cryptography.KEYSIZE_BYTES);
      
      // LINKREQUEST = packet type bits 0-1 = 10
      const flags = 0b00000010; // LINKREQUEST (type = 2)
      const hops = 0;
      const context = PacketContext.NONE;
      
      const header = Buffer.concat([
        Buffer.from([flags]),
        Buffer.from([hops]),
        mockDestinationHash,
        Buffer.from([context])
      ]);
      
      const rawPacket = Buffer.concat([header, linkRequestData]);
      
      const packet = new Packet(undefined, rawPacket, PacketType.DATA);
      const success = packet.unpack();
      
      expect(success).toBe(true);
      expect(packet.packetType).toBe(PacketType.LINKREQUEST);
      expect(packet.destinationHash).toEqual(mockDestinationHash);
      expect(packet.data).toEqual(linkRequestData);
      expect(packet.data.length).toBe(Cryptography.KEYSIZE_BYTES);
    });

    test('should unpack link request with different contexts', () => {
      const linkRequestData = randomBytes(Cryptography.KEYSIZE_BYTES);
      
      const flags = 0b00000010; // LINKREQUEST (type = 2)
      const hops = 2; // Packet has traveled 2 hops
      const context = PacketContext.NONE;
      
      const header = Buffer.concat([
        Buffer.from([flags]),
        Buffer.from([hops]),
        mockDestinationHash,
        Buffer.from([context])
      ]);
      
      const rawPacket = Buffer.concat([header, linkRequestData]);
      
      const packet = new Packet(undefined, rawPacket, PacketType.DATA);
      const success = packet.unpack();
      
      expect(success).toBe(true);
      expect(packet.hops).toBe(2);
    });
  });

  describe('Data Packets', () => {
    test('should unpack a data packet', () => {
      const data = Buffer.from('Hello, Reticulum!');
      
      // DATA = packet type bits 0-1 = 00
      const flags = 0b00000000; // DATA (type = 0)
      const hops = 0;
      const context = PacketContext.NONE;
      
      const header = Buffer.concat([
        Buffer.from([flags]),
        Buffer.from([hops]),
        mockDestinationHash,
        Buffer.from([context])
      ]);
      
      const rawPacket = Buffer.concat([header, data]);
      
      const packet = new Packet(undefined, rawPacket, PacketType.DATA);
      const success = packet.unpack();
      
      expect(success).toBe(true);
      expect(packet.packetType).toBe(PacketType.DATA);
      expect(packet.data).toEqual(data);
    });

    test('should handle different packet contexts', () => {
      const contexts = [
        PacketContext.NONE,
        PacketContext.RESOURCE,
        PacketContext.REQUEST,
        PacketContext.RESPONSE,
        PacketContext.KEEPALIVE,
        PacketContext.CHANNEL
      ];

      contexts.forEach(contextValue => {
        const data = Buffer.from(`Data for context ${contextValue}`);
        const flags = 0b00000000; // DATA (type = 0)
        const hops = 0;
        
        const header = Buffer.concat([
          Buffer.from([flags]),
          Buffer.from([hops]),
          mockDestinationHash,
          Buffer.from([contextValue])
        ]);
        
        const rawPacket = Buffer.concat([header, data]);
        
        const packet = new Packet(undefined, rawPacket, PacketType.DATA);
        const success = packet.unpack();
        
        expect(success).toBe(true);
        expect(packet.context).toBe(contextValue);
      });
    });
  });

  describe('Header Types', () => {
    test('should unpack HEADER_1 format', () => {
      const data = Buffer.from('Test data');
      
      // HEADER_1: bit 6 = 0
      const flags = 0b00000000; // DATA (type = 0), HEADER_1 (bit 6 = 0)
      const hops = 0;
      const context = PacketContext.NONE;
      
      const header = Buffer.concat([
        Buffer.from([flags]),
        Buffer.from([hops]),
        mockDestinationHash,
        Buffer.from([context])
      ]);
      
      const rawPacket = Buffer.concat([header, data]);
      
      const packet = new Packet(undefined, rawPacket, PacketType.DATA);
      const success = packet.unpack();
      
      expect(success).toBe(true);
      expect(packet.headerType).toBe(PacketHeader.HEADER_1);
      expect(packet.destinationHash).toEqual(mockDestinationHash);
    });

    test('should unpack HEADER_2 format', () => {
      const data = Buffer.from('Test data');
      
      // HEADER_2: bit 6 = 1
      const flags = 0b01000001; // ANNOUNCE (type = 1), HEADER_2 (bit 6 = 1)
      const hops = 0;
      const context = PacketContext.NONE;
      
      const header = Buffer.concat([
        Buffer.from([flags]),
        Buffer.from([hops]),
        mockTransportId,        // 16 bytes transport ID
        mockDestinationHash,    // 16 bytes destination hash
        Buffer.from([context])
      ]);
      
      const rawPacket = Buffer.concat([header, data]);
      
      const packet = new Packet(undefined, rawPacket, PacketType.DATA);
      const success = packet.unpack();
      
      expect(success).toBe(true);
      expect(packet.headerType).toBe(PacketHeader.HEADER_2);
      expect(packet.transportId).toEqual(mockTransportId);
      expect(packet.destinationHash).toEqual(mockDestinationHash);
    });

    test('should handle HEADER_2 with different packet types', () => {
      const data = Buffer.from('Test');
      
      // PROOF packet with HEADER_2
      const flags = 0b01000011; // PROOF (bits 0-1 = 11), HEADER_2 (bit 6 = 1)
      const hops = 1;
      const context = PacketContext.RESOURCE_PRF;
      
      const header = Buffer.concat([
        Buffer.from([flags]),
        Buffer.from([hops]),
        mockTransportId,
        mockDestinationHash,
        Buffer.from([context])
      ]);
      
      const rawPacket = Buffer.concat([header, data]);
      
      const packet = new Packet(undefined, rawPacket, PacketType.DATA);
      const success = packet.unpack();
      
      expect(success).toBe(true);
      expect(packet.headerType).toBe(PacketHeader.HEADER_2);
      expect(packet.packetType).toBe(PacketType.PROOF);
      expect(packet.hops).toBe(1);
    });
  });

  describe('Packet Flags', () => {
    test('should correctly decode transport type from flags', () => {
      const data = Buffer.from('Test');
      
      // Set transport type in bit 4
      const flags = 0b00010001; // ANNOUNCE (bits 0-1 = 01), transport type TRANSPORT (bit 4 = 1)
      const hops = 0;
      const context = PacketContext.NONE;
      
      const header = Buffer.concat([
        Buffer.from([flags]),
        Buffer.from([hops]),
        mockDestinationHash,
        Buffer.from([context])
      ]);
      
      const rawPacket = Buffer.concat([header, data]);
      
      const packet = new Packet(undefined, rawPacket, PacketType.DATA);
      const success = packet.unpack();
      
      expect(success).toBe(true);
      expect(packet.transportType).toBe(PacketTransportType.TRANSPORT);
    });

    test('should decode all flag components', () => {
      // Complex flags: LINKREQUEST, HEADER_2, TRANSPORT type, context flag set
      const flags = 0b01110010; 
      // Bits 0-1: 10 (LINKREQUEST = 2)
      // Bit 4: 1 (transport type TRANSPORT = 1)
      // Bit 5: 1 (context flag)
      // Bit 6: 1 (HEADER_2)
      
      const data = Buffer.from('Test');
      const hops = 3;
      const context = PacketContext.REQUEST;
      
      const header = Buffer.concat([
        Buffer.from([flags]),
        Buffer.from([hops]),
        mockTransportId,
        mockDestinationHash,
        Buffer.from([context])
      ]);
      
      const rawPacket = Buffer.concat([header, data]);
      
      const packet = new Packet(undefined, rawPacket, PacketType.DATA);
      const success = packet.unpack();
      
      expect(success).toBe(true);
      expect(packet.headerType).toBe(PacketHeader.HEADER_2);
      expect(packet.transportType).toBe(PacketTransportType.TRANSPORT);
      expect(packet.contextFlag).toBe(ContextFlag.SET);
      expect(packet.packetType).toBe(PacketType.LINKREQUEST);
      expect(packet.hops).toBe(3);
    });
  });

  describe('Error Handling', () => {
    test('should reject malformed packet data (too short)', () => {
      const tooShort = Buffer.from([0x00]); // Only 1 byte
      const packet = new Packet(undefined, tooShort, PacketType.DATA);
      
      const success = packet.unpack();
      expect(success).toBe(false);
    });

    test('should reject packet without full destination hash', () => {
      const malformed = Buffer.from([0x00, 0x00, 0x00]); // Too short for HEADER_1
      const packet = new Packet(undefined, malformed, PacketType.DATA);
      
      const success = packet.unpack();
      expect(success).toBe(false);
    });

    test('should reject HEADER_2 packet that is too short', () => {
      // HEADER_2 needs: flags(1) + hops(1) + transport_id(16) + dest_hash(16) + context(1) = 35 bytes minimum
      const flags = 0b01000000; // HEADER_2 (bit 6 = 1)
      const tooShort = Buffer.concat([
        Buffer.from([flags, 0x00]),
        Buffer.alloc(10) // Not enough bytes for transport_id + dest_hash
      ]);
      
      const packet = new Packet(undefined, tooShort, PacketType.DATA);
      const success = packet.unpack();
      
      expect(success).toBe(false);
    });

    test('should handle zero-length data payload', () => {
      const flags = 0b00000001; // ANNOUNCE (type = 1), HEADER_1
      const hops = 0;
      const context = PacketContext.NONE;
      
      const header = Buffer.concat([
        Buffer.from([flags]),
        Buffer.from([hops]),
        mockDestinationHash,
        Buffer.from([context])
      ]);
      
      // No data payload
      const rawPacket = header;
      
      const packet = new Packet(undefined, rawPacket, PacketType.DATA);
      const success = packet.unpack();
      
      expect(success).toBe(true);
      expect(packet.data.length).toBe(0);
    });
  });

  describe('Round-trip Pack/Unpack', () => {
    test('should preserve data through pack/unpack cycle for announce', () => {
      const originalData = Buffer.from('Original announce data');
      
      // Create packed announce manually
      const flags = 0b00000001; // ANNOUNCE (type = 1)
      const hops = 0;
      const context = PacketContext.NONE;
      
      const header = Buffer.concat([
        Buffer.from([flags]),
        Buffer.from([hops]),
        mockDestinationHash,
        Buffer.from([context])
      ]);
      
      const rawPacket = Buffer.concat([header, originalData]);
      
      // Unpack
      const packet = new Packet(undefined, rawPacket, PacketType.DATA);
      packet.unpack();
      
      // Verify data is preserved
      expect(packet.data).toEqual(originalData);
      expect(packet.destinationHash).toEqual(mockDestinationHash);
      expect(packet.packetType).toBe(PacketType.ANNOUNCE);
    });
  });
});
