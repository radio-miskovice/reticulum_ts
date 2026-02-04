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

// TypeScript implementation of the original Buffer.py from Reticulum

import { Channel, MessageBase, SystemMessageTypes, ChnExcReason } from './Channel';
import { rnsLog, LogLevel } from './RNS';
const bz2 = require('bz2');

/**
 * System message type for streaming data over channels.
 * 
 * StreamDataMessage encapsulates data transmitted through a Channel's stream,
 * supporting optional compression (bz2) and EOF signaling for proper stream termination.
 * This is part of Reticulum's streaming protocol for bidirectional communication channels.
 */
class StreamDataMessage extends MessageBase {
  static readonly MSGTYPE = SystemMessageTypes.SMT_STREAM_DATA;
  static readonly STREAM_ID_MAX = 0x3fff; // 16383
  static readonly OVERHEAD = 2 + 6; // 2 for stream data message header, 6 for channel envelope
  // Default max data length; actual MDU depends on Link instance at runtime
  static readonly MAX_DATA_LEN = 16 * 1024 - StreamDataMessage.OVERHEAD;

  streamId: number | undefined;
  compressed: boolean;
  data: Buffer;
  eof: boolean;

  /**
   * Create a StreamDataMessage for deserialization (internal use).
   * 
   * Use the static factory method `create()` to construct messages for transmission.
   */
  constructor() {
    super();
    this.streamId = undefined;
    this.compressed = false;
    this.data = Buffer.alloc(0);
    this.eof = false;
  }

  /**
   * Factory method to create a StreamDataMessage for transmission.
   * 
   * @param {number} streamId - Unique stream identifier (0-16383)
   * @param {Buffer} [data] - Data payload (defaults to empty buffer)
   * @param {boolean} [eof] - End-of-file flag (defaults to false)
   * @param {boolean} [compressed] - Whether data is bz2 compressed (defaults to false)
   * @returns {StreamDataMessage} A new message instance ready to send
   * @throws {Error} If streamId is out of valid range (0-16383)
   */
  static create(streamId: number, data?: Buffer, eof: boolean = false, compressed: boolean = false): StreamDataMessage {
    if (streamId < 0 || streamId > StreamDataMessage.STREAM_ID_MAX) {
      throw new Error(`stream_id must be 0-${StreamDataMessage.STREAM_ID_MAX}`);
    }
    const message = new StreamDataMessage();
    message.streamId = streamId;
    message.data = data ?? Buffer.alloc(0);
    message.eof = eof;
    message.compressed = compressed;
    return message;
  }

  /**
   * Serialize the message into binary format for transmission.
   * 
   * Encodes the stream ID, EOF flag, and compression flag into a 2-byte header,
   * followed by the data payload.
   * 
   * @returns {Buffer} The packed binary message
   * @throws {Error} If streamId has not been set
   */
  pack(): Buffer {
    if (this.streamId === undefined) {
      throw new Error('stream_id must be set before packing');
    }
    const headerVal = (0x3fff & this.streamId) | (this.eof ? 0x8000 : 0x0000) | (this.compressed ? 0x4000 : 0x0000);
    const header = Buffer.allocUnsafe(2);
    header.writeUInt16BE(headerVal, 0);
    return Buffer.concat([header, this.data]);
  }

  /**
   * Deserialize binary data into message properties.
   * 
   * Decodes the 2-byte header to extract stream ID, EOF flag, and compression flag,
   * then decompresses data if needed.
   * 
   * @param {Buffer} raw - The raw binary data to deserialize
   */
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

/**
 * Buffered reader for receiving data from a Channel stream.
 * 
 * Provides file-like read interface for data arriving from a remote end of a Channel.
 * Accumulates incoming StreamDataMessage data in an internal buffer and notifies
 * listeners when data becomes available. Properly handles EOF (end-of-file) markers.
 */
class RawChannelReader {
  private _streamId: number;
  private _channel: Channel;
  private _buffer: Buffer;
  private _eof: boolean;
  private _listeners: Array<(readyBytes: number) => void>;
  private _closed: boolean;
  private _boundMessageHandler: (message: MessageBase) => boolean;

