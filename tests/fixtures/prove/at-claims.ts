import { byteAt, sumBytes } from "./bytes"

// No loop, so z3 proves it for every length at once.
export const readsWhereItIs = (xs: readonly u8[], i: i32): boolean => i < 0 || i >= xs.length || byteAt(xs, i) === xs[i]

// The claim itself allows no longer array, whatever --max-length is.
export const shortSumIsSmall = (xs: readonly u8[]): boolean => xs.length > 17 || sumBytes(xs) <= 4335
