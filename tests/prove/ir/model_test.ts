// `src/prove/ir/model.ts` on what the three compilers write for the functions
// of `tests/fixtures/prove-ir/text/<compiler>/ops.*`. Each row pins the inputs
// to numbers and asks z3 how the function ends. The expected ends are worked
// from the source, never from the model.
import { Suite } from "nish/testing"
import { readTextOrNull } from "../../../src/core/fs"
import { proveAsk } from "../../../src/prove/ask"
import { IrModel, irModelFunction } from "../../../src/prove/ir/model"
import { irTextRead } from "../../../src/prove/ir/text"
import { irBodyRead } from "../../../src/prove/ir/textbody"
import { IrFact, IrFactKind, IrFacts, IrFunction, IrLength, IrModule, IrTypeKind } from "../../../src/prove/ir/types"
import { ProvePanic } from "../../../src/prove/smt"

/** What rustc puts before a function's name in this crate. */
const RUST: string = "_RNvCsdivg0KezTFz_3ops"

/** The longest array a row may pass, in elements. */
const LONGEST: i64 = 1000

/** A function, and a row for each call of it: its arguments, then how it ends. */
class Case {
  compiler: string
  symbol: string
  rows: string[][]
  constructor(compiler: string, symbol: string, rows: string[][]) {
    this.compiler = compiler
    this.symbol = symbol
    this.rows = rows
  }
}

/** The parts of a text between the separators. */
const parts = (text: string, by: string): string[] => {
  const out: string[] = []
  let rest = text
  for (let at = rest.indexOf(by); at >= 0; at = rest.indexOf(by)) {
    out.push(rest.slice(0, at))
    rest = rest.slice(at + 1)
  }
  if (rest !== "") {
    out.push(rest)
  }
  return out
}

const fact = (name: string, kind: IrFactKind, bits: i32, min: string, max: string): IrFact => {
  const f = new IrFact(name, kind)
  f.bits = bits
  f.min = min
  f.max = max
  f.signed = min !== "0"
  return f
}

const smallest = (bits: i32): string => {
  if (bits === 8) {
    return "-128"
  }
  if (bits === 16) {
    return "-32768"
  }
  return bits === 32 ? "-2147483648" : "-9223372036854775808"
}

const largest = (bits: i32): string => {
  if (bits === 8) {
    return "127"
  }
  if (bits === 16) {
    return "32767"
  }
  return bits === 32 ? "2147483647" : "9223372036854775807"
}

/** What the source's types say of a fixture's parameters: every number its type holds, and arrays of bytes. */
const factsOf = (m: IrModule, fn: IrFunction): IrFacts => {
  const names = irBodyRead(m, fn).expect("the body is read").params
  const facts: IrFact[] = []
  for (let i = 0; i < names.length; i++) {
    const name = names[i]
    if (name === "" || (i > 0 && names[i - 1] === name)) {
      continue
    }
    const type = fn.params[i].type
    if (type.kind === IrTypeKind.Ptr) {
      const bytes = fact(name, IrFactKind.Array, 8, "0", "255")
      bytes.length = fn.name === "sum_bytes" ? IrLength.Param : IrLength.Own
      bytes.lengthParam = fn.name === "sum_bytes" ? "n" : ""
      bytes.maxLength = LONGEST
      facts.push(bytes)
    } else if (name === "width") {
      const width = fact(name, IrFactKind.Enum, 32, "0", "0")
      width.members = ["0", "1", "2"]
      facts.push(width)
    } else if (type.bits === 1) {
      facts.push(fact(name, IrFactKind.Bool, 1, "0", "1"))
    } else {
      facts.push(fact(name, IrFactKind.Int, type.bits, smallest(type.bits), largest(type.bits)))
    }
  }
  return new IrFacts(facts)
}

const named = (kind: string, list: ProvePanic[], names: string[], texts: string[], script: string[]): void => {
  for (const p of list) {
    const id = `q${names.length}`
    script.push(`(define-fun ${id} () Bool ${p.term})`)
    names.push(id)
    texts.push(`${kind}${p.what}`)
  }
}

