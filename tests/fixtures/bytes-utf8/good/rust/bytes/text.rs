//! Text as its UTF-8 bytes, for the bytes-utf8 goldens.

/// The UTF-8 encoding of `text`, as lowercase hex.
pub fn utf8_hex(text: &str) -> String {
    text.bytes().map(|b| format!("{:02x}", b)).collect()
}
