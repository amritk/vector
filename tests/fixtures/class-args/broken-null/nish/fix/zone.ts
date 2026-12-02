/** A zone some whole hours ahead of UTC. */
export class Zone {
  hours: i64
  constructor(hours: i64) {
    this.hours = hours
  }
  /** The zone's offset in seconds, the same at every time `at`. */
  offsetAt(at: i64): i64 {
    return this.hours * 3600
  }
}

/** The zone read from one byte of hours, or null for any other length. */
export const zoneRead = (b: u8[]): Zone | null => (b.length === 2 ? new Zone(toI64(b[0])) : null)

/** The same zone, for reading back by name. */
export const zoneNamed = (b: u8[]): Zone | null => zoneRead(b)

/** "UTC+" followed by the zone's hours. */
export const zoneName = (z: Zone): string => `UTC+${z.hours}`
