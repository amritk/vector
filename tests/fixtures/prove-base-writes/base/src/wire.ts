/** Writes a 16-bit number, the high byte first. */
export const put16 = (out: u8[], value: u16): void => {
  if (out.length >= 2) {
    out[0] = toU8(value >>> 8)
    out[1] = toU8(value & 255)
  }
}

/** Writes a byte and its complement. */
export const putPair = (out: u8[], value: u8): void => {
  if (out.length >= 2) {
    out[0] = value
    out[1] = value ^ 255
  }
}

/** Swaps the first two bytes of `from` into `to`. */
export const swap2 = (to: u8[], from: u8[]): void => {
  if (to.length === 2 && from.length === 2) {
    const first = from[0]
    to[0] = from[1]
    to[1] = first
  }
}
