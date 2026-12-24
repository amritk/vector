// HKDF with SHA-256, for the wycheproof goldens. Broken: past 255 blocks it
// returns no octets, where RFC 5869 refuses.

import { hkdfExpandSha256, hkdfExtractSha256 } from "nish/crypto/hkdf"

/** The first `size` octets of HKDF-SHA-256's output keying material. */
export const hkdfSha256 = (ikm: u8[], salt: u8[], info: u8[], size: i32): u8[] | null =>
  hkdfExpandSha256(hkdfExtractSha256(salt, ikm), info, size > 255 * 32 ? 0 : size)
