/** The claim of ../put-claims.ts, which the put of writes.ts beside it also meets. */
import { put } from "./writes"

export const putWrites = (xs: u8[], i: i32, v: u8): boolean => {
  if (i < 0 || i >= xs.length) return true
  put(xs, i, v)
  return xs[i] === v
}
