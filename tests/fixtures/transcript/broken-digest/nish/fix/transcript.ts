import { sha256 } from "nish/crypto/sha256"

/** Broken: reading the hash forgets the messages it covers. */
export class Transcript {
  data: u8[]
  constructor() {
    this.data = []
  }
  /** Adds one message. */
  update(data: u8[]): void {
    for (const b of data) {
      this.data.push(b)
    }
  }
  /** The hash of the messages so far. */
  digest(): u8[] {
    const out = sha256(this.data)
    this.data = []
    return out
  }
}
