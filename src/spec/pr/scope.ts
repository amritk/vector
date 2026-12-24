/**
 * `spec/pr/scope` — the code a contract tests: the module's top-level
 * declarations its functions reach. A declaration is reached when it declares
 * one of the contract's functions, or when a reached declaration names it as
 * an identifier (a call, a const, a class or a type), transitively. The
 * mutate gate mutates only changed lines inside a reached declaration. A
 * module the scanner cannot split into named declarations is mutated whole,
 * and `whole` says why, so the gate never silently mutates fewer lines.
 */

import { LEX_IDENT, LEX_PUNCT, LexSpan, LexToken, lexStatements, lexTokens, lexTypescript } from "./lex"

/** One top-level declaration: the names it declares and the lines it spans. */
export class ScopeDecl {
  /** The names it declares; empty for top-level code, which runs at load. */
  names: string[]
  /** Its first line, 1-based. */
  first: i32
  /** Its last line, 1-based. */
  last: i32
  /** Its first token. */
  from: i32
  /** The index after its last token. */
  to: i32
  /** Whether the contract's functions reach it. */
  reached: boolean
  /** Whether it is test code beside the module's own (Rust's `#[cfg(test)]`): never reached, nor mutated. */
  excluded: boolean

  /**
   * Makes a declaration, not yet reached.
   *
   * @param names the names it declares
   * @param first its first line
   * @param last its last line
   * @param from its first token
   * @param to the index after its last token
   */
  constructor(names: string[], first: i32, last: i32, from: i32, to: i32) {
    this.names = names
    this.first = first
    this.last = last
    this.from = from
    this.to = to
    this.reached = false
    this.excluded = false
  }
}

/** A module split into its top-level declarations, each marked reached or not. */
export class ScopeModule {
  /** The declarations, in the module's order. */
  decls: ScopeDecl[]
  /** Why every line counts as reached, or "" when the split holds. */
  whole: string

  /**
   * Makes a module's scope.
   *
   * @param decls its declarations
   * @param whole why every line counts as reached, or ""
   */
  constructor(decls: ScopeDecl[], whole: string) {
    this.decls = decls
    this.whole = whole
  }
}

/** The text of token `i` when it is an identifier before `to`, else "". */
const scopeIdent = (toks: LexToken[], i: i32, to: i32): string =>
  i >= 0 && i < to && i < toks.length && toks[i].kind === LEX_IDENT ? toks[i].text : ""

/** Whether token `i`, before `to`, is the punctuation `p`. */
const scopePunct = (toks: LexToken[], i: i32, to: i32, p: string): boolean =>
  i >= 0 && i < to && i < toks.length && toks[i].kind === LEX_PUNCT && toks[i].text === p

/**
 * The names a `const`, `let` or `var` declares from token `i`: the first
 * name, and every name after a top-level comma that a `:`, `=`, `!`, `,`,
 * `;` or the end follows. It may take a name too many, never one too few, so the
 * gate mutates more, not less. A destructured declarator names nothing, but
 * Nish has no destructuring.
 */
const scopeDeclarators = (toks: LexToken[], i: i32, to: i32): string[] => {
  const names: string[] = []
  const first = scopeIdent(toks, i, to)
  if (first === "") {
    return names
  }
  names.push(first)
  // Token `i` is the first name, not a comma, so starting there skips nothing.
  for (let k = i; k >= 0 && k < to && k < toks.length; k++) {
    if (toks[k].depth === 0 && scopePunct(toks, k, to, ",")) {
      const next = k + 1
      const name = scopeIdent(toks, next, to)
      // A name means `next` is a token, so `next + 1` cannot overflow.
      if (name === "" || next >= toks.length) {
        continue
      }
      const after = next + 1
      if (
        after >= to ||
        scopePunct(toks, after, to, ":") ||
        scopePunct(toks, after, to, "=") ||
        scopePunct(toks, after, to, "!") ||
        scopePunct(toks, after, to, ",") ||
        scopePunct(toks, after, to, ";")
      ) {
        names.push(name)
      }
    }
  }
  return names
}

/**
 * The names a statement from token `i` declares, as gitdiffExports names
 * them; empty when it names none.
 */
