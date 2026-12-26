import { sha256 } from "nish/crypto/sha256"

/** A transcript hash that keeps every message until it is read. */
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
    return sha256(this.data)
  }
}
