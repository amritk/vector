// A module that declares its own `panic`: a call of it is an ordinary call,
// and the code after it runs.
const panic = (_what: string): void => {}

export const notesOnly = (n: i32): i32 => {
  if (n < 0) {
    panic("below zero")
  }
  return n
}
