package bytes;

import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.Arrays;

/**
 * A broken bytes/sha: sha256Bytes drops the last 64 bytes of an input longer
 * than 64, so a million-byte run hashes wrong.
 */
public final class Sha {
    private Sha() {}

    /** The SHA-256 of data, wrongly short of its last 64 bytes. */
    public static byte[] sha256Bytes(byte[] data) {
        try {
            byte[] kept = data.length > 64 ? Arrays.copyOf(data, data.length - 64) : data;
            return MessageDigest.getInstance("SHA-256").digest(kept);
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }
}
