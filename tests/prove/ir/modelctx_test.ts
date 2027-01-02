import { Suite } from "nish/testing"
import {
  IrModelCtx,
  irModelAnd,
  irModelAssert,
  irModelDeclare,
  irModelDef,
  irModelFault,
  irModelName,
  irModelNot,
  irModelOr,
  irModelPick,
  irModelRefusal,
  irModelSplit,
} from "../../../src/prove/ir/modelctx"

export const main = (): i32 => {
  const t = new Suite("prove/ir/modelctx")
  const c = new IrModelCtx([])
  c.path = "a.ll"
  c.line = 7

  t.eqStr("a refusal names its place", irModelRefusal(c, "a thing"), "a.ll:7: UNSUPPORTED a thing")
  t.eqStr("names count up", irModelName(c), "t1")
  t.eqStr("a declaration", irModelDeclare(c, "Bool"), "t2")
  t.eqStr("a literal keeps its text", irModelDef(c, "(_ BitVec 8)", "(_ bv1 8)"), "(_ bv1 8)")
  t.eqStr("a term of one sort", irModelDef(c, "Bool", "(f)"), "t3")
  t.eqStr("is named once", irModelDef(c, "Bool", "(f)"), "t3")
  t.eqStr("for each sort", irModelDef(c, "Int", "(f)"), "t4")
  irModelAssert(c, "true")
  irModelAssert(c, "p")
  t.eqStr(
    "the script so far",
    c.defs.join("\n"),
    "(declare-fun t2 () Bool)\n(define-fun t3 () Bool (f))\n(define-fun t4 () Int (f))\n(assert p)",
  )

  const no = irModelNot(c, "p")
  t.eqStr("not", c.defs[c.defs.length - 1], `(define-fun ${no} () Bool (not p))`)
  t.eqStr("not twice", irModelNot(c, no), "p")
  t.eqStr("not true", irModelNot(c, "true"), "false")
  t.eqStr("not false", irModelNot(c, "false"), "true")

  t.eqStr("and true on the left", irModelAnd(c, "true", "p"), "p")
  t.eqStr("and true on the right", irModelAnd(c, "p", "true"), "p")
  t.eqStr("and itself", irModelAnd(c, "p", "p"), "p")
  t.eqStr("and false on the left", irModelAnd(c, "false", "p"), "false")
  t.eqStr("and false on the right", irModelAnd(c, "p", "false"), "false")
  t.eqStr("and its opposite", irModelAnd(c, "p", no), "false")
  const both = irModelAnd(c, "p", "q")
  t.eqStr("and", c.defs[c.defs.length - 1], `(define-fun ${both} () Bool (and p q))`)

  t.eqStr("or false on the left", irModelOr(c, "false", "p"), "p")
  t.eqStr("or false on the right", irModelOr(c, "p", "false"), "p")
  t.eqStr("or itself", irModelOr(c, "p", "p"), "p")
  t.eqStr("or true on the left", irModelOr(c, "true", "p"), "true")
  t.eqStr("or true on the right", irModelOr(c, "p", "true"), "true")
  t.eqStr("or its opposite", irModelOr(c, no, "p"), "true")
  const either = irModelOr(c, "p", "q")
  t.eqStr("or", c.defs[c.defs.length - 1], `(define-fun ${either} () Bool (or p q))`)

  t.eqStr("pick of one thing", irModelPick(c, "p", "q", "q"), "q")
  t.eqStr("pick when true", irModelPick(c, "true", "q", "r"), "q")
  t.eqStr("pick when false", irModelPick(c, "false", "q", "r"), "r")
  t.eqStr("pick true or", irModelPick(c, "p", "true", "q"), either)
  t.eqStr("pick and false", irModelPick(c, "p", "q", "false"), both)
  const unless = irModelPick(c, "p", "false", "q")
  t.eqStr("pick false or", c.defs[c.defs.length - 1], `(define-fun ${unless} () Bool (and ${no} q))`)
  const implied = irModelPick(c, "p", "q", "true")
  t.eqStr("pick or true", c.defs[c.defs.length - 1], `(define-fun ${implied} () Bool (or ${no} q))`)
  const picked = irModelPick(c, "p", "q", "r")
  t.eqStr("pick", c.defs[c.defs.length - 1], `(define-fun ${picked} () Bool (ite p q r))`)

  const halves = irModelSplit(c, "q", "p")
  t.eqStr("the half where it holds", halves[0], irModelAnd(c, "q", "p"))
  t.eqStr("the half where it does not", halves[1], irModelAnd(c, "q", no))
  t.eqStr("both halves are the whole", irModelOr(c, halves[0], halves[1]), "q")
  t.eqStr("in either order", irModelOr(c, halves[1], halves[0]), "q")
  t.eqStr("a split on a constant", irModelSplit(c, "q", "true").join(" "), "q false")

  irModelFault(c, "false", "nothing")
  t.eqI32("what cannot happen is no fault", c.faults.length, 0)
  c.live = "q"
  irModelFault(c, "p", "a bad thing")
  t.eqI32("a fault", c.faults.length, 1)
  t.eqStr("only where execution is", c.faults[0].term, halves[0])
  t.eqStr("what it is", c.faults[0].what, "a bad thing")
  t.eqStr("where it is", c.faults[0].place, "a.ll:7")
  return t.done()
}
