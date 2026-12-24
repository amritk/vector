/**
 * `spec/pr/langscope` — a Python, Rust or Go module split into the top-level
 * declarations scopeMark marks. Where a construct's names cannot be read, the
 * split errs toward mutating more: code that names nothing always counts as
 * reached. Test code beside the module's own (Rust's `#[cfg(test)]`,
 * Python's `if __name__ == "__main__":`) is split out as excluded.
 */

import { langlexAt, langlexDec, langlexInc, langlexIs, langlexTokens } from "./langlex"
import { LEX_IDENT, LEX_NUMBER, LEX_PUNCT, LEX_STRING, LexToken } from "./lex"
import { ScopeDecl, ScopeModule, scopeLastLine, scopeMark } from "./scope"

/**
 * Whether token `i` is one of the words or punctuation `words`.
 *
 * @param toks the tokens
 * @param i the index
 * @param words the texts
 * @returns whether it is one, never for a string that holds it
 */
export const langscopeAny = (toks: LexToken[], i: i32, words: string[]): boolean => {
  for (const w of words) {
    if (langlexIs(toks, i, w)) {
      return true
    }
  }
  return false
}

/** The declaration of tokens `[from, to)`; its lines are those the tokens cover. */
const langscopeDecl = (toks: LexToken[], names: string[], from: i32, to: i32): Result<ScopeDecl, string> => {
  const first = langlexAt(toks, from).line
  const last = scopeLastLine(langlexAt(toks, langlexDec(to))).orReturn()
  return Ok(new ScopeDecl(names, first, last, from, to))
}

/**
 * The index after token `i`'s bracket closes, or after `i` when it opens none.
 *
 * @param toks the tokens
 * @param i an opening bracket
 * @returns the index after its closer
 */
export const langscopePast = (toks: LexToken[], i: i32): i32 => {
  if (!langscopeAny(toks, i, ["(", "[", "{"])) {
    return langlexInc(i)
  }
  const depth = langlexAt(toks, i).depth
  let k = langlexInc(i)
  while (k < toks.length && langlexAt(toks, k).depth > depth) {
    k = langlexInc(k)
  }
  return langlexInc(k)
}

/** Whether token `i` starts a line at its very first column. */
const langscopeFlush = (toks: LexToken[], i: i32, text: string): boolean => {
  const t = langlexAt(toks, i)
  if (!t.newline || t.depth !== 0) {
    return false
  }
  return i === 0 || t.start === 0 || text.substring(0, t.start).endsWith("\n")
}

/**
 * The names an assignment binds.
 *
 * @param toks a Python module's tokens
 * @param from the statement's first token
 * @param to the index after its last
 * @returns the names, or none when a target is not a plain name or nothing is assigned
 */
export const langscopePythonTargets = (toks: LexToken[], from: i32, to: i32): string[] => {
  const names: string[] = []
  let end = -1
  const assigns = ["=", "+=", "-=", "*=", "/=", "//=", "%=", "**=", ">>=", "<<=", "&=", "^=", "|=", "@="]
  for (let i = from; i < to; i++) {
    if (langlexAt(toks, i).depth === 0 && langscopeAny(toks, i, assigns)) {
      end = i
    } else if (end < 0 && langlexAt(toks, i).depth === 0 && langlexIs(toks, i, ":")) {
      // `NAME: T = value`, or a bare annotation.
      return i === langlexInc(from) && langlexAt(toks, from).kind === LEX_IDENT ? [langlexAt(toks, from).text] : []
    }
  }
  for (let i = from; i < end; i++) {
    const t = langlexAt(toks, i)
    if (t.kind === LEX_IDENT) {
      names.push(t.text)
    } else if (!langscopeAny(toks, i, [",", "=", "(", ")", "[", "]", "*"]) || langscopeIndexes(toks, i, from)) {
      const none: string[] = []
      return none
    }
  }
  return names
}

