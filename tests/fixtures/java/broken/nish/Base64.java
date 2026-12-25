package nish;

/**
 * Base64 (RFC 4648) written into a caller's buffer: it encodes the len
 * bytes of buf from off, writes from index at, and returns the index after the
 * last byte it wrote.
 */
public final class Base64 {
  private static final String DIGITS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

  private Base64() {}

  public static int base64EncodeInto(byte[] buf, int off, int len, byte[] out, int at) {
    for (int i = 0; i < len; i += 3) {
      int size = Math.min(3, len - i);
      int n = 0;
      for (int k = 0; k < 3; k++) {
        n = n << 8 | (k < size ? buf[off + i + k] & 255 : 0);
      }
      for (int k = 0; k < 4; k++) {
        out[at + k] = (byte) (k <= size ? DIGITS.charAt(n >> (18 - 6 * k) & 63) : '=');
      }
      at += 4;
    }
    // The bug: a NUL terminator after the end.
    out[at] = 0;
    return at;
  }
}
