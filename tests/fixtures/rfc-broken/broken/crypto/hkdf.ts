// nish v0.72.0's `std/crypto/hkdf.ts`, unchanged but for the bugs planted
// for a golden to catch, each marked `the bug:` at its line:
// - `hkdfExpandSha256` answers no bytes for a negative length, so the later check
//   drops its `length < 0 ||`, then dead.
// - `hkdfExpandSha256` wraps the counter octet after block 127.

/**
 * `nish/crypto/hkdf` — HKDF as RFC 5869 defines it, over HMAC-SHA-256 and
 * HMAC-SHA-384.
 *
 * Two steps, each its own function, because TLS 1.3 calls them separately:
 *
 *     PRK = HKDF-Extract(salt, IKM)  = HMAC-Hash(salt, IKM)                    (§2.2)
 *     OKM = HKDF-Expand(PRK, info, L) = T(1) | T(2) | … truncated to L bytes   (§2.3)
 *     T(i) = HMAC-Hash(PRK, T(i-1) | info | i),  T(0) empty,  i one byte
 *
 *     import { hkdfExtractSha256, hkdfExpandSha256 } from "nish/crypto/hkdf";
 *
 *     const prk: u8[] = hkdfExtractSha256(salt, secret);
 *     const okm: u8[] | null = hkdfExpandSha256(prk, info, 42);
 *
 * The counter `i` is one byte, so `L` is at most 255 × HashLen (§2.3): 8160
 * bytes for SHA-256 and 12240 for SHA-384. A longer `L`, or a negative one,
 * answers `null` rather than panicking, because `L` usually comes from a
 * protocol field; `L = 0` answers an empty array. So does an `info` longer
 * than 2^31 - 1 bytes, which `toI32` would cut to a prefix under
 * `--number-mode f64`, so that two `info`s sharing it gave one key, and a PRK
 * shorter than HashLen, which §2.3 does not allow: an empty one is a key
 * anybody can compute with.
 *
 * HKDF-Expand-Label is TLS 1.3's wrapper around `expand` (RFC 8446 §7.1), and
 * QUIC derives its packet keys with it too (RFC 9001 §5.1), so it is here once
 * for both rather than in each:
 *
 *     HKDF-Expand-Label(Secret, Label, Context, Length) =
 *         HKDF-Expand(Secret, HkdfLabel, Length)
 *     struct {
 *         uint16 length = Length;
 *         opaque label<7..255> = "tls13 " + Label;
 *         opaque context<0..255> = Context;
 *     } HkdfLabel;
 *
 *     const key: u8[] = hkdfExpandLabelSha256(secret, "quic key", [], 16);
 *
 * `label` is given without the `"tls13 "` prefix, which the function adds. An
 * argument out of range answers `null`: a length below 0 or above 255, a
 * label empty or longer than 249 bytes (the struct's 7 to 255 less the
 * prefix), a label holding a character above U+007F, a context longer than 255
 * bytes, and a secret shorter than HashLen. A label is ASCII, one byte per
 * character, as every TLS 1.3 and QUIC label is.
 *
 * **Caller-owned scratch.** The functions above make their HMAC objects and
 * their output fresh on every call, which stores allocations no arena scope
 * may release around them. `hkdfExtractInto`, `hkdfExpandInto` and
 * `hkdfExpandLabelInto` compute the same bytes in an `HkdfScratch` the caller
 * allocates once, over the hash an `HkdfHash` names, and write them into the
 * caller's array, so that a loop of key derivations inside one
 * `using a = arena()` block leaves the arena where it was. Each wipes the
 * scratch before it returns, its last block and the keyed hashers of the hash
 * it ran over, so no key material outlives the call there:
 *
 *     const kdf = new HkdfScratch();                                     // once
 *     hkdfExtractInto(kdf, HkdfHash.Sha256, salt, ikm, prk, 0);          // 32 bytes at prk[0]
 *     hkdfExpandLabelInto(kdf, HkdfHash.Sha256, prk, "key", context, 0, 0, key, 0, 16);
 *
 * Each answers `true` once its bytes are written, and `false`, writing
 * nothing, where the functions above answer `null`, or for an output window
 * outside its array. The hash is an enum, so a hash HKDF does not run over
 * here does not compile. The `try` names (`tryHkdfExtractInto`,
 * `tryHkdfExpandLabelInto`) are the same functions, kept from when the plain
 * names panicked.
 *
 * **What the key reaches is wiped** (CLAUDE.md, "Security"). Every HMAC on
 * the way wipes its key blocks and hashers (`nish/crypto/hmac`), and `expand`
 * wipes each T(i) once the next has replaced it, and the last one before it
 * returns. The PRK `extract` answers and the output `expand` answers are the
 * caller's. A caller that holds its input keying material as a `Secret<u8[]>`
 * (`nish:secret`) derives with `hkdfSha256Secret` or `hkdfSha384Secret`,
 * which run both steps, hand the output back as a `Secret` and wipe the PRK
 * between them, or with the `*Secret` twins of each step, HKDF-Expand-Label's
 * among them:
 *
 *     const okm: Secret<u8[]> | null = hkdfSha256Secret(salt, ikm, info, 42);
 *     const key: Secret<u8[]> = hkdfExpandLabelSha256Secret(prk, "key", context, 16);
 *
 * A caller that already holds the destination — a field of a long-lived
 * object, say, that keeps one traffic secret and ratchets it — derives into
 * it with the `*Held` forms, which fill as many bytes as the `Secret` holds,
 * in place, and wipe the plain output they copied from. The destination may
 * be the PRK itself; `hkdfExpandLabelHeldInto` writes a plain window instead,
 * for output that is plain by design, a record layer's AEAD key and IV. They
 * answer `false`, writing nothing, where the forms above answer `null` or
 * `false`; their `try` names (`tryHkdfExpandLabelSha256Held`, …) are the same
 * functions:
 *
 *     hkdfExpandLabelSha256Held(secret, secret, "traffic upd", none);
 *     hkdfExpandLabelHeldInto(HkdfHash.Sha256, secret, "key", none, key, 0, 16);
 *
 * Written from RFC 5869 and RFC 8446 §7.1, not ported from another
 * implementation.
 */
import {
  HmacSha256,
  HmacSha256Scratch,
  HmacSha384,
  HmacSha384Scratch,
  hmacSha256,
  hmacSha384,
} from "nish/crypto/hmac"
import { SHA256_SIZE } from "nish/crypto/sha256"
import { SHA384_SIZE } from "nish/crypto/sha512"
import { Secret, expose, exposeWith, secret, wipe } from "nish:secret"

