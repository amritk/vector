// Two functions that call each other: a proof that one is the same may not rest on the other.
export const isEven = (n: u32): boolean => {
  if (n === 0) {
    return true
  }
  return isOdd(n - 1)
}

export const isOdd = (n: u32): boolean => {
  if (n === 0) {
    return false
  }
  return isEven(n - 1)
}
