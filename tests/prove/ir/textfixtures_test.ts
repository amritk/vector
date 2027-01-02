import { Suite } from "nish/testing"
import { readTextOrNull } from "../../../src/core/fs"
import { irTextRead } from "../../../src/prove/ir/text"
import { irBodyRead } from "../../../src/prove/ir/textbody"
import { IrBody, IrFunction, IrGlobal, IrModule, IrOp } from "../../../src/prove/ir/types"

/** What each compiler wrote for its `ops`; the README there says how. */
const FIXTURES: string = "tests/fixtures/prove-ir/text"

/** What rustc puts before a function's name in this crate. */
const RUST: string = "_RNvCsdivg0KezTFz_3ops"

/**
 * Each function: compiler, symbol, then its line, the name in the source, the
 * file, the number of blocks and the names of its parameters.
 */
const fixtureFunctions = (): string[][] => [
  ["nish", "signedOps", "21 signedOps in ops.ts: 12 blocks, params a | b"],
  ["nish", "unsignedOps", "90 unsignedOps in ops.ts: 4 blocks, params a | b"],
  ["nish", "wrapped", "119 wrapped in ops.ts: 1 blocks, params a | b"],
  ["nish", "widthOf", "128 widthOf in ops.ts: 4 blocks, params width"],
  ["nish", "lengthOf", "146 lengthOf in ops.ts: 6 blocks, params first"],
  ["nish", "put", "173 put in ops.ts: 5 blocks, params buf | at | v"],
  ["nish", "sum", "207 sum in ops.ts: 5 blocks, params buf"],
  ["nish", "greet", "251 greet in ops.ts: 1 blocks, params name"],
  ["nish", "nish_main", "258 main in ops.ts: 4 blocks, params "],
  ["nish", "main", "305 main in ops.ts: 1 blocks, params  | "],
  ["clang", "signed_ops", "13 signed_ops in ops.c: 3 blocks, params a | b"],
  ["clang", "unsigned_ops", "68 unsigned_ops in ops.c: 3 blocks, params a | b"],
  ["clang", "compares", "114 compares in ops.c: 12 blocks, params a | b | c | d"],
  ["clang", "widths", "196 widths in ops.c: 1 blocks, params a | b | c"],
  ["clang", "length_of", "222 length_of in ops.c: 8 blocks, params first"],
  ["clang", "pick", "267 pick in ops.c: 4 blocks, params which | a | b"],
  ["clang", "sum_bytes", "296 sum_bytes in ops.c: 5 blocks, params buf | n"],
  ["clang", "read_pair", "351 read_pair in ops.c: 4 blocks, params p"],
  ["clang", "addresses", "405 addresses in ops.c: 1 blocks, params p | q"],
  ["clang", "never", "424 never in ops.c: 3 blocks, params x"],
  ["clang", "overflows", "441 overflows in ops.c: 1 blocks, params a | b | c | d"],
  ["clang", "swapped", "528 swapped in ops.c: 1 blocks, params x"],
  ["clang-O2", "copied", "7 copied in ops.c: 1 blocks, params  |  |  | "],
  ["clang-O2", "packing", "29 packing in ops.c: 5 blocks, params  |  |  | "],
  ["clang-O2", "packed", "77 packed in ops.c: 3 blocks, params  |  |  | "],
  ["clang-O2", "plain", "112 plain in ops.c: 1 blocks, params p | q"],
  ["clang-O2", "half", "123 half in ops.c: 1 blocks, params  |  | "],
  ["clang-O2", "nothing", "133 nothing in ops.c: 1 blocks, params  |  | "],
  ["clang-O2", "given", "143 given in ops.c: 1 blocks, params  |  |  | "],
  ["rustc", `${RUST}16checked_unsigned`, "30 checked_unsigned in ops.rs: 13 blocks, params a | b"],
  ["rustc", `${RUST}3put`, "104 put in ops.rs: 8 blocks, params buf | buf | at | v"],
  ["rustc", `${RUST}3sum`, "161 sum in ops.rs: 8 blocks, params buf | buf"],
  ["rustc", `${RUST}4bits`, "225 bits in ops.rs: 7 blocks, params a | b | n"],
  ["rustc", `${RUST}4pair`, "279 pair in ops.rs: 4 blocks, params p | flag"],
  ["rustc", `${RUST}4pick`, "310 pick in ops.rs: 3 blocks, params flag | a | b"],
  ["rustc", `${RUST}4stop`, "341 stop in ops.rs: 3 blocks, params x"],
  ["rustc", `${RUST}5width`, "360 width in ops.rs: 1 blocks, params w"],
  ["rustc", `${RUST}6option`, "372 option in ops.rs: 1 blocks, params a | b"],
  ["rustc", `${RUST}7checked`, "391 checked in ops.rs: 17 blocks, params a | b"],
  ["rustc", `${RUST}8wrapping`, "490 wrapping in ops.rs: 1 blocks, params a | b"],
  ["rustc", `${RUST}9length_of`, "524 length_of in ops.rs: 6 blocks, params first"],
  [
    "rustc",
    "_RNvMs6_NtCsiNekjdl96nZ_4core3numm11checked_addCsdivg0KezTFz_3ops",
    "560 checked_add in /rustc/20ddd01716a87c0fcf06ae4752d85a4abc15bcdf/library/core/src/num/uint_macros.rs: 4 blocks, params self | rhs",
  ],
  [
    "rustc",
    "_RNvNtCsiNekjdl96nZ_4core10intrinsics9cold_pathCsdivg0KezTFz_3ops",
    "603 cold_path in /rustc/20ddd01716a87c0fcf06ae4752d85a4abc15bcdf/library/core/src/intrinsics/mod.rs: 1 blocks, params ",
  ],
  [
    "rustc",
    "_RNvXs1f_NtNtCsiNekjdl96nZ_4core3cmp5implsxNtB8_3Ord3maxCsdivg0KezTFz_3ops",
    "610 max in /rustc/20ddd01716a87c0fcf06ae4752d85a4abc15bcdf/library/core/src/cmp.rs: 1 blocks, params self | other",
  ],
]

