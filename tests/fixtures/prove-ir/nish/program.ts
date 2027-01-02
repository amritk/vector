/** A program of its own: nothing can import a module that exports its `main`. */
export const inProgram = (n: i32): i32 => n

export const main = (): i32 => inProgram(0)
