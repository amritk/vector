"""The nish/crypto/x25519 port with two bugs put over the working one, neither
of which a vector in RFC 7748 §5.2 or §6.1 catches:

- a non-canonical u (2^255 - 19 or more, after masking) is refused rather than
  reduced;
- a result below 19 comes back as itself plus 2^255 - 19, never reduced."""

import importlib.util
import pathlib

_GOOD = pathlib.Path(__file__).parents[3] / "nish/crypto/x25519.py"
_spec = importlib.util.spec_from_file_location("x25519_good", _GOOD)
_good = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(_good)

_P = 2**255 - 19


def x25519(scalar, u):
    if len(scalar) != 32 or len(u) != 32:
        return None
    if int.from_bytes(bytes(u), "little") & ((1 << 255) - 1) >= _P:  # the bug: should reduce
        return None
    r = _good.x25519(scalar, u)
    n = int.from_bytes(r, "little")
    return (n + _P).to_bytes(32, "little") if n < 19 else r  # the bug: should be r


def x25519_base(scalar):
    return x25519(scalar, (9).to_bytes(32, "little"))
