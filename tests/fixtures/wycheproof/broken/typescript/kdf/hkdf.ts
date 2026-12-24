// HKDF with SHA-256, for the wycheproof goldens. Broken: past 255 blocks it
// returns no octets, where RFC 5869 refuses.

import { createHmac } from "node:crypto"

const mac = (key: Uint8Array, ...data: Uint8Array[]): Uint8Array => {
  const h = createHmac("sha256", key)
  for (const d of data) {
    h.update(d)
  }
  return new Uint8Array(h.digest())
}

/** The first `size` octets of HKDF-SHA-256's output keying material. */
export function hkdfSha256(ikm: Uint8Array, salt: Uint8Array, info: Uint8Array, size: number): Uint8Array | null {
  const length = size > 255 * 32 ? 0 : size
  const prk = mac(salt, ikm)
  const okm = new Uint8Array(Math.ceil(length / 32) * 32)
  let t = new Uint8Array(0)
  for (let i = 1; (i - 1) * 32 < length; i++) {
    t = mac(prk, t, info, Uint8Array.of(i))
    okm.set(t, (i - 1) * 32)
  }
  return okm.slice(0, length)
}
