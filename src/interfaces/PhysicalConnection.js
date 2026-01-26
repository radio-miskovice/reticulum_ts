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
exports.BLEConnection = exports.UnixSocketConnection = exports.TCPConnection = exports.SerialConnection = exports.PhysicalConnection = exports.ConnectionType = exports.ConnectionStatus = void 0;
// Physical connection abstraction layer for Reticulum interfaces
// 
// Supported connection types:
// - Serial: USB/UART connections (via serialport package) ✓ Implemented
// - TCP: Network connections (via Node.js net module) ✓ Implemented
// - BLE: Bluetooth Low Energy (via @stoprocent/noble - optional) ✓ Implemented
//
// Note: BLE requires @stoprocent/noble package: npm install @stoprocent/noble
var events_1 = require("events");
var serialport_1 = require("serialport");
var net = require("net");
var RNS_1 = require("../RNS");
// Optional BLE support - will be undefined if @stoprocent/noble not installed
var noble;
try {
    noble = require('@stoprocent/noble');
}
catch (e) {
    // BLE library not installed - BLE connections will fail with helpful error
    noble = undefined;
}
/**
 * Connection status states.
 */
var ConnectionStatus;
(function (ConnectionStatus) {
    /** Connection is closed/not established */
    ConnectionStatus[ConnectionStatus["DISCONNECTED"] = 0] = "DISCONNECTED";
    /** Connection is in progress */
    ConnectionStatus[ConnectionStatus["CONNECTING"] = 1] = "CONNECTING";
    /** Connection is established and operational */
    ConnectionStatus[ConnectionStatus["CONNECTED"] = 2] = "CONNECTED";
    /** Connection encountered an error */
    ConnectionStatus[ConnectionStatus["ERROR"] = 3] = "ERROR";
})(ConnectionStatus || (exports.ConnectionStatus = ConnectionStatus = {}));
/**
 * Connection type identifiers.
 */
var ConnectionType;
(function (ConnectionType) {
    /** Serial port connection (USB/UART) */
    ConnectionType["SERIAL"] = "serial";
    /** TCP network connection */
    ConnectionType["TCP"] = "tcp";
    /** Unix domain socket connection */
    ConnectionType["UNIX"] = "unix";
    /** Bluetooth Low Energy connection */
    ConnectionType["BLE"] = "ble";
})(ConnectionType || (exports.ConnectionType = ConnectionType = {}));
/**
 * Abstract base class for physical layer connections.
 *
 * Provides common interface for different physical transport mechanisms
 * (Serial, TCP, BLE) that can be used by protocol layer interfaces.
 *
 * Event emitters:
 * - 'connect': Emitted when connection is established
 * - 'disconnect': Emitted when connection is closed
 * - 'data': Emitted when data is received (Buffer)
 * - 'error': Emitted when an error occurs (Error)
 *
 * @example
 * const connection = new SerialConnection({ path: '/dev/ttyUSB0' });
 * connection.on('connect', () => console.log('Connected!'));
 * connection.on('data', (data) => processData(data));
 * await connection.open();
 */
var PhysicalConnection = /** @class */ (function (_super) {
    __extends(PhysicalConnection, _super);
    function PhysicalConnection() {
        var _this = _super.apply(this, __spreadArray([], __read(arguments), false)) || this;
        /** Current connection status */
        _this.status = ConnectionStatus.DISCONNECTED;
        return _this;
    }
    /**
     * Checks if connection is currently open.
     *
     * @returns {boolean} True if connected
     */
    PhysicalConnection.prototype.isConnected = function () {
        return this.status === ConnectionStatus.CONNECTED;
    };
    /**
     * Gets current connection status.
     *
     * @returns {ConnectionStatus} Current status
     */
    PhysicalConnection.prototype.getStatus = function () {
        return this.status;
    };
    /**
     * Gets connection type.
     *
     * @returns {ConnectionType} Connection type
     */
    PhysicalConnection.prototype.getType = function () {
        return this.type;
    };
    /**
     * Gets human-readable connection description.
     *
     * @returns {string} Description string
     */
    PhysicalConnection.prototype.getDescription = function () {
        return this.description;
    };
    return PhysicalConnection;
}(events_1.EventEmitter));
exports.PhysicalConnection = PhysicalConnection;
/**
 * Serial port physical connection implementation.
 *
 * Handles USB/UART serial port connections using the serialport library.
 * Commonly used by RNode, KISS, and other serial-based interfaces.
 *
 * @example
 * const serial = new SerialConnection({
 *   path: '/dev/ttyUSB0',
 *   baudRate: 115200,
 *   dataBits: 8,
 *   parity: 'none',
 *   stopBits: 1
 * });
 *
 * serial.on('data', (data) => console.log('Received:', data));
 * await serial.open();
 * await serial.write(Buffer.from([0x01, 0x02, 0x03]));
 */
