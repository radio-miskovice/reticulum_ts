/**
 * Reticulum Example Interface
 * 
 * This RNS example demonstrates creating a custom serial
 * interface definition. It uses HDLC framing to packetize
 * data over a serial connection.
 * 
 * To use this interface, add an entry to your Reticulum
 * configuration file similar to this:
 * 
 *   [[Example Custom Interface]]
 *     type = ExampleInterface
 *     enabled = no
 *     mode = gateway
 *     port = /dev/ttyUSB0
 *     speed = 115200
 *     databits = 8
 *     parity = none
 *     stopbits = 1
 * 
 * Note: This example requires the 'serialport' npm package.
 * Install it with: npm install serialport
 */

import { Interface } from '../interfaces/Interface';
import { rnsLog, LogLevel } from '../RNS';
import { SerialConnection, SerialConfig } from '../interfaces/PhysicalConnection';
import { HDLCFraming } from '../interfaces/middleware/HDLCFraming';

/**
 * Example custom interface that communicates over a serial
 * port using HDLC framing, similar to PPP. This demonstrates
 * how to create a custom interface by extending the base
 * Interface class.
 */
export class ExampleInterface extends Interface {
  // All interface classes must define a default IFAC size,
  // used in IFAC setup when the user has not specified a
  // custom IFAC size. This option is specified in bytes.
  static readonly DEFAULT_IFAC_SIZE = 8;

  // Serial port configuration
  port: string;
  speed: number;
  databits: number;
  parity: string;
  stopbits: number;
  timeout: number;

  // Internal state
  private connection?: SerialConnection;
  private hdlc: HDLCFraming = new HDLCFraming();
  private shouldReconnect: boolean = true;
  private reconnecting: boolean = false;

  /**
   * Creates an ExampleInterface instance.
   * 
   * All Reticulum interfaces must accept configuration
   * parameters that define how the interface should behave.
   * 
   * @param name - The name of this interface instance
   * @param port - The serial port path (e.g. /dev/ttyUSB0 or COM3)
   * @param speed - Baud rate (default: 9600)
   * @param databits - Data bits per byte (default: 8)
   * @param parity - Parity checking: 'N'one, 'E'ven, 'O'dd (default: 'N')
   * @param stopbits - Number of stop bits (default: 1)
   */
  constructor(
    name: string,
    port: string,
    speed: number = 9600,
    databits: number = 8,
    parity: string = 'N',
    stopbits: number = 1,
  ) {
    // We start out by initialising the super-class
    super();

    // All interfaces must supply a hardware MTU value.
    // This should be the maximum data packet payload size
    // that the underlying medium is capable of handling
    // in all cases without any segmentation.
    this.hwMtu = 564;

    // Set the interface name
    this.name = name;

    // Configure internal properties from the supplied
    // configuration parameters
    this.port = port;
    this.speed = speed;
    this.databits = databits;
    this.parity = parity;
    this.stopbits = stopbits;
    this.timeout = 100;

    // We can set the indicated bit-rate of the interface
    // to the serial port speed
    this.bitrate = speed;

    // We initially set "online" to false, since the
    // interface has not actually been fully initialised
    // and connected yet
    this.online = false;
  }

  /**
   * Perform async initialization by opening the serial
   * port and starting the read loop.
   * 
   * This method is called by the base class initialize()
   * method. Subclasses override this instead of initialize()
   * to handle the async setup.
   */
  protected async performInitialization(): Promise<void> {
    await this.openPort();

    // Wait a small amount of time for the hardware
    // to initialise
    await new Promise(resolve => setTimeout(resolve, 500));

    if (this.connection?.isConnected()) {
      this.configureDevice();
    } else {
      throw new Error('Could not open serial port');
    }
  }

  /**
   * Open the serial port with supplied configuration
   * parameters and store a reference to the open port.
   */
  async openPort(): Promise<void> {
    rnsLog(`Opening serial port ${this.port}...`, LogLevel.VERBOSE);

    // Convert parity character to serialport format
    let parityValue: 'none' | 'even' | 'odd' = 'none';
    const p = this.parity.toUpperCase();
    if (p === 'E' || p === 'EVEN') {
      parityValue = 'even';
    } else if (p === 'O' || p === 'ODD') {
      parityValue = 'odd';
    }

    const config: SerialConfig = {
      path: this.port,
      baudRate: this.speed,
      dataBits: this.databits as 5 | 6 | 7 | 8,
      parity: parityValue,
      stopBits: this.stopbits as 1 | 2,
    };

    this.connection = new SerialConnection(config);
    this.setupConnectionHandlers();

    try {
      await this.connection.open();
      rnsLog(`Serial port ${this.port} opened`, LogLevel.VERBOSE);
    } catch (err) {
      rnsLog(`Failed to open serial port: ${(err as Error).message}`, LogLevel.ERROR);
      this.online = false;
      throw err;
    }
  }

