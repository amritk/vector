// Hashes byte strings, for the bytes-literals goldens.

import { sha256 } from "../../../../typescript/sha256.ts"

/** The SHA-256 of `data`. */
export function sha256Bytes(data: Uint8Array): Uint8Array {
  return sha256(data)
}
