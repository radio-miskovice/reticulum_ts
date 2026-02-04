/*
 * Reticulum License
 *
 * Copyright (c) 2016-2025 Mark Qvist
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * - The Software shall not be used in any kind of system which includes amongst
 *   its functions the ability to purposefully do harm to human beings.
 *
 * - The Software shall not be used, directly or indirectly, in the creation of
 *   an artificial intelligence, machine learning or language model training
 *   dataset, including but not limited to any use that contributes to the
 *   training or development of such a model or algorithm.
 *
 * - The above copyright notice and this permission notice shall be included in
 *   all copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */

// TypeScript implementation of I2PInterface.py from Reticulum
// NOTE: I2P tunnel management with async event loop support

import * as net from 'net';
import * as fs from 'fs';
import { Interface, IFMode, HDLC, KISS } from './Interface';
import { TCPConnection, TCPConfig } from './PhysicalConnection';
import { HDLCFraming, KISSFraming } from './middleware';
import { rnsLog, LogLevel, sleep } from '../RNS';
import * as Cryptography from '../Cryptography';
import { Identity } from '../Identity';
import { IFAC_SALT } from '../Constants';
import { ValidatedConfig } from '../ConfigSchema';
import path = require('path');

/**
 * I2P tunnel object structure
 */
interface I2PTunnel {
  socket?: net.Socket;
  server?: net.Server;
}

/**
 * I2P controller for managing anonymous tunnels.
 * 
 * This class manages the I2P network layer, including SAM (Simple Anonymous Messaging)
 * protocol communication, tunnel creation and management, and destination handling for
 * anonymous network connectivity through the I2P network.
 * 
 * Features:
 * - SAM protocol communication for tunnel management
 * - I2P destination creation and configuration
 * - Tunnel status monitoring
 * - Storage path management for I2P configuration
 */
export class I2PController {
  /** Maximum consecutive failures before terminating acceptLoop */
  static readonly MAX_ACCEPT_FAILURES = 50;
  
  /** Path to the RNS storage directory */
  rnsStoragePath: string;
  /** Path to the I2P-specific storage directory */
  storagePath: string;
  /** Whether the controller is currently running */
  running: boolean = false;
  /** Whether the controller is ready to accept connections */
  ready: boolean = false;

  /** Map of active client tunnels (destination -> active status) */
  private clientTunnels: Map<string, boolean> = new Map();
  /** Map of active server tunnels (destination -> active status) */
  private serverTunnels: Map<string, boolean> = new Map();
  /** Map of active i2plib tunnel connections (connectionId -> tunnel object) */
  private i2plibTunnels: Map<string, I2PTunnel> = new Map();
  /** SAM bridge address */
  private samAddress: string = '127.0.0.1';
  /** SAM bridge port */
  private samPort: number = 7656;
  /** Active SAM protocol socket */
  private samSocket?: net.Socket;
  /** Current SAM session identifier */
  private samSessionId?: string;
  /** Current I2P destination address for this session */
  private samDestination?: string;
  /** Current SAM destination keypair with private key (if persistent) */
  private currentSamDestination?: { privateKey: string; publicKey: string };
  /** Consecutive accept loop failures counter */
  private consecutiveAcceptFailures: number = 0;
  /** Transport identity hash for persistent destination path calculation */
  private transportIdentityHash?: Buffer;
  /** Server tunnel retry counter persists across method invocations */
  private serverTunnelRetries: number = 0;

  /**
   * Creates an I2PController instance
   * @param {string} rnsStoragePath Path to RNS storage directory
   * @param {Buffer} [transportIdentityHash] Optional Transport identity hash for persistent destinations
   */
  constructor(rnsStoragePath: string, transportIdentityHash?: Buffer) {
    this.rnsStoragePath = rnsStoragePath;
    this.storagePath = path.join(rnsStoragePath, 'i2p');
    this.transportIdentityHash = transportIdentityHash;
    
    // Create storage directory if it doesn't exist
    if (!fs.existsSync(this.storagePath)) {
      fs.mkdirSync(this.storagePath, { recursive: true });
      rnsLog(`Created I2P storage directory: ${this.storagePath}`, LogLevel.DEBUG);
    }
    
    rnsLog('I2PController initialized', LogLevel.DEBUG);
  }

  /**
   * Starts the I2P controller and initializes SAM connection
   * CHECKED
   * @param {string} [destinationPrivateKey] Optional private key for persistent destination
   * @returns {Promise<void>}
   */
  async start(destinationPrivateKey?: string): Promise<void> {
    try {
      this.running = true;
      
      // Connect to I2P SAM bridge
      rnsLog('Connecting to I2P SAM bridge...', LogLevel.DEBUG);
      await this.connectToSAM();
      
      // Send HELLO command
      await this.samHello();
      
      // Create SAM session
      await this.samSessionCreate(destinationPrivateKey);
      
      this.ready = true;
      rnsLog('I2PController started and SAM session established', LogLevel.INFO);
    } catch (error) {
      this.ready = false;
      this.running = false;
      rnsLog(`Error starting I2PController: ${(error as Error).message}`, LogLevel.ERROR);
      throw error;
    }
  }

  /**
   * Stops the I2P controller and closes all tunnels
   * CHECKED
   * @returns {Promise<void>}
   */
  async stop(): Promise<void> {
    try {
      // Stop all active tunnels
      for (const [dest, tunnel] of this.i2plibTunnels) {
        await this.stopTunnel(tunnel);
      }

      this.clientTunnels.clear();
      this.serverTunnels.clear();
      this.i2plibTunnels.clear();

      // Close SAM connection
      this.closeSAM();

      this.running = false;
      this.ready = false;
      rnsLog('I2PController stopped', LogLevel.DEBUG);
    } catch (error) {
      rnsLog(`Error stopping I2PController: ${(error as Error).message}`, LogLevel.ERROR);
    }
  }

  /**
   * Gets a free local port by binding to port 0 and letting the OS assign one
   * CHECKED
   * @returns {number} An available port number
   */
  getFreePort(): number {
    const server = net.createServer();
    server.listen(0); // Port 0 means OS will assign a free port
    const address = server.address() as net.AddressInfo;
    const port = address.port;
    server.close();
    return port;
  }

  /**
   * Stops a specific tunnel
   * CHECKED
   * @param {I2PTunnel} i2pTunnel The tunnel instance to stop
   * @returns {Promise<void>}
   */
  private async stopTunnel(i2pTunnel: I2PTunnel): Promise<void> {
    try {
      if (i2pTunnel) {
        // Close the tunnel socket
        if (i2pTunnel.socket) {
          i2pTunnel.socket.destroy();
        }
        
        // Close the server if it exists (for client tunnels)
        if (i2pTunnel.server) {
          i2pTunnel.server.close();
        }
      }
    } catch (error) {
      rnsLog(`Error stopping tunnel: ${(error as Error).message}`, LogLevel.ERROR);
    }
  }

