import { Suite } from "nish/testing"
import { joinPath, makeTempDir, readTextOrNull } from "../../../src/core/fs"
import { runProcess } from "../../../src/core/process"
import { runRustc } from "../../../src/spec/run/command"
import { runRemove } from "../../../src/spec/run/run"

const CONTRACT: string = "tests/fixtures/shrink/contracts/mini-copy.json"
const SAMPLE: string = "sample 3 of 30 (len(a) = 15, len(b) = 15): the assertion is false"
const SMALLEST: string = `shrunk (tries: 32): a = hex "00", b = hex "40"`

/** A command's standard output, or why it could not run. */
const shrinkOut = (argv: string[]): string => {
  const r = runProcess(argv, "", 100000)
  return r.isOk() ? r.value.stdout : `cannot run ${argv[0]}`
}

/** VECTOR_NO_SHRINK turns the search off in every language and leaves the samples; empty, it does not. */
const shrinkSwitch = (t: Suite): void => {
  for (const lang of ["nish", "rust"]) {
    const module = `mini=tests/fixtures/shrink/broken/${lang}/mini`
    const run = ["dist/vector", "spec", "run", CONTRACT, "--package", module]
    run.push(lang === "nish" ? "--nish-root" : "--lang")
    run.push(lang === "nish" ? ".nish" : lang)
    const off: string[] = ["env", "VECTOR_NO_SHRINK=1"]
    const empty: string[] = ["env", "VECTOR_NO_SHRINK="]
    for (const a of run) {
      off.push(a)
      empty.push(a)
    }
    const without = shrinkOut(off)
    t.contains(`${lang}: switched off, the same sample fails`, without, SAMPLE)
    t.ok(`${lang}: and nothing is shrunk`, without.indexOf("shrunk") < 0)
    t.contains(`${lang}: an empty switch shrinks`, shrinkOut(empty), `${SAMPLE}\n      ${SMALLEST}\n`)
  }
}

/** An emitted Rust test shrinks when rustc alone builds and runs it, without vector. */
const shrinkAlone = (t: Suite): void => {
  const dir = makeTempDir("vector-shrink-alone-").expect("a temp dir")
  const file = joinPath(dir, "copy_test.rs")
  const bin = joinPath(dir, "copy_test")
  const module = "mini=tests/fixtures/shrink/broken/rust/mini"
  const made = shrinkOut(["dist/vector", "spec", "emit", CONTRACT, "--lang", "rust", "--package", module, "-o", file])
  t.ok(`the test is emitted: ${made}`, readTextOrNull(file) !== null)
  const built = runProcess([runRustc(), "--edition", "2021", "-o", bin, file], "", 100000)
  t.ok("rustc builds it", built.isOk() && built.value.status === 0)
  t.contains("the program alone shrinks", shrinkOut([bin]), `${SAMPLE}\n      ${SMALLEST}\n`)
  t.ok("its directory is removed", runRemove(dir).isOk())
}

/** Runs emitted tests of a broken module with shrinking on, off, and without vector. */
export const main = (): i32 => {
  const t = new Suite("spec/emit shrink run")
  if (!isExecutableSync("dist/vector")) {
    t.skip("a failing sample is shrunk in every language", "no dist/vector: run npm run build")
    return t.done()
  }
  shrinkSwitch(t)
  shrinkAlone(t)
  return t.done()
}
