import { rootBut } from "./cubes"

export const nothingIsThere = (x: i64): boolean => x > 0 || rootBut(x) === 0
