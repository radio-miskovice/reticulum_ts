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

// Physical connection abstraction layer for Reticulum interfaces
// 
// Supported connection types:
// - Serial: USB/UART connections (via serialport package) ✓ Implemented
// - TCP: Network connections (via Node.js net module) ✓ Implemented
// - BLE: Bluetooth Low Energy (via @stoprocent/noble - optional) ✓ Implemented
//
// Note: BLE requires @stoprocent/noble package: npm install @stoprocent/noble

import { EventEmitter } from 'events';
import { SerialPort } from 'serialport';
import * as net from 'net';
import { rnsLog, LogLevel } from '../RNS';

// Optional BLE support - will be undefined if @stoprocent/noble not installed
let noble: any;
try {
  noble = require('@stoprocent/noble');
} catch (e) {
  // BLE library not installed - BLE connections will fail with helpful error
  noble = undefined;
}

/**
 * Connection status states.
 */
export enum ConnectionStatus {
  /** Connection is closed/not established */
  DISCONNECTED = 0x00,
  /** Connection is in progress */
  CONNECTING = 0x01,
  /** Connection is established and operational */
  CONNECTED = 0x02,
  /** Connection encountered an error */
  ERROR = 0x03
}

/**
 * Connection type identifiers.
 */
export enum ConnectionType {
  /** Serial port connection (USB/UART) */
  SERIAL = 'serial',
  /** TCP network connection */
  TCP = 'tcp',
  /** Unix domain socket connection */
  UNIX = 'unix',
  /** Bluetooth Low Energy connection */
  BLE = 'ble'
}

/**
 * Configuration for serial port connections.
 */
export interface SerialConfig {
  /** Serial port path (e.g., /dev/ttyUSB0, COM3) */
  path: string;
  /** Baud rate (default: 115200) */
  baudRate?: number;
  /** Data bits: 5, 6, 7, or 8 (default: 8) */
  dataBits?: 5 | 6 | 7 | 8;
  /** Parity: 'none', 'even', 'odd', 'mark', 'space' (default: 'none') */
  parity?: 'none' | 'even' | 'odd' | 'mark' | 'space';
  /** Stop bits: 1 or 2 (default: 1) */
  stopBits?: 1 | 2;
  /** Flow control (default: false) */
  flowControl?: boolean;
}

/**
 * Configuration for TCP connections.
 */
export interface TCPConfig {
  /** Host to connect to (hostname or IP address) */
  host: string;
  /** Port number to connect to */
  port: number;
  /** Connection timeout in milliseconds (default: 5000) */
  timeout?: number;
  /** Enable TCP keepalive (default: true) */
  keepAlive?: boolean;
  /** Keepalive initial delay in milliseconds (default: 1000) */
  keepAliveDelay?: number;
}

/**
 * Configuration for Unix domain socket connections.
 * 
 * On Unix/Linux/macOS: Uses Unix domain sockets (e.g., /tmp/app.sock)
 * On Windows: Automatically converts to named pipes (e.g., \\.\pipe\app)
 */
export interface UnixSocketConfig {
  /** 
   * Socket path. 
   * Unix: /tmp/app.sock, /var/run/service.sock
   * Windows: Will be converted to \\.\pipe\name if not already a pipe path
   */
  path: string;
  /** Connection timeout in milliseconds (default: 5000) */
  timeout?: number;
}

/**
 * Configuration for BLE connections.
 */
export interface BLEConfig {
  /** Device name to connect to */
  name?: string;
  /** Device MAC address to connect to */
  address?: string;
  /** Connection timeout in milliseconds (default: 5000) */
  timeout?: number;
}

/**
 * Abstract base class for physical layer connections.
 * 
 * Provides common interface for different physical transport mechanisms
 * (Serial, TCP, BLE) that can be used by protocol layer interfaces.
 * 
 * Event emitters:
 * - 'connect': Emitted when connection is established
 * - 'disconnect': Emitted when connection is closed
 * - 'data': Emitted when data is received (Buffer)
 * - 'error': Emitted when an error occurs (Error)
 * 
 * @example
 * const connection = new SerialConnection({ path: '/dev/ttyUSB0' });
 * connection.on('connect', () => console.log('Connected!'));
 * connection.on('data', (data) => processData(data));
 * await connection.open();
 */
export abstract class PhysicalConnection extends EventEmitter {
  /** Current connection status */
  protected status: ConnectionStatus = ConnectionStatus.DISCONNECTED;
  
  /** Connection type identifier */
  protected abstract readonly type: ConnectionType;
  
  /** Connection description for logging */
  protected abstract readonly description: string;

  /**
   * Opens the physical connection.
   * 
   * @returns {Promise<void>} Resolves when connection is established
   * @throws {Error} If connection fails
   */
  abstract open(): Promise<void>;

