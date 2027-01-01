import { root } from "./cubes"

export const noneOfNothing = (x: i64): boolean => x > 0 || root(x) === 0
