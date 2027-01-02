; ModuleID = 'ops.c'
source_filename = "ops.c"
target datalayout = "e-m:e-p270:32:32-p271:32:32-p272:64:64-i64:64-i128:128-f80:128-n8:16:32:64-S128"
target triple = "x86_64-pc-linux-gnu"

%struct.pair = type { i8, i32, ptr }

@masks = internal constant [4 x i8] c"\00@\80\C0", align 1, !dbg !0
@calls = internal global i32 0, align 4, !dbg !18
@outside = external global i32, align 4

; Function Attrs: noinline nounwind uwtable
define dso_local i32 @signed_ops(i32 noundef %0, i32 noundef %1) #0 !dbg !32 {
  %3 = alloca i32, align 4
  %4 = alloca i32, align 4
  %5 = alloca i32, align 4
  store i32 %0, ptr %3, align 4
  call void @llvm.dbg.declare(metadata ptr %3, metadata !39, metadata !DIExpression()), !dbg !40
  store i32 %1, ptr %4, align 4
  call void @llvm.dbg.declare(metadata ptr %4, metadata !41, metadata !DIExpression()), !dbg !42
  call void @llvm.dbg.declare(metadata ptr %5, metadata !43, metadata !DIExpression()), !dbg !44
  %6 = load i32, ptr %3, align 4, !dbg !45
  %7 = load i32, ptr %4, align 4, !dbg !46
  %8 = add nsw i32 %6, %7, !dbg !47
  %9 = load i32, ptr %3, align 4, !dbg !48
  %10 = load i32, ptr %4, align 4, !dbg !49
  %11 = mul nsw i32 %9, %10, !dbg !50
  %12 = sub nsw i32 %8, %11, !dbg !51
  store i32 %12, ptr %5, align 4, !dbg !44
  %13 = load i32, ptr %4, align 4, !dbg !52
  %14 = icmp ne i32 %13, 0, !dbg !54
  br i1 %14, label %15, label %25, !dbg !55

15:                                               ; preds = %2
  %16 = load i32, ptr %3, align 4, !dbg !56
  %17 = load i32, ptr %4, align 4, !dbg !57
  %18 = sdiv i32 %16, %17, !dbg !58
  %19 = load i32, ptr %3, align 4, !dbg !59
  %20 = load i32, ptr %4, align 4, !dbg !60
  %21 = srem i32 %19, %20, !dbg !61
  %22 = add nsw i32 %18, %21, !dbg !62
  %23 = load i32, ptr %5, align 4, !dbg !63
  %24 = add nsw i32 %23, %22, !dbg !63
  store i32 %24, ptr %5, align 4, !dbg !63
  br label %25, !dbg !64

25:                                               ; preds = %15, %2
  %26 = load i32, ptr %5, align 4, !dbg !65
  %27 = load i32, ptr %4, align 4, !dbg !66
  %28 = and i32 %27, 7, !dbg !67
  %29 = shl i32 %26, %28, !dbg !68
  %30 = load i32, ptr %3, align 4, !dbg !69
  %31 = ashr i32 %30, 3, !dbg !70
  %32 = xor i32 %29, %31, !dbg !71
  %33 = load i32, ptr %3, align 4, !dbg !72
  %34 = sub nsw i32 0, %33, !dbg !73
  %35 = xor i32 %32, %34, !dbg !74
  %36 = load i32, ptr %4, align 4, !dbg !75
  %37 = xor i32 %36, -1, !dbg !76
  %38 = xor i32 %35, %37, !dbg !77
  ret i32 %38, !dbg !78
}

; Function Attrs: nocallback nofree nosync nounwind speculatable willreturn memory(none)
declare void @llvm.dbg.declare(metadata, metadata, metadata) #1

; Function Attrs: noinline nounwind uwtable
define dso_local i64 @unsigned_ops(i64 noundef %0, i64 noundef %1) #0 !dbg !79 {
  %3 = alloca i64, align 8
  %4 = alloca i64, align 8
  %5 = alloca i64, align 8
  store i64 %0, ptr %3, align 8
  call void @llvm.dbg.declare(metadata ptr %3, metadata !82, metadata !DIExpression()), !dbg !83
  store i64 %1, ptr %4, align 8
  call void @llvm.dbg.declare(metadata ptr %4, metadata !84, metadata !DIExpression()), !dbg !85
  call void @llvm.dbg.declare(metadata ptr %5, metadata !86, metadata !DIExpression()), !dbg !87
  %6 = load i64, ptr %3, align 8, !dbg !88
  %7 = load i64, ptr %4, align 8, !dbg !89
  %8 = add i64 %6, %7, !dbg !90
  %9 = load i64, ptr %3, align 8, !dbg !91
  %10 = load i64, ptr %4, align 8, !dbg !92
  %11 = mul i64 %9, %10, !dbg !93
  %12 = sub i64 %8, %11, !dbg !94
  store i64 %12, ptr %5, align 8, !dbg !87
  %13 = load i64, ptr %4, align 8, !dbg !95
  %14 = icmp ne i64 %13, 0, !dbg !95
  br i1 %14, label %15, label %25, !dbg !97

15:                                               ; preds = %2
  %16 = load i64, ptr %3, align 8, !dbg !98
  %17 = load i64, ptr %4, align 8, !dbg !99
  %18 = udiv i64 %16, %17, !dbg !100
  %19 = load i64, ptr %3, align 8, !dbg !101
  %20 = load i64, ptr %4, align 8, !dbg !102
  %21 = urem i64 %19, %20, !dbg !103
  %22 = add i64 %18, %21, !dbg !104
  %23 = load i64, ptr %5, align 8, !dbg !105
  %24 = add i64 %23, %22, !dbg !105
  store i64 %24, ptr %5, align 8, !dbg !105
  br label %25, !dbg !106

25:                                               ; preds = %15, %2
  %26 = load i64, ptr %5, align 8, !dbg !107
  %27 = shl i64 %26, 3, !dbg !108
  %28 = load i64, ptr %3, align 8, !dbg !109
  %29 = lshr i64 %28, 5, !dbg !110
  %30 = or i64 %27, %29, !dbg !111
  %31 = load i64, ptr %4, align 8, !dbg !112
  %32 = and i64 %30, %31, !dbg !113
  ret i64 %32, !dbg !114
}

; Function Attrs: noinline nounwind uwtable
define dso_local zeroext i1 @compares(i32 noundef %0, i32 noundef %1, i32 noundef %2, i32 noundef %3) #0 !dbg !115 {
  %5 = alloca i32, align 4
  %6 = alloca i32, align 4
  %7 = alloca i32, align 4
  %8 = alloca i32, align 4
  store i32 %0, ptr %5, align 4
  call void @llvm.dbg.declare(metadata ptr %5, metadata !119, metadata !DIExpression()), !dbg !120
  store i32 %1, ptr %6, align 4
  call void @llvm.dbg.declare(metadata ptr %6, metadata !121, metadata !DIExpression()), !dbg !122
  store i32 %2, ptr %7, align 4
  call void @llvm.dbg.declare(metadata ptr %7, metadata !123, metadata !DIExpression()), !dbg !124
  store i32 %3, ptr %8, align 4
  call void @llvm.dbg.declare(metadata ptr %8, metadata !125, metadata !DIExpression()), !dbg !126
  %9 = load i32, ptr %5, align 4, !dbg !127
  %10 = load i32, ptr %6, align 4, !dbg !128
  %11 = icmp slt i32 %9, %10, !dbg !129
  br i1 %11, label %12, label %28, !dbg !130

12:                                               ; preds = %4
  %13 = load i32, ptr %5, align 4, !dbg !131
  %14 = load i32, ptr %6, align 4, !dbg !132
  %15 = icmp sle i32 %13, %14, !dbg !133
  br i1 %15, label %16, label %28, !dbg !134

