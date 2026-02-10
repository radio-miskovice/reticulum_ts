/**
 * Create Test Identity Example
 * 
 * Simple utility to create a persistent test identity file.
 */

import * as fs from 'fs';
import * as LOCAL from './setup';
import { Reticulum } from '../Reticulum';
import { Identity } from '../Identity';
import { prettyHexrep, setLogdest, LogDestination } from '../RNS';

const TESTIDFILE = "tmp/test_identity";

async function main() {
  // Ensure logs go to stdout
  setLogdest(LogDestination.LOG_STDOUT);
  
  if (!fs.existsSync(TESTIDFILE)) {
    const reticulum = await Reticulum.create(LOCAL.getConfigOptions());
    const identity = new Identity();
    identity.toFile(TESTIDFILE);
    console.log("Created new test identity with RNID:", prettyHexrep(identity.hash!));
  } else {
    console.log("Test identity file already exists.");
  }
}

main();
