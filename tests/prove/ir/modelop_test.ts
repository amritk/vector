import { Suite } from "nish/testing"
import { proveAsk } from "../../../src/prove/ask"
import {
  IrModelBits,
  IrModelCtx,
  IrModelPlace,
  IrModelRole,
  IrModelTag,
  IrModelVal,
  irModelDeclare,
} from "../../../src/prove/ir/modelctx"
import { irModelMake } from "../../../src/prove/ir/modelmemory"
import {
  irModelBinary,
  irModelCast,
  irModelChoose,
  irModelCompared,
  irModelExtract,
  irModelFreeze,
  irModelInsert,
  irModelPredicate,
  irModelSmall,
  irModelTaint,
} from "../../../src/prove/ir/modelop"
import { irModelTagged } from "../../../src/prove/ir/modeltag"
import { irModelCond, irModelConst, irModelNumber } from "../../../src/prove/ir/modelterm"
import { irModelAgg, irModelInt, irModelNull, irModelPoint, irModelPtr } from "../../../src/prove/ir/modelvalue"
import { IrOp, IrType, IrTypeKind } from "../../../src/prove/ir/types"
import { sampleIntWidth } from "../../../src/spec/sample/ints"

/** One instruction on fixed values: what it gives, and the fault it must show, or empty for none. */
class Row {
  op: IrOp
  how: string
  bits: i32
  a: string
  b: string
  want: string
  fault: string

  constructor(op: IrOp, how: string, bits: i32, a: string, b: string, want: string, fault: string) {
    this.op = op
    this.how = how
    this.bits = bits
    this.a = a
    this.b = b
    this.want = want
    this.fault = fault
  }
}

const int = (width: i32): IrType => {
  const out = new IrType(IrTypeKind.Int)
  out.bits = width
  return out
}

const failed = (r: Result<IrModelVal, string>): string => (r.isErr() ? r.error : "modelled")

const some = (c: IrModelCtx, width: i32): IrModelBits =>
  new IrModelBits(width, irModelDeclare(c, `(_ BitVec ${width})`), false, 0, "")

/** Runs a row's instruction. For a cast, `b` is the width of the type it becomes. */
const step = (c: IrModelCtx, r: Row, a: IrModelVal, b: IrModelVal): Result<IrModelVal, string> => {
  const flags: string[] = r.how !== "" ? [r.how] : []
  if (r.op === IrOp.Icmp) {
    return irModelCompared(c, r.how, [], a, b)
  }
  if (r.op === IrOp.Trunc || r.op === IrOp.Zext || r.op === IrOp.Sext || r.op === IrOp.Bitcast) {
    return irModelCast(c, r.op, flags, a, int(sampleIntWidth(`i${r.b}`)))
  }
  return irModelBinary(c, r.op, flags, a, b)
}

/** What a name stands for, or the term itself. */
const meant = (c: IrModelCtx, term: string): string => {
  const head = `(define-fun ${term} () Bool `
  for (const def of c.defs) {
    if (def.startsWith(head)) {
      return def.substring(head.length, def.length - 1)
    }
  }
  return term
}

/** The faults that hold on constants, in the order they were found. */
const broken = (c: IrModelCtx): string => {
  const out: string[] = []
  for (const f of c.faults) {
    out.push(f.term === "true" ? f.what : `unsettled ${f.what}`)
  }
  return out.join(", ")
}

/**
 * Checks each row twice: folded, on constants, and by z3, on unknowns the
 * question fixes, so that neither path can hide the other's mistake.
 */
