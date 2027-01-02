import { Suite } from "nish/testing"
import { QueryAnswer } from "../../../src/core/smt"
import { proveAsk } from "../../../src/prove/ask"
import { IrModelCtx, IrModelKind, IrModelObject, IrModelVal } from "../../../src/prove/ir/modelctx"
import { irModelConstant, irModelGlobals } from "../../../src/prove/ir/modelglobal"
import { irModelLoad } from "../../../src/prove/ir/modelmemory"
import { irTextRead } from "../../../src/prove/ir/text"
import { irParseTyped } from "../../../src/prove/ir/textparse"
import { IrScan, irScanNext } from "../../../src/prove/ir/textscan"
import { IrType, IrTypeKind, IrValue } from "../../../src/prove/ir/types"

/** A value in the text of a module, and what it comes to. */
class Row {
  name: string
  value: string
  want: string

  constructor(name: string, value: string, want: string) {
    this.name = name
    this.value = value
    this.want = want
  }
}

const typed = (text: string): IrValue => {
  const s = new IrScan("v", text, 0, 1)
  irScanNext(s)
  return irParseTyped(s).expect("the value reads")
}

const show = (c: IrModelCtx, v: IrModelVal): string => {
  if (v.poison === "true") {
    return "undefined"
  }
  if (v.kind === IrModelKind.Int) {
    return v.bits.known ? `${v.bits.num}` : "anything"
  }
  if (v.kind === IrModelKind.Agg) {
    return `{${v.fields.map((f: IrModelVal): string => show(c, f)).join(" ")}}`
  }
  const p = v.places[0]
  const off = p.off.known ? `${p.off.num}` : "?"
  return p.object < 0 ? `null+${off}` : `${c.objects[p.object].name}+${off}`
}

const shown = (c: IrModelCtx, r: Result<IrModelVal, string>): string => (r.isErr() ? r.error : show(c, r.value))

/** An evaluation over these modules, on a line of its own. */
const open = (texts: string[]): IrModelCtx => {
  const c = new IrModelCtx([])
  for (let i = 0; i < texts.length; i++) {
    c.modules.push(irTextRead(`m${i}.ll`, texts[i]).expect("the module reads"))
  }
  c.path = "f.ll"
  c.line = 9
  irModelGlobals(c)
  return c
}

/** Reads `bits` bits, or a pointer for 0, at a constant address. */
const peek = (c: IrModelCtx, bits: i32, address: string): string => {
  const type = new IrType(bits === 0 ? IrTypeKind.Ptr : IrTypeKind.Int)
  type.bits = bits
  const ptr = irModelConstant(c, c.modules[0], typed(address))
  return ptr.isErr() ? ptr.error : shown(c, irModelLoad(c, type, ptr.value, 1))
}

const at = (name: string, off: i32): string => `ptr getelementptr (i8, ptr @${name}, i64 ${off})`

const main1: string = `%pair = type { i8, i32, ptr }
%hole = type { i8, i32 }
%nobody = type opaque
@text = private constant [3 x i8] c"ab\\00"
@words = constant [3 x i32] [i32 1, i32 -2, i32 3]
@zero = constant { i8, i32, ptr } zeroinitializer
@pair = constant %pair { i8 7, i32 8, ptr @words }
@tight = constant <{ i8, i32 }> <{ i8 7, i32 8 }>
@some = constant { i32, [2 x i8], [2 x ptr] } { i32 undef, [2 x i8] poison, [2 x ptr] undef }
@self = constant ptr @self
@next = constant ptr getelementptr (i32, ptr @words, i64 2)
@sum = constant i64 add (i64 3, i64 4)
@flag = constant i1 true
@real = constant double 1.0
@wide = constant i128 1
@calls = internal global i32 0
@moves = global %hole { i8 1, i32 undef }
@table = global [2 x %hole] zeroinitializer
@holes = global [20000 x %hole] undef
@weakly = weak global i32 0
@elsewhere = external global i32
@fixed = external constant i32
@opaque = external global %nobody
@shape = external global i32
@mixed = external constant i32
@f0 = constant ptr @f
@both = external global %hole, align 8
define void @f() {
  ret void
}
`

const main2: string = `@fixed = constant i32 41
@shape = external global i64
@mixed = external global i32, align 2
@calls = internal global i32 0
@both = external global { i8, i32 }, align 4
@hidden = constant i32 5
`

const ids = (c: IrModelCtx, name: string): i32 =>
  c.objects.filter((o: IrModelObject): boolean => o.name === name).length

