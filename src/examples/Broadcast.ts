/**
 * Reticulum Broadcast Example
 * 
 * This RNS example demonstrates broadcasting unencrypted
 * information to any listening destinations.
 */

import { Reticulum } from '../Reticulum';
import { Destination, Direction, DestinationType } from '../Destination';
import { Packet } from '../Packet';
import { rnsLog, prettyHexrep, setLogdest, LogDestination } from '../RNS';
import * as readline from 'readline';

// Let's define an app name. We'll use this for all
// destinations we create. Since this basic example
// is part of a range of example utilities, we'll put
// them all within the app namespace "example_utilities"
const APP_NAME = "example_utilities";
import * as LOCAL from './setup';

/**
 * This initialisation is executed when the program is started
 */
async function programSetup(configPath?: string, channel?: string): Promise<void> {
  // Ensure logs go to stdout
  setLogdest(LogDestination.LOG_STDOUT);
  
  // We must first initialise Reticulum
  const reticulum = await Reticulum.create({ configdir: LOCAL.CONFIGDIR, alternateConfig: LOCAL.CONFIGFILE });
  
  // If the user did not select a "channel" we use
  // a default one called "public_information".
  // This "channel" is added to the destination name-
  // space, so the user can select different broadcast
  // channels.
  const channelName = channel || "public_information";

  // We create a PLAIN destination. This is an unencrypted endpoint
  // that anyone can listen to and send information to.
  const broadcastDestination = new Destination(
    undefined,
    Direction.IN,
    DestinationType.PLAIN,
    APP_NAME,
    "broadcast",
    channelName
  );

  // We specify a callback that will get called every time
  // the destination receives data.
  broadcastDestination.setPacketCallback(packetCallback);
  
  // Everything's ready!
  // Let's hand over control to the main loop
  await broadcastLoop(broadcastDestination);
}

function packetCallback(data: Buffer, packet: Packet): void {
  // Simply print out the received data
  console.log("");
  process.stdout.write(`Received data: ${data.toString("utf-8")}\r\n> `);
}

async function broadcastLoop(destination: Destination): Promise<void> {
  // Let the user know that everything is ready
  rnsLog(
    `Broadcast example ${prettyHexrep(destination.hash)} running, enter text and hit enter to broadcast (Ctrl-C to quit)`
  );

  // We enter a loop that runs until the user exits.
  // If the user hits enter, we will send the information
  // that the user entered into the prompt.
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
    prompt: '> '
  });

  rl.prompt();

  rl.on('line', async (line: string) => {
    if (line !== "") {
      const data = Buffer.from(line, "utf-8");
      const packet = new Packet(destination, data);
      await packet.send();
    }
    rl.prompt();
  });
}

/**
 * Program Startup
 * 
 * This part of the program gets run at startup,
 * and parses input from the user, and then starts
 * the program.
 */
async function main(): Promise<void> {
  try {
    const args = process.argv.slice(2);
    let configPath: string | undefined;
    let channel: string | undefined;

    // Simple argument parsing
    const configIndex = args.indexOf('--config');
    if (configIndex !== -1 && args[configIndex + 1]) {
      configPath = args[configIndex + 1];
    }

    const channelIndex = args.indexOf('--channel');
    if (channelIndex !== -1 && args[channelIndex + 1]) {
      channel = args[channelIndex + 1];
    }

    await programSetup(configPath, channel);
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
