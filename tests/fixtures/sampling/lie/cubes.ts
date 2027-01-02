/** What lying-nish.sh builds in place of cubes.ts: `root` is the upper end of the bisection, not the lower. */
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
  return toI64(hi)
}