  /**
   * Closes the physical connection.
   * 
   * @returns {Promise<void>} Resolves when connection is closed
   */
  abstract close(): Promise<void>;

  /**
   * Writes data to the connection.
   * 
   * @param {Buffer} data - Data to write
   * @returns {Promise<void>} Resolves when data is written
   * @throws {Error} If write fails or connection is not open
   */
  abstract write(data: Buffer): Promise<void>;

  /**
   * Checks if connection is currently open.
   * 
   * @returns {boolean} True if connected
   */
  isConnected(): boolean {
    return this.status === ConnectionStatus.CONNECTED;
  }

  /**
   * Gets current connection status.
   * 
   * @returns {ConnectionStatus} Current status
   */
  getStatus(): ConnectionStatus {
    return this.status;
  }

  /**
   * Gets connection type.
   * 
   * @returns {ConnectionType} Connection type
   */
  getType(): ConnectionType {
    return this.type;
  }

  /**
   * Gets human-readable connection description.
   * 
   * @returns {string} Description string
   */
  getDescription(): string {
    return this.description;
  }
}

/**
 * Serial port physical connection implementation.
 * 
 * Handles USB/UART serial port connections using the serialport library.
 * Commonly used by RNode, KISS, and other serial-based interfaces.
 * 
 * @example
 * const serial = new SerialConnection({
 *   path: '/dev/ttyUSB0',
 *   baudRate: 115200,
 *   dataBits: 8,
 *   parity: 'none',
 *   stopBits: 1
 * });
 * 
 * serial.on('data', (data) => console.log('Received:', data));
 * await serial.open();
 * await serial.write(Buffer.from([0x01, 0x02, 0x03]));
 */
export class SerialConnection extends PhysicalConnection {
  protected readonly type = ConnectionType.SERIAL;
  protected readonly description: string;
  
  /** Serial port configuration */
  private config: Required<SerialConfig>;
  
  /** SerialPort instance */
  private port?: SerialPort;

  /**
   * Creates a new serial connection.
   * 
   * @param {SerialConfig} config - Serial port configuration
   */
  constructor(config: SerialConfig) {
    super();
    
    // Set defaults
    this.config = {
      path: config.path,
      baudRate: config.baudRate ?? 115200,
      dataBits: config.dataBits ?? 8,
      parity: config.parity ?? 'none',
      stopBits: config.stopBits ?? 1,
      flowControl: config.flowControl ?? false
    };
    
    this.description = `Serial[${this.config.path}@${this.config.baudRate}]`;
  }

  /**
   * Opens the serial port connection.
   * Can be called multiple times to reconnect after close().
   * 
   * @returns {Promise<void>} Resolves when port is open
   * @throws {Error} If port cannot be opened
   */
  async open(): Promise<void> {
    if (this.status === ConnectionStatus.CONNECTED) {
      rnsLog(`Serial port ${this.config.path} already open`, LogLevel.WARNING);
      return;
    }

    // Clean up any existing port from previous connection
    if (this.port) {
      this.port.removeAllListeners();
      if (this.port.isOpen) {
        await new Promise<void>((resolve) => {
          this.port!.close(() => resolve());
        });
      }
      this.port = undefined;
    }

    this.status = ConnectionStatus.CONNECTING;
    rnsLog(`Opening serial port ${this.config.path}...`, LogLevel.VERBOSE);

    return new Promise((resolve, reject) => {
      try {
        this.port = new SerialPort({
          path: this.config.path,
          baudRate: this.config.baudRate,
          dataBits: this.config.dataBits,
          parity: this.config.parity,
          stopBits: this.config.stopBits,
          autoOpen: false
        });

        // Set up event handlers before opening
        this.port.on('data', (data: Buffer) => {
          this.emit('data', data);
        });

        this.port.on('error', (err: Error) => {
          rnsLog(`Serial port error: ${err.message}`, LogLevel.ERROR);
          this.status = ConnectionStatus.ERROR;
          this.emit('error', err);
        });

        this.port.on('close', () => {
          rnsLog(`Serial port ${this.config.path} closed`, LogLevel.VERBOSE);
          this.status = ConnectionStatus.DISCONNECTED;
          this.emit('disconnect');
        });

        // Open the port
        this.port.open((err) => {
          if (err) {
            this.status = ConnectionStatus.ERROR;
            rnsLog(`Failed to open serial port: ${err.message}`, LogLevel.ERROR);
            reject(err);
          } else {
            this.status = ConnectionStatus.CONNECTED;
            rnsLog(`Serial port ${this.config.path} opened`, LogLevel.VERBOSE);
            this.emit('connect');
            resolve();
          }
        });
      } catch (err) {
        this.status = ConnectionStatus.ERROR;
        reject(err);
      }
    });
  }

