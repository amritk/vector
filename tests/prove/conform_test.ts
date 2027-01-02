import { Suite } from "nish/testing"
import { proveAsk } from "../../src/prove/ask"
import {
  ProveSample,
  proveCallText,
  proveConform,
  proveNormalize,
  proveReads,
  proveSamples,
  proveShow,
  proveShowRead,
} from "../../src/prove/conform"
import { proveLoad } from "../../src/prove/prove"
import { ProveCtx, ProveVal, proveDeclare } from "../../src/prove/smt"

const NISH: string = ".nish/bin/nish"

export const main = (): i32 => {
  const t = new Suite("prove/conform")
  const types: string[] = [
    "i32",
    "i32",
    "i64",
    "u64",
    "u32",
    "u8",
    "u16",
    "boolean",
    "boolean",
    "i32",
    "u8",
    "u8",
    "i32",
  ]
  const atoms: string[] = [
    "#xffffffff",
    "#x7fffffff",
    "#x8000000000000000",
    "#xffffffffffffffff",
    "#xffffffff",
    "#x0a",
    "#xbeef",
    "true",
    "maybe",
    "#xff",
    "#b00000001",
    "#xzz",
    "",
  ]
  const shown: string[] = [
    "-1",
    "2147483647",
    "-9223372036854775808",
    "18446744073709551615",
    "4294967295",
    "10",
    "48879",
    "true",
    "",
    "",
    "",
    "",
    "",
  ]
  for (let i = 0; i < types.length && i < atoms.length && i < shown.length; i++) {
    t.eqStr(`${atoms[i]} as ${types[i]}`, proveShow(types[i], atoms[i]), shown[i])
  }

  t.eqStr("a negative ranged value", proveShow("integer<-9, 9>", "#xfffffff8"), "-8")

  const rejected = proveAsk('(assert (> y 0))\n(echo "@@Q0")\n(check-sat)\n', 1)
  t.ok("a line z3 rejects is a tool failure", rejected.isErr() && rejected.error.indexOf("z3 rejected") === 0)
  t.ok(
    "no model after unsat is not one",
    proveAsk('(declare-const x Bool)\n(assert false)\n(echo "@@Q0")\n(check-sat)\n(get-value (x))\n', 1).isOk(),
  )

  const program = proveLoad(NISH, "tests/fixtures/prove/bad-claims.ts").expect("the program")
  const ratio = program.bySymbol("ratio")
  const half = program.bySymbol("half")
  const total = program.bySymbol("total")
  if (ratio === null || half === null || total === null) {
    t.fail("bad.ts has ratio, half and total", "not found")
    return t.done()
  }
  t.eqStr("a call", proveCallText(ratio, ["7", "-2"]), "ratio(a = 7, b = -2)")

  const samples: ProveSample[] = []
  t.ok("ratio is sampled", proveSamples(program, ratio, samples).isOk())
  let byZero = false
  let lowest = false
  let answers: u32 = 0
  for (const s of samples) {
    byZero = byZero || (s.args[1] === "0" && s.expected === "a panic")
    lowest = lowest || (s.args.join(" ") === "-2147483648 -1" && s.expected === "a panic")
    answers = answers + (s.expected === "a panic" ? 0 : 1)
  }
  t.ok("a sample divides by zero", byZero)
  t.ok("a sample divides the lowest i32 by -1", lowest)
  t.ok("samples that answer", answers > 3)
  t.eqStr("the compiled ratio agrees", proveConform(program, NISH, samples).expect("run"), "")
  const endless = proveLoad(NISH, "tests/fixtures/prove/endless-claims.ts").expect("the loops")
  const slow = endless.bySymbol("slow")
  t.ok(
    "a function vector can run on no input is not one it has checked",
    slow !== null && proveSamples(endless, slow, []).isErr(),
  )
  t.ok("an array of i32 has no model to sample", proveSamples(program, total, []).isErr())

  t.eqStr(
    "a wrong answer",
    proveConform(program, NISH, [new ProveSample(half, ["-7"], "-3"), new ProveSample(half, ["-7"], "-4")]).expect(
      "run",
    ),
    "half(a = -7) is -4 in vector's model and -3 in the compiled program",
  )
  t.eqStr(
    "a panic the program does not have",
    proveConform(program, NISH, [new ProveSample(half, ["8"], "a panic")]).expect("run"),
    "half(a = 8) is a panic in vector's model and 4 in the compiled program",
  )
  t.eqStr(
    "a panic the model does not have",
    proveConform(program, NISH, [new ProveSample(ratio, ["8", "0"], "0")]).expect("run"),
    "ratio(a = 8, b = 0) is 0 in vector's model and a panic in the compiled program",
  )

  const bytes = proveLoad(NISH, "tests/fixtures/prove/bytes-bad-claims.ts").expect("the bytes")
  bytes.maxLength = 3
  const c = new ProveCtx(bytes, false)
  const xs = proveDeclare(c, "u8[]")
  const reads = proveReads(c, new ProveVal("u8[]", xs))
  t.eqI32("a length and three bytes are read", toI32(reads.length), 4)
  t.eqStr("a value is read as itself", proveReads(c, new ProveVal("i32", "x")).join(" "), "x")
  const sizes: string[] = ["0", "1", "2", "3", "4"]
  const arrays: string[] = ["[]", "[7]", "[7, 255]", "[7, 255, 0]", ""]
  for (let i = 0; i < sizes.length && i < arrays.length; i++) {
    const asked = proveAsk(
      `${c.lines.join("\n")}\n(assert (and (= (bytesLen ${xs}) (_ bv${sizes[i]} 32)) (= (select (bytesAt ${xs}) (_ bv0 32)) #x07) (= (select (bytesAt ${xs}) (_ bv1 32)) #xff) (= (select (bytesAt ${xs}) (_ bv2 32)) #x00)))\n(echo "@@Q0")\n(check-sat)\n(get-value (${reads.join(" ")}))\n`,
      1,
    ).expect("z3")
    t.eqStr(`an array of ${sizes[i]}`, proveShowRead(program, "u8[]", reads, asked.answers[0]), arrays[i])
  }

  const byteAt = bytes.bySymbol("byteAt")
  const writeU16 = bytes.bySymbol("writeU16")
  const clears = bytes.bySymbol("clears")
  if (byteAt === null || writeU16 === null || clears === null) {
    t.fail("bytes.ts has byteAt, writeU16 and clears", "not found")
    return t.done()
  }
  t.ok("a function that writes is not sampled", proveSamples(bytes, clears, []).isErr())
  const read: ProveSample[] = []
  t.ok("byteAt is sampled", proveSamples(bytes, byteAt, read).isOk())
  let full = false
  let empty = false
  for (const s of read) {
    full = full || (s.args[0] === "[1, 2, 3]" && s.expected !== "a panic")
    empty = empty || (s.args[0] === "[]" && s.expected === "a panic")
  }
  t.ok("a sample reads a full array", full)
  t.ok("a sample reads an empty one", empty)
  t.eqStr("the compiled byteAt agrees", proveConform(bytes, NISH, read).expect("run"), "")
  t.eqStr(
    "a wrong byte",
    proveConform(bytes, NISH, [new ProveSample(byteAt, ["[1, 2]", "1"], "1")]).expect("run"),
    "byteAt(xs = [1, 2], i = 1) is 1 in vector's model and 2 in the compiled program",
  )
  t.eqStr(
    "a read past the end the model lets through",
    proveConform(bytes, NISH, [new ProveSample(byteAt, ["[1, 2]", "2"], "0")]).expect("run"),
    "byteAt(xs = [1, 2], i = 2) is 0 in vector's model and a panic in the compiled program",
  )
  t.eqStr(
    "a wrong array",
    proveConform(bytes, NISH, [
      new ProveSample(writeU16, ["258"], "[1, 2]"),
      new ProveSample(writeU16, ["258"], "[2, 1]"),
    ]).expect("run"),
    "writeU16(v = 258) is [2, 1] in vector's model and [1, 2] in the compiled program",
  )

  // One wrong answer for each form of guards.ts: what the program did is read, whatever the model said.
  const guards = proveLoad(NISH, "tests/fixtures/prove/guards-claims.ts").expect("the guards")
  const names: string[] = [
    "atLeast",
    "atLeast",
    "notInFour",
    "falls",
    "falls",
    "weight",
    "weight",
    "kindOf",
    "kindOf",
    "isOn",
    "digit",
    "digit",
    "leadingZeros",
    "steps",
  ]
  const given: string[][] = [
    ['"a message"', "1", "2"],
    ['"a message"', "2", "2"],
    ["3"],
    ["1"],
    ["4"],
    ["Kind.Top"],
    ["new Array<Kind>(1)[0]"],
    ["-5"],
    ["5"],
    ["Level.On"],
    ["4"],
    ["5"],
    ["0"],
    ["7"],
  ]
  const right: string[] = [
    "a panic",
    "returned",
    "a panic",
    "3",
    "5",
    "3",
    "7",
    "Kind.Low",
    "Kind.Top",
    "true",
    "255",
    "a panic",
    "32",
    "35",
  ]
  for (let i = 0; i < names.length && i < given.length && i < right.length; i++) {
    const fn = guards.bySymbol(names[i])
    if (fn === null) {
      t.fail(names[i], "not found")
      continue
    }
    const call = proveCallText(fn, given[i])
    t.eqStr(`${call} agrees`, proveConform(guards, NISH, [new ProveSample(fn, given[i], right[i])]).expect("run"), "")
    const wrong = right[i] === "a panic" ? "returned" : "a panic"
    t.eqStr(
      `${call} does not`,
      proveConform(guards, NISH, [new ProveSample(fn, given[i], wrong)]).expect("run"),
      `${call} is ${wrong} in vector's model and ${right[i]} in the compiled program`,
    )
  }
  const weight = guards.bySymbol("weight")
  const weighed: ProveSample[] = []
  t.ok("an enum is sampled", weight !== null && proveSamples(guards, weight, weighed).isOk())
  const kinds: string[] = []
  for (const s of weighed) {
    kinds.push(s.args[0])
  }
  for (const kind of ["Kind.Low", "Kind.Mid", "Kind.High", "Kind.Top", "new Array<Kind>(1)[0]"]) {
    t.ok(`with ${kind}`, kinds.indexOf(kind) >= 0)
  }
  t.ok("a compiler that cannot run", proveConform(program, "tests/absent", samples).isErr())
  const paths: string[] = ["/a/./b/../c", "/a//b/", "/../a", "/", "/a/..b"]
  const kept: string[] = ["/a/c", "/a/b", "/a", "/", "/a/..b"]
  for (let i = 0; i < paths.length; i++) {
    t.eqStr(`${paths[i]} without its dots`, proveNormalize(paths[i]), kept[i])
  }
  return t.done()
}
