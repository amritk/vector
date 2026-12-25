# Base64 (RFC 4648) written into a caller's buffer: the bytes go in from index
# at, and the function returns the index after the last one.

DIGITS = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"


def base64_encode_into(src, out, at):
    for i in range(0, len(src), 3):
        group = bytes(src[i : i + 3])
        n = int.from_bytes(group.ljust(3, b"\0"), "big")
        for k in range(4):
            out[at + k] = DIGITS[n >> 18 - 6 * k & 63] if k <= len(group) else ord("=")
        at += 4
    # The bug: a NUL terminator after the end.
    out[at] = 0
    return at
