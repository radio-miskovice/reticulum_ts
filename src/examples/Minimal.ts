/**
 * Reticulum Minimal Example
 * 
 * This RNS example demonstrates a minimal setup that will start up the
 * Reticulum Network Stack, generate a new destination, and let the user
 * send an announce.
 */
import * as fs from 'fs';
import { CONFIGDIR, CONFIGFILE } from './setup';
import { Reticulum } from '../Reticulum';
import { Identity } from '../Identity';
import { Destination, Direction, DestinationType, Prove } from '../Destination';
import { rnsLog, prettyHexrep, setLogdest, LogDestination } from '../RNS';
import * as readline from 'readline';

// Let's define an app name. We'll use this for all
// destinations we create. Since this basic example
// is part of a range of example utilities, we'll put
// them all within the app namespace "example_utilities"
const APP_NAME = "example_utilities";

/**
 * This initialisation is executed when the program is started
 */
async function programSetup(configPath?: string): Promise<void> {
  // Ensure logs go to stdout
  setLogdest(LogDestination.LOG_STDOUT);
  
  // We must first initialise Reticulum
  const reticulum = await Reticulum.create({ configdir: CONFIGDIR, alternateConfig: CONFIGFILE });
  
  // Load or create shared identity for our example
  const identityPath = 'tmp/test_identity';
  let identity: Identity;
  if (fs.existsSync(identityPath)) {
    identity = Identity.fromFile(identityPath) ?? new Identity();
    rnsLog(`Loaded shared identity from ${identityPath}`);
  } else {
    identity = new Identity();
    identity.toFile(identityPath);
    rnsLog(`Created new shared identity at ${identityPath}`);
  }

  // Using the identity we just created, we create a destination.
  // Destinations are endpoints in Reticulum, that can be addressed
  // and communicated with. Destinations can also announce their
  // existence, which will let the network know they are reachable
  // and automatically create paths to them, from anywhere else
  // in the network.
  const destination = new Destination(
    identity,
    Direction.IN,
    DestinationType.SINGLE,
    APP_NAME,
    "minimalsample"
  );

  // We configure the destination to automatically prove all
  // packets addressed to it. By doing this, RNS will automatically
  // generate a proof for each incoming packet and transmit it
  // back to the sender of that packet. This will let anyone that
  // tries to communicate with the destination know whether their
  // communication was received correctly.
  destination.setProofStrategy(Prove.ALL);
  
  // Everything's ready!
  // Let's hand over control to the announce loop
  await announceLoop(destination);
}

async function announceLoop(destination: Destination): Promise<void> {
  // Let the user know that everything is ready
  rnsLog(
    `Minimal example ${prettyHexrep(destination.hash)} running, hit enter to manually send an announce (Ctrl-C to quit)`
  );

  // We enter a loop that runs until the user exits.
  // If the user hits enter, we will announce our server
  // destination on the network, which will let clients
  // know how to create messages directed towards it.
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
  });

  for await (const line of rl) {
    destination.announce();
    rnsLog(`Sent announce from ${prettyHexrep(destination.hash)}`);
  }
}

/**
 * Program Startup
 * 
 * This part of the program gets run at startup,
 * and parses input from the user, and then starts
 * the desired program mode.
 */
async function main(): Promise<void> {
  try {
    const args = process.argv.slice(2);
    let configPath: string | undefined;

    // // Simple argument parsing
    // const configIndex = args.indexOf('--config');
    // if (configIndex !== -1 && args[configIndex + 1]) {
    //   configPath = args[configIndex + 1];
    // }

    await programSetup(CONFIGDIR);
  } catch (e) {
    if (e instanceof Error && e.message.includes('Interrupt')) {
      console.log('\nExiting...');
      process.exit(0);
    }
    throw e;
  }
}

// Run the example if this file is executed directly
if (require.main === module) {
  main().catch(error => {
    console.error('Error:', error);
    process.exit(1);
  });
}