const scopeNames = (toks: LexToken[], from: i32, to: i32): string[] => {
  let i = from
  while (
    i < toks.length &&
    (scopeIdent(toks, i, to) === "declare" ||
      scopeIdent(toks, i, to) === "abstract" ||
      scopeIdent(toks, i, to) === "async") &&
    scopeIdent(toks, i + 1, to) !== ""
  ) {
    i = i + 1
  }
  let k = scopeIdent(toks, i, to)
  // "" names nothing, as no branch below matches it.
  if (i >= toks.length) {
    return []
  }
  // The token after the keyword; a token test past `toks` answers no, as scopeIdent does.
  let at = i + 1
  if (k === "const" && at < toks.length && scopeIdent(toks, at, to) === "enum") {
    at = at + 1
    k = "enum"
  }
  if (k === "const" || k === "let" || k === "var") {
    return scopeDeclarators(toks, at, to)
  }
  if (k === "function") {
    if (at < toks.length && scopePunct(toks, at, to, "*")) {
      at = at + 1
    }
  } else if (["class", "enum", "interface", "type", "namespace", "module"].indexOf(k) < 0) {
    return []
  }
  const name = scopeIdent(toks, at, to)
  return name === "" ? [] : [name]
}

/**
 * The last line a token covers: its own, plus the line breaks inside it.
 *
 * @param t the token
 * @returns the line, or `Err` past the largest one
 */
export const scopeLastLine = (t: LexToken): Result<i32, string> => {
  let line = t.line
  for (let c = 0; c < t.text.length; c++) {
    if (t.text.charCodeAt(c) === 10) {
      if (line >= 2147483647) {
        return Err(`line ${t.line} starts a token that ends past line 2147483647`)
      }
      line++
    }
  }
  return Ok(line)
}

/**
 * Splits `toks` into declarations. Imports and export lists declare no code
 * and are left out; a statement that names nothing and is not exported is
 * top-level code, kept with no names. Returns why it cannot split the module,
 * or "".
 */
const scopeSplit = (toks: LexToken[], spans: LexSpan[], out: ScopeDecl[], lang: string): string => {
  for (const span of spans) {
    const from = span.from
    const to = span.to
    if (to <= from) {
      continue
    }
    if (from < 0 || from >= toks.length || to < 1 || to > toks.length) {
      return `a statement spans tokens ${from} to ${to} of ${toks.length}`
    }
    const firstTok = toks[from]
    const lastTok = toks[to - 1]
    const head = scopeIdent(toks, from, to)
    const exported = head === "export"
    const at = exported ? from + 1 : from
    if (head === "import" || (exported && (scopePunct(toks, at, to, "{") || scopePunct(toks, at, to, "*")))) {
      continue
    }
    const first = firstTok.line
    const lastLine = scopeLastLine(lastTok)
    if (lastLine.isErr()) {
      return lastLine.error
    }
    const last = lastLine.value
    if (lang === "typescript" && scopeListOnly(toks, exported, at, to)) {
      continue
    }
    // Nish refuses `export default`, so `export default function f` naming only `default` loses nothing.
    if (exported && scopeIdent(toks, at, to) === "default") {
      const names: string[] = ["default"]
      if (lang === "typescript" && at < toks.length) {
        for (const n of scopeNames(toks, at + 1, to)) {
          names.push(n)
        }
      }
      out.push(new ScopeDecl(names, first, last, from, to))
      continue
    }
    const nameless: string[] = []
    const names = lang === "typescript" && scopeDestructures(toks, at, to) ? nameless : scopeNames(toks, at, to)
    if (names.length === 0 && exported) {
      return `line ${first} exports a declaration the scanner cannot name`
    }
    out.push(new ScopeDecl(names, first, last, from, to))
  }
  return ""
}

/** Whether a TypeScript statement only exports types by a list: `export type { T }`, `export type * from "m"`. */
const scopeListOnly = (toks: LexToken[], exported: boolean, at: i32, to: i32): boolean =>
  exported &&
  at >= 0 &&
  at < toks.length &&
  scopeIdent(toks, at, to) === "type" &&
  (scopePunct(toks, at + 1, to, "{") || scopePunct(toks, at + 1, to, "*"))

/**
 * Whether a TypeScript `const`, `let` or `var` at token `i` destructures one
 * of its declarators, so its names cannot be listed: it is kept as top-level
 * code, always reached.
 */
const scopeDestructures = (toks: LexToken[], i: i32, to: i32): boolean => {
  const word = scopeIdent(toks, i, to)
  if (word !== "const" && word !== "let" && word !== "var") {
    return false
  }
  for (let k = i; k >= 0 && k < to && k < toks.length; k++) {
    const starts = k === i || (toks[k].depth === 0 && scopePunct(toks, k, to, ","))
    if (starts && (scopePunct(toks, k + 1, to, "{") || scopePunct(toks, k + 1, to, "["))) {
      return true
    }
  }
  return false
}

/** Whether one of `decls` declares `name`. */
const scopeDeclares = (decls: ScopeDecl[], name: string): boolean => {
  for (const d of decls) {
    if (!d.excluded && d.names.indexOf(name) >= 0) {
      return true
    }
  }
  return false
}

/**
 * Marks the declarations `name` names reached, and queues the identifiers
 * each newly reached one names.
 */
