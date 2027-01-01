/** A clause that runs into the next one, which nish refuses from 0.78 on. */
export const falls = (n: i32): i32 => {
  let sum = 0
  switch (n) {
    case 1:
      sum += 1
    case 2:
      sum += 2
      if (n === 1) break
    default:
      sum += 4
    case 3:
      sum += 8
  }
  return sum
}
