"use strict";
/**
 * Test script to start Reticulum with test config and shut down after 20 seconds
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
const path = require("path");
function main() {
    return __awaiter(this, void 0, void 0, function* () {
        const configDir = path.join(__dirname, 'tmp');
        console.log('Starting Reticulum with test config...');
        console.log('Config directory:', configDir);
        try {
            // Start Reticulum with test config
            const reticulum = new Reticulum_1.Reticulum({ configdir: configDir, alternateConfig: 'test_config' });
            console.log('Reticulum started successfully');
            // Wait for interfaces to initialize (setImmediate in constructor)
            console.log('Waiting for interfaces to initialize...');
            yield new Promise(resolve => setTimeout(resolve, 5000));
            console.log('Reticulum is running...');
            // Wait for 15 more seconds (total 20 seconds)
            console.log('Running for 15 more seconds...');
            yield new Promise(resolve => setTimeout(resolve, 15000));
            // Shut down
            console.log('\nShutting down Reticulum...');
            yield Reticulum_1.Reticulum.exitHandler();
            console.log('Reticulum shut down successfully');
        }
        catch (error) {
            console.error('Error:', error);
            yield Reticulum_1.Reticulum.exitHandler();
            process.exit(1);
        }
    });
}
main();
//# sourceMappingURL=test_reticulum_startup.js.map