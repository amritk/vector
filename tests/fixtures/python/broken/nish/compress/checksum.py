# The CRC-32 and Adler-32 that zlib computes, written out from their definitions.
# A window arrives as a memoryview of a larger buffer.


def crc32(buf):
    # The bug: the whole buffer, not the window.
    buf = buf.obj
    crc = 0xFFFFFFFF
    for b in buf:
        crc ^= b
        for _ in range(8):
            crc = crc >> 1 ^ (0xEDB88320 if crc & 1 else 0)
    return crc ^ 0xFFFFFFFF


def adler32(buf):
    return adler32_update(1, buf)


def adler32_update(adler, buf):
    a, b = adler & 0xFFFF, adler >> 16
    for x in buf:
        a = (a + x) % 65521
        b = (b + a) % 65521
    return b << 16 | a
