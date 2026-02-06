/**
 * Reticulum Echo Example
 * 
 * This RNS example demonstrates a simple client/server
 * echo utility. A client can send an echo request to the
 * server, and the server will respond by proving receipt
 * of the packet.
 */

import * as fs from 'fs';
import * as path from 'path';
import { Reticulum } from '../Reticulum';
import { Identity } from '../Identity';
import { Destination, Direction, DestinationType, Prove } from '../Destination';
import { Transport } from '../Transport';
import { Packet, PacketReceipt, PacketReceiptStatus } from '../Packet';
import { rnsLog, LogLevel, prettyHexrep, setLoglevel, LogDestination, setLogdest } from '../RNS';
import * as readline from 'readline';
import { TRUNCATED_HASH_BYTES, getRandomHash } from '../Cryptography';
import { CONFIGDIR, CONFIGFILE } from "./setup";

// Let's define an app name. We'll use this for all
// destinations we create. Since this echo example
// is part of a range of example utilities, we'll put
// them all within the app namespace "example"
const APP_NAME = "example";
const TESTIDFILE = `${CONFIGDIR}\\example_echo_server.id`;
// Global reference to reticulum instance
let reticulumInstance: Reticulum;
import * as LOCAL from './setup';

/**
 * Server Part
 * 
 * This initialisation is executed when the user chooses
 * to run as a server
 */
async function server(configPath?: string): Promise<void> {
  // Ensure logs go to stdout
  setLogdest(LogDestination.LOG_STDOUT);
  
  // We must first initialise Reticulum
  reticulumInstance = await Reticulum.create({ configdir: LOCAL.CONFIGDIR, alternateConfig: LOCAL.CONFIGFILE });
  const idpath = 'tmp/test_identity';
  
  // Load or create shared identity for our echo server
  let serverIdentity: Identity;
  if (fs.existsSync(idpath)) {
    serverIdentity = Identity.fromFile(idpath) ?? new Identity();
    rnsLog(`Loaded shared identity from ${idpath}`);
  } else {
    serverIdentity = new Identity();
    serverIdentity.toFile(idpath);
    rnsLog(`Created new shared identity at ${idpath}`);
  }
  
  rnsLog(`[DEBUG] Server identity hash: ${prettyHexrep(serverIdentity.hash!)}`);
  rnsLog(`[DEBUG] Server identity pubkey length: ${serverIdentity.getPublicKey().length}`);

  // We create a destination that clients can query. We want
  // to be able to verify echo replies to our clients, so we
  // create a "single" destination that can receive encrypted
  // messages. This way the client can send a request and be
  // certain that no-one else than this destination was able
  // to read it.
  const echoDestination = new Destination(
    serverIdentity,
    Direction.IN,
    DestinationType.SINGLE,
    APP_NAME,
    "echo",
    "request"
  );
  
  rnsLog(`[DEBUG] Server destination hash: ${prettyHexrep(echoDestination.hash)}`);

  // We configure the destination to automatically prove all
  // packets addressed to it. By doing this, RNS will automatically
  // generate a proof for each incoming packet and transmit it
  // back to the sender of that packet.
  echoDestination.setProofStrategy(Prove.ALL);
  
  // Tell the destination which function in our program to
  // run when a packet is received. We do this so we can
  // print a log message when the server receives a request
  echoDestination.setPacketCallback(serverCallback);

  // Everything's ready!
  // Let's Wait for client requests or user input
  await announceLoop(echoDestination);
}

async function announceLoop(destination: Destination): Promise<void> {
  // Let the user know that everything is ready
  console.log(
    `Echo server ${prettyHexrep(destination.hash)} running, hit enter to manually send an announce (Ctrl-C to quit)`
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
    console.log(`Sent announce from ${prettyHexrep(destination.hash)}`);
  }
}

