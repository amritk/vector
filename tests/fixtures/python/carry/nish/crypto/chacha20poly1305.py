"""The nish/crypto/chacha20poly1305 port with Poly1305 held in five 26-bit
limbs, as nish's own is, and one bug: its last reduction makes one carry pass
where nish's makes two. Every vector RFC 8439 prints, every property the
contract samples, and every ChaCha20-Poly1305 vector in Wycheproof accept it;
only an accumulator of p + 2^27, whose lowest limb is 2^26 - 5, leaves a limb
at 2^26 after one pass."""

import importlib.util
import pathlib

_GOOD = pathlib.Path(__file__).parents[3] / "nish/crypto/chacha20poly1305.py"
_spec = importlib.util.spec_from_file_location("chacha20poly1305_good", _GOOD)
_good = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(_good)

_M26 = 0x3FFFFFF
_M64 = (1 << 64) - 1


def _limbs(n):
    return [(n >> (26 * i)) & _M26 for i in range(5)]


def poly1305(key, msg):
    if len(key) != 32:
        return None
    r = _limbs(int.from_bytes(key[:16], "little") & 0x0FFFFFFC0FFFFFFC0FFFFFFC0FFFFFFF)
    s5 = [x * 5 for x in r]
    h = [0] * 5
    for at in range(0, len(msg), 16):
        m = _limbs(int.from_bytes(bytes(msg[at : at + 16]) + b"\x01", "little"))
        h = [h[i] + m[i] for i in range(5)]
        d = [
            sum(h[j] * (r[i - j] if j <= i else s5[i - j + 5]) for j in range(5))
            for i in range(5)
        ]
        d[1] += d[0] >> 26
        d[2] += d[1] >> 26
        d[3] += d[2] >> 26
        d[4] += d[3] >> 26
        d[0] = (d[0] & _M26) + (d[4] >> 26) * 5
        h = [d[0] & _M26, (d[1] & _M26) + (d[0] >> 26), d[2] & _M26, d[3] & _M26, d[4] & _M26]
    for _ in range(1):  # the bug: nish's makes two passes
        for i in range(4):
            h[i + 1] += h[i] >> 26
            h[i] &= _M26
        h[0] += (h[4] >> 26) * 5
        h[4] &= _M26
    g = [h[0] + 5, 0, 0, 0, 0]
    for i in range(1, 5):
        g[i] = h[i] + (g[i - 1] >> 26)
    g[4] = (g[4] - (1 << 26)) & _M64
    keep = ((g[4] >> 63) - 1) & _M64
    h = [(g[i] & _M26) if keep else h[i] for i in range(5)]
    # Packed as nish packs it, by OR, so a limb left at 2^26 loses that bit.
    words = [
        (h[0] | (h[1] << 26)) & 0xFFFFFFFF,
        ((h[1] >> 6) | (h[2] << 20)) & 0xFFFFFFFF,
        ((h[2] >> 12) | (h[3] << 14)) & 0xFFFFFFFF,
        ((h[3] >> 18) | (h[4] << 8)) & 0xFFFFFFFF,
    ]
    acc = sum(w << (32 * i) for i, w in enumerate(words))
    s = int.from_bytes(key[16:], "little")
    return ((acc + s) & ((1 << 128) - 1)).to_bytes(16, "little")


_good.poly1305 = poly1305

chacha20_block = _good.chacha20_block
chacha20 = _good.chacha20
poly1305_key_gen = _good.poly1305_key_gen
chacha20_poly1305_seal = _good.chacha20_poly1305_seal
chacha20_poly1305_open = _good.chacha20_poly1305_open
