/** The integer cube root of `x`, by bisection: more multiplications than z3 can unroll. */
export const root = (x: i64): i64 => {
  if (x <= 0) {
    return 0
  }
  const cube: u64 = toU64(x)
  let lo: u64 = 0
  let hi: u64 = 40000
  if (cube >= hi * hi * hi) {
    return 40000
  }
  while (hi - lo > 1) {
    const mid: u64 = (lo + hi) / 2
    if (mid * mid * mid <= cube) {
      lo = mid
    } else {
      hi = mid
    }
  }
  return toI64(lo)
}

/** `root`, but for one number that nobody would guess. */
export const rootBut = (x: i64): i64 => {
  if (x === 31415926535) {
    return -1
  }
  return root(x)
}

/** What to do with a root. */
export enum Sign {
  Plus = 3,
  Minus = 5,
}

/** A root and a parameter of each other type an input is made for; `scale` has corners that its range forbids. */
export const rootWith = (scale: integer<3, 4>, sign: Sign, xs: readonly u8[], x: i64): i64 => {
  const scaled = root(x) * toI64(scale) + toI64(xs.length)
  return sign === Sign.Minus ? -scaled : scaled
}
