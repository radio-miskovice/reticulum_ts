/**
 * Reticulum Resource Example
 * 
 * This RNS example demonstrates how to transfer a
 * resource over an established link.
 */

import * as crypto from 'crypto';
import * as readline from 'readline';
import { Reticulum } from '../Reticulum';
import { Identity } from '../Identity';
import { Destination, Direction, DestinationType } from '../Destination';
import { Transport } from '../Transport';
import { Link, Reason, ResourceAccept } from '../Link';
import { Resource, ResourceStatus } from '../Resource';
import { rnsLog, prettyHexrep, hexrep, sleep, setLogdest, LogDestination } from '../RNS';
import { TRUNCATED_HASH_BYTES } from '../Cryptography';
import * as LOCAL from './setup';

// Let's define an app name. We'll use this for all
// destinations we create. Since this echo example
// is part of a range of example utilities, we'll put
// them all within the app namespace "example_utilities"
const APP_NAME = "example_utilities";

//////////////////////////////////////////////////////////////
//// Server Part /////////////////////////////////////////////
//////////////////////////////////////////////////////////////

// A reference to the latest client link that connected
let latestClientLink: Link | undefined;

// This initialisation is executed when the user chooses
// to run as a server
async function server(configPath?: string): Promise<void> {
  // Ensure logs go to stdout
  setLogdest(LogDestination.LOG_STDOUT);

  // We must first initialise Reticulum
  const reticulum = await Reticulum.create(LOCAL.getConfigOptions());

  // Randomly create a new identity for our link example
  const serverIdentity = LOCAL.getTestIdentity();

  // We create a destination that clients can connect to. We
  // want clients to create links to this destination, so we
  // need to create a "single" destination type.
  const serverDestination = new Destination(
    serverIdentity,
    Direction.IN,
    DestinationType.SINGLE,
    APP_NAME,
    "resourceexample"
  );

  // We configure a function that will get called every time
  // a new client creates a link to this destination.
  serverDestination.setLinkEstablishedCallback(clientConnected);

  // Everything's ready!
  // Let's wait for client resources or user input
  await serverLoop(serverDestination);
}

