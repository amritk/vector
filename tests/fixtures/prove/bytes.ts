/** Byte functions for `vector prove`: right ones, and ones that are wrong at an edge. */

export const sumBytes = (xs: readonly u8[]): u32 => {
  let sum: u32 = 0
  for (const x of xs) {
    sum = sum + toU32(x)
  }
  return sum
}

/** The length, counted: a loop with a turn for each byte. */
export const countBytes = (xs: readonly u8[]): i32 => {
  let n = 0
  for (const x of xs) {
    n = x > 255 ? 0 : n + 1
  }
  return n
}

export const xorBytes = (xs: readonly u8[]): u8 => {
  let out: u8 = 0
  for (let i = 0; i < xs.length; i++) {
    out = out ^ xs[i]
  }
  return out
}

/** The same, from the other end. */
export const xorBack = (xs: readonly u8[]): u8 => {
  let out: u8 = 0
  let i = xs.length - 1
  while (i >= 0) {
    out = out ^ xs[i]
    i = i - 1
  }
  return out
}

/** The same, with a `for…of` that changes its own copy of a byte and skips. */
export const xorSkips = (xs: readonly u8[]): u8 => {
  let out: u8 = 0
  for (let x of xs) {
    if (x === 0) continue
    x = x ^ 255
    out = out ^ x ^ 255
  }
  return out
}

/** The first index of `b`, or the length. */
export const indexOfByte = (xs: readonly u8[], b: u8): i32 => {
  let i = 0
  for (const x of xs) {
    if (x === b) break
    i = i + 1
  }
  return i
}

/** Reads one past the end when `b` is not there. */
export const scansPast = (xs: readonly u8[], b: u8): i32 => {
  let i = 0
  while (xs[i] !== b) {
    i = i + 1
  }
  return i
}

export const byteAt = (xs: readonly u8[], i: i32): u8 => xs[i]

export const byteAtWide = (xs: readonly u8[], i: i64): u8 => xs[i]

export const readU16 = (xs: readonly u8[], at: i32): u16 =>
  at >= 0 && at < xs.length - 1 ? (toU16(xs[at]) << 8) | toU16(xs[at + 1]) : 0

export const writeU16 = (v: u16): u8[] => [toU8(v >> 8), toU8(v)]

/** The one of two arrays that is longer. */
export const longer = (a: readonly u8[], b: readonly u8[]): readonly u8[] => (a.length >= b.length ? a : b)

/** Switches what `xs` names in the middle of a loop over it, which goes on over the first. */
export const switches = (xs: readonly u8[], ys: readonly u8[]): u32 => {
  let zs = xs
  let sum: u32 = 0
  for (const z of zs) {
    zs = ys
    sum = sum + toU32(z)
  }
  return sum + toU32(zs.length)
}

/** True only of arrays of more than 16. */
export const isLong = (xs: readonly u8[]): boolean => xs.length > 16

export const clears = (xs: u8[]): u8 => {
  xs[0] = 0
  return xs[0]
}

export const grows = (xs: u8[]): i32 => {
  xs.push(1)
  return xs.length
}

export const sameArray = (a: readonly u8[], b: readonly u8[]): boolean => a === b

const TABLE: readonly u16[] = [1, 2, 3]

export const fromTable = (i: i32): u16 => (i >= 0 && i < 3 ? TABLE[i] : 0)

export const sumWords = (xs: readonly u32[]): i32 => xs.length
