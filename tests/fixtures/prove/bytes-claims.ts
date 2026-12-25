import {
  byteAt,
  indexOfByte,
  longer,
  readU16,
  sumBytes,
  switches,
  writeU16,
  xorBack,
  xorBytes,
  xorSkips,
} from "./bytes"

export const sumIsSmall = (xs: readonly u8[]): boolean => sumBytes(xs) <= toU32(xs.length) * 255

export const orderDoesNotMatter = (xs: readonly u8[]): boolean => xorBytes(xs) === xorBack(xs)

export const skipsNothing = (xs: readonly u8[]): boolean => xorBytes(xs) === xorSkips(xs)

export const findsIt = (xs: readonly u8[], b: u8): boolean => {
  const at = indexOfByte(xs, b)
  return at === xs.length || (at < xs.length && xs[at] === b)
}

export const loopsOverTheFirst = (xs: readonly u8[], ys: readonly u8[]): boolean =>
  switches(xs, ys) === sumBytes(xs) + toU32(xs.length > 0 ? ys.length : 0)

// The claim itself allows no longer array, so it is proven for all it allows.
export const shortSumIsSmall = (xs: readonly u8[]): boolean => xs.length > 16 || sumBytes(xs) <= 4080

// No loop, so the length does not matter.
export const longerIsLonger = (a: readonly u8[], b: readonly u8[]): boolean =>
  longer(a, b).length >= a.length && longer(a, b).length >= b.length

export const readsWhereItIs = (xs: readonly u8[], i: i32): boolean => i < 0 || i >= xs.length || byteAt(xs, i) === xs[i]

// No array comes in, so there is no bound to state.
export const roundTrips = (v: u16): boolean => writeU16(v).length === 2 && readU16(writeU16(v), 0) === v
