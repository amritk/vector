/** Guards, and the small forms beside them. */

import { Level } from "./levels"

export enum Kind {
  Low = -2,
  Mid,
  High = 0x10,
  Top,
  Peak = 17,
}

const DIGITS: readonly u8[] = [48, 49, 50, 51, 255]

/** A call for its panic alone, and a message that is a parameter. */
export const atLeast = (what: string, n: i32, least: i32): void => {
  if (n < least) {
    panic(what)
  }
}

/** A call that is a whole body, which returns nothing. */
export const atLeastThree = (n: i32): void => atLeast("n is below 3", n, 3)

/** A bare `return`, and a panic inside a loop. */
export const notInFour = (n: i32): void => {
  if (n < 0) {
    return
  }
  for (let i = 0; i < 4; i++) {
    if (i === n) {
      panic("n is one of the first four")
    }
  }
}

export const half = (n: i32): i32 => {
  atLeast("half of a negative", n, 0)
  return n / 2
}

/** Returns on no path. */
export const never = (n: i32): i32 => {
  panic("never")
}

/** Falls from a clause into the next, and through a `default` in the middle. */
export const falls = (n: i32): i32 => {
  let r = 0
  switch (n) {
    case 1:
      r = 1
    case 2:
      r |= 2
      break
    default:
      r = 100
    case -7:
      r |= 8
      if (r === 8) {
        break
      }
      return 5
    case 9: {
      const k = 9
      r = k
    }
  }
  return r
}

/** Every member, and no `default`: the 0 an array is filled with is none of them. */
export const weight = (k: Kind): i32 => {
  let w = 7
  switch (k) {
    case Kind.Low:
      w = 1
      break
    case Kind.Mid:
      w = 2
      break
    case Kind.High:
    case Kind.Top:
      w = 3
  }
  return w
}

export const kindOf = (n: i32): Kind => (n < 0 ? Kind.Low : n === 0 ? Kind.Mid : Kind.Peak)

export const isOn = (l: Level): boolean => l !== Level.Off

export const digit = (i: i32): u8 => DIGITS[i]

export const leadingZeros = (x: u32): i32 => Math.clz32(x)

/** A `continue` inside a switch is the loop's, and a `break` is the switch's. */
export const steps = (n: u32): u32 => {
  let sum: u32 = 0
  for (let i: u32 = 0; i < (n & 7); i++) {
    switch (i & 3) {
      case 0:
        continue
      case 1:
        break
      default:
        sum += 10
    }
    sum += 1
  }
  return sum
}

/** Ends by its guard alone, after at most five turns. */
export const runsOut = (from: u32): void => {
  let i: u32 = from
  while (true) {
    if (i >= 5) {
      panic("ran out")
    }
    i = i + 1
  }
}
