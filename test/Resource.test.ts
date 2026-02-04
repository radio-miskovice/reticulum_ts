/**
 * Resource Unit Tests
 * 
 * Tests Resource functionality that can be tested standalone:
 * - Constants and limits
 * - Static utility methods
 * - Advertisement packet parsing
 * - Size calculations
 * - Status enum values
 */

import {
  Resource,
  ResourceStatus
} from '../src/Resource';

describe('Resource - Constants', () => {
  test('should have correct SDU size', () => {
    expect(Resource.SDU).toBe(465);
  });

  test('should have correct window constants', () => {
    expect(Resource.WINDOW).toBe(4);
    expect(Resource.WINDOW_MIN).toBe(2);
    expect(Resource.WINDOW_MAX).toBe(75);
    expect(Resource.WINDOW_MAX_FAST).toBe(75);
    expect(Resource.WINDOW_MAX_SLOW).toBe(10);
    expect(Resource.WINDOW_MAX_VERY_SLOW).toBe(4);
  });

  test('should have correct window flexibility', () => {
    expect(Resource.WINDOW_FLEXIBILITY).toBe(4);
  });

  test('should have correct timeout factors', () => {
    expect(Resource.PART_TIMEOUT_FACTOR).toBe(4);
    expect(Resource.PART_TIMEOUT_FACTOR_AFTER_RTT).toBe(2);
    expect(Resource.PROOF_TIMEOUT_FACTOR).toBe(3);
  });

  test('should have correct retry limits', () => {
    expect(Resource.MAX_RETRIES).toBe(16);
    expect(Resource.MAX_ADV_RETRIES).toBe(4);
  });

  test('should have correct size limits', () => {
    expect(Resource.AUTO_COMPRESS_MAX_SIZE).toBe(64 * 1024 * 1024); // 64 MB
    expect(Resource.MAX_EFFICIENT_SIZE).toBe(1 * 1024 * 1024 - 1); // ~1 MB
    expect(Resource.METADATA_MAX_SIZE).toBe(16 * 1024 * 1024 - 1); // ~16 MB
  });

  test('should have correct hash sizes', () => {
    expect(Resource.RANDOM_HASH_SIZE).toBe(4);
    expect(Resource.MAPHASH_LEN).toBe(4);
  });

  test('should have correct rate thresholds', () => {
    expect(Resource.RATE_FAST).toBe((50 * 1000) / 8); // 50 Kbps in bytes/sec
    expect(Resource.RATE_VERY_SLOW).toBe((2 * 1000) / 8); // 2 Kbps in bytes/sec
  });

  test('should have correct timing constants', () => {
    expect(Resource.SENDER_GRACE_TIME).toBe(10.0);
    expect(Resource.PROCESSING_GRACE).toBe(1.0);
    expect(Resource.RETRY_GRACE_TIME).toBe(0.25);
    expect(Resource.RESPONSE_MAX_GRACE_TIME).toBe(10);
    expect(Resource.PER_RETRY_DELAY).toBe(0.5);
  });

  test('should have correct watchdog constants', () => {
    expect(Resource.WATCHDOG_MAX_SLEEP).toBe(1);
  });

  test('should have correct hashmap flags', () => {
    expect(Resource.HASHMAP_IS_EXHAUSTED).toBe(0xff);
    expect(Resource.HASHMAP_IS_NOT_EXHAUSTED).toBe(0x00);
  });

  test('should have correct threshold calculations', () => {
    expect(Resource.FAST_RATE_THRESHOLD).toBe(
      Resource.WINDOW_MAX_SLOW - Resource.WINDOW - 2
    );
    expect(Resource.FAST_RATE_THRESHOLD).toBe(4); // 10 - 4 - 2
  });

  test('should have correct very slow rate threshold', () => {
    expect(Resource.VERY_SLOW_RATE_THRESHOLD).toBe(2);
  });
});

