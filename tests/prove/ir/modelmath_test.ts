import { Suite } from "nish/testing"
import { proveAsk } from "../../../src/prove/ask"
import { IrModelBits, IrModelCtx, IrModelKind, IrModelVal, irModelDeclare } from "../../../src/prove/ir/modelctx"
import { IrModelMathResult, irModelMath } from "../../../src/prove/ir/modelmath"
import { irModelConst, irModelNumber } from "../../../src/prove/ir/modelterm"
import { irModelInt, irModelNull } from "../../../src/prove/ir/modelvalue"

/** An intrinsic on fixed values: its first result, its second when it has two, and the fault it shows. */
class Row {
  name: string
  bits: i32
  args: string[]
  want: string
  over: string
  fault: string

  constructor(name: string, bits: i32, args: string[], want: string, over: string, fault: string) {
    this.name = name
    this.bits = bits
    this.args = args
    this.want = want
    this.over = over
    this.fault = fault
  }
}

const first = (v: IrModelVal): IrModelBits => (v.kind === IrModelKind.Agg ? v.fields[0].bits : v.bits)

const ask = (c: IrModelCtx, r: Row, args: IrModelVal[]): IrModelVal => {
  const out = irModelMath(c, r.name, args, r.bits).expect(r.name).val
  if (out === null) {
    return irModelNull()
  }
  return out
}

/** Whether the second argument is a flag rather than a number of the same width. */
const flagged = (name: string): boolean => name === "llvm.abs" || name === "llvm.ctlz" || name === "llvm.cttz"

const check = (t: Suite, rows: Row[]): void => {
  const c = new IrModelCtx([])
  const asks: string[] = []
  for (const r of rows) {
    const label = `${r.name} i${r.bits} ${r.args.join(", ")}`
    const k = new IrModelCtx([])
    const known: IrModelVal[] = []
    const vague: IrModelVal[] = []
    let given = "true"
    for (let i = 0; i < r.args.length; i++) {
      const flag = i === 1 && flagged(r.name)
      const width: i32 = flag ? 1 : r.bits
      const bits = irModelNumber(width, r.args[i])
      known.push(irModelInt(bits, "false"))
      if (flag) {
        vague.push(irModelInt(bits, "false"))
      } else {
        const some = new IrModelBits(width, irModelDeclare(c, `(_ BitVec ${width})`), false, 0, "")
        given = `${given} (= ${some.term} ${bits.term})`
        vague.push(irModelInt(some, "false"))
      }
    }
    const fixed = ask(k, r, known)
    t.eqStr(`${label} folds`, first(fixed).term, irModelNumber(r.bits, r.want).term)
    t.eqStr(`${label} faults`, k.faults.length > 0 ? `${k.faults[0].term} ${k.faults[0].what}` : "", r.fault)
    const from = c.faults.length
    const out = ask(c, r, vague)
    let same = `(= ${first(out).term} ${irModelNumber(r.bits, r.want).term})`
    if (r.over !== "") {
      t.eqStr(`${label} overflows`, fixed.fields[1].bits.term, `(_ bv${r.over} 1)`)
      same = `${same} (= ${out.fields[1].bits.term} #b${r.over})`
    }
    const hurt = c.faults.length > from ? c.faults[from].term : "false"
    asks.push(`(assert (and ${given} (not (and ${same} (= ${hurt} ${r.fault !== "" ? "true" : "false"})))))`)
  }
  const script: string[] = [c.defs.join("\n")]
  for (const one of asks) {
    script.push(`(push)\n${one}\n(echo "@@Q${script.length - 1}")\n(check-sat)\n(pop)`)
  }
  const run = proveAsk(`${script.join("\n")}\n`, rows.length).expect("z3 takes the script")
  for (let i = 0; i < rows.length; i++) {
    t.eqStr(`z3: ${rows[i].name} i${rows[i].bits} ${rows[i].args.join(", ")}`, run.answers[i].result, "unsat")
  }
}

