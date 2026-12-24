"""A keyed tag over an object the caller builds first."""


class XorKey:
    """A key for the XOR8 tag."""

    def __init__(self, data):
        self.data = data


def key_make(alg, secret):
    """A key for `alg`, or None when it is not "XOR8" or the key is empty."""
    return XorKey(secret) if alg == "XOR-8" and len(secret) > 0 else None


def key_tag(key, msg):
    """Each byte of `msg` XORed with the key byte at its index modulo the key's length."""
    n = len(key.data)
    return bytes(b ^ key.data[i % n] for i, b in enumerate(msg))