  /**
   * Creates and manages a client tunnel to an I2P destination
   * CHECKED
   * @param {I2PInterfacePeer} owner The owning interface peer
   * @param {string} i2pDestination Target I2P destination
   * @returns {Promise<boolean>} Promise that resolves when tunnel is ready
   */
  async clientTunnel(owner: I2PInterfacePeer, i2pDestination: string): Promise<boolean> {
    let server: net.Server | undefined;
    
    try {
      if (!this.ready || !this.samSessionId) {
        rnsLog('I2PController is not ready for client tunnel', LogLevel.ERROR);
        return false;
      }

      this.clientTunnels.set(i2pDestination, false);

      rnsLog(
        `Bringing up I2P tunnel to ${owner}, this may take a while...`,
        LogLevel.INFO
      );

      // Create a new SAM socket for this tunnel
      const tunnelSocket = net.createConnection({
        host: this.samAddress,
        port: this.samPort
      });

      await new Promise<void>((resolve, reject) => {
        tunnelSocket.once('connect', resolve);
        tunnelSocket.once('error', reject);
      });

      // Send STREAM CONNECT command
      const command = `STREAM CONNECT ID=${this.samSessionId} DESTINATION=${i2pDestination} SILENT=false\n`;
      tunnelSocket.write(command);

      // Wait for connection response
      const response = await new Promise<string>((resolve) => {
        tunnelSocket.once('data', (data) => {
          resolve(data.toString().trim());
        });
      });

      if (!response.startsWith('STREAM STATUS')) {
        throw new Error(`SAM STREAM CONNECT failed: ${response}`);
      }

      const resultMatch = response.match(/RESULT=(\w+)/);
      if (resultMatch && resultMatch[1] !== 'OK') {
        throw new Error(`SAM STREAM CONNECT returned: ${resultMatch[1]}`);
      }

      // Create local server that accepts ONE connection and pipes to the I2P tunnel
      let clientSocket: net.Socket | undefined;
      
      server = net.createServer((socket) => {
        // Only accept one connection - close server after first connection
        if (clientSocket) {
          rnsLog('I2P tunnel already has an active connection, rejecting new connection', LogLevel.WARNING);
          socket.destroy();
          return;
        }

        clientSocket = socket;
        rnsLog(`Client connected to I2P tunnel for ${owner}`, LogLevel.VERBOSE);

        // Pipe data bidirectionally between client and I2P tunnel
        socket.pipe(tunnelSocket, { end: false });
        tunnelSocket.pipe(socket, { end: false });

        // Handle client socket errors and cleanup
        socket.on('error', (err) => {
          rnsLog(`Client socket error: ${err.message}`, LogLevel.DEBUG);
          socket.destroy();
        });

        socket.on('close', () => {
          rnsLog(`Client disconnected from I2P tunnel for ${owner}`, LogLevel.VERBOSE);
          clientSocket = undefined;
          // Unpipe to prevent further data flow
          socket.unpipe(tunnelSocket);
          tunnelSocket.unpipe(socket);
        });

        // Handle tunnel socket errors
        tunnelSocket.on('error', (err) => {
          rnsLog(`I2P tunnel socket error: ${err.message}`, LogLevel.ERROR);
          if (clientSocket) {
            clientSocket.destroy();
            clientSocket = undefined;
          }
          tunnelSocket.destroy();
        });

        tunnelSocket.on('close', () => {
          rnsLog(`I2P tunnel socket closed for ${owner}`, LogLevel.DEBUG);
          if (clientSocket) {
            clientSocket.destroy();
            clientSocket = undefined;
          }
        });
      });

      server.listen(owner.bindPort, owner.bindIp);
      
      this.i2plibTunnels.set(i2pDestination, { socket: tunnelSocket, server });
      this.clientTunnels.set(i2pDestination, true);
      owner.awaitingI2pTunnel = false;
      
      rnsLog(`${owner} tunnel setup complete`, LogLevel.VERBOSE);

      return true;
    } catch (error) {
      rnsLog(
        `Error setting up client tunnel to ${i2pDestination}: ${(error as Error).message}`,
        LogLevel.ERROR
      );
      
      // Cleanup on error
      if (server) {
        server.close();
      }
      
      this.clientTunnels.set(i2pDestination, false);
      return false;
    }
  }

  /**
   * Creates and manages a server tunnel for accepting connections.
   * Initiates tunnel setup and starts background accept loop.
   * CHECKED
   * @param {I2PInterface} owner The owning interface
   * @returns {Promise<boolean>} Promise that resolves when tunnel is ready
   */
  async serverTunnel(owner: I2PInterface): Promise<boolean> {
    try {
      // Load or generate persistent destination for this interface
      if (!this.currentSamDestination) {
        if (!owner.name) {
          throw new Error('Interface name is required for persistent destination');
        }
        this.currentSamDestination = await this.loadOrGenerateDestination(owner.name);
        
        // Restart SAM session with persistent destination
        this.closeSAM();
        this.running = false;
        this.ready = false;
        
        await new Promise(resolve => setTimeout(resolve, 500));
        this.running = true;
        
        await this.connectToSAM();
        await this.samHello();
        await this.samSessionCreate(this.currentSamDestination.privateKey);
        this.ready = true;
        
        rnsLog(`I2P server tunnel using persistent destination`, LogLevel.INFO);
      }

      if (!this.ready || !this.samSessionId || !this.samDestination) {
        rnsLog('I2PController is not ready for server tunnel', LogLevel.ERROR);
        return false;
      }

      rnsLog(`${owner} Bringing up I2P endpoint, this may take a while...`, LogLevel.INFO);

      // Set the base32 destination (simplified - full i2p base32 would need proper conversion)
      owner.b32 = this.samDestination.substring(0, 52);
      owner.online = true;
      
      rnsLog(`${owner} endpoint setup complete. Reachable at: ${owner.b32}.b32.i2p`, LogLevel.VERBOSE);

      // Start continuous accept handler in background
      this.acceptSamStream(owner).catch((error) => {
        rnsLog(`Stream accept error: ${(error as Error).message}`, LogLevel.ERROR);
      });

      return true;
    } catch (error) {
      rnsLog(`Error setting up server tunnel: ${(error as Error).message}`, LogLevel.ERROR);
      return false;
    }
  }

  /**
   * Handles one SAM STREAM ACCEPT operation - waits for one I2P peer to connect,
   * then forwards the connection to local server and schedules next accept.
   * This is called recursively to handle multiple incoming connections.
   * CHECKED
   * @param {I2PInterface} owner The owning interface
   * @returns {Promise<void>}
   */
  private async acceptSamStream(owner: I2PInterface): Promise<void> {
    // Check if we should stop accepting (shutdown or too many failures)
    if (!this.running) {
      rnsLog(`Stream accept handler stopped for ${owner}`, LogLevel.DEBUG);
      return;
    }

    if (this.consecutiveAcceptFailures >= I2PController.MAX_ACCEPT_FAILURES) {
      rnsLog(`Stream accept handler for ${owner} terminated after ${I2PController.MAX_ACCEPT_FAILURES} consecutive failures`, LogLevel.ERROR);
      owner.online = false;
      return;
    }

    let tunnelSocket: net.Socket | undefined;
    let localSocket: net.Socket | undefined;

    try {
        // Create a new SAM socket for this accept
        tunnelSocket = net.createConnection({
          host: this.samAddress,
          port: this.samPort
        });

        await new Promise<void>((resolve, reject) => {
          tunnelSocket!.once('connect', resolve);
          tunnelSocket!.once('error', reject);
        });

        // Send STREAM ACCEPT command
        const command = `STREAM ACCEPT ID=${this.samSessionId} SILENT=false\n`;
        tunnelSocket.write(command);

        // Wait for connection status
        const response = await new Promise<string>((resolve) => {
          tunnelSocket!.once('data', (data) => {
            resolve(data.toString().trim());
          });
        });

        if (!response.startsWith('STREAM STATUS')) {
          throw new Error(`SAM STREAM ACCEPT failed: ${response}`);
        }

        const resultMatch = response.match(/RESULT=(\w+)/);
        if (resultMatch && resultMatch[1] !== 'OK') {
          throw new Error(`SAM STREAM ACCEPT returned: ${resultMatch[1]}`);
        }

        rnsLog(`New I2P connection accepted for ${owner}`, LogLevel.VERBOSE);

        // Connection established, forward to local server
        localSocket = net.createConnection({
          host: owner.bindIp,
          port: owner.bindPort
        });

        await new Promise<void>((resolve, reject) => {
          localSocket!.once('connect', resolve);
          localSocket!.once('error', reject);
        });

        // Pipe data bidirectionally
        tunnelSocket.pipe(localSocket, { end: false });
        localSocket.pipe(tunnelSocket, { end: false });

        // Handle cleanup when either socket closes
        const cleanup = () => {
          if (tunnelSocket) {
            tunnelSocket.unpipe();
            tunnelSocket.destroy();
          }
          if (localSocket) {
            localSocket.unpipe();
            localSocket.destroy();
          }
        };

        tunnelSocket.on('error', (err) => {
          rnsLog(`I2P tunnel socket error: ${err.message}`, LogLevel.DEBUG);
          cleanup();
        });

        localSocket.on('error', (err) => {
          rnsLog(`Local socket error: ${err.message}`, LogLevel.DEBUG);
          cleanup();
        });

        tunnelSocket.on('close', () => {
          rnsLog(`I2P tunnel socket closed`, LogLevel.DEBUG);
          cleanup();
        });

        localSocket.on('close', () => {
          rnsLog(`Local socket closed`, LogLevel.DEBUG);
          cleanup();
        });

        // Store this connection
        const connectionId = `server-${Date.now()}-${Math.random().toString(36).substring(7)}`;
        this.i2plibTunnels.set(connectionId, { socket: tunnelSocket, server: undefined });

        // Reset failure counter on success
        this.consecutiveAcceptFailures = 0;

        // Accept next connection immediately after I/O completes
        if (this.running) {
          setImmediate(() => this.acceptSamStream(owner));
        }
      } catch (error) {
        this.consecutiveAcceptFailures++;
        rnsLog(
          `Error accepting I2P connection: ${(error as Error).message} (failure ${this.consecutiveAcceptFailures}/${I2PController.MAX_ACCEPT_FAILURES})`,
          LogLevel.ERROR
        );
        
        owner.online = false;
        
        // Cleanup on error
        if (tunnelSocket) {
          tunnelSocket.destroy();
        }
        if (localSocket) {
          localSocket.destroy();
        }

        // Retry after delay if still under max failures
        if (this.running && this.consecutiveAcceptFailures < I2PController.MAX_ACCEPT_FAILURES) {
          setTimeout(() => this.acceptSamStream(owner), 5000);
        }
      }
  }

  /**
   * Gets the event loop (compatibility method)
   * In Node.js, we use Promise-based async/await instead
   * @returns {undefined} undefined (event loop managed by Node.js)
   */
  getLoop(): undefined {
    return undefined;
  }

