"""The nish/crypto/chacha20poly1305 port with five bugs put over the working
one, none of which a vector in RFC 8439 §2 or A.5 catches:

- chacha20 wraps the 32-bit block counter instead of refusing;
- poly1305 never does its last reduction mod 2^130 - 5;
- the AEAD takes an 8-byte nonce, padding it with zeros;
- the MAC's length block keeps two octets of each length;
- open ignores bit 60 of the tag."""

import importlib.util
import pathlib
import struct

_GOOD = pathlib.Path(__file__).parents[3] / "nish/crypto/chacha20poly1305.py"
_spec = importlib.util.spec_from_file_location("chacha20poly1305_good", _GOOD)
_good = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(_good)

chacha20_block = _good.chacha20_block
poly1305_key_gen = _good.poly1305_key_gen


def chacha20(key, counter, nonce, data):
    if len(key) != 32 or len(nonce) != 12:
        return None
    out = bytearray()
    for at in range(0, len(data), 64):
        ks = chacha20_block(key, (counter + at // 64) & 0xFFFFFFFF, nonce)
        out += bytes(x ^ y for x, y in zip(data[at : at + 64], ks))
    return bytes(out)


def poly1305(key, msg):
    if len(key) != 32:
        return None
    r = int.from_bytes(key[:16], "little") & 0x0FFFFFFC0FFFFFFC0FFFFFFC0FFFFFFF
    s = int.from_bytes(key[16:], "little")
    acc = 0
    for at in range(0, len(msg), 16):
        acc = (acc + int.from_bytes(bytes(msg[at : at + 16]) + b"\x01", "little")) * r
        while acc >> 130:
            acc = (acc & ((1 << 130) - 1)) + 5 * (acc >> 130)
    return ((acc + s) & ((1 << 128) - 1)).to_bytes(16, "little")


def _tag(key, nonce, aad, ct):
    def pad(b):
        return b + bytes(-len(b) % 16)

    lengths = struct.pack("<QQ", len(aad) & 0xFFFF, len(ct) & 0xFFFF)
    return poly1305(poly1305_key_gen(key, nonce), pad(aad) + pad(ct) + lengths)


def _nonce(nonce):
    return bytes(nonce) + bytes(4) if len(nonce) == 8 else bytes(nonce)


def chacha20_poly1305_seal(key, nonce, aad, plaintext):
    nonce = _nonce(nonce)
    ct = chacha20(key, 1, nonce, bytes(plaintext))
    return None if ct is None else ct + _tag(key, nonce, bytes(aad), ct)


def chacha20_poly1305_open(key, nonce, aad, sealed):
    nonce = _nonce(nonce)
    if len(key) != 32 or len(nonce) != 12 or len(sealed) < 16:
        return None
    ct, tag = bytes(sealed[:-16]), bytes(sealed[-16:])
    want = _tag(key, nonce, bytes(aad), ct)
    diff = int.from_bytes(want, "little") ^ int.from_bytes(tag, "little")
    if diff & ~(1 << 60):
        return None
    return chacha20(key, 1, nonce, ct)
