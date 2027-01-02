; ModuleID = 'ops.ts'
source_filename = "ops.ts"

%struct.nish_array = type { i64, i64, i8* }

@.str.0 = private unnamed_addr constant { i64, [7 x i8] } { i64 6, [7 x i8] c"hello \00" }, align 8
@.str.1 = private unnamed_addr constant { i64, [2 x i8] } { i64 1, [2 x i8] c"x\00" }, align 8

declare void @llvm.dbg.value(metadata, metadata, metadata)
declare void @llvm.dbg.declare(metadata, metadata, metadata)
declare void @nish_free_arena() #2
declare noundef i64 @nish_arena_mark() #2
declare void @nish_arena_release(i64 noundef) #2
declare noundef nonnull align 8 i8* @nish_arena_keep(i64 noundef, i8* noundef nonnull align 8) #2
declare noalias noundef nonnull align 8 i8* @nish_str_concat(i8* noundef nonnull readonly align 8 nocapture, i8* noundef nonnull readonly align 8 nocapture) #0
declare extern_weak void @nish_panic_overflow(i32 noundef) #4
declare { i32, i1 } @llvm.sadd.with.overflow.i32(i32, i32) #1
declare { i32, i1 } @llvm.ssub.with.overflow.i32(i32, i32) #1
declare { i32, i1 } @llvm.smul.with.overflow.i32(i32, i32) #1

define noundef i32 @signedOps(i32 noundef %a, i32 noundef %b) #0 !dbg !7 {
entry:
  %sum.addr = alloca i32, align 4
  call void @llvm.dbg.value(metadata i32 %a, metadata !9, metadata !DIExpression()), !dbg !8
  call void @llvm.dbg.value(metadata i32 %b, metadata !10, metadata !DIExpression()), !dbg !8
  %0 = icmp sgt i32 %b, 0, !dbg !12
  br i1 %0, label %cond.true, label %cond.false, !dbg !12

cond.true:
  %1 = sdiv i32 %a, %b, !dbg !14
  %2 = srem i32 %a, %b, !dbg !17
  %3 = call { i32, i1 } @llvm.sadd.with.overflow.i32(i32 %1, i32 %2), !dbg !14
  %4 = extractvalue { i32, i1 } %3, 0, !dbg !14
  %5 = extractvalue { i32, i1 } %3, 1, !dbg !14
  br i1 %5, label %ovf.fail, label %ovf.ok, !dbg !14

ovf.ok:
  br label %cond.end, !dbg !12

cond.false:
  %6 = call { i32, i1 } @llvm.smul.with.overflow.i32(i32 %b, i32 3), !dbg !20
  %7 = extractvalue { i32, i1 } %6, 0, !dbg !20
  %8 = extractvalue { i32, i1 } %6, 1, !dbg !20
  br i1 %8, label %ovf.fail.1, label %ovf.ok.1, !dbg !20

ovf.ok.1:
  %9 = call { i32, i1 } @llvm.ssub.with.overflow.i32(i32 %a, i32 %7), !dbg !19
  %10 = extractvalue { i32, i1 } %9, 0, !dbg !19
  %11 = extractvalue { i32, i1 } %9, 1, !dbg !19
  br i1 %11, label %ovf.fail.2, label %ovf.ok.2, !dbg !19

ovf.ok.2:
  br label %cond.end, !dbg !12

cond.end:
  %12 = phi i32 [ %4, %ovf.ok ], [ %10, %ovf.ok.2 ], !dbg !12
  store i32 %12, i32* %sum.addr, align 4, !dbg !11
  call void @llvm.dbg.declare(metadata i32* %sum.addr, metadata !22, metadata !DIExpression()), !dbg !11
  %13 = load i32, i32* %sum.addr, align 4, !dbg !26
  %14 = shl i32 %13, 3, !dbg !26
  %15 = ashr i32 %a, 3, !dbg !28
  %16 = xor i32 %14, %15, !dbg !25
  %17 = xor i32 %b, -1, !dbg !29
  %18 = xor i32 %16, %17, !dbg !25
  %19 = call { i32, i1 } @llvm.sadd.with.overflow.i32(i32 %18, i32 1), !dbg !24
  %20 = extractvalue { i32, i1 } %19, 0, !dbg !24
  %21 = extractvalue { i32, i1 } %19, 1, !dbg !24
  br i1 %21, label %ovf.fail.3, label %ovf.ok.3, !dbg !24

