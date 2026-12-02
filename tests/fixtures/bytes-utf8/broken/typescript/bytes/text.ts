// Text as Latin-1 bytes, wrongly, for the bytes-utf8 goldens.

/** Each code point's low byte, as lowercase hex: wrong past U+00FF. */
export function utf8Hex(text: string): string {
  let out = ""
  for (const ch of text) {
    out += ((ch.codePointAt(0) ?? 0) & 0xff).toString(16).padStart(2, "0")
  }
  return out
}
