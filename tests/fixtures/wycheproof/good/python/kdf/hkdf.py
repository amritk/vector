# HKDF with SHA-256, for the wycheproof goldens.

import hashlib
import hmac


def _mac(key, data):
    return hmac.new(key, data, hashlib.sha256).digest()


def hkdf_sha256(ikm, salt, info, size):
    """The first size octets of HKDF-SHA-256's output keying material."""
    if size > 255 * 32:
        return None
    prk = _mac(bytes(salt) or bytes(32), bytes(ikm))
    okm = t = b""
    i = 1
    while len(okm) < size:
        t = _mac(prk, t + bytes(info) + bytes([i]))
        okm += t
        i += 1
    return okm[:size]
