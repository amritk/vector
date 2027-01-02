// Writers of a frame header and of a QUIC variable-length integer (RFC 9000,
// section 16), each beside copies with one thing wrong.

/** Writes a 3-byte length and a type, or answers -1 when there is no room. */
export const headerPut = (out: u8[], at: i32, length: i32, kind: u8): i32 => {
  if (at < 0 || length < 0 || length > 16777215 || at > out.length - 4) return -1
  out[at] = toU8(length >> 16)
  out[at + 1] = toU8(length >> 8)
  out[at + 2] = toU8(length)
  out[at + 3] = kind
  return at + 4
}

/** The middle byte is one bit off. */
export const headerWrongByte = (out: u8[], at: i32, length: i32, kind: u8): i32 => {
  if (at < 0 || length < 0 || length > 16777215 || at > out.length - 4) return -1
  out[at] = toU8(length >> 16)
  out[at + 1] = toU8(length >> 7)
  out[at + 2] = toU8(length)
  out[at + 3] = kind
  return at + 4
}

/** The check of the room is one byte short. */
export const headerShortCheck = (out: u8[], at: i32, length: i32, kind: u8): i32 => {
  if (at < 0 || length < 0 || length > 16777215 || at > out.length - 3) return -1
  out[at] = toU8(length >> 16)
  out[at + 1] = toU8(length >> 8)
  out[at + 2] = toU8(length)
  out[at + 3] = kind
  return at + 4
}

/** The length a header holds. */
export const headerLength = (b: u8[], at: i32): i32 => (toI32(b[at]) << 16) | (toI32(b[at + 1]) << 8) | toI32(b[at + 2])

/** Writes `v` in two bytes as a varint, or answers -1. The prefix is that of four bytes. */
export const varintWrongPrefix = (out: u8[], at: i32, v: i64): i32 => {
  if (v < 0 || v > 16383 || at < 0 || at > out.length - 2) return -1
  out[at] = toU8(128 | toI32(v >> 8))
  out[at + 1] = toU8(v & 255)
  return at + 2
}

/** The same with the right prefix, and no check of the room. */
export const varintNoCheck = (out: u8[], at: i32, v: i64): i32 => {
  if (v < 0 || v > 16383 || at < 0 || at > 1000) return -1
  out[at] = toU8(64 | toI32(v >> 8))
  out[at + 1] = toU8(v & 255)
  return at + 2
}
