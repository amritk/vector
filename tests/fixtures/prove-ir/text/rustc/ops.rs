#![allow(clippy::all)]

pub static MASKS: [u8; 4] = [0x00, 0x40, 0x80, 0xc0];

#[derive(Clone, Copy)]
pub struct Pair {
    pub tag: u8,
    pub len: u32,
}

#[derive(Clone, Copy)]
pub enum Width {
    One = 1,
    Two = 2,
    Four = 4,
}

pub fn checked(a: i32, b: i32) -> i32 {
    (a + b - a * b) / b + a % b
}

pub fn checked_unsigned(a: u64, b: u64) -> u64 {
    (a + b - a * b) / b + a % b
}

pub fn bits(a: u32, b: i32, n: u32) -> u32 {
    (!a ^ (a << n) ^ (a >> n)) | ((b >> n) as u32) & 15
}

pub fn wrapping(a: u32, b: u32) -> u32 {
    a.wrapping_add(b).wrapping_mul(3).wrapping_sub(1)
}

pub fn option(a: u32, b: u32) -> Option<u32> {
    a.checked_add(b)
}

/// The arms are out of order.
pub fn length_of(first: u8) -> usize {
    match first >> 6 {
        2 => 4,
        0 => 1,
        3 => 8,
        _ => 2,
    }
}

pub fn put(buf: &mut [u8], at: usize, v: u8) -> bool {
    if at < buf.len() {
        buf[at] = v | MASKS[at & 3];
        true
    } else {
        false
    }
}

pub fn sum(buf: &[u8]) -> u32 {
    let mut total = 0u32;
    let mut i = 0;
    while i < buf.len() {
        total = total.wrapping_add(buf[i] as u32);
        i += 1;
    }
    total
}

pub fn width(w: Width) -> u8 {
    w as u8
}

pub fn pair(p: &Pair, flag: bool) -> u32 {
    if flag { p.len } else { p.tag as u32 }
}

pub fn pick(flag: bool, a: i64, b: i64) -> i64 {
    a.max(b) + flag as i64
}

pub fn stop(x: i32) -> i32 {
    if x < 0 {
        panic!("negative");
    }
    x
}
