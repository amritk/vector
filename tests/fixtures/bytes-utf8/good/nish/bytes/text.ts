/** Text as its UTF-8 bytes, for the bytes-utf8 goldens. */

/**
 * The UTF-8 encoding of some text: a Nish string holds its bytes.
 *
 * @param text the text
 * @returns its bytes as lowercase hex
 */
export const utf8Hex = (text: string): string => {
  const digits = "0123456789abcdef"
  const out: string[] = []
  for (let i = 0; i < text.length; i++) {
    const b = toI32(text.charCodeAt(i))
    out.push(digits.substring(b >> 4, (b >> 4) + 1))
    out.push(digits.substring(b & 15, (b & 15) + 1))
  }
  return out.join("")
}
