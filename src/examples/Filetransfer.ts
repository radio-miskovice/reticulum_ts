/**
 * Reticulum Filetransfer Example
 * 
 * This RNS example demonstrates a simple filetransfer
 * server and client program. The server will serve a
 * directory of files, and the clients can list and
 * download files from the server.
 * 
 * Please note that using RNS Resources for large file
 * transfers is not recommended, since compression,
 * encryption and hashmap sequencing can take a long time
 * on systems with slow CPUs, which will probably result
 * in the client timing out before the resource sender
 * can complete preparing the resource.
 */

import * as fs from 'fs';
import * as path from 'path';
import * as readline from 'readline';
import { encode, decode } from 'msgpack-buffer';
import { Reticulum } from '../Reticulum';
import { Identity } from '../Identity';
import { Destination, Direction, DestinationType, Prove } from '../Destination';
import { Transport } from '../Transport';
import { Link, Reason, ResourceAccept } from '../Link';
import { Resource, ResourceStatus } from '../Resource';
import { Packet, PacketType, PacketReceipt } from '../Packet';
import { rnsLog, prettyHexrep, setLogdest, LogDestination, sleep } from '../RNS';
import { TRUNCATED_HASH_BYTES } from '../Cryptography';
import * as LOCAL from './setup';

// Let's define an app name. We'll use this for all
// destinations we create. Since this echo example
// is part of a range of example utilities, we'll put
// them all within the app namespace "example_utilities"
const APP_NAME = "example_utilities";

// We'll also define a default timeout, in seconds
const APP_TIMEOUT = 45.0;

//////////////////////////////////////////////////////////////
//// Server Part /////////////////////////////////////////////
//////////////////////////////////////////////////////////////

let servePath: string;

// This initialisation is executed when the user chooses
// to run as a server
async function server(configPath?: string, dirPath?: string): Promise<void> {
  // Ensure logs go to stdout
  setLogdest(LogDestination.LOG_STDOUT);

  // We must first initialise Reticulum
  const reticulum = await Reticulum.create(LOCAL.getConfigOptions());

  // Randomly create a new identity for our file server
  const serverIdentity = LOCAL.getTestIdentity();

  servePath = dirPath!;

  // We create a destination that clients can connect to. We
  // want clients to create links to this destination, so we
  // need to create a "single" destination type.
  const serverDestination = new Destination(
    serverIdentity,
    Direction.IN,
    DestinationType.SINGLE,
    APP_NAME,
    "filetransfer",
    "server"
  );

  // We configure a function that will get called every time
  // a new client creates a link to this destination.
  serverDestination.setLinkEstablishedCallback(clientConnected);

  // Everything's ready!
  // Let's Wait for client requests or user input
  await announceLoop(serverDestination);
}

async function announceLoop(destination: Destination): Promise<void> {
  // Let the user know that everything is ready
  rnsLog(`File server ${prettyHexrep(destination.hash)} running`);
  rnsLog("Hit enter to manually send an announce (Ctrl-C to quit)");

  // We enter a loop that runs until the user exits.
  // If the user hits enter, we will announce our server
  // destination on the network, which will let clients
  // know how to create messages directed towards it.
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
  });

  rl.on('close', () => {
    rnsLog("File server shutting down...");
    Reticulum.exit(0);
  });

  for await (const line of rl) {
    destination.announce();
    rnsLog(`Sent announce from ${prettyHexrep(destination.hash)}`);
  }
}

// Here's a convenience function for listing all files
// in our served directory
function listFiles(): string[] {
  // We add all entries from the directory that are
  // actual files, and do not start with "."
  return fs.readdirSync(servePath).filter(file => {
    const fullPath = path.join(servePath, file);
    return fs.statSync(fullPath).isFile() && !file.startsWith(".");
  });
}