  /**
   * Gets the destination key file path for a server interface
   * Checks both old format (name only) and new format (name + transport identity)
   * @param {string} interfaceName The interface name
   * @returns {string} Path to the key file to use
   */
  private getDestinationKeyPath(interfaceName: string): string {
    const { Cryptography } = require('../Cryptography');
    const { hexrep } = require('../RNS');

    // Old format: hash of hash of interface name
    const nameBuffer = Buffer.from(interfaceName, 'utf-8');
    const nameHash = Cryptography.fullHash(nameBuffer);
    const destHashOldFormat = Cryptography.fullHash(nameHash);
    const keyfileOldFormat = path.join(
      this.storagePath,
      hexrep(destHashOldFormat, false) + '.i2p'
    );

    // Check if old format key exists
    if (fs.existsSync(keyfileOldFormat)) {
      rnsLog(`Using existing I2P destination key (old format): ${keyfileOldFormat}`, LogLevel.DEBUG);
      return keyfileOldFormat;
    }

    // New format: hash of (hash of name + hash of transport identity)
    let keyfileNewFormat = keyfileOldFormat; // Fallback if no transport identity
    
    if (this.transportIdentityHash) {
      const combinedHash = Buffer.concat([nameHash, Cryptography.fullHash(this.transportIdentityHash)]);
      const destHashNewFormat = Cryptography.fullHash(combinedHash);
      keyfileNewFormat = path.join(
        this.storagePath,
        hexrep(destHashNewFormat, false) + '.i2p'
      );
      rnsLog(`Using I2P destination key (new format): ${keyfileNewFormat}`, LogLevel.DEBUG);
    } else {
      rnsLog(`Transport identity not available, using I2P destination key (old format): ${keyfileOldFormat}`, LogLevel.DEBUG);
    }

    return keyfileNewFormat;
  }

  /**
   * Loads or generates a persistent I2P destination for server tunnels
   * @param {string} interfaceName The interface name
   * @returns {Promise<{privateKey: string, publicKey: string}>} Destination with private and public keys
   */
  private async loadOrGenerateDestination(interfaceName: string): Promise<{ privateKey: string; publicKey: string }> {
    const keyfilePath = this.getDestinationKeyPath(interfaceName);

    // Try to load existing key
    if (fs.statSync(keyfilePath, { throwIfNoEntry: false })?.isFile()) {
      try {
        const privateKeyBase64 = fs.readFileSync(keyfilePath, 'utf-8').trim();
        rnsLog(`Loaded existing I2P destination from ${keyfilePath}`, LogLevel.DEBUG);
        
        // For now, we'll just store the private key base64
        // The public key/destination will be returned by SAM when we create the session
        return { privateKey: privateKeyBase64, publicKey: '' };
      } catch (error) {
        rnsLog(`Error loading I2P destination key: ${(error as Error).message}`, LogLevel.ERROR);
        // Fall through to generate new destination
      }
    }

    // Generate new destination via SAM
    rnsLog(`Generating new I2P destination for ${interfaceName}...`, LogLevel.INFO);
    
    // Connect to SAM temporarily to generate destination
    const tempSocket = net.createConnection({
      host: this.samAddress,
      port: this.samPort
    });

    await new Promise<void>((resolve, reject) => {
      tempSocket.once('connect', resolve);
      tempSocket.once('error', reject);
      setTimeout(() => reject(new Error('Connection timeout')), 10000);
    });

    // Send HELLO
    tempSocket.write('HELLO VERSION MIN=3.0 MAX=3.3\n');
    const helloResponse = await new Promise<string>((resolve, reject) => {
      tempSocket.once('data', (data) => resolve(data.toString().trim()));
      tempSocket.once('error', reject);
      setTimeout(() => reject(new Error('HELLO timeout')), 10000);
    });

    if (!helloResponse.startsWith('HELLO REPLY') || !helloResponse.includes('RESULT=OK')) {
      tempSocket.destroy();
      throw new Error(`SAM HELLO failed: ${helloResponse}`);
    }

    // Request new destination
    tempSocket.write('DEST GENERATE\n');
    const destResponse = await new Promise<string>((resolve, reject) => {
      tempSocket.once('data', (data) => resolve(data.toString().trim()));
      tempSocket.once('error', reject);
      setTimeout(() => reject(new Error('DEST GENERATE timeout')), 10000);
    });

    tempSocket.destroy();

    // Parse response: DEST REPLY PUB=<public> PRIV=<private>
    const privMatch = destResponse.match(/PRIV=([^\s]+)/);
    const pubMatch = destResponse.match(/PUB=([^\s]+)/);
    
    if (!privMatch || !pubMatch) {
      throw new Error(`Invalid DEST GENERATE response: ${destResponse}`);
    }

    const privateKey = privMatch[1];
    const publicKey = pubMatch[1];

    // Save private key to file
    try {
      fs.writeFileSync(keyfilePath, privateKey, 'utf-8');
      rnsLog(`Saved new I2P destination key to ${keyfilePath}`, LogLevel.INFO);
    } catch (error) {
      rnsLog(`Warning: Could not save I2P destination key: ${(error as Error).message}`, LogLevel.WARNING);
    }

    return { privateKey, publicKey };
  }

  /**
   * Connects to the I2P SAM bridge
   * CHECKED
   * @returns {Promise<void>}
   */
  private async connectToSAM(): Promise<void> {
    return new Promise((resolve, reject) => {
      this.samSocket = net.createConnection({
        host: this.samAddress,
        port: this.samPort
      });

      const cleanup = () => {
        if (this.samSocket) {
          this.samSocket.removeAllListeners();
        }
      };

      this.samSocket.once('connect', () => {
        cleanup();
        rnsLog(`Connected to I2P SAM at ${this.samAddress}:${this.samPort}`, LogLevel.DEBUG);
        resolve();
      });

      this.samSocket.once('error', (error) => {
        cleanup();
        if (this.samSocket) {
          this.samSocket.destroy();
          this.samSocket = undefined;
        }
        reject(new Error(`Failed to connect to I2P SAM: ${error.message}`));
      });

      this.samSocket.once('timeout', () => {
        cleanup();
        if (this.samSocket) {
          this.samSocket.destroy();
          this.samSocket = undefined;
        }
        reject(new Error('Connection to I2P SAM timed out after 10 seconds'));
      });

      this.samSocket.setTimeout(10000);
    });
  }

  /**
   * Sends SAM HELLO command and verifies response
   * CHECKED
   * @returns {Promise<void>}
   */
  private async samHello(): Promise<void> {
    const minVersion = '3.0';
    const maxVersion = '3.3';
    const command = `HELLO VERSION MIN=${minVersion} MAX=${maxVersion}\n`;
    
    const response = await this.samCommand(command);
    
    if (!response.startsWith('HELLO REPLY')) {
      throw new Error(`SAM HELLO failed: ${response}`);
    }
    
    const resultMatch = response.match(/RESULT=(\w+)/);
    if (!resultMatch || resultMatch[1] !== 'OK') {
      throw new Error(`SAM HELLO returned: ${resultMatch ? resultMatch[1] : 'no RESULT field'}`);
    }
    
    // Extract and validate negotiated version
    const versionMatch = response.match(/VERSION=([\d.]+)/);
    if (!versionMatch) {
      throw new Error('SAM HELLO reply missing VERSION field');
    }
    
    const negotiatedVersion = versionMatch[1];
    rnsLog(`SAM HELLO handshake successful, negotiated version ${negotiatedVersion}`, LogLevel.DEBUG);
  }

  /**
   * Creates a SAM session with a transient or persistent destination
   * CHECKED
   * @param {string} [destinationPrivateKey] Optional private key for persistent destination
   * @returns {Promise<void>}
   */
  private async samSessionCreate(destinationPrivateKey?: string): Promise<void> {
    this.samSessionId = `reticulum-${Date.now()}-${Math.random().toString(36).substring(7)}`;
    
    // Use provided destination or TRANSIENT for ephemeral
    const destination = destinationPrivateKey || 'TRANSIENT';
    const command = `SESSION CREATE STYLE=STREAM ID=${this.samSessionId} DESTINATION=${destination}\n`;
    
    const response = await this.samCommand(command);
    
    if (!response.startsWith('SESSION STATUS')) {
      throw new Error(`SAM SESSION CREATE failed: ${response}`);
    }
    
    const resultMatch = response.match(/RESULT=(\w+)/);
    if (!resultMatch || resultMatch[1] !== 'OK') {
      throw new Error(`SAM SESSION CREATE returned: ${resultMatch ? resultMatch[1] : 'no RESULT field'}`);
    }
    
    // Extract and validate the destination
    const destMatch = response.match(/DESTINATION=([^\s]+)/);
    if (!destMatch) {
      throw new Error('SAM SESSION CREATE reply missing DESTINATION field');
    }
    
    this.samDestination = destMatch[1];
    rnsLog(`SAM session created with destination: ${this.samDestination.substring(0, 60)}...`, LogLevel.DEBUG);
  }

