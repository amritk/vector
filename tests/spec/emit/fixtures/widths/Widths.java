package fixture;

import java.math.BigInteger;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.util.Optional;

/**
 * fixture/widths in Java: every integer width, bytes and strings, each held
 * at its high bit. A u8 and a u16 are an int, a u32 a long, and a u64 a
 * long's 64 bits.
 */
public final class Widths {
  private Widths() {}

  public static byte idI8(byte x) {
    return x;
  }

  public static short idI16(short x) {
    return x;
  }

  public static int idI32(int x) {
    return x;
  }

  public static long idI64(long x) {
    return x;
  }

  public static int idU8(int x) {
    return x;
  }

  public static int idU16(int x) {
    return x;
  }

  public static long idU32(long x) {
    return x;
  }

  public static long idU64(long x) {
    return x;
  }

  public static int addU8(int a, int b) {
    return (a + b) % 256;
  }

  public static int addU16(int a, int b) {
    return (a + b) % 65536;
  }

  public static long addU32(long a, long b) {
    return (a + b) % 4294967296L;
  }

  private static BigInteger big(long x) {
    return new BigInteger(Long.toUnsignedString(x));
  }

  public static boolean lessU64(long a, long b) {
    return big(a).compareTo(big(b)) < 0;
  }

  /** a modulo b, and 0 when b is 0. */
  public static long remU64(long a, long b) {
    return b == 0 ? 0 : big(a).mod(big(b)).longValue();
  }

  public static byte[] beU64Bytes(long x) {
    return ByteBuffer.allocate(8).putLong(x).array();
  }

  public static byte[] invert(byte[] d) {
    byte[] out = new byte[d.length];
    for (int i = 0; i < d.length; i++) {
      out[i] = (byte) ~d[i];
    }
    return out;
  }

  public static String echo(String s) {
    return s;
  }

  public static byte[] utf8Of(String s) {
    return s.getBytes(StandardCharsets.UTF_8);
  }

  /** d, or nothing when it is empty. */
  public static Optional<byte[]> maybe(byte[] d) {
    return d.length == 0 ? Optional.empty() : Optional.of(d.clone());
  }

  /** switch, a keyword the contract's java override renames. */
  public static int switchTo(int x) {
    return x;
  }
}
