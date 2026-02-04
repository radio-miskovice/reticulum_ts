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

// TypeScript implementation of the original Channel.py from Reticulum

import { LogLevel, rnsLog } from './RNS';
import type { Packet } from './Packet';

/**
 * Reticulum Channel implementation in TypeScript
 * Ported from Python RNS.Channel
 */

/**
 * System-reserved message types for internal channel operations.
 * Message types >= 0xf000 are reserved for system use.
 */
export enum SystemMessageTypes {
  /** Stream data message type used by StreamBuffer */
  SMT_STREAM_DATA = 0xff00
}

/**
 * Channel exception reason codes.
 * Indicates the specific cause of a ChannelException.
 */
export enum ChnExcReason {
  /** Message class lacks MSGTYPE attribute */
  NO_MSG_TYPE = 0,
  /** Message class has invalid or reserved MSGTYPE */
  INVALID_MSG_TYPE = 1,
  /** Message type not registered with channel */
  NOT_REGISTERED = 2,
  /** Link is not ready to send messages */
  LINK_NOT_READY = 3,
  /** Message has already been sent */
  ALREADY_SENT = 4,
  /** Packed message exceeds MDU */
  TOO_BIG = 5
}

/**
 * Exception thrown when channel operations fail.
 * Contains a reason code indicating the specific error.
 */
export class ChannelException extends Error {
  /** The reason code for this exception */
  public readonly type: ChnExcReason;

  /**
   * Creates a new ChannelException.
   * @param ceType - The reason code for this exception
   * @param message - Optional error message
   */
  constructor(ceType: ChnExcReason, message?: string) {
    super(message);
    this.type = ceType;
    this.name = 'ChannelException';
  }
}

/**
 * Internal message state tracking for packets in flight.
 * Used to track delivery status of messages in the channel.
 */
enum MessageState {
  NEW = 0,
  SENT = 1,
  DELIVERED = 2,
  /** Message failed to deliver after max retries */
  FAILED = 3
}

/**
 * Base class for all channel message types.
 * Subclasses must define a static MSGTYPE property and implement pack/unpack methods.
 */
export abstract class MessageBase {
  /** Message type identifier (0x0000-0xefff for user messages, 0xf000+ reserved) */
  public static MSGTYPE?: number;

  /**
   * Serializes the message to a Buffer.
   * @returns Packed message data
   */
  abstract pack(): Buffer;
  
  /**
   * Deserializes the message from a Buffer.
   * @param raw - Raw message data
   */
  abstract unpack(raw: Buffer): void;
}

/**
 * Callback function type for message handlers.
 * @param message - The received message
 * @returns true to stop propagation to other handlers, false to continue
 */
type MessageCallbackType = (message: MessageBase) => boolean;

/**
 * Abstract base class for channel packet outlets.
 * Provides the interface for sending channel messages over different transport mechanisms.
 * @template TPacket - The packet type used by this outlet (defaults to Packet)
 */
export abstract class ChannelOutletBase<TPacket = Packet> {
  /**
   * Sends raw data as a new packet.
   * @param raw - Raw packet data
   * @returns The created packet object
   */
  abstract send(raw: Buffer): TPacket;
  
  /**
   * Resends an existing packet.
   * @param packet - The packet to resend
   * @returns The resent packet object
   */
  abstract resend(packet: TPacket): TPacket;
  
  /**
   * Gets the Maximum Data Unit size for this outlet.
   * @returns Maximum packet size in bytes
   */
  abstract get mdu(): number;
  
  /**
   * Gets the current Round-Trip Time for this outlet.
   * @returns RTT in seconds
   */
  abstract get rtt(): number;
  
  /**
   * Checks if the outlet is currently usable.
   * @returns true if outlet can send packets
   */
  abstract get isUsable(): boolean;
  
  /**
   * Gets the current state of a packet.
   * @param packet - The packet to check
   * @returns Current message state
   */
  abstract getPacketState(packet: TPacket): MessageState;
  
  /**
   * Called when the outlet times out.
   * Should perform cleanup and teardown operations.
   */
  abstract timedOut(): void;
  
