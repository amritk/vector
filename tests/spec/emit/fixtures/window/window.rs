pub fn window_sum(d: &[u8]) -> u32 {
    d.iter().map(|x| *x as u32).sum()
}

pub fn window_two(a: &[u8], n: u32, b: &[u8]) -> u32 {
    window_sum(a) + n + window_sum(b)
}

pub fn window_rev(d: &[u8]) -> Vec<u8> {
    d.iter().rev().copied().collect()
}
