# RNS Module - Summary

## Overview

The RNS module is a utility container that provides helper functions, constants, and enumerations for the Reticulum TypeScript implementation. Unlike other modules that implement specific protocol components, RNS serves as a shared utility layer offering logging, formatting, platform detection, and profiling capabilities.

**Key Categories**:
- **Logging**: Multi-destination logging with configurable levels and formatting
- **Formatting**: Pretty-printing utilities for sizes, speeds, times, frequencies, and hex representations
- **Platform Detection**: Cross-platform OS identification utilities
- **Version Management**: Version string and metadata
- **Profiling**: Performance measurement framework (stub implementation)
- **Process Control**: Exit handling and panic utilities

## Components

### Enumerations

**LogLevel**: 9 severity levels from NONE (-1) to EXTREME (7)
- CRITICAL (0), ERROR (1), WARNING (2), NOTICE (3), INFO (4), VERBOSE (5), DEBUG (6), EXTREME (7)

**LogDestination**: 3 output destinations
- LOG_STDOUT (0x91), LOG_FILE (0x92), LOG_CALLBACK (0x93)

### Utility Functions

**Logging**:
- `rnsLog()`: Main logging function with level filtering and multi-destination support
- `loglevelname()`: Convert LogLevel enum to formatted string
- `traceException()`: Log exception with stack trace

**Formatting**:
- `hexrep()`, `prettyHexrep()`: Hex representation of bytes
- `prettySize()`, `prettySpeed()`: Human-readable size/speed (e.g., "1.5 MB", "2.3 Mbps")
- `prettyTime()`, `prettyShortTime()`: Duration formatting with units
- `prettyFrequency()`, `prettyDistance()`: Frequency/distance with SI prefixes

**Platform Detection**:
- `hostOS()`: Returns platform string ('win32', 'darwin', 'linux', 'android')
- `isWindows()`, `isDarwin()`, `isLinux()`, `isAndroid()`: Platform checks

**Timing**:
- `sleep()`: Async sleep utility
- `timestampStr()`, `preciseTimestampStr()`: Formatted timestamps

**Process Control**:
- `panic()`: Emergency exit (code 255)

### Profiler Class

Performance profiling optimized for Node.js single-threaded environment:
- `getProfiler()`: Get or create profiler by tag
- `profile()`: Profile async code block (automatic timing)
- `pause()`, `resume()`: Exclude I/O waits from measurements
- `ran()`, `results()`: Check status and print statistics (mean, median, stdev)

## Configuration

**Global Variables**:
- `loglevel`: Current log level (default: INFO=4)
- `logdest`: Output destination (default: STDOUT)
- `logfile`: File path for LOG_FILE destination
- `logcall`: Callback function for LOG_CALLBACK destination
- `compact_log_fmt`: Compact vs. full timestamp format
- `LOG_MAXSIZE`: Max log file size (5 MB) before rotation

## Usage Context

The RNS module is imported by all other Reticulum modules and provides foundational utilities used throughout the system:
- Transport layer uses logging extensively
- Resource system uses pretty formatting for progress displays
- Interface implementations use platform detection
- All modules use hex formatting for packet/identity display

**See Also**: [RNS_Reference.md](RNS_Reference.md)
