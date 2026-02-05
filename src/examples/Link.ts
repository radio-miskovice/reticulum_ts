/**
 * Reticulum Link Example
 * 
 * This RNS example demonstrates how to set up a link to
 * a destination, and pass data back and forth over it.
 */

import * as fs from 'fs';
import { Reticulum } from '../Reticulum';
import { Identity } from '../Identity';
import { Destination, Direction, DestinationType } from '../Destination';
import { Transport } from '../Transport';
import { Link, LinkState } from '../Link';
import { Packet } from '../Packet';
import { rnsLog, prettyHexrep, sleep, setLogdest, LogDestination } from '../RNS';
import * as readline from 'readline';
import { TRUNCATED_HASH_BYTES } from '../Cryptography';
import * as LOCAL from './setup';

// Let's define an app name. We'll use this for all
// destinations we create. Since this echo example
// is part of a range of example utilities, we'll put
// them all within the app namespace "example_utilities"
const APP_NAME = "example_utilities";

/**
 * Server Part
 */

// A reference to the latest client link that connected
let latestClientLink: Link | undefined;

/**
 * This initialisation is executed when the user chooses
 * to run as a server
 */
async function server(configPath?: string): Promise<void> {
  // Ensure logs go to stdout
  setLogdest(LogDestination.LOG_STDOUT);
  
  // We must first initialise Reticulum
  const reticulum = await Reticulum.create({ configdir: LOCAL.CONFIGDIR, alternateConfig: LOCAL.CONFIGFILE });
  
  // Load or create shared identity for our link example
  const identityPath = 'tmp/test_identity';
  let serverIdentity: Identity;
  if (fs.existsSync(identityPath)) {
    serverIdentity = Identity.fromFile(identityPath) ?? new Identity();
    rnsLog(`Loaded shared identity from ${identityPath}`);
  } else {
    serverIdentity = new Identity();
    serverIdentity.toFile(identityPath);
    rnsLog(`Created new shared identity at ${identityPath}`);
  }

  // We create a destination that clients can connect to. We
  // want clients to create links to this destination, so we
  // need to create a "single" destination type.
  const serverDestination = new Destination(
    serverIdentity,
    Direction.IN,
    DestinationType.SINGLE,
    APP_NAME,
    "linkexample"
  );

  // We configure a function that will get called every time
  // a new client creates a link to this destination.
  serverDestination.setLinkEstablishedCallback(clientConnected);

  // Everything's ready!
  // Let's Wait for client requests or user input
  await serverLoop(serverDestination);
}