ovf.ok.3:
  ret i32 %20, !dbg !23

ovf.fail:
  call void @nish_panic_overflow(i32 0), !dbg !14
  unreachable

ovf.fail.1:
  call void @nish_panic_overflow(i32 2), !dbg !20
  unreachable

ovf.fail.2:
  call void @nish_panic_overflow(i32 1), !dbg !19
  unreachable

ovf.fail.3:
  call void @nish_panic_overflow(i32 0), !dbg !24
  unreachable
}

define noundef i64 @unsignedOps(i64 noundef %a, i64 noundef %b) #1 !dbg !35 {
entry:
  %sum.addr = alloca i64, align 8
  call void @llvm.dbg.value(metadata i64 %a, metadata !37, metadata !DIExpression()), !dbg !36
  call void @llvm.dbg.value(metadata i64 %b, metadata !38, metadata !DIExpression()), !dbg !36
  %0 = icmp ugt i64 %b, 0, !dbg !40
  br i1 %0, label %cond.true, label %cond.false, !dbg !40

cond.true:
  %1 = udiv i64 %a, %b, !dbg !42
  %2 = urem i64 %a, %b, !dbg !45
  %3 = add i64 %1, %2, !dbg !42
  br label %cond.end, !dbg !40

cond.false:
  br label %cond.end, !dbg !40

cond.end:
  %4 = phi i64 [ %3, %cond.true ], [ %a, %cond.false ], !dbg !40
  store i64 %4, i64* %sum.addr, align 8, !dbg !39
  call void @llvm.dbg.declare(metadata i64* %sum.addr, metadata !48, metadata !DIExpression()), !dbg !39
  %5 = load i64, i64* %sum.addr, align 8, !dbg !52
  %6 = shl i64 %5, 3, !dbg !52
  %7 = lshr i64 %a, 5, !dbg !54
  %8 = or i64 %6, %7, !dbg !51
  %9 = and i64 %8, %b, !dbg !50
  ret i64 %9, !dbg !49
}

define noundef i32 @wrapped(i32 noundef %a, i32 noundef %b) #1 !dbg !56 {
entry:
  call void @llvm.dbg.value(metadata i32 %a, metadata !58, metadata !DIExpression()), !dbg !57
  call void @llvm.dbg.value(metadata i32 %b, metadata !59, metadata !DIExpression()), !dbg !57
  %0 = mul i32 %a, 31, !dbg !61
  %1 = add i32 %0, %b, !dbg !60
  ret i32 %1, !dbg !57
}

define noundef i32 @widthOf(i32 noundef %width) #1 !dbg !72 {
entry:
  call void @llvm.dbg.value(metadata i32 %width, metadata !74, metadata !DIExpression()), !dbg !73
  switch i32 %width, label %sw.default [
    i32 2, label %sw.case
    i32 0, label %sw.case.1
  ], !dbg !75

sw.case:
  ret i32 4, !dbg !77

sw.case.1:
  ret i32 1, !dbg !79

sw.default:
  ret i32 2, !dbg !81
}

define noundef i32 @lengthOf(i32 noundef %first) #1 !dbg !85 {
entry:
  call void @llvm.dbg.value(metadata i32 %first, metadata !87, metadata !DIExpression()), !dbg !86
  %0 = ashr i32 %first, 6, !dbg !89
  switch i32 %0, label %sw.default [
    i32 2, label %sw.case
    i32 -1, label %sw.case.1
    i32 0, label %sw.case.2
    i32 3, label %sw.case.3
  ], !dbg !88

sw.case:
  ret i32 4, !dbg !90

sw.case.1:
  ret i32 9, !dbg !92

sw.case.2:
  ret i32 1, !dbg !94

sw.case.3:
  ret i32 8, !dbg !96

sw.default:
  ret i32 2, !dbg !98
}

define noundef zeroext i1 @put(%struct.nish_array* noundef nonnull align 8 dereferenceable(24) nocapture %buf, i32 noundef %at, i64 noundef %v) #2 !dbg !112 {
entry:
  call void @llvm.dbg.value(metadata %struct.nish_array* %buf, metadata !114, metadata !DIExpression()), !dbg !113
  call void @llvm.dbg.value(metadata i32 %at, metadata !115, metadata !DIExpression()), !dbg !113
  call void @llvm.dbg.value(metadata i64 %v, metadata !116, metadata !DIExpression()), !dbg !113
  %0 = icmp sge i32 %at, 0, !dbg !118
  br i1 %0, label %land.rhs, label %land.end, !dbg !118

