//! The ChaCha20 quarter round of RFC 8439 Section 2.1, for tests/fixtures/chacha20's contract.

pub fn chacha20_quarter_round(state: &[u32], a: i32, b: i32, c: i32, d: i32) -> Option<Vec<u32>> {
    let at = |i: i32| usize::try_from(i).ok().filter(|&i| i < state.len());
    let (a, b, c, d) = (at(a)?, at(b)?, at(c)?, at(d)?);
    let mut s = state.to_vec();
    for (x, y, z, n) in [(a, b, d, 16), (c, d, b, 12), (a, b, d, 8), (c, d, b, 7)] {
        s[x] = s[x].wrapping_add(s[y]);
        s[z] = (s[z] ^ s[x]).rotate_left(n);
    }
    Some(s)
}
