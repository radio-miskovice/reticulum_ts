#!/usr/bin/env python3
"""
Helper script to create a known_destinations file using Python's RNS implementation.
This generates a reference file that TypeScript should be able to read.
"""
import sys
import os
import json

# Suppress RNS logging
sys.stdout = open(os.devnull, 'w')
sys.stderr = open(os.devnull, 'w')

import RNS
import umsgpack

# Restore stdout/stderr for JSON output
sys.stdout = sys.__stdout__
sys.stderr = sys.__stderr__

def create_known_destinations_file(output_path, dest_data):
    """
    Create a known_destinations file in Python's format.
    
    Args:
        output_path: Path where to save the file
        dest_data: List of [dest_hash_hex, timestamp, public_key_hex, app_name_hex, aspect_hex]
    """
    # Build the dictionary with bytes keys
    known_destinations = {}
    
    for entry in dest_data:
        dest_hash = bytes.fromhex(entry['dest_hash'])
        timestamp = entry['timestamp']
        packet_hash = bytes.fromhex(entry['packet_hash'])
        public_key = bytes.fromhex(entry['public_key'])
        app_name = bytes.fromhex(entry['app_name']) if entry['app_name'] else None
        aspect = bytes.fromhex(entry['aspect']) if entry['aspect'] else None
        
        # Python format: dict with bytes keys, values are [timestamp, packet_hash, public_key, app_data]
        # app_data is app_name + aspect (or just app_name if no aspect)
        if app_name:
            if aspect:
                app_data = app_name + aspect
            else:
                app_data = app_name
        else:
            app_data = None
            
        known_destinations[dest_hash] = [timestamp, packet_hash, public_key, app_data]
    
    # Encode and save
    encoded = umsgpack.packb(known_destinations)
    with open(output_path, 'wb') as f:
        f.write(encoded)
    
    return {
        'success': True,
        'path': output_path,
        'count': len(known_destinations),
        'size': len(encoded),
        'hex': encoded.hex()
    }

if __name__ == '__main__':
    if len(sys.argv) < 2:
        print(json.dumps({'success': False, 'error': 'Missing arguments'}))
        sys.exit(1)
    
    try:
        output_path = sys.argv[1]
        dest_data = json.loads(sys.argv[2])
        
        result = create_known_destinations_file(output_path, dest_data)
        print(json.dumps(result))
    except Exception as e:
        print(json.dumps({'success': False, 'error': str(e)}))
        sys.exit(1)
