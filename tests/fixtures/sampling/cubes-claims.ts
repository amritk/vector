import { root, rootBut } from "./cubes"

export const noneOfNothing = (x: i64): boolean => x > 0 || root(x) === 0
export const nothingIsThere = (x: i64): boolean => x > 0 || rootBut(x) === 0