const scopeVisit = (
  m: ScopeModule,
  toks: LexToken[],
  name: string,
  seen: Set<string>,
  queue: string[],
  skipMembers: boolean,
): void => {
  for (const d of m.decls) {
    if (d.reached || d.excluded || d.names.indexOf(name) < 0) {
      continue
    }
    d.reached = true
    for (let i = d.from; i >= 0 && i < d.to && i < toks.length; i++) {
      const t = toks[i]
      const member =
        skipMembers && i > d.from && (scopePunct(toks, i - 1, d.to, ".") || scopePunct(toks, i - 1, d.to, "?."))
      if (t.kind === LEX_IDENT && !member && !seen.has(t.text)) {
        seen.add(t.text)
        queue.push(t.text)
      }
    }
  }
}

/**
 * The module's top-level declarations, each marked reached when the
 * contract's functions reach it. Top-level code, which runs at load, is
 * always reached. A name a reached declaration uses counts as a reference
 * even where a local of the same name shadows it, so the scan errs toward
 * mutating more.
 *
 * @param text the module
 * @param roots the contract's function names
 * @returns its scope; `whole` is set, and every line counts as reached, when
 *   the module cannot be lexed, an export cannot be named, or a root is not
 *   a top-level declaration of the module
 */
export const scopeReach = (text: string, roots: string[]): ScopeModule => scopeReachIn("nish", text, roots)

/**
 * As scopeReach, for a module in Nish or TypeScript, which share a grammar.
 *
 * @param lang "nish" or "typescript"
 * @param text the module
 * @param roots the contract's function names, as the module spells them
 * @returns its scope, as scopeReach
 */
export const scopeReachIn = (lang: string, text: string, roots: string[]): ScopeModule => {
  const lexed = lang === "typescript" ? lexTypescript(text) : lexTokens(text)
  if (lexed.isErr()) {
    return new ScopeModule([], `the module cannot be lexed: ${lexed.error}`)
  }
  const toks = lexed.value
  const decls: ScopeDecl[] = []
  const why = scopeSplit(toks, lexStatements(toks), decls, lang)
  return why !== "" ? new ScopeModule([], why) : scopeMark(toks, decls, roots, true)
}

/**
 * Marks the declarations the contract's functions reach, in any language.
 *
 * @param toks the module's tokens
 * @param decls its top-level declarations
 * @param roots the contract's function names, as the module spells them
 * @param skipMembers whether a name after a `.` is never a top-level
 *   declaration's; false where it may be one's method, so it counts as a use
 * @returns the scope; `whole` is set when a root is not declared
 */
export const scopeMark = (toks: LexToken[], decls: ScopeDecl[], roots: string[], skipMembers: boolean): ScopeModule => {
  const m = new ScopeModule(decls, "")
  const seen = new Set<string>()
  const queue: string[] = []
  for (const root of roots) {
    if (!scopeDeclares(decls, root)) {
      const tests = decls.filter((d) => d.excluded)
      return new ScopeModule(tests, `the contract's function ${root} is not a top-level declaration of the module`)
    }
    if (!seen.has(root)) {
      seen.add(root)
      queue.push(root)
    }
  }
  for (const d of decls) {
    if (d.names.length === 0 && !d.excluded) {
      d.reached = true
      for (let i = d.from; i >= 0 && i < d.to && i < toks.length; i++) {
        const t = toks[i]
        if (t.kind === LEX_IDENT && !seen.has(t.text)) {
          seen.add(t.text)
          queue.push(t.text)
        }
      }
    }
  }
  for (let q = 0; q < queue.length; q++) {
    scopeVisit(m, toks, queue[q], seen, queue, skipMembers)
  }
  return m
}

/**
 * Whether a line lies in code the contract's functions reach.
 *
 * @param m the module's scope (scopeReach)
 * @param line the 1-based line
 * @returns true inside a reached declaration, or anywhere when `whole` is
 *   set; never inside an excluded one
 */
export const scopeIn = (m: ScopeModule, line: i32): boolean => {
  for (const d of m.decls) {
    if (d.excluded && d.first <= line && line <= d.last) {
      return false
    }
  }
  if (m.whole !== "") {
    return true
  }
  for (const d of m.decls) {
    if (d.reached && d.first <= line && line <= d.last) {
      return true
    }
  }
  return false
}

/**
 * The names of the unreached declarations a line lies in, for a note.
 *
 * @param m the module's scope (scopeReach)
 * @param line the 1-based line
 * @returns the names, in the module's order; `line N` when it lies in none
 */
export const scopeOwners = (m: ScopeModule, line: i32): string[] => {
  const out: string[] = []
  for (const d of m.decls) {
    if (!d.reached && d.first <= line && line <= d.last) {
      for (const n of d.names) {
        out.push(n)
      }
    }
  }
  if (out.length === 0) {
    out.push(`line ${line}`)
  }
  return out
}
