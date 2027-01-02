import { Suite } from "nish/testing"
import { proveAsk } from "../../../src/prove/ask"
import { IrModelCtx, IrModelVal, irModelRefusal } from "../../../src/prove/ir/modelctx"
import { IrModelEntry, irModelInputs } from "../../../src/prove/ir/modelinput"
import { irModelAddress, irModelLoad } from "../../../src/prove/ir/modelmemory"
import { irModelConst } from "../../../src/prove/ir/modelterm"
import { irModelPoint } from "../../../src/prove/ir/modelvalue"
import { irTextRead } from "../../../src/prove/ir/text"
import { IrFact, IrFactKind, IrFacts, IrLength, IrModule, IrType, IrTypeKind } from "../../../src/prove/ir/types"

const text: string = `%struct.nish_array = type { i64, i64, i8* }
%short = type { i64, i64 }
%packed = type <{ i64, i64, i8* }>
%narrow = type { i64, i32, i8* }
%flat = type { i64, i64, i64 }
declare void @int(i32)
declare void @byte(i8)
declare void @bit(i1)
declare void @half(double)
declare void @nish(%struct.nish_array*)
declare void @short(%short*)
declare void @packed(%packed*)
declare void @narrow(%narrow*)
declare void @flat(%flat*)
declare void @slice(ptr, i64)
declare void @slim(ptr, i32)
declare void @c(ptr, i32)
declare void @three(ptr, i64, i64)
declare void @open(%nobody*)
`

const made = (name: string, kind: IrFactKind, bits: i32, signed: boolean, min: string, max: string): IrFact => {
  const f = new IrFact(name, kind)
  f.bits = bits
  f.signed = signed
  f.min = min
  f.max = max
  return f
}

const list = (name: string, length: IrLength, max: i64, min: string, high: string): IrFact => {
  const f = made(name, IrFactKind.Array, 16, true, min, high)
  f.length = length
  f.lengthParam = length === IrLength.Param ? "n" : ""
  f.maxLength = max
  return f
}

const oneOf = (name: string, members: string[]): IrFact => {
  const f = made(name, IrFactKind.Enum, 32, true, "0", "0")
  f.members = members
  return f
}

const open = (c: IrModelCtx, fn: string, names: string[], facts: IrFact[]): Result<IrModelEntry, string> => {
  const m = c.modules[0]
  const at = m.functionAt.get(fn) ?? -1
  if (at < 0) {
    return Err(irModelRefusal(c, "no such function in the test"))
  }
  return irModelInputs(c, m, m.functions[at], names, new IrFacts(facts))
}

const fresh = (): IrModelCtx => {
  const m: IrModule = irTextRead("m.ll", text).expect("it reads")
  return new IrModelCtx([m])
}

class Row {
  name: string
  cond: string
  want: string

  constructor(name: string, cond: string, want: string) {
    this.name = name
    this.cond = cond
    this.want = want
  }
}

const settle = (t: Suite, c: IrModelCtx, rows: Row[]): void => {
  const script: string[] = [c.defs.join("\n")]
  for (const r of rows) {
    script.push(`(push)\n(assert ${r.cond})\n(echo "@@Q${script.length - 1}")\n(check-sat)\n(pop)`)
  }
  const run = proveAsk(`${script.join("\n")}\n`, rows.length).expect("z3 takes the script")
  for (let i = 0; i < rows.length; i++) {
    t.eqStr(rows[i].name, run.answers[i].result, rows[i].want)
  }
}

class Refused {
  fn: string
  names: string[]
  facts: IrFact[]
  want: string

  constructor(fn: string, names: string[], facts: IrFact[], want: string) {
    this.fn = fn
    this.names = names
    this.facts = facts
    this.want = want
  }
}

const int = (bits: i32): IrType => {
  const type = new IrType(IrTypeKind.Int)
  type.bits = bits
  return type
}

