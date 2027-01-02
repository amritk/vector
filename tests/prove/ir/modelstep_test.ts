// `src/prove/ir/modelstep.ts`: each kind of instruction on fixed numbers, and
// each one that is refused. What an operator does is `modelop_test.ts`'s.
import { Suite } from "nish/testing"
import { proveAsk } from "../../../src/prove/ask"
import { irModelShape } from "../../../src/prove/ir/modelcfg"
import { IrModelCtx, IrModelVal } from "../../../src/prove/ir/modelctx"
import { IrModelFrame, irModelKeep, irModelOperand, irModelStep } from "../../../src/prove/ir/modelstep"
import { irModelConst } from "../../../src/prove/ir/modelterm"
import { irModelDefined, irModelInt, irModelNull } from "../../../src/prove/ir/modelvalue"
import { irTextRead } from "../../../src/prove/ir/text"
import { irBodyRead } from "../../../src/prove/ir/textbody"
import { IrInst, IrModule, IrOp, IrType, IrTypeKind, IrValue, IrValueKind } from "../../../src/prove/ir/types"

/** A call of `@f(i32 %a, i64 %x, i1 %c)` that has not started. */
const begin = (c: IrModelCtx, late: string[]): IrModelFrame => {
  const m = c.modules[0]
  const at: i32 = m.functionAt.get("f") ?? 0
  const fn = m.functions[at]
  const body = irBodyRead(m, fn).expect("the body is read")
  const params: string[] = ["a", "x", "c"]
  return new IrModelFrame(m, fn, body, irModelShape(body, params, "f.ll").expect("its shape"), late)
}

const text = (type: string, body: string): string =>
  `%pair = type { i8, i32 }\ndefine ${type} @f(i32 %a, i64 %x, i1 %c) {\n${body}\n}\n!0 = !{i32 0, i32 9}\n!1 = !{i32 0, i32 3}\n!2 = !{i32 0, i32 4}\n`

const read = (type: string, body: string): IrModelCtx => {
  const mods: IrModule[] = []
  mods.push(irTextRead("f.ll", text(type, body)).expect("the file is read"))
  return new IrModelCtx(mods)
}

/** Runs the entry block on a = 7, x = 2, c = true, and says what it returns, or why not. */
const gives = (type: string, body: string, late: string[]): string => {
  const c = read(type, body)
  const f = begin(c, late)
  f.at = 0
  irModelKeep(f, "a", irModelInt(irModelConst(32, 7), "false"))
  irModelKeep(f, "x", irModelInt(irModelConst(64, 2), "false"))
  irModelKeep(f, "c", irModelInt(irModelConst(1, 1), "false"))
  const insts = f.body.blocks[0].insts
  for (let i = 0; i + 1 < insts.length; i++) {
    const ran = irModelStep(c, f, insts[i])
    if (ran.isErr()) {
      return ran.error
    }
  }
  const val = irModelOperand(c, f, insts[insts.length - 1].operands[0])
  if (val.isErr()) {
    return val.error
  }
  irModelDefined(c, val.value, "the result")
  const names: string[] = []
  const script: string[] = [c.defs.join("\n"), `(define-fun res () Int (bv2nat ${val.value.bits.term}))`]
  for (const p of c.faults) {
    script.push(`(define-fun q${names.length} () Bool ${p.term})`)
    names.push(`q${names.length}`)
  }
  // A fault that some address allows counts, so it is asked for first.
  script.push(`(push)\n(assert (or false ${names.join(" ")}))\n(echo "@@Q0")\n(check-sat)`)
  script.push(`(get-value (res ${names.join(" ")}))\n(pop)\n(echo "@@Q1")\n(check-sat)\n(get-value (res))\n`)
  const answers = proveAsk(script.join("\n"), 2).expect("z3 takes the script").answers
  for (let i = 0; i < names.length; i++) {
    const met = answers[0].value(names[i])
    if (met !== null && met === "true") {
      return c.faults[i].what
    }
  }
  return answers[1].value("res") ?? answers[1].result
}

