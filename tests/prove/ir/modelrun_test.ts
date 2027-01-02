// `src/prove/ir/modelrun.ts`: each row pins a function's arguments to numbers
// and asks z3 how the function ends. The expected ends are worked by hand.
import { Suite } from "nish/testing"
import { proveAsk } from "../../../src/prove/ask"
import { IrModelBits, IrModelCtx, IrModelVal, irModelDeclare } from "../../../src/prove/ir/modelctx"
import { irModelGlobals } from "../../../src/prove/ir/modelglobal"
import { IrModelRun, irModelBody } from "../../../src/prove/ir/modelrun"
import { irModelEnter } from "../../../src/prove/ir/modeltag"
import { irModelDefined, irModelInt } from "../../../src/prove/ir/modelvalue"
import { irTextRead } from "../../../src/prove/ir/text"
import { IrModule } from "../../../src/prove/ir/types"
import { ProvePanic } from "../../../src/prove/smt"

/** One call of `@f`: its arguments in decimal, and how it ends. */
class Row {
  name: string
  args: string[]
  want: string
  constructor(name: string, args: string[], want: string) {
    this.name = name
    this.args = args
    this.want = want
  }
}

const named = (kind: string, list: ProvePanic[], names: string[], texts: string[], script: string[]): void => {
  for (const p of list) {
    const id = `q${names.length}`
    script.push(`(define-fun ${id} () Bool ${p.term})`)
    names.push(id)
    texts.push(`${kind}${p.what}`)
  }
}

/** Parses the files, the first of which defines `@f`. */
const files = (texts: string[]): IrModule[] => {
  const all: IrModule[] = []
  for (let i = 0; i < texts.length; i++) {
    all.push(irTextRead(`${i}.ll`, texts[i]).expect("the file is read"))
  }
  return all
}

/** Runs `@f` of the first file on arguments of any value, and then asks how it ends on each row's. */
const ends = (t: Suite, texts: string[], rows: Row[]): void => {
  const c = new IrModelCtx(files(texts))
  const m = c.modules[0]
  const at: i32 = m.functionAt.get("f") ?? 0
  const fn = m.functions[at]
  irModelGlobals(c)
  const vals: IrModelVal[] = []
  const args: string[] = []
  for (const p of fn.params) {
    const term = irModelDeclare(c, `(_ BitVec ${p.type.bits})`)
    args.push(term)
    vals.push(irModelInt(new IrModelBits(p.type.bits, term, false, 0, ""), "false"))
  }
  irModelEnter(c)
  const ran = irModelBody(c, new IrModelRun(), m, fn, vals)
  if (ran.isErr()) {
    for (const r of rows) {
      t.eqStr(r.name, ran.error, r.want)
    }
    return
  }
  const val = ran.value
  irModelDefined(c, val, "the result")
  const names: string[] = []
  const kinds: string[] = []
  const defs: string[] = []
  named("fault: ", c.faults, names, kinds, defs)
  named("overrun: ", c.overruns, names, kinds, defs)
  named("panic: ", c.panics, names, kinds, defs)
  defs.push(`(define-fun live () Bool ${c.live})`)
  names.push("live")
  const script: string[] = [c.defs.join("\n"), defs.join("\n")]
  if (val.bits.term !== "") {
    script.push(`(define-fun res () Int (bv2nat ${val.bits.term}))`)
    names.push("res")
  }
  for (let i = 0; i < rows.length; i++) {
    script.push("(push)")
    for (let j = 0; j < args.length; j++) {
      script.push(`(assert (= ${args[j]} ((_ int2bv ${fn.params[j].type.bits}) ${rows[i].args[j]})))`)
    }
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
    t.eqStr(rows[i].name, end, rows[i].want)
  }
}

const one = (t: Suite, text: string, rows: Row[]): void => {
  ends(t, [text], rows)
}

/** A file that only defines `@f(i32 %a, i32 %b)`, returning an i32. */
const two = (body: string): string => `define i32 @f(i32 %a, i32 %b) {\n${body}\n}\n`

/** What `@f` is refused with, or how it ended on no argument. */
const refused = (t: Suite, name: string, text: string, want: string): void => {
  ends(t, [text], [new Row(name, ["0", "0"], want)])
}