const load = (c: IrModelCtx, bits: i32, ptr: IrModelVal): string =>
  irModelLoad(c, int(bits), ptr, 1).expect("it loads").bits.term

// A scalar parameter, and values on each side of what it may be.
const scalars = (t: Suite): void => {
  const a = fresh()
  const x = open(a, "int", ["x"], [made("x", IrFactKind.Int, 32, true, "-2", "5")]).expect("an int").inputs[0]
  t.eqI32("an integer has the width of the IR's", x.bits, 32)
  settle(t, a, [
    new Row("below the least", `(= ${x.value} (bvneg (_ bv3 32)))`, "unsat"),
    new Row("the least", `(= ${x.value} (bvneg (_ bv2 32)))`, "sat"),
    new Row("the greatest", `(= ${x.value} (_ bv5 32))`, "sat"),
    new Row("above the greatest", `(= ${x.value} (_ bv6 32))`, "unsat"),
  ])
  const b = fresh()
  const u = open(b, "byte", ["x"], [made("x", IrFactKind.Int, 8, false, "3", "200")]).expect("a byte").inputs[0]
  settle(t, b, [
    new Row("unsigned, below", `(= ${u.value} #x02)`, "unsat"),
    new Row("unsigned, the least", `(= ${u.value} #x03)`, "sat"),
    new Row("unsigned, the greatest", `(= ${u.value} #xc8)`, "sat"),
    new Row("unsigned, above", `(= ${u.value} #xc9)`, "unsat"),
  ])
  const d = fresh()
  const e = open(d, "int", ["x"], [oneOf("x", ["-7", "9"])]).expect("an enum").inputs[0]
  settle(t, d, [
    new Row("a member", `(= ${e.value} (bvneg (_ bv7 32)))`, "sat"),
    new Row("another member", `(= ${e.value} (_ bv9 32))`, "sat"),
    new Row("no member", `(= ${e.value} (_ bv0 32))`, "unsat"),
  ])
  const f = fresh()
  const flag = made("x", IrFactKind.Bool, 0, false, "0", "0")
  const wide = open(f, "byte", ["x"], [flag]).expect("a boolean").inputs[0]
  const thin = open(f, "bit", ["x"], [flag]).expect("a boolean").inputs[0]
  settle(t, f, [
    new Row("a byte boolean is 1", `(= ${wide.value} #x01)`, "sat"),
    new Row("and never 2", `(= ${wide.value} #x02)`, "unsat"),
    new Row("a bit boolean is 1", `(= ${thin.value} #b1)`, "sat"),
    new Row("or 0", `(= ${thin.value} #b0)`, "sat"),
  ])
}

const nish = (t: Suite): void => {
  const c = fresh()
  const e = open(c, "nish", ["a"], [list("a", IrLength.Own, 3, "-9", "9")]).expect("an array")
  const a = e.inputs[0]
  const header = e.values[0]
  const at = header.places[0].object
  const held = load(c, 64, header)
  const word = load(c, 64, irModelPoint(at, irModelConst(64, 8), -1))
  const ptr = irModelLoad(c, new IrType(IrTypeKind.Ptr), irModelPoint(at, irModelConst(64, 16), -1), 8).expect("data")
  const start = irModelAddress(c, ptr).term
  const second = load(c, 16, irModelPoint(at - 1, irModelConst(64, 2), -1))
  settle(t, c, [
    new Row("the header holds the length", `(not (= ${held} ${a.length}))`, "unsat"),
    new Row("the longest", `(= ${a.length} (_ bv3 64))`, "sat"),
    new Row("longer than that", `(= ${a.length} (_ bv4 64))`, "unsat"),
    new Row("the second word is anything", `(= ${word} (_ bv77 64))`, "sat"),
    new Row("an empty array may have no elements", `(= ${start} (_ bv0 64))`, "sat"),
    new Row("any other has some", `(and (= ${a.length} (_ bv1 64)) (= ${start} (_ bv0 64)))`, "unsat"),
    new Row("an element in range", `(and (= ${a.length} (_ bv2 64)) (= ${second} #x0009))`, "sat"),
    new Row("an element out of it", `(and (= ${a.length} (_ bv2 64)) (= ${second} #x000a))`, "unsat"),
    new Row("an element below it", `(and (= ${a.length} (_ bv2 64)) (= ${second} #xfff6))`, "unsat"),
    new Row(
      "elements are little endian",
      `(and (= ${a.length} (_ bv2 64)) (not (= ${second} (concat (select ${a.bytes} (_ bv3 64)) (select ${a.bytes} (_ bv2 64))))))`,
      "unsat",
    ),
  ])
  t.eqStr("the header says what it is", c.objects[at].name, "the header of a")
}

