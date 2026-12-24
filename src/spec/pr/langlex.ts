/**
 * `spec/pr/langlex` — a Python, Rust or Go module's tokens, as far as the
 * mutate and exports gates need them. Comments, strings of every form (raw,
 * triple-quoted, byte, format) and Rust's lifetimes are read whole, so nothing in one is
 * ever code; the fields of a Python f-string are code, and lexed as it. It
 * fails closed: an unclosed string, comment or bracket, or a closer that
 * does not match, is an error naming the line.
 */

import { split } from "nish/text"
import { LEX_IDENT, LEX_NUMBER, LEX_PUNCT, LEX_STRING, LEX_TEMPLATE, LexToken } from "./lex"

/** An open bracket and the line it opened on. */
class LanglexOpen {
  ch: string
  line: i32

  constructor(ch: string, line: i32) {
    this.ch = ch
    this.line = line
  }
}

/** Where the lexer is. */
class LanglexState {
  lang: string
  text: string
  pos: i32
  line: i32
  /** Whether the next token starts a line; in Python, a logical line. */
  newline: boolean
  tokens: LexToken[]
  stack: LanglexOpen[]

  constructor(lang: string, text: string) {
    this.lang = lang
    this.text = text
    this.pos = 0
    this.line = 1
    this.newline = true
    this.tokens = []
    this.stack = []
  }
}

/**
 * The index after `i`, held at the largest an `i32` has.
 *
 * @param i an index
 * @returns `i + 1`
 */
export const langlexInc = (i: i32): i32 => (i < 2147483647 ? i + 1 : i)

/**
 * The index before `i`, held at -1.
 *
 * @param i an index
 * @returns `i - 1`, or -1 when `i` is 0 or less
 */
export const langlexDec = (i: i32): i32 => (i > 0 ? i - 1 : -1)

/**
 * The token at `i`.
 *
 * @param toks the tokens
 * @param i the index
 * @returns the token, or an empty one off either end, which no test matches
 */
export const langlexAt = (toks: LexToken[], i: i32): LexToken =>
  i >= 0 && i < toks.length ? toks[i] : new LexToken(LEX_PUNCT, "", 0, 0, 0, -1, false)

/**
 * Whether token `i` is the word `word`, or is the punctuation `word`, never a string that holds it.
 *
 * @param toks the tokens
 * @param i the index
 * @param word the text
 * @returns whether it is
 */
export const langlexIs = (toks: LexToken[], i: i32, word: string): boolean => {
  const t = langlexAt(toks, i)
  return (t.kind === LEX_IDENT || t.kind === LEX_PUNCT) && t.text === word
}

/** The character code at `i`, or -1 off either end. */
const langlexChar = (text: string, i: i32): i32 => (i >= 0 && i < text.length ? text.charCodeAt(i) : -1)

const langlexDigit = (c: i32): boolean => c >= 0x30 && c <= 0x39

/** Whether `c` starts a name: a letter, `_` or anything past ASCII. */
const langlexStart = (c: i32): boolean =>
  (c >= 0x41 && c <= 0x5a) || (c >= 0x61 && c <= 0x7a) || c === 0x5f || c >= 0x80

const langlexWord = (c: i32): boolean => langlexStart(c) || langlexDigit(c)

/** Moves over one character, counting a line break. */
const langlexSkip = (s: LanglexState): void => {
  if (langlexChar(s.text, s.pos) === 10) {
    s.line = langlexInc(s.line)
  }
  s.pos = langlexInc(s.pos)
}

/** Moves over `n` characters. */
const langlexSkips = (s: LanglexState, n: i32): void => {
  for (let i = 0; i < n; i++) {
    langlexSkip(s)
  }
}

/** Whether `word` stands at the lexer's place. */
const langlexSees = (s: LanglexState, word: string): boolean => {
  for (let i = 0; i < word.length; i++) {
    if (langlexChar(s.text, toI32(toI64(s.pos) + toI64(i))) !== word.charCodeAt(i)) {
      return false
    }
  }
  return true
}

