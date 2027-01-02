// `src/prove/ir/modelcallee.ts`: what each call reaches, and every call refused by name.
import { Suite } from "nish/testing"
import { irModelCalled, irModelIsPanic } from "../../../src/prove/ir/modelcallee"
import { IrModelCtx } from "../../../src/prove/ir/modelctx"
import { irTextRead } from "../../../src/prove/ir/text"
import { irBodyRead } from "../../../src/prove/ir/textbody"
import { IrModule } from "../../../src/prove/ir/types"

const other: string = `define void @there() {
  ret void
}
define internal void @secret() {
  ret void
}
define private void @hidden() {
  ret void
}
define weak void @weak_there() {
  ret void
}
define linkonce_odr void @odr_there() {
  ret void
}
define void @maybe() {
  ret void
}
`

/** What the first call of `@f` reaches: the file, the function, and how it ends. */
const reaches = (head: string, call: string): string => {
  const mods: IrModule[] = []
  mods.push(
    irTextRead("a.ll", `${head}\ndefine void @f(ptr %p) {\n  ${call}\n  ret void\n}\n`).expect("the first file"),
  )
  mods.push(irTextRead("b.ll", other).expect("the second file"))
  const c = new IrModelCtx(mods)
  const at: i32 = mods[0].functionAt.get("f") ?? 0
  const body = irBodyRead(mods[0], mods[0].functions[at]).expect("the body")
  const r = irModelCalled(c, mods[0], body.blocks[0].insts[0])
  if (r.isErr()) {
    return r.error
  }
  const ends = r.value.panics ? (r.value.unwinds ? " unwinds" : " panics") : ""
  return `${r.value.m.path} ${r.value.fn.name}${r.value.declared.defined ? "" : " declared"}${ends}`
}

export const main = (): i32 => {
  const t = new Suite("prove/ir/modelcallee")
  const no = ":0: UNSUPPORTED a call"
  const call = "call void @g()"
  const quits = "call void @g() noreturn"

  t.eqStr("its own file's", reaches("define internal void @g() {\n  ret void\n}", call), "a.ll g")
  t.eqStr("one another file defines", reaches("declare void @there()", "call void @there()"), "b.ll there declared")
  t.eqStr(
    "one that is hidden there",
    reaches("declare void @secret()", "call void @secret()"),
    `${no} of @secret, which no file defines`,
  )
  t.eqStr(
    "or private there",
    reaches("declare void @hidden()", "call void @hidden()"),
    `${no} of @hidden, which no file defines`,
  )
  t.eqStr(
    "a weak one there",
    reaches("declare void @weak_there()", "call void @weak_there()"),
    `${no} of @weak_there, whose linkage is weak`,
  )
  t.eqStr(
    "one of several equal ones there",
    reaches("declare void @odr_there()", "call void @odr_there()"),
    "b.ll odr_there declared",
  )
  t.eqStr(
    "one that may be missing",
    reaches("declare extern_weak void @maybe()", "call void @maybe()"),
    `${no} of @maybe, whose linkage is extern_weak`,
  )
  t.eqStr(
    "its own weak one",
    reaches("define weak void @g() {\n  ret void\n}", call),
    `${no} of @g, whose linkage is weak`,
  )
  t.eqStr(
    "its own linkonce one",
    reaches("define linkonce void @g() {\n  ret void\n}", call),
    `${no} of @g, whose linkage is linkonce`,
  )
  t.eqStr("no file's", reaches("declare void @g()", call), `${no} of @g, which no file defines`)
  t.eqStr(
    "one that never returns is no panic by that alone",
    reaches("declare void @exit() noreturn", "call void @exit() noreturn"),
    `${no} of @exit, which no file defines`,
  )
  t.eqStr("one that is not declared", reaches("", quits), `${no} of @g, which the file does not declare`)
  t.eqStr("a pointer", reaches("", "call void %p()"), `${no} through a pointer`)
  t.eqStr(
    "any number of arguments",
    reaches("declare void @g(...)", "call void (...) @g()"),
    `${no} of @g, which takes any number of arguments`,
  )

  t.eqStr(
    "a panic by its declaration",
    reaches("declare void @abort() noreturn", "call void @abort()"),
    "a.ll abort declared panics",
  )
  t.eqStr(
    "a panic by its call",
    reaches("declare void @abort()", "call void @abort() noreturn"),
    "a.ll abort declared panics",
  )
  t.eqStr(
    "a panic's name that may return",
    reaches("declare void @abort()", "call void @abort()"),
    `${no} of @abort, which no file defines`,
  )
  t.eqStr(
    "a panic's name on a body is that body",
    reaches("define void @abort() {\n  ret void\n}", "call void @abort() noreturn"),
    "a.ll abort",
  )
  t.eqStr(
    "a weak declaration of a panic",
    reaches("declare extern_weak void @nish_panic_overflow() noreturn", "call void @nish_panic_overflow()"),
    "a.ll nish_panic_overflow declared panics",
  )
  const rust = "_RNvNtCsiNekjdl96nZ_4core9panicking18panic_bounds_check"
  t.eqStr(
    "a Rust panic unwinds",
    reaches(`declare void @${rust}() noreturn`, `call void @${rust}()`),
    `a.ll ${rust} declared unwinds`,
  )
  t.eqStr(
    "unless its declaration says not",
    reaches(`declare void @${rust}() noreturn nounwind`, `call void @${rust}()`),
    `a.ll ${rust} declared panics`,
  )
  t.eqStr(
    "or its call does",
    reaches(`declare void @${rust}() noreturn`, `call void @${rust}() nounwind`),
    `a.ll ${rust} declared panics`,
  )
  t.eqStr(
    "a C assertion does not",
    reaches("declare void @__assert_fail() noreturn", "call void @__assert_fail()"),
    "a.ll __assert_fail declared panics",
  )

  const yes: string[] = [
    "nish_panic",
    "nish_panic_index_at",
    "abort",
    "__assert_fail",
    "_ZN4core9panicking5panic17h0123456789abcdefE",
    "_ZN3std9panicking11begin_panic17h0123456789abcdefE",
    "_RNvNtNtCsiNekjdl96nZ_4core9panicking11panic_const24panic_const_add_overflow",
    "_RINvNtCs6dJFaLZZr4u_3std9panicking11begin_panicReEB4_",
    "_RNvNtCsiNekjdl96nZ_4core6option13unwrap_failed",
    "_RNvNtCsiNekjdl96nZ_4core6result13unwrap_failed",
    "_RNvNtNtCsiNekjdl96nZ_4core5slice5index16slice_index_fail",
    "_RNvNtCsiNekjdl96nZ_4core3str16slice_error_fail",
    "_RNvNtCsiNekjdl96nZ_4core4cell22panic_already_borrowed",
  ]
  for (const name of yes) {
    t.ok(`${name} is a panic`, irModelIsPanic(name))
  }
  const not: string[] = [
    "",
    "nish_panicky",
    "my_nish_panic_",
    "aborts",
    "exit",
    "longjmp",
    "_R",
    "_RNvCs",
    "_RNvCsiNekjdl96nZ_4main4core9panicking",
    "_RNvNtCsiNekjdl96nZ_4core7process4exit",
    "_ZN3std7process4exit17h0123456789abcdefE",
    "4core9panicking5panic",
  ]
  for (const name of not) {
    t.ok(`${name} is not`, !irModelIsPanic(name))
  }
  return t.done()
}
