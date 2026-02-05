/**
 * Reticulum Request Example
 * 
 * This RNS example demonstrates how to perform requests
 * and receive responses over a link.
 */

import * as fs from 'fs';
import * as readline from 'readline';
import { Reticulum } from '../Reticulum';
import { Identity } from '../Identity';
import { Destination, DestinationType, Direction, RequestAllow } from '../Destination';
import { Link, RequestReceipt, Reason } from '../Link';
import { Transport } from '../Transport';
import { rnsLog, prettyHexrep, setLogdest, LogDestination } from '../RNS';
import { TRUNCATED_HASH_BYTES } from '../Cryptography';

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

function randomTextGenerator(
  path: string,
  data: Buffer | string | undefined,
  requestId: Buffer,
  linkId: Buffer,
  remoteIdentity: Identity | undefined,
  requestedAt: number
): string {
  rnsLog(`Generating response to request ${prettyHexrep(requestId)} on link ${prettyHexrep(linkId)}`);
  const texts = [
    "They looked up",
    "On each full moon",
    "Becky was upset",
    "I'll stay away from it",
    "The pet shop stocks everything"
  ];
  return texts[Math.floor(Math.random() * texts.length)];
}

// This initialisation is executed when the users chooses
// to run as a server
async function server(configPath?: string): Promise<void> {
  // Ensure logs go to stdout
  setLogdest(LogDestination.LOG_STDOUT);
  
  // We must first initialise Reticulum
  const reticulum = await Reticulum.create({ configdir: configPath || 'tmp/', alternateConfig: 'test_config' });
  console.log(`Reticulum initialized with config directory: ${Reticulum.configdir || "default"}`);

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
    "requestexample"
  );

  // We configure a function that will get called every time
  // a new client creates a link to this destination.
  serverDestination.setLinkEstablishedCallback(clientConnected);

  // We register a request handler for handling incoming
  // requests over any established links.
  serverDestination.registerRequestHandler(
    "/random/text",
    randomTextGenerator,
    RequestAllow.ALL
  );

  // Everything's ready!
  // Let's Wait for client requests or user input
  await serverLoop(serverDestination);
}

async function serverLoop(destination: Destination): Promise<void> {
  // Let the user know that everything is ready
  rnsLog(
    `Request example ${prettyHexrep(destination.hash)} running, waiting for a connection.`
  );

  rnsLog("Hit enter to manually send an announce (Ctrl-C to quit)");

  // We enter a loop that runs until the users exits.
  // If the user hits enter, we will announce our server
  // destination on the network, which will let clients
  // know how to create messages directed towards it.
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
    terminal: false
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
  latestClientLink = link;
}

function clientDisconnected(link: Link): void {
  rnsLog("Client disconnected");
}

//////////////////////////////////////////////////////////////
//// Client Part /////////////////////////////////////////////
//////////////////////////////////////////////////////////////

// A reference to the server link
let serverLink: Link | undefined;

// This initialisation is executed when the users chooses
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
  const reticulum = await Reticulum.create({ configdir: configPath || 'tmp/', alternateConfig: 'test_config' });

  // Check if we know a path to the destination
  if (!Transport.getInstance().hasPath(destinationHash)) {
    rnsLog("Destination is not yet known. Requesting path and waiting for announce to arrive...");
    Transport.getInstance().requestPath(destinationHash);
    while (!Transport.getInstance().hasPath(destinationHash)) {
      await new Promise(resolve => setTimeout(resolve, 100));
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
    "requestexample"
  );

  // And create a link
  const link = new Link({
    destination: serverDestination,
    establishedCallback: linkEstablished,
    closedCallback: linkClosed
  });

  // Wait for the link to become active before accepting user input
  while (!serverLink) {
    await new Promise(resolve => setTimeout(resolve, 100));
  }

  // Set up readline interface for user input
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
  });

  // Handle each line of user input
  for await (const text of rl) {
    try {
      // Check if we should quit the example
      if (text === "quit" || text === "q" || text === "exit") {
        serverLink?.teardownLink();
        break;
      }

      // Send request to server
      await serverLink?.request(
        "/random/text",
        undefined,
        gotResponse,
        requestFailed
      );

    } catch (error) {
      rnsLog(`Error while sending request over the link: ${(error as Error).message}`);
      serverLink?.teardownLink();
      break;
    }
  }
}

function gotResponse(requestReceipt: RequestReceipt): void {
  const requestId = requestReceipt.requestId;
  const response = requestReceipt.response;

  rnsLog(`Got response for request ${requestId ? prettyHexrep(requestId) : 'unknown'}: ${response}`);
}

function requestReceived(requestReceipt: RequestReceipt): void {
  rnsLog(`The request ${requestReceipt.requestId ? prettyHexrep(requestReceipt.requestId) : 'unknown'} was received by the remote peer.`);
}

function requestFailed(requestReceipt: RequestReceipt): void {
  rnsLog(`The request ${requestReceipt.requestId ? prettyHexrep(requestReceipt.requestId) : 'unknown'} failed.`);
}

// This function is called when a link
// has been established with the server
function linkEstablished(link: Link): void {
  // We store a reference to the link
  // instance for later use
  serverLink = link;

  // Inform the user that the server is
  // connected
  rnsLog('Link established with server, hit enter to perform a request, or type in "quit" to quit');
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
async function main() {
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
    } else if (!destination) {
      destination = args[i];
    }
  }

  if (isServer) {
    await server(configPath);
  } else {
    if (!destination) {
      console.log("");
      console.log("Simple request/response example");
      console.log("");
      console.log("Usage:");
      console.log("  Server mode: node Request.js -s [--config PATH]");
      console.log("  Client mode: node Request.js DESTINATION [--config PATH]");
      console.log("");
      console.log("Options:");
      console.log("  -s, --server              Wait for incoming requests from clients");
      console.log("  --config PATH             Path to alternative Reticulum config directory");
      console.log("  DESTINATION               Hexadecimal hash of the server destination");
      console.log("");
      process.exit(0);
    } else {
      await client(destination, configPath);
    }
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
