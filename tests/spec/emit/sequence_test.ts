import { Suite } from "nish/testing"
import { replaceAll } from "nish/text"
import { makeTempDir, readTextOrNull } from "../../../src/core/fs"
import { SampleTable } from "../../../src/spec/check"
import { contractParse } from "../../../src/spec/contract/read"
import { Clause, Contract, Literal, LitKind } from "../../../src/spec/contract/types"
import { EmitOptions, emitProgram, emitRefusals } from "../../../src/spec/emit/emit"
import { emitWriteFile } from "../../../src/spec/emit/file"
import { emitShownArg, emitWordDigits, emitWordsWant } from "../../../src/spec/emit/lit"
import { emitTargetSequenceRefusals } from "../../../src/spec/emit/target"
import { runFormat } from "../../../src/spec/run/command"
import { RunOutcome, runTestFile } from "../../../src/spec/run/run"
import { specTestRepeat } from "../repeat"

// The Nish a sequence emits, run against a correct class and against one
// broken a method at a time: a step for every type a method returns.

const EMIT_SEQ_CONTRACT: string = "tests/fixtures/sequence/contracts/tally.json"
const EMIT_SEQ_MODULE: string = "tests/fixtures/sequence/nish/fix/tally.ts"
const EMIT_SEQ_SHA: string = "0000000000000000000000000000000000000000000000000000000000000000"

/** The fixture's contract with `from` replaced by `to`. */
const emitSeqContract = (text: string, from: string, to: string): Contract =>
  contractParse(from.length === 0 ? text : replaceAll(text, from, to), "tally").expect("parse the tally contract")

/** The contract emitted for a local module, or the refusal's lines. */
const emitSeqProgram = (c: Contract): string => {
  const opts = new EmitOptions(EMIT_SEQ_SHA)
  opts.localModules = ["fix/tally"]
  opts.localImports = ["./tally"]
  const p = emitProgram(c, new SampleTable(), opts)
  return p.isOk() ? p.value : `REFUSED\n${p.error.join("\n")}`
}

