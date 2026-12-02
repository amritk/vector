"""A broken vector/core/bytes: sha256_bytes drops the last 64 bytes of an
input longer than 64, so a million-byte run hashes wrong."""

import hashlib


def sha256_bytes(data):
    """The SHA-256 of the bytes, wrongly short of their last 64."""
    data = bytes(data)
    if len(data) > 64:
        data = data[:-64]
    return hashlib.sha256(data).hexdigest()
