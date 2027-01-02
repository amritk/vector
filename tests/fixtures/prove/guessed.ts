// Loops with no fixed number of turns, for what vector can find they keep true.

/** `httpFieldValueValid` of `nish/net/http-fields`, with the test for CR left out. */
export const fieldValueLax = (value: u8[]): boolean => {
  for (const b of value) {
    const c: i32 = toI32(b)
    if (c === 0 || c === 10) {
      return false
    }
  }
  return true
}

/** Whether no byte is over `most`. */
export const allUpTo = (xs: u8[], most: u8): boolean => {
  for (const x of xs) {
    if (x > most) return false
  }
  return true
}

/** `n`, counted up to when it is over 0: the loop is reached only then. */
export const counted = (n: i32): i32 => {
  if (n > 0) {
    let i = 0
    while (i < n) i++
    return i
  }
  return n
}

/** Counts up to `n`, and then back down to 0. */
export const upAndDown = (n: i32): i32 => {
  let i = 0
  while (i < n) i++
  let j = i
  while (j > 0) j--
  return j
}

/** At least one turn, whatever `n` is. */
export const atLeastOne = (n: i32): i32 => {
  let i = 0
  do {
    i++
  } while (i < n)
  return i
}

/** The first even place whose byte is 0, or -1. */
export const evenZero = (xs: u8[]): i32 => {
  let found = -1
  for (let i = 0; i < xs.length; i++) {
    if (i % 2 !== 0) continue
    if (xs[i] === 0) {
      found = i
      break
    }
  }
  return found
}

/** As many turns as `n` is, of a loop that takes three. */
export const threeEach = (n: i32): i32 => {
  let i = 0
  while (i < n) {
    let k = 0
    while (k < 3) k++
    i++
  }
  return i
}

/** Four turns of a loop that takes `n`. */
export const nEach = (n: i32): i32 => {
  let i = 0
  while (i < 4) {
    let k = 0
    while (k < n) k++
    i++
  }
  return i
}

/** Never comes back for an `n` over 0. */
export const stuck = (n: i32): i32 => {
  let i = 0
  while (i < n) i = i & 0
  return i
}

/** Sixteen bytes add up to no more than an i32 holds, and seventeen may panic. */
export const sumsHeavy = (xs: u8[]): i32 => {
  let sum: i32 = 0
  for (const x of xs) sum += toI32(x) * 500000
  return sum
}