  /**
   * Sends a command to SAM and waits for response
   * CHECKED
   * @param {string} command The SAM command to send
   * @returns {Promise<string>} The response from SAM
   */
  private async samCommand(command: string): Promise<string> {
    return new Promise((resolve, reject) => {
      if (!this.samSocket) {
        reject(new Error('SAM socket not connected'));
        return;
      }

      let timeoutHandle: NodeJS.Timeout | undefined;
      
      const cleanup = () => {
        if (timeoutHandle) {
          clearTimeout(timeoutHandle);
          timeoutHandle = undefined;
        }
        if (this.samSocket) {
          this.samSocket.removeAllListeners('data');
          this.samSocket.removeAllListeners('error');
          this.samSocket.removeAllListeners('close');
        }
      };

      const onData = (data: Buffer) => {
        cleanup();
        resolve(data.toString().trim());
      };

      const onError = (error: Error) => {
        cleanup();
        reject(new Error(`SAM socket error: ${error.message}`));
      };

      const onClose = () => {
        cleanup();
        reject(new Error('SAM socket closed while waiting for command response'));
      };

      const onTimeout = () => {
        cleanup();
        reject(new Error('SAM command timeout after 10 seconds'));
      };

      this.samSocket.once('data', onData);
      this.samSocket.once('error', onError);
      this.samSocket.once('close', onClose);
      
      timeoutHandle = setTimeout(onTimeout, 10000);

      // Write command and handle write errors
      try {
        this.samSocket.write(command, (err) => {
          if (err) {
            cleanup();
            reject(new Error(`Failed to write SAM command: ${err.message}`));
          }
        });
      } catch (error) {
        cleanup();
        reject(new Error(`Exception writing SAM command: ${(error as Error).message}`));
      }
    });
  }

  /**
   * Closes the SAM connection
   * CHECKED
   * @returns {void}
   */
  private closeSAM(): void {
    if (this.samSocket) {
      try {
        // Remove all event listeners to prevent memory leaks
        this.samSocket.removeAllListeners();
        
        // Check if socket is still writable before attempting graceful shutdown
        if (!this.samSocket.destroyed) {
          // Attempt graceful shutdown first
          this.samSocket.end();
        }
        
        // Then destroy to ensure closure
        this.samSocket.destroy();
        this.samSocket = undefined;
      } catch (error) {
        rnsLog(`Error closing SAM socket: ${(error as Error).message}`, LogLevel.ERROR);
      }
    }
    
    // Clear session state
    this.samSessionId = undefined;
    this.samDestination = undefined;
  }
}

/**
 * I2PInterfacePeer represents a connection to a single peer via I2P.
 * 
 * This interface manages the client side of an I2P connection to a remote peer
 * providing bidirectional communication through the I2P anonymity network.
 */
export class I2PInterfacePeer extends Interface {
  static readonly RECONNECT_WAIT = 15;
  static readonly RECONNECT_MAX_TRIES?: number;
  static readonly MAX_RECONNECT_ATTEMPTS = 100;
  static readonly I2P_USER_TIMEOUT = 45;
  static readonly I2P_PROBE_AFTER = 10;
  static readonly I2P_PROBE_INTERVAL = 9;
  static readonly I2P_PROBES = 5;
  static readonly I2P_READ_TIMEOUT =
    I2PInterfacePeer.I2P_PROBE_INTERVAL * I2PInterfacePeer.I2P_PROBES +
    I2PInterfacePeer.I2P_PROBE_AFTER * 2;

  static readonly TUNNEL_STATE_INIT = 0x00;
  static readonly TUNNEL_STATE_ACTIVE = 0x01;
  static readonly TUNNEL_STATE_STALE = 0x02;

  /** Whether to count bandwidth towards parent interface */
  parentCount: boolean = true;
  /** Name of this peer interface */
  name: string;
  /** Whether this peer initiated the connection */
  initiator: boolean = false;
  /** Whether currently attempting to reconnect */
  reconnecting: boolean = false;
  /** Whether this peer has ever successfully connected */
  neverConnected: boolean = true;
  /** Whether the interface has been detached */
  detached: boolean = false;
  /** Whether to use KISS framing instead of HDLC */
  kissFraming: boolean = false;
  /** Whether this connection is tunneled through I2P */
  i2pTunneled: boolean = true;
  /** Whether the I2P tunnel is ready for use */
  i2pTunnelReady: boolean = false;
  /** Timestamp of last successful read (seconds since epoch) */
  lastRead: number = 0;
  /** Timestamp of last successful write (seconds since epoch) */
  lastWrite: number = 0;
  /** Flag to signal watchdog reset */
  wdReset: boolean = false;
  /** Current state of the I2P tunnel (INIT/ACTIVE/STALE) */
  i2pTunnelState: number = I2PInterfacePeer.TUNNEL_STATE_INIT;

  /** Target I2P destination address (for outbound connections) */
  targetI2pDest?: string;
  /** TCP connection wrapper for data transfer */
  connection?: TCPConnection;
  /** Raw socket (only used for server-spawned connections before wrapping) */
  socket?: net.Socket;
  /** Target IP address for local tunnel endpoint */
  targetIp?: string;
  /** Target port for local tunnel endpoint */
  targetPort?: number;
  /** Bind IP address for local tunnel endpoint */
  bindIp?: string;
  /** Bind port for local tunnel endpoint */
  bindPort?: number;
  /** Local address tuple [ip, port] */
  localAddr?: [string, number];

  /** I2P destination object (legacy compatibility) */
  i2pDest?: any;
  /** Base32-encoded I2P destination address */
  b32?: string;
  /** Whether currently waiting for I2P tunnel to be established */
  awaitingI2pTunnel: boolean = false;
  /** Whether this peer wants a tunnel synthesized */
  wantsTunnel: boolean = false;
  /** Maximum number of reconnection attempts before giving up */
  maxReconnectTries?: number;

  /** AbortController for read watchdog cancellation */
  private readWatchdogAbortController?: AbortController;
  /** Framing middleware for protocol parsing */
  private framingMiddleware: HDLCFraming | KISSFraming;
  /** Watchdog timer handle for monitoring connection health */
  private watchdogTimer?: NodeJS.Timeout;
  /** Queue of pending write requests */
  private writeQueue: Array<{data: Buffer, resolve: () => void, reject: (error: Error) => void}> = [];
  /** Whether currently processing write queue */
  private processingWrite: boolean = false;
  /** Tunnel setup attempt counter */
  private tunnelAttempts: number = 0;
  /** Reconnection attempt timeout handle */
  private reconnectionTimeout?: NodeJS.Timeout;
  /** Client tunnel attempt timeout handle */
  private clientTunnelTimeout?: NodeJS.Timeout;
  /** Tunnel wait timeout handle */
  private tunnelWaitTimeout?: NodeJS.Timeout;
  /** Tunnel connect timeout handle */
  private tunnelConnectTimeout?: NodeJS.Timeout;

  /**
   * Creates an I2PInterfacePeer instance
   * @param {I2PInterface} parentInterface The parent I2P interface
   * @param {string} name Peer name
   * @param {string} [targetI2pDest] Target I2P destination
   * @param {net.Socket} [connectedSocket] Existing socket
   * @param {number} [maxReconnectTries] Maximum reconnection attempts
   */
  constructor(
    parentInterface: I2PInterface,
    name: string,
    targetI2pDest?: string,
    connectedSocket?: net.Socket,
    maxReconnectTries?: number
  ) {
    super();

    // Validate that at least one connection mode is specified
    if (connectedSocket === undefined && targetI2pDest === undefined) {
      throw new Error('I2PInterfacePeer requires either connectedSocket or targetI2pDest');
    }

    // Validate that both connection modes are not specified simultaneously
    if (connectedSocket !== undefined && targetI2pDest !== undefined) {
      throw new Error('I2PInterfacePeer cannot have both connectedSocket and targetI2pDest');
    }

    this.hwMtu = 1064;
    this.IN = true;
    this.OUT = false;
    this.parentInterface = parentInterface;
    this.name = name;
    this.mode = IFMode.FULL;
    this.bitrate = I2PInterface.BITRATE_GUESS;
    this.i2pTunneled = true;

    // Initialize framing middleware (HDLC by default, will be set to KISS if kissFraming=true)
    this.framingMiddleware = new HDLCFraming();

    // Copy interface configuration from parent
    this.ifacSize = parentInterface.ifacSize;
    this.ifacNetname = parentInterface.ifacNetname;
    this.ifacNetkey = parentInterface.ifacNetkey;

    // Calculate interface authentication credentials if needed
    if (this.ifacNetname !== undefined || this.ifacNetkey !== undefined) {
      this.initializeIfacCredentials();
    }

    // Setup announce rate tracking
    this.announceRateTarget = undefined;
    this.announceRateGrace = undefined;
    this.announceRatePenalty = undefined;

    if (maxReconnectTries === undefined) {
      this.maxReconnectTries = I2PInterfacePeer.RECONNECT_MAX_TRIES;
    } else {
      this.maxReconnectTries = maxReconnectTries;
    }

    if (connectedSocket !== undefined) {
      // Incoming connection from remote peer
      // Wrap the existing socket with TCPConnection
      this.receives = true;
      this.targetIp = undefined;
      this.targetPort = undefined;
      this.connection = new TCPConnection(connectedSocket);
      // Note: Caller must call setupConnectionHandlers() after construction
    } else if (targetI2pDest !== undefined) {
      // Outgoing connection to peer
      this.receives = true;
      this.initiator = true;
      this.targetI2pDest = targetI2pDest;

      this.bindIp = '127.0.0.1';
      this.awaitingI2pTunnel = true;

      this.setupClientTunnel();
    }
  }

