/** A start and the numbers added to it. */
export class Tally {
  start: i32
  label: string
  added: i32[]
  constructor(start: i32, label: string) {
    this.start = start
    this.label = label
    this.added = []
  }
  /** Adds one number. */
  add(n: i32): void {
    this.added.push(n)
  }
  /** Adds each byte, and gives the total. */
  addAll(bytes: u8[]): i32 {
    for (const b of bytes) {
      this.added.push(toI32(b))
    }
    return this.total()
  }
  /** The start and every number added. */
  total(): i32 {
    let sum = toI64(this.start)
    for (const n of this.added) {
      sum = sum + toI64(n)
    }
    return toI32(sum)
  }
  /** The total, as a u64. */
  wide(): u64 {
    return toU64(this.total())
  }
  /** The mean of the start and the numbers added. */
  mean(): f64 {
    return toF64(this.total()) / toF64(this.added.length + 1)
  }
  /** The square root of the total. */
  root(): f64 {
    return Math.sqrt(toF64(this.total()))
  }
  /** A third of the total. */
  third(): f64 {
    return toF64(this.total()) / 3.0
  }
  /** Whether nothing was added. */
  empty(): boolean {
    return this.added.length === 0
  }
  /** The label. */
  name(): string {
    return this.label
  }
  /** The numbers added, a byte each. */
  seen(): u8[] {
    const out: u8[] = []
    for (const n of this.added) {
      out.push(toU8(n))
    }
    return out
  }
  /** The numbers added, a word each. */
  words(): u32[] {
    const out: u32[] = []
    for (const n of this.added) {
      out.push(toU32(n))
    }
    return out
  }
  /** The last number added as one byte, or null. */
  last(): u8[] | null {
    const seen = this.seen()
    if (seen.length === 0) {
      return null
    }
    return seen.slice(seen.length - 1, seen.length)
  }
}

/** Zero. */
export function tallyZero(): i32 {
  return 0
}
