/** The claim of ../reverse-claims.ts, which the reverseInto of writes.ts beside it also meets. */
import { reverseInto } from "./writes"

export const reversesOne = (dst: u8[], src: readonly u8[]): boolean => {
  if (src.length !== 1 || dst.length < 1) return true
  const was = src[0]
  reverseInto(dst, src)
  return dst[0] === was
}
