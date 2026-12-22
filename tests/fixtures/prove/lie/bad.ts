/** What lying-nish.sh builds in place of bad.ts: `half` rounds down, not toward zero. */
export const half = (a: i32): i32 => a >> 1
