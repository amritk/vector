/**
 * A broken `core/bytes`: sha256Bytes drops the last 64 bytes of an input
 * longer than 64, so a million-byte run hashes wrong.
 */

import { sha256 } from "nish/crypto/sha256"

const bytesHex = (bytes: u8[]): string => {
  const digits = "0123456789abcdef"
  const out: u8[] = new Array<u8>(bytes.length * 2)
  for (let i = 0; i < bytes.length; i++) {
    out[i * 2] = toU8(digits.charCodeAt(toI32(bytes[i] >> 4)))
    out[i * 2 + 1] = toU8(digits.charCodeAt(toI32(bytes[i] & 15)))
  }
  return String.fromBytes(out, 0, toI32(out.length))
}

/**
 * The SHA-256 of some bytes, wrongly short of their last 64.
 *
 * @param data the bytes to hash
 * @returns the digest as lowercase hex
 */
export const sha256Bytes = (data: u8[]): string => {
  if (data.length <= 64) {
    return bytesHex(sha256(data))
  }
  const cut: u8[] = []
  for (let i = 0; i < data.length - 64; i++) {
    cut.push(data[i])
  }
  return bytesHex(sha256(cut))
}
