"use strict";
/**
 * KISS (Keep It Simple, Stupid) Protocol Framing
 *
 * Base KISS framing with:
 * - Frame delimiter: 0xC0 (FEND)
 * - Escape character: 0xDB (FESC)
 * - FEND transposed: 0xDC (TFEND)
 * - FESC transposed: 0xDD (TFESC)
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.KISSFraming = void 0;
var KISSFraming = /** @class */ (function () {
    function KISSFraming() {
        this.frameBuffer = Buffer.alloc(0);
        this.inFrame = false;
        this.escaped = false;
    }
    /**
     * Encode data with KISS framing
     */
    KISSFraming.prototype.encode = function (data, hasCommand) {
        if (hasCommand === void 0) { hasCommand = false; }
        var encoded = [KISSFraming.FEND];
        if (!hasCommand) {
            // Prepend command byte for data frame
            encoded.push(KISSFraming.CMD_DATA);
        }
        for (var _i = 0, data_1 = data; _i < data_1.length; _i++) {
            var byte = data_1[_i];
            if (byte === KISSFraming.FEND) {
                encoded.push(KISSFraming.FESC, KISSFraming.TFEND);
            }
            else if (byte === KISSFraming.FESC) {
                encoded.push(KISSFraming.FESC, KISSFraming.TFESC);
            }
            else {
                encoded.push(byte);
            }
        }
        encoded.push(KISSFraming.FEND);
        return Buffer.from(encoded);
    };
    /**
     * Decode KISS frames from incoming bytes
     */
    KISSFraming.prototype.decode = function (chunk) {
        var frames = [];
        for (var _i = 0, chunk_1 = chunk; _i < chunk_1.length; _i++) {
            var byte = chunk_1[_i];
            if (byte === KISSFraming.FEND) {
                if (this.inFrame && this.frameBuffer.length > 1) {
                    // Remove command byte and extract data
                    var command = this.frameBuffer[0];
                    if ((command & 0x0F) === KISSFraming.CMD_DATA) {
                        frames.push(this.frameBuffer.subarray(1));
                    }
                    this.frameBuffer = Buffer.alloc(0);
                }
                this.inFrame = true;
                this.escaped = false;
                continue;
            }
            if (!this.inFrame)
                continue;
            if (byte === KISSFraming.FESC) {
                this.escaped = true;
                continue;
            }
            var actualByte = byte;
            if (this.escaped) {
                if (byte === KISSFraming.TFEND) {
                    actualByte = KISSFraming.FEND;
                }
                else if (byte === KISSFraming.TFESC) {
                    actualByte = KISSFraming.FESC;
                }
                this.escaped = false;
            }
            this.frameBuffer = Buffer.concat([
                this.frameBuffer,
                Buffer.from([actualByte])
            ]);
            if (this.frameBuffer.length > KISSFraming.BUFFER_MAX) {
                this.reset();
            }
        }
        return frames;
    };
    /**
     * Reset decoder state
     */
    KISSFraming.prototype.reset = function () {
        this.frameBuffer = Buffer.alloc(0);
        this.inFrame = false;
        this.escaped = false;
    };
    /**
     * Create a KISS command frame
     */
    KISSFraming.prototype.createCommand = function (command, value) {
        var frame = [KISSFraming.FEND, command];
        if (value !== undefined) {
            frame.push(value);
        }
        frame.push(KISSFraming.FEND);
        return Buffer.from(frame);
    };
    KISSFraming.FEND = 0xC0;
    KISSFraming.FESC = 0xDB;
    KISSFraming.TFEND = 0xDC;
    KISSFraming.TFESC = 0xDD;
    KISSFraming.BUFFER_MAX = 1048576; // 1MB
    // KISS command codes (common to all KISS variants)
    KISSFraming.CMD_DATA = 0x00;
    KISSFraming.CMD_TXDELAY = 0x01;
    KISSFraming.CMD_P = 0x02;
    KISSFraming.CMD_SLOTTIME = 0x03;
    KISSFraming.CMD_TXTAIL = 0x04;
    KISSFraming.CMD_FULLDUPLEX = 0x05;
    KISSFraming.CMD_SETHARDWARE = 0x06;
    KISSFraming.CMD_RETURN = 0xFF;
    return KISSFraming;
}());
exports.KISSFraming = KISSFraming;
