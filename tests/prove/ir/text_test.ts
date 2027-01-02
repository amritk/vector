import { Suite } from "nish/testing"
import { irTextRead } from "../../../src/prove/ir/text"
import {
  IrAnswer,
  IrAttr,
  IrEnd,
  IrFact,
  IrFactKind,
  IrFacts,
  IrFunction,
  IrGlobal,
  IrInput,
  IrInputArg,
  IrLength,
  IrModule,
  IrType,
  IrTypeKind,
  IrValue,
  IrValueKind,
} from "../../../src/prove/ir/types"

/** What every module here ends with: a group and a subprogram to name. */
const TAIL: string = `
attributes #0 = { nounwind }
!1 = !DISubprogram(name: "source", file: !2)
!2 = !DIFile(filename: "a.c", directory: "/src")
`

/** A type, short: what its parts are is `textparse_test`'s. */
const textType = (type: IrType): string => {
  const inner = type.elems.map((elem) => textType(elem)).join(",")
  return type.kind === IrTypeKind.Int ? `i${type.bits}` : `${String(type.kind)}${inner === "" ? "" : `(${inner})`}`
}

const textAttrs = (attrs: IrAttr[]): string =>
  attrs.map((attr) => (attr.args.length > 0 ? `${attr.name}(${attr.args.join("|")})` : attr.name)).join(" ")

const textValue = (v: IrValue): string => {
  const bytes = v.kind === IrValueKind.Bytes ? ` ${v.bytes.length} bytes` : ""
  return `${String(v.kind)}${v.text === "" ? "" : ` ${v.text}`}${bytes}`
}

const textGlobal = (g: IrGlobal): string => {
  const init = g.init
  const value = init !== null ? textValue(init) : "elsewhere"
  const linkage = g.linkage === "" ? "" : `${g.linkage} `
  return `${g.line} ${linkage}${g.constant ? "constant" : "global"} ${g.name}: ${textType(g.type)} = ${value} align ${g.align}`
}

const textFunction = (fn: IrFunction): string => {
  const params = fn.params.map((p): string => `${p.name}: ${textType(p.type)} [${textAttrs(p.attrs)}]`)
  if (fn.varargs) {
    params.push("...")
  }
  const linkage = fn.linkage === "" ? "" : `${fn.linkage} `
  const head = `${fn.line} ${fn.defined ? "defined" : "declared"} ${linkage}[${textAttrs(fn.resultAttrs)}]`
  const debug = fn.subprogram < 0 ? "" : ` from ${fn.sourceName} in ${fn.file}`
  return `${head} ${textType(fn.returns)} ${fn.name}(${params.join(", ")}) [${textAttrs(fn.attrs)}]${debug}`
}

/** What a module holds, one thing after another. */
const textModule = (m: IrModule): string => {
  const out: string[] = []
  for (const struct of m.structs) {
    const body = struct.body
    out.push(`struct ${struct.name} = ${body !== null ? textType(body) : "opaque"}`)
  }
  for (const g of m.globals) {
    out.push(textGlobal(g))
  }
  for (const fn of m.functions) {
    out.push(textFunction(fn))
  }
  if (m.layout !== "") {
    out.push(`layout ${m.layout}`)
  }
  if (m.triple !== "") {
    out.push(`triple ${m.triple}`)
  }
  return out.join("\n")
}

/** What a module's text is read into, or why it is refused. */
const textShow = (text: string): string => {
  const r = irTextRead("m.ll", `${text}${TAIL}`)
  return r.isErr() ? r.error : textModule(r.value)
}