land.rhs:
  %1 = getelementptr inbounds %struct.nish_array, %struct.nish_array* %buf, i64 0, i32 0, !dbg !121
  %2 = load i64, i64* %1, align 8, !alias.scope !125, !noalias !126, !tbaa !132, !dbg !121
  %3 = trunc i64 %2 to i32, !dbg !121
  %4 = icmp slt i32 %at, %3, !dbg !120
  br label %land.end, !dbg !118

land.end:
  %5 = phi i1 [ false, %entry ], [ %4, %land.rhs ], !dbg !118
  br i1 %5, label %if.then, label %if.end, !dbg !117

if.then:
  %6 = sext i32 %at to i64, !dbg !134
  %7 = and i64 %v, 255, !dbg !137
  %8 = trunc i64 %7 to i8, !dbg !136
  %9 = getelementptr inbounds %struct.nish_array, %struct.nish_array* %buf, i64 0, i32 2, !dbg !134
  %10 = load i8*, i8** %9, align 8, !alias.scope !125, !noalias !126, !tbaa !139, !dbg !134
  %11 = bitcast i8* %10 to i8*, !dbg !134
  %12 = getelementptr inbounds i8, i8* %11, i64 %6, !dbg !134
  store i8 %8, i8* %12, align 1, !alias.scope !126, !noalias !125, !tbaa !141, !dbg !134
  ret i1 true, !dbg !142

if.end:
  ret i1 false, !dbg !144
}

define noundef i32 @sum(%struct.nish_array* noundef nonnull align 8 dereferenceable(24) readonly nocapture %buf) #3 !dbg !154 {
entry:
  %total.addr = alloca i32, align 4
  %b.addr = alloca i8, align 1
  %forof.idx = alloca i64, align 8
  call void @llvm.dbg.value(metadata %struct.nish_array* %buf, metadata !156, metadata !DIExpression()), !dbg !155
  store i32 0, i32* %total.addr, align 4, !dbg !157
  call void @llvm.dbg.declare(metadata i32* %total.addr, metadata !159, metadata !DIExpression()), !dbg !157
  call void @llvm.dbg.declare(metadata i8* %b.addr, metadata !161, metadata !DIExpression()), !dbg !160
  store i64 0, i64* %forof.idx, align 8, !dbg !160
  br label %forof.cond, !dbg !160

forof.cond:
  %0 = load i64, i64* %forof.idx, align 8, !dbg !160
  %1 = getelementptr inbounds %struct.nish_array, %struct.nish_array* %buf, i64 0, i32 0, !dbg !160
  %2 = load i64, i64* %1, align 8, !alias.scope !125, !noalias !126, !tbaa !132, !dbg !160
  %3 = icmp ult i64 %0, %2, !dbg !160
  br i1 %3, label %forof.body, label %forof.end, !dbg !160

forof.body:
  %4 = getelementptr inbounds %struct.nish_array, %struct.nish_array* %buf, i64 0, i32 2, !dbg !160
  %5 = load i8*, i8** %4, align 8, !alias.scope !125, !noalias !126, !tbaa !139, !dbg !160
  %6 = bitcast i8* %5 to i8*, !dbg !160
  %7 = getelementptr inbounds i8, i8* %6, i64 %0, !dbg !160
  %8 = load i8, i8* %7, align 1, !alias.scope !126, !noalias !125, !tbaa !141, !dbg !160
  store i8 %8, i8* %b.addr, align 1, !dbg !160
  %9 = load i32, i32* %total.addr, align 4, !dbg !166
  %10 = load i8, i8* %b.addr, align 1, !dbg !168
  %11 = zext i8 %10 to i32, !dbg !167
  %12 = add i32 %9, %11, !dbg !165
  store i32 %12, i32* %total.addr, align 4, !dbg !164
  br label %forof.inc, !dbg !160

forof.inc:
  %13 = load i64, i64* %forof.idx, align 8, !dbg !160
  %14 = add i64 %13, 1, !dbg !160
  store i64 %14, i64* %forof.idx, align 8, !dbg !160
  br label %forof.cond, !dbg !160