  /**
   * Closes the serial port connection.
   * After calling close(), open() can be called again to reconnect.
   * 
   * @returns {Promise<void>} Resolves when port is closed
   */
  async close(): Promise<void> {
    if (!this.port || this.status === ConnectionStatus.DISCONNECTED) {
      this.port = undefined;  // Clear reference
      return;
    }

    // Check if port is actually open before attempting to close
    if (!this.port.isOpen) {
      this.status = ConnectionStatus.DISCONNECTED;
      this.port = undefined;  // Clear reference to allow reconnection
      return;
    }

    return new Promise((resolve, reject) => {
      this.port!.close((err) => {
        if (err) {
          // Don't reject if port was already closed
          if (err.message && err.message.includes('Port is not open')) {
            this.status = ConnectionStatus.DISCONNECTED;
            this.port = undefined;  // Clear reference to allow reconnection
            resolve();
          } else {
            rnsLog(`Error closing serial port: ${err.message}`, LogLevel.ERROR);
            reject(err);
          }
        } else {
          this.status = ConnectionStatus.DISCONNECTED;
          this.port = undefined;  // Clear reference to allow reconnection
          resolve();
        }
      });
    });
  }

  /**
   * Writes data to the serial port.
   * 
   * @param {Buffer} data - Data to write
   * @returns {Promise<void>} Resolves when data is written
   * @throws {Error} If port is not open
   */
  async write(data: Buffer): Promise<void> {
    if (!this.port || this.status !== ConnectionStatus.CONNECTED) {
      throw new Error('Serial port is not open');
    }

    return new Promise((resolve, reject) => {
      this.port!.write(data, (err) => {
        if (err) {
          rnsLog(`Error writing to serial port: ${err.message}`, LogLevel.ERROR);
          reject(err);
        } else {
          resolve();
        }
      });
    });
  }
}

/**
 * TCP socket physical connection implementation.
 * 
 * Supports two modes:
 * 
 * **Client Mode** (config object):
 * - Actively connects to remote server via open()
 * - Supports reconnection: can call open() again after close()
 * - Used by TCPClientInterface
 * 
 * **Server Mode** (existing socket):
 * - Wraps already-accepted client connection from server
 * - Cannot reconnect: represents single accepted connection
 * - After close(), connection is permanently dead
 * - Used by TCPServerInterface for spawned client connections
 * 
 * @example Client mode
 * const tcp = new TCPConnection({
 *   host: '192.168.1.100',
 *   port: 4242,
 *   timeout: 5000
 * });
 * tcp.on('data', (data) => console.log('Received:', data));
 * await tcp.open();  // Connect
 * await tcp.write(Buffer.from('Hello'));
 * await tcp.close(); // Close
 * await tcp.open();  // Reconnect - OK!
 * 
 * @example Server mode
 * server.on('connection', (socket) => {
 *   const tcp = new TCPConnection(socket);  // Already connected
 *   tcp.on('data', (data) => console.log('Received:', data));
 *   // No open() call needed - already connected
 *   // After close(), this connection is dead (cannot reconnect)
 */
export class TCPConnection extends PhysicalConnection {
  protected readonly type = ConnectionType.TCP;
  protected readonly description: string;
  
  /** TCP configuration */
  private config?: TCPConfig;
  
  /** TCP socket */
  private socket?: net.Socket;
  
  /** Connection timeout timer */
  private connectTimeout?: NodeJS.Timeout;

  /**
   * Creates a new TCP connection.
   * 
   * @param {TCPConfig | net.Socket} configOrSocket - TCP config or existing socket
   */
  constructor(configOrSocket: TCPConfig | net.Socket) {
    super();
    
    if (configOrSocket instanceof net.Socket) {
      // Wrap existing socket (server-side connection)
      this.socket = configOrSocket;
      this.description = `TCP[${this.socket.remoteAddress}:${this.socket.remotePort}]`;
      this.setupSocketHandlers();
      this.status = ConnectionStatus.CONNECTED;
    } else {
      // Client mode - socket will be created in open()
      this.config = {
        host: configOrSocket.host,
        port: configOrSocket.port,
        timeout: configOrSocket.timeout ?? 5000,
        keepAlive: configOrSocket.keepAlive ?? true,
        keepAliveDelay: configOrSocket.keepAliveDelay ?? 1000
      };
      this.description = `TCP[${this.config.host}:${this.config.port}]`;
    }
  }

