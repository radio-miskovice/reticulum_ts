/**
 * Create Test Identity Example
 * 
 * Simple utility to create a persistent test identity file.
 */

import * as fs from 'fs';
import { Reticulum } from '../Reticulum';
import { Identity } from '../Identity';
import { prettyHexrep } from '../RNS';

const TESTIDFILE = "test_identity";

async function main() {
  if (!fs.existsSync(TESTIDFILE)) {
    const reticulum = await Reticulum.create();
    const identity = new Identity();
    identity.toFile(TESTIDFILE);
    console.log("Created new test identity with RNID:", prettyHexrep(identity.hash!));
  } else {
    console.log("Test identity file already exists.");
  }
}

main();
