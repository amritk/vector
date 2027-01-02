/**
 * `spec/pr/langlex` — a Rust module's tokens, as far as the mutate and
 * exports gates need them. Comments, strings of every form (raw, byte, C) and
 * lifetimes are read whole, so nothing in one is ever code. It fails closed:
 * an unclosed string, comment or bracket, or a closer that does not match, is
 * an error naming the line.
 */

import { split } from "nish/text"
import { LEX_IDENT, LEX_NUMBER, LEX_PUNCT, LEX_STRING, LexToken } from "./lex"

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
  text: string
  pos: i32
  line: i32
  /** Whether the next token starts a line. */
  newline: boolean
  tokens: LexToken[]
  stack: LanglexOpen[]

  constructor(text: string) {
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

/** Reads a block comment, nested ones too. */
const langlexComment = (s: LanglexState): Result<boolean, string> => {
  const line = s.line
  langlexSkips(s, 2)
  let depth: u32 = 1
  while (s.pos < s.text.length) {
    if (langlexSees(s, "*/")) {
      langlexSkips(s, 2)
      depth = depth > 0 ? depth - 1 : 0
      if (depth === 0) {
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

/** The letters that may stand before a quote and make a string's prefix. */
const langlexPrefixes = (): string[] => ["b", "c", "r", "br", "cr"]

/** Reads the string whose quote is at the lexer's place, its prefix from `start`. */
const langlexQuoted = (s: LanglexState, start: i32): Result<boolean, string> => {
  const line = s.line
  langlexSkip(s)
  langlexString(s, '"', true, true).orReturn()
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

/** Reads a number: `1..2` and `1.max(2)` stop before the dot, and `1e-5` keeps its sign. */
const langlexNumber = (s: LanglexState): void => {
  const start = s.pos
  const line = s.line
  const text = s.text
  const last = s.tokens.length > 0 ? langlexIs(s.tokens, toI32(s.tokens.length) - 1, ".") : false
  if (last) {
    // A tuple's field: `t.0.1` is two of them.
    while (langlexDigit(langlexChar(text, s.pos))) {
      s.pos = langlexInc(s.pos)
    }
    langlexPush(s, LEX_NUMBER, start, line)
    return
  }
  const based = langlexChar(text, start) === 48 && langlexStart(langlexChar(text, langlexInc(start)))
  let dot = false
  // The first letter past the digits ends the mantissa: an exponent, a suffix or a unit.
  let letters = false
  while (s.pos < text.length) {
    const c = langlexChar(text, s.pos)
    const next = langlexChar(text, langlexInc(s.pos))
    if (c === 46) {
      if (dot || letters || based || next === 46 || langlexStart(next)) {
        break
      }
      dot = true
    } else if (langlexWord(c)) {
      const exponent = !based && !letters && (c === 101 || c === 69)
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

/** The punctuation of more than one character, longest first. */
const langlexPuncts = (): string[] =>
  split("<<= >>= ..= ... && || == != <= >= -> => :: += -= *= /= %= ^= &= |= << >> ..", " ")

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
  for (const p of langlexPuncts()) {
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
  if (langlexPrefixes().indexOf(word) >= 0) {
    if (word.endsWith("r") && (c === 34 || c === 35)) {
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
    } else if (c === 34) {
      return langlexQuoted(s, start)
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
  if (c === 10) {
    s.newline = true
    langlexSkip(s)
    return Ok(true)
  }
  if (c === 32 || c === 9 || c === 13 || c === 12) {
    langlexSkip(s)
    return Ok(true)
  }
  if (c === 47 && next === 47) {
    while (s.pos < s.text.length && langlexChar(s.text, s.pos) !== 10) {
      langlexSkip(s)
    }
    return Ok(true)
  }
  if (c === 47 && next === 42) {
    return langlexComment(s)
  }
  if (langlexStart(c)) {
    return langlexName(s)
  }
  if (langlexDigit(c)) {
    langlexNumber(s)
    return Ok(true)
  }
  if (c === 39) {
    return langlexTick(s, s.pos)
  }
  if (c === 34) {
    return langlexQuoted(s, s.pos)
  }
  return langlexPunct(s)
}

/**
 * Lexes a module.
 *
 * @param text the module
 * @returns its tokens, comments left out: `newline` marks the first on a
 *   line; or `Err` naming the line it cannot read
 */
export const langlexTokens = (text: string): Result<LexToken[], string> => {
  const s = new LanglexState(text)
  const mark = "\uFEFF"
  if (langlexSees(s, mark)) {
    s.pos = toI32(mark.length)
  }
  if (langlexSees(s, "#!") && !langlexSees(s, "#![")) {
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
