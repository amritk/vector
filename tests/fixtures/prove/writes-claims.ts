import {
  addSwapped,
  areOne,
  byStep,
  clearAhead,
  clearOne,
  clearSlot,
  copyBytes,
  freshEach,
  mixInto,
  onlyIf,
  pick,
  put,
  putLast,
  putU32,
  readU32,
  reverseInto,
  swapIn,
} from "./writes"

const has = (xs: readonly u8[], i: i32): boolean => i >= 0 && i < xs.length

// `k` is a parameter, so what is said of byte `k` is said of each byte. What
// an array held before a call is read before it.
export const putWrites = (xs: u8[], i: i32, v: u8): boolean => {
  if (!has(xs, i)) return true
  put(xs, i, v)
  return xs[i] === v
}

export const putLeavesTheRest = (xs: u8[], i: i32, v: u8, k: i32): boolean => {
  if (!has(xs, i) || !has(xs, k) || i === k) return true
  const was = xs[k]
  put(xs, i, v)
  return xs[k] === was
}

export const u32RoundTrips = (xs: u8[], at: i32, v: u32): boolean => {
  if (at < 0 || xs.length < 4 || at > xs.length - 4) return true
  putU32(xs, at, v)
  return readU32(xs, at) === v
}

export const mixIsExact = (xs: u8[], i: i32, by: u8): boolean => {
  if (!has(xs, i)) return true
  const was = xs[i]
  return toU32(mixInto(xs, i, by)) === ((((toU32(was) ^ toU32(by)) + 1) & 0xff) | 1)
}

export const compoundReadsFirst = (xs: u8[], i: i32, v: u8): boolean => {
  if (!has(xs, i)) return true
  const was = xs[i]
  addSwapped(xs, i, v)
  return xs[i] === was
}

export const onlyIfAsked = (xs: u8[], go: boolean, how: u8): boolean => {
  if (xs.length === 0) return true
  const was = xs[0]
  onlyIf(xs, go, how)
  return xs[0] === (go ? 7 : was)
}

/** `dst` and `src` may be one array. */
export const copies = (dst: u8[], src: u8[], n: i32, k: i32): boolean => {
  if (n < 0 || n > 4 || dst.length < n || src.length < n || k < 0 || k >= n) return true
  const was = src[k]
  copyBytes(dst, src, n)
  return dst[k] === was
}

/** True because it leaves out the case where they are one array. */
export const reversesApart = (dst: u8[], src: u8[], k: i32): boolean => {
  if (dst === src || src.length > 4 || dst.length < src.length || !has(src, k)) return true
  reverseInto(dst, src)
  return dst[k] === src[src.length - 1 - k]
}

export const sameOrNot = (a: u8[], b: u8[]): boolean => {
  if (a.length === 0 || b.length === 0) return true
  a[0] = 1
  b[0] = 2
  return (a[0] === 2) === areOne(a, b)
}

export const pickWritesOne = (a: u8[], b: u8[], first: boolean): boolean => {
  if (a.length === 0 || b.length === 0) return true
  const other = first ? b[0] : a[0]
  const got = pick(a, b, first)
  got[0] = 5
  return (first ? a[0] : b[0]) === 5 && (areOne(a, b) || (first ? b[0] : a[0]) === other)
}

export const eachWayLeavesItsOwn = (xs: u8[], step: u8): boolean => {
  if (xs.length !== 4) return true
  xs[1] = 0
  xs[3] = 0
  const ret = byStep(xs, step)
  if (step === 0) return ret === 0 && xs[0] === 10 && xs[3] === 0
  return ret === 1 && xs[3] === (step < 3 ? 40 : 50) && xs[1] === (step < 3 ? 20 : 0) && (step !== 1 || xs[0] === 30)
}

export const startsAgain = (n: u8): boolean => freshEach(n) === n

export const eitherLength = (first: boolean): boolean => clearOne(first) === (first ? 420 : 204)

/** The turns of a loop that only `return` leaves are counted by what it returns from. */
export const findsTheSlot = (xs: u8[]): boolean => {
  if (xs.length !== 4) return true
  clearSlot(xs)
  return xs[0] === 0 || xs[1] === 0 || xs[2] === 0 || xs[3] === 0
}

export const readsAsItGoes = (xs: u8[]): boolean => {
  if (xs.length === 0 || xs.length > 4) return true
  const was = toI32(xs[0])
  return clearAhead(xs) === was
}

export const threeNames = (a: u8[], b: u8[], c: u8[]): boolean => {
  if (a.length === 0 || b.length === 0 || c.length === 0) return true
  const was = toI32(a[0]) + toI32(b[0])
  const sum = putLast(a, b, c)
  return sum === was || (areOne(a, c) && sum >= 200) || (areOne(b, c) && sum >= 200)
}

/** It says something of `swapIn` though it asks nothing of its answer: what it leaves alone. */
export const swapLeavesTheRest = (xs: u8[], i: i32, v: u8, k: i32): boolean => {
  if (!has(xs, i) || !has(xs, k) || i === k) return true
  const was = xs[k]
  const _old = swapIn(xs, i, v)
  return xs[k] === was
}

/** The write of a claim itself is one too. */
export const swapTwice = (xs: u8[], i: i32, v: u8): boolean => {
  if (!has(xs, i)) return true
  const was = swapIn(xs, i, v)
  return swapIn(xs, i, was) === v && xs[i] === was
}
