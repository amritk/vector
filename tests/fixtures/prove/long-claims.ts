import { countBytes } from "./bytes"

// Its loop takes a turn for each byte, so it needs as many turns as the bound.
export const countsThemAll = (xs: readonly u8[]): boolean => countBytes(xs) === xs.length
