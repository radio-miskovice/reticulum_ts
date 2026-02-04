/**
 * Helper script to generate test ratchet files for Destination testing.
 * Run this to create sample ratchet files in tmp/ directory.
 */
import { Identity } from '../src/Identity';
/**
 * Creates test ratchet files with different scenarios
 */
export declare function setupTestRatchets(): {
    identity: Identity;
    files: string[];
};
