/**
 * What `spec mutate` shares between nish and Rust: which declarations a root
 * reaches, which lines are left without a mutant, and how Rust's build is run
 * and its failure read.
 */

import { Suite } from "nish/testing"
import { GitdiffFile } from "../../../src/spec/pr/gitdiff"
import { LexToken, lexTokens } from "../../../src/spec/pr/lex"
import { MutateMutant, mutateSitesOver } from "../../../src/spec/pr/mutate"
import { mutatelangBuildArgv, mutatelangParse, mutatelangRefused } from "../../../src/spec/pr/mutatelang"
import { ScopeDecl, ScopeModule, scopeIn, scopeMark } from "../../../src/spec/pr/scope"

/** Test code is never reached, by name or as code that runs at load; a method's name is a use where a language says so. */
const mutatesharedExcluded = (t: Suite): void => {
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

/** A changed line that decides something and has no mutant is refused. */
const mutatesharedSites = (t: Suite): void => {
  const changed = new GitdiffFile("m.rs")
  changed.ranges = [1, 3]
  const mutants: MutateMutant[][] = [[], [new MutateMutant(2, 1, "int", "", "")], []]
  const s = mutateSitesOver(["if a", "b", "c"], mutants, [true, false, false], changed, new ScopeModule([], "w"))
  t.eqStr("a line's own mutants are kept", `${s.mutants.length} ${s.reached} ${s.whole}`, "1 true w")
  t.eqI32("a line that decides with no mutant is refused", toI32(s.undecided.length), 1)
}

/** What a failed build says of the mutant: true where rustc refused it. */
class MutatesharedBuild {
  status: i32
  log: string
  want: boolean

  constructor(status: i32, log: string, want: boolean) {
    this.status = status
    this.log = log
    this.want = want
  }
}

/** The languages, and Rust's build. */
const mutatesharedSteps = (t: Suite): void => {
  t.eqStr("no --lang is nish", mutatelangParse(null).unwrapOr("?"), "nish")
  t.eqStr("--lang rust", mutatelangParse("rust").unwrapOr("?"), "rust")
  t.ok("--lang rs is no language", mutatelangParse("rs").isErr())
  const argv = mutatelangBuildArgv("/s", "/s/tree/t")
  t.eqStr(
    "the build",
    argv.slice(1).join(" "),
    "--edition 2021 --crate-name vector_test -C overflow-checks=on --error-format=short -o /s/mutant.bin /s/tree/t",
  )
  const rows: MutatesharedBuild[] = [
    new MutatesharedBuild(1, "src/m.rs:3:5: error[E0308]: mismatched types", true),
    new MutatesharedBuild(101, "src/m.rs:3:5: error[E0308]: mismatched types", false),
    new MutatesharedBuild(1, "src/m.rs:3:5: warning: unused", false),
    new MutatesharedBuild(1, "error: linking with `cc` failed\nm.rs:1:1: error: x", false),
    new MutatesharedBuild(1, "error: internal compiler error\nm.rs:1:1: error: x", false),
    new MutatesharedBuild(1, "error: could not write output", false),
    new MutatesharedBuild(1, "src/m.rs:x: error: no line", false),
    new MutatesharedBuild(1, "src/m.rs: error: no line", false),
    new MutatesharedBuild(0, "m.rs:3:5: error: x", false),
    new MutatesharedBuild(2, "m.rs:3:5: error: x", false),
    new MutatesharedBuild(1, "m.rs:09:5: error: x", true),
    new MutatesharedBuild(1, "m.rs:3/:5: error: x", false),
    new MutatesharedBuild(1, "m.rs:3x:5: error: x", false),
    new MutatesharedBuild(1, "m.rs:: error: x", false),
    new MutatesharedBuild(1, "m.rs:3 error", false),
    new MutatesharedBuild(1, "m.rs:3: error", true),
    new MutatesharedBuild(1, ": error: x", false),
    new MutatesharedBuild(1, "m.rs:3:5: warning: y\nm.rs:4:1: error: x\nm.rs:5:1: note: z", true),
    new MutatesharedBuild(1, "m.rs:1:1: error: x\nerror: linking with `cc` failed", false),
    new MutatesharedBuild(1, "src/m.go:3:5: error: no Rust", false),
  ]
  for (const row of rows) {
    t.ok(`${row.status} ${row.log}`, mutatelangRefused(row.status, row.log) === row.want)
  }
}

export const main = (): i32 => {
  const t = new Suite("spec/pr mutateshared")
  mutatesharedExcluded(t)
  mutatesharedSites(t)
  mutatesharedSteps(t)
  return t.done()
}
