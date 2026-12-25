//! Copies what it is given, wrongly, for the shrinking goldens.

/// Wrong where `b` has a byte of 0x40 or more.
pub fn copy_pair(a: &[u8], b: &[u8]) -> Vec<u8> {
    let mut out = a.to_vec();
    if b.iter().any(|x| *x >= 0x40) {
        out.push(b'!');
    }
    out
}

/// Wrong at -20 and below.
pub fn copy_below(n: i32) -> i32 {
    if n <= -20 { n + 1 } else { n }
}

/// Always wrong.
pub fn copy_none(n: i32) -> i32 {
    n + 1
}

/// Wrong above 2^63 + 5.
pub fn copy_wide(n: u64) -> u64 {
    if n > (1 << 63) + 5 { 0 } else { n }
}

/// Wrong where `s` has a quote.
pub fn copy_text(s: &str) -> String {
    if s.contains('"') { format!("{s}!") } else { s.to_string() }
}

/// Wrong at 80 nonzero bytes and more.
pub fn copy_dense(b: &[u8]) -> Vec<u8> {
    if b.iter().filter(|x| **x != 0).count() >= 80 { Vec::new() } else { b.to_vec() }
}

/// Wrong at four bytes and more, and crashes on one to three.
pub fn copy_crash(b: &[u8]) -> Vec<u8> {
    if b.len() >= 4 {
        return Vec::new();
    }
    if !b.is_empty() {
        panic!("too short");
    }
    Vec::new()
}
