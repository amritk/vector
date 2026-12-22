import { Suite } from "nish/testing"
import { proveAsk } from "../../src/prove/ask"
import { ProveSample, proveCallText, proveConform, proveSamples, proveShow } from "../../src/prove/conform"
import { proveLoad } from "../../src/prove/prove"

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
  t.ok("an array has no model to sample", proveSamples(program, total, []).isErr())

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
  t.ok("a compiler that cannot run", proveConform(program, "tests/absent", samples).isErr())
  return t.done()
}
