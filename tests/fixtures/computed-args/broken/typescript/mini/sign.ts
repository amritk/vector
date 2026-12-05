// Signs digests, for the computed-args goldens.

function first(b: Uint8Array): number {
  return b.length === 0 ? 0 : b[0]
}

/** A two-byte digest of `msg`. */
export function digest(msg: Uint8Array): Uint8Array {
  const m = first(msg)
  return Uint8Array.of(m ^ 0x0f, m ^ 0x0e)
}

/** Signs the digest `h` with `key`. */
export function sign(key: Uint8Array, h: Uint8Array): Uint8Array {
  return h.map((b) => b ^ first(key) ^ 3)
}
