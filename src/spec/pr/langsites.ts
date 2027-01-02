/**
 * `spec/pr/langsites` — the mutants of a Rust module's changed
 * lines: mutate.ts's operators, found over langlex's tokens. Every change
 * stays on one line, so a mutant is one line replaced. Code that is not the
 * module's own to break (attributes, imports, strings, comments) has none.
 */

import { split, splitLines, trim } from "nish/text"
import { GitdiffFile, gitdiffTouches } from "./gitdiff"
import { langlexAt, langlexDec, langlexInc, langlexIs, langlexTokens } from "./langlex"
import { langscopeAny, langscopePast, langscopeReach, langscopeRustAttributes } from "./langscope"
import { LEX_IDENT, LEX_NUMBER, LEX_PUNCT, LexToken } from "./lex"
import { MutateMutant, MutateSites, mutateSitesOver } from "./mutate"
import { scopeLastLine } from "./scope"

/** What the walk over one module carries. */
class LangsitesState {
  toks: LexToken[]
  lines: string[]
  /** Where each line starts in the text. */
  starts: i32[]
  /** The bracket each token stands inside, or -1. */
  opens: i32[]
  changed: GitdiffFile
  mutants: MutateMutant[][]
  decides: boolean[]

  constructor(toks: LexToken[], lines: string[], starts: i32[], changed: GitdiffFile) {
    this.toks = toks
    this.lines = lines
    this.starts = starts
    this.changed = changed
    this.opens = []
    this.mutants = []
    this.decides = []
    for (let i = 0; i < lines.length; i++) {
      const none: MutateMutant[] = []
      this.mutants.push(none)
      this.decides.push(false)
    }
    const stack: i32[] = []
    for (let i: i32 = 0; i < toks.length; i++) {
      const t = toks[i]
      while (stack.length > 0 && stack.length > t.depth) {
        stack.pop()
      }
      const n = stack.length
      this.opens.push(n > 0 ? stack[n - 1] : -1)
      if (langscopeAny(toks, i, ["(", "[", "{"])) {
        stack.push(i)
      }
    }
  }
}

/** The bracket token `i` stands inside, or -1. */
const langsitesOpen = (s: LangsitesState, i: i32): i32 => (i >= 0 && i < s.opens.length ? s.opens[i] : -1)

/** The column, from 0, of a place in the text on line `line`. */
const langsitesCol = (s: LangsitesState, line: i32, at: i32): i32 => {
  const k = langlexDec(line)
  return k >= 0 && k < s.starts.length ? toI32(toI64(at) - toI64(s.starts[k])) : 0
}

/** Line `line`'s text. */
const langsitesLine = (s: LangsitesState, line: i32): string => {
  const k = langlexDec(line)
  return k >= 0 && k < s.lines.length ? s.lines[k] : ""
}

/** The last line token `i` covers. */
const langsitesLast = (s: LangsitesState, i: i32): i32 => scopeLastLine(langlexAt(s.toks, i)).unwrapOr(0)

/** Adds the mutant of token `at`'s line that has `by` in place of the text from `from` to `to`, two places on it. */
const langsitesPut = (
  s: LangsitesState,
  at: i32,
  op: string,
  variant: string,
  from: i32,
  to: i32,
  by: string,
): void => {
  const line = langlexAt(s.toks, at).line
  const k = langlexDec(line)
  if (k >= 0 && k < s.mutants.length && gitdiffTouches(s.changed, line)) {
    const text = langsitesLine(s, line)
    const col = langlexInc(langsitesCol(s, line, langlexAt(s.toks, at).start))
    const tail = text.substring(langsitesCol(s, line, to))
    const after = `${text.substring(0, langsitesCol(s, line, from))}${by}${tail}`
    s.mutants[k].push(new MutateMutant(line, col, op, variant, trim(after) === "" ? "" : after))
  }
}

/** Adds the mutant with token `i` replaced by `by`. */
const langsitesSwap = (s: LangsitesState, i: i32, op: string, by: string): void => {
  const t = langlexAt(s.toks, i)
  langsitesPut(s, i, op, "", t.start, t.end, by)
}

/** Notes that token `i`'s line decides something. */
const langsitesDecide = (s: LangsitesState, i: i32): void => {
  const k = langlexDec(langlexAt(s.toks, i).line)
  if (k >= 0 && k < s.decides.length) {
    s.decides[k] = true
  }
}

/** The words an operand follows, so no operator after one has a left side. */
const langsitesWords = (): string[] =>
  split("return break in if while match else move mut ref let as dyn impl where unsafe loop for const box", " ")

/** Whether token `i` ends an operand, so an operator after it is a binary one. */
const langsitesEnds = (s: LangsitesState, i: i32): boolean => {
  const t = langlexAt(s.toks, i)
  if (t.kind === LEX_PUNCT) {
    return langscopeAny(s.toks, i, [")", "]", "}", "?"])
  }
  return t.kind !== LEX_IDENT || langsitesWords().indexOf(t.text) < 0
}

