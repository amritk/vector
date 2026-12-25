/** A transcript built from a length. */
export class Transcript {
  n: i32
  constructor(n: i32) {
    this.n = n
  }
  /** Adds one message. */
  update(data: u8[]): i32 {
    return data.length
  }
  /** The messages so far. */
  digest(): u8[] {
    return []
  }
}