/** Whether the bracket at `i` calls or indexes the name before it, rather than grouping targets. */
const langscopeIndexes = (toks: LexToken[], i: i32, from: i32): boolean =>
  i > from && langscopeAny(toks, i, ["(", "["]) && langlexAt(toks, langlexDec(i)).kind === LEX_IDENT

/** Whether tokens from `i` are the test `if __name__ == "__main__":`, whose block never runs on import. */
const langscopePythonMain = (toks: LexToken[], i: i32): boolean => {
  const name = langlexInc(i)
  const eq = langlexInc(name)
  const main = langlexInc(eq)
  const text = langlexAt(toks, main).text
  return (
    langlexIs(toks, i, "if") &&
    langlexIs(toks, name, "__name__") &&
    langlexIs(toks, eq, "==") &&
    (text === '"__main__"' || text === "'__main__'") &&
    langlexIs(toks, langlexInc(main), ":")
  )
}

/** Whether tokens from `i` start a compound statement, whose block a `;` never ends; `match = 1` assigns a name. */
const langscopePythonCompound = (toks: LexToken[], i: i32): boolean =>
  langscopeAny(toks, i, ["@", "def", "class", "async", "if", "for", "while", "try", "with"]) ||
  (langlexIs(toks, i, "match") && !langscopeAny(toks, langlexInc(i), ["=", ":", ",", "."]))

/** The top-level statement of Python tokens `[from, to)`, or null for an import, which declares no code. */
const langscopePythonStatement = (toks: LexToken[], from: i32, to: i32, out: ScopeDecl[]): Result<boolean, string> => {
  if (langscopeAny(toks, from, ["import", "from"])) {
    return Ok(false)
  }
  let i = from
  while (langlexIs(toks, i, "@")) {
    i = langlexInc(i)
    while (i < to && !langlexAt(toks, i).newline) {
      i = langlexInc(i)
    }
  }
  if (langlexIs(toks, i, "async")) {
    i = langlexInc(i)
  }
  const name = langlexAt(toks, langlexInc(i))
  // `type` is a word like any other unless a name follows it.
  if (langscopeAny(toks, i, ["def", "class", "type"]) && name.kind === LEX_IDENT) {
    out.push(langscopeDecl(toks, [name.text], from, to).orReturn())
    return Ok(true)
  }
  if (langscopePythonMain(toks, i)) {
    // An `else:` on the block would run on import, so only a lone block is excluded.
    let lone = true
    for (let k = langlexInc(i); k < to; k++) {
      lone = lone && !(langscopeAny(toks, k, ["else", "elif"]) && langlexAt(toks, k).newline)
    }
    const d = langscopeDecl(toks, [], from, to).orReturn()
    d.excluded = lone
    out.push(d)
    return Ok(true)
  }
  const none: string[] = []
  const names = langscopePythonCompound(toks, i) ? none : langscopePythonTargets(toks, i, to)
  out.push(langscopeDecl(toks, names, from, to).orReturn())
  return Ok(true)
}

/** Splits a Python module at each statement that starts at the first column, or after a `;` there. */
const langscopePython = (toks: LexToken[], text: string): Result<ScopeDecl[], string> => {
  const out: ScopeDecl[] = []
  const n = toI32(toks.length)
  let from: i32 = 0
  while (from < n) {
    // A decorator's own lines, and what it decorates, are one statement.
    let decorated = langlexIs(toks, from, "@")
    const compound = langscopePythonCompound(toks, from)
    let to = langlexInc(from)
    let next = to
    while (to < n) {
      if (langscopeFlush(toks, to, text)) {
        if (decorated) {
          decorated = langlexIs(toks, to, "@")
        } else if (!langscopeAny(toks, to, ["else", "elif", "except", "finally"])) {
          next = to
          break
        }
      } else if (!compound && langlexAt(toks, to).depth === 0 && langlexIs(toks, to, ";")) {
        next = langlexInc(to)
        break
      }
      to = langlexInc(to)
      next = to
    }
    langscopePythonStatement(toks, from, to, out).orReturn()
    from = next
  }
  return Ok(out)
}

