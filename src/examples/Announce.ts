/**
 * Reticulum Announce Example
 * 
 * This RNS example demonstrates setting up announce
 * callbacks, which will let an application receive a
 * notification when an announce relevant for it arrives.
 */

import * as fs from 'fs';
import { Reticulum } from '../Reticulum';
import { Identity } from '../Identity';
import { Destination, Direction, DestinationType, Prove } from '../Destination';
import { AnnounceHandler, Transport } from '../Transport';
import { rnsLog, prettyHexrep, setLogdest, LogDestination } from '../RNS';
import * as readline from 'readline';
import * as LOCAL from './setup';

// Let's define an app name. We'll use this for all
// destinations we create. Since this basic example
// is part of a range of example utilities, we'll put
// them all within the app namespace "example_utilities"
const APP_NAME = "example_utilities";

// We initialise two lists of strings to use as app_data
const fruits = ["Peach", "Quince", "Date", "Tangerine", "Pomelo", "Carambola", "Grape"];
const nobleGases = ["Helium", "Neon", "Argon", "Krypton", "Xenon", "Radon", "Oganesson"];

/**
 * This initialisation is executed when the program is started
 */
async function programSetup(configPath?: string): Promise<void> {
  // Ensure logs go to stdout
  setLogdest(LogDestination.LOG_STDOUT);
  
  // We must first initialise Reticulum
  const reticulum = await Reticulum.create({ configdir: LOCAL.CONFIGDIR, alternateConfig: LOCAL.CONFIGFILE });
  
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

  // Using the identity we just created, we create two destinations
  // in the "example_utilities.announcesample" application space.
  //
  // Destinations are endpoints in Reticulum, that can be addressed
  // and communicated with. Destinations can also announce their
  // existence, which will let the network know they are reachable
  // and automatically create paths to them, from anywhere else
  // in the network.
  const destination1 = new Destination(
    identity,
    Direction.IN,
    DestinationType.SINGLE,
    APP_NAME,
    "announcesample",
    "fruits"
  );

  const destination2 = new Destination(
    identity,
    Direction.IN,
    DestinationType.SINGLE,
    APP_NAME,
    "announcesample",
    "noble_gases"
  );

  // We configure the destinations to automatically prove all
  // packets addressed to it. By doing this, RNS will automatically
  // generate a proof for each incoming packet and transmit it
  // back to the sender of that packet. This will let anyone that
  // tries to communicate with the destination know whether their
  // communication was received correctly.
  destination1.setProofStrategy(Prove.ALL);
  destination2.setProofStrategy(Prove.ALL);

  // We create an announce handler and configure it to only ask for
  // announces from "example_utilities.announcesample.fruits".
  // Try changing the filter and see what happens.
  const announceHandler = new ExampleAnnounceHandler(
    "example_utilities.announcesample.fruits"
  );

  // We register the announce handler with Reticulum
  Transport.getInstance().registerAnnounceHandler(announceHandler as AnnounceHandler);
  
  // Everything's ready!
  // Let's hand over control to the announce loop
  await announceLoop(destination1, destination2);
}

async function announceLoop(destination1: Destination, destination2: Destination): Promise<void> {
  // Let the user know that everything is ready
  rnsLog("Announce example running, hit enter to manually send an announce (Ctrl-C to quit)");

  // We enter a loop that runs until the user exits.
  // If the user hits enter, we will announce our server
  // destination on the network, which will let clients
  // know how to create messages directed towards it.
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
  });

  for await (const line of rl) {
    // Randomly select a fruit
    const fruit = fruits[Math.floor(Math.random() * fruits.length)];

    // Send the announce including the app data
    destination1.announce(Buffer.from(fruit, "utf-8"));
    rnsLog(
      `Sent announce from ${prettyHexrep(destination1.hash)} (${destination1.name})`
    );

    // Randomly select a noble gas
    const nobleGas = nobleGases[Math.floor(Math.random() * nobleGases.length)];

    // Send the announce including the app data
    destination2.announce(Buffer.from(nobleGas, "utf-8"));
    rnsLog(
      `Sent announce from ${prettyHexrep(destination2.hash)} (${destination2.name})`
    );
  }
}

/**
 * We will need to define an announce handler class that
 * Reticulum can message when an announce arrives.
 */
class ExampleAnnounceHandler {
  aspectFilter?: string;

  /**
   * The initialisation method takes the optional
   * aspect_filter argument. If aspect_filter is set to
   * undefined, all announces will be passed to the instance.
   * If only some announces are wanted, it can be set to
   * an aspect string.
   */
  constructor(aspectFilter?: string) {
    this.aspectFilter = aspectFilter;
  }

  /**
   * This method will be called by Reticulum's Transport
   * system when an announce arrives that matches the
   * configured aspect filter. Filters must be specific,
   * and cannot use wildcards.
   */
  received_announce(destinationHash: Buffer, announcedIdentity: Identity, appData: Buffer | undefined): void {
    rnsLog(
      `Received an announce from ${prettyHexrep(destinationHash)}`
    );

    if (appData) {
      rnsLog(
        `The announce contained the following app data: ${appData.toString("utf-8")}`
      );
    }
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
  console.log("Reticulum Announce Example");
  try {
    const args = process.argv.slice(2);
    let configPath: string | undefined;

    // Simple argument parsing
    const configIndex = args.indexOf('--config');
    if (configIndex !== -1 && args[configIndex + 1]) {
      configPath = args[configIndex + 1];
    }

    await programSetup(configPath);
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
