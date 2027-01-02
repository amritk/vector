import { Suite } from "nish/testing"
import { split } from "nish/text"
import { realpathOrNull } from "../../../src/core/fs"
import { fromHex, toHex } from "../../../src/core/hex"
import { runProcess } from "../../../src/core/process"
import { irNishRun } from "../../../src/prove/ir/nishrun"
import { IrAnswer, IrEnd, IrInput, IrInputArg } from "../../../src/prove/ir/types"
import { ProveFn, ProveProgram } from "../../../src/prove/program"
import { proveLoad } from "../../../src/prove/prove"

const NISH: string = ".nish/bin/nish"
const CALLS: string = "tests/fixtures/prove-ir/nish/calls.ts"
const FAKE: string = "tests/fixtures/prove-ir/nish/fake.sh"
const IMPORTS: string = "tests/fixtures/prove-ir/nish/imports.ts"

const fnOf = (program: ProveProgram, name: string): ProveFn => {
  for (const m of program.modules) {
    const f = m.fn(name)
    if (f !== null) {
      return f
    }
  }
  panic(`no function ${name}`)
}

/** `name=value`, `name:bytes` or `name@other`, or `name@other:bytes`, which is refused. */
const argOf = (text: string): IrInputArg => {
  const value = split(text, "=")
  if (value.length === 2) {
    return new IrInputArg(value[0], value[1], [])
  }
  const held = split(text, ":")
  const same = split(held[0], "@")
  const arg = new IrInputArg(same[0], "", held.length === 2 ? fromHex(held[1]).expect("bytes in hex") : [])
  arg.sameAs = same.length === 2 ? same[1] : ""
  return arg
}

const inputOf = (text: string): IrInput => {
  const args: IrInputArg[] = []
  for (const a of split(text, " ")) {
    if (a.length > 0) {
      args.push(argOf(a))
    }
  }
  return new IrInput(args)
}

const shown = (a: IrAnswer): string => {
  const arrays: string[] = []
  for (const bytes of a.arrays) {
    arrays.push(`[${toHex(bytes)}]`)
  }
  const end = a.end === IrEnd.Returned ? "returned" : a.end === IrEnd.Panicked ? "panicked" : "faulted"
  return `${end} ${a.result}${a.message} ${arrays.join("")}`
}

const ran = (nish: string, program: ProveProgram, name: string, inputs: string[]): string[] => {
  const given: IrInput[] = []
  for (const i of inputs) {
    given.push(inputOf(i))
  }
  const answers = irNishRun(nish, program, fnOf(program, name), given)
  if (answers.isErr()) {
    return [answers.error]
  }
  const out: string[] = []
  for (const a of answers.value) {
    out.push(shown(a))
  }
  return out
}

const row = (t: Suite, name: string, got: string, want: string): void => {
  if (!t.ok(name, got === want)) {
    console.error(`  got  ${got}\n  want ${want}`)
  }
}

/** Calls `name` on each row's input, in one program. */
const table = (t: Suite, program: ProveProgram, name: string, rows: string[][]): void => {
  const inputs: string[] = []
  for (const r of rows) {
    inputs.push(r[0])
  }
  const got = ran(NISH, program, name, inputs)
  t.ok(`${name} answers every input`, got.length === rows.length)
  for (let i = 0; i < rows.length; i++) {
    row(t, `${name} on ${rows[i][0]}`, i < got.length ? got[i] : "nothing", rows[i][1])
  }
}

/**
 * What `own` of a program with a folder `std/` does, loaded from that
 * program's folder: a module's path is relative to where vector is run.
 */
const runOwnStd = (nish: string): i32 => {
  const program = proveLoad(nish, "main.ts").expect("main.ts loads")
  console.log(
    `${ran(nish, program, "own", ["n=4"]).join(";")}|${ran(nish, program, "base64EncodedLength", ["n=4"]).join(";")}`,
  )
  const outside = proveLoad(nish, "../beside.ts").expect("../beside.ts loads")
  console.log(ran(nish, outside, "beside", ["n=4"]).join(";"))
  return 0
}

