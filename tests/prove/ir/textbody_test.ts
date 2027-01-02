import { Suite } from "nish/testing"
import { irTextRead } from "../../../src/prove/ir/text"
import { irBodyRead } from "../../../src/prove/ir/textbody"
import { IrAttr, IrBody, IrInst, IrOp, IrType, IrTypeKind, IrValue, IrValueKind } from "../../../src/prove/ir/types"

/** What comes before the body of `@f`, whose first line is then line 6. */
const HEAD: string = `%T = type { i32, [2 x i64] }
%O = type opaque
@s = constant [4 x i8] c"%d\\0A\\00"
attributes #0 = { nounwind memory(none) }
define void @f(i32 %a, i32 %b, i64 %x, i1 %c, ptr %p, i64* %q) !dbg !1 {
`

/** What comes after it: the nodes the lines under test name. */
const TAIL: string = `
}
!2 = !DIFile(filename: "f.c", directory: "/src")
!3 = !{i8 0, i8 2}
!4 = !{}
!5 = !{i64 8}
!6 = !DILocalVariable(name: "first", arg: 1, scope: !1)
!7 = !DILocalVariable(name: "second", arg: 2, scope: !1)
!8 = !DILocalVariable(name: "inlined", arg: 1, scope: !2)
!9 = !DILocation(line: 3, scope: !1)
!10 = !DILocalVariable(name: "local", scope: !1)
!11 = !DILocalVariable(name: "third", arg: 3, scope: !1)
!12 = !DILocalVariable(name: "fourth", arg: 4, scope: !1)
!13 = !DILocalVariable(name: "fifth", arg: 5, scope: !1)
!14 = !DILocation(line: 3, scope: !1, inlinedAt: !9)
!15 = !DILocation(line: 3, scope: !1, inlinedAt: !0)
!16 = distinct !DICompileUnit(file: !2, isOptimized: false)
!17 = distinct !DICompileUnit(file: !2, isOptimized: true)
!20 = !DIBasicType(name: "long", size: 64, encoding: DW_ATE_signed)
!21 = !DIDerivedType(tag: DW_TAG_pointer_type, baseType: null, size: 64)
!22 = !DICompositeType(tag: DW_TAG_enumeration_type, name: "E", baseType: !20, size: 32, elements: !4)
!23 = !DIDerivedType(tag: DW_TAG_typedef, name: "t", baseType: !24)
!24 = !DIDerivedType(tag: DW_TAG_const_type, baseType: !25)
!25 = !DIDerivedType(tag: DW_TAG_volatile_type, baseType: !26)
!26 = !DIDerivedType(tag: DW_TAG_atomic_type, baseType: !20)
!27 = !DIDerivedType(tag: DW_TAG_restrict_type, baseType: !21)
!30 = !DICompositeType(tag: DW_TAG_structure_type, name: "S", size: 128, elements: !4)
!31 = !DICompositeType(tag: DW_TAG_structure_type, name: "None", elements: !4)
!32 = !DIBasicType(name: "()", encoding: DW_ATE_unsigned)
!33 = !DIDerivedType(tag: DW_TAG_typedef, name: "s", baseType: !30)
!34 = !DIDerivedType(tag: DW_TAG_typedef, name: "itself", baseType: !34)
!35 = !DICompositeType(tag: DW_TAG_enumeration_type, name: "One", size: 0, elements: !4)
!36 = !DICompositeType(tag: DW_TAG_array_type, baseType: !20, size: 128, elements: !4)
!37 = !DIDerivedType(tag: DW_TAG_ptr_to_member_type, baseType: !20, size: 128)
`

/** The types of `@f`'s parameters when it has those of the source. */
const SCALARS: string = "!20, !20, !20, !20, !20, !20"

/** What follows a body: the function's types, its compile unit, and the rest. */
const bodyTail = (types: string, unit: string, cc: string = ""): string =>
  `${TAIL}!1 = distinct !DISubprogram(name: "f", type: !18, unit: ${unit})
!18 = !DISubroutineType(${cc}types: !19)
!19 = !{null, ${types}}
`

