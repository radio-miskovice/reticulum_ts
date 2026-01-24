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

// TypeScript implementation of the original RNS.py from Reticulum

import * as fs from 'fs';
import * as crypto from 'crypto';


export const __version__ = "0.1.0"; // Import from version file

// Import other modules (these would need to be implemented separately)
// Loglevel is managed by Reticulum and stored here to avoid circular dependency
let _loglevel = 4; // Default to LogLevel.INFO

export function getLoglevel(): number {
  return _loglevel;
}

export function setLoglevel(level: number): void {
  _loglevel = level;
}

// For backward compatibility
export const loglevel = {
  get value(): number { return _loglevel; },
  set value(level: number) { _loglevel = level; }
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

export enum LogLevel {
 NONE = -1,
 CRITICAL = 0,
 ERROR   = 1,
 WARNING = 2,
 NOTICE = 3,
 INFO = 4,
 VERBOSE = 5,
 DEBUG = 6,
 EXTREME = 7, 
}

export enum LogDestination {
 LOG_STDOUT = 0x91,
 LOG_FILE = 0x92,
 LOG_CALLBACK = 0x93,
}

export const LOG_MAXSIZE = 5 * 1024 * 1024;

export let logfile: string | undefined = undefined;
export let logdest = LogDestination.LOG_STDOUT;
export let logcall: ((msg: string) => void) | undefined = undefined;
// export let logtimefmt = "%Y-%m-%d %H:%M:%S";
// export let logtimefmt_p = "%H:%M:%S.%f";
export let compact_log_fmt = false;

const instanceRandom = crypto.randomBytes(10);
let _always_override_destination = false;
const loggingLock = { locked: false };

export function loglevelname(level: LogLevel): string {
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

export function version(): string {
  return __version__;
}

/**
 * Returns the current platform/OS identifier.
 * @returns Platform string: 'win32', 'darwin', 'linux', 'android', etc.
 */
export function hostOS(): string {
  return process.platform;
}

/**
 * Check if running on Windows.
 * @returns True if on Windows platform
 */
export function isWindows(): boolean {
  return process.platform === 'win32';
}

/**
 * Check if running on macOS.
 * @returns True if on macOS/Darwin platform
 */
export function isDarwin(): boolean {
  return process.platform === 'darwin';
}

/**
 * Check if running on Linux.
 * @returns True if on Linux platform
 */
export function isLinux(): boolean {
  return process.platform === 'linux';
}

/**
 * Check if running on Android.
 * Note: Node.js can run on Android via Termux or NodeJS Mobile.
 * @returns True if on Android platform
 */
export function isAndroid(): boolean {
  return process.platform === 'android';
}

/**
 * Async sleep utility function.
 * @param {number} seconds Number of seconds to sleep
 * @returns {Promise<void>} Promise that resolves after the specified time
 */
export function sleep(seconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, seconds * 1000));
}

export function timestampStr(timeS: number): string {
  const date = new Date(timeS * 1000);
  return date.toLocaleString();
}

export function preciseTimestampStr(timeS: number): string {
  const date = new Date(timeS * 1000);
  return date.toISOString().slice(11, 23);
}

export function rnsLog(msg: string, level: LogLevel = LogLevel.NOTICE, overrideDestination: boolean = false, pt: boolean = false): void {
  if (_loglevel === LogLevel.NONE) return;
  
  if (_loglevel >= level) {
    let logstring: string;
    const timeNow = Date.now() / 1000;
    
    if (pt) {
      logstring = `[${preciseTimestampStr(timeNow)}] ${loglevelname(level)} ${msg}`;
    } else {
      if (!compact_log_fmt) {
        logstring = `[${timestampStr(timeNow)}] ${loglevelname(level)} ${msg}`;
      } else {
        logstring = `[${timestampStr(timeNow)}] ${msg}`;
      }
    }

    if (logdest === LogDestination.LOG_STDOUT || _always_override_destination || overrideDestination) {
      console.log(logstring);
    } else if (logdest === LogDestination.LOG_FILE && logfile !== undefined) {
      try {
        fs.appendFileSync(logfile, logstring + "\n");
        
        const stats = fs.statSync(logfile);
        if (stats.size > LOG_MAXSIZE) {
          const prevfile = logfile + ".1";
          if (fs.existsSync(prevfile)) {
            fs.unlinkSync(prevfile);
          }
          fs.renameSync(logfile, prevfile);
        }
      } catch (e) {
        _always_override_destination = true;
        rnsLog(`Exception occurred while writing log message to log file: ${(e as Error).message}`, LogLevel.CRITICAL);
        rnsLog("Dumping future log events to console!", LogLevel.CRITICAL);
        rnsLog(msg, level);
      }
    } else if (logdest === LogDestination.LOG_CALLBACK && logcall !== undefined) {
      try {
        logcall(logstring);
      } catch (e) {
        _always_override_destination = true;
        rnsLog(`Exception occurred while calling external log handler: ${(e as Error).message}`, LogLevel.CRITICAL);
        rnsLog("Dumping future log events to console!", LogLevel.CRITICAL);
        rnsLog(msg, level);
      }
    }
  }
}

