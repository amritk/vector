import { readFileSync, writeFileSync } from "nish:fs"
import { Suite } from "nish/testing"
import { joinPath, makeTempDir } from "../../../src/core/fs"
import { runProcess } from "../../../src/core/process"
import { SampleTable } from "../../../src/spec/check"
import { contractParse } from "../../../src/spec/contract/read"
import { Contract, Literal, LitKind } from "../../../src/spec/contract/types"
import { EmitOptions, emitProgram } from "../../../src/spec/emit/emit"
import { emitWriteFile } from "../../../src/spec/emit/file"
import { emitWordDigits, emitWordsList, emitWordsWant } from "../../../src/spec/emit/lit"
import { EmitTarget } from "../../../src/spec/emit/target"
import { RunRequest, runFormat, runWith } from "../../../src/spec/run/command"
import { RunOutcome, runTestFile } from "../../../src/spec/run/run"
import { ShapeBug, shapeLive } from "./shapes"

/**
 * A contract over u16[] and u64[] word arrays: one function reverses a u16
 * array, one swaps a u64 array's halves or refuses a long one, one takes an
 * optional u64 array, and one adds 1 to each word of a u32 array. Beside it
 * is the module it tests in Rust. The chacha20 fixture's u32
 * case also runs through the binary in tests/cli/run-chacha20-quarter-round
 * and tests/cli/emit-run-rust-words.
 */
const WORDS_EMIT_C: string = "tests/spec/emit/fixtures/words/words.json"

/**
 * The module the contract tests: right when `bug` is "", or with one function
 * wrong: "rev16" keeps the order, "inc32" adds 2, "swap64" leaves the halves,
 * "refuse64" refuses two words (null where an array is expected), and
 * "accept64" takes three (an array where null is expected).
 */
const wordsEmitModule = (bug: string): string => `export const wordsRev16 = (w: u16[]): u16[] => {
  const out: u16[] = []
  for (let i = w.length - 1; i >= 0; i--) {
    out.push(w[${bug === "rev16" ? "w.length - 1 - i" : "i"}])
  }
  return out
}

export const wordsSwap64 = (w: u64[]): u64[] | null => {
  if (w.length > ${bug === "refuse64" ? 1 : bug === "accept64" ? 3 : 2}) {
    return null
  }
  const out: u64[] = []
  for (const x of w) {
    out.push(${bug === "swap64" ? "x" : "(x << toU64(32)) | (x >> toU64(32))"})
  }
  return out
}

export const wordsCount64 = (w: u64[] | null): i32 => (w === null ? -1 : w.length)

export const wordsInc32 = (w: u32[]): u32[] => {
  const out: u32[] = []
  for (const x of w) {
    out.push(x + toU32(${bug === "inc32" ? 2 : 1}))
  }
  return out
}
`

/**
 * The verdict of the emitted test run against the module with `bug`, then
 * each failed clause as `id: detail`, or the failure.
 */
const wordsEmitRun = (c: Contract, dir: string, program: string, bug: string): string => {
  const wrote = emitWriteFile(`${dir}/words.ts`, wordsEmitModule(bug))
  if (wrote.isErr()) {
    return wrote.error
  }
  const file = `${dir}/words_check.ts`
  const w = emitWriteFile(file, program)
  if (w.isErr()) {
    return w.error
  }
  const r = runTestFile(c, file, ".nish/bin/nish", 110000, false)
  if (r.isErr()) {
    return r.error
  }
  if (r.value.verdict.status === "ERROR") {
    return runFormat(r.value, "text")
  }
  let out = r.value.verdict.status
  for (const k of r.value.clauses) {
    if (k.outcome === RunOutcome.Fail) {
      out = `${out}\n${k.id}: ${k.detail}`
    }
  }
  return out
}

/** What the Rust test says of each bug. */
const wordsEmitWants = (): string[] => [
  `V-REV16: expected "[ffff 00ff 0000]", got "[0000 00ff ffff]"`,
  `V-INC32: expected "[00000001 ffffffff]", got "[00000002 00000000]"\nV-INC32-3: expected "[80000001]", got "[80000004]"`,
  `V-SWAP64: expected "[89abcdef01234567 ffffffff00000000]", got "[0123456789abcdef 00000000ffffffff]"\nV-SWAP64-3: expected "[89abcdef01234567]", got "[0123456789abcdef]"`,
  `V-SWAP64: expected "[89abcdef01234567 ffffffff00000000]", got "null"`,
  `V-SWAP64-NULL: expected "null", got "[0000000100000000 0000000200000000 0000000300000000]"`,
]