  /**
   * Sets up event handlers for the socket.
   * 
   * @private
   */
  private setupSocketHandlers(): void {
    if (!this.socket) return;

    this.socket.on('data', (data: Buffer) => {
      this.emit('data', data);
    });

    this.socket.on('error', (err: Error) => {
      rnsLog(`TCP socket error: ${err.message}`, LogLevel.ERROR);
      this.status = ConnectionStatus.ERROR;
      this.emit('error', err);
    });

    this.socket.on('close', () => {
      rnsLog(`TCP socket closed`, LogLevel.VERBOSE);
      this.status = ConnectionStatus.DISCONNECTED;
      this.emit('disconnect');
    });
  }

  /**
   * Opens the TCP connection (client mode only).
   * Can be called multiple times to reconnect after close().
   * 
   * **Note**: Cannot be called on server-side connections (created with existing socket).
   * Server-side connections are already connected and cannot reconnect after close().
   * 
   * @returns {Promise<void>} Resolves when connected
   * @throws {Error} If called on server-side connection
   * @throws {Error} If connection fails or times out
   */
  async open(): Promise<void> {
    if (this.status === ConnectionStatus.CONNECTED) {
      rnsLog(`TCP connection already established`, LogLevel.WARNING);
      return;
    }

    if (!this.config) {
      throw new Error('Cannot call open() on server-side TCP connection. Server connections cannot reconnect.');
    }

    // Clean up any existing socket from previous connection
    if (this.socket) {
      this.socket.removeAllListeners();
      if (!this.socket.destroyed) {
        this.socket.destroy();
      }
      this.socket = undefined;
    }

    this.status = ConnectionStatus.CONNECTING;
    rnsLog(`Opening TCP connection to ${this.config.host}:${this.config.port}...`, LogLevel.VERBOSE);

    return new Promise((resolve, reject) => {
      this.socket = new net.Socket();
      this.setupSocketHandlers();

      // Set up connection timeout
      this.connectTimeout = setTimeout(() => {
        this.socket!.destroy();
        this.status = ConnectionStatus.ERROR;
        reject(new Error(`TCP connection timeout after ${this.config!.timeout}ms`));
      }, this.config!.timeout);

      // Connect event
      this.socket.once('connect', () => {
        if (this.connectTimeout) {
          clearTimeout(this.connectTimeout);
          this.connectTimeout = undefined;
        }

        // Configure socket
        if (this.config!.keepAlive) {
          this.socket!.setKeepAlive(true, this.config!.keepAliveDelay);
        }
        this.socket!.setNoDelay(true);  // Disable Nagle's algorithm

        this.status = ConnectionStatus.CONNECTED;
        rnsLog(`TCP connection to ${this.config!.host}:${this.config!.port} established`, LogLevel.VERBOSE);
        this.emit('connect');
        resolve();
      });

      // Error event
      this.socket.once('error', (err) => {
        if (this.connectTimeout) {
          clearTimeout(this.connectTimeout);
          this.connectTimeout = undefined;
        }
        this.status = ConnectionStatus.ERROR;
        reject(err);
      });

      // Connect to remote
      this.socket.connect(this.config!.port, this.config!.host);
    });
  }

  /**
   * Closes the TCP connection.
   * After calling close(), open() can be called again to reconnect.
   * 
   * @returns {Promise<void>} Resolves when closed
   */
  async close(): Promise<void> {
    if (!this.socket || this.status === ConnectionStatus.DISCONNECTED) {
      this.socket = undefined;  // Clear reference
      return;
    }

    if (this.connectTimeout) {
      clearTimeout(this.connectTimeout);
      this.connectTimeout = undefined;
    }

    // Check if socket is already destroyed
    if (this.socket.destroyed) {
      this.status = ConnectionStatus.DISCONNECTED;
      this.socket = undefined;  // Clear reference to allow reconnection
      return;
    }

    return new Promise((resolve) => {
      this.socket!.once('close', () => {
        this.status = ConnectionStatus.DISCONNECTED;
        this.socket = undefined;  // Clear reference to allow reconnection
        resolve();
      });
      
      // Gracefully end the connection
      this.socket!.end();
      
      // Force close after timeout if graceful close doesn't work
      setTimeout(() => {
        if (this.socket && !this.socket.destroyed) {
          this.socket.destroy();
        }
      }, 1000);
    });
  }

  /**
   * Writes data to the TCP socket.
   * 
   * @param {Buffer} data - Data to write
   * @returns {Promise<void>} Resolves when data is written
   * @throws {Error} If socket is not connected
   */
  async write(data: Buffer): Promise<void> {
    if (!this.socket || this.status !== ConnectionStatus.CONNECTED) {
      throw new Error('TCP socket is not connected');
    }

    return new Promise((resolve, reject) => {
      this.socket!.write(data, (err) => {
        if (err) {
          rnsLog(`Error writing to TCP socket: ${err.message}`, LogLevel.ERROR);
          reject(err);
        } else {
          resolve();
        }
      });
    });
  }
}