var SerialConnection = /** @class */ (function (_super) {
    __extends(SerialConnection, _super);
    /**
     * Creates a new serial connection.
     *
     * @param {SerialConfig} config - Serial port configuration
     */
    function SerialConnection(config) {
        var _a, _b, _c, _d, _e;
        var _this = _super.call(this) || this;
        _this.type = ConnectionType.SERIAL;
        // Set defaults
        _this.config = {
            path: config.path,
            baudRate: (_a = config.baudRate) !== null && _a !== void 0 ? _a : 115200,
            dataBits: (_b = config.dataBits) !== null && _b !== void 0 ? _b : 8,
            parity: (_c = config.parity) !== null && _c !== void 0 ? _c : 'none',
            stopBits: (_d = config.stopBits) !== null && _d !== void 0 ? _d : 1,
            flowControl: (_e = config.flowControl) !== null && _e !== void 0 ? _e : false
        };
        _this.description = "Serial[".concat(_this.config.path, "@").concat(_this.config.baudRate, "]");
        return _this;
    }
    /**
     * Opens the serial port connection.
     * Can be called multiple times to reconnect after close().
     *
     * @returns {Promise<void>} Resolves when port is open
     * @throws {Error} If port cannot be opened
     */
    SerialConnection.prototype.open = function () {
        return __awaiter(this, void 0, void 0, function () {
            var _this = this;
            return __generator(this, function (_a) {
                switch (_a.label) {
                    case 0:
                        if (this.status === ConnectionStatus.CONNECTED) {
                            (0, RNS_1.rnsLog)("Serial port ".concat(this.config.path, " already open"), RNS_1.LogLevel.WARNING);
                            return [2 /*return*/];
                        }
                        if (!this.port) return [3 /*break*/, 3];
                        this.port.removeAllListeners();
                        if (!this.port.isOpen) return [3 /*break*/, 2];
                        return [4 /*yield*/, new Promise(function (resolve) {
                                _this.port.close(function () { return resolve(); });
                            })];
                    case 1:
                        _a.sent();
                        _a.label = 2;
                    case 2:
                        this.port = undefined;
                        _a.label = 3;
                    case 3:
                        this.status = ConnectionStatus.CONNECTING;
                        (0, RNS_1.rnsLog)("Opening serial port ".concat(this.config.path, "..."), RNS_1.LogLevel.VERBOSE);
                        return [2 /*return*/, new Promise(function (resolve, reject) {
                                try {
                                    _this.port = new serialport_1.SerialPort({
                                        path: _this.config.path,
                                        baudRate: _this.config.baudRate,
                                        dataBits: _this.config.dataBits,
                                        parity: _this.config.parity,
                                        stopBits: _this.config.stopBits,
                                        autoOpen: false
                                    });
                                    // Set up event handlers before opening
                                    _this.port.on('data', function (data) {
                                        _this.emit('data', data);
                                    });
                                    _this.port.on('error', function (err) {
                                        (0, RNS_1.rnsLog)("Serial port error: ".concat(err.message), RNS_1.LogLevel.ERROR);
                                        _this.status = ConnectionStatus.ERROR;
                                        _this.emit('error', err);
                                    });
                                    _this.port.on('close', function () {
                                        (0, RNS_1.rnsLog)("Serial port ".concat(_this.config.path, " closed"), RNS_1.LogLevel.VERBOSE);
                                        _this.status = ConnectionStatus.DISCONNECTED;
                                        _this.emit('disconnect');
                                    });
                                    // Open the port
                                    _this.port.open(function (err) {
                                        if (err) {
                                            _this.status = ConnectionStatus.ERROR;
                                            (0, RNS_1.rnsLog)("Failed to open serial port: ".concat(err.message), RNS_1.LogLevel.ERROR);
                                            reject(err);
                                        }
                                        else {
                                            _this.status = ConnectionStatus.CONNECTED;
                                            (0, RNS_1.rnsLog)("Serial port ".concat(_this.config.path, " opened"), RNS_1.LogLevel.VERBOSE);
                                            _this.emit('connect');
                                            resolve();
                                        }
                                    });
                                }
                                catch (err) {
                                    _this.status = ConnectionStatus.ERROR;
                                    reject(err);
                                }
                            })];
                }
            });
        });
    };
    /**
     * Closes the serial port connection.
     * After calling close(), open() can be called again to reconnect.
     *
     * @returns {Promise<void>} Resolves when port is closed
     */
    SerialConnection.prototype.close = function () {
        return __awaiter(this, void 0, void 0, function () {
            var _this = this;
            return __generator(this, function (_a) {
                if (!this.port || this.status === ConnectionStatus.DISCONNECTED) {
                    this.port = undefined; // Clear reference
                    return [2 /*return*/];
                }
                // Check if port is actually open before attempting to close
                if (!this.port.isOpen) {
                    this.status = ConnectionStatus.DISCONNECTED;
                    this.port = undefined; // Clear reference to allow reconnection
                    return [2 /*return*/];
                }
                return [2 /*return*/, new Promise(function (resolve, reject) {
                        _this.port.close(function (err) {
                            if (err) {
                                // Don't reject if port was already closed
                                if (err.message && err.message.includes('Port is not open')) {
                                    _this.status = ConnectionStatus.DISCONNECTED;
                                    _this.port = undefined; // Clear reference to allow reconnection
                                    resolve();
                                }
                                else {
                                    (0, RNS_1.rnsLog)("Error closing serial port: ".concat(err.message), RNS_1.LogLevel.ERROR);
                                    reject(err);
                                }
                            }
                            else {
                                _this.status = ConnectionStatus.DISCONNECTED;
                                _this.port = undefined; // Clear reference to allow reconnection
                                resolve();
                            }
                        });
                    })];
            });
        });
    };
    /**
     * Writes data to the serial port.
     *
     * @param {Buffer} data - Data to write
     * @returns {Promise<void>} Resolves when data is written
     * @throws {Error} If port is not open
     */
    SerialConnection.prototype.write = function (data) {
        return __awaiter(this, void 0, void 0, function () {
            var _this = this;
            return __generator(this, function (_a) {
                if (!this.port || this.status !== ConnectionStatus.CONNECTED) {
                    throw new Error('Serial port is not open');
                }
                return [2 /*return*/, new Promise(function (resolve, reject) {
                        _this.port.write(data, function (err) {
                            if (err) {
                                (0, RNS_1.rnsLog)("Error writing to serial port: ".concat(err.message), RNS_1.LogLevel.ERROR);
                                reject(err);
                            }
                            else {
                                resolve();
                            }
                        });
                    })];
            });
        });
    };
    return SerialConnection;
}(PhysicalConnection));
exports.SerialConnection = SerialConnection;
/**
 * TCP socket physical connection implementation.
 *
 * Supports two modes:
 *
 * **Client Mode** (config object):
 * - Actively connects to remote server via open()
 * - Supports reconnection: can call open() again after close()
 * - Used by TCPClientInterface
 *
 * **Server Mode** (existing socket):
 * - Wraps already-accepted client connection from server
 * - Cannot reconnect: represents single accepted connection
 * - After close(), connection is permanently dead
 * - Used by TCPServerInterface for spawned client connections
 *
 * @example Client mode
 * const tcp = new TCPConnection({
 *   host: '192.168.1.100',
 *   port: 4242,
 *   timeout: 5000
 * });
 * tcp.on('data', (data) => console.log('Received:', data));
 * await tcp.open();  // Connect
 * await tcp.write(Buffer.from('Hello'));
 * await tcp.close(); // Close
 * await tcp.open();  // Reconnect - OK!
 *
 * @example Server mode
 * server.on('connection', (socket) => {
 *   const tcp = new TCPConnection(socket);  // Already connected
 *   tcp.on('data', (data) => console.log('Received:', data));
 *   // No open() call needed - already connected
 *   // After close(), this connection is dead (cannot reconnect)
 */
