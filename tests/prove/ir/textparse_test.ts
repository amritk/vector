import { Suite } from "nish/testing"
import {
  irParseAttrs,
  irParseBytes,
  irParseFlags,
  irParseIsCast,
  irParseParts,
  irParseStartsType,
  irParseType,
  irParseTyped,
  irParseValue,
} from "../../../src/prove/ir/textparse"
import { IrScan, irScanNext } from "../../../src/prove/ir/textscan"
import { IrAttr, IrOp, IrType, IrTypeKind, IrValue, IrValueKind } from "../../../src/prove/ir/types"

/** A scan on the first word of `text`, which starts on line 3. */
const parseOn = (text: string): IrScan => {
  const s = new IrScan("m.ll", text, 0, 3)
  irScanNext(s)
  return s
}

/** A type's parts, each kind written its own way. */
const parseShowType = (type: IrType): string => {
  const inner = type.elems.map((elem) => parseShowType(elem)).join(",")
  const rest = type.varargs ? ",..." : ""
  switch (type.kind) {
    case IrTypeKind.Int:
      return `int${type.bits}`
    case IrTypeKind.Named:
      return `named:${type.name}`
    case IrTypeKind.Array:
    case IrTypeKind.Vector:
      return `${String(type.kind)}${type.count}(${inner})`
    case IrTypeKind.Struct:
      return `${type.packed ? "packed" : "struct"}(${inner})`
    case IrTypeKind.Func:
      return `func(${inner}${rest})`
    case IrTypeKind.Ptr:
      return inner === "" ? "ptr" : `to(${inner})`
    default:
      return String(type.kind)
  }
}

/** A value's type, kind and parts. */
const parseShowValue = (v: IrValue): string => {
  const over = v.over
  const head = `${parseShowType(v.type)} ${String(v.kind)}`
  const flags = v.flags.map((flag) => ` ${flag}`).join("")
  const step = over !== null ? ` over ${parseShowType(over)}` : ""
  const op = v.op === IrOp.None ? "" : ` ${String(v.op)}`
  const bytes = v.kind === IrValueKind.Bytes ? ` ${v.bytes.map((b) => `${b}`).join(",")}` : ""
  const text = v.text === "" ? "" : ` ${v.text}`
  const elems = v.elems.length > 0 ? ` (${v.elems.map((elem) => parseShowValue(elem)).join("; ")})` : ""
  return `${head}${op}${flags}${step}${text}${bytes}${elems}`
}

/** Attributes as `name` or `name(a|b)`. */
const parseShowAttrs = (attrs: IrAttr[]): string =>
  attrs.map((attr) => (attr.args.length > 0 ? `${attr.name}(${attr.args.join("|")})` : attr.name)).join(" ")

/** What the type at the start of `text` is, with the word after it, or the refusal. */
const parseTypeOf = (text: string): string => {
  const s = parseOn(`${text} $`)
  const r = irParseType(s)
  return r.isErr() ? r.error : `${parseShowType(r.value)} ${s.word}`
}

/** What the value `text` is, with the word after it, or the refusal. */
const parseValueOf = (text: string): string => {
  const s = parseOn(`${text} $`)
  const r = irParseTyped(s)
  return r.isErr() ? r.error : `${parseShowValue(r.value)} ${s.word}`
}

/** What the attributes `text` are, with the word after them, or the refusal. */
const parseAttrsOf = (text: string, ofFunction: boolean): string => {
  const s = parseOn(`${text} $`)
  const r = irParseAttrs(s, ofFunction)
  return r.isErr() ? r.error : `${parseShowAttrs(r.value)} ${s.word}`
}

/** What the flags `text` on `op` are, with the word after them, or the refusal. */
const parseFlagsOf = (op: IrOp, text: string): string => {
  const s = parseOn(text)
  const r = irParseFlags(s, op)
  return r.isErr() ? r.error : `${r.value.join("+")} ${s.word}`
}

/** The parts of `text` up to a `)`, with the word after it, or the refusal. */
const parsePartsOf = (text: string): string => {
  const s = parseOn(text)
  const r = irParseParts(s, ")")
  return r.isErr() ? r.error : `${r.value.join("|")} then ${s.word}`
}

