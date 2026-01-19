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

// TypeScript implementation of the original Channel.py from Reticulum

import { LogLevel, rnsLog } from './RNS';

/**
 * Reticulum Channel implementation in TypeScript
 * Ported from Python RNS.Channel
 */


export enum SystemMessageTypes {
  SMT_STREAM_DATA = 0xff00
}

export enum CEType {
  ME_NO_MSG_TYPE = 0,
  ME_INVALID_MSG_TYPE = 1,
  ME_NOT_REGISTERED = 2,
  ME_LINK_NOT_READY = 3,
  ME_ALREADY_SENT = 4,
  ME_TOO_BIG = 5
}

export class ChannelException extends Error {
  public readonly type: CEType;

  constructor(ceType: CEType, message?: string) {
    super(message);
    this.type = ceType;
    this.name = 'ChannelException';
  }
}

export enum MessageState {
  MSGSTATE_NEW = 0,
  MSGSTATE_SENT = 1,
  MSGSTATE_DELIVERED = 2,
  MSGSTATE_FAILED = 3
}

export abstract class MessageBase {
  public static MSGTYPE?: number;

  abstract pack(): Buffer;
  abstract unpack(raw: Buffer): void;
}

export type MessageCallbackType = (message: MessageBase) => boolean;

export abstract class ChannelOutletBase<TPacket = any> {
  abstract send(raw: Buffer): TPacket;
  abstract resend(packet: TPacket): TPacket;
  abstract get mdu(): number;
  abstract get rtt(): number;
  abstract get isUsable(): boolean;
  abstract getPacketState(packet: TPacket): MessageState;
  abstract timedOut(): void;
  abstract toString(): string;
  abstract setPacketTimeoutCallback(
    packet: TPacket,
    callback?: (packet: TPacket) => void,
    timeout?: number
  ): void;
  abstract setPacketDeliveredCallback(
    packet: TPacket,
    callback?: (packet: TPacket) => void
  ): void;
  abstract getPacketId(packet: TPacket): any;
}

class Envelope<TPacket = any> {
  public ts: number;
  public id: number;
  public message?: MessageBase;
  public raw?: Buffer;
  public packet?: TPacket;
  public sequence?: number;
  public outlet: ChannelOutletBase<TPacket>;
  public tries: number = 0;
  public unpacked: boolean = false;
  public packed: boolean = false;
  public tracked: boolean = false;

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

  unpack(messageFactories: Map<number, new () => MessageBase>): MessageBase {
    if (!this.raw || this.raw.length < 6) {
      throw new Error('Invalid raw data');
    }

    const msgtype = this.raw.readUInt16BE(0);
    this.sequence = this.raw.readUInt16BE(2);
    const length = this.raw.readUInt16BE(4);
    const raw = this.raw.subarray(6);

    const ctor = messageFactories.get(msgtype);
    if (!ctor) {
      throw new ChannelException(
        CEType.ME_NOT_REGISTERED,
        `Unable to find constructor for Channel MSGTYPE ${msgtype.toString(16)}`
      );
    }

    const message = new ctor();
    message.unpack(raw);
    this.unpacked = true;
    this.message = message;

    return message;
  }

  pack(): Buffer {
    if (!this.message) {
      throw new Error('No message to pack');
    }

    const messageClass = this.message.constructor as typeof MessageBase;
    if (messageClass.MSGTYPE == undefined) {
      throw new ChannelException(
        CEType.ME_NO_MSG_TYPE,
        `${messageClass.name} lacks MSGTYPE`
      );
    }

    const data = this.message.pack();
    const header = Buffer.alloc(6);
    header.writeUInt16BE(messageClass.MSGTYPE, 0);
    header.writeUInt16BE(this.sequence!, 2);
    header.writeUInt16BE(data.length, 4);

    this.raw = Buffer.concat([header, data]);
    this.packed = true;
    return this.raw;
  }
}

export class Channel {
  // Constants
  public static readonly WINDOW = 2;
  public static readonly WINDOW_MIN = 2;
  public static readonly WINDOW_MIN_LIMIT_SLOW = 2;
  public static readonly WINDOW_MIN_LIMIT_MEDIUM = 5;
  public static readonly WINDOW_MIN_LIMIT_FAST = 16;
  public static readonly WINDOW_MAX_SLOW = 5;
  public static readonly WINDOW_MAX_MEDIUM = 12;
  public static readonly WINDOW_MAX_FAST = 48;
  public static readonly WINDOW_MAX = Channel.WINDOW_MAX_FAST;
  public static readonly FAST_RATE_THRESHOLD = 10;
  public static readonly RTT_FAST = 0.18;
  public static readonly RTT_MEDIUM = 0.75;
  public static readonly RTT_SLOW = 1.45;
  public static readonly WINDOW_FLEXIBILITY = 4;
  public static readonly SEQ_MAX = 0xFFFF;
  public static readonly SEQ_MODULUS = Channel.SEQ_MAX + 1;

