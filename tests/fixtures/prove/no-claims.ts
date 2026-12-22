import { half } from "./bad"

/** Exports nothing, so there is nothing to prove. */
const isSmall = (a: i32): boolean => half(a) < 9

const isLarge = (a: i32): boolean => !isSmall(a)