/** Each instruction as printed, with the parts it is read into. */
const bodyInsts = (): string[][] => [
  ["%r = add i32 %a, 1", "%r = add -> int32 | int32 local a | int32 integer 1"],
  ["%r = add nuw nsw i32 %a, %b, !dbg !9", "%r = add nuw nsw -> int32 | int32 local a | int32 local b !dbg=9"],
  ["%r = sub nsw i32 0, %a", "%r = sub nsw -> int32 | int32 integer 0 | int32 local a"],
  ["%r = mul nuw i64 %x, 3", "%r = mul nuw -> int64 | int64 local x | int64 integer 3"],
  ["%r = udiv exact i64 %x, 8", "%r = udiv exact -> int64 | int64 local x | int64 integer 8"],
  ["%r = sdiv i32 %a, %b", "%r = sdiv -> int32 | int32 local a | int32 local b"],
  ["%r = urem i64 %x, 10", "%r = urem -> int64 | int64 local x | int64 integer 10"],
  ["%r = srem i32 %a, -2", "%r = srem -> int32 | int32 local a | int32 integer -2"],
  ["%r = shl nuw i32 %a, 3", "%r = shl nuw -> int32 | int32 local a | int32 integer 3"],
  ["%r = lshr exact i64 %x, 1", "%r = lshr exact -> int64 | int64 local x | int64 integer 1"],
  ["%r = ashr i32 %a, 31", "%r = ashr -> int32 | int32 local a | int32 integer 31"],
  ["%r = and i32 %a, 255", "%r = and -> int32 | int32 local a | int32 integer 255"],
  ["%r = or disjoint i32 %a, 64", "%r = or disjoint -> int32 | int32 local a | int32 integer 64"],
  ["%r = xor i1 %c, true", "%r = xor -> int1 | int1 local c | int1 integer 1"],
  ["%r = icmp eq i32 %a, %b", "%r = icmp eq -> int1 | int32 local a | int32 local b"],
  ["%r = icmp samesign ult i64 %x, 64", "%r = icmp samesign ult -> int1 | int64 local x | int64 integer 64"],
  ["%r = icmp ne ptr %p, null", "%r = icmp ne -> int1 | ptr local p | ptr null"],
  [
    "%r = icmp slt <4 x i32> %v, zeroinitializer",
    "%r = icmp slt -> vector4(int1) | vector4(int32) local v | vector4(int32) zero",
  ],
  ["%r = select i1 %c, i32 %a, i32 %b", "%r = select -> int32 | int1 local c | int32 local a | int32 local b"],
  ["%r = trunc nuw i64 %x to i8", "%r = trunc nuw -> int8 | int64 local x"],
  ["%r = zext nneg i32 %a to i64", "%r = zext nneg -> int64 | int32 local a"],
  ["%r = sext i32 %a to i64", "%r = sext -> int64 | int32 local a"],
  ["%r = ptrtoint ptr %p to i64", "%r = ptrtoint -> int64 | ptr local p"],
  ["%r = inttoptr i64 %x to ptr", "%r = inttoptr -> ptr | int64 local x"],
  ["%r = bitcast i64* %q to i8*", "%r = bitcast -> to(int8) | to(int64) local q"],
  ["%r = alloca i32", "%r = alloca -> ptr over int32"],
  ["%r = alloca [16 x i8], align 16", "%r = alloca -> ptr over array16(int8) align 16"],
  ["%r = alloca i32, i32 %a, align 4, !dbg !9", "%r = alloca -> ptr over int32 | int32 local a !dbg=9 align 4"],
  ["%r = load i32, ptr %p, align 4", "%r = load -> int32 | ptr local p align 4"],
  ["%r = load i64, i64* %q", "%r = load -> int64 | to(int64) local q"],
  [
    "%r = load i8, ptr %p, align 1, !range !3, !noundef !4, !dbg !9",
    "%r = load -> int8 | ptr local p !range=3(i8 0|i8 2) !noundef=4 !dbg=9 align 1",
  ],
  [
    "%r = load ptr, ptr %p, align 8, !align !5, !nonnull !4, !dereferenceable !5",
    "%r = load -> ptr | ptr local p !align=5(i64 8) !nonnull=4 !dereferenceable=5(i64 8) align 8",
  ],
  ["store i32 %a, ptr %p, align 4", "store -> void | int32 local a | ptr local p align 4"],
  ["store i64 7, i64* %q, !tbaa !9", "store -> void | int64 integer 7 | to(int64) local q !tbaa=9"],
  ["%r = getelementptr i8, ptr %p, i64 %x", "%r = getelementptr -> ptr over int8 | ptr local p | int64 local x"],
  [
    "%r = getelementptr inbounds i64, i64* %q, i32 %a",
    "%r = getelementptr inbounds -> ptr over int64 | to(int64) local q | int32 local a",
  ],
  [
    "%r = getelementptr inbounds nuw %T, ptr %p, i32 0, i32 1, !dbg !9",
    "%r = getelementptr inbounds nuw -> ptr over named:T | ptr local p | int32 integer 0 | int32 integer 1 !dbg=9",
  ],
  ["%r = extractvalue { i32, i1 } %o, 1", "%r = extractvalue -> int1 | struct(int32,int1) local o at 1"],
  ["%r = extractvalue %T %t, 1, 0", "%r = extractvalue -> int64 | named:T local t at 1,0"],
  [
    "%r = insertvalue { i32, i1 } poison, i32 %a, 0",
    "%r = insertvalue -> struct(int32,int1) | struct(int32,int1) poison | int32 local a at 0",
  ],
  ["%r = insertvalue %T undef, i64 %x, 1, 1", "%r = insertvalue -> named:T | named:T undef | int64 local x at 1,1"],
  ["%r = freeze i32 %a, !dbg !9", "%r = freeze -> int32 | int32 local a !dbg=9"],
  [
    "%r = call i32 @g(i32 noundef %a, ptr nonnull align 4 %p) #0, !dbg !9",
    "%r = call -> int32 @ptr global g | int32 local a [noundef] | ptr local p [nonnull align(4)] with [nounwind memory(none)] !dbg=9",
  ],
  ["call void @h()", "call -> void @ptr global h"],
  ["call void %llvm.foo()", "call -> void @ptr local llvm.foo"],
  [
    "call void bitcast (void (i8*)* @h to void (i32*)*)(i32* %a)",
    "call -> void @ptr constant expression bitcast (to(func(void,to(int8))) global h) | to(int32) local a []",
  ],
  [
    "call void (ptr, ...) @printf(ptr @s, i32 3) #0 nounwind",
    "call -> void @to(func(void,ptr,...)) global printf | ptr global s [] | int32 integer 3 [] with [nounwind memory(none) nounwind]",
  ],
  [
    "%r = call i32 (ptr, ...) inttoptr (i64 4096 to ptr)(ptr %p, i32 1)",
    "%r = call -> int32 @to(func(int32,ptr,...)) constant expression inttoptr (int64 integer 4096) | ptr local p [] | int32 integer 1 []",
  ],
  [
    "%r = tail call noundef zeroext i1 %fp(i32 1)",
    "%r = call tail -> int1 @ptr local fp | int32 integer 1 [] gives [noundef zeroext]",
  ],
  [
    "%r = musttail call i32 @g(i32 %a, ptr %p)",
    "%r = call musttail -> int32 @ptr global g | int32 local a [] | ptr local p []",
  ],
  [
    "%r = notail call i32 @g(i32 %a, ptr %p)",
    "%r = call notail -> int32 @ptr global g | int32 local a [] | ptr local p []",
  ],
  [
    "%r = call { i32, i1 } @llvm.sadd.with.overflow.i32(i32 %a, i32 %b)",
    "%r = call -> struct(int32,int1) @ptr global llvm.sadd.with.overflow.i32 is llvm.sadd.with.overflow | int32 local a [] | int32 local b []",
  ],
  [
    "%r = call range(i32 0, 33) i32 @llvm.ctlz.i32(i32 %a, i1 true), !range !3",
    "%r = call -> int32 @ptr global llvm.ctlz.i32 is llvm.ctlz | int32 local a [] | int1 integer 1 [] gives [range(i32 0|33)] !range=3(i8 0|i8 2)",
  ],
  [
    "call void @llvm.memcpy.p0.p0.i64(ptr align 1 %p, ptr @s, i64 4, i1 false)",
    "call -> void @ptr global llvm.memcpy.p0.p0.i64 is llvm.memcpy | ptr local p [align(1)] | ptr global s [] | int64 integer 4 [] | int1 integer 0 []",
  ],
  ["%r = load i32, ptr %p, !nosanitize !4", "%r = load -> int32 | ptr local p !nosanitize=4"],
  ["store i32 1, ptr %p, !DIAssignID !9", "store -> void | int32 integer 1 | ptr local p !DIAssignID=9"],
  [
    "call void @llvm.memcpy.p0.p0.i64(ptr %p, ptr @s, i64 4, i1 false), !tbaa.struct !9",
    "call -> void @ptr global llvm.memcpy.p0.p0.i64 is llvm.memcpy | ptr local p [] | ptr global s [] | int64 integer 4 [] | int1 integer 0 [] !tbaa.struct=9",
  ],
  ["call void @llvm.trap()", "call -> void @ptr global llvm.trap is llvm.trap"],
]

/** The intrinsics vector knows, each as `@name.i32(i32 1)`, whatever it takes. */
const bodyIntrinsics = (): string[] => [
  "uadd.with.overflow",
  "sadd.with.overflow",
  "usub.with.overflow",
  "ssub.with.overflow",
  "umul.with.overflow",
  "smul.with.overflow",
  "uadd.sat",
  "sadd.sat",
  "usub.sat",
  "ssub.sat",
  "umin",
  "umax",
  "smin",
  "smax",
  "ucmp",
  "scmp",
  "abs",
  "bswap",
  "bitreverse",
  "ctpop",
  "ctlz",
  "cttz",
  "fshl",
  "fshr",
  "memcpy",
  "memmove",
  "memset",
  "lifetime.start",
  "lifetime.end",
  "assume",
  "expect",
]

/** Each instruction that ends a block, likewise. */
const bodyEnds = (): string[][] => [
  ["ret void", "ret -> void"],
  ["ret i32 %a, !dbg !9", "ret -> void | int32 local a !dbg=9"],
  ["ret { ptr, i64 } { ptr null, i64 0 }", "ret -> void | struct(ptr,int64) aggregate (ptr null; int64 integer 0)"],
  ["unreachable", "unreachable -> void"],
  ["br label %one", "br -> void to one"],
  ['br i1 %c, label %one, label %"a b", !dbg !9, !prof !9', "br -> void | int1 local c to one,a b !dbg=9 !prof=9"],
]

