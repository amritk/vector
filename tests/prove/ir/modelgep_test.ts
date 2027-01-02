import { Suite } from "nish/testing"
import { proveAsk } from "../../../src/prove/ask"
import { IrModelBits, IrModelCtx, IrModelRole, IrModelVal, irModelDeclare } from "../../../src/prove/ir/modelctx"
import { irModelGep } from "../../../src/prove/ir/modelgep"
import { irModelMake } from "../../../src/prove/ir/modelmemory"
import { irModelConst, irModelNumber } from "../../../src/prove/ir/modelterm"
import { irModelInt, irModelNull, irModelPoint, irModelWithPoison } from "../../../src/prove/ir/modelvalue"
import { irTextRead } from "../../../src/prove/ir/text"
import { IrModule, IrType, IrTypeKind } from "../../../src/prove/ir/types"

/** A path into an object of 16 bytes: where it starts, the indexes, where it ends, and the faults. */
class Row {
  name: string
  type: IrType
  flags: string[]
  start: string
  path: string[]
  want: string
  faults: string

  constructor(
    name: string,
    type: IrType,
    flags: string[],
    start: string,
    path: string[],
    want: string,
    faults: string,
  ) {
    this.name = name
    this.type = type
    this.flags = flags
    this.start = start
    this.path = path
    this.want = want
    this.faults = faults
  }
}

const int = (width: i32): IrType => {
  const out = new IrType(IrTypeKind.Int)
  out.bits = width
  return out
}

const failed = (r: Result<IrModelVal, string>): string => (r.isErr() ? r.error : "modelled")

/** Whether any of the faults holds, as a Bool. */
const anyOf = (c: IrModelCtx, from: i32, word: string): string => {
  const out: string[] = ["false"]
  for (let i = from; i < c.faults.length; i++) {
    if (c.faults[i].what.indexOf(word) >= 0) {
      out.push(c.faults[i].term)
    }
  }
  return `(or ${out.join(" ")})`
}

const paths = (t: Suite, m: IrModule, rows: Row[]): void => {
  const c = new IrModelCtx([m])
  const a = irModelMake(c, "a", IrModelRole.Local, irModelConst(64, 16), 8, "")
  const asks: string[] = []
  for (const r of rows) {
    const from = c.faults.length
    const off = new IrModelBits(64, irModelDeclare(c, "(_ BitVec 64)"), false, 0, "")
    const indexes: IrModelVal[] = []
    let given = `(= ${off.term} ${irModelNumber(64, r.start).term})`
    for (const word of r.path) {
      // A field of a struct is always written as a constant.
      const field = word.startsWith("#")
      const text = field ? word.substring(1, word.length) : word
      const term = irModelNumber(32, text)
      if (field) {
        indexes.push(irModelInt(term, "false"))
      } else {
        const some = new IrModelBits(32, irModelDeclare(c, "(_ BitVec 32)"), false, 0, "")
        given = `${given} (= ${some.term} ${term.term})`
        indexes.push(irModelInt(some, "false"))
      }
    }
    const out = irModelGep(c, m, r.type, r.flags, irModelPoint(a, off, -1), indexes).expect(r.name)
    const same = `(= ${out.places[0].off.term} ${irModelNumber(64, r.want).term})`
    const left = `(= ${anyOf(c, from, "outside a")} ${r.faults.indexOf("out") >= 0 ? "true" : "false"})`
    const down = `(= ${anyOf(c, from, "its nuw")} ${r.faults.indexOf("nuw") >= 0 ? "true" : "false"})`
    asks.push(`(assert (and ${given} (not (and ${same} ${left} ${down}))))`)
  }
  const script: string[] = [c.defs.join("\n")]
  for (const ask of asks) {
    script.push(`(push)\n${ask}\n(echo "@@Q${script.length - 1}")\n(check-sat)\n(pop)`)
  }
  const run = proveAsk(`${script.join("\n")}\n`, rows.length).expect("z3 takes the script")
  for (let i = 0; i < rows.length; i++) {
    t.eqStr(rows[i].name, run.answers[i].result, "unsat")
  }
}

