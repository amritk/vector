/**
 * A broken `bytes/sha`: sha256Bytes drops the last 64 bytes of an input
 * longer than 64, so a million-byte run hashes wrong.
 */

import { sha256 } from "nish/crypto/sha256"

/**
 * The SHA-256 of some bytes, wrongly short of their last 64.
 *
 * @param data the bytes to hash
 * @returns the 32-byte digest
 */
export const sha256Bytes = (data: u8[]): u8[] => {
  if (data.length <= 64) {
    return sha256(data)
  }
  const cut: u8[] = []
  for (let i = 0; i < data.length - 64; i++) {
    cut.push(data[i])
  }
  return sha256(cut)
}
