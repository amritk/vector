import { Suite } from "nish/testing"
import { runZ3 } from "../../src/core/z3"
import { ProveFn, ProveProgram } from "../../src/prove/program"
import { proveLoad } from "../../src/prove/prove"
import {
  ProveBytes,
  ProveCtx,
  ProvePanic,
  ProveVal,
  proveAnyBytes,
  proveAnyOf,
  proveApply,
  proveBase,
  proveBlockers,
  proveBytesOf,
  proveDeclare,
  proveDef,
  proveEvaluate,
  proveInputs,
  proveInRange,
  proveIsBytes,
  proveRange,
  proveSignedLiteral,
  proveSort,
  proveWidth,
} from "../../src/prove/smt"

const NISH: string = ".nish/bin/nish"

/** What z3 says of an input to `fn` of `size` bytes, in an evaluation that is or is not `long`. */
const smtSized = (program: ProveProgram, fn: ProveFn, long: boolean, size: i32): string => {
  const c = new ProveCtx(program, false)
  c.long = long
  const args = proveInputs(c, fn).expect("the inputs")
  const n = size < 0 ? `(bvneg (_ bv${0 - size} 32))` : `(_ bv${size} 32)`
  const script = `${c.lines.join("\n")}\n(assert (= ${proveBytesOf(c, [], args[0]).length} ${n}))\n(echo "@@Q0")\n(check-sat)\n`
  return runZ3(script, 1).expect("z3").answers[0].result
}