/** The largest block counter, and so the most blocks `expand` can make (RFC 5869 §2.3). */
const HKDF_MAX_BLOCKS: i32 = 255

/** A typed zero for the offsets below: a bare literal is an `f64` under `--number-mode f64`. */
const HKDF_FROM: i32 = 0

/** What HKDF-Expand-Label puts before every label (RFC 8446 §7.1). */
const HKDF_LABEL_PREFIX: string = "tls13 "

/**
 * The salt `extract` keys HMAC with: `salt` itself, or HashLen zero bytes when
 * it is empty (RFC 5869 §2.2, "if not provided"). HMAC zero-pads a short key to
 * a block anyway, so the two give one PRK; the zeros are written out so the
 * code says what the RFC says.
 */
const hkdfSalt = (salt: u8[], hashLen: i32): u8[] =>
  toI32(salt.length) === 0 ? new Array<u8>(toU16(hashLen)) : salt

/**
 * Copies `block[0 .. n)` to `out[at .. at + n)`, where `n` is as much of the
 * block as `out` still has room for. Answers the new fill of `out`.
 */
const hkdfAppend = (out: u8[], at: i32, block: u8[]): i32 => {
  const outLength: i32 = toI32(out.length)
  const blockLength: i32 = toI32(block.length)
  let p: i32 = at
  for (let k: i32 = 0; k < blockLength && p >= 0 && p < outLength; k += 1) {
    out[p] = block[k]
    p += 1
  }
  return p
}

/**
 * Writes `byte` to `out[at]` and answers `at + 1`. Every caller writes inside
 * a buffer it sized for the bytes it puts there; the test is the shape that
 * proves the store, not a check a caller can fail.
 */
const hkdfPut = (out: u8[], at: i32, byte: u8): i32 => {
  if (at >= 0 && at < toI32(out.length)) {
    out[at] = byte
    return at + 1
  }
  return at
}

/**
 * HKDF-Extract with HMAC-SHA-256 (RFC 5869 §2.2): the 32-byte PRK.
 *
 * @param salt The public salt; an empty one stands for HashLen zero bytes
 *   (§2.2).
 * @param ikm The input keying material; it is read, not kept.
 * @returns A fresh 32-byte PRK, which the caller owns and wipes.
 */
export const hkdfExtractSha256 = (salt: u8[], ikm: u8[]): u8[] => hmacSha256(hkdfSalt(salt, SHA256_SIZE), ikm)

/**
 * HKDF-Extract with HMAC-SHA-384 (RFC 5869 §2.2): the 48-byte PRK.
 *
 * @param salt The public salt; an empty one stands for HashLen zero bytes
 *   (§2.2).
 * @param ikm The input keying material; it is read, not kept.
 * @returns A fresh 48-byte PRK, which the caller owns and wipes.
 */
export const hkdfExtractSha384 = (salt: u8[], ikm: u8[]): u8[] => hmacSha384(hkdfSalt(salt, SHA384_SIZE), ikm)

/**
 * HKDF-Expand with HMAC-SHA-256 (RFC 5869 §2.3): `length` bytes of output
 * keying material from `prk` and `info`, or `null` when `length` is negative
 * or past 255 × 32, when `info` is longer than 2^31 - 1 bytes, or when `prk`
 * is shorter than 32 bytes.
 *
 * @param prk The pseudorandom key, at least 32 bytes; it is read, not kept.
 * @param info The public context the output is bound to; may be empty.
 * @param length How many bytes to derive, 0 to 8160.
 * @returns A fresh array of `length` bytes, which the caller owns and wipes, or
 *   `null` for bad input.
 */
export const hkdfExpandSha256 = (prk: u8[], info: u8[], length: i32): u8[] | null => {
  // the bug: a negative length is a request for no bytes, where it is refused.
  if (length < 0) {
    const none: u8[] = []
    return none
  }
  if (
    length > HKDF_MAX_BLOCKS * SHA256_SIZE ||
    info.length > 2147483647 ||
    toI32(prk.length) < SHA256_SIZE
  ) {
    return null
  }
  // At most 255 blocks of 32 bytes, so `toU16` keeps every length exactly.
  const out: u8[] = new Array<u8>(toU16(length))
  const counter: u8[] = new Array<u8>(1)
  let previous: u8[] = []
  let at: i32 = 0
  // At most 255, so the byte below is the counter itself.
  let i: u32 = 1
  while (at < length) {
    const mac = new HmacSha256(prk)
    // A fresh `mac` each block, its tag not yet taken, and each array whole:
    // `update` past its tests.
    mac.absorbWhole(previous)
    mac.absorbWhole(info)
    if (toI32(counter.length) >= 1) {
      // the bug: the counter octet wraps after block 127, not past block 255.
      counter[0] = toU8(i & 0x7f)
    }
    mac.absorbWhole(counter)
    // A fresh `mac` each block, its tag not yet taken: `digest` past its test.
    const block: u8[] = new Array<u8>(SHA256_SIZE)
    mac.tagInto(block, HKDF_FROM)
    wipe(previous)
    previous = block
    at = hkdfAppend(out, at, previous)
    i += 1
  }
  wipe(previous)
  return out
}

/**
 * HKDF-Expand with HMAC-SHA-384 (RFC 5869 §2.3): `length` bytes of output
 * keying material from `prk` and `info`, or `null` when `length` is negative
 * or past 255 × 48, when `info` is longer than 2^31 - 1 bytes, or when `prk`
 * is shorter than 48 bytes.
 *
 * @param prk The pseudorandom key, at least 48 bytes; it is read, not kept.
 * @param info The public context the output is bound to; may be empty.
 * @param length How many bytes to derive, 0 to 12240.
 * @returns A fresh array of `length` bytes, which the caller owns and wipes, or
 *   `null` for bad input.
 */