  /**
   * Returns a string representation of this outlet.
   * @returns String description
   */
  abstract toString(): string;
  
  /**
   * Sets a timeout callback for a packet.
   * @param packet - The packet to monitor
   * @param callback - Callback to invoke on timeout
   * @param timeout - Timeout duration in seconds
   */
  abstract setPacketTimeoutCallback(
    packet: TPacket,
    callback?: (packet: TPacket) => void,
    timeout?: number
  ): void;
  
  /**
   * Sets a delivery callback for a packet.
   * @param packet - The packet to monitor
   * @param callback - Callback to invoke on delivery confirmation
   */
  abstract setPacketDeliveredCallback(
    packet: TPacket,
    callback?: (packet: TPacket) => void
  ): void;
  
  /**
   * Gets a unique identifier for a packet.
   * @param packet - The packet to identify
   * @returns Unique packet identifier
   */
  abstract getPacketId(packet: TPacket): any;
}

/**
 * Internal container for channel messages in flight.
 * Wraps messages with metadata for transmission and tracking.
 * @template TPacket - The packet type used by the outlet
 */
class Envelope<TPacket = Packet> {
  /** Timestamp when envelope was created (seconds since epoch) */
  public ts: number;
  /** Random unique identifier for this envelope */
  public id: number;
  /** The message being transmitted */
  public message?: MessageBase;
  /** Serialized message data with channel header */
  public raw?: Buffer;
  /** The underlying packet object */
  public packet?: TPacket;
  /** Sequence number (0-65535) */
  public sequence?: number;
  /** The outlet used to send this message */
  public outlet: ChannelOutletBase<TPacket>;
  /** Number of transmission attempts */
  public tries: number = 0;
  /** Whether the message has been deserialized */
  public unpacked: boolean = false;
  /** Whether the message has been serialized */
  public packed: boolean = false;
  /** Whether this envelope is tracked in a ring buffer */
  public tracked: boolean = false;

  /**
   * Creates a new envelope.
   * @param outlet - The outlet to send through
   * @param message - Optional message to send
   * @param raw - Optional raw data to receive
   * @param sequence - Optional sequence number
   */
  constructor(
    outlet: ChannelOutletBase<TPacket>,
    message?: MessageBase,
    raw?: Buffer,
    sequence?: number
  ) {
    this.ts = Date.now() / 1000;
    this.id = Math.random(); // Simple ID generation
    this.message = message;
    this.raw = raw;
    this.sequence = sequence;
    this.outlet = outlet;
  }

  /**
   * Deserializes a received envelope from raw data.
   * Channel header format (6 bytes):
   *   - Bytes 0-1: Message type (uint16 BE)
   *   - Bytes 2-3: Sequence number (uint16 BE)
   *   - Bytes 4-5: Data length (uint16 BE)
   *   - Bytes 6+: Message data
   * @param messageFactories - Map of message type to constructor
   * @returns The deserialized message
   * @throws {ChannelException} If message type is not registered
   */
  unpack(messageFactories: Map<number, new () => MessageBase>): MessageBase {
    if (!this.raw || this.raw.length < 6) {
      throw new Error('Invalid raw data');
    }

    // Extract channel header fields
    const msgtype = this.raw.readUInt16BE(0);
    this.sequence = this.raw.readUInt16BE(2);
    const length = this.raw.readUInt16BE(4);
    const raw = this.raw.subarray(6);

    const ctor = messageFactories.get(msgtype);
    if (!ctor) {
      throw new ChannelException(
        ChnExcReason.NOT_REGISTERED,
        `Unable to find constructor for Channel MSGTYPE ${msgtype.toString(16)}`
      );
    }

    const message = new ctor();
    message.unpack(raw);
    this.unpacked = true;
    this.message = message;

    return message;
  }

