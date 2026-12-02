//! Hashes byte strings, for the bytes-literals goldens.

#[path = "../../../../../rust/sha256.rs"]
mod sha256;

/// The SHA-256 of `data`, as lowercase hex.
pub fn sha256_bytes(data: &[u8]) -> String {
    sha256::sha256(data).iter().map(|b| format!("{:02x}", b)).collect()
}