const check = (t: Suite, rows: Row[]): void => {
  const c = new IrModelCtx([])
  const asks: string[] = []
  for (const r of rows) {
    const name = `${String(r.op)} ${r.how} i${r.bits} ${r.a}, ${r.b}`
    const x = irModelNumber(r.bits, r.a)
    const y = irModelNumber(r.bits, r.b)
    const k = new IrModelCtx([])
    const fixed = step(k, r, irModelInt(x, "false"), irModelInt(y, "false")).expect(name)
    if (r.bits <= 64) {
      const want = irModelNumber(fixed.bits.bits, r.want)
      t.ok(`${name} is a constant`, fixed.bits.known)
      t.eqStr(`${name} folds`, fixed.bits.term, want.term)
      t.eqStr(`${name} faults`, broken(k), r.fault)
    }
    const first = c.faults.length
    const a = some(c, r.bits)
    const b = some(c, r.bits)
    const out = step(c, r, irModelInt(a, "false"), irModelInt(b, "false")).expect(name)
    const faults: string[] = ["false"]
    for (let i = first; i < c.faults.length; i++) {
      faults.push(c.faults[i].term)
    }
    const given = `(= ${a.term} ${x.term}) (= ${b.term} ${y.term})`
    const same = `(= ${out.bits.term} ${irModelNumber(out.bits.bits, r.want).term})`
    const hurt = `(= (or ${faults.join(" ")}) ${r.fault !== "" ? "true" : "false"})`
    asks.push(`(assert (and ${given} (not (and ${same} ${hurt}))))`)
  }
  const script: string[] = [c.defs.join("\n")]
  for (const ask of asks) {
    script.push(`(push)\n${ask}\n(echo "@@Q${script.length - 1}")\n(check-sat)\n(pop)`)
  }
  const run = proveAsk(`${script.join("\n")}\n`, rows.length).expect("z3 takes the script")
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i]
    t.eqStr(`z3: ${String(r.op)} ${r.how} i${r.bits} ${r.a}, ${r.b}`, run.answers[i].result, "unsat")
  }
}

