import { areOne, onlyIf, pick, put, putU32, readU32, reverseInto } from "./writes"

const has = (xs: readonly u8[], i: i32): boolean => i >= 0 && i < xs.length

/** False past the end, where the write panics. */
export const putAnywhere = (xs: u8[], i: i32, v: u8): boolean => {
  put(xs, i, v)
  return true
}

/** False when the byte there was not `v` already. */
export const putChangesNothing = (xs: u8[], i: i32, v: u8): boolean => {
  if (!has(xs, i)) return true
  const was = xs[i]
  put(xs, i, v)
  return xs[i] === was
}

/** False when `v` does not read the same from its other end. */
export const u32TheOtherWay = (xs: u8[], v: u32): boolean => {
  if (xs.length !== 4) return true
  putU32(xs, 0, v)
  return toU32(xs[0]) === (readU32(xs, 0) & 0xff)
}

/** True of two arrays, and false when they are one. */
export const reverses = (dst: u8[], src: u8[]): boolean => {
  if (src.length !== 2 || dst.length < 2) return true
  const was = src[1]
  const first = src[0]
  reverseInto(dst, src)
  return dst[0] === was && dst[1] === first
}

/** True of two arrays, and false when they are one. */
export const otherIsKept = (a: u8[], b: readonly u8[]): boolean => {
  if (a.length === 0 || b.length === 0) return true
  const was = b[0]
  put(a, 0, 1)
  return b[0] === was
}

/** False only when the last two are one array. */
export const lastTwoApart = (a: readonly u8[], b: u8[], c: readonly u8[]): boolean => {
  if (b.length === 0 || c.length === 0 || areOne(a, b)) return true
  const was = c[0]
  put(b, 0, 1)
  return c[0] === was
}

/** False when it was not asked. */
export const alwaysWrites = (xs: u8[], go: boolean): boolean => {
  if (xs.length === 0) return true
  onlyIf(xs, go, 1)
  return xs[0] === 7
}

/** False for the array it did not pick. */
export const picksTheFirst = (a: u8[], b: u8[], first: boolean): boolean => {
  if (a.length === 0 || b.length === 0) return true
  pick(a, b, first)
  return a[0] === 1
}

/** True whatever `copyBytes` does: the last write is the claim's own. */
export const saysNothing = (dst: u8[], src: readonly u8[]): boolean => {
  if (dst.length === 0) return true
  const n = onlyIf(dst, false, 0) ? 1 : 0
  dst[0] = 3
  return n >= 0 && dst[0] === 3
}

/** True whatever `readU32` answers: its array is `readonly`, so it cannot write to it. */
export const readersDoNotWrite = (xs: u8[]): boolean => {
  if (xs.length < 4) return true
  const was = xs[0]
  const _got = readU32(xs, 0)
  return xs[0] === was
}

/** Right up to the bound, and a longer array breaks it. */
export const shortOnly = (xs: u8[]): boolean => {
  if (xs.length === 0) return true
  put(xs, 0, 1)
  return xs.length <= 16
}