  /**
   * Serializes the envelope's message into raw data with channel header.
   * @returns Buffer containing header + message data
   * @throws {ChannelException} If message lacks MSGTYPE
   */
  pack(): Buffer {
    if (!this.message) {
      throw new Error('No message to pack');
    }

    const messageClass = this.message.constructor as typeof MessageBase;
    if (messageClass.MSGTYPE == undefined) {
      throw new ChannelException(
        ChnExcReason.NO_MSG_TYPE,
        `${messageClass.name} lacks MSGTYPE`
      );
    }

    // Serialize message payload
    const data = this.message.pack();
    
    // Build channel header (6 bytes)
    const header = Buffer.alloc(6);
    header.writeUInt16BE(messageClass.MSGTYPE, 0);  // Message type
    header.writeUInt16BE(this.sequence!, 2);         // Sequence number
    header.writeUInt16BE(data.length, 4);            // Payload length

    this.raw = Buffer.concat([header, data]);
    this.packed = true;
    return this.raw;
  }
}

/**
 * Reticulum Channel provides reliable, ordered message delivery over a Link.
 * 
 * Features:
 * - Automatic retransmission with exponential backoff
 * - Sliding window flow control with RTT-based adaptation
 * - Message sequencing and ordering
 * - Type-safe message registration and callbacks
 * 
 * The channel adapts its window size based on measured RTT:
 * - Fast links (< 180ms RTT): Up to 48 messages in flight
 * - Medium links (180-750ms RTT): Up to 12 messages in flight
 * - Slow links (> 750ms RTT): Up to 5 messages in flight
 */
export class Channel {
  // Window size constants for different link speeds
  /** Default initial window size */
  public static readonly WINDOW = 2;
  /** Minimum window size */
  public static readonly WINDOW_MIN = 2;
  /** Minimum window limit for slow links */
  public static readonly WINDOW_MIN_LIMIT_SLOW = 2;
  /** Minimum window limit for medium-speed links */
  public static readonly WINDOW_MIN_LIMIT_MEDIUM = 5;
  /** Minimum window limit for fast links */
  public static readonly WINDOW_MIN_LIMIT_FAST = 16;
  /** Maximum window size for slow links */
  public static readonly WINDOW_MAX_SLOW = 5;
  /** Maximum window size for medium-speed links */
  public static readonly WINDOW_MAX_MEDIUM = 12;
  /** Maximum window size for fast links */
  public static readonly WINDOW_MAX_FAST = 48;
  /** Absolute maximum window size */
  public static readonly WINDOW_MAX = Channel.WINDOW_MAX_FAST;
  /** Number of successful rounds before increasing rate tier */
  public static readonly FAST_RATE_THRESHOLD = 10;
  /** RTT threshold for fast link classification (180ms) */
  public static readonly RTT_FAST = 0.18;
  /** RTT threshold for medium link classification (750ms) */
  public static readonly RTT_MEDIUM = 0.75;
  /** RTT threshold for slow link classification (1.45s) */
  public static readonly RTT_SLOW = 1.45;
  /** Allowed variance in window limits */
  public static readonly WINDOW_FLEXIBILITY = 4;
  /** Maximum sequence number (65535) */
  public static readonly SEQ_MAX = 0xFFFF;
  /** Sequence number modulus for wrap-around */
  public static readonly SEQ_MODULUS = Channel.SEQ_MAX + 1;

  /** The outlet used for sending packets */
  private _outlet: ChannelOutletBase;
  /** Ring buffer of outgoing envelopes awaiting acknowledgment */
  private _txRing: Envelope[] = [];
  /** Ring buffer of received envelopes awaiting processing */
  private _rxRing: Envelope[] = [];
  /** Registered message handler callbacks */
  private _messageCallbacks: MessageCallbackType[] = [];
  /** Next sequence number to assign to outgoing messages */
  private _nextSequence: number = 0;
  /** Next expected sequence number for incoming messages */
  private _nextRxSequence: number = 0;
  /** Map of message type ID to constructor function */
  private _messageFactories: Map<number, new () => MessageBase> = new Map();
  /** Maximum number of retransmission attempts */
  private _maxTries: number = 5;
  /** Lock object for synchronization (placeholder) */
  private _lock: any = {};