const arithmetic = (t: Suite): void => {
  const nsw = "nsw"
  const nuw = "nuw"
  check(t, [
    new Row(IrOp.Add, "", 8, "127", "1", "-128", ""),
    new Row(IrOp.Add, nsw, 8, "126", "1", "127", ""),
    new Row(IrOp.Add, nsw, 8, "127", "1", "-128", "a add that breaks its nsw"),
    new Row(IrOp.Add, nsw, 8, "-127", "-1", "-128", ""),
    new Row(IrOp.Add, nsw, 8, "-128", "-1", "127", "a add that breaks its nsw"),
    new Row(IrOp.Add, nsw, 8, "255", "1", "0", ""),
    new Row(IrOp.Add, nuw, 8, "254", "1", "255", ""),
    new Row(IrOp.Add, nuw, 8, "255", "1", "0", "a add that breaks its nuw"),
    new Row(IrOp.Add, nuw, 8, "127", "1", "128", ""),
    new Row(IrOp.Add, nsw, 32, "2147483647", "1", "-2147483648", "a add that breaks its nsw"),
    new Row(IrOp.Add, nsw, 64, "9223372036854775806", "1", "9223372036854775807", ""),
    new Row(IrOp.Add, nsw, 64, "9223372036854775807", "1", "-9223372036854775808", "a add that breaks its nsw"),
    new Row(IrOp.Sub, "", 8, "-128", "1", "127", ""),
    new Row(IrOp.Sub, nsw, 8, "-127", "1", "-128", ""),
    new Row(IrOp.Sub, nsw, 8, "-128", "1", "127", "a sub that breaks its nsw"),
    new Row(IrOp.Sub, nsw, 8, "0", "-128", "-128", "a sub that breaks its nsw"),
    new Row(IrOp.Sub, nuw, 8, "1", "1", "0", ""),
    new Row(IrOp.Sub, nuw, 8, "0", "1", "255", "a sub that breaks its nuw"),
    new Row(IrOp.Mul, "", 8, "64", "2", "-128", ""),
    new Row(IrOp.Mul, nsw, 8, "63", "2", "126", ""),
    new Row(IrOp.Mul, nsw, 8, "64", "2", "-128", "a mul that breaks its nsw"),
    new Row(IrOp.Mul, nsw, 8, "64", "-2", "-128", ""),
    new Row(IrOp.Mul, nsw, 8, "-128", "-1", "-128", "a mul that breaks its nsw"),
    new Row(IrOp.Mul, nuw, 8, "127", "2", "254", ""),
    new Row(IrOp.Mul, nuw, 8, "128", "2", "0", "a mul that breaks its nuw"),
    new Row(IrOp.Mul, "", 128, "18446744073709551616", "3", "55340232221128654848", ""),
    new Row(IrOp.Udiv, "", 8, "-1", "2", "127", ""),
    new Row(IrOp.Udiv, "", 8, "-128", "-1", "0", ""),
    new Row(IrOp.Udiv, "", 8, "7", "0", "-1", "a udiv by zero"),
    new Row(IrOp.Udiv, "exact", 8, "6", "3", "2", ""),
    new Row(IrOp.Udiv, "exact", 8, "7", "3", "2", "a udiv that breaks its exact"),
    new Row(IrOp.Urem, "", 8, "-1", "16", "15", ""),
    new Row(IrOp.Urem, "", 8, "7", "0", "7", "a urem by zero"),
    new Row(IrOp.Sdiv, "", 8, "-7", "2", "-3", ""),
    new Row(IrOp.Sdiv, "", 8, "7", "0", "-1", "a sdiv by zero"),
    new Row(IrOp.Sdiv, "", 8, "0", "-1", "0", ""),
    new Row(IrOp.Sdiv, "", 8, "-127", "-1", "127", ""),
    new Row(IrOp.Sdiv, "", 8, "-128", "-1", "-128", "a sdiv that overflows"),
    new Row(IrOp.Sdiv, "", 8, "-128", "1", "-128", ""),
    new Row(IrOp.Sdiv, "exact", 8, "-6", "2", "-3", ""),
    new Row(IrOp.Sdiv, "exact", 8, "-7", "2", "-3", "a sdiv that breaks its exact"),
    new Row(IrOp.Sdiv, "", 128, "-9", "-1", "9", ""),
    new Row(IrOp.Sdiv, "", 128, "-9", "0", "1", "a sdiv by zero"),
    new Row(IrOp.Srem, "", 8, "-7", "2", "-1", ""),
    new Row(IrOp.Srem, "", 8, "-7", "0", "-7", "a srem by zero"),
    new Row(IrOp.Srem, "", 8, "-128", "-1", "0", "a srem that overflows"),
    new Row(IrOp.Srem, "", 8, "-127", "-1", "0", ""),
  ])
}

