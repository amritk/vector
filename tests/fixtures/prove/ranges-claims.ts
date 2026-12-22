import { clamp, grows, local, low, passes, short, signed, steps, tenth } from "./ranges"

/** An input of a ranged type is one in its range. */
export const inputsAreInRange = (d: integer<0, 9>): boolean => tenth(d) >= 9 && tenth(d) <= 99
export const doubles = (a: integer<-128, 127>): boolean => signed(a) === a + a
export const clamps = (a: i32): boolean => clamp(a) === a || a < -5 || a > 5
export const localFits = (a: integer<1, 6>): boolean => local(a) === a - 1
export const growsInRange = (a: integer<0, 5>, by: integer<0, 5>): boolean => grows(a, by) === a + by

/** The type alone says so, whatever `low` does. */
export const saysItsType = (a: i32): boolean => low(a) <= 255

export const argumentOut = (d: i32): boolean => tenth(d) !== 1
export const localTooLow = (a: integer<0, 6>): boolean => local(a) !== 7
export const localTooHigh = (a: integer<1, 7>): boolean => local(a) !== 7
export const growsTooFar = (a: integer<0, 5>, by: integer<0, 6>): boolean => grows(a, by) !== 99
export const stepsTooFar = (a: integer<0, 10>): boolean => steps(a) !== 99
export const returnTooHigh = (a: i32): boolean => short(a) !== 300
export const rangesDiffer = (a: i32): boolean => passes(a) !== 1
