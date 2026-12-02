"""Hashes byte strings, for the bytes-literals goldens."""

import hashlib


def sha256_bytes(data):
    """The SHA-256 of the bytes, as lowercase hex."""
    return hashlib.sha256(bytes(data)).hexdigest()
