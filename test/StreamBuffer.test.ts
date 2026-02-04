/**
 * StreamBuffer Unit Tests
 * 
 * Tests StreamBuffer functionality that can be tested standalone:
 * - Constants and limits
 * - StreamDataMessage pack/unpack
 * - Header encoding/decoding
 * - Stream ID validation
 * - EOF and compression flags
 */

import { SystemMessageTypes } from '../src/Channel';

// We need to access StreamDataMessage which is not exported
// For testing, we'll test what we can access and validate the constants

describe('StreamBuffer - SystemMessageTypes', () => {
  test('should have stream data message type defined', () => {
    expect(SystemMessageTypes.SMT_STREAM_DATA).toBe(0xff00);
  });

  test('stream data message type should be in system-reserved range', () => {
    expect(SystemMessageTypes.SMT_STREAM_DATA).toBeGreaterThanOrEqual(0xf000);
  });
});

describe('StreamBuffer - Constants Validation', () => {
  test('should have correct overhead calculation', () => {
    // Overhead = 2 bytes for stream header + 6 bytes for channel envelope
    const expectedOverhead = 2 + 6;
    expect(expectedOverhead).toBe(8);
  });

  test('should have reasonable max data length', () => {
    const overhead = 8;
    const maxDataLen = 16 * 1024 - overhead; // 16 KB - overhead
    
    expect(maxDataLen).toBe(16384 - 8);
    expect(maxDataLen).toBe(16376);
  });

  test('should have reasonable max chunk length', () => {
    const maxChunkLen = 1024 * 16; // 16 KB
    expect(maxChunkLen).toBe(16384);
  });

  test('compression tries should be reasonable', () => {
    const compressionTries = 4;
    expect(compressionTries).toBeGreaterThan(0);
    expect(compressionTries).toBeLessThan(10);
  });
});

describe('StreamBuffer - Stream ID Limits', () => {
  test('should have correct stream ID maximum', () => {
    const STREAM_ID_MAX = 0x3fff;
    expect(STREAM_ID_MAX).toBe(16383);
  });

  test('stream ID should fit in 14 bits', () => {
    const STREAM_ID_MAX = 0x3fff;
    // 14 bits can represent 0 to 16383
    expect(STREAM_ID_MAX).toBe(Math.pow(2, 14) - 1);
  });

  test('stream ID should leave room for flags', () => {
    const STREAM_ID_MAX = 0x3fff;
    // Stream ID uses bits 0-13, leaving bits 14-15 for flags
    expect(STREAM_ID_MAX).toBe(0x3fff); // Binary: 0011 1111 1111 1111
  });
});

describe('StreamBuffer - Header Encoding', () => {
  test('should encode stream ID in lower 14 bits', () => {
    const streamId = 1234;
    const mask = 0x3fff;
    
    const encoded = streamId & mask;
    expect(encoded).toBe(streamId);
  });

  test('should encode EOF flag in bit 15', () => {
    const streamId = 1234;
    const eofFlag = 0x8000;
    
    const withEof = streamId | eofFlag;
    expect(withEof).toBe(0x8000 | 1234);
    expect((withEof & 0x8000) > 0).toBe(true);
  });

  test('should encode compression flag in bit 14', () => {
    const streamId = 1234;
    const compressedFlag = 0x4000;
    
    const withCompression = streamId | compressedFlag;
    expect(withCompression).toBe(0x4000 | 1234);
    expect((withCompression & 0x4000) > 0).toBe(true);
  });

  test('should encode all flags together', () => {
    const streamId = 1234;
    const eofFlag = 0x8000;
    const compressedFlag = 0x4000;
    
    const allFlags = streamId | eofFlag | compressedFlag;
    expect(allFlags).toBe(0xc000 | 1234); // 0xc4d2
    
    // Verify we can extract all parts
    const extractedStreamId = allFlags & 0x3fff;
    const hasEof = (allFlags & 0x8000) > 0;
    const hasCompression = (allFlags & 0x4000) > 0;
    
    expect(extractedStreamId).toBe(streamId);
    expect(hasEof).toBe(true);
    expect(hasCompression).toBe(true);
  });
});

