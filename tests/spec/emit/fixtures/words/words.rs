pub fn words_rev16(w: &[u16]) -> Vec<u16> {
    w.iter().rev().copied().collect()
}

pub fn words_swap64(w: &[u64]) -> Option<Vec<u64>> {
    if w.len() > 2 {
        return None;
    }
    Some(w.iter().map(|x| x.rotate_left(32)).collect())
}

pub fn words_count64(w: Option<&[u64]>) -> i32 {
    w.map_or(-1, |v| v.len() as i32)
}

pub fn words_inc32(w: &[u32]) -> Vec<u32> {
    w.iter().map(|x| x + 1).collect()
}
