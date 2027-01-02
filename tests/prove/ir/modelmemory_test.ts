import { Suite } from "nish/testing"
import { proveAsk } from "../../../src/prove/ask"
import {
  IrModelBits,
  IrModelContent,
  IrModelCtx,
  IrModelPlace,
  IrModelRole,
  IrModelVal,
  irModelDeclare,
} from "../../../src/prove/ir/modelctx"
import {
  IR_MODEL_MAX_COPY,
  irModelAddress,
  irModelAligned,
  irModelAnyBytes,
  irModelBase,
  irModelCopy,
  irModelDead,
  irModelFill,
  irModelInside,
  irModelJoin,
  irModelLife,
  irModelLoad,
  irModelMake,
  irModelScalarSize,
  irModelStore,
  irModelZeroBytes,
} from "../../../src/prove/ir/modelmemory"
import { irModelCmp, irModelConst } from "../../../src/prove/ir/modelterm"
import { irModelInt, irModelMerge, irModelNull, irModelPoint } from "../../../src/prove/ir/modelvalue"
import { IrType, IrTypeKind } from "../../../src/prove/ir/types"

/** A 64-bit word from its two halves, which biome can read exactly. */
const wide = (high: u64, low: u64): u64 => (high << 32) | low

/** A question about one evaluation, and the answer it must get. */
class Row {
  name: string
  cond: string
  want: string

  constructor(name: string, cond: string, want: string) {
    this.name = name
    this.cond = cond
    this.want = want
  }
}

const settle = (t: Suite, c: IrModelCtx, rows: Row[]): void => {
  const script: string[] = [c.defs.join("\n")]
  for (const r of rows) {
    script.push(`(push)\n(assert ${r.cond})\n(echo "@@Q${script.length - 1}")\n(check-sat)\n(pop)`)
  }
  const run = proveAsk(`${script.join("\n")}\n`, rows.length).expect("z3 takes the script")
  for (let i = 0; i < rows.length; i++) {
    t.eqStr(rows[i].name, run.answers[i].result, rows[i].want)
  }
}

const int = (bits: i32): IrType => {
  const type = new IrType(IrTypeKind.Int)
  type.bits = bits
  return type
}

const num = (bits: i32, v: u64): IrModelVal => irModelInt(irModelConst(bits, v), "false")

const free = (c: IrModelCtx, bits: i32): IrModelBits =>
  new IrModelBits(bits, irModelDeclare(c, `(_ BitVec ${bits})`), false, 0, "")

const local = (c: IrModelCtx, name: string, size: u64, align: u64): i32 =>
  irModelMake(c, name, IrModelRole.Local, irModelConst(64, size), align, "")

const at = (object: i32, off: u64): IrModelVal => irModelPoint(object, irModelConst(64, off), -1)

/** The fault whose text starts so, or false. */
const faultOf = (c: IrModelCtx, what: string): string => {
  let out = "false"
  for (const f of c.faults) {
    if (f.what.startsWith(what)) {
      out = out === "false" ? f.term : `(or ${out} ${f.term})`
    }
  }
  return out
}

const loads = (c: IrModelCtx, bits: i32, ptr: IrModelVal): IrModelVal =>
  irModelLoad(c, int(bits), ptr, 1).expect("the load is modelled")

const stores = (c: IrModelCtx, bits: i32, v: IrModelVal, ptr: IrModelVal): boolean =>
  irModelStore(c, int(bits), v, ptr, 1).expect("the store is modelled")

/** What was loaded: its number, `undefined`, or its term. */
const shown = (v: IrModelVal): string =>
  v.poison === "true" ? "undefined" : v.poison !== "false" ? v.poison : v.bits.known ? `${v.bits.num}` : v.bits.term

const word = (v: u64): string => `${v}`

const valError = (r: Result<IrModelVal, string>): string => (r.isErr() ? r.error : "modelled")

const okError = (r: Result<boolean, string>): string => (r.isErr() ? r.error : "modelled")

const sizeError = (r: Result<u64, string>): string => (r.isErr() ? r.error : "modelled")

const same = (c: IrModelCtx, v: IrModelVal, n: u64): string => irModelCmp(c, "=", v.bits, irModelConst(v.bits.bits, n))

