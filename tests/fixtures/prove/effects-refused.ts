import { misuse } from "nish:panic"

/** What stands next to the forms in effects.ts, and has no model. */

/** Declared in named-twice.ts too. */
export enum Shade {
  Dark,
  Light,
}

/** Its members are strings. */
export enum Role {
  Admin = "admin",
  Guest = "guest",
}

/** A member written in hex. */
export enum Flag {
  None,
  High = 0x10,
}

export enum Turn {
  Left,
  Right,
}

export enum Hidden {
  Zero,
  One,
}

export const isLight = (shade: Shade): boolean => shade === Shade.Light

export const isAdmin = (role: Role): boolean => role === Role.Admin

export const isHigh = (flag: Flag): boolean => flag === Flag.High

export const isLeft = (turn: Turn.Left): boolean => turn === Turn.Left

/** The claims' file does not name its enum. */
export const hidden = (n: i32): Hidden => (n > 0 ? Hidden.One : Hidden.Zero)

export const seen = (at: Hidden): i32 => (at === Hidden.One ? 1 : 0)

const LONG: string = "a message with a name"

const check = (n: i32, what: string): void => {
  if (n < 0) {
    panic(what)
  }
}

export const namesIt = (n: i32): void => check(n, LONG)

export const spellsIt = (n: i32): void => {
  if (n < 0) {
    panic(`not ${n}`)
  }
}

export const picksIt = (n: i32): void => check(n, n < -5 ? "far" : "near")

export const measures = (what: string): i32 => what.length

export const compares = (what: string): boolean => what === "a"

export const keeps = (what: string): void => {
  const kept = what
  panic(kept)
}

export const misuses = (n: i32): void => {
  if (n < 0) {
    misuse("negative")
  }
}

export const trailing = (n: i32): i32 => Math.ctz32(n)

/** A local named `panic` is not nish's. */
export const shadowed = (n: i32): void => {
  const panic = (what: string): void => console.log(what)
  check(n, "n")
  panic("n")
}
