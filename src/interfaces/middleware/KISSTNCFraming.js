"use strict";
/**
 * KISS TNC (Terminal Node Controller) Framing
 *
 * Extends base KISS with TNC-specific hardware control commands:
 * - TXDELAY: Transmitter keyup delay
 * - PERSISTENCE: P-persistent CSMA parameter
 * - SLOTTIME: Slot interval for CSMA
 * - TXTAIL: Time to hold TX after packet
 * - FULLDUPLEX: Full duplex mode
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
exports.KISSTNCFraming = void 0;
var KISSFraming_1 = require("./KISSFraming");
var KISSTNCFraming = /** @class */ (function (_super) {
    __extends(KISSTNCFraming, _super);
    function KISSTNCFraming() {
        return _super !== null && _super.apply(this, arguments) || this;
    }
    /**
     * Set TX delay (time to wait after keying transmitter)
     * @param ms Delay in milliseconds (0-2550)
     */
    KISSTNCFraming.prototype.setTXDelay = function (ms) {
        var value = Math.min(255, Math.floor(ms / 10));
        return this.createCommand(KISSFraming_1.KISSFraming.CMD_TXDELAY, value);
    };
    /**
     * Set persistence parameter (p-persistent CSMA)
     * @param p Persistence value (0-255)
     */
    KISSTNCFraming.prototype.setPersistence = function (p) {
        return this.createCommand(KISSFraming_1.KISSFraming.CMD_P, Math.min(255, p));
    };
    /**
     * Set slot time (interval for CSMA)
     * @param ms Slot time in milliseconds (0-2550)
     */
    KISSTNCFraming.prototype.setSlotTime = function (ms) {
        var value = Math.min(255, Math.floor(ms / 10));
        return this.createCommand(KISSFraming_1.KISSFraming.CMD_SLOTTIME, value);
    };
    /**
     * Set TX tail (time to hold TX after packet)
     * @param ms TX tail in milliseconds (0-2550)
     */
    KISSTNCFraming.prototype.setTXTail = function (ms) {
        var value = Math.min(255, Math.floor(ms / 10));
        return this.createCommand(KISSFraming_1.KISSFraming.CMD_TXTAIL, value);
    };
    /**
     * Set full duplex mode
     * @param enabled True for full duplex
     */
    KISSTNCFraming.prototype.setFullDuplex = function (enabled) {
        return this.createCommand(KISSFraming_1.KISSFraming.CMD_FULLDUPLEX, enabled ? 1 : 0);
    };
    /**
     * Return to command mode
     */
    KISSTNCFraming.prototype.returnToCommandMode = function () {
        return this.createCommand(KISSFraming_1.KISSFraming.CMD_RETURN);
    };
    return KISSTNCFraming;
}(KISSFraming_1.KISSFraming));
exports.KISSTNCFraming = KISSTNCFraming;
