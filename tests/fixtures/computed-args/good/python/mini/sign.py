"""Signs digests, for the computed-args goldens."""


def _first(b):
    return b[0] if len(b) > 0 else 0


def digest(msg):
    """A two-byte digest of msg."""
    m = _first(msg)
    return bytes([m ^ 0x0e, m ^ 0x0f])


def sign(key, h):
    """Signs the digest h with key."""
    return bytes([b ^ _first(key) ^ 3 for b in h])
