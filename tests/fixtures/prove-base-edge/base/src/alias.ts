// `—é` stands before every declaration, so a place counted in bytes is not one counted in characters.
/** Whether it is one array: nothing here compares arrays, so it is refused. */
export const isOne = (a: u8[], b: u8[]): boolean => a === b

/** The messages change places. */
export const messages = (x: u32): u32 => {
  if (x === 1) {
    panic("one")
  }
  if (x === 2) {
    panic("two")
  }
  return x
}