/** Pins every input to a row's arguments. A byte array is written `1,2,3`, and an empty one `-`. */
const pin = (model: IrModel, args: string[], script: string[]): void => {
  for (let i = 0; i < args.length; i++) {
    const input = model.inputs[i]
    if (input.value !== "") {
      script.push(`(assert (= ${input.value} ((_ int2bv ${input.bits}) ${args[i]})))`)
      continue
    }
    const bytes = args[i] === "-" ? "" : args[i]
    const list = parts(bytes, ",")
    script.push(`(assert (= ${input.length} (_ bv${list.length} 64)))`)
    for (let j = 0; j < list.length; j++) {
      script.push(`(assert (= (select ${input.bytes} (_ bv${j} 64)) (_ bv${list[j]} 8)))`)
    }
  }
}

/** Models a function once, and asks how it ends on each row's arguments. */
const ends = (t: Suite, label: string, modules: IrModule[], name: string, facts: IrFacts, rows: string[][]): void => {
  const made = irModelFunction(modules, name, facts)
  if (made.isErr()) {
    for (const r of rows) {
      t.eqStr(`${label}(${r[0]})`, made.error, r[1])
    }
    return
  }
  const model = made.value
  const names: string[] = []
  const kinds: string[] = []
  const defs: string[] = []
  named("fault: ", model.faults, names, kinds, defs)
  named("overrun: ", model.overruns, names, kinds, defs)
  named("panic: ", model.panics, names, kinds, defs)
  defs.push(`(define-fun live () Bool ${model.returned})`)
  names.push("live")
  const script: string[] = [model.script.join("\n"), defs.join("\n")]
  if (model.bits > 0) {
    script.push(`(define-fun res () Int (bv2nat ${model.result}))`)
    names.push("res")
  }
  for (let i = 0; i < rows.length; i++) {
    script.push("(push)")
    pin(model, parts(rows[i][0], " "), script)
    script.push(`(echo "@@Q${i}")\n(check-sat)\n(get-value (${names.join(" ")}))\n(pop)`)
  }
  const run = proveAsk(`${script.join("\n")}\n`, rows.length).expect("z3 takes the script")
  for (let i = 0; i < rows.length; i++) {
    const got = run.answers[i]
    let end = got.result === "sat" ? "nothing" : got.result
    for (let j = kinds.length - 1; j >= 0; j--) {
      const met = got.value(names[j])
      if (met !== null && met === "true") {
        end = kinds[j]
      }
    }
    const live = got.value("live")
    if (end === "nothing" && live !== null && live === "true") {
      const res = got.value("res")
      end = res === null ? "returns" : res
    }
    t.eqStr(`${label}(${rows[i][0]})`, end, rows[i][1])
  }
}

/** An array of that many ones. */
const ones = (count: i32): string => {
  const list: string[] = []
  for (let i = 0; i < count; i++) {
    list.push("1")
  }
  return list.join(",")
}