/** The verdict of `program` against `module`, then each failed clause as `id: detail`. */
const emitSeqRun = (c: Contract, dir: string, program: string, module: string): string => {
  const wrote = emitWriteFile(`${dir}/tally.ts`, module)
  if (wrote.isErr()) {
    return wrote.error
  }
  const file = `${dir}/tally_check.ts`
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

/** Each way to break the class: what it is, the text replaced, its replacement, and the clauses that fail. */
const emitSeqBugs = (): string[][] => [
  [
    "an add that is dropped",
    "this.added.push(n)",
    "this.start = this.start - 0 * n",
    "Q-1: step 2 of 12 (Q-1-TOTAL), .total(): expected 5, got 2",
  ],
  [
    "an argument misread",
    "this.added.push(toI32(b))",
    "this.added.push(toI32(b) + 1)",
    "Q-1: step 3 of 12 (Q-1-ALL), .addAll(0x0102): expected 8, got 10",
  ],
  [
    "a u64",
    "return toU64(this.total())",
    "return toU64(this.start)",
    "Q-1: step 4 of 12 (Q-1-WIDE), .wide(): expected 8, got 2",
  ],
  [
    "an exact f64",
    "return toF64(this.total()) / toF64(this.added.length + 1)",
    "return toF64(this.total()) / toF64(this.added.length + 1) + 4.440892098500626e-16",
    "Q-1: step 5 of 12 (Q-1-MEAN), .mean(): expected 2, got 2.0000000000000004 (compared bit for bit)",
  ],
  [
    "an f64 past its ulps",
    "return Math.sqrt(toF64(this.total()))",
    "return Math.sqrt(toF64(this.total())) + 8.881784197001252e-16",
    "Q-1: step 6 of 12 (Q-1-ROOT), .root(): expected 2.8284271247461903 within 1 ulps, got 2.828427124746191",
  ],
  [
    "an f64 within its ulps",
    "return Math.sqrt(toF64(this.total()))",
    "return Math.sqrt(toF64(this.total())) + 4.440892098500626e-16",
    "",
  ],
  [
    "an f64 past its tolerance",
    "return toF64(this.total()) / 3.0",
    "return toF64(this.total()) / 3.0 - 0.000000002",
    "Q-1: step 7 of 12 (Q-1-THIRD), .third(): expected 2.6666666667 within 1e-9, got 2.6666666646666664",
  ],
  [
    "an f64 past its tolerance above",
    "return toF64(this.total()) / 3.0",
    "return toF64(this.total()) / 3.0 + 0.000000002",
    "Q-1: step 7 of 12 (Q-1-THIRD), .third(): expected 2.6666666667 within 1e-9, got 2.6666666686666667",
  ],
  [
    "an f64 within its tolerance",
    "return toF64(this.total()) / 3.0",
    "return toF64(this.total()) / 3.0 + 0.0000000005",
    "",
  ],
  [
    "a NaN",
    "return toF64(this.total()) / 3.0",
    "return Math.sqrt(0.0 - toF64(this.total()))",
    "Q-1: step 7 of 12 (Q-1-THIRD), .third(): expected 2.6666666667 within 1e-9, got NaN",
  ],
  [
    "a boolean, in both sequences",
    "return this.added.length === 0",
    "return this.added.length !== 0",
    "Q-1: step 8 of 12 (Q-1-EMPTY), .empty(): expected false, got true\nQ-2: step 1 of 2 (Q-2-EMPTY), .empty(): expected true, got false",
  ],
  [
    "a string",
    "return this.label",
    'return this.label + "b"',
    "Q-1: step 9 of 12 (Q-1-NAME), .name(): expected a, got ab",
  ],
  [
    "bytes",
    "out.push(toU8(n))",
    "out.push(toU8(n + 1))",
    "Q-1: step 10 of 12 (Q-1-SEEN), .seen(): expected 030102, got 040203",
  ],
  [
    "words",
    "out.push(toU32(n))",
    "out.push(toU32(n + 1))",
    "Q-1: step 11 of 12 (Q-1-WORDS), .words(): expected [00000003 00000001 00000002], got [00000004 00000002 00000003]",
  ],
  [
    "null for bytes",
    "if (seen.length === 0) {",
    "if (seen.length >= 0) {",
    "Q-1: step 12 of 12 (Q-1-LAST), .last(): expected 02, got null",
  ],
  [
    "no bytes for null",
    "      return null\n",
    "      const none: u8[] = []\n      return none\n",
    "Q-2: step 2 of 2 (Q-2-LAST), .last(): expected null, got ",
  ],
]

/** The fixture's class, broken one way: the clauses that fail and what each says, and every other passes. */
const emitSeqRuns = (t: Suite, c: Contract, dir: string, program: string, module: string): void => {
  t.eqStr("the correct class passes", emitSeqRun(c, dir, program, module), "SATISFIED")
  for (const b of emitSeqBugs()) {
    const broken = replaceAll(module, b[1], b[2])
    t.ok(`${b[0]} changes the class`, broken !== module)
    const want = b[3].length === 0 ? "SATISFIED" : `VIOLATED\n${b[3]}`
    t.eqStr(b[0], emitSeqRun(c, dir, program, broken), want)
  }
}

/** A sequence and its neighbours in the emitted text. */
const emitSeqText = (t: Suite, c: Contract, program: string): void => {
  t.contains("the class is imported beside the function", program, 'import { Tally, tallyZero } from "./tally";')
  t.contains(
    "the object is the sequence's own",
    program,
    '  const seq_o: Tally = new Tally(2, "a");\n  // 1. Q-1-ADD: add three\n',
  )
  t.contains("so is the next one's", program, '  const seq_o: Tally = new Tally(0, "b");\n')
  t.contains("an unchecked step is only called", program, "\n  seq_o.add(3);\n")
  t.eqLines("each other language refuses the class", emitTargetSequenceRefusals(c, "Rust"), [
    "Tally: a sequence builds it by new Tally and calls it step by step, which is not emitted for Rust yet; emit the Nish test",
  ])
  c.classes = null
  t.eqLines("a contract without a class is not refused", emitTargetSequenceRefusals(c, "Rust"), [])
}

/** The emitter's refusals of a class, and of the names its checks would take. */
const emitSeqRefusals = (t: Suite, text: string): void => {
  const secret = "a Secret in a class that a sequence builds is not emitted yet"
  const kept = emitSeqContract(text, "tallyZero", "tallyNone")
  t.eqLines("the fixture is refused nothing", emitRefusals(kept, ["fix/tally"]), [])
  for (const x of kept.classes ?? []) {
    for (const p of x.make.params) {
      p.type = p.name === "label" ? "secret-bytes" : p.type
    }
    for (const m of x.methods) {
      if (m.name === "seen") {
        m.returns = "secret-bytes"
      }
      for (const p of m.params) {
        p.type = m.name === "addAll" ? "secret-bytes" : p.type
      }
    }
  }
  t.eqLines("a Secret in the class is refused where it is", emitRefusals(kept, ["fix/tally"]), [
    `new Tally(label) is secret-bytes: ${secret}`,
    `Tally.addAll(bytes) is secret-bytes: ${secret}`,
    `Tally.seen's result is secret-bytes: ${secret}`,
  ])
  t.contains(
    "a function named as a sequence's check is refused",
    emitSeqProgram(emitSeqContract(text, "tallyZero", "clause_Q_1")),
    "Q-1: its check would be clause_Q_1, which is a contract function's name",
  )
  t.contains(
    "and a class named so",
    emitSeqProgram(emitSeqContract(text, '"Tally"', '"clause_Q_1"')),
    "Q-1: its check would be clause_Q_1, which is a contract class's name",
  )
  t.ok(
    "a name beside it is not",
    !emitSeqProgram(emitSeqContract(text, "tallyZero", "clause_Q_9")).startsWith("REFUSED"),
  )
}

/** The first argument of the `n`th step of a contract's first sequence. */
const emitSeqArg = (c: Contract, id: string): Literal => {
  for (const k of c.clauses) {
    for (const s of k.steps.filter((x: Clause): boolean => x.args.length > 0)) {
      if (s.id === id) {
        return s.args[0]
      }
    }
  }
  return new Literal(LitKind.Null, "")
}

/** How a failure writes a step's arguments. */
const emitSeqShown = (t: Suite, text: string): void => {
  const hex64 = specTestRepeat("ab", 64)
  const cases: string[][] = [
    ["bytes", '{"hex": "0102"}', "0x0102"],
    ["no bytes", '{"hex": ""}', "0x"],
    ["64 bytes", `{"hex": "${hex64}"}`, `0x${hex64}`],
    ["65 bytes", `{"hex": "${hex64}cd"}`, `0x${hex64}... (65 bytes)`],
    ["bytes as text", '{"ascii": "ab"}', "0x6162"],
    ["an integer", '{"int": -7}', "-7"],
    ["true", '{"bool": true}', "true"],
    ["false", '{"bool": false}', "false"],
    ["a string", '{"str": "a\\"b"}', '"a\\"b"'],
    ["null", '{"null": true}', "null"],
  ]
  for (const row of cases) {
    const c = contractParse(replaceAll(text, EMIT_SEQ_ADDED, row[1]), "tally")
    t.eqStr(`shown: ${row[0]}`, c.isErr() ? c.error.join("; ") : emitShownArg(emitSeqArg(c.value, "Q-1-ALL")), row[2])
  }
  const words = new Literal(LitKind.Null, "")
  words.words = ["0x00000003", "00000001"]
  t.eqStr("words as the helpers print them", emitWordsWant(words), "[00000003 00000001]")
  t.eqStr("a word loses its 0x", emitWordDigits("0x0a"), "0a")
  t.eqStr("a word without one is kept", emitWordDigits("0a"), "0a")
}

/** `addAll`'s argument in the fixture's contract. */
const EMIT_SEQ_ADDED: string = `{
              "hex": "0102"
            }`

/** Sequences in the Nish emitter, run on a correct class and on broken ones. */
export const main = (): i32 => {
  const t = new Suite("spec/emit sequence")
  const text = readTextOrNull(EMIT_SEQ_CONTRACT) ?? ""
  const module = readTextOrNull(EMIT_SEQ_MODULE) ?? ""
  t.ok("the fixture holds the bytes addAll takes", text.indexOf(EMIT_SEQ_ADDED) > 0)
  const c = emitSeqContract(text, "", "")
  const program = emitSeqProgram(c)
  t.ok("the program emits", !program.startsWith("REFUSED"))
  const d = makeTempDir("vector-emit-sequence-")
  if (d.isErr()) {
    t.fail("a temp dir", d.error)
    return t.done()
  }
  emitSeqRuns(t, c, d.value, program, module)
  emitSeqText(t, c, program)
  emitSeqRefusals(t, text)
  emitSeqShown(t, text)
  return t.done()
}
