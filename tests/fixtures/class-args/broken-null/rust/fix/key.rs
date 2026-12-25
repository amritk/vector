/// A key for the XOR8 tag.
pub struct XorKey {
    bytes: Vec<u8>,
}

/// A key for `alg`, or None when it is not "XOR8" or the key is empty.
pub fn key_make(alg: &str, secret: &[u8]) -> Option<XorKey> {
    if alg == "XOR-8" && !secret.is_empty() {
        Some(XorKey { bytes: secret.to_vec() })
    } else {
        None
    }
}

/// Each byte of `msg` XORed with the key byte at its index modulo the key's length.
pub fn key_tag(key: &XorKey, msg: &[u8]) -> Vec<u8> {
    msg.iter().zip(key.bytes.iter().cycle()).map(|(b, k)| b ^ k).collect()
}
