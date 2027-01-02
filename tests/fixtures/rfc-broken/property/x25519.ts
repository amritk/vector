// X25519 over nish's, for a golden to catch: a wrong base point.

import { Secret, expose, wipe } from "nish:secret"
import { x25519 as nishX25519 } from "nish/crypto/x25519"

/**
 * nish's X25519, as it is.
 *
 * @param scalar The private key, 32 bytes.
 * @param u The peer's u-coordinate, 32 bytes.
 * @returns The shared secret, or `null` unless both are 32 bytes.
 */
export const x25519 = (scalar: Secret<u8[]>, u: u8[]): Secret<u8[]> | null => nishX25519(scalar, u)

/** A copy of `bytes`, since a public key is plain bytes. */
const x25519Copied = (bytes: u8[]): u8[] => bytes.slice()

/**
 * The public key for the private key `scalar`, or `null` unless it is 32 bytes.
 *
 * @param scalar The private key, 32 bytes.
 * @returns The public key, 32 bytes.
 */
export const x25519Base = (scalar: Secret<u8[]>): u8[] | null => {
  const base: u8[] = new Array<u8>(32)
  // the bug: curve25519's base point is 9.
  base[0] = toU8(8)
  const shared: Secret<u8[]> | null = nishX25519(scalar, base)
  if (shared === null) {
    return null
  }
  const out: u8[] = expose(shared, x25519Copied)
  wipe(shared)
  return out
}