const bitwise = (t: Suite): void => {
  check(t, [
    new Row(IrOp.Shl, "", 8, "1", "7", "128", ""),
    new Row(IrOp.Shl, "", 8, "1", "8", "0", "a shl by 8 or more"),
    new Row(IrOp.Shl, "", 8, "1", "-1", "0", "a shl by 8 or more"),
    new Row(IrOp.Shl, "", 64, "1", "63", "-9223372036854775808", ""),
    new Row(IrOp.Shl, "", 64, "1", "64", "0", "a shl by 64 or more"),
    new Row(IrOp.Shl, "nsw", 8, "1", "6", "64", ""),
    new Row(IrOp.Shl, "nsw", 8, "1", "7", "-128", "a shl that breaks its nsw"),
    new Row(IrOp.Shl, "nsw", 8, "-1", "7", "-128", ""),
    new Row(IrOp.Shl, "nuw", 8, "1", "7", "128", ""),
    new Row(IrOp.Shl, "nuw", 8, "2", "7", "0", "a shl that breaks its nuw"),
    new Row(IrOp.Shl, "nuw", 8, "-1", "1", "-2", "a shl that breaks its nuw"),
    new Row(IrOp.Lshr, "", 8, "-128", "7", "1", ""),
    new Row(IrOp.Lshr, "", 8, "-128", "8", "0", "a lshr by 8 or more"),
    new Row(IrOp.Lshr, "exact", 8, "8", "3", "1", ""),
    new Row(IrOp.Lshr, "exact", 8, "8", "4", "0", "a lshr that breaks its exact"),
    new Row(IrOp.Ashr, "", 8, "-128", "7", "-1", ""),
    new Row(IrOp.Ashr, "", 8, "-128", "8", "-1", "a ashr by 8 or more"),
    new Row(IrOp.Ashr, "exact", 8, "-8", "3", "-1", ""),
    new Row(IrOp.Ashr, "exact", 8, "-8", "4", "-1", "a ashr that breaks its exact"),
    new Row(IrOp.Shl, "", 1, "1", "0", "1", ""),
    new Row(IrOp.Shl, "", 1, "1", "1", "0", "a shl by 1 or more"),
    new Row(IrOp.And, "", 8, "12", "10", "8", ""),
    new Row(IrOp.Or, "", 8, "12", "10", "14", ""),
    new Row(IrOp.Or, "disjoint", 8, "12", "3", "15", ""),
    new Row(IrOp.Or, "disjoint", 8, "12", "4", "12", "a or that breaks its disjoint"),
    new Row(IrOp.Xor, "", 8, "12", "10", "6", ""),
    new Row(IrOp.And, "", 1, "1", "0", "0", ""),
    new Row(IrOp.And, "", 1, "1", "1", "1", ""),
    new Row(IrOp.Or, "", 1, "1", "0", "1", ""),
    new Row(IrOp.Or, "", 1, "0", "0", "0", ""),
    new Row(IrOp.Xor, "", 1, "1", "1", "0", ""),
    new Row(IrOp.Xor, "", 1, "1", "0", "1", ""),
  ])
}

const comparisons = (t: Suite): void => {
  const rows: Row[] = []
  const names: string[] = ["eq", "ne", "ult", "ule", "ugt", "uge", "slt", "sle", "sgt", "sge"]
  const less: string[] = ["0", "1", "1", "1", "0", "0", "0", "0", "1", "1"]
  const same: string[] = ["1", "0", "0", "1", "0", "1", "0", "1", "0", "1"]
  const more: string[] = ["0", "1", "0", "0", "1", "1", "1", "1", "0", "0"]
  for (let i = 0; i < names.length; i++) {
    // 127 is under 128 unsigned and over it signed, so the two halves cannot be swapped.
    rows.push(new Row(IrOp.Icmp, names[i], 8, "127", "128", less[i], ""))
    rows.push(new Row(IrOp.Icmp, names[i], 8, "128", "128", same[i], ""))
    rows.push(new Row(IrOp.Icmp, names[i], 8, "128", "127", more[i], ""))
  }
  check(t, rows)
}

const casts = (t: Suite): void => {
  check(t, [
    new Row(IrOp.Trunc, "", 16, "511", "8", "-1", ""),
    new Row(IrOp.Trunc, "nuw", 16, "255", "8", "255", ""),
    new Row(IrOp.Trunc, "nuw", 16, "256", "8", "0", "a trunc that breaks its nuw"),
    new Row(IrOp.Trunc, "nsw", 16, "127", "8", "127", ""),
    new Row(IrOp.Trunc, "nsw", 16, "128", "8", "-128", "a trunc that breaks its nsw"),
    new Row(IrOp.Trunc, "nsw", 16, "-128", "8", "-128", ""),
    new Row(IrOp.Trunc, "nuw", 8, "1", "1", "1", ""),
    new Row(IrOp.Trunc, "nuw", 8, "2", "1", "0", "a trunc that breaks its nuw"),
    new Row(IrOp.Zext, "", 8, "-1", "32", "255", ""),
    new Row(IrOp.Zext, "nneg", 8, "127", "32", "127", ""),
    new Row(IrOp.Zext, "nneg", 8, "-128", "32", "128", "a zext that breaks its nneg"),
    new Row(IrOp.Sext, "", 8, "-1", "32", "-1", ""),
    new Row(IrOp.Sext, "", 8, "127", "32", "127", ""),
    new Row(IrOp.Bitcast, "", 8, "-3", "8", "-3", ""),
  ])
}

