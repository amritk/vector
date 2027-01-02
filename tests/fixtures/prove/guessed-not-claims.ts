import { allUpTo, atLeastOne, counted, nEach, stuck, sumsHeavy } from "./guessed"

// None of these may be PROVEN. Two are false past what vector unrolls.

/** False at a million, and there is no array to be longer. */
export const neverAMillion = (n: i32): boolean => counted(n) !== 1000000

/** False of the seventeenth byte, one more than an array is given. */
export const sixteenAtMost = (xs: u8[], i: i32): boolean =>
  !allUpTo(xs, 9) || i < 0 || i >= xs.length || (i < 16 && xs[i] <= 9)

/** Nothing comes back to say so for an `n` over 0. */
export const stuckIsZero = (n: i32): boolean => stuck(n) === 0

/** Panics on seventeen bytes, and is true whenever it does not. */
export const sumIsNotNegative = (xs: u8[]): boolean => sumsHeavy(xs) >= 0

/** True, by something vector does not guess: `i` is at most `n`, or 1. */
export const turnsNoMore = (n: i32): boolean => atLeastOne(n) === (n < 1 ? 1 : n)

/** True, but the loop inside has no fixed number of turns. */
export const countsSlowly = (n: i32): boolean => nEach(n) === 4
