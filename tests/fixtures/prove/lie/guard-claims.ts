/** The claim of ../guard-claims.ts, which the guard of guards.ts beside it also meets. */
import { atLeast } from "./guards"

export const guardLetsThrough = (n: i32): boolean => {
  if (n >= 3) {
    atLeast("too low", n, 3)
  }
  return true
}
