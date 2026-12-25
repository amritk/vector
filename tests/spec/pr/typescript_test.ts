/**
 * What TypeScript has and Nish does not, in the lexer and the scope the
 * mutate gate reads: regular expressions, destructuring, lists of exported
 * types. Then the two steps each language runs a mutant by.
 */

import { Suite } from "nish/testing"
import { GitdiffFile } from "../../../src/spec/pr/gitdiff"
import { LEX_STRING, LexToken, lexTokens, lexTypescript } from "../../../src/spec/pr/lex"
import { MutateMutant, mutateSitesIn, mutateSitesOver } from "../../../src/spec/pr/mutate"
import {
  MutatelangSlot,
  mutatelangBuildArgv,
  mutatelangParse,
  mutatelangParsesOnly,
  mutatelangRefused,
  mutatelangTestArgv,
} from "../../../src/spec/pr/mutatelang"
import { ScopeDecl, ScopeModule, scopeIn, scopeMark, scopeReachIn } from "../../../src/spec/pr/scope"

/** The strings `lexTypescript` reads in `text`, each between bars, or its error. */
const typescriptTestStrings = (text: string): string => {
  const r = lexTypescript(text)
  if (r.isErr()) {
    return r.error
  }
  const out: string[] = []
  for (const t of r.value) {
    if (t.kind === LEX_STRING) {
      out.push(t.text)
    }
  }
  return out.join(" | ")
}

/** A module and what is read in it. */
class TypescriptTestRow {
  text: string
  want: string

  constructor(text: string, want: string) {
    this.text = text
    this.want = want
  }
}

/** A `/` where an operand is due opens a regular expression; after a value it divides. */
const typescriptTestRegex = (t: Suite): void => {
  const after = "line 1: a `/` after a `}`, which may divide or open a regular expression"
  const rows: TypescriptTestRow[] = [
    new TypescriptTestRow("const a = /b/g", "/b/g"),
    new TypescriptTestRow("const a = b / c / d", ""),
    new TypescriptTestRow("f(/b/, /c/)", "/b/ | /c/"),
    new TypescriptTestRow("const a = (b) / c / d", ""),
    new TypescriptTestRow("const a = b[0] / c / d", ""),
    new TypescriptTestRow("const a = 1 / c / d", ""),
    new TypescriptTestRow("if (a) /b/.test(c)", "/b/"),
    new TypescriptTestRow("while (a) /b/.test(c)", "/b/"),
    new TypescriptTestRow("a.if(a) / b / c", ""),
    new TypescriptTestRow("return /b/", "/b/"),
    new TypescriptTestRow("a.return / b / c", ""),
    new TypescriptTestRow("typeof /b/", "/b/"),
    new TypescriptTestRow("a! / b / c", ""),
    new TypescriptTestRow("!/b/.test(c)", "/b/"),
    new TypescriptTestRow("a++ / b / c", ""),
    new TypescriptTestRow("const a = /[/]'\"/", "/[/]'\"/"),
    new TypescriptTestRow("const a = /\\/'/", "/\\/'/"),
    new TypescriptTestRow("const a = /b\n/", "line 1: a regular expression literal that never closes"),
    new TypescriptTestRow("const a = {} / b", after),
    new TypescriptTestRow("#!/usr/bin/env node\nconst a = 'b'", "'b'"),
  ]
  for (const row of rows) {
    t.eqStr(row.text, typescriptTestStrings(row.text), row.want)
  }
  t.ok("nish has no regular expression to read", lexTokens("const a = /b/g").isErr())
}

/** The names each reached declaration of `text` declares, from the root `f`. */
const typescriptTestReached = (text: string): string => {
  const m = scopeReachIn("typescript", text, ["f"])
  const out: string[] = []
  for (const d of m.decls) {
    if (d.reached) {
      out.push(d.names.length > 0 ? d.names.join("+") : "-")
    }
  }
  return m.whole !== "" ? m.whole : out.join(" ")
}

const typescriptTestScope = (t: Suite): void => {
  const f = "export const f = (): number => g\n"
  const rows: TypescriptTestRow[] = [
    new TypescriptTestRow(`${f}const g = 1\nconst h = 2`, "f g"),
    new TypescriptTestRow(`${f}const { g, h } = k\nconst k = 1\nconst z = 2`, "f - k"),
    new TypescriptTestRow(`${f}const a = 1, [g] = k\nconst k = 1`, "f - k"),
    new TypescriptTestRow(`${f}const g = { a: 1 }, h = [1]`, "f g+h"),
    new TypescriptTestRow(`${f}export type { T } from "./t"\nconst g = 1`, "f g"),
    new TypescriptTestRow(`${f}export type * from "./t"\nconst g = 1`, "f g"),
    new TypescriptTestRow(`${f}export type g = 1`, "f g"),
    new TypescriptTestRow("export default function f() { return g }\nconst g = 1\nconst h = 1", "default+f g"),
    new TypescriptTestRow("const g = 1", "the contract's function f is not a top-level declaration of the module"),
  ]
  for (const row of rows) {
    t.eqStr(row.text, typescriptTestReached(row.text), row.want)
  }
}

