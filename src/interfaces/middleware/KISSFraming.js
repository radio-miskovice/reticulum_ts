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
var __values = (this && this.__values) || function(o) {
    var s = typeof Symbol === "function" && Symbol.iterator, m = s && o[s], i = 0;
    if (m) return m.call(o);
    if (o && typeof o.length === "number") return {
        next: function () {
            if (o && i >= o.length) o = void 0;
            return { value: o && o[i++], done: !o };
        }
    };
    throw new TypeError(s ? "Object is not iterable." : "Symbol.iterator is not defined.");
};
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
    KISSFraming.prototype.encode = function (data) {
        var e_1, _a;
        var encoded = [KISSFraming.FEND, KISSFraming.CMD_DATA];
        try {
            for (var data_1 = __values(data), data_1_1 = data_1.next(); !data_1_1.done; data_1_1 = data_1.next()) {
                var byte = data_1_1.value;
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
        }
        catch (e_1_1) { e_1 = { error: e_1_1 }; }
        finally {
            try {
                if (data_1_1 && !data_1_1.done && (_a = data_1.return)) _a.call(data_1);
            }
            finally { if (e_1) throw e_1.error; }
        }
        encoded.push(KISSFraming.FEND);
        return Buffer.from(encoded);
    };
    /**
     * Decode KISS frames from incoming bytes
     */
    KISSFraming.prototype.decode = function (chunk) {
        var e_2, _a;
        var frames = [];
        try {
            for (var chunk_1 = __values(chunk), chunk_1_1 = chunk_1.next(); !chunk_1_1.done; chunk_1_1 = chunk_1.next()) {
                var byte = chunk_1_1.value;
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
        }
        catch (e_2_1) { e_2 = { error: e_2_1 }; }
        finally {
            try {
                if (chunk_1_1 && !chunk_1_1.done && (_a = chunk_1.return)) _a.call(chunk_1);
            }
            finally { if (e_2) throw e_2.error; }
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