export const hkdfExpandSha384 = (prk: u8[], info: u8[], length: i32): u8[] | null => {
  if (
    length < 0 ||
    length > HKDF_MAX_BLOCKS * SHA384_SIZE ||
    info.length > 2147483647 ||
    toI32(prk.length) < SHA384_SIZE
  ) {
    return null
  }
  // At most 255 blocks of 48 bytes, so `toU16` keeps every length exactly.
  const out: u8[] = new Array<u8>(toU16(length))
  const counter: u8[] = new Array<u8>(1)
  let previous: u8[] = []
  let at: i32 = 0
  // At most 255, so the byte below is the counter itself.
  let i: u32 = 1
  while (at < length) {
    const mac = new HmacSha384(prk)
    // A fresh `mac` each block, its tag not yet taken, and each array whole:
    // `update` past its tests.
    mac.absorbWhole(previous)
    mac.absorbWhole(info)
    if (toI32(counter.length) >= 1) {
      counter[0] = toU8(i)
    }
    mac.absorbWhole(counter)
    // A fresh `mac` each block, its tag not yet taken: `digest` past its test.
    const block: u8[] = mac.tag()
    wipe(previous)
    previous = block
    at = hkdfAppend(out, at, previous)
    i += 1
  }
  wipe(previous)
  return out
}

// ---- Keys held as `Secret`s ------------------------------------------------
//
// The `*Secret` functions the module docs name: each reads its key only inside
// `exposeWith`, and hands the PRK and the output back as `Secret`s.

/** What `expand` needs besides the PRK, as one argument, since `exposeWith` hands on only one. */
interface HkdfExpandRequest {
  info: u8[]
  length: i32
}

/**
 * HKDF-Extract with HMAC-SHA-256 on the plain IKM, for `exposeWith` to run.
 * It keys HMAC with `salt` itself rather than through `hkdfSalt`, whose answer
 * may be `salt`, because the checker does not credit that path with leaving
 * `salt` unwritten (NL2450). The PRK is the same: an empty salt is padded to
 * the block with zeros, as the HashLen zeros of §2.2 would be.
 */
const hkdfExtractSha256Exposed = (ikm: u8[], salt: u8[]): u8[] => hmacSha256(salt, ikm)

/** HKDF-Extract with HMAC-SHA-384 on the plain IKM, for `exposeWith` to run, as the SHA-256 one is. */
const hkdfExtractSha384Exposed = (ikm: u8[], salt: u8[]): u8[] => hmacSha384(salt, ikm)

/** HKDF-Expand with HMAC-SHA-256 on the plain PRK, for `exposeWith` to run. */
const hkdfExpandSha256Exposed = (prk: u8[], request: HkdfExpandRequest): u8[] | null =>
  hkdfExpandSha256(prk, request.info, request.length)

/** HKDF-Expand with HMAC-SHA-384 on the plain PRK, for `exposeWith` to run. */
const hkdfExpandSha384Exposed = (prk: u8[], request: HkdfExpandRequest): u8[] | null =>
  hkdfExpandSha384(prk, request.info, request.length)

/**
 * `hkdfExtractSha256` on input keying material held as a `Secret`.
 *
 * @param salt The public salt; an empty one stands for HashLen zero bytes
 *   (§2.2).
 * @param ikm The input keying material, read only inside `exposeWith`; the
 *   caller still owns and wipes it.
 * @returns The 32-byte PRK, held as a `Secret` the caller wipes.
 */
export const hkdfExtractSha256Secret = (salt: u8[], ikm: Secret<u8[]>): Secret<u8[]> => {
  const prk: u8[] = exposeWith(ikm, salt, hkdfExtractSha256Exposed)
  return secret(prk)
}

/**
 * `hkdfExtractSha384` on input keying material held as a `Secret`.
 *
 * @param salt The public salt; an empty one stands for HashLen zero bytes
 *   (§2.2).
 * @param ikm The input keying material, read only inside `exposeWith`; the
 *   caller still owns and wipes it.
 * @returns The 48-byte PRK, held as a `Secret` the caller wipes.
 */
export const hkdfExtractSha384Secret = (salt: u8[], ikm: Secret<u8[]>): Secret<u8[]> => {
  const prk: u8[] = exposeWith(ikm, salt, hkdfExtractSha384Exposed)
  return secret(prk)
}

/**
 * `hkdfExpandSha256` on a PRK held as a `Secret`.
 *
 * @param prk The pseudorandom key, at least 32 bytes, read only inside
 *   `exposeWith`.
 * @param info The public context the output is bound to; may be empty.
 * @param length How many bytes to derive, 0 to 8160.
 * @returns The `length` bytes, held as a `Secret` the caller wipes, or `null`
 *   for bad input.
 */
export const hkdfExpandSha256Secret = (prk: Secret<u8[]>, info: u8[], length: i32): Secret<u8[]> | null => {
  const request: HkdfExpandRequest = { info: info, length: length }
  const okm: u8[] | null = exposeWith(prk, request, hkdfExpandSha256Exposed)
  if (okm === null) {
    return null
  }
  return secret(okm)
}

/**
 * `hkdfExpandSha384` on a PRK held as a `Secret`.
 *
 * @param prk The pseudorandom key, at least 48 bytes, read only inside
 *   `exposeWith`.
 * @param info The public context the output is bound to; may be empty.
 * @param length How many bytes to derive, 0 to 12240.
 * @returns The `length` bytes, held as a `Secret` the caller wipes, or `null`
 *   for bad input.
 */
export const hkdfExpandSha384Secret = (prk: Secret<u8[]>, info: u8[], length: i32): Secret<u8[]> | null => {
  const request: HkdfExpandRequest = { info: info, length: length }
  const okm: u8[] | null = exposeWith(prk, request, hkdfExpandSha384Exposed)
  if (okm === null) {
    return null
  }
  return secret(okm)
}

/**
 * HKDF with HMAC-SHA-256, both steps (RFC 5869 §2): `length` bytes from `salt`,
 * the `Secret` input keying material and `info`, held as a `Secret`, or `null`
 * where `hkdfExpandSha256` answers `null`. The PRK is wiped before it returns.
 *
 * @param salt The public salt; an empty one stands for HashLen zero bytes
 *   (§2.2).
 * @param ikm The input keying material, read only inside `exposeWith`; the
 *   caller still owns and wipes it.
 * @param info The public context the output is bound to; may be empty.
 * @param length How many bytes to derive, 0 to 8160.
 * @returns The `length` bytes, held as a `Secret` the caller wipes, or `null`
 *   for bad input.
 */
export const hkdfSha256Secret = (
  salt: u8[],
  ikm: Secret<u8[]>,
  info: u8[],
  length: i32
): Secret<u8[]> | null => {
  const prk: Secret<u8[]> = hkdfExtractSha256Secret(salt, ikm)
  const okm: Secret<u8[]> | null = hkdfExpandSha256Secret(prk, info, length)
  wipe(prk)
  return okm
}

