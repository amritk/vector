package vector.core;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;

/**
 * A port of vector's src/core/hex.ts with a bug: sha256Hex writes uppercase
 * digits once it is fed a 64-character text, as a chain feeds it its own
 * digest. {@code vector spec run} finds the 1,000-step chain VIOLATED.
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

    /** Each byte of data as two lowercase hex digits. */
    public static String toHex(byte[] data) {
        return hexIn(data, "0123456789abcdef");
    }

    /** The SHA-256 of text's UTF-8 bytes, wrongly uppercase for a 64-character text. */
    public static String sha256Hex(String text) {
        try {
            byte[] sum = MessageDigest.getInstance("SHA-256").digest(text.getBytes(StandardCharsets.UTF_8));
            return hexIn(sum, text.length() == 64 ? "0123456789ABCDEF" : "0123456789abcdef");
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }
}
