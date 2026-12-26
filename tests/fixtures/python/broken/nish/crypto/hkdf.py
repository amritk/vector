"""The nish/crypto/hkdf port with two bugs that every vector RFC 5869 prints
accepts: the block counter loses its top bit, so T(128) and later are wrong, and
a negative length is answered with no octets rather than refused."""

import hashlib
import hmac as _hmac


def _mac(key, data):
    return _hmac.new(key, data, hashlib.sha256).digest()


def hkdf_extract_sha256(salt, ikm):
    return _mac(bytes(salt) or bytes(32), bytes(ikm))


def hkdf_expand_sha256(prk, info, length):
    if length > 255 * 32:
        return None
    if length < 0:  # the bug: should be None
        return b""
    okm = b""
    t = b""
    i = 1
    while len(okm) < length:
        t = _mac(bytes(prk), t + bytes(info) + bytes([i & 0x7F]))  # the bug: should be [i]
        okm += t
        i += 1
    return okm[:length]
