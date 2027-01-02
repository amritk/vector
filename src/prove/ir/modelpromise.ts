/**
 * `prove/ir/modelpromise` — what the IR promises about a value, a pointer, a
 * call or an access: `nonnull`, `range`, `readonly`, `memory`, `!tbaa` and the
 * rest. A broken promise is undefined behaviour, so each is a check that must
 * be shown, and one that nothing here checks is refused by its name.
 */

import {
  IrModelCtx,
  IrModelKind,
  IrModelPlace,
  IrModelRole,
  IrModelScope,
  IrModelTag,
  IrModelVal,
  irModelAnd,
  irModelFault,
  irModelNot,
  irModelOr,
  irModelRefusal,
} from "./modelctx"
import { irModelLayout } from "./modellayout"
import { irModelAddress, irModelAligned, irModelDead, irModelInside } from "./modelmemory"
import { irModelCompared } from "./modelop"
import { irModelTagged } from "./modeltag"
import { irModelBin, irModelCmp, irModelConst, irModelNumber } from "./modelterm"
import { irModelDefined } from "./modelvalue"
import { irParseType } from "./textparse"
import { IrScan, irScanCount, irScanNext } from "./textscan"
import { IrAttach, IrAttr, IrModule, IrOp } from "./types"

// The call of a promise that outlives the call it was made for.
const irModelForEver: i32 = 2147483647

// Where a pointer breaks a promise, for each place it may be.
const irModelWhere = (
  c: IrModelCtx,
  val: IrModelVal,
  bad: (c: IrModelCtx, p: IrModelPlace, n: u64) => string,
  n: u64,
): string => {
  let out = "false"
  for (const p of val.places) {
    out = irModelOr(c, out, irModelAnd(c, p.when, bad(c, p, n)))
  }
  return out
}

const irModelIsNull = (c: IrModelCtx, p: IrModelPlace, _n: u64): string => {
  // An object's address is never 0, and nothing in it or at its end wraps.
  const inside = irModelInside(c, p, 0)
  if (inside === "true") {
    return "false"
  }
  const at = irModelAddress(c, new IrModelVal(IrModelKind.Ptr, p.off, "false", [p], []))
  return irModelAnd(c, irModelNot(c, inside), irModelCmp(c, "=", at, irModelConst(64, 0)))
}

const irModelSkewed = (c: IrModelCtx, p: IrModelPlace, n: u64): string => irModelNot(c, irModelAligned(c, p, n))

const irModelShort = (c: IrModelCtx, p: IrModelPlace, n: u64): string =>
  p.object < 0 ? "true" : irModelOr(c, irModelDead(c, p.object), irModelNot(c, irModelInside(c, p, n)))

const irModelShortOrNull = (c: IrModelCtx, p: IrModelPlace, n: u64): string =>
  p.object < 0 ? irModelNot(c, irModelCmp(c, "=", p.off, irModelConst(64, 0))) : irModelShort(c, p, n)

// The number of a bound such as `i32 -5` or `7`.
const irModelBound = (word: string): string => {
  let from = 0
  for (let i = 0; i < word.length; i++) {
    if (word.charCodeAt(i) === 32) {
      from = i + 1
    }
  }
  return word.substring(from, word.length)
}

// Whether a number is in none of the ranges, each from its first bound up to
// but not including its second, and around through 0 when that is the lower.
const irModelOutside = (c: IrModelCtx, val: IrModelVal, args: string[]): Result<string, string> => {
  const bits = val.bits.bits
  if (val.kind !== IrModelKind.Int || args.length === 0) {
    return Err(irModelRefusal(c, "a range on anything but an integer"))
  }
  let inside = "false"
  let low = irModelConst(bits, 0)
  let second = false
  for (const arg of args) {
    const bound = irModelNumber(bits, irModelBound(arg))
    if (second) {
      if (irModelCmp(c, "=", low, bound) !== "false") {
        return Err(irModelRefusal(c, "a range whose two bounds are not two different numbers"))
      }
      const from = irModelBin(c, "bvsub", val.bits, low)
      inside = irModelOr(c, inside, irModelCmp(c, "bvult", from, irModelBin(c, "bvsub", bound, low)))
    }
    low = bound
    second = !second
  }
  return second ? Err(irModelRefusal(c, "a range with half a bound")) : Ok(irModelNot(c, inside))
}

const irModelIsValuePromise = (name: string): boolean =>
  name === "noundef" ||
  name === "nonnull" ||
  name === "range" ||
  name === "align" ||
  name === "dereferenceable" ||
  name === "dereferenceable_or_null"

