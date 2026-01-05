import { Identity } from "./Identity";

export enum MODE {
    FULL = 1,
    P2P = 2,
    ACCESS_POINT = 3,
    ROAMING = 4,
    BOUNDARY = 5,
    GATEWAY = 6,
}

export interface InterfaceConfig {
  mode: MODE ;
  announceCap: number ;
  configuredBitRate?: number;
  icMaxHeldAnnounces?: number ;
  icBurstHold?: number;
  icBurstFrequency?: number;
  icBurstFrequencyNew?: number;
  icBurstPenalty?: number;
  icNewTime?: number;
  icHeldReleaseInterval?: number;
}
  
const  MAX_HELD_ANNOUNCES = 256;

export class Interface implements InterfaceConfig {
  IN: boolean = false;
  OUT: boolean = false;
  FWD: boolean = false;
  RPT: boolean = false;
  name: string = "";
  // DISCOVER_PATHS_FOR = { ACCESS_POINT: true, ROAMING: true, BOUNDARY: false, GATEWAY: false } ;
  static IA_FREQ_SAMPLES = 6;
  static OA_FREQ_SAMPLES = 6;
  static IC_NEW_TIME = 2 * 60 * 60; // 2 hours
  static IC_BURST_FREQ_NEW = 3.5;
  static IC_BURST_FREQ = 12;
  static IC_BURST_HOLD = 60;
  static IC_BURST_PENALTY = 5 * 60;
  static IC_HELD_RELEASE_INTERVAL = 30;
  static AUTOCONFIGURE_MTU = false;
  static FIXED_MTU = false;
  mode: MODE = MODE.FULL;
  announceCap: number = 2;
  configuredBitRate?: number;
  icMaxHeldAnnounces?: number = MAX_HELD_ANNOUNCES;
  icBurstHold?: number ;
  icBurstFrequency?: number ;
  icBurstFrequencyNew?: number;
  icBurstPenalty?: number ;
  icNewTime?: number ;
  icHeldReleaseInterval?: number ;
  ifacNetName: string | undefined;
  ifacNetKey: string | undefined;
  ifacKey?: Buffer<ArrayBufferLike>;
  ifacIdentity?: Identity;
  ifacSignature: any;

  constructor() {}
  getHash(): string {
    /* placeholder */ return "";
  }
  shouldIngressLimit(): boolean {
    /* placeholder */ return false;
  }
  optimiseMtu(): void {
    /* placeholder */
  }
  age(): number {
    /* placeholder */ return 0;
  }
  processHeldAnnounces(): void {
    /* placeholder */
  }
  receivedAnnounce(fromSpawned: any): void {
    /* placeholder */
  }
  incomingAnnounceFrequency(): number {
    /* placeholder */ return 0;
  }
  outgoingAnnounceFrequency(): number {
    /* placeholder */ return 0;
  }
  processAnnouceQueue(): void {
    /* placeholder */
  }
  finalInit(): void {
    /* placeholder */
  }
  detach(): void {
    /* placeholder */
  }
  static getConfigObject(config: any): void {
    /* placeholder */
  }
}