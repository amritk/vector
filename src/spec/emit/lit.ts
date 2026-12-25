/**
 * `spec/emit/lit` — contract values as Nish source text: integers at their
 * type, f64s, string literals, and the bytes a literal stands for.
 */

import { toHex, utf8Bytes } from "../../core/hex"
import { charsCodePointAt, charsIsControl, charsSequenceLength } from "../contract/chars"
import { contractF64Bits, contractF64Parse } from "../contract/f64"
import { LITERALS_REPEAT_INLINE, literalsByteLength, literalsRepeatText } from "../contract/literals"
import { Literal, LitKind, typesIsWords } from "../contract/types"
import { vocabCompareDecimal, vocabFitsInt } from "../contract/vocab"

/**
 * Why an emitted test skips an iterated vector marked slow, in every
 * language: `spec run` reads a skip with this reason as one left out on
 * purpose, not as a gap.
 */
export const EMIT_SLOW_SKIP: string = "slow: pass --slow to run"

/**
 * Nish's conversion into an integer type other than i32: `toI64`, `toU8`, ….
 *
 * @param t an integer type
 * @returns the conversion's name
 */
export const emitToInt = (t: string): string => {
  const upper = t.startsWith("i") ? "I" : "U"
  return `to${upper}${t.substring(1, t.length)}`
}

/** `s`, in parentheses when it starts with a minus. */
const emitNeg = (s: string): string => (s.startsWith("-") ? `(${s})` : s)

/** A decimal magnitude's value; the caller keeps it within u64. */
const emitParseU64 = (digits: string): u64 => {
  let m: u64 = toU64(0)
  for (let i = 0; i < digits.length; i++) {
    m = m * toU64(10) + toU64(toI32(digits.charCodeAt(i)) - 48)
  }
  return m
}

/**
 * The integer `text` as a Nish expression of type `ty`. A Nish numeric
 * literal is an i32 unless its context types it, and exact only up to 2^53,
 * so: an i32 is the literal; a value that fits i32 is converted; a larger one
 * is typed by a `toT(0) +` beside it; one past 2^53 is built as
 * hi * 2^32 + lo in u64, each part exact, and an i64 is that u64's two's
 * complement bits read back with toI64, so no signed step can overflow.
 *
 * @param text the value in decimal, within `ty`'s range
 * @param ty an integer type other than i8 and i16
 * @returns the expression
 */
export const emitIntLit = (text: string, ty: string): string => {
  if (ty === "i32") {
    return emitNeg(text)
  }
  const to = emitToInt(ty)
  if (vocabFitsInt(text, "i32")) {
    return `${to}(${text})`
  }
  const negative = text.startsWith("-")
  const mag = negative ? text.substring(1, text.length) : text
  if (vocabCompareDecimal(mag, "9007199254740992") <= 0) {
    return `(${to}(0) + ${emitNeg(text)})`
  }
  const m = emitParseU64(mag)
  if (ty === "i64") {
    // Signed arithmetic must be proven to fit, and hi * 2^32 + lo is not:
    // the value's two's complement bits are built in u64, which wraps, and
    // toI64 reads them back as they are.
    const bits: u64 = negative ? ~m + toU64(1) : m
    return `toI64(${emitIntLit(`${bits}`, "u64")})`
  }
  const q: u64 = m >> toU64(32)
  const low32: u64 = (toU64(1) << toU64(32)) - toU64(1)
  const r: u64 = m & low32
  return `(${emitIntLit(`${q}`, ty)} * 4294967296 + ${r})`
}

/** Whether 16 hex digits of binary64 bits are a NaN or an infinity. */
const emitBitsNonFinite = (bits: string): boolean => {
  const top = bits.substring(0, 3)
  return top === "7ff" || top === "fff"
}

