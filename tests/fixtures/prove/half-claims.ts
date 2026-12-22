import { half } from "./bad"

export const halfIsSmaller = (a: i32): boolean => a < 0 || half(a) <= a
