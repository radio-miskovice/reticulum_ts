#!/usr/bin/env python3
"""
Python helper script for Packet compatibility testing.
Performs packet operations and outputs results as JSON for comparison with TypeScript.
"""

import sys
import json
import os
import tempfile
import shutil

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

# Add the workspace to path to use installed RNS
import RNS

# Restore streams for our own output
sys.stdout = _original_stdout
sys.stderr = _original_stderr

# Global Reticulum instance
_reticulum = None
_temp_dir = None

def get_reticulum():
    """Get or create Reticulum instance with suppressed output"""
    global _reticulum, _temp_dir
    if _reticulum is None:
        # Suppress output during initialization
        sys.stdout = NullWriter()
        sys.stderr = NullWriter()
        
        try:
            # Create temporary directory for Reticulum storage
            _temp_dir = tempfile.mkdtemp(prefix='rns_test_')
            _reticulum = RNS.Reticulum(configdir=_temp_dir)
        finally:
            # Restore streams
            sys.stdout = _original_stdout
            sys.stderr = _original_stderr
    
    return _reticulum

def create_identity():
    """Create a test identity and return its details"""
    identity = RNS.Identity()
    
    return {
        'hash': identity.hash.hex(),
        'hexhash': identity.hexhash,
        'public_key': identity.get_public_key().hex(),
        'private_key': identity.get_private_key().hex() if identity.prv else None
    }

def create_destination(identity_bytes, app_name, *aspects):
    """Create a destination from identity bytes"""
    get_reticulum()  # Ensure Reticulum is initialized
    identity = RNS.Identity.from_bytes(bytes.fromhex(identity_bytes))
    destination = RNS.Destination(
        identity,
        RNS.Destination.IN,
        RNS.Destination.SINGLE,
        app_name,
        *aspects
    )
    
    return {
        'hash': destination.hash.hex(),
        'name': destination.name,
        'hexhash': destination.hexhash
    }

def pack_data_packet(identity_bytes, app_name, data_hex, aspects=[]):
    """Pack a DATA packet and return its structure"""
    get_reticulum()  # Ensure Reticulum is initialized
    identity = RNS.Identity.from_bytes(bytes.fromhex(identity_bytes))
    destination = RNS.Destination(
        identity,
        RNS.Destination.IN,
        RNS.Destination.SINGLE,
        app_name,
        *aspects
    )
    
    data = bytes.fromhex(data_hex)
    packet = RNS.Packet(destination, data)
    packet.pack()
    
    return {
        'raw': packet.raw.hex(),
        'header': packet.header.hex(),
        'ciphertext': packet.ciphertext.hex(),
        'packet_hash': packet.packet_hash.hex(),
        'destination_hash': packet.destination_hash.hex(),
        'hops': packet.hops,
        'header_type': packet.header_type,
        'packet_type': packet.packet_type,
        'transport_type': packet.transport_type,
        'context': packet.context,
        'flags': packet.flags,
        'raw_length': len(packet.raw)
    }

def pack_announce_packet(identity_bytes, app_name, data_hex, aspects=[]):
    """Pack an ANNOUNCE packet and return its structure"""
    get_reticulum()  # Ensure Reticulum is initialized
    identity = RNS.Identity.from_bytes(bytes.fromhex(identity_bytes))
    destination = RNS.Destination(
        identity,
        RNS.Destination.IN,
        RNS.Destination.SINGLE,
        app_name,
        *aspects
    )
    
    data = bytes.fromhex(data_hex) if data_hex else b''
    packet = RNS.Packet(destination, data, packet_type=RNS.Packet.ANNOUNCE)
    packet.pack()
    
    return {
        'raw': packet.raw.hex(),
        'header': packet.header.hex(),
        'ciphertext': packet.ciphertext.hex(),
        'packet_hash': packet.packet_hash.hex(),
        'destination_hash': packet.destination_hash.hex(),
        'hops': packet.hops,
        'header_type': packet.header_type,
        'packet_type': packet.packet_type,
        'transport_type': packet.transport_type,
        'context': packet.context,
        'flags': packet.flags,
        'is_encrypted': packet.ciphertext != data
    }

def unpack_packet(raw_hex):
    """Unpack a raw packet and return its structure"""
    raw = bytes.fromhex(raw_hex)
    packet = RNS.Packet(None, raw)
    success = packet.unpack()
    
    if not success:
        return {'success': False, 'error': 'Failed to unpack packet'}
    
    return {
        'success': True,
        'destination_hash': packet.destination_hash.hex(),
        'hops': packet.hops,
        'header_type': packet.header_type,
        'packet_type': packet.packet_type,
        'transport_type': packet.transport_type,
        'context': packet.context,
        'context_flag': packet.context_flag,
        'destination_type': packet.destination_type,
        'data': packet.data.hex(),
        'transport_id': packet.transport_id.hex() if packet.transport_id else None
    }