/** 16 hex digits as the i64 with those bits, in decimal. */
const emitBitsDecimal = (bits: string): string => {
  let u: u64 = toU64(0)
  for (let i = 0; i < bits.length; i++) {
    const c = toI32(bits.charCodeAt(i))
    const d = c >= 97 ? c - 87 : c - 48
    u = (u << toU64(4)) | toU64(d)
  }
  if (u >> toU64(63) === toU64(0)) {
    return `${u}`
  }
  return `-${~u + toU64(1)}`
}

/**
 * Whether an f64 is finite, from its text or its bits.
 *
 * @param text the value's text
 * @param bits its binary64 bits as 16 hex digits, or null to read `text`
 * @returns false for a NaN or an infinity
 */
export const emitF64IsFinite = (text: string, bits: string | null): boolean =>
  !emitBitsNonFinite(bits ?? contractF64Bits(contractF64Parse(text)))

/**
 * An f64 as a Nish expression: the shortest decimal that reads back to the
 * same binary64, through `toF64` so its context is f64; -0, the infinities
 * and NaN, which no decimal literal spells, from their bits.
 *
 * @param text the value's text
 * @param bits its binary64 bits as 16 hex digits, or null to read `text`
 * @returns the expression
 */
export const emitF64Lit = (text: string, bits: string | null): string => {
  const b = bits ?? contractF64Bits(contractF64Parse(text))
  if (emitBitsNonFinite(b) || b === "8000000000000000") {
    return `bitsToF64(${emitIntLit(emitBitsDecimal(b), "i64")})`
  }
  const shown = `${contractF64Parse(text)}`
  const out: string[] = []
  let point = false
  for (let i = 0; i < shown.length; i++) {
    const ch = shown.substring(i, i + 1)
    if (ch === "." || ch === "e") {
      point = true
    }
    if (!(ch === "+" && i > 0 && shown.substring(i - 1, i) === "e")) {
      out.push(ch)
    }
  }
  if (!point) {
    out.push(".0")
  }
  return `toF64(${out.join("")})`
}

/** The low hex digit of `v`. */
const emitHexDigit = (v: i32): string => {
  const d = v & 15
  return "0123456789abcdef".substring(d, d + 1)
}

/**
 * Text as a Nish string literal: quotes, backslashes and control characters
 * escaped, everything else as written.
 *
 * @param s the text
 * @returns it in double quotes
 */
export const emitQuote = (s: string): string => {
  const out: string[] = ['"']
  // In u32, so the steps cannot overflow: each is 1 to 4 bytes, inside the text.
  let j: u32 = 0
  while (j < toU32(s.length)) {
    const cp = charsCodePointAt(s, toI32(j))
    const n = toU32(charsSequenceLength(s, toI32(j)))
    if (cp === 0x22 || cp === 0x5c) {
      out.push(`\\${s.substring(toI32(j), toI32(j + 1))}`)
    } else if (cp === 0x0a) {
      out.push("\\n")
    } else if (cp === 0x09) {
      out.push("\\t")
    } else if (cp === 0x0d) {
      out.push("\\r")
    } else if (cp < 0x20 || cp === 0x7f) {
      out.push(`\\u00${emitHexDigit(cp >> 4)}${emitHexDigit(cp & 15)}`)
    } else {
      out.push(s.substring(toI32(j), toI32(j + n)))
    }
    j += n
  }
  out.push('"')
  return out.join("")
}

/**
 * Text that stays inside a `//` or a doc comment: control characters and
 * line separators become spaces, and `*` `/` cannot close the comment.
 *
 * @param s the text
 * @returns it, safe in a comment
 */
export const emitCommentText = (s: string): string => {
  const out: string[] = []
  // The code point before this one: `*` is one byte, so this is the byte before.
  let prev = -1
  // In u32, so the steps cannot overflow: each is 1 to 4 bytes, inside the text.
  let j: u32 = 0
  while (j < toU32(s.length)) {
    const cp = charsCodePointAt(s, toI32(j))
    const n = toU32(charsSequenceLength(s, toI32(j)))
    if (charsIsControl(cp)) {
      out.push(" ")
    } else if (cp === 0x2f && prev === 0x2a) {
      out.push(" /")
    } else {
      out.push(s.substring(toI32(j), toI32(j + n)))
    }
    prev = cp
    j += n
  }
  return out.join("")
}