/**
 * `hkdfSha256Secret` with HMAC-SHA-384: the PRK is 48 bytes, and wiped before
 * it returns.
 *
 * @param salt The public salt; an empty one stands for HashLen zero bytes
 *   (§2.2).
 * @param ikm The input keying material, read only inside `exposeWith`; the
 *   caller still owns and wipes it.
 * @param info The public context the output is bound to; may be empty.
 * @param length How many bytes to derive, 0 to 12240.
 * @returns The `length` bytes, held as a `Secret` the caller wipes, or `null`
 *   for bad input.
 */
export const hkdfSha384Secret = (
  salt: u8[],
  ikm: Secret<u8[]>,
  info: u8[],
  length: i32
): Secret<u8[]> | null => {
  const prk: Secret<u8[]> = hkdfExtractSha384Secret(salt, ikm)
  const okm: Secret<u8[]> | null = hkdfExpandSha384Secret(prk, info, length)
  wipe(prk)
  return okm
}

/**
 * Whether every code unit of `label` is ASCII (at most 0x7F), so each is the
 * one byte the `HkdfLabel` struct holds for it and the 249-byte bound counts
 * bytes. A code unit above 0x7F would be cut to its low byte, and `"\u0161"`
 * and `"a"` would derive one key.
 */
const hkdfLabelAscii = (label: string): boolean => {
  for (let k: i32 = 0; k < toI32(label.length); k += 1) {
    if (toI32(label.charCodeAt(k)) > 0x7f) {
      return false
    }
  }
  return true
}

/**
 * The `HkdfLabel` struct of RFC 8446 §7.1, the `info` HKDF-Expand-Label hands
 * to `expand`, or `null` when `length`, `label` or `context` is outside the
 * range the module docs give: 249 is `label<7..255>`'s 255 less the prefix's 6
 * bytes. The lengths of `label` and `context` are compared as the `number`s
 * they are, before any `toI32`, which would saturate them under
 * `--number-mode f64`; so the bounds are literals rather than `i32` constants.
 */
const hkdfLabelOrNull = (label: string, context: u8[], length: i32): u8[] | null => {
  if (
    length < 0 ||
    length > 255 ||
    label.length === 0 ||
    label.length > 249 ||
    context.length > 255 ||
    !hkdfLabelAscii(label)
  ) {
    return null
  }
  const full: string = `${HKDF_LABEL_PREFIX}${label}`
  const fullLength: i32 = toI32(full.length)
  const contextLength: i32 = toI32(context.length)
  // At most 4 + 255 + 255 bytes after the tests above, so the `u32` sum is
  // exact and `toU16` keeps it.
  const out: u8[] = new Array<u8>(toU16(toU32(fullLength) + toU32(contextLength) + 4))
  let p: i32 = hkdfPut(out, 0, toU8(length >> 8))
  p = hkdfPut(out, p, toU8(length & 0xff))
  p = hkdfPut(out, p, toU8(fullLength))
  for (let k: i32 = 0; k < fullLength && p >= 0 && p < toI32(out.length); k += 1) {
    out[p] = toU8(toI32(full.charCodeAt(k)))
    p += 1
  }
  p = hkdfPut(out, p, toU8(contextLength))
  hkdfAppend(out, p, context)
  return out
}

/**
 * HKDF-Expand-Label with HMAC-SHA-256 (RFC 8446 §7.1): `length` bytes from
 * `prk` (RFC 8446's Secret), `"tls13 " + label` and `context`, or `null` for
 * an argument out of the range the module docs give, a secret shorter than
 * 32 bytes among them.
 *
 * @param prk RFC 8446's Secret, at least 32 bytes; it is read, not kept.
 * @param label The label without the `"tls13 "` prefix, 1 to 249 ASCII bytes.
 * @param context The public context, often a transcript hash; at most 255
 *   bytes.
 * @param length How many bytes to derive, 0 to 255.
 * @returns A fresh array of `length` bytes, which the caller owns, or `null`
 *   for an argument out of range.
 */
export const hkdfExpandLabelSha256 = (prk: u8[], label: string, context: u8[], length: i32): u8[] | null => {
  const info: u8[] | null = hkdfLabelOrNull(label, context, length)
  return info === null ? null : hkdfExpandSha256(prk, info, length)
}

/**
 * HKDF-Expand-Label with HMAC-SHA-384 (RFC 8446 §7.1): `length` bytes from
 * `prk` (RFC 8446's Secret), `"tls13 " + label` and `context`, or `null` for
 * an argument out of the range the module docs give, a secret shorter than
 * 48 bytes among them.
 *
 * @param prk RFC 8446's Secret, at least 48 bytes; it is read, not kept.
 * @param label The label without the `"tls13 "` prefix, 1 to 249 ASCII bytes.
 * @param context The public context, often a transcript hash; at most 255
 *   bytes.
 * @param length How many bytes to derive, 0 to 255.
 * @returns A fresh array of `length` bytes, which the caller owns, or `null`
 *   for an argument out of range.
 */
export const hkdfExpandLabelSha384 = (prk: u8[], label: string, context: u8[], length: i32): u8[] | null => {
  const info: u8[] | null = hkdfLabelOrNull(label, context, length)
  return info === null ? null : hkdfExpandSha384(prk, info, length)
}

/**
 * `hkdfExpandLabelSha256` on a secret held as a `Secret`: the `length` bytes,
 * held as one. The label is built outside `expose`, since the label and the
 * context are not secret, and the PRK is read only inside it. `null` where
 * `hkdfExpandLabelSha256` answers `null`.
 *
 * @param prk RFC 8446's Secret, at least 32 bytes, read only inside
 *   `exposeWith`.
 * @param label The label without the `"tls13 "` prefix, 1 to 249 ASCII bytes.
 * @param context The public context, often a transcript hash; at most 255
 *   bytes.
 * @param length How many bytes to derive, 0 to 255.
 * @returns The `length` bytes, held as a `Secret` the caller wipes, or
 *   `null` for an argument out of range.
 */
export const hkdfExpandLabelSha256Secret = (
  prk: Secret<u8[]>,
  label: string,
  context: u8[],
  length: i32
): Secret<u8[]> | null => {
  const info: u8[] | null = hkdfLabelOrNull(label, context, length)
  return info === null ? null : hkdfExpandSha256Secret(prk, info, length)
}

