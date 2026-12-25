import { xorBytes } from "./bytes"

const spins = (b: u8): u8 => {
  let i: i32 = 0
  while (i < 300) {
    i = i + 1
  }
  return b
}

// Each holds to 16. Past it the value is still true, but the claim never gets to say so.

export const readsPast = (xs: readonly u8[]): boolean =>
  xs.length < 17 ? xorBytes([1]) === 1 : toU32(xs[xs.length - 17 + 17]) < 256

export const spinsPast = (xs: readonly u8[]): boolean =>
  xs.length < 17 ? xorBytes([1]) === 1 : toU32(spins(xs[0])) < 256
