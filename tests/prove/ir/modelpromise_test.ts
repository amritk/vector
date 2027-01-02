import { Suite } from "nish/testing"
import { proveAsk } from "../../../src/prove/ask"
import {
  IrModelBits,
  IrModelCtx,
  IrModelRole,
  IrModelScope,
  IrModelVal,
  irModelDeclare,
} from "../../../src/prove/ir/modelctx"
import { irModelAnyBytes, irModelLife, irModelLoad, irModelMake, irModelStore } from "../../../src/prove/ir/modelmemory"
import {
  irModelArgument,
  irModelAttached,
  irModelConfine,
  irModelNoReturn,
  irModelResult,
  irModelReturned,
} from "../../../src/prove/ir/modelpromise"
import { irModelEnter, irModelLeave, irModelLooked } from "../../../src/prove/ir/modeltag"
import { irModelConst } from "../../../src/prove/ir/modelterm"
import { irModelInt, irModelNull, irModelPoint, irModelVoid } from "../../../src/prove/ir/modelvalue"
import { irTextRead } from "../../../src/prove/ir/text"
import { IrAttach, IrAttr, IrModule, IrOp, IrType, IrTypeKind } from "../../../src/prove/ir/types"

const empty = (): IrModule => irTextRead("m.ll", "%pair = type { i8, i32 }\n").expect("it reads")

const attr = (name: string, args: string[]): IrAttr => new IrAttr(name, args)

const int = (bits: i32): IrType => {
  const type = new IrType(IrTypeKind.Int)
  type.bits = bits
  return type
}

const last = (c: IrModelCtx): string => (c.faults.length > 0 ? c.faults[c.faults.length - 1].what : "none")
const term = (c: IrModelCtx): string => (c.faults.length > 0 ? c.faults[c.faults.length - 1].term : "false")
const said = (r: Result<boolean, string>): string => (r.isErr() ? r.error : "")
const given = (r: Result<IrModelVal, string>): string => (r.isErr() ? r.error : "")

// A call given a pointer to the 8 bytes of a local, aligned to 8.
class Given {
  c: IrModelCtx
  m: IrModule
  scope: IrModelScope
  local: i32

  constructor(role: IrModelRole) {
    this.c = new IrModelCtx([])
    this.m = empty()
    this.local = irModelMake(this.c, "%x", role, irModelConst(64, 8), 8, irModelAnyBytes(this.c))
    this.scope = irModelEnter(this.c)
  }
}

const pass = (g: Given, val: IrModelVal, name: string, args: string[]): string =>
  given(irModelArgument(g.c, g.m, val, [attr(name, args)], "argument 1", g.scope))

// One promise about a value, and whether that value breaks it.
class Row {
  name: string
  args: string
  val: IrModelVal
  breaks: boolean

  constructor(name: string, args: string, val: IrModelVal, breaks: boolean) {
    this.name = name
    this.args = args
    this.val = val
    this.breaks = breaks
  }
}

const split = (args: string): string[] => {
  const out: string[] = []
  let from = 0
  for (let i = 0; i <= args.length; i++) {
    if (i === args.length || args.charCodeAt(i) === 44) {
      if (i > from) {
        out.push(args.substring(from, i))
      }
      from = i + 1
    }
  }
  return out
}

const byte = (n: u64): IrModelVal => irModelInt(irModelConst(8, n), "false")
const at = (object: i32, off: u64): IrModelVal => irModelPoint(object, irModelConst(64, off), -1)