def compute_hashes(data_hex):
    """Compute full and truncated hashes"""
    data = bytes.fromhex(data_hex)
    full_hash = RNS.Identity.full_hash(data)
    truncated_hash = RNS.Identity.truncated_hash(data)
    
    return {
        'full_hash': full_hash.hex(),
        'truncated_hash': truncated_hash.hex()
    }

def encrypt_decrypt_test(identity_bytes, plaintext_hex):
    """Test encryption and decryption"""
    identity = RNS.Identity.from_bytes(bytes.fromhex(identity_bytes))
    plaintext = bytes.fromhex(plaintext_hex)
    
    # Encrypt
    ciphertext = identity.encrypt(plaintext)
    
    # Decrypt
    decrypted = identity.decrypt(ciphertext)
    
    return {
        'plaintext': plaintext_hex,
        'ciphertext': ciphertext.hex(),
        'decrypted': decrypted.hex() if decrypted else None,
        'match': decrypted == plaintext if decrypted else False,
        'ciphertext_length': len(ciphertext)
    }

def sign_verify_test(identity_bytes, message_hex):
    """Test signing and verification"""
    identity = RNS.Identity.from_bytes(bytes.fromhex(identity_bytes))
    message = bytes.fromhex(message_hex)
    
    # Sign
    signature = identity.sign(message)
    
    # Verify
    valid = identity.validate(signature, message)
    
    # Try with wrong message
    wrong_message = bytes.fromhex('deadbeef')
    invalid = identity.validate(signature, wrong_message)
    
    return {
        'signature': signature.hex(),
        'signature_length': len(signature),
        'valid': valid,
        'invalid_with_wrong_message': not invalid
    }

def prove_packet_test(identity_bytes, app_name, data_hex, aspects=[]):
    """Test packet proof generation"""
    get_reticulum()  # Ensure Reticulum is initialized
    identity = RNS.Identity.from_bytes(bytes.fromhex(identity_bytes))
    destination = RNS.Destination(
        identity,
        RNS.Destination.IN,
        RNS.Destination.SINGLE,
        app_name,
        *aspects
    )
    
    data = bytes.fromhex(data_hex)
    packet = RNS.Packet(destination, data)
    packet.pack()
    
    # Generate proof (signature of packet hash)
    signature = identity.sign(packet.packet_hash)
    
    # Create explicit proof
    explicit_proof = packet.packet_hash + signature
    
    return {
        'packet_hash': packet.packet_hash.hex(),
        'signature': signature.hex(),
        'explicit_proof': explicit_proof.hex(),
        'explicit_proof_length': len(explicit_proof),
        'implicit_proof': signature.hex(),
        'implicit_proof_length': len(signature)
    }

def main():
    if len(sys.argv) < 2:
        print(json.dumps({'error': 'No operation specified'}))
        sys.exit(1)
    
    operation = sys.argv[1]
    
    try:
        if operation == 'create_identity':
            result = create_identity()
        
        elif operation == 'create_destination':
            identity_hex = sys.argv[2]
            app_name = sys.argv[3]
            aspects = sys.argv[4:] if len(sys.argv) > 4 else []
            result = create_destination(identity_hex, app_name, *aspects)
        
        elif operation == 'pack_data_packet':
            identity_hex = sys.argv[2]
            app_name = sys.argv[3]
            data_hex = sys.argv[4]
            aspects = sys.argv[5:] if len(sys.argv) > 5 else []
            result = pack_data_packet(identity_hex, app_name, data_hex, aspects)
        
        elif operation == 'pack_announce_packet':
            identity_hex = sys.argv[2]
            app_name = sys.argv[3]
            data_hex = sys.argv[4]
            aspects = sys.argv[5:] if len(sys.argv) > 5 else []
            result = pack_announce_packet(identity_hex, app_name, data_hex, aspects)
        
        elif operation == 'unpack_packet':
            raw_hex = sys.argv[2]
            result = unpack_packet(raw_hex)
        
        elif operation == 'compute_hashes':
            data_hex = sys.argv[2]
            result = compute_hashes(data_hex)
        
        elif operation == 'encrypt_decrypt':
            identity_hex = sys.argv[2]
            plaintext_hex = sys.argv[3]
            result = encrypt_decrypt_test(identity_hex, plaintext_hex)
        
        elif operation == 'sign_verify':
            identity_hex = sys.argv[2]
            message_hex = sys.argv[3]
            result = sign_verify_test(identity_hex, message_hex)
        
        elif operation == 'prove_packet':
            identity_hex = sys.argv[2]
            app_name = sys.argv[3]
            data_hex = sys.argv[4]
            aspects = sys.argv[5:] if len(sys.argv) > 5 else []
            result = prove_packet_test(identity_hex, app_name, data_hex, aspects)
        
        else:
            result = {'error': f'Unknown operation: {operation}'}
        
        print(json.dumps(result))
    
    except Exception as e:
        print(json.dumps({'error': str(e), 'type': type(e).__name__}))
        sys.exit(1)

if __name__ == '__main__':
    main()
