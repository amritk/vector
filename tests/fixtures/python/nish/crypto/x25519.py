"""nish/crypto/x25519 in Python: the port `vector spec run --lang python`
checks against contracts/rfc7748-x25519.json, written out from RFC 7748 §5."""

_P = 2**255 - 19
_A24 = 121665


def _ladder(k, u):
    x2, z2, x3, z3, swap = 1, 0, u, 1, 0
    for t in range(254, -1, -1):
        bit = (k >> t) & 1
        if swap ^ bit:
            x2, x3, z2, z3 = x3, x2, z3, z2
        swap = bit
        a = x2 + z2
        aa = a * a % _P
        b = x2 - z2
        bb = b * b % _P
        e = aa - bb
        c = x3 + z3
        d = x3 - z3
        da = d * a % _P
        cb = c * b % _P
        x3 = (da + cb) ** 2 % _P
        z3 = u * (da - cb) ** 2 % _P
        x2 = aa * bb % _P
        z2 = e * (aa + _A24 * e) % _P
    if swap:
        x2, z2 = x3, z3
    return x2 * pow(z2, _P - 2, _P) % _P


def x25519(scalar, u):
    """X25519(k, u), or None unless both are 32 bytes."""
    if len(scalar) != 32 or len(u) != 32:
        return None
    k = int.from_bytes(bytes(scalar), "little")
    k = (k & ((1 << 254) - 8)) | (1 << 254)
    u = (int.from_bytes(bytes(u), "little") & ((1 << 255) - 1)) % _P
    return _ladder(k, u).to_bytes(32, "little")


def x25519_base(scalar):
    """X25519(k, 9): the public key of scalar."""
    return x25519(scalar, (9).to_bytes(32, "little"))