/** Whether token `i` is an operator with an operand on each side. */
const langsitesBinary = (s: LangsitesState, i: i32): boolean => {
  const toks = s.toks
  const t = langlexAt(toks, i)
  const before = langlexDec(i)
  const after = langlexInc(i)
  if (!langsitesEnds(s, before) || langlexAt(toks, after).depth < 0) {
    return false
  }
  if (langscopeAny(toks, after, [",", ")", "]", "}", ";", "=", ":", ".", "=>", "where"])) {
    return false
  }
  if (t.newline && langlexIs(toks, before, "}")) {
    // A statement of its own: `*p = 1`, `-x`.
    return false
  }
  if (langscopeAny(toks, i, ["<", ">", "|", "&", "<<", ">>"])) {
    // A type's brackets, a closure's bars and a borrow are never spaced on both sides, as rustfmt writes them.
    return langlexAt(toks, before).end < t.start && t.end < langlexAt(toks, after).start
  }
  return true
}

/** Each operator, what it becomes and its kind, a space between. */
const langsitesSwaps = (): string[] => [
  "== != relational",
  "!= == relational",
  "< <= relational",
  "<= < relational",
  "> >= relational",
  ">= > relational",
  "&& || logical",
  "|| && logical",
  "+ - arithmetic",
  "- + arithmetic",
  "* / arithmetic",
  "/ * arithmetic",
  "% * arithmetic",
  "& | bitwise",
  "| & bitwise",
  "^ & bitwise",
  "<< >> bitwise",
  ">> << bitwise",
]

/** Mutates the binary operator at token `i`, if it is one. */
const langsitesOperator = (s: LangsitesState, i: i32): void => {
  const t = langlexAt(s.toks, i)
  if (t.kind !== LEX_PUNCT) {
    return
  }
  const swaps = langsitesSwaps()
  for (const swap of swaps) {
    const parts = split(swap, " ")
    if (parts.length === 3 && parts[0] === t.text) {
      const to = parts[1]
      const op = parts[2]
      if (langsitesBinary(s, i)) {
        langsitesSwap(s, i, op, to)
      }
      return
    }
  }
}

/** Mutates the decimal integer at token `i` by one each way, keeping its type suffix. */
const langsitesInt = (s: LangsitesState, i: i32): void => {
  const t = langlexAt(s.toks, i)
  let j = 0
  while (j < t.text.length && t.text.charCodeAt(j) >= 48 && t.text.charCodeAt(j) <= 57) {
    j++
  }
  const suffix = t.text.substring(j)
  const typed = " i8 i16 i32 i64 i128 isize u8 u16 u32 u64 u128 usize ".indexOf(` ${suffix} `) >= 0
  if (j === 0 || j > 9 || (j > 1 && t.text.startsWith("0")) || langlexIs(s.toks, langlexDec(i), ".")) {
    return
  }
  if (suffix !== "" && !typed) {
    return
  }
  const n = parseInt(t.text.substring(0, j))
  // At most nine digits: n is below 1e9, so n + 1 and n - 1 fit.
  if (n >= 0 && n < 1000000000) {
    langsitesPut(s, i, "int", "+1", t.start, t.end, `${n + 1}${suffix}`)
    langsitesPut(s, i, "int", "-1", t.start, t.end, `${n - 1}${suffix}`)
  }
}

/**
 * Makes the condition of tokens `[from, to)` false, for the
 * keyword at token `i`. One that runs on past its first line is joined to a
 * constant there, which drops its first operand when it is a disjunction.
 */
const langsitesForce = (s: LangsitesState, i: i32, op: string, from: i32, to: i32): void => {
  const last = langlexDec(to)
  if (to <= from || (langlexInc(from) === to && langlexIs(s.toks, from, "false"))) {
    return
  }
  langsitesDecide(s, i)
  const first = langlexAt(s.toks, from)
  if (first.line !== langlexAt(s.toks, i).line) {
    return
  }
  if (langsitesLast(s, last) !== first.line) {
    langsitesPut(s, i, op, "", first.start, first.start, "false && ")
    return
  }
  langsitesPut(s, i, op, "", first.start, langlexAt(s.toks, last).end, "false")
}

/** The first token from `i`, at its depth, that is one of `words`; the end, or a bracket that closes, stops it. */
const langsitesFind = (s: LangsitesState, i: i32, words: string[]): i32 => {
  const depth = langlexAt(s.toks, i).depth
  let k = i
  while (k < s.toks.length) {
    const t = langlexAt(s.toks, k)
    if (t.depth < depth) {
      return k
    }
    if (t.depth === depth && langscopeAny(s.toks, k, words)) {
      return k
    }
    k = langscopePast(s.toks, k)
  }
  return k
}