  /** Count of consecutive successful rounds at fast rate */
  private fastRateRounds: number = 0;
  /** Count of consecutive successful rounds at medium rate */
  private mediumRateRounds: number = 0;
  /** Current sliding window size (messages in flight) */
  private window: number;
  /** Current maximum allowed window size */
  private windowMax: number;
  /** Current minimum allowed window size */
  private windowMin: number;
  /** Allowed variance in window size */
  private windowFlexibility: number;

  /**
   * Creates a new Channel over the specified outlet.
   * Initializes window size based on outlet RTT.
   * @param outlet - The packet outlet to use for transmission
   */
  constructor(outlet: ChannelOutletBase) {
    this._outlet = outlet;

    // Initialize window parameters based on link speed
    if (outlet.rtt > Channel.RTT_SLOW) {
      // Very slow link: minimal window to avoid congestion
      this.window = 1;
      this.windowMax = 1;
      this.windowMin = 1;
      this.windowFlexibility = 1;
    } else {
      // Normal operation: start conservatively and adapt
      this.window = Channel.WINDOW;
      this.windowMax = Channel.WINDOW_MAX_SLOW;
      this.windowMin = Channel.WINDOW_MIN;
      this.windowFlexibility = Channel.WINDOW_FLEXIBILITY;
    }
  }

  /**
   * Registers a message type for use with this channel.
   * @param messageClass - Message class with static MSGTYPE property
   */
  registerMessageType(messageClass: new () => MessageBase): void {
    this._registerMessageType(messageClass, false);
  }

  /**
   * Internal method to register a message type.
   * Validates the message class and adds it to the factory map.
   * @param messageClass - Message class to register
   * @param isSystemType - Whether this is a system-reserved type (>= 0xf000)
   * @throws {ChannelException} If message type is invalid or reserved
   */
  _registerMessageType(
    messageClass: new () => MessageBase,
    isSystemType: boolean
  ): void {
    const msgtype = (messageClass as any).MSGTYPE;

    if (msgtype === undefined || msgtype === undefined) {
      throw new ChannelException(
        ChnExcReason.INVALID_MSG_TYPE,
        `${messageClass.name} has invalid MSGTYPE class attribute.`
      );
    }

    if (msgtype >= 0xf000 && !isSystemType) {
      throw new ChannelException(
        ChnExcReason.INVALID_MSG_TYPE,
        `${messageClass.name} has system-reserved message type.`
      );
    }

    try {
      new messageClass();
    } catch (ex) {
      throw new ChannelException(
        ChnExcReason.INVALID_MSG_TYPE,
        `${messageClass.name} raised an exception when constructed: ${ex}`
      );
    }

    this._messageFactories.set(msgtype, messageClass);
  }

  /**
   * Adds a message handler callback.
   * Handlers are called in order when messages are received.
   * @param callback - Handler function returning true to stop propagation
   */
  addMessageHandler(callback: MessageCallbackType): void {
    if (!this._messageCallbacks.includes(callback)) {
      this._messageCallbacks.push(callback);
    }
  }

  /**
   * Removes a previously registered message handler.
   * @param callback - The handler function to remove
   */
  removeMessageHandler(callback: MessageCallbackType): void {
    const index = this._messageCallbacks.indexOf(callback);
    if (index > -1) {
      this._messageCallbacks.splice(index, 1);
    }
  }

  /**
   * Shuts down the channel, clearing all callbacks and pending messages.
   */
  private _shutdown(): void {
    this._messageCallbacks = [];
    this._clearRings();
  }

  /**
   * Clears all pending messages from TX and RX ring buffers.
   * Cancels timeout and delivery callbacks for all tracked packets.
   */
  private _clearRings(): void {
    for (const envelope of this._txRing) {
      if (envelope.packet) {
        this._outlet.setPacketTimeoutCallback(envelope.packet, undefined);
        this._outlet.setPacketDeliveredCallback(envelope.packet, undefined);
      }
    }
    this._txRing = [];
    this._rxRing = [];
  }

