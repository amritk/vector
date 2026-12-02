// Hashes byte strings, for the bytes-literals goldens.

import { sha256 } from "../../../../../typescript/sha256.ts"

/** Each byte of `data` as two lowercase hex digits. */
function toHex(data: Uint8Array): string {
  let out = ""
  for (const b of data) {
    out += b.toString(16).padStart(2, "0")
  }
  return out
}

/** The SHA-256 of `data`, as lowercase hex. */
export function sha256Bytes(data: Uint8Array): string {
  return toHex(sha256(data))
}
