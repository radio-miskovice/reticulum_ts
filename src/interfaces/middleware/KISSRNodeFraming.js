"use strict";
/**
 * KISS RNode Framing
 *
 * Extends base KISS with RNode-specific LoRa hardware control commands:
 * - Frequency settings
 * - Bandwidth configuration
 * - Spreading factor
 * - Coding rate
 * - TX power
 * - Radio state control
 */
var __extends = (this && this.__extends) || (function () {
    var extendStatics = function (d, b) {
        extendStatics = Object.setPrototypeOf ||
            ({ __proto__: [] } instanceof Array && function (d, b) { d.__proto__ = b; }) ||
            function (d, b) { for (var p in b) if (Object.prototype.hasOwnProperty.call(b, p)) d[p] = b[p]; };
        return extendStatics(d, b);
    };
    return function (d, b) {
        if (typeof b !== "function" && b !== null)
            throw new TypeError("Class extends value " + String(b) + " is not a constructor or null");
        extendStatics(d, b);
        function __() { this.constructor = d; }
        d.prototype = b === null ? Object.create(b) : (__.prototype = b.prototype, new __());
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.KISSRNodeFraming = exports.KISS_CONSTANTS = void 0;
var KISSFraming_1 = require("./KISSFraming");
// Export KISS constants for use in RNodeMultiInterface
exports.KISS_CONSTANTS = {
    FEND: KISSFraming_1.KISSFraming.FEND, // 0xC0
    FESC: KISSFraming_1.KISSFraming.FESC, // 0xDB
    TFEND: KISSFraming_1.KISSFraming.TFEND, // 0xDC
    TFESC: KISSFraming_1.KISSFraming.TFESC, // 0xDD
    CMD_DATA: KISSFraming_1.KISSFraming.CMD_DATA, // 0x00
    // CMD_SEL_INT: 0x10, // Select sub-interface command for multi-interface RNode
    CMD_UNKNOWN: 0xFE, // RNode reports unknown command
    CMD_FREQUENCY: 0x01, // set or query frequency
    CMD_BANDWIDTH: 0x02, // set or query bandwidth
    CMD_TXPOWER: 0x03, // set or query TX power
    CMD_SF: 0x04, // set or query spreading factor
    CMD_CR: 0x05, // set or query coding rate
    CMD_RADIO_STATE: 0x06, // set or query radio state (on/off)
    CMD_RADIO_LOCK: 0x07, // set and query radio lock state
    CMD_DETECT: 0x08, // detect command
    CMD_IMPLICIT: 0x09,
    CMD_LEAVE: 0x0A,
    CMD_ST_ALOCK: 0x0B,
    CMD_LT_ALOCK: 0x0C,
    CMD_PROMISC: 0x0E,
    CMD_READY: 0x0F, // request device ready status
    CMD_SEL_INT: 0x1F, // select sub-interface
    CMD_STAT_RX: 0x21, // request RX statistics
    CMD_STAT_TX: 0x22, // request TX statistics
    CMD_STAT_RSSI: 0x23, // request RSSI statistics
    CMD_STAT_SNR: 0x24, // request SNR statistics
    CMD_STAT_CHTM: 0x25, // request channel time statistics
    CMD_STAT_PHYPRM: 0x26, // request physical parameters statistics
    CMD_STAT_BAT: 0x27, // request battery statistics
    CMD_STAT_CSMA: 0x28, // request CSMA statistics
    CMD_STAT_TEMP: 0x29, // request temperature statistics (? not implemented in the actual FW)
    CMD_BLINK: 0x30, // blink LED
    CMD_RANDOM: 0x40,
    CMD_FB_EXT: 0x41,
    CMD_FB_READ: 0x42,
    CMD_FB_WRITE: 0x43,
    CMD_FB_READL: 0x44,
    CMD_DISP_INT: 0x45,
    CMD_BT_CTRL: 0x46,
    CMD_BOARD: 0x47,
    CMD_PLATFORM: 0x48,
    CMD_MCU: 0x49,
    CMD_DISP_ADDR: 0x63,
    CMD_DISP_BLNK: 0x64,
    CMD_DISP_READ: 0x66,
    CMD_DISP_ROT: 0x67,
    CMD_DISP_RCND: 0x68,
    CMD_NP_INT: 0x65,
    CMD_BT_UNPAIR: 0x70,
    CMD_BT_PIN: 0x62,
    CMD_FW_VERSION: 0x50,
    CMD_ROM_READ: 0x51,
    CMD_ROM_WRITE: 0x52,
    CMD_CONF_SAVE: 0x53,
    CMD_CONF_DELETE: 0x54,
    CMD_DEV_HASH: 0x56,
    CMD_DEV_SIG: 0x57,
    CMD_FW_HASH: 0x58,
    CMD_UNLOCK_ROM: 0x59,
    CMD_FW_HASHES: 0x60,
    CMD_INTERFACES: 0x64,
    CMD_DIS_IA: 0x69,
    CMD_RESET: 0x55,
    CMD_RESET_BYTE: 0xF8,
    CMD_LOG: 0x80,
    CMD_TIME: 0x81,
    CMD_MUX_CHAIN: 0x82,
    CMD_MUX_DSCVR: 0x83,
    CMD_ERROR: 0x90,
    CMD_GPS: 0xA0,
    DETECT_REQ: 0x73,
    DETECT_RESP: 0x46,
    // Radio state values
    RADIO_STATE_OFF: 0x00,
    RADIO_STATE_ON: 0x01,
    RADIO_STATE_ASK: 0xFF,
    // Error reasons
    ERROR_INITRADIO: 0x01,
    ERROR_TXFAILED: 0x02,
    ERROR_EEPROM_LOCKED: 0x03,
    ERROR_QUEUE_FULL: 0x04,
    ERROR_MEMORY_LOW: 0x05,
    ERROR_MODEM_TIMEOUT: 0x06,
    // Platform identifiers
    PLATFORM_AVR: 0x90,
    PLATFORM_ESP32: 0x80,
    PLATFORM_NRF52: 0x70,
    escape: function (data) {
        var result = [];
        for (var _i = 0, data_1 = data; _i < data_1.length; _i++) {
            var byte = data_1[_i];
            if (byte === exports.KISS_CONSTANTS.FESC) {
                result.push(exports.KISS_CONSTANTS.FESC, exports.KISS_CONSTANTS.TFESC);
            }
            else if (byte === exports.KISS_CONSTANTS.FEND) {
                result.push(exports.KISS_CONSTANTS.FESC, exports.KISS_CONSTANTS.TFEND);
            }
            else {
                result.push(byte);
            }
        }
        return Buffer.from(result);
    },
    unescape: function (data) {
        var result = [];
        var i = 0;
        while (i < data.length) {
            if (data[i] === exports.KISS_CONSTANTS.FESC) {
                // Escape sequence found
                if (i + 1 < data.length) {
                    if (data[i + 1] === exports.KISS_CONSTANTS.TFESC) {
                        // FESC + TFESC -> FESC
                        result.push(exports.KISS_CONSTANTS.FESC);
                        i += 2;
                    }
                    else if (data[i + 1] === exports.KISS_CONSTANTS.TFEND) {
                        // FESC + TFEND -> FEND
                        result.push(exports.KISS_CONSTANTS.FEND);
                        i += 2;
                    }
                    else {
                        // Invalid escape sequence, keep as-is
                        result.push(data[i]);
                        i += 1;
                    }
                }
                else {
                    // FESC at end of buffer, keep as-is
                    result.push(data[i]);
                    i += 1;
                }
            }
            else {
                // Normal byte
                result.push(data[i]);
                i += 1;
            }
        }
        return Buffer.from(result);
    }
};
var KISSRNodeFraming = /** @class */ (function (_super) {
    __extends(KISSRNodeFraming, _super);
    function KISSRNodeFraming() {
        return _super !== null && _super.apply(this, arguments) || this;
    }
    /**
     * Set radio frequency
     * @param {number} hz Frequency in Hz (int32).
     *    If it is zero, the frequency will be queried.
     * @returns {Buffer} Encoded KISS command buffer
     */
    KISSRNodeFraming.prototype.setFrequency = function (hz) {
        var freq = Math.floor(hz);
        return Buffer.from([
            KISSFraming_1.KISSFraming.FEND,
            exports.KISS_CONSTANTS.CMD_FREQUENCY,
            (freq >> 24) & 0xFF,
            (freq >> 16) & 0xFF,
            (freq >> 8) & 0xFF,
            freq & 0xFF,
            KISSFraming_1.KISSFraming.FEND
        ]);
    };
    /**
     * Set radio bandwidth
     * @param {number} hz Bandwidth in Hz (int32).
     *    If it is zero, the bandwidth will be queried.
     * @returns {Buffer} Encoded KISS command buffer
     */
    KISSRNodeFraming.prototype.setBandwidth = function (hz) {
        var bw = Math.floor(hz);
        return Buffer.from([
            KISSFraming_1.KISSFraming.FEND,
            exports.KISS_CONSTANTS.CMD_BANDWIDTH,
            (bw >> 24) & 0xFF,
            (bw >> 16) & 0xFF,
            (bw >> 8) & 0xFF,
            bw & 0xFF,
            KISSFraming_1.KISSFraming.FEND
        ]);
    };
    /**
     * Set TX power
     * @param {number} dbm Power in dBm (0-17).
     *    If out of range, it will be clamped in RNode firmware.
     *    Special value 0xFF to query current TX power.
     * @returns {Buffer} Encoded KISS command buffer
     */
    KISSRNodeFraming.prototype.setTXPower = function (dbm) {
        var power = Math.min(17, Math.max(0, dbm));
        return this.createCommand(exports.KISS_CONSTANTS.CMD_TXPOWER, power);
    };
    /**
     * Set spreading factor
     * If the value is out of range, it will be clamped to valid range in RNode firmware.
     * Special value 0xFF to query current spreading factor.
     * @param sf Spreading factor (7-12)
     */
    KISSRNodeFraming.prototype.setSpreadingFactor = function (sf) {
        var spreadingFactor = Math.min(12, Math.max(7, sf));
        return this.createCommand(exports.KISS_CONSTANTS.CMD_SF, spreadingFactor);
    };
    /**
     * Set coding rate
     * If the value is out of range, it will be clamped to valid range in RNode firmware.
     * Special value 0xFF to query current coding rate.
     * @param cr Coding rate (5-8)
     */
    KISSRNodeFraming.prototype.setCodingRate = function (cr) {
        var codingRate = Math.min(8, Math.max(5, cr));
        return this.createCommand(exports.KISS_CONSTANTS.CMD_CR, codingRate);
    };
    /**
     * Set radio state (on/off)
     * @param {boolean} enabled (optional) true to enable radio, false to disable,
     *    undefined to query state
     *    The value is translated to:
     *    - true: 0x01 (on)
     *    - false: 0x00 (off)
     *    - undefined: 0xFF (ask)
     * @returns {Buffer} Encoded KISS command buffer
     */
    KISSRNodeFraming.prototype.setRadioState = function (enabled) {
        var arg = (enabled === undefined) ? exports.KISS_CONSTANTS.RADIO_STATE_ASK : (enabled ? exports.KISS_CONSTANTS.RADIO_STATE_ON : exports.KISS_CONSTANTS.RADIO_STATE_OFF);
        return this.createCommand(exports.KISS_CONSTANTS.CMD_RADIO_STATE, arg);
    };
    /**
     * KISS-unescape data buffer
     * Reverses KISS escaping:
     * - FESC + TFESC -> FESC
     * - FESC + TFEND -> FEND
     * @param {Buffer} data Escaped data buffer
     * @returns {Buffer} Unescaped data buffer
     */
    KISSRNodeFraming.prototype.unescape = function (data) {
        var result = [];
        var i = 0;
        while (i < data.length) {
            if (data[i] === exports.KISS_CONSTANTS.FESC) {
                // Escape sequence found
                if (i + 1 < data.length) {
                    if (data[i + 1] === exports.KISS_CONSTANTS.TFESC) {
                        // FESC + TFESC -> FESC
                        result.push(exports.KISS_CONSTANTS.FESC);
                        i += 2;
                    }
                    else if (data[i + 1] === exports.KISS_CONSTANTS.TFEND) {
                        // FESC + TFEND -> FEND
                        result.push(exports.KISS_CONSTANTS.FEND);
                        i += 2;
                    }
                    else {
                        // Invalid escape sequence, keep as-is
                        result.push(data[i]);
                        i += 1;
                    }
                }
                else {
                    // FESC at end of buffer, keep as-is
                    result.push(data[i]);
                    i += 1;
                }
            }
            else {
                // Normal byte
                result.push(data[i]);
                i += 1;
            }
        }
        return Buffer.from(result);
    };
    return KISSRNodeFraming;
}(KISSFraming_1.KISSFraming));
exports.KISSRNodeFraming = KISSRNodeFraming;
