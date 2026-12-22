/**
 * nish's two halves of QUIC packet numbers, together: the length its sender
 * picks (RFC 9000, Appendix A.2) is one its receiver decodes (Appendix A.3).
 */

import { QUIC_MAX_VARINT, quicPacketNumberDecode, quicPacketNumberLength } from "nish/net/quic-packet"

/**
 * For every packet sent with `acked` the largest acknowledged, a receiver
 * that has seen any `largest` from `acked` up to it recovers its number.
 */
export const receiverRecovers = (full: i64, acked: i64, largest: i64): boolean => {
  if (acked < -1 || full <= acked || full > QUIC_MAX_VARINT || largest < acked || largest >= full) {
    return true
  }
  const length = quicPacketNumberLength(full, acked)
  if (length === 0) {
    // More packets are in flight than four bytes can tell apart.
    return full - acked > 2147483648
  }
  const sent = full & ((toI64(1) << toI64(length * 8)) - 1)
  return quicPacketNumberDecode(largest, sent, length) === full
}