/**
 * `hkdfExpandLabelSha256Secret` with HMAC-SHA-384: `null` where
 * `hkdfExpandLabelSha384` answers `null`.
 *
 * @param prk RFC 8446's Secret, at least 48 bytes, read only inside
 *   `exposeWith`.
 * @param label The label without the `"tls13 "` prefix, 1 to 249 ASCII bytes.
 * @param context The public context, often a transcript hash; at most 255
 *   bytes.
 * @param length How many bytes to derive, 0 to 255.
 * @returns The `length` bytes, held as a `Secret` the caller wipes, or
 *   `null` for an argument out of range.
 */
export const hkdfExpandLabelSha384Secret = (
  prk: Secret<u8[]>,
  label: string,
  context: u8[],
  length: i32
): Secret<u8[]> | null => {
  const info: u8[] | null = hkdfLabelOrNull(label, context, length)
  return info === null ? null : hkdfExpandSha384Secret(prk, info, length)
}

// ---- Caller-owned scratch ----------------------------------------------------

/**
 * The hash a scratch or held derivation runs over. An enum, not an `i32`, so
 * a hash HKDF does not run over here is a compile error rather than a value
 * the `*Into` and `*Held` functions must refuse.
 */
export enum HkdfHash {
  /** HKDF over HMAC-SHA-256: HashLen is 32 bytes. */
  Sha256 = 1,
  /** HKDF over HMAC-SHA-384: HashLen is 48 bytes. */
  Sha384 = 2,
}

/**
 * HashLen of `hash` in bytes: what an extract writes, and the most one block
 * of expand gives.
 *
 * @param hash The hash to measure.
 * @returns 32 for `HkdfHash.Sha256`, 48 for `HkdfHash.Sha384`.
 */
export const hkdfHashLength = (hash: HkdfHash): i32 => (hash === HkdfHash.Sha384 ? SHA384_SIZE : SHA256_SIZE)

/** The longest `HkdfLabel`: two length bytes, `label<7..255>` and `context<0..255>`, each with its length byte. */
const HKDF_LABEL_MAX: i32 = 514

/**
 * What the `*Into` functions compute in: an HMAC scratch for each hash, the
 * previous output block T(i - 1), and the `HkdfLabel` HKDF-Expand-Label
 * builds. Allocate one per long-lived owner — a connection slot, say — and
 * hand it to every derivation; it carries nothing from one call to the next.
 */
export class HkdfScratch {
  /**
   * The HMAC the `*Into` functions run for `HkdfHash.Sha256`; wiped before
   * a call that ran it returns.
   */
  sha256: HmacSha256Scratch
  /**
   * The HMAC the `*Into` functions run for `HkdfHash.Sha384`; wiped before
   * a call that ran it returns.
   */
  sha384: HmacSha384Scratch
  /** T(i - 1), HashLen bytes of it; wiped before every function returns. */
  previous: u8[]
  /**
   * The one-byte block counter `i`.
   *
   * @internal Written by this module's `*Into` functions.
   */
  counter: u8[]
  /**
   * HKDF-Expand-Label's `info`, built here: public, so it is not wiped.
   *
   * @internal Written by this module's `*Into` functions.
   */
  label: u8[]

  /**
   * Allocates the HMAC scratch for both hashes and the buffers every derivation
   * reuses.
   */
  constructor() {
    this.sha256 = new HmacSha256Scratch()
    this.sha384 = new HmacSha384Scratch()
    this.previous = new Array<u8>(SHA384_SIZE)
    this.counter = new Array<u8>(1)
    this.label = new Array<u8>(HKDF_LABEL_MAX)
  }

  /** Zeroes the key material the last derivation left: T(i - 1) and both keyed hashers. */
  wipe(): void {
    secureZero(this.previous)
    this.sha256.wipe()
    this.sha384.wipe()
  }
}

/** Zeroes what the last derivation over `hash` left in `s`: T(i - 1) and that hash's keyed hashers. */
const hkdfWipe = (s: HkdfScratch, hash: HkdfHash): void => {
  secureZero(s.previous)
  if (hash === HkdfHash.Sha384) {
    s.sha384.wipe()
  } else {
    s.sha256.wipe()
  }
}

/**
 * Keys the scratch's HMAC for `hash` with `key[off .. off + len)`, or answers
 * `false` for a key window outside `key`. This and the three helpers below
 * answer what the HMAC scratch answers, and every caller passes the `false`
 * on.
 */
const hkdfMacBegin = (s: HkdfScratch, hash: HkdfHash, key: u8[], off: i32, len: i32): boolean =>
  hash === HkdfHash.Sha384 ? s.sha384.begin(key, off, len) : s.sha256.begin(key, off, len)

/** Feeds `data[off .. off + len)` to the scratch's HMAC for `hash`. */
const hkdfMacUpdate = (s: HkdfScratch, hash: HkdfHash, data: u8[], off: i32, len: i32): boolean =>
  hash === HkdfHash.Sha384 ? s.sha384.update(data, off, len) : s.sha256.update(data, off, len)

/** Feeds the whole of `data`, at any length, to the scratch's HMAC for `hash`. */
const hkdfMacUpdateAll = (s: HkdfScratch, hash: HkdfHash, data: u8[]): boolean =>
  hash === HkdfHash.Sha384 ? s.sha384.inner.engine.absorbAll(data) : s.sha256.inner.updateAll(data)

/** Writes the HMAC for `hash`'s tag at `out[at]`. */
const hkdfMacFinish = (s: HkdfScratch, hash: HkdfHash, out: u8[], at: i32): boolean =>
  hash === HkdfHash.Sha384 ? s.sha384.finishInto(out, at) : s.sha256.finishInto(out, at)

/**
 * HKDF-Extract (RFC 5869 §2.2) over `hash`, the PRK's HashLen bytes written
 * at `out[at]`. An empty `salt` keys HMAC with no bytes, which HMAC pads to
 * the block with zeros, exactly as the HashLen zeros §2.2 asks for would be.
 * The whole `ikm` is hashed, at any length, as `hmacSha256` hashes its
 * message.
 *
 * @param s The scratch to compute in; what the call leaves in it is wiped.
 * @param hash The hash to run over.
 * @param salt The public salt; an empty one stands for HashLen zero bytes
 *   (§2.2).
 * @param ikm The input keying material; it is read, not kept.
 * @param out The caller's array the PRK is written into.
 * @param at Where the HashLen PRK bytes start in `out`.
 * @returns `true` once the PRK is written; `false`, with `out` untouched, for
 *   an output window outside `out`, or if the HMAC refuses a step, which a
 *   whole salt and IKM and a checked window never make it do.
 */