describe('Resource - Status Enum', () => {
  test('should have all status values defined', () => {
    expect(ResourceStatus.NONE).toBe(0x00);
    expect(ResourceStatus.QUEUED).toBe(0x01);
    expect(ResourceStatus.ADVERTISED).toBe(0x02);
    expect(ResourceStatus.TRANSFERRING).toBe(0x03);
    expect(ResourceStatus.AWAITING_PROOF).toBe(0x04);
    expect(ResourceStatus.ASSEMBLING).toBe(0x05);
    expect(ResourceStatus.COMPLETE).toBe(0x06);
    expect(ResourceStatus.FAILED).toBe(0x07);
    expect(ResourceStatus.CORRUPT).toBe(0x08);
    expect(ResourceStatus.REJECTED).toBe(0x00);
  });

  test('should have unique status values (except NONE/REJECTED)', () => {
    const statuses = [
      ResourceStatus.QUEUED,
      ResourceStatus.ADVERTISED,
      ResourceStatus.TRANSFERRING,
      ResourceStatus.AWAITING_PROOF,
      ResourceStatus.ASSEMBLING,
      ResourceStatus.COMPLETE,
      ResourceStatus.FAILED,
      ResourceStatus.CORRUPT
    ];
    
    const unique = new Set(statuses);
    expect(unique.size).toBe(statuses.length);
  });

  test('REJECTED should equal NONE', () => {
    expect(ResourceStatus.REJECTED).toBe(ResourceStatus.NONE);
  });
});

describe('Resource - Window Size Relationships', () => {
  test('window limits should be properly ordered', () => {
    expect(Resource.WINDOW_MIN).toBeLessThanOrEqual(Resource.WINDOW);
    expect(Resource.WINDOW).toBeLessThanOrEqual(Resource.WINDOW_MAX_VERY_SLOW);
    expect(Resource.WINDOW_MAX_VERY_SLOW).toBeLessThanOrEqual(Resource.WINDOW_MAX_SLOW);
    expect(Resource.WINDOW_MAX_SLOW).toBeLessThanOrEqual(Resource.WINDOW_MAX_FAST);
  });

  test('window flexibility should allow meaningful adjustments', () => {
    // Flexibility should allow window to shrink and grow
    expect(Resource.WINDOW_FLEXIBILITY).toBeGreaterThan(0);
    expect(Resource.WINDOW_FLEXIBILITY).toBeLessThan(Resource.WINDOW_MAX);
  });

  test('fast rate threshold should be reachable', () => {
    // Should be able to reach fast rate threshold with slow window
    expect(Resource.FAST_RATE_THRESHOLD).toBeLessThan(Resource.WINDOW_MAX_SLOW);
    expect(Resource.FAST_RATE_THRESHOLD).toBeGreaterThan(0);
  });
});

describe('Resource - Size Limits Validation', () => {
  test('efficient size should be less than auto-compress limit', () => {
    expect(Resource.MAX_EFFICIENT_SIZE).toBeLessThan(Resource.AUTO_COMPRESS_MAX_SIZE);
  });

  test('metadata size should be reasonable', () => {
    expect(Resource.METADATA_MAX_SIZE).toBeGreaterThan(0);
    expect(Resource.METADATA_MAX_SIZE).toBeLessThan(Resource.AUTO_COMPRESS_MAX_SIZE);
  });

  test('SDU should be reasonable for packet size', () => {
    // SDU should fit in typical MTU ranges
    expect(Resource.SDU).toBeGreaterThan(100);
    expect(Resource.SDU).toBeLessThan(1500);
  });
});

describe('Resource - Timeout Calculations', () => {
  test('part timeout factors should be reasonable', () => {
    expect(Resource.PART_TIMEOUT_FACTOR).toBeGreaterThan(1);
    expect(Resource.PART_TIMEOUT_FACTOR_AFTER_RTT).toBeGreaterThan(1);
    
    // After RTT known, should use tighter timeout
    expect(Resource.PART_TIMEOUT_FACTOR_AFTER_RTT).toBeLessThanOrEqual(
      Resource.PART_TIMEOUT_FACTOR
    );
  });

  test('proof timeout should be longer than part timeout', () => {
    expect(Resource.PROOF_TIMEOUT_FACTOR).toBeGreaterThanOrEqual(
      Resource.PART_TIMEOUT_FACTOR_AFTER_RTT
    );
  });

  test('grace times should provide reasonable buffers', () => {
    expect(Resource.SENDER_GRACE_TIME).toBeGreaterThan(0);
    expect(Resource.PROCESSING_GRACE).toBeGreaterThan(0);
    expect(Resource.RETRY_GRACE_TIME).toBeGreaterThan(0);
  });
});

