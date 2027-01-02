/**
 * `prove/ir/textscan` — the words of LLVM's textual IR, one at a time. A scan
 * holds the word it is on; `irScanNext` moves it along. The end of a line is a
 * word of its own, because an instruction ends there.
 */

/** What sort of word a scan is on. */
export enum IrWord {
  /** A keyword, a type, a number or a label. */
  Word = "word",
  /** `%x`, a local or a named struct; the word is its name. */
  Local = "local",
  /** `@x`, a global or a function; the word is its name. */
  Global = "global",
  /** `!x`, metadata; the word is its name or number, or empty for `!{`. */
  Meta = "metadata",
  /** `#x`, an attribute group or a debug record; the word is what follows. */
  Hash = "group",
  /** `"…"`; the word is what is between the quotes, escapes as written. */
  Text = "string",
  /** `c"…"`; the word is what is between the quotes, escapes as written. */
  Bytes = "bytes",
  /** One character of punctuation. */
  Mark = "mark",
  /** The end of a line. */
  Line = "end of line",
  /** The end of the text. */
  End = "end of file",
}

/** A place in a module's text, and the word there. */
export class IrScan {
  /** What to call the file in a message. */
  path: string
  /** The text being read. */
  text: string
  /** Where the word the scan is on starts. */
  start: i32
  /** Where the next word is looked for. */
  at: i32
  /** The line the scan is on, from 1. */
  line: i32
  /** What sort of word the scan is on. */
  kind: IrWord
  /** The word, without the sign or the quotes its kind stands for. */
  word: string
  /** How many types and values the scan is inside of. */
  depth: i32

  /**
   * Makes a scan that is on no word yet: move it along before reading it.
   *
   * @param path what to call the file in a message
   * @param text the text to read
   * @param at where to start
   * @param line the line `at` is on, from 1
   */
  constructor(path: string, text: string, at: i32, line: i32) {
    this.path = path
    this.text = text
    this.start = at
    this.at = at
    this.line = line
    this.kind = IrWord.End
    this.word = ""
    this.depth = 0
  }
}

/** The byte at `at`, or -1 outside the text. */
const irScanByte = (text: string, at: i32): i32 => (at >= 0 && at < text.length ? text.charCodeAt(at) : -1)

/** Whether `c` can be part of a name, a type or a number. */
const irScanIsWord = (c: i32): boolean =>
  (c >= 97 && c <= 122) || (c >= 65 && c <= 90) || (c >= 48 && c <= 57) || c === 95 || c === 46 || c === 36 || c === 45

/** Whether `c` only keeps words apart. */
const irScanIsBlank = (c: i32): boolean => c === 32 || c === 9 || c === 13

/** Where the name or number that starts at `from` ends. */
const irScanWordEnd = (text: string, from: i32): i32 => {
  let at = from
  while (at >= 0 && at < text.length && irScanIsWord(text.charCodeAt(at))) {
    at++
  }
  return at
}

/** Puts the scan on the word from `from` to `to`, and past `after`. */
const irScanTake = (s: IrScan, kind: IrWord, from: i32, to: i32, after: i32): void => {
  s.kind = kind
  s.word = s.text.substring(from, to)
  s.at = after
}

/** Reads the quoted string whose opening quote is at `quote`. */
const irScanQuoted = (s: IrScan, kind: IrWord, quote: i32): void => {
  const from = quote < s.text.length ? quote + 1 : quote
  let to = from
  while (irScanByte(s.text, to) !== 34) {
    // An open quote is no word: the mark it leaves is refused where it stands.
    if (to < 0 || to >= s.text.length || irScanByte(s.text, to) === 10) {
      irScanTake(s, IrWord.Mark, quote, from, from)
      return
    }
    to++
  }
  irScanTake(s, kind, from, to, to < s.text.length ? to + 1 : to)
}

/** Reads what follows the sign at `sign`: a name, or a quoted one. */
const irScanSigned = (s: IrScan, kind: IrWord, sign: i32): void => {
  const from = sign < s.text.length ? sign + 1 : sign
  if (irScanByte(s.text, from) === 34 && kind !== IrWord.Meta) {
    irScanQuoted(s, kind, from)
    return
  }
  const to = irScanWordEnd(s.text, from)
  irScanTake(s, kind, from, to, to)
}

/**
 * Moves a scan to the next word, past spaces and comments.
 *
 * @param s the scan to move
 */
export const irScanNext = (s: IrScan): void => {
  const line = s.line
  if (s.kind === IrWord.Line && line < 2147483647) {
    s.line = line + 1
  }
  let at = s.at
  while (at >= 0 && at < s.text.length && irScanIsBlank(s.text.charCodeAt(at))) {
    at++
  }
  if (irScanByte(s.text, at) === 59) {
    at = irScanLineEnd(s.text, at)
  }
  const c = irScanByte(s.text, at)
  s.start = at
  if (at < 0 || at >= s.text.length) {
    irScanTake(s, IrWord.End, at, at, at)
    return
  }
  if (c === 10) {
    irScanTake(s, IrWord.Line, at, at, at + 1)
  } else if (c === 37) {
    irScanSigned(s, IrWord.Local, at)
  } else if (c === 64) {
    irScanSigned(s, IrWord.Global, at)
  } else if (c === 33) {
    irScanSigned(s, IrWord.Meta, at)
  } else if (c === 35) {
    irScanSigned(s, IrWord.Hash, at)
  } else if (c === 34) {
    irScanQuoted(s, IrWord.Text, at)
  } else if (c === 99 && irScanByte(s.text, at + 1) === 34) {
    irScanQuoted(s, IrWord.Bytes, at + 1)
  } else if (irScanIsWord(c)) {
    const to = irScanWordEnd(s.text, at)
    irScanTake(s, IrWord.Word, at, to, to)
  } else {
    irScanTake(s, IrWord.Mark, at, at + 1, at + 1)
  }
}

