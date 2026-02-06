"use strict";
/**
 * AX.25 Protocol Middleware
 *
 * Handles AX.25 packet protocol layer on top of KISS framing:
 * - Callsign encoding/decoding
 * - Address fields (source, destination, digipeaters)
 * - Control and PID fields
 * - Frame check sequence (FCS)
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.AX25Protocol = void 0;
var AX25Protocol = /** @class */ (function () {
    function AX25Protocol() {
    }
    /**
     * Encode callsign to AX.25 format (7 bytes)
     */
    AX25Protocol.prototype.encodeCallsign = function (address, isLast) {
        var bytes = Buffer.alloc(7);
        // Pad or truncate callsign to 6 chars
        var call = address.callsign.padEnd(6, ' ').substring(0, 6);
        // Encode callsign (shift left by 1)
        for (var i = 0; i < 6; i++) {
            bytes[i] = call.charCodeAt(i) << 1;
        }
        // SSID byte: (SSID << 1) | (isLast ? 1 : 0)
        bytes[6] = ((address.ssid & 0x0F) << 1) | (isLast ? 1 : 0);
        return bytes;
    };
    /**
     * Decode callsign from AX.25 format
     */
    AX25Protocol.prototype.decodeCallsign = function (bytes, offset) {
        var callsignBytes = bytes.subarray(offset, offset + 6);
        var callsign = Array.from(callsignBytes)
            .map(function (b) { return String.fromCharCode(b >> 1); })
            .join('')
            .trim();
        var ssidByte = bytes[offset + 6];
        var ssid = (ssidByte >> 1) & 0x0F;
        var isLast = (ssidByte & 0x01) === 1;
        return {
            address: { callsign: callsign, ssid: ssid },
            isLast: isLast
        };
    };
    /**
     * Encode AX.25 packet
     */
    AX25Protocol.prototype.encode = function (packet) {
        var _this = this;
        var parts = [];
        // Destination address (not last)
        parts.push(this.encodeCallsign(packet.destination, false));
        // Source address (last if no digipeaters)
        var hasDigis = packet.digipeaters && packet.digipeaters.length > 0;
        parts.push(this.encodeCallsign(packet.source, !hasDigis));
        // Digipeater addresses
        if (hasDigis) {
            packet.digipeaters.forEach(function (digi, idx) {
                var isLast = idx === packet.digipeaters.length - 1;
                parts.push(_this.encodeCallsign(digi, isLast));
            });
        }
        // Control field
        parts.push(Buffer.from([packet.control]));
        // PID field
        parts.push(Buffer.from([packet.pid]));
        // Information field
        if (packet.info && packet.info.length > 0) {
            parts.push(packet.info);
        }
        return Buffer.concat(parts);
    };
    /**
     * Decode AX.25 packet
     */
    AX25Protocol.prototype.decode = function (data) {
        if (data.length < AX25Protocol.HEADER_SIZE) {
            return null;
        }
        var offset = 0;
        // Decode destination
        var dest = this.decodeCallsign(data, offset);
        offset += 7;
        // Decode source
        var src = this.decodeCallsign(data, offset);
        offset += 7;
        // Decode digipeaters
        var digipeaters = [];
        var isLast = src.isLast;
        while (!isLast && offset + 7 <= data.length) {
            var digi = this.decodeCallsign(data, offset);
            digipeaters.push(digi.address);
            isLast = digi.isLast;
            offset += 7;
        }
        // Control field
        if (offset >= data.length)
            return null;
        var control = data[offset++];
        // PID field
        if (offset >= data.length)
            return null;
        var pid = data[offset++];
        // Information field (rest of packet)
        var info = data.subarray(offset);
        return {
            destination: dest.address,
            source: src.address,
            digipeaters: digipeaters,
            control: control,
            pid: pid,
            info: info
        };
    };
    AX25Protocol.HEADER_SIZE = 16; // Minimum header without digipeaters
    return AX25Protocol;
}());
exports.AX25Protocol = AX25Protocol;