const poisons = (t: Suite): void => {
  const c = new IrModelCtx([])
  const p = irModelDeclare(c, "Bool")
  const seven = irModelInt(irModelConst(8, 127), p)
  const one = irModelInt(irModelConst(8, 1), "false")
  const sum = irModelBinary(c, IrOp.Add, ["nsw"], seven, one).expect("adds")
  t.eqStr("an undefined operand makes the sum undefined", sum.poison, p)
  t.eqStr("a promise is not broken by an undefined operand", meant(c, c.faults[0].term), `(not ${p})`)
  const from = c.faults.length
  irModelBinary(c, IrOp.Udiv, [], seven, one).expect("divides")
  t.eqI32("one fault", c.faults.length, from + 1)
  t.eqStr("dividing an undefined value is a fault", c.faults[from].what, "a udiv of a value that is undefined")
  t.eqStr("when it is undefined", c.faults[from].term, p)
  const same = irModelCompared(c, "eq", [], seven, one).expect("compares")
  t.eqStr("a comparison with an undefined value is undefined", same.poison, p)
  const cut = irModelCast(c, IrOp.Trunc, [], seven, int(1)).expect("cuts")
  t.eqStr("a cast of an undefined value is undefined", cut.poison, p)
  const agg = irModelTaint(c, irModelAgg([one, seven]), "true")
  t.eqStr("an undefined whole has undefined parts", `${agg.fields[0].poison} ${agg.fields[1].poison}`, "true true")

  const bit = some(c, 1)
  const pick = irModelChoose(c, irModelInt(bit, "false"), seven, one).expect("chooses")
  const pickedOn = irModelCond(c, bit)
  const word = irModelInt(irModelConst(1, 1), p)
  t.eqStr("only the chosen value's being undefined matters", meant(c, pick.poison), `(and ${pickedOn} ${p})`)
  t.eqStr("an undefined choice is undefined", irModelChoose(c, word, one, one).expect("chooses").poison, p)
  t.eqStr(
    "a select on a byte",
    failed(irModelChoose(c, one, one, one)),
    ":0: UNSUPPORTED a select on anything but a bit",
  )

  t.ok("freezing a defined value changes nothing", irModelFreeze(c, one).expect("freezes").bits.known)
  const ice = irModelFreeze(c, irModelAgg([seven])).expect("freezes")
  t.eqStr("a frozen value is defined", ice.fields[0].poison, "false")
  t.ok("and nothing is known about it", !ice.fields[0].bits.known)
  const lost = irModelPtr(irModelNull().places, p)
  t.eqStr(
    "freezing an undefined pointer",
    failed(irModelFreeze(c, lost)),
    ":0: UNSUPPORTED a freeze of a pointer that may be undefined",
  )
}

