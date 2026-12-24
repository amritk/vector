import {
  byteAt,
  byteAtWide,
  clears,
  fromTable,
  grows,
  isLong,
  sameArray,
  scansPast,
  sumBytes,
  sumWords,
  writeU16,
} from "./bytes"

export const sumIsLess = (xs: readonly u8[]): boolean => xs.length === 0 || sumBytes(xs) < toU32(xs.length) * 255

export const upToTheLength = (xs: readonly u8[], i: i32): boolean => i < 0 || i > xs.length || byteAt(xs, i) <= 255

export const fromMinusOne = (xs: readonly u8[], i: i32): boolean => i < 0 - 1 || i >= xs.length || byteAt(xs, i) <= 255

// 2^32 is not index 0.
export const isNotCutDown = (xs: readonly u8[]): boolean => xs.length === 0 || byteAtWide(xs, 4294967296) === xs[0]

export const alwaysFinds = (xs: readonly u8[], b: u8): boolean => scansPast(xs, b) >= 0

export const lowByteFirst = (v: u16): boolean => writeU16(v)[0] === toU8(v)

export const neverLong = (xs: readonly u8[]): boolean => !isLong(xs)

export const neverSixteen = (xs: readonly u8[]): boolean => xs.length !== 16 || isLong(xs)

export const writes = (xs: u8[]): boolean => clears(xs) === 0

export const pushes = (xs: u8[]): boolean => grows(xs) > 0

export const isItself = (xs: readonly u8[]): boolean => sameArray(xs, xs)

export const readsTable = (i: i32): boolean => fromTable(i) < 4

export const words = (xs: readonly u32[]): boolean => sumWords(xs) >= 0
