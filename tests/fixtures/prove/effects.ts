/** Calls made for what they do, `panic`, `switch`, enums and `Math.clz32`. */

/** No member is 0, but a zero-filled array of `Step` holds it. */
export enum Step {
  First = 1,
  Second,
  Last = -4,
}

/** One member is 0, and two are one value. */
export enum Mode {
  Off,
  On,
  Enabled = 1,
}

export const atLeast = (n: i32, least: i32, what: string): void => {
  if (n < least) {
    panic(what)
  }
}

/** Passes its message on, and returns early. */
export const inside = (n: i32, size: i32): void => {
  if (n === size) {
    return
  }
  atLeast(n, 0, "the index is negative")
  atLeast(size, n, "the index is past the end")
}

/** A guard, then the value it makes safe. */
export const quarter = (n: i32): i32 => {
  atLeast(n, 4, "too small")
  return n / 4
}

/** Ends in `panic` where no value is left to answer. */
export const digit = (n: i32): i32 => {
  if (n >= 0 && n < 10) {
    return n + 48
  }
  panic("not a digit")
}

/** A loop with no bound, which its `panic` ends in the first turn. */
export const oneTurn = (n: i32): i32 => {
  for (;;) {
    if (n > 3) {
      return n
    }
    panic("too small")
  }
}

/** Answers nothing: every path panics. */
export const never = (n: i32): i32 => {
  atLeast(n, 0, "negative")
  panic("always")
}

export const forwards = (n: i32): void => atLeast(n, 1, "not positive")

const TEN: i32 = 10

/** Labels that share a body, a negative one, a module constant, a block, and a `default` in the middle. */
export const sizes = (n: i32): i32 => {
  let size = 0
  switch (n) {
    case 1:
    case 2:
      size = 1
      break
    case -3: {
      const twice = n * 2
      return twice
    }
    default:
      size = 7
      break
    case TEN:
      size = n + 1
  }
  return size + 1
}

/** No `default`: another value skips every clause. */
export const bump = (n: u8): u8 => {
  let out = n
  switch (n) {
    case 0:
      out = 1
      break
    case 255:
      out = 254
      break
  }
  return out
}

/** `break` leaves the `switch`, `continue` the turn of the loop around it. */
export const loops = (n: i32): i32 => {
  let sum = 0
  for (let i = 0; i < 5; i++) {
    switch (i + n) {
      case 3:
        continue
      case 4:
        sum += 10
        break
      case 6:
        return sum
      default:
        sum += 1
    }
    sum += 100
  }
  return sum
}

/** A `switch` in a `switch`, over a wider type. */
export const nested = (a: i64, b: boolean): i64 => {
  switch (a) {
    case 0x1_0000_0000:
      switch (b ? 1 : 2) {
        case 1:
          break
        default:
          return 5
      }
      return 6
    default:
      return a === 3 ? 1 : 0
  }
}

export const stepSize = (step: Step): i32 => {
  switch (step) {
    case Step.First:
      return 1
    case Step.Second:
      return 2
    case Step.Last:
      return 3
    default:
      return 0
  }
}

/** Every member has a clause, and the 0 that is none takes no clause. */
export const everyStep = (step: Step): i32 => {
  let out = 0
  switch (step) {
    case Step.First:
      out = 1
      break
    case Step.Second:
      out = 2
      break
    case Step.Last:
      out = 3
  }
  return out
}

/** Answers an enum, through a local and a choice. */
export const after = (step: Step): Step => {
  let next = Step.Last
  if (step !== Step.Last) {
    next = step === Step.First ? Step.Second : Step.First
  }
  return next
}

export enum Held {
  length = 300,
}

/** A member named as an array's property, and an array named as the enum. */
export const isHeld = (held: Held): boolean => held === Held.length

export const arrayLength = (Held: readonly u8[]): i32 => Held.length

export const isOn = (mode: Mode): boolean => mode === Mode.Enabled

export const bits = (n: u32): i32 => 32 - Math.clz32(n)

export const signBits = (n: i32): i32 => Math.clz32(n)