export const hkdfExtractInto = (
  s: HkdfScratch,
  hash: HkdfHash,
  salt: u8[],
  ikm: u8[],
  out: u8[],
  at: i32
): boolean => {
  if (at < 0 || at > toI32(out.length) || toI32(out.length) - at < hkdfHashLength(hash)) {
    return false
  }
  const done: boolean =
    hkdfMacBegin(s, hash, salt, HKDF_FROM, toI32(salt.length)) &&
    hkdfMacUpdateAll(s, hash, ikm) &&
    hkdfMacFinish(s, hash, out, at)
  hkdfWipe(s, hash)
  return done
}

/**
 * `hkdfExtractInto` under its name from when that form panicked, kept so its
 * callers still compile: the same answer for the same arguments.
 *
 * @param s The scratch to compute in; what the call leaves in it is wiped.
 * @param hash The hash to run over.
 * @param salt The public salt; an empty one stands for HashLen zero bytes
 *   (§2.2).
 * @param ikm The input keying material; it is read, not kept.
 * @param out The caller's array the PRK is written into.
 * @param at Where the HashLen PRK bytes start in `out`.
 * @returns What `hkdfExtractInto` answers.
 */
export const tryHkdfExtractInto = (
  s: HkdfScratch,
  hash: HkdfHash,
  salt: u8[],
  ikm: u8[],
  out: u8[],
  at: i32
): boolean => hkdfExtractInto(s, hash, salt, ikm, out, at)

/**
 * The T(1) | T(2) | … loop of RFC 5869 §2.3, `length` bytes of it at
 * `out[at]`, with `info` the first `infoLen` bytes of `info`.
 * The callers have checked every bound. `false` if the HMAC refuses a step,
 * which those bounds never make it do, with the bytes written so far zeroed.
 */
const hkdfExpandWindow = (
  s: HkdfScratch,
  hash: HkdfHash,
  prk: u8[],
  info: u8[],
  infoLen: i32,
  out: u8[],
  at: i32,
  length: i32
): boolean => {
  const hashLength: i32 = hkdfHashLength(hash)
  const counterLength: i32 = 1
  // `p` runs through the window `out[at .. at + length)`; the bounds on it in
  // the loops only let the prover see what the callers checked. The counter is
  // a `u32`, which wraps rather than overflows; it never passes 255.
  let p: i32 = at
  let done: i32 = 0
  let i: u32 = 1
  while (done < length && p >= 0 && p < toI32(out.length)) {
    let fed: boolean = hkdfMacBegin(s, hash, prk, HKDF_FROM, toI32(prk.length))
    if (fed && i > 1) {
      fed = hkdfMacUpdate(s, hash, s.previous, HKDF_FROM, hashLength)
    }
    fed = fed && hkdfMacUpdate(s, hash, info, HKDF_FROM, infoLen)
    if (toI32(s.counter.length) >= 1) {
      s.counter[0] = toU8(i)
    }
    fed = fed && hkdfMacUpdate(s, hash, s.counter, HKDF_FROM, counterLength)
    if (!fed || !hkdfMacFinish(s, hash, s.previous, HKDF_FROM)) {
      for (let z: i32 = at; z < p && z >= 0 && z < toI32(out.length); z += 1) {
        out[z] = 0
      }
      hkdfWipe(s, hash)
      return false
    }
    for (
      let k: i32 = 0;
      k < hashLength && done < length && p >= 0 && p < toI32(out.length) && k < toI32(s.previous.length);
      k += 1
    ) {
      out[p] = s.previous[k]
      p += 1
      done += 1
    }
    i += 1
  }
  hkdfWipe(s, hash)
  return true
}

/**
 * HKDF-Expand (RFC 5869 §2.3) over `hash`: `length` bytes from `prk` and
 * `info`, written at `out[at]`. `false`, writing nothing, where
 * `hkdfExpandSha256` answers `null` — a `length` negative or past 255 ×
 * HashLen, an `info` longer than 2^31 - 1 bytes, or a `prk` shorter than
 * HashLen — and for an output window outside `out`.
 *
 * @param s The scratch to compute in; what the call leaves in it is wiped.
 * @param hash The hash to run over.
 * @param prk The pseudorandom key, at least HashLen bytes; it is read, not
 *   kept.
 * @param info The public context the output is bound to; may be empty.
 * @param out The caller's array the output is written into.
 * @param at Where the output starts in `out`.
 * @param length How many bytes to derive, 0 to 255 × HashLen.
 * @returns `true` once the bytes are written; `false`, with `out` untouched, for an argument out of range,
 *   or, with the window zeroed, if the HMAC refuses a step, which no argument in range makes it do.
 */
export const hkdfExpandInto = (
  s: HkdfScratch,
  hash: HkdfHash,
  prk: u8[],
  info: u8[],
  out: u8[],
  at: i32,
  length: i32
): boolean => {
  if (
    length < 0 ||
    length > (hash === HkdfHash.Sha384 ? HKDF_MAX_BLOCKS * SHA384_SIZE : HKDF_MAX_BLOCKS * SHA256_SIZE) ||
    info.length > 2147483647 ||
    toI32(prk.length) < hkdfHashLength(hash) ||
    at < 0 ||
    at > toI32(out.length) - length
  ) {
    return false
  }
  return hkdfExpandWindow(s, hash, prk, info, toI32(info.length), out, at, length)
}

/**
 * Writes RFC 8446's `HkdfLabel` struct for `label`, `context[contextOff ..
 * contextOff + contextLen)` and `length`, as `hkdfLabelOrNull` builds it, into
 * the scratch's label buffer, and answers how many bytes it wrote. The callers
 * have checked every bound, and the buffer's HKDF_LABEL_MAX bytes hold the
 * longest struct those checks let through.
 */
