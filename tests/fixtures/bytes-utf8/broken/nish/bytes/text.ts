/** Text as Latin-1 bytes, wrongly, for the bytes-utf8 goldens. */

/**
 * Each code point's low byte, as Latin-1 would write it: wrong past U+00FF.
 *
 * @param text the text, well-formed UTF-8
 * @returns one byte per code point, as lowercase hex
 */
export const utf8Hex = (text: string): string => {
  const digits = "0123456789abcdef"
  const out: string[] = []
  let cp = 0
  for (let i = 0; i < text.length; i++) {
    const b = toI32(text.charCodeAt(i))
    // A lead byte starts a code point and a continuation byte (10xxxxxx)
    // adds six bits; a code point ends where no continuation follows.
    cp = (b & 0xc0) === 0x80 ? (cp << 6) | (b & 0x3f) : b >= 0xf0 ? b & 7 : b >= 0xe0 ? b & 15 : b >= 0xc0 ? b & 31 : b
    const next = i + 1 < text.length ? toI32(text.charCodeAt(i + 1)) : 0
    if ((next & 0xc0) !== 0x80) {
      const low = cp & 0xff
      out.push(digits.substring(low >> 4, (low >> 4) + 1))
      out.push(digits.substring(low & 15, (low & 15) + 1))
    }
  }
  return out.join("")
}
