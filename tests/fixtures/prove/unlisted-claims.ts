import { lowest, tail } from "./unlisted"

export const claimLowest = (xs: readonly u8[]): boolean => xs.length === 0 || lowest(xs) === xs[0]

/** False for an array that starts with 0. */
export const claimNotZero = (xs: readonly u8[]): boolean => xs.length === 0 || lowest(xs) > 0

export const claimTail = (n: i32): boolean => tail("ab").length === n