  /**
   * Inserts an envelope into a ring buffer in sequence order.
   * Handles sequence number wrap-around correctly.
   * @param envelope - The envelope to insert
   * @param ring - The ring buffer (TX or RX)
   * @returns true if inserted, false if duplicate
   */
  private _emplaceEnvelope(envelope: Envelope, ring: Envelope[]): boolean {
    for (let i = 0; i < ring.length; i++) {
      const existing = ring[i];

      // Reject duplicates
      if (envelope.sequence === existing.sequence) {
        return false;
      }

      // Insert in sorted order, accounting for sequence wrap-around
      // (compare against next expected to detect wrap-around correctly)
      if (
        envelope.sequence! < existing.sequence! &&
        !(this._nextRxSequence - envelope.sequence! > Channel.SEQ_MAX / 2)
      ) {
        ring.splice(i, 0, envelope);
        envelope.tracked = true;
        return true;
      }
    }

    // Append at end if not inserted earlier
    envelope.tracked = true;
    ring.push(envelope);
    return true;
  }

  /**
   * Runs all registered message callbacks for a received message.
   * Stops at the first callback that returns true.
   * @param message - The message to process
   */
  private _runCallbacks(message: MessageBase): void {
    const cbs = [...this._messageCallbacks];

    for (const cb of cbs) {
      try {
        if (cb(message)) {
          return;
        }
      } catch (e) {
        console.error(`Channel error in message callback: ${(e as Error).message}`);
      }
    }
  }

  /**
   * Receives and processes raw channel data from the outlet.
   * Handles message ordering, duplicate detection, and sequence wrap-around.
   * Messages are delivered to callbacks only when all preceding messages have been received.
   * @param raw - Raw channel packet data
   */
  _receive(raw: Buffer): void {
    try {
      const envelope = new Envelope(this._outlet, undefined, raw);
      const message = envelope.unpack(this._messageFactories);

      // Check if this is a late/duplicate message
      // Must account for sequence wrap-around (0xFFFF -> 0x0000)
      if (envelope.sequence! < this._nextRxSequence) {
        const windowOverflow =
          (this._nextRxSequence + Channel.WINDOW_MAX) % Channel.SEQ_MODULUS;
        if (windowOverflow < this._nextRxSequence) {
          // Next rx wrapped around, check if message is in valid window
          if (envelope.sequence! > windowOverflow) {
            return;  // Too old, reject
          }
        } else {
          return;  // Too old, reject
        }
      }

      const isNew = this._emplaceEnvelope(envelope, this._rxRing);

      if (!isNew) {
        return;  // Duplicate, ignore
      }

      // Extract contiguous messages starting from next expected sequence
      // Only deliver messages when all preceding ones have been received
      const contiguous: Envelope[] = [];
      for (const e of this._rxRing) {
        if (e.sequence === this._nextRxSequence) {
          contiguous.push(e);
          this._nextRxSequence = (this._nextRxSequence + 1) % Channel.SEQ_MODULUS;
          
          // Handle sequence wrap-around edge case
          // After processing 0xFFFF, next is 0x0000 - check for it explicitly
          if (this._nextRxSequence === 0) {
            for (const e2 of this._rxRing) {
              if (e2.sequence === this._nextRxSequence) {
                contiguous.push(e2);
                this._nextRxSequence = (this._nextRxSequence + 1) % Channel.SEQ_MODULUS;
              }
            }
          }
        }
      }

      // Deliver contiguous messages to callbacks and remove from RX ring
      for (const e of contiguous) {
        const m = e.unpacked ? e.message! : e.unpack(this._messageFactories);
        const index = this._rxRing.indexOf(e);
        if (index > -1) {
          this._rxRing.splice(index, 1);
        }
        this._runCallbacks(m);
      }
    } catch (e) {
      console.error(`Error receiving data on channel: ${(e as Error).message}`);
    }
  }