/** One thing at the top of a module, and what it is read into. */
const textRead = (): string[][] => [
  ["", ""],
  ["; a comment\n\n", ""],
  ['source_filename = "a.c"', ""],
  ['target datalayout = "e-m:e"', "layout e-m:e"],
  ['target triple = "x86_64-unknown-linux-gnu"', "triple x86_64-unknown-linux-gnu"],
  ["%T = type { i32, ptr }", "struct T = struct(i32,pointer)"],
  ["%T = type <{ i8 }>", "struct T = struct(i8)"],
  ['%"a::B" = type opaque', "struct a::B = opaque"],
  ["@g = global i32 7", "1 global g: i32 = integer 7 align 0"],
  ["@g = constant i8 7, align 1", "1 constant g: i8 = integer 7 align 1"],
  [
    '@g = private unnamed_addr constant [2 x i8] c"a\\00", align 1',
    "1 private constant g: array(i8) = bytes 2 bytes align 1",
  ],
  ["@g = dso_local global i32 zeroinitializer, align 4, !dbg !1", "1 global g: i32 = zero align 4"],
  ["@g = internal global i32 undef, align 4, !dbg !1, !guid !2", "1 internal global g: i32 = undef align 4"],
  ["@g = external global i32, align 4", "1 external global g: i32 = elsewhere align 4"],
  ["@g = extern_weak global i32", "1 extern_weak global g: i32 = elsewhere align 0"],
  ["\n@g = external dso_local local_unnamed_addr constant i32", "2 external constant g: i32 = elsewhere align 0"],
  ["declare void @f()", "1 declared [] void f() []"],
  [
    "declare i32 @f(i32, ptr nocapture readonly) #0",
    "1 declared [] i32 f(0: i32 [], 1: pointer [nocapture readonly]) [nounwind]",
  ],
  ["declare i32 @f(ptr, ...)", "1 declared [] i32 f(0: pointer [], ...) []"],
  ["declare void @f(...)", "1 declared [] void f(...) []"],
  ["declare !dbg !1 void @f()", "1 declared [] void f() [] from source in /src/a.c"],
  ["declare !dbg !1 noundef i8 @f() #0", "1 declared [noundef] i8 f() [nounwind] from source in /src/a.c"],
  ["@g = global float +inf", "1 global g: float = real +inf align 0"],
  ["@g = global double 1.5e+00, align 8", "1 global g: double = real 1.5e+00 align 8"],
  [
    "define void @f() {\n  br label %x\ndefine:\n  defined\n}\n@g = global i8 1",
    "6 global g: i8 = integer 1 align 0\n1 defined [] void f() []",
  ],
  ["define void @f(i32 %x, i32, i32) {\n}", "1 defined [] void f(x: i32 [], 0: i32 [], 1: i32 []) []"],
  ["define void @f() {\n  ret void\n}", "1 defined [] void f() []"],
  [
    "define internal noundef zeroext i1 @f(i32 noundef %a, i32 %0, i32) unnamed_addr #0 align 16 !dbg !1 {\n}",
    "1 defined internal [noundef zeroext] i1 f(a: i32 [noundef], 0: i32 [], 1: i32 []) [nounwind align(16)] from source in /src/a.c",
  ],
  ["define dso_local void @f() local_unnamed_addr cold #0 !guid !2 {\n}", "1 defined [] void f() [cold nounwind]"],
  ["define void @f() !dbg !1 !guid !2 {\n}", "1 defined [] void f() [] from source in /src/a.c"],
  ["define void @f() personality ptr @p {\n}", "1 defined [] void f() [personality(p)]"],
  // A body is passed over, not read, and what follows it has its own line.
  [
    "define void @f() {\n  nonsense }\n\n}\n@g = global i8 1",
    "5 global g: i8 = integer 1 align 0\n1 defined [] void f() []",
  ],
  ["!llvm.ident = !{!1}\n@g = global i8 1", "2 global g: i8 = integer 1 align 0"],
]