const fixtureCases = (): Case[] => [
  new Case("nish", "signedOps", [
    ["1 2", "4294967286"],
    ["7 2", "4294967262"],
    ["-7 3", "4294967276"],
    ["5 -4", "140"],
    ["9 0", "4294967223"],
    ["1 -2147483648", "panic: a call of @nish_panic_overflow"],
  ]),
  new Case("nish", "unsignedOps", [
    ["100 60", "8"],
    ["100 0", "0"],
  ]),
  new Case("nish", "wrapped", [["2147483647 5", "2147483622"]]),
  new Case("nish", "widthOf", [
    ["0", "1"],
    ["1", "2"],
    ["2", "4"],
    ["3", "unsat"],
  ]),
  new Case("nish", "lengthOf", [
    ["128", "4"],
    ["-64", "9"],
    ["0", "1"],
    ["192", "8"],
    ["64", "2"],
    ["256", "2"],
  ]),
  new Case("nish", "put", [["1,2 0 5", "nish/ops.ll:200: UNSUPPORTED a store into buf, an array parameter"]]),
  new Case("nish", "sum", [
    ["-", "0"],
    ["200,100,7", "307"],
    [ones(256), "256"],
    [ones(257), "overrun: the loop"],
  ]),
  new Case("nish", "greet", [
    ["-", "nish/ops.ll:251: UNSUPPORTED the parameter name, which is not laid out as an array"],
  ]),
  new Case("nish", "nish_main", [
    ["", "nish/ops.ll:262: UNSUPPORTED a call of @nish_arena_mark, which no file defines"],
  ]),
  new Case("nish", "main", [
    ["", "nish/ops.ll:305: UNSUPPORTED parameter 1 of the IR function, which no parameter in the source names"],
  ]),
  new Case("clang", "signed_ops", [
    ["7 2", "4294967288"],
    ["-7 3", "116"],
    ["6 0", "3"],
    ["5 -2", "4294966522"],
    ["-2147483648 -1", "fault: a add that breaks its nsw"],
  ]),
  new Case("clang", "unsigned_ops", [
    ["100 60", "8"],
    ["3 255", "64"],
    ["100 0", "0"],
  ]),
  new Case("clang", "compares", [
    ["1 2 3 4", "1"],
    ["-1 2 3 -4", "1"],
  ]),
  new Case("clang", "widths", [["200 -3 511", "963"]]),
  new Case("clang", "length_of", [
    ["128", "4"],
    ["-64", "9"],
    ["0", "1"],
    ["192", "8"],
    ["64", "2"],
    ["256", "0"],
  ]),
  new Case("clang", "pick", [
    ["1 5 6", "5"],
    ["0 5 6", "6"],
  ]),
  new Case("clang", "sum_bytes", [
    ["1,2 2", "clang/ops.ll:343: UNSUPPORTED a store into @calls, which an array parameter may be part of"],
  ]),
  new Case("clang", "read_pair", [
    ["-", "clang/ops.ll:351: UNSUPPORTED the parameter p, which is not laid out as an array"],
  ]),
  new Case("clang", "addresses", [
    ["- -", "clang/ops.ll:405: UNSUPPORTED the parameter p, which is not laid out as an array"],
  ]),
  new Case("clang", "never", [
    ["1", "1"],
    ["0", "fault: code marked unreachable"],
  ]),
  new Case("clang", "overflows", [
    ["1 2 4 3", "0"],
    ["2147483647 1 4 3", "1"],
    ["-2147483648 1 4 3", "1"],
    ["65536 65536 4 3", "1"],
    ["1 2 4294967295 1", "1"],
    ["1 2 3 4", "1"],
    ["1 2 65536 65536", "1"],
  ]),
  new Case("clang", "swapped", [
    ["0", "31"],
    ["1", "16777375"],
    ["305419896", "2457956382"],
    ["4294967295", "4294967294"],
  ]),
  new Case("clang-O2", "copied", [
    ["", "clang-O2/ops.ll:7: UNSUPPORTED parameter 1 of the IR function, which no parameter in the source names"],
  ]),
  new Case("clang-O2", "packing", [
    ["", "clang-O2/ops.ll:29: UNSUPPORTED parameter 1 of the IR function, which no parameter in the source names"],
  ]),
  new Case("clang-O2", "packed", [
    ["", "clang-O2/ops.ll:77: UNSUPPORTED parameter 1 of the IR function, which no parameter in the source names"],
  ]),
  new Case("clang-O2", "plain", [["", "clang-O2/ops.ll:117: UNSUPPORTED a call of @sink, which no file defines"]]),
  new Case("clang-O2", "half", [
    ["", "clang-O2/ops.ll:123: UNSUPPORTED parameter 1 of the IR function, which no parameter in the source names"],
  ]),
  new Case("clang-O2", "nothing", [
    ["", "clang-O2/ops.ll:133: UNSUPPORTED parameter 1 of the IR function, which no parameter in the source names"],
  ]),
  new Case("clang-O2", "given", [
    ["", "clang-O2/ops.ll:143: UNSUPPORTED parameter 1 of the IR function, which no parameter in the source names"],
  ]),
  new Case("rustc", "7checked", [
    ["7 2", "4294967295"],
    ["-7 3", "4"],
    ["7 0", "panic: a call of @_RNvNtNtCsiNekjdl96nZ_4core9panicking11panic_const23panic_const_div_by_zero"],
    ["2147483647 1", "panic: a call of @_RNvNtNtCsiNekjdl96nZ_4core9panicking11panic_const24panic_const_add_overflow"],
    ["65536 65536", "panic: a call of @_RNvNtNtCsiNekjdl96nZ_4core9panicking11panic_const24panic_const_mul_overflow"],
  ]),
  new Case("rustc", "16checked_unsigned", [
    ["2 1", "1"],
    ["1 2", "1"],
    ["3 3", "panic: a call of @_RNvNtNtCsiNekjdl96nZ_4core9panicking11panic_const24panic_const_sub_overflow"],
  ]),
  new Case("rustc", "4bits", [
    ["5 -1 0", "4294967295"],
    ["9 77 3", "4294967231"],
    ["9 77 31", "2147483638"],
    ["9 77 32", "panic: a call of @_RNvNtNtCsiNekjdl96nZ_4core9panicking11panic_const24panic_const_shl_overflow"],
  ]),
  new Case("rustc", "8wrapping", [["4294967295 2", "2"]]),
  new Case("rustc", "6option", [
    ["1 2", `rustc/ops.ll:372: UNSUPPORTED the result of @${RUST}6option, which is not an integer`],
  ]),
  new Case("rustc", "9length_of", [
    ["128", "4"],
    ["127", "2"],
    ["63", "1"],
    ["255", "8"],
  ]),
  new Case("rustc", "3put", [["1,2 0 5", "rustc/ops.ll:149: UNSUPPORTED a store into buf, an array parameter"]]),
  new Case("rustc", "3sum", [
    ["-", "0"],
    ["200,100,7", "307"],
  ]),
  new Case("rustc", "5width", [["4", "4"]]),
  new Case("rustc", "4pair", [
    ["- 1", "rustc/ops.ll:279: UNSUPPORTED the parameter p, which is not laid out as an array"],
  ]),
  new Case("rustc", "4pick", [
    ["1 -5 3", "4"],
    ["0 9 3", "9"],
  ]),
  new Case("rustc", "4stop", [
    ["0", "0"],
    ["-1", "panic: a call of @_RINvNtCs6dJFaLZZr4u_3std9panicking11begin_panicReEB4_"],
  ]),
]

