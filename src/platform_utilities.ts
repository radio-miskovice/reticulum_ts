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

export function useEpoll(): boolean {
  return isLinux() || isAndroid();
}

export function useAfUnixSockets(): boolean {
  return isLinux() || isDarwin() || isAndroid();
} 


