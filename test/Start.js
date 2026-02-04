#!/usr/bin/env node
"use strict";
/**
 * Simple test program to start a Reticulum instance
 * Shuts down gracefully on Ctrl-C
 */
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
Object.defineProperty(exports, "__esModule", { value: true });
const Reticulum_1 = require("../src/Reticulum");
const RNS_1 = require("../src/RNS");
function main() {
    return __awaiter(this, void 0, void 0, function* () {
        console.log(`Starting Reticulum instance...`);
        try {
            // Create Reticulum instance with test config
            const reticulum = new Reticulum_1.Reticulum({
                configdir: "C:/Users/jvavruska/dev/@reticulum/reticulum-ts/tmp",
                alternateConfig: "test_config",
                loglevel: RNS_1.LogLevel.DEBUG,
            });
            console.log("Reticulum started successfully!");
            console.log("Press Ctrl-C to shutdown gracefully");
            // Keep the process running
            yield new Promise(() => { });
        }
        catch (error) {
            console.error("Failed to start Reticulum:", error);
            process.exit(1);
        }
    });
}
// Handle Ctrl-C gracefully
process.on("SIGINT", () => __awaiter(void 0, void 0, void 0, function* () {
    console.log("\nReceived SIGINT, shutting down...");
    yield Reticulum_1.Reticulum.exit(0);
}));
// Handle uncaught errors
process.on("uncaughtException", (error) => __awaiter(void 0, void 0, void 0, function* () {
    console.error("Uncaught exception:", error);
    yield Reticulum_1.Reticulum.exit(1);
}));
process.on("unhandledRejection", (reason, promise) => __awaiter(void 0, void 0, void 0, function* () {
    console.error("Unhandled rejection at:", promise, "reason:", reason);
    yield Reticulum_1.Reticulum.exit(1);
}));
main().catch((error) => __awaiter(void 0, void 0, void 0, function* () {
    console.error("Main error:", error);
    yield Reticulum_1.Reticulum.exit(1);
}));
//# sourceMappingURL=Start.js.map