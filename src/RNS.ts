/** Reticulum
 * license */

const __version__ = "1.0.4";

export enum LOGLEVEL {
  NONE = -1,
  CRITICAL = 0,
  ERROR = 1,
  WARNING = 2,
  NOTICE = 3,
  INFO = 4,
  VERBOSE = 5,
  DEBUG = 6,
  EXTREME = 7,
}

export enum LOGTARGET {
  STDOUT = 0x91,
  FILE = 0x92,
  CALLBACK = 0x93,
}

export const LOG_MAXSIZE = 5 * 1024 * 1024; // 5 MB

const None = undefined;
const False = false;
const True = true;

let loglevel = LOGLEVEL.NOTICE;
let logfile: string | undefined = undefined;
let logdest = LOGTARGET.STDOUT;
let logcall: any = None;
let compact_log_fmt: boolean = False;
let always_override_destination = False;

let exitCalled = False;

class RandomGenerator {
  private seed: number;
  constructor(seed: number) {
    this.seed = seed;
  }
  next(): number {
    const a = 1664525;
    const c = 1013904223;
    const m = Math.pow(2, 32);
    this.seed = (a * this.seed + c) % m;
    return this.seed / m;
  }
}

let instanceRandomizer = new RandomGenerator(Math.random());

export const version = () => __version__;

export function getLogLevelName(level: LOGLEVEL): string {
  switch (level) {
    case LOGLEVEL.CRITICAL:
      return "[Critical]";
    case LOGLEVEL.ERROR:
      return "[Error]";
    case LOGLEVEL.WARNING:
      return "[Warning]";
    case LOGLEVEL.NOTICE:
      return "[Notice]";
    case LOGLEVEL.INFO:
      return "[Info]";
    case LOGLEVEL.VERBOSE:
      return "[Verbose]";
    case LOGLEVEL.DEBUG:
      return "[Debug]";
    case LOGLEVEL.EXTREME:
      return "[Extreme]";
    default:
      return "Unknown";
  }
}

/**
 * Reimplementation of **RNS.host_os**
 * @returns
 */
export function hostOs(): string {
  process.platform;
  return process.platform;
}

/**
 * Reimplementation of **RNS.timestamp_str**
 * @param d Date to convert to string
 * @returns String as YYYY-MM-DD hh:mm:ss
 */
export function timestampToString(d: Date): string {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  const hours = String(d.getHours()).padStart(2, "0");
  const minutes = String(d.getMinutes()).padStart(2, "0");
  const seconds = String(d.getSeconds()).padStart(2, "0");
  return `${year}-${month}-${day} ${hours}:${minutes}:${seconds}`;
}

/**
 * Reimplementation of **RNS.precise_timestamp_str**
 * @param d
 * @returns hh:mm:ss.ff
 */
export function preciseTimestampToString(d: Date): string {
  const hours = String(d.getHours()).padStart(2, "0");
  const minutes = String(d.getMinutes()).padStart(2, "0");
  const seconds = String(d.getSeconds()).padStart(2, "0");
  const milliseconds = String(d.getMilliseconds()).padStart(3, "0");
  return `${hours}:${minutes}:${seconds}.${milliseconds}`;
}

/**
 * Reimplementation of **RNS.log**
 * @param msg Message to log
 * @param level Log level of the message
 * @param overrideDestination Whether to override the log destination
 * @param pt Whether to use precise timestamp
 * @returns
 */
export function log(
  msg: string,
  level: LOGLEVEL = LOGLEVEL.INFO,
  overrideDestination: boolean = false,
  pt: boolean = false
): void {
  if (level == LOGLEVEL.NONE) {
    return;
  }
  if (level <= loglevel) {
    const ts = new Date();
    let logstring: string = timestampToString(ts);
    if (pt) {
      logstring = preciseTimestampToString(ts);
    }
    if (!compact_log_fmt) {
      logstring += " " + getLogLevelName(level);
    }
    logstring += " " + msg;

    if (
      logdest == LOGTARGET.STDOUT ||
      (overrideDestination && !always_override_destination)
    ) {
      console.log(logstring);
    } else if (logdest == LOGTARGET.FILE) {
      const fs = require("fs");
      fs.appendFileSync(logfile, logstring + "\n");
    } else if (logdest == LOGTARGET.CALLBACK && logcall) {
      logcall(logstring, level);
    }
  }
}

