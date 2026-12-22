/**
 * The limits nish's size functions document, proved exact: the answer is
 * right up to the largest input whose size fits an i32, and -1 past it.
 */

import { base64EncodedLength } from "nish/base64"
import { compressBound, deflateBound, fixedDeflateBound } from "nish/compress/deflate"
import { quicVarintSize } from "nish/net/quic-packet"

/** RFC 4648, Section 4: four characters for every three bytes or part of three. */
export const base64Length = (n: i32): boolean => {
  const size = ((toI64(n) + 2) / 3) * 4
  return base64EncodedLength(n) === (n < 0 || size > 2147483647 ? -1 : toI32(size))
}

export const deflateLimitIsTheLargest = (n: i32): boolean =>
  n < 0 || (deflateBound(n) === -1) === (toI64(n) + toI64(((n >> 16) + (n >> 14) + 2) * 5) + 8 > 2147483647)

export const compressLimitIsTheLargest = (n: i32): boolean =>
  (compressBound(n) === -1) === (n > 2146664726) && (n < 0 || n > 2146664726 || compressBound(n) >= n + 18)

export const fixedLimitIsTheLargest = (n: i32): boolean =>
  (fixedDeflateBound(n) === -1) === (toI64(n) + (toI64(n) >> 3) + 16 > 2147483647)

/** RFC 9000, Section 16: a value takes the shortest of the four lengths that holds it. */
export const varintIsShortest = (value: i64): boolean => {
  const size = quicVarintSize(value)
  if (value < 0 || value > 4611686018427387903) {
    return size === 0
  }
  const holds = value < toI64(1) << toI64(size * 8 - 2)
  const shorter = size > 1 && value < toI64(1) << toI64(size * 4 - 2)
  return holds && !shorter
}
