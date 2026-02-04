#!/usr/bin/env node

/**
 * Simple test program to start a Reticulum instance
 * Shuts down gracefully on Ctrl-C
 */

import { Reticulum } from "../src/Reticulum";
import { LogLevel } from "../src/RNS";
import * as path from "path";

async function main() {
  console.log(`Starting Reticulum instance...`);
  
  try {
    // Create Reticulum instance with test config
    const reticulum = new Reticulum({
      configdir: "C:/Users/jvavruska/dev/@reticulum/reticulum-ts/tmp",
      alternateConfig: "test_config",
      loglevel: LogLevel.DEBUG,
    });

    console.log("Reticulum started successfully!");
    console.log("Press Ctrl-C to shutdown gracefully");

    // Keep the process running
    await new Promise(() => {});
    
  } catch (error) {
    console.error("Failed to start Reticulum:", error);
    process.exit(1);
  }
}

// Handle Ctrl-C gracefully
process.on("SIGINT", async () => {
  console.log("\nReceived SIGINT, shutting down...");
  await Reticulum.exit(0);
});

// Handle uncaught errors
process.on("uncaughtException", async (error) => {
  console.error("Uncaught exception:", error);
  await Reticulum.exit(1);
});

process.on("unhandledRejection", async (reason, promise) => {
  console.error("Unhandled rejection at:", promise, "reason:", reason);
  await Reticulum.exit(1);
});

main().catch(async (error) => {
  console.error("Main error:", error);
  await Reticulum.exit(1);
});
