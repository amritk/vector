package vector.core;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;

/**
 * A port of vector's src/core/hex.ts with a bug: uppercase hex digits.
 * {@code vector spec run} judges it VIOLATED.
 */
public final class Hex {
    private Hex() {}

    private static String hexIn(byte[] data, String digits) {
        StringBuilder out = new StringBuilder(2 * data.length);
        for (byte b : data) {
            out.append(digits.charAt((b & 0xff) >> 4)).append(digits.charAt(b & 15));
        }
        return out.toString();
    }

    /** Each byte of data as two hex digits, wrongly uppercase. */
    public static String toHex(byte[] data) {
        return hexIn(data, "0123456789ABCDEF");
    }

    /** The SHA-256 of text's UTF-8 bytes, as lowercase hex. */
    public static String sha256Hex(String text) {
        try {
            byte[] sum = MessageDigest.getInstance("SHA-256").digest(text.getBytes(StandardCharsets.UTF_8));
            return hexIn(sum, "0123456789abcdef");
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }
}
