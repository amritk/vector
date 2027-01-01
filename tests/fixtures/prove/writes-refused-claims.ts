import { boxed, filled, grows, madeSecond, oneMade, putWord, stored, storedWord, twoMade } from "./writes-refused"

export const claimGrows = (xs: u8[], v: u8): boolean => grows(xs, v) > 0

export const claimWord = (v: i32): boolean => putWord(v) === v

export const claimTwoMade = (v: u8): boolean => !twoMade(v)

export const claimOneMade = (xs: u8[], own: boolean): boolean => oneMade(xs, own) === !own

export const claimMadeSecond = (xs: u8[], own: boolean): boolean => madeSecond(xs, own) === !own

export const claimFilled = (v: u8): boolean => filled(v) === v

export const claimStored = (v: u8): boolean => stored(v) === v

export const claimStoredWord = (v: i32): boolean => storedWord(v) === v

export const claimBoxed = (xs: u8[], v: u8): boolean => xs.length === 0 || boxed(xs, v) === v
