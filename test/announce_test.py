#!/usr/bin/env python3
"""
Test Announce Script

Creates a test destination and announces it every 60 seconds.
This will use the local Python Reticulum instance to send announces
that should propagate through the transport node to the TypeScript test instance.

Usage:
    python announce_test.py
"""

import RNS
import time
import sys

def main():
    print("=== Reticulum Test Announce Script ===")
    print("Initializing Reticulum...")
    
    try:
        # Initialize Reticulum with CRITICAL log level to suppress multicast errors
        # RNS.LOG_CRITICAL = 0, only shows critical errors
        reticulum = RNS.Reticulum(loglevel=RNS.LOG_CRITICAL)
        print(f"Reticulum initialized: {reticulum}")
        
        # Create a test identity
        identity = RNS.Identity()
        print(f"Created identity: {RNS.prettyhexrep(identity.hash)}")
        
        # Create a test destination: test.announce
        destination = RNS.Destination(
            identity, 
            RNS.Destination.IN,
            RNS.Destination.SINGLE,
            "test", "announce"
        )
        
        print(f"Created destination: test.announce")
        print(f"Destination hash: {RNS.prettyhexrep(destination.hash)}")
        print("\nStarting announce loop (every 60 seconds)...")
        print("Press Ctrl+C to stop\n")
        
        count = 0
        while True:
            count += 1
            timestamp = time.strftime('%Y-%m-%d %H:%M:%S')
            print(f"[{timestamp}] Announce #{count}: {RNS.prettyhexrep(destination.hash)}")
            
            # Announce with optional app data
            app_data = f"Test announce #{count}".encode('utf-8')
            destination.announce(app_data=app_data)
            
            # Wait 60 seconds
            time.sleep(60)
            
    except KeyboardInterrupt:
        print("\n\nShutting down...")
        sys.exit(0)
    except Exception as e:
        print(f"\nError: {e}")
        import traceback
        traceback.print_exc()
        sys.exit(1)

if __name__ == "__main__":
    main()
