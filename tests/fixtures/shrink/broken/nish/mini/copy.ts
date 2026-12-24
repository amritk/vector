/** Copies what it is given, wrongly, for the shrinking goldens. */

/** Wrong where `b` has a byte of 0x40 or more. */
export const copyPair = (a: u8[], b: u8[]): u8[] => {
  for (const x of b) {
    if (x >= 0x40) {
      return []
    }
  }
  return a
}

/** Wrong at -20 and below. */
export const copyBelow = (n: i32): i32 => (n <= -20 ? 0 : n)

/** Always wrong. */
export const copyNone = (n: i32): i32 => (n === 0 ? 1 : 0)

/** Wrong above 2^63 + 5. */
export const copyWide = (n: u64): u64 => (n > 9223372036854775813 ? toU64(0) : n)

/** Wrong where `s` has a quote. */
export const copyText = (s: string): string => (s.indexOf('"') >= 0 ? `${s}!` : s)

/** Wrong at 80 nonzero bytes and more. */
export const copyDense = (b: u8[]): u8[] => {
  let set: u32 = 0
  for (const x of b) {
    if (x !== 0) {
      set += 1
    }
  }
  return set >= 80 ? [] : b
}

/** Wrong at four bytes and more, and crashes on one to three. */
export const copyCrash = (b: u8[]): u8[] => {
  if (b.length >= 4) {
    return []
  }
  if (b.length >= 1) {
    panic("too short")
  }
  return b
}
