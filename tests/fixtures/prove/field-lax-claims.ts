import { fieldValueLax } from "./guessed"

// `acceptsNoLineEnd` of field-claims.ts, on a copy that lets CR through.
export const acceptsNoLineEnd = (value: u8[], i: i32): boolean =>
  !fieldValueLax(value) ||
  i < 0 ||
  i >= value.length ||
  (value[i] !== 0 && value[i] !== 10 && value[i] !== 13)
