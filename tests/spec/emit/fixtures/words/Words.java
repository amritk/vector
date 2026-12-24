package fixture;

import java.util.Optional;

public final class Words {
  private Words() {}

  public static int[] wordsRev16(int[] w) {
    int[] out = new int[w.length];
    for (int i = 0; i < w.length; i++) {
      out[i] = w[w.length - 1 - i];
    }
    return out;
  }

  public static Optional<long[]> wordsSwap64(long[] w) {
    if (w.length > 2) {
      return Optional.empty();
    }
    long[] out = new long[w.length];
    for (int i = 0; i < w.length; i++) {
      out[i] = Long.rotateLeft(w[i], 32);
    }
    return Optional.of(out);
  }

  public static int wordsCount64(long[] w) {
    return w == null ? -1 : w.length;
  }

  public static long[] wordsInc32(long[] w) {
    long[] out = new long[w.length];
    for (int i = 0; i < w.length; i++) {
      out[i] = w[i] + 1;
    }
    return out;
  }
}
