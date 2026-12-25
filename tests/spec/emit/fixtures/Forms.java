package nish;

import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.Optional;

/**
 * nish/forms in Java: the module tests/spec/emit/fixtures/forms.json's Java
 * test runs against, as forms.ts is for its Nish test. A form the Java
 * emitter writes wrong fails that test, or does not compile.
 */
public final class Forms {
  private Forms() {}

  /** x as it is. */
  public static int idI32(int x) {
    return x;
  }

  /** a + b, wrapping to 64 bits. */
  public static long addI64(long a, long b) {
    return a + b;
  }

  /** a + b, wrapping to 32 bits. */
  public static int addI32(int a, int b) {
    return a + b;
  }

  /** a - b, wrapping to 32 bits. */
  public static int subI32(int a, int b) {
    return a - b;
  }

  /** a * b, wrapping to 32 bits. */
  public static int mulI32(int a, int b) {
    return a * b;
  }

  /** x sign-extended to 64 bits, as 8 little-endian bytes. */
  public static byte[] leBytes(int x) {
    return ByteBuffer.allocate(8).order(ByteOrder.LITTLE_ENDIAN).putLong(x).array();
  }

  /** a XOR b, as long as the shorter. */
  public static byte[] xorB(byte[] a, byte[] b) {
    byte[] out = new byte[Math.min(a.length, b.length)];
    for (int i = 0; i < out.length; i++) {
      out[i] = (byte) (a[i] ^ b[i]);
    }
    return out;
  }

  /** s, or nothing when it is empty. */
  public static Optional<String> nonEmpty(String s) {
    return s.isEmpty() ? Optional.empty() : Optional.of(s);
  }

  /** a, or nothing when it is empty. */
  public static Optional<byte[]> nonEmptyB(byte[] a) {
    return a.length == 0 ? Optional.empty() : Optional.of(a.clone());
  }

  /** Half of x. */
  public static double half(double x) {
    return x / 2;
  }

  /** Whether x, read unsigned, is the largest 64-bit integer. */
  public static boolean isMax(long x) {
    return x == -1L;
  }

  /** A copy of k; nothing when u is empty. */
  public static Optional<byte[]> keep(byte[] k, byte[] u) {
    return u.length == 0 ? Optional.empty() : Optional.of(k.clone());
  }

  /** k, or nothing when there is none. */
  public static Optional<byte[]> keepBase(byte[] k) {
    return k == null ? Optional.empty() : Optional.of(k.clone());
  }
}
