// In head/ nish cannot parse it: what it declared is not REMOVED.
export const torn = (a: u32): u32 => a

export class Torn {
  get(): u32 {
    return 1
  }
}
