/**
 * Comprehensive Reticulum Startup/Shutdown Test with DEBUG Logging
 * Tests full initialization and teardown cycle with detailed logging
 */

import { Reticulum } from '../src/Reticulum';
import { setLoglevel, setLogdest, LogLevel, LogDestination } from '../src/RNS';
import * as path from 'path';

describe('Reticulum DEBUG Startup/Shutdown', () => {
  const configDir = path.join(__dirname, '..', 'tmp');

  test('should start Reticulum with DEBUG logging, run 10s, then shutdown', async () => {
    // Set log level to DEBUG and output to stdout
    setLoglevel(LogLevel.DEBUG);
    setLogdest(LogDestination.LOG_STDOUT);
    
      // console.log('='.repeat(80));
      // console.log('STARTING RETICULUM DEBUG STARTUP TEST');
      // console.log('='.repeat(80));
      // console.log(`Config directory: ${configDir}`);
      // console.log(`Log level: DEBUG (${LogLevel.DEBUG})`);
      // console.log(`Using test_config (transport enabled, shared instance per config)`);
      // console.log('='.repeat(80));
    
    // Create Reticulum - transport and shared settings come from test_config
    const reticulum = await Reticulum.create({ 
      configdir: configDir, 
      alternateConfig: 'test_config'
    });
    
    expect(reticulum).toBeDefined();
    // console.log('='.repeat(80));
    // console.log('RETICULUM INITIALIZATION COMPLETE');
    // console.log('='.repeat(80));
    
    // Wait 10 seconds as requested
    console.log('Running for 10 seconds...');
    await new Promise(resolve => setTimeout(resolve, 10000));
    
    // console.log('='.repeat(80));
    // console.log('STARTING RETICULUM SHUTDOWN');
    // console.log('='.repeat(80));
    
    // Shutdown
    await Reticulum.exitHandler();
    
    // console.log('='.repeat(80));
    // console.log('RETICULUM SHUTDOWN COMPLETE');
    // console.log('='.repeat(80));
  }, 30000); // 30 second timeout
});
