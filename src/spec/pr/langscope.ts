/**
 * `spec/pr/langscope` — a Rust module split into the top-level declarations
 * scopeMark marks. Where a construct's names cannot be read, the split errs
 * toward mutating more: code that names nothing always counts as reached.
 * Test code beside the module's own (`#[cfg(test)]`) is split out as excluded.
 */

import { langlexAt, langlexDec, langlexInc, langlexIs, langlexTokens } from "./langlex"
import { LEX_IDENT, LEX_STRING, LexToken } from "./lex"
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

/**
 * Splits a module into its items, then marks the test code at any depth.
 *
 * @param toks its tokens (langlexTokens)
 * @returns the declarations, none yet reached and the test code excluded, or
 *   `Err` saying what it cannot split
 */
export const langscopeSplit = (toks: LexToken[]): Result<ScopeDecl[], string> => {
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
 * The module's scope, as scopeReach gives it for Nish.
 *
 * @param text the module
 * @param roots the contract's functions, as the module spells them
 * @returns its scope; `whole` says why when every line counts as reached
 */
export const langscopeReach = (text: string, roots: string[]): ScopeModule => {
  const lexed = langlexTokens(text)
  if (lexed.isErr()) {
    return new ScopeModule([], `the module cannot be lexed: ${lexed.error}`)
  }
  const toks = lexed.value
  const decls = langscopeSplit(toks)
  return decls.isErr() ? new ScopeModule([], decls.error) : scopeMark(toks, decls.value, roots, false)
}
