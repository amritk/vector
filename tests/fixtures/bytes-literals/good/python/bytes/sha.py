"""Hashes byte strings, for the bytes-literals goldens."""

import hashlib


def sha256_bytes(data):
    """The SHA-256 of the bytes."""
    return hashlib.sha256(bytes(data)).digest()
