import { Channel, MessageBase, SystemMessageTypes } from './Channel';
import * as RNS from './RNS';
import { LogLevel } from './RNS';
const bz2 = require('bz2');

// filepath: C:/Users/jvavruska/dev/@reticulum/Reticulum/docs/typescript/Buffer.ts



class StreamDataMessage extends MessageBase {
  static readonly MSGTYPE = SystemMessageTypes.SMT_STREAM_DATA;
  static readonly STREAM_ID_MAX = 0x3fff; // 16383
  static readonly OVERHEAD = 2 + 6; // 2 for stream data message header, 6 for channel envelope
  static readonly MAX_DATA_LEN = RNS.Link.MDU - StreamDataMessage.OVERHEAD;

  streamId?: number;
  compressed: boolean;
  data: Buffer;
  eof: boolean;

  constructor(streamId?: number, data?: Buffer, eof: boolean = false, compressed: boolean = false) {
    super();
    if (streamId !== null && streamId > StreamDataMessage.STREAM_ID_MAX) {
      throw new Error("stream_id must be 0-16383");
    }
    this.streamId = streamId;
    this.compressed = compressed;
    this.data = data || Buffer.alloc(0);
    this.eof = eof;
  }

  pack(): Buffer {
    if (this.streamId === null) {
      throw new Error("stream_id is required");
    }

    const headerVal = (0x3fff & this.streamId) | (this.eof ? 0x8000 : 0x0000) | (this.compressed ? 0x4000 : 0x0000);
    const header = Buffer.allocUnsafe(2);
    header.writeUInt16BE(headerVal, 0);
    return Buffer.concat([header, this.data]);
  }

  unpack(raw: Buffer): void {
    this.streamId = raw.readUInt16BE(0);
    this.eof = (0x8000 & this.streamId) > 0;
    this.compressed = (0x4000 & this.streamId) > 0;
    this.streamId = this.streamId & 0x3fff;
    this.data = raw.subarray(2);

    if (this.compressed) {
      this.data = bz2.decompress(this.data);
    }
  }
}

class RawChannelReader {
  private _streamId: number;
  private _channel: Channel;
  private _buffer: Buffer;
  private _eof: boolean;
  private _listeners: Array<(readyBytes: number) => void>;
  private _closed: boolean;

  constructor(streamId: number, channel: Channel) {
    this._streamId = streamId;
    this._channel = channel;
    this._buffer = Buffer.alloc(0);
    this._eof = false;
    this._listeners = [];
    this._closed = false;
    this._channel._registerMessageType(StreamDataMessage, true);
    this._channel.addMessageHandler(this._handleMessage.bind(this));
  }

  addReadyCallback(cb: (readyBytes: number) => void): void {
    this._listeners.push(cb);
  }

  removeReadyCallback(cb: (readyBytes: number) => void): void {
    const index = this._listeners.indexOf(cb);
    if (index > -1) {
      this._listeners.splice(index, 1);
    }
  }

  private _handleMessage(message: MessageBase): boolean {
    if (message instanceof StreamDataMessage) {
      if (message.streamId === this._streamId) {
        if (message.data !== null) {
          this._buffer = Buffer.concat([this._buffer, message.data]);
        }
        if (message.eof) {
          this._eof = true;
        }
        for (const listener of this._listeners) {
          try {
            setImmediate(() => listener(this._buffer.length));
          } catch (ex) {
            RNS.rnsLog(`Error calling RawChannelReader(${this._streamId}) callback: ${ex}`, LogLevel.ERROR);
          }
        }
        return true;
      }
    }
    return false;
  }

  read(size: number): Buffer | null {
    const result = this._buffer.subarray(0, size);
    this._buffer = this._buffer.subarray(size);
    return result.length > 0 || this._eof ? result : null;
  }

  close(): void {
    if (!this._closed) {
      this._channel.removeMessageHandler(this._handleMessage.bind(this));
      this._listeners = [];
      this._closed = true;
    }
  }
}

