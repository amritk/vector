import { quicVarintPut, quicVarintRead } from "nish/net/quic-packet"
import { headerLength, headerPut, headerShortCheck, headerWrongByte, varintNoCheck, varintWrongPrefix } from "./wire"

/** nish's own writer and reader, for a buffer of any length. */
export const varintRoundTrip = (buf: u8[], at: i32, value: i64, size: i32): boolean => {
  const end: i32 = quicVarintPut(buf, at, value, size)
  return end < 0 || quicVarintRead(buf, at, end) === value
}

export const headerRoundTrip = (out: u8[], at: i32, length: i32, kind: u8): boolean => {
  const end = headerPut(out, at, length, kind)
  return end < 0 || (headerLength(out, at) === length && out[end - 1] === kind)
}

export const headerWrongByteRoundTrip = (out: u8[], at: i32, length: i32): boolean =>
  headerWrongByte(out, at, length, 1) < 0 || headerLength(out, at) === length

export const headerShortCheckStaysInside = (out: u8[], at: i32, length: i32): boolean => {
  const end = headerShortCheck(out, at, length, 1)
  return end <= out.length
}

export const varintWrongPrefixRoundTrip = (out: u8[], at: i32, v: i64): boolean => {
  const end = varintWrongPrefix(out, at, v)
  return end < 0 || quicVarintRead(out, at, end) === v
}

export const varintNoCheckStaysInside = (out: u8[], at: i32, v: i64): boolean => varintNoCheck(out, at, v) <= out.length
