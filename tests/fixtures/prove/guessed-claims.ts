import { allUpTo, atLeastOne, counted, evenZero, threeEach, upAndDown } from "./guessed"

// Each is true of every length and every number of turns.

export const noneOver = (xs: u8[], most: u8, i: i32): boolean =>
  !allUpTo(xs, most) || i < 0 || i >= xs.length || xs[i] <= most

/** The loop is behind an `if`, and both calls have one of their own. */
export const countsBoth = (a: i32, b: i32): boolean => counted(a) === a && counted(b) === b

export const comesDown = (n: i32): boolean => n < 0 || upAndDown(n) === 0

export const turnsOnce = (n: i32): boolean => atLeastOne(n) >= n && atLeastOne(n) >= 1

/** The loop inside takes three turns, so it is unrolled in each turn of the one around it. */
export const countsOuter = (n: i32): boolean => n < 0 || threeEach(n) === n

/** Leaves by a `break`, past a `continue`. */
export const foundIsEven = (xs: u8[]): boolean => evenZero(xs) === -1 || evenZero(xs) % 2 === 0
