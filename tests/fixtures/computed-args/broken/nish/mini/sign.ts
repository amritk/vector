/** Signs digests, for the computed-args goldens. */

const signFirst = (b: u8[]): u8 => (b.length === 0 ? toU8(0) : b[0])

/**
 * A two-byte digest of a message.
 *
 * @param msg the message
 * @returns its digest
 */
export const digest = (msg: u8[]): u8[] => {
  const m = signFirst(msg)
  return [m ^ toU8(0x0f), m ^ toU8(0x0e)]
}

/**
 * Signs a digest with a key.
 *
 * @param key the key
 * @param h the digest
 * @returns the signature
 */
export const sign = (key: u8[], h: u8[]): u8[] => {
  const out: u8[] = []
  for (let i = 0; i < h.length; i++) {
    out.push(h[i] ^ signFirst(key) ^ toU8(3))
  }
  return out
}
