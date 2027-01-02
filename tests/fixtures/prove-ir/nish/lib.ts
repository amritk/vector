export enum Mode {
  Keep,
  Last,
}

export const twice = (n: i32): i32 => n ^ (n << 1)

/** Shares its name with an enum of `calls.ts`, and has other members. */
enum Twin {
  Far = 77,
}

export const far = (t: Twin): boolean => t === Twin.Far