// When a client establishes a link to our server
// destination, this function will be called with
// a reference to the link. We then send the client
// a list of files hosted on the server.
function clientConnected(link: Link): void {
  // Check if the served directory still exists
  if (fs.existsSync(servePath) && fs.statSync(servePath).isDirectory()) {
    rnsLog("Client connected, sending file list...");

    link.setLinkClosedCallback(clientDisconnected);

    // We pack a list of files for sending in a packet
    const data = encode(listFiles());

    // Check the size of the packed data
    if (data.length <= link.mdu) {
      // If it fits in one packet, we will just
      // send it as a single packet over the link.
      const listPacket = new Packet(link, data);
      listPacket.send().then(receipt => {
        if (receipt && receipt instanceof PacketReceipt) {
          receipt.setTimeout(APP_TIMEOUT);
          receipt.setDeliveryCallback(listDelivered);
          receipt.setTimeoutCallback(listTimeout);
        }
      }).catch(e => {
        rnsLog(`Error sending file list: ${(e as Error).message}`);
      });
    } else {
      rnsLog("Too many files in served directory!");
      rnsLog("You should implement a function to split the filelist over multiple packets.");
      rnsLog("Hint: The client already supports it :)");
    }

    // After this, we're just going to keep the link
    // open until the client requests a file. We'll
    // configure a function that gets called when
    // the client sends a packet with a file request.
    link.setPacketCallback(clientRequest);
  } else {
    rnsLog("Client connected, but served path no longer exists!");
    link.teardownLink();
  }
}

function clientDisconnected(link: Link): void {
  rnsLog("Client disconnected");
}

function clientRequest(message: Buffer, packet: Packet): void {
  let filename: string | undefined;

  try {
    filename = message.toString("utf-8");
  } catch (e) {
    filename = undefined;
  }

  if (filename && listFiles().includes(filename)) {
    try {
      // If we have the requested file, we'll
      // read it and pack it as a resource
      rnsLog(`Client requested "${filename}"`);
      const fileStream = fs.createReadStream(
        path.join(servePath, filename)
      );

      const link = packet.getLinkReference();
      if (!link) {
        rnsLog("No link reference on packet, cannot send resource");
        return;
      }

      const fileResource = new Resource(
        fileStream,
        link,
        { callback: resourceSendingConcluded }
      );

      (fileResource as any).filename = filename;
    } catch (e) {
      // If something went wrong, we close the link
      rnsLog(`Error while reading file "${filename}"`);
      const link = packet.getLinkReference();
      if (link) link.teardownLink();
      throw e;
    }
  } else {
    // If we don't have it, we close the link
    rnsLog("Client requested an unknown file");
    const link = packet.getLinkReference();
    if (link) link.teardownLink();
  }
}

// This function is called on the server when a
// resource transfer concludes.
function resourceSendingConcluded(resource: Resource): void {
  const name = (resource as any).filename || "resource";

  if (resource.status === ResourceStatus.COMPLETE) {
    rnsLog(`Done sending "${name}" to client`);
  } else if (resource.status === ResourceStatus.FAILED) {
    rnsLog(`Sending "${name}" to client failed`);
  }
}

function listDelivered(receipt: PacketReceipt): void {
  rnsLog("The file list was received by the client");
}

function listTimeout(receipt: PacketReceipt): void {
  rnsLog("Sending list to client timed out, closing this link");
}

//////////////////////////////////////////////////////////////
//// Client Part /////////////////////////////////////////////
//////////////////////////////////////////////////////////////

// We store a global list of files available on the server
let serverFiles: string[] = [];

// A reference to the server link
let serverLink: Link | undefined;

// And a reference to the current download
let currentDownload: Resource | undefined;
let currentFilename: string | undefined;

// Variables to store download statistics
let downloadStarted = 0;
let downloadFinished = 0;
let downloadTime = 0;
let transferSize = 0;
let fileSize = 0;

// Menu mode state
let menuMode: string | undefined;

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
  } catch (e) {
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
    "filetransfer",
    "server"
  );

  // We also want to automatically prove incoming packets
  serverDestination.setProofStrategy(Prove.ALL);

  // And create a link
  const link = new Link({
    destination: serverDestination,
    establishedCallback: linkEstablished,
    closedCallback: linkClosed
  });

  // We expect any normal data packets on the link
  // to contain a list of served files, so we set
  // a callback accordingly
  link.setPacketCallback(filelistReceived);

  // And set the link to automatically begin
  // downloading advertised resources
  link.setResourceStrategy(ResourceAccept.ALL);
  link.setResourceStartedCallback(downloadBegan);
  link.setResourceConcludedCallback(downloadConcluded);

  await menu();
}

// Requests the specified file from the server
function download(filename: string): void {
  currentFilename = filename;
  downloadStarted = 0;
  transferSize = 0;

  // We just create a packet containing the
  // requested filename, and send it down the
  // link. We also specify we don't need a
  // packet receipt.
  const requestPacket = new Packet(
    serverLink!,
    Buffer.from(filename, "utf-8"),
    PacketType.DATA,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    false  // create_receipt = false
  );
  requestPacket.send().catch(e => {
    rnsLog(`Error sending file request: ${(e as Error).message}`);
  });

  console.log("");
  console.log(`Requested "${filename}" from server, waiting for download to begin...`);
  menuMode = "download_started";
}

