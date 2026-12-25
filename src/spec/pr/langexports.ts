/**
 * `spec/pr/langexports` — what a TypeScript, Python, Rust or Go module
 * exports, as gitdiffExports reads it from a Nish one. Each export's body is
 * the text of all its declarations: a Rust type's holds its `impl` blocks, a
 * Go type's its exported methods. What cannot be named (a re-export, a name
 * bound inside a block, a macro that declares `pub` items) is an export with
 * no name and a problem, so the gate refuses it; test code beside the module
 * is no export, nor part of one.
 */

import { GitdiffExport, gitdiffExports, gitdiffExportsTypescript } from "./gitdiff"
import { langlexAt, langlexDec, langlexInc, langlexIs, langlexTokens } from "./langlex"
import {
  langscopeAny,
  langscopeGoReceiver,
  langscopePast,
  langscopePythonTargets,
  langscopeRustAttributes,
  langscopeRustItem,
  langscopeSplit,
} from "./langscope"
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

/** The column token `i` starts at, from 0. */
const langexportsColumn = (s: LangexportsState, i: i32): i32 => {
  const end = langlexAt(s.toks, i).start
  let column: i32 = 0
  let k = langlexDec(end)
  while (k >= 0 && k < s.text.length && s.text.charCodeAt(k) !== 10) {
    column = langlexInc(column)
    k = langlexDec(k)
  }
  return column
}

/** Whether token `i` starts a logical line of a Python module. */
const langexportsLine = (toks: LexToken[], i: i32): boolean => {
  const t = langlexAt(toks, i)
  return i === 0 || (t.newline && t.depth === 0)
}

/** The index after the simple Python statement from token `i`: at a new line or past a `;`. */
const langexportsSimpleEnd = (toks: LexToken[], i: i32, to: i32): i32 => {
  let k = langlexInc(i)
  while (
    k < to &&
    !langexportsLine(toks, k) &&
    !(langlexAt(toks, k).depth === 0 && langlexIs(toks, langlexDec(k), ";"))
  ) {
    k = langlexInc(k)
  }
  return k
}

/** Whether a Python name is public without an `__all__`: it starts with no `_`. */
const langexportsPublic = (name: string): boolean => name.length > 0 && !name.startsWith("_")

/**
 * The names the statements of a top-level Python block bind in the module,
 * outside the functions and classes it declares. A loop's own variable is
 * left out: it is no declaration.
 */
const langexportsBlock = (s: LangexportsState, d: ScopeDecl): string[] => {
  const names: string[] = []
  let i = d.from
  while (i < d.to) {
    if (langscopeAny(s.toks, i, ["def", "class", "async", "@"])) {
      const column = langexportsColumn(s, i)
      let word = i
      while (langlexIs(s.toks, word, "@")) {
        word = langexportsSimpleEnd(s.toks, word, d.to)
      }
      word = langlexIs(s.toks, word, "async") ? langlexInc(word) : word
      if (langscopeAny(s.toks, word, ["def", "class"])) {
        names.push(langlexAt(s.toks, langlexInc(word)).text)
        i = langlexInc(word)
        while (i < d.to && !(langexportsLine(s.toks, i) && langexportsColumn(s, i) <= column)) {
          i = langlexInc(i)
        }
        continue
      }
    }
    const end = langexportsSimpleEnd(s.toks, i, d.to)
    const heads = ["if", "elif", "else", "try", "except", "finally", "for", "while", "with", "async", "match", "case"]
    let from = i
    if (langscopeAny(s.toks, i, heads) && !langlexIs(s.toks, langlexInc(i), "=")) {
      // What follows the header's `:` on its own line is a statement too.
      while (from < end && !(langlexAt(s.toks, from).depth === 0 && langlexIs(s.toks, from, ":"))) {
        from = langlexInc(from)
      }
      from = langlexInc(from)
    }
    if (from < end) {
      for (const name of langscopePythonTargets(s.toks, from, end)) {
        names.push(name)
      }
    }
    i = end
  }
  return names
}

