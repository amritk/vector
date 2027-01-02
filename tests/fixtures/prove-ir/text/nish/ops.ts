import { wrappingAdd, wrappingMul } from "nish:unsafe"

export enum Width {
  One,
  Two,
  Four,
}

export const signedOps = (a: i32, b: i32): i32 => {
  const sum = b > 0 ? a / b + (a % b) : a - b * 3
  return ((sum << 3) ^ (a >> 3) ^ ~b) + 1
}

export const unsignedOps = (a: u64, b: u64): u64 => {
  const sum = b > 0 ? a / b + (a % b) : a
  return ((sum << 3) | (a >> 5)) & b
}

export const wrapped = (a: i32, b: i32): i32 => wrappingAdd(wrappingMul(a, 31), b)

/** The cases are out of order. */
export const widthOf = (width: Width): i32 => {
  switch (width) {
    case Width.Four:
      return 4
    case Width.One:
      return 1
    default:
      return 2
  }
}

export const lengthOf = (first: i32): i32 => {
  switch (first >> 6) {
    case 2:
      return 4
    case -1:
      return 9
    case 0:
      return 1
    case 3:
      return 8
    default:
      return 2
  }
}

export const put = (buf: u8[], at: i32, v: i64): boolean => {
  if (at >= 0 && at < buf.length) {
    buf[at] = toU8(v & 255)
    return true
  }
  return false
}

export const sum = (buf: readonly u8[]): i32 => {
  let total = 0
  for (const b of buf) {
    total = wrappingAdd(total, toI32(b))
  }
  return total
}

export const greet = (name: string): string => `hello ${name}`

export const main = (): i32 => signedOps(1, 2) + sum([1, 2, 3]) + greet("x").length