/** Mutates the condition of a Rust `if` or `while`: a plain one, a match guard's or an `if let`. */
const langsitesRustIf = (s: LangsitesState, i: i32): void => {
  const toks = s.toks
  const from = langlexInc(i)
  const op = langlexIs(toks, i, "while") ? "while-false" : "if-false"
  let end = langsitesFind(s, from, ["{", "=>"])
  while (langlexIs(toks, langlexDec(end), "unsafe")) {
    end = langsitesFind(s, langscopePast(toks, end), ["{", "=>"])
  }
  const bind = langsitesFind(s, from, ["let", "{", "=>"])
  if (!langlexIs(toks, bind, "let")) {
    langsitesForce(s, i, op, from, end)
    return
  }
  langsitesDecide(s, i)
  const eq = langsitesFind(s, from, ["=", "{", "&&"])
  const value = langlexInc(eq)
  const pattern = langlexInc(from)
  const line = langlexAt(toks, i).line
  const chained = langlexIs(toks, langsitesFind(s, from, ["{", "&&"]), "&&")
  if (chained) {
    // What the chain binds is used below it, so it stays.
    const at = langlexAt(toks, from)
    if (at.line === line) {
      langsitesPut(s, i, op, "", at.start, at.start, "false && ")
    }
    return
  }
  if (!langlexIs(toks, eq, "=") || langsitesLast(s, langlexDec(end)) !== line || value >= end) {
    return
  }
  const text = langsitesLine(s, line)
  const a = langlexAt(toks, pattern).start
  const b = langlexAt(toks, langlexDec(eq)).end
  const c = langlexAt(toks, value).start
  const d = langlexAt(toks, langlexDec(end)).end
  const left = text.substring(langsitesCol(s, line, a), langsitesCol(s, line, b))
  const right = text.substring(langsitesCol(s, line, c), langsitesCol(s, line, d))
  langsitesPut(s, i, op, "", a, d, `(${left}, true) = (${right}, false)`)
}

/** Whether Rust's `{` at token `b` opens statements: not a type's fields, a match's arms or a value's. */
const langsitesRustBlock = (s: LangsitesState, b: i32): boolean => {
  const toks = s.toks
  const depth = langlexAt(toks, b).depth
  const before = langlexDec(b)
  let looped = false
  let k = before
  while (k >= 0 && langlexAt(toks, k).depth >= depth) {
    if (langlexAt(toks, k).depth === depth) {
      if (langscopeAny(toks, k, [";", "=>", "}"])) {
        break
      }
      if (langscopeAny(toks, k, ["match", "struct", "enum", "union", "trait", "impl", "mod", "extern", "use"])) {
        return false
      }
      if (langscopeAny(toks, k, ["fn", "if", "while", "loop", "else", "unsafe", "async"])) {
        return true
      }
      looped = looped || langlexIs(toks, k, "for")
    }
    k = langlexDec(k)
  }
  const t = langlexAt(toks, before)
  const value = t.kind === LEX_IDENT || langscopeAny(toks, before, [">", "!"])
  return looped || !value
}

/** The text of tokens `[from, to)`, when they stand on one line. */
const langsitesText = (s: LangsitesState, from: i32, to: i32): string => {
  const a = langlexAt(s.toks, from)
  const last = langlexDec(to)
  if (to <= from || langsitesLast(s, last) !== a.line) {
    return ""
  }
  const text = langsitesLine(s, a.line)
  return text.substring(langsitesCol(s, a.line, a.start), langsitesCol(s, a.line, langlexAt(s.toks, last).end))
}

/** Whether an expression is a value that a default would leave as it is. */
const langsitesZero = (text: string): boolean => {
  const zeros: string[] = [
    "0",
    "false",
    "None",
    '""',
    "()",
    "String::new()",
    "Vec::new()",
    "vec![]",
    "Default::default()",
    "Ok(())",
    "Ok(0)",
    "Ok(false)",
    "Ok(None)",
  ]
  return zeros.indexOf(text) >= 0
}

/** The value a function that returned tokens `[from, to)` gives instead: its type's default, in `Ok` for a Result. */
const langsitesRustDefault = (s: LangsitesState, from: i32, to: i32): string => {
  const open = langlexInc(from)
  const result = langscopeAny(s.toks, from, ["Ok", "Err"]) && langlexIs(s.toks, open, "(")
  return result && langscopePast(s.toks, open) === to ? "Ok(Default::default())" : "Default::default()"
}

/** Adds the mutant with the one-line expression `[from, to)` replaced, for the statement at token `i`. */
const langsitesReturn = (s: LangsitesState, i: i32, op: string, from: i32, to: i32, by: string): void => {
  const text = langsitesText(s, from, to)
  if (text !== "" && text !== by && !langsitesZero(text)) {
    langsitesPut(s, i, op, "", langlexAt(s.toks, from).start, langlexAt(s.toks, langlexDec(to)).end, by)
  }
}

