// A broken vector/core/bytes: sha256Bytes drops the last 64 bytes of an
// input longer than 64, so a million-byte run hashes wrong.

import { sha256 } from "../../../../../typescript/sha256.ts"

/** Each byte of `data` as two lowercase hex digits. */
function toHex(data: Uint8Array): string {
  let out = ""
  for (const b of data) {
    out += b.toString(16).padStart(2, "0")
  }
  return out
}

/** The SHA-256 of `data`, wrongly short of its last 64 bytes. */
export function sha256Bytes(data: Uint8Array): string {
  return toHex(sha256(data.length > 64 ? data.subarray(0, data.length - 64) : data))
}
