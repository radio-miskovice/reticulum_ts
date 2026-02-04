"use strict";
/**
 * Helper script to generate test ratchet files for Destination testing.
 * Run this to create sample ratchet files in tmp/ directory.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.setupTestRatchets = setupTestRatchets;
const Identity_1 = require("../src/Identity");
const msgpack_1 = require("@msgpack/msgpack");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const tmpDir = path.join(__dirname, '..', 'tmp');
// Ensure tmp directory exists
if (!fs.existsSync(tmpDir)) {
    fs.mkdirSync(tmpDir, { recursive: true });
}
/**
 * Generates a test ratchet (X25519 private key bytes)
 */
function generateTestRatchet() {
    const { privateKey } = crypto.generateKeyPairSync('x25519');
    // Export using JWK format and extract the 'd' field (private key bytes)
    const jwk = privateKey.export({ format: 'jwk' });
    return Buffer.from(jwk.d, 'base64'); // 'd' contains base64-encoded private key
}
/**
 * Creates a ratchet file with the given number of ratchets
 */
function createRatchetFile(identity, filename, ratchetCount) {
    const ratchets = [];
    // Generate ratchets (newest first)
    for (let i = 0; i < ratchetCount; i++) {
        ratchets.push(generateTestRatchet());
    }
    // Pack and sign
    const packedRatchets = Buffer.from((0, msgpack_1.encode)(ratchets));
    const signature = identity.sign(packedRatchets);
    const persistedData = {
        signature: signature,
        ratchets: packedRatchets
    };
    const filePath = path.join(tmpDir, filename);
    fs.writeFileSync(filePath, Buffer.from((0, msgpack_1.encode)(persistedData)));
    console.log(`Created ${filePath} with ${ratchetCount} ratchets`);
}
/**
 * Creates test ratchet files with different scenarios
 */
function setupTestRatchets() {
    // Create a test identity
    const testIdentity = new Identity_1.Identity(true);
    // Save the test identity for reuse
    const identityPath = path.join(tmpDir, 'test_ratchet_identity');
    testIdentity.toFile(identityPath);
    console.log(`Created test identity at ${identityPath}`);
    console.log(`Identity hash: ${testIdentity.hexhash}`);
    const files = [];
    // Scenario 1: Empty ratchet file (just initialized)
    createRatchetFile(testIdentity, 'ratchets_empty', 0);
    files.push('ratchets_empty');
    // Scenario 2: Single ratchet
    createRatchetFile(testIdentity, 'ratchets_single', 1);
    files.push('ratchets_single');
    // Scenario 3: Multiple ratchets (5)
    createRatchetFile(testIdentity, 'ratchets_multiple', 5);
    files.push('ratchets_multiple');
    // Scenario 4: Full retention (512 ratchets)
    createRatchetFile(testIdentity, 'ratchets_full', 512);
    files.push('ratchets_full');
    // Scenario 5: Create a corrupted file (no signature)
    const corruptedPath = path.join(tmpDir, 'ratchets_corrupted');
    const corruptedData = {
        signature: Buffer.alloc(64), // Invalid signature
        ratchets: Buffer.from((0, msgpack_1.encode)([generateTestRatchet()]))
    };
    fs.writeFileSync(corruptedPath, Buffer.from((0, msgpack_1.encode)(corruptedData)));
    console.log(`Created ${corruptedPath} (invalid signature)`);
    files.push('ratchets_corrupted');
    // Scenario 6: Create a malformed file (missing signature field)
    const malformedPath = path.join(tmpDir, 'ratchets_malformed');
    const malformedData = {
        ratchets: Buffer.from((0, msgpack_1.encode)([generateTestRatchet()]))
        // Missing signature field
    };
    fs.writeFileSync(malformedPath, Buffer.from((0, msgpack_1.encode)(malformedData)));
    console.log(`Created ${malformedPath} (missing signature)`);
    files.push('ratchets_malformed');
    console.log('\nTest ratchet files created successfully!');
    console.log(`Total files: ${files.length + 1} (including identity file)`);
    return {
        identity: testIdentity,
        files: files
    };
}
// Run if executed directly
if (require.main === module) {
    setupTestRatchets();
}
//# sourceMappingURL=setup-test-ratchets.js.map