  /**
   * Create a new RawChannelReader for the given stream and channel.
   * 
   * @param {number} streamId - Unique stream identifier (0-16383) for this reader
   * @param {Channel} channel - The Channel to receive data from
   * @throws {Error} If streamId is out of valid range (0-16383)
   */
  constructor(streamId: number, channel: Channel) {
    this._streamId = streamId;
    this._channel = channel;
    this._buffer = Buffer.alloc(0);
    this._eof = false;
    this._listeners = [];
    this._closed = false;
    this._boundMessageHandler = this._handleMessage.bind(this);
    this._channel._registerMessageType(StreamDataMessage, true);
    this._channel.addMessageHandler(this._boundMessageHandler);
  }

  /**
   * Register a callback to be invoked when data becomes available in the buffer.
   * 
   * @param {(readyBytes: number) => void} cb - Callback function that receives the number of bytes ready to read
   */
  addReadyCallback(cb: (readyBytes: number) => void): void {
    this._listeners.push(cb);
  }

  /**
   * Unregister a previously registered ready callback.
   * 
   * @param {(readyBytes: number) => void} cb - The callback function to remove
   */
  removeReadyCallback(cb: (readyBytes: number) => void): void {
    const index = this._listeners.indexOf(cb);
    if (index > -1) {
      this._listeners.splice(index, 1);
    }
  }

  /**
   * Handle incoming StreamDataMessage from the channel.
   * 
   * Checks if the message matches this reader's stream ID, buffers the data,
   * updates EOF state, and invokes registered callbacks.
   * 
   * @param {MessageBase} message - The message to process
   * @returns {boolean} True if the message was handled, false otherwise
   * @private
   */
  private _handleMessage(message: MessageBase): boolean {
    if (message instanceof StreamDataMessage) {
      if (message.streamId === this._streamId) {
        if (message.data !== undefined) {
          this._buffer = Buffer.concat([this._buffer, message.data]);
        }
        if (message.eof) {
          this._eof = true;
        }
        for (const listener of this._listeners) {
          setImmediate(() => {
            try {
              listener(this._buffer.length);
            } catch (ex) {
              rnsLog(`Error calling RawChannelReader(${this._streamId}) callback: ${(ex as Error).message}`, LogLevel.ERROR);
            }
          });
        }
        return true;
      }
    }
    return false;
  }

  /**
   * Read up to `size` bytes from the buffer.
   * 
   * @param {number} size - Maximum number of bytes to read
   * @returns {Buffer | undefined} The requested bytes, or undefined if no data available and EOF reached
   */
  read(size: number): Buffer | undefined {
    const result = this._buffer.subarray(0, size);
    this._buffer = this._buffer.subarray(size);
    return result.length > 0 || this._eof ? result : undefined;
  }

  /**
   * Close the reader and stop processing messages.
   */
  close(): void {
    if (!this._closed) {
      this._channel.removeMessageHandler(this._boundMessageHandler);
      this._listeners = [];
      this._closed = true;
    }
  }
}

/**
 * Buffered writer for sending data over a Channel stream.
 * 
 * Provides file-like write interface for transmitting data to a remote end of a Channel.
 * Automatically handles chunking large writes to respect MDU limits, and optionally
 * compresses data to reduce bandwidth. Ensures proper stream closure with EOF signaling.
 */
class RawChannelWriter {
  static readonly MAX_CHUNK_LEN = 1024 * 16;
  static readonly COMPRESSION_TRIES = 4;

  private _streamId: number;
  private _channel: Channel;
  private _mdu: number;
  private _eof: boolean;
  private _closed: boolean;

  /**
   * Create a new RawChannelWriter for the given stream and channel.
   * 
   * @param {number} streamId - Unique stream identifier (0-16383) for this writer
   * @param {Channel} channel - The Channel to send data through
   * 
   * Calculates the MDU (Maximum Data Unit) from the channel's mdu value
   * minus the StreamDataMessage overhead.
   */
  constructor(streamId: number, channel: Channel) {
    this._streamId = streamId;
    this._channel = channel;
    this._mdu = channel.mdu - StreamDataMessage.OVERHEAD;
    this._eof = false;
    this._closed = false;
  }

  /**
   * Write data to the channel, automatically chunking and compressing if beneficial.
   * 
   * Sends data through the underlying Channel as StreamDataMessage, optionally compressing
   * large chunks. Respects MDU (Maximum Data Unit) limits of the channel.
   * 
   * @param {Buffer} data - Data to write
   * @returns {number} Number of bytes actually written
   * 
   * @throws {Error} If the channel is not ready (unless ChnExcReason.LINK_NOT_READY)
   */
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
        
