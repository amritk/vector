; ModuleID = 'ops.c'
source_filename = "ops.c"
target datalayout = "e-m:e-p270:32:32-p271:32:32-p272:64:64-i64:64-i128:128-f80:128-n8:16:32:64-S128"
target triple = "x86_64-pc-linux-gnu"

; Function Attrs: nounwind uwtable
define dso_local noundef i32 @copied(i64 %0, i64 %1, i32 noundef returned %2, i32 noundef %3) local_unnamed_addr #0 !dbg !10 {
  tail call void @llvm.dbg.value(metadata i64 %0, metadata !21, metadata !DIExpression(DW_OP_LLVM_convert, 64, DW_ATE_unsigned, DW_OP_LLVM_convert, 32, DW_ATE_unsigned, DW_OP_stack_value, DW_OP_LLVM_fragment, 0, 32)), !dbg !24
  tail call void @llvm.dbg.value(metadata i64 %0, metadata !21, metadata !DIExpression(DW_OP_constu, 32, DW_OP_shr, DW_OP_LLVM_convert, 64, DW_ATE_unsigned, DW_OP_LLVM_convert, 32, DW_ATE_unsigned, DW_OP_stack_value, DW_OP_LLVM_fragment, 32, 32)), !dbg !24
  tail call void @llvm.dbg.value(metadata i64 %1, metadata !21, metadata !DIExpression(DW_OP_LLVM_convert, 64, DW_ATE_unsigned, DW_OP_LLVM_convert, 32, DW_ATE_unsigned, DW_OP_stack_value, DW_OP_LLVM_fragment, 64, 32)), !dbg !24
  tail call void @llvm.dbg.value(metadata i64 %1, metadata !21, metadata !DIExpression(DW_OP_constu, 32, DW_OP_shr, DW_OP_LLVM_convert, 64, DW_ATE_unsigned, DW_OP_LLVM_convert, 32, DW_ATE_unsigned, DW_OP_stack_value, DW_OP_LLVM_fragment, 96, 32)), !dbg !24
  tail call void @llvm.dbg.value(metadata i32 %2, metadata !22, metadata !DIExpression()), !dbg !24
  tail call void @llvm.dbg.value(metadata i32 %3, metadata !23, metadata !DIExpression()), !dbg !24
  %5 = shl i64 %0, 32, !dbg !25
  %6 = add i64 %5, %1, !dbg !25
  %7 = ashr i64 %6, 32, !dbg !25
  tail call void @sink(i64 noundef %7) #3, !dbg !26
  %8 = add nsw i32 %3, %2, !dbg !27
  %9 = sext i32 %8 to i64, !dbg !28
  tail call void @sink(i64 noundef %9) #3, !dbg !29
  tail call void @llvm.dbg.value(metadata i32 %2, metadata !23, metadata !DIExpression()), !dbg !24
  tail call void @sink(i64 noundef 3) #3, !dbg !30
  ret i32 %2, !dbg !31
}

declare !dbg !32 void @sink(i64 noundef) local_unnamed_addr #1

; Function Attrs: nounwind uwtable
define dso_local void @packing(i64 %0, i64 %1, i64 noundef %2, i64 noundef %3) local_unnamed_addr #0 !dbg !36 {
  tail call void @llvm.dbg.value(metadata i64 %0, metadata !44, metadata !DIExpression(DW_OP_LLVM_fragment, 0, 64)), !dbg !47
  tail call void @llvm.dbg.value(metadata i64 %1, metadata !44, metadata !DIExpression(DW_OP_LLVM_fragment, 64, 64)), !dbg !47
  tail call void @llvm.dbg.value(metadata i64 %2, metadata !45, metadata !DIExpression()), !dbg !47
  tail call void @llvm.dbg.value(metadata i64 %3, metadata !46, metadata !DIExpression()), !dbg !47
  %5 = add nsw i64 %1, %0, !dbg !48
  tail call void @sink(i64 noundef %5) #3, !dbg !49
  %6 = icmp eq i64 %3, 0, !dbg !50
  br i1 %6, label %13, label %7, !dbg !52

7:                                                ; preds = %4
  call void @llvm.dbg.value(metadata i64 %0, metadata !53, metadata !DIExpression(DW_OP_LLVM_fragment, 0, 64)), !dbg !61
  call void @llvm.dbg.value(metadata i64 %1, metadata !53, metadata !DIExpression(DW_OP_LLVM_fragment, 64, 64)), !dbg !61
  call void @llvm.dbg.value(metadata i64 %2, metadata !56, metadata !DIExpression()), !dbg !61
  call void @llvm.dbg.value(metadata i64 %3, metadata !57, metadata !DIExpression()), !dbg !61
  %8 = add nsw i64 %5, %2, !dbg !63
  tail call void @sink(i64 noundef %8) #3, !dbg !64
  %9 = icmp eq i64 %2, 0, !dbg !65
  br i1 %9, label %12, label %10, !dbg !66