/**
 * Unix domain socket physical connection implementation.
 * 
 * Handles Unix domain socket connections (Unix/Linux/macOS) and named pipes (Windows)
 * using Node.js net module. Used for local inter-process communication with lower
 * overhead than TCP.
 * 
 * **Platform Support:**
 * - Unix/Linux/macOS: Uses Unix domain sockets
 * - Windows: Automatically uses named pipes (\\.\pipe\name)
 * 
 * Supports two modes:
 * 
 * **Client Mode** (config object):
 * - Actively connects to Unix socket via open()
 * - Supports reconnection: can call open() again after close()
 * - Used for connecting to local services
 * 
 * **Server Mode** (existing socket):
 * - Wraps already-accepted client connection from server
 * - Cannot reconnect: represents single accepted connection
 * - After close(), connection is permanently dead
 * - Used for server-side spawned client connections
 * 
 * @example Client mode
 * const unix = new UnixSocketConnection({
 *   path: '/tmp/reticulum.sock',
 *   timeout: 5000
 * });
 * unix.on('data', (data) => console.log('Received:', data));
 * await unix.open();  // Connect
 * await unix.write(Buffer.from('Hello'));
 * await unix.close(); // Close
 * await unix.open();  // Reconnect - OK!
 * 
 * @example Server mode
 * server.on('connection', (socket) => {
 *   const unix = new UnixSocketConnection(socket);  // Already connected
 *   unix.on('data', (data) => console.log('Received:', data));
 *   // No open() call needed - already connected
 *   // After close(), this connection is dead (cannot reconnect)
 * });
 */
export class UnixSocketConnection extends PhysicalConnection {
  protected readonly type = ConnectionType.UNIX;
  protected readonly description: string;

  private logPrefix = 'Unix socket';
  
  /** Unix socket configuration */
  private config?: UnixSocketConfig;
  
  /** Unix socket */
  private socket?: net.Socket;
  
  /** Connection timeout timer */
  private connectTimeout?: NodeJS.Timeout;

  /**
   * Creates a new Unix socket connection.
   * 
   * @param {UnixSocketConfig | net.Socket} configOrSocket - Unix socket config or existing socket
   */
  constructor(configOrSocket: UnixSocketConfig | net.Socket) {
    super();
    
    if(process.platform === 'win32') {
      this.logPrefix = 'Named pipe';
    }

    if (configOrSocket instanceof net.Socket) {
      // Wrap existing socket (server-side connection)
      this.socket = configOrSocket;
      this.description = `${this.logPrefix}[${this.socket.remoteAddress || 'client'}]`;
      this.setupSocketHandlers();
      this.status = ConnectionStatus.CONNECTED;
    } else {
      // Client mode - socket will be created in open()
      this.config = {
        path: this.normalizePath(configOrSocket.path),
        timeout: configOrSocket.timeout ?? 5000
      };
      this.description = `${this.logPrefix}[${this.config.path}]`;
    }
  }
  
  /**
   * Normalizes socket path for the current platform.
   * On Windows, converts Unix-style paths to named pipe format.
   * 
   * @param {string} path - Original socket path
   * @returns {string} Normalized path
   * @private
   */
  private normalizePath(path: string): string {
    // Check if running on Windows
    if (process.platform === 'win32') {
      // If already a named pipe path, return as-is
      if (path.startsWith('\\\\.\\pipe\\') || path.startsWith('\\\\?\\pipe\\')) {
        return path;
      }
      
      // Convert Unix-style path to Windows named pipe
      // Extract the last component of the path as the pipe name
      const pipeName = path.split('/').pop() || path.split('\\').pop() || 'reticulum';
      return `\\\\.\\pipe\\${pipeName}`;
    }
    
    // On Unix/Linux/macOS, return path as-is
    return path;
  }

  /**
   * Sets up event handlers for the socket.
   * 
   * @private
   */
  private setupSocketHandlers(): void {
    if (!this.socket) return;

    this.socket.on('data', (data: Buffer) => {
      this.emit('data', data);
    });

    this.socket.on('error', (err: Error) => {
      rnsLog(`${this.logPrefix} Socket error: ${err.message}`, LogLevel.ERROR);
      this.status = ConnectionStatus.ERROR;
      this.emit('error', err);
    });

    this.socket.on('close', () => {
      rnsLog(`${this.logPrefix} Socket disconnected`, LogLevel.VERBOSE);
      this.status = ConnectionStatus.DISCONNECTED;
      this.emit('disconnect');
    });
  }

