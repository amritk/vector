/**
 * `spec/pr/langexports` — what a Rust module exports, as gitdiffExports reads
 * it from a Nish one. Each export's body is the text of all its declarations:
 * a type's holds its `impl` blocks. What cannot be named (a re-export, a macro
 * that declares `pub` items) is an export with no name and a problem, so the
 * gate refuses it; test code beside the module is no export, nor part of one.
 */

import { GitdiffExport, gitdiffExports } from "./gitdiff"
import { langlexAt, langlexDec, langlexInc, langlexIs, langlexTokens } from "./langlex"
import { langscopeAny, langscopePast, langscopeRustAttributes, langscopeRustItem, langscopeSplit } from "./langscope"
import { LEX_IDENT, LEX_STRING, LexToken } from "./lex"
import { ScopeDecl } from "./scope"

/** One module being read: its text, tokens and declarations, and the exports found so far. */
class LangexportsState {
  /** The module. */
  text: string
  /** Its tokens. */
  toks: LexToken[]
  /** Its declarations (langscopeSplit). */
  decls: ScopeDecl[]
  /** The exports, in the order the module first declares each. */
  out: GitdiffExport[]

  constructor(text: string, toks: LexToken[], decls: ScopeDecl[]) {
    this.text = text
    this.toks = toks
    this.decls = decls
    this.out = []
  }
}

/** The text of tokens `[from, to)`, without the test code inside it. */
const langexportsText = (s: LangexportsState, from: i32, to: i32): string => {
  let at = langlexAt(s.toks, from).start
  let body = ""
  for (const d of s.decls) {
    if (d.excluded && d.from > from && d.to <= to) {
      const start = langlexAt(s.toks, d.from).start
      if (start >= at) {
        body = `${body}${s.text.substring(at, start)}`
        at = langlexAt(s.toks, langlexDec(d.to)).end
      }
    }
  }
  return `${body}${s.text.substring(at, langlexAt(s.toks, langlexDec(to)).end)}`
}

/** Adds an export, or its declaration's text to the export of that name. */
const langexportsAdd = (s: LangexportsState, name: string, at: i32, body: string): void => {
  for (const e of s.out) {
    if (e.name === name) {
      e.body = `${e.body}\n${body}`
      return
    }
  }
  s.out.push(new GitdiffExport(name, langlexAt(s.toks, at).line, body, ""))
}

/** Adds an export that cannot be named. */
const langexportsUnnamed = (s: LangexportsState, at: i32, body: string, problem: string): void => {
  s.out.push(new GitdiffExport("", langlexAt(s.toks, at).line, body, problem))
}

/** Whether tokens `[from, to)` hold the word `word`. */
const langexportsHolds = (toks: LexToken[], from: i32, to: i32, word: string): boolean => {
  for (let i = from; i < to; i++) {
    if (langlexIs(toks, i, word)) {
      return true
    }
  }
  return false
}

/** Whether `d` declares `name`. */
const langexportsNames = (d: ScopeDecl, name: string): boolean => d.names.indexOf(name) >= 0

/** The index of a Rust item's own keyword, past `unsafe`, `async`, `extern "C"` and the `const` of a `const fn`. */
const langexportsRustWord = (toks: LexToken[], i: i32): i32 => {
  let word = i
  const modifiers = ["unsafe", "async", "default", "safe", "auto"]
  let more = true
  while (more) {
    const next = langlexInc(word)
    more = false
    if (langscopeAny(toks, word, modifiers)) {
      word = next
      more = true
    } else if (langlexIs(toks, word, "extern") && langlexAt(toks, next).kind === LEX_STRING) {
      word = langlexInc(next)
      more = true
    } else if (langlexIs(toks, word, "extern") && langlexIs(toks, next, "fn")) {
      word = next
    } else if (langlexIs(toks, word, "const") && langscopeAny(toks, next, ["fn", "unsafe", "extern", "async"])) {
      word = next
      more = true
    }
  }
  return word
}

/** Whether the Rust item from token `at` (past its attributes) is `pub` to every crate, not `pub(crate)`. */
const langexportsRustPub = (toks: LexToken[], at: i32): boolean =>
  langlexIs(toks, at, "pub") && !langlexIs(toks, langlexInc(at), "(")

/** The name a Rust item with keyword `word` declares, or "" for `_` or an item with no name of its own. */
const langexportsRustName = (toks: LexToken[], word: i32): string => {
  const next = langlexInc(word)
  const at = langlexIs(toks, next, "mut") ? langlexInc(next) : next
  const t = langlexAt(toks, at)
  const items = ["fn", "struct", "enum", "union", "trait", "type", "mod", "const", "static"]
  return langscopeAny(toks, word, items) && t.kind === LEX_IDENT && t.text !== "_" ? t.text : ""
}

/** What a Rust module declares under `name`: 2 for a `pub` item, 1 for a private one, 0 for none. */
const langexportsRustLocal = (s: LangexportsState, name: string): i32 => {
  for (const d of s.decls) {
    const word = langexportsRustWord(s.toks, langscopeRustItem(s.toks, d.from))
    if (!d.excluded && langscopeAny(s.toks, word, ["struct", "enum", "union", "trait", "type"])) {
      if (langexportsRustName(s.toks, word) === name) {
        return langexportsRustPub(s.toks, langscopeRustAttributes(s.toks, d.from)) ? 2 : 1
      }
    }
  }
  return 0
}

/** The parts of an `impl` header: its trait's name, or "", its type's, and every name in it. */
class LangexportsImpl {
  /** The trait it implements, or "" for a type's own `impl`. */
  trait: string
  /** The type it is for. */
  self: string
  /** Every name in the header. */
  names: string[]

