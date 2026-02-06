/**
 * Destination Hash Test
 * 
 * This program tests destination hash calculation from a known destination.
 * It should produce identical results to the Python version.
 */

import { Reticulum } from '../Reticulum';
import { Identity } from '../Identity';
import { Destination, Direction, DestinationType } from '../Destination';
import { prettyHexrep, setLogdest, LogDestination } from '../RNS';
import { fullHash as cryptoFullHash, NAME_HASH_BYTES, TRUNCATED_HASH_BYTES } from '../Cryptography';
import path = require('node:path');

async function testDestinationHash(destinationHex: string): Promise<void> {
  console.log("\n=== TypeScript Destination Hash Test ===\n");
  
  // Initialize Reticulum
  console.log("Initializing Reticulum...");
  setLogdest(LogDestination.LOG_STDOUT);
  const cfg = path.resolve(__dirname, '..', '..','tmp/');
  const reticulum = await Reticulum.create({ configdir: cfg, alternateConfig: 'test_config' });
  console.log("Reticulum initialized\n");
  
  // Convert hex string to Buffer
  const destinationHash = Buffer.from(destinationHex, 'hex');
  console.log(`Input destination hash: ${prettyHexrep(destinationHash)}`);
  console.log(`Destination hash length: ${destinationHash.length} bytes\n`);
  
  // Recall identity from destination
  console.log("Recalling identity from destination...");
  const identity = Identity.recall(destinationHash);
  
  if (!identity) {
    console.error("ERROR: Could not recall identity from destination!");
    process.exit(1);
  }
  
  console.log("Identity recalled successfully");
  console.log(`Identity hash: ${prettyHexrep(identity.hash!)}`);
  console.log(`Identity hash length: ${identity.hash!.length} bytes`);
  
  const publicKey = identity.getPublicKey();
  console.log(`Public key length: ${publicKey.length} bytes`);
  console.log(`Public key: ${prettyHexrep(publicKey)}`);
  console.log(`Public key hex: ${publicKey.toString('hex')}\n`);
  
  // Test parameters
  const appName = "example";
  const aspects = ["echo", "request"];
  
  console.log("Creating destination with:");
  console.log(`  App name: ${appName}`);
  console.log(`  Aspects: ${JSON.stringify(aspects)}\n`);
  
  // Calculate name hash (without identity)
  const fullNameNoIdentity = Destination.expandName(undefined, appName, ...aspects);
  console.log(`Full name (no identity): ${fullNameNoIdentity}`);
  
  const nameHashMaterial = Buffer.from(fullNameNoIdentity, 'utf-8');
  console.log(`Name hash material (bytes): ${prettyHexrep(nameHashMaterial)}`);
  console.log(`Name hash material (str): ${nameHashMaterial.toString('utf-8')}`);
  
  const fullNameHash = cryptoFullHash(nameHashMaterial);
  const nameHash = fullNameHash.subarray(0, NAME_HASH_BYTES);
  console.log(`Name hash (full): ${prettyHexrep(fullNameHash)}`);
  console.log(`Name hash (truncated): ${prettyHexrep(nameHash)}`);
  console.log(`Name hash length: ${nameHash.length} bytes\n`);
  
  // Calculate destination hash material
  const addrHashMaterial = Buffer.concat([nameHash, identity.hash!]);
  console.log(`Address hash material: ${prettyHexrep(addrHashMaterial)}`);
  console.log(`Address hash material length: ${addrHashMaterial.length} bytes`);
  
  // Calculate final destination hash
  const fullDestHash = cryptoFullHash(addrHashMaterial);
  const calculatedDestHash = fullDestHash.subarray(0, TRUNCATED_HASH_BYTES);
  
  console.log(`\nDestination hash (full): ${prettyHexrep(fullDestHash)}`);
  console.log(`Destination hash (truncated): ${prettyHexrep(calculatedDestHash)}`);
  console.log(`Destination hash length: ${calculatedDestHash.length} bytes\n`);
  
  // Compare with original
  console.log("=== Comparison ===");
  console.log(`Original destination:   ${prettyHexrep(destinationHash)}`);
  console.log(`Calculated destination: ${prettyHexrep(calculatedDestHash)}`);
  console.log(`Match: ${destinationHash.equals(calculatedDestHash)}`);
  
  // Also create actual Destination object to verify
  console.log("\n=== Creating actual Destination object ===");
  const testDestination = new Destination(
    identity,
    Direction.OUT,
    DestinationType.SINGLE,
    appName,
    ...aspects
  );
  console.log(`Destination object hash: ${prettyHexrep(testDestination.hash)}`);
  console.log(`Destination object name: ${testDestination.name}`);
  console.log(`Match with original: ${destinationHash.equals(testDestination.hash)}`);
  console.log(`Match with calculated: ${calculatedDestHash.equals(testDestination.hash)}`);
}

async function main(): Promise<void> {
  let destinationHex = "33dd07e5f799fe655e77a62a864528c8";
  // if (process.argv.length !== 3) {
  //   console.log("Usage: node lib/test/Hashtest.js <destination_hash_hex>");
  //   console.log("Example: node lib/test/Hashtest.js 33dd07e5f799fe655e77a62a864528c8");
  //   process.exit(1);
  // }
  
  if( process.argv.length > 2 ) {
    destinationHex = process.argv[2];
  }
  await testDestinationHash(destinationHex);
}

testDestinationHash("33dd07e5f799fe655e77a62a864528c8")
  .then(() => console.log('Done'))
  .catch((error) => {
    console.error("Error:", error);
    process.exit(1);
  });