/** The bug titled `title`: `from` for `to`, failing as `want`. */
const wordsBug = (title: string, from: string, to: string, want: string): ShapeBug =>
  new ShapeBug(title, from, to, want)

/** The bugs of `fixtures/words/words.rs`. */
const wordsEmitBugs = (): ShapeBug[] => {
  const w = wordsEmitWants()
  return [
    wordsBug("rev16 keeps the order", "iter().rev()", "iter()", w[0]),
    wordsBug("inc32 adds 2", "x + 1", "x.wrapping_add(2)", w[1]),
    wordsBug("swap64 leaves the halves", "x.rotate_left(32)", "*x", w[2]),
    wordsBug("two words are refused", "> 2", "> 1", w[3]),
    wordsBug("three are taken", "> 2", "> 3", w[4]),
  ]
}

/** The words as Rust source and every test's text spell them. */
const wordsEmitDigits = (t: Suite): void => {
  const lit = new Literal(LitKind.Words32, "")
  lit.words = ["0x0000000f", "0xffffffff"]
  t.eqStr("a word's digits", emitWordDigits("0x0000000f"), "0000000f")
  t.eqStr("a word without its 0x", emitWordDigits("00ff"), "00ff")
  t.eqStr("words as Rust literals", emitWordsList(lit, "u32"), "0x0000000fu32, 0xffffffffu32")
  t.eqStr("words as a test prints them", emitWordsWant(lit), "[0000000f ffffffff]")
}

/** `runWith` judges the file it is given: one that prints no transcript is an error, not a pass. */
const wordsRunSilent = (t: Suite, c: Contract): void => {
  const dir = makeTempDir("vector-shape-").expect("temp")
  const file = joinPath(dir, "check_test.rs")
  writeFileSync(file, 'fn main() {\n    println!("PASS");\n}\n', 0o600).expect("write")
  const ran = runWith(new RunRequest(""), new EmitTarget("rust", "standalone"), c, file)
  t.eqStr("a test with no transcript", ran.isErr() ? ran.error : ran.value.verdict.status, "ERROR")
  runProcess(["rm", "-rf", dir], "", 10000).expect("rm")
}

/** Word arrays in every emitter. */
export const main = (): i32 => {
  const t = new Suite("spec/emit words")

  const c = contractParse(readFileSync(WORDS_EMIT_C).expect("the words contract"), "words").expect("parse it")
  const opts = new EmitOptions("0000000000000000000000000000000000000000000000000000000000000000")
  opts.localModules = ["fixture/words"]
  opts.localImports = ["./words"]
  const p = emitProgram(c, new SampleTable(), opts)
  t.ok("the program emits", p.isOk())
  if (p.isErr()) {
    return t.done()
  }
  const program = p.value
  t.contains("a u16 word is typed", program, "(toU16(0) + 0xffff)")
  t.contains("a u64 word that fits 32 bits", program, "(toU64(0) + 0xffffffff)")
  t.contains("a u64 word over 32 bits", program, "(((toU64(0) + 0x01234567) << toU64(32)) | (toU64(0) + 0x89abcdef))")
  t.contains("u16 results are compared as text", program, "wordsHex16(wordsRev16(")
  t.contains("an expected u64 array", program, '"[89abcdef01234567 ffffffff00000000]"')
  t.contains("an expected refusal", program, '(toU64(0) + 0x00000003)])), "null")')
  t.contains("an absent u64 argument", program, "wordsCount64(null), -1)")
  t.contains(
    "an expected u32 array",
    program,
    'wordsHex32(wordsInc32([(toU32(0) + 0x00000000), (toU32(0) + 0xfffffffe)])), "[00000001 ffffffff]")',
  )

  const dir = makeTempDir("vector-words-emit-").expect("a scratch directory")
  t.eqStr("the right module satisfies it", wordsEmitRun(c, dir, program, ""), "SATISFIED")
  const bugs: string[] = ["rev16", "inc32", "swap64", "refuse64", "accept64"]
  const failed = wordsEmitWants()
  for (let i = 0; i < bugs.length; i++) {
    t.eqStr(
      `a module with ${bugs[i]} wrong violates it`,
      wordsEmitRun(c, dir, program, bugs[i]),
      `VIOLATED\n${failed[i]}`,
    )
  }
  shapeLive(t, "words", new SampleTable(), wordsEmitBugs())
  wordsRunSilent(t, c)
  wordsEmitDigits(t)
  return t.done()
}