  constructor() {
    this.trait = ""
    this.self = ""
    this.names = []
  }
}

/** Reads the header of the `impl` at token `word`. */
const langexportsHeader = (toks: LexToken[], word: i32, to: i32): LangexportsImpl => {
  const h = new LangexportsImpl()
  let angle: i32 = 0
  let bounds = false
  let i = langlexInc(word)
  while (i < to && !(angle === 0 && langlexIs(toks, i, "{"))) {
    const t = langlexAt(toks, i)
    if (langlexIs(toks, i, "<")) {
      angle = langlexInc(angle)
    } else if (langlexIs(toks, i, ">")) {
      angle = langlexDec(angle)
    } else if (langlexIs(toks, i, ">>")) {
      angle = langlexDec(langlexDec(angle))
    } else if (angle === 0 && langlexIs(toks, i, "where")) {
      bounds = true
    } else if (angle === 0 && !bounds && langlexIs(toks, i, "for") && !langlexIs(toks, langlexInc(i), "<")) {
      h.trait = h.self
    } else if (t.kind === LEX_IDENT && !langscopeAny(toks, i, ["for", "dyn", "mut", "const"])) {
      h.names.push(t.text)
      if (angle === 0 && !bounds) {
        h.self = t.text
      }
    }
    i = langlexInc(i)
  }
  return h
}

/** Adds an `impl` to the exported type it is for, or else the exported trait or type its header names. */
const langexportsImpl = (s: LangexportsState, d: ScopeDecl, word: i32): void => {
  const h = langexportsHeader(s.toks, word, d.to)
  const body = langexportsText(s, d.from, d.to)
  const self = langexportsRustLocal(s, h.self)
  if (self === 1 || langexportsRustLocal(s, h.trait) === 1) {
    return
  }
  if (self === 2) {
    langexportsAdd(s, h.self, d.from, body)
    return
  }
  for (const name of h.names) {
    if (langexportsRustLocal(s, name) === 2) {
      langexportsAdd(s, name, d.from, body)
      return
    }
  }
  if (h.trait !== "" || langexportsHolds(s.toks, word, d.to, "pub")) {
    langexportsUnnamed(s, d.from, body, `an impl for ${h.self}, which another module declares`)
  }
}

/** Adds a macro call that declares `pub` items, by its own tokens or those of the module's macro it calls. */
const langexportsMacro = (s: LangexportsState, d: ScopeDecl, word: i32): void => {
  let bang = word
  while (bang < d.to && !langlexIs(s.toks, bang, "!")) {
    if (langlexAt(s.toks, bang).kind !== LEX_IDENT && !langlexIs(s.toks, bang, "::")) {
      return
    }
    bang = langlexInc(bang)
  }
  if (bang >= d.to) {
    return
  }
  const name = langlexAt(s.toks, langlexDec(bang)).text
  let body = langexportsText(s, d.from, d.to)
  let declares = langexportsHolds(s.toks, bang, d.to, "pub")
  for (const m of s.decls) {
    const at = langscopeRustItem(s.toks, m.from)
    if (langlexIs(s.toks, at, "macro_rules") && langexportsNames(m, name)) {
      declares = declares || langexportsHolds(s.toks, m.from, m.to, "pub")
      body = `${body}\n${langexportsText(s, m.from, m.to)}`
    }
  }
  if (declares) {
    langexportsUnnamed(s, d.from, body, `a call of ${name}! that declares pub items`)
  }
}

/** Reads a Rust module: its `pub` items, each type with its `impl` blocks. */
const langexportsRust = (s: LangexportsState): void => {
  for (const d of s.decls) {
    if (d.excluded) {
      continue
    }
    const at = langscopeRustAttributes(s.toks, d.from)
    const word = langexportsRustWord(s.toks, langscopeRustItem(s.toks, d.from))
    const body = langexportsText(s, d.from, d.to)
    if (langlexIs(s.toks, word, "macro_rules")) {
      if (langexportsHolds(s.toks, d.from, at, "macro_export")) {
        langexportsAdd(s, langlexAt(s.toks, langlexInc(langlexInc(word))).text, d.from, body)
      }
    } else if (langlexIs(s.toks, word, "impl")) {
      langexportsImpl(s, d, word)
    } else if (langlexIs(s.toks, at, "pub")) {
      if (!langexportsRustPub(s.toks, at)) {
        continue
      }
      const name = langexportsRustName(s.toks, word)
      if (name !== "") {
        langexportsAdd(s, name, d.from, body)
      } else if (langscopeAny(s.toks, word, ["use", "extern"])) {
        langexportsUnnamed(s, at, body, "a re-export from another module it cannot resolve")
      } else if (!langlexIs(s.toks, word, "const")) {
        langexportsUnnamed(s, at, body, "a pub item it cannot name")
      }
    } else {
      langexportsMacro(s, d, word)
    }
  }
}

/**
 * Every export of a module, in the order it first declares each.
 *
 * @param lang "nish" or "rust"
 * @param text the module, or "" for one that does not exist
 * @returns the exports; for a module that cannot be read, one with no name whose body is the whole text
 */
export const langexportsOf = (lang: string, text: string): GitdiffExport[] => {
  if (lang === "nish") {
    return gitdiffExports(text)
  }
  const lexed = langlexTokens(text)
  if (lexed.isErr()) {
    return [new GitdiffExport("", 1, text, `a module it cannot read: ${lexed.error}`)]
  }
  const decls = langscopeSplit(lexed.value)
  if (decls.isErr()) {
    return [new GitdiffExport("", 1, text, `a module it cannot read: ${decls.error}`)]
  }
  const s = new LangexportsState(text, lexed.value, decls.value)
  langexportsRust(s)
  return s.out
}
