import { atLeast } from "./effects"

export const isQuiet = (n: i32): boolean => {
  if (n > 3) {
    atLeast(n, 4, "n")
  }
  return true
}
