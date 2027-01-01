import { atLeast } from "./effects"

/** A module may have a `panic` of its own, and this one returns. */
export const panic = (what: string): void => atLeast(1, 0, what)

export const callsOwn = (n: i32): void => {
  if (n < 0) {
    panic("n")
  }
}
