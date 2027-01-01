import { falls } from "./falls"

export const fallsAre = (n: i32): boolean => falls(n) === (n === 1 ? 3 : n === 2 ? 14 : n === 3 ? 8 : 12)

/** As if each clause ended where the next begins. */
export const fallsStops = (n: i32): boolean => n !== 2 || falls(n) === 2