export const main = (): i32 => {
  const t = new Suite("prove/ir/modelglobal")
  const c = open([main1, main2])

  const values: Row[] = [
    new Row("a number", "i32 -1", "4294967295"),
    new Row("a bit", "i1 true", "1"),
    new Row("null", "ptr null", "null+0"),
    new Row("a zero struct", "{ i8, ptr } zeroinitializer", "{0 null+0}"),
    new Row("undef", "i32 undef", "undefined"),
    new Row("poison", "{ i8, i8 } poison", "{undefined undefined}"),
    new Row("a struct", "{ i8, i32 } { i8 3, i32 undef }", "{3 undefined}"),
    new Row("a symbol", "ptr @words", "@words+0"),
    new Row("a place in a symbol", "ptr getelementptr inbounds ([3 x i32], ptr @words, i64 0, i64 2)", "@words+8"),
    new Row("a cast", "ptr inttoptr (i64 16 to ptr)", "null+16"),
    new Row("a difference", "i64 sub (i64 3, i64 4)", "18446744073709551615"),
    new Row("a function", "ptr @f", "f.ll:9: UNSUPPORTED the address of the function @f"),
    new Row("an unknown symbol", "ptr @gone", "f.ll:9: UNSUPPORTED @gone, which is no global"),
    new Row("a real number", "double 1.0", "f.ll:9: UNSUPPORTED a constant of type double written as real"),
    new Row("text", "i8 getelementptr (i8, ptr @words, i64 0)", "@words+0"),
  ]
  for (const r of values) {
    t.eqStr(r.name, shown(c, irModelConstant(c, c.modules[0], typed(r.value))), r.want)
  }

  const bytes: Row[] = [
    new Row("a character", at("text", 1), "98"),
    new Row("the low byte of a word", at("words", 4), "254"),
    new Row("its high byte", at("words", 7), "255"),
    new Row("a first field", at("pair", 0), "7"),
    new Row("the first byte of padding", at("pair", 1), "undefined"),
    new Row("the last byte of padding", at("pair", 3), "undefined"),
    new Row("the field after padding", at("pair", 4), "8"),
    new Row("a packed struct has no padding", at("tight", 1), "8"),
    new Row("an undefined word", at("some", 3), "undefined"),
    new Row("an undefined array", at("some", 5), "undefined"),
    new Row("the padding after it", at("some", 6), "undefined"),
    new Row("a global that changes", at("calls", 0), "anything"),
    new Row("a field that changes", at("moves", 0), "anything"),
    new Row("padding nothing has written", at("moves", 1), "undefined"),
    new Row("a field nothing has written", at("moves", 7), "undefined"),
    new Row("zeroed padding of a global", at("table", 9), "anything"),
    new Row("padding of a declaration", at("both", 1), "undefined"),
    new Row("a field of a declaration", at("both", 4), "anything"),
    new Row("a constant of another file", at("fixed", 0), "41"),
    new Row("a constant that one file does not promise", at("mixed", 0), "anything"),
    new Row("a real constant", at("real", 0), "m0.ll:14: UNSUPPORTED a load or store of type double"),
    new Row("and again", at("real", 0), "m0.ll:14: UNSUPPORTED a load or store of type double"),
    new Row("a wide constant", at("wide", 0), "f.ll:9: UNSUPPORTED an integer of 128 bits in memory"),
    new Row("a weak global", at("weakly", 0), "f.ll:9: UNSUPPORTED @weakly, whose linkage is weak"),
    new Row("two sizes", at("shape", 0), "f.ll:9: UNSUPPORTED @shape, which two files declare with different sizes"),
    new Row("no size", at("opaque", 0), "f.ll:9: UNSUPPORTED the size of %nobody, which has no body"),
    new Row("a function's address", at("f0", 0), "m0.ll:26: UNSUPPORTED the address of the function @f"),
    new Row("too much undefined", at("holes", 0), "f.ll:9: UNSUPPORTED an initial value of more than 16384 parts"),
    new Row("another file's own name", at("hidden", 0), "f.ll:9: UNSUPPORTED @hidden, which is no global"),
  ]
  for (const r of bytes) {
    t.eqStr(r.name, peek(c, 8, r.value), r.want)
  }
  t.eqStr("a bit in memory", peek(c, 1, "ptr @flag"), "1")
  t.eqStr("a sum in memory", peek(c, 64, "ptr @sum"), "7")
  t.eqStr("a pointer in memory", peek(c, 0, at("pair", 8)), "@words+0")
  t.eqStr("a null pointer in memory", peek(c, 0, at("zero", 8)), "null+0")
  t.eqStr("an undefined pointer in memory", peek(c, 0, at("some", 8)), "undefined")
  t.eqStr("the second of two", peek(c, 0, at("some", 16)), "undefined")
  t.eqStr("its own address", peek(c, 0, "ptr @self"), "@self+0")
  t.eqStr("an address inside another", peek(c, 0, "ptr @next"), "@words+8")

  t.eqI32("each file has its own internal global", ids(c, "@calls"), 2)
  t.eqI32("two files share an external one", ids(c, "@both"), 1)
  t.eqI32("a constant is made once", ids(c, "@words"), 1)
  t.eqI32(
    "the smaller promise of alignment holds",
    c.objects.filter((o: IrModelObject): boolean => o.name === "@both" && o.align === 4).length,
    1,
  )
  t.eqStr("the place is put back", `${c.path}:${c.line} ${c.live}`, "f.ll:9 true")

  const byte = new IrType(IrTypeKind.Int)
  byte.bits = 8
  const script: string[] = []
  for (const off of [0, 1, 7]) {
    const ptr = irModelConstant(c, c.modules[0], typed(at("zero", off))).expect("an address")
    const v = irModelLoad(c, byte, ptr, 1).expect("a byte")
    script.push(
      `(assert (or ${v.poison} (not (= ${v.bits.term} (_ bv0 8)))))\n(echo "@@Q${script.length}")\n(check-sat)\n(pop)`,
    )
  }
  const run = proveAsk(`${c.defs.join("\n")}\n(push)\n${script.join("\n(push)\n")}\n`, 3).expect("z3 takes the script")
  t.eqStr(
    "zeroinitializer is zero, padding too",
    run.answers.map((a: QueryAnswer): string => a.result).join(" "),
    "unsat unsat unsat",
  )

  const late = new IrModelCtx([])
  late.modules.push(irTextRead("m.ll", "@calls = internal global i32 0\n").unwrapOr(c.modules[0]))
  t.eqStr(
    "a global first seen on one path",
    shown(late, irModelConstant(late, late.modules[0], typed("ptr @calls"))),
    ":0: UNSUPPORTED @calls, which was not made before the function started",
  )
  return t.done()
}