/** Test code is never reached, by name or as code that runs at load; a method's name is a use where a language says so. */
const typescriptTestExcluded = (t: Suite): void => {
  const none: LexToken[] = []
  const toks = lexTokens("f x.g\ng\nh").unwrapOr(none)
  const made = (excluded: boolean): ScopeDecl[] => {
    const f = new ScopeDecl(["f"], 1, 1, 0, 4)
    const g = new ScopeDecl(["g"], 2, 2, 4, 5)
    const h = new ScopeDecl([], 3, 3, 5, 6)
    g.excluded = excluded
    h.excluded = excluded
    return [f, g, h]
  }
  const lines = (m: ScopeModule): string => `${scopeIn(m, 1)} ${scopeIn(m, 2)} ${scopeIn(m, 3)}`
  t.eqStr("a member is no use of a declaration", lines(scopeMark(toks, made(false), ["f"], true)), "true false true")
  t.eqStr("unless it may be its method", lines(scopeMark(toks, made(false), ["f"], false)), "true true true")
  t.eqStr("test code is out", lines(scopeMark(toks, made(true), ["f"], false)), "true false false")
  t.eqStr("even of a module mutated whole", lines(scopeMark(toks, made(true), ["z"], false)), "true false false")
  t.eqStr("an excluded root is no root", lines(scopeMark(toks, made(true), ["g"], false)), "true false false")
}

const typescriptTestSites = (t: Suite): void => {
  const text = "export const f = (a: string): boolean => /1 < 2/.test(a) && a < b\nconst b = 3\nconst c = 4\n"
  const changed = new GitdiffFile("m.ts")
  changed.ranges = [1, 3]
  const nish = mutateSitesIn("nish", text, changed, ["f"])
  t.ok("nish refuses the regular expression", nish.isErr())
  const r = mutateSitesIn("typescript", text, changed, ["f"])
  const got: string[] = []
  if (r.isOk()) {
    for (const m of r.value.mutants) {
      got.push(m.id)
    }
    got.push(`outside ${r.value.outside}`)
  }
  t.eqStr(
    "typescript mutates around it, in the code f reaches",
    got.join(" "),
    "1:58:logical 1:63:relational 2:11:int:+1 2:11:int:-1 outside 1",
  )
  const mutants: MutateMutant[][] = [[], [new MutateMutant(2, 1, "int", "", "")], []]
  const s = mutateSitesOver(["if a", "b", "c"], mutants, [true, false, false], changed, new ScopeModule([], "w"))
  t.eqStr("a line's own mutants are kept", `${s.mutants.length} ${s.reached} ${s.whole}`, "1 true w")
  t.eqI32("a line that decides with no mutant is refused", toI32(s.undecided.length), 1)
}

/** What a failed build says of the mutant: 1 where the language refused it. */
class TypescriptTestBuild {
  lang: string
  status: i32
  log: string
  want: boolean

  constructor(lang: string, status: i32, log: string, want: boolean) {
    this.lang = lang
    this.status = status
    this.log = log
    this.want = want
  }
}

const typescriptTestSteps = (t: Suite): void => {
  t.eqStr("no --lang is nish", mutatelangParse(null).unwrapOr("?"), "nish")
  t.eqStr("--lang typescript", mutatelangParse("typescript").unwrapOr("?"), "typescript")
  t.ok("--lang ts is no language", mutatelangParse("ts").isErr())
  const s = new MutatelangSlot("/s", "/s/tree/m", "/s/original", "/s/tree/t", "p=/s/tree")
  t.ok("typescript runs the test", mutatelangTestArgv("typescript", s).indexOf("/s/tree/t") > 0)
  t.ok("python runs the test", mutatelangTestArgv("python", s).indexOf("/s/tree/t") > 0)
  t.eqStr("rust runs what it built", mutatelangTestArgv("rust", s).join(" "), "/s/mutant.bin")
  t.eqStr("go runs what it built", mutatelangTestArgv("go", s).join(" "), "/s/mutant.bin")
  for (const lang of ["python", "rust", "go", "typescript"]) {
    const argv = mutatelangBuildArgv(lang, s)
    const parses = lang === "python" || lang === "typescript"
    t.ok(`${lang} builds mutant.bin`, argv.indexOf("/s/mutant.bin") > 0)
    t.ok(`${lang} parses only the module, or builds the test`, mutatelangParsesOnly(lang) === parses)
    t.ok(`${lang} reads the module or the test`, argv.indexOf(parses ? "/s/tree/m" : "/s/tree/t") > 0)
  }
  const rows: TypescriptTestBuild[] = [
    new TypescriptTestBuild("typescript", 3, "", true),
    new TypescriptTestBuild("typescript", 1, "m.ts:1:2: error", false),
    new TypescriptTestBuild("python", 3, "", true),
    new TypescriptTestBuild("python", 4, "", false),
    new TypescriptTestBuild("rust", 1, "src/m.rs:3:5: error[E0308]: mismatched types", true),
    new TypescriptTestBuild("rust", 101, "src/m.rs:3:5: error[E0308]: mismatched types", false),
    new TypescriptTestBuild("rust", 1, "src/m.rs:3:5: warning: unused", false),
    new TypescriptTestBuild("rust", 1, "error: linking with `cc` failed\nm.rs:1:1: error: x", false),
    new TypescriptTestBuild("rust", 1, "error: could not write output", false),
    new TypescriptTestBuild("go", 1, "acme/m.go:3:5: undefined: x", true),
    new TypescriptTestBuild("go", 2, "acme/m.go:3:5: undefined: x", false),
    new TypescriptTestBuild("go", 1, "go: no such module", false),
    new TypescriptTestBuild("go", 1, "acme/m.go: is a directory", false),
    new TypescriptTestBuild("go", 1, "acme/m.go:x: undefined", false),
  ]
  for (const row of rows) {
    t.ok(`${row.lang} ${row.status} ${row.log}`, mutatelangRefused(row.lang, row.status, row.log) === row.want)
  }
}

export const main = (): i32 => {
  const t = new Suite("spec/pr typescript")
  typescriptTestRegex(t)
  typescriptTestScope(t)
  typescriptTestExcluded(t)
  typescriptTestSites(t)
  typescriptTestSteps(t)
  return t.done()
}
