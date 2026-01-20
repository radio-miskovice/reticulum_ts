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

import { Interface, IFMode, HDLC, KISS } from './Interface';
import { rnsLog, LogLevel } from '../RNS';
import { Reticulum } from '../Reticulum';

/**
 * I2P controller for managing tunnels
 */
export class I2PController {
  rnsStoragePath: string;
  storagePath: string;
  running: boolean = false;
  ready: boolean = false;

  private clientTunnels: Map<string, boolean> = new Map();
  private serverTunnels: Map<string, boolean> = new Map();
  private i2plibTunnels: Map<string, any> = new Map();
  private samAddress?: string;

  /**
   * Creates an I2PController instance
   * @param rnsStoragePath Path to RNS storage directory
   */
  constructor(rnsStoragePath: string) {
    this.rnsStoragePath = rnsStoragePath;
    this.storagePath = `${rnsStoragePath}/i2p`;
    this.samAddress = undefined;
    rnsLog('I2PController initialized', LogLevel.DEBUG);
  }

  /**
   * Starts the I2P controller and initializes SAM connection
   */
  async start(): Promise<void> {
    try {
      this.running = true;
      // TODO: Initialize I2P tunneling via SAM API
      // This will connect to the I2P daemon and establish SAM session
      this.ready = true;
      rnsLog('I2PController started', LogLevel.INFO);
    } catch (error) {
      this.ready = false;
      this.running = false;
      rnsLog(`Error starting I2PController: ${(error as Error).message}`, LogLevel.ERROR);
      throw error;
    }
  }

  /**
   * Stops the I2P controller and closes all tunnels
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

      this.running = false;
      this.ready = false;
      rnsLog('I2PController stopped', LogLevel.DEBUG);
    } catch (error) {
      rnsLog(`Error stopping I2PController: ${(error as Error).message}`, LogLevel.ERROR);
    }
  }

  /**
   * Gets a free local port
   * @returns An available port number
   */
  getFreePort(): number {
    // TODO: Implement actual port allocation using system utilities
    // For now return a port in the ephemeral range
    return Math.floor(Math.random() * (65535 - 49152) + 49152);
  }

  /**
   * Stops a specific tunnel
   * @param i2pTunnel The tunnel instance to stop
   */
  private async stopTunnel(i2pTunnel: any): Promise<void> {
    try {
      if (i2pTunnel && typeof i2pTunnel.stop === 'function') {
        await i2pTunnel.stop();
      }
    } catch (error) {
      rnsLog(`Error stopping tunnel: ${(error as Error).message}`, LogLevel.ERROR);
    }
  }

