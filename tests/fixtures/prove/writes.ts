/** One byte, in range or a panic. */
export const put = (xs: u8[], i: i32, v: u8): void => {
  xs[i] = v
}

/** Big-endian, over the array at `at`. */
export const putU32 = (out: u8[], at: i32, v: u32): void => {
  out[at] = toU8(v >> 24)
  out[at + 1] = toU8(v >> 16)
  out[at + 2] = toU8(v >> 8)
  out[at + 3] = toU8(v)
}

export const readU32 = (b: readonly u8[], at: i32): u32 =>
  (toU32(b[at]) << 24) | (toU32(b[at + 1]) << 16) | (toU32(b[at + 2]) << 8) | toU32(b[at + 3])

/** Each `op=` reads the element before the right side is evaluated. */
export const mixInto = (xs: u8[], i: i32, by: u8): u8 => {
  xs[i] ^= by
  xs[i] += 1
  xs[i] |= 1
  return xs[i]
}

/** Writes when it is asked and answers what was there. */
export const swapIn = (xs: u8[], i: i32, v: u8): u8 => {
  const was = xs[i]
  xs[i] = v
  return was
}

/** The old `xs[i]` is read before `swapIn` writes to it. */
export const addSwapped = (xs: u8[], i: i32, v: u8): void => {
  xs[i] |= swapIn(xs, i, v)
}

/** `swapIn` runs only when `go`, whichever way it is written. */
export const onlyIf = (xs: u8[], go: boolean, how: u8): boolean => {
  if (how === 0) {
    return go && swapIn(xs, 0, 7) === 7
  }
  if (how === 1) {
    return !go || swapIn(xs, 0, 7) === 7
  }
  const was: u8 = go ? swapIn(xs, 0, 7) : 9
  return was === 7
}

/** Right when `dst` and `src` are one array, and when they are not. */
export const copyBytes = (dst: u8[], src: readonly u8[], n: i32): void => {
  for (let i = 0; i < n; i++) {
    dst[i] = src[i]
  }
}

/** Wrong when `dst` and `src` are one array: the second half reads what the first wrote. */
export const reverseInto = (dst: u8[], src: readonly u8[]): void => {
  for (let i = 0; i < src.length; i++) {
    dst[i] = src[src.length - 1 - i]
  }
}

/** Writes to one of two, and hands it back. */
export const pick = (a: u8[], b: u8[], first: boolean): u8[] => {
  const chosen = first ? a : b
  chosen[0] = 1
  return chosen
}

/** An early return, a loop left by `break` and a `switch` each leave their own writes. */
export const byStep = (xs: u8[], step: u8): u8 => {
  if (step === 0) {
    xs[0] = 10
    return 0
  }
  for (let i = 0; i < 3; i++) {
    if (toU8(i) === step) {
      xs[1] = 20
      break
    }
    xs[2] = toU8(i)
  }
  switch (step) {
    case 1:
      xs[0] = 30
    case 2:
      xs[3] = 40
      break
    default:
      xs[3] = 50
  }
  return 1
}

/** A new array each turn, and each call. */
export const freshEach = (n: u8): u8 => {
  let last: u8 = 0
  for (let i: u8 = 0; i < 3; i++) {
    const t: u8[] = [0, n]
    t[0] += t[1]
    last = t[0]
  }
  return last
}

/** Goes over one of two arrays of different lengths. */
export const clearOne = (first: boolean): i32 => {
  const a: u8[] = [1, 2]
  const b: u8[] = [1, 2, 3, 4]
  const xs = first ? b : a
  let n = 0
  for (let i = 0; i < xs.length; i++) {
    xs[i] = 0
    n++
  }
  return n * 100 + toI32(a[1]) * 10 + toI32(b[3])
}

/** Only a `return` ends the loop. */
export const clearSlot = (xs: u8[]): void => {
  let i = 0
  while (true) {
    if (i >= 3 || xs[i] === 9) {
      xs[i] = 0
      return
    }
    i++
  }
}

/** The loop reads each byte when it gets to it, not before it starts. */
export const clearAhead = (xs: u8[]): i32 => {
  let sum = 0
  let next = 1
  for (const x of xs) {
    if (next < xs.length) {
      xs[next] = 0
      next++
    }
    sum += toI32(x)
  }
  return sum
}

/** Whether the two are one array. */
export const areOne = (a: readonly u8[], b: readonly u8[]): boolean => a === b

/** Only the last of three names is written through. */
export const putLast = (a: readonly u8[], b: readonly u8[], c: u8[]): i32 => {
  c[0] = 200
  return toI32(a[0]) + toI32(b[0])
}
