import { wrappingAdd, wrappingMul, wrappingSub } from "nish:unsafe"
import {
  arith32,
  arith64,
  compareSigned,
  compareUnsigned,
  flow,
  lazy,
  minmax,
  narrow,
  shifts16,
  shifts32,
  shifts64,
  shifts8,
  unsigned,
  widen,
} from "./ops"

export const addWraps = (a: u32, b: u32): boolean => unsigned(unsigned(a, b, 0), b, 1) === a
export const negates = (a: u32): boolean => unsigned(a, 0, 5) + a === 0
export const halvesTheHighHalf = (a: u32): boolean => unsigned(a, 2, 3) <= 0x7fff_ffff
export const remainderOfHigh = (a: u32): boolean => unsigned(a, 10, 4) < 10
export const orKeepsBits = (a: i64): boolean => arith64(a, a, 5) === a
export const mulCommutes = (a: u32, b: u32): boolean => unsigned(a, b, 2) === unsigned(b, a, 2)
export const remainderFits = (a: i32): boolean => arith32(a, 7, 4) > -7 && arith32(a, 7, 4) < 7
export const remainderTakesTheSign = (a: i32): boolean => a >= 0 || arith32(a, 7, 4) <= 0
export const quotient64 = (a: i64): boolean => arith64(a, 1000, 2) <= 9223372036854775
export const countIsMasked = (a: i32): boolean => shifts32(a, 33, 0) === shifts32(a, 1, 0)
export const count64 = (a: u64): boolean => shifts64(a, 64, 1) === a
export const count8 = (a: u8): boolean => shifts8(a, 9, 0) === shifts8(a, 1, 0)
export const count16 = (a: u16): boolean => shifts16(a, 17, 1) === shifts16(a, 1, 1)
export const ordered = (a: i64, b: i64): boolean => compareSigned(a, b, 0) === compareSigned(b, a, 2)
export const total16 = (a: u16, b: u16): boolean => compareUnsigned(a, b, 1) || compareUnsigned(b, a, 0)
export const signExtends = (a: i32): boolean => a >= 0 || widen(a, 0, 0) > 0xffff_ffff
export const byteFits = (a: i64): boolean => narrow(a, 1) >= 0 && narrow(a, 1) <= 255
export const smaller = (a: i32, b: i32): boolean => minmax(a, b, 0, 0) <= minmax(a, b, 0, 1)
export const flowIsBounded = (a: i32, b: boolean): boolean => flow(a, b) < 2100
export const lazyIsSafe = (a: i32): boolean => !lazy(a, 0) || a > 100
export const wraps = (a: i32, b: i32): boolean =>
  narrow(toI64(wrappingSub(wrappingAdd(a, b), b)), 0) === a && wrappingMul(narrow(toI64(a), 0), 2) === wrappingAdd(a, a)