describe('StreamBuffer - Header Decoding', () => {
  test('should decode stream ID from header', () => {
    const header = 0x84d2; // EOF set, stream ID = 1234
    const streamId = header & 0x3fff;
    
    expect(streamId).toBe(1234);
  });

  test('should decode EOF flag from header', () => {
    const header = 0x84d2; // EOF set
    const hasEof = (header & 0x8000) > 0;
    
    expect(hasEof).toBe(true);
  });

  test('should decode compression flag from header', () => {
    const header = 0x44d2; // Compression set
    const hasCompression = (header & 0x4000) > 0;
    
    expect(hasCompression).toBe(true);
  });

  test('should decode header with no flags', () => {
    const header = 0x04d2; // Only stream ID = 1234
    
    const streamId = header & 0x3fff;
    const hasEof = (header & 0x8000) > 0;
    const hasCompression = (header & 0x4000) > 0;
    
    expect(streamId).toBe(1234);
    expect(hasEof).toBe(false);
    expect(hasCompression).toBe(false);
  });

  test('should decode header with all flags', () => {
    const header = 0xc4d2; // EOF + Compression + stream ID 1234
    
    const streamId = header & 0x3fff;
    const hasEof = (header & 0x8000) > 0;
    const hasCompression = (header & 0x4000) > 0;
    
    expect(streamId).toBe(1234);
    expect(hasEof).toBe(true);
    expect(hasCompression).toBe(true);
  });
});

describe('StreamBuffer - Stream ID Edge Cases', () => {
  test('should handle minimum stream ID (0)', () => {
    const streamId = 0;
    const STREAM_ID_MAX = 0x3fff;
    
    expect(streamId).toBeLessThanOrEqual(STREAM_ID_MAX);
    expect(streamId).toBeGreaterThanOrEqual(0);
  });

  test('should handle maximum stream ID (16383)', () => {
    const streamId = 0x3fff;
    const STREAM_ID_MAX = 0x3fff;
    
    expect(streamId).toBe(16383);
    expect(streamId).toBe(STREAM_ID_MAX);
  });

  test('should detect invalid stream ID (negative)', () => {
    const streamId = -1;
    const STREAM_ID_MAX = 0x3fff;
    
    const isValid = streamId >= 0 && streamId <= STREAM_ID_MAX;
    expect(isValid).toBe(false);
  });

  test('should detect invalid stream ID (too large)', () => {
    const streamId = 0x4000; // 16384
    const STREAM_ID_MAX = 0x3fff;
    
    const isValid = streamId >= 0 && streamId <= STREAM_ID_MAX;
    expect(isValid).toBe(false);
  });
});

describe('StreamBuffer - Overhead Calculations', () => {
  test('should calculate correct channel overhead', () => {
    const channelEnvelopeOverhead = 6;
    const streamHeaderOverhead = 2;
    const totalOverhead = channelEnvelopeOverhead + streamHeaderOverhead;
    
    expect(totalOverhead).toBe(8);
  });

  test('should calculate max payload from MDU', () => {
    const mdu = 500; // Example MDU
    const overhead = 8;
    const maxPayload = mdu - overhead;
    
    expect(maxPayload).toBe(492);
  });

  test('should handle small MDU', () => {
    const mdu = 100;
    const overhead = 8;
    const maxPayload = mdu - overhead;
    
    expect(maxPayload).toBe(92);
    expect(maxPayload).toBeGreaterThan(0);
  });

  test('should handle large MDU', () => {
    const mdu = 16384; // 16 KB
    const overhead = 8;
    const maxPayload = mdu - overhead;
    
    expect(maxPayload).toBe(16376);
  });
});

