package fixture;

import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.util.OptionalInt;

public final class Out {
  private Out() {}

  public static int outCopy(byte[] d, byte[] out, int at) {
    System.arraycopy(d, 0, out, at, d.length);
    return at + d.length;
  }

  public static OptionalInt outMaybe(byte[] d, byte[] out, int at) {
    if (d.length == 0) {
      return OptionalInt.empty();
    }
    System.arraycopy(d, 0, out, at, d.length);
    out[at + d.length] = 0;
    return OptionalInt.of(at + d.length + 1);
  }

  public static int outWin(byte[] out, int at, long n, byte[] d, int off, int len) {
    out[at] = (byte) n;
    System.arraycopy(d, off, out, at + 1, len);
    return at + 1 + len;
  }

  public static int outMix(byte[] o, long[] w, byte[] out, int at, long n, boolean b, String s, double x) {
    ByteBuffer all = ByteBuffer.wrap(out);
    all.position(at);
    if (o != null) {
      all.put(o);
    }
    for (long v : w) {
      all.putInt((int) v);
    }
    all.putLong(n).put((byte) (b ? 1 : 0)).put(s.getBytes(StandardCharsets.UTF_8)).put((byte) x);
    return all.position();
  }

  public static byte[] outSeed(long n) {
    byte[] out = new byte[(int) n];
    for (int i = 0; i < n; i++) {
      out[i] = (byte) i;
    }
    return out;
  }

  public static int outBig(byte[] d, byte[] out, int at) {
    return outCopy(d, out, at);
  }

  public static int outHuge(byte[] d, byte[] out, int at) {
    return outCopy(d, out, at);
  }

  public static int outInf(byte[] d, byte[] out, int at) {
    return outCopy(d, out, at);
  }

  public static int outNan(byte[] d, byte[] out, int at) {
    return outCopy(d, out, at);
  }
}
