import { bitCount, countTo, crcByte, digits, firstSet, hides, jumps, maskedShift, shadows, triangle } from "./loops"

export const crcIsLinear = (a: u8, b: u8): boolean => crcByte(a ^ b) === (crcByte(a) ^ crcByte(b))
export const crcSeven = (): boolean => crcByte(1) === 7
export const countsBits = (v: u32): boolean => bitCount(v) >= 0 && bitCount(v) <= 32
export const countsDigits = (v: u32): boolean => digits(v) % 100 >= 1 && digits(v) % 100 <= 10
export const oneDigit = (): boolean => digits(7) === 101 && digits(70) === 102 && digits(500) === 203
export const jumpsPinned = (): boolean =>
  jumps(9, 9) === 1866 && jumps(2, 9) === 1556 && jumps(9, 2) === 322 && jumps(3, 3) === 56
export const findsTheFirst = (v: u16): boolean => {
  const at = firstSet(v)
  return v === 0 ? at === -1 : at >= 0 && at < 16 && (toI32(v) & ((1 << (at + 1)) - 1)) === 1 << at
}
export const shadowsKeep = (a: u8): boolean => shadows(a) === 121 + toI32(a)
export const hidesNothing = (a: u8): boolean => hides(a) === 3000 + toI32(a)
export const masksTheCount = (most: u8): boolean => maskedShift(most) === toI32(most)
export const triangleIsHalf = (n: i32): boolean => n < 0 || n > 100 || triangle(n) * 2 === n * (n + 1)
/** The claim has the loop: a slow reference for a quick function. */
export const countsByHand = (v: u8): boolean => {
  let n = 0
  for (let i = 0; i < 8; i++) {
    n += (toI32(v) >> i) & 1
  }
  return bitCount(toU32(v)) === n
}
export const reaches = (n: i32): boolean => n > 5 || n < -9 || countTo(n, 5) === 5
/** Exactly as many turns as vector unrolls. */
export const atTheMost = (): boolean => triangle(256) === 32896