const overflows = (t: Suite): void => {
  const sat = (name: string, a: string, b: string, want: string): Row => new Row(name, 8, [a, b], want, "", "")
  const over = (name: string, a: string, b: string, want: string, bit: string): Row =>
    new Row(name, 8, [a, b], want, bit, "")
  check(t, [
    over("llvm.sadd.with.overflow", "126", "1", "127", "0"),
    over("llvm.sadd.with.overflow", "127", "1", "-128", "1"),
    over("llvm.uadd.with.overflow", "254", "1", "255", "0"),
    over("llvm.uadd.with.overflow", "255", "1", "0", "1"),
    over("llvm.ssub.with.overflow", "-127", "1", "-128", "0"),
    over("llvm.ssub.with.overflow", "-128", "1", "127", "1"),
    over("llvm.usub.with.overflow", "1", "1", "0", "0"),
    over("llvm.usub.with.overflow", "0", "1", "255", "1"),
    over("llvm.smul.with.overflow", "63", "2", "126", "0"),
    over("llvm.smul.with.overflow", "64", "2", "-128", "1"),
    over("llvm.umul.with.overflow", "127", "2", "254", "0"),
    over("llvm.umul.with.overflow", "128", "2", "0", "1"),
    sat("llvm.sadd.sat", "126", "1", "127"),
    sat("llvm.sadd.sat", "127", "1", "127"),
    sat("llvm.sadd.sat", "-128", "-1", "-128"),
    sat("llvm.ssub.sat", "-127", "1", "-128"),
    sat("llvm.ssub.sat", "-128", "1", "-128"),
    sat("llvm.ssub.sat", "0", "-128", "127"),
    sat("llvm.ssub.sat", "-1", "-128", "127"),
    sat("llvm.uadd.sat", "254", "1", "255"),
    sat("llvm.uadd.sat", "255", "1", "255"),
    sat("llvm.usub.sat", "1", "1", "0"),
    sat("llvm.usub.sat", "0", "1", "0"),
  ])
}

const choices = (t: Suite): void => {
  const two = (name: string, a: string, b: string, want: string): Row => new Row(name, 8, [a, b], want, "", "")
  check(t, [
    two("llvm.smax", "127", "-128", "127"),
    two("llvm.smax", "-128", "127", "127"),
    two("llvm.smin", "127", "-128", "-128"),
    two("llvm.smin", "-128", "127", "-128"),
    two("llvm.umax", "127", "-128", "-128"),
    two("llvm.umax", "-128", "127", "-128"),
    two("llvm.umin", "127", "-128", "127"),
    two("llvm.umin", "-128", "127", "127"),
    two("llvm.scmp", "-128", "127", "-1"),
    two("llvm.scmp", "127", "127", "0"),
    two("llvm.scmp", "127", "-128", "1"),
    two("llvm.ucmp", "-128", "127", "1"),
    two("llvm.ucmp", "127", "127", "0"),
    two("llvm.ucmp", "127", "-128", "-1"),
    two("llvm.expect", "3", "4", "3"),
  ])
}

const counts = (t: Suite): void => {
  const one = (name: string, bits: i32, a: string, want: string): Row => new Row(name, bits, [a], want, "", "")
  const way = (name: string, bits: i32, a: string, flag: string, want: string, fault: string): Row =>
    new Row(name, bits, [a, flag], want, "", fault)
  const turn = (name: string, a: string, b: string, by: string, want: string): Row =>
    new Row(name, 8, [a, b, by], want, "", "")
  check(t, [
    one("llvm.ctpop", 8, "0", "0"),
    one("llvm.ctpop", 8, "-1", "8"),
    one("llvm.ctpop", 64, "-1", "64"),
    one("llvm.ctpop", 64, "-9223372036854775807", "2"),
    one("llvm.bitreverse", 8, "19", "200"),
    one("llvm.bswap", 16, "258", "513"),
    one("llvm.bswap", 32, "16909060", "67305985"),
    way("llvm.ctlz", 8, "-128", "0", "0", ""),
    way("llvm.ctlz", 8, "1", "0", "7", ""),
    way("llvm.ctlz", 8, "3", "1", "6", ""),
    way("llvm.ctlz", 8, "0", "0", "8", ""),
    way("llvm.ctlz", 8, "0", "1", "8", "true an llvm.ctlz of zero"),
    way("llvm.cttz", 8, "-128", "0", "7", ""),
    way("llvm.cttz", 8, "12", "1", "2", ""),
    way("llvm.cttz", 8, "0", "0", "8", ""),
    way("llvm.cttz", 8, "0", "1", "8", "true an llvm.cttz of zero"),
    way("llvm.cttz", 64, "-9223372036854775808", "1", "63", ""),
    way("llvm.abs", 8, "-127", "1", "127", ""),
    way("llvm.abs", 8, "0", "1", "0", ""),
    way("llvm.abs", 8, "5", "1", "5", ""),
    way("llvm.abs", 8, "-128", "0", "-128", ""),
    way("llvm.abs", 8, "-128", "1", "-128", "true an llvm.abs of the smallest number"),
    turn("llvm.fshl", "-127", "-64", "1", "3"),
    turn("llvm.fshl", "-127", "-64", "0", "-127"),
    turn("llvm.fshl", "-127", "-64", "7", "-32"),
    turn("llvm.fshl", "-127", "-64", "8", "-127"),
    turn("llvm.fshl", "-127", "-64", "9", "3"),
    turn("llvm.fshr", "-127", "-64", "1", "-32"),
    turn("llvm.fshr", "-127", "-64", "0", "-64"),
    turn("llvm.fshr", "-127", "-64", "7", "3"),
    turn("llvm.fshr", "-127", "-64", "8", "-64"),
    new Row("llvm.fshl", 1, ["1", "0", "1"], "1", "", ""),
    new Row("llvm.fshr", 1, ["1", "0", "1"], "0", "", ""),
  ])
}

