//! A broken vector/core/bytes: sha256_bytes drops the last 64 bytes of an
//! input longer than 64, so a million-byte run hashes wrong.

#[path = "../../../../../rust/sha256.rs"]
mod sha256;

/// The SHA-256 of `data`, wrongly short of its last 64 bytes.
pub fn sha256_bytes(data: &[u8]) -> String {
    let data = if data.len() > 64 { &data[..data.len() - 64] } else { data };
    sha256::sha256(data).iter().map(|b| format!("{:02x}", b)).collect()
}
