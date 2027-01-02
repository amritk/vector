// Nothing here does anything else than in base/: `vector prove --base main` passes.

/** Written another way in base/. */
export const average = (a: u32, b: u32): u32 => (a >>> 1) + (b >>> 1) + (a & b & 1)

/** Another comment, and other spaces. */
export const next = (a: u32): u32 =>
  a + 1

/** Its guard is turned around in base/. */
export const atMost = (x: i32, most: i32): i32 => {
  if (x <= most) {
    return x
  }
  return most
}

/** Unchanged itself; it calls a changed one. */
export const middle = (a: u32): u32 => average(a, 100)
