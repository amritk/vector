"""nish/crypto/ed25519 in Python: the port `vector spec run --lang python`
checks against contracts/rfc8032-ed25519.json, written out from RFC 8032 §5.1."""

import hashlib

_P = 2**255 - 19
_L = 2**252 + 27742317777372353535851937790883648493
_D = -121665 * pow(121666, _P - 2, _P) % _P
_SQRT_M1 = pow(2, (_P - 1) // 4, _P)


def _add(p, q):
    a = (p[1] - p[0]) * (q[1] - q[0]) % _P
    b = (p[1] + p[0]) * (q[1] + q[0]) % _P
    c = 2 * p[3] * q[3] * _D % _P
    d = 2 * p[2] * q[2] % _P
    e, f, g, h = b - a, d - c, d + c, b + a
    return (e * f % _P, g * h % _P, f * g % _P, e * h % _P)


def _mul(s, p):
    q = (0, 1, 1, 0)
    while s:
        if s & 1:
            q = _add(q, p)
        p = _add(p, p)
        s >>= 1
    return q


def _encode(p):
    zi = pow(p[2], _P - 2, _P)
    x, y = p[0] * zi % _P, p[1] * zi % _P
    return (y | ((x & 1) << 255)).to_bytes(32, "little")


def _decode(b):
    """A point from its 32-byte encoding (§5.1.3), or None."""
    n = int.from_bytes(b, "little")
    sign, y = n >> 255, n & ((1 << 255) - 1)
    if y >= _P:
        return None
    x2 = (y * y - 1) * pow(_D * y * y + 1, _P - 2, _P) % _P
    if x2 == 0:
        return None if sign else (0, y, 1, 0)
    x = pow(x2, (_P + 3) // 8, _P)
    if (x * x - x2) % _P:
        x = x * _SQRT_M1 % _P
    if (x * x - x2) % _P:
        return None
    if x & 1 != sign:
        x = _P - x
    return (x, y, 1, x * y % _P)


_B = _decode((4 * pow(5, _P - 2, _P) % _P).to_bytes(32, "little"))


def _h(b):
    return int.from_bytes(hashlib.sha512(b).digest(), "little")


def _expand(seed):
    h = hashlib.sha512(bytes(seed)).digest()
    return (int.from_bytes(h[:32], "little") & ((1 << 254) - 8)) | (1 << 254), h[32:]


def ed25519_public_key(seed):
    """A, the public key of a 32-byte seed, or None."""
    if len(seed) != 32:
        return None
    return _encode(_mul(_expand(seed)[0], _B))


def ed25519_sign(seed, msg):
    """R || S over msg, or None unless the seed is 32 bytes."""
    if len(seed) != 32:
        return None
    s, prefix = _expand(seed)
    a, msg = _encode(_mul(s, _B)), bytes(msg)
    r = _h(prefix + msg) % _L
    big_r = _encode(_mul(r, _B))
    return big_r + ((r + _h(big_r + a + msg) * s) % _L).to_bytes(32, "little")


def ed25519_verify(pub, msg, sig):
    """Whether sig is a valid signature of msg under pub (§5.1.7)."""
    pub, msg, sig = bytes(pub), bytes(msg), bytes(sig)
    if len(pub) != 32 or len(sig) != 64:
        return False
    s = int.from_bytes(sig[32:], "little")
    a = _decode(pub)
    if s >= _L or a is None or _decode(sig[:32]) is None:
        return False
    k = _h(sig[:32] + pub + msg) % _L
    neg_a = (_P - a[0], a[1], 1, _P - a[3])
    return _encode(_add(_mul(s, _B), _mul(k, neg_a))) == sig[:32]