  private _outlet: ChannelOutletBase;
  private _txRing: Envelope[] = [];
  private _rxRing: Envelope[] = [];
  private _messageCallbacks: MessageCallbackType[] = [];
  private _nextSequence: number = 0;
  private _nextRxSequence: number = 0;
  private _messageFactories: Map<number, new () => MessageBase> = new Map();
  private _maxTries: number = 5;
  private _lock: any = {}; // Simple lock placeholder

  public fastRateRounds: number = 0;
  public mediumRateRounds: number = 0;
  public window: number;
  public windowMax: number;
  public windowMin: number;
  public windowFlexibility: number;

  constructor(outlet: ChannelOutletBase) {
    this._outlet = outlet;

    if (outlet.rtt > Channel.RTT_SLOW) {
      this.window = 1;
      this.windowMax = 1;
      this.windowMin = 1;
      this.windowFlexibility = 1;
    } else {
      this.window = Channel.WINDOW;
      this.windowMax = Channel.WINDOW_MAX_SLOW;
      this.windowMin = Channel.WINDOW_MIN;
      this.windowFlexibility = Channel.WINDOW_FLEXIBILITY;
    }
  }

  registerMessageType(messageClass: new () => MessageBase): void {
    this._registerMessageType(messageClass, false);
  }

  _registerMessageType(
    messageClass: new () => MessageBase,
    isSystemType: boolean
  ): void {
    const msgtype = (messageClass as any).MSGTYPE;

    if (msgtype === undefined || msgtype === undefined) {
      throw new ChannelException(
        CEType.ME_INVALID_MSG_TYPE,
        `${messageClass.name} has invalid MSGTYPE class attribute.`
      );
    }

    if (msgtype >= 0xf000 && !isSystemType) {
      throw new ChannelException(
        CEType.ME_INVALID_MSG_TYPE,
        `${messageClass.name} has system-reserved message type.`
      );
    }

    try {
      new messageClass();
    } catch (ex) {
      throw new ChannelException(
        CEType.ME_INVALID_MSG_TYPE,
        `${messageClass.name} raised an exception when constructed: ${ex}`
      );
    }

    this._messageFactories.set(msgtype, messageClass);
  }

  addMessageHandler(callback: MessageCallbackType): void {
    if (!this._messageCallbacks.includes(callback)) {
      this._messageCallbacks.push(callback);
    }
  }

  removeMessageHandler(callback: MessageCallbackType): void {
    const index = this._messageCallbacks.indexOf(callback);
    if (index > -1) {
      this._messageCallbacks.splice(index, 1);
    }
  }

  private _shutdown(): void {
    this._messageCallbacks = [];
    this._clearRings();
  }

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

  private _emplaceEnvelope(envelope: Envelope, ring: Envelope[]): boolean {
    for (let i = 0; i < ring.length; i++) {
      const existing = ring[i];

      if (envelope.sequence === existing.sequence) {
        return false;
      }

      if (
        envelope.sequence! < existing.sequence! &&
        !(this._nextRxSequence - envelope.sequence! > Channel.SEQ_MAX / 2)
      ) {
        ring.splice(i, 0, envelope);
        envelope.tracked = true;
        return true;
      }
    }

    envelope.tracked = true;
    ring.push(envelope);
    return true;
  }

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