  /**
   * Checks if the channel is ready to send a new message.
   * Ready when outlet is usable and window is not full.
   * @returns true if a message can be sent now
   */
  isReadyToSend(): boolean {
    if (!this._outlet.isUsable) {
      return false;
    }

    // Count messages in flight (sent but not delivered)
    let outstanding = 0;
    for (const envelope of this._txRing) {
      if (envelope.outlet === this._outlet) {
        if (
          !envelope.packet ||
          this._outlet.getPacketState(envelope.packet) !== MessageState.DELIVERED
        ) {
          outstanding++;
        }
      }
    }

    // Window not full if outstanding < window size
    return outstanding < this.window;
  }

  private _packetDelivered(packet: any): void {
    this._packetTxOp(packet, () => true);
  }

  private _packetTimeout(packet: any): void {
    const retryEnvelope = (envelope: Envelope): boolean => {
      if (envelope.tries >= this._maxTries) {
        this._shutdown();
        this._outlet.timedOut();
        return true;
      }

      envelope.tries++;
      this._outlet.resend(envelope.packet!);
      this._outlet.setPacketDeliveredCallback(
        envelope.packet!,
        this._packetDelivered.bind(this)
      );
      this._outlet.setPacketTimeoutCallback(
        envelope.packet!,
        this._packetTimeout.bind(this),
        this._getPacketTimeoutTime(envelope.tries)
      );
      this._updatePacketTimeouts();

      if (this.window > this.windowMin) {
        this.window--;
        if (this.windowMax > this.windowMin + this.windowFlexibility) {
          this.windowMax--;
        }
      }

      return false;
    };

    if (this._outlet.getPacketState(packet) !== MessageState.DELIVERED) {
      this._packetTxOp(packet, retryEnvelope);
    }
  }

  /**
   * Performs an operation on the envelope corresponding to a packet.
   * If the operation returns true, removes the envelope from TX ring.
   * Implements RTT-based adaptive window sizing.
   * @param packet - The packet to operate on
   * @param op - Operation returning true to remove envelope
   */
  private _packetTxOp(packet: any, op: (envelope: Envelope) => boolean): void {
    const envelope = this._txRing.find(
      (e) => e.packet && this._outlet.getPacketId(e.packet) === this._outlet.getPacketId(packet)
    );

    if (envelope && op(envelope)) {
      envelope.tracked = false;
      const index = this._txRing.indexOf(envelope);
      if (index > -1) {
        this._txRing.splice(index, 1);

        // Increase window on successful delivery
        if (this.window < this.windowMax) {
          this.window++;
        }

        // Adapt window limits based on measured RTT
        // Faster links can sustain larger windows for better throughput
        if (this._outlet.rtt !== 0) {
          if (this._outlet.rtt > Channel.RTT_FAST) {
            // Slow or medium link
            this.fastRateRounds = 0;
            if (this._outlet.rtt > Channel.RTT_MEDIUM) {
              // Slow link: keep conservative limits
              this.mediumRateRounds = 0;
            } else {
              // Medium link: upgrade after sustained performance
              this.mediumRateRounds++;
              if (
                this.windowMax < Channel.WINDOW_MAX_MEDIUM &&
                this.mediumRateRounds === Channel.FAST_RATE_THRESHOLD
              ) {
                this.windowMax = Channel.WINDOW_MAX_MEDIUM;
                this.windowMin = Channel.WINDOW_MIN_LIMIT_MEDIUM;
              }
            }
          } else {
            // Fast link: upgrade to maximum window after sustained performance
            this.fastRateRounds++;
            if (
              this.windowMax < Channel.WINDOW_MAX_FAST &&
              this.fastRateRounds === Channel.FAST_RATE_THRESHOLD
            ) {
              this.windowMax = Channel.WINDOW_MAX_FAST;
              this.windowMin = Channel.WINDOW_MIN_LIMIT_FAST;
            }
          }
        }
      }
    }
  }

  /**
   * Calculates packet timeout based on RTT, retry count, and queue depth.
   * Uses exponential backoff (1.5^tries) multiplied by RTT-based baseline.
   * Accounts for queuing delay by scaling with TX ring size.
   * @param tries - Number of attempts (1-based)
   * @returns Timeout in seconds
   */
  private _getPacketTimeoutTime(tries: number): number {
    return (
      Math.pow(1.5, tries - 1) *                    // Exponential backoff
      Math.max(this._outlet.rtt * 2.5, 0.025) *     // 2.5x RTT, minimum 25ms
      (this._txRing.length + 1.5)                   // Queue depth factor
    );
  }

