pub struct HmacKey {
    k: Vec<u8>,
}

impl HmacKey {
    pub fn new(k: &[u8]) -> HmacKey {
        HmacKey { k: k.to_vec() }
    }
}

pub struct Scratch {
    n: u32,
}

pub struct TzifZone {
    base: i64,
}

impl TzifZone {
    pub fn offset_at(&self, at: i64) -> i64 {
        if at > 0 { self.base } else { 0 }
    }

    pub fn abbrev_at(&self, at: i64) -> Option<String> {
        if at > 0 { Some(format!("T{}", self.base)) } else { None }
    }
}

pub fn key_make(alg: &str, k: &[u8]) -> Option<HmacKey> {
    if alg == "HS256" { Some(HmacKey::new(k)) } else { None }
}

pub fn scratch_new() -> Scratch {
    Scratch { n: 0 }
}

pub fn sign(key: &HmacKey, m: &[u8]) -> Vec<u8> {
    [&key.k[..], m].concat()
}

pub fn sign_new(key: &HmacKey, m: &[u8]) -> Vec<u8> {
    sign(key, m)
}

pub fn sign_secret(key: &HmacKey, m: &[u8]) -> Vec<u8> {
    sign(key, m)
}

pub fn mix(a: u32, key: &HmacKey, b: u32) -> u32 {
    a + 10 * key.k.len() as u32 + b
}

pub fn bump(n: u32, s: &mut Scratch) -> u32 {
    s.n += 1;
    n + s.n
}

pub fn zone_at(b: &[u8]) -> Option<TzifZone> {
    if b.len() == 1 { Some(TzifZone { base: b[0] as i64 }) } else { None }
}

pub fn zone_name(b: &[u8]) -> Option<TzifZone> {
    zone_at(b)
}

pub fn zone_keyed(r: &HmacKey, b: &[u8]) -> Option<TzifZone> {
    if r.k.is_empty() { None } else { zone_at(b) }
}

pub fn zone_window(b: &[u8]) -> Option<TzifZone> {
    zone_at(b)
}

pub fn zone_abbrev(b: &[u8]) -> TzifZone {
    TzifZone { base: b[0] as i64 }
}

pub fn zone_label(z: &TzifZone) -> String {
    format!("UTC+{}", z.base)
}
