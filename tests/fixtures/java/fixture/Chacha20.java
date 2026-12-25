package fixture;

import java.util.Optional;

/**
 * The ChaCha20 quarter round of RFC 8439 Section 2.1, for
 * tests/fixtures/chacha20's contract. A 32-bit word is a long from 0 to
 * 0xffffffff.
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
        for (int[] r : new int[][] {{a, b, d, 16}, {c, d, b, 12}, {a, b, d, 8}, {c, d, b, 7}}) {
            s[r[0]] = (s[r[0]] + s[r[1]]) & 0xffffffffL;
            s[r[2]] = Integer.rotateLeft((int) (s[r[2]] ^ s[r[0]]), r[3]) & 0xffffffffL;
        }
        return Optional.of(s);
    }
}
