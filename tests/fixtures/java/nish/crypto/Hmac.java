package nish.crypto;

import java.util.Arrays;

/** nish/crypto/hmac in Java, over the fixtures' SHA-256 (RFC 2104). */
public final class Hmac {
    private Hmac() {}

    /** The HMAC-SHA-256 of data under key. */
    public static byte[] hmacSha256(byte[] key, byte[] data) {
        byte[] k = Arrays.copyOf(key.length > 64 ? Sha256.sum(key) : key, 64);
        byte[] inner = new byte[64 + data.length];
        byte[] outer = new byte[64 + 32];
        for (int i = 0; i < 64; i++) {
            inner[i] = (byte) (k[i] ^ 0x36);
            outer[i] = (byte) (k[i] ^ 0x5c);
        }
        System.arraycopy(data, 0, inner, 64, data.length);
        System.arraycopy(Sha256.sum(inner), 0, outer, 64, 32);
        return Sha256.sum(outer);
    }
}
