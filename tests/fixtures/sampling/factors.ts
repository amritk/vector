/** What to do with a root. */
export enum Use {
  Keep = 3,
  Flip = 5,
}

/** Whether `a` and `b` are the factors of a product of two primes, which z3 does not find. */
const multiply = (a: u32, b: u32): boolean => a > 1 && b > 1 && toU64(a) * toU64(b) === 8539734250799242291

/** A branch z3 leaves undecided, in a function with a parameter of each type an input is made for. */
export const factors = (a: u32, b: u32, scale: integer<3, 9>, use: Use, on: boolean, xs: readonly u8[]): i32 => {
  if (multiply(a, b)) {
    return 1
  }
  if (xs.length > 0 && on) {
    return toI32(xs[0]) + scale
  }
  return use === Use.Flip ? -scale : scale
}

/** The same branch, after a loop that takes more turns on most inputs than vector unrolls. */
export const spins = (n: u32, a: u32, b: u32): u32 => {
  let turns: u32 = 0
  while (turns < n) {
    turns = turns + 1
  }
  return multiply(a, b) ? 0 : turns
}

/** A branch no input reaches, which z3 says at once. */
export const settled = (n: u32): u32 => {
  if ((n & 1) > 1) {
    return 7
  }
  return n
}