  _receive(raw: Buffer): void {
    try {
      const envelope = new Envelope(this._outlet, undefined, raw);
      const message = envelope.unpack(this._messageFactories);

      if (envelope.sequence! < this._nextRxSequence) {
        const windowOverflow =
          (this._nextRxSequence + Channel.WINDOW_MAX) % Channel.SEQ_MODULUS;
        if (windowOverflow < this._nextRxSequence) {
          if (envelope.sequence! > windowOverflow) {
            return;
          }
        } else {
          return;
        }
      }

      const isNew = this._emplaceEnvelope(envelope, this._rxRing);

      if (!isNew) {
        return;
      }

      const contiguous: Envelope[] = [];
      for (const e of this._rxRing) {
        if (e.sequence === this._nextRxSequence) {
          contiguous.push(e);
          this._nextRxSequence = (this._nextRxSequence + 1) % Channel.SEQ_MODULUS;
        }
      }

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

  isReadyToSend(): boolean {
    if (!this._outlet.isUsable) {
      return false;
    }

    let outstanding = 0;
    for (const envelope of this._txRing) {
      if (envelope.outlet === this._outlet) {
        if (
          !envelope.packet ||
          this._outlet.getPacketState(envelope.packet) !== MessageState.MSGSTATE_DELIVERED
        ) {
          outstanding++;
        }
      }
    }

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

    if (this._outlet.getPacketState(packet) !== MessageState.MSGSTATE_DELIVERED) {
      this._packetTxOp(packet, retryEnvelope);
    }
  }

  private _packetTxOp(packet: any, op: (envelope: Envelope) => boolean): void {
    const envelope = this._txRing.find(
      (e) => this._outlet.getPacketId(e.packet) === this._outlet.getPacketId(packet)
    );

    if (envelope && op(envelope)) {
      envelope.tracked = false;
      const index = this._txRing.indexOf(envelope);
      if (index > -1) {
        this._txRing.splice(index, 1);

        if (this.window < this.windowMax) {
          this.window++;
        }

        // RTT-based window adjustment logic
        if (this._outlet.rtt !== 0) {
          if (this._outlet.rtt > Channel.RTT_FAST) {
            this.fastRateRounds = 0;
            if (this._outlet.rtt > Channel.RTT_MEDIUM) {
              this.mediumRateRounds = 0;
            } else {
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

  private _getPacketTimeoutTime(tries: number): number {
    return (
      Math.pow(1.5, tries - 1) *
      Math.max(this._outlet.rtt * 2.5, 0.025) *
      (this._txRing.length + 1.5)
    );
  }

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

  send(message: MessageBase): Envelope {
    if (!this.isReadyToSend()) {
      throw new ChannelException(CEType.ME_LINK_NOT_READY, 'Link is not ready');
    }

    const envelope = new Envelope(
      this._outlet,
      message,
      undefined,
      this._nextSequence
    );
    this._nextSequence = (this._nextSequence + 1) % Channel.SEQ_MODULUS;
    this._emplaceEnvelope(envelope, this._txRing);

    envelope.pack();
    if (envelope.raw!.length > this._outlet.mdu) {
      throw new ChannelException(
        CEType.ME_TOO_BIG,
        `Packed message too big: ${envelope.raw!.length} > ${this._outlet.mdu}`
      );
    }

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
    this._updatePacketTimeouts();

    return envelope;
  }

  get mdu(): number {
    let mdu = this._outlet.mdu - 6; // Header size
    if (mdu > 0xFFFF) {
      mdu = 0xFFFF;
    }
    return mdu;
  }

  close(): void {
    this._shutdown();
  }

  /**
   * Implements Disposable interface for use with explicit resource management
   * (using declare syntax when available)
   */
  [Symbol.dispose](): void {
    this.close();
  }
}

/**
 * An implementation of ChannelOutletBase for Link.
 * Allows Channel to send packets over a Link with Packets.
 */
export class LinkChannelOutlet extends ChannelOutletBase {
  private link: any; // Will be Link type, but avoiding circular dependency

  constructor(link: any) {
    super();
    this.link = link;
  }

  send(raw: Buffer): any {
    // Import at runtime to avoid circular dependency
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

  resend(packet: any): any {
    packet.resend().catch((e: Error) => {
      rnsLog(`Failed to resend channel packet: ${e.message}`, LogLevel.ERROR);
    });
    return packet;
  }

  get mdu(): number {
    return this.link.mdu;
  }

  get rtt(): number {
    return this.link.rtt;
  }

  get isUsable(): boolean {
    return true; // Had issues looking at Link.status
  }

  getPacketState(packet: any): MessageState {
    if (packet.receipt === undefined || packet.receipt === undefined) {
      return MessageState.MSGSTATE_FAILED;
    }

    const status = packet.receipt.getStatus();
    
    // Import PacketReceipt status constants
    const { PacketReceiptStatus } = require('./Packet');
    
    if (status === PacketReceiptStatus.SENT) {
      return MessageState.MSGSTATE_SENT;
    }
    if (status === PacketReceiptStatus.DELIVERED) {
      return MessageState.MSGSTATE_DELIVERED;
    }
    if (status === PacketReceiptStatus.FAILED) {
      return MessageState.MSGSTATE_FAILED;
    }
    
    throw new Error(`Unexpected receipt state: ${status}`);
  }

  timedOut(): void {
    this.link.teardown();
  }

  toString(): string {
    return `LinkChannelOutlet(${this.link})`;
  }

  setPacketTimeoutCallback(
    packet: any,
    callback?: (packet: any) => void,
    timeout?: number
  ): void {
    if (timeout && packet.receipt) {
      packet.receipt.setTimeout(timeout);
    }

    const inner = (receipt: any) => {
      if (callback) {
        callback(packet);
      }
    };

    if (packet && packet.receipt) {
      packet.receipt.setTimeoutCallback(callback ? inner : undefined);
    }
  }

  setPacketDeliveredCallback(
    packet: any,
    callback?: (packet: any) => void
  ): void {
    const inner = (receipt: any) => {
      if (callback) {
        callback(packet);
      }
    };

    if (packet && packet.receipt) {
      packet.receipt.setDeliveryCallback(callback ? inner : undefined);
    }
  }

  getPacketId(packet: any): any {
    if (packet && typeof packet.getHash === 'function') {
      return packet.getHash();
    }
    return undefined;
  }
}