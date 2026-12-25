import { sha256 } from "nish/crypto/sha256"

/** Broken: each update forgets the messages before it. */
export class Transcript {
  data: u8[]
  constructor() {
    this.data = []
  }
  /** Adds one message. */
  update(data: u8[]): void {
    this.data = data
  }
  /** The hash of the messages so far. */
  digest(): u8[] {
    return sha256(this.data)
  }
}
