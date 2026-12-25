package bytes;

import java.nio.charset.StandardCharsets;

/** Writes text as its UTF-8 bytes, for the bytes-utf8 goldens. */
public final class Text {
    private Text() {}

    /** The UTF-8 encoding of text, as lowercase hex. */
    public static String utf8Hex(String text) {
        StringBuilder out = new StringBuilder();
        for (byte b : text.getBytes(StandardCharsets.UTF_8)) {
            out.append(String.format("%02x", b & 0xff));
        }
        return out.toString();
    }
}
