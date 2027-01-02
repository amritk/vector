import { Suite } from "nish/testing"
import { proveAsk } from "../../../src/prove/ask"
import { IrModelBits, IrModelCtx, IrModelKind, IrModelVal, irModelDeclare } from "../../../src/prove/ir/modelctx"
import { irModelConst } from "../../../src/prove/ir/modelterm"
import {
  irModelAgg,
  irModelBlank,
  irModelDefined,
  irModelInt,
  irModelMerge,
  irModelNull,
  irModelPoint,
  irModelPtr,
  irModelVoid,
  irModelWithPoison,
} from "../../../src/prove/ir/modelvalue"
import { irTextRead } from "../../../src/prove/ir/text"
import { IrType, IrTypeKind } from "../../../src/prove/ir/types"

const num = (bits: i32, v: u64): IrModelVal => irModelInt(irModelConst(bits, v), "false")

const answer = (c: IrModelCtx, cond: string): string =>
  proveAsk(`${c.defs.join("\n")}\n(echo "@@Q0")\n(assert ${cond})\n(check-sat)\n`, 1).expect("z3 takes the script")
    .answers[0].result

const error = (r: Result<IrModelVal, string>): string => (r.isErr() ? r.error : "modelled")

const int = (bits: i32): IrType => {
  const type = new IrType(IrTypeKind.Int)
  type.bits = bits
  return type
}

export const main = (): i32 => {
  const t = new Suite("prove/ir/modelvalue")
  const c = new IrModelCtx([])
  const cond = irModelDeclare(c, "Bool")
  const m = irTextRead("a.ll", "").expect("an empty module")

  t.ok("nothing", irModelVoid().kind === IrModelKind.Void)
  t.eqI32("null is in no object", irModelNull().places[0].object, -1)
  t.eqStr("null is at 0", `${irModelNull().places[0].off.num}`, "0")
  t.eqStr("a point is always there", irModelPoint(3, irModelConst(64, 4), -1).places[0].when, "true")

  // One of two values.
  const a = num(8, 1)
  const b = num(8, 2)
  t.ok("the first is taken", irModelMerge(c, "true", a, b).expect("a value") === a)
  t.ok("the second is taken", irModelMerge(c, "false", a, b).expect("a value") === b)
  const ab = irModelMerge(c, cond, a, b).expect("a value")
  t.eqStr("the first when it holds", answer(c, `(and ${cond} (not (= ${ab.bits.term} #x01)))`), "unsat")
  t.eqStr("the second when not", answer(c, `(and (not ${cond}) (not (= ${ab.bits.term} #x02)))`), "unsat")
  const flag = irModelMerge(c, cond, num(1, 1), num(1, 0)).expect("a value")
  t.eqStr("a bit that is the condition", flag.bits.cond, cond)
  const half = irModelMerge(c, cond, irModelWithPoison(a, "true"), b).expect("a value")
  t.eqStr("an undefined side keeps the other's term", half.bits.term, b.bits.term)
  t.eqStr("and is undefined there", half.poison, cond)
  const half2 = irModelMerge(c, cond, a, irModelWithPoison(b, "true")).expect("a value")
  t.eqStr("on either side", half2.bits.term, a.bits.term)
  t.eqStr("and only there", answer(c, `(= ${cond} ${half2.poison})`), "unsat")
  const mixed = ":0: UNSUPPORTED memory that holds a pointer on one path and an integer on another"
  t.eqStr("a pointer or an integer", error(irModelMerge(c, cond, irModelNull(), num(64, 0))), mixed)
  t.eqStr("two widths", error(irModelMerge(c, cond, num(8, 0), num(16, 0))), mixed)
  t.eqStr("a struct or an integer", error(irModelMerge(c, cond, irModelAgg([a]), a)), mixed)
  t.eqStr("structs of two lengths", error(irModelMerge(c, cond, irModelAgg([a]), irModelAgg([a, b]))), mixed)
  const pair = irModelMerge(c, cond, irModelAgg([a, b]), irModelAgg([a, a])).expect("a struct")
  t.eqStr("fields that agree stay", pair.fields[0].bits.term, a.bits.term)
  t.eqStr("fields that do not", answer(c, `(and ${cond} (not (= ${pair.fields[1].bits.term} #x02)))`), "unsat")
  t.ok("nothing or nothing", irModelMerge(c, cond, irModelVoid(), irModelVoid()).expect("x").kind === IrModelKind.Void)

  // Pointers keep one place for each object and promise.
  const p = irModelPoint(1, irModelConst(64, 4), -1)
  const q = irModelPoint(1, irModelConst(64, 8), -1)
  const r = irModelPoint(2, irModelConst(64, 0), -1)
  const pq = irModelMerge(c, cond, p, q).expect("a pointer")
  t.eqI32("one object is one place", pq.places.length, 1)
  t.eqStr("always", pq.places[0].when, "true")
  t.eqStr("at either offset", answer(c, `(and (not ${cond}) (= ${pq.places[0].off.term} #x0000000000000004))`), "unsat")
  const pr = irModelMerge(c, cond, p, r).expect("a pointer")
  t.eqI32("two objects are two", pr.places.length, 2)
  t.eqStr("the first when it holds", pr.places[0].when, cond)
  t.eqStr("never both", answer(c, `(and ${pr.places[0].when} ${pr.places[1].when})`), "unsat")
  t.eqStr("never neither", answer(c, `(not (or ${pr.places[0].when} ${pr.places[1].when}))`), "unsat")
  const tagged = irModelMerge(c, cond, p, irModelPoint(1, irModelConst(64, 4), 0)).expect("a pointer")
  t.eqI32("another promise is another place", tagged.places.length, 2)
  t.eqI32(
    "a place that never holds goes",
    irModelMerge(c, cond, irModelPtr([], "false"), r).expect("x").places.length,
    1,
  )

  // A value of each type.
  const array = new IrType(IrTypeKind.Array)
  array.count = 3
  array.elems = [int(16)]
  const both = new IrType(IrTypeKind.Struct)
  both.elems = [int(1), new IrType(IrTypeKind.Ptr), array]
  const zero = irModelBlank(c, m, both, "false").expect("a struct")
  t.eqI32("a struct has its fields", zero.fields.length, 3)
  t.eqI32("an array its elements", zero.fields[2].fields.length, 3)
  t.eqStr("each 0", `${zero.fields[2].fields[2].bits.num}`, "0")
  t.eqI32("of its width", zero.fields[2].fields[2].bits.bits, 16)
  t.eqStr("and defined", zero.fields[1].poison, "false")
  const none = irModelBlank(c, m, both, "true").expect("a struct")
  t.eqStr("or undefined", none.fields[2].fields[0].poison, "true")
  array.count = 4096
  t.ok("the longest array", irModelBlank(c, m, array, "true").isOk())
  array.count = 4097
  t.ok("and one longer", irModelBlank(c, m, array, "true").isErr())
  t.ok("a float has none", irModelBlank(c, m, new IrType(IrTypeKind.Double), "true").isErr())

  // Acting on what may be undefined.
  irModelDefined(c, a, "a branch on a value")
  t.eqI32("a defined value is no fault", c.faults.length, 0)
  irModelDefined(c, irModelAgg([a, irModelWithPoison(b, cond)]), "a result")
  t.eqI32("a field that may be is one", c.faults.length, 1)
  t.eqStr("when it is", c.faults[0].term, cond)
  t.eqStr("and says what acted", c.faults[0].what, "a result that is undefined")
  t.eqI32("a symbolic one has a width", new IrModelBits(8, "x", false, 0, "").bits, 8)
  return t.done()
}
