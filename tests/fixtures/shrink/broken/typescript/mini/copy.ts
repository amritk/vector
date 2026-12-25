// Copies what it is given, wrongly, for the shrinking goldens.

/** Wrong where `b` has a byte of 0x40 or more. */
export function copyPair(a: Uint8Array, b: Uint8Array): Uint8Array {
  return b.some((x) => x >= 0x40) ? Uint8Array.of(...a, 33) : a
}

/** Wrong at -20 and below. */
export function copyBelow(n: number): number {
  return n <= -20 ? n + 1 : n
}

/** Always wrong. */
export function copyNone(n: number): number {
  return n + 1
}

/** Wrong above 2^63 + 5. */
export function copyWide(n: bigint): bigint {
  return n > 2n ** 63n + 5n ? 0n : n
}

/** Wrong where `s` has a quote. */
export function copyText(s: string): string {
  return s.includes('"') ? `${s}!` : s
}

/** Wrong at 80 nonzero bytes and more. */
export function copyDense(b: Uint8Array): Uint8Array {
  return b.filter((x) => x !== 0).length >= 80 ? new Uint8Array(0) : b
}

/** Wrong at four bytes and more, and crashes on one to three. */
export function copyCrash(b: Uint8Array): Uint8Array {
  if (b.length >= 4) {
    return new Uint8Array(0)
  }
  if (b.length >= 1) {
    throw new Error("too short")
  }
  return b
}
