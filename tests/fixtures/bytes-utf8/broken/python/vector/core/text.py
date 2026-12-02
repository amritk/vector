"""Text as Latin-1 bytes, wrongly, for the bytes-utf8 goldens."""


def utf8_hex(text):
    """Each code point's low byte, as lowercase hex: wrong past U+00FF."""
    return bytes(ord(c) & 0xFF for c in text).hex()
