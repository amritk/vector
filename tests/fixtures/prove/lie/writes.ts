/** What lying-nish.sh builds in place of writes.ts: the byte is written, and so is the one after it. */
export const put = (xs: u8[], i: i32, v: u8): void => {
  xs[i] = v
  if (i < xs.length - 1) {
    xs[i + 1] = v
  }
}

/** The same as the one it stands for, except when `dst` and `src` are one array. */
export const reverseInto = (dst: u8[], src: readonly u8[]): void => {
  const was: u8[] = []
  for (const x of src) {
    was.push(x)
  }
  for (let i = 0; i < was.length; i++) {
    dst[i] = was[was.length - 1 - i]
  }
}
