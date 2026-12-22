/** Functions the claims in bad-claims.ts are about. */

export const half = (a: i32): i32 => a / 2

export const next = (a: i32): i32 => a + 1

export const ratio = (a: i32, b: i32): i32 => a / b

export const total = (n: i32): i32 => {
  const parts: i32[] = [n, n]
  let sum = 0
  for (const p of parts) {
    sum += p
  }
  return sum
}

export const countdown = (n: i32): i32 => (n <= 0 ? 0 : countdown(n - 1))

export const scaled = (a: f64): f64 => a * 2.0