  /**
   * Opens the Unix socket connection (client mode only).
   * Can be called multiple times to reconnect after close().
   * 
   * On Windows, connects to named pipe. On Unix/Linux/macOS, connects to Unix domain socket.
   * 
   * **Note**: Cannot be called on server-side connections (created with existing socket).
   * Server-side connections are already connected and cannot reconnect after close().
   * 
   * @returns {Promise<void>} Resolves when connected
   * @throws {Error} If called on server-side connection
   * @throws {Error} If connection fails or times out
   */
  async open(): Promise<void> {
    if (this.status === ConnectionStatus.CONNECTED) {
      rnsLog(`${this.logPrefix} Connection already established`, LogLevel.WARNING);
      return;
    }

    if (!this.config) {
      throw new Error(`${this.logPrefix} Cannot call open() on server-side connection. Server connections cannot reconnect.`);
    }

    // Clean up any existing socket from previous connection
    if (this.socket) {
      this.socket.removeAllListeners();
      if (!this.socket.destroyed) {
        this.socket.destroy();
      }
      this.socket = undefined;
    }

    this.status = ConnectionStatus.CONNECTING;
    rnsLog(`${this.logPrefix} Opening connection to ${this.config.path}...`, LogLevel.VERBOSE);

    return new Promise((resolve, reject) => {
      // Create new socket for this connection attempt
      this.socket = new net.Socket();
      this.setupSocketHandlers();

      // Set up connection timeout
      this.connectTimeout = setTimeout(() => {
        this.socket!.destroy();
        this.status = ConnectionStatus.ERROR;
        reject(new Error(`${this.logPrefix} Connection timeout after ${this.config!.timeout}ms`));
      }, this.config!.timeout);

      // Connect event
      this.socket.once('connect', () => {
        if (this.connectTimeout) {
          clearTimeout(this.connectTimeout);
          this.connectTimeout = undefined;
        }

        this.status = ConnectionStatus.CONNECTED;
        rnsLog(`${this.logPrefix} Connection to ${this.config!.path} established`, LogLevel.VERBOSE);
        this.emit('connect');
        resolve();
      });

      // Error event
      this.socket.once('error', (err) => {
        if (this.connectTimeout) {
          clearTimeout(this.connectTimeout);
          this.connectTimeout = undefined;
        }
        this.status = ConnectionStatus.ERROR;
        reject(err);
      });

      // Connect to Unix socket
      this.socket.connect(this.config!.path);
    });
  }

  /**
   * Closes the Unix socket connection.
   * After calling close(), open() can be called again to reconnect.
   * 
   * @returns {Promise<void>} Resolves when closed
   */
  async close(): Promise<void> {
    if (this.connectTimeout) {
      clearTimeout(this.connectTimeout);
      this.connectTimeout = undefined;
    }

    if (!this.socket || this.socket.destroyed) {
      this.status = ConnectionStatus.DISCONNECTED;
      this.socket = undefined;  // Clear reference
      return;
    }

    return new Promise((resolve) => {
      this.socket!.once('close', () => {
        this.status = ConnectionStatus.DISCONNECTED;
        this.socket = undefined;  // Clear reference to allow reconnection
        resolve();
      });
      
      // Gracefully end the connection
      this.socket!.end();
      
      // Force close after timeout if graceful close doesn't work
      setTimeout(() => {
        if (this.socket && !this.socket.destroyed) {
          this.socket.destroy();
        }
      }, 1000);
    });
  }

  /**
   * Writes data to the Unix socket.
   * 
   * @param {Buffer} data - Data to write
   * @returns {Promise<void>} Resolves when data is written
   * @throws {Error} If socket is not connected
   */
  async write(data: Buffer): Promise<void> {
    if (!this.socket || this.status !== ConnectionStatus.CONNECTED) {
      throw new Error(`${this.logPrefix} Socket is not connected`);
    }

    return new Promise((resolve, reject) => {
      this.socket!.write(data, (err) => {
        if (err) {
          rnsLog(`${this.logPrefix} Error writing to socket: ${err.message}`, LogLevel.ERROR);
          reject(err);
        } else {
          resolve();
        }
      });
    });
  }
}

/**
 * Bluetooth Low Energy physical connection implementation.
 * 
 * **OPTIONAL**: Requires @stoprocent/noble package to be installed:
 * ```bash
 * npm install @stoprocent/noble
 * ```
 * 
 * Connects to BLE devices (primarily RNode BLE-enabled devices) using
 * the Nordic UART Service (NUS) for data transfer.
 * 
 * Connection methods:
 * - By device name: `ble://RNode-A1B2`
 * - By MAC address: `ble://00:11:22:33:44:55`
 * - Scan for any: `ble://` (connects to first compatible device)
 * 
 * Platform requirements:
 * - Linux: BlueZ bluetooth stack
 * - macOS: Core Bluetooth (built-in)
 * - Windows: Windows 10+ with BLE support
 * 
 * @example
 * const ble = new BLEConnection({
 *   name: 'RNode-A1B2',
 *   timeout: 5000
 * });
 * 
 * ble.on('connect', () => console.log('BLE connected'));
 * ble.on('data', (data) => console.log('Received:', data));
 * await ble.open();
 * await ble.write(Buffer.from([0x01, 0x02, 0x03]));
 */
