// Reticulum License
//
// Copyright (c) 2016-2025 Mark Qvist
//
// Permission is hereby granted, free of charge, to any person obtaining a copy
// of this software and associated documentation files (the "Software"), to deal
// in the Software without restriction, including without limitation the rights
// to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
// copies of the Software, and to permit persons to whom the Software is
// furnished to do so, subject to the following conditions:
//
// - The Software shall not be used in any kind of system which includes amongst
//   its functions the ability to purposefully do harm to human beings.
//
// - The Software shall not be used, directly or indirectly, in the creation of
//   an artificial intelligence, machine learning or language model training
//   dataset, including but not limited to any use that contributes to the
//   training or development of such a model or algorithm.
//
// - The above copyright notice and this permission notice shall be included in
//   all copies or substantial portions of the Software.
//
// THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
// IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
// FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
// AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
// LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
// OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
// SOFTWARE.

// TypeScript implementation of I2PInterface.py from Reticulum
// NOTE: I2P tunnel management with async event loop support

import * as net from 'net';
import { Interface, IFMode, HDLC, KISS } from './Interface';
import { rnsLog, LogLevel } from '../RNS';
import { Reticulum } from '../Reticulum';
import * as Cryptography from '../Cryptography';
import { Identity } from '../Identity';
import { IFAC_SALT } from '../Constants';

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
  rnsStoragePath: string;
  storagePath: string;
  running: boolean = false;
  ready: boolean = false;

  private clientTunnels: Map<string, boolean> = new Map();
  private serverTunnels: Map<string, boolean> = new Map();
  private i2plibTunnels: Map<string, any> = new Map();
  private samAddress: string = '127.0.0.1';
  private samPort: number = 7656;
  private samSocket?: net.Socket;
  private samSessionId?: string;
  private samDestination?: string;

  /**
   * Creates an I2PController instance
   * @param rnsStoragePath Path to RNS storage directory
   */
  constructor(rnsStoragePath: string) {
    this.rnsStoragePath = rnsStoragePath;
    this.storagePath = `${rnsStoragePath}/i2p`;
    rnsLog('I2PController initialized', LogLevel.DEBUG);
  }

  /**
   * Starts the I2P controller and initializes SAM connection
   * CHECKED
   */
  async start(): Promise<void> {
    try {
      this.running = true;
      
      // Connect to I2P SAM bridge
      rnsLog('Connecting to I2P SAM bridge...', LogLevel.DEBUG);
      await this.connectToSAM();
      
      // Send HELLO command
      await this.samHello();
      
      // Create SAM session
      await this.samSessionCreate();
      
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
   * Gets a free local port
   * CHECKED
   * @returns An available port number
   */
  getFreePort(): number {
    // TODO: Implement actual port allocation using system utilities
    // For now return a port in the ephemeral range
    return Math.floor(Math.random() * (65535 - 49152) + 49152);
  }

  /**
   * Stops a specific tunnel
   * CHECKED
   * @param i2pTunnel The tunnel instance to stop
   */
  private async stopTunnel(i2pTunnel: any): Promise<void> {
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
   * @param owner The owning interface
   * @param i2pDestination Target I2P destination
   * @returns Promise that resolves when tunnel is ready
   */
  async clientTunnel(owner: any, i2pDestination: string): Promise<boolean> {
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

      // Now forward the local port to this tunnel socket
      const server = net.createServer((clientSocket) => {
        // Pipe data between client socket and I2P tunnel
        clientSocket.pipe(tunnelSocket);
        tunnelSocket.pipe(clientSocket);

        clientSocket.on('error', () => clientSocket.destroy());
        tunnelSocket.on('error', () => {
          clientSocket.destroy();
          tunnelSocket.destroy();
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
      this.clientTunnels.set(i2pDestination, false);
      return false;
    }
  }

  /**
   * Creates and manages a server tunnel for accepting connections
   * CHECKED
   * @param owner The owning interface
   * @returns Promise that resolves when tunnel is ready
   */
  async serverTunnel(owner: any): Promise<boolean> {
    try {
      if (!this.ready || !this.samSessionId) {
        rnsLog('I2PController is not ready for server tunnel', LogLevel.ERROR);
        return false;
      }

      rnsLog(`${owner} Bringing up I2P endpoint, this may take a while...`, LogLevel.INFO);

      // Create a new SAM socket for accepting connections
      const tunnelSocket = net.createConnection({
        host: this.samAddress,
        port: this.samPort
      });

      await new Promise<void>((resolve, reject) => {
        tunnelSocket.once('connect', resolve);
        tunnelSocket.once('error', reject);
      });

      // Send STREAM ACCEPT command
      const command = `STREAM ACCEPT ID=${this.samSessionId} SILENT=false\n`;
      tunnelSocket.write(command);

      // Wait for first connection (or status)
      tunnelSocket.on('data', (data) => {
        const response = data.toString().trim();
        
        if (response.startsWith('STREAM STATUS')) {
          const resultMatch = response.match(/RESULT=(\w+)/);
          if (resultMatch && resultMatch[1] === 'OK') {
            // New connection established, forward to local server
            tunnelSocket.removeAllListeners('data');
            
            const clientSocket = net.createConnection({
              host: owner.bindIp,
              port: owner.bindPort
            });

            clientSocket.on('connect', () => {
              // Pipe data bidirectionally
              tunnelSocket.pipe(clientSocket);
              clientSocket.pipe(tunnelSocket);
            });

            clientSocket.on('error', () => {
              clientSocket.destroy();
              tunnelSocket.destroy();
            });

            tunnelSocket.on('error', () => {
              clientSocket.destroy();
              tunnelSocket.destroy();
            });
          }
        }
      });

      owner.b32 = this.samDestination;
      owner.online = true;
      
      this.i2plibTunnels.set('server', { socket: tunnelSocket });
      
      rnsLog(`${owner} endpoint setup complete. Destination: ${this.samDestination}`, LogLevel.VERBOSE);

      return true;
    } catch (error) {
      rnsLog(`Error setting up server tunnel: ${(error as Error).message}`, LogLevel.ERROR);
      return false;
    }
  }

  /**
   * Gets the event loop (compatibility method)
   * In Node.js, we use Promise-based async/await instead
   * @returns undefined (event loop managed by Node.js)
   */
  getLoop(): undefined {
    return undefined;
  }

  /**
   * Connects to the I2P SAM bridge
   * CHECKED
   */
  private async connectToSAM(): Promise<void> {
    return new Promise((resolve, reject) => {
      this.samSocket = net.createConnection({
        host: this.samAddress,
        port: this.samPort
      });

      this.samSocket.once('connect', () => {
        rnsLog(`Connected to I2P SAM at ${this.samAddress}:${this.samPort}`, LogLevel.DEBUG);
        resolve();
      });

      this.samSocket.once('error', (error) => {
        reject(new Error(`Failed to connect to I2P SAM: ${error.message}`));
      });

      this.samSocket.setTimeout(10000);
    });
  }

  /**
   * Sends SAM HELLO command and verifies response
   * CHECKED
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
    if (resultMatch && resultMatch[1] !== 'OK') {
      throw new Error(`SAM HELLO returned: ${resultMatch[1]}`);
    }
    
    rnsLog('SAM HELLO handshake successful', LogLevel.DEBUG);
  }

  /**
   * Creates a SAM session with a transient destination
   * CHECKED
   */
  private async samSessionCreate(): Promise<void> {
    this.samSessionId = `reticulum-${Date.now()}-${Math.random().toString(36).substring(7)}`;
    
    // Use TRANSIENT style for ephemeral destination
    const command = `SESSION CREATE STYLE=STREAM ID=${this.samSessionId} DESTINATION=TRANSIENT\n`;
    
    const response = await this.samCommand(command);
    
    if (!response.startsWith('SESSION STATUS')) {
      throw new Error(`SAM SESSION CREATE failed: ${response}`);
    }
    
    const resultMatch = response.match(/RESULT=(\w+)/);
    if (resultMatch && resultMatch[1] !== 'OK') {
      throw new Error(`SAM SESSION CREATE returned: ${resultMatch[1]}`);
    }
    
    // Extract the destination
    const destMatch = response.match(/DESTINATION=([^\s]+)/);
    if (destMatch) {
      this.samDestination = destMatch[1];
      rnsLog('SAM session created with destination', LogLevel.DEBUG);
    }
  }

  /**
   * Sends a command to SAM and waits for response
   * CHECKED
   */
  private async samCommand(command: string): Promise<string> {
    return new Promise((resolve, reject) => {
      if (!this.samSocket) {
        reject(new Error('SAM socket not connected'));
        return;
      }

      const timeout = setTimeout(() => {
        reject(new Error('SAM command timeout'));
      }, 10000);

      const onData = (data: Buffer) => {
        clearTimeout(timeout);
        this.samSocket?.removeListener('data', onData);
        resolve(data.toString().trim());
      };

      this.samSocket.once('data', onData);
      this.samSocket.write(command);
    });
  }

  /**
   * Closes the SAM connection
   * CHECKED
   */
  private closeSAM(): void {
    if (this.samSocket) {
      try {
        this.samSocket.destroy();
        this.samSocket = undefined;
      } catch (error) {
        rnsLog(`Error closing SAM socket: ${(error as Error).message}`, LogLevel.ERROR);
      }
    }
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

  parentCount: boolean = true;
  name: string;
  initiator: boolean = false;
  reconnecting: boolean = false;
  neverConnected: boolean = true;
  writing: boolean = false;
  detached: boolean = false;
  kissFraming: boolean = false;
  i2pTunneled: boolean = true;
  i2pTunnelReady: boolean = false;
  lastRead: number = 0;
  lastWrite: number = 0;
  wdReset: boolean = false;
  i2pTunnelState: number = I2PInterfacePeer.TUNNEL_STATE_INIT;

  targetI2pDest?: string;
  socket?: net.Socket;
  targetIp?: string;
  targetPort?: number;
  bindIp?: string;
  bindPort?: number;
  localAddr?: [string, number];

  i2pDest?: any;
  b32?: string;
  awaitingI2pTunnel: boolean = false;
  wantsTunnel: boolean = false;
  maxReconnectTries?: number;

  private readWatchdogAbortController?: AbortController;

  /**
   * Creates an I2PInterfacePeer instance
   * @param parentInterface The parent I2P interface
   * @param name Peer name
   * @param targetI2pDest Target I2P destination
   * @param connectedSocket Existing socket
   * @param maxReconnectTries Maximum reconnection attempts
   */
  constructor(
    parentInterface: I2PInterface,
    name: string,
    targetI2pDest?: string,
    connectedSocket?: net.Socket,
    maxReconnectTries?: number
  ) {
    super();

    this.hwMtu = 1064;
    this.IN = true;
    this.OUT = false;
    this.parentInterface = parentInterface;
    this.name = name;
    this.mode = IFMode.FULL;
    this.bitrate = I2PInterface.BITRATE_GUESS;
    this.i2pTunneled = true;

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
      this.receives = true;
      this.targetIp = undefined;
      this.targetPort = undefined;
      this.socket = connectedSocket;
      this.setSocketTimeouts();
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
   */
  private initializeIfacCredentials(): void {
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

    const ifacOriginHash = Cryptography.fullHash(ifacOrigin);
    this.ifacKey = Cryptography.hkdf(
      64,
      ifacOriginHash,
      IFAC_SALT,
      undefined
    );

    this.ifacIdentity = Identity.fromBytes(this.ifacKey);
    this.ifacSignature = this.ifacIdentity.sign(
      Cryptography.fullHash(this.ifacKey)
    );
  }

  /**
   * CHECKED: Sets platform-specific socket timeout options
   */
  private setSocketTimeouts(): void {
    if (!this.socket) return;

    try {
      // Enable TCP keepalive
      // Node.js keepalive: setKeepAlive(enable, initialDelay in ms)
      this.socket.setKeepAlive(true, I2PInterfacePeer.I2P_PROBE_AFTER * 1000);
      
      // Disable Nagle's algorithm for low latency
      this.socket.setNoDelay(true);

      // Set socket timeout for read operations (in ms)
      // This will emit 'timeout' event if no data is received
      this.socket.setTimeout(I2PInterfacePeer.I2P_READ_TIMEOUT * 1000);

      // Note: Node.js doesn't expose low-level socket options like TCP_USER_TIMEOUT
      // or TCP_KEEPIDLE directly. The above methods provide equivalent functionality.
    } catch (error) {
      rnsLog(
        `Error setting socket timeouts: ${(error as Error).message}`,
        LogLevel.ERROR
      );
    }
  }

  /**
   * CHECKED: Safely shuts down a socket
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
   * CHECKED: Sets up client tunnel to remote I2P destination
   * Runs asynchronously in background, retrying until tunnel is established
   */
  private setupClientTunnel(): void {
    // Tunnel setup job - runs until tunnel is ready
    const tunnelJob = async () => {
      while (this.awaitingI2pTunnel) {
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
              `${this} I2P control process experienced an error, requesting new tunnel...`,
              LogLevel.ERROR
            );
            this.awaitingI2pTunnel = true;
          }
        } catch (error) {
          rnsLog(
            `Error while configuring ${this}: ${(error as Error).message}`,
            LogLevel.ERROR
          );
          rnsLog(
            'Check that I2P is installed and running, and that SAM is enabled. Retrying tunnel setup later.',
            LogLevel.ERROR
          );
        }
        await this.sleep(8);
      }
    };

    // Wait job - waits for tunnel to be ready, then connects
    const waitJob = async () => {
      // Wait for tunnel to be established
      while (this.awaitingI2pTunnel) {
        await this.sleep(0.25);
      }
      await this.sleep(2);

      // Set tunnel flag if not using KISS framing
      if (!this.kissFraming) {
        this.wantsTunnel = true;
      }

      // Attempt initial connection
      const connected = await this.connect(true);
      if (!connected) {
        // Start reconnection loop in background
        this.reconnect().catch((error) => {
          rnsLog(
            `Reconnection error: ${(error as Error).message}`,
            LogLevel.ERROR
          );
        });
      }
    };

    // Start both jobs in background
    tunnelJob().catch((error) => {
      rnsLog(`Tunnel job error: ${(error as Error).message}`, LogLevel.ERROR);
    });

    waitJob().catch((error) => {
      rnsLog(`Wait job error: ${(error as Error).message}`, LogLevel.ERROR);
    });
  }

  /**
   * CHECKED: Detaches the interface and closes socket
   */
  async detach(): Promise<void> {
    rnsLog(`Detaching ${this}`, LogLevel.DEBUG);

    if (this.socket) {
      try {
        this.detached = true;
        await this.shutdownSocket(this.socket);
        this.socket = undefined;
      } catch (error) {
        rnsLog(
          `Error closing socket for ${this}: ${(error as Error).message}`,
          LogLevel.ERROR
        );
      }
    }
  }

  /**
   * CHECKED: Connects to the target I2P destination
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

      // Create socket and connect
      this.socket = net.createConnection({
        host: this.targetIp,
        port: this.targetPort
      });

      // Wait for connection to establish
      await new Promise<void>((resolve, reject) => {
        const onConnect = () => {
          this.socket?.removeListener('error', onError);
          resolve();
        };

        const onError = (err: Error) => {
          this.socket?.removeListener('connect', onConnect);
          reject(err);
        };

        this.socket?.once('connect', onConnect);
        this.socket?.once('error', onError);
      });

      rnsLog(`Connected to I2P tunnel via ${this.targetIp}:${this.targetPort}`, LogLevel.INFO);

      this.setSocketTimeouts();
      this.online = true;
      this.writing = false;
      this.neverConnected = false;

      if (!this.kissFraming && this.wantsTunnel) {
        this.owner.synthesizeTunnel(this);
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
   * CHECKED: Attempts to reconnect to the remote peer
   */
  async reconnect(): Promise<void> {
    if (this.initiator) {
      if (!this.reconnecting) {
        this.reconnecting = true;
        let attempts = 0;

        while (!this.online) {
          await this.sleep(I2PInterfacePeer.RECONNECT_WAIT);
          attempts++;

          if (
            this.maxReconnectTries !== undefined &&
            attempts > this.maxReconnectTries
          ) {
            rnsLog(`Max reconnection attempts reached for ${this}`, LogLevel.ERROR);
            await this.teardown();
            break;
          }

          try {
            await this.connect();
          } catch (error) {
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
          }
        }

        if (this.online) {
          if (!this.neverConnected) {
            rnsLog(`${this} Re-established connection via I2P tunnel`, LogLevel.INFO);
          }

          this.reconnecting = false;
          this.setupSocketHandlers();

          if (!this.kissFraming && this.wantsTunnel) {
            this.owner.synthesizeTunnel(this);
          }
        } else {
          this.reconnecting = false;
        }
      }
    } else {
      rnsLog(
        'Attempt to reconnect on a non-initiator I2P interface. This should not happen.',
        LogLevel.ERROR
      );
      throw new Error('Attempt to reconnect on a non-initiator I2P interface');
    }
  }

  /**
   * CHECKED: Processes incoming data
   */
  private processIncoming(data: Buffer): void {
    this.rxb += data.length;
    if (this.parentInterface && this.parentCount) {
      this.parentInterface.rxb += data.length;
    }

    if (this.owner) {
      this.owner.inbound(data, this);
    }
  }

  /**
   * CHECKED: Processes outgoing data
   */
  async processOutgoing(data: Buffer): Promise<void> {
    if (!this.online) return;

    while (this.writing) {
      await this.sleep(0.001);
    }

    try {
      this.writing = true;

      let frameData: Buffer;
      if (this.kissFraming) {
        const escaped = KISS.escape(data);
        frameData = Buffer.concat([
          Buffer.from([KISS.FEND, KISS.CMD_DATA]),
          escaped,
          Buffer.from([KISS.FEND]),
        ]);
      } else {
        const escaped = HDLC.escape(data);
        frameData = Buffer.concat([
          Buffer.from([HDLC.FLAG]),
          escaped,
          Buffer.from([HDLC.FLAG]),
        ]);
      }

      if (this.socket) {
        this.socket.write(frameData);
      }

      this.writing = false;
      this.txb += frameData.length;
      this.lastWrite = Date.now() / 1000;

      if (this.parentInterface && this.parentCount) {
        this.parentInterface.txb += frameData.length;
      }
    } catch (error) {
      rnsLog(
        `Exception occurred while transmitting via ${this}, tearing down interface`,
        LogLevel.ERROR
      );
      rnsLog(`The contained exception was: ${(error as Error).message}`, LogLevel.ERROR);
      await this.teardown();
    }
  }

  /**
   * CHECKED: Monitors tunnel health and sends keepalive
   * Runs in background to track I2P tunnel state and send keepalive packets
   */
  private async readWatchdog(): Promise<void> {
    // Wait for any pending reset
    while (this.wdReset) {
      await this.sleep(0.25);
    }

    let shouldRun = true;
    try {
      while (shouldRun && !this.wdReset) {
        await this.sleep(1);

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
            if (this.socket) {
              this.socket.write(Buffer.from([HDLC.FLAG, HDLC.FLAG]));
            }
          } catch (error) {
            rnsLog(
              `An error occurred while sending I2P keepalive: ${(error as Error).message}`,
              LogLevel.ERROR
            );
            if (this.socket) {
              await this.shutdownSocket(this.socket);
            }
            shouldRun = false;
          }
        }

        // Check for read timeout
        if (timeSinceLastRead > I2PInterfacePeer.I2P_READ_TIMEOUT) {
          rnsLog('I2P socket is unresponsive, restarting...', LogLevel.WARNING);
          if (this.socket) {
            await this.shutdownSocket(this.socket);
          }
          shouldRun = false;
        }
      }
    } finally {
      this.wdReset = false;
    }
  }

  /**
   * CHECKED: Sets up socket event handlers for processing incoming data
   * Node.js sockets are event-driven, not blocking loops like Python
   */
  setupSocketHandlers(): void {
    try {
      this.lastRead = Date.now() / 1000;
      this.lastWrite = Date.now() / 1000;

      // Start watchdog in background
      this.readWatchdog().catch((error) => {
        rnsLog(`Watchdog error: ${(error as Error).message}`, LogLevel.ERROR);
      });

      let inFrame = false;
      let escape = false;
      let dataBuffer = Buffer.alloc(0);
      let command = KISS.CMD_UNKNOWN;

      if (!this.socket) {
        return;
      }

      this.socket.on('data', (dataIn: Buffer) => {
        if (dataIn.length > 0) {
          let pointer = 0;
          this.lastRead = Date.now() / 1000;

          while (pointer < dataIn.length) {
            let byte = dataIn[pointer];
            pointer++;

            if (this.kissFraming) {
              // KISS framing read loop
              if (inFrame && byte === KISS.FEND && command === KISS.CMD_DATA) {
                inFrame = false;
                this.processIncoming(dataBuffer);
                dataBuffer = Buffer.alloc(0);
              } else if (byte === KISS.FEND) {
                inFrame = true;
                command = KISS.CMD_UNKNOWN;
                dataBuffer = Buffer.alloc(0);
              } else if (inFrame && dataBuffer.length < this.hwMtu) {
                if (dataBuffer.length === 0 && command === KISS.CMD_UNKNOWN) {
                  byte = byte & 0x0f;
                  command = byte;
                } else if (command === KISS.CMD_DATA) {
                  if (byte === KISS.FESC) {
                    escape = true;
                  } else {
                    if (escape) {
                      if (byte === KISS.TFEND) {
                        byte = KISS.FEND;
                      } else if (byte === KISS.TFESC) {
                        byte = KISS.FESC;
                      }
                      escape = false;
                    }
                    dataBuffer = Buffer.concat([dataBuffer, Buffer.from([byte])]);
                  }
                }
              }
            } else {
              // HDLC framing read loop
              if (inFrame && byte === HDLC.FLAG) {
                inFrame = false;
                this.processIncoming(dataBuffer);
                dataBuffer = Buffer.alloc(0);
              } else if (byte === HDLC.FLAG) {
                inFrame = true;
                dataBuffer = Buffer.alloc(0);
              } else if (inFrame && dataBuffer.length < this.hwMtu) {
                if (byte === HDLC.ESC) {
                  escape = true;
                } else {
                  if (escape) {
                    if (byte === (HDLC.FLAG ^ HDLC.ESC_MASK)) {
                      byte = HDLC.FLAG;
                    } else if (byte === (HDLC.ESC ^ HDLC.ESC_MASK)) {
                      byte = HDLC.ESC;
                    }
                    escape = false;
                  }
                  dataBuffer = Buffer.concat([dataBuffer, Buffer.from([byte])]);
                }
              }
            }
          }
        } else {
          this.online = false;
          this.wdReset = true;

          setTimeout(() => {
            this.wdReset = false;
          }, 2000);

          if (this.initiator && !this.detached) {
            rnsLog(
              `Socket for ${this} was closed, attempting to reconnect...`,
              LogLevel.WARNING
            );
            this.reconnect().catch((error) => {
              rnsLog(
                `Reconnection error: ${(error as Error).message}`,
                LogLevel.ERROR
              );
            });
          } else {
            rnsLog(`Socket for remote client ${this} was closed.`, LogLevel.VERBOSE);
            this.teardown().catch((error) => {
              rnsLog(`Teardown error: ${(error as Error).message}`, LogLevel.ERROR);
            });
          }
        }
      });

      this.socket.on('error', (error: Error) => {
        this.online = false;
        rnsLog(
          `An interface error occurred for ${this}, the contained exception was: ${error.message}`,
          LogLevel.WARNING
        );

        if (this.initiator) {
          rnsLog('Attempting to reconnect...', LogLevel.WARNING);
          this.reconnect().catch((err) => {
            rnsLog(`Reconnection error: ${(err as Error).message}`, LogLevel.ERROR);
          });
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
        this.reconnect().catch((err) => {
          rnsLog(`Reconnection error: ${(err as Error).message}`, LogLevel.ERROR);
        });
      } else {
        this.teardown().catch((err) => {
          rnsLog(`Teardown error: ${(err as Error).message}`, LogLevel.ERROR);
        });
      }
    }
  }

  /**
   * CHECKED: Tears down the interface and cleans up resources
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

    // Close socket
    if (this.socket) {
      await this.shutdownSocket(this.socket);
      this.socket = undefined;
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

    // Remove from Transport.interfaces
    if (this.owner) {
      const transportInterfaces = this.owner.interfaces;
      if (Array.isArray(transportInterfaces)) {
        const index = transportInterfaces.indexOf(this);
        if (index !== -1) {
          transportInterfaces.splice(index, 1);
        }
      }
    }
  }

  /**
   * Sleep utility for async operations
   * CHECKED
   */
  private sleep(seconds: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, seconds * 1000));
  }

  /**
   * String representation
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

  i2pController: I2PController;
  spawnedInterfaces: Map<string, I2PInterfacePeer> = new Map();
  b32?: string;
  connectable: boolean = false;
  i2pTunneled: boolean = true;

  private bindIp: string = '127.0.0.1';
  private bindPort: number = 0;
  private server?: net.Server;

  /**
   * Returns the number of connected clients
   */
  clientCount(): number {
    return this.spawnedInterfaces.size;
  }

  /**
   * Creates an I2PInterface instance
   * @param configuration Configuration object (not yet validated - TODO: create schema)
   * @param storagePath Path to RNS storage directory
   */
  constructor(configuration: any, storagePath?: string) {
    super();

    this.hwMtu = I2PInterface.HW_MTU;
    this.bitrate = I2PInterface.BITRATE_GUESS;
    this.IN = true;
    this.OUT = false;
    this.mode = IFMode.FULL;
    this.receives = true;

    // Parse configuration
    this.name = configuration.name || 'I2P';
    const rnsStoragePath = storagePath ?? './rns_storage';

    const peers = Array.isArray(configuration.peers) ? configuration.peers : undefined;
    this.connectable = configuration.connectable === true;
    this.ifacSize = configuration.ifac_size || I2PInterface.DEFAULT_IFAC_SIZE;
    this.ifacNetname = configuration.ifac_netname;
    this.ifacNetkey = configuration.ifac_netkey;

    // Initialize I2P controller
    this.i2pController = new I2PController(rnsStoragePath);

    // Get initial port allocation
    this.bindPort = this.i2pController.getFreePort();

    // Start I2P controller asynchronously
    this.i2pController.start().catch((error) => {
      rnsLog(
        `Failed to start I2PController: ${(error as Error).message}`,
        LogLevel.ERROR
      );
    });

    // Setup server socket for accepting connections
    this.setupServer();

    // If connectable, setup server tunnel
    if (this.connectable) {
      this.setupServerTunnel();
    }

    // Connect to configured peers
    if (peers) {
      this.connectToPeers(peers);
    }

    this.online = false;
    rnsLog('I2PInterface initialized', LogLevel.INFO);
  }

  /**
   * Sets up TCP server for accepting incoming connections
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
  }

  /**
   * Sets up server tunnel for accepting I2P connections
   */
  private setupServerTunnel(): void {
    // TODO: Implement async server tunnel setup
    const tunnelSetupLoop = async () => {
      while (true) {
        try {
          const success = await this.i2pController.serverTunnel(this);
          if (!success) {
            rnsLog(`${this} I2P control process experienced an error, requesting new tunnel...`, LogLevel.ERROR);
            this.online = false;
          }
        } catch (error) {
          rnsLog(
            `Error while configuring ${this}: ${(error as Error).message}`,
            LogLevel.ERROR
          );
          rnsLog(
            'Check that I2P is installed and running, and that SAM is enabled. Retrying tunnel setup later.',
            LogLevel.ERROR
          );
        }

        await this.sleep(15);
      }
    };

    tunnelSetupLoop().catch((error) => {
      rnsLog(`Server tunnel loop error: ${(error as Error).message}`, LogLevel.ERROR);
    });
  }

  /**
   * Connects to configured I2P peers
   */
  private connectToPeers(peers: string[]): void {
    for (const peerAddr of peers) {
      const interfaceName = `${this.name} to ${peerAddr}`;
      const peerInterface = new I2PInterfacePeer(this, interfaceName, peerAddr);
      peerInterface.OUT = true;
      peerInterface.IN = true;
      peerInterface.parentInterface = this;
      peerInterface.parentCount = false;
      peerInterface.owner = this.owner;
      
      // Add to spawned interfaces Map
      this.spawnedInterfaces.set(interfaceName, peerInterface);
      
      // Add to Transport.interfaces
      if (this.owner && Array.isArray(this.owner.interfaces)) {
        this.owner.interfaces.push(peerInterface);
      }
    }
  }

  /**
   * Handles incoming connections from remote I2P peers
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
    spawnedInterface.parentInterface = this;
    spawnedInterface.online = true;
    spawnedInterface.bitrate = this.bitrate;
    spawnedInterface.hwMtu = this.hwMtu;

    // Copy interface configuration
    spawnedInterface.ifacSize = this.ifacSize;
    spawnedInterface.ifacNetname = this.ifacNetname;
    spawnedInterface.ifacNetkey = this.ifacNetkey;

    spawnedInterface.announceRateTarget = this.announceRateTarget;
    spawnedInterface.announceRateGrace = this.announceRateGrace;
    spawnedInterface.announceRatePenalty = this.announceRatePenalty;
    spawnedInterface.mode = this.mode;
    spawnedInterface.owner = this.owner;

    // Add to spawned interfaces Map
    this.spawnedInterfaces.set(interfaceName, spawnedInterface);

    rnsLog(`Spawned new I2PInterface Peer: ${spawnedInterface}`, LogLevel.VERBOSE);

    // Add to Transport.interfaces
    if (this.owner && Array.isArray(this.owner.interfaces)) {
      this.owner.interfaces.push(spawnedInterface);
    }

    // Start processing socket data
    spawnedInterface.setupSocketHandlers();
  }

  /**
   * Processes incoming data (not used for I2PInterface)
   */
  processIncoming(data: Buffer): void {
    this.rxb += data.length;
  }

  /**
   * Processes outgoing data
   */
  async processOutgoing(data: Buffer): Promise<void> {
    // Route data to all spawned peer interfaces
    for (const peer of this.spawnedInterfaces.values()) {
      try {
        await peer.processOutgoing(data);
      } catch (error) {
        rnsLog(
          `Error sending data to peer ${peer}: ${(error as Error).message}`,
          LogLevel.ERROR
        );
      }
    }
    this.txb += data.length;
  }

  /**
   * Tracks announcement frequency for received announcements
   */
  receivedAnnounce(fromSpawned: boolean = false): void {
    if (fromSpawned && this.iaFreqDeque) {
      this.iaFreqDeque.push(Date.now() / 1000);
    }
  }

  /**
   * Tracks announcement frequency for sent announcements
   */
  sentAnnounce(fromSpawned: boolean = false): void {
    if (fromSpawned && this.oaFreqDeque) {
      this.oaFreqDeque.push(Date.now() / 1000);
    }
  }

  /**
   * Detaches the interface and shuts down
   */
  async detach(): Promise<void> {
    rnsLog(`Detaching ${this}`, LogLevel.DEBUG);

    try {
      await this.i2pController.stop();

      if (this.server && typeof this.server.close === 'function') {
        this.server.close();
      }

      this.online = false;
    } catch (error) {
      rnsLog(`Error detaching interface: ${(error as Error).message}`, LogLevel.ERROR);
    }
  }

  /**
   * Sleep utility for async operations
   */
  private sleep(seconds: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, seconds * 1000));
  }

  /**
   * String representation
   */
  toString(): string {
    return `I2PInterface[${this.name}]`;
  }
}
