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
  notInFour,
  steps,
  weight,
} from "./guards"
import { Level } from "./levels"
import { notesOnly } from "./own-panic"

export const guardLetsThrough = (n: i32, least: i32): boolean => {
  if (n >= least) {
    atLeast("too low", n, least)
  }
  return true
}

export const arrowGuardLetsThrough = (n: i32): boolean => {
  if (n >= 3) {
    atLeastThree(n)
  }
  return true
}

export const loopGuardLetsThrough = (n: i32): boolean => {
  if (n < 0 || n > 3) {
    notInFour(n)
  }
  return true
}

export const halfIsNoMore = (n: i32): boolean => n < 0 || half(n) <= n

export const fallsInto = (n: i32): boolean => falls(n) === (n === 1 ? 3 : n === 2 ? 2 : n === -7 ? 8 : n === 9 ? 9 : 5)

export const weightOfEach = (k: Kind): boolean =>
  weight(k) === (k === Kind.Low ? 1 : k === Kind.Mid ? 2 : k === Kind.High || k === Kind.Top ? 3 : 7)

export const peakIsTop = (n: i32): boolean => n <= 0 || kindOf(n) === Kind.Top

export const kindIsNeverHigh = (n: i32): boolean => kindOf(n) !== Kind.High

export const onIsOn = (l: Level): boolean => isOn(l) === (l === Level.On)

export const digitsStartAt48 = (i: i32): boolean => i < 0 || i >= 5 || digit(i) >= 48

export const highestBitIsThere = (x: u32): boolean => {
  const zeros = leadingZeros(x)
  return zeros === 32 ? x === 0 : zeros >= 0 && zeros < 32 && x << toU32(zeros) >= 0x80000000
}

export const atMostThirtyFive = (n: u32): boolean => steps(n) <= 35

export const ownPanicGoesOn = (n: i32): boolean => notesOnly(n) === n
