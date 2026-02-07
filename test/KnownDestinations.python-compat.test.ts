/**
 * Focused Python-TypeScript Binary Compatibility Tests for Known Destinations
 * 
 * Tests the saveKnownDestinations() and loadKnownDestinations() methods
 * for binary format compatibility with Python RNS implementation.
 * 
 * NOTE: This test requires Identity.saveKnownDestinations() and Identity.loadKnownDestinations()
 * to have their 'private' keyword commented out temporarily.
 */

import { spawnSync } from 'child_process';
import * as path from 'path';
import * as fs from 'fs';
import { Identity } from '../src/Identity';
import { Reticulum } from '../src/Reticulum';
import { BufferMap } from 'buffer-collections';

// Helper to run Python script and get JSON result
function runPythonOp(scriptName: string, ...args: string[]): any {
  const scriptPath = path.join(__dirname, 'python-helpers', scriptName);
  const pythonCmd = process.platform === 'win32' 
    ? 'C:\\Users\\jvavruska\\AppData\\Local\\Programs\\Python\\Python313\\python.exe'
    : 'python3';
  
  try {
    const result = spawnSync(pythonCmd, [scriptPath, ...args], {
      encoding: 'utf-8',
      maxBuffer: 10 * 1024 * 1024
    });
    
    if (result.error) {
      throw result.error;
    }
    
    if (result.status !== 0) {
      console.error('Python stderr:', result.stderr);
      console.error('Python stdout:', result.stdout);
      throw new Error(`Python process exited with code ${result.status}: ${result.stderr}`);
    }
    
    return JSON.parse(result.stdout);
  } catch (error: any) {
    console.error('Python execution error:', error.message);
    throw error;
  }
}

// Helper to ensure tmp directory exists
function ensureTmpDir() {
  const tmpDir = path.join(__dirname, '..', 'tmp', 'python-compatibility');
  if (!fs.existsSync(tmpDir)) {
    fs.mkdirSync(tmpDir, { recursive: true });
  }
  return tmpDir;
}

// Mock destination hashes (16 bytes each) - realistic random-looking data
const MOCK_DEST_HASHES = [
  Buffer.from('3f8a92c7e1d4b6f5a2c9e7d3f1b8a4c2', 'hex'),
  Buffer.from('d7e2f9a1c3b5d8e4f6a9c2d5e8f1a3b7', 'hex'),
  Buffer.from('b4c8d2e6f1a5b9c3d7e1f5a9b2c6d8e4', 'hex'),
  Buffer.from('e9f3a7b1c5d9e2f6a8b4c7d1e5f9a2b6', 'hex'),
];

// Mock destination data tuples: [timestamp, packet_hash, public_key, app_data]
// Format matches Python: [number, Buffer (packet_hash), Buffer (public_key), Buffer | undefined (app_data)]
// app_data is app_name + aspect concatenated (or just app_name if no aspect, or undefined)
const MOCK_DEST_DATA = [
  [1234567890, Buffer.from('a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6', 'hex'), Buffer.from('a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2c3d4', 'hex'), Buffer.concat([Buffer.from('app1'), Buffer.from('aspect1')])],
  [1234567891, Buffer.from('f1e2d3c4b5a69788d9c0b1a2f3e4d5c6', 'hex'), Buffer.from('f1e2d3c4b5a69788d9c0b1a2f3e4d5c6b7a89900a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5f6a7b8c9d0e1f2a3b4', 'hex'), Buffer.concat([Buffer.from('app2'), Buffer.from('aspect2')])],
  [1234567892, Buffer.from('1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6', 'hex'), Buffer.from('1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c2d3e4f5a6b7c8d9e0f1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c2d3e4f5a6b7c8d9e0f1a2b3c4d', 'hex'), Buffer.from('app3')],
  [1234567893, Buffer.from('9f8e7d6c5b4a39281726150403121a0b', 'hex'), Buffer.from('9f8e7d6c5b4a39281726150403121a0bc0d1e2f3a4b5c6d7e8f9a0b1c2d3e4f5a6b7c8d9e0f1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c2d3e4f5a6b7', 'hex'), Buffer.concat([Buffer.from('app4'), Buffer.from('aspect4')])],
] as [number, Buffer, Buffer, Buffer | undefined][];

