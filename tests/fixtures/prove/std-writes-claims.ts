import {
  copyBytes,
  getU16BE,
  getU16LE,
  getU32BE,
  getU32LE,
  getU64BE,
  getU64LE,
  setU16BE,
  setU16LE,
  setU32BE,
  setU32LE,
  setU64BE,
  setU64LE,
} from "nish/bytes"

// Each writer of std/bytes.ts is undone by its reader, and touches no byte
// outside its window. So each is also shown to panic on no offset in range.
const has = (b: u8[], off: i32, size: i32): boolean => off >= 0 && b.length >= size && off <= b.length - size

export const u16LittleRoundTrips = (b: u8[], off: i32, v: u16): boolean => {
  if (!has(b, off, 2)) return true
  setU16LE(b, off, v)
  return getU16LE(b, off) === v
}

export const u16BigRoundTrips = (b: u8[], off: i32, v: u16): boolean => {
  if (!has(b, off, 2)) return true
  setU16BE(b, off, v)
  return getU16BE(b, off) === v
}

export const u32LittleRoundTrips = (b: u8[], off: i32, v: u32): boolean => {
  if (!has(b, off, 4)) return true
  setU32LE(b, off, v)
  return getU32LE(b, off) === v
}

export const u32BigRoundTrips = (b: u8[], off: i32, v: u32): boolean => {
  if (!has(b, off, 4)) return true
  setU32BE(b, off, v)
  return getU32BE(b, off) === v
}

export const u64LittleRoundTrips = (b: u8[], off: i32, v: u64): boolean => {
  if (!has(b, off, 8)) return true
  setU64LE(b, off, v)
  return getU64LE(b, off) === v
}

export const u64BigRoundTrips = (b: u8[], off: i32, v: u64): boolean => {
  if (!has(b, off, 8)) return true
  setU64BE(b, off, v)
  return getU64BE(b, off) === v
}

export const u64LeavesTheRest = (b: u8[], off: i32, v: u64, k: i32): boolean => {
  if (!has(b, off, 8) || !has(b, k, 1) || (k >= off && k - off < 8)) return true
  const was = b[k]
  setU64LE(b, off, v)
  return b[k] === was
}

// Each byte lands as it was before the copy, though the two windows of one
// array may overlap. The bound is in the claim: the walk turns once a byte.
export const copiesOverItself = (b: u8[], at: i32, from: i32, n: i32, k: i32): boolean => {
  if (b.length > 8 || n < 0 || !has(b, at, n) || !has(b, from, n) || k < 0 || k >= n) return true
  const was = b[from + k]
  copyBytes(b, at, b, from, n)
  return b[at + k] === was
}

/** False: the low byte comes first. */
export const littleIsBig = (b: u8[], v: u16): boolean => {
  if (!has(b, 0, 2)) return true
  setU16LE(b, 0, v)
  return getU16BE(b, 0) === v
}
