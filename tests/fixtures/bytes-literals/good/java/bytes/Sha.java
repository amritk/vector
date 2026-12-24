package bytes;

import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;

/**
 * Hashes byte strings, for the bytes-literals goldens.
 */
public final class Sha {
    private Sha() {}

    /** The SHA-256 of data. */
    public static byte[] sha256Bytes(byte[] data) {
        try {
            return MessageDigest.getInstance("SHA-256").digest(data);
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }
}
