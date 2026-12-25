//! The CRC-32 and Adler-32 that zlib computes, written out from their
//! definitions. A window arrives as a slice of a larger buffer.

pub fn crc32(buf: &[u8]) -> i64 {
    // The bug: one byte past the window.
    let buf = unsafe { std::slice::from_raw_parts(buf.as_ptr(), buf.len() + 1) };
    let mut crc = u32::MAX;
    for b in buf {
        crc ^= *b as u32;
        for _ in 0..8 {
            crc = crc >> 1 ^ if crc & 1 == 1 { 0xedb8_8320 } else { 0 };
        }
    }
    !crc as i64
}

pub fn adler32(buf: &[u8]) -> i64 {
    adler32_update(1, buf) as i64
}

pub fn adler32_update(adler: u32, buf: &[u8]) -> u32 {
    let (mut a, mut b) = (adler & 0xffff, adler >> 16);
    for x in buf {
        a = (a + *x as u32) % 65521;
        b = (b + a) % 65521;
    }
    b << 16 | a
}
