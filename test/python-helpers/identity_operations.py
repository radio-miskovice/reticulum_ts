#!/usr/bin/env python3
"""
Python helper script for Identity compatibility testing.
Performs Identity operations and outputs results as JSON.
"""

import sys
import json
import os

# Suppress ALL RNS output to both stdout and stderr
import logging
logging.disable(logging.CRITICAL)

# Redirect RNS logs to null
import io
class NullWriter:
    def write(self, txt):
        pass
    def flush(self):
        pass

# Save original streams
_original_stdout = sys.stdout
_original_stderr = sys.stderr

# Suppress during import
sys.stdout = NullWriter()
sys.stderr = NullWriter()

# Suppress RNS logging via environment
os.environ['RNS_LOG_LEVEL'] = '0'
os.environ['RNS_LOG_DEST'] = '/dev/null'

import RNS

# Restore streams for our own output
sys.stdout = _original_stdout
sys.stderr = _original_stderr


def from_bytes(private_key_hex):
    """Create identity from private key bytes"""
    private_key = bytes.fromhex(private_key_hex)
    identity = RNS.Identity.from_bytes(private_key)
    
    return {
        'public_key': identity.get_public_key().hex(),
        'private_key': identity.get_private_key().hex(),
        'hash': identity.hash.hex(),
    }


def get_keys(private_key_hex):
    """Get public and private keys from identity"""
    private_key = bytes.fromhex(private_key_hex)
    identity = RNS.Identity.from_bytes(private_key)
    
    return {
        'public_key': identity.get_public_key().hex(),
        'private_key': identity.get_private_key().hex(),
    }


def sign(private_key_hex, message_hex):
    """Sign a message"""
    private_key = bytes.fromhex(private_key_hex)
    identity = RNS.Identity.from_bytes(private_key)
    message = bytes.fromhex(message_hex)
    
    signature = identity.sign(message)
    
    return {
        'signature': signature.hex(),
        'length': len(signature),
    }


def verify(private_key_hex, message_hex, signature_hex):
    """Verify a signature"""
    private_key = bytes.fromhex(private_key_hex)
    identity = RNS.Identity.from_bytes(private_key)
    message = bytes.fromhex(message_hex)
    signature = bytes.fromhex(signature_hex)
    
    valid = identity.validate(signature, message)
    
    return {
        'valid': valid,
    }


def encrypt(private_key_hex, plaintext_hex):
    """Encrypt plaintext"""
    private_key = bytes.fromhex(private_key_hex)
    identity = RNS.Identity.from_bytes(private_key)
    plaintext = bytes.fromhex(plaintext_hex)
    
    ciphertext = identity.encrypt(plaintext)
    
    return {
        'ciphertext': ciphertext.hex(),
        'length': len(ciphertext),
    }


def decrypt(private_key_hex, ciphertext_hex):
    """Decrypt ciphertext"""
    private_key = bytes.fromhex(private_key_hex)
    identity = RNS.Identity.from_bytes(private_key)
    ciphertext = bytes.fromhex(ciphertext_hex)
    
    try:
        plaintext = identity.decrypt(ciphertext)
        if plaintext:
            return {
                'success': True,
                'plaintext': plaintext.hex(),
            }
        else:
            return {
                'success': False,
            }
    except Exception:
        return {
            'success': False,
        }


def encrypt_decrypt(private_key_hex, plaintext_hex):
    """Encrypt and decrypt roundtrip test"""
    private_key = bytes.fromhex(private_key_hex)
    identity = RNS.Identity.from_bytes(private_key)
    plaintext = bytes.fromhex(plaintext_hex)
    
    ciphertext = identity.encrypt(plaintext)
    decrypted = identity.decrypt(ciphertext)
    
    return {
        'ciphertext': ciphertext.hex(),
        'ciphertext_length': len(ciphertext),
        'decrypted': decrypted.hex() if decrypted else None,
        'match': decrypted == plaintext if decrypted else False,
    }


def full_hash(data_hex):
    """Compute full hash"""
    data = bytes.fromhex(data_hex)
    hash_result = RNS.Identity.full_hash(data)
    
    return {
        'hash': hash_result.hex(),
        'length': len(hash_result),
    }


def truncated_hash(data_hex):
    """Compute truncated hash"""
    data = bytes.fromhex(data_hex)
    hash_result = RNS.Identity.truncated_hash(data)
    
    return {
        'hash': hash_result.hex(),
        'length': len(hash_result),
    }


def save_identity(private_key_hex, file_path):
    """Save identity to file"""
    private_key = bytes.fromhex(private_key_hex)
    identity = RNS.Identity.from_bytes(private_key)
    
    identity.to_file(file_path)
    
    return {
        'success': True,
        'path': file_path,
    }


