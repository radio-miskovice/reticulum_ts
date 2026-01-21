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

// TypeScript implementation of UDPInterface.py from Reticulum

import { Interface } from './Interface';
import { Transport } from '../Transport';
import { rnsLog, LogLevel } from '../RNS';
import * as dgram from 'dgram';
import * as os from 'os';

/**
 * UDP interface for broadcast and multicast transport.
 * 
 * This interface sends and receives UDP datagrams for broadcasting or multicasting within
 * a local network segment. It's useful for local network discovery and peer-to-peer communication
 * where reliable delivery is not required but low latency is desired.
 * 
 * Features:
 * - UDP broadcast to all addresses on a subnet
 * - Optional multicast group support
 * - Configurable bind address and forward address
 * - Local network peer discovery
 * - Stateless datagram communication
 * 
 * Configuration requires:
 * - forward_ip: Broadcast or multicast address (e.g., 255.255.255.255)
 * - listen_port: UDP port to listen on
 * 
 * Optional configuration:
 * - bind_ip: IP address to bind to (default: 0.0.0.0)
 * - bind_port: Local port to bind to (default: same as listen_port)
 * - mtu: Maximum transmission unit (default: 1064)
 */
export class UDPInterface extends Interface {
  static readonly BITRATE_GUESS = 10 * 1000 * 1000; // 10 Mbps
  static readonly DEFAULT_IFAC_SIZE = 16;
  static readonly HW_MTU = 1064;

  /** The UDP socket instance */
  socket: dgram.Socket | undefined = undefined;
  
  /** Local IP address to bind to */
  bindAddress: string = '0.0.0.0';
  
  /** Local UDP port to listen on */
  bindPort: number;
  
  /** Destination broadcast/multicast IP address */
  forwardAddress: string = '255.255.255.255';
  
  /** Destination UDP port */
  forwardPort: number;
  
  /** Whether event handlers have been set up (prevents duplicate registration) */
  private handlersSetup: boolean = false;

  /**
   * Creates a UDPInterface instance
   * @param configuration Configuration object
   */
  constructor(configuration: any) {
    super();

    this.hwMtu = UDPInterface.HW_MTU;
    this.bitrate = UDPInterface.BITRATE_GUESS;
    this.IN = true;
    this.OUT = true;

    // TODO: Create schema for UDPInterface and use validateConfig
    this.name = configuration.name || 'UDP';
    this.bindAddress = configuration.address || this.getAddressForIf(configuration.interface || 'lo');
    this.bindPort = parseInt(configuration.port) || 4242;
    this.forwardAddress = configuration.forward_ip || this.getBroadcastForIf(configuration.interface || 'lo');
    this.forwardPort = parseInt(configuration.forward_port) || this.bindPort;

    // Note: Socket is started in finalInit() to avoid race conditions
    // where data arrives before the interface is fully registered with Transport
  }

  /**
   * Complete initialization by starting the UDP socket
   * Called after interface is registered with Transport
   */
  finalInit(): void {
    this.startSocket();
  }

  /**
   * Gets the IP address for a network interface
   * @param interfaceName The interface name
   * @returns The IP address or '127.0.0.1'
   */
  private getAddressForIf(interfaceName: string): string {
    try {
      const interfaces = os.networkInterfaces();
      const interfaceAddrs = interfaces[interfaceName];
      
      if (interfaceAddrs) {
        for (const addr of interfaceAddrs) {
          if (addr.family === 'IPv4') {
            return addr.address;
          }
        }
      }
    } catch (e) {
      // Fall through to default
    }
    return '127.0.0.1';
  }

  /**
   * Gets the broadcast address for a network interface
   * @param interfaceName The interface name
   * @returns The broadcast address or '255.255.255.255'
   */
  private getBroadcastForIf(interfaceName: string): string {
    try {
      const interfaces = os.networkInterfaces();
      const interfaceAddrs = interfaces[interfaceName];
      
      if (interfaceAddrs) {
        for (const addr of interfaceAddrs) {
          if (addr.family === 'IPv4' && !addr.internal) {
            // Calculate broadcast address from IP and netmask
            const ip = addr.address.split('.').map(Number);
            const mask = addr.netmask.split('.').map(Number);
            const broadcast = ip.map((octet, i) => octet | (~mask[i] & 0xFF));
            return broadcast.join('.');
          }
        }
      }
    } catch (e) {
      // Fall through to default
    }
    return '255.255.255.255';
  }

  /**
   * Starts the UDP socket
   */
  private startSocket(): void {
    try {
      this.socket = dgram.createSocket('udp4');

      // Remove any existing handlers to prevent duplicates
      if (this.handlersSetup) {
        this.socket.removeAllListeners();
      }
      this.handlersSetup = true;

      // Register error handler BEFORE bind() to catch immediate errors
      this.socket.on('error', (err) => {
        rnsLog(`UDP socket error: ${err.message}`, LogLevel.ERROR);
        this.online = false;
      });

      this.socket.on('message', (msg) => {
        this.processIncoming(msg);
      });

      this.socket.bind(this.bindPort, this.bindAddress, () => {
        rnsLog(
          `UDP interface listening on ${this.bindAddress}:${this.bindPort}`,
          LogLevel.INFO
        );

        // Enable broadcasting if available
        try {
          this.socket!.setBroadcast(true);
        } catch (e) {
          rnsLog(`Could not enable broadcast mode: ${(e as Error).message}`, LogLevel.WARNING);
        }

        this.online = true;
      });
    } catch (e) {
      rnsLog(`Error starting UDP socket: ${(e as Error).message}`, LogLevel.ERROR);
      this.online = false;
    }
  }

  /**
   * Processes incoming data
   * @param data The received data
   */
  processIncoming(data: Buffer): void {
    if (!this.online) return;
    
    this.rxb += data.length;
    try {
      this.transport.inbound(data, this);
    } catch (e) {
      rnsLog(
        `Error processing incoming UDP data: ${(e as Error).message}`,
        LogLevel.ERROR
      );
    }
  }

  /**
   * Processes outgoing data
   * @param data The data to transmit
   */
  processOutgoing(data: Buffer): void {
    if (!this.online || !this.socket) return;

    try {
      this.socket.send(data, this.forwardPort, this.forwardAddress, (err) => {
        if (err) {
          rnsLog(`Error sending UDP packet: ${err.message}`, LogLevel.ERROR);
          this.online = false;
        } else {
          this.txb += data.length;
        }
      });
    } catch (e) {
      rnsLog(`Error in processOutgoing: ${(e as Error).message}`, LogLevel.ERROR);
      this.online = false;
    }
  }

  /**
   * Detaches the interface and closes the socket
   * @returns {Promise<void>}
   */
  async detach(): Promise<void> {
    this.online = false;

    if (this.socket) {
      try {
        rnsLog(`Detaching ${this}`, LogLevel.DEBUG);
        
        // Remove all event handlers before closing
        if (this.handlersSetup) {
          this.socket.removeAllListeners();
          this.handlersSetup = false;
        }
        
        await new Promise<void>((resolve) => {
          this.socket!.close(() => {
            resolve();
          });
        });
        this.socket = undefined;
      } catch (e) {
        rnsLog(`Error while closing socket for ${this}: ${(e as Error).message}`, LogLevel.DEBUG);
      }
    }
  }

  /**
   * String representation
   */
  toString(): string {
    return `UDPInterface[${this.name}:${this.bindAddress}:${this.bindPort}]`;
  }
}
