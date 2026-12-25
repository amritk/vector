export class HmacKey {
  readonly k: Uint8Array
  constructor(k: Uint8Array) {
    this.k = k
  }
}

export class Scratch {
  n = 1
}

export class TzifZone {
  readonly base: bigint
  constructor(base: bigint) {
    this.base = base
  }
  offsetAt(at: bigint): bigint {
    return at > 0n ? this.base : 0n
  }
  abbrevAt(at: bigint): string | null {
    return at > 0n ? `T${this.base}` : null
  }
}

export const keyMake = (alg: string, k: Uint8Array): HmacKey | null => (alg === "HS256" ? new HmacKey(k) : null)

export const scratchNew = (): Scratch => new Scratch()

export const sign = (key: HmacKey, m: Uint8Array): Uint8Array => new Uint8Array([...key.k, ...m])

export const signNew = (key: HmacKey, m: Uint8Array): Uint8Array => sign(key, m)

export const signSecret = (key: HmacKey, m: Uint8Array): Uint8Array => sign(key, m)

export const mix = (a: number, key: HmacKey, b: number): number => a + 10 * key.k.length + b

export const bump = (n: number, s: Scratch): number => n + s.n

export const zoneAt = (b: Uint8Array): TzifZone | undefined => (b.length === 1 ? new TzifZone(BigInt(b[0])) : undefined)

export const zoneName = (b: Uint8Array): TzifZone | undefined => zoneAt(b)

export const zoneKeyed = (r: HmacKey, b: Uint8Array): TzifZone | undefined => (r.k.length > 0 ? zoneAt(b) : undefined)

export const zoneWindow = (b: Uint8Array): TzifZone | undefined => zoneAt(b)

export const zoneAbbrev = (b: Uint8Array): TzifZone | undefined => zoneAt(b)

export const zoneLabel = (z: TzifZone): string => `UTC+${z.base}`
