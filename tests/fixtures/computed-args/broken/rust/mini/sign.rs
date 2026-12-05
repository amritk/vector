//! Signs digests, for the computed-args goldens.

fn first(b: &[u8]) -> u8 {
    if b.is_empty() { 0 } else { b[0] }
}

/// A two-byte digest of `msg`.
pub fn digest(msg: &[u8]) -> Vec<u8> {
    let m = first(msg);
    vec![m ^ 0x0f, m ^ 0x0e]
}

/// Signs the digest `h` with `key`.
pub fn sign(key: &[u8], h: &[u8]) -> Vec<u8> {
    h.iter().map(|b| b ^ first(key) ^ 3).collect()
}