const rust = (t: Suite): void => {
  const c = fresh()
  const e = open(c, "slice", ["a", "a"], [list("a", IrLength.Own, 3, "-32768", "32767")]).expect("a slice")
  const size = c.objects[e.values[0].places[0].object].size.term
  const start = irModelAddress(c, e.values[0]).term
  const length = e.values[1].bits.term
  settle(t, c, [
    new Row("the length is the second", `(not (= ${length} ${e.inputs[0].length}))`, "unsat"),
    new Row("its size", `(not (= ${size} (bvmul (_ bv2 64) ${length})))`, "unsat"),
    new Row("longer than allowed", `(= ${length} (_ bv4 64))`, "unsat"),
    new Row("never null", `(= ${start} (_ bv0 64))`, "unsat"),
    new Row("aligned to its elements", `(= ((_ extract 0 0) ${start}) #b1)`, "unsat"),
  ])
  t.eqI32("elements that hold anything have no range", c.objects[e.values[0].places[0].object].elemBits, 0)
}

const inC = (t: Suite): void => {
  for (const signed of [true, false]) {
    const c = fresh()
    const n = made("n", IrFactKind.Int, 32, signed, signed ? "-5" : "0", signed ? "9" : "4294967295")
    const e = open(c, "c", ["a", "n"], [list("a", IrLength.Param, 4, "0", "1"), n]).expect("a pointer and a length")
    const a = e.inputs[0]
    const value = e.inputs[1].value
    const start = irModelAddress(c, e.values[0]).term
    const size = c.objects[e.values[0].places[0].object].size.term
    settle(t, c, [
      new Row("the length is the other parameter", `(and (= ${value} (_ bv4 32)) (= ${size} (_ bv8 64)))`, "sat"),
      new Row("and nothing else", `(and (= ${value} (_ bv4 32)) (not (= ${a.length} (_ bv4 64))))`, "unsat"),
      new Row("longer than allowed", `(= ${value} (_ bv5 32))`, "unsat"),
      new Row("null when empty", `(= ${start} (_ bv0 64))`, "sat"),
      new Row("null only then", `(and (= ${value} (_ bv1 32)) (= ${start} (_ bv0 64)))`, "unsat"),
      new Row("a negative length", `(= ${value} (bvneg (_ bv1 32)))`, signed ? "sat" : "unsat"),
      new Row("is none", `(and (= ${value} (bvneg (_ bv1 32))) (not (= ${a.length} (_ bv0 64))))`, "unsat"),
    ])
  }
}