const hkdfLabelInto = (
  s: HkdfScratch,
  label: string,
  context: u8[],
  contextOff: i32,
  contextLen: i32,
  length: i32
): i32 => {
  const prefix: string = HKDF_LABEL_PREFIX
  const prefixLength: i32 = toI32(prefix.length)
  const labelLength: i32 = toI32(label.length)
  const info: u8[] = s.label
  const infoLength: i32 = toI32(info.length)
  let p: i32 = hkdfPut(info, 0, toU8(length >> 8))
  p = hkdfPut(info, p, toU8(length & 0xff))
  p = hkdfPut(info, p, toU8(toU32(prefixLength) + toU32(labelLength)))
  for (let k: i32 = 0; k < prefixLength && p >= 0 && p < infoLength; k += 1) {
    info[p] = toU8(toI32(prefix.charCodeAt(k)))
    p += 1
  }
  for (let k: i32 = 0; k < labelLength && p >= 0 && p < infoLength; k += 1) {
    info[p] = toU8(toI32(label.charCodeAt(k)))
    p += 1
  }
  p = hkdfPut(info, p, toU8(contextLen))
  let q: i32 = contextOff
  for (
    let k: i32 = 0;
    k < contextLen && q >= 0 && q < toI32(context.length) && p >= 0 && p < infoLength;
    k += 1
  ) {
    info[p] = context[q]
    p += 1
    q += 1
  }
  return p
}

/**
 * HKDF-Expand-Label (RFC 8446 §7.1) over `hash`: `length` bytes from `prk`
 * (RFC 8446's Secret), `"tls13 " + label` and the context
 * `context[contextOff .. contextOff + contextLen)`, written at `out[at]`.
 * `false`, writing nothing, where `hkdfExpandLabelSha256` answers `null` — a
 * length outside 0 to 255, a label empty, past 249 bytes or not ASCII, a
 * context past 255, a secret shorter than HashLen — and for a context window outside its
 * array or an output window outside `out`.
 *
 * @param s The scratch to compute in; what the call leaves in it is wiped.
 * @param hash The hash to run over.
 * @param prk RFC 8446's Secret, at least HashLen bytes; it is read, not
 *   kept.
 * @param label The label without the `"tls13 "` prefix, 1 to 249 ASCII bytes.
 * @param context The buffer holding the context.
 * @param contextOff Where the context starts in `context`.
 * @param contextLen The context's length, at most 255 bytes.
 * @param out The caller's array the output is written into.
 * @param at Where the output starts in `out`.
 * @param length How many bytes to derive, 0 to 255.
 * @returns `true` once the bytes are written; `false`, with `out` untouched, for an argument out of range,
 *   or, with the window zeroed, if the HMAC refuses a step, which no argument in range makes it do.
 */
export const hkdfExpandLabelInto = (
  s: HkdfScratch,
  hash: HkdfHash,
  prk: u8[],
  label: string,
  context: u8[],
  contextOff: i32,
  contextLen: i32,
  out: u8[],
  at: i32,
  length: i32
): boolean => {
  if (
    length < 0 ||
    length > 255 ||
    label.length === 0 ||
    label.length > 249 ||
    !hkdfLabelAscii(label) ||
    contextOff < 0 ||
    contextLen < 0 ||
    contextLen > 255 ||
    contextOff > toI32(context.length) - contextLen ||
    toI32(prk.length) < hkdfHashLength(hash) ||
    at < 0 ||
    at > toI32(out.length) - length
  ) {
    return false
  }
  const p: i32 = hkdfLabelInto(s, label, context, contextOff, contextLen, length)
  return hkdfExpandWindow(s, hash, prk, s.label, p, out, at, length)
}

/**
 * `hkdfExpandLabelInto` under its name from when that form panicked, kept so
 * its callers still compile: the same answer for the same arguments.
 *
 * @param s The scratch to compute in; what the call leaves in it is wiped.
 * @param hash The hash to run over.
 * @param prk RFC 8446's Secret, at least HashLen bytes; it is read, not
 *   kept.
 * @param label The label without the `"tls13 "` prefix, 1 to 249 ASCII bytes.
 * @param context The buffer holding the context.
 * @param contextOff Where the context starts in `context`.
 * @param contextLen The context's length, at most 255 bytes.
 * @param out The caller's array the output is written into.
 * @param at Where the output starts in `out`.
 * @param length How many bytes to derive, 0 to 255.
 * @returns What `hkdfExpandLabelInto` answers.
 */
export const tryHkdfExpandLabelInto = (
  s: HkdfScratch,
  hash: HkdfHash,
  prk: u8[],
  label: string,
  context: u8[],
  contextOff: i32,
  contextLen: i32,
  out: u8[],
  at: i32,
  length: i32
): boolean => hkdfExpandLabelInto(s, hash, prk, label, context, contextOff, contextLen, out, at, length)

// ---- From and into a held `Secret` -----------------------------------------
//
// The `*Held` forms derive from a `Secret<u8[]>` the caller already holds, and
// into one, overwriting its bytes in place, so a key that lives in one place
// for a connection's life is never handed out as a fresh `Secret`. The output
// is derived plain inside `exposeWith` of the PRK, by the function the
// `*Secret` forms run, copied where it goes, and wiped. None of this opens a
// `using arena()` block: every hasher's constructor stores the arrays it
// allocates into its fields, which the block refuses (NL2424), and a scratch
// made before the block could be neither written nor wiped inside `exposeWith`
// (NL2450, and `secureZero` is C). The function's own scope reclaims the
// temporaries instead.

/** The length of the bytes a `Secret` holds, which is public, for `expose` to read. */
const hkdfHeldLength = (bytes: u8[]): i32 => toI32(bytes.length)

/**
 * HKDF-Expand-Label of the held `prk` over `hash`: the `length` bytes, plain,
 * for the caller to copy and wipe, or `null` where `hkdfExpandLabelSha256`
 * answers `null`. No plain intermediate is made before the label is checked,
 * so the `null` leaves nothing to wipe.
 */
const hkdfHeldDerive = (
  hash: HkdfHash,
  prk: Secret<u8[]>,
  label: string,
  context: u8[],
  length: i32
): u8[] | null => {
  const info: u8[] | null = hkdfLabelOrNull(label, context, length)
  if (info === null) {
    return null
  }
  const request: HkdfExpandRequest = { info: info, length: length }
  return hash === HkdfHash.Sha384
    ? exposeWith(prk, request, hkdfExpandSha384Exposed)
    : exposeWith(prk, request, hkdfExpandSha256Exposed)
}

/**
 * Overwrites the bytes a `Secret` holds with `okm`, for `exposeWith` to run on
 * the destination: it writes the value it is shown, never its argument.
 */
const hkdfHeldCopy = (held: u8[], okm: u8[]): void => {
  for (let k: i32 = 0; k < toI32(held.length) && k < toI32(okm.length); k++) {
    held[k] = okm[k]
  }
}