/** Reimplementation of **RNS.rand**/
function rand(): number {
  return instanceRandomizer.next();
}

/** Reimplementation of **RNS.hexrep**/
export function toHex(data: Uint8Array, delimit = true): string {
  const delimiter = delimit ? ":" : "";
  return Array.from(data)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join(delimiter);
}

/** Reimplementation of **RNS.prettyhexrep**/
export function toPrettyHex(data: Uint8Array): string {
  const hexArray = Array.from(data).map((b) => b.toString(16).padStart(2, "0"));
  return `<${hexArray.join("")}>`;
}

/** Reimplementation of **RNS.prettyspeed**/
export function prettySpeed(bps: number, suffix = "b"): string {
  return prettySize(bps, suffix + "ps");
}

/** Reimplementation of **RNS.prettysize**/
export function prettySize(size: number, suffix = "B"): string {
  const units = ["", "K", "M", "G", "T", "P", "E", "Z"];
  let lastUnit = "Y";
  if (suffix == "b") {
    size = size * 8;
  }
  for (let unit of units) {
    if (Math.abs(size) < 1000.0) {
      if (unit == "") {
        return `${size.toFixed(0)} ${unit}${suffix}`;
      } else {
        return `${size.toFixed(2)} ${unit}${suffix}`;
      }
    }
    size = size / 1024;
  }
  return `${size.toFixed(2)} ${lastUnit}${suffix}`;
}

/** Reimplementation of **RNS.prettyfrequency**/
export function prettyFrequency(hz: number, suffix = "Hz"): string {
  hz = hz * 1e6;
  const units = ["µ", "m", "", "K", "M", "G", "T", "P", "E", "Z"];
  let lastUnit = "Y";
  for (let unit of units) {
    if (Math.abs(hz) < 1000.0) {
      return `${hz.toFixed(2)} ${unit}${suffix}`;
    }
    hz = hz / 1000;
  }
  return `${hz.toFixed(2)} ${lastUnit}${suffix}`;
}

/** Reimplementation of **RNS.prettydistance**/
export function prettyDistance(meters: number, suffix = "m"): string {
  const units = ["µ", "m", "c", ""];
  let lastUnit = "K";
  for (let unit of units) {
    if (Math.abs(meters) < 1000.0) {
      return `${meters.toFixed(2)} ${unit}${suffix}`;
    }
    meters = meters / 1000;
  }
  return `${meters.toFixed(2)} ${lastUnit}${suffix}`;
}

/** Reimplementation of **RNS.prettytime**/
export function prettyTime(
  seconds: number,
  verbose = false,
  compact = false
): string {
  const negative = seconds < 0 ? "-" : "";
  seconds = Math.abs(seconds);
  const days = Math.floor(seconds / 86400);
  seconds = seconds % 86400;
  const hours = Math.floor(seconds / 3600);
  seconds = seconds % 3600;
  const minutes = Math.floor(seconds / 60);
  seconds = seconds % 60;
  if (compact) {
    seconds = Math.floor(seconds);
  } else {
    seconds = Math.floor(seconds * 100) / 100;
  }
  let components: string[] = [];
  if (days > 0 && !(compact || components.length < 2)) {
    components.push(`${days}${verbose ? (days == 1 ? " day" : " days") : "d"}`);
  }
  if (hours > 0 && !(compact || components.length < 2)) {
    components.push(
      `${hours}${verbose ? (hours == 1 ? " hour" : " hours") : "h"}`
    );
  }
  if (minutes > 0 && !(compact || components.length < 2)) {
    components.push(
      `${minutes}${verbose ? (minutes == 1 ? " minute" : " minutes") : "m"}`
    );
  }
  if (seconds > 0 && !(compact || components.length < 2)) {
    components.push(
      `${seconds}${verbose ? (seconds == 1 ? " second" : " seconds") : "s"}`
    );
  }
  if (components.length == 0) {
    components.push(`0${verbose ? " seconds" : "s"}`);
  }
  return negative + components.join(compact ? "" : " ");
}

