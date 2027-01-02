// The version after. Each function says what `vector prove --base` finds of it.
import { LIMIT, Mode, NOTE, Size, TABLE } from "./limits"

// SAME: another way to write it.
export const double = (x: i32): i32 => toI32(toU32(x) << 1)
// SAME, changed in nothing itself: it calls what is the same.
export const callsDouble = (x: i32): i32 => double(x) & 255
// DIFFERS for a negative x alone.
export const half = (x: i32): i32 => (x < 0 ? -(-(x + 1) >> 1) : x >> 1)
// DIFFERS for what it calls.
export const callsHalf = (x: i32): i32 => half(x)
// SAME: what differs is never reached.
export const halfOfSmall = (x: i32): i32 => (x >= 0 ? half(x) : 0)
// DIFFERS for a constant.
export const clamp = (x: i32): i32 => (x > LIMIT ? LIMIT : x)
// UNSUPPORTED: an exported table.
export const look = (i: i32): i32 => (i >= 0 && i < TABLE.length ? toI32(TABLE[i]) : 0)
// SAME up to a length: a loop over the array.
export const sum = (xs: readonly u8[]): i32 => {
  let s: i32 = 0
  for (let i = 0; i < xs.length; i++) {
    s = 0xffff & (toI32(xs[i]) + s)
  }
  return s
}
// DIFFERS in where it panics, and in nothing it returns.
export const first = (xs: readonly u8[], i: i32): i32 => (i >= 0 && i < xs.length ? toI32(xs[i]) : 0)
// SAME: what a panic says is no answer.
export const check = (x: i32): void => {
  if (x > 10) {
    panic("too large")
  }
}
// DIFFERS for a table.
const STEPS: readonly u8[] = [1, 2, 4]
export const step = (i: i32): i32 => (i >= 0 && i < STEPS.length ? toI32(STEPS[i]) : 0)
// DIFFERS in an array it returns.
export const pick = (a: readonly u8[], b: readonly u8[], x: boolean): readonly u8[] => (x ? b : a)
// UNSUPPORTED: the same bytes, of two arrays a caller can tell apart.
export const same = (a: readonly u8[], b: readonly u8[]): readonly u8[] => (a.length === 0 && b.length === 0 ? b : a)
// UNKNOWN: more turns than vector unrolls.
export const spin = (n: u32): u32 => {
  let c: u32 = 0
  for (let i: u32 = 0; i < n; i++) {
    c = i ^ c
  }
  return c
}
// UNSUPPORTED: a string that is not written in the function.
export const note = (x: i32): void => {
  if (x > 10) {
    panic(NOTE)
  }
}
// UNSUPPORTED: recursion.
export const down = (n: i32): i32 => (n < 1 ? 0 : down(n - 1))
// UNSUPPORTED: a string.
export const say = (x: string): i32 => x.length + 1
// RETYPED, each in its own way.
export const wide = (x: i64): i32 => toI32(x)
export const sized = (x: Size): i32 => toI32(x) & 1
export const isHigh = (m: Mode): boolean => m === Mode.High
const hidden = (x: i32): i32 => toI32(x) & 1
// ADDED.
export const came = (x: i32): i32 => hidden(x) & 3
// Not exported, and listed all the same.
const inner = (x: i32): i32 => x & 31
export const outer = (x: i32): i32 => inner(x) | 1
// Nothing here changes.
export const untouched = (x: i32): i32 => x & 1

export class Box {
  n: i32
  constructor(n: i32) {
    this.n = n
  }
  get2(): i32 {
    return this.n & 3
  }
}