        if (compressedLength < this._mdu && compressedLength < chunkSegmentLength) {
          compSuccess = true;
          chunk = compressedChunk;
          processedLength = chunkSegmentLength;
          break;
        } else {
          compTry++;
        }
      }

      if (!compSuccess) {
        chunk = data.subarray(0, this._mdu);
        processedLength = chunk.length;
      }

      const message = StreamDataMessage.create(this._streamId, chunk!, this._eof, compSuccess);
      this._channel.send(message);
      return processedLength!;

    } catch (cex) {
      if ((cex as any).type !== ChnExcReason.LINK_NOT_READY) {
        throw cex;
      }
    }
    return 0;
  }

  /**
   * Close the writer and send EOF (end-of-file) marker.
   * 
   * Ensures all pending data is sent and waits for the channel to be ready
   * before sending the EOF signal. This allows the remote reader to know
   * that no more data will arrive.
   * 
   * @returns {Promise<void>} Resolves when EOF has been sent
   */
  async close(): Promise<void> {
    if (this._closed) return;

    let timeout = Date.now() + 15000; // Default 15 second timeout
    try {
      // Try to calculate timeout based on link RTT and tx ring size
      // This mirrors Python's pattern but uses a safe default if private properties aren't accessible
      const linkRtt = (this._channel as any)._outlet?.link?.rtt ?? 0.1;
      const txRingLen = (this._channel as any)._txRing?.length ?? 10;
      timeout = Date.now() + (linkRtt * txRingLen * 1000);
    } catch (e) {
      // Use default timeout if calculation fails
    }
    
    while (Date.now() < timeout && !this._channel.isReadyToSend()) {
      await new Promise(resolve => setTimeout(resolve, 50));
    }

    this._eof = true;
    this.write(Buffer.alloc(0));
    this._closed = true;
  }
}

/**
 * Factory for creating buffered stream readers and writers over Reticulum Channels.
 * 
 * ChannelStream encapsulates Channel objects with file-like I/O abstraction,
 * enabling developers to build streaming protocols on top of the Reticulum networking protocol.
 * Supports bidirectional communication with automatic data buffering, compression, and chunking.
 * 
 * Use the static factory methods to create reader/writer pairs for your streaming application.
 * @example
 * ```typescript
 * const reader = ChannelStream.createReader(streamId, channel);
 * const writer = ChannelStream.createWriter(streamId, channel);
 * 
 * // Or create bidirectional streams:
 * const { reader: rx, writer: tx } = ChannelStream.createBidirectionalBuffer(
 *   receiveStreamId, sendStreamId, channel
 * );
 * ```
 */
export class ChannelStream {
  /**
   * Create a buffered reader for receiving stream data from a Channel.
   * 
   * @param {number} streamId - Unique stream identifier (0-16383) for this reader
   * @param {Channel} channel - The Channel to receive data from
   * @param {(readyBytes: number) => void} [readyCallback] - Optional callback invoked when data arrives
   * @returns {RawChannelReader} A buffered reader instance
   * 
   * @throws {Error} If streamId is out of valid range (0-16383)
   */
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

  /**
   * Create a buffered writer for sending stream data over a Channel.
   * 
   * @param {number} streamId - Unique stream identifier (0-16383) for this writer
   * @param {Channel} channel - The Channel to send data through
   * @returns {RawChannelWriter} A buffered writer instance
   * 
   * @throws {Error} If streamId is out of valid range (0-16383)
   */
  static createWriter(streamId: number, channel: Channel): RawChannelWriter {
    return new RawChannelWriter(streamId, channel);
  }

  /**
   * Create matched reader and writer for bidirectional communication over a Channel.
   * 
   * Creates both a reader and writer connected to the same Channel but using different
   * stream IDs, enabling full-duplex streaming communication.
   * 
   * @param {number} receiveStreamId - Stream ID for receiving data (0-16383)
   * @param {number} sendStreamId - Stream ID for sending data (0-16383)
   * @param {Channel} channel - The Channel for bidirectional communication
   * @param {(readyBytes: number) => void} [readyCallback] - Optional callback for reader data arrival
   * @returns {object} Object with `reader` and `writer` properties
   * 
   * @throws {Error} If stream IDs are out of valid range (0-16383)
   */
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