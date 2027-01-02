import { Suite } from "nish/testing"
import { proveAsk } from "../../../src/prove/ask"
import { IrModelBits, IrModelCtx } from "../../../src/prove/ir/modelctx"
import {
  irModelBin,
  irModelBit,
  irModelCmp,
  irModelConcat,
  irModelCond,
  irModelConst,
  irModelCut,
  irModelExtend,
  irModelIte,
  irModelMask,
  irModelNumber,
  irModelOver,
  irModelTerm,
} from "../../../src/prove/ir/modelterm"

/** The values on each side of every boundary a width has. */
const edges = (bits: i32): IrModelBits[] => {
  const top: u64 = irModelMask(bits) - (irModelMask(bits) >> 1)
  const wide = toU64(toU32(bits))
  const out: IrModelBits[] = []
  const few: u64[] = [
    0,
    1,
    2,
    3,
    wide - 1,
    wide,
    wide + 1,
    top - 1,
    top,
    top + 1,
    irModelMask(bits) - 1,
    irModelMask(bits),
  ]
  for (const v of few) {
    out.push(irModelConst(bits, v))
  }
  return out
}

const agrees = (script: string[]): string => {
  const all = `${script.join("\n")}\n(echo "@@Q0")\n(check-sat)\n`
  return proveAsk(all, 1).expect("z3 takes the script").answers[0].result
}

export const main = (): i32 => {
  const t = new Suite("prove/ir/modelterm")
  const bins = [
    "bvadd",
    "bvsub",
    "bvmul",
    "bvand",
    "bvor",
    "bvxor",
    "bvshl",
    "bvlshr",
    "bvashr",
    "bvudiv",
    "bvurem",
    "bvsdiv",
    "bvsrem",
  ]
  const cmps = ["=", "bvult", "bvule", "bvslt", "bvsle"]
  const overs = ["bvuaddo", "bvusubo", "bvumulo", "bvsaddo", "bvssubo", "bvsmulo"]
  const widths: i32[] = [1, 7, 8, 32, 63, 64]

  // What is worked out here is what z3 works out, on every pair of boundary values.
  const hard: string[] = []
  const c = new IrModelCtx([])
  for (const bits of widths) {
    const list = edges(bits)
    for (const a of list) {
      for (const b of list) {
        for (const op of bins) {
          hard.push(`(assert (= (${op} ${a.term} ${b.term}) ${irModelBin(c, op, a, b).term}))`)
        }
        for (const op of cmps) {
          hard.push(`(assert (= (${op} ${a.term} ${b.term}) ${irModelCmp(c, op, a, b)}))`)
        }
        for (const op of overs) {
          hard.push(`(assert (= (${op} ${a.term} ${b.term}) ${irModelOver(c, op, a, b)}))`)
        }
      }
    }
  }
  t.eqI32("nothing known is left to z3", c.defs.length, 0)
  t.eqStr("z3 agrees with each constant", agrees(hard), "sat")
  hard.push("(assert (= (bvadd #x01 #x01) #x03))")
  t.eqStr("z3 would refuse a wrong one", agrees(hard), "unsat")

  // A shortcut taken with one constant operand gives what the whole term gives.
  const d = new IrModelCtx([])
  const x = new IrModelBits(8, "x", false, 0, "")
  const wrong: string[] = []
  const units: u64[] = [0, 1, 255]
  for (const v of units) {
    const k = irModelConst(8, v)
    for (const op of bins) {
      wrong.push(`(not (= (${op} x ${k.term}) ${irModelBin(d, op, x, k).term}))`)
      wrong.push(`(not (= (${op} ${k.term} x) ${irModelBin(d, op, k, x).term}))`)
    }
    for (const op of overs) {
      wrong.push(`(not (= (${op} x ${k.term}) ${irModelOver(d, op, x, k)}))`)
      wrong.push(`(not (= (${op} ${k.term} x) ${irModelOver(d, op, k, x)}))`)
    }
  }
  for (const op of cmps) {
    wrong.push(`(not (= (${op} x x) ${irModelCmp(d, op, x, x)}))`)
    wrong.push(`(not (= (${op} x #x07) ${irModelCmp(d, op, x, irModelConst(8, 7))}))`)
  }
  const low = irModelCut(d, x, 0, 3)
  const high = irModelCut(d, x, 3, 5)
  wrong.push(`(not (= ${irModelConcat(d, high, low).term} x))`)
  wrong.push(`(not (= ${irModelExtend(d, x, 9, true).term} ((_ sign_extend 1) x)))`)
  wrong.push(`(not (= ${irModelExtend(d, x, 9, false).term} ((_ zero_extend 1) x)))`)
  wrong.push(`(not (= ${irModelCond(d, irModelCut(d, x, 7, 1))} (bvslt x #x00)))`)
  wrong.push(`(not (= ${irModelIte(d, "b", x, irModelConst(8, 7)).term} (ite b x #x07)))`)
  wrong.push(`(not (= ${irModelNumber(128, "-5").term} (bvneg (_ bv5 128))))`)
  wrong.push(`(not (= ${irModelNumber(128, "18446744073709551616").term} (concat (_ bv1 64) (_ bv0 64))))`)
  const script = ["(declare-const x (_ BitVec 8))", "(declare-const b Bool)"]
  for (const line of d.defs) {
    script.push(line)
  }
  script.push(`(assert (or ${wrong.join(" ")}))`)
  t.eqStr("no shortcut changes a value", agrees(script), "unsat")

  const eight = irModelConst(8, 200)
  t.eqStr("widened by its sign", irModelExtend(c, eight, 16, true).term, "(_ bv65480 16)")
  t.eqStr("widened by zeros", irModelExtend(c, eight, 16, false).term, "(_ bv200 16)")
  t.eqStr("widened to what it is", irModelExtend(c, eight, 8, true).term, eight.term)
  t.eqStr("cut from the middle", irModelCut(c, eight, 3, 4).term, "(_ bv9 4)")
  t.eqStr("side by side", irModelConcat(c, eight, irModelConst(8, 1)).term, "(_ bv51201 16)")
  t.eqStr("a negative number", irModelNumber(32, "-1").term, "(_ bv4294967295 32)")
  t.eqStr("the least i64", irModelNumber(64, "-9223372036854775808").term, "(_ bv9223372036854775808 64)")
  t.eqStr("true", irModelNumber(1, "true").term, "(_ bv1 1)")
  t.eqStr("false", irModelNumber(1, "false").term, "(_ bv0 1)")
  t.eqStr("a condition and back", irModelCond(c, irModelBit("p")), "p")
  t.eqStr("a bit that is 1", irModelCond(c, irModelBit("true")), "true")
  t.eqStr("a bit that is 0", irModelCond(c, irModelBit("false")), "false")
  t.eqStr("taken for sure", irModelIte(c, "true", eight, irModelConst(8, 1)).term, eight.term)
  t.eqStr("never taken", irModelIte(c, "false", eight, irModelConst(8, 1)).term, "(_ bv1 8)")
  t.eqI32("none of these needed a definition", c.defs.length, 0)
  t.eqStr("a term is named", irModelTerm(c, 8, "(bvnot x)").term, "t1")
  t.eqStr("and named once", irModelTerm(c, 8, "(bvnot x)").term, "t1")
  return t.done()
}
