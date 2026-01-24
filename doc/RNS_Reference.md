# RNS Module - API Reference

## Table of Contents
1. [Quick Start](#quick-start)
2. [Overview](#overview)
3. [Enumerations](#enumerations)
4. [Logging API](#logging-api)
5. [Formatting API](#formatting-api)
6. [Platform Detection API](#platform-detection-api)
7. [Timing API](#timing-api)
8. [Process Control API](#process-control-api)
9. [Profiler API](#profiler-api)
10. [Configuration](#configuration)
11. [Usage Examples](#usage-examples)
12. [Integration Guide](#integration-guide)
13. [Best Practices](#best-practices)
14. [Troubleshooting](#troubleshooting)
15. [Migration Notes](#migration-notes)
16. [See Also](#see-also)

---

## Quick Start

```typescript
import * as RNS from './RNS';

// Set log level
RNS.setLoglevel(RNS.LogLevel.DEBUG);

// Log messages
RNS.rnsLog("Application started", RNS.LogLevel.INFO);

// Format data
const size = RNS.prettySize(1500000);  // "1.50 MB"
const hex = RNS.hexrep([0xAB, 0xCD, 0xEF]);  // "ab:cd:ef"

// Platform detection
if (RNS.isWindows()) {
    RNS.rnsLog("Running on Windows", RNS.LogLevel.DEBUG);
}

// Async sleep
await RNS.sleep(2.5);  // Sleep 2.5 seconds

// Profile performance
const profiler = RNS.profile("myOperation");
await profiler.profile(async () => {
    // Code to profile
    await performExpensiveOperation();
});

if (RNS.Profiler.ran()) {
    RNS.Profiler.results();  // Print statistics
}
```

---

## Overview

### Purpose

The RNS module provides the foundational utility layer for Reticulum-TS, offering:
- **Unified Logging**: Multi-destination logging with level filtering
- **Data Formatting**: Human-readable representations of binary data, sizes, times, etc.
- **Platform Abstraction**: Cross-platform OS detection and utilities
- **Performance Tools**: Profiling framework for optimization
- **Process Management**: Clean shutdown and exit handling

### Design Philosophy

- **Zero Dependencies**: Minimal external dependencies (only built-in Node.js modules)
- **Shared Utilities**: Common functions used across all Reticulum modules
- **Flexible Logging**: Multiple output destinations with configurable formatting
- **Type Safety**: Full TypeScript typing for all APIs
- **Cross-Platform**: Works on Windows, macOS, Linux, and Android

### Architecture

```
┌─────────────────────────────────────────────────────────┐
│                    Application Layer                     │
├─────────────────────────────────────────────────────────┤
│  Reticulum Modules (Transport, Link, Packet, Resource)  │
├─────────────────────────────────────────────────────────┤
│                      RNS Utilities                       │
│  ┌──────────┬──────────┬──────────┬──────────┬────────┐ │
│  │ Logging  │ Format   │ Platform │  Timing  │ Profile│ │
│  │ System   │ Utils    │ Detect   │  Utils   │   r    │ │
│  └──────────┴──────────┴──────────┴──────────┴────────┘ │
├─────────────────────────────────────────────────────────┤
│        Node.js Runtime (fs, crypto, process)            │
└─────────────────────────────────────────────────────────┘
```

---

## Enumerations

### LogLevel

Defines logging severity levels used for filtering log messages.

```typescript
enum LogLevel {
  NONE = -1,      // No logging
  CRITICAL = 0,   // Critical errors requiring immediate attention
  ERROR = 1,      // Error conditions
  WARNING = 2,    // Warning messages
  NOTICE = 3,     // Significant events
  INFO = 4,       // Informational messages (default)
  VERBOSE = 5,    // Detailed information
  DEBUG = 6,      // Debug-level messages
  EXTREME = 7     // Extremely verbose output
}
```

**Usage**:
- Set minimum level with `setLoglevel(level)`
- Messages at or below configured level are displayed
- Example: If level is INFO (4), NOTICE, WARNING, ERROR, and CRITICAL are also shown

### LogDestination

Specifies where log messages are sent.

```typescript
enum LogDestination {
  LOG_STDOUT = 0x91,    // Console output (default)
  LOG_FILE = 0x92,      // File on disk
  LOG_CALLBACK = 0x93   // Custom callback function
}
```

**Usage**:
- Set destination: `RNS.logdest = RNS.LogDestination.LOG_FILE`
- Configure file: `RNS.logfile = '/path/to/reticulum.log'`
- Set callback: `RNS.logcall = (msg) => myLogger(msg)`

---

## Logging API

### Core Functions

#### `setLoglevel(level: number): void`

Set the minimum log level for message filtering.

**Parameters**:
- `level`: LogLevel value (-1 to 7)

**Example**:
```typescript
RNS.setLoglevel(RNS.LogLevel.DEBUG);  // Show debug and above
RNS.setLoglevel(RNS.LogLevel.NONE);   // Disable all logging
```

#### `getLoglevel(): number`

Get the current log level.

**Returns**: Current LogLevel value

**Example**:
```typescript
const currentLevel = RNS.getLoglevel();
if (currentLevel >= RNS.LogLevel.DEBUG) {
    // Debug logging is enabled
}
```

#### `rnsLog(msg: string, level?: LogLevel, overrideDestination?: boolean, pt?: boolean): void`

Main logging function with level filtering and multi-destination support.

**Parameters**:
- `msg`: Message string to log
- `level`: Severity level (default: NOTICE)
- `overrideDestination`: Force console output regardless of destination (default: false)
- `pt`: Use precise timestamp format (millisecond precision) (default: false)

**Behavior**:
- Messages filtered by current log level
- Timestamps automatically prepended
- File logging with automatic rotation at LOG_MAXSIZE (5 MB)
- Callback logging with exception handling

**Example**:
```typescript
RNS.rnsLog("System initialized", RNS.LogLevel.INFO);
RNS.rnsLog("Debug info", RNS.LogLevel.DEBUG, false, true);  // Precise timestamp
RNS.rnsLog("Critical failure!", RNS.LogLevel.CRITICAL, true);  // Force console
```

#### `loglevelname(level: LogLevel): string`

Convert LogLevel enum to formatted display string.

**Parameters**:
- `level`: LogLevel enum value

**Returns**: Formatted string (e.g., "[Info]    ", "[Error]   ")

**Example**:
```typescript
const name = RNS.loglevelname(RNS.LogLevel.WARNING);  // "[Warning] "
```

#### `traceException(e: Error): void`

Log exception with message and stack trace at ERROR level.

**Parameters**:
- `e`: Error object to log

**Example**:
```typescript
try {
    // Some operation
    riskyOperation();
} catch (e) {
    RNS.traceException(e as Error);
}
```

### Log Formatting

**Timestamp Formats**:
- **Standard**: `[2026-01-23 14:35:22] [Info] Message`
- **Compact**: `[2026-01-23 14:35:22] Message` (set `RNS.compact_log_fmt = true`)
- **Precise**: `[14:35:22.345] [Info] Message` (use `pt=true` parameter)

**File Rotation**:
- When log file exceeds LOG_MAXSIZE (5 MB), it's rotated
- Current file renamed to `filename.log.1`
- Previous `.log.1` file is deleted
- New log file created

---

## Formatting API

### Hex Representation

#### `hexrep(data: number | number[] | Uint8Array, delimit?: boolean): string`

Convert bytes to hexadecimal string representation.

**Parameters**:
- `data`: Single byte, array, or Uint8Array
- `delimit`: Include colons between bytes (default: true)

**Returns**: Hex string

**Examples**:
```typescript
RNS.hexrep(0xFF);                    // "ff"
RNS.hexrep([0xAB, 0xCD, 0xEF]);     // "ab:cd:ef"
RNS.hexrep([0xAB, 0xCD], false);    // "abcd"

const buf = new Uint8Array([0x12, 0x34, 0x56]);
RNS.hexrep(buf);                     // "12:34:56"
```

#### `prettyHexrep(data: number[] | Uint8Array): string`

Format bytes with angle brackets (common for identity/hash display).

**Parameters**:
- `data`: Byte array or Uint8Array

**Returns**: Hex string wrapped in `<>` with no delimiters

**Examples**:
```typescript
RNS.prettyHexrep([0xAB, 0xCD]);     // "<abcd>"
const hash = new Uint8Array([0x12, 0x34, 0x56, 0x78]);
RNS.prettyHexrep(hash);              // "<12345678>"
```

### Size and Speed

#### `prettySize(num: number, suffix?: string): string`

Format byte count as human-readable size.

**Parameters**:
- `num`: Number of bytes (or bits if suffix='b')
- `suffix`: Unit suffix (default: 'B' for bytes, can use 'b' for bits)

**Returns**: Formatted string with appropriate SI prefix

**Examples**:
```typescript
RNS.prettySize(1500);                // "1.50 KB"
RNS.prettySize(1500000);             // "1.50 MB"
RNS.prettySize(1500000000);          // "1.50 GB"
RNS.prettySize(100);                 // "100 B"
RNS.prettySize(1024, 'b');           // "8.19 Kb" (bits)
```

#### `prettySpeed(num: number, suffix?: string): string`

Format transfer rate as human-readable speed (bits per second).

**Parameters**:
- `num`: Speed in bits per second (or bytes/sec if used with prettySize)
- `suffix`: Unit suffix (default: 'b')

**Returns**: Formatted string with "ps" (per second) appended

**Examples**:
```typescript
RNS.prettySpeed(1500000);            // "187.50 Kbps"
RNS.prettySpeed(10000000);           // "1.25 Mbps"
RNS.prettySpeed(125000000);          // "15.62 Mbps"
```

### Time Formatting

#### `prettyTime(time: number, verbose?: boolean, compact?: boolean): string`

Format duration in seconds as human-readable time.

**Parameters**:
- `time`: Duration in seconds (can be negative)
- `verbose`: Use full words like "days" instead of "d" (default: false)
- `compact`: Limit to 2 most significant units (default: false)

**Returns**: Formatted time string

**Examples**:
```typescript
RNS.prettyTime(90);                         // "1m 30s"
RNS.prettyTime(3665);                       // "1h 1m 5s"
RNS.prettyTime(3665, true);                 // "1 hour 1 minute 5 seconds"
RNS.prettyTime(90000);                      // "1d 1h 0m 0s"
RNS.prettyTime(90000, false, true);         // "1d 1h"
RNS.prettyTime(-120);                       // "-2m 0s"
```

#### `prettyShortTime(time: number, verbose?: boolean, compact?: boolean): string`

Format sub-second duration in microseconds as human-readable time.

**Parameters**:
- `time`: Duration in microseconds (×10⁶)
- `verbose`: Use full words (default: false)
- `compact`: Limit to 2 most significant units (default: false)

**Returns**: Formatted time string

**Examples**:
```typescript
RNS.prettyShortTime(0.001);                 // "1ms"
RNS.prettyShortTime(0.000001);              // "1µs"
RNS.prettyShortTime(1.5);                   // "1s 500ms"
RNS.prettyShortTime(1.5, false, true);      // "1s 500ms" (compact shows 2)
RNS.prettyShortTime(0.001234, true);        // "1 millisecond 234 microseconds"
```

#### `timestampStr(timeS: number): string`

Convert Unix timestamp to locale date string.

**Parameters**:
- `timeS`: Unix timestamp in seconds

**Returns**: Formatted date/time string

**Example**:
```typescript
const now = Date.now() / 1000;
RNS.timestampStr(now);  // "1/23/2026, 2:35:22 PM" (locale-dependent)
```

#### `preciseTimestampStr(timeS: number): string`

Convert Unix timestamp to ISO time string with milliseconds (HH:MM:SS.mmm).

**Parameters**:
- `timeS`: Unix timestamp in seconds

**Returns**: Precise time string

**Example**:
```typescript
const now = Date.now() / 1000;
RNS.preciseTimestampStr(now);  // "14:35:22.345"
```

### Frequency and Distance

#### `prettyFrequency(hz: number, suffix?: string): string`

Format frequency with SI prefixes (μHz to YHz).

**Parameters**:
- `hz`: Frequency in Hz (×10⁶)
- `suffix`: Unit suffix (default: "Hz")

**Returns**: Formatted frequency string

**Examples**:
```typescript
RNS.prettyFrequency(0.433);         // "433.00 MHz"
RNS.prettyFrequency(0.000001);      // "1.00 μHz"
RNS.prettyFrequency(2.4);           // "2.40 GHz"
```

#### `prettyDistance(m: number, suffix?: string): string`

Format distance with SI prefixes (μm to Km).

**Parameters**:
- `m`: Distance in meters (×10⁶)
- `suffix`: Unit suffix (default: "m")

**Returns**: Formatted distance string

**Examples**:
```typescript
RNS.prettyDistance(0.001);          // "1.00 mm"
RNS.prettyDistance(0.01);           // "1.00 cm"
RNS.prettyDistance(1.5);            // "1.50 m"
RNS.prettyDistance(1500);           // "1.50 Km"
```

---

## Platform Detection API

### OS Detection Functions

#### `hostOS(): string`

Get the current platform identifier.

**Returns**: Platform string ('win32', 'darwin', 'linux', 'android', etc.)

**Example**:
```typescript
const os = RNS.hostOS();
console.log(`Running on: ${os}`);
```

#### `isWindows(): boolean`

Check if running on Windows.

**Returns**: true if platform is Windows

**Example**:
```typescript
if (RNS.isWindows()) {
    // Windows-specific code
    const path = 'C:\\Program Files\\...';
}
```

#### `isDarwin(): boolean`

Check if running on macOS.

**Returns**: true if platform is macOS/Darwin

**Example**:
```typescript
if (RNS.isDarwin()) {
    // macOS-specific code
    const path = '/Applications/...';
}
```

#### `isLinux(): boolean`

Check if running on Linux.

**Returns**: true if platform is Linux

**Example**:
```typescript
if (RNS.isLinux()) {
    // Linux-specific code
    const path = '/usr/local/...';
}
```

#### `isAndroid(): boolean`

Check if running on Android (via Termux or Node.js Mobile).

**Returns**: true if platform is Android

**Example**:
```typescript
if (RNS.isAndroid()) {
    // Android-specific code
    const storage = '/sdcard/...';
}
```

---

## Timing API

#### `sleep(seconds: number): Promise<void>`

Async sleep utility for pausing execution.

**Parameters**:
- `seconds`: Duration to sleep (can be fractional)

**Returns**: Promise that resolves after specified time

**Examples**:
```typescript
await RNS.sleep(2);       // Sleep 2 seconds
await RNS.sleep(0.5);     // Sleep 500 milliseconds

// Use in loops
for (let i = 0; i < 5; i++) {
    console.log(`Iteration ${i}`);
    await RNS.sleep(1);
}
```

---

## Process Control API

#### `panic(): void`

Emergency exit with code 255 (no cleanup).

**Usage**: Reserved for unrecoverable errors where immediate termination is required.

**Example**:
```typescript
if (criticalSystemFailure) {
    RNS.rnsLog("CRITICAL: System failure, emergency exit", RNS.LogLevel.CRITICAL);
    RNS.panic();  // Exit immediately with code 255
}
```

### Utility Functions

#### `rand(): number`

Get random number between 0 and 1.

**Returns**: Random float [0, 1)

**Example**:
```typescript
const r = RNS.rand();
if (r < 0.5) {
    // 50% probability
}
```

**Note**: Simple alias for `Math.random()`, provided for API consistency.

#### `version(): string`

Get Reticulum-TS version string.

**Returns**: Version string (e.g., "0.1.0")

**Example**:
```typescript
const ver = RNS.version();
console.log(`Reticulum-TS version: ${ver}`);
```

---

## Profiler API

Performance profiling utility for measuring execution time with statistical analysis.

**Note**: This implementation is optimized for Node.js's single-threaded event loop. Unlike the Python version which tracks multiple threads, this version assumes all operations run in the same execution context.

### Profiler Class

Performance profiling with automatic timing, hierarchical profiling support, and statistical analysis (mean, median, standard deviation).

#### `static getProfiler(tag: string, superTag?: string): Profiler`

Get or create a profiler instance.

**Parameters**:
- `tag`: Identifier for this profiler (required)
- `superTag`: Parent profiler tag for hierarchical profiling (optional)

**Returns**: Profiler instance

**Example**:
```typescript
const profiler = RNS.Profiler.getProfiler("dataProcessing");
const subProfiler = RNS.Profiler.getProfiler("compression", "dataProcessing");
```

#### `profile<T>(fn: () => T | Promise<T>): Promise<T>`

Profile a code block automatically. Handles both sync and async functions.

**Parameters**:
- `fn`: Function to profile (can be sync or async)

**Returns**: Promise resolving to the function's return value

**Example**:
```typescript
const profiler = RNS.Profiler.getProfiler("myOperation");

// Profile async operation
const result = await profiler.profile(async () => {
    await someAsyncOperation();
    return processData();
});

// Profile sync operation
const data = await profiler.profile(() => {
    return expensiveCalculation();
});
```

#### `pause(pauseStarted?: number): void`

Pause profiling temporarily (e.g., during I/O waits that shouldn't be counted).

**Parameters**:
- `pauseStarted`: Optional timestamp when pause started

**Example**:
```typescript
const prof = RNS.Profiler.getProfiler("processing");
await prof.profile(async () => {
    // Processing phase 1
    processDataPhase1();
    
    // Pause during network I/O
    prof.pause();
    await fetchFromNetwork();
    prof.resume();
    
    // Processing phase 2
    processDataPhase2();
});
```

#### `resume(): void`

Resume profiling after pause.

#### `static ran(): boolean`

Check if any profiler has run.

**Returns**: true if profiling has occurred

**Example**:
```typescript
if (RNS.Profiler.ran()) {
    console.log("Profiling data available");
    RNS.Profiler.results();
}
```

#### `static results(): void`

Print profiling results with statistics (mean, median, standard deviation, total time).

**Output Format**:
```
Profiler results:

  operationName
    Samples  : 100
    Mean     : 125.45 ms
    Median   : 120.30 ms
    St.dev.  : 15.20 ms
    Total    : 12.55 s
```

**Example**:
```typescript
// After profiling operations
RNS.Profiler.results();
```

### Convenience Function

#### `profile(tag: string, superTag?: string): Profiler`

Alias for `Profiler.getProfiler()`.

**Example**:
```typescript
const prof = RNS.profile("myOperation");
await prof.profile(async () => {
    // Code to profile
});
```

### When to Use the Profiler

#### Accuracy and Reliability

The Profiler gives **accurate wall-clock measurements** using high-resolution `performance.now()`:

**What it measures**:
- Total elapsed time from the application's perspective
- Includes CPU time + async wait time (unless using `pause()`)
- Multiple samples enable statistical analysis (mean, median, standard deviation)

**Why it works in Node.js**:
```typescript
// Accurately measures total time including async operations
await profiler.profile(async () => {
    const data = loadFromDisk();        // ~10ms
    await processAsync(data);           // ~50ms (CPU + I/O)
    await saveToDatabase(result);       // ~30ms (network)
});
// Result: ~90ms total - what matters for your application
```

**Using pause() for CPU-only timing**:
```typescript
await profiler.profile(async () => {
    computeHeavy();  // Count this
    
    profiler.pause();
    await fetch("https://api.example.com");  // Don't count network latency
    profiler.resume();
    
    processResults();  // Count this
});
```

#### Primary Use Case: Development

**Finding bottlenecks during development**:
```typescript
const mainProf = RNS.profile("requestHandler");
const dbProf = RNS.profile("databaseOps", "requestHandler");
const apiProf = RNS.profile("externalAPI", "requestHandler");

for (let i = 0; i < 100; i++) {
    await mainProf.profile(async () => {
        await dbProf.profile(() => queryDatabase());
        await apiProf.profile(() => callExternalAPI());
    });
}

RNS.Profiler.results();
/* Shows which parts are slow:
  requestHandler: 250ms average
    databaseOps: 180ms average  <- bottleneck!
    externalAPI: 50ms average
*/
```

**Benchmarking implementations**:
```typescript
async function compareImplementations() {
    const implA = RNS.profile("implementationA");
    const implB = RNS.profile("implementationB");
    
    for (let i = 0; i < 1000; i++) {
        await implA.profile(() => methodA(data));
        await implB.profile(() => methodB(data));
    }
    
    RNS.Profiler.results();  // Compare performance
}
```

#### Production Usage (Conditional)

**Feature flag pattern** (recommended):
```typescript
// config.ts
export const PROFILING_ENABLED = 
    process.env.NODE_ENV === 'development' ||
    process.env.ENABLE_PROFILING === 'true';

// usage.ts
async function handleRequest(req: Request) {
    if (PROFILING_ENABLED) {
        const prof = RNS.profile("handleRequest");
        return await prof.profile(() => processRequest(req));
    }
    return await processRequest(req);
}

// Print on exit (dev only)
if (PROFILING_ENABLED) {
    process.on('SIGINT', () => {
        if (RNS.Profiler.ran()) {
            RNS.Profiler.results();
        }
        process.exit(0);
    });
}
```

**Safe production monitoring wrapper**:
```typescript
class PerformanceMonitor {
    private static enabled = process.env.PROFILE_PRODUCTION === 'true';
    
    static async measure<T>(name: string, fn: () => Promise<T>): Promise<T> {
        if (this.enabled) {
            const prof = RNS.profile(name);
            return await prof.profile(fn);
        }
        return await fn();
    }
    
    static dumpResults() {
        if (this.enabled && RNS.Profiler.ran()) {
            // Send to logging service instead of console
            console.log("\n=== Performance Profile ===");
            RNS.Profiler.results();
        }
    }
}

// Use in application
await PerformanceMonitor.measure("criticalPath", async () => {
    return await doWork();
});
```

#### When NOT to Use

❌ **Not suitable for**:
- Always-on production monitoring (use APM tools: New Relic, DataDog, etc.)
- High-frequency operations in tight loops (overhead accumulates)
- Security-critical code (timing information could leak sensitive data)

#### Overhead Considerations

**Minimal when inactive**:
- Zero overhead if `profile()` is never called
- Static Maps remain empty, no timers running

**Small overhead when active**:
- Each `profile()` call adds:
  - 2× `performance.now()` calls (~microseconds each)
  - Array push operation
  - Map lookups
- Negligible for most use cases
- Adds up in tight loops (1000s of iterations)

**Recommendation**: Use feature flags to disable in production unless debugging.

---

## Configuration

### Global Variables

#### Log Configuration

```typescript
// Log level (get/set with functions)
RNS.setLoglevel(RNS.LogLevel.INFO);
const level = RNS.getLoglevel();

// Log destination
RNS.logdest = RNS.LogDestination.LOG_FILE;

// File logging
RNS.logfile = '/var/log/reticulum/reticulum.log';

// Callback logging
RNS.logcall = (msg: string) => {
    myCustomLogger.write(msg);
};

// Compact formatting
RNS.compact_log_fmt = true;  // Omit log level from format
```

#### Constants

```typescript
// Maximum log file size before rotation (5 MB)
RNS.LOG_MAXSIZE = 5 * 1024 * 1024;

// Version string
RNS.__version__ = "0.1.0";
```

### Legacy Compatibility

```typescript
// Backward-compatible log level access
RNS.loglevel.value = RNS.LogLevel.DEBUG;
const level = RNS.loglevel.value;
```

---

## Usage Examples

### Example 1: Basic Logging Setup

```typescript
import * as RNS from './RNS';

// Configure logging
RNS.setLoglevel(RNS.LogLevel.DEBUG);
RNS.logdest = RNS.LogDestination.LOG_STDOUT;

// Log at various levels
RNS.rnsLog("Application starting", RNS.LogLevel.INFO);
RNS.rnsLog("Debug: Connection established", RNS.LogLevel.DEBUG);
RNS.rnsLog("Warning: Low memory", RNS.LogLevel.WARNING);

try {
    riskyOperation();
} catch (e) {
    RNS.traceException(e as Error);
}
```

### Example 2: File Logging with Rotation

```typescript
import * as RNS from './RNS';
import * as path from 'path';

// Configure file logging
RNS.logdest = RNS.LogDestination.LOG_FILE;
RNS.logfile = path.join(__dirname, 'logs', 'app.log');
RNS.setLoglevel(RNS.LogLevel.INFO);

// Ensure log directory exists
import * as fs from 'fs';
fs.mkdirSync(path.dirname(RNS.logfile), { recursive: true });

// Log messages - automatically rotates at 5 MB
for (let i = 0; i < 10000; i++) {
    RNS.rnsLog(`Processing item ${i}`, RNS.LogLevel.INFO);
}

// app.log grows to 5 MB, then rotates to app.log.1
```

### Example 3: Custom Logging Callback

```typescript
import * as RNS from './RNS';

interface LogEntry {
    timestamp: Date;
    level: string;
    message: string;
}

const logBuffer: LogEntry[] = [];

// Custom callback for log processing
RNS.logdest = RNS.LogDestination.LOG_CALLBACK;
RNS.logcall = (msg: string) => {
    // Parse log message
    const entry: LogEntry = {
        timestamp: new Date(),
        level: msg.match(/\[(.*?)\]/)?.[1] || 'UNKNOWN',
        message: msg
    };
    
    logBuffer.push(entry);
    
    // Send to remote logging service
    if (logBuffer.length >= 100) {
        flushLogsToRemote(logBuffer.splice(0, 100));
    }
};

RNS.setLoglevel(RNS.LogLevel.INFO);
RNS.rnsLog("Event occurred", RNS.LogLevel.INFO);

async function flushLogsToRemote(entries: LogEntry[]) {
    // Upload logs to remote service
}
```

### Example 4: Progress Display with Formatting

```typescript
import * as RNS from './RNS';

interface TransferProgress {
    bytesTransferred: number;
    totalBytes: number;
    startTime: number;
    currentTime: number;
}

function displayProgress(progress: TransferProgress): void {
    const { bytesTransferred, totalBytes, startTime, currentTime } = progress;
    
    const percentage = (bytesTransferred / totalBytes * 100).toFixed(1);
    const size = RNS.prettySize(bytesTransferred);
    const total = RNS.prettySize(totalBytes);
    
    const elapsed = currentTime - startTime;
    const speed = bytesTransferred / elapsed;
    const speedStr = RNS.prettySpeed(speed * 8);  // Convert to bits/sec
    
    const remaining = (totalBytes - bytesTransferred) / speed;
    const eta = RNS.prettyTime(remaining, false, true);
    
    RNS.rnsLog(
        `Transfer: ${percentage}% (${size} / ${total}) @ ${speedStr} - ETA: ${eta}`,
        RNS.LogLevel.INFO
    );
}

// Usage
const progress: TransferProgress = {
    bytesTransferred: 750000,
    totalBytes: 1500000,
    startTime: Date.now() / 1000 - 30,  // Started 30 seconds ago
    currentTime: Date.now() / 1000
};

displayProgress(progress);
// Logs: "Transfer: 50.0% (750.00 KB / 1.50 MB) @ 200.00 Kbps - ETA: 30s"
```

### Example 5: Platform-Specific Configuration

```typescript
import * as RNS from './RNS';
import * as path from 'path';

function getConfigPath(): string {
    if (RNS.isWindows()) {
        return path.join(process.env.APPDATA || '', 'Reticulum', 'config');
    } else if (RNS.isDarwin()) {
        return path.join(process.env.HOME || '', 'Library', 'Application Support', 'Reticulum', 'config');
    } else if (RNS.isAndroid()) {
        return '/data/data/com.reticulum/config';
    } else {  // Linux and others
        return path.join(process.env.HOME || '', '.reticulum', 'config');
    }
}

function getLogPath(): string {
    if (RNS.isWindows()) {
        return path.join(process.env.APPDATA || '', 'Reticulum', 'logs', 'reticulum.log');
    } else if (RNS.isDarwin()) {
        return path.join(process.env.HOME || '', 'Library', 'Logs', 'Reticulum', 'reticulum.log');
    } else {
        return '/var/log/reticulum/reticulum.log';
    }
}

// Configure based on platform
RNS.logdest = RNS.LogDestination.LOG_FILE;
RNS.logfile = getLogPath();

RNS.rnsLog(`Platform: ${RNS.hostOS()}`, RNS.LogLevel.INFO);
RNS.rnsLog(`Config path: ${getConfigPath()}`, RNS.LogLevel.INFO);
```

### Example 6: Hex Formatting for Debugging

```typescript
import * as RNS from './RNS';

// Display packet data
function debugPacket(header: Uint8Array, hash: Uint8Array, data: Uint8Array): void {
    RNS.rnsLog(`Packet header: ${RNS.hexrep(header)}`, RNS.LogLevel.DEBUG);
    RNS.rnsLog(`Packet hash: ${RNS.prettyHexrep(hash)}`, RNS.LogLevel.DEBUG);
    RNS.rnsLog(`Data (truncated): ${RNS.hexrep(data.slice(0, 16))}...`, RNS.LogLevel.DEBUG);
}

// Display identity
function debugIdentity(publicKey: Uint8Array, hash: Uint8Array): void {
    RNS.rnsLog(`Identity public key: ${RNS.hexrep(publicKey, false)}`, RNS.LogLevel.DEBUG);
    RNS.rnsLog(`Identity hash: ${RNS.prettyHexrep(hash)}`, RNS.LogLevel.INFO);
}

// Usage
const header = new Uint8Array([0xAB, 0xCD, 0xEF, 0x01]);
const hash = new Uint8Array([0x12, 0x34, 0x56, 0x78]);
const data = new Uint8Array(100).fill(0x42);

debugPacket(header, hash, data);
// Logs:
// "Packet header: ab:cd:ef:01"
// "Packet hash: <12345678>"
// "Data (truncated): 42:42:42:42:42:42:42:42:42:42:42:42:42:42:42:42..."
```

### Example 7: Performance Profiling

```typescript
import * as RNS from './RNS';

async function performDataProcessing(): Promise<void> {
    const mainProf = RNS.profile("dataProcessing");
    const loadProf = RNS.profile("dataLoading", "dataProcessing");
    const processProf = RNS.profile("processing", "dataProcessing");
    const saveProf = RNS.profile("dataSaving", "dataProcessing");
    
    await mainProf.profile(async () => {
        // Load data
        await loadProf.profile(async () => {
            await loadDataFromDisk();
        });
        
        // Process data (with pause during network I/O)
        await processProf.profile(async () => {
            processDataPhase1();
            
            // Pause during network fetch (don't count network time)
            processProf.pause();
            await fetchMetadataFromNetwork();
            processProf.resume();
            
            processDataPhase2();
        });
        
        // Save results
        await saveProf.profile(async () => {
            await saveResultsToDisk();
        });
    });
}

async function loadDataFromDisk(): Promise<void> {
    await RNS.sleep(0.1);  // Simulate disk I/O
}

function processDataPhase1(): void {
    // CPU-intensive processing
    for (let i = 0; i < 1000000; i++) { /* work */ }
}

async function fetchMetadataFromNetwork(): Promise<void> {
    await RNS.sleep(0.05);  // Network I/O (excluded from processing time)
}

function processDataPhase2(): void {
    // More CPU-intensive processing
    for (let i = 0; i < 1000000; i++) { /* work */ }
}

async function saveResultsToDisk(): Promise<void> {
    await RNS.sleep(0.08);  // Simulate disk write
}

// Run multiple iterations
async function runBenchmark(): Promise<void> {
    for (let i = 0; i < 10; i++) {
        await performDataProcessing();
    }
    
    // Print statistics
    if (RNS.Profiler.ran()) {
        RNS.Profiler.results();
    }
}

runBenchmark();

/* Output:
Profiler results:

  dataProcessing
    Samples  : 10
    Mean     : 250.30 ms
    Median   : 248.50 ms
    St.dev.  : 5.20 ms
    Total    : 2.50 s

    dataLoading
      Samples  : 10
      Mean     : 100.20 ms
      Median   : 100.15 ms
      St.dev.  : 0.50 ms
      Total    : 1.00 s

    processing
      Samples  : 10
      Mean     : 70.10 ms
      Median   : 69.80 ms
      St.dev.  : 2.10 ms
      Total    : 701.00 ms

    dataSaving
      Samples  : 10
      Mean     : 80.00 ms
      Median   : 79.95 ms
      St.dev.  : 0.30 ms
      Total    : 800.00 ms
*/
```

### Example 8: Process Exit with Panic

```typescript
import * as RNS from './RNS';

class Application {
    private healthOk: boolean = true;
    
    async checkHealth(): Promise<void> {
        try {
            // Perform health checks
            await this.verifyDatabase();
            await this.verifyCriticalResources();
        } catch (e) {
            RNS.rnsLog("Critical health check failure", RNS.LogLevel.CRITICAL);
            RNS.traceException(e as Error);
            this.healthOk = false;
        }
    }
    
    async run(): Promise<void> {
        while (this.healthOk) {
            await this.checkHealth();
            
            if (!this.healthOk) {
                RNS.rnsLog("Unrecoverable error, emergency shutdown", RNS.LogLevel.CRITICAL);
                RNS.panic();  // Exit immediately with code 255
            }
            
            // Process work...
            await RNS.sleep(1);
        }
    }
    
    private async verifyDatabase(): Promise<void> {
        // Database health check
    }
    
    private async verifyCriticalResources(): Promise<void> {
        // Resource health check
    }
}

// Usage
const app = new Application();
await app.run();
```

---

## Integration Guide

### Transport Layer Integration

The Transport layer uses RNS logging extensively for packet routing diagnostics:

```typescript
import * as RNS from './RNS';

class Transport {
    private handlePacket(packet: Packet): void {
        RNS.rnsLog(
            `Received packet ${RNS.prettyHexrep(packet.getPacketHash())}`,
            RNS.LogLevel.DEBUG
        );
        
        // Packet processing...
    }
}
```

### Resource Transfer Integration

Resource transfers use formatting utilities for progress displays:

```typescript
import * as RNS from './RNS';

class Resource {
    private logProgress(): void {
        const progress = this.getProgress();
        const size = RNS.prettySize(this.transferSize);
        const speed = RNS.prettySpeed(this.currentSpeed * 8);
        
        RNS.rnsLog(
            `Transfer ${(progress * 100).toFixed(1)}% @ ${speed} - ${size}`,
            RNS.LogLevel.INFO
        );
    }
}
```

### Interface Implementation Integration

Interface implementations use platform detection for OS-specific code:

```typescript
import * as RNS from './RNS';

class SerialInterface {
    private getDefaultPort(): string {
        if (RNS.isWindows()) {
            return 'COM3';
        } else if (RNS.isDarwin()) {
            return '/dev/tty.usbserial';
        } else {  // Linux
            return '/dev/ttyUSB0';
        }
    }
}
```

### Application-Level Integration

Applications can use RNS utilities for consistent formatting and logging:

```typescript
import * as RNS from './RNS';
import { Reticulum } from './Reticulum';

async function main() {
    // Configure logging
    RNS.setLoglevel(RNS.LogLevel.INFO);
    RNS.logdest = RNS.LogDestination.LOG_FILE;
    RNS.logfile = './reticulum.log';
    
    // Initialize Reticulum
    const reticulum = await Reticulum.getInstance('./config');
    
    RNS.rnsLog("Application started", RNS.LogLevel.INFO);
    
    // Application logic...
    
    // Handle shutdown signals
    process.on('SIGINT', async () => {
        RNS.rnsLog("Shutting down Reticulum", RNS.LogLevel.INFO);
        await reticulum.shutdown();
        process.exit(0);
    });
}

main();
```

---

## Best Practices

### 1. Logging Best Practices

**Use appropriate log levels**:
```typescript
// Critical errors requiring immediate attention
RNS.rnsLog("Database connection lost", RNS.LogLevel.CRITICAL);

// Regular errors
RNS.rnsLog("Failed to send packet", RNS.LogLevel.ERROR);

// Warnings about potential issues
RNS.rnsLog("High memory usage: 85%", RNS.LogLevel.WARNING);

// Important events
RNS.rnsLog("Link established", RNS.LogLevel.NOTICE);

// General information
RNS.rnsLog("Processing 100 packets", RNS.LogLevel.INFO);

// Detailed debugging
RNS.rnsLog(`Packet data: ${RNS.hexrep(data)}`, RNS.LogLevel.DEBUG);
```

**Don't log sensitive data**:
```typescript
// BAD - logs private key
RNS.rnsLog(`Private key: ${RNS.hexrep(privateKey)}`, RNS.LogLevel.DEBUG);

// GOOD - logs only hash/identifier
RNS.rnsLog(`Identity: ${RNS.prettyHexrep(identityHash)}`, RNS.LogLevel.DEBUG);
```

### 2. Performance Formatting

**Throttle frequent updates**:
```typescript
let lastLogTime = 0;
const LOG_INTERVAL = 1.0;  // 1 second

function updateProgress(progress: number): void {
    const now = Date.now() / 1000;
    if (now - lastLogTime >= LOG_INTERVAL) {
        RNS.rnsLog(`Progress: ${(progress * 100).toFixed(1)}%`, RNS.LogLevel.INFO);
        lastLogTime = now;
    }
}
```

**Use compact formatting for logs**:
```typescript
// Enable compact format for high-frequency logging
RNS.compact_log_fmt = true;
RNS.setLoglevel(RNS.LogLevel.DEBUG);

// Logs without level prefix
for (let i = 0; i < 1000; i++) {
    RNS.rnsLog(`Processing ${i}`, RNS.LogLevel.DEBUG);
}
```

### 3. Error Handling

**Always use traceException for caught errors**:
```typescript
try {
    await performOperation();
} catch (e) {
    RNS.traceException(e as Error);
    // Additional error handling...
}
```

**Log context before tracing**:
```typescript
try {
    await sendPacket(packet);
} catch (e) {
    RNS.rnsLog(
        `Failed to send packet ${RNS.prettyHexrep(packet.getHash())}`,
        RNS.LogLevel.ERROR
    );
    RNS.traceException(e as Error);
}
```

### 4. Platform Abstraction

**Use platform checks consistently**:
```typescript
function getPaths(): { config: string; data: string; logs: string } {
    const base = RNS.isWindows()
        ? process.env.APPDATA || ''
        : process.env.HOME || '';
    
    return {
        config: path.join(base, '.reticulum', 'config'),
        data: path.join(base, '.reticulum', 'storage'),
        logs: path.join(base, '.reticulum', 'logs')
    };
}
```

### 5. Process Exit

**Use panic() only for critical failures**:
```typescript
function checkCriticalResource(): void {
    if (!resourceAvailable) {
        RNS.rnsLog("Critical resource unavailable", RNS.LogLevel.CRITICAL);
        RNS.panic();  // Emergency exit code 255
    }
}

// For normal shutdown, use process.exit() or Reticulum's shutdown
async function gracefulShutdown(): Promise<void> {
    await cleanup();
    process.exit(0);
}
```

### 6. Hex Formatting

**Use delimited hex for readability**:
```typescript
// Readable for debugging
RNS.rnsLog(`Packet: ${RNS.hexrep(data)}`, RNS.LogLevel.DEBUG);
// Output: "ab:cd:ef:01:23:45"

// Compact for storage
const compact = RNS.hexrep(data, false);
// Output: "abcdef012345"
```

**Use prettyHexrep for hashes/identities**:
```typescript
RNS.rnsLog(
    `Identity ${RNS.prettyHexrep(hash)} connected`,
    RNS.LogLevel.INFO
);
// Output: "Identity <12345678> connected"
```

### 9. Testing Best Practices

**Disable logging in unit tests**:
```typescript
describe('MyComponent', () => {
    beforeAll(() => {
        RNS.setLoglevel(RNS.LogLevel.NONE);
    });
    
    afterAll(() => {
        RNS.setLoglevel(RNS.LogLevel.INFO);
    });
    
    test('should work', () => {
        // Tests run without log noise
    });
});
```

**Use callback for test verification**:
```typescript
test('should log error', () => {
    const logs: string[] = [];
    
    RNS.logdest = RNS.LogDestination.LOG_CALLBACK;
    RNS.logcall = (msg) => logs.push(msg);
    
    performOperation();
    
    expect(logs.some(msg => msg.includes('[Error]'))).toBe(true);
});
```

### 10. Configuration Management

**Load config from environment**:
```typescript
function configureLogging(): void {
    const level = process.env.LOG_LEVEL || 'INFO';
    RNS.setLoglevel(RNS.LogLevel[level as keyof typeof RNS.LogLevel]);
    
    if (process.env.LOG_FILE) {
        RNS.logdest = RNS.LogDestination.LOG_FILE;
        RNS.logfile = process.env.LOG_FILE;
    }
}
```

---

## Troubleshooting

### Issue 1: Logs Not Appearing

**Symptoms**: No log output despite calling `rnsLog()`.

**Diagnostic Steps**:
1. Check log level: `console.log(RNS.getLoglevel())`
2. Verify message level is at or below configured level
3. Check destination: `console.log(RNS.logdest)`

**Solutions**:
```typescript
// Increase log level
RNS.setLoglevel(RNS.LogLevel.DEBUG);

// Force console output for testing
RNS.rnsLog("Test message", RNS.LogLevel.INFO, true);

// Check if NONE level is set
if (RNS.getLoglevel() === RNS.LogLevel.NONE) {
    RNS.setLoglevel(RNS.LogLevel.INFO);
}
```

### Issue 2: Log File Not Created

**Symptoms**: File logging configured but no file appears.

**Diagnostic Steps**:
1. Check file path is set: `console.log(RNS.logfile)`
2. Verify directory exists
3. Check file permissions

**Solutions**:
```typescript
import * as fs from 'fs';
import * as path from 'path';

// Ensure directory exists
const logDir = path.dirname(RNS.logfile!);
if (!fs.existsSync(logDir)) {
    fs.mkdirSync(logDir, { recursive: true });
}

// Test write permissions
try {
    fs.writeFileSync(RNS.logfile!, "Test\n", { flag: 'a' });
    RNS.rnsLog("Log file initialized", RNS.LogLevel.INFO);
} catch (e) {
    console.error(`Cannot write to log file: ${e}`);
}
```

### Issue 3: Log File Too Large

**Symptoms**: Log file grows beyond LOG_MAXSIZE, disk space issues.

**Diagnostic Steps**:
1. Check file size: `fs.statSync(RNS.logfile).size`
2. Verify rotation is working
3. Look for `.1` backup file

**Solutions**:
```typescript
// Manual rotation
function rotateLogFile(): void {
    if (!RNS.logfile) return;
    
    const stats = fs.statSync(RNS.logfile);
    if (stats.size > RNS.LOG_MAXSIZE) {
        const backup = RNS.logfile + '.1';
        if (fs.existsSync(backup)) {
            fs.unlinkSync(backup);
        }
        fs.renameSync(RNS.logfile, backup);
        RNS.rnsLog("Log rotated", RNS.LogLevel.INFO);
    }
}

// Reduce log level to minimize output
RNS.setLoglevel(RNS.LogLevel.WARNING);
```

### Issue 4: Callback Exceptions

**Symptoms**: Logs fallback to console, callback error messages.

**Diagnostic Steps**:
1. Check callback is set: `console.log(typeof RNS.logcall)`
2. Test callback independently
3. Check for exceptions in callback

**Solutions**:
```typescript
// Wrap callback with error handling
RNS.logcall = (msg: string) => {
    try {
        myLogger.write(msg);
    } catch (e) {
        console.error(`Log callback error: ${e}`);
    }
};

// Verify callback works
RNS.logdest = RNS.LogDestination.LOG_CALLBACK;
RNS.rnsLog("Test callback", RNS.LogLevel.INFO);
```

### Issue 5: Platform Detection Wrong

**Symptoms**: Platform checks return unexpected results.

**Diagnostic Steps**:
1. Check actual platform: `console.log(process.platform)`
2. Compare with RNS: `console.log(RNS.hostOS())`

**Solutions**:
```typescript
// Handle unusual platforms
function isUnixLike(): boolean {
    return RNS.isLinux() || RNS.isDarwin() || RNS.isAndroid();
}

// Log platform for debugging
RNS.rnsLog(`Detected platform: ${RNS.hostOS()}`, RNS.LogLevel.INFO);
```

### Issue 6: Sleep Not Working

**Symptoms**: `sleep()` doesn't pause execution.

**Diagnostic Steps**:
1. Verify async/await usage
2. Check sleep duration
3. Test with console logs

**Solutions**:
```typescript
// WRONG - sleep() must be awaited
RNS.sleep(2);  // Doesn't pause
doSomething();

// CORRECT
await RNS.sleep(2);  // Pauses 2 seconds
doSomething();

// Test sleep
async function testSleep() {
    console.log("Start");
    await RNS.sleep(1);
    console.log("1 second later");
    await RNS.sleep(2);
    console.log("3 seconds later");
}
```

---

## Migration Notes

### Python to TypeScript

**Key Differences**:

1. **Import Syntax**:
   - Python: `import RNS` or `from RNS import rnsLog, LogLevel`
   - TypeScript: `import * as RNS from './RNS'`

2. **Log Level Access**:
   - Python: `RNS.LOG_INFO`, `RNS.LOG_DEBUG`
   - TypeScript: `RNS.LogLevel.INFO`, `RNS.LogLevel.DEBUG`

3. **Async Sleep**:
   - Python: `time.sleep(2)` (blocking)
   - TypeScript: `await RNS.sleep(2)` (non-blocking)

4. **File Operations**:
   - Python: Built-in `open()`, automatic with `LOG_FILE`
   - TypeScript: Use Node.js `fs` module, ensure directory exists

5. **Exit Handling**:
   - Python: `signal.signal()` for SIGINT/SIGTERM
   - TypeScript: `process.on('SIGINT', ...)` + Reticulum shutdown

6. **Hex Formatting**:
   - Python: `RNS.hexrep(bytes_data)`
   - TypeScript: `RNS.hexrep(Uint8Array_or_Array)`

**Migration Checklist**:
- [ ] Update import statements to TypeScript syntax
- [ ] Change log level constants (LOG_* to LogLevel.*)
- [ ] Add `await` to all `sleep()` calls
- [ ] Convert `time.sleep()` to `RNS.sleep()`
- [ ] Update platform checks (sys.platform to RNS.isWindows(), etc.)
- [ ] Change byte handling from Python bytes to Uint8Array/Buffer
- [ ] Update signal handlers to use process.on() + Reticulum.shutdown()
- [ ] Ensure log directory creation before file logging
- [ ] Update error handling (try/except to try/catch)
- [ ] Test all formatting functions with TypeScript types

**Example Migration**:

**Python**:
```python
import RNS
import time
import signal

RNS.loglevel = RNS.LOG_INFO
RNS.rnsLog("Application started", RNS.LOG_INFO)

time.sleep(2)

data = b"\xab\xcd\xef"
print(RNS.hexrep(data))

def signal_handler(sig, frame):
    RNS.rnsLog("Shutting down", RNS.LOG_INFO)
    cleanup()
    exit(0)

signal.signal(signal.SIGINT, signal_handler)
```

**TypeScript**:
```typescript
import * as RNS from './RNS';

RNS.setLoglevel(RNS.LogLevel.INFO);
RNS.rnsLog("Application started", RNS.LogLevel.INFO);

await RNS.sleep(2);

const data = new Uint8Array([0xab, 0xcd, 0xef]);
console.log(RNS.hexrep(data));

process.on('SIGINT', async () => {
    RNS.rnsLog("Shutting down", RNS.LogLevel.INFO);
    await cleanup();
    process.exit(0);
});
```

---

## See Also

- [RNS_Summary.md](RNS_Summary.md) - Brief overview
- [Reticulum_Reference.md](Reticulum_Reference.md) - Main Reticulum API
- [Transport_Reference.md](Transport_Reference.md) - Transport layer logging examples
- [Resource_Reference.md](Resource_Reference.md) - Progress formatting examples
