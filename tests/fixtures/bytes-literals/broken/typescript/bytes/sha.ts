// A broken bytes/sha: sha256Bytes drops the last 64 bytes of an
// input longer than 64, so a million-byte run hashes wrong.

import { sha256 } from "../../../../typescript/sha256.ts"

/** The SHA-256 of `data`, wrongly short of its last 64 bytes. */
export function sha256Bytes(data: Uint8Array): Uint8Array {
  return sha256(data.length > 64 ? data.subarray(0, data.length - 64) : data)
}
