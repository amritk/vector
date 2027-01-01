import { getI32LE, getU16BE, getU16LE, getU32BE, getU32LE, getU64BE, getU64LE } from "nish/bytes"

// Each reader of std/bytes.ts checks its window with a guard that panics, so a
// PROVEN claim here also says the guard lets every offset in range through.
const has = (b: u8[], off: i32, size: i32): boolean => off >= 0 && b.length >= size && off <= b.length - size

export const u16IsLittleEndian = (b: u8[], off: i32): boolean =>
  !has(b, off, 2) || toU32(getU16LE(b, off)) === (toU32(b[off]) | (toU32(b[off + 1]) << 8))

export const u16SwapsToBigEndian = (b: u8[], off: i32): boolean => {
  if (!has(b, off, 2)) {
    return true
  }
  const v = toU32(getU16LE(b, off))
  return toU32(getU16BE(b, off)) === (((v << 8) | (v >> 8)) & 0xffff)
}

export const u32IsTwoHalves = (b: u8[], off: i32): boolean =>
  !has(b, off, 4) || getU32LE(b, off) === (toU32(getU16LE(b, off)) | (toU32(getU16LE(b, off + 2)) << 16))

export const u32BigIsTwoHalves = (b: u8[], off: i32): boolean =>
  !has(b, off, 4) || getU32BE(b, off) === ((toU32(getU16BE(b, off)) << 16) | toU32(getU16BE(b, off + 2)))

// The high half is moved by multiplying: CodeQL reads a u64 `<< 32` as a 32-bit shift.
export const u64IsTwoHalves = (b: u8[], off: i32): boolean =>
  !has(b, off, 8) || getU64LE(b, off) === (toU64(getU32LE(b, off)) | (toU64(getU32LE(b, off + 4)) * 0x1_0000_0000))

export const u64BigIsTwoHalves = (b: u8[], off: i32): boolean =>
  !has(b, off, 8) || getU64BE(b, off) === ((toU64(getU32BE(b, off)) * 0x1_0000_0000) | toU64(getU32BE(b, off + 4)))

export const i32IsTheU32 = (b: u8[], off: i32): boolean =>
  !has(b, off, 4) || getI32LE(b, off) === toI32(getU32LE(b, off))

/** False for an offset out of range, where the guard panics. */
export const readsAnywhere = (b: u8[], off: i32): boolean => getU16LE(b, off) === getU16LE(b, off)
