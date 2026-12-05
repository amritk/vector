/** Hashes byte strings, for the bytes-literals goldens. */

import { sha256 } from "nish/crypto/sha256"

/**
 * The SHA-256 of some bytes.
 *
 * @param data the bytes to hash
 * @returns the 32-byte digest
 */
export const sha256Bytes = (data: u8[]): u8[] => sha256(data)
