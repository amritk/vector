/** A key for the XOR8 tag. */
export class XorKey {
  bytes: u8[]
  constructor(bytes: u8[]) {
    this.bytes = bytes
  }
}

/** The key's bytes for `alg`, not a key. */
export const keyMake = (alg: string, secret: u8[]): u8[] => (alg === "XOR8" ? secret : [])

/** Each byte of `msg` XORed with the key byte at its index modulo the key's length. */
export const keyTag = (key: XorKey, msg: u8[]): u8[] => {
  const out: u8[] = []
  const n = key.bytes.length
  for (let i = 0; i < msg.length; i++) {
    let k: u8 = 0
    if (n > 0) {
      k = key.bytes[i % n]
    }
    out.push(msg[i] ^ k)
  }
  return out
}