/** What names the parameters `a` and `b` of `@f`. */
const debug: string = `!1 = distinct !DISubprogram(name: "f", type: !18, unit: !16)
!2 = !DIFile(filename: "f.c", directory: "/src")
!6 = !DILocalVariable(name: "a", arg: 1, scope: !1)
!7 = !DILocalVariable(name: "b", arg: 2, scope: !1)
!9 = !DILocation(line: 3, scope: !1)
!16 = distinct !DICompileUnit(file: !2, isOptimized: false)
!18 = !DISubroutineType(types: !19)
!19 = !{null, !20, !20}
!20 = !DIBasicType(name: "int", size: 32, encoding: DW_ATE_signed)
`

/** A file with `@f`, whose two i32 parameters are `a` and `b`. */
const f = (result: string, a: string, attrs: string, body: string): string =>
  `define ${result} @f(i32 ${a} %a, i32 %b) ${attrs} !dbg !1 {
  call void @llvm.dbg.value(metadata i32 %a, metadata !6, metadata !DIExpression()), !dbg !9
  call void @llvm.dbg.value(metadata i32 %b, metadata !7, metadata !DIExpression()), !dbg !9
${body}
}
${debug}`

/** How `@f` ends where `a` is at least `min`. */
const runs = (t: Suite, label: string, texts: string[], min: string, rows: string[][]): void => {
  const modules: IrModule[] = []
  for (let i = 0; i < texts.length; i++) {
    modules.push(irTextRead(`${i}.ll`, texts[i]).expect("the file is read"))
  }
  const facts = new IrFacts([
    fact("a", IrFactKind.Int, 32, min, "2147483647"),
    fact("b", IrFactKind.Int, 32, "-2147483648", "2147483647"),
  ])
  ends(t, label, modules, "f", facts, rows)
}

const any: string = "-2147483648"

