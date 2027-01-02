import { rootBut, rootWith, Sign } from "./cubes"

export const nothingIsThere = (x: i64): boolean => x > 0 || rootBut(x) === 0
export const onlyTheLength = (xs: readonly u8[]): boolean => rootWith(3, Sign.Plus, xs, 0) === toI64(xs.length)