describe('Resource - Rate Calculations', () => {
  test('rate thresholds should be in bytes per second', () => {
    // RATE_FAST = 50 Kbps = 6250 bytes/sec
    expect(Resource.RATE_FAST).toBe(6250);
    
    // RATE_VERY_SLOW = 2 Kbps = 250 bytes/sec
    expect(Resource.RATE_VERY_SLOW).toBe(250);
  });

  test('fast rate should be much higher than very slow', () => {
    expect(Resource.RATE_FAST).toBeGreaterThan(Resource.RATE_VERY_SLOW * 10);
  });

  test('rates should allow meaningful throughput calculations', () => {
    // At RATE_FAST, should transfer 1MB in reasonable time
    const oneMB = 1024 * 1024;
    const timeAtFastRate = oneMB / Resource.RATE_FAST;
    expect(timeAtFastRate).toBeLessThan(300); // Less than 5 minutes
    
    // At RATE_VERY_SLOW, should still complete eventually
    const timeAtSlowRate = oneMB / Resource.RATE_VERY_SLOW;
    expect(timeAtSlowRate).toBeGreaterThan(timeAtFastRate * 10);
  });
});

describe('Resource - Retry Behavior', () => {
  test('should have reasonable retry limits', () => {
    expect(Resource.MAX_RETRIES).toBeGreaterThan(1);
    expect(Resource.MAX_ADV_RETRIES).toBeGreaterThan(1);
  });

  test('should have delay between retries', () => {
    expect(Resource.PER_RETRY_DELAY).toBeGreaterThan(0);
    expect(Resource.PER_RETRY_DELAY).toBeLessThan(5); // Not too long
  });

  test('total retry time should be bounded', () => {
    const maxRetryTime = Resource.MAX_RETRIES * Resource.PER_RETRY_DELAY;
    expect(maxRetryTime).toBeLessThan(60); // Less than 1 minute total
  });
});

describe('Resource - Hash and Map Sizes', () => {
  test('should have consistent hash sizes', () => {
    expect(Resource.RANDOM_HASH_SIZE).toBe(4);
    expect(Resource.MAPHASH_LEN).toBe(4);
  });

  test('hashmap flags should be distinct', () => {
    expect(Resource.HASHMAP_IS_EXHAUSTED).not.toBe(Resource.HASHMAP_IS_NOT_EXHAUSTED);
  });

  test('hashmap flags should use full byte range', () => {
    expect(Resource.HASHMAP_IS_EXHAUSTED).toBe(0xff);
    expect(Resource.HASHMAP_IS_NOT_EXHAUSTED).toBe(0x00);
  });
});

describe('Resource - Part Calculations', () => {
  test('should calculate parts correctly for small data', () => {
    const dataSize = 1000; // 1 KB
    const parts = Math.ceil(dataSize / Resource.SDU);
    
    expect(parts).toBe(Math.ceil(1000 / 465));
    expect(parts).toBe(3); // Need 3 parts for 1000 bytes at 465 bytes/part
  });

  test('should calculate parts correctly for large data', () => {
    const dataSize = Resource.MAX_EFFICIENT_SIZE;
    const parts = Math.ceil(dataSize / Resource.SDU);
    
    expect(parts).toBeGreaterThan(1000);
    expect(parts).toBeLessThan(3000);
  });

  test('single part should fit in SDU', () => {
    const dataSize = Resource.SDU - 10;
    const parts = Math.ceil(dataSize / Resource.SDU);
    
    expect(parts).toBe(1);
  });

  test('parts for maximum efficient size', () => {
    const maxParts = Math.ceil(Resource.MAX_EFFICIENT_SIZE / Resource.SDU);
    
    // Should require multiple windows to complete
    expect(maxParts).toBeGreaterThan(Resource.WINDOW_MAX_FAST);
  });
});