10:                                               ; preds = %7
  call void @llvm.dbg.value(metadata i64 %2, metadata !58, metadata !DIExpression(DW_OP_LLVM_fragment, 0, 64)), !dbg !67
  call void @llvm.dbg.value(metadata i64 %3, metadata !58, metadata !DIExpression(DW_OP_LLVM_fragment, 64, 64)), !dbg !67
  call void @llvm.dbg.value(metadata i64 %2, metadata !44, metadata !DIExpression(DW_OP_LLVM_fragment, 0, 64)), !dbg !68
  call void @llvm.dbg.value(metadata i64 %3, metadata !44, metadata !DIExpression(DW_OP_LLVM_fragment, 64, 64)), !dbg !68
  call void @llvm.dbg.value(metadata i64 0, metadata !45, metadata !DIExpression()), !dbg !68
  call void @llvm.dbg.value(metadata i64 1, metadata !46, metadata !DIExpression()), !dbg !68
  %11 = add nsw i64 %3, %2, !dbg !70
  tail call void @sink(i64 noundef %11) #3, !dbg !71
  call void @llvm.dbg.value(metadata i64 %2, metadata !53, metadata !DIExpression(DW_OP_LLVM_fragment, 0, 64)), !dbg !72
  call void @llvm.dbg.value(metadata i64 %3, metadata !53, metadata !DIExpression(DW_OP_LLVM_fragment, 64, 64)), !dbg !72
  call void @llvm.dbg.value(metadata i64 0, metadata !56, metadata !DIExpression()), !dbg !72
  call void @llvm.dbg.value(metadata i64 1, metadata !57, metadata !DIExpression()), !dbg !72
  tail call void @sink(i64 noundef %11) #3, !dbg !74
  tail call void @sink(i64 noundef 7) #3, !dbg !75
  tail call void @sink(i64 noundef 7) #3, !dbg !76
  br label %12, !dbg !77

12:                                               ; preds = %7, %10
  tail call void @sink(i64 noundef 7) #3, !dbg !78
  br label %13, !dbg !79

13:                                               ; preds = %12, %4
  tail call void @sink(i64 noundef 7) #3, !dbg !80
  ret void, !dbg !81
}

; Function Attrs: nounwind uwtable
define dso_local void @packed(i64 %0, i64 %1, i64 noundef %2, i64 noundef %3) local_unnamed_addr #0 !dbg !54 {
  tail call void @llvm.dbg.value(metadata i64 %0, metadata !53, metadata !DIExpression(DW_OP_LLVM_fragment, 0, 64)), !dbg !82
  tail call void @llvm.dbg.value(metadata i64 %1, metadata !53, metadata !DIExpression(DW_OP_LLVM_fragment, 64, 64)), !dbg !82
  tail call void @llvm.dbg.value(metadata i64 %2, metadata !56, metadata !DIExpression()), !dbg !82
  tail call void @llvm.dbg.value(metadata i64 %3, metadata !57, metadata !DIExpression()), !dbg !82
  %5 = add nsw i64 %1, %0, !dbg !83
  %6 = add nsw i64 %5, %2, !dbg !84
  tail call void @sink(i64 noundef %6) #3, !dbg !85
  %7 = icmp eq i64 %2, 0, !dbg !86
  br i1 %7, label %10, label %8, !dbg !87

