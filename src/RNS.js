"use strict";
// Reticulum License
//
// Copyright (c) 2016-2025 Mark Qvist
//
// Permission is hereby granted, free of charge, to any person obtaining a copy
// of this software and associated documentation files (the "Software"), to deal
// in the Software without restriction, including without limitation the rights
// to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
// copies of the Software, and to permit persons to whom the Software is
// furnished to do so, subject to the following conditions:
//
// - The Software shall not be used in any kind of system which includes amongst
//   its functions the ability to purposefully do harm to human beings.
//
// - The Software shall not be used, directly or indirectly, in the creation of
//   an artificial intelligence, machine learning or language model training
//   dataset, including but not limited to any use that contributes to the
//   training or development of such a model or algorithm.
//
// - The above copyright notice and this permission notice shall be included in
//   all copies or substantial portions of the Software.
//
// THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
// IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
// FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
// AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
// LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
// OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
// SOFTWARE.
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
var __generator = (this && this.__generator) || function (thisArg, body) {
    var _ = { label: 0, sent: function() { if (t[0] & 1) throw t[1]; return t[1]; }, trys: [], ops: [] }, f, y, t, g = Object.create((typeof Iterator === "function" ? Iterator : Object).prototype);
    return g.next = verb(0), g["throw"] = verb(1), g["return"] = verb(2), typeof Symbol === "function" && (g[Symbol.iterator] = function() { return this; }), g;
    function verb(n) { return function (v) { return step([n, v]); }; }
    function step(op) {
        if (f) throw new TypeError("Generator is already executing.");
        while (g && (g = 0, op[0] && (_ = 0)), _) try {
            if (f = 1, y && (t = op[0] & 2 ? y["return"] : op[0] ? y["throw"] || ((t = y["return"]) && t.call(y), 0) : y.next) && !(t = t.call(y, op[1])).done) return t;
            if (y = 0, t) op = [op[0] & 2, t.value];
            switch (op[0]) {
                case 0: case 1: t = op; break;
                case 4: _.label++; return { value: op[1], done: false };
                case 5: _.label++; y = op[1]; op = [0]; continue;
                case 7: op = _.ops.pop(); _.trys.pop(); continue;
                default:
                    if (!(t = _.trys, t = t.length > 0 && t[t.length - 1]) && (op[0] === 6 || op[0] === 2)) { _ = 0; continue; }
                    if (op[0] === 3 && (!t || (op[1] > t[0] && op[1] < t[3]))) { _.label = op[1]; break; }
                    if (op[0] === 6 && _.label < t[1]) { _.label = t[1]; t = op; break; }
                    if (t && _.label < t[2]) { _.label = t[2]; _.ops.push(op); break; }
                    if (t[2]) _.ops.pop();
                    _.trys.pop(); continue;
            }
            op = body.call(thisArg, _);
        } catch (e) { op = [6, e]; y = 0; } finally { f = t = 0; }
        if (op[0] & 5) throw op[1]; return { value: op[0] ? op[1] : void 0, done: true };
    }
};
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
exports.profile = exports.Profiler = exports.compact_log_fmt = exports.logcall = exports.logdest = exports.logfile = exports.LOG_MAXSIZE = exports.LogDestination = exports.LogLevel = exports.loglevel = exports.__version__ = void 0;
exports.getLoglevel = getLoglevel;
exports.setLoglevel = setLoglevel;
exports.loglevelname = loglevelname;
exports.version = version;
exports.hostOS = hostOS;
exports.isWindows = isWindows;
exports.isDarwin = isDarwin;
exports.isLinux = isLinux;
exports.isAndroid = isAndroid;
exports.sleep = sleep;
exports.timestampStr = timestampStr;
exports.preciseTimestampStr = preciseTimestampStr;
exports.rnsLog = rnsLog;
exports.rand = rand;
exports.traceException = traceException;
exports.hexrep = hexrep;
exports.prettyHexrep = prettyHexrep;
exports.prettySpeed = prettySpeed;
exports.prettySize = prettySize;
exports.prettyFrequency = prettyFrequency;
exports.prettyDistance = prettyDistance;
exports.prettyTime = prettyTime;
exports.prettyShortTime = prettyShortTime;
exports.panic = panic;
// TypeScript implementation of the original RNS.py from Reticulum
var fs = require("fs");
var crypto = require("crypto");
exports.__version__ = "0.1.0"; // Import from version file
// Import other modules (these would need to be implemented separately)
// Loglevel is managed by Reticulum and stored here to avoid circular dependency
var _loglevel = 4; // Default to LogLevel.INFO
function getLoglevel() {
    return _loglevel;
}
function setLoglevel(level) {
    _loglevel = level;
}
// For backward compatibility
exports.loglevel = {
    get value() { return _loglevel; },
    set value(level) { _loglevel = level; }
};
// export { Identity } from './Identity';
// export { Link, RequestReceipt } from './Link';
// export { MessageBase } from './Channel';
// export { ChannelStream, RawChannelReader, RawChannelWriter, StreamDataMessage } from './StreamBuffer';
// export { Transport } from './Transport';
// export { Destination } from './Destination';
// export { Packet, PacketReceipt } from './Packet';
// export { Resolver } from './Resolver';
// export { Resource, ResourceAdvertisement } from './Resource';
// export { HKDF, Hashes } from './Cryptography';
var LogLevel;
(function (LogLevel) {
    LogLevel[LogLevel["NONE"] = -1] = "NONE";
    LogLevel[LogLevel["CRITICAL"] = 0] = "CRITICAL";
    LogLevel[LogLevel["ERROR"] = 1] = "ERROR";
    LogLevel[LogLevel["WARNING"] = 2] = "WARNING";
    LogLevel[LogLevel["NOTICE"] = 3] = "NOTICE";
    LogLevel[LogLevel["INFO"] = 4] = "INFO";
    LogLevel[LogLevel["VERBOSE"] = 5] = "VERBOSE";
    LogLevel[LogLevel["DEBUG"] = 6] = "DEBUG";
    LogLevel[LogLevel["EXTREME"] = 7] = "EXTREME";
})(LogLevel || (exports.LogLevel = LogLevel = {}));
var LogDestination;
(function (LogDestination) {
    LogDestination[LogDestination["LOG_STDOUT"] = 145] = "LOG_STDOUT";
    LogDestination[LogDestination["LOG_FILE"] = 146] = "LOG_FILE";
    LogDestination[LogDestination["LOG_CALLBACK"] = 147] = "LOG_CALLBACK";
})(LogDestination || (exports.LogDestination = LogDestination = {}));
exports.LOG_MAXSIZE = 5 * 1024 * 1024;
exports.logfile = undefined;
exports.logdest = LogDestination.LOG_STDOUT;
exports.logcall = undefined;
// export let logtimefmt = "%Y-%m-%d %H:%M:%S";
// export let logtimefmt_p = "%H:%M:%S.%f";
exports.compact_log_fmt = false;
var instanceRandom = crypto.randomBytes(10);
var _always_override_destination = false;
var loggingLock = { locked: false };
function loglevelname(level) {
    switch (level) {
        case LogLevel.CRITICAL: return "[Critical]";
        case LogLevel.ERROR: return "[Error]   ";
        case LogLevel.WARNING: return "[Warning] ";
        case LogLevel.NOTICE: return "[Notice]  ";
        case LogLevel.INFO: return "[Info]    ";
        case LogLevel.VERBOSE: return "[Verbose] ";
        case LogLevel.DEBUG: return "[Debug]   ";
        case LogLevel.EXTREME: return "[Extra]   ";
        default: return "Unknown";
    }
}
function version() {
    return exports.__version__;
}
/**
 * Returns the current platform/OS identifier.
 * @returns Platform string: 'win32', 'darwin', 'linux', 'android', etc.
 */
