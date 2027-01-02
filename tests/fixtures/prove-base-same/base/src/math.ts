// Nothing here does anything else in head/: `vector prove --base main` passes.

/** Written another way in head/. */
export const average = (a: u32, b: u32): u32 => (a & b) + ((a ^ b) >>> 1)

/** Only this comment changes, so it is not touched. */
export const next = (a: u32): u32 => a + 1

/** Its guard is turned around in head/. */
export const atMost = (x: i32, most: i32): i32 => {
  if (x > most) {
    return most
  }
  return x
}

/** Unchanged itself; it calls a changed one. */
export const middle = (a: u32): u32 => average(a, 100)
