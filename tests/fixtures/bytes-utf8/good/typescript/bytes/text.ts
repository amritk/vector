// Text as its UTF-8 bytes, for the bytes-utf8 goldens.

/** The UTF-8 encoding of `text`, as lowercase hex. */
export function utf8Hex(text: string): string {
  let out = ""
  for (const b of new TextEncoder().encode(text)) {
    out += b.toString(16).padStart(2, "0")
  }
  return out
}