/** Adds the token from `start`, on `line`, to the lexer's place. */
const langlexPush = (s: LanglexState, kind: i32, start: i32, line: i32): void => {
  const text = s.text.substring(start, s.pos)
  s.tokens.push(new LexToken(kind, text, start, s.pos, line, toI32(s.stack.length), s.newline))
  s.newline = false
}

/** Reads to the `close` that ends a string, over it; a backslash escapes the character after it when `escapes`. */
const langlexString = (s: LanglexState, close: string, escapes: boolean, lines: boolean): Result<boolean, string> => {
  const line = s.line
  while (s.pos < s.text.length) {
    if (langlexSees(s, close)) {
      langlexSkips(s, toI32(close.length))
      return Ok(true)
    }
    const c = langlexChar(s.text, s.pos)
    if (c === 10 && !lines) {
      return Err(`line ${line}: a string that never closes`)
    }
    if (c === 92 && escapes) {
      langlexSkip(s)
    }
    langlexSkip(s)
  }
  return Err(`line ${line}: a string that never closes`)
}

/** Reads a block comment, nested ones too in Rust. */
const langlexComment = (s: LanglexState): Result<boolean, string> => {
  const line = s.line
  langlexSkips(s, 2)
  let depth: u32 = 1
  while (s.pos < s.text.length) {
    if (langlexSees(s, "*/")) {
      langlexSkips(s, 2)
      depth = depth > 0 ? depth - 1 : 0
      if (depth === 0 || s.lang !== "rust") {
        return Ok(true)
      }
    } else if (langlexSees(s, "/*")) {
      langlexSkips(s, 2)
      depth = depth < 1000000 ? depth + 1 : depth
    } else {
      langlexSkip(s)
    }
  }
  return Err(`line ${line}: a comment that never closes`)
}

/** A string prefix in lower case: only the letters one may have. */
const langlexLower = (word: string): string => {
  const at = "RBUFT"
  let out = ""
  for (let i = 0; i < word.length; i++) {
    const c = word.substring(i, toI32(toI64(i) + 1))
    const k = at.indexOf(c)
    out = `${out}${k >= 0 && k < 5 ? "rbuft".substring(k, k + 1) : c}`
  }
  return out
}

/** Whether the letters `word` before a quote make a string's prefix in the language. */
const langlexPrefix = (lang: string, word: string): boolean => {
  const known: string[] =
    lang === "python"
      ? ["r", "b", "u", "f", "t", "br", "rb", "fr", "rf", "tr", "rt"]
      : lang === "rust"
        ? ["b", "c", "r", "br", "cr"]
        : []
  return known.indexOf(lang === "python" ? langlexLower(word) : word) >= 0
}

/**
 * Reads a Python f-string or t-string from inside its quotes: text as
 * LEX_TEMPLATE tokens, the code of each `{field}` as tokens of its own, one
 * bracket deeper. In a format spec, `close` is `}` and is left to the caller.
 */
const langlexFormat = (
  s: LanglexState,
  close: string,
  start: i32,
  line: i32,
  raw: boolean,
): Result<boolean, string> => {
  let from = start
  let at = line
  while (s.pos < s.text.length) {
    const spec = close === "}"
    if (langlexSees(s, close)) {
      if (!spec) {
        langlexSkips(s, toI32(close.length))
      }
      if (s.pos > from) {
        langlexPush(s, LEX_TEMPLATE, from, at)
      }
      return Ok(true)
    }
    const c = langlexChar(s.text, s.pos)
    const next = langlexChar(s.text, langlexInc(s.pos))
    if (c === 10 && close.length === 1 && !spec) {
      return Err(`line ${line}: a string that never closes`)
    }
    if (c === 92) {
      langlexSkip(s)
      if (next === 78 && !raw && langlexChar(s.text, langlexInc(s.pos)) === 123) {
        // \N{NAME}: a character by its name, not a field.
        langlexString(s, "}", false, false).orReturn()
      } else if (next !== 123 && next !== 125) {
        langlexSkip(s)
      }
      continue
    }
    if (c === 123 && next === 123 && !spec) {
      langlexSkips(s, 2)
      continue
    }
    if (c === 123) {
      if (s.pos > from) {
        langlexPush(s, LEX_TEMPLATE, from, at)
      }
      langlexField(s, raw).orReturn()
      from = s.pos
      at = s.line
      continue
    }
    langlexSkip(s)
  }
  return Err(`line ${line}: a string that never closes`)
}

