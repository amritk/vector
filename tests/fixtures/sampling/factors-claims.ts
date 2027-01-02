import { factors, settled, spins, Use } from "./factors"

export const noneOfOne = (b: u32): boolean => factors(1, b, 3, Use.Keep, false, []) === 3
export const noTurns = (b: u32): boolean => spins(0, 1, b) === 0
export const itself = (n: u32): boolean => settled(n) === n
