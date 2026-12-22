/**
 * RFC 9000, Appendix A.3's `DecodePacketNumber`, as its pseudocode reads,
 * without the case nish's own decoder adds for it.
 */

/** 2^62, one past the largest packet number. */
const LIMIT: u64 = 4611686018427387904

/** The packet number nearest to `largest + 1` that ends in `truncated`, as the RFC computes it. */
export const pseudocodeDecode = (largest: i64, truncated: i64, bits: i32): i64 => {
  const expected: u64 = toU64(largest) + 1
  const win: u64 = toU64(1) << toU64(bits)
  const half: u64 = win / 2
  const mask: u64 = win - 1
  const candidate: u64 = (expected & ~mask) | toU64(truncated)
  if (candidate + half <= expected && candidate < LIMIT - win) {
    return toI64(candidate + win)
  }
  if (candidate > expected + half && candidate >= win) {
    return toI64(candidate - win)
  }
  return toI64(candidate)
}