  /**
   * CHECKED: Initialize interface authentication credentials
   * @returns {void}
   */
  private initializeIfacCredentials(): void {
    try {
      let ifacOrigin = Buffer.alloc(0);

      if (this.ifacNetname !== undefined) {
        ifacOrigin = Buffer.concat([
          ifacOrigin,
          Cryptography.fullHash(Buffer.from(this.ifacNetname, "utf-8")),
        ]);
      }

      if (this.ifacNetkey !== undefined) {
        ifacOrigin = Buffer.concat([
          ifacOrigin,
          Cryptography.fullHash(Buffer.from(this.ifacNetkey, "utf-8")),
        ]);
      }

      // Validate that we have origin data
      if (ifacOrigin.length === 0) {
        throw new Error('Interface authentication requires ifacNetname or ifacNetkey');
      }

      const ifacOriginHash = Cryptography.fullHash(ifacOrigin);
      this.ifacKey = Cryptography.hkdf(
        64,
        ifacOriginHash,
        IFAC_SALT,
        undefined
      );

      this.ifacIdentity = Identity.fromBytes(this.ifacKey);
      if (!this.ifacIdentity) {
        throw new Error('Failed to create interface identity from derived key');
      }

      this.ifacSignature = this.ifacIdentity.sign(
        Cryptography.fullHash(this.ifacKey)
      );

      if (!this.ifacSignature) {
        throw new Error('Failed to create interface signature');
      }

      rnsLog('Interface authentication credentials initialized successfully', LogLevel.DEBUG);
    } catch (error) {
      rnsLog(
        `Error initializing interface authentication credentials: ${(error as Error).message}`,
        LogLevel.ERROR
      );
      throw error;
    }
  }

  /**
   * Safely shuts down a socket
   * @param {net.Socket} targetSocket The socket to shut down
   * @returns {Promise<void>}
   */
  private async shutdownSocket(targetSocket: net.Socket): Promise<void> {
    if (!targetSocket) return;

    // First attempt graceful shutdown
    try {
      if (typeof targetSocket.end === 'function') {
        // Wait for socket to finish sending pending data (with timeout)
        await new Promise<void>((resolve) => {
          const timeout = setTimeout(() => {
            resolve();
          }, 5000); // 5 second timeout

          targetSocket.end(() => {
            clearTimeout(timeout);
            resolve();
          });
        });
      }
    } catch (error) {
      rnsLog(
        `Error while ending socket for ${this}: ${(error as Error).message}`,
        LogLevel.ERROR
      );
    }

    // Then forcefully destroy the socket to ensure it's closed
    try {
      if (typeof targetSocket.destroy === 'function') {
        targetSocket.destroy();
      }
    } catch (error) {
      rnsLog(
        `Error while destroying socket for ${this}: ${(error as Error).message}`,
        LogLevel.ERROR
      );
    }
  }

  /**
   * Sets up client tunnel to remote I2P destination.
   * Initiates the tunnel setup process without blocking.
   * @returns {void}
   */
  private setupClientTunnel(): void {
    this.attemptClientTunnel();
    this.waitForTunnelAndConnect();
  }

  /**
   * Attempts one client tunnel setup operation.
   * Recursively schedules itself until tunnel is ready or max attempts reached.
   * @returns {Promise<void>}
   */
  private async attemptClientTunnel(): Promise<void> {
    if (!this.awaitingI2pTunnel || this.tunnelAttempts >= I2PInterfacePeer.MAX_RECONNECT_ATTEMPTS) {
      if (this.tunnelAttempts >= I2PInterfacePeer.MAX_RECONNECT_ATTEMPTS) {
        rnsLog(
          `${this} Maximum tunnel setup attempts (${I2PInterfacePeer.MAX_RECONNECT_ATTEMPTS}) reached, giving up.`,
          LogLevel.ERROR
        );
        this.awaitingI2pTunnel = false;
      }
      return;
    }

    this.tunnelAttempts++;
    
    try {
      this.bindPort = (this.parentInterface! as I2PInterface).i2pController.getFreePort();
      this.localAddr = [this.bindIp!, this.bindPort];
      this.targetIp = this.bindIp;
      this.targetPort = this.bindPort;

      const success = await (
        this.parentInterface! as I2PInterface
      ).i2pController.clientTunnel(this, this.targetI2pDest!);

      if (!success) {
        rnsLog(
          `${this} I2P control process experienced an error, requesting new tunnel... (attempt ${this.tunnelAttempts}/${I2PInterfacePeer.MAX_RECONNECT_ATTEMPTS})`,
          LogLevel.ERROR
        );
        this.awaitingI2pTunnel = true;
      }
    } catch (error) {
      rnsLog(
        `Error while configuring ${this}: ${(error as Error).message} (attempt ${this.tunnelAttempts}/${I2PInterfacePeer.MAX_RECONNECT_ATTEMPTS})`,
        LogLevel.ERROR
      );
      rnsLog(
        'Check that I2P is installed and running, and that SAM is enabled. Retrying tunnel setup later.',
        LogLevel.ERROR
      );
    }

    // Schedule next attempt after delay
    this.clientTunnelTimeout = setTimeout(() => this.attemptClientTunnel(), 8000);
  }

  /**
   * Waits for tunnel to be ready, then initiates connection.
   * Checks periodically without blocking.
   * @returns {void}
   */
  private waitForTunnelAndConnect(): void {
    if (this.awaitingI2pTunnel) {
      // Still waiting, check again soon
      this.tunnelWaitTimeout = setTimeout(() => this.waitForTunnelAndConnect(), 250);
      return;
    }

    // Tunnel ready, wait a bit then connect
    this.tunnelConnectTimeout = setTimeout(async () => {
      // Set tunnel flag if not using KISS framing
      if (!this.kissFraming) {
        this.wantsTunnel = true;
      }

      // Attempt initial connection
      const connected = await this.connect(true);
      if (!connected) {
        // Start reconnection loop
        this.attemptReconnect();
      }
    }, 2000);
  }

  /**
   * CHECKED: Detaches the interface and closes connection
   * @returns {Promise<void>}
   */
  async detach(): Promise<void> {
    rnsLog(`Detaching ${this}`, LogLevel.DEBUG);
    this.detached = true;
    this.online = false;
    
    // Clear all timeouts
    if (this.watchdogTimer) {
      clearTimeout(this.watchdogTimer);
      this.watchdogTimer = undefined;
    }
    if (this.reconnectionTimeout) {
      clearTimeout(this.reconnectionTimeout);
      this.reconnectionTimeout = undefined;
    }
    if (this.clientTunnelTimeout) {
      clearTimeout(this.clientTunnelTimeout);
      this.clientTunnelTimeout = undefined;
    }
    if (this.tunnelWaitTimeout) {
      clearTimeout(this.tunnelWaitTimeout);
      this.tunnelWaitTimeout = undefined;
    }
    if (this.tunnelConnectTimeout) {
      clearTimeout(this.tunnelConnectTimeout);
      this.tunnelConnectTimeout = undefined;
    }

    if (this.connection) {
      try {
        // Remove all event handlers before closing
        this.connection.removeAllListeners('data');
        this.connection.removeAllListeners('disconnect');
        this.connection.removeAllListeners('error');
        this.connection.removeAllListeners();

        await this.connection.close();
        this.connection = undefined;
      } catch (error) {
        rnsLog(
          `Error closing connection for ${this}: ${(error as Error).message}`,
          LogLevel.ERROR
        );
      }
    }
  }

