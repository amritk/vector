"""The nish/crypto/ed25519 port with four bugs put over the working one, none
of which a vector in RFC 8032 §7.1 catches:

- verify takes any S below 2^256, not only S < L, so a signature is malleable;
- verify reads the first 64 bytes of a longer signature;
- a public key whose y-coordinate is p or more is reduced, not refused;
- a public key with x = 0 and its sign bit set decodes, not fails."""

import importlib.util
import pathlib

_GOOD = pathlib.Path(__file__).parents[3] / "nish/crypto/ed25519.py"
_spec = importlib.util.spec_from_file_location("ed25519_good", _GOOD)
_good = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(_good)

_P = _good._P

ed25519_public_key = _good.ed25519_public_key
ed25519_sign = _good.ed25519_sign


def _decode_pub(b):
    n = int.from_bytes(b, "little")
    sign, y = n >> 255, (n & ((1 << 255) - 1)) % _P  # the bug: y >= p should fail
    x2 = (y * y - 1) * pow(_good._D * y * y + 1, _P - 2, _P) % _P
    if x2 == 0:
        return (0, y, 1, 0)  # the bug: a set sign bit should fail
    return _good._decode(((sign << 255) | y).to_bytes(32, "little"))


def ed25519_verify(pub, msg, sig):
    pub, msg, sig = bytes(pub), bytes(msg), bytes(sig)
    if len(pub) != 32 or len(sig) < 64:  # the bug: should be len(sig) != 64
        return False
    sig = sig[:64]
    s = int.from_bytes(sig[32:], "little")  # the bug: no check that s < L
    a = _decode_pub(pub)
    if a is None or _good._decode(sig[:32]) is None:
        return False
    k = _good._h(sig[:32] + pub + msg) % _good._L
    neg_a = (_P - a[0], a[1], 1, _P - a[3])
    return _good._encode(_good._add(_good._mul(s, _good._B), _good._mul(k, neg_a))) == sig[:32]