function serverCallback(message: Buffer, packet: Packet): void {
  // Tell the user that we received an echo request, and
  // that we are going to send a reply to the requester.
  // Sending the proof is handled automatically, since we
  // set up the destination to prove all incoming packets.

  console.log("Echo request received");
  let receptionStats = "";
  
  if (reticulumInstance.isConnectedToSharedInstance) {
    const receptionRssi = reticulumInstance.getPacketRssi?.(packet.packetHash!);
    const receptionSnr = reticulumInstance.getPacketSnr?.(packet.packetHash!);

    if (receptionRssi !== undefined) {
      receptionStats += ` [RSSI ${receptionRssi} dBm]`;
    }
    
    if (receptionSnr !== undefined) {
      receptionStats += ` [SNR ${receptionSnr} dBm]`;
    }
  } else {
    if (packet.rssi !== undefined) {
      receptionStats += ` [RSSI ${packet.rssi} dBm]`;
    }
    
    if (packet.snr !== undefined) {
      receptionStats += ` [SNR ${packet.snr} dB]`;
    }
  }

  console.log(`Received packet from echo client, proof sent${receptionStats}`);
}

/**
 * Client Part
 * 
 * This initialisation is executed when the user chooses
 * to run as a client
 */
async function client(destinationHexhash: string, configPath?: string, timeout?: number): Promise<void> {
  // Ensure logs go to stdout
  setLogdest(LogDestination.LOG_STDOUT);
  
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
    rnsLog("Invalid destination entered. Check your input!", LogLevel.ERROR);
    rnsLog((e as Error).message, LogLevel.ERROR);
    process.exit(0);
  }

  // We must first initialise Reticulum
  reticulumInstance = await Reticulum.create({ configdir: configPath || 'tmp/', alternateConfig: CONFIGFILE });

  // We override the loglevel to provide feedback when
  // an announce is received
  if (LogLevel.INFO > LogLevel.NOTICE) {
    setLoglevel(LogLevel.DEBUG);
  }

  // Tell the user that the client is ready!
  rnsLog(
    `Echo client ready, hit enter to send echo request to ${destinationHexhash} (Ctrl-C to quit)`
  );

  // We enter a loop that runs until the user exits.
  // If the user hits enter, we will try to send an
  // echo request to the destination specified on the
  // command line.
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
  });

  for await (const line of rl) {
    // Let's first check if RNS knows a path to the destination.
    // If it does, we'll load the server identity and create a packet
    if (Transport.getInstance().hasPath(destinationHash)) {
      // To address the server, we need to know its public
      // key, so we check if Reticulum knows this destination.
      // This is done by calling the "recall" method of the
      // Identity module. If the destination is known, it will
      // return an Identity instance that can be used in
      // outgoing destinations.
      const serverIdentity = Identity.recall(destinationHash);
      
      rnsLog(`[DEBUG] Recalled identity hash: ${prettyHexrep(serverIdentity?.hash || Buffer.alloc(0))}`);
      rnsLog(`[DEBUG] Recalled identity pubkey length: ${serverIdentity?.getPublicKey().length || 0}`);
      rnsLog(`[DEBUG] Recalled identity pubkey: ${prettyHexrep(serverIdentity?.getPublicKey() || Buffer.alloc(0))}`);
      rnsLog(`[DEBUG] Target destination hash: ${prettyHexrep(destinationHash)}`);

      // We got the correct identity instance from the
      // recall method, so let's create an outgoing
      // destination. We use the naming convention:
      // example.echo.request
      // This matches the naming we specified in the
      // server part of the code.
      const requestDestination = new Destination(
        serverIdentity,
        Direction.OUT,
        DestinationType.SINGLE,
        APP_NAME,
        "echo",
        "request"
      );
      
      rnsLog(`[DEBUG] Created destination hash: ${prettyHexrep(requestDestination.hash)}`);
      rnsLog(`[DEBUG] Destination name: ${requestDestination.name}`);

      // The destination is ready, so let's create a packet.
      // We set the destination to the request_destination
      // that was just created, and the only data we add
      // is a random hash.
      const echoRequest = new Packet(requestDestination, getRandomHash());

      // Send the packet! If the packet is successfully
      // sent, it will return a PacketReceipt instance.
      const packetReceipt = await echoRequest.send() as PacketReceipt;

      // If the user specified a timeout, we set this
      // timeout on the packet receipt, and configure
      // a callback function, that will get called if
      // the packet times out.
      if (timeout !== undefined) {
        packetReceipt.setTimeout(timeout);
        packetReceipt.setTimeoutCallback(packetTimedOut);
      }

      // We can then set a delivery callback on the receipt.
      // This will get automatically called when a proof for
      // this specific packet is received from the destination.
      packetReceipt.setDeliveryCallback(packetDelivered);

      // Tell the user that the echo request was sent
      rnsLog(`Sent echo request to ${prettyHexrep(requestDestination.hash)}`);
    } else {
      // If we do not know this destination, tell the
      // user to wait for an announce to arrive.
      rnsLog("Destination is not yet known. Requesting path...");
      rnsLog("Hit enter to manually retry once an announce is received.");
      Transport.getInstance().requestPath(destinationHash);
    }
  }
}

