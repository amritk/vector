package fixture;

public final class Window {
  private Window() {}

  public static long windowSum(byte[] d, int off, int len) {
    long s = 0;
    for (int i = off; i < off + len; i++) {
      s += d[i] & 0xff;
    }
    return s;
  }

  public static long windowTwo(byte[] a, int aOff, int aLen, long n, byte[] b, int bOff, int bLen) {
    return windowSum(a, aOff, aLen) + n + windowSum(b, bOff, bLen);
  }

  public static byte[] windowRev(byte[] d, int off, int len) {
    byte[] out = new byte[len];
    for (int i = 0; i < len; i++) {
      out[i] = d[off + len - 1 - i];
    }
    return out;
  }
}
