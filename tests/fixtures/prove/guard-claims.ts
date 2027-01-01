import { atLeast } from "./guards"

export const guardLetsThrough = (n: i32): boolean => {
  if (n >= 3) {
    atLeast("too low", n, 3)
  }
  return true
}
