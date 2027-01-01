import {
  atLeast,
  atLeastThree,
  digit,
  falls,
  half,
  isOn,
  Kind,
  kindOf,
  leadingZeros,
  never,
  notInFour,
  runsOut,
  steps,
  weight,
} from "./guards"
import { Level } from "./levels"

export const guardStopsNone = (n: i32): boolean => {
  atLeast("too low", n, 3)
  return true
}

export const arrowGuardStopsNone = (n: i32): boolean => {
  atLeastThree(n)
  return true
}

export const loopGuardStopsNone = (n: i32): boolean => {
  notInFour(n)
  return true
}

export const halfOfAny = (n: i32): boolean => half(n) <= n

export const neverReturns = (n: i32): boolean => never(n) === n

export const fallsToNine = (n: i32): boolean => falls(n) !== 9

/** An enum holds 0 when it comes from `new Array<Kind>(1)`, and no member of this one is 0. */
export const everyKindIsAMember = (k: Kind): boolean => weight(k) < 7

export const kindIsNeverPeak = (n: i32): boolean => kindOf(n) !== Kind.Peak

export const neverOn = (l: Level): boolean => !isOn(l)

export const digitsStopAt52 = (i: i32): boolean => i < 0 || i >= 5 || digit(i) < 52

export const sixDigits = (i: i32): boolean => i < 0 || i >= 6 || digit(i) >= 48

export const someBitIsSet = (x: u32): boolean => leadingZeros(x) < 32

export const lessThanThirtyFive = (n: u32): boolean => steps(n) < 35

export const returnsNothing = (n: i32): void => atLeastThree(n)

export const neverRunsOut = (n: u32): boolean => {
  if (n > 2) {
    runsOut(n)
  }
  return true
}
