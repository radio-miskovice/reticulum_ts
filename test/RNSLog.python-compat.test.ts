/**
 * RNS.log() Python Compatibility Tests
 * 
 * Tests that RNS.rnsLog() correctly filters messages based on log level,
 * matching the behavior of Python's RNS.log() function.
 */

import { spawnSync } from 'child_process';
import * as path from 'path';
import * as fs from 'fs';
import * as RNS from '../src/RNS';

describe('RNS.log() - Python Compatibility', () => {
  const testDir = path.join(__dirname, '..', 'tmp', 'python-compatibility');
  const pythonHelper = path.join(__dirname, 'python-helpers', 'test_log_filtering.py');
  
  beforeAll(() => {
    // Ensure test directory exists
    if (!fs.existsSync(testDir)) {
      fs.mkdirSync(testDir, { recursive: true });
    }
  });

  describe('Log Level Filtering', () => {
    const testCases = [
      { level: RNS.LogLevel.CRITICAL, name: 'CRITICAL', value: 0 },
      { level: RNS.LogLevel.ERROR, name: 'ERROR', value: 1 },
      { level: RNS.LogLevel.WARNING, name: 'WARNING', value: 2 },
      { level: RNS.LogLevel.NOTICE, name: 'NOTICE', value: 3 },
      { level: RNS.LogLevel.INFO, name: 'INFO', value: 4 },
      { level: RNS.LogLevel.VERBOSE, name: 'VERBOSE', value: 5 },
      { level: RNS.LogLevel.DEBUG, name: 'DEBUG', value: 6 },
      { level: RNS.LogLevel.EXTREME, name: 'EXTREME', value: 7 }
    ];

    testCases.forEach(({ level, name, value }) => {
      test(`TypeScript: should filter messages correctly when loglevel=${name}`, () => {
        // Redirect console.log to capture output
        const logOutput: string[] = [];
        const originalConsoleLog = console.log;
        console.log = (msg: string) => { logOutput.push(msg); };

        try {
          RNS.setLoglevel(level);

          // Try to log messages at all levels
          RNS.rnsLog('Critical message', RNS.LogLevel.CRITICAL);
          RNS.rnsLog('Error message', RNS.LogLevel.ERROR);
          RNS.rnsLog('Warning message', RNS.LogLevel.WARNING);
          RNS.rnsLog('Notice message', RNS.LogLevel.NOTICE);
          RNS.rnsLog('Info message', RNS.LogLevel.INFO);
          RNS.rnsLog('Verbose message', RNS.LogLevel.VERBOSE);
          RNS.rnsLog('Debug message', RNS.LogLevel.DEBUG);
          RNS.rnsLog('Extreme message', RNS.LogLevel.EXTREME);

          // Count how many messages were actually logged
          const loggedCount = logOutput.length;
          
          // When loglevel is set to X, messages with level <= X should be logged
          // So we expect (value + 1) messages (levels 0 through value)
          const expectedCount = value + 1;
          
          expect(loggedCount).toBe(expectedCount);

          // Verify the correct messages were logged
          for (let i = 0; i <= value; i++) {
            const expectedMsg = testCases[i].name.charAt(0) + testCases[i].name.slice(1).toLowerCase() + ' message';
            const found = logOutput.some(log => log.includes(expectedMsg));
            expect(found).toBe(true);
          }

          // Verify messages above the threshold were NOT logged
          for (let i = value + 1; i < testCases.length; i++) {
            const shouldNotLog = testCases[i].name.charAt(0) + testCases[i].name.slice(1).toLowerCase() + ' message';
            const found = logOutput.some(log => log.includes(shouldNotLog));
            expect(found).toBe(false);
          }
        } finally {
          console.log = originalConsoleLog;
        }
      });

      test(`Python: should filter messages correctly when loglevel=${name}`, () => {
        // Run Python script to test log filtering
        const pythonCmd = process.platform === 'win32' 
          ? 'C:\\Users\\jvavruska\\AppData\\Local\\Programs\\Python\\Python313\\python.exe'
          : 'python3';
        const result = spawnSync(
          pythonCmd,
          [pythonHelper, value.toString()],
          { encoding: 'utf-8', cwd: testDir }
        );

        if (result.error) {
          throw new Error(`Failed to run Python helper: ${result.error.message}`);
        }

        if (result.status !== 0) {
          throw new Error(`Python helper exited with code ${result.status}:\n${result.stderr}`);
        }

        // Parse output - Python helper returns count and filtered messages
        const output = result.stdout.trim();
        const lines = output.split('\n');
        const countLine = lines.find(l => l.startsWith('COUNT:'));
        const messagesLine = lines.find(l => l.startsWith('MESSAGES:'));

        expect(countLine).toBeDefined();
        expect(messagesLine).toBeDefined();

        const pythonCount = parseInt(countLine!.split(':')[1]);
        const pythonMessages = messagesLine!.split(':')[1].split(',').filter(m => m.trim());

        // Should log (value + 1) messages (levels 0 through value)
        const expectedCount = value + 1;
        expect(pythonCount).toBe(expectedCount);
        expect(pythonMessages.length).toBe(expectedCount);
      });

      test(`Compatibility: TypeScript and Python filter identically at loglevel=${name}`, () => {
        // TypeScript filtering
        const tsLogOutput: string[] = [];
        const originalConsoleLog = console.log;
        console.log = (msg: string) => { tsLogOutput.push(msg); };

        try {
          RNS.setLoglevel(level);
          RNS.rnsLog('Critical message', RNS.LogLevel.CRITICAL);
          RNS.rnsLog('Error message', RNS.LogLevel.ERROR);
          RNS.rnsLog('Warning message', RNS.LogLevel.WARNING);
          RNS.rnsLog('Notice message', RNS.LogLevel.NOTICE);
          RNS.rnsLog('Info message', RNS.LogLevel.INFO);
          RNS.rnsLog('Verbose message', RNS.LogLevel.VERBOSE);
          RNS.rnsLog('Debug message', RNS.LogLevel.DEBUG);
          RNS.rnsLog('Extreme message', RNS.LogLevel.EXTREME);
        } finally {
          console.log = originalConsoleLog;
        }

        // Python filtering
        const pythonCmd = process.platform === 'win32' 
          ? 'C:\\Users\\jvavruska\\AppData\\Local\\Programs\\Python\\Python313\\python.exe'
          : 'python3';
        const result = spawnSync(
          pythonCmd,
          [pythonHelper, value.toString()],
          { encoding: 'utf-8', cwd: testDir }
        );

        expect(result.status).toBe(0);

        const output = result.stdout.trim();
        const lines = output.split('\n');
        const countLine = lines.find(l => l.startsWith('COUNT:'));
        const pythonCount = parseInt(countLine!.split(':')[1]);

        // Both should log the same number of messages
        expect(tsLogOutput.length).toBe(pythonCount);
        expect(tsLogOutput.length).toBe(value + 1);
      });
    });

    test('TypeScript: LOG_NONE should suppress all messages', () => {
      const logOutput: string[] = [];
      const originalConsoleLog = console.log;
      console.log = (msg: string) => { logOutput.push(msg); };

      try {
        RNS.setLoglevel(RNS.LogLevel.NONE);

        RNS.rnsLog('Critical message', RNS.LogLevel.CRITICAL);
        RNS.rnsLog('Error message', RNS.LogLevel.ERROR);
        RNS.rnsLog('Warning message', RNS.LogLevel.WARNING);

        expect(logOutput.length).toBe(0);
      } finally {
        console.log = originalConsoleLog;
      }
    });

    test('Python: LOG_NONE should suppress all messages', () => {
      const pythonCmd = process.platform === 'win32' 
        ? 'C:\\Users\\jvavruska\\AppData\\Local\\Programs\\Python\\Python313\\python.exe'
        : 'python3';
      const result = spawnSync(
        pythonCmd,
        [pythonHelper, '-1'], // LOG_NONE = -1
        { encoding: 'utf-8', cwd: testDir }
      );

      expect(result.status).toBe(0);

      const output = result.stdout.trim();
      const countLine = output.split('\n').find(l => l.startsWith('COUNT:'));
      const pythonCount = parseInt(countLine!.split(':')[1]);

      expect(pythonCount).toBe(0);
    });
  });

  describe('Log Message Format', () => {
    test('TypeScript: should include level name in message', () => {
      const logOutput: string[] = [];
      const originalConsoleLog = console.log;
      console.log = (msg: string) => { logOutput.push(msg); };

      try {
        RNS.setLoglevel(RNS.LogLevel.INFO);
        RNS.rnsLog('Test message', RNS.LogLevel.NOTICE);

        expect(logOutput.length).toBe(1);
        expect(logOutput[0]).toContain('[Notice]');
        expect(logOutput[0]).toContain('Test message');
      } finally {
        console.log = originalConsoleLog;
      }
    });

    test('TypeScript: should include timestamp in message', () => {
      const logOutput: string[] = [];
      const originalConsoleLog = console.log;
      console.log = (msg: string) => { logOutput.push(msg); };

      try {
        RNS.setLoglevel(RNS.LogLevel.INFO);
        RNS.rnsLog('Test message', RNS.LogLevel.INFO);

        expect(logOutput.length).toBe(1);
        // Should start with timestamp in brackets [...]
        expect(logOutput[0]).toMatch(/^\[.*\]/);
      } finally {
        console.log = originalConsoleLog;
      }
    });
  });

  afterAll(() => {
    // Reset loglevel to default
    RNS.setLoglevel(RNS.LogLevel.INFO);
  });
});
