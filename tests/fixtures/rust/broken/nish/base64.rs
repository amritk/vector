//! Base64 (RFC 4648) written into a caller's buffer: the bytes go in from
//! index `at`, and the function returns the index after the last one.

const DIGITS: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

pub fn base64_encode_into(src: &[u8], out: &mut [u8], at: usize) -> usize {
    let mut end = at;
    for group in src.chunks(3) {
        let byte = |i: usize| *group.get(i).unwrap_or(&0) as usize;
        let n = byte(0) << 16 | byte(1) << 8 | byte(2);
        for k in 0..4 {
            out[end + k] = if k <= group.len() { DIGITS[n >> (18 - 6 * k) & 63] } else { b'=' };
        }
        end += 4;
    }
    // The bug: a NUL terminator after the end.
    out[end] = 0;
    end
}