16:                                               ; preds = %12
  %17 = load i32, ptr %7, align 4, !dbg !135
  %18 = load i32, ptr %8, align 4, !dbg !136
  %19 = icmp ult i32 %17, %18, !dbg !137
  br i1 %19, label %20, label %28, !dbg !138

20:                                               ; preds = %16
  %21 = load i32, ptr %7, align 4, !dbg !139
  %22 = load i32, ptr %8, align 4, !dbg !140
  %23 = icmp ule i32 %21, %22, !dbg !141
  br i1 %23, label %24, label %28, !dbg !142

24:                                               ; preds = %20
  %25 = load i32, ptr %5, align 4, !dbg !143
  %26 = load i32, ptr %6, align 4, !dbg !144
  %27 = icmp eq i32 %25, %26, !dbg !145
  br i1 %27, label %50, label %28, !dbg !146

28:                                               ; preds = %24, %20, %16, %12, %4
  %29 = load i32, ptr %5, align 4, !dbg !147
  %30 = load i32, ptr %6, align 4, !dbg !148
  %31 = icmp sgt i32 %29, %30, !dbg !149
  br i1 %31, label %48, label %32, !dbg !150

32:                                               ; preds = %28
  %33 = load i32, ptr %5, align 4, !dbg !151
  %34 = load i32, ptr %6, align 4, !dbg !152
  %35 = icmp sge i32 %33, %34, !dbg !153
  br i1 %35, label %48, label %36, !dbg !154

36:                                               ; preds = %32
  %37 = load i32, ptr %7, align 4, !dbg !155
  %38 = load i32, ptr %8, align 4, !dbg !156
  %39 = icmp ugt i32 %37, %38, !dbg !157
  br i1 %39, label %48, label %40, !dbg !158

40:                                               ; preds = %36
  %41 = load i32, ptr %7, align 4, !dbg !159
  %42 = load i32, ptr %8, align 4, !dbg !160
  %43 = icmp uge i32 %41, %42, !dbg !161
  br i1 %43, label %48, label %44, !dbg !162

44:                                               ; preds = %40
  %45 = load i32, ptr %5, align 4, !dbg !163
  %46 = load i32, ptr %6, align 4, !dbg !164
  %47 = icmp ne i32 %45, %46, !dbg !165
  br label %48, !dbg !162

48:                                               ; preds = %44, %40, %36, %32, %28
  %49 = phi i1 [ true, %40 ], [ true, %36 ], [ true, %32 ], [ true, %28 ], [ %47, %44 ]
  br label %50, !dbg !146

50:                                               ; preds = %48, %24
  %51 = phi i1 [ true, %24 ], [ %49, %48 ]
  ret i1 %51, !dbg !166
}

; Function Attrs: noinline nounwind uwtable
define dso_local i32 @widths(i8 noundef zeroext %0, i16 noundef signext %1, i64 noundef %2) #0 !dbg !167 {
  %4 = alloca i8, align 1
  %5 = alloca i16, align 2
  %6 = alloca i64, align 8
  store i8 %0, ptr %4, align 1
  call void @llvm.dbg.declare(metadata ptr %4, metadata !176, metadata !DIExpression()), !dbg !177
  store i16 %1, ptr %5, align 2
  call void @llvm.dbg.declare(metadata ptr %5, metadata !178, metadata !DIExpression()), !dbg !179
  store i64 %2, ptr %6, align 8
  call void @llvm.dbg.declare(metadata ptr %6, metadata !180, metadata !DIExpression()), !dbg !181
  %7 = load i8, ptr %4, align 1, !dbg !182
  %8 = zext i8 %7 to i32, !dbg !183
  %9 = load i16, ptr %5, align 2, !dbg !184
  %10 = sext i16 %9 to i32, !dbg !185
  %11 = add nsw i32 %8, %10, !dbg !186
  %12 = load i64, ptr %6, align 8, !dbg !187
  %13 = trunc i64 %12 to i32, !dbg !188
  %14 = add nsw i32 %11, %13, !dbg !189
  %15 = load i64, ptr %6, align 8, !dbg !190
  %16 = trunc i64 %15 to i8, !dbg !191
  %17 = zext i8 %16 to i32, !dbg !192
  %18 = add nsw i32 %14, %17, !dbg !193
  ret i32 %18, !dbg !194
}

; Function Attrs: noinline nounwind uwtable
define dso_local i32 @length_of(i32 noundef %0) #0 !dbg !195 {
  %2 = alloca i32, align 4
  %3 = alloca i32, align 4
  store i32 %0, ptr %3, align 4
  call void @llvm.dbg.declare(metadata ptr %3, metadata !198, metadata !DIExpression()), !dbg !199
  %4 = load i32, ptr %3, align 4, !dbg !200
  %5 = ashr i32 %4, 6, !dbg !201
  switch i32 %5, label %8 [
    i32 2, label %6
    i32 -1, label %7
    i32 0, label %9
    i32 3, label %10
    i32 1, label %11
  ], !dbg !202

6:                                                ; preds = %1
  store i32 4, ptr %2, align 4, !dbg !203
  br label %12, !dbg !203

7:                                                ; preds = %1
  store i32 9, ptr %2, align 4, !dbg !205
  br label %12, !dbg !205

8:                                                ; preds = %1
  store i32 0, ptr %2, align 4, !dbg !206
  br label %12, !dbg !206

9:                                                ; preds = %1
  store i32 1, ptr %2, align 4, !dbg !207
  br label %12, !dbg !207

10:                                               ; preds = %1
  store i32 8, ptr %2, align 4, !dbg !208
  br label %12, !dbg !208

11:                                               ; preds = %1
  store i32 2, ptr %2, align 4, !dbg !209
  br label %12, !dbg !209

12:                                               ; preds = %11, %10, %9, %8, %7, %6
  %13 = load i32, ptr %2, align 4, !dbg !210
  ret i32 %13, !dbg !210
}

; Function Attrs: noinline nounwind uwtable
define dso_local i32 @pick(i1 noundef zeroext %0, i32 noundef %1, i32 noundef %2) #0 !dbg !211 {
  %4 = alloca i8, align 1
  %5 = alloca i32, align 4
  %6 = alloca i32, align 4
  %7 = zext i1 %0 to i8
  store i8 %7, ptr %4, align 1
  call void @llvm.dbg.declare(metadata ptr %4, metadata !214, metadata !DIExpression()), !dbg !215
  store i32 %1, ptr %5, align 4
  call void @llvm.dbg.declare(metadata ptr %5, metadata !216, metadata !DIExpression()), !dbg !217
  store i32 %2, ptr %6, align 4
  call void @llvm.dbg.declare(metadata ptr %6, metadata !218, metadata !DIExpression()), !dbg !219
  %8 = load i8, ptr %4, align 1, !dbg !220
  %9 = trunc i8 %8 to i1, !dbg !220
  br i1 %9, label %10, label %12, !dbg !220

10:                                               ; preds = %3
  %11 = load i32, ptr %5, align 4, !dbg !221
  br label %14, !dbg !220

12:                                               ; preds = %3
  %13 = load i32, ptr %6, align 4, !dbg !222
  br label %14, !dbg !220

14:                                               ; preds = %12, %10
  %15 = phi i32 [ %11, %10 ], [ %13, %12 ], !dbg !220
  ret i32 %15, !dbg !223
}

; Function Attrs: noinline nounwind uwtable
define dso_local i32 @sum_bytes(ptr noalias noundef %0, i64 noundef %1) #0 !dbg !224 {
  %3 = alloca ptr, align 8
  %4 = alloca i64, align 8
  %5 = alloca i32, align 4
  %6 = alloca i64, align 8
  store ptr %0, ptr %3, align 8
  call void @llvm.dbg.declare(metadata ptr %3, metadata !231, metadata !DIExpression()), !dbg !232
  store i64 %1, ptr %4, align 8
  call void @llvm.dbg.declare(metadata ptr %4, metadata !233, metadata !DIExpression()), !dbg !234
  call void @llvm.dbg.declare(metadata ptr %5, metadata !235, metadata !DIExpression()), !dbg !236
  store i32 0, ptr %5, align 4, !dbg !236
  call void @llvm.dbg.declare(metadata ptr %6, metadata !237, metadata !DIExpression()), !dbg !239
  store i64 0, ptr %6, align 8, !dbg !239
  br label %7, !dbg !240

