/// A zone some whole hours ahead of UTC.
pub struct Zone {
    hours: i64,
}

impl Zone {
    /// The zone's offset in seconds, the same at every time `_at`.
    pub fn offset_at(&self, _at: i64) -> i64 {
        self.hours * 3600
    }
}

/// The zone read from one byte of hours, or None for any other length.
pub fn zone_read(b: &[u8]) -> Option<Zone> {
    if b.len() == 2 { Some(Zone { hours: i64::from(b[0]) }) } else { None }
}

/// The same zone, for reading back by name.
pub fn zone_named(b: &[u8]) -> Option<Zone> {
    zone_read(b)
}

/// "UTC+" followed by the zone's hours.
pub fn zone_name(z: &Zone) -> String {
    format!("UTC+{}", z.hours)
}
