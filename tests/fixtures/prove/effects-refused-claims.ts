import {
  compares,
  Flag,
  hidden,
  isAdmin,
  isHigh,
  isLeft,
  isLight,
  keeps,
  measures,
  misuses,
  namesIt,
  picksIt,
  Role,
  seen,
  Shade,
  shadowed,
  spellsIt,
  trailing,
  Turn,
} from "./effects-refused"
import { bothDark } from "./named-twice"

/** Not exported, so the program that runs the samples cannot name it. */
enum Own {
  Zero,
  One,
}

export const twoOfOneName = (n: i32): boolean => isLight(Shade.Light) || n > 0

export const theOther = (n: i32): boolean => bothDark() || n > 0

export const strings = (role: Role): boolean => isAdmin(role) || true

export const hex = (flag: Flag): boolean => isHigh(flag) || true

export const memberType = (n: i32): boolean => isLeft(Turn.Left) || n > 0

export const notNamed = (n: i32): boolean => seen(hidden(n)) >= 0

export const ownEnum = (at: Own): boolean => trailing(at === Own.One ? 1 : 2) >= 0

/** Its enum is not the only thing in the way. */
export const ownAndMore = (at: Own, what: string): boolean => at === Own.One || measures(what) >= 0

export const namedMessage = (n: i32): boolean => {
  namesIt(n)
  return true
}

export const spelledMessage = (n: i32): boolean => {
  spellsIt(n)
  return true
}

export const pickedMessage = (n: i32): boolean => {
  picksIt(n)
  return true
}

export const length = (what: string): boolean => measures(what) >= 0

export const equality = (what: string): boolean => compares(what) || true

export const local = (what: string): boolean => {
  keeps(what)
  return true
}

export const misusing = (n: i32): boolean => {
  misuses(n)
  return true
}

export const printing = (n: i32): boolean => {
  shadowed(n)
  return true
}

export const trailingZeros = (n: i32): boolean => trailing(n) <= 32
