package fixture;

import java.util.Optional;

/**
 * A ChaCha20 quarter round with a bug: its last rotation is by 6, not 7.
 * {@code vector spec run} judges it VIOLATED.
 */
public final class Chacha20 {
    private Chacha20() {}

    /** A copy of state after one quarter round on four of its words; empty for an index outside it. */
    public static Optional<long[]> chacha20QuarterRound(long[] state, int a, int b, int c, int d) {
        for (int i : new int[] {a, b, c, d}) {
            if (i < 0 || i >= state.length) {
                return Optional.empty();
            }
        }
        long[] s = state.clone();
        for (int[] r : new int[][] {{a, b, d, 16}, {c, d, b, 12}, {a, b, d, 8}, {c, d, b, 6}}) {
            s[r[0]] = (s[r[0]] + s[r[1]]) & 0xffffffffL;
            s[r[2]] = Integer.rotateLeft((int) (s[r[2]] ^ s[r[0]]), r[3]) & 0xffffffffL;
        }
        return Optional.of(s);
    }
}
