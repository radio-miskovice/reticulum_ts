// Collected definitions of constants across the project

import { setMaxIdleHTTPParsers } from "http";

// crypto constants
export const KEYSIZE = 256; // bits
export const KEYSIZE_BYTES = Math.floor(KEYSIZE / 8); // bytes
export const AES128_BLOCKSIZE = 16; // bytes
export const TOKEN_OVERHEAD = 48; // bytes
export const TRUNCATED_HASH_LENGTH = 128; // bits
export const TRUNCATED_HASH_BYTES = TRUNCATED_HASH_LENGTH / 8; // bytes
export const HASH_LENGTH = 256; // bits
export const HASH_BYTES = HASH_LENGTH / 8; // bytes
export const SIG_LENGTH = 512; // bits
export const SIG_BYTES = SIG_LENGTH / 8; // bytes
export const NAME_HASH_LENGTH = 80; // bits
export const NAME_HASH_BYTES = NAME_HASH_LENGTH / 8; // bytes
export const RATCHET_SIZE = 256; // bits
export const RATCHET_EXPIRY = 60 * 60 * 24 * 30; // 30 days in seconds
// Announce-related constants
export const MAX_HELD_ANNOUNCES = 256;
export const MAX_QUEUED_ANNOUNCES = 16384;
export const QUEUED_ANNOUNCE_LIFE = 60 * 60 * 24; // 24 hours in seconds
export const ANNOUNCE_CAP = 2; // Default announce capacity

// Link constants
export const LINK_MTU_SIZE = 3;
export const TRAFFIC_TIMEOUT_MIN_MS = 5;
export const TRAFFIC_TIMEOUT_FACTOR = 6;
export const KEEPALIVE_MAX_RTT = 1.75;
export const KEEPALIVE_MAX = 360 ; // seconds
export const KEEPALIVE_MIN = 5 ; // seconds
export const KEEPALIVE_TIMEOUT_FACTOR = 4;
export const STALE_GRACE = 5 ; // seconds
export const STALE_FACTOR = 2 ;
export const STALE_TIME = STALE_FACTOR * KEEPALIVE_MAX ; // seconds
export const WATCHDOG_MAX_SLEEP = 5; // seconds
// IFAC constants
export const IFAC_MIN_SIZE = 1 ;// bytes
export const IFAC_SALT = Buffer.from(
    "adf54d882c9a9b80771eb4995d702d4a3e733391b2a0f53f416d9f907e55cff8",
    "hex"
  );
export const HEADER_MINSIZE = 2 + 1 + TRUNCATED_HASH_BYTES * 1;
export const HEADER_MAXSIZE = 2 + 1 + TRUNCATED_HASH_BYTES * 2; // bytes
export const MTU = 500 ;// bytes
export const MDU = MTU - HEADER_MAXSIZE - IFAC_MIN_SIZE;

export const MINIMUM_BITRATE = 5; // bits per second
export const LINK_MTU_DISCOVERY = true; // Enable MTU discovery on links

export const IC_NEW_TIME = 2 * 60 * 60; // 2 hours
export const IC_BURST_FREQ_NEW = 3.5;
export const IC_BURST_FREQ = 12;
export const IC_BURST_HOLD = 60;
export const IC_BURST_PENALTY = 5 * 60;
export const IC_HELD_RELEASE_INTERVAL = 30;
export const DEFAULT_PER_HOP_TIMEOUT = 6; // seconds

// Additional constants can be added here as needed