/** The entry of a function with one variable that nothing has written. */
const unset: string = "entry:\n  %p = alloca i32, align 4\n"

/** A function whose call of `@g` is its whole body. */
const back = (attrs: string, body: string): string =>
  `define internal i32 @g(i32 %x) ${attrs} {\n${body}\n}\n${two("  %v = call i32 @g(i32 %a)\n  ret i32 %v")}`

/** One that calls a Rust panic. */
const stop = (attrs: string): string => {
  const f = back(attrs, "  call void @_RNvNtCs_4core9panicking5panic() #1\n  unreachable")
  return `${f}declare void @_RNvNtCs_4core9panicking5panic()\nattributes #1 = { noreturn }\n`
}

/** A use of a variable whose life is marked. */
const life = (start: string, body: string): string =>
  `declare void @llvm.lifetime.start.p0(i64, ptr)\ndeclare void @llvm.lifetime.end.p0(i64, ptr)\n${two(
    `${unset}${start}${body}  %v = load i32, ptr %p, align 4\n  ret i32 %v`,
  )}`

export const main = (): i32 => {
  const t = new Suite("prove/ir/modelrun")
  const branch: string = `define i32 @f(i32 %a) {
entry:
  %c = icmp ult i32 %a, 10
  br i1 %c, label %yes, label %no
no:
  ret i32 1
yes:
  ret i32 2
}
`
  one(t, branch, [
    new Row("a branch goes to its first label when the bit is set", ["9"], "2"),
    new Row("a branch goes to its second label when it is not", ["10"], "1"),
  ])

  // The cases are out of order, one is negative, two share a block, and the default comes first.
  const turn: string = `define i32 @f(i32 %a) {
entry:
  switch i32 %a, label %other [
    i32 7, label %seven
    i32 -1, label %minus
    i32 3, label %three
    i32 8, label %seven
  ]
three:
  br label %end
other:
  br label %end
seven:
  %s = phi i32 [ 70, %entry ], [ 70, %entry ]
  br label %end
minus:
  br label %end
end:
  %r = phi i32 [ 30, %three ], [ 99, %other ], [ %s, %seven ], [ 11, %minus ]
  ret i32 %r
}
`
  one(t, turn, [
    new Row("a switch takes its first case", ["7"], "70"),
    new Row("a switch takes a negative case", ["4294967295"], "11"),
    new Row("a switch takes a later, smaller case", ["3"], "30"),
    new Row("a switch takes a second case of one block", ["8"], "70"),
    new Row("a switch takes its default below a case", ["2"], "99"),
    new Row("a switch takes its default between cases", ["4"], "99"),
    new Row("a switch takes its default after the last", ["9"], "99"),
  ])

  // The Fibonacci numbers, whose two phi nodes read one another's old value.
  const swap: string = `define i32 @f(i32 %n) {
entry:
  br label %head
head:
  %i = phi i32 [ 0, %entry ], [ %i1, %body ]
  %x = phi i32 [ 1, %entry ], [ %y, %body ]
  %y = phi i32 [ 2, %entry ], [ %x, %body ]
  %go = icmp ult i32 %i, %n
  br i1 %go, label %body, label %end
body:
  %i1 = add i32 %i, 1
  br label %head
end:
  ret i32 %x
}
`
  one(t, swap, [
    new Row("no turn leaves two phis as they were", ["0"], "1"),
    new Row("one turn swaps two phis", ["1"], "2"),
    new Row("two turns swap them back", ["2"], "1"),
    new Row("the last turn a loop is run for", ["256"], "1"),
    new Row("a turn more is an overrun", ["257"], "overrun: the loop"),
  ])

  // 3 turns of the outer loop, a of the inner, each of which adds 1 through memory.
  const nest: string = `define i32 @f(i32 %a) {
entry:
  %sum = alloca i32, align 4
  %i = alloca i32, align 4
  %j = alloca i32, align 4
  store i32 0, ptr %sum, align 4
  store i32 0, ptr %i, align 4
  %small = icmp ult i32 %a, 4
  br i1 %small, label %outer, label %end
outer:
  %iv = load i32, ptr %i, align 4
  %io = icmp slt i32 %iv, 3
  br i1 %io, label %start, label %end
start:
  store i32 0, ptr %j, align 4
  br label %inner
inner:
  %jv = load i32, ptr %j, align 4
  %jo = icmp slt i32 %jv, %a
  br i1 %jo, label %add, label %next
add:
  %s = load i32, ptr %sum, align 4
  %s1 = add nsw i32 %s, 1
  store i32 %s1, ptr %sum, align 4
  %j1 = add nsw i32 %jv, 1
  store i32 %j1, ptr %j, align 4
  br label %inner
next:
  %i1 = add nsw i32 %iv, 1
  store i32 %i1, ptr %i, align 4
  br label %outer
end:
  %r = load i32, ptr %sum, align 4
  ret i32 %r
}
`
  one(t, nest, [
    new Row("an inner loop that takes no turn", ["0"], "0"),
    new Row("an inner loop in an outer one", ["2"], "6"),
    new Row("an inner loop that takes its most turns", ["3"], "9"),
    new Row("a loop jumped over", ["4"], "0"),
  ])
  const ever: string = `define i32 @f(i32 %a) {
entry:
  br label %head
head:
  br label %head
}
`
  one(t, ever, [new Row("a loop that never ends is an overrun", ["0"], "overrun: the loop")])

  // Ways of using a value that nothing wrote.
  const set: string = `${unset}  %z = icmp eq i32 %a, 0
  br i1 %z, label %w, label %u
w:
  store i32 %b, ptr %p, align 4
  br label %u
u:
  %v = load i32, ptr %p, align 4
`
  one(t, two(`${set}  ret i32 %v`), [
    new Row("memory written on this path", ["0", "5"], "5"),
    new Row("memory not written on this path", ["1", "5"], "fault: the result that is undefined"),
  ])
  one(t, two(`${set}  %k = icmp eq i32 %v, 5\n  br i1 %k, label %y, label %n\ny:\n  ret i32 1\nn:\n  ret i32 2`), [
    new Row("a branch on a written value", ["0", "5"], "1"),
    new Row("a branch on a value never written", ["1", "5"], "fault: a branch on a value that is undefined"),
  ])
  one(t, two(`${set}  switch i32 %v, label %y [ i32 5, label %n ]\ny:\n  ret i32 1\nn:\n  ret i32 2`), [
    new Row("a switch on a written value", ["0", "5"], "2"),
    new Row("a switch on a value never written", ["1", "5"], "fault: a switch on a value that is undefined"),
  ])
  one(
    t,
    `declare void @llvm.assume(i1)\n${two(`${set}  %k = icmp eq i32 %v, 5\n  call void @llvm.assume(i1 %k)\n  ret i32 1`)}`,
    [
      new Row("an assumption that holds", ["0", "5"], "1"),
      new Row("an assumption that does not", ["0", "6"], "fault: an assumption that does not hold"),
      new Row(
        "an assumption of a value never written",
        ["1", "5"],
        "fault: an assumption of a value that is undefined",
      ),
    ],
  )
  one(t, two("  %c = icmp eq i32 %a, 1\n  br i1 %c, label %x, label %y\nx:\n  unreachable\ny:\n  ret i32 %b"), [
    new Row("code marked unreachable is reached", ["1", "5"], "fault: code marked unreachable"),
    new Row("code marked unreachable is not", ["2", "5"], "5"),
  ])

  // Calls.
  const less: string = `define internal i32 @less(i32 %x, i32 %y) {
  %p = alloca i32, align 4
  store i32 %x, ptr %p, align 4
  %v = load i32, ptr %p, align 4
  %r = sub nsw i32 %v, %y
  ret i32 %r
}
`
  one(t, `${less}${two("  %x = call i32 @less(i32 %a, i32 %b)\n  %y = call i32 @less(i32 %x, i32 1)\n  ret i32 %y")}`, [
    new Row("a call gives each argument to its own parameter", ["9", "3"], "5"),
    new Row("a fault in a call is the caller's", ["2147483648", "1"], "fault: a sub that breaks its nsw"),
  ])
  const away: string = `define i32 @less(i32 %x, i32 %y) {
  %c = icmp ult i32 %x, %y
  br i1 %c, label %bad, label %good
bad:
  call void @nish_panic()
  unreachable
good:
  %r = sub i32 %x, %y
  ret i32 %r
}
declare void @nish_panic() #0
attributes #0 = { noreturn }
`
  ends(
    t,
    [`declare i32 @less(i32, i32)\n${two("  %x = call i32 @less(i32 %a, i32 %b)\n  ret i32 %x")}`, away],
    [
      new Row("a call into another file", ["9", "3"], "6"),
      new Row("a panic in another file", ["3", "9"], "panic: a call of @nish_panic"),
    ],
  )
  one(
    t,
    `define internal void @set(ptr %p, i32 %v) {\n  store i32 %v, ptr %p, align 4\n  ret void\n}\n${two(
      `${unset}  call void @set(ptr %p, i32 %b)\n  %v = load i32, ptr %p, align 4\n  ret i32 %v`,
    )}`,
    [new Row("a call stores into its caller's variable", ["1", "5"], "5")],
  )
  const inside: string = `define internal ptr @own() {\n  %p = alloca i32, align 4\n  store i32 1, ptr %p, align 4\n  ret ptr %p\n}\n`
  one(t, `${inside}${two("  %p = call ptr @own()\n  %v = load i32, ptr %p, align 4\n  ret i32 %v")}`, [
    new Row("a variable of a call that has ended", ["1", "5"], "fault: a load of %p, which is not alive"),
  ])
  one(
    t,
    `define internal i32 @see(ptr %p) {\n  %v = load i32, ptr %p, align 4\n  ret i32 %v\n}\n${two(
      `${unset}  store i32 %b, ptr %p, align 4\n  %v = tail call i32 @see(ptr %p)\n  ret i32 %v`,
    )}`,
    [
      new Row(
        "a tail call that reads its caller's variable",
        ["1", "5"],
        "fault: a read of %p, a local of the function that made the tail call",
      ),
    ],
  )
  one(t, back("noreturn", "  ret i32 %x"), [
    new Row(
      "a return from a function that promised not to",
      ["1", "5"],
      "fault: a return from @g, which is marked noreturn",
    ),
  ])
  const first = (attrs: string, ret: string): string =>
    `define internal i32 @g(i32 ${attrs} %x, i32 %y) {\n  ret i32 %${ret}\n}\n${two("  %v = call i32 @g(i32 %a, i32 %b)\n  ret i32 %v")}`
  one(t, first("returned", "y"), [
    new Row("a returned argument that is", ["5", "5"], "5"),
    new Row("a returned argument that is not", ["1", "5"], "fault: the result of @g that is not its returned argument"),
  ])
  one(
    t,
    `define internal range(i32 0, 6) i32 @g(i32 %x) {\n  ret i32 %x\n}\n${two("  %v = call i32 @g(i32 %a)\n  ret i32 %v")}`,
    [
      new Row("a result within its range", ["5", "0"], "5"),
      new Row("a result past its range", ["6", "0"], "fault: the result of @g that breaks its range(i32 0, 6)"),
    ],
  )
  one(
    t,
    `define internal i32 @g(i32 range(i32 2, 6) %x) {\n  ret i32 7\n}\n${two("  %v = call i32 @g(i32 %a)\n  ret i32 %v")}`,
    [
      new Row("an argument within its range", ["2", "0"], "7"),
      new Row("an argument below its range", ["1", "0"], "fault: argument 1 of @g that breaks its range(i32 2, 6)"),
    ],
  )

  // Panics, and the promises they break.
  const symbol = "_RNvNtCs_4core9panicking5panic"
  one(t, stop(""), [new Row("a Rust panic", ["1", "5"], `panic: a call of @${symbol}`)])
  one(t, stop("nounwind"), [
    new Row(
      "a panic that unwinds where that is ruled out",
      ["1", "5"],
      `fault: a call of @${symbol} in a function promised not to unwind`,
    ),
  ])
  one(t, stop("willreturn"), [
    new Row(
      "a panic where a return is promised",
      ["1", "5"],
      `fault: a call of @${symbol} in a function promised to return`,
    ),
  ])
  one(
    t,
    `declare void @llvm.trap() #0\nattributes #0 = { cold noreturn nounwind }\n${two("  %c = icmp eq i32 %a, 1\n  br i1 %c, label %x, label %y\nx:\n  call void @llvm.trap()\n  unreachable\ny:\n  ret i32 %b")}`,
    [new Row("a trap", ["1", "5"], "panic: a call of @llvm.trap"), new Row("no trap", ["2", "5"], "5")],
  )

  // Intrinsics that act on memory.
  const copy = (name: string, from: string, size: string, more: string): string =>
    `declare void @llvm.${name}.p0.p0.i64(ptr, ptr, i64, i1)\n${two(`  %p = alloca [3 x i32], align 4
  %q = getelementptr inbounds [3 x i32], ptr %p, i64 0, i64 1
  %e = getelementptr inbounds [3 x i32], ptr %p, i64 0, i64 2
  store i32 %a, ptr %p, align 4
  store i32 %b, ptr %q, align 4
  call void @llvm.${name}.p0.p0.i64(ptr align 4 ${from === "p" ? "%q" : "%p"}, ptr align 4 %${from}, i64 ${size}, i1 ${more})
  %v = load i32, ptr %q, align 4
  ret i32 %v`)}`
  one(t, copy("memmove", "p", "8", "false"), [new Row("a memmove between ranges that overlap", ["1", "5"], "1")])
  one(t, copy("memcpy", "p", "8", "false"), [
    new Row("a memcpy between ranges that overlap", ["1", "5"], "fault: a memcpy between ranges that overlap"),
  ])
  one(t, copy("memcpy", "p", "4", "false"), [new Row("a memcpy between ranges that touch", ["1", "5"], "1")])
  refused(t, "a volatile copy", copy("memcpy", "p", "4", "true"), "0.ll:8: UNSUPPORTED a volatile llvm.memcpy")
  one(
    t,
    `declare void @llvm.memset.p0.i64(ptr, i8, i64, i1)\n${two(
      `${unset}  call void @llvm.memset.p0.i64(ptr align 4 %p, i8 1, i64 4, i1 false)\n  %v = load i32, ptr %p, align 4\n  ret i32 %v`,
    )}`,
    [new Row("a memset", ["1", "5"], "16843009")],
  )
  const begin = "  call void @llvm.lifetime.start.p0(i64 4, ptr %p)\n"
  const finish = "  call void @llvm.lifetime.end.p0(i64 4, ptr %p)\n"
  const write = "  store i32 %b, ptr %p, align 4\n"
  one(t, life(begin, write), [new Row("a variable used while it is alive", ["1", "5"], "5")])
  one(t, life(write, begin), [
    new Row("a variable written before its life starts", ["1", "5"], "fault: a store of %p, which is not alive"),
  ])
  one(t, life(begin, `${write}${finish}`), [
    new Row("a variable read after its life ended", ["1", "5"], "fault: a load of %p, which is not alive"),
  ])
  one(t, life(begin, `${write}${begin}`), [
    new Row("a new life forgets what was written", ["1", "5"], "fault: the result that is undefined"),
  ])
  refused(
    t,
    "the life of what is not a variable",
    `declare void @llvm.lifetime.start.p0(i64, ptr)\n@g = global i32 0\n${two("  call void @llvm.lifetime.start.p0(i64 4, ptr @g)\n  ret i32 0")}`,
    "0.ll:4: UNSUPPORTED llvm.lifetime.start of anything but a variable",
  )
  one(
    t,
    `declare i32 @llvm.smax.i32(i32, i32)\n${two("  %v = call range(i32 0, 9) i32 @llvm.smax.i32(i32 %a, i32 noundef %b)\n  ret i32 %v")}`,
    [
      new Row("a smax", ["1", "5"], "5"),
      new Row("a smax of a negative", ["4294967295", "0"], "0"),
      new Row(
        "an intrinsic's result past its range",
        ["1", "9"],
        "fault: the result of llvm.smax that breaks its range(i32 0, 9)",
      ),
    ],
  )

  // What is not modelled is named.
  refused(
    t,
    "a function that calls itself",
    two("  %v = call i32 @f(i32 %a, i32 %b)\n  ret i32 %v"),
    "0.ll:2: UNSUPPORTED a call of @f, which calls itself",
  )
  refused(
    t,
    "a call of what no file defines",
    `declare i32 @far(i32)\n${two("  %v = call i32 @far(i32 %a)\n  ret i32 %v")}`,
    "0.ll:3: UNSUPPORTED a call of @far, which no file defines",
  )
  refused(
    t,
    "a call with an argument too many",
    `${less}${two("  %v = call i32 @less(i32 %a, i32 %b, i32 1)\n  ret i32 %v")}`,
    "0.ll:9: UNSUPPORTED a call of @less whose arguments do not fit it",
  )
  refused(
    t,
    "a call with an argument of another type",
    `${less}${two("  %v = call i32 @less(i32 %a, i64 1)\n  ret i32 %v")}`,
    "0.ll:9: UNSUPPORTED a call of @less whose arguments do not fit it",
  )
  refused(
    t,
    "a call that wants another result",
    `${less}${two("  %v = call i64 @less(i32 %a, i32 1)\n  ret i32 0")}`,
    "0.ll:9: UNSUPPORTED a call of @less whose arguments do not fit it",
  )
  refused(
    t,
    "a phi without a value for a way in",
    "define i32 @f(i32 %a, i32 %b) {\nentry:\n  br label %x\nx:\n  %v = phi i32 [ 1, %y ]\n  ret i32 %v\ny:\n  br label %x\n}\n",
    "0.ll:3: UNSUPPORTED %v, a phi with no value for the block %entry",
  )
  // A promise an argument makes ends with the call.
  const lent = (attr: string, gives: string): string =>
    `define internal ptr @g(ptr ${attr} %q) {
  store i32 5, ptr %q, align 4
  ret ptr ${gives}
}
define i32 @f(i32 %a, i32 %b) {
${unset}  %r = call ptr @g(ptr %p)
  store i32 %b, ptr %p, align 4
  %v = load i32, ptr %p, align 4
  ret i32 %v
}
`
  one(t, lent("noalias", "null"), [
    new Row("a store by the caller after a call that had the only pointer", ["0", "3"], "3"),
  ])
  refused(
    t,
    "a call that keeps what it promised not to",
    lent("nocapture", "%q"),
    "0.ll:8: UNSUPPORTED a pointer kept by a call that promised not to capture it",
  )

  // A phi's value is worked out on its own way in, and on no other.
  one(
    t,
    `@w = constant [3 x i32] zeroinitializer
${two(`entry:
  %c = icmp eq i32 %a, 0
  br i1 %c, label %y, label %x
x:
  br label %y
y:
  %p = phi ptr [ @w, %entry ], [ getelementptr inbounds ([3 x i32], ptr @w, i64 0, i64 4), %x ]
  ret i32 1`)}`,
    [
      new Row("the way in whose constant is an element of the array", ["0", "0"], "1"),
      new Row("the way in whose constant is past its end", ["1", "0"], "fault: an address computed outside @w"),
    ],
  )

  one(
    t,
    two(
      "entry:\n  switch i32 %a, label %d [\n    i32 1, label %x\n    i32 2, label %x\n  ]\nx:\n  ret i32 1\nd:\n  unreachable",
    ),
    [
      new Row("a switch whose default is unreachable, on its first case", ["1", "0"], "1"),
      new Row("and on its last", ["2", "0"], "1"),
      new Row("and on neither", ["3", "0"], "fault: code marked unreachable"),
    ],
  )

  refused(
    t,
    "a return that promises something",
    `${two("  ret i32 %a, !range !0")}!0 = !{i32 0, i32 9}\n`,
    "0.ll:2: UNSUPPORTED the attachment !range on ret",
  )
  // The refusal is where the two paths meet, not where the last one left.
  refused(
    t,
    "a variable that holds a pointer on one path and a number on another",
    two(`entry:
  %p = alloca i64, align 8
  %c = icmp eq i32 %a, 0
  br i1 %c, label %x, label %y
x:
  store ptr %p, ptr %p, align 8
  br label %z
y:
  store i64 1, ptr %p, align 8
  br label %z
z:
  ret i32 1`),
    "0.ll:12: UNSUPPORTED memory that holds a pointer on one path and an integer on another",
  )
  return t.done()
}
