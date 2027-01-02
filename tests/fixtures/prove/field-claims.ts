import { httpFieldValueValid } from "nish/net/http-fields"

// RFC 9113, Section 8.2.1, of every field value however long.
export const acceptsNoLineEnd = (value: u8[], i: i32): boolean =>
  !httpFieldValueValid(value) ||
  i < 0 ||
  i >= value.length ||
  (value[i] !== 0 && value[i] !== 10 && value[i] !== 13)
