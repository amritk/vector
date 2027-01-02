import { Suite } from "nish/testing"
import { IrModelCtx, IrModelRole, IrModelTag, IrModelVal, irModelDeclare } from "../../../src/prove/ir/modelctx"
import { irModelAnyBytes, irModelLoad, irModelMake, irModelStore } from "../../../src/prove/ir/modelmemory"
import {
  irModelEnter,
  irModelKept,
  irModelLeave,
  irModelLooked,
  irModelTagged,
  irModelTouch,
  irModelUnder,
} from "../../../src/prove/ir/modeltag"
import { irModelConst } from "../../../src/prove/ir/modelterm"
import { irModelAgg, irModelInt, irModelMerge, irModelPoint, irModelVoid } from "../../../src/prove/ir/modelvalue"
import { IrType, IrTypeKind } from "../../../src/prove/ir/types"

const said = (r: Result<boolean, string>): string => (r.isErr() ? r.error : "")

const local = (c: IrModelCtx, name: string): i32 =>
  irModelMake(c, name, IrModelRole.Local, irModelConst(64, 8), 8, irModelAnyBytes(c))

const reads = (c: IrModelCtx, ptr: IrModelVal): string =>
  said(irModelTouch(c, ptr.places[0], c.objects[ptr.places[0].object], false))

const writes = (c: IrModelCtx, ptr: IrModelVal): string =>
  said(irModelTouch(c, ptr.places[0], c.objects[ptr.places[0].object], true))

const last = (c: IrModelCtx): string => (c.faults.length > 0 ? c.faults[c.faults.length - 1].what : "")

