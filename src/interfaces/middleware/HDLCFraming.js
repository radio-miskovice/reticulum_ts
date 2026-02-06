"use strict";
/**
 * HDLC (High-Level Data Link Control) Framing Middleware
 *
 * Implements standard HDLC framing with:
 * - Frame delimiter: 0x7E
 * - Escape character: 0x7D
 * - Escape XOR mask: 0x20
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.HDLCFraming = void 0;
var HDLCFraming = /** @class */ (function () {
    function HDLCFraming() {
        this.frameBuffer = Buffer.alloc(0);
        this.inFrame = false;
        this.escaped = false;
    }
    /**
     * Encode data with HDLC framing
     */
    HDLCFraming.prototype.encode = function (data) {
        var encoded = [HDLCFraming.FLAG];
        for (var _i = 0, data_1 = data; _i < data_1.length; _i++) {
            var byte = data_1[_i];
            if (byte === HDLCFraming.FLAG || byte === HDLCFraming.ESC) {
                encoded.push(HDLCFraming.ESC);
                encoded.push(byte ^ HDLCFraming.ESC_MASK);
            }
            else {
                encoded.push(byte);
            }
        }
        encoded.push(HDLCFraming.FLAG);
        return Buffer.from(encoded);
    };
    /**
     * Decode HDLC frames from incoming bytes
     */
    HDLCFraming.prototype.decode = function (chunk) {
        var frames = [];
        for (var _i = 0, chunk_1 = chunk; _i < chunk_1.length; _i++) {
            var byte = chunk_1[_i];
            // Frame delimiter
            if (byte === HDLCFraming.FLAG) {
                if (this.inFrame && this.frameBuffer.length > 0) {
                    // Complete frame
                    frames.push(Buffer.from(this.frameBuffer));
                    this.frameBuffer = Buffer.alloc(0);
                }
                this.inFrame = true;
                this.escaped = false;
                continue;
            }
            if (!this.inFrame)
                continue;
            // Escape sequence
            if (byte === HDLCFraming.ESC) {
                this.escaped = true;
                continue;
            }
            // Add byte to frame buffer
            var actualByte = this.escaped ? (byte ^ HDLCFraming.ESC_MASK) : byte;
            this.escaped = false;
            this.frameBuffer = Buffer.concat([
                this.frameBuffer,
                Buffer.from([actualByte])
            ]);
            // Prevent buffer overflow
            if (this.frameBuffer.length > HDLCFraming.BUFFER_MAX) {
                this.reset();
            }
        }
        return frames;
    };
    /**
     * Reset decoder state
     */
    HDLCFraming.prototype.reset = function () {
        this.frameBuffer = Buffer.alloc(0);
        this.inFrame = false;
        this.escaped = false;
    };
    HDLCFraming.FLAG = 0x7E;
    HDLCFraming.ESC = 0x7D;
    HDLCFraming.ESC_MASK = 0x20;
    HDLCFraming.BUFFER_MAX = 1048576; // 1MB hard limit
    return HDLCFraming;
}());
exports.HDLCFraming = HDLCFraming;