7:                                                ; preds = %25, %2
  %8 = load i64, ptr %6, align 8, !dbg !241
  %9 = load i64, ptr %4, align 8, !dbg !243
  %10 = icmp ult i64 %8, %9, !dbg !244
  br i1 %10, label %11, label %28, !dbg !245

11:                                               ; preds = %7
  %12 = load ptr, ptr %3, align 8, !dbg !246
  %13 = load i64, ptr %6, align 8, !dbg !247
  %14 = getelementptr inbounds i8, ptr %12, i64 %13, !dbg !246
  %15 = load i8, ptr %14, align 1, !dbg !246
  %16 = zext i8 %15 to i32, !dbg !246
  %17 = load i64, ptr %6, align 8, !dbg !248
  %18 = and i64 %17, 3, !dbg !249
  %19 = getelementptr inbounds [4 x i8], ptr @masks, i64 0, i64 %18, !dbg !250
  %20 = load i8, ptr %19, align 1, !dbg !250
  %21 = zext i8 %20 to i32, !dbg !250
  %22 = add nsw i32 %16, %21, !dbg !251
  %23 = load i32, ptr %5, align 4, !dbg !252
  %24 = add nsw i32 %23, %22, !dbg !252
  store i32 %24, ptr %5, align 4, !dbg !252
  br label %25, !dbg !253

25:                                               ; preds = %11
  %26 = load i64, ptr %6, align 8, !dbg !254
  %27 = add i64 %26, 1, !dbg !254
  store i64 %27, ptr %6, align 8, !dbg !254
  br label %7, !dbg !255, !llvm.loop !256

28:                                               ; preds = %7
  %29 = load i32, ptr @calls, align 4, !dbg !259
  %30 = add nsw i32 %29, 1, !dbg !259
  store i32 %30, ptr @calls, align 4, !dbg !259
  %31 = load i32, ptr %5, align 4, !dbg !260
  %32 = load i32, ptr @outside, align 4, !dbg !261
  %33 = add nsw i32 %31, %32, !dbg !262
  ret i32 %33, !dbg !263
}

; Function Attrs: noinline nounwind uwtable
define dso_local i32 @read_pair(ptr noundef %0) #0 !dbg !264 {
  %2 = alloca ptr, align 8
  %3 = alloca %struct.pair, align 8
  %4 = alloca [16 x i8], align 16
  store ptr %0, ptr %2, align 8
  call void @llvm.dbg.declare(metadata ptr %2, metadata !274, metadata !DIExpression()), !dbg !275
  call void @llvm.dbg.declare(metadata ptr %3, metadata !276, metadata !DIExpression()), !dbg !277
  %5 = load ptr, ptr %2, align 8, !dbg !278
  call void @llvm.memcpy.p0.p0.i64(ptr align 8 %3, ptr align 8 %5, i64 16, i1 false), !dbg !279
  call void @llvm.dbg.declare(metadata ptr %4, metadata !280, metadata !DIExpression()), !dbg !284
  call void @llvm.memset.p0.i64(ptr align 16 %4, i8 0, i64 16, i1 false), !dbg !284
  %6 = getelementptr inbounds %struct.pair, ptr %3, i32 0, i32 2, !dbg !285
  %7 = load ptr, ptr %6, align 8, !dbg !285
  %8 = icmp ne ptr %7, null, !dbg !286
  br i1 %8, label %9, label %27, !dbg !286

9:                                                ; preds = %1
  %10 = getelementptr inbounds %struct.pair, ptr %3, i32 0, i32 1, !dbg !287
  %11 = load i32, ptr %10, align 4, !dbg !287
  %12 = getelementptr inbounds %struct.pair, ptr %3, i32 0, i32 2, !dbg !288
  %13 = load ptr, ptr %12, align 8, !dbg !288
  %14 = getelementptr inbounds i8, ptr %13, i64 0, !dbg !289
  %15 = load i8, ptr %14, align 1, !dbg !289
  %16 = zext i8 %15 to i32, !dbg !289
  %17 = add i32 %11, %16, !dbg !290
  %18 = getelementptr inbounds %struct.pair, ptr %3, i32 0, i32 0, !dbg !291
  %19 = load i8, ptr %18, align 8, !dbg !291
  %20 = zext i8 %19 to i32, !dbg !292
  %21 = and i32 %20, 15, !dbg !293
  %22 = sext i32 %21 to i64, !dbg !294
  %23 = getelementptr inbounds [16 x i8], ptr %4, i64 0, i64 %22, !dbg !294
  %24 = load i8, ptr %23, align 1, !dbg !294
  %25 = zext i8 %24 to i32, !dbg !294
  %26 = add i32 %17, %25, !dbg !295
  br label %29, !dbg !286

27:                                               ; preds = %1
  %28 = call i32 @outer(i32 noundef 7), !dbg !296
  br label %29, !dbg !286

29:                                               ; preds = %27, %9
  %30 = phi i32 [ %26, %9 ], [ %28, %27 ], !dbg !286
  ret i32 %30, !dbg !297
}

; Function Attrs: nocallback nofree nounwind willreturn memory(argmem: readwrite)
declare void @llvm.memcpy.p0.p0.i64(ptr noalias nocapture writeonly, ptr noalias nocapture readonly, i64, i1 immarg) #2

; Function Attrs: nocallback nofree nounwind willreturn memory(argmem: write)
declare void @llvm.memset.p0.i64(ptr nocapture writeonly, i8, i64, i1 immarg) #3

declare i32 @outer(i32 noundef) #4

; Function Attrs: noinline nounwind uwtable
define dso_local i64 @addresses(ptr noundef %0, ptr noundef %1) #0 !dbg !298 {
  %3 = alloca ptr, align 8
  %4 = alloca ptr, align 8
  store ptr %0, ptr %3, align 8
  call void @llvm.dbg.declare(metadata ptr %3, metadata !301, metadata !DIExpression()), !dbg !302
  store ptr %1, ptr %4, align 8
  call void @llvm.dbg.declare(metadata ptr %4, metadata !303, metadata !DIExpression()), !dbg !304
  %5 = load ptr, ptr %3, align 8, !dbg !305
  %6 = ptrtoint ptr %5 to i64, !dbg !306
  %7 = load ptr, ptr %3, align 8, !dbg !307
  %8 = load ptr, ptr %4, align 8, !dbg !308
  %9 = ptrtoint ptr %7 to i64, !dbg !309
  %10 = ptrtoint ptr %8 to i64, !dbg !309
  %11 = sub i64 %9, %10, !dbg !309
  %12 = add i64 %6, %11, !dbg !310
  ret i64 %12, !dbg !311
}

; Function Attrs: noinline nounwind uwtable
define dso_local i32 @never(i32 noundef %0) #0 !dbg !312 {
  %2 = alloca i32, align 4
  store i32 %0, ptr %2, align 4
  call void @llvm.dbg.declare(metadata ptr %2, metadata !313, metadata !DIExpression()), !dbg !314
  %3 = load i32, ptr %2, align 4, !dbg !315
  %4 = icmp sgt i32 %3, 0, !dbg !317
  br i1 %4, label %5, label %7, !dbg !318

5:                                                ; preds = %1
  %6 = load i32, ptr %2, align 4, !dbg !319
  ret i32 %6, !dbg !320

7:                                                ; preds = %1
  unreachable, !dbg !321
}