// This function is called when our reply destination
// receives a proof packet.
function packetDelivered(receipt: PacketReceipt): void {
  if (receipt.status === PacketReceiptStatus.DELIVERED) {
    const rtt = receipt.getRtt();
    let rttstring: string;
    
    if (rtt >= 1) {
      rttstring = `${rtt.toFixed(3)} seconds`;
    } else {
      rttstring = `${(rtt * 1000).toFixed(3)} milliseconds`;
    }

    let receptionStats = "";
    if (reticulumInstance.isConnectedToSharedInstance) {
      const receptionRssi = receipt.proofPacket && reticulumInstance.getPacketRssi?.(receipt.proofPacket.packetHash!);
      const receptionSnr = receipt.proofPacket && reticulumInstance.getPacketSnr?.(receipt.proofPacket.packetHash!);

      if (receptionRssi !== undefined) {
        receptionStats += ` [RSSI ${receptionRssi} dBm]`;
      }
      
      if (receptionSnr !== undefined) {
        receptionStats += ` [SNR ${receptionSnr} dB]`;
      }
    } else {
      if (receipt.proofPacket) {
        if (receipt.proofPacket.rssi !== undefined) {
          receptionStats += ` [RSSI ${receipt.proofPacket.rssi} dBm]`;
        }
        
        if (receipt.proofPacket.snr !== undefined) {
          receptionStats += ` [SNR ${receipt.proofPacket.snr} dB]`;
        }
      }
    }

    rnsLog(
      `Valid reply received from ${prettyHexrep(receipt.destination.hash)}, round-trip time is ${rttstring}${receptionStats}`
    );
  }
}

// This function is called if a packet times out.
function packetTimedOut(receipt: PacketReceipt): void {
  if (receipt.status === PacketReceiptStatus.FAILED) {
    rnsLog(`Packet ${prettyHexrep(receipt.hash)} timed out`);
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
    let isServer = false;
    let timeout: number | undefined;
    let destination: string | undefined;

    // Simple argument parsing
    for (let i = 0; i < args.length; i++) {
      if (args[i] === '--config' || args[i] === '-c') {
        configPath = args[i + 1];
        i++;
      } else if (args[i] === '--server' || args[i] === '-s') {
        isServer = true;
      } else if (args[i] === '--timeout' || args[i] === '-t') {
        timeout = parseFloat(args[i + 1]);
        i++;
      } else if (!args[i].startsWith('-')) {
        destination = args[i];
      }
    }

    if (isServer) {
      await server(configPath);
    } else {
      if (!destination) {
        console.log("");
        console.log("Usage: Echo.ts [--config PATH] [--timeout SECONDS] DESTINATION_HASH");
        console.log("       Echo.ts --server [--config PATH]");
        console.log("");
        process.exit(0);
      } else {
        await client(destination, configPath, timeout);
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