export const main = (): i32 => {
  const t = new Suite("prove/smt")
  t.eqStr("a literal", proveSignedLiteral("7"), "(_ bv7 32)")
  t.eqStr("the lowest i32", proveSignedLiteral("-2147483648"), "(bvneg (_ bv2147483648 32))")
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

  const arrays: string[] = ["u8[]", "readonly u8[]", "u8", "i32[]", "u8[][]", "readonly u32[]", "string"]
  const sorts: string[] = ["(_ BitVec 32)", "(_ BitVec 32)", "(_ BitVec 8)", "", "", "", ""]
  for (let i = 0; i < arrays.length && i < sorts.length; i++) {
    t.eqStr(`the sort of ${arrays[i]}`, proveSort(arrays[i]), sorts[i])
    t.ok(`whether ${arrays[i]} is bytes`, proveIsBytes(arrays[i]) === i < 2)
  }
  t.eqStr("a readonly array is read as an array", proveBase("readonly u8[]"), "u8[]")

  const program = proveLoad(NISH, "tests/fixtures/prove/bad-claims.ts").expect("the program")
  const c = new ProveCtx(program, false)
  const a = proveDeclare(c, "i32")
  t.eqStr("a declaration", c.lines[0], `(declare-const ${a} (_ BitVec 32))`)
  const b = proveDef(c, "Bool", `(= ${a} ${a})`)
  t.eqStr("a definition", c.lines[1], `(define-fun ${b} () Bool (= ${a} ${a}))`)

  // Two arrays, and a reference that is one of them: what it holds follows which it is.
  const b2 = new ProveCtx(program, false)
  const first = proveAnyBytes(b2)
  const second = proveAnyBytes(b2)
  b2.objects.push(first)
  b2.objects.push(second)
  const which = new ProveVal("readonly u8[]", proveDeclare(b2, "u32"))
  which.targets.push(0)
  which.targets.push(1)
  const same = which.as("u8[]")
  t.eqStr("the same value as another type", `${same.type} ${same.term}`, `u8[] ${which.term}`)
  t.eqI32("may be the same arrays", toI32(same.targets.length), 2)
  const held = proveBytesOf(b2, [], same)
  const now = proveBytesOf(b2, [new ProveBytes("(_ bv9 32)", first.at)], same)
  const asks: string[] = [
    `(and (= ${which.term} (_ bv0 32)) (not (= ${held.length} ${first.length})))`,
    `(and (= ${which.term} (_ bv1 32)) (not (= ${held.length} ${second.length})))`,
    `(and (= ${which.term} (_ bv1 32)) (not (= (select ${held.at} (_ bv0 32)) (select ${second.at} (_ bv0 32)))))`,
    `(not (= ${held.length} ${second.length}))`,
    `(and (= ${which.term} (_ bv0 32)) (not (= ${now.length} (_ bv9 32))))`,
    `(and (= ${which.term} (_ bv1 32)) (not (= ${now.length} ${second.length})))`,
    `(bvslt ${first.length} (_ bv0 32))`,
  ]
  const says: string[] = ["unsat", "unsat", "unsat", "sat", "unsat", "unsat", "unsat"]
  for (let i = 0; i < asks.length && i < says.length; i++) {
    const asked = runZ3(`${b2.lines.join("\n")}\n(assert ${asks[i]})\n(echo "@@Q0")\n(check-sat)\n`, 1).expect("z3")
    t.eqStr(`which array is read, ${i}`, asked.answers[0].result, says[i])
  }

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

  // Up to the bound without `long`, past it with: no length is in both or in neither.
  const bytes = proveLoad(NISH, "tests/fixtures/prove/bytes-bad-claims.ts").expect("the bytes")
  const isLong = bytes.bySymbol("isLong")
  const words = bytes.bySymbol("sumWords")
  if (isLong === null || words === null) {
    t.fail("bytes.ts has isLong and sumWords", "not found")
    return t.done()
  }
  const sizes: i32[] = [-1, 0, 15, 16, 17]
  const within: string[] = ["unsat", "sat", "sat", "sat", "unsat"]
  const past: string[] = ["unsat", "unsat", "unsat", "unsat", "sat"]
  for (let i = 0; i < sizes.length && i < within.length && i < past.length; i++) {
    t.eqStr(`${sizes[i]} bytes in the bound`, smtSized(bytes, isLong, false, sizes[i]), within[i])
    t.eqStr(`${sizes[i]} bytes past it`, smtSized(bytes, isLong, true, sizes[i]), past[i])
  }
  // Two parameters may be one array where a write or a `===` could tell, and only there.
  const writes = proveLoad(NISH, "tests/fixtures/prove/writes-claims.ts").expect("the writes")
  const shares: string[] = ["copyBytes", "reverseInto", "pick", "areOne", "putLast", "put", "readU32", "freshEach"]
  const shared: boolean[] = [true, true, true, true, true, false, false, false]
  for (let i = 0; i < shares.length && i < shared.length; i++) {
    const fn = writes.bySymbol(shares[i])
    if (fn === null) {
      t.fail("writes.ts has it", shares[i])
      continue
    }
    const ran = proveEvaluate(writes, fn, false, false).expect(shares[i])
    t.ok(`${shares[i]} is given one array twice: ${shared[i]}`, ran.c.shared === shared[i])
  }
  const apart = bytes.bySymbol("switches")
  t.ok(
    "two arrays that are only read are left apart",
    apart !== null && !proveEvaluate(bytes, apart, false, false).expect("switches").c.shared,
  )
  t.ok("an array of anything else has no input", proveInputs(new ProveCtx(bytes, false), words).isErr())

  // Every form a listing meets in functions vector can read is one it has a
  // rule for, so it adds nothing to the refusal it was given.
  const readable: string[] = [
    "loops-claims.ts",
    "ops-claims.ts",
    "bytes-claims.ts",
    "packet-number.ts",
    "ranges-claims.ts",
    "writes-claims.ts",
  ]
  for (const file of readable) {
    const read = proveLoad(NISH, `tests/fixtures/prove/${file}`).expect(file)
    for (const fn of read.modules[0].fns) {
      t.eqStr(`${file}: ${fn.name} has no blocker`, proveBlockers(read, fn, "first").join(" | "), "first")
    }
  }

  t.ok("an argument too few is refused", proveApply(c, half, [], "true").isErr())
  return t.done()
}
