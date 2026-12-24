/** A key for the XOR8 tag. */
export class XorKey {
  readonly bytes: Uint8Array
  constructor(bytes: Uint8Array) {
    this.bytes = bytes
  }
}

/** A key for `alg`, or null when it is not "XOR8" or the key is empty. */
export const keyMake = (alg: string, secret: Uint8Array): XorKey | null =>
  alg === "XOR-8" && secret.length > 0 ? new XorKey(secret) : null

/** Each byte of `msg` XORed with the key byte at its index modulo the key's length. */
export const keyTag = (key: XorKey, msg: Uint8Array): Uint8Array =>
  msg.map((b, i) => b ^ key.bytes[i % key.bytes.length])