/** Reads one `{field}` of a format string: its expression, then its conversion and format spec as text. */
const langlexField = (s: LanglexState, raw: boolean): Result<boolean, string> => {
  const line = s.line
  const open = s.pos
  langlexSkip(s)
  langlexPush(s, LEX_PUNCT, open, line)
  s.stack.push(new LanglexOpen("{", line))
  const depth = s.stack.length
  while (s.pos < s.text.length) {
    const c = langlexChar(s.text, s.pos)
    if (s.stack.length === depth) {
      if (c === 33 && langlexChar(s.text, langlexInc(s.pos)) !== 61) {
        const from = s.pos
        while (s.pos < s.text.length && !langlexSees(s, ":") && !langlexSees(s, "}")) {
          langlexSkip(s)
        }
        langlexPush(s, LEX_TEMPLATE, from, s.line)
        continue
      }
      if (c === 58) {
        const from = s.pos
        langlexSkip(s)
        langlexFormat(s, "}", from, s.line, raw).orReturn()
      }
    }
    if (c === 35) {
      return Err(`line ${s.line}: a comment inside a string's field`)
    }
    langlexStep(s).orReturn()
    if (s.stack.length < depth) {
      return Ok(true)
    }
  }
  return Err(`line ${line}: a string's field that never closes`)
}

/** Reads the string whose quote is at the lexer's place, its prefix from `start`. */
const langlexQuoted = (s: LanglexState, start: i32, prefix: string): Result<boolean, string> => {
  const line = s.line
  const quote = langlexSees(s, "'") ? "'" : langlexSees(s, "`") ? "`" : '"'
  if (s.lang === "python") {
    const triple = `${quote}${quote}${quote}`
    const close = langlexSees(s, triple) ? triple : quote
    langlexSkips(s, toI32(close.length))
    const kinds = langlexLower(prefix)
    if (kinds.indexOf("f") >= 0 || kinds.indexOf("t") >= 0) {
      return langlexFormat(s, close, start, line, kinds.indexOf("r") >= 0)
    }
    langlexString(s, close, true, close.length === 3).orReturn()
  } else {
    langlexSkip(s)
    langlexString(s, quote, quote !== "`", s.lang === "rust" || quote === "`").orReturn()
  }
  langlexPush(s, LEX_STRING, start, line)
  return Ok(true)
}

/** Reads Rust's `r"..."` or `r#"..."#` from its first `#` or quote; false when it is `r#name`. */
const langlexRaw = (s: LanglexState, start: i32): Result<boolean, string> => {
  const line = s.line
  let close = '"'
  let p = s.pos
  while (langlexChar(s.text, p) === 35) {
    close = `${close}#`
    p = langlexInc(p)
  }
  if (langlexChar(s.text, p) !== 34) {
    return Ok(false)
  }
  langlexSkips(s, toI32(close.length))
  langlexString(s, close, false, true).orReturn()
  langlexPush(s, LEX_STRING, start, line)
  return Ok(true)
}