/**
 * A hex literal's run, once: its digits lowercased, spaces and other
 * separators dropped.
 *
 * @param lit a hex literal
 * @returns the hex digits of one run
 */
export const emitRunHex = (lit: Literal): string => {
  const digits: string[] = []
  for (let i = 0; i < lit.text.length; i++) {
    const c = toI32(lit.text.charCodeAt(i))
    if ((c >= 48 && c <= 57) || (c >= 97 && c <= 102)) {
      digits.push(lit.text.substring(i, i + 1))
    } else if (c >= 65 && c <= 70) {
      digits.push(emitHexDigit(c - 55))
    }
  }
  return digits.join("")
}

/**
 * Whether a literal is a repeated run longer than a test spells out: past
 * `LITERALS_REPEAT_INLINE` bytes, a test builds it at run time from the run
 * and its count, so a million-byte input is not two million hex digits of
 * source.
 *
 * @param lit a literal
 * @returns true for a hex run repeated past the inline size
 */
export const emitRepeatLong = (lit: Literal): boolean =>
  lit.kind === LitKind.Hex &&
  lit.repeat > 1 &&
  toI64(emitRunHex(lit).length >> 1) * toI64(lit.repeat) > toI64(LITERALS_REPEAT_INLINE)

/**
 * The bytes a bytes literal stands for, as lowercase hex: a hex literal
 * repeated, an ascii literal's characters, or a concat's parts in order.
 *
 * @param lit a hex, ascii, str or concat literal
 * @returns the hex digits, two per byte
 */
export const emitLiteralHex = (lit: Literal): string => {
  if (lit.kind === LitKind.Concat) {
    const parts: string[] = []
    for (const p of lit.parts) {
      parts.push(emitLiteralHex(p))
    }
    return parts.join("")
  }
  if (lit.kind !== LitKind.Hex) {
    return toHex(utf8Bytes(lit.text))
  }
  return literalsRepeatText(emitRunHex(lit), lit.repeat)
}

/** One piece of a bytes literal's hex: `hex` written `count` times over. */
export class EmitHexPiece {
  /** The piece's hex digits, once. */
  hex: string
  /** How many times the piece repeats: 1 for hex written out whole. */
  count: i32

  /**
   * A piece of hex.
   *
   * @param hex its digits, once
   * @param count how many times they repeat
   */
  constructor(hex: string, count: i32) {
    this.hex = hex
    this.count = count
  }
}

/** A literal's pieces, in order, appended to `out`: a long run as itself, anything else written out. */
const emitHexPiecesInto = (lit: Literal, out: EmitHexPiece[]): void => {
  if (lit.kind === LitKind.Concat) {
    for (const p of lit.parts) {
      emitHexPiecesInto(p, out)
    }
    return
  }
  if (emitRepeatLong(lit)) {
    out.push(new EmitHexPiece(emitRunHex(lit), lit.repeat))
    return
  }
  out.push(new EmitHexPiece(emitLiteralHex(lit), 1))
}

/**
 * A bytes literal's hex in pieces: each run longer than a test spells out
 * (`emitRepeatLong`), a concat's parts included, as its run and count, and
 * the hex between them written out, adjacent pieces merged.
 *
 * @param lit a hex, ascii, str or concat literal
 * @returns its pieces, in order, at least one
 */
export const emitHexPieces = (lit: Literal): EmitHexPiece[] => {
  const flat: EmitHexPiece[] = []
  emitHexPiecesInto(lit, flat)
  const out: EmitHexPiece[] = []
  let text: string[] = []
  for (const p of flat) {
    if (p.count === 1) {
      text.push(p.hex)
    } else {
      if (text.length > 0) {
        out.push(new EmitHexPiece(text.join(""), 1))
        text = []
      }
      out.push(p)
    }
  }
  if (text.length > 0 || out.length === 0) {
    out.push(new EmitHexPiece(text.join(""), 1))
  }
  return out
}

