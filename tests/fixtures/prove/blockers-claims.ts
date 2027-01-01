import { again, deep, everywhere, inside, once, passed, skipped, written } from "./blockers"

export const claimEverywhere = (xs: u8[], n: i32): boolean => everywhere(xs, n) >= 0

export const claimOnce = (n: i32): boolean => once(n) >= 0

export const claimInside = (n: i32): boolean => inside(n) >= 0

export const claimPassed = (n: i32): boolean => passed(n) >= 0

export const claimAgain = (xs: u8[], n: i32): boolean => again(xs, n) === 0

export const claimWritten = (xs: u8[], n: i32): boolean => written(xs, n) === n

export const claimSkipped = (n: i32): boolean => skipped(n) >= 0

export const claimDeep = (n: i32): boolean => deep(n) >= 0