var TCPConnection = /** @class */ (function (_super) {
    __extends(TCPConnection, _super);
    /**
     * Creates a new TCP connection.
     *
     * @param {TCPConfig | net.Socket} configOrSocket - TCP config or existing socket
     */
    function TCPConnection(configOrSocket) {
        var _a, _b, _c;
        var _this = _super.call(this) || this;
        _this.type = ConnectionType.TCP;
        if (configOrSocket instanceof net.Socket) {
            // Wrap existing socket (server-side connection)
            _this.socket = configOrSocket;
            _this.description = "TCP[".concat(_this.socket.remoteAddress, ":").concat(_this.socket.remotePort, "]");
            _this.setupSocketHandlers();
            _this.status = ConnectionStatus.CONNECTED;
        }
        else {
            // Client mode - socket will be created in open()
            _this.config = {
                host: configOrSocket.host,
                port: configOrSocket.port,
                timeout: (_a = configOrSocket.timeout) !== null && _a !== void 0 ? _a : 5000,
                keepAlive: (_b = configOrSocket.keepAlive) !== null && _b !== void 0 ? _b : true,
                keepAliveDelay: (_c = configOrSocket.keepAliveDelay) !== null && _c !== void 0 ? _c : 1000
            };
            _this.description = "TCP[".concat(_this.config.host, ":").concat(_this.config.port, "]");
        }
        return _this;
    }
    /**
     * Sets up event handlers for the socket.
     *
     * @private
     */
    TCPConnection.prototype.setupSocketHandlers = function () {
        var _this = this;
        if (!this.socket)
            return;
        this.socket.on('data', function (data) {
            _this.emit('data', data);
        });
        this.socket.on('error', function (err) {
            (0, RNS_1.rnsLog)("TCP socket error: ".concat(err.message), RNS_1.LogLevel.ERROR);
            _this.status = ConnectionStatus.ERROR;
            _this.emit('error', err);
        });
        this.socket.on('close', function () {
            (0, RNS_1.rnsLog)("TCP socket closed", RNS_1.LogLevel.VERBOSE);
            _this.status = ConnectionStatus.DISCONNECTED;
            _this.emit('disconnect');
        });
    };
    /**
     * Opens the TCP connection (client mode only).
     * Can be called multiple times to reconnect after close().
     *
     * **Note**: Cannot be called on server-side connections (created with existing socket).
     * Server-side connections are already connected and cannot reconnect after close().
     *
     * @returns {Promise<void>} Resolves when connected
     * @throws {Error} If called on server-side connection
     * @throws {Error} If connection fails or times out
     */
    TCPConnection.prototype.open = function () {
        return __awaiter(this, void 0, void 0, function () {
            var _this = this;
            return __generator(this, function (_a) {
                if (this.status === ConnectionStatus.CONNECTED) {
                    (0, RNS_1.rnsLog)("TCP connection already established", RNS_1.LogLevel.WARNING);
                    return [2 /*return*/];
                }
                if (!this.config) {
                    throw new Error('Cannot call open() on server-side TCP connection. Server connections cannot reconnect.');
                }
                // Clean up any existing socket from previous connection
                if (this.socket) {
                    this.socket.removeAllListeners();
                    if (!this.socket.destroyed) {
                        this.socket.destroy();
                    }
                    this.socket = undefined;
                }
                this.status = ConnectionStatus.CONNECTING;
                (0, RNS_1.rnsLog)("Opening TCP connection to ".concat(this.config.host, ":").concat(this.config.port, "..."), RNS_1.LogLevel.VERBOSE);
                return [2 /*return*/, new Promise(function (resolve, reject) {
                        _this.socket = new net.Socket();
                        _this.setupSocketHandlers();
                        // Set up connection timeout
                        _this.connectTimeout = setTimeout(function () {
                            _this.socket.destroy();
                            _this.status = ConnectionStatus.ERROR;
                            reject(new Error("TCP connection timeout after ".concat(_this.config.timeout, "ms")));
                        }, _this.config.timeout);
                        // Connect event
                        _this.socket.once('connect', function () {
                            if (_this.connectTimeout) {
                                clearTimeout(_this.connectTimeout);
                                _this.connectTimeout = undefined;
                            }
                            // Configure socket
                            if (_this.config.keepAlive) {
                                _this.socket.setKeepAlive(true, _this.config.keepAliveDelay);
                            }
                            _this.socket.setNoDelay(true); // Disable Nagle's algorithm
                            _this.status = ConnectionStatus.CONNECTED;
                            (0, RNS_1.rnsLog)("TCP connection to ".concat(_this.config.host, ":").concat(_this.config.port, " established"), RNS_1.LogLevel.VERBOSE);
                            _this.emit('connect');
                            resolve();
                        });
                        // Error event
                        _this.socket.once('error', function (err) {
                            if (_this.connectTimeout) {
                                clearTimeout(_this.connectTimeout);
                                _this.connectTimeout = undefined;
                            }
                            _this.status = ConnectionStatus.ERROR;
                            reject(err);
                        });
                        // Connect to remote
                        _this.socket.connect(_this.config.port, _this.config.host);
                    })];
            });
        });
    };
    /**
     * Closes the TCP connection.
     * After calling close(), open() can be called again to reconnect.
     *
     * @returns {Promise<void>} Resolves when closed
     */
    TCPConnection.prototype.close = function () {
        return __awaiter(this, void 0, void 0, function () {
            var _this = this;
            return __generator(this, function (_a) {
                if (!this.socket || this.status === ConnectionStatus.DISCONNECTED) {
                    this.socket = undefined; // Clear reference
                    return [2 /*return*/];
                }
                if (this.connectTimeout) {
                    clearTimeout(this.connectTimeout);
                    this.connectTimeout = undefined;
                }
                // Check if socket is already destroyed
                if (this.socket.destroyed) {
                    this.status = ConnectionStatus.DISCONNECTED;
                    this.socket = undefined; // Clear reference to allow reconnection
                    return [2 /*return*/];
                }
                return [2 /*return*/, new Promise(function (resolve) {
                        _this.socket.once('close', function () {
                            _this.status = ConnectionStatus.DISCONNECTED;
                            _this.socket = undefined; // Clear reference to allow reconnection
                            resolve();
                        });
                        // Gracefully end the connection
                        _this.socket.end();
                        // Force close after timeout if graceful close doesn't work
                        setTimeout(function () {
                            if (_this.socket && !_this.socket.destroyed) {
                                _this.socket.destroy();
                            }
                        }, 1000);
                    })];
            });
        });
    };
    /**
     * Writes data to the TCP socket.
     *
     * @param {Buffer} data - Data to write
     * @returns {Promise<void>} Resolves when data is written
     * @throws {Error} If socket is not connected
     */
    TCPConnection.prototype.write = function (data) {
        return __awaiter(this, void 0, void 0, function () {
            var _this = this;
            return __generator(this, function (_a) {
                if (!this.socket || this.status !== ConnectionStatus.CONNECTED) {
                    throw new Error('TCP socket is not connected');
                }
                return [2 /*return*/, new Promise(function (resolve, reject) {
                        _this.socket.write(data, function (err) {
                            if (err) {
                                (0, RNS_1.rnsLog)("Error writing to TCP socket: ".concat(err.message), RNS_1.LogLevel.ERROR);
                                reject(err);
                            }
                            else {
                                resolve();
                            }
                        });
                    })];
            });
        });
    };
    return TCPConnection;
}(PhysicalConnection));
exports.TCPConnection = TCPConnection;
/**
 * Unix domain socket physical connection implementation.
 *
 * Handles Unix domain socket connections (Unix/Linux/macOS) and named pipes (Windows)
 * using Node.js net module. Used for local inter-process communication with lower
 * overhead than TCP.
 *
 * **Platform Support:**
 * - Unix/Linux/macOS: Uses Unix domain sockets
 * - Windows: Automatically uses named pipes (\\.\pipe\name)
 *
 * Supports two modes:
 *
 * **Client Mode** (config object):
 * - Actively connects to Unix socket via open()
 * - Supports reconnection: can call open() again after close()
 * - Used for connecting to local services
 *
 * **Server Mode** (existing socket):
 * - Wraps already-accepted client connection from server
 * - Cannot reconnect: represents single accepted connection
 * - After close(), connection is permanently dead
 * - Used for server-side spawned client connections
 *
 * @example Client mode
 * const unix = new UnixSocketConnection({
 *   path: '/tmp/reticulum.sock',
 *   timeout: 5000
 * });
 * unix.on('data', (data) => console.log('Received:', data));
 * await unix.open();  // Connect
 * await unix.write(Buffer.from('Hello'));
 * await unix.close(); // Close
 * await unix.open();  // Reconnect - OK!
 *
 * @example Server mode
 * server.on('connection', (socket) => {
 *   const unix = new UnixSocketConnection(socket);  // Already connected
 *   unix.on('data', (data) => console.log('Received:', data));
 *   // No open() call needed - already connected
 *   // After close(), this connection is dead (cannot reconnect)
 * });
 */