/** The text of a plain Python string literal's value, or null for one that is prefixed or escapes. */
const langexportsLiteral = (t: LexToken): string | null => {
  const n = t.text.length
  if (t.kind !== LEX_STRING || n < 3 || t.text.indexOf("\\") >= 0 || t.text.startsWith('"""')) {
    return null
  }
  const quote = t.text.substring(0, 1)
  return (quote === '"' || quote === "'") && t.text.endsWith(quote) ? t.text.substring(1, n - 1) : null
}

/** The names a Python module's one literal `__all__` lists, or null when it has none or is built any other way. */
const langexportsAll = (s: LangexportsState): string[] | null => {
  let uses: i32 = 0
  for (const t of s.toks) {
    if (t.kind === LEX_IDENT && t.text === "__all__") {
      uses = langlexInc(uses)
    }
  }
  if (uses !== 1) {
    return null
  }
  for (const d of s.decls) {
    if (!langexportsNames(d, "__all__")) {
      continue
    }
    let i = d.from
    while (i < d.to && !(langlexAt(s.toks, i).depth === 0 && langlexIs(s.toks, i, "="))) {
      i = langlexInc(i)
    }
    const open = langlexInc(i)
    const close = langlexDec(langscopePast(s.toks, open))
    if (!langscopeAny(s.toks, open, ["[", "("]) || langlexInc(close) !== d.to) {
      return null
    }
    const names: string[] = []
    let wanted = true
    for (let k = langlexInc(open); k < close; k++) {
      if (langlexIs(s.toks, k, ",")) {
        wanted = true
        continue
      }
      const name = langexportsLiteral(langlexAt(s.toks, k))
      if (name === null || !wanted) {
        return null
      }
      wanted = false
      names.push(name)
    }
    return names
  }
  return null
}

/** The text of every import and block of a Python module that mentions `name`: what a change to it would edit. */
const langexportsMentions = (s: LangexportsState, name: string): string => {
  const n = toI32(s.toks.length)
  let body = ""
  let i: i32 = 0
  while (i < n) {
    let end = langexportsSimpleEnd(s.toks, i, n)
    for (const d of s.decls) {
      if (d.from === i) {
        end = d.to
      }
    }
    if (end > i && langexportsHolds(s.toks, i, end, name)) {
      body = `${body}${langexportsText(s, i, end)}\n`
    }
    i = end > i ? end : langlexInc(i)
  }
  return body
}

/** The re-exports among a Python module's imports: `from a import *`, and `X as X`, which marks one. */
const langexportsImports = (s: LangexportsState): void => {
  const n = toI32(s.toks.length)
  let i: i32 = 0
  while (i < n) {
    const end = langexportsSimpleEnd(s.toks, i, n)
    // Only a module's own import re-exports a name, never one inside a function.
    if (langscopeAny(s.toks, i, ["from", "import"]) && langexportsColumn(s, i) === 0) {
      let again = langlexIs(s.toks, langlexDec(end), "*")
      for (let k = i; k < end; k++) {
        const name = langlexAt(s.toks, langlexDec(k))
        again =
          again ||
          (langlexIs(s.toks, k, "as") && name.kind === LEX_IDENT && name.text === langlexAt(s.toks, langlexInc(k)).text)
      }
      if (again) {
        langexportsUnnamed(s, i, langexportsText(s, i, end), "a re-export from another module it cannot resolve")
      }
    }
    i = end > i ? end : langlexInc(i)
  }
}