async function serverLoop(destination: Destination): Promise<void> {
  // Let the user know that everything is ready
  rnsLog(
    `Link example ${prettyHexrep(destination.hash)} running, waiting for a connection.`
  );

  rnsLog("Hit enter to manually send an announce (Ctrl-C to quit)");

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

// When a client establishes a link to our server
// destination, this function will be called with
// a reference to the link.
function clientConnected(link: Link): void {
  rnsLog("Client connected");
  link.setLinkClosedCallback(clientDisconnected);
  link.setPacketCallback(serverPacketReceived);
  latestClientLink = link;
}

function clientDisconnected(link: Link): void {
  rnsLog("Client disconnected");
}

function serverPacketReceived(message: Buffer, packet: Packet): void {
  // When data is received over any active link,
  // it will all be directed to the last client
  // that connected.
  const text = message.toString("utf-8");
  rnsLog(`Received data on the link: ${text}`);
  
  const replyText = `I received "${text}" over the link`;
  const replyData = Buffer.from(replyText, "utf-8");
  new Packet(latestClientLink!, replyData).send();
}

/**
 * Client Part
 */

// A reference to the server link
let serverLink: Link | undefined;

/**
 * This initialisation is executed when the user chooses
 * to run as a client
 */
async function client(destinationHexhash: string, configPath?: string): Promise<void> {
  // We need a binary representation of the destination
  // hash that was entered on the command line
  let destinationHash: Buffer;
  try {
    const destLen = (TRUNCATED_HASH_BYTES) * 2;
    if (destinationHexhash.length !== destLen) {
      throw new Error(
        `Destination length is invalid, must be ${destLen} hexadecimal characters (${destLen/2} bytes).`
      );
    }
    
    destinationHash = Buffer.from(destinationHexhash, 'hex');
  } catch (e) {
    rnsLog("Invalid destination entered. Check your input!");
    process.exit(0);
  }

  // We must first initialise Reticulum
  const reticulum = await Reticulum.create({ configdir: LOCAL.CONFIGDIR, alternateConfig: LOCAL.CONFIGFILE });

  // Check if we know a path to the destination
  if (!Transport.getInstance().hasPath(destinationHash)) {
    rnsLog("Destination is not yet known. Requesting path and waiting for announce to arrive...");
    Transport.getInstance().requestPath(destinationHash);
    while (!Transport.getInstance().hasPath(destinationHash)) {
      await sleep(0.1);
    }
  }

  // Recall the server identity
  const serverIdentity = Identity.recall(destinationHash);

  // Inform the user that we'll begin connecting
  rnsLog("Establishing link with server...");

  // When the server identity is known, we set
  // up a destination
  const serverDestination = new Destination(
    serverIdentity,
    Direction.OUT,
    DestinationType.SINGLE,
    APP_NAME,
    "linkexample"
  );

  // And create a link
  const link = new Link({ destination: serverDestination });

  // We set a callback that will get executed
  // every time a packet is received over the
  // link
  link.setPacketCallback(clientPacketReceived);

  // We'll also set up functions to inform the
  // user when the link is established or closed
  link.setLinkEstablishedCallback(linkEstablished);
  link.setLinkClosedCallback(linkClosed);

  // Everything is set up, so let's enter a loop
  // for the user to interact with the example
  await clientLoop();
}

async function clientLoop(): Promise<void> {
  // Wait for the link to become active
  while (!serverLink) {
    await sleep(0.1);
  }

  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
    prompt: '> '
  });

  rl.prompt();

  rl.on('line', async (text: string) => {
    try {
      // Check if we should quit the example
      if (text === "quit" || text === "q" || text === "exit") {
        serverLink!.teardownLink();
        process.exit(0);
      }

      // If not, send the entered text over the link
      if (text !== "") {
        const data = Buffer.from(text, "utf-8");
        if (data.length <= Packet.ENCRYPTED_MDU) {
          await new Packet(serverLink!, data).send();
        } else {
          rnsLog(
            `Cannot send this packet, the data size of ${data.length} bytes exceeds the link packet MDU of ${Packet.ENCRYPTED_MDU} bytes`
          );
        }
      }
    } catch (e) {
      rnsLog(`Error while sending data over the link: ${(e as Error).message}`);
      process.exit(1);
    }
    
    rl.prompt();
  });
}

// This function is called when a link
// has been established with the server
function linkEstablished(link: Link): void {
  // We store a reference to the link
  // instance for later use
  serverLink = link;

  // Inform the user that the server is
  // connected
  rnsLog("Link established with server, enter some text to send, or \"quit\" to quit");
}

// When a link is closed, we'll inform the
// user, and exit the program
function linkClosed(link: Link): void {
  if (link.teardownReason === Reason.TIMEOUT) {
    rnsLog("The link timed out, exiting now");
  } else if (link.teardownReason === Reason.DESTINATION_CLOSED) {
    rnsLog("The link was closed by the server, exiting now");
  } else {
    rnsLog("Link closed, exiting now");
  }
  
  setTimeout(() => process.exit(0), 1500);
}

// When a packet is received over the link, we
// simply print out the data.
function clientPacketReceived(message: Buffer, packet: Packet): void {
  const text = message.toString("utf-8");
  rnsLog(`Received data on the link: ${text}`);
  process.stdout.write("> ");
}

// Link teardown reasons (from Link.ts)
enum Reason {
  TIMEOUT = 0x01,
  INITIATOR_CLOSED = 0x02,
  DESTINATION_CLOSED = 0x03,
}

/**
 * Program Startup
 * 
 * This part of the program runs at startup,
 * and parses input of from the user, and then
 * starts up the desired program mode.
 */
async function main(): Promise<void> {
  try {
    const args = process.argv.slice(2);
    let configPath: string | undefined;
    let isServer = false;
    let destination: string | undefined;

    // Simple argument parsing
    for (let i = 0; i < args.length; i++) {
      if (args[i] === '--config' || args[i] === '-c') {
        configPath = args[i + 1];
        i++;
      } else if (args[i] === '--server' || args[i] === '-s') {
        isServer = true;
      } else if (!args[i].startsWith('-')) {
        destination = args[i];
      }
    }

    if (isServer) {
      await server(configPath);
    } else {
      if (!destination) {
        console.log("");
        console.log("Usage: Link.ts [--config PATH] DESTINATION_HASH");
        console.log("       Link.ts --server [--config PATH]");
        console.log("");
        process.exit(0);
      } else {
        await client(destination, configPath);
      }
    }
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