// This function runs a simple menu for the user
// to select which files to download, or quit
async function menu(): Promise<void> {
  // Wait until we have a filelist
  while (serverFiles.length === 0) {
    await sleep(0.1);
  }
  rnsLog("Ready!");
  await sleep(0.5);

  menuMode = "main";
  let shouldQuit = false;

  while (!shouldQuit) {
    await printMenu();

    while (menuMode !== "main") {
      await sleep(0.25);
    }

    const userInput = await getUserInput();

    if (userInput === "q" || userInput === "quit" || userInput === "exit") {
      shouldQuit = true;
      console.log("");
    } else {
      if (serverFiles.includes(userInput)) {
        download(userInput);
      } else {
        try {
          const idx = parseInt(userInput, 10);
          if (idx >= 0 && idx < serverFiles.length) {
            download(serverFiles[idx]);
          }
        } catch {
          // Ignore invalid input
        }
      }
    }
  }

  if (shouldQuit) {
    serverLink?.teardownLink();
  }
}

function getUserInput(): Promise<string> {
  return new Promise(resolve => {
    let resolved = false;
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout
    });
    rl.once('line', (line) => {
      resolved = true;
      rl.close();
      resolve(line.trim());
    });
    rl.once('close', () => {
      if (!resolved) {
        resolve("q");
      }
    });
  });
}

// Prints out menus or screens for the
// various states of the client program.
async function printMenu(): Promise<void> {
  if (menuMode === "main") {
    clearScreen();
    printFilelist();
    console.log("");
    console.log("Select a file to download by entering name or number, or q to quit");
    process.stdout.write("> ");
  } else if (menuMode === "download_started") {
    const downloadBeganAt = Date.now() / 1000;
    while (menuMode === "download_started") {
      await sleep(0.1);
      if (Date.now() / 1000 > downloadBeganAt + APP_TIMEOUT) {
        console.log("The download timed out");
        await sleep(1);
        serverLink?.teardownLink();
      }
    }
  }

  if (menuMode === "downloading") {
    console.log("Download started");
    console.log("");
    while (menuMode === "downloading") {
      if (currentDownload) {
        const percent = Math.round(currentDownload.getProgress() * 1000) / 10;
        process.stdout.write(`\rProgress: ${percent} %   `);
      }
      await sleep(0.1);
    }
  }

  if (menuMode === "save_error") {
    process.stdout.write(`\rProgress: 100.0 %   `);
    console.log("");
    console.log("Could not write downloaded file to disk");
    if (currentDownload) {
      currentDownload.status = ResourceStatus.FAILED;
    }
    menuMode = "download_concluded";
  }

  if (menuMode === "download_concluded") {
    if (currentDownload?.status === ResourceStatus.COMPLETE) {
      process.stdout.write(`\rProgress: 100.0 %   `);

      // Print statistics
      const hours = Math.floor(downloadTime / 3600);
      const rem = downloadTime % 3600;
      const minutes = Math.floor(rem / 60);
      const seconds = rem % 60;
      const timestring = `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${seconds.toFixed(2).padStart(5, '0')}`;

      console.log("");
      console.log("");
      console.log("--- Statistics -----");
      console.log(`\tTime taken       : ${timestring}`);
      console.log(`\tFile size        : ${sizeStr(fileSize)}`);
      console.log(`\tData transferred : ${sizeStr(transferSize)}`);
      console.log(`\tEffective rate   : ${sizeStr(fileSize / downloadTime, 'b')}/s`);
      console.log(`\tTransfer rate    : ${sizeStr(transferSize / downloadTime, 'b')}/s`);
      console.log("");
      console.log("The download completed! Press enter to return to the menu.");
      console.log("");
      await getUserInput();
    } else {
      console.log("");
      console.log("The download failed! Press enter to return to the menu.");
      await getUserInput();
    }

    currentDownload = undefined;
    menuMode = "main";
    await printMenu();
  }
}

// This function prints out a list of files
// on the connected server.
function printFilelist(): void {
  console.log("Files on server:");
  serverFiles.forEach((file, index) => {
    console.log(`\t(${index})\t${file}`);
  });
}