export const main = (): i32 => {
  const t = new Suite("prove/ir/modelpromise")

  // Each promise about a value, on both sides of its edge.
  const rows = [
    new Row("range", "i8 2,5", byte(1), true),
    new Row("range", "i8 2,5", byte(2), false),
    new Row("range", "i8 2,5", byte(4), false),
    new Row("range", "i8 2,5", byte(5), true),
    new Row("range", "i8 -1,1", byte(255), false),
    new Row("range", "i8 -1,1", byte(0), false),
    new Row("range", "i8 -1,1", byte(1), true),
    new Row("range", "i8 -1,1", byte(254), true),
    new Row("range", "i8 2,i8 5,i8 7,i8 9", byte(8), false),
    new Row("range", "i8 2,i8 5,i8 7,i8 9", byte(6), true),
    new Row("nonnull", "", irModelNull(), true),
    new Row("nonnull", "", at(0, 0), false),
    new Row("nonnull", "", at(0, 8), false),
    new Row("nonnull", "", at(-1, 1), false),
    new Row("align", "4", at(0, 4), false),
    new Row("align", "4", at(0, 2), true),
    new Row("align", "4", at(-1, 2), true),
    new Row("align", "4", irModelNull(), false),
    new Row("dereferenceable", "8", at(0, 0), false),
    new Row("dereferenceable", "8", at(0, 1), true),
    new Row("dereferenceable", "9", at(0, 0), true),
    new Row("dereferenceable", "1", irModelNull(), true),
    new Row("dereferenceable_or_null", "8", at(0, 0), false),
    new Row("dereferenceable_or_null", "9", at(0, 0), true),
    new Row("dereferenceable_or_null", "1", irModelNull(), false),
    new Row("dereferenceable_or_null", "1", at(-1, 1), true),
    new Row("noundef", "", byte(1), false),
    new Row("noundef", "", irModelInt(irModelConst(8, 1), "true"), true),
    new Row("range", "i8 2,5", irModelInt(irModelConst(8, 1), "true"), false),
    new Row("sret", "%pair", at(0, 0), false),
    new Row("sret", "%pair", at(0, 4), true),
    new Row("sret", "{i64}", at(0, 0), false),
    new Row("sret", "[3 x i32]", at(0, 0), true),
  ]
  for (const row of rows) {
    const g = new Given(IrModelRole.Local)
    const name = `${row.name}(${row.args})`
    t.eqStr(`${name} is modelled`, pass(g, row.val, row.name, split(row.args)), "")
    const script = g.c.defs.slice(0, g.c.defs.length)
    script.push("(push)")
    let any = "false"
    for (const f of g.c.faults) {
      any = `(or ${any} ${f.term})`
    }
    script.push(`(assert ${any})`)
    script.push('(echo "@@Q0")')
    script.push("(check-sat)")
    script.push("(pop)")
    const run = proveAsk(`${script.join("\n")}\n`, 1).expect("z3 takes the script")
    t.eqStr(`${name} at ${row.breaks ? "a break" : "its edge"}`, run.answers[0].result, row.breaks ? "sat" : "unsat")
  }
  const shown = new Given(IrModelRole.Local)
  pass(shown, byte(5), "range", ["i8 2", "5"])
  t.eqStr("a break says which", last(shown.c), "argument 1 that breaks its range(i8 2, 5)")
  pass(shown, irModelNull(), "nonnull", [])
  t.eqStr("with no arguments too", last(shown.c), "argument 1 that breaks its nonnull")
  pass(shown, irModelInt(irModelConst(8, 1), "true"), "noundef", [])
  t.eqStr("and undefined", last(shown.c), "argument 1 that is undefined")
  irModelLife(shown.c, shown.local, true)
  const dead = shown.c.faults.length
  pass(shown, at(shown.local, 0), "dereferenceable", ["1"])
  t.eqI32("a dead object is not dereferenceable", shown.c.faults.length, dead + 1)

  // What is refused, by name.
  const no = new Given(IrModelRole.Param)
  const refusals = [
    pass(no, byte(1), "nonnull", []),
    pass(no, byte(1), "readonly", []),
    pass(no, at(0, 0), "range", ["i8 0", "1"]),
    pass(no, byte(1), "range", ["i8 3", "3"]),
    pass(no, byte(1), "range", ["i8 3"]),
    pass(no, at(0, 0), "byval", ["i8"]),
    pass(no, at(0, 0), "initializes", ["(0, 8)"]),
    pass(no, at(0, 0), "writable", []),
    pass(no, at(0, 0), "captures", ["ret: address"]),
    said(irModelResult(no.c, at(0, 0), [attr("noalias", [])], "the result")),
  ]
  const reasons = [
    "nonnull on a value that is not a pointer",
    "readonly on argument 1",
    "a range on anything but an integer",
    "a range whose two bounds are not two different numbers",
    "a range with half a bound",
    "byval on argument 1",
    "initializes on argument 1",
    "writable on argument 1, an array parameter",
    "captures(ret: address)",
    "noalias on the result",
  ]
  for (let i = 0; i < reasons.length; i++) {
    t.eqStr(`refused: ${reasons[i]}`, refusals[i], `:0: UNSUPPORTED ${reasons[i]}`)
  }
  for (const idle of ["zeroext", "signext", "nofree", "dead_on_unwind", "immarg", "returned"]) {
    t.eqStr(`${idle} promises nothing here`, pass(no, byte(1), idle, []), "")
  }
  t.eqStr(
    "a result is checked",
    said(irModelResult(no.c, byte(7), [attr("zeroext", []), attr("range", ["i8 0", "3"])], "it")),
    "",
  )
  t.eqStr("by its range", last(no.c), "it that breaks its range(i8 0, 3)")

  // Promises about what is done with a pointer.
  const use = (name: string, args: string[], role: IrModelRole): Given => {
    const g = new Given(role)
    const p = irModelArgument(g.c, g.m, at(g.local, 0), [attr(name, args)], "argument 1", g.scope).expect("modelled")
    irModelLoad(g.c, int(8), p, 1).expect("it loads")
    const read = g.c.faults.length
    irModelStore(g.c, int(8), byte(1), p, 1).expect("it stores")
    g.c.line = toI32(toU32(read) * 10 + toU32(g.c.faults.length - read))
    return g
  }
  t.eqI32("nothing promised", use("nofree", [], IrModelRole.Local).c.line, 0)
  t.eqI32("readonly", use("readonly", [], IrModelRole.Local).c.line, 1)
  t.eqI32("writeonly", use("writeonly", [], IrModelRole.Local).c.line, 10)
  t.eqI32("readnone", use("readnone", [], IrModelRole.Local).c.line, 11)
  t.eqI32("captures of what may be read", use("captures", ["address", "read_provenance"], IrModelRole.Local).c.line, 1)
  t.eqI32("captures of all", use("captures", ["address", "provenance"], IrModelRole.Local).c.line, 0)
  t.eqI32(
    "captures of all beats reading",
    use("captures", ["read_provenance", "provenance"], IrModelRole.Local).c.line,
    0,
  )
  const fixed = new Given(IrModelRole.Constant)
  t.eqStr("a constant is not writable", pass(fixed, at(0, 0), "writable", []), "")
  t.eqStr("which is a fault", last(fixed.c), "argument 1 that breaks its writable")
  const free = new Given(IrModelRole.Local)
  pass(free, at(0, 0), "writable", [])
  t.eqStr("a local is writable", last(free.c), "none")

  // Who may look at the address, and who may keep the pointer.
  const keep = (name: string, args: string[], after: boolean): string => {
    const g = new Given(IrModelRole.Local)
    const p = irModelArgument(g.c, g.m, at(g.local, 0), [attr(name, args)], "argument 1", g.scope).expect("modelled")
    if (after) {
      return said(irModelLeave(g.c, g.scope, p))
    }
    return said(irModelLooked(g.c, p))
  }
  const looked = ":0: UNSUPPORTED the address of a pointer promised not to be captured"
  const kept = ":0: UNSUPPORTED a pointer kept by a call that promised not to capture it"
  t.eqStr("nocapture hides the address", keep("nocapture", [], false), looked)
  t.eqStr("nocapture is not kept", keep("nocapture", [], true), kept)
  t.eqStr("captures(none) hides the address", keep("captures", ["none"], false), looked)
  t.eqStr("captures(none) is not kept", keep("captures", ["none"], true), kept)
  t.eqStr("captures(address) shows it", keep("captures", ["address"], false), "")
  t.eqStr("captures(address) is not kept", keep("captures", ["address"], true), kept)
  t.eqStr("captures(address_is_null) hides the rest", keep("captures", ["address_is_null"], false), looked)
  t.eqStr("captures(provenance) shows it", keep("captures", ["provenance"], false), "")
  t.eqStr("captures(provenance) is kept", keep("captures", ["provenance"], true), "")
  t.eqStr("captures(read_provenance) is kept", keep("captures", ["address", "read_provenance"], true), "")
  t.eqStr("and shows it", keep("captures", ["read_provenance"], false), "")
  const later = new Given(IrModelRole.Local)
  const left = irModelArgument(
    later.c,
    later.m,
    at(0, 0),
    [attr("captures", ["address", "read_provenance"])],
    "argument 1",
    later.scope,
  ).expect("modelled")
  irModelLeave(later.c, later.scope, left).expect("it is kept")
  irModelStore(later.c, int(8), byte(1), left, 1).expect("it stores")
  t.eqStr(
    "what was kept to be read is not written later",
    last(later.c),
    "a write of %x through a pointer promised to make none",
  )
  const twice = new Given(IrModelRole.Local)
  const alone = irModelArgument(twice.c, twice.m, at(0, 0), [attr("noalias", [])], "a", twice.scope).expect("modelled")
  irModelStore(twice.c, int(8), byte(1), alone, 1).expect("it stores")
  t.eqStr(
    "noalias",
    given(irModelLoad(twice.c, int(8), at(0, 0), 1)),
    ":0: UNSUPPORTED memory reached both through a noalias pointer and around it, with a write",
  )

  // What a function may touch: rows of `read write argRead argWrite`.
  const confined = (attrs: IrAttr[]): string => {
    const g = new Given(IrModelRole.Global)
    const out = irModelConfine(g.c, g.scope, attrs)
    if (out.isErr()) {
      return out.error
    }
    const s = g.scope
    return `${s.read ? "r" : "-"}${s.write ? "w" : "-"}${s.argRead ? "r" : "-"}${s.argWrite ? "w" : "-"}${s.nounwind ? "n" : "-"}${s.willreturn ? "!" : "-"}`
  }
  t.eqStr("no attribute", confined([]), "rwrw--")
  t.eqStr("nounwind", confined([attr("nounwind", [])]), "rwrwn-")
  t.eqStr("willreturn", confined([attr("willreturn", [])]), "rwrw-!")
  t.eqStr("readnone", confined([attr("readnone", [])]), "------")
  t.eqStr("readonly", confined([attr("readonly", [])]), "r-r---")
  t.eqStr("writeonly", confined([attr("writeonly", [])]), "-w-w--")
  t.eqStr("memory(none)", confined([attr("memory", ["none"])]), "------")
  t.eqStr("memory(read)", confined([attr("memory", ["read"])]), "r-r---")
  t.eqStr("memory(argmem: read)", confined([attr("memory", ["argmem: read"])]), "--r---")
  t.eqStr("memory(argmem: readwrite)", confined([attr("memory", ["argmem: readwrite"])]), "--rw--")
  t.eqStr("memory(read, argmem: readwrite)", confined([attr("memory", ["read", "argmem: readwrite"])]), "r-rw--")
  t.eqStr("memory(write, argmem: none)", confined([attr("memory", ["write", "argmem: none"])]), "-w----")
  t.eqStr("memory(inaccessiblemem: readwrite)", confined([attr("memory", ["inaccessiblemem: readwrite"])]), "------")
  t.eqStr("memory(errnomem: write)", confined([attr("memory", ["errnomem: write"])]), "------")
  t.eqStr("two narrow together", confined([attr("readonly", []), attr("memory", ["argmem: readwrite"])]), "--r---")
  t.eqStr(
    "other memory",
    confined([attr("memory", ["target_mem0: read"])]),
    ":0: UNSUPPORTED memory(target_mem0: read)",
  )
  t.eqStr(
    "another access",
    confined([attr("memory", ["argmem: sometimes"])]),
    ":0: UNSUPPORTED memory(argmem: sometimes)",
  )
  for (const word of ["mustprogress", "noreturn", "nofree", "nosync", "norecurse", "cold", "hot", "noinline"]) {
    t.eqStr(`${word} narrows nothing`, confined([attr(word, [])]), "rwrw--")
  }
  for (const word of ["alwaysinline", "inlinehint", "minsize", "optsize", "optnone", "nonlazybind", "uwtable"]) {
    t.eqStr(`${word} narrows nothing`, confined([attr(word, [])]), "rwrw--")
  }
  for (const word of ["ssp", "sspstrong", "sspreq", "align", '"probe-stack"']) {
    t.eqStr(`${word} narrows nothing`, confined([attr(word, [])]), "rwrw--")
  }
  for (const word of ["speculatable", "nocreateundeforpoison", "nocallback", "allocsize", "allockind"]) {
    t.eqStr(`${word} is refused`, confined([attr(word, [])]), `:0: UNSUPPORTED the function attribute ${word}`)
  }
  t.ok("noreturn", irModelNoReturn([attr("cold", []), attr("noreturn", [])]))
  t.ok("and not", !irModelNoReturn([attr("cold", [])]))
  const arg = new Given(IrModelRole.Global)
  irModelConfine(arg.c, arg.scope, [attr("memory", ["argmem: read"])]).expect("modelled")
  const through = irModelArgument(arg.c, arg.m, at(0, 0), [], "argument 1", arg.scope).expect("modelled")
  irModelLoad(arg.c, int(8), through, 1).expect("it loads")
  t.eqStr("an argument's memory is read", last(arg.c), "none")
  irModelLoad(arg.c, int(8), at(0, 0), 1).expect("it loads")
  t.eqStr("and not around it", last(arg.c), "a read of %x in a function promised to make none")
  t.eqI32("which is a fault", arg.c.faults.length, 1)

  // `returned`.
  const same = new Given(IrModelRole.Local)
  irModelReturned(same.c, byte(3), byte(3), "the result").expect("compared")
  t.eqStr("the argument itself", last(same.c), "none")
  irModelReturned(same.c, byte(3), byte(4), "the result").expect("compared")
  t.eqStr("another number", last(same.c), "the result that is not its returned argument")
  t.eqStr("always", term(same.c), "true")
  const n = same.c.faults.length
  irModelReturned(same.c, at(0, 0), at(0, 0), "p").expect("compared")
  irModelReturned(same.c, irModelInt(irModelConst(8, 3), "true"), byte(4), "p").expect("compared")
  t.eqI32("the same place, and an argument that is undefined", same.c.faults.length, n)
  irModelReturned(same.c, byte(3), irModelInt(irModelConst(8, 3), "true"), "p").expect("compared")
  t.eqI32("an undefined result", same.c.faults.length, n + 1)

  // Attachments.
  const meta = (role: IrModelRole, op: IrOp, name: string, val: IrModelVal | null, ptr: IrModelVal | null): string => {
    const g = new Given(role)
    return said(irModelAttached(g.c, g.m, op, [new IrAttach(name, 1, [])], val, ptr))
  }
  for (const name of ["dbg", "prof", "llvm.loop", "nosanitize", "DIAssignID"]) {
    t.eqStr(`!${name} promises nothing`, meta(IrModelRole.Local, IrOp.Br, name, null, null), "")
  }
  t.eqStr("!noalias on a load", meta(IrModelRole.Local, IrOp.Load, "noalias", byte(1), at(0, 0)), "")
  t.eqStr("!alias.scope on a load", meta(IrModelRole.Local, IrOp.Load, "alias.scope", byte(1), at(0, 0)), "")
  const on = (name: string, op: string): string => `:0: UNSUPPORTED the attachment !${name} on ${op}`
  t.eqStr("!noalias on a store", meta(IrModelRole.Local, IrOp.Store, "noalias", null, at(0, 0)), on("noalias", "store"))
  t.eqStr(
    "!alias.scope on a store",
    meta(IrModelRole.Local, IrOp.Store, "alias.scope", null, at(0, 0)),
    on("alias.scope", "store"),
  )
  t.eqStr(
    "!tbaa.struct",
    meta(IrModelRole.Local, IrOp.Load, "tbaa.struct", byte(1), at(0, 0)),
    on("tbaa.struct", "load"),
  )
  t.eqStr("!range on nothing", meta(IrModelRole.Local, IrOp.Store, "range", null, at(0, 0)), on("range", "store"))
  t.eqStr(
    "!invariant.load of a local",
    meta(IrModelRole.Local, IrOp.Load, "invariant.load", byte(1), at(0, 0)),
    on("invariant.load", "load"),
  )
  t.eqStr("of an array parameter", meta(IrModelRole.Param, IrOp.Load, "invariant.load", byte(1), at(0, 0)), "")
  t.eqStr("of a constant", meta(IrModelRole.Constant, IrOp.Load, "invariant.load", byte(1), at(0, 0)), "")
  const loaded = new Given(IrModelRole.Local)
  irModelAttached(loaded.c, loaded.m, IrOp.Load, [new IrAttach("range", 1, ["i8 0", "i8 2"])], byte(2), null).expect(
    "ok",
  )
  t.eqStr("!range", last(loaded.c), "the result of a load that breaks its range(i8 0, i8 2)")
  irModelAttached(
    loaded.c,
    loaded.m,
    IrOp.Load,
    [new IrAttach("noundef", 1, [])],
    irModelInt(irModelConst(8, 0), "true"),
    null,
  ).expect("ok")
  t.eqStr("!noundef", last(loaded.c), "the result of a load that is undefined")
  const typed = (first: i32, op: IrOp, second: i32, then: IrOp): string => {
    const g = new Given(IrModelRole.Local)
    irModelAttached(g.c, g.m, op, [new IrAttach("tbaa", first, [])], null, at(0, 0)).expect("the first is taken")
    return said(irModelAttached(g.c, g.m, then, [new IrAttach("tbaa", second, [])], null, at(0, 0)))
  }
  const clash = ":0: UNSUPPORTED %x written under one tbaa type and reached under another"
  t.eqStr("one !tbaa type", typed(1, IrOp.Store, 1, IrOp.Load), "")
  t.eqStr("two, both read", typed(1, IrOp.Load, 2, IrOp.Load), "")
  t.eqStr("two, the first written", typed(1, IrOp.Store, 2, IrOp.Load), clash)
  t.eqStr("two, the second written", typed(1, IrOp.Load, 2, IrOp.Store), clash)

  // A pointer that may be either of two things breaks a promise where it is.
  const either = new Given(IrModelRole.Local)
  const which = irModelDeclare(either.c, "Bool")
  const some = at(0, 0)
  some.places[0].when = which
  some.places.push(irModelNull().places[0])
  some.places[1].when = `(not ${which})`
  pass(either, some, "nonnull", [])
  const ask = proveAsk(
    `${either.c.defs.join("\n")}\n(echo "@@Q0")\n(assert (not (= ${term(either.c)} (not ${which}))))\n(check-sat)\n`,
    1,
  ).expect("z3 takes the script")
  t.eqStr("only when it is null", ask.answers[0].result, "unsat")
  irModelLeave(either.c, either.scope, irModelVoid()).expect("it ends")
  const wide = new IrModelBits(8, irModelDeclare(either.c, "(_ BitVec 8)"), false, 0, "")
  pass(either, irModelInt(wide, "false"), "range", ["i8 250", "3"])
  const around = proveAsk(
    `${either.c.defs.join("\n")}\n(echo "@@Q0")\n(assert (not (= ${term(either.c)} (and (bvuge ${wide.term} #x03) (bvult ${wide.term} #xfa)))))\n(check-sat)\n`,
    1,
  ).expect("z3 takes the script")
  t.eqStr("a range around through 0", around.answers[0].result, "unsat")
  return t.done()
}
