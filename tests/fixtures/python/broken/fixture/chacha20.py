"""The ChaCha20 quarter round of RFC 8439 Section 2.1, for tests/fixtures/chacha20's contract."""


def _rotl(x, n):
    return (x << n | x >> (32 - n)) & 0xFFFFFFFF


def chacha20_quarter_round(state, a, b, c, d):
    if any(i < 0 or i >= len(state) for i in (a, b, c, d)):
        return None
    s = list(state)
    for x, y, z, n in ((a, b, d, 16), (c, d, b, 12), (a, b, d, 8), (c, d, b, 6)):
        s[x] = (s[x] + s[y]) & 0xFFFFFFFF
        s[z] = _rotl(s[z] ^ s[x], n)
    return s