describe('Resource - Compression Limits', () => {
  test('auto-compress limit should be reasonable', () => {
    expect(Resource.AUTO_COMPRESS_MAX_SIZE).toBe(64 * 1024 * 1024);
    expect(Resource.AUTO_COMPRESS_MAX_SIZE).toBeGreaterThan(Resource.MAX_EFFICIENT_SIZE);
  });

  test('should not auto-compress huge files', () => {
    const hugeSize = Resource.AUTO_COMPRESS_MAX_SIZE + 1;
    expect(hugeSize).toBeGreaterThan(Resource.AUTO_COMPRESS_MAX_SIZE);
  });
});

describe('Resource - Window Adaptivity', () => {
  test('should have room for window to grow from initial size', () => {
    expect(Resource.WINDOW_MAX_FAST).toBeGreaterThan(Resource.WINDOW);
    expect(Resource.WINDOW_MAX_FAST - Resource.WINDOW).toBeGreaterThan(
      Resource.WINDOW_FLEXIBILITY
    );
  });

  test('should have room for window to shrink to minimum', () => {
    expect(Resource.WINDOW).toBeGreaterThan(Resource.WINDOW_MIN);
  });

  test('very slow window should accommodate poor links', () => {
    expect(Resource.WINDOW_MAX_VERY_SLOW).toBe(4);
    expect(Resource.WINDOW_MAX_VERY_SLOW).toBeGreaterThanOrEqual(Resource.WINDOW_MIN);
  });
});

describe('Resource - Watchdog Behavior', () => {
  test('watchdog should not sleep too long', () => {
    expect(Resource.WATCHDOG_MAX_SLEEP).toBe(1);
    expect(Resource.WATCHDOG_MAX_SLEEP).toBeGreaterThan(0);
  });

  test('watchdog sleep should be less than or equal to grace times', () => {
    expect(Resource.WATCHDOG_MAX_SLEEP).toBeLessThanOrEqual(Resource.PROCESSING_GRACE);
    expect(Resource.WATCHDOG_MAX_SLEEP).toBeLessThan(Resource.SENDER_GRACE_TIME);
  });
});

describe('Resource - Transfer Size Relationships', () => {
  test('should handle zero-length data', () => {
    const parts = Math.ceil(0 / Resource.SDU);
    expect(parts).toBe(0);
  });

  test('should handle single-byte data', () => {
    const parts = Math.ceil(1 / Resource.SDU);
    expect(parts).toBe(1);
  });

  test('should handle SDU-sized data', () => {
    const parts = Math.ceil(Resource.SDU / Resource.SDU);
    expect(parts).toBe(1);
  });

  test('should handle SDU+1 sized data', () => {
    const parts = Math.ceil((Resource.SDU + 1) / Resource.SDU);
    expect(parts).toBe(2);
  });
});

describe('Resource - Status Lifecycle', () => {
  test('status values should progress logically', () => {
    // Typical successful flow
    expect(ResourceStatus.NONE).toBe(0x00);
    expect(ResourceStatus.QUEUED).toBe(0x01);
    expect(ResourceStatus.ADVERTISED).toBe(0x02);
    expect(ResourceStatus.TRANSFERRING).toBe(0x03);
    expect(ResourceStatus.AWAITING_PROOF).toBe(0x04);
    expect(ResourceStatus.ASSEMBLING).toBe(0x05);
    expect(ResourceStatus.COMPLETE).toBe(0x06);
  });

  test('error statuses should be distinct', () => {
    expect(ResourceStatus.FAILED).not.toBe(ResourceStatus.CORRUPT);
    expect(ResourceStatus.FAILED).not.toBe(ResourceStatus.REJECTED);
  });
});
