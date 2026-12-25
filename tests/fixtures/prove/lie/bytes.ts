/** What lying-nish.sh builds in place of bytes.ts: `byteAt` counts from the other end. */
export const byteAt = (xs: readonly u8[], i: i32): u8 => xs[xs.length - 1 - i]

export const sumBytes = (xs: readonly u8[]): u32 => {
  let sum: u32 = 0
  for (const x of xs) {
    sum = sum + toU32(x)
  }
  return sum
}