  /**
   * Updates timeout values for all packets in TX ring.
   * Called after window size or ring size changes to recalculate delays.
   */
  private _updatePacketTimeouts(): void {
    for (const envelope of this._txRing) {
      const updatedTimeout = this._getPacketTimeoutTime(envelope.tries);
      if (envelope.packet) {
        this._outlet.setPacketTimeoutCallback(
          envelope.packet,
          this._packetTimeout.bind(this),
          updatedTimeout
        );
      }
    }
  }

  /**
   * Sends a message through the channel.
   * The message is serialized, sequenced, and transmitted with automatic retry.
   * @param message - The message to send
   * @returns The envelope containing the sent message
   * @throws {ChannelException} If channel is not ready or message too large
   */
  send(message: MessageBase): Envelope {
    if (!this.isReadyToSend()) {
      throw new ChannelException(ChnExcReason.LINK_NOT_READY, 'Link is not ready');
    }

    // Create envelope with next sequence number
    const envelope = new Envelope(
      this._outlet,
      message,
      undefined,
      this._nextSequence
    );
    this._nextSequence = (this._nextSequence + 1) % Channel.SEQ_MODULUS;
    this._emplaceEnvelope(envelope, this._txRing);

    // Serialize and validate size
    envelope.pack();
    if (envelope.raw!.length > this._outlet.mdu) {
      throw new ChannelException(
        ChnExcReason.TOO_BIG,
        `Packed message too big: ${envelope.raw!.length} > ${this._outlet.mdu}`
      );
    }

    // Send and set up tracking callbacks
    envelope.packet = this._outlet.send(envelope.raw!);
    envelope.tries++;
    this._outlet.setPacketDeliveredCallback(
      envelope.packet,
      this._packetDelivered.bind(this)
    );
    this._outlet.setPacketTimeoutCallback(
      envelope.packet,
      this._packetTimeout.bind(this),
      this._getPacketTimeoutTime(envelope.tries)
    );
    // Recalculate timeouts for all packets due to changed queue depth
    this._updatePacketTimeouts();

    return envelope;
  }

  /**
   * Gets the Maximum Data Unit for messages on this channel.
   * Accounts for 6-byte channel header overhead.
   * @returns Maximum message payload size in bytes
   */
  get mdu(): number {
    let mdu = this._outlet.mdu - 6; // Subtract channel header size
    if (mdu > 0xFFFF) {
      mdu = 0xFFFF;  // Cap at 16-bit max for length field
    }
    return mdu;
  }

  /**
   * Closes the channel, canceling all pending operations.
   */
  close(): void {
    this._shutdown();
  }

  /**
   * Implements Disposable interface for use with explicit resource management.
   * Allows using channel with `using` keyword when available.
   */
  [Symbol.dispose](): void {
    this.close();
  }
}

/**
 * LinkChannelOutlet implements ChannelOutletBase for Reticulum Links.
 * Bridges Channel messages to Link packets, handling packet lifecycle and state tracking.
 * Uses dynamic imports to avoid circular dependencies with Link and Packet modules.
 */
export class LinkChannelOutlet extends ChannelOutletBase<Packet> {
  /** The Link this outlet sends over (any type to avoid circular dependency) */
  private link: any;

  /**
   * Creates a new LinkChannelOutlet.
   * @param link - The Link instance to send packets over
   */
  constructor(link: any) {
    super();
    this.link = link;
  }

  /**
   * Sends raw channel data as a new packet over the link.
   * Only transmits if link is ACTIVE.
   * @param raw - Serialized channel message with header
   * @returns The created Packet instance
   */
  send(raw: Buffer): any {
    // Dynamic imports to break circular dependency
    const { Packet, PacketContext } = require('./Packet');
    const { LinkState } = require('./Link');
    
    const packet = new Packet(this.link, raw, PacketContext.CHANNEL);
    if (this.link.status === LinkState.ACTIVE) {
      packet.send().catch((e: Error) => {
        rnsLog(`Failed to send channel packet: ${e.message}`, LogLevel.ERROR);
      });
    }
    return packet;
  }