forof.end:
  %15 = load i32, i32* %total.addr, align 4, !dbg !170
  ret i32 %15, !dbg !169
}

define noundef nonnull align 8 i8* @greet(i8* noundef nonnull noalias readonly align 8 nocapture %name) #0 !dbg !175 {
entry:
  call void @llvm.dbg.value(metadata i8* %name, metadata !177, metadata !DIExpression()), !dbg !176
  %0 = call i8* @nish_str_concat(i8* bitcast ({ i64, [7 x i8] }* @.str.0 to i8*), i8* %name), !dbg !178
  ret i8* %0, !dbg !176
}

define noundef i32 @nish_main() #0 !dbg !182 {
entry:
  %arr.hdr = alloca %struct.nish_array, align 8
  %arr.data = alloca [3 x i8], align 8
  %arena.mark = call i64 @nish_arena_mark(), !dbg !183
  %0 = call i32 @signedOps(i32 1, i32 2), !dbg !184
  %1 = getelementptr inbounds %struct.nish_array, %struct.nish_array* %arr.hdr, i64 0, i32 0, !dbg !188
  store i64 3, i64* %1, align 8, !alias.scope !125, !noalias !126, !tbaa !132, !dbg !188
  %2 = getelementptr inbounds %struct.nish_array, %struct.nish_array* %arr.hdr, i64 0, i32 1, !dbg !188
  store i64 3, i64* %2, align 8, !alias.scope !125, !noalias !126, !tbaa !192, !dbg !188
  %3 = bitcast [3 x i8]* %arr.data to i8*, !dbg !188
  %4 = getelementptr inbounds %struct.nish_array, %struct.nish_array* %arr.hdr, i64 0, i32 2, !dbg !188
  store i8* %3, i8** %4, align 8, !alias.scope !125, !noalias !126, !tbaa !139, !dbg !188
  %5 = bitcast i8* %3 to i8*, !dbg !188
  %6 = getelementptr inbounds i8, i8* %5, i64 0, !dbg !188
  store i8 1, i8* %6, align 1, !alias.scope !126, !noalias !125, !tbaa !141, !dbg !188
  %7 = getelementptr inbounds i8, i8* %5, i64 1, !dbg !188
  store i8 2, i8* %7, align 1, !alias.scope !126, !noalias !125, !tbaa !141, !dbg !188
  %8 = getelementptr inbounds i8, i8* %5, i64 2, !dbg !188
  store i8 3, i8* %8, align 1, !alias.scope !126, !noalias !125, !tbaa !141, !dbg !188
  %9 = call i32 @sum(%struct.nish_array* %arr.hdr), !dbg !187
  %10 = call { i32, i1 } @llvm.sadd.with.overflow.i32(i32 %0, i32 %9), !dbg !184
  %11 = extractvalue { i32, i1 } %10, 0, !dbg !184
  %12 = extractvalue { i32, i1 } %10, 1, !dbg !184
  br i1 %12, label %ovf.fail, label %ovf.ok, !dbg !184

ovf.ok:
  %13 = call i64 @nish_arena_mark(), !dbg !193
  %14 = call i8* @greet(i8* bitcast ({ i64, [2 x i8] }* @.str.1 to i8*)), !dbg !193
  %15 = call i8* @nish_arena_keep(i64 %13, i8* %14), !dbg !193
  %16 = bitcast i8* %15 to i64*, !dbg !193
  %17 = load i64, i64* %16, align 8, !dbg !193
  %18 = trunc i64 %17 to i32, !dbg !193
  %19 = call { i32, i1 } @llvm.sadd.with.overflow.i32(i32 %11, i32 %18), !dbg !184
  %20 = extractvalue { i32, i1 } %19, 0, !dbg !184
  %21 = extractvalue { i32, i1 } %19, 1, !dbg !184
  br i1 %21, label %ovf.fail, label %ovf.ok.1, !dbg !184

ovf.ok.1:
  call void @nish_arena_release(i64 %arena.mark), !dbg !183
  ret i32 %20, !dbg !183

ovf.fail:
  call void @nish_panic_overflow(i32 0), !dbg !184
  unreachable
}

define noundef i32 @main(i32 noundef %argc, i8** noundef %argv) #0 !dbg !195 {
entry:
  %0 = call i32 @nish_main(), !dbg !196
  call void @nish_free_arena(), !dbg !196
  ret i32 %0, !dbg !196
}

