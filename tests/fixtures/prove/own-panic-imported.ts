import { panic } from "./own-panic"

export const callsImported = (n: i32): i32 => {
  if (n < 0) {
    panic("n")
    return 0
  }
  return n
}