/**
 * Finds the end of the line a place is on.
 *
 * @param text the text
 * @param from a place in it
 * @returns where the line's newline is, or the text's length on its last line
 */
export const irScanLineEnd = (text: string, from: i32): i32 => {
  let at = from
  while (at >= 0 && at < text.length && text.charCodeAt(at) !== 10) {
    at++
  }
  return at
}

/**
 * Says whether a scan is on one character of punctuation.
 *
 * @param s the scan
 * @param mark the character
 * @returns whether the scan is on it
 */
export const irScanIs = (s: IrScan, mark: string): boolean => s.kind === IrWord.Mark && s.word === mark

/**
 * Says whether a scan is on one keyword.
 *
 * @param s the scan
 * @param word the keyword
 * @returns whether the scan is on it
 */
export const irScanIsKey = (s: IrScan, word: string): boolean => s.kind === IrWord.Word && s.word === word

/**
 * Says whether a scan is at the end of a line or of the text.
 *
 * @param s the scan
 * @returns whether nothing is left on the line
 */
export const irScanEnded = (s: IrScan): boolean => s.kind === IrWord.Line || s.kind === IrWord.End

/**
 * Writes the word a scan is on as a message shows it.
 *
 * @param s the scan
 * @returns the word as the text has it, in backquotes, or what ends the line
 */
export const irScanShow = (s: IrScan): string =>
  irScanEnded(s) ? `the ${String(s.kind)}` : `\`${s.text.substring(s.start, s.at)}\``

/**
 * Makes a refusal that names a file and a line of it.
 *
 * @param path the file
 * @param line the line, from 1
 * @param what what is refused, and why
 * @returns the message
 */
export const irScanRefusal = (path: string, line: i32, what: string): string => `${path}:${line}: UNSUPPORTED ${what}`

/**
 * Makes a refusal that names the file and the line a scan is on.
 *
 * @param s the scan
 * @param what what is refused, and why
 * @returns the message
 */
export const irScanRefuse = (s: IrScan, what: string): string => irScanRefusal(s.path, s.line, what)

/**
 * Moves a scan past one character of punctuation that must be there.
 *
 * @param s the scan to move
 * @param mark the character
 * @returns `Ok`, or `Err` naming what is there instead
 */
export const irScanExpect = (s: IrScan, mark: string): Result<boolean, string> => {
  if (!irScanIs(s, mark)) {
    return Err(irScanRefuse(s, `${irScanShow(s)} where \`${mark}\` belongs`))
  }
  irScanNext(s)
  return Ok(true)
}

/**
 * Moves a scan past one keyword that must be there.
 *
 * @param s the scan to move
 * @param word the keyword
 * @returns `Ok`, or `Err` naming what is there instead
 */
export const irScanExpectKey = (s: IrScan, word: string): Result<boolean, string> => {
  if (!irScanIsKey(s, word)) {
    return Err(irScanRefuse(s, `${irScanShow(s)} where \`${word}\` belongs`))
  }
  irScanNext(s)
  return Ok(true)
}

/**
 * Reads a name that must be there, and moves past it.
 *
 * @param s the scan to move
 * @param kind which sort of name: a local, a global or a string
 * @returns `Ok` with the name, or `Err` naming what is there instead
 */
export const irScanName = (s: IrScan, kind: IrWord): Result<string, string> => {
  if (s.kind !== kind || s.word === "") {
    return Err(irScanRefuse(s, `${irScanShow(s)} where a ${String(kind)} belongs`))
  }
  const name = s.word
  irScanNext(s)
  return Ok(name)
}

/**
 * Reads a whole number written in decimal digits.
 *
 * @param word the digits
 * @returns the number, or -1 when the word is not one or has more than 16
 *   digits
 */
export const irScanCount = (word: string): i64 => {
  let n: u64 = 0
  for (let i = 0; i < word.length; i++) {
    const c = word.charCodeAt(i)
    if (c < 48 || c > 57 || i >= 16) {
      return -1
    }
    n = n * 10 + toU64(c - 48)
  }
  return word.length > 0 ? toI64(n) : -1
}

/**
 * Reads a whole number that must be there and fit in an `i32`, and moves past
 * it: an alignment, an index, or the number of a group or a node.
 *
 * @param s the scan to move
 * @param kind what the number is written as: a word, or the name of a group or
 *   a node
 * @returns `Ok` with the number, or `Err` naming what is there instead
 */
export const irScanNumber = (s: IrScan, kind: IrWord): Result<i32, string> => {
  const n = irScanCount(s.word)
  if (n < 0 || n > 2147483647 || s.kind !== kind) {
    return Err(irScanRefuse(s, `${irScanShow(s)} where a number belongs`))
  }
  irScanNext(s)
  return Ok(toI32(n))
}

/**
 * Goes one type or value further in. Each is read by a call inside the last, so
 * that text nested without end would end vector and not the reading.
 *
 * @param s the scan, on the first word of what is inside
 * @returns `Ok`, or `Err` when it is deeper than any compiler writes
 */
export const irScanEnter = (s: IrScan): Result<boolean, string> => {
  const depth = s.depth
  if (depth >= 256) {
    return Err(irScanRefuse(s, "nesting deeper than 256"))
  }
  s.depth = depth + 1
  return Ok(true)
}