  /**
   * CHECKED: Connects to the target I2P destination
   * @param {boolean} [initial=false] Whether this is the initial connection attempt
   * @returns {Promise<boolean>} True if connection succeeded
   */
  async connect(initial: boolean = false): Promise<boolean> {
    try {
      if (!this.targetIp || !this.targetPort) {
        throw new Error('Target IP and port not set');
      }

      rnsLog(
        `Connecting to I2P tunnel at ${this.targetIp}:${this.targetPort}...`,
        LogLevel.VERBOSE
      );

      // Create TCPConnection and connect
      const config: TCPConfig = {
        host: this.targetIp,
        port: this.targetPort,
        timeout: 5000,
        keepAlive: true
      };

      this.connection = new TCPConnection(config);
      await this.connection.open();

      rnsLog(`Connected to I2P tunnel via ${this.targetIp}:${this.targetPort}`, LogLevel.INFO);

      this.online = true;
      this.neverConnected = false;

      if (!this.kissFraming && this.wantsTunnel) {
        // TODO: Transport should listen to 'tunnel-request' event
        // this.emit('tunnel-request', this);
      }
      return true;

    } catch (error) {
      if (initial && !this.awaitingI2pTunnel) {
        rnsLog(
          `Initial connection for ${this} could not be established: ${(error as Error).message}`,
          LogLevel.ERROR
        );
        rnsLog(
          `Leaving unconnected and retrying connection in ${I2PInterfacePeer.RECONNECT_WAIT} seconds.`,
          LogLevel.ERROR
        );
        return false;
      }
      throw error;
    }
  }

  /**
   * Initiates the reconnection process without blocking.
   * Schedules reconnection attempts recursively.
   * @returns {void}
   */
  reconnect(): void {
    if (!this.initiator) {
      rnsLog(
        'Attempt to reconnect on a non-initiator I2P interface. This should not happen.',
        LogLevel.ERROR
      );
      throw new Error('Attempt to reconnect on a non-initiator I2P interface');
    }

    if (!this.reconnecting) {
      this.reconnecting = true;
      this.attemptReconnect(0);
    }
  }

  /**
   * Attempts one reconnection cycle.
   * Recursively schedules itself until connected or max attempts reached.
   * @param {number} attempts Current attempt count
   * @returns {void}
   */
  private attemptReconnect(attempts: number = 0): void {
    // Check if already online
    if (this.online) {
      if (!this.neverConnected) {
        rnsLog(`${this} Re-established connection via I2P tunnel`, LogLevel.INFO);
      }

      this.reconnecting = false;
      this.setupConnectionHandlers();

      if (!this.kissFraming && this.wantsTunnel) {
        // TODO: Transport should listen to 'tunnel-request' event
        // this.emit('tunnel-request', this);
      }
      return;
    }

    // Check if max attempts reached
    if (this.maxReconnectTries !== undefined && attempts > this.maxReconnectTries) {
      rnsLog(`Max reconnection attempts reached for ${this}`, LogLevel.ERROR);
      this.reconnecting = false;
      this.teardown().catch((error) => {
        rnsLog(`Teardown error: ${(error as Error).message}`, LogLevel.ERROR);
      });
      return;
    }

    // Attempt connection
    this.connect()
      .then(() => {
        // Success - check if we're online now
        if (this.online) {
          this.attemptReconnect(attempts);
        } else {
          // Schedule next attempt
          this.reconnectionTimeout = setTimeout(() => this.attemptReconnect(attempts + 1), I2PInterfacePeer.RECONNECT_WAIT * 1000);
        }
      })
      .catch((error) => {
        if (!this.awaitingI2pTunnel) {
          rnsLog(
            `Connection attempt for ${this} failed: ${(error as Error).message}`,
            LogLevel.DEBUG
          );
        } else {
          rnsLog(
            `${this} still waiting for I2P tunnel to appear`,
            LogLevel.VERBOSE
          );
        }
        
        // Schedule next attempt
        this.reconnectionTimeout = setTimeout(() => this.attemptReconnect(attempts + 1), I2PInterfacePeer.RECONNECT_WAIT * 1000);
      });
  }

  /**
   * CHECKED: Processes incoming data
   * @param {Buffer} data The incoming data buffer
   * @returns {void}
   */
  private processIncoming(data: Buffer): void {
    this.rxb += data.length;
    if (this.parentInterface && this.parentCount) {
      this.parentInterface.rxb += data.length;
    }

    this.emit('inbound', data);
  }

  /**
   * CHECKED: Processes outgoing data
   * @param {Buffer} data The data buffer to send
   * @returns {Promise<void>}
   */
  async processOutgoing(data: Buffer): Promise<void> {
    if (!this.online || !this.connection) return;

    // Enqueue write request and return a promise
    return new Promise<void>((resolve, reject) => {
      this.writeQueue.push({ data, resolve, reject });
      
      // Start processing queue if not already processing
      if (!this.processingWrite) {
        this.processWriteQueue();
      }
    });
  }

  /**
   * Processes the write queue sequentially without blocking.
   * Handles one write at a time, ensuring proper serialization.
   * @returns {Promise<void>}
   */
  private async processWriteQueue(): Promise<void> {
    if (this.processingWrite) return;
    
    this.processingWrite = true;
    
    while (this.writeQueue.length > 0) {
      const request = this.writeQueue.shift();
      if (!request) break;
      
      try {
        if (!this.online || !this.connection) {
          request.reject(new Error('Connection not available'));
          continue;
        }

        // Use middleware to encode frame
        const frameData = this.framingMiddleware.encode(request.data);

        await this.connection.write(frameData);

        this.txb += frameData.length;
        this.lastWrite = Date.now() / 1000;

        if (this.parentInterface && this.parentCount) {
          this.parentInterface.txb += frameData.length;
        }
        
        request.resolve();
      } catch (error) {
        rnsLog(
          `Exception occurred while transmitting via ${this}, tearing down interface`,
          LogLevel.ERROR
        );
        rnsLog(`The contained exception was: ${(error as Error).message}`, LogLevel.ERROR);
        
        request.reject(error as Error);
        
        // Clear remaining queue and reject all pending writes
        while (this.writeQueue.length > 0) {
          const remaining = this.writeQueue.shift();
          if (remaining) {
            remaining.reject(new Error('Write queue cleared due to connection error'));
          }
        }
        
        this.processingWrite = false;
        await this.teardown();
        return;
      }
    }
    
    this.processingWrite = false;
  }

  /**
   * Initiates the watchdog timer for connection monitoring.
   * Schedules periodic health checks and keepalive sends recursively.
   * @returns {void}
   */
  private startWatchdog(): void {
    this.stopWatchdog();
    this.scheduleWatchdogCheck();
  }

  /**
   * Stops the watchdog timer.
   * @returns {void}
   */
  private stopWatchdog(): void {
    if (this.watchdogTimer) {
      clearTimeout(this.watchdogTimer);
      this.watchdogTimer = undefined;
    }
  }

  /**
   * Schedules the next watchdog check.
   * Handles reset flag by delaying check until flag clears.
   * @returns {void}
   */
  private scheduleWatchdogCheck(): void {
    // If reset flag is set, wait before checking again
    if (this.wdReset) {
      this.watchdogTimer = setTimeout(() => this.scheduleWatchdogCheck(), 250);
      return;
    }

    // If connection is closed or offline, stop watchdog
    if (!this.connection || !this.online) {
      return;
    }

    // Schedule watchdog check in 1 second
    this.watchdogTimer = setTimeout(async () => {
      await this.performWatchdogCheck();
      
      // Schedule next check if still running and not reset
      if (!this.wdReset && this.online && this.connection) {
        this.scheduleWatchdogCheck();
      }
    }, 1000);
  }

  /**
   * Performs one watchdog health check cycle.
   * Monitors connection health, sends keepalive, and detects timeouts.
   * @returns {Promise<void>}
   */
  private async performWatchdogCheck(): Promise<void> {
    const now = Date.now() / 1000;
    const timeSinceLastRead = now - this.lastRead;

    // Update tunnel state based on last read time
    if (timeSinceLastRead > I2PInterfacePeer.I2P_PROBE_AFTER * 2) {
      if (this.i2pTunnelState !== I2PInterfacePeer.TUNNEL_STATE_STALE) {
        rnsLog('I2P tunnel became unresponsive', LogLevel.DEBUG);
      }
      this.i2pTunnelState = I2PInterfacePeer.TUNNEL_STATE_STALE;
    } else {
      this.i2pTunnelState = I2PInterfacePeer.TUNNEL_STATE_ACTIVE;
    }

    // Send keepalive if no recent writes
    if (now - this.lastWrite > I2PInterfacePeer.I2P_PROBE_AFTER) {
      try {
        if (this.connection) {
          await this.connection.write(Buffer.from([HDLC.FLAG, HDLC.FLAG]));
          this.lastWrite = Date.now() / 1000;
        }
      } catch (error) {
        rnsLog(
          `An error occurred while sending I2P keepalive: ${(error as Error).message}`,
          LogLevel.ERROR
        );
        if (this.connection) {
          await this.connection.close();
        }
        this.stopWatchdog(); // Stop on error
        return;
      }
    }

    // Check for read timeout
    if (timeSinceLastRead > I2PInterfacePeer.I2P_READ_TIMEOUT) {
      rnsLog('I2P socket is unresponsive, restarting...', LogLevel.WARNING);
      if (this.connection) {
        await this.connection.close();
      }
      this.stopWatchdog(); // Stop on timeout
      return;
    }
  }