/**
 * Whether a line break after token `i` ends a Go statement, as the lexer's
 * automatic semicolon does.
 *
 * @param toks a Go module's tokens
 * @param i the last token of a line
 * @returns whether a statement ends there
 */
export const langscopeGoEnds = (toks: LexToken[], i: i32): boolean => {
  const t = langlexAt(toks, i)
  if (t.kind === LEX_PUNCT) {
    return langscopeAny(toks, i, [")", "]", "}", "++", "--", ";"])
  }
  const open =
    "break case chan const continue default defer else for func go goto if import interface map package range select struct switch type var"
  return (
    t.kind === LEX_NUMBER ||
    t.kind === LEX_STRING ||
    langscopeAny(toks, i, ["break", "continue"]) ||
    ` ${open} `.indexOf(` ${t.text} `) < 0
  )
}

/** Whether a Go statement or spec starts at token `i`: after a `;`, or on a new line after one that ended. */
const langscopeGoStarts = (toks: LexToken[], i: i32): boolean => {
  const before = langlexDec(i)
  return before < 0 || langlexIs(toks, before, ";") || (langlexAt(toks, i).newline && langscopeGoEnds(toks, before))
}

/** The names of a Go spec from token `i`: `a, b T = ...`, or a type's one. A `_` names nothing. */
const langscopeGoNames = (toks: LexToken[], i: i32, to: i32): string[] => {
  const names: string[] = []
  let k = i
  while (k < to && langlexAt(toks, k).kind === LEX_IDENT) {
    if (langlexAt(toks, k).text !== "_") {
      names.push(langlexAt(toks, k).text)
    }
    k = langlexInc(k)
    if (!langlexIs(toks, k, ",")) {
      break
    }
    k = langlexInc(k)
  }
  return names
}

/** The specs of a Go `const (...)`, `var (...)` or `type (...)` group, each its own declaration. */
const langscopeGoGroup = (toks: LexToken[], from: i32, to: i32, out: ScopeDecl[]): Result<boolean, string> => {
  const starts: i32[] = []
  const inner = langlexInc(langlexInc(from))
  const close = langlexDec(langscopePast(toks, langlexInc(from)))
  for (let i = inner; i < close; i++) {
    if (langlexAt(toks, i).depth === 1 && !langlexIs(toks, i, ";") && (i === inner || langscopeGoStarts(toks, i))) {
      starts.push(i)
    }
  }
  // A const spec with no value repeats the one above it, and `iota` counts them, so such a group is one declaration.
  let counts = false
  const all: string[] = []
  for (let s = 0; s < starts.length; s++) {
    const at = starts[s]
    const end = s + 1 < starts.length ? starts[s + 1] : close
    let valued = false
    for (let i = at; i < end; i++) {
      valued = valued || langlexIs(toks, i, "=")
      counts = counts || langlexIs(toks, i, "iota")
    }
    counts = counts || (langlexIs(toks, from, "const") && !valued)
    for (const name of langscopeGoNames(toks, at, end)) {
      all.push(name)
    }
  }
  if (counts) {
    out.push(langscopeDecl(toks, all, from, to).orReturn())
    return Ok(true)
  }
  for (let s = 0; s < starts.length; s++) {
    const at = starts[s]
    const end = s + 1 < starts.length ? starts[s + 1] : close
    out.push(langscopeDecl(toks, langscopeGoNames(toks, at, end), at, end).orReturn())
  }
  return Ok(true)
}

/**
 * The type a Go method belongs to: `T` in `func (r *T[K]) Name()`.
 *
 * @param toks a Go module's tokens
 * @param i its `func`
 * @returns the type's name, or "" when `func` declares no method
 */
