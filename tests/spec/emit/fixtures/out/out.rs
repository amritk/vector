pub fn out_copy(d: &[u8], out: &mut [u8], at: usize) -> usize {
    out[at..at + d.len()].copy_from_slice(d);
    at + d.len()
}

pub fn out_maybe(d: &[u8], out: &mut [u8], at: usize) -> Option<usize> {
    if d.is_empty() {
        return None;
    }
    out[at..at + d.len()].copy_from_slice(d);
    out[at + d.len()] = 0;
    Some(at + d.len() + 1)
}

pub fn out_win(out: &mut [u8], at: usize, n: u32, d: &[u8]) -> usize {
    out[at] = n as u8;
    out[at + 1..at + 1 + d.len()].copy_from_slice(d);
    at + 1 + d.len()
}

pub fn out_mix(o: Option<&[u8]>, w: &[u32], out: &mut [u8], at: usize, n: u64, b: bool, s: &str, x: f64) -> usize {
    let mut all = o.unwrap_or(&[]).to_vec();
    for v in w {
        all.extend(v.to_be_bytes());
    }
    all.extend(n.to_be_bytes());
    all.push(b as u8);
    all.extend(s.as_bytes());
    all.push(x as u8);
    out[at..at + all.len()].copy_from_slice(&all);
    at + all.len()
}

pub fn out_seed(n: u32) -> Vec<u8> {
    (0..n as u8).collect()
}

pub fn out_big(d: &[u8], out: &mut [u8], at: usize) -> usize {
    out_copy(d, out, at)
}

pub fn out_huge(d: &[u8], out: &mut [u8], at: usize) -> usize {
    out_copy(d, out, at)
}

pub fn out_inf(d: &[u8], out: &mut [u8], at: usize) -> usize {
    out_copy(d, out, at)
}

pub fn out_nan(d: &[u8], out: &mut [u8], at: usize) -> usize {
    out_copy(d, out, at)
}