/** Reimplementation of **RNS.prettyshorttime**/
export function prettyShortTime(
  seconds: number,
  verbose = false,
  compact = false
): string {
  const negative = seconds < 0 ? "-" : "";
  seconds = Math.abs(seconds);
  const ss = Math.floor(seconds);
  seconds = seconds % 0.001;
  const ms = Math.floor((seconds - ss) * 1000);
  const us = Math.floor((seconds - ss - ms / 1000) * 1000);
  let components: string[] = [];
  if (ss > 0 && !(compact || components.length < 2)) {
    components.push(
      `${ss}${verbose ? (ss == 1 ? " second" : " seconds") : "s"}`
    );
  }
  if (ms > 0 && !(compact || components.length < 2)) {
    components.push(
      `${ms}${verbose ? (ms == 1 ? " millisecond" : " milliseconds") : "ms"}`
    );
  }
  if (us > 0 && !(compact || components.length < 2)) {
    components.push(
      `${us}${verbose ? (us == 1 ? " microsecond" : " microseconds") : "µs"}`
    );
  }
  if (components.length == 0) {
    components.push(`0${verbose ? " seconds" : "s"}`);
  }
  return negative + components.join(compact ? "" : " ");
}

// Placeholder classes for Reticulum, Packet, and Link
class Reticulum {
  static exitHandler() {
    throw new Error("Method not implemented.");
  }
  static MTU: number = 1500; // Example MTU value
}

class Packet {
  static PLAIN_MDU: number = 1400; // Example Plaintext MDU
  static ENCRYPTED_MDU: number = 1300; // Example Encrypted MDU
}

class Link {
  static CURVE: string = "secp256k1"; // Example curve
  static MDU: number = 1200; // Example Link MDU
  static ECPUBSIZE: number = 33; // Example public key size in bytes
  static KEYSIZE: number = 32; // Example private key size in bytes
}

/**
 * Reimplementation of **RNS.phyparams**
 */
export function physicalParams(): void {
  // TODO: Remove placeholder classes once the real implementations are available
  console.log(`Required Physical Layer MTU: ${Reticulum.MTU} bytes`);
  console.log(
    `Plaintext Packet MDU        : ${Packet.PLAIN_MDU} bytes`
  );
  console.log(
    `Encrypted Packet MDU        : ${Packet.ENCRYPTED_MDU} bytes`
  );
  console.log(`Link Curve                  : ${Link.CURVE}`);
  console.log(`Link Packet MDU             : ${Link.MDU} bytes`);
  console.log(
    `Link Public Key Size        : ${Link.ECPUBSIZE * 8} bits`
  );
  console.log(
    `Link Private Key Size       : ${Link.KEYSIZE * 8} bits`
  );
}

/** Reimplementation of **RNS.panic**/
export function panic() : void {
  process.exit(255);
}

/** Reimplementation of **RNS.exit**/
export function exit(code: number = 0) : void {
  if (!exitCalled) {
    exitCalled = True;
    Reticulum.exitHandler();
    process.exit(code); 
  }
}

// class Profiler {
//   _ran: boolean = false;
//   static profilers: Map<string | undefined, Profiler> = new Map();
//   static tags: Map<string | undefined, Profiler> = new Map();
//   paused: boolean;
//   pause_time: number;
//   pause_started: boolean | undefined;
//   superProfiler: Profiler | undefined;
//   superPause: any;
//   superResume: any;

//   static getProfiler(tag?:string, super_tag?:string) : Profiler | undefined {
//     if(tag && Profiler.profilers.has(tag)) {
//       return Profiler.profilers.get(tag);
//     }
//     else {
//       let profiler = new Profiler(tag , super_tag );
//       Profiler.profilers.set(tag, profiler);
//       return profiler;
//     }
//   }
//   constructor(public tag?:string, public super_tag?:string) {
//     this.tag = tag;
//     this.super_tag = super_tag;
//     this.paused = false;
//     this.pause_time = 0;
//     this.pause_started = undefined ;
//     if( Profiler.profilers.has(super_tag) ) {
//       this.superProfiler = Profiler.profilers.get(super_tag);
//       this.superPause = this.superProfiler?.pause.bind(this.superProfiler);
//       this.superResume = this.superProfiler?.resume.bind(this.superProfiler);
//     }
//     else {
//       this.superProfiler = undefined;
//       this.superPause = () => {};
//       this.superResume = () => {};
//   }
//   __enter__() : void {
//     this.superPause();
//     const tag = this.tag ? this.tag : "default";
//     if( Profiler.tags.has(tag) ) {
//       let currentProfiler = Profiler.tags.get(tag);
//       if( currentProfiler && !currentProfiler.paused ) {
//         currentProfiler.pause();
//       }
//     }
// }