export const langscopeGoReceiver = (toks: LexToken[], i: i32): string => {
  const open = langlexInc(i)
  if (!langlexIs(toks, open, "(")) {
    return ""
  }
  let name = ""
  const close = langscopePast(toks, open)
  for (let k = langlexInc(open); k < close; k++) {
    if (langlexAt(toks, k).kind === LEX_IDENT && langlexAt(toks, k).depth === 1) {
      name = langlexAt(toks, k).text
    }
  }
  return name
}

/** Splits a Go module at each top-level keyword. */
const langscopeGo = (toks: LexToken[]): Result<ScopeDecl[], string> => {
  const out: ScopeDecl[] = []
  const n = toI32(toks.length)
  const words = ["func", "var", "const", "type", "import", "package"]
  let from: i32 = 0
  while (from < n) {
    let to = langlexInc(from)
    while (
      to < n &&
      !(langlexAt(toks, to).depth === 0 && langscopeAny(toks, to, words) && langscopeGoStarts(toks, to))
    ) {
      to = langlexInc(to)
    }
    const at = langlexInc(from)
    if (langlexIs(toks, from, "func")) {
      const receiver = langscopeGoReceiver(toks, from)
      const name = langlexAt(toks, receiver === "" ? at : langscopePast(toks, at)).text
      // A method is reached with its type too: an interface may call it by no name of the type's.
      const names: string[] = receiver === "" ? [name] : [receiver, name]
      // Each `init` runs at load, and no code can name it.
      const none: string[] = []
      out.push(langscopeDecl(toks, receiver === "" && name === "init" ? none : names, from, to).orReturn())
    } else if (langscopeAny(toks, from, ["var", "const", "type"])) {
      if (langlexIs(toks, at, "(")) {
        langscopeGoGroup(toks, from, to, out).orReturn()
      } else {
        out.push(langscopeDecl(toks, langscopeGoNames(toks, at, to), from, to).orReturn())
      }
    } else if (!langscopeAny(toks, from, ["import", "package"])) {
      return Err(`line ${langlexAt(toks, from).line}: not a Go declaration`)
    }
    from = to
  }
  return Ok(out)
}

/**
 * The index after the attributes from token `i`: `#[...]`, `#![...]`.
 *
 * @param toks a Rust module's tokens
 * @param i where one may start
 * @returns the first index that starts none
 */
export const langscopeRustAttributes = (toks: LexToken[], i: i32): i32 => {
  let k = i
  while (langlexIs(toks, k, "#")) {
    const next = langlexInc(k)
    const open = langlexIs(toks, next, "!") ? langlexInc(next) : next
    if (!langlexIs(toks, open, "[")) {
      return k
    }
    k = langscopePast(toks, open)
  }
  return k
}

/** Whether the attribute whose `[` is token `open` marks test code: `test`, `tokio::test`, `bench`, `cfg(test)`. */
const langscopeRustTests = (toks: LexToken[], open: i32): boolean => {
  const close = langlexDec(langscopePast(toks, open))
  const head = langlexInc(open)
  let last = ""
  let named = false
  let negated = false
  for (let i = head; i < close; i++) {
    const t = langlexAt(toks, i)
    if (t.kind === LEX_IDENT) {
      if (t.depth === langlexInc(langlexAt(toks, open).depth)) {
        last = t.text
      }
      named = named || t.text === "test"
      negated = negated || t.text === "not"
    }
  }
  return last === "test" || last === "bench" || (langlexIs(toks, head, "cfg") && named && !negated)
}

/**
 * The index after the Rust item, statement or field from token `i`, past its
 * attributes: over the `;` or the `}` that ends it, or at the bracket that
 * closes around it.
 */
