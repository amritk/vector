import { bitCount } from "./loops"

export const countsBits = (v: u32): boolean => bitCount(v) >= 0 && bitCount(v) <= 32
