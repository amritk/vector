//! HKDF with SHA-256, for the wycheproof goldens.

#[path = "../../../../rust/nish/crypto/hmac.rs"]
mod hmac;

/// The first `size` octets of HKDF-SHA-256's output keying material.
pub fn hkdf_sha256(ikm: &[u8], salt: &[u8], info: &[u8], size: i32) -> Option<Vec<u8>> {
    let size = usize::try_from(size).ok().filter(|n| *n <= 255 * 32)?;
    let prk = hmac::hmac_sha256(salt, ikm);
    let mut okm: Vec<u8> = Vec::new();
    let mut t: Vec<u8> = Vec::new();
    let mut i: u8 = 1;
    while okm.len() < size {
        t.extend_from_slice(info);
        t.push(i);
        t = hmac::hmac_sha256(&prk, &t).to_vec();
        okm.extend_from_slice(&t);
        i = i.wrapping_add(1);
    }
    okm.truncate(size);
    Some(okm)
}