/** The switch whose cases are out of order: compiler, symbol, arms as printed. */
const fixtureSwitches = (): string[][] => [
  ["nish", "lengthOf", "default sw.default, 2 sw.case, -1 sw.case.1, 0 sw.case.2, 3 sw.case.3"],
  ["clang", "length_of", "default 8, 2 6, -1 7, 0 9, 3 10, 1 11"],
  ["rustc", `${RUST}9length_of`, "default bb2, 2 bb5, 0 bb4, 3 bb3"],
]

/**
 * Each compiler, how often its bodies have each instruction (in the order
 * they first appear), and how many debug records: counted in the text by a script, not by the reader.
 */
const fixtureCounts = (): string[][] => [
  [
    "nish",
    "alloca 7 icmp 5 br 19 sdiv 1 srem 1 call 21 extractvalue 12 phi 3 store 14 load 13 shl 2 ashr 2 xor 3 ret 17 unreachable 5 udiv 1 urem 1 add 4 lshr 1 or 1 and 2 mul 1 switch 2 getelementptr 12 trunc 3 sext 1 bitcast 5 zext 1",
    "17",
  ],
  [
    "clang",
    "alloca 35 store 47 load 97 add 19 mul 2 sub 4 icmp 16 br 32 sdiv 1 srem 1 and 4 shl 3 ashr 2 xor 4 ret 12 udiv 1 urem 1 lshr 2 or 8 phi 4 zext 14 sext 2 trunc 3 switch 1 getelementptr 8 call 11 ptrtoint 3 unreachable 1 extractvalue 12",
    "34",
  ],
  [
    "rustc",
    "alloca 42 store 55 add 7 icmp 22 br 39 call 32 extractvalue 14 unreachable 23 sub 2 udiv 1 urem 1 ret 15 getelementptr 9 and 7 load 16 trunc 2 or 2 zext 7 xor 3 shl 1 lshr 2 ashr 1 insertvalue 4 sdiv 1 srem 1 mul 1 switch 1",
    "38",
  ],
]

/** Globals: compiler, symbol, then the line and the parts it is read into. */
const fixtureGlobals = (): string[][] => [
  ["nish", ".str.0", "6 private constant, 2 elems, align 8"],
  ["clang", "masks", "8 internal constant, 0 64 128 192, align 1"],
  ["clang", "calls", "9 internal global, 0, align 4"],
  ["clang", "outside", "10 external global, elsewhere, align 4"],
  ["rustc", `${RUST}5MASKS`, "6 constant, 0 64 128 192, align 1"],
]

