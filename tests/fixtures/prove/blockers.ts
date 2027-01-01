/** Functions with several forms vector has no model of. */

class Box {
  n: i32

  constructor(n: i32) {
    this.n = n
  }
}

declare function outside(n: i32): i32

const atLeast = (what: string, n: i32, least: i32): void => {
  if (n < least) {
    panic(what)
  }
  if (n === 7) {
    panic(`${Math.ctz32(n)}`)
  }
}

/** Every path of it panics, and what follows the `panic` of a branch is listed. */
const never = (n: i32): i32 => {
  if (n > 0) {
    panic("more")
  }
  panic(Math.ctz32(n) > 3 ? "one" : "other")
}

/** A function that makes a message, which is refused where it is called and looked through. */
const named = (n: i32): string => `${n}`

/** Refused in a callee, in a clause, after a `panic`, after a return and after a loop. */
export const everywhere = (xs: u8[], n: i32): i32 => {
  atLeast(named(n), n, 1)
  atLeast("m", n, Math.ctz32(n))
  if (n > 100) {
    return n
  }
  let sum = 0
  switch (n) {
    case 1:
      xs[0] = toU8(Math.ctz32(n))
      break
    case 2: {
      panic("two")
    }
    case 3:
      return never(n)
    default:
      sum = outside(n)
  }
  for (let i = 0; i < n; i++) {
    if (i === 3) {
      continue
    }
    xs[i] = 1
  }
  return sum
}

/** One form refused, and the local it leaves without a value used in every way: one blocker. */
export const once = (n: i32): i32 => {
  const parts: i32[] = [n, n]
  let sum = parts[0]
  for (const p of parts) {
    sum += p
  }
  while (sum > n) {
    sum -= parts[1]
  }
  if (parts.length > 3) {
    sum = parts.length
  }
  return sum > 0 ? sum : half(sum + parts[0])
}

const half = (n: i32): i32 => n / 2

/** The object is refused with the type of its local; what it is made of is looked through. */
export const inside = (n: i32): i32 => {
  const box: Box = new Box(Math.ctz32(n))
  return box.n
}

/** Two arguments of types with no model, and a callee that has a blocker of its own. */
export const passed = (n: i32): i32 => scale(toF64(n), "n") + n

const scale = (by: f64, what: string): i32 => (by > 1.0 ? what.length : Math.ctz32(3))

/** A function that calls itself is walked once. */
export const again = (xs: u8[], n: i32): i32 => {
  xs[0] = 1
  return n <= 0 ? 0 : again(xs, n - 1)
}

/** What a write is to is not read, and what is inside it is looked through. */
export const written = (xs: u8[], n: i32): i32 => {
  made(n).n = 1
  xs[Math.ctz32(n)] = 1
  return n
}

const made = (n: i32): Box => new Box(n)

/** Nothing is said of a closure's body, nor of what a refused loop steps through. */
export const skipped = (n: i32): i32 => {
  const zeros = (m: i32): i32 => Math.ctz32(m)
  let sum = zeros(n)
  for (let p of [n, n]) {
    p = p + 1
    p++
    sum += p
  }
  for (let i = 0; i < n; i += Math.ctz32(n)) {
    sum += 1
  }
  return sum
}

/** Every function here calls the next one twice: a walk of each call would take a million. */
export const deep = (n: i32): i32 => deep19(n) + deep19(n)

const deep0 = (n: i32): i32 => Math.ctz32(n)
const deep1 = (n: i32): i32 => deep0(n) + deep0(n)
const deep2 = (n: i32): i32 => deep1(n) + deep1(n)
const deep3 = (n: i32): i32 => deep2(n) + deep2(n)
const deep4 = (n: i32): i32 => deep3(n) + deep3(n)
const deep5 = (n: i32): i32 => deep4(n) + deep4(n)
const deep6 = (n: i32): i32 => deep5(n) + deep5(n)
const deep7 = (n: i32): i32 => deep6(n) + deep6(n)
const deep8 = (n: i32): i32 => deep7(n) + deep7(n)
const deep9 = (n: i32): i32 => deep8(n) + deep8(n)
const deep10 = (n: i32): i32 => deep9(n) + deep9(n)
const deep11 = (n: i32): i32 => deep10(n) + deep10(n)
const deep12 = (n: i32): i32 => deep11(n) + deep11(n)
const deep13 = (n: i32): i32 => deep12(n) + deep12(n)
const deep14 = (n: i32): i32 => deep13(n) + deep13(n)
const deep15 = (n: i32): i32 => deep14(n) + deep14(n)
const deep16 = (n: i32): i32 => deep15(n) + deep15(n)
const deep17 = (n: i32): i32 => deep16(n) + deep16(n)
const deep18 = (n: i32): i32 => deep17(n) + deep17(n)
const deep19 = (n: i32): i32 => deep18(n) + deep18(n)