const met = (c: IrModelCtx, cond: string, l: IrModelContent, r: IrModelContent): IrModelContent =>
  irModelJoin(c, cond, l, r).expect("the two join")

export const main = (): i32 => {
  const t = new Suite("prove/ir/modelmemory")
  const ptr = new IrType(IrTypeKind.Ptr)

  // Little endian, at each width, and what a narrower or overlapping read sees.
  const a = new IrModelCtx([])
  const x = local(a, "x", 16, 8)
  t.eqStr("a local starts undefined", shown(loads(a, 32, at(x, 0))), "undefined")
  stores(a, 64, num(64, wide(0x88776655, 0x44332211)), at(x, 0))
  t.eqStr("8 bytes come back", shown(loads(a, 64, at(x, 0))), word(wide(0x88776655, 0x44332211)))
  t.eqStr("the low byte is first", shown(loads(a, 8, at(x, 0))), word(0x11))
  t.eqStr("the high byte is last", shown(loads(a, 8, at(x, 7))), word(0x88))
  t.eqStr("2 bytes in the middle", shown(loads(a, 16, at(x, 3))), word(0x5544))
  t.eqStr("4 bytes at the end", shown(loads(a, 32, at(x, 4))), word(0x88776655))
  t.eqStr("a read half past what was written", shown(loads(a, 32, at(x, 6))), "undefined")
  stores(a, 16, num(16, 0xbbaa), at(x, 3))
  t.eqStr("a write inside an older one", shown(loads(a, 64, at(x, 0))), word(wide(0x887766bb, 0xaa332211)))
  stores(a, 32, num(32, 0xddccbbaa), at(x, 6))
  t.eqStr("a write over the end of an older one", shown(loads(a, 64, at(x, 2))), word(wide(0xddccbbaa, 0x66bbaa33)))
  stores(a, 1, num(1, 1), at(x, 12))
  t.eqStr("an i1 is a byte of 1", shown(loads(a, 8, at(x, 12))), "1")
  t.eqStr("an i1 comes back", shown(loads(a, 1, at(x, 12))), "1")
  t.eqI32("no access so far faults", a.faults.length, 0)
  stores(a, 8, num(8, 2), at(x, 12))
  t.eqStr("a byte of 2 is no i1", shown(loads(a, 1, at(x, 12))), "undefined")

  // In bounds or a fault, at each end.
  const b = new IrModelCtx([])
  const y = local(b, "%y", 8, 4)
  stores(b, 32, num(32, 7), at(y, 4))
  t.eqI32("the last 4 bytes are inside", b.faults.length, 0)
  loads(b, 32, at(y, 5))
  t.eqStr("a byte past the end is a fault", faultOf(b, "a load outside %y"), "true")
  const b2 = new IrModelCtx([])
  const y2 = local(b2, "%y", 8, 4)
  stores(b2, 8, num(8, 7), at(y2, wide(0xffffffff, 0xffffffff)))
  t.eqStr("a byte before the start is a fault", faultOf(b2, "a store outside %y"), "true")
  loads(b2, 8, irModelNull())
  t.eqStr("null is a fault", faultOf(b2, "a load at null"), "true")
  t.eqStr("an undefined address is a fault", faultOf(b2, "a load at an address that is undefined"), "false")
  irModelLoad(b2, int(8), new IrModelVal(at(y2, 0).kind, at(y2, 0).bits, "true", at(y2, 0).places, []), 1).expect(
    "load",
  )
  t.eqStr("and is reported", faultOf(b2, "a load at an address that is undefined"), "true")
  const b3 = new IrModelCtx([])
  const y3 = local(b3, "%y", 8, 4)
  irModelStore(b3, int(32), num(32, 1), at(y3, 4), 4).expect("store")
  t.eqI32("a multiple of its alignment", b3.faults.length, 0)
  irModelStore(b3, int(32), num(32, 1), at(y3, 2), 4).expect("store")
  t.eqStr("half of its alignment", faultOf(b3, "a store of %y that is not aligned to 4"), "true")
  irModelLife(b3, y3, true)
  t.eqStr("an ended life", irModelDead(b3, y3), "true")
  loads(b3, 8, at(y3, 0))
  t.eqStr("is a fault to read", faultOf(b3, "a load of %y, which is not alive"), "true")
  irModelLife(b3, y3, false)
  t.eqStr("a life begun again", irModelDead(b3, y3), "false")
  t.eqStr("holds nothing", shown(loads(b3, 32, at(y3, 4))), "undefined")
  const ended = local(b3, "%z", 4, 4)
  b3.mem.pop()
  t.eqStr("a local of a call that has ended is not alive", irModelDead(b3, ended), "true")
  const other = local(b3, "%w", 4, 4)
  t.eqStr("its place in memory is another's", irModelDead(b3, other), "false")
  t.eqStr("but it is still not alive", irModelDead(b3, ended), "true")

  // At an offset only the input knows.
  const d = new IrModelCtx([])
  const arr = local(d, "%arr", 16, 4)
  for (let i: u64 = 0; i < 4; i++) {
    stores(d, 32, num(32, 100 + i), at(arr, i * 4))
  }
  const off = free(d, 64)
  const there = irModelPoint(arr, off, -1)
  const got = loads(d, 32, there)
  const offset = irModelInt(off, "false")
  const outside = faultOf(d, "a load outside %arr")
  const rows: Row[] = [
    new Row(
      "offset 8 reads the third",
      `(and ${same(d, offset, 8)} (not (= ${got.bits.term} ${irModelConst(32, 102).term})))`,
      "unsat",
    ),
    new Row("offset 12 is the last inside", `(and ${same(d, offset, 12)} ${outside})`, "unsat"),
    new Row("offset 13 is not", `(and ${same(d, offset, 13)} (not ${outside}))`, "unsat"),
    new Row("offset -1 is not", `(and ${same(d, offset, wide(0xffffffff, 0xffffffff))} (not ${outside}))`, "unsat"),
    new Row("every byte inside was written", `(and (bvule ${off.term} #x000000000000000c) ${got.poison})`, "unsat"),
  ]
  stores(d, 8, num(8, 0xff), there)
  const first = loads(d, 32, at(arr, 0))
  const fourth = loads(d, 8, at(arr, 12))
  rows.push(
    new Row(
      "a byte written at 1",
      `(and ${same(d, offset, 1)} (not (= ${first.bits.term} ${irModelConst(32, 0xff64).term})))`,
      "unsat",
    ),
  )
  rows.push(
    new Row(
      "leaves the rest",
      `(and ${same(d, offset, 1)} (not (= ${fourth.bits.term} ${irModelConst(8, 103).term})))`,
      "unsat",
    ),
  )
  rows.push(new Row("and may change it elsewhere", `(not (= ${fourth.bits.term} ${irModelConst(8, 103).term}))`, "sat"))
  const holes = local(d, "%holes", 16, 4)
  stores(d, 32, num(32, 5), at(holes, 4))
  const part = loads(d, 32, irModelPoint(holes, off, -1))
  rows.push(new Row("the part written is defined", `(and ${same(d, offset, 4)} ${part.poison})`, "unsat"))
  rows.push(new Row("a byte before it is not", `(and ${same(d, offset, 3)} (not ${part.poison}))`, "unsat"))
  rows.push(new Row("a byte after it is not", `(and ${same(d, offset, 5)} (not ${part.poison}))`, "unsat"))
  const maybe = irModelInt(irModelConst(8, 1), irModelDeclare(d, "Bool"))
  stores(d, 8, maybe, irModelPoint(holes, off, -1))
  const back = loads(d, 8, at(holes, 4))
  rows.push(
    new Row(
      "an undefined byte stored stays so",
      `(and ${same(d, offset, 4)} ${maybe.poison} (not ${back.poison}))`,
      "unsat",
    ),
  )
  rows.push(
    new Row("a defined one is defined", `(and ${same(d, offset, 4)} (not ${maybe.poison}) ${back.poison})`, "unsat"),
  )
  settle(t, d, rows)

  // One of two objects.
  const e = new IrModelCtx([])
  const p = local(e, "%p", 4, 4)
  const q = local(e, "%q", 2, 2)
  const cond = irModelDeclare(e, "Bool")
  stores(e, 16, num(16, 1), at(p, 0))
  stores(e, 16, num(16, 2), at(q, 0))
  const either = irModelMerge(e, cond, at(p, 0), at(q, 0)).expect("one pointer")
  const one = loads(e, 16, either)
  const both = loads(e, 32, either)
  const far = faultOf(e, "a load outside %q")
  stores(e, 16, num(16, 3), either)
  const pNow = loads(e, 16, at(p, 0))
  const qNow = loads(e, 16, at(q, 0))
  settle(t, e, [
    new Row("the first is read when it is pointed at", `(and ${cond} (not ${same(e, one, 1)}))`, "unsat"),
    new Row("the second when it is", `(and (not ${cond}) (not ${same(e, one, 2)}))`, "unsat"),
    new Row("only the small one is overrun", `(= ${cond} ${far})`, "unsat"),
    new Row("the other half was never written", `(and ${cond} (not ${both.poison}))`, "unsat"),
    new Row("a store reaches the first", `(and ${cond} (not (and ${same(e, pNow, 3)} ${same(e, qNow, 2)})))`, "unsat"),
    new Row("or the second", `(and (not ${cond}) (not (and ${same(e, pNow, 1)} ${same(e, qNow, 3)})))`, "unsat"),
  ])

  // Pointers in memory.
  const f = new IrModelCtx([])
  const slot = local(f, "%slot", 16, 8)
  const aim = local(f, "%aim", 4, 4)
  irModelStore(f, ptr, at(aim, 2), at(slot, 0), 8).expect("store")
  const loaded = irModelLoad(f, ptr, at(slot, 0), 8).expect("load")
  t.eqI32("a pointer comes back as what it points at", loaded.places[0].object, aim)
  t.eqStr("with its offset", `${loaded.places[0].off.num}`, "2")
  t.eqStr(
    "its bytes are not modelled",
    valError(irModelLoad(f, int(64), at(slot, 0), 8)),
    ":0: UNSUPPORTED the bytes of a pointer",
  )
  stores(f, 64, num(64, 0), at(slot, 8))
  t.eqI32("8 bytes of 0 are null", irModelLoad(f, ptr, at(slot, 8), 8).expect("load").places[0].object, -1)
  irModelStore(f, ptr, irModelNull(), at(slot, 8), 8).expect("store")
  t.eqStr("null is 8 bytes of 0", shown(loads(f, 64, at(slot, 8))), "0")
  stores(f, 64, num(64, 1), at(slot, 8))
  t.eqStr(
    "other bytes are no pointer",
    valError(irModelLoad(f, ptr, at(slot, 8), 8)),
    ":0: UNSUPPORTED a pointer made from the bytes of %slot",
  )

  // What may be written.
  const g = new IrModelCtx([])
  const fixed = irModelMake(g, "@k", IrModelRole.Constant, irModelConst(64, 4), 4, irModelZeroBytes(g))
  const glob = irModelMake(g, "@g", IrModelRole.Global, irModelConst(64, 4), 4, irModelAnyBytes(g))
  stores(g, 32, num(32, 9), at(glob, 0))
  t.eqStr("a global is written", shown(loads(g, 32, at(glob, 0))), "9")
  t.eqI32("with no fault", g.faults.length, 0)
  stores(g, 32, num(32, 9), at(fixed, 0))
  t.eqStr("a constant is a fault to write", faultOf(g, "a store into @k, which is constant"), "true")
  settle(t, g, [
    new Row("and keeps its bytes", `(not (= ${loads(g, 32, at(fixed, 0)).bits.term} #x00000000))`, "unsat"),
  ])
  const param = irModelMake(g, "buf", IrModelRole.Param, free(g, 64), 4, irModelAnyBytes(g))
  t.eqStr(
    "an array parameter is not written",
    okError(irModelStore(g, int(8), num(8, 1), at(param, 0), 1)),
    ":0: UNSUPPORTED a store into buf, an array parameter",
  )
  t.eqStr(
    "nor a global it may be part of",
    okError(irModelStore(g, int(8), num(8, 1), at(glob, 0), 1)),
    ":0: UNSUPPORTED a store into @g, which an array parameter may be part of",
  )

  // An array whose elements have a range.
  const h = new IrModelCtx([])
  const items = irModelMake(h, "xs", IrModelRole.Param, irModelConst(64, 8), 2, irModelAnyBytes(h))
  h.objects[items].elemBits = 16
  h.objects[items].signed = true
  h.objects[items].min = irModelConst(16, 0xffff).term
  h.objects[items].max = irModelConst(16, 5).term
  const item = loads(h, 16, at(items, 6))
  const split = loads(h, 16, at(items, 3))
  settle(t, h, [
    new Row("an element is at most its maximum", `(bvsgt ${item.bits.term} #x0005)`, "unsat"),
    new Row("and at least its minimum", `(bvslt ${item.bits.term} #xffff)`, "unsat"),
    new Row("both are reached", `(or (= ${item.bits.term} #x0005) (= ${item.bits.term} #xffff))`, "sat"),
    new Row("two halves promise nothing", `(= ${split.bits.term} #x7fff)`, "sat"),
  ])
  t.eqStr(
    "nor does another width",
    valError(irModelLoad(h, int(8), at(items, 0), 1)),
    ":0: UNSUPPORTED a load of 1 bytes from xs, whose elements are not that size",
  )

  // Copies and fills.
  const k = new IrModelCtx([])
  const from = local(k, "%from", 16, 8)
  const to = local(k, "%to", 16, 8)
  irModelStore(k, ptr, at(to, 1), at(from, 8), 8).expect("store")
  stores(k, 8, num(8, 0x5a), at(from, 1))
  const sized = (n: u64): IrModelBits => irModelConst(64, n)
  irModelCopy(k, at(to, 0), 8, at(from, 0), 8, sized(16), true).expect("copy")
  t.eqStr("a copied byte", shown(loads(k, 8, at(to, 1))), word(0x5a))
  t.eqStr("a byte that was never written is copied so", shown(loads(k, 8, at(to, 0))), "undefined")
  t.eqI32("a copied pointer", irModelLoad(k, ptr, at(to, 8), 8).expect("load").places[0].object, to)
  t.eqI32("a copy of undefined bytes is no fault", k.faults.length, 0)
  t.eqStr(
    "part of a pointer is not overwritten",
    okError(irModelFill(k, at(to, 0), 1, num(8, 1), sized(9))),
    ":0: UNSUPPORTED the bytes of a pointer",
  )
  irModelFill(k, at(to, 0), 1, num(8, 1), sized(16)).expect("fill")
  irModelFill(k, at(to, 0), 1, num(8, 0xab), sized(9)).expect("fill")
  t.eqStr("a filled word", shown(loads(k, 64, at(to, 0))), word(wide(0xabababab, 0xabababab)))
  t.eqStr("the last byte of a fill", shown(loads(k, 8, at(to, 8))), word(0xab))
  t.eqStr("the byte after it", shown(loads(k, 8, at(to, 9))), "1")
  const k2 = new IrModelCtx([])
  const bytes = local(k2, "%b", 8, 1)
  for (let i: u64 = 0; i < 8; i++) {
    stores(k2, 8, num(8, i), at(bytes, i))
  }
  irModelCopy(k2, at(bytes, 2), 1, at(bytes, 0), 1, sized(4), false).expect("move")
  t.eqStr("a move reads before it writes", shown(loads(k2, 64, at(bytes, 0))), word(wide(0x07060302, 0x01000100)))
  t.eqI32("a move may overlap", k2.faults.length, 0)
  irModelCopy(k2, at(bytes, 4), 1, at(bytes, 0), 1, sized(4), true).expect("copy")
  irModelCopy(k2, at(bytes, 0), 1, at(bytes, 0), 1, sized(4), true).expect("copy")
  irModelCopy(k2, at(bytes, 0), 1, at(bytes, 4), 1, sized(4), true).expect("copy")
  t.eqStr("ranges that touch or are equal do not overlap", faultOf(k2, "a memcpy"), "false")
  irModelCopy(k2, at(bytes, 3), 1, at(bytes, 0), 1, sized(4), true).expect("copy")
  t.eqStr("a memcpy may not overlap after", faultOf(k2, "a memcpy between ranges that overlap"), "true")
  const k3 = new IrModelCtx([])
  const few = local(k3, "%b", 8, 1)
  irModelCopy(k3, at(few, 0), 1, at(few, 3), 1, sized(4), true).expect("copy")
  t.eqStr("nor before", faultOf(k3, "a memcpy between ranges that overlap"), "true")
  irModelCopy(k3, irModelNull(), 1, irModelNull(), 1, sized(0), true).expect("copy")
  irModelFill(k3, irModelNull(), 1, num(8, 0), sized(0)).expect("fill")
  t.eqStr("no bytes may be at null", faultOf(k3, "a store at null"), "false")
  irModelFill(k3, at(few, 4), 1, num(8, 0), sized(5)).expect("fill")
  t.eqStr("a fill past the end", faultOf(k3, "a store outside %b"), "true")
  const long = ":0: UNSUPPORTED a copy or fill of a length that is not a small constant"
  const big = local(k3, "%big", 2 * IR_MODEL_MAX_COPY, 1)
  t.ok("a fill of the most", irModelFill(k3, at(big, 0), 1, num(8, 0), sized(IR_MODEL_MAX_COPY)).isOk())
  t.eqStr("and of one more", okError(irModelFill(k3, at(big, 0), 1, num(8, 0), sized(IR_MODEL_MAX_COPY + 1))), long)
  t.eqStr("or of any", okError(irModelCopy(k3, at(big, 0), 1, at(few, 0), 1, free(k3, 64), true)), long)

  // Addresses.
  const m = new IrModelCtx([])
  const o1 = local(m, "%o1", 8, 16)
  const o2 = local(m, "%o2", 8, 4)
  const k4 = irModelMake(m, "@c", IrModelRole.Constant, irModelConst(64, 8), 4, irModelZeroBytes(m))
  const k5 = irModelMake(m, "@d", IrModelRole.Constant, irModelConst(64, 8), 4, irModelZeroBytes(m))
  const pa = irModelMake(m, "p", IrModelRole.Param, irModelConst(64, 8), 4, irModelAnyBytes(m))
  const pb = irModelMake(m, "q", IrModelRole.Param, irModelConst(64, 8), 4, irModelAnyBytes(m))
  const gone = local(m, "%gone", 8, 4)
  irModelLife(m, gone, true)
  const where = [o1, o2, k4, k5, pa, pb, gone].map((id: i32): string => irModelBase(m, id).term)
  const nine = irModelAligned(m, new IrModelPlace("true", o2, irModelConst(64, 4), -1), 8)
  settle(t, m, [
    new Row("an address is aligned", `(not (= ((_ extract 3 0) ${where[0]}) #x0))`, "unsat"),
    new Row("and not null", `(= ${where[1]} #x0000000000000000)`, "unsat"),
    new Row("two locals do not overlap", `(bvult (bvsub ${where[0]} ${where[1]}) #x0000000000000008)`, "unsat"),
    new Row("a local may follow another", `(= (bvsub ${where[0]} ${where[1]}) #x0000000000000008)`, "sat"),
    new Row("two constants may be one", `(= ${where[2]} ${where[3]})`, "sat"),
    new Row("a parameter may be a constant", `(= ${where[2]} ${where[4]})`, "sat"),
    new Row("two parameters may overlap", `(= ${where[4]} (bvadd ${where[5]} #x0000000000000004))`, "sat"),
    new Row("a parameter is no local", `(= ${where[4]} ${where[1]})`, "unsat"),
    new Row("an ended local's place is free", `(= ${where[6]} ${where[1]})`, "sat"),
    new Row("an object does not wrap", `(bvult (bvadd ${where[1]} #x0000000000000008) ${where[1]})`, "unsat"),
    new Row("more than its alignment may hold", nine, "sat"),
    new Row("or not", `(not ${nine})`, "sat"),
  ])
  t.eqStr("no more than one address for each", irModelBase(m, o1).term, where[0])
  t.eqStr("null is address 0", `${irModelAddress(m, irModelNull()).num}`, "0")
  t.eqStr("an object's start is its address", irModelAddress(m, at(o1, 0)).term, where[0])
  const gs = new IrModelCtx([])
  const g1 = irModelMake(gs, "@a", IrModelRole.Global, irModelConst(64, 8), 4, irModelAnyBytes(gs))
  const g2 = irModelMake(gs, "@b", IrModelRole.Global, irModelConst(64, 8), 4, irModelAnyBytes(gs))
  const g3 = irModelMake(gs, "@k", IrModelRole.Constant, irModelConst(64, 8), 4, irModelZeroBytes(gs))
  settle(t, gs, [
    new Row("two globals are apart", `(= ${irModelBase(gs, g1).term} ${irModelBase(gs, g2).term})`, "unsat"),
    new Row("so are one and a constant", `(= ${irModelBase(gs, g1).term} ${irModelBase(gs, g3).term})`, "unsat"),
  ])
  t.eqStr("inside", irModelInside(m, new IrModelPlace("true", o1, irModelConst(64, 8), -1), 0), "true")
  t.eqStr("not inside", irModelInside(m, new IrModelPlace("true", o1, irModelConst(64, 9), -1), 0), "false")
  t.eqStr(
    "nothing is inside no object",
    irModelInside(m, new IrModelPlace("true", -1, irModelConst(64, 0), -1), 0),
    "false",
  )

  // Where two paths meet.
  const j = new IrModelCtx([])
  const v = local(j, "%v", 8, 4)
  const which = irModelDeclare(j, "Bool")
  const before = j.mem[0]
  stores(j, 32, num(32, 1), at(v, 0))
  const left = j.mem[0]
  j.mem[0] = before
  stores(j, 32, num(32, 2), at(v, 0))
  stores(j, 32, num(32, 3), at(v, 4))
  const right = j.mem[0]
  t.ok("a path not taken is dropped", met(j, "true", left, right) === left && met(j, "false", left, right) === right)
  j.mem[0] = met(j, which, left, right)
  const low = loads(j, 32, at(v, 0))
  const high = loads(j, 32, at(v, 4))
  j.mem[0] = before
  stores(j, 64, num(64, 0x0000000700000006), at(v, 0))
  j.mem[0] = met(j, which, j.mem[0], right)
  const low2 = loads(j, 32, at(v, 0))
  const high2 = loads(j, 32, at(v, 4))
  irModelLife(j, v, true)
  j.mem[0] = met(j, which, j.mem[0], right)
  settle(t, j, [
    new Row("one path's value", `(and ${which} (not ${same(j, low, 1)}))`, "unsat"),
    new Row("the other's", `(and (not ${which}) (not ${same(j, low, 2)}))`, "unsat"),
    new Row("written on one path only", `(not (= ${which} ${high.poison}))`, "unsat"),
    new Row("with its value there", `(and (not ${which}) (not ${same(j, high, 3)}))`, "unsat"),
    new Row("two words against one", `(and ${which} (not (and ${same(j, low2, 6)} ${same(j, high2, 7)})))`, "unsat"),
    new Row(
      "and the words themselves",
      `(and (not ${which}) (not (and ${same(j, low2, 2)} ${same(j, high2, 3)})))`,
      "unsat",
    ),
    new Row("ended on one path", `(not (= ${which} ${irModelDead(j, v)}))`, "unsat"),
  ])

  // Widths.
  const widths: i32[] = [1, 7, 8, 16, 32, 64]
  const sizes: string[] = ["1", "1", "1", "2", "4", "8"]
  for (let i = 0; i < widths.length && i < sizes.length; i++) {
    t.eqStr(`i${widths[i]}`, `${irModelScalarSize(j, int(widths[i])).expect("a size")}`, sizes[i])
  }
  t.eqStr("a pointer", `${irModelScalarSize(j, ptr).expect("a size")}`, "8")
  const odd: i32[] = [9, 24, 63, 65, 128]
  for (const w of odd) {
    t.eqStr(
      `i${w} is refused`,
      sizeError(irModelScalarSize(j, int(w))),
      `:0: UNSUPPORTED a load or store of an integer of ${w} bits`,
    )
  }
  t.ok("a float is refused", irModelScalarSize(j, new IrType(IrTypeKind.Float)).isErr())
  return t.done()
}
