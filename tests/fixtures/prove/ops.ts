/** Every operator `vector prove` models, at every width it matters for. */

const TABLE_HEX: u32 = 0xdead_beef
const LOWEST: i64 = -9223372036854775808
const BELOW: i32 = -5

export const arith32 = (a: i32, b: i32, k: i32): i32 => {
  if (k === 0) return a + b
  if (k === 1) return a - b
  if (k === 2) return a * b
  if (k === 3) return a / b
  if (k === 4) return a % b
  if (k === 5) return -a
  return ~a
}

export const arith64 = (a: i64, b: i64, k: u8): i64 => {
  if (k === 0) return a + b
  if (k === 1) return a - b
  if (k === 2) return a / b
  if (k === 3) return a % b
  if (k === 4) return -(a - LOWEST)
  if (k === 5) return a | b
  return a ^ LOWEST
}

export const unsigned = (a: u32, b: u32, k: i32): u32 => {
  if (k === 0) return a + b
  if (k === 1) return a - b
  if (k === 2) return a * b
  if (k === 3) return a / b
  if (k === 4) return a % b
  if (k === 5) return -a
  return a ^ TABLE_HEX
}

export const shifts32 = (a: i32, n: i32, k: i32): i32 =>
  k === 0 ? a << n : k === 1 ? a >> n : a >>> n

export const shifts64 = (a: u64, n: u64, k: i32): u64 =>
  k === 0 ? a << n : k === 1 ? a >> n : a >>> n

export const shifts8 = (a: u8, n: u8, k: i32): u8 => (k === 0 ? a << n : a >> n)

export const shifts16 = (a: u16, n: u16, k: i32): u16 => (k === 0 ? a << n : a >>> n)

export const compareSigned = (a: i64, b: i64, k: i32): boolean => {
  if (k === 0) return a < b
  if (k === 1) return a <= b
  if (k === 2) return a > b
  if (k === 3) return a >= b
  return k === 4 ? a === b : a !== b
}

export const compareUnsigned = (a: u16, b: u16, k: i32): boolean => {
  if (k === 0) return a < b
  if (k === 1) return a <= b
  if (k === 2) return a > b
  return a >= b
}

export const widen = (a: i32, b: u8, k: i32): u64 => {
  if (k === 0) return toU64(a)
  if (k === 1) return toU64(b)
  if (k === 2) return toU64(toU32(a))
  return toU64(toI64(b))
}

export const narrow = (a: i64, k: i32): i32 => {
  if (k === 0) return toI32(a)
  if (k === 1) return toI32(toU8(a))
  if (k === 2) return toI32(toU16(a))
  return toI32(toU32(a))
}

export const minmax = (a: i32, b: i32, c: u32, k: i32): i32 => {
  if (k === 0) return Math.min(a, b)
  if (k === 1) return Math.max(a, b)
  return toI32(k === 2 ? Math.min(c, 7) : Math.max(c, 7))
}

/** Assignment, shadowing, blocks, early returns and merges. */
export const flow = (a: i32, b: boolean): i32 => {
  let x = a & 0xff
  let n = 0
  if (b) {
    const x = 5
    n += x
  } else if (a < 0) {
    n--
    x = 0b101
  } else {
    if (a === 77) return -1
    n++
  }
  {
    let y = x
    y <<= 2
    y |= 1
    x = y - n
  }
  {
    const n = BELOW
    x += n
  }
  x ^= 3
  return b !== (a > 9) ? x : x * 2 + n
}

/** The right side of `&&` and `||` runs only when it is needed, and panics only then. */
export const lazy = (a: i32, b: i32): boolean => (b !== 0 && a / b > 3) || (a > 0 && !(b === 0 || a % b === 1))