; Function Attrs: noinline nounwind uwtable
define dso_local zeroext i1 @overflows(i32 noundef %0, i32 noundef %1, i32 noundef %2, i32 noundef %3) #0 !dbg !322 {
  %5 = alloca i32, align 4
  %6 = alloca i32, align 4
  %7 = alloca i32, align 4
  %8 = alloca i32, align 4
  %9 = alloca i32, align 4
  %10 = alloca i32, align 4
  store i32 %0, ptr %5, align 4
  call void @llvm.dbg.declare(metadata ptr %5, metadata !323, metadata !DIExpression()), !dbg !324
  store i32 %1, ptr %6, align 4
  call void @llvm.dbg.declare(metadata ptr %6, metadata !325, metadata !DIExpression()), !dbg !326
  store i32 %2, ptr %7, align 4
  call void @llvm.dbg.declare(metadata ptr %7, metadata !327, metadata !DIExpression()), !dbg !328
  store i32 %3, ptr %8, align 4
  call void @llvm.dbg.declare(metadata ptr %8, metadata !329, metadata !DIExpression()), !dbg !330
  call void @llvm.dbg.declare(metadata ptr %9, metadata !331, metadata !DIExpression()), !dbg !332
  call void @llvm.dbg.declare(metadata ptr %10, metadata !333, metadata !DIExpression()), !dbg !334
  %11 = load i32, ptr %5, align 4, !dbg !335
  %12 = load i32, ptr %6, align 4, !dbg !336
  %13 = call { i32, i1 } @llvm.sadd.with.overflow.i32(i32 %11, i32 %12), !dbg !337
  %14 = extractvalue { i32, i1 } %13, 1, !dbg !337
  %15 = extractvalue { i32, i1 } %13, 0, !dbg !337
  store i32 %15, ptr %9, align 4, !dbg !337
  %16 = zext i1 %14 to i32, !dbg !337
  %17 = load i32, ptr %5, align 4, !dbg !338
  %18 = load i32, ptr %6, align 4, !dbg !339
  %19 = call { i32, i1 } @llvm.ssub.with.overflow.i32(i32 %17, i32 %18), !dbg !340
  %20 = extractvalue { i32, i1 } %19, 1, !dbg !340
  %21 = extractvalue { i32, i1 } %19, 0, !dbg !340
  store i32 %21, ptr %9, align 4, !dbg !340
  %22 = zext i1 %20 to i32, !dbg !340
  %23 = or i32 %16, %22, !dbg !341
  %24 = load i32, ptr %5, align 4, !dbg !342
  %25 = load i32, ptr %6, align 4, !dbg !343
  %26 = call { i32, i1 } @llvm.smul.with.overflow.i32(i32 %24, i32 %25), !dbg !344
  %27 = extractvalue { i32, i1 } %26, 1, !dbg !344
  %28 = extractvalue { i32, i1 } %26, 0, !dbg !344
  store i32 %28, ptr %9, align 4, !dbg !344
  %29 = zext i1 %27 to i32, !dbg !344
  %30 = or i32 %23, %29, !dbg !345
  %31 = load i32, ptr %7, align 4, !dbg !346
  %32 = load i32, ptr %8, align 4, !dbg !347
  %33 = call { i32, i1 } @llvm.uadd.with.overflow.i32(i32 %31, i32 %32), !dbg !348
  %34 = extractvalue { i32, i1 } %33, 1, !dbg !348
  %35 = extractvalue { i32, i1 } %33, 0, !dbg !348
  store i32 %35, ptr %10, align 4, !dbg !348
  %36 = zext i1 %34 to i32, !dbg !348
  %37 = or i32 %30, %36, !dbg !349
  %38 = load i32, ptr %7, align 4, !dbg !350
  %39 = load i32, ptr %8, align 4, !dbg !351
  %40 = call { i32, i1 } @llvm.usub.with.overflow.i32(i32 %38, i32 %39), !dbg !352
  %41 = extractvalue { i32, i1 } %40, 1, !dbg !352
  %42 = extractvalue { i32, i1 } %40, 0, !dbg !352
  store i32 %42, ptr %10, align 4, !dbg !352
  %43 = zext i1 %41 to i32, !dbg !352
  %44 = or i32 %37, %43, !dbg !353
  %45 = load i32, ptr %7, align 4, !dbg !354
  %46 = load i32, ptr %8, align 4, !dbg !355
  %47 = call { i32, i1 } @llvm.umul.with.overflow.i32(i32 %45, i32 %46), !dbg !356
  %48 = extractvalue { i32, i1 } %47, 1, !dbg !356
  %49 = extractvalue { i32, i1 } %47, 0, !dbg !356
  store i32 %49, ptr %10, align 4, !dbg !356
  %50 = zext i1 %48 to i32, !dbg !356
  %51 = or i32 %44, %50, !dbg !357
  %52 = icmp ne i32 %51, 0, !dbg !337
  ret i1 %52, !dbg !358
}

; Function Attrs: nocallback nofree nosync nounwind speculatable willreturn memory(none)
declare { i32, i1 } @llvm.sadd.with.overflow.i32(i32, i32) #1

; Function Attrs: nocallback nofree nosync nounwind speculatable willreturn memory(none)
declare { i32, i1 } @llvm.ssub.with.overflow.i32(i32, i32) #1

; Function Attrs: nocallback nofree nosync nounwind speculatable willreturn memory(none)
declare { i32, i1 } @llvm.smul.with.overflow.i32(i32, i32) #1

; Function Attrs: nocallback nofree nosync nounwind speculatable willreturn memory(none)
declare { i32, i1 } @llvm.uadd.with.overflow.i32(i32, i32) #1

; Function Attrs: nocallback nofree nosync nounwind speculatable willreturn memory(none)
declare { i32, i1 } @llvm.usub.with.overflow.i32(i32, i32) #1

; Function Attrs: nocallback nofree nosync nounwind speculatable willreturn memory(none)
declare { i32, i1 } @llvm.umul.with.overflow.i32(i32, i32) #1

; Function Attrs: noinline nounwind uwtable
define dso_local i32 @swapped(i32 noundef %0) #0 !dbg !359 {
  %2 = alloca i32, align 4
  store i32 %0, ptr %2, align 4
  call void @llvm.dbg.declare(metadata ptr %2, metadata !362, metadata !DIExpression()), !dbg !363
  %3 = load i32, ptr %2, align 4, !dbg !364
  %4 = call i32 @llvm.bswap.i32(i32 %3), !dbg !365
  %5 = load i32, ptr %2, align 4, !dbg !366
  %6 = shl i32 %5, 7, !dbg !367
  %7 = load i32, ptr %2, align 4, !dbg !368
  %8 = lshr i32 %7, 25, !dbg !369
  %9 = or i32 %6, %8, !dbg !370
  %10 = add i32 %4, %9, !dbg !371
  %11 = load i32, ptr %2, align 4, !dbg !372
  %12 = or i32 %11, 1, !dbg !373
  %13 = call i32 @llvm.ctlz.i32(i32 %12, i1 true), !dbg !374
  %14 = add i32 %10, %13, !dbg !375
  ret i32 %14, !dbg !376
}

; Function Attrs: nocallback nofree nosync nounwind speculatable willreturn memory(none)
declare i32 @llvm.bswap.i32(i32) #1

; Function Attrs: nocallback nofree nosync nounwind speculatable willreturn memory(none)
declare i32 @llvm.ctlz.i32(i32, i1 immarg) #1

attributes #0 = { noinline nounwind uwtable "frame-pointer"="all" "min-legal-vector-width"="0" "no-trapping-math"="true" "stack-protector-buffer-size"="8" "target-cpu"="x86-64" "target-features"="+cmov,+cx8,+fxsr,+mmx,+sse,+sse2,+x87" "tune-cpu"="generic" }
attributes #1 = { nocallback nofree nosync nounwind speculatable willreturn memory(none) }
attributes #2 = { nocallback nofree nounwind willreturn memory(argmem: readwrite) }
attributes #3 = { nocallback nofree nounwind willreturn memory(argmem: write) }
attributes #4 = { "frame-pointer"="all" "no-trapping-math"="true" "stack-protector-buffer-size"="8" "target-cpu"="x86-64" "target-features"="+cmov,+cx8,+fxsr,+mmx,+sse,+sse2,+x87" "tune-cpu"="generic" }

