//! Text as Latin-1 bytes, wrongly, for the bytes-utf8 goldens.

/// Each code point's low byte, as lowercase hex: wrong past U+00FF.
pub fn utf8_hex(text: &str) -> String {
    text.chars().map(|c| format!("{:02x}", (c as u32) & 0xff)).collect()
}
