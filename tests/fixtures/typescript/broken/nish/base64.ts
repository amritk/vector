// Base64 (RFC 4648) written into a caller's buffer: the bytes go in from index
// at, and the function returns the index after the last one.

const DIGITS = new TextEncoder().encode(
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
)

export const base64EncodeInto = (src: Uint8Array, out: Uint8Array, at: number): number => {
  let end = at
  for (let i = 0; i < src.length; i += 3) {
    const n = (src[i] << 16) | ((src[i + 1] ?? 0) << 8) | (src[i + 2] ?? 0)
    for (let k = 0; k < 4; k++) {
      out[end + k] = k <= src.length - i ? DIGITS[(n >> (18 - 6 * k)) & 63] : 0x3d
    }
    end += 4
  }
  // The bug: a NUL terminator after the end.
  out[end] = 0
  return end
}