const fixtureModule = (compiler: string): IrModule => {
  const path = `${FIXTURES}/${compiler}/ops.ll`
  const text = readTextOrNull(path)
  return irTextRead(path, text ?? "").expect(`${path} is read`)
}

const fixtureFunction = (m: IrModule, symbol: string): IrFunction => {
  const at = m.functionAt.get(symbol) ?? 0
  return m.functions[at]
}

const fixtureLines = (text: string): string[] => {
  const lines: string[] = []
  let from = 0
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) === 10) {
      lines.push(text.substring(from, i))
      from = i + 1
    }
  }
  return lines
}

const fixtureSwitch = (body: IrBody): string => {
  for (const block of body.blocks) {
    for (const inst of block.insts) {
      if (inst.op === IrOp.Switch) {
        const arms = inst.labels.map((label, i): string => `${i === 0 ? "default" : inst.operands[i].text} ${label}`)
        return arms.join(", ")
      }
    }
  }
  return "no switch"
}

const fixtureGlobal = (g: IrGlobal): string => {
  const init = g.init
  const parts = init === null ? "elsewhere" : `${init.elems.length} elems`
  const value =
    init !== null && init.elems.length === 0 ? init.text + init.bytes.map((byte): string => `${byte}`).join(" ") : parts
  const linkage = g.linkage === "" ? "" : `${g.linkage} `
  return `${g.line} ${linkage}${g.constant ? "constant" : "global"}, ${value}, align ${g.align}`
}

/** Every instruction's name in the module, in order, and a complaint for one whose line does not have it. */
const fixtureOps = (m: IrModule, lines: string[], debug: i32[]): string[] => {
  const ops: string[] = []
  for (const fn of m.functions) {
    if (!fn.defined) {
      continue
    }
    const body = irBodyRead(m, fn).expect(`${fn.name} is read`)
    debug.push(body.debug.length)
    for (const block of body.blocks) {
      for (const inst of block.insts) {
        const op = String(inst.op)
        const there = lines[inst.line - 1].indexOf(op) >= 0
        ops.push(there ? op : `${op} is not on line ${inst.line}`)
      }
    }
  }
  return ops
}

const fixtureTally = (ops: string[]): string => {
  const seen: string[] = []
  const tally: string[] = []
  for (const op of ops) {
    if (seen.indexOf(op) < 0) {
      seen.push(op)
      tally.push(`${op} ${ops.filter((other) => other === op).length}`)
    }
  }
  return tally.join(" ")
}

export const main = (): i32 => {
  const t = new Suite("prove/ir/textfixtures")
  for (const row of fixtureFunctions()) {
    const m = fixtureModule(row[0])
    const fn = fixtureFunction(m, row[1])
    const body = irBodyRead(m, fn).expect(`${row[1]} is read`)
    const got = `${fn.line} ${fn.sourceName} in ${fn.file}: ${body.blocks.length} blocks, params ${body.params.join(" | ")}`
    t.eqStr(`${row[0]} ${row[1]}`, got, row[2])
  }
  for (const row of fixtureSwitches()) {
    const m = fixtureModule(row[0])
    const body = irBodyRead(m, fixtureFunction(m, row[1])).expect(`${row[1]} is read`)
    t.eqStr(`the switch of ${row[0]} ${row[1]}`, fixtureSwitch(body), row[2])
  }
  for (const row of fixtureGlobals()) {
    const m = fixtureModule(row[0])
    const at = m.globalAt.get(row[1]) ?? 0
    t.eqStr(`${row[0]} global ${row[1]}`, fixtureGlobal(m.globals[at]), row[2])
  }
  for (const row of fixtureCounts()) {
    const m = fixtureModule(row[0])
    const debug: i32[] = []
    t.eqStr(`${row[0]} instructions`, fixtureTally(fixtureOps(m, fixtureLines(m.text), debug)), row[1])
    let records = 0
    for (const count of debug) {
      records = records + count
    }
    t.eqStr(`${row[0]} debug records`, `${records}`, row[2])
  }
  return t.done()
}
