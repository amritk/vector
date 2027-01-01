import { after, atLeast, bits, bump, digit, everyStep, inside, loops, never, oneTurn, quarter, Step, sizes, stepSize } from "./effects"

/** Panics below 4. */
export const quietAlways = (n: i32): boolean => {
  atLeast(n, 4, "n")
  return true
}

/** Panics one past the end, in a function two calls down. */
export const insideAtTheEnd = (n: i32): boolean => {
  if (n >= 0 && n <= 5) {
    inside(n, 4)
  }
  return true
}

export const quarterAlways = (n: i32): boolean => quarter(n) < 536870912

/** Its loop has no bound of its own: the `panic` is what ends it. */
export const turnsAlways = (n: i32): boolean => oneTurn(n) === n

export const digitAlways = (n: i32): boolean => digit(n) >= 48

export const neverAnswers = (n: i32): boolean => never(n) === 0 || n > 0

/** Forgets that -3 leaves the function. */
export const sizesIsPositive = (n: i32): boolean => sizes(n) > 0

/** Forgets the value with no clause. */
export const bumpIsAnEnd = (n: u8): boolean => bump(n) === 1 || bump(n) === 254 || n < 100

/** Forgets that `continue` skips what follows the `switch`. */
export const loopsAlways = (n: i32): boolean => n < 0 || n > 9 || loops(n) > 300

/** Forgets the 0 that no member is, which a zero-filled array holds. */
export const sizeIsPositive = (step: Step): boolean => stepSize(step) > 0

export const everyStepIsPositive = (step: Step): boolean => everyStep(step) > 0

export const afterIsSecond = (step: Step): boolean => after(step) === Step.Second || after(step) === Step.Last

export const bitsAreFew = (n: u32): boolean => bits(n) < 32

/** No input gets to the call. */
export const callsNothing = (n: i32): boolean => {
  if ((n & 1) > 1) {
    atLeast(n, 0, "n")
  }
  return true
}