/** What a call gives: a result, nothing, or a refusal. */
const answer = (r: Result<IrModelMathResult, string>): string => {
  if (r.isErr()) {
    return r.error
  }
  const val = r.value.val
  return val === null ? "not one of these" : val.poison
}

export const main = (): i32 => {
  const t = new Suite("prove/ir/modelmath")
  overflows(t)
  choices(t)
  counts(t)

  const c = new IrModelCtx([])
  const p = irModelDeclare(c, "Bool")
  const one = irModelInt(irModelConst(8, 128), "false")
  const lost = irModelInt(irModelConst(8, 128), p)
  const set = irModelInt(irModelConst(1, 1), "false")
  const wide = irModelInt(irModelNumber(128, "1"), "false")
  const none = "not one of these"
  t.eqStr("an undefined operand", answer(irModelMath(c, "llvm.smax", [one, lost], 8)), p)
  const pair = irModelMath(c, "llvm.sadd.with.overflow", [lost, one], 8).expect("adds").val
  t.eqStr(
    "both results are undefined",
    pair === null ? "" : `${pair.fields[0].poison} ${pair.fields[1].poison}`,
    `${p} ${p}`,
  )
  const known = irModelInt(irModelConst(8, 128), "true")
  irModelMath(c, "llvm.abs", [known, set], 8).expect("abs")
  irModelMath(c, "llvm.ctlz", [irModelInt(irModelConst(8, 0), "true"), set], 8).expect("ctlz")
  t.eqI32("an undefined operand breaks no promise", c.faults.length, 0)
  const some = irModelInt(new IrModelBits(1, irModelDeclare(c, "(_ BitVec 1)"), false, 0, ""), "false")
  t.eqStr(
    "a flag nobody knows",
    answer(irModelMath(c, "llvm.ctlz", [one, some], 8)),
    ":0: UNSUPPORTED llvm.ctlz with a flag that is not a constant",
  )
  t.eqStr("another intrinsic", answer(irModelMath(c, "llvm.trap", [], 0)), none)
  t.eqStr("one of a byte that is not there", answer(irModelMath(c, "llvm.bswap", [one], 8)), none)
  t.eqStr("two operands", answer(irModelMath(c, "llvm.sshl.sat", [one, one], 8)), none)
  t.eqStr("saturating multiplication", answer(irModelMath(c, "llvm.smul.sat", [one, one], 8)), none)
  t.eqStr("three operands", answer(irModelMath(c, "llvm.smul.fix", [one, one, one], 8)), none)
  t.eqStr("a function", answer(irModelMath(c, "smax", [one, one], 8)), none)
  t.eqStr("a pointer", answer(irModelMath(c, "llvm.smax", [one, irModelNull()], 8)), none)
  t.eqStr("a wide number", answer(irModelMath(c, "llvm.ctpop", [wide], 128)), none)
  return t.done()
}