attributes #0 = { nounwind "probe-stack"="inline-asm" }
attributes #1 = { nounwind willreturn readnone "probe-stack"="inline-asm" }
attributes #2 = { nounwind willreturn "probe-stack"="inline-asm" }
attributes #3 = { nounwind willreturn readonly "probe-stack"="inline-asm" }
attributes #4 = { nounwind noreturn cold "probe-stack"="inline-asm" }

!llvm.dbg.cu = !{!0}
!llvm.module.flags = !{!2, !3, !197, !198, !199, !200, !201}
!0 = distinct !DICompileUnit(language: DW_LANG_C99, file: !1, producer: "nish 0.72.0", isOptimized: false, runtimeVersion: 0, emissionKind: FullDebug)
!1 = !DIFile(filename: "ops.ts", directory: ".")
!2 = !{i32 7, !"Dwarf Version", i32 5}
!3 = !{i32 2, !"Debug Info Version", i32 3}
!4 = !DIBasicType(name: "int", size: 32, encoding: DW_ATE_signed)
!5 = !{!4, !4, !4}
!6 = !DISubroutineType(types: !5)
!7 = distinct !DISubprogram(name: "signedOps", linkageName: "signedOps", scope: !1, file: !1, line: 9, type: !6, scopeLine: 9, flags: DIFlagPrototyped, spFlags: DISPFlagDefinition, unit: !0)
!8 = !DILocation(line: 9, column: 1, scope: !7)
!9 = !DILocalVariable(name: "a", arg: 1, scope: !7, file: !1, line: 9, type: !4)
!10 = !DILocalVariable(name: "b", arg: 2, scope: !7, file: !1, line: 9, type: !4)
!11 = !DILocation(line: 10, column: 3, scope: !7)
!12 = !DILocation(line: 10, column: 15, scope: !7)
!13 = !DILocation(line: 10, column: 19, scope: !7)
!14 = !DILocation(line: 10, column: 23, scope: !7)
!15 = !DILocation(line: 10, column: 27, scope: !7)
!16 = !DILocation(line: 10, column: 31, scope: !7)
!17 = !DILocation(line: 10, column: 32, scope: !7)
!18 = !DILocation(line: 10, column: 36, scope: !7)
!19 = !DILocation(line: 10, column: 41, scope: !7)
!20 = !DILocation(line: 10, column: 45, scope: !7)
!21 = !DILocation(line: 10, column: 49, scope: !7)
!22 = !DILocalVariable(name: "sum", scope: !7, file: !1, line: 10, type: !4)
!23 = !DILocation(line: 11, column: 3, scope: !7)
!24 = !DILocation(line: 11, column: 10, scope: !7)
!25 = !DILocation(line: 11, column: 11, scope: !7)
!26 = !DILocation(line: 11, column: 12, scope: !7)
!27 = !DILocation(line: 11, column: 24, scope: !7)
!28 = !DILocation(line: 11, column: 25, scope: !7)
!29 = !DILocation(line: 11, column: 35, scope: !7)
!30 = !DILocation(line: 11, column: 36, scope: !7)
!31 = !DILocation(line: 11, column: 41, scope: !7)
!32 = !DIBasicType(name: "unsigned long", size: 64, encoding: DW_ATE_unsigned)
!33 = !{!32, !32, !32}
!34 = !DISubroutineType(types: !33)
!35 = distinct !DISubprogram(name: "unsignedOps", linkageName: "unsignedOps", scope: !1, file: !1, line: 14, type: !34, scopeLine: 14, flags: DIFlagPrototyped, spFlags: DISPFlagDefinition, unit: !0)
!36 = !DILocation(line: 14, column: 1, scope: !35)
!37 = !DILocalVariable(name: "a", arg: 1, scope: !35, file: !1, line: 14, type: !32)
!38 = !DILocalVariable(name: "b", arg: 2, scope: !35, file: !1, line: 14, type: !32)
!39 = !DILocation(line: 15, column: 3, scope: !35)
!40 = !DILocation(line: 15, column: 15, scope: !35)
!41 = !DILocation(line: 15, column: 19, scope: !35)
!42 = !DILocation(line: 15, column: 23, scope: !35)
!43 = !DILocation(line: 15, column: 27, scope: !35)
!44 = !DILocation(line: 15, column: 31, scope: !35)
!45 = !DILocation(line: 15, column: 32, scope: !35)
!46 = !DILocation(line: 15, column: 36, scope: !35)
!47 = !DILocation(line: 15, column: 41, scope: !35)
!48 = !DILocalVariable(name: "sum", scope: !35, file: !1, line: 15, type: !32)
!49 = !DILocation(line: 16, column: 3, scope: !35)
!50 = !DILocation(line: 16, column: 10, scope: !35)
!51 = !DILocation(line: 16, column: 11, scope: !35)
!52 = !DILocation(line: 16, column: 12, scope: !35)
!53 = !DILocation(line: 16, column: 24, scope: !35)
!54 = !DILocation(line: 16, column: 25, scope: !35)
!55 = !DILocation(line: 16, column: 36, scope: !35)
!56 = distinct !DISubprogram(name: "wrapped", linkageName: "wrapped", scope: !1, file: !1, line: 19, type: !6, scopeLine: 19, flags: DIFlagPrototyped, spFlags: DISPFlagDefinition, unit: !0)
!57 = !DILocation(line: 19, column: 1, scope: !56)
!58 = !DILocalVariable(name: "a", arg: 1, scope: !56, file: !1, line: 19, type: !4)
!59 = !DILocalVariable(name: "b", arg: 2, scope: !56, file: !1, line: 19, type: !4)
!60 = !DILocation(line: 19, column: 49, scope: !56)
!61 = !DILocation(line: 19, column: 61, scope: !56)
!62 = !DILocation(line: 19, column: 73, scope: !56)
!63 = !DILocation(line: 19, column: 76, scope: !56)
!64 = !DILocation(line: 19, column: 81, scope: !56)
!65 = !DIEnumerator(name: "One", value: 0)
!66 = !DIEnumerator(name: "Two", value: 1)
!67 = !DIEnumerator(name: "Four", value: 2)
!68 = !{!65, !66, !67}
!69 = !DICompositeType(tag: DW_TAG_enumeration_type, name: "Width", file: !1, line: 3, size: 32, align: 32, elements: !68, baseType: !4)
!70 = !{!4, !69}
!71 = !DISubroutineType(types: !70)
!72 = distinct !DISubprogram(name: "widthOf", linkageName: "widthOf", scope: !1, file: !1, line: 22, type: !71, scopeLine: 22, flags: DIFlagPrototyped, spFlags: DISPFlagDefinition, unit: !0)
!73 = !DILocation(line: 22, column: 1, scope: !72)
!74 = !DILocalVariable(name: "width", arg: 1, scope: !72, file: !1, line: 22, type: !69)
!75 = !DILocation(line: 23, column: 3, scope: !72)
!76 = !DILocation(line: 23, column: 11, scope: !72)
!77 = !DILocation(line: 25, column: 7, scope: !72)
!78 = !DILocation(line: 25, column: 14, scope: !72)
!79 = !DILocation(line: 27, column: 7, scope: !72)
!80 = !DILocation(line: 27, column: 14, scope: !72)
!81 = !DILocation(line: 29, column: 7, scope: !72)
!82 = !DILocation(line: 29, column: 14, scope: !72)
!83 = !{!4, !4}
!84 = !DISubroutineType(types: !83)
!85 = distinct !DISubprogram(name: "lengthOf", linkageName: "lengthOf", scope: !1, file: !1, line: 33, type: !84, scopeLine: 33, flags: DIFlagPrototyped, spFlags: DISPFlagDefinition, unit: !0)
!86 = !DILocation(line: 33, column: 1, scope: !85)
!87 = !DILocalVariable(name: "first", arg: 1, scope: !85, file: !1, line: 33, type: !4)
!88 = !DILocation(line: 34, column: 3, scope: !85)
!89 = !DILocation(line: 34, column: 11, scope: !85)
!90 = !DILocation(line: 36, column: 7, scope: !85)
!91 = !DILocation(line: 36, column: 14, scope: !85)
!92 = !DILocation(line: 38, column: 7, scope: !85)
!93 = !DILocation(line: 38, column: 14, scope: !85)
!94 = !DILocation(line: 40, column: 7, scope: !85)
!95 = !DILocation(line: 40, column: 14, scope: !85)
!96 = !DILocation(line: 42, column: 7, scope: !85)
!97 = !DILocation(line: 42, column: 14, scope: !85)
!98 = !DILocation(line: 44, column: 7, scope: !85)
!99 = !DILocation(line: 44, column: 14, scope: !85)
!100 = !DIBasicType(name: "bool", size: 8, encoding: DW_ATE_boolean)
!101 = distinct !DICompositeType(tag: DW_TAG_structure_type, name: "u8[]", file: !1, size: 192, align: 64, elements: !108)
!102 = !DIBasicType(name: "long", size: 64, encoding: DW_ATE_signed)
!103 = !DIDerivedType(tag: DW_TAG_member, name: "len", scope: !101, baseType: !102, size: 64, offset: 0)
!104 = !DIDerivedType(tag: DW_TAG_member, name: "cap", scope: !101, baseType: !102, size: 64, offset: 64)
!105 = !DIBasicType(name: "unsigned char", size: 8, encoding: DW_ATE_unsigned_char)
!106 = !DIDerivedType(tag: DW_TAG_pointer_type, baseType: !105, size: 64)
!107 = !DIDerivedType(tag: DW_TAG_member, name: "data", scope: !101, baseType: !106, size: 64, offset: 128)
!108 = !{!103, !104, !107}
!109 = !DIDerivedType(tag: DW_TAG_pointer_type, baseType: !101, size: 64)
!110 = !{!100, !109, !4, !102}
!111 = !DISubroutineType(types: !110)
!112 = distinct !DISubprogram(name: "put", linkageName: "put", scope: !1, file: !1, line: 48, type: !111, scopeLine: 48, flags: DIFlagPrototyped, spFlags: DISPFlagDefinition, unit: !0)
!113 = !DILocation(line: 48, column: 1, scope: !112)
!114 = !DILocalVariable(name: "buf", arg: 1, scope: !112, file: !1, line: 48, type: !109)
!115 = !DILocalVariable(name: "at", arg: 2, scope: !112, file: !1, line: 48, type: !4)
!116 = !DILocalVariable(name: "v", arg: 3, scope: !112, file: !1, line: 48, type: !102)
!117 = !DILocation(line: 49, column: 3, scope: !112)
!118 = !DILocation(line: 49, column: 7, scope: !112)
!119 = !DILocation(line: 49, column: 13, scope: !112)
!120 = !DILocation(line: 49, column: 18, scope: !112)
!121 = !DILocation(line: 49, column: 23, scope: !112)
!122 = !{!"nish array"}
!123 = !{!"header", !122}
!124 = !{!"elements", !122}
!125 = !{!123}
!126 = !{!124}
!127 = !{!"nish TBAA"}
!128 = !{!"omnipotent char", !127, i64 0}
!129 = !{!"header i64", !128, i64 0}
!130 = !{!"header ptr", !128, i64 0}
!131 = !{!"array header", !129, i64 0, !129, i64 8, !130, i64 16}
!132 = !{!131, !129, i64 0}
!133 = !DILocation(line: 49, column: 35, scope: !112)
!134 = !DILocation(line: 50, column: 5, scope: !112)
!135 = !DILocation(line: 50, column: 9, scope: !112)
!136 = !DILocation(line: 50, column: 15, scope: !112)
!137 = !DILocation(line: 50, column: 20, scope: !112)
!138 = !DILocation(line: 50, column: 24, scope: !112)
!139 = !{!131, !130, i64 16}
!140 = !{!"element i8", !128, i64 0}
!141 = !{!140, !140, i64 0}
!142 = !DILocation(line: 51, column: 5, scope: !112)
!143 = !DILocation(line: 51, column: 12, scope: !112)
!144 = !DILocation(line: 53, column: 3, scope: !112)
!145 = !DILocation(line: 53, column: 10, scope: !112)
!146 = distinct !DICompositeType(tag: DW_TAG_structure_type, name: "readonly u8[]", file: !1, size: 192, align: 64, elements: !150)
!147 = !DIDerivedType(tag: DW_TAG_member, name: "len", scope: !146, baseType: !102, size: 64, offset: 0)
!148 = !DIDerivedType(tag: DW_TAG_member, name: "cap", scope: !146, baseType: !102, size: 64, offset: 64)
!149 = !DIDerivedType(tag: DW_TAG_member, name: "data", scope: !146, baseType: !106, size: 64, offset: 128)
!150 = !{!147, !148, !149}
!151 = !DIDerivedType(tag: DW_TAG_pointer_type, baseType: !146, size: 64)
!152 = !{!4, !151}
!153 = !DISubroutineType(types: !152)
!154 = distinct !DISubprogram(name: "sum", linkageName: "sum", scope: !1, file: !1, line: 56, type: !153, scopeLine: 56, flags: DIFlagPrototyped, spFlags: DISPFlagDefinition, unit: !0)
!155 = !DILocation(line: 56, column: 1, scope: !154)
!156 = !DILocalVariable(name: "buf", arg: 1, scope: !154, file: !1, line: 56, type: !151)
!157 = !DILocation(line: 57, column: 3, scope: !154)
!158 = !DILocation(line: 57, column: 15, scope: !154)
!159 = !DILocalVariable(name: "total", scope: !154, file: !1, line: 57, type: !4)
!160 = !DILocation(line: 58, column: 3, scope: !154)
!161 = !DILocalVariable(name: "b", scope: !154, file: !1, line: 58, type: !105)
!162 = !DILocation(line: 58, column: 19, scope: !154)
!163 = !DILocation(line: 58, column: 24, scope: !154)
!164 = !DILocation(line: 59, column: 5, scope: !154)
!165 = !DILocation(line: 59, column: 13, scope: !154)
!166 = !DILocation(line: 59, column: 25, scope: !154)
!167 = !DILocation(line: 59, column: 32, scope: !154)
!168 = !DILocation(line: 59, column: 38, scope: !154)
!169 = !DILocation(line: 61, column: 3, scope: !154)
!170 = !DILocation(line: 61, column: 10, scope: !154)
!171 = !DIBasicType(name: "char", size: 8, encoding: DW_ATE_signed_char)
!172 = !DIDerivedType(tag: DW_TAG_pointer_type, baseType: !171, size: 64)
!173 = !{!172, !172}
!174 = !DISubroutineType(types: !173)
!175 = distinct !DISubprogram(name: "greet", linkageName: "greet", scope: !1, file: !1, line: 64, type: !174, scopeLine: 64, flags: DIFlagPrototyped, spFlags: DISPFlagDefinition, unit: !0)
!176 = !DILocation(line: 64, column: 1, scope: !175)
!177 = !DILocalVariable(name: "name", arg: 1, scope: !175, file: !1, line: 64, type: !172)
!178 = !DILocation(line: 64, column: 48, scope: !175)
!179 = !DILocation(line: 64, column: 57, scope: !175)
!180 = !{!4}
!181 = !DISubroutineType(types: !180)
!182 = distinct !DISubprogram(name: "main", linkageName: "nish_main", scope: !1, file: !1, line: 66, type: !181, scopeLine: 66, flags: DIFlagPrototyped, spFlags: DISPFlagDefinition, unit: !0)
!183 = !DILocation(line: 66, column: 1, scope: !182)
!184 = !DILocation(line: 66, column: 32, scope: !182)
!185 = !DILocation(line: 66, column: 42, scope: !182)
!186 = !DILocation(line: 66, column: 45, scope: !182)
!187 = !DILocation(line: 66, column: 50, scope: !182)
!188 = !DILocation(line: 66, column: 54, scope: !182)
!189 = !DILocation(line: 66, column: 55, scope: !182)
!190 = !DILocation(line: 66, column: 58, scope: !182)
!191 = !DILocation(line: 66, column: 61, scope: !182)
!192 = !{!131, !129, i64 8}
!193 = !DILocation(line: 66, column: 67, scope: !182)
!194 = !DILocation(line: 66, column: 73, scope: !182)
!195 = distinct !DISubprogram(name: "main", linkageName: "main", scope: !1, file: !1, line: 66, type: !181, scopeLine: 66, flags: DIFlagPrototyped | DIFlagArtificial, spFlags: DISPFlagDefinition, unit: !0)
!196 = !DILocation(line: 66, column: 1, scope: !195)
!197 = !{i32 8, !"cf-protection-branch", i32 1}
!198 = !{i32 8, !"cf-protection-return", i32 1}
!199 = !{i32 8, !"branch-target-enforcement", i32 1}
!200 = !{i32 8, !"sign-return-address", i32 1}
!201 = !{i32 4, !"probe-stack", !"inline-asm"}
