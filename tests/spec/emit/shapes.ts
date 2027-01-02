import { mkdirSync, readFileSync, writeFileSync } from "nish:fs"
import { Suite } from "nish/testing"
import { replaceAll } from "nish/text"
import { joinPath, makeTempDir } from "../../../src/core/fs"
import { runProcess } from "../../../src/core/process"
import { SampleTable } from "../../../src/spec/check"
import { contractParse } from "../../../src/spec/contract/read"
import { Contract } from "../../../src/spec/contract/types"
import { EmitOptions } from "../../../src/spec/emit/emit"
import { emitParsePackages, emitResolveModules } from "../../../src/spec/emit/packages"
import { emitRsProgram } from "../../../src/spec/emit/rust"
import { EmitTarget } from "../../../src/spec/emit/target"
import { RunRequest, runFormat, runRustc, runWith } from "../../../src/spec/run/command"
import { RunOutcome } from "../../../src/spec/run/run"

// One function shape (windows, out buffers, classes) held in Rust: the
// emitted test runs against a right implementation, then against each broken
// one, and must fail with the text the row gives.

/** One wrong implementation: an edit to the right one, and what the test must say of it. */
export class ShapeBug {
  /** What is wrong, in a few words. */
  title: string
  /** The text of the right implementation the bug replaces. */
  from: string
  /** What replaces it. */
  to: string
  /** Each failed clause as `id: detail`, one per line. */
  want: string

  constructor(title: string, from: string, to: string, want: string) {
    this.title = title
    this.from = from
    this.to = to
    this.want = want
  }
}

/** Writes the shape's module, `fixtures/<name>/<name>.rs`, into `fixture/`, each `from` in it now `to`; whether that changed it. */
const shapeWrite = (name: string, dir: string, from: string, to: string): boolean => {
  const right = readFileSync(`tests/spec/emit/fixtures/${name}/${name}.rs`).expect("the module")
  const text = from === "" ? right : replaceAll(right, from, to)
  writeFileSync(joinPath(dir, `fixture/${name}.rs`), text, 0o600).expect("write")
  return text !== right
}

/** The emitted Rust test's text over the samples in `table`, written to run from `dir`, where the package `fixture` is. */
const shapeEmit = (c: Contract, table: SampleTable, harness: string, dir: string): Result<string, string> => {
  const opts = new EmitOptions("0000000000000000000000000000000000000000000000000000000000000000")
  const packages = emitParsePackages([`fixture=${dir}/fixture`], "rust").orReturn()
  emitResolveModules(packages, c, dir, opts, ".rs").orReturn()
  const p = emitRsProgram(c, table, opts, harness)
  return p.isErr() ? Err(p.error.join("\n")) : Ok(p.value)
}

/** The run's verdict, then each failed clause as `id: detail`; the whole report when it is an error. */
const shapeVerdict = (c: Contract, dir: string, file: string): string => {
  const req = new RunRequest("")
  req.packages = [`fixture=${dir}/fixture`]
  const ran = runWith(req, new EmitTarget("rust", "standalone"), c, file)
  if (ran.isErr()) {
    return ran.error
  }
  if (ran.value.verdict.status === "ERROR") {
    return `${runFormat(ran.value, "text")}\n${ran.value.stderr}`
  }
  let out = ran.value.verdict.status
  for (const k of ran.value.clauses) {
    if (k.outcome === RunOutcome.Fail) {
      out = `${out}\n${k.id}: ${k.detail}`
    }
  }
  return out
}

/** `rustc --test` over the harnessed test in `dir`. */
const shapeNative = (dir: string, file: string): string => {
  const build = '"$1" --edition 2021 --test -o "$3" "$2" && exec "$3"'
  const argv = ["sh", "-c", build, "sh", runRustc(), file, joinPath(dir, "native")]
  const ran = runProcess(argv, "", 240000)
  if (ran.isErr()) {
    return ran.error
  }
  return ran.value.status === 0 ? "passes" : `fails\n${ran.value.stdout}\n${ran.value.stderr}`
}

/** Whether rustc is here; a missing one is skipped by name. */
const shapeHas = (t: Suite): boolean => {
  const v = runProcess([runRustc(), "--version"], "", 10000)
  if (v.isErr() || v.value.status !== 0) {
    t.skip("the shape runs in rust", `no ${runRustc()}`)
    return false
  }
  return true
}

/**
 * Runs a shape's contract against `fixtures/<name>/<name>.rs`: the right
 * module satisfies it, by itself and under `rustc --test`, and each bug
 * fails exactly as its row says. `table` holds the samples of the contract's
 * properties, which would otherwise be skipped.
 */
export const shapeLive = (t: Suite, name: string, table: SampleTable, bugs: ShapeBug[]): void => {
  if (!shapeHas(t)) {
    return
  }
  const from = `tests/spec/emit/fixtures/${name}/${name}`
  const c = contractParse(readFileSync(`${from}.json`).expect("the contract"), name).expect("parse")
  const dir = makeTempDir("vector-shape-").expect("temp")
  mkdirSync(joinPath(dir, "fixture")).expect("mkdir")
  shapeWrite(name, dir, "", "")
  const program = shapeEmit(c, table, "standalone", dir)
  t.eqStr(`rust: the test is emitted`, program.isErr() ? program.error : "", "")
  if (program.isErr()) {
    return
  }
  const file = joinPath(dir, "check_test.rs")
  writeFileSync(file, program.value, 0o600).expect("write")
  t.eqStr(`rust: the right module`, shapeVerdict(c, dir, file), "SATISFIED")
  for (const b of bugs) {
    t.ok(`rust: ${b.title} is a change`, shapeWrite(name, dir, b.from, b.to))
    t.eqStr(`rust: ${b.title}`, shapeVerdict(c, dir, file), `VIOLATED\n${b.want}`)
  }
  shapeWrite(name, dir, "", "")
  const harnessed = joinPath(dir, "native_test.rs")
  writeFileSync(harnessed, shapeEmit(c, table, "cargo", dir).expect("emit"), 0o600).expect("write")
  t.eqStr("rust: the harnessed test by itself", shapeVerdict(c, dir, harnessed), "SATISFIED")
  t.eqStr("rust: under cargo", shapeNative(dir, harnessed), "passes")
  shapeWrite(name, dir, bugs[0].from, bugs[0].to)
  t.ok(`rust: ${bugs[0].title} under cargo`, shapeNative(dir, harnessed).startsWith("fails\n"))
  runProcess(["rm", "-rf", dir], "", 10000).expect("rm")
}

/** Runs another contract, `c`, against the right `fixtures/<name>/<name>.rs`: its report must be `want`. */
export const shapeRight = (t: Suite, name: string, c: Contract, table: SampleTable, want: string): void => {
  if (!shapeHas(t)) {
    return
  }
  const dir = makeTempDir("vector-shape-").expect("temp")
  mkdirSync(joinPath(dir, "fixture")).expect("mkdir")
  shapeWrite(name, dir, "", "")
  const program = shapeEmit(c, table, "standalone", dir)
  if (program.isErr()) {
    t.eqStr(`rust: the test is emitted`, program.error, "")
    return
  }
  const file = joinPath(dir, "check_test.rs")
  writeFileSync(file, program.value, 0o600).expect("write")
  t.eqStr(`rust: the right module over ${c.contract}`, shapeVerdict(c, dir, file), want)
  runProcess(["rm", "-rf", dir], "", 10000).expect("rm")
}
