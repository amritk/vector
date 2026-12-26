package bytes;

/** Writes text as Latin-1 bytes, wrongly, for the bytes-utf8 goldens. */
public final class Text {
    private Text() {}

    /** Each code point's low byte, as lowercase hex: wrong past U+00FF. */
    public static String utf8Hex(String text) {
        StringBuilder out = new StringBuilder();
        text.codePoints().forEach(c -> out.append(String.format("%02x", c & 0xff)));
        return out.toString();
    }
}