export const main = (): i32 => {
  const t = new Suite("prove/ir/modeltag")
  const zero = irModelConst(64, 0)
  const clash = ":0: UNSUPPORTED memory reached both through a noalias pointer and around it, with a write"

  // readonly, writeonly, and what a pointer was derived from.
  const a = new IrModelCtx([])
  const x = local(a, "%x")
  const plain = irModelPoint(x, zero, -1)
  const inA = irModelEnter(a)
  const ro = new IrModelTag(-1, inA.frame)
  ro.nowrite = true
  const under = irModelTagged(a, plain, ro)
  t.ok("it is under its own promise", irModelUnder(a, under.places[0].tag, 0))
  t.ok("the pointer it was made from is not", !irModelUnder(a, plain.places[0].tag, 0))
  reads(a, under)
  writes(a, plain)
  t.eqI32("a readonly pointer is read, and others write", a.faults.length, 0)
  writes(a, under)
  t.eqStr("it is not written", last(a), "a write of %x through a pointer promised to make none")
  const wo = new IrModelTag(-1, inA.frame)
  wo.noread = true
  const deep = irModelTagged(a, under, wo)
  t.ok("a promise on a promise is under both", irModelUnder(a, deep.places[0].tag, 0))
  reads(a, deep)
  t.eqStr("a writeonly one is not read", last(a), "a read of %x through a pointer promised to make none")
  const before = a.faults.length
  writes(a, deep)
  t.eqI32("nor written through the readonly one it came from", a.faults.length, before + 1)
  t.eqStr("leaving", said(irModelLeave(a, inA, irModelVoid())), "")
  writes(a, deep)
  t.eqI32("once the call has ended the promise has too", a.faults.length, before + 1)
  t.eqI32("the call is gone", a.scopes.length, 0)

  // noalias.
  const b = new IrModelCtx([])
  const y = local(b, "%y")
  const inB = irModelEnter(b)
  const na = new IrModelTag(-1, inB.frame)
  na.noalias = true
  const bare = irModelPoint(y, zero, -1)
  const alone = irModelTagged(b, bare, na)
  t.eqStr("read through it", reads(b, alone), "")
  t.eqStr("read around it", reads(b, bare), "")
  t.eqStr("written after both", writes(b, alone), clash)
  const b2 = new IrModelCtx([])
  const y2 = local(b2, "%y")
  const z2 = local(b2, "%z")
  const inB2 = irModelEnter(b2)
  const na2 = new IrModelTag(-1, inB2.frame)
  na2.noalias = true
  const alone2 = irModelTagged(b2, irModelPoint(y2, zero, -1), na2)
  t.eqStr("written through it", writes(b2, alone2), "")
  t.eqStr("another object around it", writes(b2, irModelPoint(z2, zero, -1)), "")
  t.eqStr("and the same one", reads(b2, irModelPoint(y2, zero, -1)), clash)
  irModelLeave(b2, inB2, irModelVoid()).expect("it ends")
  t.eqI32("no pointer stays alone", b2.alone.length, 0)
  t.eqStr("after the call it may be", writes(b2, irModelPoint(y2, zero, -1)), "")

  // What a function may touch.
  const d = new IrModelCtx([])
  const g = irModelMake(d, "@g", IrModelRole.Global, irModelConst(64, 8), 8, irModelAnyBytes(d))
  const k = irModelMake(d, "@k", IrModelRole.Constant, irModelConst(64, 8), 8, irModelAnyBytes(d))
  const inD = irModelEnter(d)
  inD.read = false
  inD.write = false
  inD.argWrite = false
  const arg = irModelTagged(d, irModelPoint(g, zero, -1), new IrModelTag(-1, inD.frame))
  reads(d, arg)
  t.eqI32("its argument is read", d.faults.length, 0)
  writes(d, arg)
  t.eqStr("and not written", last(d), "a write of @g in a function promised to make none")
  inD.argWrite = true
  const was = d.faults.length
  writes(d, arg)
  t.eqI32("unless it may be", d.faults.length, was)
  reads(d, irModelPoint(g, zero, -1))
  t.eqStr("a global is not its argument", last(d), "a read of @g in a function promised to make none")
  reads(d, irModelPoint(k, zero, -1))
  const own = local(d, "%own")
  writes(d, irModelPoint(own, zero, -1))
  t.eqI32("constants and its own locals are no matter", d.faults.length, was + 1)
  inD.argRead = false
  reads(d, arg)
  t.eqI32("an argument that may not be read", d.faults.length, was + 2)
  const inner = irModelEnter(d)
  t.ok("each call has its own number", inner.frame !== inD.frame)
  writes(d, irModelPoint(own, zero, -1))
  t.eqI32("a call inside is held to what the outer may", d.faults.length, was + 2)
  reads(d, irModelPoint(g, zero, -1))
  t.eqI32("for the outer's memory too", d.faults.length, was + 3)
  inner.write = false
  writes(d, irModelPoint(own, zero, -1))
  t.eqI32("and to its own promise", d.faults.length, was + 4)

  // nocapture.
  const e = new IrModelCtx([])
  const w = local(e, "%w")
  const slot = local(e, "%slot")
  const inE = irModelEnter(e)
  const nc = new IrModelTag(-1, inE.frame)
  nc.noescape = true
  const held = irModelTagged(e, irModelPoint(w, zero, -1), nc)
  const kept = ":0: UNSUPPORTED a pointer kept by a call that promised not to capture it"
  t.ok("a result holding it", irModelKept(e, held, inE.frame))
  t.ok("or in a field", irModelKept(e, irModelAgg([irModelVoid(), held]), inE.frame))
  t.ok("is not one holding another", !irModelKept(e, irModelPoint(w, zero, -1), inE.frame))
  t.ok("nor of another call", !irModelKept(e, held, inE.frame + 1))
  t.eqStr("it is not returned", said(irModelLeave(e, inE, held)), kept)
  t.eqStr("its address may be seen", said(irModelLooked(e, held)), "")
  const ptr = new IrType(IrTypeKind.Ptr)
  irModelStore(e, ptr, held, irModelPoint(slot, zero, -1), 8).expect("a store")
  t.eqStr("nor left in memory", said(irModelLeave(e, inE, irModelVoid())), kept)
  irModelStore(e, ptr, irModelPoint(w, zero, -1), irModelPoint(slot, zero, -1), 8).expect("a store")
  t.eqStr("unless it was written over", said(irModelLeave(e, inE, irModelVoid())), "")
  const f = new IrModelCtx([])
  const v = local(f, "%v")
  const inF = irModelEnter(f)
  const nl = new IrModelTag(-1, inF.frame)
  nl.noaddress = true
  const hidden = irModelTagged(f, irModelPoint(v, zero, -1), nl)
  const further = irModelTagged(f, hidden, new IrModelTag(-1, inF.frame))
  const shy = ":0: UNSUPPORTED the address of a pointer promised not to be captured"
  t.eqStr("an address promised not to be seen", said(irModelLooked(f, hidden)), shy)
  t.eqStr("nor through another promise", said(irModelLooked(f, further)), shy)
  t.eqStr("it may be returned", said(irModelLeave(f, inF, hidden)), "")
  t.eqStr("and seen after", said(irModelLooked(f, hidden)), "")

  // One promise for each place the pointer may be.
  const h = new IrModelCtx([])
  const h1 = local(h, "%1")
  const h2 = local(h, "%2")
  const cond = irModelDeclare(h, "Bool")
  const two = irModelMerge(h, cond, irModelPoint(h1, zero, -1), irModelPoint(h2, zero, -1)).expect("a pointer")
  const inH = irModelEnter(h)
  const all = new IrModelTag(-1, inH.frame)
  all.nowrite = true
  const once = irModelTagged(h, two, all)
  t.eqI32("two places from one pointer share it", h.tags.length, 1)
  t.eqStr("each keeps its own condition", once.places[0].when, two.places[0].when)
  const split = irModelMerge(h, cond, once, irModelPoint(h1, zero, -1)).expect("a pointer")
  irModelTagged(h, split, all)
  t.eqI32("places under two have one each", h.tags.length, 3)
  const byte = new IrType(IrTypeKind.Int)
  byte.bits = 8
  irModelStore(h, byte, irModelInt(irModelConst(8, 1), "false"), once, 1).expect("a store")
  t.eqI32("a store asks of each place", h.faults.length, 2)
  t.eqStr("when it is there", h.faults[0].term, cond)
  irModelLoad(h, byte, once, 1).expect("a load")
  t.eqI32("a load is allowed", h.faults.length, 2)

  // A tail call ends its caller's variables, and no others.
  const k2 = new IrModelCtx([])
  const earlier = local(k2, "%before")
  const gone = local(k2, "%gone")
  const input = irModelMake(k2, "the input", IrModelRole.Param, irModelConst(64, 8), 8, irModelAnyBytes(k2))
  const inK = irModelEnter(k2)
  const mine = local(k2, "%mine")
  reads(k2, irModelPoint(gone, zero, -1))
  t.eqI32("an ordinary call reads its caller's", k2.faults.length, 0)
  inK.tail = gone
  reads(k2, irModelPoint(earlier, zero, -1))
  reads(k2, irModelPoint(input, zero, -1))
  reads(k2, irModelPoint(mine, zero, -1))
  t.eqI32("a tail call reads what is not its caller's", k2.faults.length, 0)
  reads(k2, irModelPoint(gone, zero, -1))
  t.eqI32("but not what is", k2.faults.length, 1)
  t.eqStr("as a read", last(k2), "a read of %gone, a local of the function that made the tail call")
  writes(k2, irModelPoint(gone, zero, -1))
  t.eqStr("or a write", last(k2), "a write of %gone, a local of the function that made the tail call")
  return t.done()
}