export function rand(): number {
  return Math.random();
}

export function traceException(e: Error): void {
  rnsLog(`An unhandled ${e.constructor.name} exception occurred: ${e.message}`, LogLevel.ERROR);
  rnsLog(e.stack || "", LogLevel.ERROR);
}

export function hexrep(data: number | number[] | Uint8Array, delimit: boolean = true): string {
  const delimiter = delimit ? ":" : "";
  const bytes = Array.isArray(data) ? data : data instanceof Uint8Array ? Array.from(data) : [data];
  return bytes.map(b => b.toString(16).padStart(2, '0')).join(delimiter);
}

export function prettyHexrep(data: number[] | Uint8Array): string {
  const bytes = Array.from(data);
  return "<" + bytes.map(b => b.toString(16).padStart(2, '0')).join("") + ">";
}

export function prettySpeed(num: number, suffix: string = "b"): string {
  return prettySize(num / 8, suffix) + "ps";
}

export function prettySize(num: number, suffix: string = 'B'): string {
  const units = ['', 'K', 'M', 'G', 'T', 'P', 'E', 'Z'];
  const lastUnit = 'Y';

  if (suffix === 'b') {
    num *= 8;
  }

  for (const unit of units) {
    if (Math.abs(num) < 1000.0) {
      if (unit === "") {
        return `${num.toFixed(0)} ${unit}${suffix}`;
      } else {
        return `${num.toFixed(2)} ${unit}${suffix}`;
      }
    }
    num /= 1000.0;
  }

  return `${num.toFixed(2)}${lastUnit}${suffix}`;
}

export function prettyFrequency(hz: number, suffix: string = "Hz"): string {
  let num = hz * 1e6;
  const units = ["µ", "m", "", "K", "M", "G", "T", "P", "E", "Z"];
  const lastUnit = "Y";

  for (const unit of units) {
    if (Math.abs(num) < 1000.0) {
      return `${num.toFixed(2)} ${unit}${suffix}`;
    }
    num /= 1000.0;
  }

  return `${num.toFixed(2)}${lastUnit}${suffix}`;
}

export function prettyDistance(m: number, suffix: string = "m"): string {
  let num = m * 1e6;
  const units = ["µ", "m", "c", ""];
  const lastUnit = "K";

  for (const unit of units) {
    let divisor = 1000.0;
    if (unit === "m") divisor = 10;
    if (unit === "c") divisor = 100;

    if (Math.abs(num) < divisor) {
      return `${num.toFixed(2)} ${unit}${suffix}`;
    }
    num /= divisor;
  }

  return `${num.toFixed(2)} ${lastUnit}${suffix}`;
}

export function prettyTime(time: number, verbose: boolean = false, compact: boolean = false): string {
  let neg = false;
  if (time < 0) {
    time = Math.abs(time);
    neg = true;
  }

  const days = Math.floor(time / (24 * 3600));
  time = time % (24 * 3600);
  const hours = Math.floor(time / 3600);
  time %= 3600;
  const minutes = Math.floor(time / 60);
  time %= 60;
  const seconds = compact ? Math.floor(time) : Math.round(time * 100) / 100;

  const components: string[] = [];
  let displayed = 0;

  if (days > 0 && (!compact || displayed < 2)) {
    components.push(verbose ? `${days} day${days === 1 ? '' : 's'}` : `${days}d`);
    displayed++;
  }
  if (hours > 0 && (!compact || displayed < 2)) {
    components.push(verbose ? `${hours} hour${hours === 1 ? '' : 's'}` : `${hours}h`);
    displayed++;
  }
  if (minutes > 0 && (!compact || displayed < 2)) {
    components.push(verbose ? `${minutes} minute${minutes === 1 ? '' : 's'}` : `${minutes}m`);
    displayed++;
  }
  if (seconds > 0 && (!compact || displayed < 2)) {
    components.push(verbose ? `${seconds} second${seconds === 1 ? '' : 's'}` : `${seconds}s`);
    displayed++;
  }

  if (components.length === 0) return "0s";

  const tstr = components.join(components.length === 2 ? " and " : ", ");
  return neg ? `-${tstr}` : tstr;
}