const refusals = (t: Suite): void => {
  const x = made("x", IrFactKind.Int, 32, true, "0", "9")
  const own = list("a", IrLength.Own, 3, "0", "9")
  const counted = list("a", IrLength.Param, 3, "0", "9")
  const n = made("n", IrFactKind.Int, 32, true, "0", "9")
  const odd = list("a", IrLength.Own, 3, "0", "9")
  odd.bits = 24
  const source = "whose type in the IR is not the one in the source"
  const layout = "the parameter a, which is not laid out as an array"
  const most: i64 = 549755813888
  const rows: Refused[] = [
    new Refused("int", [""], [x], "parameter 1 of the IR function, which no parameter in the source names"),
    new Refused("int", [], [x], "parameter 1 of the IR function, which no parameter in the source names"),
    new Refused("slice", ["a", "b"], [own], "parameter 2 of the IR function, which no parameter in the source names"),
    new Refused("int", ["x"], [x, n], "the parameter n, which the IR function does not have"),
    new Refused("byte", ["x"], [x], `the parameter x, ${source}`),
    new Refused("half", ["x"], [x], `the parameter x, ${source}`),
    new Refused("int", ["x"], [made("x", IrFactKind.Bool, 0, false, "0", "0")], `the parameter x, ${source}`),
    new Refused("slice", ["x", "x"], [x], "the parameter x, which is 2 parameters of the IR function"),
    new Refused("short", ["a"], [own], layout),
    new Refused("packed", ["a"], [own], layout),
    new Refused("narrow", ["a"], [own], layout),
    new Refused("flat", ["a"], [own], layout),
    new Refused("open", ["a"], [own], layout),
    new Refused("int", ["a"], [own], layout),
    new Refused("slim", ["a", "a"], [own], layout),
    new Refused("three", ["a", "a", "a"], [own], layout),
    new Refused("nish", ["a"], [counted], "the parameter a, whose length no integer parameter gives"),
    new Refused("nish", ["a"], [list("a", IrLength.None, 3, "0", "9")], layout),
    new Refused("nish", ["a"], [odd], "the parameter a, an array of 24 bit elements"),
    new Refused(
      "nish",
      ["a"],
      [list("a", IrLength.Own, -1, "0", "9")],
      "the parameter a, an array of up to -1 elements",
    ),
    new Refused(
      "nish",
      ["a"],
      [list("a", IrLength.Own, most + 1, "0", "9")],
      "the parameter a, an array of up to 549755813889 elements",
    ),
    new Refused("nish", ["a"], [list("a", IrLength.Own, most, "0", "9")], "modelled"),
  ]
  for (const r of rows) {
    const got = open(fresh(), r.fn, r.names, r.facts)
    const want = r.want === "modelled" ? r.want : `m.ll:0: UNSUPPORTED ${r.want}`
    const said = got.isErr() ? got.error : "modelled"
    t.eqStr(
      `${r.fn}: ${r.want}`,
      said.slice(said.indexOf("UNSUPPORTED") + 1),
      want.slice(want.indexOf("UNSUPPORTED") + 1),
    )
  }
}

// Which ranges an element of each width can hold whole.
const full = (t: Suite): void => {
  const rows: IrFact[] = [
    made("-128..127", IrFactKind.Array, 8, true, "-128", "127"),
    made("0..255", IrFactKind.Array, 8, false, "0", "255"),
    made("0..65535", IrFactKind.Array, 16, false, "0", "65535"),
    made("-2147483648..2147483647", IrFactKind.Array, 32, true, "-2147483648", "2147483647"),
    made("0..4294967295", IrFactKind.Array, 32, false, "0", "4294967295"),
    made("i64", IrFactKind.Array, 64, true, "-9223372036854775808", "9223372036854775807"),
    made("u64", IrFactKind.Array, 64, false, "0", "18446744073709551615"),
  ]
  for (const whole of rows) {
    for (const change of ["none", "min", "max"]) {
      const f = made("a", IrFactKind.Array, whole.bits, whole.signed, whole.min, whole.max)
      f.length = IrLength.Own
      f.maxLength = 2
      f.min = change === "min" ? "1" : f.min
      f.max = change === "max" ? "2" : f.max
      const c = fresh()
      open(c, "slice", ["a", "a"], [f]).expect("a slice")
      t.eqI32(`${whole.name}, ${change} changed`, c.objects[0].elemBits, change === "none" ? 0 : whole.bits)
    }
  }
}

export const main = (): i32 => {
  const t = new Suite("prove/ir/modelinput")
  scalars(t)
  nish(t)
  rust(t)
  inC(t)
  refusals(t)
  full(t)
  return t.done()
}
