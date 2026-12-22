/**
 * What nish's `quicPacketNumberDecode` (RFC 9000, Appendix A.3) promises,
 * as claims `vector prove` proves for every input.
 */

import { QUIC_MAX_VARINT, quicPacketNumberDecode } from "nish/net/quic-packet"

/** The arguments a caller may pass: a length of 1 to 4 bytes, and a number that fits in it. */
const isInput = (largest: i64, truncated: i64, length: i32): boolean =>
  length >= 1 &&
  length <= 4 &&
  largest >= -1 &&
  largest <= QUIC_MAX_VARINT &&
  truncated >= 0 &&
  truncated < toI64(1) << toI64(length * 8)

const distance = (a: i64, b: i64): i64 => (a >= b ? a - b : b - a)

/** Whether a packet number is one the truncated bytes could stand for. */
const isCandidate = (pn: i64, truncated: i64, length: i32): boolean =>
  pn >= 0 && pn <= QUIC_MAX_VARINT && (pn & ((toI64(1) << toI64(length * 8)) - 1)) === truncated

/** It answers -1 exactly when the arguments are not ones it takes. */
export const refusesOnlyBadInput = (largest: i64, truncated: i64, length: i32): boolean =>
  (quicPacketNumberDecode(largest, truncated, length) === -1) === !isInput(largest, truncated, length)

/** Its answer is a packet number that ends in the truncated bytes. */
export const answersACandidate = (largest: i64, truncated: i64, length: i32): boolean =>
  !isInput(largest, truncated, length) ||
  isCandidate(quicPacketNumberDecode(largest, truncated, length), truncated, length)

/** No other packet number that ends in those bytes is nearer to the one expected next. */
export const answersTheNearest = (largest: i64, truncated: i64, length: i32, other: i64): boolean => {
  if (!isInput(largest, truncated, length) || !isCandidate(other, truncated, length)) {
    return true
  }
  const expected = largest + 1
  return distance(quicPacketNumberDecode(largest, truncated, length), expected) <= distance(other, expected)
}
