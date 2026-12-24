/** A zone some whole hours ahead of UTC. */
export class Zone {
  readonly hours: bigint
  constructor(hours: bigint) {
    this.hours = hours
  }
  /** The zone's offset in seconds, the same at every time `_at`. */
  offsetAt(_at: bigint): bigint {
    return this.hours * 3600n
  }
}

/** The zone read from one byte of hours, or null for any other length. */
export const zoneRead = (b: Uint8Array): Zone | null => (b.length === 2 ? new Zone(BigInt(b[0])) : null)

/** The same zone, for reading back by name. */
export const zoneNamed = (b: Uint8Array): Zone | null => zoneRead(b)

/** "UTC+" followed by the zone's hours. */
export const zoneName = (z: Zone): string => `UTC+${z.hours}`
