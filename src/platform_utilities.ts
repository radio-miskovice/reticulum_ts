/**
 * Platform Utilities Module
 *
 * This module provides utility functions for platform-specific operations. It includes
 * functions to detect the operating system, manage file paths, and handle environment variables.   
 * @module platform_utilities
 */

import * as os from 'os';
import * as path from 'path';

function getPlatform(): string {
  let platform = '';
  if( process.env.ANDROID_ARGUMENT || process.env.ANDROID_ROOT ) {
    platform = 'android';
  } else platform = os.platform();
  return platform;
}
const platform = getPlatform();

export function isLinux(): boolean { 
  return platform === 'linux';
}

export function isWindows(): boolean { 
  return platform === 'win32';
}

export function isDarwin(): boolean {
  return platform === 'darwin';
}

export function isAndroid(): boolean {
  return platform === 'android';
}

export function useEpoll(): boolean {
  return isLinux() || isAndroid();
}

export function useAfUnixSockets(): boolean {
  return isLinux() || isDarwin() || isAndroid();
} 