8:                                                ; preds = %4
  tail call void @llvm.dbg.value(metadata i64 %2, metadata !58, metadata !DIExpression(DW_OP_LLVM_fragment, 0, 64)), !dbg !88
  tail call void @llvm.dbg.value(metadata i64 %3, metadata !58, metadata !DIExpression(DW_OP_LLVM_fragment, 64, 64)), !dbg !88
  call void @llvm.dbg.value(metadata i64 %2, metadata !44, metadata !DIExpression(DW_OP_LLVM_fragment, 0, 64)), !dbg !89
  call void @llvm.dbg.value(metadata i64 %3, metadata !44, metadata !DIExpression(DW_OP_LLVM_fragment, 64, 64)), !dbg !89
  call void @llvm.dbg.value(metadata i64 0, metadata !45, metadata !DIExpression()), !dbg !89
  call void @llvm.dbg.value(metadata i64 1, metadata !46, metadata !DIExpression()), !dbg !89
  %9 = add nsw i64 %3, %2, !dbg !91
  tail call void @sink(i64 noundef %9) #3, !dbg !92
  call void @llvm.dbg.value(metadata i64 %2, metadata !53, metadata !DIExpression(DW_OP_LLVM_fragment, 0, 64)), !dbg !93
  call void @llvm.dbg.value(metadata i64 %3, metadata !53, metadata !DIExpression(DW_OP_LLVM_fragment, 64, 64)), !dbg !93
  call void @llvm.dbg.value(metadata i64 0, metadata !56, metadata !DIExpression()), !dbg !93
  call void @llvm.dbg.value(metadata i64 1, metadata !57, metadata !DIExpression()), !dbg !93
  tail call void @sink(i64 noundef %9) #3, !dbg !95
  tail call void @sink(i64 noundef 7) #3, !dbg !96
  tail call void @sink(i64 noundef 7) #3, !dbg !97
  br label %10, !dbg !98

10:                                               ; preds = %8, %4
  tail call void @sink(i64 noundef 7) #3, !dbg !99
  ret void, !dbg !100
}

; Function Attrs: nounwind uwtable
define dso_local i32 @plain(i32 noundef %0, i32 noundef %1) local_unnamed_addr #0 !dbg !101 {
  tail call void @llvm.dbg.value(metadata i32 %0, metadata !105, metadata !DIExpression()), !dbg !107
  tail call void @llvm.dbg.value(metadata i32 %1, metadata !106, metadata !DIExpression()), !dbg !107
  %3 = add nsw i32 %1, %0, !dbg !108
  %4 = sext i32 %3 to i64, !dbg !109
  tail call void @sink(i64 noundef %4) #3, !dbg !110
  %5 = sub nsw i32 %0, %1, !dbg !111
  ret i32 %5, !dbg !112
}

; Function Attrs: nocallback nofree nosync nounwind speculatable willreturn memory(none)
declare void @llvm.dbg.value(metadata, metadata, metadata) #2

attributes #0 = { nounwind uwtable "min-legal-vector-width"="0" "no-trapping-math"="true" "stack-protector-buffer-size"="8" "target-cpu"="x86-64" "target-features"="+cmov,+cx8,+fxsr,+mmx,+sse,+sse2,+x87" "tune-cpu"="generic" }
attributes #1 = { "no-trapping-math"="true" "stack-protector-buffer-size"="8" "target-cpu"="x86-64" "target-features"="+cmov,+cx8,+fxsr,+mmx,+sse,+sse2,+x87" "tune-cpu"="generic" }
attributes #2 = { nocallback nofree nosync nounwind speculatable willreturn memory(none) }
attributes #3 = { nounwind }

!llvm.dbg.cu = !{!0}
!llvm.module.flags = !{!2, !3, !4, !5, !6, !7, !8}
!llvm.ident = !{!9}