/** What vector does not know, or cannot read, and the refusal. */
const textRefused = (): string[][] => [
  ["%T = struct { i32 }", "1: UNSUPPORTED `struct` where `type` belongs"],
  ["%T type { i32 }", "1: UNSUPPORTED `type` where `=` belongs"],
  ["%T = type { i32 } i8", "1: UNSUPPORTED `i8` where a line ends"],
  ["%T = type { token }", "1: UNSUPPORTED type `token`"],
  ["\n\n@g = thread_local global i32 0", "3: UNSUPPORTED `thread_local` on global `@g`"],
  ["@g = addrspace(1) global i32 0", "1: UNSUPPORTED `addrspace` on global `@g`"],
  ["@g = alias i32, ptr @h", "1: UNSUPPORTED `alias` on global `@g`"],
  ['@g = global i32 0, section ".data"', "1: UNSUPPORTED `section` on global `@g`"],
  ["@g = global i32 0, comdat", "1: UNSUPPORTED `comdat` on global `@g`"],
  ["@g = global i32 0, !type !1", "1: UNSUPPORTED `!type` on global `@g`"],
  ["@g = global i32 0, align x", "1: UNSUPPORTED `x` where a number belongs"],
  ["@g = global i32 0, !dbg 1", "1: UNSUPPORTED `1` where a node belongs"],
  ["@g = global i32 0, !dbg !x", "1: UNSUPPORTED `!x` where a number belongs"],
  ["@g = global i32, align 4", "1: UNSUPPORTED value `,`"],
  ["@g = private external global i32", "1: UNSUPPORTED `external` on global `@g`"],
  ["declare fastcc void @f()", "1: UNSUPPORTED `fastcc` on a function"],
  ["declare void @f(i32 foo)", "1: UNSUPPORTED attribute `foo` on a parameter of `@f`"],
  ["declare void @f(i32 i32)", "1: UNSUPPORTED attribute `i32` on a parameter of `@f`"],
  ["declare void @f(i32 %a i32)", "1: UNSUPPORTED `i32` where `,` belongs"],
  ["declare void @f(..., i32)", "1: UNSUPPORTED `,` where `)` belongs"],
  ["declare void @f", "1: UNSUPPORTED the end of line where `(` belongs"],
  ["declare void @f() foo", "1: UNSUPPORTED attribute `foo` on function `@f`"],
  ['declare void @f() section "x"', "1: UNSUPPORTED attribute `section` on function `@f`"],
  ['declare void @f() gc "x"', "1: UNSUPPORTED attribute `gc` on function `@f`"],
  ["declare void @f() !prof !1", "1: UNSUPPORTED attribute `!prof` on function `@f`"],
  ["declare void @f() !dbg 1", "1: UNSUPPORTED `1` where a node belongs"],
  ["declare void @f() #3", "1: UNSUPPORTED attribute group `#3`, which the module does not have"],
  ["declare void @f() {", "1: UNSUPPORTED `{` where a line ends"],
  // `unnamed_addr` as a symbol's name is not the word that places one.
  ["define void @f() @unnamed_addr {\n}", "1: UNSUPPORTED attribute `@unnamed_addr` on function `@f`"],
  ["\ndefine void @f()\n{\n}", "2: UNSUPPORTED function `@f`, which has no body"],
  ["define void @f() { }\n ret void", "1: UNSUPPORTED `}` on the line that opens `@f`"],
  ["define void @f() {}", "1: UNSUPPORTED `}` on the line that opens `@f`"],
  ["define void @f() { ret void }\n}", "1: UNSUPPORTED `ret` on the line that opens `@f`"],
  ["define void @f() {\n  ret void\n\ndefine void @g() {\n}", "1: UNSUPPORTED function `@f`, whose body has no end"],
  ["declare !prof !1 void @f()", "1: UNSUPPORTED `!prof` on a function"],
  ["define !dbg !1 void @f() {\n}", "1: UNSUPPORTED `!dbg` on a function"],
  ["declare !dbg 1 void @f()", "1: UNSUPPORTED `1` where a node belongs"],
  ["define void @f() {\n} x", "2: UNSUPPORTED `x` where a line ends"],
  ["\nattributes #1 = { nounwind foo }", "2: UNSUPPORTED attribute `foo` in group `#1`"],
  ["attributes #1 = nounwind", "1: UNSUPPORTED `nounwind` where `{` belongs"],
  ["attributes x = { }", "1: UNSUPPORTED `x` where a number belongs"],
  ['target arch = "x"', "1: UNSUPPORTED target `arch`"],
  ["target triple = x", "1: UNSUPPORTED `x` where a string belongs"],
  ["source_filename = x", "1: UNSUPPORTED `x` where a string belongs"],
  ['module asm "nop"', "1: UNSUPPORTED `module` at the top of a module"],
  ["$f = comdat any", "1: UNSUPPORTED `$f` at the top of a module"],
  ["!{!1}", "1: UNSUPPORTED `!` at the top of a module"],
]

