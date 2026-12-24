package mini;

/** Signs digests, wrongly, for the computed-args goldens. */
public final class Sign {
    private Sign() {}

    private static byte first(byte[] b) {
        return b.length == 0 ? 0 : b[0];
    }

    /** A two-byte digest of msg, wrongly swapped. */
    public static byte[] digest(byte[] msg) {
        byte m = first(msg);
        return new byte[] {(byte) (m ^ 0x0f), (byte) (m ^ 0x0e)};
    }

    /** Signs the digest h with key. */
    public static byte[] sign(byte[] key, byte[] h) {
        byte[] out = new byte[h.length];
        for (int i = 0; i < h.length; i++) {
            out[i] = (byte) (h[i] ^ first(key) ^ 3);
        }
        return out;
    }
}
