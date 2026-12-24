/** The transcript with its hash under another name. */
export class Transcript {
  data: u8[]
  constructor() {
    this.data = []
  }
  /** Adds one message. */
  update(data: u8[]): void {
    this.data.push(...data)
  }
  /** The messages so far. */
  digests(): u8[] {
    return this.data
  }
}