async function serverLoop(destination: Destination): Promise<void> {
  // Let the user know that everything is ready
  rnsLog(
    `Resource example ${prettyHexrep(destination.hash)} running, waiting for a connection.`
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

  rl.on('SIGINT', () => {
    Reticulum.exit();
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

  // We configure the link to accept all resources
  // and set a callback for completed resources
  link.setResourceStrategy(ResourceAccept.ALL);
  link.setResourceConcludedCallback(resourceConcluded);

  link.setLinkClosedCallback(clientDisconnected);
  latestClientLink = link;
}

function clientDisconnected(link: Link): void {
  rnsLog("Client disconnected");
}

function resourceConcluded(resource: Resource): void {
  if (resource.status === ResourceStatus.COMPLETE) {
    rnsLog(`Resource ${resource} received`);

    if (resource.metadata) {
      rnsLog(`Metadata: ${JSON.stringify(resource.metadata)}`);
    }

    if (resource.data) {
      const data = resource.data as Buffer;
      rnsLog(`Data length: ${data.length}`);
      rnsLog(`First 32 bytes of data: ${hexrep(data.subarray(0, 32))}`);
    }
  } else {
    rnsLog(`Receiving resource ${resource} failed`);
  }
}

//////////////////////////////////////////////////////////////
//// Client Part /////////////////////////////////////////////
//////////////////////////////////////////////////////////////

// A reference to the server link
let serverLink: Link | undefined;

function randomTextGenerator(): string {
  const texts = [
    "They looked up",
    "On each full moon",
    "Becky was upset",
    "I'll stay away from it",
    "The pet shop stocks everything"
  ];
  return texts[Math.floor(Math.random() * texts.length)];
}

// This initialisation is executed when the user chooses
// to run as a client
async function client(destinationHexhash: string, configPath?: string): Promise<void> {
  // Ensure logs go to stdout
  setLogdest(LogDestination.LOG_STDOUT);

  // We need a binary representation of the destination
  // hash that was entered on the command line
  let destinationHash: Buffer;
  try {
    const destLen = TRUNCATED_HASH_BYTES * 2;
    if (destinationHexhash.length !== destLen) {
      throw new Error(
        `Destination length is invalid, must be ${destLen} hexadecimal characters (${destLen / 2} bytes).`
      );
    }

    destinationHash = Buffer.from(destinationHexhash, "hex");
  } catch (error) {
    rnsLog("Invalid destination entered. Check your input!");
    process.exit(1);
  }

  // We must first initialise Reticulum
  const reticulum = await Reticulum.create(LOCAL.getConfigOptions());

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
  if (!serverIdentity) {
    rnsLog("Could not recall server identity");
    process.exit(1);
  }

  // Inform the user that we'll begin connecting
  rnsLog("Establishing link with server...");

  // When the server identity is known, we set
  // up a destination
  const serverDestination = new Destination(
    serverIdentity,
    Direction.OUT,
    DestinationType.SINGLE,
    APP_NAME,
    "resourceexample"
  );

  // And create a link
  const link = new Link({
    destination: serverDestination,
    establishedCallback: linkEstablished,
    closedCallback: linkClosed
  });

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
    output: process.stdout
  });

  for await (const text of rl) {
    try {
      // Check if we should quit the example
      if (text === "quit" || text === "q" || text === "exit") {
        serverLink?.teardownLink();
        break;
      }

      // Generate 32 megabytes of random data
      const data = crypto.randomBytes(32 * 1024 * 1024);
      rnsLog(`Data length: ${data.length}`);
      rnsLog(`First 32 bytes of data: ${hexrep(data.subarray(0, 32))}`);

      // Generate some metadata
      const metadata = {
        text: randomTextGenerator(),
        numbers: [1, 2, 3, 4],
        blob: crypto.randomBytes(16)
      };

      // Send the resource
      const resource = new Resource(data, serverLink, {
        metadata: metadata,
        callback: resourceConcludedSending,
        autoCompress: false
      });

      // Alternatively, you can stream data
      // directly from an open file descriptor:
      //
      // import * as fs from 'fs';
      // const dataStream = fs.createReadStream("/path/to/file");
      // const resource = new Resource(dataStream, serverLink, {
      //   metadata: metadata,
      //   callback: resourceConcludedSending,
      //   autoCompress: false
      // });

    } catch (error) {
      rnsLog(`Error while sending resource over the link: ${(error as Error).message}`);
      serverLink?.teardownLink();
      break;
    }
  }
}

function resourceConcludedSending(resource: Resource): void {
  if (resource.status === ResourceStatus.COMPLETE) {
    rnsLog(`The resource ${resource} was sent successfully`);
  } else {
    rnsLog(`Sending the resource ${resource} failed`);
  }
}

// This function is called when a link
// has been established with the server
function linkEstablished(link: Link): void {
  // We store a reference to the link
  // instance for later use
  serverLink = link;

  // Inform the user that the server is
  // connected
  rnsLog('Link established with server, hit enter to send a resource, or type in "quit" to quit');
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

  setTimeout(() => {
    process.exit(0);
  }, 1500);
}

//////////////////////////////////////////////////////////////
//// Program Startup /////////////////////////////////////////
//////////////////////////////////////////////////////////////

// This part of the program runs at startup,
// and parses input from the user, and then
// starts up the desired program mode.
async function main(): Promise<void> {
  try {
    const args = process.argv.slice(2);

    let isServer = false;
    let configPath: string | undefined;
    let destination: string | undefined;

    // Parse command line arguments
    for (let i = 0; i < args.length; i++) {
      if (args[i] === '-s' || args[i] === '--server') {
        isServer = true;
      } else if (args[i] === '--config') {
        configPath = args[++i];
      } else if (!args[i].startsWith('-')) {
        destination = args[i];
      }
    }

    if (isServer) {
      await server(configPath);
    } else {
      if (!destination) {
        console.log("");
        console.log("Simple resource transfer example");
        console.log("");
        console.log("Usage:");
        console.log("  Server mode: node Resource.js -s [--config PATH]");
        console.log("  Client mode: node Resource.js DESTINATION [--config PATH]");
        console.log("");
        console.log("Options:");
        console.log("  -s, --server              Wait for incoming resources from clients");
        console.log("  --config PATH             Path to alternative Reticulum config directory");
        console.log("  DESTINATION               Hexadecimal hash of the server destination");
        console.log("");
        process.exit(0);
      } else {
        await client(destination, configPath);
      }
    }
  } catch (e) {
    if (e instanceof Error && e.message.includes('Interrupt')) {
      console.log("");
      process.exit(0);
    }
    throw e;
  }
}

// Handle Ctrl-C gracefully
process.on('SIGINT', () => {
  console.log("");
  process.exit(0);
});

// Run the main function if this is the main module
if (require.main === module) {
  main().catch((error) => {
    console.error("Error:", error);
    process.exit(1);
  });
}

export {};