const SCALARS: string = "a=-1 b=-9223372036854775808 c=255 d=65535 e=4294967295"

export const main = (): i32 => {
  if (process.argv.length > 1 && process.argv[1].startsWith("/")) {
    return runOwnStd(process.argv[1])
  }
  const t = new Suite("prove/ir/nishrun")
  const program = proveLoad(NISH, CALLS).expect("calls.ts loads")

  // A function that writes, and one that panics before it does.
  table(t, program, "swapIn", [
    ["buf:010203 at=1 v=255", "returned 2 [01ff03]"],
    ["buf:010203 at=3 v=9", "panicked index out of range: 3 >= 3 "],
    ["buf: at=0 v=9", "panicked index out of range: 0 >= 0 "],
    ["buf:07 at=0 v=0", "returned 7 [00]"],
  ])

  // One array given twice: the write through `to` shows in what `from` reads.
  table(t, program, "copyPlus", [
    ["from:0a14 to:0000 other:", "returned 20 [0a14][0b15][]"],
    ["from:0a14 to@from other:", "returned 21 [0b15][0b15][]"],
    ["from: to: other:0100000002000000", "returned 2 [][][0100000002000000]"],
  ])
  table(t, program, "three", [
    ["a:0102 b:0304 c:0506", "returned 6 [0502][0305][0506]"],
    ["a:0102 b@a c@b", "returned 5 [0505][0505][0505]"],
    ["a:0102 b:0304 c@b", "returned 3 [0502][0303][0303]"],
    ["a:0102 b:0304 c@a", "returned 2 [0502][0305][0502]"],
  ])

  // Every width, each way.
  table(t, program, "scalars", [
    [`${SCALARS} f=18446744073709551615 g=1 h=-2`, "returned 18446744073709551615 "],
    [`a=1 b=2 c=4 d=8 e=16 f=0 g=0 h=5`, "returned 26 "],
  ])
  table(t, program, "same64", [
    ["x=-9223372036854775808", "returned -9223372036854775808 "],
    ["x=9223372036854775807", "returned 9223372036854775807 "],
  ])
  table(t, program, "not", [
    ["b=0", "returned 1 "],
    ["b=1", "returned 0 "],
  ])
  table(t, program, "nextKind", [
    ["k=-3 ks:0400000009000000 mode=1", "returned 4 [fdfffffffdffffff]"],
    ["k=9 ks:00000000 mode=0", "returned 9 [09000000]"],
    ["k=0 ks:fdffffff mode=1", "returned -3 [00000000]"],
  ])
  table(t, program, "fill", [
    [
      "a:00000000 b:0000 c:0000000000000000 d:0001 e:07000000 f:0000000000000000",
      "returned  [feffffff][0201][0807060504030201][0100][07000000][0700000000000000]",
    ],
  ])
  table(t, program, "grow", [
    ["xs:", "returned  [07000000]"],
    ["xs:01000000", "returned  [0100000007000000]"],
  ])
  table(t, program, "firstKind", [["ks:00000000", "returned 0 [00000000]"]])
  table(t, program, "twice", [["n=3", "returned 5 "]])
  table(t, program, "alias", [["k=1 ks:0000000001000000", "returned 2 [0000000001000000]"]])
  table(t, program, "stray", [["n=3", "returned 3 "]])
  table(t, program, "noise", [["", "returned  "]])
  row(t, "no input has no answer", ran(NISH, program, "twice", []).join(";"), "")

  // Two members with one value are one value.
  table(t, program, "dup", [
    ["d=1 ds:", "returned 1 []"],
    ["d=1 ds:0200000001000000", "returned 2 [0200000001000000]"],
  ])

  // A module is imported by the path the compiler knows it by, links and all.
  const imports = proveLoad(NISH, IMPORTS).expect("imports.ts loads")
  table(t, imports, "base64EncodedLength", [["n=4", "returned 8 "]])
  table(t, imports, "throughLink", [["n=4", "returned 6 "]])
  const linked = proveLoad(NISH, "tests/fixtures/prove-ir/nish/linked/file.ts").expect("file.ts loads")
  table(t, linked, "throughLink", [["n=4", "returned 5 "]])
  const absolute = realpathOrNull("tests/fixtures/prove-ir/nish/beside.ts") ?? ""
  table(t, proveLoad(NISH, absolute).expect("beside.ts loads"), "beside", [["n=4", "returned 5 "]])
  const self = realpathOrNull("/proc/self/exe") ?? ""
  const nish = realpathOrNull(NISH) ?? ""
  const script = 'cd tests/fixtures/prove-ir/nish/own && exec "$0" "$1"'
  const own = runProcess(["sh", "-c", script, self, nish], "", 60000).expect("the test runs itself")
  row(
    t,
    "a module that could be nish's own is refused, and one outside the working folder is found",
    own.stdout,
    "returned 5 |UNSUPPORTED module std/base64.ts: it could be nish's own or the file of that path\nreturned 5 \n",
  )
  const whole: string[][] = [
    ["program", "inProgram"],
    ["top", "aboveTop"],
  ]
  for (const r of whole) {
    const path = `tests/fixtures/prove-ir/nish/${r[0]}.ts`
    row(
      t,
      `a module that is a program of its own is refused: ${r[0]}`,
      ran(NISH, proveLoad(NISH, path).expect("it loads"), r[1], ["n=1"]).join(";"),
      `UNSUPPORTED module ${path}: it is a program of its own, with a main or top-level statements, so no other can import it`,
    )
  }
  const inner = proveLoad(NISH, "tests/fixtures/prove-ir/nish/private.ts").expect("private.ts loads")
  table(t, inner, "usesMain", [["n=4", "returned 7 "]])

  // A panic, a fault and a program that stops itself are told apart.
  table(t, program, "stop", [
    ["n=0", "returned 0 "],
    ["n=1", "panicked told to "],
    ["n=4", "faulted stopped by signal 11 "],
  ])

  // What no program is sure to do, from a stand-in for the compiler.
  const fake: string[][] = [
    ["n=1", "cannot tell what stop does on input 0: the run-time may have stopped it: before\nnish: out of memory"],
    ["n=2", "cannot tell what stop does on input 0: the run-time may have stopped it: nish: out of memory"],
    [
      "n=10",
      "cannot tell what stop does on input 0: the run-time may have stopped it: nish: the compact-class arena cannot reserve its 15 GiB range",
    ],
    ["n=8", "cannot tell what stop does on input 0: the run-time may have stopped it: nish: out of memory\nafter"],
    ["n=3", "cannot tell what stop does on input 0: the run-time may have stopped it: workingnish: out of memory"],
    [
      "n=12",
      "cannot tell what stop does on input 0: the run-time may have stopped it: nish/sync/shm: lend of 8 bytes found no memory",
    ],
    ["n=14", "cannot tell what stop does on input 0: the run-time may have stopped it: workingnish/sync/shm: lend"],
    ["n=13", "panicked nish/sync/ring: release without a record "],
    [
      "n=4,n=4,n=4,n=4,n=4",
      "faulted stopped by signal 4 ;faulted stopped by signal 5 ;faulted stopped by signal 6 ;faulted stopped by signal 7 ;faulted stopped by signal 8 ",
    ],
    ["n=5", "cannot tell what stop does on input 0: it ended with status 1 and no answer"],
    ["n=6", "cannot tell what stop does on input 0: it ended with status 139 and no answer"],
    ["n=9", "cannot tell what stop does on input 0: it ended with status 137 and no answer"],
  ]
  for (const r of fake) {
    row(t, `a program that ends as ${r[0]} says`, ran(FAKE, program, "stop", split(r[0], ",")).join(";"), r[1])
  }
  t.ok("a result that is no number is refused", ran(FAKE, program, "stop", ["n=7"]).join(";").startsWith("cannot tell"))

  // The stand-in's program panics with its own path, which is in the folder.
  const where = irNishRun(FAKE, program, fnOf(program, "stop"), [inputOf("n=11")]).expect("it panics")
  const bin = where[0].message
  t.ok("the program was in a temporary folder", bin.indexOf("/vector-ir-") >= 0 && bin.endsWith("/main"))
  t.ok("the folder is removed", realpathOrNull(bin.substring(0, bin.length - 5)) === null)

  const refused: string[][] = [
    ["stop", "n=2", "cannot tell what stop does on input 0: it ended with status 0 and no answer"],
    ["stop", "n=3", "cannot tell what stop does on input 0: it ended with status 1 and no answer"],
    ["stop", "n=5", "cannot tell what stop does on input 0: it did not end within 10 seconds"],
    ["secret", "x=1", "UNSUPPORTED function secret: it is not exported, so a program cannot call it"],
    ["any<i32>", "ks:", "UNSUPPORTED function any<i32>: vector does not run an instance of a generic function"],
    ["text", "s=1", "UNSUPPORTED parameter s of text: vector knows no facts about string"],
    ["half", "x=1", "UNSUPPORTED result of half: vector cannot read f64 back from a program"],
    ["bytes", "n=1", "UNSUPPORTED result of bytes: vector cannot read u8[] back from a program"],
    [
      "hidden",
      "h=0",
      "input 0 of hidden, parameter h: UNSUPPORTED enum Hidden: it is not exported, so a program cannot pass or print it",
    ],
    ["swapIn", "buf:01 at=0", "swapIn has 3 parameters, and input 0 gives 2"],
    ["swapIn", "buf:01 at=0 v=0 w=0", "swapIn has 3 parameters, and input 0 gives 4"],
    ["swapIn", "buf:01 v=0 at=0", "input 0 of swapIn, parameter v: the source has another parameter at place 2"],
    ["swapIn", "buf:01 at=0 v=256", "input 0 of swapIn, parameter v: 256 is no value of u8"],
    ["swapIn", "buf:01 at= v=0", "input 0 of swapIn, parameter at: nothing is no value of i32"],
    ["swapIn", "buf=1 at=0 v=0", "input 0 of swapIn, parameter buf: it is an array, and was given a value"],
    ["swapIn", "buf:01 at:01 v=0", "input 0 of swapIn, parameter at: it is no array, and was given one"],
    ["swapIn", "buf:01 at@buf v=0", "input 0 of swapIn, parameter at: it is no array, and was given one"],
    ["nextKind", "k=5 ks: mode=0", "input 0 of nextKind, parameter k: 5 is no value of Kind"],
    ["nextKind", "k=4 ks:05000000 mode=0", "input 0 of nextKind, parameter ks: 5 is no value of Kind"],
    ["nextKind", "k=4 ks:040000 mode=0", "input 0 of nextKind, parameter ks: 3 bytes are no whole number of Kind"],
    ["fill", "a: b: c: d:02 e: f:", "input 0 of fill, parameter d: 2 is no value of boolean"],
    ["fill", "a: b: c: d: e:0a000000 f:", "input 0 of fill, parameter e: 10 is no value of integer<1, 9>"],
    ["copyPlus", "from: to: other@to", "input 0 of copyPlus, parameter other: it cannot be the same array as to"],
    ["copyPlus", "from@to to: other:", "input 0 of copyPlus, parameter from: it cannot be the same array as to"],
    ["copyPlus", "from@from to: other:", "input 0 of copyPlus, parameter from: it cannot be the same array as from"],
    ["copyPlus", "from: to@nobody other:", "input 0 of copyPlus, parameter to: it cannot be the same array as nobody"],
    [
      "copyPlus",
      "from:01 to@from:01 other:",
      "input 0 of copyPlus, parameter to: it is from's array, and has bytes of its own",
    ],
  ]
  for (const r of refused) {
    row(t, `${r[0]} on ${r[1]} is refused`, ran(NISH, program, r[0], [r[1]]).join(";"), r[2])
  }

  const broken = irNishRun("false", program, fnOf(program, "twice"), [inputOf("n=1")])
  t.ok(
    "a program that does not build is refused",
    broken.isErr() && broken.error.startsWith("cannot build a program that calls twice:"),
  )
  return t.done()
}