/** A refusal on the line the scans here start on. */
const parseNo = (what: string): string => `m.ll:3: UNSUPPORTED ${what}`

/** `text`, `count` times. */
const parseTimes = (text: string, count: i32): string => {
  let out = ""
  for (let i = 0; i < count; i++) {
    out = `${out}${text}`
  }
  return out
}

/** `middle` between `count` of `open` and as many of `close`. */
const parseNest = (open: string, count: i32, middle: string, close: string): string =>
  `${parseTimes(open, count)}${middle}${parseTimes(close, count)}`

/** The bytes a string stands for, as numbers. */
const parseBytesOf = (text: string): string =>
  irParseBytes(text)
    .map((b) => `${b}`)
    .join(" ")

export const main = (): i32 => {
  const t = new Suite("prove/ir/textparse")
  const types: string[][] = [
    ["void", "void $"],
    ["i1", "int1 $"],
    ["i8388607", "int8388607 $"],
    ["i8388608", parseNo("type `i8388608`")],
    ["i0", parseNo("type `i0`")],
    ["i", parseNo("type `i`")],
    ["ix", parseNo("type `ix`")],
    ["ptr", "ptr $"],
    ["float", "float $"],
    ["double", "double $"],
    ["metadata", "metadata $"],
    ["i8*", "to(int8) $"],
    ["i8**", "to(to(int8)) $"],
    ["%struct.S*", "to(named:struct.S) $"],
    ["[4 x i8]", "array4(int8) $"],
    ["[0 x ptr]", "array0(ptr) $"],
    ["<4 x i32>", "vector4(int32) $"],
    ["{}", "struct() $"],
    ["{ i64, [2 x i8] }", "struct(int64,array2(int8)) $"],
    ["<{ i8, i32 }>", "packed(int8,int32) $"],
    ["void (i32, i8*)*", "to(func(void,int32,to(int8))) $"],
    ["i32 ()", "func(int32) $"],
    ["i32 (i8*, ...)", "func(int32,to(int8),...) $"],
    ["half", parseNo("type `half`")],
    ["ptr addrspace(1)", "ptr addrspace"],
    ["@x", parseNo("type `@x`")],
    ["[-1 x i8]", parseNo("`-1` where a number of elements belongs")],
    ["[4 y i8]", parseNo("`y` where `x` belongs")],
    ["[4 x i8>", parseNo("`>` where `]` belongs")],
    ["<4 x i8]", parseNo("`]` where `>` belongs")],
    ["<{ i8 }", parseNo("`$` where `>` belongs")],
    ["{ i8 i8 }", parseNo("`i8` where `,` belongs")],
    ["{ i8, nope }", parseNo("type `nope`")],
    ["i8 (i8 i8)", parseNo("`i8` where `,` belongs")],
    ["i8 (..., i8)", parseNo("`,` where `)` belongs")],
    ["i8 (nope)", parseNo("type `nope`")],
    ["[2 x nope]", parseNo("type `nope`")],
    ["<{ nope }>", parseNo("type `nope`")],
  ]
  for (const row of types) {
    t.eqStr(`the type ${row[0]}`, parseTypeOf(row[0]), row[1])
  }

  for (const word of ["i32", "ptr", "void", "%s", "{", "[", "<", "half", "label"]) {
    t.ok(`${word} starts a type`, irParseStartsType(parseOn(word)))
  }
  for (const word of ["nsw", "@f", "!x", '"s"', ""]) {
    t.ok(`"${word}" starts none`, !irParseStartsType(parseOn(word)))
  }

  const values: string[][] = [
    ["i32 %x", "int32 local x $"],
    ["ptr @f", "ptr global f $"],
    ["i32 5", "int32 integer 5 $"],
    ["i32 -5", "int32 integer -5 $"],
    ["i128 170141183460469231731687303715884105727", "int128 integer 170141183460469231731687303715884105727 $"],
    ["i1 true", "int1 integer 1 $"],
    ["i1 false", "int1 integer 0 $"],
    ["i8 undef", "int8 undef $"],
    ["i8 poison", "int8 poison $"],
    ["ptr null", "ptr null $"],
    ["[2 x i8] zeroinitializer", "array2(int8) zero $"],
    ["double 1.5", "double real 1.5 $"],
    ["double -2.000000e+00", "double real -2.000000e+00 $"],
    ["double 1.000000e-03", "double real 1.000000e-03 $"],
    ["float 0x3FB99999A0000000", "float real 0x3FB99999A0000000 $"],
    ["float f0x3EAAAAAB", "float real f0x3EAAAAAB $"],
    ["float +inf", "float real +inf $"],
    ["float -inf", "float real -inf $"],
    ["float +qnan", "float real +qnan $"],
    ["float -qnan", "float real -qnan $"],
    ["float +snan(0x1)", "float real +snan(0x1) $"],
    ["float -nan(0xF)", "float real -nan(0xF) $"],
    ["float 1.5e+00", "float real 1.5e+00 $"],
    ["float +1.5", "float real +1.5 $"],
    ["float -1.", "float real -1. $"],
    ["float 1.e5", "float real 1.e5 $"],
    ["float 1.5e3", "float real 1.5e3 $"],
    ["<2 x float> <float 1.5, float +inf>", "vector2(float) aggregate (float real 1.5; float real +inf) $"],
    ["float -", parseNo("value `-`")],
    ["float ...", parseNo("value `...`")],
    ["float e", parseNo("value `e`")],
    ["float 1", parseNo("value `1`")],
    ["float inf", parseNo("value `inf`")],
    ["float qnan", parseNo("value `qnan`")],
    ["float +nan", parseNo("value `+`")],
    ["float +snan", parseNo("value `+`")],
    ["float +nan(1)", parseNo("value `+`")],
    ["float +nan(0x)", parseNo("value `+`")],
    ["float f0x", parseNo("value `f0x`")],
    ["float x0x1", parseNo("value `x0x1`")],
    ["float 1.5e", parseNo("value `1.5e`")],
    ["float 1.5e-", parseNo("value `1.5e-`")],
    ["float 1.5ee1", parseNo("value `1.5ee1`")],
    ["float 1.xe1", parseNo("value `1.xe1`")],
    ["float 1..5", parseNo("value `1..5`")],
    ["float .5", parseNo("value `.5`")],
    ["float 1e5", parseNo("value `1e5`")],
    ["float 5+", parseNo("value `5`")],
    ["i32 +inf", parseNo("value `+`")],
    ["double zeroinitializer", "double zero $"],
    ['[3 x i8] c"a\\0A\\\\"', "array3(int8) bytes 97,10,92 $"],
    ["[2 x i8] [i8 1, i8 2]", "array2(int8) aggregate (int8 integer 1; int8 integer 2) $"],
    ["{ i8, ptr } { i8 1, ptr @g }", "struct(int8,ptr) aggregate (int8 integer 1; ptr global g) $"],
    ["<{ i8 }> <{ i8 1 }>", "packed(int8) aggregate (int8 integer 1) $"],
    ["<2 x i1> <i1 true, i1 false>", "vector2(int1) aggregate (int1 integer 1; int1 integer 0) $"],
    ["{} {}", "struct() aggregate $"],
    [
      "i8* getelementptr inbounds ([2 x i8], [2 x i8]* @s, i64 0, i64 1)",
      "to(int8) constant expression getelementptr inbounds over array2(int8) (to(array2(int8)) global s; int64 integer 0; int64 integer 1) $",
    ],
    ["i8* bitcast (i32* @x to i8*)", "to(int8) constant expression bitcast (to(int32) global x) $"],
    ["i64 ptrtoint (ptr @x to i64)", "int64 constant expression ptrtoint (ptr global x) $"],
    ["ptr inttoptr (i64 8 to ptr)", "ptr constant expression inttoptr (int64 integer 8) $"],
    ["i8 trunc (i64 8 to i8)", "int8 constant expression trunc (int64 integer 8) $"],
    ["i8 add nuw (i8 1, i8 2)", "int8 constant expression add nuw (int8 integer 1; int8 integer 2) $"],
    ["i8 sub (i8 1, i8 2)", "int8 constant expression sub (int8 integer 1; int8 integer 2) $"],
    ["i8 add exact (i8 1, i8 2)", parseNo("flag `exact` on `add`")],
    ["i8 mul (i8 1, i8 2)", parseNo("value `mul`")],
    ["i8 add i8 1, i8 2", parseNo("`i8` where `(` belongs")],
    ["i8 trunc (i64 8, i8)", parseNo("value `)`")],
    ["i8 trunc (i64 8 i8)", parseNo("`i8` where `to` belongs")],
    ["i8 trunc (i64 8 to nope)", parseNo("type `nope`")],
    ["i8 trunc (i64 8 to i8", parseNo("`$` where `)` belongs")],
    ["ptr getelementptr (i8 ptr @x)", parseNo("`ptr` where `,` belongs")],
    ["i32 1.5", parseNo("value `1.5`")],
    ["i32 -", parseNo("value `-`")],
    ["i32 1x", parseNo("value `1x`")],
    ["ptr 5", parseNo("value `5`")],
    ["double x", parseNo("value `x`")],
    ["double 0x", parseNo("value `0x`")],
    ["double 0x1G", parseNo("value `0x1G`")],
    ["double 1.0e+x", parseNo("value `1.0e`")],
    ["ptr blockaddress(@f, %x)", parseNo("value `blockaddress`")],
    ['ptr asm "nop", ""', parseNo("value `asm`")],
    ["i32 !4", parseNo("value `!4`")],
    ["i32 (", parseNo("type `$`")],
    ["i32 )", parseNo("value `)`")],
    ["[2 x i8] [i8 1 i8 2]", parseNo("`i8` where `,` belongs")],
    ["[2 x i8] [i8 1, i8 nope]", parseNo("value `nope`")],
    ['[4 x i8] c"a"', parseNo("constant whose bytes are not those of its type")],
    ['[1 x i16] c"a"', parseNo("constant whose bytes are not those of its type")],
    ['<1 x i8> c"a"', parseNo("constant whose bytes are not those of its type")],
    ['i8 c"a"', parseNo("constant whose bytes are not those of its type")],
    ["[2 x i8] [i8 1]", parseNo("constant whose elements are not those of its type")],
    ["[2 x i8] [i8 1, i8 2, i8 3]", parseNo("constant whose elements are not those of its type")],
    ["[2 x i8] [i8 1, i16 2]", parseNo("constant whose elements are not those of its type")],
    ["[2 x i8] { i8 1, i8 2 }", parseNo("constant whose elements are not those of its type")],
    ["[2 x i8] <i8 1, i8 2>", parseNo("constant whose elements are not those of its type")],
    ["<2 x i8> [i8 1, i8 2]", parseNo("constant whose elements are not those of its type")],
    ["{ i8, i8 } { i8 1 }", parseNo("constant whose elements are not those of its type")],
    ["{ i8 } { i8 1, i8 2 }", parseNo("constant whose elements are not those of its type")],
    ["{ i8, ptr } { i8 1, i8 2 }", parseNo("constant whose elements are not those of its type")],
    ["{ i8 } <{ i8 1 }>", parseNo("constant whose elements are not those of its type")],
    ["<{ i8 }> { i8 1 }", parseNo("constant whose elements are not those of its type")],
    ["i32 [i8 1]", parseNo("constant whose elements are not those of its type")],
    ["%T { i8 1 }", "named:T aggregate (int8 integer 1) $"],
    ["%T [i8 1]", parseNo("constant whose elements are not those of its type")],
    ["[1 x [2 x i8]] [[2 x i8] zeroinitializer]", "array1(array2(int8)) aggregate (array2(int8) zero) $"],
    ["[1 x [2 x i8]] [[3 x i8] zeroinitializer]", parseNo("constant whose elements are not those of its type")],
    ["[1 x [2 x i8]] [[2 x i16] zeroinitializer]", parseNo("constant whose elements are not those of its type")],
    ["[1 x %T] [%U zeroinitializer]", parseNo("constant whose elements are not those of its type")],
    ["[1 x { i8 }] [<{ i8 }> zeroinitializer]", parseNo("constant whose elements are not those of its type")],
    ["[1 x { i8 }] [{ i8, i8 } zeroinitializer]", parseNo("constant whose elements are not those of its type")],
    ["[1 x void ()*] [void (...)* null]", parseNo("constant whose elements are not those of its type")],
    ["i64 trunc (i64 300 to i8)", parseNo("constant `trunc` to a type that is not the constant's")],
    ["<{ i8 }> <{ i8 1 }", parseNo("`$` where `>` belongs")],
  ]
  for (const row of values) {
    t.eqStr(`the value ${row[0]}`, parseValueOf(row[0]), row[1])
  }
  // A type or a value is a level, and so is each `*`, bracket and expression in it.
  const deep = parseNo("nesting deeper than 256")
  t.ok("255 pointers", parseTypeOf(`i8${parseTimes("*", 255)}`).endsWith(" $"))
  t.eqStr("256 pointers", parseTypeOf(`i8${parseTimes("*", 256)}`), deep)
  t.ok("255 arrays", parseTypeOf(parseNest("[1 x ", 255, "i8", "]")).endsWith(" $"))
  t.eqStr("256 arrays", parseTypeOf(parseNest("[1 x ", 256, "i8", "]")), deep)
  t.ok("255 functions", parseTypeOf(`i8${parseTimes(" ()", 255)}`).endsWith(" $"))
  t.eqStr("256 functions", parseTypeOf(`i8${parseTimes(" ()", 256)}`), deep)
  t.ok("255 expressions", parseValueOf(`i8 ${parseNest("add (i8 ", 255, "1", ", i8 2)")}`).endsWith(" $"))
  t.eqStr("256 expressions", parseValueOf(`i8 ${parseNest("add (i8 ", 256, "1", ", i8 2)")}`), deep)
  // Levels that have ended do not count: neither a type's nor a value's.
  t.ok("300 pointers side by side", parseTypeOf(`{ ${parseTimes("i8*, ", 300)}i8* }`).endsWith(" $"))
  t.ok(
    "300 values side by side",
    parseValueOf(`[301 x i8] [${parseTimes("i8 add (i8 1, i8 2), ", 300)}i8 1]`).endsWith(" $"),
  )
  const known = new IrType(IrTypeKind.Ptr)
  t.eqStr("a value of a known type", parseShowValue(irParseValue(parseOn("null"), known).expect("null")), "ptr null")

  t.eqStr("bytes", parseBytesOf("a\\00\\fF\\\\b"), "97 0 255 92 98")
  t.eqStr("no bytes", parseBytesOf(""), "")
  t.eqStr("a backslash before no digits", parseBytesOf("\\gA\\0g\\"), "92 103 65 92 48 103 92")
  t.eqStr("the digits at each end", parseBytesOf("\\09\\0a\\0f\\0A\\0F"), "9 10 15 10 15")
  t.eqStr(
    "what is beside the digits",
    parseBytesOf("\\0/\\0:\\0@\\0G\\0`"),
    "92 48 47 92 48 58 92 48 64 92 48 71 92 48 96",
  )

  for (const op of [IrOp.Trunc, IrOp.Zext, IrOp.Sext, IrOp.Bitcast, IrOp.Ptrtoint, IrOp.Inttoptr]) {
    t.ok(`${String(op)} is a cast`, irParseIsCast(op))
  }
  t.ok("nothing else is a cast", !irParseIsCast(IrOp.Freeze) && !irParseIsCast(IrOp.Getelementptr))

  t.eqStr("no flag", parseFlagsOf(IrOp.Add, "i32 %x"), " i32")
  t.eqStr("two flags", parseFlagsOf(IrOp.Add, "nuw nsw i32"), "nuw+nsw i32")
  t.eqStr("a flag before a pointer", parseFlagsOf(IrOp.Getelementptr, "inbounds %s"), "inbounds s")
  t.eqStr("a flag another instruction has", parseFlagsOf(IrOp.Udiv, "nuw i32"), parseNo("flag `nuw` on `udiv`"))
  t.eqStr("a flag after a known one", parseFlagsOf(IrOp.Add, "nsw wild i32"), parseNo("flag `wild` on `add`"))

  t.eqStr("no part", parsePartsOf(") x"), " then x")
  t.eqStr("one part", parsePartsOf("i8 0) x"), "i8 0 then x")
  t.eqStr("a comma inside brackets", parsePartsOf("a(b, c), [d, e], {f, g} , h) x"), "a(b, c)|[d, e]|{f, g}|h then x")
  t.eqStr("an empty part", parsePartsOf("a, , b,) x"), "a||b| then x")
  t.eqStr("parts that end with the line", parsePartsOf("a, b\n)"), parseNo("the end of line where `)` belongs"))
  t.eqStr("parts that end with the text", parsePartsOf("a(b)"), parseNo("the end of file where `)` belongs"))

  const ofValues: string[][] = [
    ["", " $"],
    ["noundef nonnull", "noundef nonnull $"],
    ["align 8 noundef", "align(8) noundef $"],
    ["align(8)", "align(8) $"],
    ["dereferenceable(24) dereferenceable_or_null(8)", "dereferenceable(24) dereferenceable_or_null(8) $"],
    ["range(i8 0, 2, x)", parseNo("attribute `range(i8 0, 2, x)`")],
    ["range(i8 0, 2) noundef", "range(i8 0|2) noundef $"],
    ["captures(address, read_provenance)", "captures(address|read_provenance) $"],
    ["sret({ i64, i1 }) byval(%s)", "sret({ i64, i1 }) byval(%s) $"],
    ['"k"', '"k" $'],
    ["nounwind", " nounwind"],
    ["#1", " 1"],
    ["align x", parseNo("`x` where a number belongs")],
    ["align(x)", parseNo("attribute `align(x)`")],
    ["dereferenceable(x)", parseNo("attribute `dereferenceable(x)`")],
    ["dereferenceable_or_null(x)", parseNo("attribute `dereferenceable_or_null(x)`")],
    ["dereferenceable 8", parseNo("`8` where `(` belongs")],
    ["dereferenceable(1, 2)", parseNo("attribute `dereferenceable(1, 2)`")],
    ["captures()", parseNo("attribute `captures()`")],
    ["captures(none,)", parseNo("attribute `captures(none, )`")],
    ["initializes((0, 32)) noundef", "initializes((0, 32)) noundef $"],
    ["initializes((0, 4), (8, 12))", "initializes((0, 4)|(8, 12)) $"],
    ["align !8", parseNo("`!8` where a number belongs")],
    ["sret(", parseNo("the end of file where `)` belongs")],
  ]
  for (const row of ofValues) {
    t.eqStr(`the attributes ${row[0]}`, parseAttrsOf(row[0], false), row[1])
  }
  const ofFunctions: string[][] = [
    ["nounwind #3 willreturn", "nounwind #3 willreturn $"],
    ["memory(argmem: read, inaccessiblemem: none)", "memory(argmem: read|inaccessiblemem: none) $"],
    ["uwtable nounwind", "uwtable nounwind $"],
    ["uwtable(sync)", "uwtable(sync) $"],
    ['allocsize(0,1) allockind("alloc,zeroed")', 'allocsize(0|1) allockind("alloc,zeroed") $'],
    ['"k"="v" "j"', '"k"(v) "j" $'],
    ["noundef", " noundef"],
    ['"k"=v', parseNo("`v` where a string belongs")],
    ["#x", parseNo("`#x` where a number belongs")],
    ["memory nounwind", parseNo("`nounwind` where `(` belongs")],
  ]
  for (const row of ofFunctions) {
    t.eqStr(`the function's attributes ${row[0]}`, parseAttrsOf(row[0], true), row[1])
  }
  // A group writes the alignment of a stack with an `=`.
  t.eqStr("an alignment in a group", parseAttrsOf("align=16", false), "align(16) $")
  return t.done()
}