const langscopeRustEnd = (toks: LexToken[], i: i32): i32 => {
  const depth = langlexAt(toks, i).depth
  let word = i
  while (langscopeAny(toks, word, ["pub", "unsafe", "async", "default", "extern"])) {
    word = langlexInc(word)
    if (langlexIs(toks, word, "(") || langlexAt(toks, word).kind === LEX_STRING) {
      word = langscopePast(toks, word)
    }
  }
  const constant =
    langlexIs(toks, word, "const") && !langscopeAny(toks, langlexInc(word), ["fn", "unsafe", "extern", "async"])
  const semicolon = constant || langscopeAny(toks, word, ["static", "let", "use", "type", "crate"])
  const item = langscopeAny(toks, word, ["const", "fn", "struct", "enum", "union", "trait", "impl", "mod", "{"])
  let k = i
  while (k < toks.length) {
    const t = langlexAt(toks, k)
    if (t.depth < depth) {
      return k
    }
    const next = langlexInc(k)
    if (t.depth === depth) {
      if (langlexIs(toks, k, ";") || (!semicolon && !item && langlexIs(toks, k, ","))) {
        return next
      }
      // A `}` inside a type's or a header's brackets, or before `else`, does not end it.
      if (
        !semicolon &&
        langlexIs(toks, k, "}") &&
        !langscopeAny(toks, next, [">", ",", "{", "]", ")", ".", "?", "else", ">>"])
      ) {
        return next
      }
    }
    k = next
  }
  return k
}

/** The names a Rust item from token `i` (its keyword, past `pub`) declares; empty when it names none. */
const langscopeRustNames = (toks: LexToken[], i: i32, to: i32): string[] => {
  const names: string[] = []
  let word = i
  while (langscopeAny(toks, word, ["unsafe", "async", "default", "extern"])) {
    word = langlexInc(word)
    if (langlexAt(toks, word).kind === LEX_STRING) {
      word = langlexInc(word)
    }
  }
  if (langlexIs(toks, word, "const") && langscopeAny(toks, langlexInc(word), ["fn", "unsafe", "extern", "async"])) {
    return langscopeRustNames(toks, langlexInc(word), to)
  }
  const at = langlexInc(word)
  if (langlexIs(toks, word, "use")) {
    for (let k = at; k < to; k++) {
      if (langlexIs(toks, k, "*")) {
        // A glob brings in names it does not spell.
        const none: string[] = []
        return none
      }
      if (langlexAt(toks, k).kind === LEX_IDENT) {
        names.push(langlexAt(toks, k).text)
      }
    }
    return names
  }
  if (langlexIs(toks, word, "macro_rules")) {
    names.push(langlexAt(toks, langlexInc(at)).text)
    return names
  }
  const block = langscopeAny(toks, word, ["impl", "trait", "{"])
  if (block) {
    // An impl is reached with its type or its trait, and each by a method's name.
    let header = !langlexIs(toks, word, "{")
    for (let k = at; k < to; k++) {
      const t = langlexAt(toks, k)
      header = header && !(t.depth === 0 && langlexIs(toks, k, "{"))
      const word = langscopeAny(toks, k, ["for", "where", "dyn"])
      if (t.kind === LEX_IDENT && !word && (header || langlexIs(toks, langlexDec(k), "fn"))) {
        names.push(t.text)
      }
    }
    return names
  }
  const named = langscopeAny(toks, word, ["fn", "struct", "enum", "union", "type", "mod", "const", "static"])
  const name = langlexIs(toks, at, "mut") ? langlexInc(at) : at
  if (named && langlexAt(toks, name).kind === LEX_IDENT && langlexAt(toks, name).text !== "_") {
    names.push(langlexAt(toks, name).text)
  }
  return names
}

/** Whether a string of the module holds `{name`, as a Rust format string captures a constant. */
const langscopeCaptured = (toks: LexToken[], name: string): boolean => {
  for (const t of toks) {
    if (t.kind === LEX_STRING && t.text.indexOf(`{${name}`) >= 0) {
      return true
    }
  }
  return false
}

