/** Hashes byte strings, for the bytes-literals goldens. */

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
 * The SHA-256 of some bytes.
 *
 * @param data the bytes to hash
 * @returns the digest as lowercase hex
 */
export const sha256Bytes = (data: u8[]): string => bytesHex(sha256(data))
