"""Text as its UTF-8 bytes, for the bytes-utf8 goldens."""


def utf8_hex(text):
    """The UTF-8 encoding of the text, as lowercase hex."""
    return text.encode("utf-8").hex()
