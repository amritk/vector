import { Suite } from "nish/testing"
import { runZ3 } from "../../src/core/z3"
import { proveLoad } from "../../src/prove/prove"
import {
  ProveCtx,
  ProvePanic,
  ProveVal,
  proveAnyOf,
  proveApply,
  proveBase,
  proveDeclare,
  proveDef,
  proveInRange,
  proveRange,
  proveSort,
  proveWidth,
} from "../../src/prove/smt"

const NISH: string = ".nish/bin/nish"

export const main = (): i32 => {
  const t = new Suite("prove/smt")
  const types: string[] = ["i32", "u32", "i64", "u64", "u8", "u16", "boolean", "f64", "integer<0, 5>", "string"]
  const widths: i32[] = [32, 32, 64, 64, 8, 16, 0, 0, 32, 0]
  for (let i = 0; i < types.length && i < widths.length; i++) {
    t.eqI32(`the width of ${types[i]}`, proveWidth(types[i]), widths[i])
  }
  t.eqStr("a boolean's sort", proveSort("boolean"), "Bool")
  t.eqStr("a u8's sort", proveSort("u8"), "(_ BitVec 8)")
  t.eqStr("no sort", proveSort("f64"), "")

  t.eqStr("a ranged type's sort", proveSort("integer<-4, 9>"), "(_ BitVec 32)")
  t.eqStr("is read as an i32", proveBase("integer<-4, 9>"), "i32")
  t.eqStr("any other type is itself", proveBase("u16"), "u16")
  t.eqStr("its ends", proveRange("integer<-4, 9>").join(" "), "(bvneg (_ bv4 32)) (_ bv9 32)")
  t.eqI32("no other type has ends", toI32(proveRange("i32").length), 0)
  t.eqStr("in range", proveInRange("integer<0, 9>", "x"), "(and (bvsle (_ bv0 32) x) (bvsle x (_ bv9 32)))")
  t.eqStr("every i32 is an i32", proveInRange("i32", "x"), "")
  t.eqStr("none of none", proveAnyOf([]), "(or false)")
  t.eqStr("one of two", proveAnyOf([new ProvePanic("p", "", ""), new ProvePanic("q", "", "")]), "(or false p q)")

  const program = proveLoad(NISH, "tests/fixtures/prove/bad-claims.ts").expect("the program")
  const c = new ProveCtx(program, false)
  const a = proveDeclare(c, "i32")
  t.eqStr("a declaration", c.lines[0], `(declare-const ${a} (_ BitVec 32))`)
  const b = proveDef(c, "Bool", `(= ${a} ${a})`)
  t.eqStr("a definition", c.lines[1], `(define-fun ${b} () Bool (= ${a} ${a}))`)

  // half(-7) is -3, toward zero, by the terms alone.
  const half = program.bySymbol("half")
  if (half === null) {
    t.fail("bad.ts has half", "not found")
    return t.done()
  }
  const r = proveApply(c, half, [new ProveVal("i32", a)], "true").expect("half")
  t.eqStr("its type", r.type, "i32")
  t.eqI32("a division by the literal 2 records both its panics", toI32(c.panics.length), 2)
  const script = `${c.lines.join("\n")}\n(assert (= ${a} (bvneg (_ bv7 32))))\n(echo "@@Q0")\n(check-sat)\n(get-value (${r.term}))\n`
  const run = runZ3(script, 1).expect("z3")
  t.eqStr("half(-7)", run.answers[0].value(r.term) ?? "", "#xfffffffd")

  const r2 = new ProveCtx(program, false)
  const die = proveDeclare(r2, "integer<1, 6>")
  t.eqStr("a ranged constant is in range", r2.lines[1], `(assert ${proveInRange("integer<1, 6>", die)})`)
  r2.arm("a", "p")
  r2.arm("b", "q")
  r2.arm("a", "r")
  t.eqStr("a branch met twice is one branch", `${r2.armKeys.join(" ")} ${toI32(r2.arms.length)}`, "a b 2")

  t.ok("an argument too few is refused", proveApply(c, half, [], "true").isErr())
  return t.done()
}