/** Reads a number: `1..2` and `1.max(2)` stop before the dot in Rust, and `1e-5` keeps its sign. */
const langlexNumber = (s: LanglexState): void => {
  const start = s.pos
  const line = s.line
  const text = s.text
  const last = s.tokens.length > 0 ? langlexIs(s.tokens, toI32(s.tokens.length) - 1, ".") : false
  if (s.lang === "rust" && last) {
    // A tuple's field: `t.0.1` is two of them.
    while (langlexDigit(langlexChar(text, s.pos))) {
      s.pos = langlexInc(s.pos)
    }
    langlexPush(s, LEX_NUMBER, start, line)
    return
  }
  const x = langlexChar(text, langlexInc(start))
  const based = langlexChar(text, start) === 48 && langlexStart(x)
  const hex = based && (x === 120 || x === 88)
  let dot = false
  // The first letter past the digits ends the mantissa: an exponent, a suffix or a unit.
  let letters = false
  while (s.pos < text.length) {
    const c = langlexChar(text, s.pos)
    const next = langlexChar(text, langlexInc(s.pos))
    if (c === 46) {
      const stops = s.lang === "rust" && (next === 46 || langlexStart(next))
      if (dot || stops || (letters && !hex) || (based && !(hex && s.lang === "go"))) {
        break
      }
      dot = true
    } else if (langlexWord(c)) {
      const exponent = hex ? s.lang === "go" && (c === 112 || c === 80) : !based && !letters && (c === 101 || c === 69)
      letters = letters || (langlexStart(c) && c !== 95)
      if (exponent && (next === 43 || next === 45)) {
        s.pos = langlexInc(s.pos)
      }
    } else {
      break
    }
    s.pos = langlexInc(s.pos)
  }
  langlexPush(s, LEX_NUMBER, start, line)
}

/** Each language's punctuation of more than one character, longest first. */
const langlexPuncts = (lang: string): string[] =>
  split(
    lang === "python"
      ? "**= //= >>= <<= ... != == <= >= -> := += -= *= /= %= &= |= ^= @= ** // << >>"
      : lang === "rust"
        ? "<<= >>= ..= ... && || == != <= >= -> => :: += -= *= /= %= ^= &= |= << >> .."
        : "&^= <<= >>= ... && || <- ++ -- == != <= >= := += -= *= /= %= &= |= ^= << >> &^",
    " ",
  )

/** Reads a bracket, an operator or a separator. */
const langlexPunct = (s: LanglexState): Result<boolean, string> => {
  const start = s.pos
  const line = s.line
  const c = s.text.substring(start, langlexInc(start))
  if (c === "(" || c === "[" || c === "{") {
    langlexSkip(s)
    langlexPush(s, LEX_PUNCT, start, line)
    s.stack.push(new LanglexOpen(c, line))
    return Ok(true)
  }
  if (c === ")" || c === "]" || c === "}") {
    const n = s.stack.length
    if (n === 0) {
      return Err(`line ${line}: a \`${c}\` that closes nothing`)
    }
    const top = s.stack[n - 1]
    if (s.stack.length > 0) {
      s.stack.pop()
    }
    const want = top.ch === "(" ? ")" : top.ch === "[" ? "]" : "}"
    if (c !== want) {
      return Err(`line ${line}: a \`${c}\` that does not close the \`${top.ch}\` opened on line ${top.line}`)
    }
    langlexSkip(s)
    langlexPush(s, LEX_PUNCT, start, line)
    return Ok(true)
  }
  let n: i32 = 1
  for (const p of langlexPuncts(s.lang)) {
    if (langlexSees(s, p)) {
      n = toI32(p.length)
      break
    }
  }
  langlexSkips(s, n)
  langlexPush(s, LEX_PUNCT, start, line)
  return Ok(true)
}

/** Reads Rust's `'`: a lifetime or a label as punctuation, a character as a string. */
const langlexTick = (s: LanglexState, start: i32): Result<boolean, string> => {
  const line = s.line
  const at = langlexInc(s.pos)
  const c = langlexChar(s.text, at)
  let p = at
  while (langlexWord(langlexChar(s.text, p))) {
    p = langlexInc(p)
  }
  // `'a'` closes right after one character; past ASCII, a character may take several units.
  const short = langlexChar(s.text, langlexInc(at)) === 39 || (c >= 0x80 && langlexChar(s.text, p) === 39)
  if (langlexStart(c) && !short) {
    s.pos = p
    langlexPush(s, LEX_PUNCT, start, line)
    return Ok(true)
  }
  langlexSkip(s)
  langlexString(s, "'", true, false).orReturn()
  langlexPush(s, LEX_STRING, start, line)
  return Ok(true)
}