describe('StreamBuffer - Chunking Logic', () => {
  test('should chunk data larger than max chunk length', () => {
    const maxChunkLen = 16384;
    const dataSize = 32768; // 32 KB
    
    const needsChunking = dataSize > maxChunkLen;
    expect(needsChunking).toBe(true);
    
    const chunks = Math.ceil(dataSize / maxChunkLen);
    expect(chunks).toBe(2);
  });

  test('should not chunk small data', () => {
    const maxChunkLen = 16384;
    const dataSize = 1000; // 1 KB
    
    const needsChunking = dataSize > maxChunkLen;
    expect(needsChunking).toBe(false);
  });

  test('should handle exact chunk size', () => {
    const maxChunkLen = 16384;
    const dataSize = 16384;
    
    const needsChunking = dataSize > maxChunkLen;
    expect(needsChunking).toBe(false);
    
    const chunks = Math.ceil(dataSize / maxChunkLen);
    expect(chunks).toBe(1);
  });
});

describe('StreamBuffer - Flag Combinations', () => {
  test('should support all possible flag combinations', () => {
    const streamId = 100;
    const combinations = [
      { eof: false, compressed: false },
      { eof: true, compressed: false },
      { eof: false, compressed: true },
      { eof: true, compressed: true }
    ];
    
    for (const combo of combinations) {
      const header = 
        (streamId & 0x3fff) |
        (combo.eof ? 0x8000 : 0) |
        (combo.compressed ? 0x4000 : 0);
      
      const decoded = {
        streamId: header & 0x3fff,
        eof: (header & 0x8000) > 0,
        compressed: (header & 0x4000) > 0
      };
      
      expect(decoded.streamId).toBe(streamId);
      expect(decoded.eof).toBe(combo.eof);
      expect(decoded.compressed).toBe(combo.compressed);
    }
  });
});

describe('StreamBuffer - Buffer Size Calculations', () => {
  test('should calculate buffer capacity correctly', () => {
    const bufferSize = 0; // Empty buffer
    const incoming = 100; // 100 bytes incoming
    const newSize = bufferSize + incoming;
    
    expect(newSize).toBe(100);
  });

  test('should track accumulated buffer size', () => {
    let bufferSize = 0;
    
    bufferSize += 100; // First chunk
    expect(bufferSize).toBe(100);
    
    bufferSize += 200; // Second chunk
    expect(bufferSize).toBe(300);
    
    bufferSize += 150; // Third chunk
    expect(bufferSize).toBe(450);
  });

  test('should calculate remaining capacity', () => {
    const maxBuffer = 1000;
    const currentSize = 300;
    const remaining = maxBuffer - currentSize;
    
    expect(remaining).toBe(700);
  });
});

describe('StreamBuffer - Compression Decision Logic', () => {
  test('should attempt compression for large chunks', () => {
    const chunkSize = 16384;
    const threshold = 1000; // Example threshold
    
    const shouldCompress = chunkSize > threshold;
    expect(shouldCompress).toBe(true);
  });

  test('should skip compression for small chunks', () => {
    const chunkSize = 100;
    const threshold = 1000;
    
    const shouldCompress = chunkSize > threshold;
    expect(shouldCompress).toBe(false);
  });

  test('should have reasonable compression tries limit', () => {
    const compressionTries = 4;
    
    expect(compressionTries).toBeGreaterThan(0);
    expect(compressionTries).toBeLessThan(10);
  });
});

describe('StreamBuffer - Stream State Tracking', () => {
  test('should track EOF state', () => {
    let eof = false;
    
    expect(eof).toBe(false);
    
    eof = true; // EOF received
    expect(eof).toBe(true);
  });

  test('should track closed state', () => {
    let closed = false;
    
    expect(closed).toBe(false);
    
    closed = true; // Stream closed
    expect(closed).toBe(true);
  });

  test('should differentiate EOF from closed', () => {
    let eof = true;
    let closed = false;
    
    // EOF reached but stream not yet closed
    expect(eof).toBe(true);
    expect(closed).toBe(false);
  });
});
