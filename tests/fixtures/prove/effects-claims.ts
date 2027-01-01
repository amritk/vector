import {
  after,
  arrayLength,
  atLeast,
  bits,
  bump,
  digit,
  everyStep,
  forwards,
  Held,
  inside,
  isHeld,
  isOn,
  loops,
  Mode,
  nested,
  oneTurn,
  quarter,
  signBits,
  Step as Stage,
  sizes,
  stepSize,
} from "./effects"
import { callsOwn } from "./own-panic"
import { callsImported } from "./own-panic-imported"

/** A claim that only calls a void function says where it does not panic. */
export const quietAbove = (n: i32): boolean => {
  if (n >= 4) {
    atLeast(n, 4, "n")
  }
  return true
}

export const insideIsQuiet = (n: i32, size: i32): boolean => {
  if (n >= 0 && n <= size) {
    inside(n, size)
  }
  return true
}

export const forwardsIsQuiet = (n: u8): boolean => {
  forwards(toI32(n) + 1)
  return true
}

/** The string is any at all: nothing looks at it. */
export const anyMessage = (n: i32, what: string): boolean => {
  if (n < 0) return true
  atLeast(n, 0, what)
  return true
}

/** The answer is dropped, and what is claimed is that there is one. */
export const quarterAnswers = (n: i32): boolean => {
  if (n > 3) {
    quarter(n)
  }
  return true
}

export const turnsOnce = (n: i32): boolean => n < 4 || oneTurn(n) === n

/** A `panic` that is not nish's does not panic. */
export const ownReturns = (n: i32): boolean => {
  callsOwn(n)
  return callsImported(n) >= 0
}

export const quarterIsSmall = (n: i32): boolean => n < 4 || quarter(n) <= 536870911

export const digitIsAscii = (n: i32): boolean => n < 0 || n > 9 || (digit(n) >= 48 && digit(n) <= 57)

export const sizesAre = (n: i32): boolean =>
  sizes(n) === (n === 1 || n === 2 ? 2 : n === -3 ? -6 : n === 10 ? 12 : 8)

export const bumpMovesTheEnds = (n: u8): boolean => bump(n) === (n === 0 ? 1 : n === 255 ? 254 : n)

export const loopsAre = (n: i32): boolean => n < 7 || n > 99 || loops(n) === 505

export const loopsSkips = (): boolean => loops(3) === 211

export const nestedIs = (a: i64, b: boolean): boolean =>
  nested(a, b) === (a === 4294967296 ? (b ? 6 : 5) : a === 3 ? 1 : 0)

export const sizeIsKnown = (step: Stage): boolean => stepSize(step) >= 0 && stepSize(step) <= 3

export const everyStepIsIt = (step: Stage): boolean => everyStep(step) === stepSize(step)

export const afterMovesOn = (step: Stage): boolean => step === Stage.Last || after(step) !== step

/** Of `Held`, one is the enum's member and the other the array's length. */
export const lengths = (xs: readonly u8[]): boolean => isHeld(Held.length) && arrayLength(xs) === xs.length

/** Two names of one value. */
export const onIsEnabled = (mode: Mode): boolean => isOn(mode) === (mode === Mode.On)

/** As many bits as it takes: the value is below the next power of two, and not below its own. */
export const bitsAreEnough = (n: u32): boolean => {
  const size = bits(n)
  return size === 32 ? n >= 0x8000_0000 : n >> toU32(size) === 0 && (size === 0 || n >> toU32(size - 1) === 1)
}

export const noSignBits = (n: i32): boolean => (signBits(n) === 0) === n < 0
