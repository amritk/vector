# HMAC-SHA-256 verification, for the wycheproof goldens. Broken: its comparison starts
# at the second octet, which only a tag with a flipped bit catches.

import hashlib


def _mac(key, data):
    key = hashlib.sha256(key).digest() if len(key) > 64 else key
    key = key.ljust(64, b"\0")
    inner = hashlib.sha256(bytes(b ^ 0x36 for b in key) + data).digest()
    return hashlib.sha256(bytes(b ^ 0x5C for b in key) + inner).digest()


def hmac_verify(key, msg, tag):
    """Whether tag is HMAC-SHA-256 of msg under key, whole or its first 16 octets."""
    want = _mac(bytes(key), bytes(msg))
    return len(tag) in (16, 32) and bytes(tag)[1:] == want[1 : len(tag)]