// Checks one promise about a value.
const irModelPromised = (
  c: IrModelCtx,
  val: IrModelVal,
  name: string,
  args: string[],
  what: string,
): Result<boolean, string> => {
  if (name === "noundef") {
    irModelDefined(c, val, what)
    return Ok(true)
  }
  let bad = "false"
  if (name === "range") {
    bad = irModelOutside(c, val, args).orReturn()
  } else {
    if (val.kind !== IrModelKind.Ptr) {
      return Err(irModelRefusal(c, `${name} on a value that is not a pointer`))
    }
    const n = toU64(args.length > 0 ? irScanCount(irModelBound(args[0])) : toI64(0))
    if (name === "nonnull") {
      bad = irModelWhere(c, val, irModelIsNull, 0)
    } else if (name === "align") {
      bad = irModelWhere(c, val, irModelSkewed, n)
    } else if (name === "dereferenceable") {
      bad = irModelWhere(c, val, irModelShort, n)
    } else {
      bad = irModelWhere(c, val, irModelShortOrNull, n)
    }
  }
  const shown = args.length > 0 ? `${name}(${args.join(", ")})` : name
  irModelFault(c, irModelAnd(c, irModelNot(c, val.poison), bad), `${what} that breaks its ${shown}`)
  return Ok(true)
}

// A promise about nothing that the model has, so that nothing can break it:
// how a number is widened for the machine, that nothing is freed, what is left
// behind by an unwind (no claim looks at memory after a panic), and that an
// argument is a constant.
const irModelIdleAttr = (name: string): boolean =>
  name === "zeroext" || name === "signext" || name === "nofree" || name === "dead_on_unwind" || name === "immarg"

// What `captures(…)` leaves out.
const irModelCaptures = (c: IrModelCtx, say: IrModelTag, args: string[]): Result<boolean, string> => {
  let address = false
  let whole = false
  let reads = false
  for (const arg of args) {
    if (arg === "address") {
      address = true
    } else if (arg === "provenance") {
      whole = true
    } else if (arg === "read_provenance") {
      reads = true
    } else if (arg !== "none" && arg !== "address_is_null") {
      return Err(irModelRefusal(c, `captures(${args.join(", ")})`))
    }
  }
  say.noaddress = say.noaddress || !(address || whole || reads)
  say.noescape = say.noescape || !(whole || reads)
  return Ok(reads && !whole)
}

// The memory an `sret(T)` promises: room for a T, aligned for it.
const irModelResultRoom = (
  c: IrModelCtx,
  m: IrModule,
  val: IrModelVal,
  attr: IrAttr,
  what: string,
): Result<boolean, string> => {
  const scan = new IrScan(c.path, attr.args.join(", "), 0, c.line)
  irScanNext(scan)
  const room = irModelLayout(c, m, irParseType(scan).orReturn(), 0).orReturn()
  irModelPromised(c, val, "dereferenceable", [`${room.size}`], what).orReturn()
  return irModelPromised(c, val, "align", [`${room.align}`], what)
}

// Whether what a pointer points to can be written at all.
const irModelWritable = (c: IrModelCtx, val: IrModelVal, what: string): Result<boolean, string> => {
  for (const p of val.places) {
    if (p.object >= 0 && p.object < c.objects.length) {
      const role = c.objects[p.object].role
      if (role === IrModelRole.Param) {
        return Err(irModelRefusal(c, `writable on ${what}, an array parameter`))
      }
      if (role === IrModelRole.Constant) {
        irModelFault(c, p.when, `${what} that breaks its writable`)
      }
    }
  }
  return Ok(true)
}

/**
 * Checks what is promised about an argument, as it is passed.
 *
 * @param c the evaluation, inside the call
 * @param m the module the promises are written in
 * @param val the argument
 * @param attrs the promises, `returned` left to {@link irModelReturned}
 * @param what what the argument is, for a message
 * @param scope the call it is passed to
 * @returns the argument the call is given, or why it cannot be modelled
 */