  /**
   * Sets up event handlers on the serial connection.
   * When a full packet has been received (decoded from
   * HDLC framing), it will be passed to processIncoming,
   * which in turn emits it to the Transport instance.
   */
  private setupConnectionHandlers(): void {
    if (!this.connection) return;

    // Handle incoming data — decode HDLC frames
    this.connection.on('data', (chunk: Buffer) => {
      const frames = this.hdlc.decode(chunk);
      for (const frame of frames) {
        this.processIncoming(frame);
      }
    });

    // Handle disconnect — trigger reconnection
    this.connection.on('disconnect', () => {
      rnsLog(`Serial port ${this.port} disconnected`, LogLevel.WARNING);
      this.online = false;

      if (this.shouldReconnect && !this.reconnecting) {
        this.reconnectPort();
      }
    });

    // Handle connection errors
    this.connection.on('error', (err: Error) => {
      rnsLog(`A serial port error occurred: ${err.message}`, LogLevel.ERROR);
      rnsLog(`The interface ${this} experienced an unrecoverable error and is now offline.`, LogLevel.ERROR);
      this.online = false;
    });
  }

  /**
   * The only thing required after opening the port is
   * to mark the interface as online.
   */
  configureDevice(): void {
    if (!this.connection || !this.connection.isConnected()) {
      rnsLog('Cannot configure device: connection not open', LogLevel.ERROR);
      return;
    }

    this.online = true;
    rnsLog(`Serial port ${this.port} is now open`, LogLevel.VERBOSE);
  }

  /**
   * This method is called whenever a full packet has been
   * received over the underlying medium.
   * 
   * @param data - The received packet data
   */
  processIncoming(data: Buffer): void {
    // Update our received bytes counter
    this.rxb += data.length;

    // And send the data packet to the Transport
    // instance for processing
    this.emit('inbound', data);
  }

  /**
   * The running Reticulum Transport instance will call
   * this method on the interface whenever the interface
   * must transmit a packet.
   * 
   * @param data - The packet data to transmit
   */
  processOutgoing(data: Buffer): void {
    if (!this.online || !this.connection || !this.connection.isConnected()) return;

    // First, escape and packetize the data
    // according to HDLC framing
    const frameData = this.hdlc.encode(data);

    // Then write the framed data to the port
    this.connection.write(frameData).catch(err => {
      rnsLog(`Serial interface only wrote partial data: ${err.message}`, LogLevel.ERROR);
      this.online = false;
    });

    // Update the transmitted bytes counter
    this.txb += data.length;
  }

  /**
   * This method handles serial port disconnects.
   * It will periodically attempt to reconnect the port.
   */
  private reconnectPort(): void {
    if (this.reconnecting) return;
    this.reconnecting = true;

    rnsLog('Reticulum will attempt to reconnect the interface periodically.', LogLevel.ERROR);

    const attemptReconnect = async () => {
      if (this.online) {
        this.reconnecting = false;
        return;
      }

      try {
        rnsLog(`Attempting to reconnect serial port ${this.port} for ${this}...`, LogLevel.VERBOSE);
        await this.openPort();
        if (this.connection?.isConnected()) {
          this.configureDevice();
          this.reconnecting = false;
          rnsLog(`Reconnected serial port for ${this}`);
          return;
        }
      } catch (e) {
        rnsLog(`Error while reconnecting port: ${(e as Error).message}`, LogLevel.ERROR);
      }

      // Retry after 5 seconds
      setTimeout(attemptReconnect, 5000);
    };

    setTimeout(attemptReconnect, 5000);
  }

  /**
   * Signal to Reticulum that this interface should
   * not perform any ingress limiting.
   */
  shouldIngressLimit(): boolean {
    return false;
  }

  /**
   * We must provide a string representation of this
   * interface, that is used whenever the interface
   * is printed in logs or external programs.
   */
  toString(): string {
    return `ExampleInterface[${this.name}]`;
  }
}

// Export the interface class as the target class for
// Reticulum to use as an interface
export const interfaceClass = ExampleInterface;