var UnixSocketConnection = /** @class */ (function (_super) {
    __extends(UnixSocketConnection, _super);
    /**
     * Creates a new Unix socket connection.
     *
     * @param {UnixSocketConfig | net.Socket} configOrSocket - Unix socket config or existing socket
     */
    function UnixSocketConnection(configOrSocket) {
        var _a;
        var _this = _super.call(this) || this;
        _this.type = ConnectionType.UNIX;
        _this.logPrefix = 'Unix socket';
        if (process.platform === 'win32') {
            _this.logPrefix = 'Named pipe';
        }
        if (configOrSocket instanceof net.Socket) {
            // Wrap existing socket (server-side connection)
            _this.socket = configOrSocket;
            _this.description = "".concat(_this.logPrefix, "[").concat(_this.socket.remoteAddress || 'client', "]");
            _this.setupSocketHandlers();
            _this.status = ConnectionStatus.CONNECTED;
        }
        else {
            // Client mode - socket will be created in open()
            _this.config = {
                path: _this.normalizePath(configOrSocket.path),
                timeout: (_a = configOrSocket.timeout) !== null && _a !== void 0 ? _a : 5000
            };
            _this.description = "".concat(_this.logPrefix, "[").concat(_this.config.path, "]");
        }
        return _this;
    }
    /**
     * Normalizes socket path for the current platform.
     * On Windows, converts Unix-style paths to named pipe format.
     *
     * @param {string} path - Original socket path
     * @returns {string} Normalized path
     * @private
     */
    UnixSocketConnection.prototype.normalizePath = function (path) {
        // Check if running on Windows
        if (process.platform === 'win32') {
            // If already a named pipe path, return as-is
            if (path.startsWith('\\\\.\\pipe\\') || path.startsWith('\\\\?\\pipe\\')) {
                return path;
            }
            // Convert Unix-style path to Windows named pipe
            // Extract the last component of the path as the pipe name
            var pipeName = path.split('/').pop() || path.split('\\').pop() || 'reticulum';
            return "\\\\.\\pipe\\".concat(pipeName);
        }
        // On Unix/Linux/macOS, return path as-is
        return path;
    };
    /**
     * Sets up event handlers for the socket.
     *
     * @private
     */
    UnixSocketConnection.prototype.setupSocketHandlers = function () {
        var _this = this;
        if (!this.socket)
            return;
        this.socket.on('data', function (data) {
            _this.emit('data', data);
        });
        this.socket.on('error', function (err) {
            (0, RNS_1.rnsLog)("".concat(_this.logPrefix, " Socket error: ").concat(err.message), RNS_1.LogLevel.ERROR);
            _this.status = ConnectionStatus.ERROR;
            _this.emit('error', err);
        });
        this.socket.on('close', function () {
            (0, RNS_1.rnsLog)("".concat(_this.logPrefix, " Socket disconnected"), RNS_1.LogLevel.VERBOSE);
            _this.status = ConnectionStatus.DISCONNECTED;
            _this.emit('disconnect');
        });
    };
    /**
     * Opens the Unix socket connection (client mode only).
     * Can be called multiple times to reconnect after close().
     *
     * On Windows, connects to named pipe. On Unix/Linux/macOS, connects to Unix domain socket.
     *
     * **Note**: Cannot be called on server-side connections (created with existing socket).
     * Server-side connections are already connected and cannot reconnect after close().
     *
     * @returns {Promise<void>} Resolves when connected
     * @throws {Error} If called on server-side connection
     * @throws {Error} If connection fails or times out
     */
    UnixSocketConnection.prototype.open = function () {
        return __awaiter(this, void 0, void 0, function () {
            var _this = this;
            return __generator(this, function (_a) {
                if (this.status === ConnectionStatus.CONNECTED) {
                    (0, RNS_1.rnsLog)("".concat(this.logPrefix, " Connection already established"), RNS_1.LogLevel.WARNING);
                    return [2 /*return*/];
                }
                if (!this.config) {
                    throw new Error("".concat(this.logPrefix, " Cannot call open() on server-side connection. Server connections cannot reconnect."));
                }
                // Clean up any existing socket from previous connection
                if (this.socket) {
                    this.socket.removeAllListeners();
                    if (!this.socket.destroyed) {
                        this.socket.destroy();
                    }
                    this.socket = undefined;
                }
                this.status = ConnectionStatus.CONNECTING;
                (0, RNS_1.rnsLog)("".concat(this.logPrefix, " Opening connection to ").concat(this.config.path, "..."), RNS_1.LogLevel.VERBOSE);
                return [2 /*return*/, new Promise(function (resolve, reject) {
                        // Create new socket for this connection attempt
                        _this.socket = new net.Socket();
                        _this.setupSocketHandlers();
                        // Set up connection timeout
                        _this.connectTimeout = setTimeout(function () {
                            _this.socket.destroy();
                            _this.status = ConnectionStatus.ERROR;
                            reject(new Error("".concat(_this.logPrefix, " Connection timeout after ").concat(_this.config.timeout, "ms")));
                        }, _this.config.timeout);
                        // Connect event
                        _this.socket.once('connect', function () {
                            if (_this.connectTimeout) {
                                clearTimeout(_this.connectTimeout);
                                _this.connectTimeout = undefined;
                            }
                            _this.status = ConnectionStatus.CONNECTED;
                            (0, RNS_1.rnsLog)("".concat(_this.logPrefix, " Connection to ").concat(_this.config.path, " established"), RNS_1.LogLevel.VERBOSE);
                            _this.emit('connect');
                            resolve();
                        });
                        // Error event
                        _this.socket.once('error', function (err) {
                            if (_this.connectTimeout) {
                                clearTimeout(_this.connectTimeout);
                                _this.connectTimeout = undefined;
                            }
                            _this.status = ConnectionStatus.ERROR;
                            reject(err);
                        });
                        // Connect to Unix socket
                        _this.socket.connect(_this.config.path);
                    })];
            });
        });
    };
    /**
     * Closes the Unix socket connection.
     * After calling close(), open() can be called again to reconnect.
     *
     * @returns {Promise<void>} Resolves when closed
     */
    UnixSocketConnection.prototype.close = function () {
        return __awaiter(this, void 0, void 0, function () {
            var _this = this;
            return __generator(this, function (_a) {
                if (this.connectTimeout) {
                    clearTimeout(this.connectTimeout);
                    this.connectTimeout = undefined;
                }
                if (!this.socket || this.socket.destroyed) {
                    this.status = ConnectionStatus.DISCONNECTED;
                    this.socket = undefined; // Clear reference
                    return [2 /*return*/];
                }
                return [2 /*return*/, new Promise(function (resolve) {
                        _this.socket.once('close', function () {
                            _this.status = ConnectionStatus.DISCONNECTED;
                            _this.socket = undefined; // Clear reference to allow reconnection
                            resolve();
                        });
                        // Gracefully end the connection
                        _this.socket.end();
                        // Force close after timeout if graceful close doesn't work
                        setTimeout(function () {
                            if (_this.socket && !_this.socket.destroyed) {
                                _this.socket.destroy();
                            }
                        }, 1000);
                    })];
            });
        });
    };
    /**
     * Writes data to the Unix socket.
     *
     * @param {Buffer} data - Data to write
     * @returns {Promise<void>} Resolves when data is written
     * @throws {Error} If socket is not connected
     */
    UnixSocketConnection.prototype.write = function (data) {
        return __awaiter(this, void 0, void 0, function () {
            var _this = this;
            return __generator(this, function (_a) {
                if (!this.socket || this.status !== ConnectionStatus.CONNECTED) {
                    throw new Error("".concat(this.logPrefix, " Socket is not connected"));
                }
                return [2 /*return*/, new Promise(function (resolve, reject) {
                        _this.socket.write(data, function (err) {
                            if (err) {
                                (0, RNS_1.rnsLog)("".concat(_this.logPrefix, " Error writing to socket: ").concat(err.message), RNS_1.LogLevel.ERROR);
                                reject(err);
                            }
                            else {
                                resolve();
                            }
                        });
                    })];
            });
        });
    };
    return UnixSocketConnection;
}(PhysicalConnection));
exports.UnixSocketConnection = UnixSocketConnection;
/**
 * Bluetooth Low Energy physical connection implementation.
 *
 * **OPTIONAL**: Requires @stoprocent/noble package to be installed:
 * ```bash
 * npm install @stoprocent/noble
 * ```
 *
 * Connects to BLE devices (primarily RNode BLE-enabled devices) using
 * the Nordic UART Service (NUS) for data transfer.
 *
 * Connection methods:
 * - By device name: `ble://RNode-A1B2`
 * - By MAC address: `ble://00:11:22:33:44:55`
 * - Scan for any: `ble://` (connects to first compatible device)
 *
 * Platform requirements:
 * - Linux: BlueZ bluetooth stack
 * - macOS: Core Bluetooth (built-in)
 * - Windows: Windows 10+ with BLE support
 *
 * @example
 * const ble = new BLEConnection({
 *   name: 'RNode-A1B2',
 *   timeout: 5000
 * });
 *
 * ble.on('connect', () => console.log('BLE connected'));
 * ble.on('data', (data) => console.log('Received:', data));
 * await ble.open();
 * await ble.write(Buffer.from([0x01, 0x02, 0x03]));
 */
