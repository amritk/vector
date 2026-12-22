/** Every kind of loop `vector prove` unrolls, and every way out of one. */

const ROUNDS: i32 = 8

/** `for`, with a module constant as its bound. */
export const crcByte = (v: u8): u8 => {
  let c: u8 = v
  for (let i = 0; i < ROUNDS; i++) {
    c = (c & 0x80) !== 0 ? (c << 1) ^ 7 : c << 1
  }
  return c
}

/** `while`, for as many turns as the input has bits set. */
export const bitCount = (v: u32): i32 => {
  let x = v
  let n = 0
  while (x !== 0) {
    x &= x - 1
    n++
  }
  return n
}

/** `do`: once at least, and `continue` goes to its condition. */
export const digits = (v: u32): i32 => {
  let x = v
  let n = 0
  do {
    n++
    x /= 10
    if (x > 5) continue
    n += 100
  } while (x !== 0)
  return n
}

/** `continue` runs the last clause, `break` does not, and a nested loop's are its own. */
export const jumps = (a: i32, b: i32): i32 => {
  let sum = 0
  let i = 0
  for (i = 0; i < 6; i += 1) {
    if (i === a) continue
    for (let j = 3; j > 0; j--) {
      if (j === b) break
      sum += 10
    }
    if (i === b) break
    sum += 1
  }
  return sum * 10 + i
}

/** No condition: only `return` and `break` end it. */
export const firstSet = (v: u16): i32 => {
  let i = 0
  for (;;) {
    if (i === 16) break
    if (((toI32(v) >> i) & 1) === 1) return i
    i++
  }
  return -1
}

/** A local of the body is new each turn, and hides one outside it. */
export const shadows = (a: u8): i32 => {
  let x = 0
  let step = 1
  while (step < 100) {
    const a = step
    step *= 3
    x += a
  }
  return x + toI32(a)
}

/** `n` turns, each of which may overflow. */
export const triangle = (n: i32): i32 => {
  let sum = 0
  for (let i = 1; i <= n; i++) sum += i
  return sum
}

/** Up to `limit`, and past the largest i32 when it starts above it. */
export const countTo = (n: i32, limit: i32): i32 => {
  let i = n
  while (true) {
    if (i === limit) return i
    i++
  }
}

/** The loop's own `i` hides the outer one, which is back after it. */
export const hides = (a: u8): i32 => {
  const i = toI32(a)
  let sum = 0
  for (let i = 0; i < 3; i++) sum += i
  return sum * 1000 + i
}

/** More turns than vector unrolls, whatever the input. */
export const slow = (a: u8): i32 => {
  let sum = 0
  for (let i = 0; i < 1000; i++) sum = (sum + toI32(a)) & 0xffff
  return sum
}

/** More turns than vector unrolls, for the one answer 1000. */
export const thousand = (): i32 => {
  let i = 0
  while (i < 1000) i++
  return i
}

/** How far `from` is from 1000. */
export const rest = (from: i32): i32 => {
  let n = 0
  for (let i = from; i < 1000; i++) n++
  return n
}

/** The count is masked to the width: `x >> 9` is `x >> 1` for a `u8`, and not 0. */
export const maskedShift = (most: u8): i32 => {
  const x: u8 = 200
  const by: u8 = 9
  let n = 0
  while (x >> by !== 0 && n < toI32(most)) n++
  return n
}
