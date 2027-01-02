import { bitCount, countTo, rest, slow, thousand, triangle } from "./loops"

/** Holds as far as vector unrolls, and says nothing past it. */
export const triangleIsMore = (n: i32): boolean => n < 0 || triangle(n) >= n

/** One turn more than vector unrolls. */
export const oneTooMany = (): boolean => triangle(257) === 33153

/** False within the turns vector unrolls, so the rest does not matter. */
export const triangleIsSmall = (n: i32): boolean => n < 1 || triangle(n) < 500

/** Panics within them. */
export const neverComesBack = (n: i32): boolean => n < 2147483600 || countTo(n, 0) === 0

/**
 * Holds, but its loop ends only because `bitCount` answers 32 at most, so
 * whether it says anything about `bitCount` is not settled in 256 turns.
 */
export const countsUp = (v: u32): boolean => {
  const bits = bitCount(v)
  let i = 0
  while (i < bits) i++
  return i >= bits
}

/** Too slow for any input. */
export const slowIsSmall = (a: u8): boolean => slow(a) <= 0xffff

/** The loop named is the one in `thousand`, which runs first: past it, `triangle` is given a value no call returns. */
export const sumsToThousand = (): boolean => triangle(thousand()) === 500500

/** Proved by what the loops keep true, but `thousand` takes too many turns to sample, so it is not PROVEN. */
export const nothingLeft = (): boolean => rest(thousand()) === 0

/** Runs for as long as a counter that is not `half`'s takes. */
export const slowPromise = (n: i32): boolean => {
  let i = 0
  while (i < n) i++
  return i >= n && (triangle(2) === 3 || triangle(2) !== 3)
}