!0 = distinct !DICompileUnit(language: DW_LANG_C11, file: !1, producer: "Ubuntu clang version 18.1.3 (1ubuntu1)", isOptimized: true, runtimeVersion: 0, emissionKind: FullDebug, splitDebugInlining: false, nameTableKind: None)
!1 = !DIFile(filename: "ops.c", directory: ".", checksumkind: CSK_MD5, checksum: "3e3f0bbeea4856a5d52dd2550e9e7210")
!2 = !{i32 7, !"Dwarf Version", i32 5}
!3 = !{i32 2, !"Debug Info Version", i32 3}
!4 = !{i32 1, !"wchar_size", i32 4}
!5 = !{i32 8, !"PIC Level", i32 2}
!6 = !{i32 7, !"PIE Level", i32 2}
!7 = !{i32 7, !"uwtable", i32 2}
!8 = !{i32 7, !"debug-info-assignment-tracking", i1 true}
!9 = !{!"Ubuntu clang version 18.1.3 (1ubuntu1)"}
!10 = distinct !DISubprogram(name: "copied", scope: !1, file: !1, line: 14, type: !11, scopeLine: 14, flags: DIFlagPrototyped | DIFlagAllCallsDescribed, spFlags: DISPFlagDefinition | DISPFlagOptimized, unit: !0, retainedNodes: !20)
!11 = !DISubroutineType(types: !12)
!12 = !{!13, !14, !13, !13}
!13 = !DIBasicType(name: "int", size: 32, encoding: DW_ATE_signed)
!14 = distinct !DICompositeType(tag: DW_TAG_structure_type, name: "Four", file: !1, line: 5, size: 128, elements: !15)
!15 = !{!16, !17, !18, !19}
!16 = !DIDerivedType(tag: DW_TAG_member, name: "a", scope: !14, file: !1, line: 6, baseType: !13, size: 32)
!17 = !DIDerivedType(tag: DW_TAG_member, name: "b", scope: !14, file: !1, line: 6, baseType: !13, size: 32, offset: 32)
!18 = !DIDerivedType(tag: DW_TAG_member, name: "c", scope: !14, file: !1, line: 6, baseType: !13, size: 32, offset: 64)
!19 = !DIDerivedType(tag: DW_TAG_member, name: "d", scope: !14, file: !1, line: 6, baseType: !13, size: 32, offset: 96)
!20 = !{!21, !22, !23}
!21 = !DILocalVariable(name: "s", arg: 1, scope: !10, file: !1, line: 14, type: !14)
!22 = !DILocalVariable(name: "p", arg: 2, scope: !10, file: !1, line: 14, type: !13)
!23 = !DILocalVariable(name: "q", arg: 3, scope: !10, file: !1, line: 14, type: !13)
!24 = !DILocation(line: 0, scope: !10)
!25 = !DILocation(line: 15, column: 8, scope: !10)
!26 = !DILocation(line: 15, column: 3, scope: !10)
!27 = !DILocation(line: 16, column: 10, scope: !10)
!28 = !DILocation(line: 16, column: 8, scope: !10)
!29 = !DILocation(line: 16, column: 3, scope: !10)
!30 = !DILocation(line: 18, column: 3, scope: !10)
!31 = !DILocation(line: 19, column: 3, scope: !10)
!32 = !DISubprogram(name: "sink", scope: !1, file: !1, line: 3, type: !33, flags: DIFlagPrototyped, spFlags: DISPFlagOptimized)
!33 = !DISubroutineType(types: !34)
!34 = !{null, !35}
!35 = !DIBasicType(name: "long", size: 64, encoding: DW_ATE_signed)
!36 = distinct !DISubprogram(name: "packing", scope: !1, file: !1, line: 25, type: !37, scopeLine: 25, flags: DIFlagPrototyped | DIFlagAllCallsDescribed, spFlags: DISPFlagDefinition | DISPFlagOptimized, unit: !0, retainedNodes: !43)
!37 = !DISubroutineType(types: !38)
!38 = !{null, !39, !35, !35}
!39 = distinct !DICompositeType(tag: DW_TAG_structure_type, name: "Two", file: !1, line: 8, size: 128, elements: !40)
!40 = !{!41, !42}
!41 = !DIDerivedType(tag: DW_TAG_member, name: "a", scope: !39, file: !1, line: 9, baseType: !35, size: 64)
!42 = !DIDerivedType(tag: DW_TAG_member, name: "b", scope: !39, file: !1, line: 9, baseType: !35, size: 64, offset: 64)
!43 = !{!44, !45, !46}
!44 = !DILocalVariable(name: "s", arg: 1, scope: !36, file: !1, line: 25, type: !39)
!45 = !DILocalVariable(name: "p", arg: 2, scope: !36, file: !1, line: 25, type: !35)
!46 = !DILocalVariable(name: "q", arg: 3, scope: !36, file: !1, line: 25, type: !35)
!47 = !DILocation(line: 0, scope: !36)
!48 = !DILocation(line: 26, column: 12, scope: !36)
!49 = !DILocation(line: 26, column: 3, scope: !36)
!50 = !DILocation(line: 27, column: 7, scope: !51)
!51 = distinct !DILexicalBlock(scope: !36, file: !1, line: 27, column: 7)
!52 = !DILocation(line: 27, column: 7, scope: !36)
!53 = !DILocalVariable(name: "s", arg: 1, scope: !54, file: !1, line: 31, type: !39)
!54 = distinct !DISubprogram(name: "packed", scope: !1, file: !1, line: 31, type: !37, scopeLine: 31, flags: DIFlagPrototyped | DIFlagAllCallsDescribed, spFlags: DISPFlagDefinition | DISPFlagOptimized, unit: !0, retainedNodes: !55)
!55 = !{!53, !56, !57, !58}
!56 = !DILocalVariable(name: "p", arg: 2, scope: !54, file: !1, line: 31, type: !35)
!57 = !DILocalVariable(name: "q", arg: 3, scope: !54, file: !1, line: 31, type: !35)
!58 = !DILocalVariable(name: "t", scope: !59, file: !1, line: 34, type: !39)
!59 = distinct !DILexicalBlock(scope: !60, file: !1, line: 33, column: 10)
!60 = distinct !DILexicalBlock(scope: !54, file: !1, line: 33, column: 7)
!61 = !DILocation(line: 0, scope: !54, inlinedAt: !62)
!62 = distinct !DILocation(line: 28, column: 5, scope: !51)
!63 = !DILocation(line: 32, column: 18, scope: !54, inlinedAt: !62)
!64 = !DILocation(line: 32, column: 3, scope: !54, inlinedAt: !62)
!65 = !DILocation(line: 33, column: 7, scope: !60, inlinedAt: !62)
!66 = !DILocation(line: 33, column: 7, scope: !54, inlinedAt: !62)
!67 = !DILocation(line: 0, scope: !59, inlinedAt: !62)
!68 = !DILocation(line: 0, scope: !36, inlinedAt: !69)
!69 = distinct !DILocation(line: 35, column: 5, scope: !59, inlinedAt: !62)
!70 = !DILocation(line: 26, column: 12, scope: !36, inlinedAt: !69)
!71 = !DILocation(line: 26, column: 3, scope: !36, inlinedAt: !69)
!72 = !DILocation(line: 0, scope: !54, inlinedAt: !73)
!73 = distinct !DILocation(line: 28, column: 5, scope: !51, inlinedAt: !69)
!74 = !DILocation(line: 32, column: 3, scope: !54, inlinedAt: !73)
!75 = !DILocation(line: 37, column: 3, scope: !54, inlinedAt: !73)
!76 = !DILocation(line: 29, column: 3, scope: !36, inlinedAt: !69)
!77 = !DILocation(line: 36, column: 3, scope: !59, inlinedAt: !62)
!78 = !DILocation(line: 37, column: 3, scope: !54, inlinedAt: !62)
!79 = !DILocation(line: 28, column: 5, scope: !51)
!80 = !DILocation(line: 29, column: 3, scope: !36)
!81 = !DILocation(line: 30, column: 1, scope: !36)
!82 = !DILocation(line: 0, scope: !54)
!83 = !DILocation(line: 32, column: 12, scope: !54)
!84 = !DILocation(line: 32, column: 18, scope: !54)
!85 = !DILocation(line: 32, column: 3, scope: !54)
!86 = !DILocation(line: 33, column: 7, scope: !60)
!87 = !DILocation(line: 33, column: 7, scope: !54)
!88 = !DILocation(line: 0, scope: !59)
!89 = !DILocation(line: 0, scope: !36, inlinedAt: !90)
!90 = distinct !DILocation(line: 35, column: 5, scope: !59)
!91 = !DILocation(line: 26, column: 12, scope: !36, inlinedAt: !90)
!92 = !DILocation(line: 26, column: 3, scope: !36, inlinedAt: !90)
!93 = !DILocation(line: 0, scope: !54, inlinedAt: !94)
!94 = distinct !DILocation(line: 28, column: 5, scope: !51, inlinedAt: !90)
!95 = !DILocation(line: 32, column: 3, scope: !54, inlinedAt: !94)
!96 = !DILocation(line: 37, column: 3, scope: !54, inlinedAt: !94)
!97 = !DILocation(line: 29, column: 3, scope: !36, inlinedAt: !90)
!98 = !DILocation(line: 36, column: 3, scope: !59)
!99 = !DILocation(line: 37, column: 3, scope: !54)
!100 = !DILocation(line: 38, column: 1, scope: !54)
!101 = distinct !DISubprogram(name: "plain", scope: !1, file: !1, line: 40, type: !102, scopeLine: 40, flags: DIFlagPrototyped | DIFlagAllCallsDescribed, spFlags: DISPFlagDefinition | DISPFlagOptimized, unit: !0, retainedNodes: !104)
!102 = !DISubroutineType(types: !103)
!103 = !{!13, !13, !13}
!104 = !{!105, !106}
!105 = !DILocalVariable(name: "p", arg: 1, scope: !101, file: !1, line: 40, type: !13)
!106 = !DILocalVariable(name: "q", arg: 2, scope: !101, file: !1, line: 40, type: !13)
!107 = !DILocation(line: 0, scope: !101)
!108 = !DILocation(line: 41, column: 10, scope: !101)
!109 = !DILocation(line: 41, column: 8, scope: !101)
!110 = !DILocation(line: 41, column: 3, scope: !101)
!111 = !DILocation(line: 42, column: 12, scope: !101)
!112 = !DILocation(line: 42, column: 3, scope: !101)
