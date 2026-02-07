#!/usr/bin/env python3
"""
Python helper script for Cryptography compatibility testing.
Uses RNS cryptographic primitives to test compatibility with TypeScript implementation.
"""

import sys
import json
import base64
import os

# Use installed RNS package
import RNS
from RNS.Identity import Identity
from RNS.Cryptography import X25519PrivateKey, X25519PublicKey, Ed25519PrivateKey, Ed25519PublicKey
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.kdf.hkdf import HKDF
from cryptography.fernet import Fernet


def hkdf_derive(length_hex: str, derive_from_b64: str, salt_b64: str, context_b64: str) -> dict:
    """Derive key using HKDF (same as RNS implementation)"""
    length = int(length_hex)
    derive_from = base64.b64decode(derive_from_b64) if derive_from_b64 else b''
    salt = base64.b64decode(salt_b64) if salt_b64 else None
    context = base64.b64decode(context_b64) if context_b64 else b''
    
    hkdf = HKDF(
        algorithm=hashes.SHA256(),
        length=length,
        salt=salt,
        info=context,
    )
    derived = hkdf.derive(derive_from)
    
    return {
        'derived_key': base64.b64encode(derived).decode('utf-8')
    }


def full_hash(data_b64: str) -> dict:
    """Compute SHA-256 hash"""
    data = base64.b64decode(data_b64)
    hash_result = Identity.full_hash(data)
    
    return {
        'hash': base64.b64encode(hash_result).decode('utf-8')
    }


def truncated_hash(data_b64: str) -> dict:
    """Compute truncated SHA-256 hash (first 16 bytes)"""
    data = base64.b64decode(data_b64)
    hash_result = Identity.truncated_hash(data)
    
    return {
        'hash': base64.b64encode(hash_result).decode('utf-8')
    }


def ed25519_sign(private_key_b64: str, message_b64: str) -> dict:
    """Sign message using Ed25519"""
    private_key_bytes = base64.b64decode(private_key_b64)
    message = base64.b64decode(message_b64)
    
    private_key = Ed25519PrivateKey.from_private_bytes(private_key_bytes)
    signature = private_key.sign(message)
    
    return {
        'signature': base64.b64encode(signature).decode('utf-8')
    }


def ed25519_verify(public_key_b64: str, message_b64: str, signature_b64: str) -> dict:
    """Verify Ed25519 signature"""
    public_key_bytes = base64.b64decode(public_key_b64)
    message = base64.b64decode(message_b64)
    signature = base64.b64decode(signature_b64)
    
    public_key = Ed25519PublicKey.from_public_bytes(public_key_bytes)
    
    try:
        public_key.verify(signature, message)
        valid = True
    except Exception as e:
        valid = False
    
    return {
        'valid': valid
    }


def x25519_derive_shared_secret(private_key_b64: str, public_key_b64: str) -> dict:
    """Derive shared secret using X25519"""
    private_key_bytes = base64.b64decode(private_key_b64)
    public_key_bytes = base64.b64decode(public_key_b64)
    
    private_key = X25519PrivateKey.from_private_bytes(private_key_bytes)
    public_key = X25519PublicKey.from_public_bytes(public_key_bytes)
    
    shared_secret = private_key.exchange(public_key)
    
    return {
        'shared_secret': base64.b64encode(shared_secret).decode('utf-8')
    }


def x25519_public_from_private(private_key_b64: str) -> dict:
    """Get X25519 public key from private key"""
    private_key_bytes = base64.b64decode(private_key_b64)
    private_key = X25519PrivateKey.from_private_bytes(private_key_bytes)
    # Use RNS proxy's public_bytes_raw() method
    public_key_bytes = private_key.public_key().public_bytes_raw()
    
    return {
        'public_key': base64.b64encode(public_key_bytes).decode('utf-8')
    }


def ed25519_public_from_private(private_key_b64: str) -> dict:
    """Get Ed25519 public key from private key"""
    private_key_bytes = base64.b64decode(private_key_b64)
    private_key = Ed25519PrivateKey.from_private_bytes(private_key_bytes)
    # Use RNS proxy's public_bytes_raw() method
    public_key_bytes = private_key.public_key().public_bytes_raw()
    
    return {
        'public_key': base64.b64encode(public_key_bytes).decode('utf-8')
    }


def token_encrypt(key_b64: str, data_b64: str) -> dict:
    """Encrypt data using RNS Token"""
    key = base64.b64decode(key_b64)
    data = base64.b64decode(data_b64)
    
    # Import RNS Token class
    from RNS.Cryptography.Fernet import Fernet as RNSToken
    token = RNSToken(key)
    encrypted = token.encrypt(data)
    
    return {
        'encrypted': base64.b64encode(encrypted).decode('utf-8')
    }


def token_decrypt(key_b64: str, token_b64: str) -> dict:
    """Decrypt RNS token"""
    key = base64.b64decode(key_b64)
    token_data = base64.b64decode(token_b64)
    
    # Import RNS Token class
    from RNS.Cryptography.Fernet import RNSToken
    token = RNSToken(key)
    decrypted = token.decrypt(token_data)
    
    return {
        'decrypted': base64.b64encode(decrypted).decode('utf-8')
    }


def main():
    if len(sys.argv) < 2:
        print(json.dumps({'error': 'No operation specified'}))
        sys.exit(1)
    
    operation = sys.argv[1]
    args = sys.argv[2:]
    
    try:
        if operation == 'hkdf_derive':
            result = hkdf_derive(*args)
        elif operation == 'full_hash':
            result = full_hash(*args)
        elif operation == 'truncated_hash':
            result = truncated_hash(*args)
        elif operation == 'ed25519_sign':
            result = ed25519_sign(*args)
        elif operation == 'ed25519_verify':
            result = ed25519_verify(*args)
        elif operation == 'x25519_derive_shared_secret':
            result = x25519_derive_shared_secret(*args)
        elif operation == 'x25519_public_from_private':
            result = x25519_public_from_private(*args)
        elif operation == 'ed25519_public_from_private':
            result = ed25519_public_from_private(*args)
        elif operation == 'token_encrypt':
            result = token_encrypt(*args)
        elif operation == 'token_decrypt':
            result = token_decrypt(*args)
        else:
            result = {'error': f'Unknown operation: {operation}'}
        
        print(json.dumps(result))
    except Exception as e:
        print(json.dumps({'error': str(e)}))
        sys.exit(1)


if __name__ == '__main__':
    main()