const pointers = (t: Suite): void => {
  const c = new IrModelCtx([])
  const a = irModelMake(c, "a", IrModelRole.Local, irModelConst(64, 8), 8, "")
  const b = irModelMake(c, "b", IrModelRole.Local, irModelConst(64, 8), 8, "")
  const start = irModelPoint(a, irModelConst(64, 0), -1)
  const end = irModelPoint(a, irModelConst(64, 8), -1)
  const cond = irModelDeclare(c, "Bool")
  const either = irModelPtr(
    [new IrModelPlace(cond, a, irModelConst(64, 0), -1), new IrModelPlace(`(not ${cond})`, b, irModelConst(64, 0), -1)],
    "false",
  )
  t.eqStr("one object, two offsets", irModelCompared(c, "eq", [], start, end).expect("compares").bits.term, "(_ bv0 1)")
  t.eqStr("one object, one offset", irModelCompared(c, "ne", [], end, end).expect("compares").bits.term, "(_ bv0 1)")
  const below = irModelCompared(c, "ult", [], start, end).expect("compares")
  const apart = irModelCompared(c, "eq", [], start, irModelPoint(b, irModelConst(64, 0), -1)).expect("compares")
  const empty = irModelCompared(c, "eq", [], start, irModelNull()).expect("compares")
  const first = irModelCompared(c, "eq", [], either, start).expect("compares")
  const number = irModelCast(c, IrOp.Ptrtoint, [], end, int(64)).expect("casts")
  const low = irModelCast(c, IrOp.Ptrtoint, [], start, int(3)).expect("casts")
  const zero = irModelCast(c, IrOp.Inttoptr, [], irModelInt(irModelConst(64, 0), "false"), new IrType(IrTypeKind.Ptr))
  t.eqI32("a constant is an address in no object", zero.expect("casts").places[0].object, -1)
  const script: string[] = [c.defs.join("\n")]
  const asks: string[] = [
    `(= ${below.bits.term} #b0)`,
    `(= ${apart.bits.term} #b1)`,
    `(= ${empty.bits.term} #b1)`,
    `(= ${first.bits.term} (ite ${cond} #b0 #b1))`,
    `(bvult ${number.bits.term} (_ bv16 64))`,
    `(= ${number.bits.term} (_ bv16 64))`,
    `(not (= ${low.bits.term} #b000))`,
  ]
  const want: string[] = ["unsat", "unsat", "unsat", "unsat", "unsat", "sat", "unsat"]
  for (const ask of asks) {
    script.push(`(push)\n(assert ${ask})\n(echo "@@Q${script.length - 1}")\n(check-sat)\n(pop)`)
  }
  const run = proveAsk(`${script.join("\n")}\n`, asks.length).expect("z3 takes the script")
  for (let i = 0; i < asks.length; i++) {
    t.eqStr(`addresses ${i}`, run.answers[i].result, want[i])
  }

  const secret = new IrModelTag(-1, 0)
  secret.noaddress = true
  const kept = irModelTagged(c, start, secret)
  const no = ":0: UNSUPPORTED the address of a pointer promised not to be captured"
  t.eqStr("comparing a private address", failed(irModelCompared(c, "eq", [], kept, irModelNull())), no)
  t.eqStr("on either side", failed(irModelCompared(c, "eq", [], irModelNull(), kept)), no)
  t.eqStr("casting one", failed(irModelCast(c, IrOp.Ptrtoint, [], kept, int(64))), no)
  t.eqStr("comparing it with itself", failed(irModelCompared(c, "eq", [], kept, kept)), "modelled")
}