export const irModelArgument = (
  c: IrModelCtx,
  m: IrModule,
  val: IrModelVal,
  attrs: IrAttr[],
  what: string,
  scope: IrModelScope,
): Result<IrModelVal, string> => {
  const say = new IrModelTag(-1, scope.frame)
  let tagged = scope.argRead !== scope.read || scope.argWrite !== scope.write
  let reads = false
  for (const a of attrs) {
    const name = a.name
    if (irModelIsValuePromise(name)) {
      irModelPromised(c, val, name, a.args, what).orReturn()
      continue
    }
    if (irModelIdleAttr(name) || name === "returned") {
      continue
    }
    if (val.kind !== IrModelKind.Ptr) {
      return Err(irModelRefusal(c, `${name} on ${what}`))
    }
    tagged = true
    if (name === "noalias") {
      say.noalias = true
    } else if (name === "readonly") {
      say.nowrite = true
    } else if (name === "writeonly") {
      say.noread = true
    } else if (name === "readnone") {
      say.nowrite = true
      say.noread = true
    } else if (name === "nocapture") {
      say.noescape = true
      say.noaddress = true
    } else if (name === "captures") {
      reads = irModelCaptures(c, say, a.args).orReturn() || reads
    } else if (name === "sret") {
      irModelResultRoom(c, m, val, a, what).orReturn()
    } else if (name === "writable") {
      irModelWritable(c, val, what).orReturn()
    } else {
      return Err(irModelRefusal(c, `${name} on ${what}`))
    }
  }
  if (val.kind !== IrModelKind.Ptr || !tagged) {
    return Ok(val)
  }
  let out = val
  if (reads) {
    // What is kept of the pointer may only ever be read through.
    const after = new IrModelTag(-1, irModelForEver)
    after.nowrite = true
    out = irModelTagged(c, out, after)
  }
  return Ok(irModelTagged(c, out, say))
}

/**
 * Checks what is promised about the result of a call.
 *
 * @param c the evaluation
 * @param val the result
 * @param attrs the promises
 * @param what what the result is, for a message
 * @returns nothing of note, or the promise that is not modelled
 */
export const irModelResult = (
  c: IrModelCtx,
  val: IrModelVal,
  attrs: IrAttr[],
  what: string,
): Result<boolean, string> => {
  for (const a of attrs) {
    if (irModelIsValuePromise(a.name)) {
      irModelPromised(c, val, a.name, a.args, what).orReturn()
    } else if (!irModelIdleAttr(a.name)) {
      return Err(irModelRefusal(c, `${a.name} on ${what}`))
    }
  }
  return Ok(true)
}

/**
 * Checks that a call returned the argument it marks `returned`.
 *
 * @param c the evaluation
 * @param arg the argument, as the call was given it
 * @param result what the call returned
 * @param what what the result is, for a message
 * @returns nothing of note, or why the two cannot be compared
 */
export const irModelReturned = (
  c: IrModelCtx,
  arg: IrModelVal,
  result: IrModelVal,
  what: string,
): Result<boolean, string> => {
  const differs = irModelCompared(c, "ne", [], arg, result).orReturn()
  const bad = irModelOr(c, result.poison, irModelCmp(c, "=", differs.bits, irModelConst(1, 1)))
  irModelFault(c, irModelAnd(c, irModelNot(c, arg.poison), bad), `${what} that is not its returned argument`)
  return Ok(true)
}

// Narrows what a call may touch by one clause of `memory(…)`.
const irModelMay = (c: IrModelCtx, scope: IrModelScope, clauses: string[]): Result<boolean, string> => {
  let read = false
  let write = false
  let argRead = false
  let argWrite = false
  let first = true
  for (const clause of clauses) {
    const colon = clause.indexOf(":")
    const where = colon < 0 ? "" : clause.substring(0, colon)
    const how = irModelBound(clause)
    const reads = how === "read" || how === "readwrite"
    const writes = how === "write" || how === "readwrite"
    if (!reads && !writes && how !== "none") {
      return Err(irModelRefusal(c, `memory(${clauses.join(", ")})`))
    }
    if (where === "" && first) {
      read = reads
      write = writes
      argRead = reads
      argWrite = writes
    } else if (where === "argmem") {
      argRead = reads
      argWrite = writes
    } else if (where !== "inaccessiblemem" && where !== "errnomem") {
      // Those two are memory that no object here is.
      return Err(irModelRefusal(c, `memory(${clauses.join(", ")})`))
    }
    first = false
  }
  scope.read = scope.read && read
  scope.write = scope.write && write
  scope.argRead = scope.argRead && argRead
  scope.argWrite = scope.argWrite && argWrite
  return Ok(true)
}