function filelistReceived(filelistData: Buffer, packet: Packet): void {
  try {
    // Unpack the list and extend our
    // local list of available files
    const filelist = decode(filelistData) as string[];
    for (const file of filelist) {
      if (!serverFiles.includes(file)) {
        serverFiles.push(file);
      }
    }

    // If the menu is already visible,
    // we'll update it with what was
    // just received
    if (menuMode === "main") {
      printMenu();
    }
  } catch {
    rnsLog("Invalid file list data received, closing link");
    const link = packet.getLinkReference();
    if (link) link.teardownLink();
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
  rnsLog("Link established with server");
  rnsLog("Waiting for filelist...");

  // And set up a small job to check for
  // a potential timeout in receiving the
  // file list
  filelistTimeoutJob();
}

// This job just sleeps for the specified
// time, and then checks if the file list
// was received. If not, the program will
// exit.
function filelistTimeoutJob(): void {
  setTimeout(() => {
    if (serverFiles.length === 0) {
      rnsLog("Timed out waiting for filelist, exiting");
      process.exit(0);
    }
  }, APP_TIMEOUT * 1000);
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

// When RNS detects that the download has
// started, we'll update our menu state
// so the user can be shown a progress of
// the download.
function downloadBegan(resource: Resource): void {
  currentDownload = resource;

  if (downloadStarted === 0) {
    downloadStarted = Date.now() / 1000;
  }

  transferSize += resource.size ?? 0;
  fileSize = resource.totalSize ?? 0;

  menuMode = "downloading";
}

// When the download concludes, successfully
// or not, we'll update our menu state and 
// inform the user about how it all went.
function downloadConcluded(resource: Resource): void {
  downloadFinished = Date.now() / 1000;
  downloadTime = downloadFinished - downloadStarted;

  let savedFilename = currentFilename!;

  if (resource.status === ResourceStatus.COMPLETE) {
    let counter = 0;
    while (fs.existsSync(savedFilename)) {
      counter += 1;
      savedFilename = `${currentFilename}.${counter}`;
    }

    try {
      // Move the resource storage file to the desired location
      if (resource.storagepath && fs.existsSync(resource.storagepath)) {
        fs.renameSync(resource.storagepath, savedFilename);
      } else {
        throw new Error("No resource data file available");
      }
      menuMode = "download_concluded";
    } catch {
      menuMode = "save_error";
    }
  } else {
    menuMode = "download_concluded";
  }
}

// A convenience function for printing a human-
// readable file size
function sizeStr(num: number, suffix: string = 'B'): string {
  let units: string[];
  let lastUnit: string;

  if (suffix === 'b') {
    num *= 8;
    units = ['', 'K', 'M', 'G', 'T', 'P', 'E', 'Z'];
    lastUnit = 'Y';
  } else {
    units = ['', 'Ki', 'Mi', 'Gi', 'Ti', 'Pi', 'Ei', 'Zi'];
    lastUnit = 'Yi';
  }

  for (const unit of units) {
    if (Math.abs(num) < 1024.0) {
      return `${num.toFixed(2)} ${unit}${suffix}`;
    }
    num /= 1024.0;
  }
  return `${num.toFixed(2)} ${lastUnit}${suffix}`;
}

// A convenience function for clearing the screen
function clearScreen(): void {
  if (process.platform === 'win32') {
    process.stdout.write('\x1Bc');
  } else {
    process.stdout.write('\x1B[2J\x1B[0f');
  }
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

    let serveDir: string | undefined;
    let configPath: string | undefined;
    let destination: string | undefined;

    // Parse command line arguments
    for (let i = 0; i < args.length; i++) {
      if (args[i] === '-s' || args[i] === '--serve') {
        serveDir = args[++i];
      } else if (args[i] === '--config') {
        configPath = args[++i];
      } else if (!args[i].startsWith('-')) {
        destination = args[i];
      }
    }

    if (serveDir) {
      if (fs.existsSync(serveDir) && fs.statSync(serveDir).isDirectory()) {
        await server(configPath, serveDir);
      } else {
        rnsLog("The specified directory does not exist");
      }
    } else {
      if (!destination) {
        console.log("");
        console.log("Simple file transfer server and client utility");
        console.log("");
        console.log("Usage:");
        console.log("  Server mode: node Filetransfer.js -s <directory> [--config PATH]");
        console.log("  Client mode: node Filetransfer.js <destination> [--config PATH]");
        console.log("");
        console.log("Options:");
        console.log("  -s, --serve <directory>   Serve a directory of files to clients");
        console.log("  --config PATH             Path to alternative Reticulum config directory");
        console.log("  <destination>             Hexadecimal hash of the server destination");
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