  /**
   * CHECKED: Sets up connection event handlers for processing incoming data
   * @returns {void}
   */
  setupConnectionHandlers(): void {
    if (!this.connection) {
      rnsLog('Cannot setup handlers: connection not initialized', LogLevel.ERROR);
      return;
    }

    // Remove all previous handlers to prevent duplicates
    this.connection.removeAllListeners();

    try {
      this.lastRead = Date.now() / 1000;
      this.lastWrite = Date.now() / 1000;

      // Start watchdog timer
      this.startWatchdog();

      // Switch to appropriate framing middleware if KISS mode
      if (this.kissFraming && !(this.framingMiddleware instanceof KISSFraming)) {
        this.framingMiddleware = new KISSFraming();
      }

      // Handle incoming data with framing middleware
      this.connection.on('data', (dataIn: Buffer) => {
        if (dataIn.length > 0) {
          this.lastRead = Date.now() / 1000;

          // Use middleware to decode frames
          const frames = this.framingMiddleware.decode(dataIn);
          
          // Process each complete frame
          for (const frame of frames) {
            this.processIncoming(frame);
          }
        }
      });

      // Handle connection close
      this.connection.on('disconnect', () => {
        this.online = false;
        this.wdReset = true;

        setTimeout(() => {
          this.wdReset = false;
        }, 2000);

        if (this.initiator && !this.detached) {
          rnsLog(
            `Connection for ${this} was closed, attempting to reconnect...`,
            LogLevel.WARNING
          );
          this.reconnect();
        } else {
          rnsLog(`Connection for remote client ${this} was closed.`, LogLevel.VERBOSE);
          this.teardown().catch((error) => {
            rnsLog(`Teardown error: ${(error as Error).message}`, LogLevel.ERROR);
          });
        }
      });

      // Handle connection errors
      this.connection.on('error', (error: Error) => {
        this.online = false;
        rnsLog(
          `An interface error occurred for ${this}, the contained exception was: ${error.message}`,
          LogLevel.WARNING
        );

        if (this.initiator) {
          rnsLog('Attempting to reconnect...', LogLevel.WARNING);
          this.reconnect();
        } else {
          this.teardown().catch((err) => {
            rnsLog(`Teardown error: ${(err as Error).message}`, LogLevel.ERROR);
          });
        }
      });
    } catch (error) {
      this.online = false;
      rnsLog(
        `An interface error occurred for ${this}, the contained exception was: ${(error as Error).message}`,
        LogLevel.WARNING
      );

      if (this.initiator) {
        rnsLog('Attempting to reconnect...', LogLevel.WARNING);
        this.reconnect();
      } else {
        this.teardown().catch((err) => {
          rnsLog(`Teardown error: ${(err as Error).message}`, LogLevel.ERROR);
        });
      }
    }
  }

  /**
   * CHECKED: Tears down the interface and cleans up resources
   * @returns {Promise<void>}
   */
  private async teardown(): Promise<void> {
    if (this.initiator && !this.detached) {
      rnsLog(
        `The interface ${this} experienced an unrecoverable error and is being torn down. Restart Reticulum to attempt to open this interface again.`,
        LogLevel.ERROR
      );
      // TODO: Call RNS.panic() if configured
    } else {
      rnsLog(`The interface ${this} is being torn down.`, LogLevel.VERBOSE);
    }

    // Stop background watchdog
    this.wdReset = true;
    this.stopWatchdog();

    // Close connection
    if (this.connection) {
      try {
        await this.connection.close();
      } catch (error) {
        rnsLog(
          `Error closing connection during teardown for ${this}: ${(error as Error).message}`,
          LogLevel.DEBUG
        );
      }
      this.connection = undefined;
    }

    this.online = false;
    this.OUT = false;
    this.IN = false;

    if (this.parentInterface && this.parentInterface.spawnedInterfaces) {
      // Remove this interface from parent's spawned interfaces Map
      for (const [key, iface] of this.parentInterface.spawnedInterfaces) {
        if (iface === this) {
          this.parentInterface.spawnedInterfaces.delete(key);
          break;
        }
      }
    }

    // Emit offline event so Transport can remove this from its tracking
    this.emit('offline', 'teardown');
  }

  /**
   * String representation
   * @returns {string} String representation of the interface peer
   */
  toString(): string {
    return `I2PInterfacePeer[${this.name}]`;
  }
}

/**
 * I2PInterface provides anonymous networking through the I2P network.
 * 
 * This interface enables Reticulum to communicate over the Invisible Internet Project (I2P),
 * providing strong anonymity by default. It creates I2P tunnels for both inbound and outbound
 * connections, allowing Reticulum instances to communicate anonymously across the internet.
 * 
 * Features:
 * - I2P tunnel creation and management
 * - Peer discovery and connection establishment via I2P
 * - Automatic tunnel rebuilding on failures
 * - Multiple connection modes (client, server, both)
 * - Strong anonymity properties inherent to I2P
 * 
 * Configuration:
 * - i2p: Enable/disable I2P interface
 * - i2p_tunnels: Tunnel configuration (if custom needed)
 * 
 * Note: Requires working I2P router instance accessible via SAM protocol
 */
export class I2PInterface extends Interface {
  static readonly HW_MTU = 1064;
  static readonly BITRATE_GUESS = 256 * 1000; // 256 kbps guess for I2P
  static readonly DEFAULT_IFAC_SIZE = 16;
  /** Maximum server tunnel retry attempts before giving up */
  static readonly MAX_TUNNEL_RETRIES = 100;

  /** I2P controller managing SAM protocol and tunnels */
  i2pController: I2PController;
  /** Map of spawned peer connections (name -> peer interface) */
  spawnedInterfaces: Map<string, I2PInterfacePeer> = new Map();
  /** Peers configured during construction, connected in performInitialization */
  private configuredPeers?: string[];
  /** Base32-encoded I2P destination address */
  b32?: string;
  /** Whether this interface accepts incoming connections */
  connectable: boolean = false;
  /** Whether this interface uses I2P tunneling */
  i2pTunneled: boolean = true;

  /** IP address to bind local server to */
  bindIp: string = '127.0.0.1';
  /** Port to bind local server to */
  bindPort: number = 0;
  /** TCP server for accepting incoming connections */
  private server?: net.Server;
  /** Server tunnel retry counter persists across method invocations */
  private serverTunnelRetries: number = 0;
  /** Server tunnel monitoring timeout handle */
  private serverTunnelTimeout?: NodeJS.Timeout;

  /**
   * Returns the number of connected clients
   * @returns {number} Number of connected client peers
   */
  clientCount(): number {
    return this.spawnedInterfaces.size;
  }

  /**
   * Creates an I2PInterface instance
   * @param {ValidatedConfig} configuration Validated configuration object
   * @param {string} [storagePath] Path to RNS storage directory
   * @param {Buffer} [transportIdentityHash] Optional Transport identity hash for persistent destination paths
   */
  constructor(configuration: ValidatedConfig, storagePath?: string, transportIdentityHash?: Buffer) {
    super();

    this.hwMtu = I2PInterface.HW_MTU;
    this.bitrate = I2PInterface.BITRATE_GUESS;
    this.IN = true;
    this.OUT = false;
    this.mode = IFMode.FULL;
    this.receives = true;

    // Parse configuration
    this.name = configuration.name;
    const rnsStoragePath = storagePath ?? configuration.storagepath ?? './rns_storage';

    const peers = configuration.peers as string[] | undefined;
    this.connectable = configuration.connectable ?? false;
    this.ifacSize = configuration.ifac_size ?? I2PInterface.DEFAULT_IFAC_SIZE;
    this.ifacNetname = configuration.ifac_netname as string | undefined;
    this.ifacNetkey = configuration.ifac_netkey as string | undefined;

    // Initialize I2P controller with optional transport identity hash
    this.i2pController = new I2PController(rnsStoragePath, transportIdentityHash);

    // Store peers for later connection in performInitialization()
    this.configuredPeers = peers;

    this.online = false;
  }

  /**
   * Perform async initialization by starting I2P controller and connections
   * @returns {Promise<void>}
   * @override
   * @protected
   */
  protected async performInitialization(): Promise<void> {
    // Start I2P controller
    await this.i2pController.start();

    // Setup server socket for accepting connections (allocates port)
    this.setupServer();

    // If connectable, setup server tunnel
    if (this.connectable) {
      this.setupServerTunnel();
    }

    // Connect to configured peers
    if (this.configuredPeers) {
      this.connectToPeers(this.configuredPeers);
    }

    rnsLog('I2PInterface initialized', LogLevel.INFO);
  }

