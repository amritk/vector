import { base64EncodedLength } from "nish/base64"
import { throughLink } from "./linked/folder/impl"

export const usesStd = (n: i32): i32 => base64EncodedLength(n)
export const usesLink = (n: i32): i32 => throughLink(n)