/** Lines with something vector does not know, and what the refusal names. */
const bodyRefused = (): string[][] => [
  ["%r = add foo i32 %a, 1", "flag `foo` on `add`"],
  ["%x:", "`:` where `=` belongs"],
  ["%r = alloca [%4 x i8]", "`%4` where a number of elements belongs"],
  ["store [1 x double] [float 1.0], ptr %p", "constant whose elements are not those of its type"],
  ["store i32* bitcast (i32* @g to i8*), ptr %p", "constant `bitcast` to a type that is not the constant's"],
  ["store i64 ptrtoint (ptr @g to ptr), ptr %p", "constant `ptrtoint` to a type that is not the constant's"],
  ["#xyz_value(i32 0, !6, !DIExpression(), !9)", "debug record `#xyz_value`"],
  ["#dbg_value(i32 %a, !6, DIExpression(), !9)", "`DIExpression` where `!DIExpression` belongs"],
  ["%r = udiv nuw i32 %a, 1", "flag `nuw` on `udiv`"],
  ["%r = add exact i32 %a, 1", "flag `exact` on `add`"],
  ["%r = icmp fast eq i32 %a, 1", "flag `fast` on `icmp`"],
  ["%r = icmp oeq i32 %a, 1", "flag `oeq` on `icmp`"],
  ["%r = icmp eq i32 %a 1", "`1` where `,` belongs"],
  ["%r = zext nuw i32 %a to i64", "flag `nuw` on `zext`"],
  ["%r = sext nneg i32 %a to i64", "flag `nneg` on `sext`"],
  ["%r = trunc exact i64 %x to i8", "flag `exact` on `trunc`"],
  ["%r = zext i32 %a into i64", "`into` where `to` belongs"],
  ["%r = select nsw i1 %c, i32 %a, i32 %b", "flag `nsw` on `select`"],
  ["%r = select i1 %c, i32 %a", "the end of line where `,` belongs"],
  ["%r = load volatile i32, ptr %p", "flag `volatile` on `load`"],
  ["%r = load atomic i32, ptr %p seq_cst, align 4", "flag `atomic` on `load`"],
  ['%r = load i32, ptr %p syncscope("x")', "`syncscope` at the end of `load`"],
  ["%r = load i32, ptr %p, align x", "`x` where a number belongs"],
  ["store volatile i32 1, ptr %p", "flag `volatile` on `store`"],
  ["store i32 1", "the end of line where `,` belongs"],
  ["%r = alloca inalloca i32", "flag `inalloca` on `alloca`"],
  ["%r = alloca i32, addrspace(5)", "type `addrspace`"],
  ["%r = getelementptr nsw i8, ptr %p, i64 1", "flag `nsw` on `getelementptr`"],
  ["%r = getelementptr i8, <2 x ptr> %p, i64 1", "`getelementptr` over a vector"],
  ["%r = getelementptr i8, ptr %p, <2 x i64> %v", "`getelementptr` over a vector"],
  ["%r = getelementptr i8", "the end of line where `,` belongs"],
  ["%r = extractvalue { i32, i1 } %o", "`extractvalue` with no index"],
  ["%r = extractvalue { i32, i1 } %o, 2", "index 2 of `extractvalue`, which its type does not have"],
  ["%r = extractvalue [2 x i32] %o, 2", "index 2 of `extractvalue`, which its type does not have"],
  ["%r = extractvalue %Missing %o, 0", "index 0 of `extractvalue`, which its type does not have"],
  ["%r = extractvalue %O %o, 0", "index 0 of `extractvalue`, which its type does not have"],
  ["%r = extractvalue i32 %a, 0", "index 0 of `extractvalue`, which its type does not have"],
  ["%r = insertvalue { i32, i1 } undef, i32 1", "`insertvalue` with no index"],
  ["%r = freeze nuw i32 %a", "flag `nuw` on `freeze`"],
  ["%r = fadd double 1.0, 2.0", "instruction `fadd`"],
  ["%r = fneg double 1.0", "instruction `fneg`"],
  ["%r = atomicrmw add ptr %p, i32 1 seq_cst", "instruction `atomicrmw`"],
  ["%r = cmpxchg ptr %p, i32 1, i32 2 seq_cst seq_cst", "instruction `cmpxchg`"],
  ["fence seq_cst", "instruction `fence`"],
  ["%r = insertelement <4 x i32> %v, i32 1, i32 0", "instruction `insertelement`"],
  ["%r = shufflevector <4 x i32> %v, <4 x i32> %v, <4 x i32> zeroinitializer", "instruction `shufflevector`"],
  ["%r = addrspacecast ptr %p to ptr", "instruction `addrspacecast`"],
  ["%r = va_arg ptr %p, i32", "instruction `va_arg`"],
  ["%r = landingpad { ptr, i32 } cleanup", "instruction `landingpad`"],
  ["invoke void @h() to label %a unwind label %b", "instruction `invoke`"],
  ["indirectbr ptr %p, [ label %a ]", "instruction `indirectbr`"],
  ["resume { ptr, i32 } %o", "instruction `resume`"],
  ['"add" i32 1, 2', 'instruction `"add"`'],
  ["%r add i32 1, 2", "`add` where `=` belongs"],
  ["%r = add i128 %a, %b %c", "`%c` at the end of `add`"],
  ["%r = add half %a, %b", "type `half`"],
  ["%r = xor <4 x i32> %v, splat (i32 1)", "value `splat`"],
  ["%r = add i32 %a, asm", "value `asm`"],
  ["%r = add i32 %a, 1, align 4", "`align` at the end of `add`"],
  ["%r = add i32 %a, 1, !fpmath !9", "attachment `!fpmath`"],
  ["%r = add i32 %a, 1, !unknown.kind !9", "attachment `!unknown.kind`"],
  ["%r = add i32 %a, 1, !dbg", "the end of line where the node of `!dbg` belongs"],
  ["%r = add i32 %a, 1, !dbg !DILocation(line: 1)", "`!DILocation` where a number belongs"],
  ["%r = add i32 %a, 1, !dbg !{}", "`!` where a number belongs"],
  ["%r = load i8, ptr %p, !range !9", "m.ll:17: UNSUPPORTED metadata `!9`, which is not a list of constants"],
  ["%r = load i8, ptr %p, !range !4", "m.ll:12: UNSUPPORTED metadata `!4`, which is an empty list"],
  ["%r = load i8, ptr %p, !range !77", "metadata `!77`, which the module does not have"],
  ["%r = tail add i32 1, 2", "`add` where `call` belongs"],
  ["tail %r", "`%r` where `call` belongs"],
  [
    "%r = call i32 (ptr, ...) ptrtoint (ptr @s to i64)(ptr %p)",
    "constant `ptrtoint` to a type that is not the constant's",
  ],
  ["%r = call fastcc i32 @g()", "`fastcc` on `call`"],
  ["%r = call fast i32 @g()", "`fast` on `call`"],
  ["%r = call i32 @g() #7", "attribute group `#7`, which the module does not have"],
  ['%r = call i32 @g() [ "deopt"() ]', "`[` at the end of `call`"],
  ["%r = call i32 @g(i32 inalloca %a)", "value `inalloca`"],
  ["%r = call i32 @g() strictfp", "`strictfp` at the end of `call`"],
  ["%r = call i32 @g(i32 1 i32 2)", "`i32` where `,` belongs"],
  ["%r = call i32 @g", "the end of line where `(` belongs"],
  ["call void @llvm.va_start(ptr %p)", "intrinsic `@llvm.va_start`"],
  ["%r = call i32 @llvm.sadd.with.underflow.i32(i32 1, i32 2)", "intrinsic `@llvm.sadd.with.underflow.i32`"],
  [
    "call void @llvm.memcpy.inline.p0.p0.i64(ptr %p, ptr %p, i64 4, i1 false)",
    "intrinsic `@llvm.memcpy.inline.p0.p0.i64`",
  ],
  ['call void asm "nop", ""()', "value `asm`"],
  ["%r = phi i32 [ 1, %a ] [ 2, %b ]", "`[` at the end of `phi`"],
  ["%r = phi i32 [ 1 %a ]", "`%a` where `,` belongs"],
  ["%r = phi i32 1", "`1` where `[` belongs"],
  ["%r = phi fast i32 [ 1, %a ]", "flag `fast` on `phi`"],
  ["switch i32 %a label %x [ ]", "`label` where `,` belongs"],
  ["switch i32 %a, label %x", "the end of line where `[` belongs"],
  ["switch i32 %a, label %x [ i32 1 label %y ]", "`label` where `,` belongs"],
  ["switch i32 %a, label %x [ i32 1, %y ]", "`%y` where `label` belongs"],
  ["br i1 %c, label %one", "the end of line where `,` belongs"],
  ["br i1 %c label %a, label %b", "`label` where `,` belongs"],
  ["br i1 %c, label %a label %b", "`label` where `,` belongs"],
  ["br %one", "value the end of line"],
  ["ret void, align 4", "`align` at the end of `ret`"],
  ["ret", "type the end of line"],
  ["#dbg_labels(!5, !6)", "debug record `#dbg_labels`"],
  ["#value(i32 %a, !6, !DIExpression(), !9)", "debug record `#value`"],
  ["#dbg_label(!5)", "1 arguments where 2 belong"],
  ["#dbg_label(!5, !6, !9)", "3 arguments where 2 belong"],
  ["#dbg_assign(i32 %a, !6, !DIExpression(), !9, ptr %p, !DIExpression())", "3 arguments where 4 belong"],
  ["#dbg_assign(i32 %a, !6, !DIExpression())", "`)` where `,` belongs"],
  [
    "call void @llvm.dbg.assign(metadata i32 %a, metadata !6, metadata !DIExpression(), metadata !9, metadata ptr %p)",
    "2 arguments where 3 belong",
  ],
  ["call void @llvm.experimental.noalias.scope.decl(metadata !4, metadata !4)", "2 arguments where 1 belong"],
  ["%r = add i32 %a, 1, !dbg 4", "`4` where the node of `!dbg` belongs"],
  ["%r = extractvalue { i32, i1 } %o, !1", "`extractvalue` with no index"],
  ["%r = load i32, ptr %p, align !8", "`!8` where a number belongs"],
  ["#dbg_value(i32 %a, 6, !DIExpression(), !9)", "`6` where a number belongs"],
  ["#dbg_value(i32 %a, !6, !DIExpression(), !9) nounwind", "`nounwind` after a debug record"],
  ["#dbg_value(i32 %a, !6, !5, !9)", "`!5` where `!DIExpression` belongs"],
  ["#dbg_value(i32 %a, x, !DIExpression(), !9)", "`x` where a number belongs"],
  ["#dbg_value(i32 %a, !6, !DIExpression())", "`)` where `,` belongs"],
  ["#dbg_value(i32 %a !6, !DIExpression(), !9)", "`!6` where `,` belongs"],
  ["call void @llvm.dbg.value(metadata i32 %a, !6, metadata !DIExpression())", "`!6` where `metadata` belongs"],
  ["call void @llvm.dbg.value(i32 %a, metadata !6, metadata !DIExpression())", "`i32` where `metadata` belongs"],
  [
    "call void @llvm.dbg.value(metadata i32 %a, metadata !6, !DIExpression())",
    "`!DIExpression` where `metadata` belongs",
  ],
  ["call void @llvm.dbg.value(metadata i32 %a, metadata !6, metadata !9)", "`!9` where `!DIExpression` belongs"],
  ["call void @llvm.dbg.label(metadata !6, metadata !6)", "2 arguments where 1 belong"],
]