export function prettyShortTime(time: number, verbose: boolean = false, compact: boolean = false): string {
  let neg = false;
  time = time * 1e6;
  if (time < 0) {
    time = Math.abs(time);
    neg = true;
  }

  const seconds = Math.floor(time / 1e6);
  time %= 1e6;
  const milliseconds = Math.floor(time / 1e3);
  time %= 1e3;
  const microseconds = compact ? Math.floor(time) : Math.round(time * 100) / 100;

  const components: string[] = [];
  let displayed = 0;

  if (seconds > 0 && (!compact || displayed < 2)) {
    components.push(verbose ? `${seconds} second${seconds === 1 ? '' : 's'}` : `${seconds}s`);
    displayed++;
  }
  if (milliseconds > 0 && (!compact || displayed < 2)) {
    components.push(verbose ? `${milliseconds} millisecond${milliseconds === 1 ? '' : 's'}` : `${milliseconds}ms`);
    displayed++;
  }
  if (microseconds > 0 && (!compact || displayed < 2)) {
    components.push(verbose ? `${microseconds} microsecond${microseconds === 1 ? '' : 's'}` : `${microseconds}µs`);
    displayed++;
  }

  if (components.length === 0) return "0us";

  const tstr = components.join(components.length === 2 ? " and " : ", ");
  return neg ? `-${tstr}` : tstr;
}

export function panic(): void {
  process.exit(255);
}

/**
 * Performance profiling utility for measuring execution time of code blocks.
 * Uses async callbacks to profile code sections with support for hierarchical profiling.
 * 
 * Usage pattern:
 * ```typescript
 * const profiler = RNS.Profiler.getProfiler("myOperation");
 * await profiler.profile(async () => {
 *   // Code to profile
 *   await someOperation();
 * });
 * 
 * // Get results
 * if (RNS.Profiler.ran()) {
 *   RNS.Profiler.results();  // Prints formatted results
 * }
 * ```
 */

interface TagEntry {
  currentStart: number | null;
  captures: number[];
  super: string | null;
}

interface ProfilerResults {
  name: string;
  super: string | null;
  count: number;
  mean: number;
  median: number;
  stdev: number | null;
}

export class Profiler {
  private static _ran: boolean = false;
  private static profilers: Map<string, Profiler> = new Map();
  private static tags: Map<string, TagEntry> = new Map();

  paused: boolean = false;
  pauseTime: number = 0;
  pauseStarted?: number;
  tag: string;
  superTag: string | null;
  superProfiler: Profiler | null;
  private pauseSuper: (pauseStarted?: number) => void;
  private resumeSuper: () => void;

  /**
   * Get or create a profiler instance for a given tag.
   * @param tag - Identifier for this profiler
   * @param superTag - Optional parent profiler tag for hierarchical profiling
   * @returns Profiler instance
   */
  static getProfiler(tag: string, superTag?: string): Profiler {
    if (Profiler.profilers.has(tag)) {
      return Profiler.profilers.get(tag)!;
    }
    const profiler = new Profiler(tag, superTag || null);
    Profiler.profilers.set(tag, profiler);
    return profiler;
  }

  constructor(tag: string, superTag: string | null = null) {
    this.tag = tag;
    this.superTag = superTag;
    
    if (superTag && Profiler.profilers.has(superTag)) {
      this.superProfiler = Profiler.profilers.get(superTag)!;
      this.pauseSuper = this.superProfiler.pause.bind(this.superProfiler);
      this.resumeSuper = this.superProfiler.resume.bind(this.superProfiler);
    } else {
      this.superProfiler = null;
      this.pauseSuper = () => {};
      this.resumeSuper = () => {};
    }
  }

  /**
   * Profile a synchronous or asynchronous code block.
   * @param fn - Function to profile
   * @returns Result of the function
   */
  async profile<T>(fn: () => T | Promise<T>): Promise<T> {
    this.enter();
    try {
      const result = await fn();
      this.exit();
      return result;
    } catch (error) {
      this.exit();
      throw error;
    }
  }