/** Reads a name, or the string whose prefix it is. */
const langlexName = (s: LanglexState): Result<boolean, string> => {
  const start = s.pos
  const line = s.line
  while (langlexWord(langlexChar(s.text, s.pos))) {
    s.pos = langlexInc(s.pos)
  }
  const word = s.text.substring(start, s.pos)
  const c = langlexChar(s.text, s.pos)
  if (langlexPrefix(s.lang, word)) {
    if (s.lang === "rust" && word.endsWith("r") && (c === 34 || c === 35)) {
      if (langlexRaw(s, start).orReturn()) {
        return Ok(true)
      }
      if (word === "r" && langlexStart(langlexChar(s.text, langlexInc(s.pos)))) {
        // `r#type` is the name `type`.
        const from = langlexInc(s.pos)
        s.pos = from
        while (langlexWord(langlexChar(s.text, s.pos))) {
          s.pos = langlexInc(s.pos)
        }
        const name = s.text.substring(from, s.pos)
        s.tokens.push(new LexToken(LEX_IDENT, name, start, s.pos, line, toI32(s.stack.length), s.newline))
        s.newline = false
        return Ok(true)
      }
    } else if (c === 34 || (c === 39 && s.lang === "python")) {
      return langlexQuoted(s, start, word)
    } else if (c === 39 && word === "b") {
      langlexSkip(s)
      langlexString(s, "'", true, false).orReturn()
      langlexPush(s, LEX_STRING, start, line)
      return Ok(true)
    }
  }
  langlexPush(s, LEX_IDENT, start, line)
  return Ok(true)
}

/** Reads one token, or the space or comment at the lexer's place. */
const langlexStep = (s: LanglexState): Result<boolean, string> => {
  const c = langlexChar(s.text, s.pos)
  const next = langlexChar(s.text, langlexInc(s.pos))
  const python = s.lang === "python"
  if (c === 10) {
    s.newline = s.newline || !python || s.stack.length === 0
    langlexSkip(s)
    return Ok(true)
  }
  if (c === 32 || c === 9 || c === 13 || c === 12) {
    langlexSkip(s)
    return Ok(true)
  }
  if (python && c === 92 && (next === 10 || next === 13)) {
    // A backslash joins the next line to this one.
    langlexSkips(s, next === 13 ? 3 : 2)
    return Ok(true)
  }
  if (python ? c === 35 : c === 47 && next === 47) {
    while (s.pos < s.text.length && langlexChar(s.text, s.pos) !== 10) {
      langlexSkip(s)
    }
    return Ok(true)
  }
  if (!python && c === 47 && next === 42) {
    return langlexComment(s)
  }
  if (langlexStart(c)) {
    return langlexName(s)
  }
  if (langlexDigit(c) || (c === 46 && langlexDigit(next) && s.lang !== "rust")) {
    langlexNumber(s)
    return Ok(true)
  }
  if (c === 39 && s.lang === "rust") {
    return langlexTick(s, s.pos)
  }
  if (c === 34 || c === 39 || (c === 96 && s.lang === "go")) {
    return langlexQuoted(s, s.pos, "")
  }
  return langlexPunct(s)
}

/**
 * Lexes a module.
 *
 * @param lang "python", "rust" or "go"
 * @param text the module
 * @returns its tokens, comments left out: `newline` marks the first on a
 *   line, which in Python is a logical line; or `Err` naming the line it
 *   cannot read
 */
export const langlexTokens = (lang: string, text: string): Result<LexToken[], string> => {
  const s = new LanglexState(lang, text)
  const mark = "\uFEFF"
  if (langlexSees(s, mark)) {
    s.pos = toI32(mark.length)
  }
  if (lang === "rust" && langlexSees(s, "#!") && !langlexSees(s, "#![")) {
    while (s.pos < text.length && langlexChar(text, s.pos) !== 10) {
      langlexSkip(s)
    }
  }
  while (s.pos < text.length) {
    langlexStep(s).orReturn()
  }
  const n = s.stack.length
  if (n === 0) {
    return Ok(s.tokens)
  }
  const open = s.stack[n - 1]
  return Err(`line ${open.line}: a \`${open.ch}\` that never closes`)
}