/** A type's parts, each kind written its own way. */
const bodyShowType = (type: IrType): string => {
  const inner = type.elems.map((elem) => bodyShowType(elem)).join(",")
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
const bodyShowValue = (v: IrValue): string => {
  const over = v.over
  const head = `${bodyShowType(v.type)} ${String(v.kind)}`
  const flags = v.flags.map((flag) => ` ${flag}`).join("")
  const step = over !== null ? ` over ${bodyShowType(over)}` : ""
  const op = v.op === IrOp.None ? "" : ` ${String(v.op)}`
  const bytes = v.kind === IrValueKind.Bytes ? ` ${v.bytes.map((b) => `${b}`).join(",")}` : ""
  const text = v.text === "" ? "" : ` ${v.text}`
  const elems = v.elems.length > 0 ? ` (${v.elems.map((elem) => bodyShowValue(elem)).join("; ")})` : ""
  return `${head}${op}${flags}${step}${text}${bytes}${elems}`
}

/** Attributes as `name` or `name(a|b)`. */
const bodyShowAttrs = (attrs: IrAttr[]): string =>
  attrs.map((attr) => (attr.args.length > 0 ? `${attr.name}(${attr.args.join("|")})` : attr.name)).join(" ")

/** An instruction with every part that says something, in one line. */
const bodyShowInst = (inst: IrInst): string => {
  const over = inst.over
  const callee = inst.callee
  let out = inst.name === "" ? "" : `%${inst.name} = `
  out = `${out}${String(inst.op)}${inst.flags.map((flag) => ` ${flag}`).join("")}`
  out = `${out}${inst.pred === "" ? "" : ` ${inst.pred}`} -> ${bodyShowType(inst.type)}`
  out = `${out}${over === null ? "" : ` over ${bodyShowType(over)}`}`
  for (let i = 0; i < inst.operands.length; i++) {
    out = `${out} | ${bodyShowValue(inst.operands[i])}`
  }
  out = inst.labels.length > 0 ? `${out} to ${inst.labels.join(",")}` : out
  out = inst.indexes.length > 0 ? `${out} at ${inst.indexes.map((index) => `${index}`).join(",")}` : out
  out =
    callee === null ? out : `${out} @${bodyShowValue(callee)}${inst.intrinsic === "" ? "" : ` is ${inst.intrinsic}`}`
  for (const arg of inst.args) {
    out = `${out} | ${bodyShowValue(arg.value)} [${bodyShowAttrs(arg.attrs)}]`
  }
  out = inst.resultAttrs.length > 0 ? `${out} gives [${bodyShowAttrs(inst.resultAttrs)}]` : out
  out = inst.attrs.length > 0 ? `${out} with [${bodyShowAttrs(inst.attrs)}]` : out
  for (const node of inst.attached) {
    out = `${out} !${node.name}=${node.node}${node.args.length > 0 ? `(${node.args.join("|")})` : ""}`
  }
  return inst.align === 0 ? out : `${out} align ${inst.align}`
}

/** The body of `@f` when it is `lines`, or the refusal. */
const bodyOf = (lines: string): Result<IrBody, string> => bodyFrom(`${HEAD}${lines}${bodyTail(SCALARS, "!16")}`)

const bodyFrom = (text: string): Result<IrBody, string> => {
  const m = irTextRead("m.ll", text).orReturn()
  return irBodyRead(m, m.functions[0])
}

/** The first instruction of a body that starts with `lines`, or the refusal. */
const bodyFirst = (lines: string): string => {
  const r = bodyOf(lines)
  if (r.isErr()) {
    return r.error
  }
  const insts = r.value.blocks[0].insts
  return insts.length > 0 ? bodyShowInst(insts[0]) : "no instruction"
}

/** Whole bodies, each with its blocks: `label@line op op to labels; …`. */
const bodyBlocks = (): string[][] => [
  ["the entry without a label", "  ret void", "0@5 ret -> void"],
  ["the entry with one", "entry:\n  ret void", "entry@6 ret -> void"],
  [
    "comments and blank lines",
    "; one\n\nentry:   ; no predecessors\n  ; two\n  ret void ; three\n",
    "entry@8 ret -> void",
  ],
  [
    "labels of each spelling",
    '  br label %7\n\n7:  ; preds = %0\n  br label %"a b"\n"a b":\n  br label %-x.$_1\n-x.$_1:\n  ret void',
    "0@5 br -> void to 7; 7@8 br -> void to a b; a b@10 br -> void to -x.$_1; -x.$_1@12 ret -> void",
  ],
  [
    "a switch over lines, its cases out of order",
    "  switch i32 %a, label %other [\n    i32 2, label %two\n    i32 -1, label %other\n\n    i32 0, label %two\n  ]\ntwo:\n  ret void\nother:\n  unreachable",
    "0@5 switch -> void | int32 local a | int32 integer 2 | int32 integer -1 | int32 integer 0 to other,two,other,two; two@12 ret -> void; other@14 unreachable -> void",
  ],
  [
    "a switch on one line",
    "  switch i1 %c, label %x [ i1 true, label %y i1 false, label %x ], !dbg !9\nx:\n  ret void",
    "0@5 switch -> void | int1 local c | int1 integer 1 | int1 integer 0 to x,y,x !dbg=9; x@7 ret -> void",
  ],
  [
    "a switch with no case",
    "  switch i32 %a, label %x [\n  ]\nx:\n  ret void",
    "0@5 switch -> void | int32 local a to x; x@8 ret -> void",
  ],
  [
    "a phi of several",
    'x:\n  %r = phi i64 [ %x, %"a b" ], [ -4, %7 ], [ undef, %x ], !dbg !9\n  br label %x',
    "x@6 %r = phi -> int64 | int64 local x | int64 integer -4 | int64 undef to a b,7,x !dbg=9 / br -> void to x",
  ],
  ["a block without an end", "  store i8 0, ptr %p", "m.ll:7: UNSUPPORTED block `0`, which nothing ends"],
  [
    "a block without an end before another",
    "  store i8 0, ptr %p\nx:\n  ret void",
    "m.ll:7: UNSUPPORTED block `0`, which nothing ends before `x`",
  ],
  ["an empty block", "x:\ny:\n  ret void", "m.ll:7: UNSUPPORTED block `x`, which nothing ends before `y`"],
  ["an empty block at the end", "  ret void\nx:", "m.ll:8: UNSUPPORTED block `x`, which nothing ends"],
  ["no block", "", "m.ll:7: UNSUPPORTED block `0`, which nothing ends"],
  ["text after an end", "  ret void\n  ret void", "m.ll:7: UNSUPPORTED `ret` after the end of block `0`"],
  [
    "a record after an end",
    "  ret void\n  #dbg_value(i32 %a, !6, !DIExpression(), !9)",
    "m.ll:7: UNSUPPORTED `#dbg_value` after the end of block `0`",
  ],
  [
    "a switch case of a second line",
    "  switch i32 %a, label %x [\n    i32 1, label %y nope\n  ]",
    "m.ll:7: UNSUPPORTED type `nope`",
  ],
  [
    "a flag in a later block",
    "  br label %x\nx:\n  %r = add nuw foo i32 %a, 1\n  ret void",
    "m.ll:8: UNSUPPORTED flag `foo` on `add`",
  ],
]

/** The blocks of a body, or the refusal. */
const bodyShowBlocks = (lines: string): string => {
  const r = bodyOf(lines)
  if (r.isErr()) {
    return r.error
  }
  return r.value.blocks
    .map((block): string => {
      const insts = block.insts.map((inst) => bodyShowInst(inst)).join(" / ")
      return `${block.label}@${block.line} ${insts}`
    })
    .join("; ")
}

/**
 * Debug statements, and what is read of them: `address|value name value arg
 * line`, then the names of the six parameters.
 */
const bodyDebugs = (): string[][] => [
  [
    "a record of a value",
    "  #dbg_value(i32 %a, !6, !DIExpression(), !9)",
    "value first int32 local a 1 6 = first||||| or |||||",
  ],
  [
    "a record of an address",
    "  #dbg_declare(i32 %a, !6, !DIExpression(), !9)",
    "address first int32 local a 1 6 = first||||| or first|||||",
  ],
  [
    "an intrinsic's value",
    "  call void @llvm.dbg.value(metadata i32 %a, metadata !6, metadata !DIExpression()), !dbg !9",
    "value first int32 local a 1 6 = first||||| or |||||",
  ],
  [
    "an intrinsic's address",
    "  tail call void @llvm.dbg.declare(metadata i32 %a, metadata !6, metadata !DIExpression()) #0, !dbg !9",
    "address first int32 local a 1 6 = first||||| or first|||||",
  ],
  [
    "a part of a variable",
    "  #dbg_value(i32 %a, !6, !DIExpression(DW_OP_LLVM_fragment, 0, 32), !9)",
    "value first int32 local a 1 6 part = first||||| or |||||",
  ],
  [
    "a variable worked out from a value",
    "  #dbg_value(i32 %a, !6, !DIExpression(DW_OP_plus_uconst, 1, DW_OP_stack_value), !9)",
    "value first nothing 1 6 = ||||| or |||||",
  ],
  [
    "a part worked out from a value",
    "  #dbg_value(i32 %a, !6, !DIExpression(DW_OP_deref, DW_OP_LLVM_fragment, 0, 32), !9)",
    "value first nothing 1 6 = ||||| or |||||",
  ],
  [
    "several values",
    "  #dbg_value(!DIArgList(i32 %a, i32 %b), !6, !DIExpression(), !9)",
    "value first nothing 1 6 = ||||| or |||||",
  ],
  ["no value", "  #dbg_declare(!{}, !6, !DIExpression(), !9)", "address first nothing 1 6 = ||||| or |||||"],
  ["a constant", "  #dbg_value(i32 7, !6, !DIExpression(), !9)", "value first int32 integer 7 1 6 = ||||| or |||||"],
  [
    "a parameter of an inlined function",
    "  #dbg_value(i32 %a, !8, !DIExpression(), !9)",
    "value inlined int32 local a 0 6 = ||||| or |||||",
  ],
  [
    "a local variable",
    "  #dbg_value(i32 %a, !10, !DIExpression(), !9)",
    "value local int32 local a 0 6 = ||||| or |||||",
  ],
  [
    "the first name stays",
    "  #dbg_declare(i32 %a, !6, !DIExpression(), !9)\n  #dbg_declare(i32 %a, !7, !DIExpression(), !9)",
    "address first int32 local a 1 6; address second int32 local a 2 7 = first||||| or first|||||",
  ],
  [
    "a parameter saved in memory",
    "  %m = alloca i32\n  store i32 %a, ptr %m\n  #dbg_declare(ptr %m, !6, !DIExpression(), !9)",
    "address first ptr local m 1 8 = first||||| or first|||||",
  ],
  [
    "one saved in a local variable's memory",
    "  %m = alloca i32\n  store i32 %a, ptr %m\n  #dbg_declare(ptr %m, !10, !DIExpression(), !9)",
    "address local ptr local m 0 8 = ||||| or |||||",
  ],
  [
    "one widened first",
    "  %m = alloca i8\n  %w = zext i32 %a to i64\n  store i8 %w, ptr %m\n  #dbg_declare(ptr %m, !6, !DIExpression(), !9)",
    "address first ptr local m 1 9 = first||||| or first|||||",
  ],
  [
    "two saved in the parts of one",
    "  %m = alloca { ptr, i64 }\n  store i32 %a, ptr %m\n  %n = getelementptr i8, ptr %m, i64 8\n  store i32 %b, ptr %n\n  #dbg_declare(ptr %m, !6, !DIExpression(), !9)",
    "address first ptr local m 1 10 = first||||| or first|first||||",
  ],
  [
    "one saved through a cast",
    "  %m = alloca i64\n  %n = bitcast i64* %m to i32*\n  store i32 %a, i32* %n\n  #dbg_declare(i64* %m, !6, !DIExpression(), !9)",
    "address first to(int64) local m 1 9 = first||||| or first|||||",
  ],
  [
    "a constant named as a parameter is",
    "  #dbg_value(ptr @a, !6, !DIExpression(), !9)",
    "value first ptr global a 1 6 = ||||| or |||||",
  ],
  [
    "a constant saved in a parameter's memory",
    "  %m = alloca i32\n  store ptr @a, ptr %m\n  #dbg_declare(ptr %m, !6, !DIExpression(), !9)",
    "address first ptr local m 1 8 = ||||| or |||||",
  ],
  [
    "one saved in a global variable named as the memory is",
    "  %m = alloca i32\n  store i32 %a, ptr @m\n  #dbg_declare(ptr %m, !6, !DIExpression(), !9)",
    "address first ptr local m 1 8 = ||||| or |||||",
  ],
  [
    "a parameter that is the memory, not what it holds",
    "  %m = alloca i32\n  store i32 %a, ptr %m\n  #dbg_value(ptr %m, !6, !DIExpression(), !9)",
    "value first ptr local m 1 8 = ||||| or |||||",
  ],
  [
    "memory that an inlined function's parameter has too",
    "  %m = alloca i32\n  store i32 %a, ptr %m\n  #dbg_declare(ptr %m, !6, !DIExpression(), !9)\n  #dbg_declare(ptr %m, !8, !DIExpression(), !9)",
    "address first ptr local m 1 8; address inlined ptr local m 0 9 = first||||| or first|||||",
  ],
  [
    "two swapped",
    "  #dbg_declare(i32 %b, !6, !DIExpression(), !9)\n  #dbg_declare(i32 %a, !7, !DIExpression(), !9)",
    "address first int32 local b 1 6; address second int32 local a 2 7 = ||||| or |||||",
  ],
  [
    "two swapped after each was itself",
    "  #dbg_declare(i32 %a, !6, !DIExpression(), !9)\n  #dbg_declare(i32 %b, !7, !DIExpression(), !9)\n  #dbg_declare(i32 %b, !6, !DIExpression(), !9)\n  #dbg_declare(i32 %a, !7, !DIExpression(), !9)",
    "address first int32 local a 1 6; address second int32 local b 2 7; address first int32 local b 1 8; address second int32 local a 2 9 = first|second|||| or first|second||||",
  ],
  [
    "a slice's two parts, and the next one",
    "  #dbg_declare(i64 %x, !7, !DIExpression(), !9)\n  #dbg_declare(i32 %a, !6, !DIExpression(DW_OP_LLVM_fragment, 0, 64), !9)\n  #dbg_declare(i32 %b, !6, !DIExpression(DW_OP_LLVM_fragment, 64, 64), !9)",
    "address second int64 local x 2 6; address first int32 local a 1 7 part; address first int32 local b 1 8 part = first||||| or first|first|second|||",
  ],
  [
    "a whole one that two hold",
    "  #dbg_declare(i32 %a, !6, !DIExpression(), !9)\n  #dbg_declare(i32 %b, !6, !DIExpression(), !9)",
    "address first int32 local a 1 6; address first int32 local b 1 7 = first||||| or first|||||",
  ],
  [
    "two slices swapped after each was itself",
    "  #dbg_declare(i32 %a, !6, !DIExpression(DW_OP_LLVM_fragment, 0, 32), !9)\n  #dbg_declare(i32 %b, !6, !DIExpression(DW_OP_LLVM_fragment, 32, 32), !9)\n  #dbg_declare(i32 %b, !7, !DIExpression(DW_OP_LLVM_fragment, 32, 32), !9)",
    "address first int32 local a 1 6 part; address first int32 local b 1 7 part; address second int32 local b 2 8 part = first|second|||| or first|||||",
  ],
  [
    "one out of order, and one after it that fits",
    "  #dbg_declare(i32 %a, !7, !DIExpression(), !9)\n  #dbg_declare(i32 %b, !7, !DIExpression(), !9)",
    "address second int32 local a 2 6; address second int32 local b 2 7 = |second|||| or |||||",
  ],
  [
    "one that nothing is said of, and the next",
    "  #dbg_declare(i32 %b, !7, !DIExpression(), !9)",
    "address second int32 local b 2 6 = |second|||| or |||||",
  ],
  [
    "a second part without the first",
    "  #dbg_declare(i32 %b, !6, !DIExpression(DW_OP_LLVM_fragment, 64, 64), !9)",
    "address first int32 local b 1 6 part = ||||| or |||||",
  ],
  [
    "one after another that nothing is said of",
    "  #dbg_declare(i32 %a, !6, !DIExpression(), !9)\n  #dbg_declare(i32 %b, !7, !DIExpression(), !9)\n  #dbg_declare(i1 %c, !12, !DIExpression(), !9)",
    "address first int32 local a 1 6; address second int32 local b 2 7; address fourth int1 local c 4 8 = first|second||fourth|| or first|second||||",
  ],
  [
    "three in order",
    "  #dbg_declare(i32 %a, !6, !DIExpression(), !9)\n  #dbg_declare(i32 %b, !7, !DIExpression(), !9)\n  #dbg_declare(i64 %x, !11, !DIExpression(), !9)",
    "address first int32 local a 1 6; address second int32 local b 2 7; address third int64 local x 3 8 = first|second|third||| or first|second|third|||",
  ],
  [
    "the next one before a part of the last",
    "  #dbg_declare(i32 %a, !6, !DIExpression(), !9)\n  #dbg_declare(i32 %b, !6, !DIExpression(DW_OP_LLVM_fragment, 0, 8), !9)\n  #dbg_declare(i32 %b, !7, !DIExpression(), !9)\n  #dbg_declare(i64 %x, !11, !DIExpression(), !9)",
    "address first int32 local a 1 6; address first int32 local b 1 7 part; address second int32 local b 2 8; address third int64 local x 3 9 = first|second|third||| or first|||||",
  ],
  [
    "a record of an assignment",
    "  #dbg_assign(i32 %a, !6, !DIExpression(), !9, ptr %p, !DIExpression(), !9)",
    "value first int32 local a 1 6 = first||||| or |||||",
  ],
  [
    "an intrinsic's assignment",
    "  call void @llvm.dbg.assign(metadata i32 %a, metadata !6, metadata !DIExpression(), metadata !9, metadata ptr %p, metadata !DIExpression()), !dbg !9",
    "value first int32 local a 1 6 = first||||| or |||||",
  ],
  [
    "a record of a later one",
    "  #dbg_declare(ptr %p, !13, !DIExpression(), !9)",
    "address fifth ptr local p 5 6 = ||||fifth| or |||||",
  ],
  [
    "its own variable, in a copy of it that is inlined",
    "  #dbg_value(i32 %a, !6, !DIExpression(), !14)",
    "value first int32 local a 0 6 = ||||| or |||||",
  ],
  [
    "one inlined at the module's first node",
    "  #dbg_value(i32 %a, !6, !DIExpression(), !15)",
    "value first int32 local a 0 6 = ||||| or |||||",
  ],
  [
    "an assignment in such a copy",
    "  #dbg_assign(i32 %a, !6, !DIExpression(), !9, ptr %p, !DIExpression(), !14)",
    "value first int32 local a 0 6 = ||||| or |||||",
  ],
  [
    "an intrinsic's value in such a copy",
    "  call void @llvm.dbg.value(metadata i32 %a, metadata !6, metadata !DIExpression()), !dbg !14",
    "value first int32 local a 0 6 = ||||| or |||||",
  ],
  [
    "an intrinsic's assignment in such a copy",
    "  call void @llvm.dbg.assign(metadata i32 %a, metadata !6, metadata !DIExpression(), metadata !9, metadata ptr %p, metadata !DIExpression()), !dbg !14",
    "value first int32 local a 0 6 = ||||| or |||||",
  ],
  [
    "an intrinsic's label in such a copy, after a value",
    "  #dbg_value(i32 %a, !6, !DIExpression(), !9)\n  call void @llvm.dbg.label(metadata !5), !dbg !14",
    "value first int32 local a 1 6 = first||||| or |||||",
  ],
  [
    "another attachment to an intrinsic",
    "  call void @llvm.dbg.value(metadata i32 %a, metadata !6, metadata !DIExpression()), !dbg !9, !tbaa !14",
    "value first int32 local a 1 6 = first||||| or |||||",
  ],
  ["a node", "  #dbg_value(!0, !6, !DIExpression(), !9)", "value first nothing 1 6 = ||||| or |||||"],
  [
    "an intrinsic's node",
    "  call void @llvm.dbg.value(metadata !5, metadata !6, metadata !DIExpression()), !dbg !9",
    "value first nothing 1 6 = ||||| or |||||",
  ],
  [
    "a part of one further on than the next",
    "  #dbg_declare(i32 %a, !6, !DIExpression(), !9)\n  #dbg_declare(i32 %b, !11, !DIExpression(DW_OP_LLVM_fragment, 0, 32), !9)",
    "address first int32 local a 1 6; address third int32 local b 3 7 part = first||||| or first|||||",
  ],
  [
    "a constant saved after an unnamed value is widened",
    "  %s = alloca i64\n  #dbg_declare(ptr %s, !6, !DIExpression(), !9)\n  %1 = zext i32 %a to i64\n  store i64 1, ptr %s",
    "address first ptr local s 1 7 = ||||| or |||||",
  ],
  [
    "two saved through a cast of a part",
    "  %s = alloca i64\n  #dbg_declare(ptr %s, !6, !DIExpression(DW_OP_LLVM_fragment, 0, 64), !9)\n  %c = bitcast ptr %s to ptr\n  store i32 %a, ptr %c\n  store i32 %b, ptr %c",
    "address first ptr local s 1 7 part = first||||| or first|first||||",
  ],
  [
    "two saved in one, the second through a cast",
    "  %s = alloca i64\n  #dbg_declare(ptr %s, !6, !DIExpression(), !9)\n  %c = bitcast ptr %s to ptr\n  store i32 %a, ptr %s\n  store i32 %b, ptr %c",
    "address first ptr local s 1 7 = first||||| or first|||||",
  ],
  [
    "a global variable, and memory named as it is",
    "  #dbg_declare(ptr @g, !6, !DIExpression(), !9)\n  %g = alloca i32\n  store i32 %a, ptr %g",
    "address first ptr global g 1 6 = ||||| or |||||",
  ],
  ["a label", "  #dbg_label(!5, !9)", " = ||||| or |||||"],
  ["an intrinsic's label", "  call void @llvm.dbg.label(metadata !5), !dbg !9", " = ||||| or |||||"],
  [
    "one saved past the entry",
    "  %m = alloca i32\n  #dbg_declare(ptr %m, !6, !DIExpression(), !9)\n  br label %x\nx:\n  store i32 %a, ptr %m",
    "address first ptr local m 1 7 = ||||| or |||||",
  ],
  [
    "a part of one before the last, which is saved later",
    "  %m = alloca { i64, i64 }\n  #dbg_declare(ptr %m, !6, !DIExpression(), !9)\n  store i32 %a, ptr %m\n  #dbg_declare(i32 %b, !7, !DIExpression(), !9)\n  #dbg_declare(i64 %x, !11, !DIExpression(), !9)\n  %n = getelementptr i8, ptr %m, i64 8\n  store i64 %x, ptr %n",
    "address first ptr local m 1 7; address second int32 local b 2 9; address third int64 local x 3 10 = first|second|third||| or first|second|third|||",
  ],
]

/** The debug statements of a body and its parameters' names, or the refusal. */
const bodyShowDebug = (lines: string): string => {
  const text = `${HEAD}${lines}\n  ret void`
  const r = bodyFrom(`${text}${bodyTail(SCALARS, "!16")}`)
  if (r.isErr()) {
    return r.error
  }
  const debug = r.value.debug.map((d): string => {
    const value = d.value
    const shown = value !== null ? bodyShowValue(value) : "nothing"
    return `${d.address ? "address" : "value"} ${d.name} ${shown} ${d.arg} ${d.line}${d.part ? " part" : ""}`
  })
  const ordered = bodyFrom(`${text}${bodyTail("!30", "!16")}`).expect("the body")
  return `${debug.join("; ")} = ${r.value.params.join("|")} or ${ordered.params.join("|")}`
}

/**
 * Functions whose `%a` is saved in the source's first parameter and whose `%b`
 * once had the value of its second: what is tried, the linkage, the types, the
 * compile unit, and the names. Both are named where each parameter is one of
 * the source's, and only the first where its order is all there is to go by.
 */
const bodySources = (): string[][] => [
  ["numbers", "", "!20, !20, !20, !20, !20, !20", "!16", "first|second||||"],
  ["optimised numbers", "", "!20, !20, !20, !20, !20, !20", "!17", "first|second||||"],
  ["numbers of a local function", "internal ", "!20, !20, !20, !20, !20, !20", "!16", "first|second||||"],
  ["optimised numbers of a local function", "internal ", "!20, !20, !20, !20, !20, !20", "!17", "|||||"],
  ["optimised numbers of a private function", "private ", "!20, !20, !20, !20, !20, !20", "!17", "|||||"],
  ["optimised numbers of a weak function", "weak ", "!20, !20, !20, !20, !20, !20", "!17", "first|second||||"],
  ["numbers of a local function of no compile unit", "internal ", "!20, !20, !20, !20, !20, !20", "!99", "|||||"],
  ["one type too few", "", "!20, !20, !20, !20, !20", "!16", "first|||||"],
  ["one type too many", "", "!20, !20, !20, !20, !20, !20, !20", "!16", "first|||||"],
  ["one type too few, optimised", "", "!20, !20, !20, !20, !20", "!17", "|||||"],
  ["one type too many, optimised", "", "!20, !20, !20, !20, !20, !20, !20", "!17", "|||||"],
  ["pointers and enumerations, optimised", "", "!21, !22, !21, !22, !21, !22", "!17", "first|second||||"],
  ["renamed and qualified numbers, optimised", "", "!23, !24, !25, !26, !27, !20", "!17", "first|second||||"],
  ["a struct, optimised", "", "!20, !20, !20, !20, !20, !30", "!17", "|||||"],
  ["an empty struct, optimised", "", "!20, !20, !20, !20, !20, !31", "!17", "|||||"],
  ["a number of no size, optimised", "", "!20, !20, !20, !20, !20, !32", "!17", "|||||"],
  ["a renamed struct, optimised", "", "!20, !20, !20, !20, !20, !33", "!17", "|||||"],
  ["a type that is itself, optimised", "", "!20, !20, !20, !20, !20, !34", "!17", "|||||"],
  ["an enumeration of no size, optimised", "", "!20, !20, !20, !20, !20, !35", "!17", "|||||"],
  ["an array, optimised", "", "!20, !20, !20, !20, !20, !36", "!17", "|||||"],
  ["a pointer to a member, optimised", "", "!20, !20, !20, !20, !20, !37", "!17", "|||||"],
  ["a type that is not there, optimised", "", "!20, !20, !20, !20, !20, !99", "!17", "|||||"],
  ["more than are named, optimised", "", "!20, !20, !20, !20, !20, null", "!17", "|||||"],
  ["a struct before the others, optimised", "", "!30, !20, !20, !20, !20, !20", "!17", "|||||"],
  ["a struct", "", "!30, !20, !20, !20, !20, !20", "!16", "first|||||"],
]

const bodyNamed = (linkage: string, types: string, unit: string, cc: string = ""): string => {
  const at = HEAD.indexOf("void @f")
  const head = `${HEAD.substring(0, at)}${linkage}${HEAD.substring(at)}`
  const saved = "  %m = alloca i32\n  store i32 %a, ptr %m\n  #dbg_declare(ptr %m, !6, !DIExpression(), !9)\n"
  const lines = `${saved}  #dbg_value(i32 %b, !7, !DIExpression(), !9)\n  ret void`
  return bodyFrom(`${head}${lines}${bodyTail(types, unit, cc)}`)
    .expect("the body")
    .params.join("|")
}

/** The parameters' names of a function that returns through its first one. */
const bodyThroughSret = (types: string, unit: string): string => {
  const head = "define void @f(ptr sret(i64) %out, i32 %a) !dbg !1 {\n"
  const debug = "  #dbg_declare(ptr %out, !6, !DIExpression(), !9)\n  #dbg_declare(i32 %a, !6, !DIExpression(), !9)\n"
  const m = irTextRead("m.ll", `${head}${debug}  ret void${bodyTail(types, unit)}`).expect("the module")
  return irBodyRead(m, m.functions[0]).expect("the body").params.join("|")
}

/** The label LLVM would give the entry of a function with these parameters. */
const bodyEntry = (params: string): string => {
  const m = irTextRead("m.ll", `define void @f(${params}) {\n  ret void\n}\n`)
  if (m.isErr()) {
    return m.error
  }
  const r = irBodyRead(m.value, m.value.functions[0])
  return r.isErr() ? r.error : r.value.blocks[0].label
}

export const main = (): i32 => {
  const t = new Suite("prove/ir/textbody")
  for (const row of bodyInsts()) {
    t.eqStr(row[0], bodyFirst(`  ${row[0]}\n  ret void`), row[1])
  }
  for (const name of bodyIntrinsics()) {
    const call = bodyFirst(`  call void @llvm.${name}.i32(i32 1)\n  ret void`)
    t.eqStr(
      `the intrinsic ${name}`,
      call,
      `call -> void @ptr global llvm.${name}.i32 is llvm.${name} | int32 integer 1 []`,
    )
  }
  t.eqStr(
    "where a promise not to alias starts",
    bodyFirst("  tail call void @llvm.experimental.noalias.scope.decl(metadata !4), !dbg !9\n  ret void"),
    "ret -> void",
  )
  for (const row of bodyEnds()) {
    t.eqStr(row[0], bodyFirst(`  ${row[0]}`), row[1])
  }
  for (const row of bodyRefused()) {
    // A node that is there and unfit is refused on its own line.
    const want = row[1].startsWith("m.ll:") ? row[1] : `m.ll:7: UNSUPPORTED ${row[1]}`
    t.eqStr(row[0], bodyFirst(`  store i8 0, ptr %p\n  ${row[0]}\n  ret void`), want)
  }
  for (const row of bodyBlocks()) {
    t.eqStr(row[0], bodyShowBlocks(row[1]), row[2])
  }
  for (const row of bodyDebugs()) {
    t.eqStr(row[0], bodyShowDebug(row[1]), row[2])
  }
  t.eqStr("where a result goes is no parameter of the source", bodyThroughSret("!20", "!16"), "|first")
  t.eqStr("nor in optimised code", bodyThroughSret("!20", "!17"), "|first")
  t.eqStr("nor is it beside a struct", bodyThroughSret("!30", "!16"), "|first")
  const untyped = `${TAIL}!1 = distinct !DISubprogram(name: "f", unit: !17)\n`
  const typeless = bodyFrom(`${HEAD}  #dbg_value(i32 %a, !6, !DIExpression(), !9)\n  ret void${untyped}`)
  t.eqStr("an optimised function of no type", typeless.expect("the body").params.join("|"), "|||||")
  for (const row of bodySources()) {
    t.eqStr(row[0], bodyNamed(row[1], row[2], row[3]), row[4])
  }
  const cut = "cc: DW_CC_nocall, "
  t.eqStr("numbers, where LLVM removed a parameter", bodyNamed("internal ", SCALARS, "!16", cut), "|||||")
  t.eqStr("a struct, where LLVM removed a parameter", bodyNamed("internal ", `!30, ${SCALARS}`, "!16", cut), "|||||")
  t.eqStr("another convention", bodyNamed("internal ", SCALARS, "!16", "cc: DW_CC_normal, "), "first|second||||")
  t.eqStr("the entry after no parameter", bodyEntry(""), "0")
  t.eqStr("the entry after numbered ones", bodyEntry("i32 %0, i32 %1, ptr %2"), "3")
  t.eqStr("the entry after named ones", bodyEntry("i32 %a, i32 %0"), "1")
  const m = irTextRead("m.ll", "\ndeclare void @g(i32)\n").expect("the module")
  const g = irBodyRead(m, m.functions[0])
  t.eqStr(
    "a function of another module",
    g.isErr() ? g.error : "",
    "m.ll:2: UNSUPPORTED function `@g`, which has no body here",
  )
  return t.done()
}