/** Reads a Python module: the names its `__all__` lists, or else its top-level names that start with no `_`. */
const langexportsPython = (s: LangexportsState): void => {
  const all = langexportsAll(s)
  if (all !== null) {
    for (const d of s.decls) {
      for (const name of d.names) {
        if (all.indexOf(name) >= 0) {
          langexportsAdd(s, name, d.from, langexportsText(s, d.from, d.to))
        }
      }
    }
    for (const d of s.decls) {
      if (!langexportsNames(d, "__all__")) {
        continue
      }
      for (const name of all) {
        let declared = false
        for (const e of s.out) {
          declared = declared || e.name === name
        }
        if (!declared) {
          const body = `"${name}" in __all__`
          langexportsUnnamed(
            s,
            d.from,
            `${body}\n${langexportsMentions(s, name)}`,
            `__all__ lists ${name}, which no top-level statement of the module declares`,
          )
        }
      }
    }
    return
  }
  for (const d of s.decls) {
    if (d.excluded) {
      continue
    }
    for (const name of d.names) {
      if (langexportsPublic(name)) {
        langexportsAdd(s, name, d.from, langexportsText(s, d.from, d.to))
      }
    }
    if (d.names.length === 0 && langscopeAny(s.toks, d.from, ["if", "try", "for", "while", "with", "async", "match"])) {
      const names: string[] = []
      for (const name of langexportsBlock(s, d)) {
        if (langexportsPublic(name) && names.indexOf(name) < 0) {
          names.push(name)
        }
      }
      if (names.length > 0) {
        langexportsUnnamed(s, d.from, langexportsText(s, d.from, d.to), `a block that declares ${names.join(", ")}`)
      }
    }
  }
  langexportsImports(s)
  const uses = langexportsMentions(s, "__all__")
  if (uses.length > 0) {
    let at: i32 = 0
    while (at < s.toks.length && !langlexIs(s.toks, at, "__all__")) {
      at = langlexInc(at)
    }
    langexportsUnnamed(s, at, uses, "an __all__ that is not one literal list of names")
  }
}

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

/** Whether Go exports `name`: it starts with a capital; one past ASCII counts, since only Unicode's tables say. */
const langexportsCapital = (name: string): boolean => {
  const c = name.length > 0 ? name.charCodeAt(0) : 0
  return (c >= 0x41 && c <= 0x5a) || c >= 0x80
}

/** Reads a Go module: its capitalized names, each type with its exported methods. */
const langexportsGo = (s: LangexportsState): void => {
  for (const d of s.decls) {
    const body = langexportsText(s, d.from, d.to)
    const receiver = langlexIs(s.toks, d.from, "func") ? langscopeGoReceiver(s.toks, d.from) : ""
    if (receiver === "") {
      for (const name of d.names) {
        if (langexportsCapital(name)) {
          langexportsAdd(s, name, d.from, body)
        }
      }
      continue
    }
    const method = d.names.length > 1 ? d.names[1] : ""
    if (!langexportsCapital(receiver) || !langexportsCapital(method)) {
      continue
    }
    let local = false
    for (const t of s.decls) {
      local = local || (!langlexIs(s.toks, t.from, "func") && langexportsNames(t, receiver))
    }
    if (local) {
      langexportsAdd(s, receiver, d.from, body)
    } else {
      langexportsUnnamed(s, d.from, body, `a method of ${receiver}, which another file declares`)
    }
  }
}

/**
 * Every export of a module, in the order it first declares each.
 *
 * @param lang "nish", "typescript", "python", "rust" or "go"
 * @param text the module, or "" for one that does not exist
 * @returns the exports; for a module that cannot be read, one with no name whose body is the whole text
 */
export const langexportsOf = (lang: string, text: string): GitdiffExport[] => {
  if (lang === "nish") {
    return gitdiffExports(text)
  }
  if (lang === "typescript") {
    return gitdiffExportsTypescript(text)
  }
  const lexed = langlexTokens(lang, text)
  if (lexed.isErr()) {
    return [new GitdiffExport("", 1, text, `a module it cannot read: ${lexed.error}`)]
  }
  const decls = langscopeSplit(lang, lexed.value, text)
  if (decls.isErr()) {
    return [new GitdiffExport("", 1, text, `a module it cannot read: ${decls.error}`)]
  }
  const s = new LangexportsState(text, lexed.value, decls.value)
  if (lang === "python") {
    langexportsPython(s)
  } else if (lang === "rust") {
    langexportsRust(s)
  } else {
    langexportsGo(s)
  }
  return s.out
}
