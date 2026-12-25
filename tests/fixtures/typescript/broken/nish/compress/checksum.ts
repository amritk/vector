// The CRC-32 and Adler-32 that zlib computes, written out from their
// definitions. A window arrives as a view of a larger buffer.

export const crc32 = (view: Uint8Array): bigint => {
  // The bug: the whole buffer, not the window.
  const buf = new Uint8Array(view.buffer)
  let crc = 0xffffffff
  for (const b of buf) {
    crc ^= b
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0)
  }
  return BigInt(~crc >>> 0)
}

export const adler32 = (buf: Uint8Array): bigint => BigInt(adler32Update(1, buf))

export const adler32Update = (adler: number, buf: Uint8Array): number => {
  let a = adler & 0xffff
  let b = adler >>> 16
  for (const x of buf) {
    a = (a + x) % 65521
    b = (b + a) % 65521
  }
  return ((b << 16) | a) >>> 0
}