class RawChannelWriter {
  static readonly MAX_CHUNK_LEN = 1024 * 16;
  static readonly COMPRESSION_TRIES = 4;

  private _streamId: number;
  private _channel: Channel;
  private _eof: boolean;
  private _mdu: number;
  private _closed: boolean;

  constructor(streamId: number, channel: Channel) {
    this._streamId = streamId;
    this._channel = channel;
    this._eof = false;
    this._mdu = channel.mdu - StreamDataMessage.OVERHEAD;
    this._closed = false;
  }

  write(data: Buffer): number {
    try {
      const compTries = RawChannelWriter.COMPRESSION_TRIES;
      let compTry = 1;
      let compSuccess = false;
      let chunkLen = data.length;
      
      if (chunkLen > RawChannelWriter.MAX_CHUNK_LEN) {
        chunkLen = RawChannelWriter.MAX_CHUNK_LEN;
        data = data.subarray(0, RawChannelWriter.MAX_CHUNK_LEN);
      }

      let chunk: Buffer;
      let processedLength: number;

      while (chunkLen > 32 && compTry < compTries) {
        const chunkSegmentLength = Math.floor(chunkLen / compTry);
        const compressedChunk = bz2.compress(data.subarray(0, chunkSegmentLength));
        const compressedLength = compressedChunk.length;
        
        if (compressedLength < StreamDataMessage.MAX_DATA_LEN && compressedLength < chunkSegmentLength) {
          compSuccess = true;
          chunk = compressedChunk;
          processedLength = chunkSegmentLength;
          break;
        } else {
          compTry++;
        }
      }

      if (!compSuccess) {
        chunk = data.subarray(0, StreamDataMessage.MAX_DATA_LEN);
        processedLength = chunk.length;
      }

      const message = new StreamDataMessage(this._streamId, chunk!, this._eof, compSuccess);
      this._channel.send(message);
      return processedLength!;

    } catch (cex) {
      if ((cex as any).type !== RNS.Channel.CEType.ME_LINK_NOT_READY) {
        throw cex;
      }
    }
    return 0;
  }

  async close(): Promise<void> {
    if (this._closed) return;

    try {
      const linkRtt = this._channel._outlet.link.rtt;
      const timeout = Date.now() + (linkRtt * this._channel._txRing.length * 1000);
      
      while (Date.now() < timeout && !this._channel.isReadyToSend()) {
        await new Promise(resolve => setTimeout(resolve, 50));
      }
    } catch (e) {
      const timeout = Date.now() + 15000;
      while (Date.now() < timeout && !this._channel.isReadyToSend()) {
        await new Promise(resolve => setTimeout(resolve, 50));
      }
    }

    this._eof = true;
    this.write(Buffer.alloc(0));
    this._closed = true;
  }
}

export class ReticulumBuffer {
  static createReader(
    streamId: number,
    channel: Channel,
    readyCallback?: (readyBytes: number) => void
  ): RawChannelReader {
    const reader = new RawChannelReader(streamId, channel);
    if (readyCallback) {
      reader.addReadyCallback(readyCallback);
    }
    return reader;
  }

  static createWriter(streamId: number, channel: Channel): RawChannelWriter {
    return new RawChannelWriter(streamId, channel);
  }

  static createBidirectionalBuffer(
    receiveStreamId: number,
    sendStreamId: number,
    channel: Channel,
    readyCallback?: (readyBytes: number) => void
  ): { reader: RawChannelReader; writer: RawChannelWriter } {
    const reader = new RawChannelReader(receiveStreamId, channel);
    if (readyCallback) {
      reader.addReadyCallback(readyCallback);
    }
    const writer = new RawChannelWriter(sendStreamId, channel);
    return { reader, writer };
  }
}

export { StreamDataMessage, RawChannelReader, RawChannelWriter };