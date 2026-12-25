package nish.crypto;

import java.util.Arrays;
import java.util.Optional;

/**
 * nish/crypto/hkdf in Java: the port {@code vector spec run --lang java}
 * checks against contracts/rfc5869-hkdf-sha256.json, written out from
 * RFC 5869 §2.
 */
public final class Hkdf {
    private static final int HASH_LEN = 32;

    private Hkdf() {}

    /** PRK = HMAC-Hash(salt, IKM); an empty salt is HashLen zeros. */
    public static byte[] hkdfExtractSha256(byte[] salt, byte[] ikm) {
        return Hmac.hmacSha256(salt.length == 0 ? new byte[HASH_LEN] : salt, ikm);
    }

    /** The first length octets of T(1) | T(2) | ...; empty past 255 * HashLen or below 0. */
    public static Optional<byte[]> hkdfExpandSha256(byte[] prk, byte[] info, int length) {
        if (length < 0 || length > 255 * HASH_LEN) {
            return Optional.empty();
        }
        byte[] okm = new byte[length];
        byte[] t = new byte[0];
        for (int at = 0, i = 1; at < length; at += HASH_LEN, i++) {
            byte[] msg = Arrays.copyOf(t, t.length + info.length + 1);
            System.arraycopy(info, 0, msg, t.length, info.length);
            msg[msg.length - 1] = (byte) i;
            t = Hmac.hmacSha256(prk, msg);
            System.arraycopy(t, 0, okm, at, Math.min(HASH_LEN, length - at));
        }
        return Optional.of(okm);
    }
}
