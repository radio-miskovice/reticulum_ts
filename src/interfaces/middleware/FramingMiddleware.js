"use strict";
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
        // For framing layers, decode returns multiple frames
        // For protocol layers, it processes individual frames
        var frames = [chunk];
        for (var _i = 0, _a = this.layers; _i < _a.length; _i++) {
            var layer = _a[_i];
            if ('decode' in layer && typeof layer.decode === 'function') {
                var newFrames = [];
                for (var _b = 0, frames_1 = frames; _b < frames_1.length; _b++) {
                    var frame = frames_1[_b];
                    var decoded = layer.decode(frame);
                    if (Array.isArray(decoded)) {
                        newFrames.push.apply(newFrames, decoded);
                    }
                    else if (decoded) {
                        newFrames.push(decoded);
                    }
                }
                frames = newFrames;
            }
        }
        return frames;
    };
    /**
     * Reset all middleware layers
     */
    MiddlewarePipeline.prototype.reset = function () {
        for (var _i = 0, _a = this.layers; _i < _a.length; _i++) {
            var layer = _a[_i];
            if ('reset' in layer) {
                layer.reset();
            }
        }
    };
    return MiddlewarePipeline;
}());
exports.MiddlewarePipeline = MiddlewarePipeline;
