import { Mode, Mode as How, twice } from "./lib"

type Same = How

export enum Kind {
  Low = -3,
  Mid = 4,
  High = 9,
}

export enum Dup {
  One = 1,
  Again = 1,
  Two = 2,
}

export enum Below {
  Far = -7,
  Near = -2,
}

enum Hidden {
  Only,
}

export enum Twin {
  Near = 1,
}

enum Name {
  A = "a",
}

/** Writes to its array, and says what was there. */
export const swapIn = (buf: u8[], at: i32, v: u8): u8 => {
  const old = buf[at]
  buf[at] = v
  return old
}

/** Writes through one parameter and reads through the other. */
export const copyPlus = (from: readonly u8[], to: u8[], other: i32[]): i32 => {
  for (let i = 0; i < from.length && i < to.length; i++) {
    to[i] = wrappingStep(from[i])
  }
  return from.length > 1 ? toI32(from[1]) : toI32(other.length)
}

const wrappingStep = (x: u8): u8 => toU8((toU32(x) + 1) & 255)

export const scalars = (a: i32, b: i64, c: u8, d: u16, e: u32, f: u64, g: boolean, h: integer<-2, 5>): u64 =>
  g ? f : toU64(a) ^ toU64(b) ^ toU64(c) ^ toU64(d) ^ toU64(e) ^ toU64(h)

export const same64 = (x: i64): i64 => x

export const not = (b: boolean): boolean => !b

export const nextKind = (k: Kind, ks: Kind[], mode: Mode): Kind => {
  const last = ks.length > 0 ? ks[0] : k
  for (let i = 0; i < ks.length; i++) {
    ks[i] = k
  }
  return mode === Mode.Keep ? k : last
}

export const fill = (a: i32[], b: u16[], c: u64[], d: boolean[], e: readonly integer<1, 9>[], f: Int32Array): void => {
  for (let i = 0; i < a.length; i++) a[i] = -2
  for (let i = 0; i < b.length; i++) b[i] = 258
  for (let i = 0; i < c.length; i++) c[i] = 72623859790382856
  for (let i = 0; i < d.length; i++) d[i] = !d[i]
  if (e.length > 0 && f.length > 0) f[0] = e[0]
}

export const grow = (xs: i32[]): void => {
  xs.push(7)
}

export const stop = (n: i32): i32 => {
  console.log("answer")
  if (n === 1) panic("told to")
  if (n === 2) process.exit(0)
  if (n === 3) process.exit(1)
  if (n === 4) return deep(n)
  while (n === 5) {}
  return twice(n)
}

const deep = (n: i32): i32 => (n === 0 ? 0 : deep(n ^ 8) ^ deep(n ^ 16))

export const text = (s: string): i32 => toI32(s.length)
export const real = (a: i32, x: f64): i32 => (x > 0 ? a : 0)
export const nested = (xss: u8[][]): i32 => toI32(xss.length)
export const maybe = (xs: u8[] | null): i32 => (xs === null ? 0 : 1)
export const named = (n: Name): i32 => (n === Name.A ? 1 : 0)
export const half = (x: i32): f64 => toF64(x) / 2
export const bytes = (n: u8): u8[] => [n]
export const hidden = (h: Hidden): i32 => (h === Hidden.Only ? 1 : 0)
export const any = <Kind>(ks: Kind[]): i32 => toI32(ks.length)
const secret = (x: i32): i32 => x
export const usesSecret = (x: i32): i32 => secret(x) ^ any([x])
export const usesKinds = (ks: Kind[]): i32 => any(ks)
export const twin = (t: Twin): i32 => (t === Twin.Near ? 1 : 0)
export const three = (a: u8[], b: u8[], c: readonly u8[]): u8 => {
  a[0] = 5
  b[1] = c[0]
  return c[1]
}
export const firstKind = (ks: Kind[]): Kind => ks[0]
export const noise = (): void => console.error("noise")
export const alias = (k: How, ks: Same[]): i32 => (k === How.Last ? toI32(ks.length) : -1)
export const stray = (n: i32): i32 => {
  console.log("\nanswer\n\n")
  return n
}
export const dup = (d: Dup, ds: Dup[]): Dup => (ds.length > 0 ? ds[0] : d)
export const below = (b: Below, bs: Below[]): Below => (bs.length > 0 ? bs[0] : b)
