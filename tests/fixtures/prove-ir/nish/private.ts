const main = (n: i32): i32 => n ^ 3

/** Its module has a `main` that it does not export, so a program can import it. */
export const usesMain = (n: i32): i32 => main(n)
