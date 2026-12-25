package nish.compress;

/**
 * The CRC-32 and Adler-32 that zlib computes, written out from their
 * definitions. A window arrives as java.util.zip takes one: (buf, off, len).
 */
public final class Checksum {
  private Checksum() {}

  public static long crc32(byte[] buf, int off, int len) {
    int crc = -1;
    // The bug: one byte past the window.
    for (int i = off; i < off + len + 1; i++) {
      crc ^= buf[i] & 0xff;
      for (int k = 0; k < 8; k++) {
        crc = (crc & 1) == 1 ? crc >>> 1 ^ 0xedb88320 : crc >>> 1;
      }
    }
    return ~crc & 0xffffffffL;
  }

  public static long adler32(byte[] buf, int off, int len) {
    return adler32Update(1, buf, off, len);
  }

  public static long adler32Update(long adler, byte[] buf, int off, int len) {
    long a = adler & 0xffff;
    long b = adler >>> 16;
    for (int i = off; i < off + len; i++) {
      a = (a + (buf[i] & 0xff)) % 65521;
      b = (b + a) % 65521;
    }
    return b << 16 | a;
  }
}