/**
 * Whether a bytes literal holds a run longer than a test spells out, in
 * itself or in one of a concat's parts.
 *
 * @param lit a literal
 * @returns true when a test builds some of its hex at run time
 */
export const emitHexLong = (lit: Literal): boolean => {
  for (const p of emitHexPieces(lit)) {
    if (p.count > 1) {
      return true
    }
  }
  return false
}

/**
 * A bytes literal's hex as a string expression in a test's language: hex
 * written out is a quoted string, a long run is `pre"run"mid` count `post`,
 * and the pieces are joined by `join`, so no run past
 * `LITERALS_REPEAT_INLINE` bytes is spelled out in the test.
 *
 * @param lit a hex, ascii, str or concat literal
 * @param pre what comes before a long run's quoted hex
 * @param mid what comes between the quoted hex and its count
 * @param post what comes after the count
 * @param join what joins two pieces
 * @returns the expression
 */
export const emitHexText = (lit: Literal, pre: string, mid: string, post: string, join: string): string => {
  const out: string[] = []
  for (const p of emitHexPieces(lit)) {
    out.push(p.count === 1 ? `"${p.hex}"` : `${pre}"${p.hex}"${mid}${p.count}${post}`)
  }
  return out.join(join)
}

/**
 * A word's hex digits: the word as the contract prints it, without its `0x`.
 *
 * @param w the word, lowercase and at its full width
 * @returns its digits
 */
export const emitWordDigits = (w: string): string => (w.startsWith("0x") ? w.substring(2, w.length) : w)

/**
 * A word-array literal's words as a target language's integer literals.
 *
 * @param lit the literal
 * @param post what follows each word's `0x` digits: a suffix such as `u64` or `n`, or nothing
 * @returns the literals, separated by `, `
 */
export const emitWordsList = (lit: Literal, post: string): string => {
  const words: string[] = []
  for (const w of lit.words) {
    words.push(`0x${emitWordDigits(w)}${post}`)
  }
  return words.join(", ")
}

/**
 * A word-array literal as every emitted test prints an array: each word at
 * its full width in hex, separated by a space, in brackets.
 *
 * @param lit the literal
 * @returns the text, such as `[00ff ffff]`
 */
export const emitWordsWant = (lit: Literal): string => {
  const words: string[] = []
  for (const w of lit.words) {
    words.push(emitWordDigits(w))
  }
  return `[${words.join(" ")}]`
}

/** The most bytes of an argument a failure message prints; a longer one is cut and its length given. */
const EMIT_SHOWN_BYTES: i32 = 64

/** A bytes literal as a message prints it: its hex, cut past `EMIT_SHOWN_BYTES` bytes, with how many there are. */
const emitShownBytes = (lit: Literal): string => {
  const max = EMIT_SHOWN_BYTES * 2
  let head = ""
  for (const p of emitHexPieces(lit)) {
    for (let i: i32 = 0; i < p.count && head.length <= max; i++) {
      head = `${head}${p.hex}`
    }
  }
  return head.length <= max ? `0x${head}` : `0x${head.substring(0, max)}... (${literalsByteLength(lit)} bytes)`
}

/**
 * A call's argument as a failure message prints it: bytes in hex, a long
 * value cut to its first bytes with its length, text quoted, words in
 * brackets, and anything else as the contract writes it.
 *
 * @param lit the argument's value
 * @returns its text, in no language's syntax
 */
export const emitShownArg = (lit: Literal): string => {
  if (lit.kind === LitKind.Null) {
    return "null"
  }
  if (lit.kind === LitKind.Bool) {
    return lit.flag ? "true" : "false"
  }
  if (lit.kind === LitKind.Str) {
    return emitQuote(lit.text)
  }
  if (typesIsWords(lit.kind)) {
    return emitWordsWant(lit)
  }
  if (lit.kind === LitKind.Hex || lit.kind === LitKind.Ascii || lit.kind === LitKind.Concat) {
    return emitShownBytes(lit)
  }
  return lit.text
}