!llvm.dbg.cu = !{!2}
!llvm.module.flags = !{!24, !25, !26, !27, !28, !29, !30}
!llvm.ident = !{!31}

!0 = !DIGlobalVariableExpression(var: !1, expr: !DIExpression())
!1 = distinct !DIGlobalVariable(name: "masks", scope: !2, file: !3, line: 11, type: !20, isLocal: true, isDefinition: true)
!2 = distinct !DICompileUnit(language: DW_LANG_C11, file: !3, producer: "Ubuntu clang version 18.1.3 (1ubuntu1)", isOptimized: false, runtimeVersion: 0, emissionKind: FullDebug, retainedTypes: !4, globals: !17, splitDebugInlining: false, nameTableKind: None)
!3 = !DIFile(filename: "ops.c", directory: ".", checksumkind: CSK_MD5, checksum: "241d6e2879b90375f0920094d1e6854b")
!4 = !{!5, !6, !11, !14}
!5 = !DIBasicType(name: "int", size: 32, encoding: DW_ATE_signed)
!6 = !DIDerivedType(tag: DW_TAG_typedef, name: "uint8_t", file: !7, line: 24, baseType: !8)
!7 = !DIFile(filename: "/usr/include/x86_64-linux-gnu/bits/stdint-uintn.h", directory: "", checksumkind: CSK_MD5, checksum: "256fcabbefa27ca8cf5e6d37525e6e16")
!8 = !DIDerivedType(tag: DW_TAG_typedef, name: "__uint8_t", file: !9, line: 38, baseType: !10)
!9 = !DIFile(filename: "/usr/include/x86_64-linux-gnu/bits/types.h", directory: "", checksumkind: CSK_MD5, checksum: "e1865d9fe29fe1b5ced550b7ba458f9e")
!10 = !DIBasicType(name: "unsigned char", size: 8, encoding: DW_ATE_unsigned_char)
!11 = !DIDerivedType(tag: DW_TAG_typedef, name: "uint64_t", file: !7, line: 27, baseType: !12)
!12 = !DIDerivedType(tag: DW_TAG_typedef, name: "__uint64_t", file: !9, line: 45, baseType: !13)
!13 = !DIBasicType(name: "unsigned long", size: 64, encoding: DW_ATE_unsigned)
!14 = !DIDerivedType(tag: DW_TAG_typedef, name: "uint32_t", file: !7, line: 26, baseType: !15)
!15 = !DIDerivedType(tag: DW_TAG_typedef, name: "__uint32_t", file: !9, line: 42, baseType: !16)
!16 = !DIBasicType(name: "unsigned int", size: 32, encoding: DW_ATE_unsigned)
!17 = !{!18, !0}
!18 = !DIGlobalVariableExpression(var: !19, expr: !DIExpression())
!19 = distinct !DIGlobalVariable(name: "calls", scope: !2, file: !3, line: 12, type: !5, isLocal: true, isDefinition: true)
!20 = !DICompositeType(tag: DW_TAG_array_type, baseType: !21, size: 32, elements: !22)
!21 = !DIDerivedType(tag: DW_TAG_const_type, baseType: !6)
!22 = !{!23}
!23 = !DISubrange(count: 4)
!24 = !{i32 7, !"Dwarf Version", i32 5}
!25 = !{i32 2, !"Debug Info Version", i32 3}
!26 = !{i32 1, !"wchar_size", i32 4}
!27 = !{i32 8, !"PIC Level", i32 2}
!28 = !{i32 7, !"PIE Level", i32 2}
!29 = !{i32 7, !"uwtable", i32 2}
!30 = !{i32 7, !"frame-pointer", i32 2}
!31 = !{!"Ubuntu clang version 18.1.3 (1ubuntu1)"}
!32 = distinct !DISubprogram(name: "signed_ops", scope: !3, file: !3, line: 16, type: !33, scopeLine: 16, flags: DIFlagPrototyped, spFlags: DISPFlagDefinition, unit: !2, retainedNodes: !38)
!33 = !DISubroutineType(types: !34)
!34 = !{!35, !35, !35}
!35 = !DIDerivedType(tag: DW_TAG_typedef, name: "int32_t", file: !36, line: 26, baseType: !37)
!36 = !DIFile(filename: "/usr/include/x86_64-linux-gnu/bits/stdint-intn.h", directory: "", checksumkind: CSK_MD5, checksum: "649b383a60bfa3eb90e85840b2b0be20")
!37 = !DIDerivedType(tag: DW_TAG_typedef, name: "__int32_t", file: !9, line: 41, baseType: !5)
!38 = !{}
!39 = !DILocalVariable(name: "a", arg: 1, scope: !32, file: !3, line: 16, type: !35)
!40 = !DILocation(line: 16, column: 28, scope: !32)
!41 = !DILocalVariable(name: "b", arg: 2, scope: !32, file: !3, line: 16, type: !35)
!42 = !DILocation(line: 16, column: 39, scope: !32)
!43 = !DILocalVariable(name: "sum", scope: !32, file: !3, line: 17, type: !35)
!44 = !DILocation(line: 17, column: 11, scope: !32)
!45 = !DILocation(line: 17, column: 17, scope: !32)
!46 = !DILocation(line: 17, column: 21, scope: !32)
!47 = !DILocation(line: 17, column: 19, scope: !32)
!48 = !DILocation(line: 17, column: 25, scope: !32)
!49 = !DILocation(line: 17, column: 29, scope: !32)
!50 = !DILocation(line: 17, column: 27, scope: !32)
!51 = !DILocation(line: 17, column: 23, scope: !32)
!52 = !DILocation(line: 18, column: 7, scope: !53)
!53 = distinct !DILexicalBlock(scope: !32, file: !3, line: 18, column: 7)
!54 = !DILocation(line: 18, column: 9, scope: !53)
!55 = !DILocation(line: 18, column: 7, scope: !32)
!56 = !DILocation(line: 18, column: 22, scope: !53)
!57 = !DILocation(line: 18, column: 26, scope: !53)
!58 = !DILocation(line: 18, column: 24, scope: !53)
!59 = !DILocation(line: 18, column: 30, scope: !53)
!60 = !DILocation(line: 18, column: 34, scope: !53)
!61 = !DILocation(line: 18, column: 32, scope: !53)
!62 = !DILocation(line: 18, column: 28, scope: !53)
!63 = !DILocation(line: 18, column: 19, scope: !53)
!64 = !DILocation(line: 18, column: 15, scope: !53)
!65 = !DILocation(line: 19, column: 11, scope: !32)
!66 = !DILocation(line: 19, column: 19, scope: !32)
!67 = !DILocation(line: 19, column: 21, scope: !32)
!68 = !DILocation(line: 19, column: 15, scope: !32)
!69 = !DILocation(line: 19, column: 30, scope: !32)
!70 = !DILocation(line: 19, column: 32, scope: !32)
!71 = !DILocation(line: 19, column: 27, scope: !32)
!72 = !DILocation(line: 19, column: 41, scope: !32)
!73 = !DILocation(line: 19, column: 40, scope: !32)
!74 = !DILocation(line: 19, column: 38, scope: !32)
!75 = !DILocation(line: 19, column: 46, scope: !32)
!76 = !DILocation(line: 19, column: 45, scope: !32)
!77 = !DILocation(line: 19, column: 43, scope: !32)
!78 = !DILocation(line: 19, column: 3, scope: !32)
!79 = distinct !DISubprogram(name: "unsigned_ops", scope: !3, file: !3, line: 22, type: !80, scopeLine: 22, flags: DIFlagPrototyped, spFlags: DISPFlagDefinition, unit: !2, retainedNodes: !38)
!80 = !DISubroutineType(types: !81)
!81 = !{!11, !11, !11}
!82 = !DILocalVariable(name: "a", arg: 1, scope: !79, file: !3, line: 22, type: !11)
!83 = !DILocation(line: 22, column: 32, scope: !79)
!84 = !DILocalVariable(name: "b", arg: 2, scope: !79, file: !3, line: 22, type: !11)
!85 = !DILocation(line: 22, column: 44, scope: !79)
!86 = !DILocalVariable(name: "sum", scope: !79, file: !3, line: 23, type: !11)
!87 = !DILocation(line: 23, column: 12, scope: !79)
!88 = !DILocation(line: 23, column: 18, scope: !79)
!89 = !DILocation(line: 23, column: 22, scope: !79)
!90 = !DILocation(line: 23, column: 20, scope: !79)
!91 = !DILocation(line: 23, column: 26, scope: !79)
!92 = !DILocation(line: 23, column: 30, scope: !79)
!93 = !DILocation(line: 23, column: 28, scope: !79)
!94 = !DILocation(line: 23, column: 24, scope: !79)
!95 = !DILocation(line: 24, column: 7, scope: !96)
!96 = distinct !DILexicalBlock(scope: !79, file: !3, line: 24, column: 7)
!97 = !DILocation(line: 24, column: 7, scope: !79)
!98 = !DILocation(line: 24, column: 17, scope: !96)
!99 = !DILocation(line: 24, column: 21, scope: !96)
!100 = !DILocation(line: 24, column: 19, scope: !96)
!101 = !DILocation(line: 24, column: 25, scope: !96)
!102 = !DILocation(line: 24, column: 29, scope: !96)
!103 = !DILocation(line: 24, column: 27, scope: !96)
!104 = !DILocation(line: 24, column: 23, scope: !96)
!105 = !DILocation(line: 24, column: 14, scope: !96)
!106 = !DILocation(line: 24, column: 10, scope: !96)
!107 = !DILocation(line: 25, column: 11, scope: !79)
!108 = !DILocation(line: 25, column: 15, scope: !79)
!109 = !DILocation(line: 25, column: 22, scope: !79)
!110 = !DILocation(line: 25, column: 24, scope: !79)
!111 = !DILocation(line: 25, column: 20, scope: !79)
!112 = !DILocation(line: 25, column: 32, scope: !79)
!113 = !DILocation(line: 25, column: 30, scope: !79)
!114 = !DILocation(line: 25, column: 3, scope: !79)
!115 = distinct !DISubprogram(name: "compares", scope: !3, file: !3, line: 28, type: !116, scopeLine: 28, flags: DIFlagPrototyped, spFlags: DISPFlagDefinition, unit: !2, retainedNodes: !38)
!116 = !DISubroutineType(types: !117)
!117 = !{!118, !35, !35, !14, !14}
!118 = !DIBasicType(name: "_Bool", size: 8, encoding: DW_ATE_boolean)
!119 = !DILocalVariable(name: "a", arg: 1, scope: !115, file: !3, line: 28, type: !35)
!120 = !DILocation(line: 28, column: 23, scope: !115)
!121 = !DILocalVariable(name: "b", arg: 2, scope: !115, file: !3, line: 28, type: !35)
!122 = !DILocation(line: 28, column: 34, scope: !115)
!123 = !DILocalVariable(name: "c", arg: 3, scope: !115, file: !3, line: 28, type: !14)
!124 = !DILocation(line: 28, column: 46, scope: !115)
!125 = !DILocalVariable(name: "d", arg: 4, scope: !115, file: !3, line: 28, type: !14)
!126 = !DILocation(line: 28, column: 58, scope: !115)
!127 = !DILocation(line: 29, column: 11, scope: !115)
!128 = !DILocation(line: 29, column: 15, scope: !115)
!129 = !DILocation(line: 29, column: 13, scope: !115)
!130 = !DILocation(line: 29, column: 17, scope: !115)
!131 = !DILocation(line: 29, column: 20, scope: !115)
!132 = !DILocation(line: 29, column: 25, scope: !115)
!133 = !DILocation(line: 29, column: 22, scope: !115)
!134 = !DILocation(line: 29, column: 27, scope: !115)
!135 = !DILocation(line: 29, column: 30, scope: !115)
!136 = !DILocation(line: 29, column: 34, scope: !115)
!137 = !DILocation(line: 29, column: 32, scope: !115)
!138 = !DILocation(line: 29, column: 36, scope: !115)
!139 = !DILocation(line: 29, column: 39, scope: !115)
!140 = !DILocation(line: 29, column: 44, scope: !115)
!141 = !DILocation(line: 29, column: 41, scope: !115)
!142 = !DILocation(line: 29, column: 46, scope: !115)
!143 = !DILocation(line: 29, column: 49, scope: !115)
!144 = !DILocation(line: 29, column: 54, scope: !115)
!145 = !DILocation(line: 29, column: 51, scope: !115)
!146 = !DILocation(line: 29, column: 57, scope: !115)
!147 = !DILocation(line: 30, column: 11, scope: !115)
!148 = !DILocation(line: 30, column: 15, scope: !115)
!149 = !DILocation(line: 30, column: 13, scope: !115)
!150 = !DILocation(line: 30, column: 17, scope: !115)
!151 = !DILocation(line: 30, column: 20, scope: !115)
!152 = !DILocation(line: 30, column: 25, scope: !115)
!153 = !DILocation(line: 30, column: 22, scope: !115)
!154 = !DILocation(line: 30, column: 27, scope: !115)
!155 = !DILocation(line: 30, column: 30, scope: !115)
!156 = !DILocation(line: 30, column: 34, scope: !115)
!157 = !DILocation(line: 30, column: 32, scope: !115)
!158 = !DILocation(line: 30, column: 36, scope: !115)
!159 = !DILocation(line: 30, column: 39, scope: !115)
!160 = !DILocation(line: 30, column: 44, scope: !115)
!161 = !DILocation(line: 30, column: 41, scope: !115)
!162 = !DILocation(line: 30, column: 46, scope: !115)
!163 = !DILocation(line: 30, column: 49, scope: !115)
!164 = !DILocation(line: 30, column: 54, scope: !115)
!165 = !DILocation(line: 30, column: 51, scope: !115)
!166 = !DILocation(line: 29, column: 3, scope: !115)
!167 = distinct !DISubprogram(name: "widths", scope: !3, file: !3, line: 33, type: !168, scopeLine: 33, flags: DIFlagPrototyped, spFlags: DISPFlagDefinition, unit: !2, retainedNodes: !38)
!168 = !DISubroutineType(types: !169)
!169 = !{!5, !6, !170, !173}
!170 = !DIDerivedType(tag: DW_TAG_typedef, name: "int16_t", file: !36, line: 25, baseType: !171)
!171 = !DIDerivedType(tag: DW_TAG_typedef, name: "__int16_t", file: !9, line: 39, baseType: !172)
!172 = !DIBasicType(name: "short", size: 16, encoding: DW_ATE_signed)
!173 = !DIDerivedType(tag: DW_TAG_typedef, name: "int64_t", file: !36, line: 27, baseType: !174)
!174 = !DIDerivedType(tag: DW_TAG_typedef, name: "__int64_t", file: !9, line: 44, baseType: !175)
!175 = !DIBasicType(name: "long", size: 64, encoding: DW_ATE_signed)
!176 = !DILocalVariable(name: "a", arg: 1, scope: !167, file: !3, line: 33, type: !6)
!177 = !DILocation(line: 33, column: 20, scope: !167)
!178 = !DILocalVariable(name: "b", arg: 2, scope: !167, file: !3, line: 33, type: !170)
!179 = !DILocation(line: 33, column: 31, scope: !167)
!180 = !DILocalVariable(name: "c", arg: 3, scope: !167, file: !3, line: 33, type: !173)
!181 = !DILocation(line: 33, column: 42, scope: !167)
!182 = !DILocation(line: 34, column: 15, scope: !167)
!183 = !DILocation(line: 34, column: 10, scope: !167)
!184 = !DILocation(line: 34, column: 24, scope: !167)
!185 = !DILocation(line: 34, column: 19, scope: !167)
!186 = !DILocation(line: 34, column: 17, scope: !167)
!187 = !DILocation(line: 34, column: 33, scope: !167)
!188 = !DILocation(line: 34, column: 28, scope: !167)
!189 = !DILocation(line: 34, column: 26, scope: !167)
!190 = !DILocation(line: 34, column: 51, scope: !167)
!191 = !DILocation(line: 34, column: 42, scope: !167)
!192 = !DILocation(line: 34, column: 37, scope: !167)
!193 = !DILocation(line: 34, column: 35, scope: !167)
!194 = !DILocation(line: 34, column: 3, scope: !167)
!195 = distinct !DISubprogram(name: "length_of", scope: !3, file: !3, line: 38, type: !196, scopeLine: 38, flags: DIFlagPrototyped, spFlags: DISPFlagDefinition, unit: !2, retainedNodes: !38)
!196 = !DISubroutineType(types: !197)
!197 = !{!5, !5}
!198 = !DILocalVariable(name: "first", arg: 1, scope: !195, file: !3, line: 38, type: !5)
!199 = !DILocation(line: 38, column: 19, scope: !195)
!200 = !DILocation(line: 39, column: 11, scope: !195)
!201 = !DILocation(line: 39, column: 17, scope: !195)
!202 = !DILocation(line: 39, column: 3, scope: !195)
!203 = !DILocation(line: 41, column: 5, scope: !204)
!204 = distinct !DILexicalBlock(scope: !195, file: !3, line: 39, column: 23)
!205 = !DILocation(line: 43, column: 5, scope: !204)
!206 = !DILocation(line: 45, column: 5, scope: !204)
!207 = !DILocation(line: 47, column: 5, scope: !204)
!208 = !DILocation(line: 49, column: 5, scope: !204)
!209 = !DILocation(line: 51, column: 5, scope: !204)
!210 = !DILocation(line: 53, column: 1, scope: !195)
!211 = distinct !DISubprogram(name: "pick", scope: !3, file: !3, line: 55, type: !212, scopeLine: 55, flags: DIFlagPrototyped, spFlags: DISPFlagDefinition, unit: !2, retainedNodes: !38)
!212 = !DISubroutineType(types: !213)
!213 = !{!14, !118, !14, !14}
!214 = !DILocalVariable(name: "which", arg: 1, scope: !211, file: !3, line: 55, type: !118)
!215 = !DILocation(line: 55, column: 20, scope: !211)
!216 = !DILocalVariable(name: "a", arg: 2, scope: !211, file: !3, line: 55, type: !14)
!217 = !DILocation(line: 55, column: 36, scope: !211)
!218 = !DILocalVariable(name: "b", arg: 3, scope: !211, file: !3, line: 55, type: !14)
!219 = !DILocation(line: 55, column: 48, scope: !211)
!220 = !DILocation(line: 55, column: 60, scope: !211)
!221 = !DILocation(line: 55, column: 68, scope: !211)
!222 = !DILocation(line: 55, column: 72, scope: !211)
!223 = !DILocation(line: 55, column: 53, scope: !211)
!224 = distinct !DISubprogram(name: "sum_bytes", scope: !3, file: !3, line: 57, type: !225, scopeLine: 57, flags: DIFlagPrototyped, spFlags: DISPFlagDefinition, unit: !2, retainedNodes: !38)
!225 = !DISubroutineType(types: !226)
!226 = !{!5, !227, !229}
!227 = !DIDerivedType(tag: DW_TAG_restrict_type, baseType: !228)
!228 = !DIDerivedType(tag: DW_TAG_pointer_type, baseType: !21, size: 64)
!229 = !DIDerivedType(tag: DW_TAG_typedef, name: "size_t", file: !230, line: 18, baseType: !13)
!230 = !DIFile(filename: "/usr/lib/llvm-18/lib/clang/18/include/__stddef_size_t.h", directory: "", checksumkind: CSK_MD5, checksum: "2c44e821a2b1951cde2eb0fb2e656867")
!231 = !DILocalVariable(name: "buf", arg: 1, scope: !224, file: !3, line: 57, type: !227)
!232 = !DILocation(line: 57, column: 39, scope: !224)
!233 = !DILocalVariable(name: "n", arg: 2, scope: !224, file: !3, line: 57, type: !229)
!234 = !DILocation(line: 57, column: 51, scope: !224)
!235 = !DILocalVariable(name: "total", scope: !224, file: !3, line: 58, type: !5)
!236 = !DILocation(line: 58, column: 7, scope: !224)
!237 = !DILocalVariable(name: "i", scope: !238, file: !3, line: 59, type: !229)
!238 = distinct !DILexicalBlock(scope: !224, file: !3, line: 59, column: 3)
!239 = !DILocation(line: 59, column: 15, scope: !238)
!240 = !DILocation(line: 59, column: 8, scope: !238)
!241 = !DILocation(line: 59, column: 22, scope: !242)
!242 = distinct !DILexicalBlock(scope: !238, file: !3, line: 59, column: 3)
!243 = !DILocation(line: 59, column: 26, scope: !242)
!244 = !DILocation(line: 59, column: 24, scope: !242)
!245 = !DILocation(line: 59, column: 3, scope: !238)
!246 = !DILocation(line: 59, column: 43, scope: !242)
!247 = !DILocation(line: 59, column: 47, scope: !242)
!248 = !DILocation(line: 59, column: 58, scope: !242)
!249 = !DILocation(line: 59, column: 60, scope: !242)
!250 = !DILocation(line: 59, column: 52, scope: !242)
!251 = !DILocation(line: 59, column: 50, scope: !242)
!252 = !DILocation(line: 59, column: 40, scope: !242)
!253 = !DILocation(line: 59, column: 34, scope: !242)
!254 = !DILocation(line: 59, column: 30, scope: !242)
!255 = !DILocation(line: 59, column: 3, scope: !242)
!256 = distinct !{!256, !245, !257, !258}
!257 = !DILocation(line: 59, column: 63, scope: !238)
!258 = !{!"llvm.loop.mustprogress"}
!259 = !DILocation(line: 60, column: 8, scope: !224)
!260 = !DILocation(line: 61, column: 10, scope: !224)
!261 = !DILocation(line: 61, column: 18, scope: !224)
!262 = !DILocation(line: 61, column: 16, scope: !224)
!263 = !DILocation(line: 61, column: 3, scope: !224)
!264 = distinct !DISubprogram(name: "read_pair", scope: !3, file: !3, line: 64, type: !265, scopeLine: 64, flags: DIFlagPrototyped, spFlags: DISPFlagDefinition, unit: !2, retainedNodes: !38)
!265 = !DISubroutineType(types: !266)
!266 = !{!14, !267}
!267 = !DIDerivedType(tag: DW_TAG_pointer_type, baseType: !268, size: 64)
!268 = !DIDerivedType(tag: DW_TAG_const_type, baseType: !269)
!269 = distinct !DICompositeType(tag: DW_TAG_structure_type, name: "pair", file: !3, line: 5, size: 128, elements: !270)
!270 = !{!271, !272, !273}
!271 = !DIDerivedType(tag: DW_TAG_member, name: "tag", scope: !269, file: !3, line: 6, baseType: !6, size: 8)
!272 = !DIDerivedType(tag: DW_TAG_member, name: "len", scope: !269, file: !3, line: 7, baseType: !14, size: 32, offset: 32)
!273 = !DIDerivedType(tag: DW_TAG_member, name: "data", scope: !269, file: !3, line: 8, baseType: !228, size: 64, offset: 64)
!274 = !DILocalVariable(name: "p", arg: 1, scope: !264, file: !3, line: 64, type: !267)
!275 = !DILocation(line: 64, column: 39, scope: !264)
!276 = !DILocalVariable(name: "local", scope: !264, file: !3, line: 65, type: !269)
!277 = !DILocation(line: 65, column: 15, scope: !264)
!278 = !DILocation(line: 65, column: 24, scope: !264)
!279 = !DILocation(line: 65, column: 23, scope: !264)
!280 = !DILocalVariable(name: "zero", scope: !264, file: !3, line: 66, type: !281)
!281 = !DICompositeType(tag: DW_TAG_array_type, baseType: !6, size: 128, elements: !282)
!282 = !{!283}
!283 = !DISubrange(count: 16)
!284 = !DILocation(line: 66, column: 11, scope: !264)
!285 = !DILocation(line: 67, column: 16, scope: !264)
!286 = !DILocation(line: 67, column: 10, scope: !264)
!287 = !DILocation(line: 67, column: 29, scope: !264)
!288 = !DILocation(line: 67, column: 41, scope: !264)
!289 = !DILocation(line: 67, column: 35, scope: !264)
!290 = !DILocation(line: 67, column: 33, scope: !264)
!291 = !DILocation(line: 67, column: 62, scope: !264)
!292 = !DILocation(line: 67, column: 56, scope: !264)
!293 = !DILocation(line: 67, column: 66, scope: !264)
!294 = !DILocation(line: 67, column: 51, scope: !264)
!295 = !DILocation(line: 67, column: 49, scope: !264)
!296 = !DILocation(line: 67, column: 74, scope: !264)
!297 = !DILocation(line: 67, column: 3, scope: !264)
!298 = distinct !DISubprogram(name: "addresses", scope: !3, file: !3, line: 70, type: !299, scopeLine: 70, flags: DIFlagPrototyped, spFlags: DISPFlagDefinition, unit: !2, retainedNodes: !38)
!299 = !DISubroutineType(types: !300)
!300 = !{!11, !228, !228}
!301 = !DILocalVariable(name: "p", arg: 1, scope: !298, file: !3, line: 70, type: !228)
!302 = !DILocation(line: 70, column: 35, scope: !298)
!303 = !DILocalVariable(name: "q", arg: 2, scope: !298, file: !3, line: 70, type: !228)
!304 = !DILocation(line: 70, column: 53, scope: !298)
!305 = !DILocation(line: 71, column: 20, scope: !298)
!306 = !DILocation(line: 71, column: 10, scope: !298)
!307 = !DILocation(line: 71, column: 35, scope: !298)
!308 = !DILocation(line: 71, column: 39, scope: !298)
!309 = !DILocation(line: 71, column: 37, scope: !298)
!310 = !DILocation(line: 71, column: 22, scope: !298)
!311 = !DILocation(line: 71, column: 3, scope: !298)
!312 = distinct !DISubprogram(name: "never", scope: !3, file: !3, line: 74, type: !196, scopeLine: 74, flags: DIFlagPrototyped, spFlags: DISPFlagDefinition, unit: !2, retainedNodes: !38)
!313 = !DILocalVariable(name: "x", arg: 1, scope: !312, file: !3, line: 74, type: !5)
!314 = !DILocation(line: 74, column: 15, scope: !312)
!315 = !DILocation(line: 75, column: 7, scope: !316)
!316 = distinct !DILexicalBlock(scope: !312, file: !3, line: 75, column: 7)
!317 = !DILocation(line: 75, column: 9, scope: !316)
!318 = !DILocation(line: 75, column: 7, scope: !312)
!319 = !DILocation(line: 75, column: 21, scope: !316)
!320 = !DILocation(line: 75, column: 14, scope: !316)
!321 = !DILocation(line: 76, column: 3, scope: !312)
!322 = distinct !DISubprogram(name: "overflows", scope: !3, file: !3, line: 79, type: !116, scopeLine: 79, flags: DIFlagPrototyped, spFlags: DISPFlagDefinition, unit: !2, retainedNodes: !38)
!323 = !DILocalVariable(name: "a", arg: 1, scope: !322, file: !3, line: 79, type: !35)
!324 = !DILocation(line: 79, column: 24, scope: !322)
!325 = !DILocalVariable(name: "b", arg: 2, scope: !322, file: !3, line: 79, type: !35)
!326 = !DILocation(line: 79, column: 35, scope: !322)
!327 = !DILocalVariable(name: "c", arg: 3, scope: !322, file: !3, line: 79, type: !14)
!328 = !DILocation(line: 79, column: 47, scope: !322)
!329 = !DILocalVariable(name: "d", arg: 4, scope: !322, file: !3, line: 79, type: !14)
!330 = !DILocation(line: 79, column: 59, scope: !322)
!331 = !DILocalVariable(name: "r", scope: !322, file: !3, line: 80, type: !35)
!332 = !DILocation(line: 80, column: 11, scope: !322)
!333 = !DILocalVariable(name: "u", scope: !322, file: !3, line: 81, type: !14)
!334 = !DILocation(line: 81, column: 12, scope: !322)
!335 = !DILocation(line: 82, column: 33, scope: !322)
!336 = !DILocation(line: 82, column: 36, scope: !322)
!337 = !DILocation(line: 82, column: 10, scope: !322)
!338 = !DILocation(line: 82, column: 68, scope: !322)
!339 = !DILocation(line: 82, column: 71, scope: !322)
!340 = !DILocation(line: 82, column: 45, scope: !322)
!341 = !DILocation(line: 82, column: 43, scope: !322)
!342 = !DILocation(line: 83, column: 33, scope: !322)
!343 = !DILocation(line: 83, column: 36, scope: !322)
!344 = !DILocation(line: 83, column: 10, scope: !322)
!345 = !DILocation(line: 82, column: 78, scope: !322)
!346 = !DILocation(line: 83, column: 68, scope: !322)
!347 = !DILocation(line: 83, column: 71, scope: !322)
!348 = !DILocation(line: 83, column: 45, scope: !322)
!349 = !DILocation(line: 83, column: 43, scope: !322)
!350 = !DILocation(line: 84, column: 33, scope: !322)
!351 = !DILocation(line: 84, column: 36, scope: !322)
!352 = !DILocation(line: 84, column: 10, scope: !322)
!353 = !DILocation(line: 83, column: 78, scope: !322)
!354 = !DILocation(line: 84, column: 68, scope: !322)
!355 = !DILocation(line: 84, column: 71, scope: !322)
!356 = !DILocation(line: 84, column: 45, scope: !322)
!357 = !DILocation(line: 84, column: 43, scope: !322)
!358 = !DILocation(line: 82, column: 3, scope: !322)
!359 = distinct !DISubprogram(name: "swapped", scope: !3, file: !3, line: 87, type: !360, scopeLine: 87, flags: DIFlagPrototyped, spFlags: DISPFlagDefinition, unit: !2, retainedNodes: !38)
!360 = !DISubroutineType(types: !361)
!361 = !{!14, !14}
!362 = !DILocalVariable(name: "x", arg: 1, scope: !359, file: !3, line: 87, type: !14)
!363 = !DILocation(line: 87, column: 27, scope: !359)
!364 = !DILocation(line: 88, column: 28, scope: !359)
!365 = !DILocation(line: 88, column: 10, scope: !359)
!366 = !DILocation(line: 88, column: 34, scope: !359)
!367 = !DILocation(line: 88, column: 36, scope: !359)
!368 = !DILocation(line: 88, column: 43, scope: !359)
!369 = !DILocation(line: 88, column: 45, scope: !359)
!370 = !DILocation(line: 88, column: 41, scope: !359)
!371 = !DILocation(line: 88, column: 31, scope: !359)
!372 = !DILocation(line: 88, column: 78, scope: !359)
!373 = !DILocation(line: 88, column: 80, scope: !359)
!374 = !DILocation(line: 88, column: 64, scope: !359)
!375 = !DILocation(line: 88, column: 52, scope: !359)
!376 = !DILocation(line: 88, column: 3, scope: !359)
