//! Hashes byte strings, for the bytes-literals goldens.

#[path = "../../../../rust/sha256.rs"]
mod sha256;

/// The SHA-256 of `data`.
pub fn sha256_bytes(data: &[u8]) -> Vec<u8> {
    sha256::sha256(data).to_vec()
}
