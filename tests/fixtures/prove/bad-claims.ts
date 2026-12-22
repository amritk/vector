import { countdown, half, next, ratio, scaled, total } from "./bad"
import { CEILING } from "./limits"
import { branches } from "./many"

/** Holds. */
export const halfIsSmaller = (a: i32): boolean => a < 0 || half(a) <= a

/** False at 0. */
export const halfIsLess = (a: i32): boolean => a < 0 || half(a) < a

/** `next` panics at the largest i32. */
export const nextIsMore = (a: i32): boolean => next(a) > a

/** True of the value it wraps to, but `next` panics before it answers one. */
export const nextDiffers = (a: i32): boolean => next(a) !== a

/** `ratio` panics on zero. */
export const ratioOfZero = (b: i32): boolean => ratio(0, b) === 0

/** `ratio` panics on MIN / -1 too. */
export const ratioByOne = (a: i32): boolean => ratio(a, -1) !== a || a === 0

/** No input passes the guard, so this says nothing. */
export const neverRuns = (a: i32): boolean => a <= 5 || a >= 5 || half(a) === 99

/** True whatever `half` answers. */
export const saysNothing = (a: i32): boolean => half(a) === 1 || half(a) !== 1 || a === a + 0

/** About nothing imported. */
export const alone = (a: i32): boolean => (a & 1) <= 1

/** A loop. */
export const loops = (n: i32): boolean => total(n) >= 0

/** Recursion. */
export const recurses = (n: i32): boolean => countdown(n) === 0

/** A float. */
export const floats = (n: i32): boolean => toI32(scaled(toF64(n))) >= n

/** Two modules declare CEILING, and the dump does not say which this is. */
export const ambiguous = (a: i32): boolean => half(a) <= 1073741823 || a > CEILING

/** Holds, but has more branches than vector runs. */
export const tooMany = (a: i32): boolean => branches(a) >= 0

/** Not a claim. */
export const notAClaim = (a: i32): i32 => half(a)