  /**
   * Creates and manages a client tunnel to an I2P destination
   * @param owner The owning interface
   * @param i2pDestination Target I2P destination
   * @returns Promise that resolves when tunnel is ready
   */
  async clientTunnel(owner: any, i2pDestination: string): Promise<boolean> {
    try {
      if (!this.ready) {
        rnsLog('I2PController is not ready for client tunnel', LogLevel.ERROR);
        return false;
      }

      this.clientTunnels.set(i2pDestination, false);
      this.i2plibTunnels.set(i2pDestination, undefined);

      rnsLog(
        `Bringing up I2P tunnel to ${owner}, this may take a while...`,
        LogLevel.INFO
      );

      // TODO: Create actual tunnel via SAM API
      // const tunnel = new i2plib.ClientTunnel(i2pDestination, owner.localAddr);
      // this.i2plibTunnels.set(i2pDestination, tunnel);
      // await tunnel.run();

      this.clientTunnels.set(i2pDestination, true);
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
   * @param owner The owning interface
   * @returns Promise that resolves when tunnel is ready
   */
  async serverTunnel(owner: any): Promise<boolean> {
    try {
      if (!this.ready) {
        rnsLog('I2PController is not ready for server tunnel', LogLevel.ERROR);
        return false;
      }

      rnsLog(`${owner} Bringing up I2P endpoint, this may take a while...`, LogLevel.INFO);

      // TODO: Create server tunnel via SAM API
      // Generate or load I2P destination keypair
      // const tunnel = new i2plib.ServerTunnel((owner.bindIp, owner.bindPort));
      // this.i2plibTunnels.set(owner.b32, tunnel);
      // await tunnel.run();

      owner.online = true;
      rnsLog(`${owner} endpoint setup complete`, LogLevel.VERBOSE);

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
}

/**
 * I2P interface peer connection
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

  parentInterface: I2PInterface;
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
  socket?: any;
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

  ifacSize?: number;
  ifacNetname?: string;
  ifacNetkey?: string;
  private ifacKey?: Buffer;
  private ifacIdentity?: any;
  private ifacSignature?: Buffer;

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
    connectedSocket?: any,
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
   * Initialize interface authentication credentials
   */
  private initializeIfacCredentials(): void {
    // TODO: Implement IFAC (Interface Authentication Credentials)
    // This involves calculating ifac_key and ifac_identity
  }

  /**
   * Sets platform-specific socket timeout options
   */
  private setSocketTimeouts(): void {
    if (!this.socket) return;

    try {
      const platform = process.platform;

      if (platform === 'linux') {
        this.setTimeoutsLinux();
      } else if (platform === 'darwin') {
        this.setTimeoutsMacOS();
      }
    } catch (error) {
      rnsLog(
        `Error setting socket timeouts: ${(error as Error).message}`,
        LogLevel.ERROR
      );
    }
  }

  /**
   * Sets Linux-specific socket keepalive options
   */
  private setTimeoutsLinux(): void {
    if (!this.socket) return;
    // TODO: Implement Linux socket options
    // socket.setsockopt(socket.IPPROTO_TCP, socket.TCP_USER_TIMEOUT, ...)
  }

  /**
   * Sets macOS-specific socket keepalive options
   */
  private setTimeoutsMacOS(): void {
    if (!this.socket) return;
    // TODO: Implement macOS socket options
    // socket.setsockopt(socket.SOL_SOCKET, socket.SO_KEEPALIVE, ...)
  }

  /**
   * Safely shuts down a socket
   */
  private shutdownSocket(targetSocket: any): void {
    if (!targetSocket) return;

    try {
      if (typeof targetSocket.destroy === 'function') {
        targetSocket.destroy();
      }
    } catch (error) {
      rnsLog(
        `Error shutting down socket for ${this}: ${(error as Error).message}`,
        LogLevel.ERROR
      );
    }
  }

  /**
   * Sets up client tunnel to remote I2P destination
   */
  private setupClientTunnel(): void {
    // TODO: Implement async client tunnel setup
    // This should:
    // 1. Get a free port from I2P controller
    // 2. Setup client tunnel asynchronously
    // 3. Connect to local port when tunnel is ready
    // 4. Start read loop
  }

  /**
   * Detaches the interface and closes socket
   */
  async detach(): Promise<void> {
    rnsLog(`Detaching ${this}`, LogLevel.DEBUG);

    if (this.socket) {
      try {
        this.detached = true;
        this.shutdownSocket(this.socket);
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
   * Connects to the target I2P destination
   */
  async connect(initial: boolean = false): Promise<boolean> {
    try {
      if (!this.targetIp || !this.targetPort) {
        throw new Error('Target IP and port not set');
      }

      // TODO: Implement socket connection
      // this.socket = new net.Socket();
      // await this.socket.connect(this.targetPort, this.targetIp);

      this.setSocketTimeouts();
      this.online = true;
      this.writing = false;
      this.neverConnected = false;

      if (!this.kissFraming && this.wantsTunnel) {
        // TODO: Synthesize tunnel with Transport
        // RNS.Transport.synthesize_tunnel(this)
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
   * Attempts to reconnect to the remote peer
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

        if (!this.neverConnected) {
          rnsLog(`${this} Re-established connection via I2P tunnel`, LogLevel.INFO);
        }

        this.reconnecting = false;
        this.startReadLoop();

        if (!this.kissFraming) {
          // TODO: Synthesize tunnel with Transport
          // RNS.Transport.synthesize_tunnel(this)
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
   * Processes incoming data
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
   * Processes outgoing data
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
   * Monitors tunnel health and sends keepalive
   */
  private async readWatchdog(): Promise<void> {
    while (this.wdReset) {
      await this.sleep(0.25);
    }

    try {
      while (!this.wdReset) {
        await this.sleep(1);

        const timeSinceLastRead = Date.now() / 1000 - this.lastRead;

        if (timeSinceLastRead > I2PInterfacePeer.I2P_PROBE_AFTER * 2) {
          if (this.i2pTunnelState !== I2PInterfacePeer.TUNNEL_STATE_STALE) {
            rnsLog('I2P tunnel became unresponsive', LogLevel.DEBUG);
          }
          this.i2pTunnelState = I2PInterfacePeer.TUNNEL_STATE_STALE;
        } else {
          this.i2pTunnelState = I2PInterfacePeer.TUNNEL_STATE_ACTIVE;
        }

        // Send keepalive if no recent writes
        if (Date.now() / 1000 - this.lastWrite > I2PInterfacePeer.I2P_PROBE_AFTER * 1) {
          try {
            if (this.socket) {
              this.socket.write(Buffer.from([HDLC.FLAG, HDLC.FLAG]));
            }
          } catch (error) {
            rnsLog(
              `An error occurred while sending I2P keepalive: ${(error as Error).message}`,
              LogLevel.ERROR
            );
            this.shutdownSocket(this.socket);
          }
        }

        // Check for timeout
        if (timeSinceLastRead > I2PInterfacePeer.I2P_READ_TIMEOUT) {
          rnsLog('I2P socket is unresponsive, restarting...', LogLevel.WARNING);
          if (this.socket) {
            this.shutdownSocket(this.socket);
          }
          break;
        }

        this.wdReset = false;
      }
    } finally {
      this.wdReset = false;
    }
  }

  /**
   * Main read loop for processing incoming data
   */
  private async startReadLoop(): Promise<void> {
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
   * Tears down the interface and cleans up resources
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

    this.online = false;
    this.OUT = false;
    this.IN = false;

    if (this.parentInterface && this.parentInterface.spawnedInterfaces) {
      const index = this.parentInterface.spawnedInterfaces.indexOf(this);
      while (index !== -1) {
        this.parentInterface.spawnedInterfaces.splice(index, 1);
      }
    }

    // TODO: Remove from Transport.interfaces if needed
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
    return `I2PInterfacePeer[${this.name}]`;
  }
}

/**
 * I2P interface for anonymous network connectivity
 */
export class I2PInterface extends Interface {
  static readonly HW_MTU = 1064;
  static readonly BITRATE_GUESS = 256 * 1000; // 256 kbps guess for I2P
  static readonly DEFAULT_IFAC_SIZE = 16;

  i2pController: I2PController;
  spawnedInterfaces: I2PInterfacePeer[] = [];
  b32?: string;
  connectable: boolean = false;
  i2pTunneled: boolean = true;

  ifacSize?: number;
  ifacNetname?: string;
  ifacNetkey?: string;

  private bindIp: string = '127.0.0.1';
  private bindPort: number = 0;
  private server?: any;

  /**
   * Gets the number of connected clients
   */
  get clients(): number {
    return this.spawnedInterfaces.length;
  }

  /**
   * Creates an I2PInterface instance
   * @param configuration Configuration object
   */
  constructor(configuration: any) {
    super();

    this.hwMtu = I2PInterface.HW_MTU;
    this.bitrate = I2PInterface.BITRATE_GUESS;
    this.IN = true;
    this.OUT = false;
    this.mode = IFMode.FULL;
    this.receives = true;

    // Parse configuration
    this.name = configuration.name || 'I2P';
    const rnsStoragePath = Reticulum.storagepath ?? './rns_storage';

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
    // TODO: Implement TCP server setup
    // This should:
    // 1. Get a free port from I2P controller
    // 2. Create a TCP server listening on 127.0.0.1:<port>
    // 3. Accept incoming connections and spawn I2PInterfacePeer instances
    this.bindPort = this.i2pController.getFreePort();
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
      // TODO: Add to Transport.interfaces
      // RNS.Transport.interfaces.push(peerInterface);
    }
  }

  /**
   * Handles incoming connections from remote I2P peers
   */
  private incomingConnection(socket: any): void {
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

    rnsLog(`Spawned new I2PInterface Peer: ${spawnedInterface}`, LogLevel.VERBOSE);

    // TODO: Add to Transport.interfaces
    // RNS.Transport.interfaces.push(spawnedInterface);

    // Remove from spawned list if already present
    const index = this.spawnedInterfaces.indexOf(spawnedInterface);
    if (index !== -1) {
      this.spawnedInterfaces.splice(index, 1);
    }

    this.spawnedInterfaces.push(spawnedInterface);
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
    for (const peer of this.spawnedInterfaces) {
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
