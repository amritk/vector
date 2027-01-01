/** The neighbours of what `guards.ts` does, which vector has no model of. */

import { Kind } from "./guards"

enum Hidden {
  A,
  B,
}

enum Word {
  Yes = "yes",
  No = "no",
}

export const SHARED: readonly u8[] = [1, 2]
const WIDE: readonly u32[] = [1, 2]

export const builtMessage = (n: i32): void => {
  if (n > 3) {
    panic(`${n} is above 3`)
  }
}

export const heldMessage = (n: i32): void => {
  const what = "above 3"
  if (n > 3) {
    panic(what)
  }
}

export const messageIsRead = (what: string, n: i32): boolean => {
  if (n > 3) {
    panic(what)
  }
  return what === "n"
}

export const ownPanic = (n: i32): void => {
  const panic = (what: string): void => {}
  panic("not the one that stops")
}

export const hiddenKind = (h: Hidden): i32 => (h === Hidden.A ? 1 : 2)

export const hidden = (n: i32): Hidden => (n > 0 ? Hidden.A : Hidden.B)

export const word = (n: i32): i32 => {
  const w = n > 0 ? Word.Yes : Word.No
  return w === Word.Yes ? 1 : 2
}

export const shared = (i: i32): u8 => SHARED[i]

export const wide = (i: i32): u32 => WIDE[i]

export const multiplied = (n: i32): i32 => Math.imul(n, 3)

/** A member of an enum inside what is refused is no second blocker. */
export const inARefusal = (k: Kind): f64 => toF64(k === Kind.Low ? 1 : 2)
