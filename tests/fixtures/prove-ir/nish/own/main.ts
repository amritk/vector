import { base64EncodedLength } from "./std/base64"

export const own = (n: i32): i32 => base64EncodedLength(n)