/** What the entry itself refuses, and what it checks that the source must guarantee. */
const entry = (t: Suite): void => {
  const same: string = "  ret i32 %a"
  runs(t, "no file", [], any, [["1 2", ":0: UNSUPPORTED @f, in no file"]])
  runs(t, "no function", ["define i32 @g() {\n  ret i32 1\n}\n"], any, [
    ["1 2", "0.ll:0: UNSUPPORTED @f, which the file does not define"],
  ])
  runs(t, "a declaration", ["declare i32 @f(i32, i32)\n"], any, [
    ["1 2", "0.ll:0: UNSUPPORTED @f, which the file does not define"],
  ])
  runs(t, "varargs", ["define i32 @f(i32 %a, ...) {\n  ret i32 %a\n}\n"], any, [
    ["1 2", "0.ll:1: UNSUPPORTED @f, which takes any number of arguments"],
  ])
  runs(t, "plain", [f("i32", "", "", same)], any, [["-5 2", "4294967291"]])
  runs(t, "void", [f("void", "", "", "  ret void")], any, [["1 2", "returns"]])
  runs(t, "a parameter's range", [f("i32", "range(i32 0, 100)", "", same)], any, [
    ["0 2", "0"],
    ["99 2", "99"],
    ["100 2", "fault: parameter 1 of @f that breaks its range(i32 0, 100)"],
    ["-1 2", "fault: parameter 1 of @f that breaks its range(i32 0, 100)"],
  ])
  runs(t, "a fact", [f("i32", "range(i32 0, -2147483648)", "", same)], "0", [
    ["0 2", "0"],
    ["-1 2", "unsat"],
  ])
  runs(t, "a result's range", [f("range(i32 0, 100) i32", "", "", same)], any, [
    ["99 2", "99"],
    ["100 2", "fault: the result of @f that breaks its range(i32 0, 100)"],
  ])
  runs(t, "noreturn", [f("i32", "", "noreturn", same)], any, [
    ["1 2", "fault: a return from @f, which is marked noreturn"],
  ])
  runs(t, "returned", [f("i32", "returned", "", "  ret i32 %b")], any, [
    ["2 2", "2"],
    ["1 2", "fault: the result of @f that is not its returned argument"],
  ])
  runs(t, "an undefined result", [f("i32", "", "", "  ret i32 undef")], any, [
    ["1 2", "fault: the result of @f that is undefined"],
  ])
  runs(t, "a refused attribute", [f("i32", "", "speculatable", same)], any, [
    ["1 2", "0.ll:1: UNSUPPORTED the function attribute speculatable"],
  ])
  runs(t, "a layout", [`target datalayout = "E"\n${f("i32", "", "", same)}`], any, [
    ["1 2", "0.ll:1: UNSUPPORTED the data layout part E"],
  ])
  const call = f("i32", "", "", "  %v = call i32 @g(i32 %a)\n  ret i32 %v")
  runs(
    t,
    "another file",
    [`${call}declare i32 @g(i32)\n`, "define i32 @g(i32 %x) {\n  %v = add nsw i32 %x, 1\n  ret i32 %v\n}\n"],
    any,
    [
      ["4 2", "5"],
      ["2147483647 2", "fault: a add that breaks its nsw"],
    ],
  )
  runs(t, "no other file", [`${call}declare i32 @g(i32)\n`], any, [
    ["1 2", "0.ll:4: UNSUPPORTED a call of @g, which no file defines"],
  ])
}

/** A switch whose two cases go to the blocks named. */
const switched = (two: string, three: string): string =>
  f(
    "i32",
    "",
    "",
    `  switch i32 %a, label %other [
    i32 3, label %${three}
    i32 2, label %${two}
  ]
four:
  ret i32 4
eight:
  ret i32 8
other:
  ret i32 0`,
  )

/** That a changed function is told from the one it was: a model that lost the change would give both the same ends. */
const forged = (t: Suite): void => {
  runs(t, "switch", [switched("four", "eight")], any, [
    ["2 0", "4"],
    ["3 0", "8"],
    ["1 0", "0"],
    ["4 0", "0"],
  ])
  runs(t, "switch, its cases swapped", [switched("eight", "four")], any, [
    ["2 0", "8"],
    ["3 0", "4"],
    ["1 0", "0"],
    ["4 0", "0"],
  ])
  const sum = (flag: string): string => f("i32", "", "", `  %v = add ${flag} i32 %a, %b\n  ret i32 %v`)
  runs(t, "add nsw", [sum("nsw")], any, [
    ["2147483646 1", "2147483647"],
    ["2147483647 1", "fault: a add that breaks its nsw"],
  ])
  runs(t, "add", [sum("")], any, [["2147483647 1", "2147483648"]])
}

export const main = (): i32 => {
  const t = new Suite("prove/ir/model")
  for (const each of fixtureCases()) {
    const path = `tests/fixtures/prove-ir/text/${each.compiler}/ops.ll`
    const m = irTextRead(`${each.compiler}/ops.ll`, readTextOrNull(path) ?? "").expect("the fixture is read")
    const name = each.compiler === "rustc" ? `${RUST}${each.symbol}` : each.symbol
    const at: i32 = m.functionAt.get(name) ?? 0
    ends(t, `${each.compiler} ${each.symbol}`, [m], name, factsOf(m, m.functions[at]), each.rows)
  }
  entry(t)
  forged(t)
  return t.done()
}
