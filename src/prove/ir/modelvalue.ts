/**
 * `prove/ir/modelvalue` — the values of a function: making them, and taking one
 * of two where paths meet. A value may be undefined; copying such a value is
 * allowed, and acting on it is a fault.
 */

import {
  IrModelBits,
  IrModelCtx,
  IrModelKind,
  IrModelPlace,
  IrModelVal,
  irModelAnd,
  irModelFault,
  irModelNot,
  irModelPick,
  irModelRefusal,
} from "./modelctx"
import { irModelResolve } from "./modellayout"
import { irModelBit, irModelCond, irModelConst, irModelIte } from "./modelterm"
import { IrModule, IrType, IrTypeKind } from "./types"

/**
 * Makes what a `void` call gives.
 *
 * @returns the value
 */
export const irModelVoid = (): IrModelVal => new IrModelVal(IrModelKind.Void, irModelConst(1, 0), "false", [], [])

/**
 * Makes an integer.
 *
 * @param bits the bit vector
 * @param poison the Bool that it is undefined
 * @returns the value
 */
export const irModelInt = (bits: IrModelBits, poison: string): IrModelVal =>
  new IrModelVal(IrModelKind.Int, bits, poison, [], [])

/**
 * Makes a pointer.
 *
 * @param places where it may point, of which exactly one holds
 * @param poison the Bool that it is undefined
 * @returns the value
 */
export const irModelPtr = (places: IrModelPlace[], poison: string): IrModelVal =>
  new IrModelVal(IrModelKind.Ptr, irModelConst(1, 0), poison, places, [])

/**
 * Makes a pointer to one place.
 *
 * @param object the object, or -1 for an address in none
 * @param off how many bytes after its start
 * @param tag the promise it is passed under, or -1
 * @returns the value
 */
export const irModelPoint = (object: i32, off: IrModelBits, tag: i32): IrModelVal =>
  irModelPtr([new IrModelPlace("true", object, off, tag)], "false")

/**
 * Makes the null pointer.
 *
 * @returns the value
 */
export const irModelNull = (): IrModelVal => irModelPoint(-1, irModelConst(64, 0), -1)

/**
 * Makes a struct or an array.
 *
 * @param fields its fields
 * @returns the value
 */
export const irModelAgg = (fields: IrModelVal[]): IrModelVal =>
  new IrModelVal(IrModelKind.Agg, irModelConst(1, 0), "false", [], fields)

/**
 * Makes the same value, undefined where it was and where something else holds.
 *
 * @param val a value that is no aggregate
 * @param poison the Bool that it is undefined
 * @returns the value
 */
export const irModelWithPoison = (val: IrModelVal, poison: string): IrModelVal =>
  new IrModelVal(val.kind, val.bits, poison, val.places, val.fields)

/**
 * Makes a value of a type with every bit 0, or one that is undefined.
 *
 * @param c the evaluation
 * @param m the module the type is written in
 * @param type the type
 * @param poison `true` for an undefined value, `false` for zero
 * @returns the value, or why the type has none here
 */
export const irModelBlank = (c: IrModelCtx, m: IrModule, type: IrType, poison: string): Result<IrModelVal, string> => {
  const t = irModelResolve(c, m, type).orReturn()
  if (t.kind === IrTypeKind.Int) {
    return Ok(irModelInt(irModelConst(t.bits, 0), poison))
  }
  if (t.kind === IrTypeKind.Ptr) {
    return Ok(irModelWithPoison(irModelNull(), poison))
  }
  const fields: IrModelVal[] = []
  if (t.kind === IrTypeKind.Struct) {
    for (const e of t.elems) {
      fields.push(irModelBlank(c, m, e, poison).orReturn())
    }
    return Ok(irModelAgg(fields))
  }
  if (t.kind === IrTypeKind.Array && t.elems.length > 0 && t.count <= 4096) {
    const one = irModelBlank(c, m, t.elems[0], poison).orReturn()
    for (let i: i64 = 0; i < t.count; i++) {
      fields.push(one)
    }
    return Ok(irModelAgg(fields))
  }
  return Err(irModelRefusal(c, `a value of type ${String(t.kind)}`))
}

const irModelMergePlaces = (c: IrModelCtx, cond: string, a: IrModelPlace[], b: IrModelPlace[]): IrModelPlace[] => {
  const out: IrModelPlace[] = []
  const no = irModelNot(c, cond)
  for (const p of a) {
    const at = b.findIndex((q: IrModelPlace): boolean => q.object === p.object && q.tag === p.tag)
    if (at >= 0 && at < b.length) {
      const q = b[at]
      out.push(
        new IrModelPlace(irModelPick(c, cond, p.when, q.when), p.object, irModelIte(c, cond, p.off, q.off), p.tag),
      )
    } else {
      out.push(new IrModelPlace(irModelAnd(c, cond, p.when), p.object, p.off, p.tag))
    }
  }
  for (const q of b) {
    if (!a.some((p: IrModelPlace): boolean => q.object === p.object && q.tag === p.tag)) {
      out.push(new IrModelPlace(irModelAnd(c, no, q.when), q.object, q.off, q.tag))
    }
  }
  return out.filter((p: IrModelPlace): boolean => p.when !== "false")
}

/**
 * Takes one of two values.
 *
 * @param c the evaluation
 * @param cond which to take
 * @param a what it is when `cond` holds
 * @param b what it is when it does not, of the same type
 * @returns the value, or `Err` when one is a pointer and the other is not
 */
export const irModelMerge = (c: IrModelCtx, cond: string, a: IrModelVal, b: IrModelVal): Result<IrModelVal, string> => {
  if (cond === "true") {
    return Ok(a)
  }
  if (cond === "false") {
    return Ok(b)
  }
  if (a.kind === IrModelKind.Agg && b.kind === IrModelKind.Agg && a.fields.length === b.fields.length) {
    const fields: IrModelVal[] = []
    for (let i = 0; i < a.fields.length && i < b.fields.length; i++) {
      fields.push(irModelMerge(c, cond, a.fields[i], b.fields[i]).orReturn())
    }
    return Ok(irModelAgg(fields))
  }
  const poison = irModelPick(c, cond, a.poison, b.poison)
  // What an undefined value would have been does not matter, so the other's term is kept.
  if (a.poison === "true") {
    return Ok(irModelWithPoison(b, poison))
  }
  if (b.poison === "true") {
    return Ok(irModelWithPoison(a, poison))
  }
  if (a.kind === IrModelKind.Int && b.kind === IrModelKind.Int && a.bits.bits === b.bits.bits) {
    if (a.bits.bits === 1) {
      return Ok(irModelInt(irModelBit(irModelPick(c, cond, irModelCond(c, a.bits), irModelCond(c, b.bits))), poison))
    }
    return Ok(irModelInt(irModelIte(c, cond, a.bits, b.bits), poison))
  }
  if (a.kind === IrModelKind.Ptr && b.kind === IrModelKind.Ptr) {
    return Ok(irModelPtr(irModelMergePlaces(c, cond, a.places, b.places), poison))
  }
  if (a.kind === IrModelKind.Void && b.kind === IrModelKind.Void) {
    return Ok(a)
  }
  return Err(irModelRefusal(c, "memory that holds a pointer on one path and an integer on another"))
}

/**
 * Records a fault where a value that may be undefined is acted on.
 *
 * @param c the evaluation
 * @param val the value
 * @param what what acts on it
 */
export const irModelDefined = (c: IrModelCtx, val: IrModelVal, what: string): void => {
  irModelFault(c, val.poison, `${what} that is undefined`)
  for (const f of val.fields) {
    irModelDefined(c, f, what)
  }
}