const failed = (r: Result<IrModelVal, string>): string => (r.isErr() ? r.error : "a value")
const stuck = (r: Result<boolean, string>): string => (r.isErr() ? r.error : "it ran")

const int = (t: Suite, name: string, body: string, want: string): void => {
  t.eqStr(name, gives("i32", body, []), want)
}

export const main = (): i32 => {
  const t = new Suite("prove/ir/modelstep")
  const no = ":0: UNSUPPORTED"

  int(t, "an operator of two locals", "  %v = sub i32 %a, 3\n  ret i32 %v", "4")
  int(t, "with its flags", "  %v = sub nuw i32 %a, 8\n  ret i32 %v", "a sub that breaks its nuw")
  int(t, "a comparison", "  %k = icmp ugt i32 %a, 6\n  %v = zext i1 %k to i32\n  ret i32 %v", "1")
  int(t, "with its predicate", "  %k = icmp ugt i32 %a, 7\n  %v = zext i1 %k to i32\n  ret i32 %v", "0")
  int(
    t,
    "a select takes the second operand when the bit is set",
    "  %v = select i1 %c, i32 5, i32 6\n  ret i32 %v",
    "5",
  )
  int(t, "a cast to its own type", "  %v = trunc i64 %x to i32\n  ret i32 %v", "2")
  int(t, "a freeze of nothing in particular", "  %u = freeze i32 undef\n  %v = sub i32 %u, %u\n  ret i32 %v", "0")
  int(t, "a value never made certain", "  %u = add i32 undef, 1\n  ret i32 %u", "the result that is undefined")
  const two = "  %p = insertvalue { i32, i32 } { i32 1, i32 2 }, i32 %a, 1\n"
  int(t, "an insert leaves the other part", `${two}  %v = extractvalue { i32, i32 } %p, 0\n  ret i32 %v`, "1")
  int(t, "and puts its own", `${two}  %v = extractvalue { i32, i32 } %p, 1\n  ret i32 %v`, "7")

  const four = "  %p = alloca [4 x i32], align 16\n"
  const at = "  %q = getelementptr inbounds [4 x i32], ptr %p, i64 0, i64"
  const keep = "  store i32 %a, ptr %q, align 4\n  %v = load i32, ptr %q, align 4\n  ret i32 %v"
  int(t, "a variable holds what is stored", `${four}${at} %x\n${keep}`, "7")
  int(t, "its last element", `${four}${at} 3\n${keep}`, "7")
  int(t, "one past its end", `${four}${at} 4\n${keep}`, "a store outside %p")
  int(t, "one before its start", `${four}${at} -1\n${keep}`, "an address computed outside %p")
  int(
    t,
    "a variable of a counted size",
    `  %p = alloca i32, i64 4, align 4\n  %q = getelementptr i32, ptr %p, i64 3\n${keep}`,
    "7",
  )
  int(
    t,
    "and one past it",
    `  %p = alloca i32, i64 4, align 4\n  %q = getelementptr i32, ptr %p, i64 4\n${keep}`,
    "a store outside %p",
  )
  const field = "  %q = getelementptr %pair, ptr %p, i32 0, i32 1\n"
  int(t, "a field at its own offset", `  %p = alloca %pair\n${field}${keep}`, "7")

  // An alignment that is left out is the type's.
  const halves = "  %p = alloca [3 x i16], align 4\n  %q = getelementptr i16, ptr %p, i64"
  int(
    t,
    "a store with no alignment",
    `${halves} 1\n  store i32 1, ptr %q\n  ret i32 0`,
    "a store of %p that is not aligned to 4",
  )
  int(t, "a store that says less", `${halves} 1\n  store i32 1, ptr %q, align 2\n  ret i32 0`, "0")
  const wrote = `${halves} 1\n  store i32 1, ptr %q, align 2\n`
  int(
    t,
    "a load with no alignment",
    `${wrote}  %v = load i32, ptr %q\n  ret i32 %v`,
    "a load of %p that is not aligned to 4",
  )
  int(t, "a load that says less", `${wrote}  %v = load i32, ptr %q, align 2\n  ret i32 %v`, "1")
  int(
    t,
    "a variable of its type's alignment",
    "  %p = alloca i32\n  store i32 3, ptr %p, align 4\n  %v = load i32, ptr %p, align 4\n  ret i32 %v",
    "3",
  )
  int(
    t,
    "and of no more",
    "  %p = alloca i32\n  store i32 3, ptr %p, align 8\n  ret i32 1",
    "a store of %p that is not aligned to 8",
  )
  int(
    t,
    "a promise on a store",
    "  %p = alloca i32, align 4\n  store i32 3, ptr %p, align 4, !range !0\n  ret i32 1",
    `${no} the attachment !range on store`,
  )
  int(
    t,
    "a load's promise",
    "  %p = alloca i32, align 4\n  store i32 3, ptr %p, align 4\n  %v = load i32, ptr %p, align 4, !range !1\n  ret i32 %v",
    "the result of a load that breaks its range(i32 0, i32 3)",
  )

  int(
    t,
    "and one it keeps",
    "  %p = alloca i32, align 4\n  store i32 3, ptr %p, align 4\n  %v = load i32, ptr %p, align 4, !range !2\n  ret i32 %v",
    "3",
  )
  const used = "  %p = alloca i32, align 4\n  store i32 1, ptr %p, align 4\n  ret i32 1"
  t.eqStr("a variable whose life is marked", gives("i32", used, ["p"]), "a store of %p, which is not alive")
  t.eqStr("and one whose is not", gives("i32", used, ["q"]), "1")

  int(
    t,
    "a count that may be anything",
    "  %n = freeze i64 undef\n  %p = alloca i8, i64 %n\n  ret i32 1",
    `${no} an alloca of a number of elements that is not a constant`,
  )
  int(
    t,
    "a count that is not constant",
    "  %p = alloca i8, i64 undef\n  ret i32 1",
    `${no} an alloca of a number of elements that is not a constant`,
  )
  int(
    t,
    "a count that is too large",
    "  %p = alloca i16, i64 549755813889\n  ret i32 1",
    `${no} an alloca of 549755813889 elements`,
  )
  int(t, "a count that is not", "  %p = alloca i16, i64 549755813888\n  ret i32 1", "1")
  int(t, "elements of no size", "  %p = alloca {}, i64 549755813889\n  ret i32 1", "1")

  // What no file can hold, or only a later block.
  const c = read("i32", "  %p = alloca i32, align 4\n  %v = add i32 %a, 1\n  ret i32 %v")
  const f = begin(c, [])
  t.eqI32("a frame has a slot for each local", f.vals.length, 5)
  t.eqI32("and no way into any block", f.pending[0].length, 0)
  const insts = f.body.blocks[0].insts
  f.at = 1
  t.eqStr(
    "a variable made outside the entry",
    stuck(irModelStep(c, f, insts[0])),
    `${no} an alloca outside the entry block`,
  )
  f.at = 0
  const want = `${no} %a, which has no value of that type here`
  t.eqStr("a local before it has a value", failed(irModelOperand(c, f, insts[1].operands[0])), want)
  irModelKeep(f, "a", irModelNull())
  t.eqStr("a pointer where an integer is read", failed(irModelOperand(c, f, insts[1].operands[0])), want)
  irModelKeep(f, "a", irModelInt(irModelConst(16, 1), "false"))
  t.eqStr("another width", failed(irModelOperand(c, f, insts[1].operands[0])), want)
  irModelKeep(f, "nobody", irModelNull())
  const nobody = new IrValue(IrValueKind.Local, new IrType(IrTypeKind.Ptr), "nobody")
  t.eqStr(
    "a local that is not in the body",
    failed(irModelOperand(c, f, nobody)),
    `${no} %nobody, which has no value of that type here`,
  )
  const ops: IrOp[] = [IrOp.Add, IrOp.Load, IrOp.Store, IrOp.Select, IrOp.Getelementptr]
  for (const op of ops) {
    const bare = new IrInst(op, "r", new IrType(IrTypeKind.Int), 1)
    t.eqStr(`a ${String(op)} of nothing`, stuck(irModelStep(c, f, bare)), `${no} ${String(op)} with 0 operands`)
  }
  return t.done()
}