/**
 * The index of a Rust item's keyword: past its attributes and its `pub`.
 *
 * @param toks a Rust module's tokens
 * @param from the item's first token
 * @returns the index
 */
export const langscopeRustItem = (toks: LexToken[], from: i32): i32 => {
  const at = langscopeRustAttributes(toks, from)
  if (!langlexIs(toks, at, "pub")) {
    return at
  }
  const next = langlexInc(at)
  return langlexIs(toks, next, "(") ? langscopePast(toks, next) : next
}

/** Splits a Rust module into its items, then marks the test code at any depth. */
const langscopeRust = (toks: LexToken[]): Result<ScopeDecl[], string> => {
  const out: ScopeDecl[] = []
  const n = toI32(toks.length)
  for (let i: i32 = 0; i < n; i++) {
    if (!langlexIs(toks, i, "#")) {
      continue
    }
    const inner = langlexIs(toks, langlexInc(i), "!")
    const open = inner ? langlexInc(langlexInc(i)) : langlexInc(i)
    if (!langlexIs(toks, open, "[") || !langscopeRustTests(toks, open)) {
      continue
    }
    let to = langscopeRustEnd(toks, langscopeRustAttributes(toks, i))
    if (inner) {
      // `#![cfg(test)]` marks the module it stands in.
      to = i
      while (to < n && langlexAt(toks, to).depth >= langlexAt(toks, i).depth) {
        to = langlexInc(to)
      }
    }
    const at = langscopeRustItem(toks, i)
    const none: string[] = []
    const d = langscopeDecl(toks, inner ? none : langscopeRustNames(toks, at, to), i, to).orReturn()
    d.excluded = true
    out.push(d)
  }
  let from: i32 = 0
  while (from < n) {
    if (langlexIs(toks, from, "#") && langlexIs(toks, langlexInc(from), "!")) {
      from = langscopePast(toks, langlexInc(langlexInc(from)))
      continue
    }
    const end = langscopeRustEnd(toks, langscopeRustAttributes(toks, from))
    const to = end > from ? end : langlexInc(from)
    let tests = false
    for (const d of out) {
      tests = tests || (d.excluded && d.from >= from && d.to >= to && d.from < to)
    }
    if (!tests) {
      const at = langscopeRustItem(toks, from)
      let names = langscopeRustNames(toks, at, to)
      if (langscopeAny(toks, at, ["const", "static"]) && names.length === 1 && langscopeCaptured(toks, names[0])) {
        names = []
      }
      out.push(langscopeDecl(toks, names, from, to).orReturn())
    }
    from = to
  }
  return Ok(out)
}

/**
 * Splits a module into its top-level declarations.
 *
 * @param lang "python", "rust" or "go"
 * @param toks its tokens (langlexTokens)
 * @param text the module
 * @returns the declarations, none yet reached and the test code excluded, or
 *   `Err` saying what it cannot split
 */
export const langscopeSplit = (lang: string, toks: LexToken[], text: string): Result<ScopeDecl[], string> =>
  lang === "python" ? langscopePython(toks, text) : lang === "rust" ? langscopeRust(toks) : langscopeGo(toks)

/**
 * The module's scope, as scopeReach gives it for Nish.
 *
 * @param lang "python", "rust" or "go"
 * @param text the module
 * @param roots the contract's functions, as the module spells them
 * @returns its scope; `whole` says why when every line counts as reached
 */
export const langscopeReach = (lang: string, text: string, roots: string[]): ScopeModule => {
  const lexed = langlexTokens(lang, text)
  if (lexed.isErr()) {
    return new ScopeModule([], `the module cannot be lexed: ${lexed.error}`)
  }
  const toks = lexed.value
  const decls = langscopeSplit(lang, toks, text)
  return decls.isErr() ? new ScopeModule([], decls.error) : scopeMark(toks, decls.value, roots, false)
}