export const main = (): i32 => {
  const t = new Suite("prove/ir/modelgep")
  const text = "%pair = type { i8, i32, [2 x i16] }\n"
  const m = irTextRead("a.ll", text).expect("reads")
  const named = new IrType(IrTypeKind.Named)
  named.name = "pair"
  const inb: string[] = ["inbounds"]
  const up: string[] = ["inbounds", "nuw"]
  const loose: string[] = []
  const i32s = int(32)
  paths(t, m, [
    new Row("the first element", i32s, inb, "0", ["0"], "0", ""),
    new Row("the last element", i32s, inb, "0", ["3"], "12", ""),
    new Row("one past the end", i32s, inb, "0", ["4"], "16", ""),
    new Row("two past the end", i32s, inb, "0", ["5"], "20", "out"),
    new Row("one before the start", i32s, inb, "0", ["-1"], "-4", "out"),
    new Row("one byte past the end and one", int(8), inb, "0", ["17"], "17", "out"),
    new Row("back to the start", i32s, inb, "8", ["-2"], "0", ""),
    new Row("back past the start", i32s, inb, "8", ["-3"], "-4", "out"),
    new Row("from outside back in", i32s, inb, "20", ["-1"], "16", "out"),
    new Row("without inbounds", i32s, loose, "0", ["-1"], "-4", ""),
    new Row("an index is signed", int(8), loose, "0", ["-2147483648"], "-2147483648", ""),
    new Row("nuw upward", i32s, up, "0", ["1"], "4", ""),
    new Row("nuw downward", i32s, up, "8", ["-1"], "4", "nuw"),
    new Row("a field after padding", named, inb, "0", ["#0", "#1"], "4", ""),
    new Row("an array in a struct", named, inb, "0", ["#0", "#2", "1"], "10", ""),
    new Row("the second struct", named, loose, "0", ["1", "#1"], "16", ""),
    new Row("past the end by steps", named, inb, "0", ["2", "#0"], "24", "out"),
    new Row("out and back in by steps", named, inb, "0", ["2", "#2", "-8"], "16", "out"),
  ])

  const c = new IrModelCtx([m])
  const a = irModelMake(c, "a", IrModelRole.Local, irModelConst(64, 16), 8, "")
  const start = irModelPoint(a, irModelConst(64, 0), -1)
  const no = ":0: UNSUPPORTED "
  const zero = irModelInt(irModelConst(64, 0), "false")
  const one = irModelInt(irModelConst(64, 1), "false")
  irModelGep(c, m, i32s, inb, irModelNull(), [zero]).expect("stays")
  irModelGep(c, m, i32s, inb, irModelPoint(a, irModelConst(64, 99), -1), [zero]).expect("stays")
  t.eqI32("staying put is in bounds anywhere", c.faults.length, 0)
  irModelGep(c, m, i32s, inb, irModelNull(), [one]).expect("moves")
  t.eqStr("leaving null", c.faults[0].what, "an address computed outside any object")
  t.eqStr("always", c.faults[0].term, "true")

  const huge = irModelInt(irModelNumber(64, "4611686018427387904"), "false")
  irModelGep(c, m, i32s, inb, start, [huge]).expect("wraps to the start")
  t.eqI32("an index that wraps back into the object", c.faults.length, 2)
  t.eqStr("is outside it", c.faults[1].term, "true")

  const p = irModelDeclare(c, "Bool")
  const lost = irModelGep(c, m, i32s, loose, start, [irModelWithPoison(one, p)]).expect("moves")
  t.eqStr("an undefined index makes the address undefined", lost.poison, p)
  const from = irModelGep(c, m, i32s, loose, irModelWithPoison(start, p), [one]).expect("moves")
  t.eqStr("so does an undefined start", from.poison, p)
  irModelGep(c, m, i32s, inb, start, [irModelWithPoison(irModelInt(irModelConst(64, 9), "false"), "true")]).expect("no")
  t.eqI32("which breaks no promise of its own", c.faults.length, 2)

  const flags: string[] = ["nuw"]
  t.eqStr(
    "nuw alone",
    failed(irModelGep(c, m, i32s, flags, start, [one])),
    `${no}the flag nuw on getelementptr without inbounds`,
  )
  const odd: string[] = ["inbounds", "inrange"]
  t.eqStr(
    "an unknown flag",
    failed(irModelGep(c, m, i32s, odd, start, [one])),
    `${no}the flag inrange on getelementptr without inbounds`,
  )
  t.eqStr(
    "a number",
    failed(irModelGep(c, m, i32s, loose, one, [one])),
    `${no}a getelementptr of a value that is not a pointer`,
  )
  t.eqStr(
    "a pointer index",
    failed(irModelGep(c, m, i32s, loose, start, [start])),
    `${no}a getelementptr index that is not an integer`,
  )
  const wide = irModelInt(irModelNumber(128, "1"), "false")
  t.eqStr(
    "a wide index",
    failed(irModelGep(c, m, i32s, loose, start, [wide])),
    `${no}a getelementptr index of 128 bits`,
  )
  const third = irModelInt(irModelConst(32, 3), "false")
  const some = irModelInt(new IrModelBits(32, irModelDeclare(c, "(_ BitVec 32)"), false, 0, ""), "false")
  const into = `${no}a getelementptr into a struct by this index`
  t.eqStr("no such field", failed(irModelGep(c, m, named, loose, start, [zero, third])), into)
  t.eqStr("a field nobody knows", failed(irModelGep(c, m, named, loose, start, [zero, some])), into)
  t.eqStr(
    "into an integer",
    failed(irModelGep(c, m, i32s, loose, start, [zero, zero])),
    `${no}a getelementptr into a integer by this index`,
  )
  return t.done()
}