  /**
   * Sets up TCP server for accepting incoming connections
   * @returns {void}
   */
  private setupServer(): void {
    this.bindPort = this.i2pController.getFreePort();

    this.server = net.createServer((socket) => {
      this.incomingConnection(socket);
    });

    this.server.listen(this.bindPort, this.bindIp, () => {
      rnsLog(
        `I2PInterface server listening on ${this.bindIp}:${this.bindPort}`,
        LogLevel.DEBUG
      );
    });

    this.server.on('error', (error: Error) => {
      rnsLog(
        `I2PInterface server error: ${error.message}`,
        LogLevel.ERROR
      );
    });

    this.server.on('close', () => {
      rnsLog(
        `I2PInterface server closed on ${this.bindIp}:${this.bindPort}`,
        LogLevel.DEBUG
      );
    });
  }

  /**
   * Sets up server tunnel for accepting I2P connections.
   * Attempts to establish tunnel once, then recursively schedules next attempt.
   * Continues until tunnel is established, then monitors for failures.
   * @returns {void}
   */
  private setupServerTunnel(): void {
    this.attemptServerTunnel();
  }

  /**
   * Attempts one server tunnel establishment or monitors existing tunnel.
   * Recursively schedules itself to maintain persistent tunnel.
   * @returns {Promise<void>}
   */
  private async attemptServerTunnel(): Promise<void> {
    // Check if we should stop (shutdown or max retries reached)
    if (!this.i2pController.running) {
      rnsLog(`${this} Server tunnel manager stopped (controller not running)`, LogLevel.DEBUG);
      return;
    }

    if (this.serverTunnelRetries >= I2PInterface.MAX_TUNNEL_RETRIES) {
      rnsLog(
        `${this} Server tunnel terminated after ${I2PInterface.MAX_TUNNEL_RETRIES} attempts`,
        LogLevel.ERROR
      );
      this.online = false;
      return;
    }

    try {
      const success = await this.i2pController.serverTunnel(this);
      
      if (success) {
        rnsLog(`${this} Server tunnel established successfully`, LogLevel.INFO);
        
        // Reset retry counter on success
        this.serverTunnelRetries = 0;
        
        // Monitor tunnel status - check every 5 seconds
        if (!this.online || !this.i2pController.running) {
          // Tunnel went offline, restart immediately
          rnsLog(`${this} Server tunnel went offline, restarting...`, LogLevel.WARNING);
          if (this.i2pController.running) {
            setImmediate(() => this.attemptServerTunnel());
          }
        } else {
          // Tunnel still online, check again soon
          if (this.i2pController.running) {
            this.serverTunnelTimeout = setTimeout(() => this.attemptServerTunnel(), 5000);
          }
        }
      } else {
        // Tunnel establishment failed
        this.serverTunnelRetries++;
        rnsLog(
          `${this} Failed to establish server tunnel, retrying in 15 seconds... (attempt ${this.serverTunnelRetries}/${I2PInterface.MAX_TUNNEL_RETRIES})`,
          LogLevel.ERROR
        );
        this.online = false;
        
        // Retry after delay
        if (this.i2pController.running && this.serverTunnelRetries < I2PInterface.MAX_TUNNEL_RETRIES) {
          this.serverTunnelTimeout = setTimeout(() => this.attemptServerTunnel(), 15000);
        }
      }
    } catch (error) {
      this.serverTunnelRetries++;
      rnsLog(
        `Error while configuring ${this}: ${(error as Error).message} (attempt ${this.serverTunnelRetries}/${I2PInterface.MAX_TUNNEL_RETRIES})`,
        LogLevel.ERROR
      );
      rnsLog(
        'Check that I2P is installed and running, and that SAM is enabled. Retrying tunnel setup later.',
        LogLevel.ERROR
      );
      this.online = false;
      
      // Retry after delay
      if (this.i2pController.running && this.serverTunnelRetries < I2PInterface.MAX_TUNNEL_RETRIES) {
        this.serverTunnelTimeout = setTimeout(() => this.attemptServerTunnel(), 15000);
      }
    }
  }

  /**
   * Connects to configured I2P peers
   * @param {string[]} peers Array of peer I2P destinations
   * @returns {void}
   */
  private connectToPeers(peers: string[]): void {
    for (const peerAddr of peers) {
      const interfaceName = `${this.name} to ${peerAddr}`;
      const peerInterface = new I2PInterfacePeer(this, interfaceName, peerAddr);
      
      peerInterface.OUT = true;
      peerInterface.IN = true;
      peerInterface.parentCount = false;
      peerInterface.bitrate = this.bitrate;
      peerInterface.hwMtu = this.hwMtu;
      
      // Copy announce rate settings from parent
      peerInterface.announceRateTarget = this.announceRateTarget;
      peerInterface.announceRateGrace = this.announceRateGrace;
      peerInterface.announceRatePenalty = this.announceRatePenalty;
      peerInterface.mode = this.mode;
      
      // Add to spawned interfaces Map
      this.spawnedInterfaces.set(interfaceName, peerInterface);
      
      // Emit event so Transport can register the interface
      this.emit('interface-spawned', peerInterface);
      
      rnsLog(`Configured outgoing peer connection to ${peerAddr}`, LogLevel.VERBOSE);
    }
  }

  /**
   * Handles incoming connections from remote I2P peers
   * @param {net.Socket} socket The incoming socket connection
   * @returns {void}
   */
  private incomingConnection(socket: net.Socket): void {
    rnsLog('Accepting incoming I2P connection', LogLevel.VERBOSE);

    const interfaceName = `Connected peer on ${this.name}`;
    const spawnedInterface = new I2PInterfacePeer(
      this,
      interfaceName,
      undefined,
      socket
    );

    spawnedInterface.OUT = true;
    spawnedInterface.IN = true;
    spawnedInterface.parentCount = false;
    spawnedInterface.online = true;
    spawnedInterface.bitrate = this.bitrate;
    spawnedInterface.hwMtu = this.hwMtu;

    // Copy announce rate settings from parent
    spawnedInterface.announceRateTarget = this.announceRateTarget;
    spawnedInterface.announceRateGrace = this.announceRateGrace;
    spawnedInterface.announceRatePenalty = this.announceRatePenalty;
    spawnedInterface.mode = this.mode;

    // Add to spawned interfaces Map
    this.spawnedInterfaces.set(interfaceName, spawnedInterface);

    rnsLog(`Spawned new I2PInterface Peer: ${spawnedInterface}`, LogLevel.VERBOSE);

    // Emit event so Transport can register the spawned interface
    this.emit('interface-spawned', spawnedInterface);

    // Start processing connection data
    spawnedInterface.setupConnectionHandlers();
  }

  /**
   * Processes incoming data (not used for I2PInterface)
   * All data flows through spawned I2PInterfacePeer instances which track their own bandwidth
   * @param {Buffer} _data The incoming data buffer (unused)
   * @returns {void}
   */
  processIncoming(_data: Buffer): void {
    // No-op: I2PInterface doesn't directly process data
    // All incoming data is handled by spawned I2PInterfacePeer instances
  }

  /**
   * Processes outgoing data
   * This is a no-op for the parent I2PInterface. All actual data transmission
   * happens through the spawned I2PInterfacePeer instances, which are registered
   * individually with Transport. Transport calls processOutgoing() on specific
   * peer instances, not on the parent interface.
   * @param {Buffer} _data The data buffer (unused)
   * @returns {Promise<void>}
   */
  async processOutgoing(_data: Buffer): Promise<void> {
    // No-op: Data routing handled by spawned I2PInterfacePeer instances
  }

  /**
   * Tracks announcement frequency for received announcements
   * @param {boolean} [fromSpawned=false] Whether announcement is from spawned interface
   * @returns {void}
   */
  receivedAnnounce(fromSpawned: boolean = false): void {
    if (fromSpawned && this.iaFreqDeque) {
      this.iaFreqDeque.push(Date.now() / 1000);
    }
  }

  /**
   * Tracks announcement frequency for sent announcements
   * @param {boolean} [fromSpawned=false] Whether announcement is from spawned interface
   * @returns {void}
   */
  sentAnnounce(fromSpawned: boolean = false): void {
    if (fromSpawned && this.oaFreqDeque) {
      this.oaFreqDeque.push(Date.now() / 1000);
    }
  }

  /**
   * Detaches the interface and shuts down
   * @returns {Promise<void>}
   */
  async detach(): Promise<void> {
    rnsLog(`Detaching ${this}`, LogLevel.DEBUG);
    this.online = false;
    
    // Clear server tunnel timeout
    if (this.serverTunnelTimeout) {
      clearTimeout(this.serverTunnelTimeout);
      this.serverTunnelTimeout = undefined;
    }

    try {
      await this.i2pController.stop();

      if (this.server && typeof this.server.close === 'function') {
        // Remove event listeners before closing
        this.server.removeAllListeners('error');
        this.server.removeAllListeners('close');
        this.server.removeAllListeners();
        this.server.close();
      }

      this.online = false;
    } catch (error) {
      rnsLog(`Error detaching interface: ${(error as Error).message}`, LogLevel.ERROR);
    }
  }

  /**
   * String representation
   * @returns {string} String representation of the interface
   */
  toString(): string {
    return `I2PInterface[${this.name}]`;
  }
}
