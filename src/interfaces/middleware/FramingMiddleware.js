"use strict";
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
var __read = (this && this.__read) || function (o, n) {
    var m = typeof Symbol === "function" && o[Symbol.iterator];
    if (!m) return o;
    var i = m.call(o), r, ar = [], e;
    try {
        while ((n === void 0 || n-- > 0) && !(r = i.next()).done) ar.push(r.value);
    }
    catch (error) { e = { error: error }; }
    finally {
        try {
            if (r && !r.done && (m = i["return"])) m.call(i);
        }
        finally { if (e) throw e.error; }
    }
    return ar;
};
var __spreadArray = (this && this.__spreadArray) || function (to, from, pack) {
    if (pack || arguments.length === 2) for (var i = 0, l = from.length, ar; i < l; i++) {
        if (ar || !(i in from)) {
            if (!ar) ar = Array.prototype.slice.call(from, 0, i);
            ar[i] = from[i];
        }
    }
    return to.concat(ar || Array.prototype.slice.call(from));
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.MiddlewarePipeline = void 0;
/**
 * Middleware pipeline for composing multiple layers
 */
var MiddlewarePipeline = /** @class */ (function () {
    function MiddlewarePipeline() {
        this.layers = [];
    }
    /**
     * Add a middleware layer to the pipeline
     */
    MiddlewarePipeline.prototype.add = function (middleware) {
        this.layers.push(middleware);
    };
    /**
     * Encode data through all middleware layers
     */
    MiddlewarePipeline.prototype.encode = function (data) {
        var result = data;
        // Apply layers in reverse order for encoding
        for (var i = this.layers.length - 1; i >= 0; i--) {
            result = this.layers[i].encode(result);
        }
        return result;
    };
    /**
     * Decode data through all middleware layers
     * @returns Array of decoded frames
     */
    MiddlewarePipeline.prototype.decode = function (chunk) {
        var e_1, _a, e_2, _b;
        // For framing layers, decode returns multiple frames
        // For protocol layers, it processes individual frames
        var frames = [chunk];
        try {
            for (var _c = __values(this.layers), _d = _c.next(); !_d.done; _d = _c.next()) {
                var layer = _d.value;
                if ('decode' in layer && typeof layer.decode === 'function') {
                    var newFrames = [];
                    try {
                        for (var frames_1 = (e_2 = void 0, __values(frames)), frames_1_1 = frames_1.next(); !frames_1_1.done; frames_1_1 = frames_1.next()) {
                            var frame = frames_1_1.value;
                            var decoded = layer.decode(frame);
                            if (Array.isArray(decoded)) {
                                newFrames.push.apply(newFrames, __spreadArray([], __read(decoded), false));
                            }
                            else if (decoded) {
                                newFrames.push(decoded);
                            }
                        }
                    }
                    catch (e_2_1) { e_2 = { error: e_2_1 }; }
                    finally {
                        try {
                            if (frames_1_1 && !frames_1_1.done && (_b = frames_1.return)) _b.call(frames_1);
                        }
                        finally { if (e_2) throw e_2.error; }
                    }
                    frames = newFrames;
                }
            }
        }
        catch (e_1_1) { e_1 = { error: e_1_1 }; }
        finally {
            try {
                if (_d && !_d.done && (_a = _c.return)) _a.call(_c);
            }
            finally { if (e_1) throw e_1.error; }
        }
        return frames;
    };
    /**
     * Reset all middleware layers
     */
    MiddlewarePipeline.prototype.reset = function () {
        var e_3, _a;
        try {
            for (var _b = __values(this.layers), _c = _b.next(); !_c.done; _c = _b.next()) {
                var layer = _c.value;
                if ('reset' in layer) {
                    layer.reset();
                }
            }
        }
        catch (e_3_1) { e_3 = { error: e_3_1 }; }
        finally {
            try {
                if (_c && !_c.done && (_a = _b.return)) _a.call(_b);
            }
            finally { if (e_3) throw e_3.error; }
        }
    };
    return MiddlewarePipeline;
}());
exports.MiddlewarePipeline = MiddlewarePipeline;
