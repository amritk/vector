import { Suite } from "nish/testing"
import { IrModelCtx } from "../../../src/prove/ir/modelctx"
import { irModelLayout, irModelLayoutCheck, irModelResolve } from "../../../src/prove/ir/modellayout"
import { irTextRead } from "../../../src/prove/ir/text"
import { IrModule } from "../../../src/prove/ir/types"

const moduleOf = (text: string): IrModule => irTextRead("a.ll", text).expect("the module")

/** Lays out the type a global has. */
const laid = (type: string): string => {
  const m = moduleOf(`%T = type { i8, i32, ptr }\n%O = type opaque\n@g = external global ${type}\n`)
  const c = new IrModelCtx([m])
  c.path = "a.ll"
  const out = irModelLayout(c, m, m.globals[0].type, 0)
  if (out.isErr()) {
    return out.error
  }
  let text = `${out.value.size} ${out.value.align}`
  for (const o of out.value.offsets) {
    text = `${text} @${o}`
  }
  return text
}

const checked = (layout: string): string => {
  const out = irModelLayoutCheck(moduleOf(layout === "" ? "" : `target datalayout = "${layout}"\n`))
  return out.isErr() ? out.error : "ok"
}

export const main = (): i32 => {
  const t = new Suite("prove/ir/modellayout")
  t.eqStr("i1", laid("i1"), "1 1")
  t.eqStr("i8", laid("i8"), "1 1")
  t.eqStr("i9", laid("i9"), "2 2")
  t.eqStr("i16", laid("i16"), "2 2")
  t.eqStr("i17", laid("i17"), "4 4")
  t.eqStr("i32", laid("i32"), "4 4")
  t.eqStr("i33", laid("i33"), "8 8")
  t.eqStr("i64", laid("i64"), "8 8")
  t.eqStr("i128", laid("i128"), "a.ll:0: UNSUPPORTED an integer of 128 bits in memory")
  t.eqStr("ptr", laid("ptr"), "8 8")
  t.eqStr("float", laid("float"), "4 4")
  t.eqStr("double", laid("double"), "8 8")
  t.eqStr("an array", laid("[3 x i16]"), "6 2")
  t.eqStr("an array of none", laid("[0 x i64]"), "0 8")
  t.eqStr(
    "an array past any memory",
    laid("[1099511627777 x i8]"),
    "a.ll:0: UNSUPPORTED an array of 1099511627777 elements",
  )
  t.eqStr("a struct with gaps", laid("{ i8, i32, i8 }"), "12 4 @0 @4 @8")
  t.eqStr("a packed struct", laid("<{ i8, i32, i8 }>"), "6 1 @0 @1 @5")
  t.eqStr("an empty struct", laid("{}"), "0 1")
  t.eqStr("a named struct", laid("%T"), "16 8 @0 @4 @8")
  t.eqStr("a struct in a struct", laid("{ i8, %T }"), "24 8 @0 @8")
  t.eqStr("a struct with no body", laid("%O"), "a.ll:0: UNSUPPORTED the size of %O, which has no body")
  t.ok("a vector", laid("<4 x i32>").indexOf("UNSUPPORTED") > 0)

  const m = moduleOf("%T = type { i8 }\n@g = external global %T\n")
  const c = new IrModelCtx([m])
  t.eqI32("a name resolves", irModelResolve(c, m, m.globals[0].type).expect("%T").elems.length, 1)

  t.eqStr("nish names no layout", checked(""), "ok")
  t.eqStr("x86-64", checked("e-m:e-p270:32:32-p271:32:32-p272:64:64-i64:64-i128:128-f80:128-n8:16:32:64-S128"), "ok")
  t.eqStr("a pointer of 64 bits", checked("e-p:64:64"), "ok")
  t.eqStr("big-endian", checked("E-i64:64"), "a.ll:1: UNSUPPORTED the data layout part E")
  t.eqStr("a pointer of 32 bits", checked("e-p:32:32-i64:64"), "a.ll:1: UNSUPPORTED the data layout part p:32:32")
  t.eqStr("pointers with no fixed bits", checked("e-i64:64-ni:1"), "a.ll:1: UNSUPPORTED the data layout part ni:1")
  t.eqStr(
    "i64 aligned to less",
    checked("e-m:e"),
    "a.ll:1: UNSUPPORTED a data layout that does not align i64 to 64 bits",
  )
  return t.done()
}
