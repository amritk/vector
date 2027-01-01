import { Suite } from "nish/testing"
import { proveAsk } from "../../src/prove/ask"
import {
  PROVE_PANICS,
  ProveSample,
  ProveTold,
  proveCallText,
  proveConform,
  proveReads,
  proveSamples,
  proveShow,
  proveShowRead,
  proveTell,
  proveToldSample,
} from "../../src/prove/conform"
import { proveLoad } from "../../src/prove/prove"
import { ProveCtx, proveAnyBytes, proveEvaluate } from "../../src/prove/smt"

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
  const xs = proveAnyBytes(c)
  const reads = proveReads(c, xs)
  t.eqI32("a length and three bytes are read", toI32(reads.length), 4)
  const sizes: string[] = ["0", "1", "2", "3", "4"]
  const arrays: string[] = ["[]", "[7]", "[7, 255]", "[7, 255, 0]", ""]
  for (let i = 0; i < sizes.length && i < arrays.length; i++) {
    const asked = proveAsk(
      `${c.lines.join("\n")}\n(assert (and (= ${xs.length} (_ bv${sizes[i]} 32)) (= (select ${xs.at} (_ bv0 32)) #x07) (= (select ${xs.at} (_ bv1 32)) #xff) (= (select ${xs.at} (_ bv2 32)) #x00)))\n(echo "@@Q0")\n(check-sat)\n(get-value (${reads.join(" ")}))\n`,
      1,
    ).expect("z3")
    t.eqStr(`an array of ${sizes[i]}`, proveShowRead(program, "u8[]", reads, asked.answers[0]), arrays[i])
  }

  // `dst` and `src` as one array, and as two that hold the same.
  const writes = proveLoad(NISH, "tests/fixtures/prove/writes-claims.ts").expect("the writes")
  writes.maxLength = 2
  const reverseInto = writes.bySymbol("reverseInto")
  const put = writes.bySymbol("put")
  if (reverseInto === null || put === null) {
    t.fail("writes.ts has reverseInto and put", "not found")
    return t.done()
  }
  const both: ProveSample[] = []
  t.ok("reverseInto is sampled", proveSamples(writes, reverseInto, both).isOk())
  let one = false
  let two = false
  for (const s of both) {
    one = one || (s.args.join(" ") === "[1, 2] dst" && s.expected === "returned with dst = [2, 2]")
    two = two || (s.args[0] !== "dst" && s.args[1] !== "dst" && s.args[1] !== "[]" && s.expected !== PROVE_PANICS)
  }
  t.ok("with one array for both", one)
  t.ok("and with two", two)
  t.eqStr("the compiled reverseInto agrees", proveConform(writes, NISH, both).expect("run"), "")
  t.eqStr(
    "one array given as two would differ",
    proveConform(writes, NISH, [new ProveSample(reverseInto, ["[1, 2]", "dst"], "returned with dst = [2, 1]")]).expect(
      "run",
    ),
    "reverseInto(dst = [1, 2], src = dst) is returned with dst = [2, 1] in vector's model and returned with dst = [2, 2] in the compiled program",
  )

  // Of three arrays, all three are one, and then the first and each other.
  const putLast = writes.bySymbol("putLast")
  const three: ProveSample[] = []
  t.ok("putLast is sampled", putLast !== null && proveSamples(writes, putLast, three).isOk())
  const lent: string[] = []
  for (const s of three) {
    lent.push(s.args.join(" "))
  }
  const corners: string[] = ["[1, 2] a a", "[255, 255] a [128]", "[0, 0] [] a"]
  for (const corner of corners) {
    t.ok(`a sample of three arrays: ${corner}`, lent.indexOf(corner) >= 0)
  }

  const ran = proveEvaluate(writes, put, false, false).expect("put")
  const told: ProveTold = proveTell(ran, put)
  const asked = proveAsk(
    `${ran.c.lines.join("\n")}\n(assert (= ${ran.c.objects[0].length} (_ bv1 32)))\n(assert (= ${ran.args[1].term} (_ bv0 32)))\n(assert (= ${ran.args[2].term} #x07))\n(echo "@@Q0")\n(check-sat)\n(get-value (${told.names().join(" ")}))\n`,
    1,
  ).expect("z3").answers[0]
  const read0 = proveToldSample(writes, told, asked, "")
  t.ok("a model is told as a run", read0 !== null && read0.expected === "returned with xs = [7]")
  const stopped = proveToldSample(writes, told, asked, PROVE_PANICS)
  t.ok("one that panics leaves nothing to tell", stopped !== null && stopped.expected === PROVE_PANICS)
  const unread = new ProveTold(put)
  unread.args.push(["absent"])
  t.ok("a model that leaves out a value is not told", proveToldSample(writes, unread, asked, "") === null)
  const astray = new ProveTold(put)
  astray.args.push(told.args[0])
  astray.refs.push("absent")
  astray.owns.push("0")
  astray.left.push(told.left[0])
  t.ok("nor one that leaves out which array it is", proveToldSample(writes, astray, asked, "returned") === null)
  astray.refs[0] = ""
  t.ok("which is its own without a question", proveToldSample(writes, astray, asked, "returned") !== null)

  const byteAt = bytes.bySymbol("byteAt")
  const writeU16 = bytes.bySymbol("writeU16")
  const clears = bytes.bySymbol("clears")
  if (byteAt === null || writeU16 === null || clears === null) {
    t.fail("bytes.ts has byteAt, writeU16 and clears", "not found")
    return t.done()
  }
  const grows = bytes.bySymbol("grows")
  t.ok("a function that changes a length is not sampled", grows !== null && proveSamples(bytes, grows, []).isErr())
  const cleared: ProveSample[] = []
  t.ok("one that writes is", proveSamples(bytes, clears, cleared).isOk())
  let leaves = false
  for (const s of cleared) {
    leaves = leaves || (s.args[0] === "[1, 2, 3]" && s.expected === "0 with xs = [0, 2, 3]")
  }
  t.ok("with what it leaves in the array", leaves)
  t.eqStr("the compiled clears agrees", proveConform(bytes, NISH, cleared).expect("run"), "")
  t.eqStr(
    "a byte that was not left",
    proveConform(bytes, NISH, [new ProveSample(clears, ["[1, 2]"], "0 with xs = [1, 2]")]).expect("run"),
    "clears(xs = [1, 2]) is 0 with xs = [1, 2] in vector's model and 0 with xs = [0, 2] in the compiled program",
  )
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
  return t.done()
}