/** The mutant of a one-line Rust statement of tokens `[i, to)`: deleted, or a default value given. */
const langsitesRustLine = (s: LangsitesState, i: i32, to: i32): void => {
  const toks = s.toks
  const last = langlexDec(to)
  const next = langlexInc(i)
  const depth = langlexAt(toks, i).depth
  const headers =
    "let const static use fn struct enum union impl trait mod type macro_rules pub extern for while loop unsafe }"
  if (langscopeAny(toks, i, split(headers, " ")) || langlexAt(toks, last).depth !== depth) {
    return
  }
  const ended = langlexIs(toks, last, ";")
  const tail = !ended && langlexIs(toks, to, "}") && langlexAt(toks, to).depth < depth
  if (langlexIs(toks, i, "return") && next < last && (ended || tail)) {
    const end = ended ? last : to
    langsitesReturn(s, i, "return-default", next, end, langsitesRustDefault(s, next, end))
  } else if (ended && !langscopeAny(toks, i, ["if", "match"])) {
    langsitesPut(s, i, "delete-statement", "", langlexAt(toks, i).start, langlexAt(toks, last).end, "")
  } else if (tail && !langlexIs(toks, i, "return") && !langlexIs(toks, i, "unreachable")) {
    langsitesReturn(s, i, "return-default", i, to, langsitesRustDefault(s, i, to))
  }
}

/** The whole-line mutant of the line token `i` starts, when a statement starts there and ends with the line. */
const langsitesWhole = (s: LangsitesState, i: i32): void => {
  const toks = s.toks
  const line = langlexAt(toks, i).line
  const before = langlexDec(i)
  if (before >= 0 && langsitesLast(s, before) >= line) {
    return
  }
  let to = langlexInc(i)
  while (to < toks.length && langlexAt(toks, to).line === line) {
    to = langlexInc(to)
  }
  if (langsitesLast(s, langlexDec(to)) !== line) {
    return
  }
  const open = langsitesOpen(s, i)
  if (!langlexIs(toks, open, "{")) {
    return
  }
  if (
    langscopeAny(toks, before, ["{", ";", "}"]) &&
    !langscopeAny(toks, i, [".", "?", "&&", "||", "#"]) &&
    langsitesRustBlock(s, open)
  ) {
    langsitesRustLine(s, i, to)
  }
}

/** Finds the mutants at token `i`, and those of the line it starts. */
const langsitesToken = (s: LangsitesState, i: i32): void => {
  const toks = s.toks
  const t = langlexAt(toks, i)
  if (t.kind === LEX_NUMBER) {
    langsitesInt(s, i)
  } else if (langscopeAny(toks, i, ["if", "while"])) {
    langsitesRustIf(s, i)
  } else if (langlexIs(toks, i, "!") && !langlexIs(toks, langlexDec(i), "->")) {
    if (t.newline || !langsitesEnds(s, langlexDec(i))) {
      langsitesSwap(s, i, "drop-not", "")
    }
  }
  langsitesOperator(s, i)
}

/**
 * The mutants of the lines a change added to a Rust module,
 * inside the declarations the contract's functions reach.
 *
 * @param text the module
 * @param changed its changes since the base (gitdiffChanged)
 * @param roots the contract's functions, as the module spells them
 * @returns the mutants and the changed lines left out, or `Err` when the
 *   module cannot be lexed
 */
export const langsitesOf = (text: string, changed: GitdiffFile, roots: string[]): Result<MutateSites, string> => {
  const toks = langlexTokens(text).orReturn()
  const lines = splitLines(text)
  const starts: i32[] = [0]
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) === 10) {
      starts.push(langlexInc(i))
    }
  }
  const s = new LangsitesState(toks, lines, starts, changed)
  const n = toI32(toks.length)
  let i: i32 = 0
  while (i < n) {
    if (langlexIs(toks, i, "#")) {
      // One that opens no attribute is a macro's own.
      const past = langscopeRustAttributes(toks, i)
      i = past > i ? past : langlexInc(i)
      continue
    }
    langsitesToken(s, i)
    const next = langlexInc(i)
    if (langlexAt(toks, next).line !== langlexAt(toks, i).line) {
      // The line's whole-line mutant comes after those of its tokens.
      let first = i
      while (first > 0 && langlexAt(toks, langlexDec(first)).line === langlexAt(toks, i).line) {
        first = langlexDec(first)
      }
      langsitesWhole(s, first)
    }
    i = next
  }
  return Ok(mutateSitesOver(lines, s.mutants, s.decides, changed, langscopeReach(text, roots)))
}