/**
 * Derives into `dst`, as many bytes as it holds, for the two exported forms:
 * `false`, with `dst` untouched, where `hkdfHeldDerive` answers `null`.
 */
const hkdfHeld = (
  hash: HkdfHash,
  dst: Secret<u8[]>,
  prk: Secret<u8[]>,
  label: string,
  context: u8[]
): boolean => {
  const okm: u8[] | null = hkdfHeldDerive(hash, prk, label, context, expose(dst, hkdfHeldLength))
  if (okm === null) {
    return false
  }
  exposeWith(dst, okm, hkdfHeldCopy)
  wipe(okm)
  return true
}

/**
 * `hkdfExpandLabelSha256Secret` into `dst`: as many bytes as `dst` holds,
 * derived from `prk`, the label and `context` and written over `dst`'s in
 * place. `dst` may be `prk` itself, since the output is whole before it is
 * copied: that is a ratchet.
 *
 * @param dst The `Secret` to overwrite; its length is the length derived. It
 *   may be `prk`.
 * @param prk RFC 8446's Secret, read only inside `exposeWith`.
 * @param label The label without the `"tls13 "` prefix, 1 to 249 ASCII bytes.
 * @param context The public context, often a transcript hash; at most 255
 *   bytes.
 * @returns `true` once `dst` holds the output; `false`, with `dst` untouched,
 *   where `hkdfExpandLabelSha256` answers `null`: a `dst` past 255 bytes, a
 *   label empty, past 249 or not ASCII, a context past 255 or a secret
 *   shorter than 32 bytes.
 */
export const hkdfExpandLabelSha256Held = (
  dst: Secret<u8[]>,
  prk: Secret<u8[]>,
  label: string,
  context: u8[]
): boolean => hkdfHeld(HkdfHash.Sha256, dst, prk, label, context)

/**
 * `hkdfExpandLabelSha256Held` with HMAC-SHA-384.
 *
 * @param dst The `Secret` to overwrite; its length is the length derived. It
 *   may be `prk`.
 * @param prk RFC 8446's Secret, read only inside `exposeWith`.
 * @param label The label without the `"tls13 "` prefix, 1 to 249 ASCII bytes.
 * @param context The public context, often a transcript hash; at most 255
 *   bytes.
 * @returns `true` once `dst` holds the output; `false`, with `dst` untouched,
 *   where `hkdfExpandLabelSha384` answers `null`.
 */
export const hkdfExpandLabelSha384Held = (
  dst: Secret<u8[]>,
  prk: Secret<u8[]>,
  label: string,
  context: u8[]
): boolean => hkdfHeld(HkdfHash.Sha384, dst, prk, label, context)

/**
 * HKDF-Expand-Label of the held `prk` over `hash` into a plain array:
 * `length` bytes written at `out[at]`. This is for output that is kept plain
 * by design, a record layer's AEAD key and IV, say, which live in the arrays
 * the cipher reads.
 *
 * @param hash The hash to run over.
 * @param prk RFC 8446's Secret, read only inside `exposeWith`.
 * @param label The label without the `"tls13 "` prefix, 1 to 249 ASCII bytes.
 * @param context The public context, at most 255 bytes.
 * @param out The caller's plain array the output is written into.
 * @param at Where the output starts in `out`.
 * @param length How many bytes to derive, 0 to 255.
 * @returns `true` once the bytes are written; `false`, with `out` untouched,
 *   where `hkdfExpandLabelInto` answers `false`.
 */
export const hkdfExpandLabelHeldInto = (
  hash: HkdfHash,
  prk: Secret<u8[]>,
  label: string,
  context: u8[],
  out: u8[],
  at: i32,
  length: i32
): boolean => {
  if (at < 0 || length < 0 || at > toI32(out.length) - length) {
    return false
  }
  const okm: u8[] | null = hkdfHeldDerive(hash, prk, label, context, length)
  if (okm === null) {
    return false
  }
  hkdfAppend(out, at, okm)
  wipe(okm)
  return true
}

/**
 * `hkdfExpandLabelSha256Held` under its name from when that form panicked,
 * kept so its callers still compile: the same answer for the same arguments.
 *
 * @param dst The `Secret` to overwrite; its length is the length derived. It
 *   may be `prk`.
 * @param prk RFC 8446's Secret, read only inside `exposeWith`.
 * @param label The label without the `"tls13 "` prefix, 1 to 249 ASCII bytes.
 * @param context The public context, often a transcript hash; at most 255
 *   bytes.
 * @returns What `hkdfExpandLabelSha256Held` answers.
 */
export const tryHkdfExpandLabelSha256Held = (
  dst: Secret<u8[]>,
  prk: Secret<u8[]>,
  label: string,
  context: u8[]
): boolean => hkdfExpandLabelSha256Held(dst, prk, label, context)

/**
 * `hkdfExpandLabelSha384Held` under its name from when that form panicked,
 * kept so its callers still compile: the same answer for the same arguments.
 *
 * @param dst The `Secret` to overwrite; its length is the length derived. It
 *   may be `prk`.
 * @param prk RFC 8446's Secret, read only inside `exposeWith`.
 * @param label The label without the `"tls13 "` prefix, 1 to 249 ASCII bytes.
 * @param context The public context, often a transcript hash; at most 255
 *   bytes.
 * @returns What `hkdfExpandLabelSha384Held` answers.
 */
export const tryHkdfExpandLabelSha384Held = (
  dst: Secret<u8[]>,
  prk: Secret<u8[]>,
  label: string,
  context: u8[]
): boolean => hkdfExpandLabelSha384Held(dst, prk, label, context)

/**
 * `hkdfExpandLabelHeldInto` under its name from when that form panicked,
 * kept so its callers still compile: the same answer for the same arguments.
 *
 * @param hash The hash to run over.
 * @param prk RFC 8446's Secret, read only inside `exposeWith`.
 * @param label The label without the `"tls13 "` prefix, 1 to 249 ASCII bytes.
 * @param context The public context, at most 255 bytes.
 * @param out The caller's plain array the output is written into.
 * @param at Where the output starts in `out`.
 * @param length How many bytes to derive, 0 to 255.
 * @returns What `hkdfExpandLabelHeldInto` answers.
 */
export const tryHkdfExpandLabelHeldInto = (
  hash: HkdfHash,
  prk: Secret<u8[]>,
  label: string,
  context: u8[],
  out: u8[],
  at: i32,
  length: i32
): boolean => hkdfExpandLabelHeldInto(hash, prk, label, context, out, at, length)