export class BLEConnection extends PhysicalConnection {
  protected readonly type = ConnectionType.BLE;
  protected readonly description: string;
  
  /** BLE configuration */
  private config: BLEConfig;
  
  /** Connected peripheral device */
  private peripheral?: any;
  
  /** UART TX characteristic (write to device) */
  private txCharacteristic?: any;
  
  /** UART RX characteristic (read from device) */
  private rxCharacteristic?: any;
  
  /** Nordic UART Service UUID */
  private static readonly NUS_SERVICE_UUID = '6e400001b5a3f393e0a9e50e24dcca9e';
  
  /** Nordic UART RX characteristic UUID (device transmits, we receive) */
  private static readonly NUS_RX_CHAR_UUID = '6e400003b5a3f393e0a9e50e24dcca9e';
  
  /** Nordic UART TX characteristic UUID (we transmit, device receives) */
  private static readonly NUS_TX_CHAR_UUID = '6e400002b5a3f393e0a9e50e24dcca9e';

  /**
   * Creates a new BLE connection.
   * 
   * @param {BLEConfig} config - BLE configuration
   */
  constructor(config: BLEConfig) {
    super();
    this.config = {
      name: config.name,
      address: config.address,
      timeout: config.timeout ?? 5000
    };
    
    const target = this.config.address || this.config.name || 'any';
    this.description = `BLE[${target}]`;
  }

  /**
   * Opens BLE connection.
   * Can be called multiple times to reconnect after close().
   * 
   * Scans for BLE devices matching the configured name/address and connects
   * to the Nordic UART Service (NUS). Sets up data notification handlers.
   * 
   * @returns {Promise<void>} Resolves when connected and characteristics are ready
   * @throws {Error} If @stoprocent/noble is not installed
   * @throws {Error} If device not found within timeout
   * @throws {Error} If connection or service discovery fails
   */
  async open(): Promise<void> {
    if (!noble) {
      rnsLog(`BLE connection requires @stoprocent/noble package. Install with: npm install @stoprocent/noble`, LogLevel.ERROR);
      throw new Error('BLE not available. Install @stoprocent/noble: npm install @stoprocent/noble');
    }

    if (this.status === ConnectionStatus.CONNECTED) {
      rnsLog(`BLE connection already established`, LogLevel.WARNING);
      return;
    }

    // Clean up any existing peripheral from previous connection
    if (this.peripheral) {
      this.peripheral.removeAllListeners();
      if (this.peripheral.state === 'connected') {
        await new Promise<void>((resolve) => {
          this.peripheral!.once('disconnect', () => resolve());
          this.peripheral!.disconnect();
        });
      }
      this.peripheral = undefined;
      this.txCharacteristic = undefined;
      this.rxCharacteristic = undefined;
    }

    this.status = ConnectionStatus.CONNECTING;
    rnsLog(`Opening BLE connection to ${this.config.name || this.config.address || 'any device'}...`, LogLevel.VERBOSE);

    return new Promise((resolve, reject) => {
      let scanTimeout: NodeJS.Timeout;
      let isResolved = false;

      const cleanup = () => {
        if (scanTimeout) clearTimeout(scanTimeout);
        noble.removeAllListeners('discover');
        noble.stopScanning();
      };

      const fail = (err: Error) => {
        if (isResolved) return;
        isResolved = true;
        cleanup();
        this.status = ConnectionStatus.ERROR;
        reject(err);
      };

      const succeed = () => {
        if (isResolved) return;
        isResolved = true;
        cleanup();
        resolve();
      };

      // Set up scan timeout
      scanTimeout = setTimeout(() => {
        fail(new Error(`BLE device scan timeout after ${this.config.timeout}ms`));
      }, this.config.timeout!);

      // Wait for Bluetooth adapter to be ready
      noble.on('stateChange', async (state: string) => {
        if (state === 'poweredOn') {
          // Start scanning for devices
          noble.startScanning([], false);
        } else {
          fail(new Error(`Bluetooth adapter not ready: ${state}`));
        }
      });

      // Handle discovered devices
      noble.on('discover', async (peripheral: any) => {
        const deviceName = peripheral.advertisement?.localName;
        const deviceAddress = peripheral.address;

        // Check if this device matches our criteria
        const matches =
          !this.config.name && !this.config.address || // Any device
          (this.config.name && deviceName === this.config.name) || // Match by name
          (this.config.address && deviceAddress === this.config.address); // Match by address

        if (!matches) return;

        rnsLog(`Found matching BLE device: ${deviceName || deviceAddress}`, LogLevel.VERBOSE);

        try {
          // Stop scanning and connect
          noble.stopScanning();
          this.peripheral = peripheral;

          // Connect to peripheral
          await new Promise<void>((res, rej) => {
            peripheral.connect((err: any) => {
              if (err) rej(err);
              else res();
            });
          });

          rnsLog(`Connected to BLE device`, LogLevel.VERBOSE);

          // Discover services and characteristics
          const { characteristics } = await new Promise<any>((res, rej) => {
            peripheral.discoverSomeServicesAndCharacteristics(
              [BLEConnection.NUS_SERVICE_UUID],
              [BLEConnection.NUS_RX_CHAR_UUID, BLEConnection.NUS_TX_CHAR_UUID],
              (err: any, services: any, chars: any) => {
                if (err) rej(err);
                else res({ characteristics: chars });
              }
            );
          });

          // Find TX and RX characteristics
          this.txCharacteristic = characteristics.find(
            (c: any) => c.uuid === BLEConnection.NUS_TX_CHAR_UUID
          );
          this.rxCharacteristic = characteristics.find(
            (c: any) => c.uuid === BLEConnection.NUS_RX_CHAR_UUID
          );

          if (!this.txCharacteristic || !this.rxCharacteristic) {
            throw new Error('Nordic UART Service characteristics not found');
          }

          // Subscribe to RX characteristic for incoming data
          await new Promise<void>((res, rej) => {
            this.rxCharacteristic.subscribe((err: any) => {
              if (err) rej(err);
              else res();
            });
          });

          // Set up data handler
          this.rxCharacteristic.on('data', (data: Buffer) => {
            this.emit('data', data);
          });

          // Set up disconnect handler
          peripheral.on('disconnect', () => {
            rnsLog(`BLE device disconnected`, LogLevel.VERBOSE);
            this.status = ConnectionStatus.DISCONNECTED;
            this.emit('disconnect');
          });

          this.status = ConnectionStatus.CONNECTED;
          rnsLog(`BLE connection established with Nordic UART Service`, LogLevel.VERBOSE);
          this.emit('connect');
          succeed();
        } catch (err) {
          fail(err as Error);
        }
      });

      // Check current adapter state
      if (noble.state === 'poweredOn') {
        noble.startScanning([], false);
      }
    });
  }