const textCheckIndexes = (t: Suite): void => {
  const text =
    "%A = type opaque\n%B = type opaque\n@g = global i8 1\n@h = global i8 2\ndeclare void @e()\ndefine void @f() {\n}"
  const m = irTextRead("dir/m.ll", `${text}${TAIL}`).expect("the module")
  t.eqStr("the path", m.path, "dir/m.ll")
  t.eqI32("a struct by name", m.structAt.get("B") ?? -1, 1)
  t.eqI32("a global by name", m.globalAt.get("h") ?? -1, 1)
  t.eqI32("a function by name", m.functionAt.get("f") ?? -1, 1)
  t.eqI32("a node's line", m.nodeLine.get(2) ?? -1, 10)
  t.ok("a node's place", m.text.substring(m.nodeAt.get(2) ?? 0).startsWith("!2 = !DIFile"))
  t.ok("a body starts after its brace", m.text.substring(m.functions[1].bodyAt).startsWith("\n}"))
}

/** The records later stages fill: each starts out guaranteeing nothing. */
const textCheckRecords = (t: Suite): void => {
  const facts = new IrFacts([new IrFact("n", IrFactKind.Int), new IrFact("buf", IrFactKind.Array)])
  const fact = facts.params[1]
  t.eqStr("a fact", `${fact.name} ${String(fact.kind)} ${fact.bits} ${fact.min}..${fact.max}`, "buf array 0 0..0")
  t.eqStr("its length", `${String(fact.length)} ${fact.lengthParam}${fact.maxLength}`, "none 0")
  t.ok("no promise", !fact.signed && !fact.readonly && fact.members.length === 0 && fact.mayBe.length === 0)
  fact.length = IrLength.Param
  t.eqStr("a length from a parameter", String(fact.length), "parameter")
  const input = new IrInput([new IrInputArg("n", "3", []), new IrInputArg("buf", "", [toU8(1), toU8(2)])])
  t.eqStr("a scalar", `${input.args[0].name}=${input.args[0].value}`, "n=3")
  t.eqStr("an array", `${input.args[1].bytes.length}${input.args[1].sameAs}`, "2")
  const answer = new IrAnswer(IrEnd.Panicked, "", "index out of bounds")
  t.eqStr("an answer", `${String(answer.end)}: ${answer.message}${answer.result}`, "panicked: index out of bounds")
  t.eqI32("with no arrays yet", answer.arrays.length, 0)
}

export const main = (): i32 => {
  const t = new Suite("prove/ir/text")
  for (const row of textRead()) {
    t.eqStr(row[0], textShow(row[0]), row[1])
  }
  for (const row of textRefused()) {
    t.eqStr(row[0], textShow(row[0]), `m.ll:${row[1]}`)
  }
  const open = irTextRead("m.ll", "define void @f() {\n  ret void")
  t.eqStr(
    "a file cut short",
    open.isErr() ? open.error : "read",
    "m.ll:1: UNSUPPORTED function `@f`, whose body has no end",
  )
  textCheckIndexes(t)
  textCheckRecords(t)
  return t.done()
}
