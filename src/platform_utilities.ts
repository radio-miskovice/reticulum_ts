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

// TypeScript implementation of platform utilities from Reticulum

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

//this function has no use in reticulum-ts, but is kept for parity with reticulum-python
export function useEpoll(): boolean {
  return isLinux() || isAndroid();
}

export function useAfUnixSockets(): boolean {
  return isLinux() || isDarwin() || isAndroid();
} 

/**
 * Get the interface index for a given interface name
 * 
 * On Windows, Node.js interface names can be UUIDs (like "{GUID}") which don't
 * work with socket operations that require numeric interface indexes. This function
 * extracts the scopeid from IPv6 addresses which provides the correct interface index.
 * 
 * On Unix-like systems, interface names can be used directly with %ifname syntax,
 * so this function returns 0 to indicate name-based resolution.
 * 
 * @param {string} ifname - Interface name
 * @returns {number} Interface index, or 0 if name-based resolution should be used
 */
export function getInterfaceIndex(ifname: string): number {
  const networkInterfaces = os.networkInterfaces();
  
  // On Windows, Node.js provides scopeid in the address info
  if (isWindows()) {
    for (const [name, addresses] of Object.entries(networkInterfaces)) {
      if (name === ifname && addresses) {
        // Find any IPv6 address with a scopeid
        for (const addr of addresses) {
          if (addr.family === 'IPv6' && addr.scopeid !== undefined) {
            return addr.scopeid;
          }
        }
      }
    }
    // If no scopeid found, return 0 (will cause issues, but better than crashing)
    return 0;
  }
  
  // On Unix-like systems, we can rely on the interface name directly
  // Node.js doesn't expose if_nametoindex, but for IPv6 zone IDs we can use the name
  // The actual index resolution happens in the kernel when using %ifname syntax
  return 0; // Return 0 to indicate name-based resolution should be used
}

/**
 * Get the IPv6 zone identifier for an interface
 * On Windows this returns the numeric interface index
 * On other platforms it returns the interface name
 * @param {string} ifname - Interface name  
 * @returns {string} Zone identifier (numeric index on Windows, name on Unix)
 */
export function getIPv6ZoneId(ifname: string): string {
  if (isWindows()) {
    const index = getInterfaceIndex(ifname);
    return index > 0 ? index.toString() : ifname;
  }
  return ifname;
}

/**
 * Format an IPv6 address with zone identifier for the current platform
 * @param {string} address - IPv6 address (without zone)
 * @param {string} ifname - Interface name
 * @returns {string} IPv6 address with proper zone identifier (e.g., "fe80::1%eth0" or "fe80::1%5")
 */
export function formatIPv6WithZone(address: string, ifname: string): string {
  return `${address}%${getIPv6ZoneId(ifname)}`;
}
