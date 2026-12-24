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
import { ShapeBug, shapeLangs, shapeLive } from "./shapes"

/**
 * A contract over u16[] and u64[] word arrays: one function reverses a u16
 * array, one swaps a u64 array's halves or refuses a long one, one takes an
 * optional u64 array, and one adds 1 to each word of a u32 array. Beside it
 * is the module it tests in each other language. The chacha20 fixture's u32
 * case also runs through the binary in tests/cli/run-chacha20-quarter-round
 * and tests/cli/emit-run-<lang>-words.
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

/** What each language's test says of each bug: the same text in every one of them. */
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

/** The bugs of `lang`'s module, and the results only its test must refuse. */
const wordsEmitBugs = (lang: string): ShapeBug[] => {
  const w = wordsEmitWants()
  if (lang === "python") {
    return [
      wordsBug("rev16 keeps the order", "w[::-1]", "w[:]", w[0]),
      wordsBug("inc32 adds 2", "x + 1 for", "(x + 2) % 2**32 for", w[1]),
      wordsBug("swap64 leaves the halves", "(x << 32 | x >> 32) & 0xFFFFFFFFFFFFFFFF", "x", w[2]),
      wordsBug("two words are refused", "> 2", "> 1", w[3]),
      wordsBug("three are taken", "> 2", "> 3", w[4]),
      wordsBug(
        "a word past its width",
        "x + 1 for",
        "x + 2 for",
        `V-INC32: raised ValueError: word 1 of the result is 4294967296, not an unsigned 32-bit integer\nV-INC32-3: expected "[80000001]", got "[80000004]"`,
      ),
      wordsBug(
        "a negative word",
        "w[::-1]",
        "[x - 1 for x in w[::-1]]",
        `V-REV16: raised ValueError: word 2 of the result is -1, not an unsigned 16-bit integer\nV-REV16-TWICE: raised ValueError: word 0 of the result is -1, not an unsigned 16-bit integer`,
      ),
      wordsBug(
        "words as bytes",
        "return w[::-1]",
        'return b"ab"',
        `V-REV16: expected "[ffff 00ff 0000]", got "b'ab'"\nV-REV16-TWICE: expected "[0001 8000]", got "b'ab'"`,
      ),
    ]
  }
  if (lang === "rust") {
    return [
      wordsBug("rev16 keeps the order", "iter().rev()", "iter()", w[0]),
      wordsBug("inc32 adds 2", "x + 1", "x.wrapping_add(2)", w[1]),
      wordsBug("swap64 leaves the halves", "x.rotate_left(32)", "*x", w[2]),
      wordsBug("two words are refused", "> 2", "> 1", w[3]),
      wordsBug("three are taken", "> 2", "> 3", w[4]),
    ]
  }
  if (lang === "go") {
    return [
      wordsBug("rev16 keeps the order", "w[i])", "w[len(w)-1-i])", w[0]),
      wordsBug("inc32 adds 2", "x + 1", "x + 2", w[1]),
      wordsBug("swap64 leaves the halves", "bits.RotateLeft64(x, 32)", "bits.RotateLeft64(x, 0)", w[2]),
      wordsBug("two words are refused", "> 2", "> 1", w[3]),
      wordsBug("three are taken", "> 2", "> 3", w[4]),
    ]
  }
  if (lang === "java") {
    return [
      wordsBug("rev16 keeps the order", "w[w.length - 1 - i]", "w[i]", w[0]),
      wordsBug("inc32 adds 2", "w[i] + 1", "(w[i] + 2) & 0xffffffffL", w[1]),
      wordsBug("swap64 leaves the halves", "Long.rotateLeft(w[i], 32)", "w[i]", w[2]),
      wordsBug("two words are refused", "> 2", "> 1", w[3]),
      wordsBug("three are taken", "> 2", "> 3", w[4]),
      wordsBug(
        "a word past its width",
        "w[i] + 1",
        "w[i] + 2",
        'V-INC32: wordsInc32 returned 4294967296, outside 0 to 4294967295\nV-INC32-3: expected "[80000001]", got "[80000004]"',
      ),
      wordsBug(
        "a sign-extended word",
        "w[w.length - 1 - i]",
        "(short) w[w.length - 1 - i]",
        "V-REV16: wordsRev16 returned -1, outside 0 to 65535\nV-REV16-TWICE: wordsRev16 returned -32768, outside 0 to 65535",
      ),
      wordsBug(
        "null for an array",
        "return out;\n  }\n\n  public static Optional",
        "return null;\n  }\n\n  public static Optional",
        "V-REV16: wordsRev16 returned null, which is no value of its type\nV-REV16-TWICE: wordsRev16 returned null, which is no value of its type",
      ),
      wordsBug(
        "null for an Optional",
        "return Optional.empty()",
        "return null",
        "V-SWAP64-NULL: wordsSwap64 returned null, where a refusal is Optional.empty()",
      ),
    ]
  }
  return [
    wordsBug("rev16 keeps the order", "w.slice().reverse()", "w.slice()", w[0]),
    wordsBug("inc32 adds 2", "x + 1)", "x + 2)", w[1]),
    wordsBug("swap64 leaves the halves", "(x << 32n) | (x >> 32n)", "x", w[2]),
    wordsBug("two words are refused", "> 2", "> 1", w[3]),
    wordsBug("three are taken", "> 2", "> 3", w[4]),
    wordsBug(
      "a 64-bit word as a number",
      "w.map((x) => (x << 32n) | (x >> 32n))",
      "(Array.from(w, (x) => Number((x << 32n) | (x >> 32n))) as unknown as BigUint64Array)",
      "V-SWAP64: threw RangeError: word 0 of the result is the number 3.521251667300637e+26, not an unsigned 64-bit bigint\nV-SWAP64-HIGH: threw RangeError: word 0 of the result is the number 7.922816251426434e+28, not an unsigned 64-bit bigint\nV-SWAP64-3: threw RangeError: word 0 of the result is the number 3.521251667300637e+26, not an unsigned 64-bit bigint",
    ),
    wordsBug(
      "a signed 32-bit word",
      "w.map((x) => x + 1)",
      "(Array.from(w, (x) => (x + 1) | 0) as unknown as Uint32Array)",
      "V-INC32: threw RangeError: word 1 of the result is the number -1, not an unsigned 32-bit integer\nV-INC32-3: threw RangeError: word 0 of the result is the number -2147483648, not an unsigned 32-bit integer",
    ),
    wordsBug(
      "a 32-bit word past its width",
      "w.map((x) => x + 1)",
      "(Array.from(w, (x) => x + 2) as unknown as Uint32Array)",
      'V-INC32: threw RangeError: word 1 of the result is the number 4294967296, not an unsigned 32-bit integer\nV-INC32-3: expected "[80000001]", got "[80000004]"',
    ),
  ]
}

/** The words as each language's source and every test's text spell them. */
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
  const file = joinPath(dir, "check_test.py")
  writeFileSync(file, "print('PASS')\n", 0o600).expect("write")
  const ran = runWith(new RunRequest(""), new EmitTarget("python", "standalone"), c, file)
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
  for (const lang of shapeLangs()) {
    shapeLive(t, "words", lang, new SampleTable(), wordsEmitBugs(lang))
  }
  wordsRunSilent(t, c)
  wordsEmitDigits(t)
  return t.done()
}