const refusals = (t: Suite): void => {
  const c = new IrModelCtx([])
  const byte = irModelInt(irModelConst(8, 1), "false")
  const word = irModelInt(irModelConst(16, 1), "false")
  const no = ":0: UNSUPPORTED "
  t.eqStr("add exact", failed(irModelBinary(c, IrOp.Add, ["exact"], byte, byte)), `${no}the flag exact on add`)
  t.eqStr("udiv nsw", failed(irModelBinary(c, IrOp.Udiv, ["nsw"], byte, byte)), `${no}the flag nsw on udiv`)
  t.eqStr("and disjoint", failed(irModelBinary(c, IrOp.And, ["disjoint"], byte, byte)), `${no}the flag disjoint on and`)
  t.eqStr("two widths", failed(irModelBinary(c, IrOp.Add, [], byte, word)), `${no}add of these operands`)
  t.eqStr("no operation", failed(irModelBinary(c, IrOp.Load, [], byte, byte)), `${no}load of these operands`)
  t.eqStr("a pointer", failed(irModelBinary(c, IrOp.Add, [], irModelNull(), byte)), `${no}add of these operands`)
  t.eqStr("icmp widths", failed(irModelCompared(c, "eq", [], byte, word)), `${no}icmp of these operands`)
  t.eqStr("icmp flag", failed(irModelCompared(c, "eq", ["nsw"], byte, byte)), `${no}the flag nsw on icmp`)
  t.eqStr("icmp mixed", failed(irModelCompared(c, "eq", [], irModelNull(), byte)), `${no}icmp of these operands`)
  const odd = irModelPredicate(c, "oeq", byte.bits, byte.bits)
  t.eqStr("predicate", odd.isErr() ? odd.error : "modelled", `${no}the predicate oeq`)
  t.eqStr("sext nneg", failed(irModelCast(c, IrOp.Sext, ["nneg"], byte, int(16))), `${no}the flag nneg on sext`)
  t.eqStr("zext nuw", failed(irModelCast(c, IrOp.Zext, ["nuw"], byte, int(16))), `${no}the flag nuw on zext`)
  t.eqStr("trunc wider", failed(irModelCast(c, IrOp.Trunc, [], byte, int(16))), `${no}trunc to integer of this operand`)
  t.eqStr("zext narrower", failed(irModelCast(c, IrOp.Zext, [], word, int(8))), `${no}zext to integer of this operand`)
  const ptr = new IrType(IrTypeKind.Ptr)
  const loose = irModelInt(some(c, 64), "false")
  t.eqStr(
    "inttoptr",
    failed(irModelCast(c, IrOp.Inttoptr, [], loose, ptr)),
    `${no}an inttoptr of a number that is not a constant`,
  )
  t.eqStr("bitcast", failed(irModelCast(c, IrOp.Bitcast, [], byte, ptr)), `${no}bitcast to pointer of this operand`)

  const pair = irModelAgg([byte, irModelAgg([word])])
  t.eqStr("a part of a part", irModelExtract(c, pair, [1, 0]).expect("there").bits.term, "(_ bv1 16)")
  t.eqStr(
    "no such part",
    failed(irModelExtract(c, pair, [2])),
    `${no}an extractvalue of part 2, which the value does not have`,
  )
  const next = irModelInsert(c, pair, irModelInt(irModelConst(16, 9), "false"), [1, 0], 0).expect("there")
  t.eqStr("a changed part", next.fields[1].fields[0].bits.term, "(_ bv9 16)")
  t.eqStr("the rest stays", next.fields[0].bits.term, "(_ bv1 8)")
  t.eqStr("the old whole stays", pair.fields[1].fields[0].bits.term, "(_ bv1 16)")
  t.eqStr(
    "no such place",
    failed(irModelInsert(c, pair, byte, [2], 0)),
    `${no}an insertvalue of part 2, which the value does not have`,
  )
  t.eqStr("a small number", irModelSmall(8, -1).term, "(_ bv255 8)")
  t.ok("one too wide to fold", !irModelSmall(128, 8).known)
}

const samesign = (t: Suite): void => {
  const minus = irModelInt(irModelConst(8, 255), "false")
  const zero = irModelInt(irModelConst(8, 0), "false")
  const mixed = new IrModelCtx([])
  irModelCompared(mixed, "ult", ["samesign"], zero, minus).expect("compares")
  t.eqStr("a negative and a zero", broken(mixed), "an icmp that breaks its samesign")
  const alike = new IrModelCtx([])
  irModelCompared(alike, "ult", ["samesign"], minus, minus).expect("compares")
  irModelCompared(alike, "ult", ["samesign"], zero, zero).expect("compares")
  t.eqStr("two alike", broken(alike), "")
}

export const main = (): i32 => {
  const t = new Suite("prove/ir/modelop")
  arithmetic(t)
  bitwise(t)
  comparisons(t)
  casts(t)
  poisons(t)
  pointers(t)
  refusals(t)
  samesign(t)
  return t.done()
}