  /**
   * Resends an existing packet.
   * @param packet - The Packet to retransmit
   * @returns The same Packet instance
   */
  resend(packet: any): any {
    packet.resend().catch((e: Error) => {
      rnsLog(`Failed to resend channel packet: ${e.message}`, LogLevel.ERROR);
    });
    return packet;
  }

  /**
   * Gets the Maximum Data Unit from the underlying link.
   * @returns Link MDU in bytes
   */
  get mdu(): number {
    return this.link.mdu;
  }

  /**
   * Gets the Round-Trip Time from the underlying link.
   * @returns Link RTT in seconds
   */
  get rtt(): number {
    return this.link.rtt;
  }

  /**
   * Checks if the outlet is usable.
   * Currently always returns true due to issues with Link.status checking.
   * @returns true
   */
  get isUsable(): boolean {
    return true;
  }

  /**
   * Maps packet receipt status to channel message state.
   * @param packet - The Packet to check
   * @returns Corresponding MessageState
   * @throws {Error} If receipt status is unexpected
   */
  getPacketState(packet: any): MessageState {
    if (packet.receipt === undefined || packet.receipt === undefined) {
      return MessageState.FAILED;
    }

    const status = packet.receipt.getStatus();
    
    // Import PacketReceipt status constants
    const { PacketReceiptStatus } = require('./Packet');
    
    if (status === PacketReceiptStatus.SENT) {
      return MessageState.SENT;
    }
    if (status === PacketReceiptStatus.DELIVERED) {
      return MessageState.DELIVERED;
    }
    if (status === PacketReceiptStatus.FAILED) {
      return MessageState.FAILED;
    }
    
    throw new Error(`Unexpected receipt state: ${status}`);
  }

  /**
   * Called when the outlet times out.
   * Tears down the underlying link.
   */
  timedOut(): void {
    this.link.teardown();
  }

  /**
   * Returns a string representation of this outlet.
   * @returns Description including link info
   */
  toString(): string {
    return `LinkChannelOutlet(${this.link})`;
  }

  /**
   * Sets a timeout callback on a packet's receipt.
   * Wraps the callback to pass the packet instead of receipt.
   * @param packet - The Packet to monitor
   * @param callback - Callback invoked on timeout
   * @param timeout - Timeout duration in seconds
   */
  setPacketTimeoutCallback(
    packet: any,
    callback?: (packet: any) => void,
    timeout?: number
  ): void {
    if (timeout && packet.receipt) {
      packet.receipt.setTimeout(timeout);
    }

    // Wrap callback to pass packet instead of receipt
    const inner = (receipt: any) => {
      if (callback) {
        callback(packet);
      }
    };

    if (packet && packet.receipt) {
      packet.receipt.setTimeoutCallback(callback ? inner : undefined);
    }
  }

  /**
   * Sets a delivery callback on a packet's receipt.
   * Wraps the callback to pass the packet instead of receipt.
   * @param packet - The Packet to monitor
   * @param callback - Callback invoked on delivery
   */
  setPacketDeliveredCallback(
    packet: any,
    callback?: (packet: any) => void
  ): void {
    // Wrap callback to pass packet instead of receipt
    const inner = (receipt: any) => {
      if (callback) {
        callback(packet);
      }
    };

    if (packet && packet.receipt) {
      packet.receipt.setDeliveryCallback(callback ? inner : undefined);
    }
  }

  /**
   * Gets a unique identifier for a packet.
   * Uses the packet's hash as the ID.
   * @param packet - The Packet to identify
   * @returns Packet hash, or undefined if unavailable
   */
  getPacketId(packet: any): any {
    if (packet && typeof packet.getHash === 'function') {
      return packet.getHash();
    }
    return undefined;
  }
}