/**
 * A string's `slice` makes nish load std/array.ts, which it then needs nothing
 * of, so `--emit-ast` lists that module and `--emit-checked` does not.
 */

export const tail = (text: string): string => text.slice(1)

export const lowest = (xs: readonly u8[]): u8 => (xs.length > 0 ? xs[0] : 0)