var BLEConnection = /** @class */ (function (_super) {
    __extends(BLEConnection, _super);
    /**
     * Creates a new BLE connection.
     *
     * @param {BLEConfig} config - BLE configuration
     */
    function BLEConnection(config) {
        var _a;
        var _this = _super.call(this) || this;
        _this.type = ConnectionType.BLE;
        _this.config = {
            name: config.name,
            address: config.address,
            timeout: (_a = config.timeout) !== null && _a !== void 0 ? _a : 5000
        };
        var target = _this.config.address || _this.config.name || 'any';
        _this.description = "BLE[".concat(target, "]");
        return _this;
    }
    /**
     * Opens BLE connection.
     * Can be called multiple times to reconnect after close().
     *
     * Scans for BLE devices matching the configured name/address and connects
     * to the Nordic UART Service (NUS). Sets up data notification handlers.
     *
     * @returns {Promise<void>} Resolves when connected and characteristics are ready
     * @throws {Error} If @stoprocent/noble is not installed
     * @throws {Error} If device not found within timeout
     * @throws {Error} If connection or service discovery fails
     */
    BLEConnection.prototype.open = function () {
        return __awaiter(this, void 0, void 0, function () {
            var _this = this;
            return __generator(this, function (_a) {
                switch (_a.label) {
                    case 0:
                        if (!noble) {
                            (0, RNS_1.rnsLog)("BLE connection requires @stoprocent/noble package. Install with: npm install @stoprocent/noble", RNS_1.LogLevel.ERROR);
                            throw new Error('BLE not available. Install @stoprocent/noble: npm install @stoprocent/noble');
                        }
                        if (this.status === ConnectionStatus.CONNECTED) {
                            (0, RNS_1.rnsLog)("BLE connection already established", RNS_1.LogLevel.WARNING);
                            return [2 /*return*/];
                        }
                        if (!this.peripheral) return [3 /*break*/, 3];
                        this.peripheral.removeAllListeners();
                        if (!(this.peripheral.state === 'connected')) return [3 /*break*/, 2];
                        return [4 /*yield*/, new Promise(function (resolve) {
                                _this.peripheral.once('disconnect', function () { return resolve(); });
                                _this.peripheral.disconnect();
                            })];
                    case 1:
                        _a.sent();
                        _a.label = 2;
                    case 2:
                        this.peripheral = undefined;
                        this.txCharacteristic = undefined;
                        this.rxCharacteristic = undefined;
                        _a.label = 3;
                    case 3:
                        this.status = ConnectionStatus.CONNECTING;
                        (0, RNS_1.rnsLog)("Opening BLE connection to ".concat(this.config.name || this.config.address || 'any device', "..."), RNS_1.LogLevel.VERBOSE);
                        return [2 /*return*/, new Promise(function (resolve, reject) {
                                var scanTimeout;
                                var isResolved = false;
                                var cleanup = function () {
                                    if (scanTimeout)
                                        clearTimeout(scanTimeout);
                                    noble.removeAllListeners('discover');
                                    noble.stopScanning();
                                };
                                var fail = function (err) {
                                    if (isResolved)
                                        return;
                                    isResolved = true;
                                    cleanup();
                                    _this.status = ConnectionStatus.ERROR;
                                    reject(err);
                                };
                                var succeed = function () {
                                    if (isResolved)
                                        return;
                                    isResolved = true;
                                    cleanup();
                                    resolve();
                                };
                                // Set up scan timeout
                                scanTimeout = setTimeout(function () {
                                    fail(new Error("BLE device scan timeout after ".concat(_this.config.timeout, "ms")));
                                }, _this.config.timeout);
                                // Wait for Bluetooth adapter to be ready
                                noble.on('stateChange', function (state) { return __awaiter(_this, void 0, void 0, function () {
                                    return __generator(this, function (_a) {
                                        if (state === 'poweredOn') {
                                            // Start scanning for devices
                                            noble.startScanning([], false);
                                        }
                                        else {
                                            fail(new Error("Bluetooth adapter not ready: ".concat(state)));
                                        }
                                        return [2 /*return*/];
                                    });
                                }); });
                                // Handle discovered devices
                                noble.on('discover', function (peripheral) { return __awaiter(_this, void 0, void 0, function () {
                                    var deviceName, deviceAddress, matches, characteristics, err_1;
                                    var _this = this;
                                    var _a;
                                    return __generator(this, function (_b) {
                                        switch (_b.label) {
                                            case 0:
                                                deviceName = (_a = peripheral.advertisement) === null || _a === void 0 ? void 0 : _a.localName;
                                                deviceAddress = peripheral.address;
                                                matches = !this.config.name && !this.config.address || // Any device
                                                    (this.config.name && deviceName === this.config.name) || // Match by name
                                                    (this.config.address && deviceAddress === this.config.address);
                                                if (!matches)
                                                    return [2 /*return*/];
                                                (0, RNS_1.rnsLog)("Found matching BLE device: ".concat(deviceName || deviceAddress), RNS_1.LogLevel.VERBOSE);
                                                _b.label = 1;
                                            case 1:
                                                _b.trys.push([1, 5, , 6]);
                                                // Stop scanning and connect
                                                noble.stopScanning();
                                                this.peripheral = peripheral;
                                                // Connect to peripheral
                                                return [4 /*yield*/, new Promise(function (res, rej) {
                                                        peripheral.connect(function (err) {
                                                            if (err)
                                                                rej(err);
                                                            else
                                                                res();
                                                        });
                                                    })];
                                            case 2:
                                                // Connect to peripheral
                                                _b.sent();
                                                (0, RNS_1.rnsLog)("Connected to BLE device", RNS_1.LogLevel.VERBOSE);
                                                return [4 /*yield*/, new Promise(function (res, rej) {
                                                        peripheral.discoverSomeServicesAndCharacteristics([BLEConnection.NUS_SERVICE_UUID], [BLEConnection.NUS_RX_CHAR_UUID, BLEConnection.NUS_TX_CHAR_UUID], function (err, services, chars) {
                                                            if (err)
                                                                rej(err);
                                                            else
                                                                res({ characteristics: chars });
                                                        });
                                                    })];
                                            case 3:
                                                characteristics = (_b.sent()).characteristics;
                                                // Find TX and RX characteristics
                                                this.txCharacteristic = characteristics.find(function (c) { return c.uuid === BLEConnection.NUS_TX_CHAR_UUID; });
                                                this.rxCharacteristic = characteristics.find(function (c) { return c.uuid === BLEConnection.NUS_RX_CHAR_UUID; });
                                                if (!this.txCharacteristic || !this.rxCharacteristic) {
                                                    throw new Error('Nordic UART Service characteristics not found');
                                                }
                                                // Subscribe to RX characteristic for incoming data
                                                return [4 /*yield*/, new Promise(function (res, rej) {
                                                        _this.rxCharacteristic.subscribe(function (err) {
                                                            if (err)
                                                                rej(err);
                                                            else
                                                                res();
                                                        });
                                                    })];
                                            case 4:
                                                // Subscribe to RX characteristic for incoming data
                                                _b.sent();
                                                // Set up data handler
                                                this.rxCharacteristic.on('data', function (data) {
                                                    _this.emit('data', data);
                                                });
                                                // Set up disconnect handler
                                                peripheral.on('disconnect', function () {
                                                    (0, RNS_1.rnsLog)("BLE device disconnected", RNS_1.LogLevel.VERBOSE);
                                                    _this.status = ConnectionStatus.DISCONNECTED;
                                                    _this.emit('disconnect');
                                                });
                                                this.status = ConnectionStatus.CONNECTED;
                                                (0, RNS_1.rnsLog)("BLE connection established with Nordic UART Service", RNS_1.LogLevel.VERBOSE);
                                                this.emit('connect');
                                                succeed();
                                                return [3 /*break*/, 6];
                                            case 5:
                                                err_1 = _b.sent();
                                                fail(err_1);
                                                return [3 /*break*/, 6];
                                            case 6: return [2 /*return*/];
                                        }
                                    });
                                }); });
                                // Check current adapter state
                                if (noble.state === 'poweredOn') {
                                    noble.startScanning([], false);
                                }
                            })];
                }
            });
        });
    };
    /**
     * Closes the BLE connection.
     * After calling close(), open() can be called again to reconnect.
     *
     * Disconnects from the peripheral device and cleans up resources.
     *
     * @returns {Promise<void>} Resolves when disconnected
     */
    BLEConnection.prototype.close = function () {
        return __awaiter(this, void 0, void 0, function () {
            var _this = this;
            return __generator(this, function (_a) {
                if (!this.peripheral || this.status === ConnectionStatus.DISCONNECTED) {
                    // Clear references even if already disconnected
                    this.peripheral = undefined;
                    this.txCharacteristic = undefined;
                    this.rxCharacteristic = undefined;
                    return [2 /*return*/];
                }
                // Check if already disconnected
                if (this.peripheral.state !== 'connected') {
                    this.status = ConnectionStatus.DISCONNECTED;
                    this.peripheral = undefined;
                    this.txCharacteristic = undefined;
                    this.rxCharacteristic = undefined;
                    return [2 /*return*/];
                }
                return [2 /*return*/, new Promise(function (resolve) {
                        _this.peripheral.once('disconnect', function () {
                            _this.status = ConnectionStatus.DISCONNECTED;
                            // Clear all references to allow reconnection
                            _this.peripheral = undefined;
                            _this.txCharacteristic = undefined;
                            _this.rxCharacteristic = undefined;
                            resolve();
                        });
                        _this.peripheral.disconnect();
                    })];
            });
        });
    };
    /**
     * Writes data to BLE connection.
     *
     * Writes data to the Nordic UART TX characteristic. Handles automatic
     * chunking if data exceeds MTU size.
     *
     * @param {Buffer} data - Data to write
     * @returns {Promise<void>} Resolves when data is written
     * @throws {Error} If not connected or write fails
     */
    BLEConnection.prototype.write = function (data) {
        return __awaiter(this, void 0, void 0, function () {
            var MTU_SIZE, _loop_1, offset;
            var _this = this;
            return __generator(this, function (_a) {
                switch (_a.label) {
                    case 0:
                        if (!this.txCharacteristic || this.status !== ConnectionStatus.CONNECTED) {
                            throw new Error('BLE not connected');
                        }
                        MTU_SIZE = 20;
                        _loop_1 = function (offset) {
                            var chunk;
                            return __generator(this, function (_b) {
                                switch (_b.label) {
                                    case 0:
                                        chunk = data.slice(offset, Math.min(offset + MTU_SIZE, data.length));
                                        return [4 /*yield*/, new Promise(function (resolve, reject) {
                                                _this.txCharacteristic.write(chunk, false, function (err) {
                                                    if (err) {
                                                        (0, RNS_1.rnsLog)("Error writing to BLE: ".concat(err.message), RNS_1.LogLevel.ERROR);
                                                        reject(err);
                                                    }
                                                    else {
                                                        resolve();
                                                    }
                                                });
                                            })];
                                    case 1:
                                        _b.sent();
                                        return [2 /*return*/];
                                }
                            });
                        };
                        offset = 0;
                        _a.label = 1;
                    case 1:
                        if (!(offset < data.length)) return [3 /*break*/, 4];
                        return [5 /*yield**/, _loop_1(offset)];
                    case 2:
                        _a.sent();
                        _a.label = 3;
                    case 3:
                        offset += MTU_SIZE;
                        return [3 /*break*/, 1];
                    case 4: return [2 /*return*/];
                }
            });
        });
    };
    /** Nordic UART Service UUID */
    BLEConnection.NUS_SERVICE_UUID = '6e400001b5a3f393e0a9e50e24dcca9e';
    /** Nordic UART RX characteristic UUID (device transmits, we receive) */
    BLEConnection.NUS_RX_CHAR_UUID = '6e400003b5a3f393e0a9e50e24dcca9e';
    /** Nordic UART TX characteristic UUID (we transmit, device receives) */
    BLEConnection.NUS_TX_CHAR_UUID = '6e400002b5a3f393e0a9e50e24dcca9e';
    return BLEConnection;
}(PhysicalConnection));
exports.BLEConnection = BLEConnection;