// An attribute of a function that changes no meaning a claim can see: how hot
// it is, what the optimizer may do to it, how it is linked and guarded, what
// its name for an unwinder is; and what no function that is modelled can do:
// free, wait for another thread, call back from outside, or call itself.
// `mustprogress` makes a loop without end undefined, and such a loop is an
// overrun already. `noreturn` is `irModelNoReturn`'s.
const irModelIdleFunctionAttr = (name: string): boolean =>
  name.startsWith('"') ||
  name === "mustprogress" ||
  name === "noreturn" ||
  name === "nofree" ||
  name === "nosync" ||
  name === "norecurse" ||
  name === "cold" ||
  name === "hot" ||
  name === "noinline" ||
  name === "alwaysinline" ||
  name === "inlinehint" ||
  name === "minsize" ||
  name === "optsize" ||
  name === "optnone" ||
  name === "nonlazybind" ||
  name === "ssp" ||
  name === "sspstrong" ||
  name === "sspreq" ||
  name === "uwtable" ||
  name === "align"

/**
 * Narrows what a call may do by the attributes of a function or of the call.
 *
 * @param c the evaluation
 * @param scope the call
 * @param attrs the attributes, their groups written out
 * @returns nothing of note, or the attribute that is not modelled
 */
export const irModelConfine = (c: IrModelCtx, scope: IrModelScope, attrs: IrAttr[]): Result<boolean, string> => {
  for (const a of attrs) {
    const name = a.name
    if (name === "nounwind") {
      scope.nounwind = true
    } else if (name === "willreturn") {
      scope.willreturn = true
    } else if (name === "memory") {
      irModelMay(c, scope, a.args).orReturn()
    } else if (name === "readnone") {
      irModelMay(c, scope, ["none"]).orReturn()
    } else if (name === "readonly") {
      irModelMay(c, scope, ["read"]).orReturn()
    } else if (name === "writeonly") {
      irModelMay(c, scope, ["write"]).orReturn()
    } else if (!irModelIdleFunctionAttr(name)) {
      return Err(irModelRefusal(c, `the function attribute ${name}`))
    }
  }
  return Ok(true)
}

/**
 * Says whether attributes promise that a call never returns.
 *
 * @param attrs the attributes of the function or of the call
 * @returns whether one is `noreturn`
 */
export const irModelNoReturn = (attrs: IrAttr[]): boolean => attrs.some((a: IrAttr): boolean => a.name === "noreturn")

// Two accesses under different `!tbaa` types promise not to overlap. Which
// types may overlap is not worked out: two on one object are refused once one
// of them writes.
const irModelTyped = (c: IrModelCtx, ptr: IrModelVal, key: string, write: boolean): Result<boolean, string> => {
  for (const p of ptr.places) {
    if (p.object < 0 || p.object >= c.objects.length) {
      continue
    }
    const object = c.objects[p.object]
    object.mixed = object.mixed || (object.typed !== "" && object.typed !== key)
    object.typed = key
    object.stored = object.stored || write
    if (object.mixed && object.stored) {
      return Err(irModelRefusal(c, `${object.name} written under one tbaa type and reached under another`))
    }
  }
  return Ok(true)
}

const irModelUnwritten = (c: IrModelCtx, ptr: IrModelVal): boolean =>
  ptr.places.every(
    (p: IrModelPlace): boolean =>
      p.object < 0 ||
      (p.object < c.objects.length &&
        (c.objects[p.object].role === IrModelRole.Param || c.objects[p.object].role === IrModelRole.Constant)),
  )

/**
 * Checks the metadata attached to an instruction.
 *
 * @param c the evaluation
 * @param m the module the instruction is in
 * @param op the instruction
 * @param attached its metadata
 * @param val what it made, or null
 * @param ptr the address it loads or stores at, or null
 * @returns nothing of note, or the attachment that is not modelled
 */
export const irModelAttached = (
  c: IrModelCtx,
  m: IrModule,
  op: IrOp,
  attached: IrAttach[],
  val: IrModelVal | null,
  ptr: IrModelVal | null,
): Result<boolean, string> => {
  for (const a of attached) {
    const name = a.name
    if (
      name === "dbg" ||
      name === "prof" ||
      name === "llvm.loop" ||
      name === "nosanitize" ||
      name === "DIAssignID" ||
      // A load can only break these with a store that carries one.
      (op === IrOp.Load && (name === "noalias" || name === "alias.scope"))
    ) {
      continue
    }
    if (val !== null && irModelIsValuePromise(name)) {
      irModelPromised(c, val, name, a.args, `the result of a ${String(op)}`).orReturn()
      continue
    }
    if (ptr !== null && name === "tbaa") {
      irModelTyped(c, ptr, `${m.path}!${a.node}`, op === IrOp.Store).orReturn()
      continue
    }
    if (ptr !== null && op === IrOp.Load && name === "invariant.load" && irModelUnwritten(c, ptr)) {
      continue
    }
    return Err(irModelRefusal(c, `the attachment !${name} on ${String(op)}`))
  }
  return Ok(true)
}