def load_identity(file_path):
    """Load identity from file"""
    identity = RNS.Identity.from_file(file_path)
    
    if identity:
        return {
            'success': True,
            'public_key': identity.get_public_key().hex(),
            'private_key': identity.get_private_key().hex(),
            'hash': identity.hash.hex(),
        }
    else:
        return {
            'success': False,
        }


def save_known_destinations(file_path, mock_data_json):
    """Save known destinations to file with mock data including full structure"""
    import umsgpack as msgpack
    
    mock_data = json.loads(mock_data_json)
    
    # Build destinations dict with full structure: {dest_hash: [timestamp, public_key, app_name, aspect]}
    destinations = {}
    for item in mock_data:
        dest_hash = bytes.fromhex(item['dest_hash'])
        timestamp = item['timestamp']
        public_key = bytes.fromhex(item['public_key'])
        app_name = bytes.fromhex(item['app_name'])
        aspect = bytes.fromhex(item['aspect']) if item.get('aspect') else None
        
        # Store as tuple matching RNS format: [timestamp, public_key, app_name, aspect]
        destinations[dest_hash] = [timestamp, public_key, app_name, aspect]
    
    # Save using msgpack
    with open(file_path, 'wb') as f:
        f.write(msgpack.packb(destinations))
    
    return {
        'success': True,
        'count': len(destinations),
        'path': file_path,
    }


def load_known_destinations(file_path):
    """Load known destinations from file"""
    import umsgpack as msgpack
    
    try:
        with open(file_path, 'rb') as f:
            destinations = msgpack.unpackb(f.read())
        
        # Convert to list for JSON serialization
        data = []
        for dest_hash, dest_data in destinations.items():
            data.append({
                'dest_hash': dest_hash.hex(),
                'timestamp': dest_data[0],
                'public_key': dest_data[1].hex(),
                'app_name': dest_data[2].hex(),
                'aspect': dest_data[3].hex() if dest_data[3] else None,
            })
        
        return {
            'success': True,
            'count': len(destinations),
            'data': data,
        }
    except Exception as e:
        return {
            'success': False,
            'error': str(e),
        }


def main():
    if len(sys.argv) < 2:
        print(json.dumps({'error': 'No operation specified'}))
        sys.exit(1)
    
    operation = sys.argv[1]
    
    try:
        if operation == 'from_bytes':
            private_key_hex = sys.argv[2]
            result = from_bytes(private_key_hex)
        
        elif operation == 'get_keys':
            private_key_hex = sys.argv[2]
            result = get_keys(private_key_hex)
        
        elif operation == 'sign':
            private_key_hex = sys.argv[2]
            message_hex = sys.argv[3]
            result = sign(private_key_hex, message_hex)
        
        elif operation == 'verify':
            private_key_hex = sys.argv[2]
            message_hex = sys.argv[3]
            signature_hex = sys.argv[4]
            result = verify(private_key_hex, message_hex, signature_hex)
        
        elif operation == 'encrypt':
            private_key_hex = sys.argv[2]
            plaintext_hex = sys.argv[3]
            result = encrypt(private_key_hex, plaintext_hex)
        
        elif operation == 'decrypt':
            private_key_hex = sys.argv[2]
            ciphertext_hex = sys.argv[3]
            result = decrypt(private_key_hex, ciphertext_hex)
        
        elif operation == 'encrypt_decrypt':
            private_key_hex = sys.argv[2]
            plaintext_hex = sys.argv[3]
            result = encrypt_decrypt(private_key_hex, plaintext_hex)
        
        elif operation == 'full_hash':
            data_hex = sys.argv[2]
            result = full_hash(data_hex)
        
        elif operation == 'truncated_hash':
            data_hex = sys.argv[2]
            result = truncated_hash(data_hex)
        
        elif operation == 'save_identity':
            private_key_hex = sys.argv[2]
            file_path = sys.argv[3]
            result = save_identity(private_key_hex, file_path)
        
        elif operation == 'load_identity':
            file_path = sys.argv[2]
            result = load_identity(file_path)
        
        elif operation == 'save_known_destinations':
            file_path = sys.argv[2]
            mock_data_json = sys.argv[3]
            result = save_known_destinations(file_path, mock_data_json)
        
        elif operation == 'load_known_destinations':
            file_path = sys.argv[2]
            result = load_known_destinations(file_path)
        
        else:
            result = {'error': f'Unknown operation: {operation}'}
        
        print(json.dumps(result))
    
    except Exception as e:
        print(json.dumps({'error': str(e), 'type': type(e).__name__}))
        sys.exit(1)


if __name__ == '__main__':
    main()