// Helper to create Python known_destinations file
function createPythonKnownDestFile(filePath: string): any {
  const destData = MOCK_DEST_HASHES.map((hash, i) => {
    const [timestamp, packetHash, publicKey, appData] = MOCK_DEST_DATA[i];
    
    // Split appData back into app_name and aspect for Python (which expects them separately in the helper)
    // Python will concatenate them back into app_data
    let appName = '';
    let aspect = '';
    if (appData) {
      // For simplicity, we know the structure: 'app1' (4 bytes) + 'aspect1' (7 bytes)
      // Or just 'app3' (4 bytes)
      const appDataStr = appData.toString();
      if (appDataStr.includes('aspect')) {
        appName = appDataStr.substring(0, 4); // 'app1', 'app2', 'app3', 'app4'
        aspect = appDataStr.substring(4);     // 'aspect1', 'aspect2', '', 'aspect4'
      } else {
        appName = appDataStr;
        aspect = '';
      }
    }
    
    return {
      dest_hash: hash.toString('hex'),
      timestamp,
      packet_hash: packetHash.toString('hex'),
      public_key: publicKey.toString('hex'),
      app_name: Buffer.from(appName).toString('hex'),
      aspect: Buffer.from(aspect).toString('hex')
    };
  });
  
  return runPythonOp('create_known_destinations.py', filePath, JSON.stringify(destData));
}

describe('Known Destinations Persistence - Binary Compatibility', () => {
  let tmpDir: string;
  let originalStoragePath: string;

  beforeAll(() => {
    tmpDir = ensureTmpDir();
    originalStoragePath = Reticulum.storagepath;
    Reticulum.storagepath = tmpDir;
  });

  afterAll(() => {
    Reticulum.storagepath = originalStoragePath;
    // Clean up test directory
    const testFile = path.join(tmpDir, 'known_destinations');
    if (fs.existsSync(testFile)) {
      // fs.unlinkSync(testFile);
    }
    // Clear known destinations to release any handles
    (Identity as any).knownDestinations.clear();
  });

  describe('Step 1: Python creates file, TypeScript reads it', () => {
    it('should read Python-created known_destinations file', () => {
      // Clear any existing data
      (Identity as any).knownDestinations = new BufferMap();
      
      // Have Python create the file
      const filePath = path.join(tmpDir, 'known_destinations');
      const result = createPythonKnownDestFile(filePath);
      
      expect(result.success).toBe(true);
      expect(result.count).toBe(4);
      
      // TypeScript reads it
      Identity.loadKnownDestinations();
      
      // Verify TypeScript loaded all 4 entries
      expect((Identity as any).knownDestinations.size).toBe(4);
      
      // Verify each entry can be retrieved
      for (let i = 0; i < MOCK_DEST_HASHES.length; i++) {
        const loaded = (Identity as any).knownDestinations.get(MOCK_DEST_HASHES[i]);
        expect(loaded).toBeDefined();
        expect(loaded[0]).toBe(MOCK_DEST_DATA[i][0]); // timestamp
        // Note: loaded[1] is packet_hash, loaded[2] is public_key, loaded[3] is app_data
      }
    });
  });

  describe('Step 2: TypeScript creates file matching Python format', () => {
    it('should produce binary-identical file to Python', async () => {
      // Delete existing file to ensure clean state
      const tsFile = path.join(tmpDir, 'known_destinations');
      try {
        fs.unlinkSync(tsFile);
      } catch (e) {
        // File doesn't exist, that's fine
      }
      
      // Clear any existing data
      (Identity as any).knownDestinations = new BufferMap();
      
      // Populate TypeScript known destinations
      for (let i = 0; i < MOCK_DEST_HASHES.length; i++) {
        (Identity as any).knownDestinations.set(MOCK_DEST_HASHES[i], MOCK_DEST_DATA[i]);
      }
      
      // TypeScript saves the file
      await Identity.saveKnownDestinations();
      
      // Create Python reference file in a different location
      const pyFile = path.join(tmpDir, 'known_destinations_py_ref');
      const pyResult = createPythonKnownDestFile(pyFile);
      
      expect(pyResult.success).toBe(true);
      
      // Compare files byte-by-byte
      const tsBytes = fs.readFileSync(tsFile);
      const pyBytes = fs.readFileSync(pyFile);
      
      expect(tsBytes.toString('hex')).toBe(pyBytes.toString('hex'));
      expect(tsBytes.length).toBe(pyBytes.length);
      
      // Clean up Python reference file
      // fs.unlinkSync(pyFile);
    });
  });
});