  /**
   * Start profiling - called automatically by profile()
   * Can also be used manually with exit()
   */
  private enter(): void {
    this.pauseSuper();
    const tag = this.tag;
    const superTag = this.superTag;
    
    if (!Profiler.tags.has(tag)) {
      Profiler.tags.set(tag, {
        currentStart: null,
        captures: [],
        super: superTag
      });
    }
    
    Profiler.tags.get(tag)!.currentStart = performance.now() / 1000;
    this.resumeSuper();
  }

  /**
   * End profiling - called automatically by profile()
   * Can also be used manually after enter()
   */
  private exit(): void {
    this.pauseSuper();
    const tag = this.tag;
    const end = (performance.now() / 1000) - this.pauseTime;
    this.pauseTime = 0;
    
    const tagEntry = Profiler.tags.get(tag);
    if (tagEntry && tagEntry.currentStart !== null) {
      const begin = tagEntry.currentStart;
      tagEntry.currentStart = null;
      tagEntry.captures.push(end - begin);
      if (!Profiler._ran) {
        Profiler._ran = true;
      }
    }
    this.resumeSuper();
  }

  /**
   * Pause profiling temporarily (e.g., during I/O waits).
   * @param pauseStarted - Optional timestamp when pause started
   */
  pause(pauseStarted?: number): void {
    if (!this.paused) {
      this.paused = true;
      this.pauseStarted = pauseStarted || (performance.now() / 1000);
      this.pauseSuper(this.pauseStarted);
    }
  }

  /**
   * Resume profiling after pause.
   */
  resume(): void {
    if (this.paused) {
      this.pauseTime += (performance.now() / 1000) - this.pauseStarted!;
      this.paused = false;
      this.resumeSuper();
    }
  }

  /**
   * Check if any profiler has run.
   * @returns True if profiling has occurred
   */
  static ran(): boolean {
    return Profiler._ran;
  }

  /**
   * Get and print profiling results with statistics.
   * Calculates mean, median, and standard deviation for each profiled section.
   */
  static results(): void {
    const results: Map<string, ProfilerResults> = new Map();
    
    for (const [tag, tagEntry] of Profiler.tags) {
      const sampleCount = tagEntry.captures.length;
      if (sampleCount > 0) {
        const mean = tagEntry.captures.reduce((a, b) => a + b, 0) / sampleCount;
        const median = Profiler.calculateMedian(tagEntry.captures);
        const stdev = sampleCount > 1 ? Profiler.calculateStdev(tagEntry.captures, mean) : null;
        
        results.set(tag, {
          name: tag,
          super: tagEntry.super,
          count: sampleCount,
          mean,
          median,
          stdev
        });
      }
    }
    
    // Print results
    console.log("\nProfiler results:\n");
    for (const [tagName, tag] of results) {
      if (tag.super === null) {
        Profiler.printResultsRecursive(tag, results, 0);
      }
    }
  }

  private static printResultsRecursive(tag: ProfilerResults, results: Map<string, ProfilerResults>, level: number): void {
    Profiler.printTagResults(tag, level + 1);
    
    for (const [tagName, subTag] of results) {
      if (subTag.super === tag.name) {
        Profiler.printResultsRecursive(subTag, results, level + 1);
      }
    }
  }

  private static printTagResults(tag: ProfilerResults, level: number): void {
    const ind = "  ".repeat(level);
    const { name, count, mean, median, stdev } = tag;
    
    console.log(`${ind}${name}`);
    console.log(`${ind}  Samples  : ${count}`);
    if (stdev !== null) {
      console.log(`${ind}  Mean     : ${prettyShortTime(mean)}`);
      console.log(`${ind}  Median   : ${prettyShortTime(median)}`);
      console.log(`${ind}  St.dev.  : ${prettyShortTime(stdev)}`);
    }
    console.log(`${ind}  Total    : ${prettyShortTime(mean * count)}`);
    console.log("");
  }

  private static calculateMedian(values: number[]): number {
    const sorted = [...values].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
  }

  private static calculateStdev(values: number[], mean: number): number {
    const squareDiffs = values.map(value => Math.pow(value - mean, 2));
    const avgSquareDiff = squareDiffs.reduce((a, b) => a + b, 0) / values.length;
    return Math.sqrt(avgSquareDiff);
  }
}

/**
 * Convenience function to get a profiler instance.
 * Alias for Profiler.getProfiler()
 */
export const profile = Profiler.getProfiler;