function hostOS() {
    return process.platform;
}
/**
 * Check if running on Windows.
 * @returns True if on Windows platform
 */
function isWindows() {
    return process.platform === 'win32';
}
/**
 * Check if running on macOS.
 * @returns True if on macOS/Darwin platform
 */
function isDarwin() {
    return process.platform === 'darwin';
}
/**
 * Check if running on Linux.
 * @returns True if on Linux platform
 */
function isLinux() {
    return process.platform === 'linux';
}
/**
 * Check if running on Android.
 * Note: Node.js can run on Android via Termux or NodeJS Mobile.
 * @returns True if on Android platform
 */
function isAndroid() {
    return process.platform === 'android';
}
/**
 * Async sleep utility function.
 * @param {number} seconds Number of seconds to sleep
 * @returns {Promise<void>} Promise that resolves after the specified time
 */
function sleep(seconds) {
    return new Promise(function (resolve) { return setTimeout(resolve, seconds * 1000); });
}
function timestampStr(timeS) {
    var date = new Date(timeS * 1000);
    return date.toLocaleString();
}
function preciseTimestampStr(timeS) {
    var date = new Date(timeS * 1000);
    return date.toISOString().slice(11, 23);
}
function rnsLog(msg, level, overrideDestination, pt) {
    if (level === void 0) { level = LogLevel.NOTICE; }
    if (overrideDestination === void 0) { overrideDestination = false; }
    if (pt === void 0) { pt = false; }
    if (_loglevel === LogLevel.NONE)
        return;
    if (_loglevel >= level) {
        var logstring = void 0;
        var timeNow = Date.now() / 1000;
        if (pt) {
            logstring = "[".concat(preciseTimestampStr(timeNow), "] ").concat(loglevelname(level), " ").concat(msg);
        }
        else {
            if (!exports.compact_log_fmt) {
                logstring = "[".concat(timestampStr(timeNow), "] ").concat(loglevelname(level), " ").concat(msg);
            }
            else {
                logstring = "[".concat(timestampStr(timeNow), "] ").concat(msg);
            }
        }
        if (exports.logdest === LogDestination.LOG_STDOUT || _always_override_destination || overrideDestination) {
            console.log(logstring);
        }
        else if (exports.logdest === LogDestination.LOG_FILE && exports.logfile !== undefined) {
            try {
                fs.appendFileSync(exports.logfile, logstring + "\n");
                var stats = fs.statSync(exports.logfile);
                if (stats.size > exports.LOG_MAXSIZE) {
                    var prevfile = exports.logfile + ".1";
                    if (fs.existsSync(prevfile)) {
                        fs.unlinkSync(prevfile);
                    }
                    fs.renameSync(exports.logfile, prevfile);
                }
            }
            catch (e) {
                _always_override_destination = true;
                rnsLog("Exception occurred while writing log message to log file: ".concat(e.message), LogLevel.CRITICAL);
                rnsLog("Dumping future log events to console!", LogLevel.CRITICAL);
                rnsLog(msg, level);
            }
        }
        else if (exports.logdest === LogDestination.LOG_CALLBACK && exports.logcall !== undefined) {
            try {
                (0, exports.logcall)(logstring);
            }
            catch (e) {
                _always_override_destination = true;
                rnsLog("Exception occurred while calling external log handler: ".concat(e.message), LogLevel.CRITICAL);
                rnsLog("Dumping future log events to console!", LogLevel.CRITICAL);
                rnsLog(msg, level);
            }
        }
    }
}
function rand() {
    return Math.random();
}
function traceException(e) {
    rnsLog("An unhandled ".concat(e.constructor.name, " exception occurred: ").concat(e.message), LogLevel.ERROR);
    rnsLog(e.stack || "", LogLevel.ERROR);
}
function hexrep(data, delimit) {
    if (delimit === void 0) { delimit = true; }
    var delimiter = delimit ? ":" : "";
    var bytes = Array.isArray(data) ? data : data instanceof Uint8Array ? Array.from(data) : [data];
    return bytes.map(function (b) { return b.toString(16).padStart(2, '0'); }).join(delimiter);
}
function prettyHexrep(data) {
    var bytes = Array.from(data);
    return "<" + bytes.map(function (b) { return b.toString(16).padStart(2, '0'); }).join("") + ">";
}
function prettySpeed(num, suffix) {
    if (suffix === void 0) { suffix = "b"; }
    return prettySize(num / 8, suffix) + "ps";
}
function prettySize(num, suffix) {
    var e_1, _a;
    if (suffix === void 0) { suffix = 'B'; }
    var units = ['', 'K', 'M', 'G', 'T', 'P', 'E', 'Z'];
    var lastUnit = 'Y';
    if (suffix === 'b') {
        num *= 8;
    }
    try {
        for (var units_1 = __values(units), units_1_1 = units_1.next(); !units_1_1.done; units_1_1 = units_1.next()) {
            var unit = units_1_1.value;
            if (Math.abs(num) < 1000.0) {
                if (unit === "") {
                    return "".concat(num.toFixed(0), " ").concat(unit).concat(suffix);
                }
                else {
                    return "".concat(num.toFixed(2), " ").concat(unit).concat(suffix);
                }
            }
            num /= 1000.0;
        }
    }
    catch (e_1_1) { e_1 = { error: e_1_1 }; }
    finally {
        try {
            if (units_1_1 && !units_1_1.done && (_a = units_1.return)) _a.call(units_1);
        }
        finally { if (e_1) throw e_1.error; }
    }
    return "".concat(num.toFixed(2)).concat(lastUnit).concat(suffix);
}
function prettyFrequency(hz, suffix) {
    var e_2, _a;
    if (suffix === void 0) { suffix = "Hz"; }
    var num = hz * 1e6;
    var units = ["µ", "m", "", "K", "M", "G", "T", "P", "E", "Z"];
    var lastUnit = "Y";
    try {
        for (var units_2 = __values(units), units_2_1 = units_2.next(); !units_2_1.done; units_2_1 = units_2.next()) {
            var unit = units_2_1.value;
            if (Math.abs(num) < 1000.0) {
                return "".concat(num.toFixed(2), " ").concat(unit).concat(suffix);
            }
            num /= 1000.0;
        }
    }
    catch (e_2_1) { e_2 = { error: e_2_1 }; }
    finally {
        try {
            if (units_2_1 && !units_2_1.done && (_a = units_2.return)) _a.call(units_2);
        }
        finally { if (e_2) throw e_2.error; }
    }
    return "".concat(num.toFixed(2)).concat(lastUnit).concat(suffix);
}
function prettyDistance(m, suffix) {
    var e_3, _a;
    if (suffix === void 0) { suffix = "m"; }
    var num = m * 1e6;
    var units = ["µ", "m", "c", ""];
    var lastUnit = "K";
    try {
        for (var units_3 = __values(units), units_3_1 = units_3.next(); !units_3_1.done; units_3_1 = units_3.next()) {
            var unit = units_3_1.value;
            var divisor = 1000.0;
            if (unit === "m")
                divisor = 10;
            if (unit === "c")
                divisor = 100;
            if (Math.abs(num) < divisor) {
                return "".concat(num.toFixed(2), " ").concat(unit).concat(suffix);
            }
            num /= divisor;
        }
    }
    catch (e_3_1) { e_3 = { error: e_3_1 }; }
    finally {
        try {
            if (units_3_1 && !units_3_1.done && (_a = units_3.return)) _a.call(units_3);
        }
        finally { if (e_3) throw e_3.error; }
    }
    return "".concat(num.toFixed(2), " ").concat(lastUnit).concat(suffix);
}
function prettyTime(time, verbose, compact) {
    if (verbose === void 0) { verbose = false; }
    if (compact === void 0) { compact = false; }
    var neg = false;
    if (time < 0) {
        time = Math.abs(time);
        neg = true;
    }
    var days = Math.floor(time / (24 * 3600));
    time = time % (24 * 3600);
    var hours = Math.floor(time / 3600);
    time %= 3600;
    var minutes = Math.floor(time / 60);
    time %= 60;
    var seconds = compact ? Math.floor(time) : Math.round(time * 100) / 100;
    var components = [];
    var displayed = 0;
    if (days > 0 && (!compact || displayed < 2)) {
        components.push(verbose ? "".concat(days, " day").concat(days === 1 ? '' : 's') : "".concat(days, "d"));
        displayed++;
    }
    if (hours > 0 && (!compact || displayed < 2)) {
        components.push(verbose ? "".concat(hours, " hour").concat(hours === 1 ? '' : 's') : "".concat(hours, "h"));
        displayed++;
    }
    if (minutes > 0 && (!compact || displayed < 2)) {
        components.push(verbose ? "".concat(minutes, " minute").concat(minutes === 1 ? '' : 's') : "".concat(minutes, "m"));
        displayed++;
    }
    if (seconds > 0 && (!compact || displayed < 2)) {
        components.push(verbose ? "".concat(seconds, " second").concat(seconds === 1 ? '' : 's') : "".concat(seconds, "s"));
        displayed++;
    }
    if (components.length === 0)
        return "0s";
    var tstr = components.join(components.length === 2 ? " and " : ", ");
    return neg ? "-".concat(tstr) : tstr;
}
function prettyShortTime(time, verbose, compact) {
    if (verbose === void 0) { verbose = false; }
    if (compact === void 0) { compact = false; }
    var neg = false;
    time = time * 1e6;
    if (time < 0) {
        time = Math.abs(time);
        neg = true;
    }
    var seconds = Math.floor(time / 1e6);
    time %= 1e6;
    var milliseconds = Math.floor(time / 1e3);
    time %= 1e3;
    var microseconds = compact ? Math.floor(time) : Math.round(time * 100) / 100;
    var components = [];
    var displayed = 0;
    if (seconds > 0 && (!compact || displayed < 2)) {
        components.push(verbose ? "".concat(seconds, " second").concat(seconds === 1 ? '' : 's') : "".concat(seconds, "s"));
        displayed++;
    }
    if (milliseconds > 0 && (!compact || displayed < 2)) {
        components.push(verbose ? "".concat(milliseconds, " millisecond").concat(milliseconds === 1 ? '' : 's') : "".concat(milliseconds, "ms"));
        displayed++;
    }
    if (microseconds > 0 && (!compact || displayed < 2)) {
        components.push(verbose ? "".concat(microseconds, " microsecond").concat(microseconds === 1 ? '' : 's') : "".concat(microseconds, "\u00B5s"));
        displayed++;
    }
    if (components.length === 0)
        return "0us";
    var tstr = components.join(components.length === 2 ? " and " : ", ");
    return neg ? "-".concat(tstr) : tstr;
}
function panic() {
    process.exit(255);
}
var Profiler = /** @class */ (function () {
    function Profiler(tag, superTag) {
        if (superTag === void 0) { superTag = null; }
        this.paused = false;
        this.pauseTime = 0;
        this.tag = tag;
        this.superTag = superTag;
        if (superTag && Profiler.profilers.has(superTag)) {
            this.superProfiler = Profiler.profilers.get(superTag);
            this.pauseSuper = this.superProfiler.pause.bind(this.superProfiler);
            this.resumeSuper = this.superProfiler.resume.bind(this.superProfiler);
        }
        else {
            this.superProfiler = null;
            this.pauseSuper = function () { };
            this.resumeSuper = function () { };
        }
    }
    /**
     * Get or create a profiler instance for a given tag.
     * @param tag - Identifier for this profiler
     * @param superTag - Optional parent profiler tag for hierarchical profiling
     * @returns Profiler instance
     */
    Profiler.getProfiler = function (tag, superTag) {
        if (Profiler.profilers.has(tag)) {
            return Profiler.profilers.get(tag);
        }
        var profiler = new Profiler(tag, superTag || null);
        Profiler.profilers.set(tag, profiler);
        return profiler;
    };
    /**
     * Profile a synchronous or asynchronous code block.
     * @param fn - Function to profile
     * @returns Result of the function
     */
    Profiler.prototype.profile = function (fn) {
        return __awaiter(this, void 0, void 0, function () {
            var result, error_1;
            return __generator(this, function (_a) {
                switch (_a.label) {
                    case 0:
                        this.enter();
                        _a.label = 1;
                    case 1:
                        _a.trys.push([1, 3, , 4]);
                        return [4 /*yield*/, fn()];
                    case 2:
                        result = _a.sent();
                        this.exit();
                        return [2 /*return*/, result];
                    case 3:
                        error_1 = _a.sent();
                        this.exit();
                        throw error_1;
                    case 4: return [2 /*return*/];
                }
            });
        });
    };
    /**
     * Start profiling - called automatically by profile()
     * Can also be used manually with exit()
     */
    Profiler.prototype.enter = function () {
        this.pauseSuper();
        var tag = this.tag;
        var superTag = this.superTag;
        if (!Profiler.tags.has(tag)) {
            Profiler.tags.set(tag, {
                currentStart: null,
                captures: [],
                super: superTag
            });
        }
        Profiler.tags.get(tag).currentStart = performance.now() / 1000;
        this.resumeSuper();
    };
    /**
     * End profiling - called automatically by profile()
     * Can also be used manually after enter()
     */
    Profiler.prototype.exit = function () {
        this.pauseSuper();
        var tag = this.tag;
        var end = (performance.now() / 1000) - this.pauseTime;
        this.pauseTime = 0;
        var tagEntry = Profiler.tags.get(tag);
        if (tagEntry && tagEntry.currentStart !== null) {
            var begin = tagEntry.currentStart;
            tagEntry.currentStart = null;
            tagEntry.captures.push(end - begin);
            if (!Profiler._ran) {
                Profiler._ran = true;
            }
        }
        this.resumeSuper();
    };
    /**
     * Pause profiling temporarily (e.g., during I/O waits).
     * @param pauseStarted - Optional timestamp when pause started
     */
    Profiler.prototype.pause = function (pauseStarted) {
        if (!this.paused) {
            this.paused = true;
            this.pauseStarted = pauseStarted || (performance.now() / 1000);
            this.pauseSuper(this.pauseStarted);
        }
    };
    /**
     * Resume profiling after pause.
     */
    Profiler.prototype.resume = function () {
        if (this.paused) {
            this.pauseTime += (performance.now() / 1000) - this.pauseStarted;
            this.paused = false;
            this.resumeSuper();
        }
    };
    /**
     * Check if any profiler has run.
     * @returns True if profiling has occurred
     */
    Profiler.ran = function () {
        return Profiler._ran;
    };
    /**
     * Get and print profiling results with statistics.
     * Calculates mean, median, and standard deviation for each profiled section.
     */
    Profiler.results = function () {
        var e_4, _a, e_5, _b;
        var results = new Map();
        try {
            for (var _c = __values(Profiler.tags), _d = _c.next(); !_d.done; _d = _c.next()) {
                var _e = __read(_d.value, 2), tag = _e[0], tagEntry = _e[1];
                var sampleCount = tagEntry.captures.length;
                if (sampleCount > 0) {
                    var mean = tagEntry.captures.reduce(function (a, b) { return a + b; }, 0) / sampleCount;
                    var median = Profiler.calculateMedian(tagEntry.captures);
                    var stdev = sampleCount > 1 ? Profiler.calculateStdev(tagEntry.captures, mean) : null;
                    results.set(tag, {
                        name: tag,
                        super: tagEntry.super,
                        count: sampleCount,
                        mean: mean,
                        median: median,
                        stdev: stdev
                    });
                }
            }
        }
        catch (e_4_1) { e_4 = { error: e_4_1 }; }
        finally {
            try {
                if (_d && !_d.done && (_a = _c.return)) _a.call(_c);
            }
            finally { if (e_4) throw e_4.error; }
        }
        // Print results
        console.log("\nProfiler results:\n");
        try {
            for (var results_1 = __values(results), results_1_1 = results_1.next(); !results_1_1.done; results_1_1 = results_1.next()) {
                var _f = __read(results_1_1.value, 2), tagName = _f[0], tag = _f[1];
                if (tag.super === null) {
                    Profiler.printResultsRecursive(tag, results, 0);
                }
            }
        }
        catch (e_5_1) { e_5 = { error: e_5_1 }; }
        finally {
            try {
                if (results_1_1 && !results_1_1.done && (_b = results_1.return)) _b.call(results_1);
            }
            finally { if (e_5) throw e_5.error; }
        }
    };
    Profiler.printResultsRecursive = function (tag, results, level) {
        var e_6, _a;
        Profiler.printTagResults(tag, level + 1);
        try {
            for (var results_2 = __values(results), results_2_1 = results_2.next(); !results_2_1.done; results_2_1 = results_2.next()) {
                var _b = __read(results_2_1.value, 2), tagName = _b[0], subTag = _b[1];
                if (subTag.super === tag.name) {
                    Profiler.printResultsRecursive(subTag, results, level + 1);
                }
            }
        }
        catch (e_6_1) { e_6 = { error: e_6_1 }; }
        finally {
            try {
                if (results_2_1 && !results_2_1.done && (_a = results_2.return)) _a.call(results_2);
            }
            finally { if (e_6) throw e_6.error; }
        }
    };
    Profiler.printTagResults = function (tag, level) {
        var ind = "  ".repeat(level);
        var name = tag.name, count = tag.count, mean = tag.mean, median = tag.median, stdev = tag.stdev;
        console.log("".concat(ind).concat(name));
        console.log("".concat(ind, "  Samples  : ").concat(count));
        if (stdev !== null) {
            console.log("".concat(ind, "  Mean     : ").concat(prettyShortTime(mean)));
            console.log("".concat(ind, "  Median   : ").concat(prettyShortTime(median)));
            console.log("".concat(ind, "  St.dev.  : ").concat(prettyShortTime(stdev)));
        }
        console.log("".concat(ind, "  Total    : ").concat(prettyShortTime(mean * count)));
        console.log("");
    };
    Profiler.calculateMedian = function (values) {
        var sorted = __spreadArray([], __read(values), false).sort(function (a, b) { return a - b; });
        var mid = Math.floor(sorted.length / 2);
        return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
    };
    Profiler.calculateStdev = function (values, mean) {
        var squareDiffs = values.map(function (value) { return Math.pow(value - mean, 2); });
        var avgSquareDiff = squareDiffs.reduce(function (a, b) { return a + b; }, 0) / values.length;
        return Math.sqrt(avgSquareDiff);
    };
    Profiler._ran = false;
    Profiler.profilers = new Map();
    Profiler.tags = new Map();
    return Profiler;
}());
exports.Profiler = Profiler;
/**
 * Convenience function to get a profiler instance.
 * Alias for Profiler.getProfiler()
 */
exports.profile = Profiler.getProfiler;