  /**
   * Closes the BLE connection.
   * After calling close(), open() can be called again to reconnect.
   * 
   * Disconnects from the peripheral device and cleans up resources.
   * 
   * @returns {Promise<void>} Resolves when disconnected
   */
  async close(): Promise<void> {
    if (!this.peripheral || this.status === ConnectionStatus.DISCONNECTED) {
      // Clear references even if already disconnected
      this.peripheral = undefined;
      this.txCharacteristic = undefined;
      this.rxCharacteristic = undefined;
      return;
    }

    // Check if already disconnected
    if (this.peripheral.state !== 'connected') {
      this.status = ConnectionStatus.DISCONNECTED;
      this.peripheral = undefined;
      this.txCharacteristic = undefined;
      this.rxCharacteristic = undefined;
      return;
    }

    return new Promise((resolve) => {
      this.peripheral!.once('disconnect', () => {
        this.status = ConnectionStatus.DISCONNECTED;
        // Clear all references to allow reconnection
        this.peripheral = undefined;
        this.txCharacteristic = undefined;
        this.rxCharacteristic = undefined;
        resolve();
      });
      this.peripheral!.disconnect();
    });
  }

  /**
   * Writes data to BLE connection.
   * 
   * Writes data to the Nordic UART TX characteristic. Handles automatic
   * chunking if data exceeds MTU size.
   * 
   * @param {Buffer} data - Data to write
   * @returns {Promise<void>} Resolves when data is written
   * @throws {Error} If not connected or write fails
   */
  async write(data: Buffer): Promise<void> {
    if (!this.txCharacteristic || this.status !== ConnectionStatus.CONNECTED) {
      throw new Error('BLE not connected');
    }

    // BLE GATT has MTU limitations - typically 20 bytes without negotiation
    // Send in chunks to ensure reliability
    const MTU_SIZE = 20;
    
    for (let offset = 0; offset < data.length; offset += MTU_SIZE) {
      const chunk = data.subarray(offset, Math.min(offset + MTU_SIZE, data.length));
      
      await new Promise<void>((resolve, reject) => {
        this.txCharacteristic.write(chunk, false, (err: any) => {
          if (err) {
            rnsLog(`Error writing to BLE: ${err.message}`, LogLevel.ERROR);
            reject(err);
          } else {
            resolve();
          }
        });
      });
    }
  }
}
