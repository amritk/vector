/**
 * `prove/ir/modellayout` — how many bytes a type takes, how it is aligned, and
 * where a struct's fields are, by the rules of a 64-bit little-endian target.
 */

import { IrModelCtx, irModelRefusal } from "./modelctx"
import { IrModule, IrType, IrTypeKind } from "./types"

/** The most bytes one object may take. */
export const IR_MODEL_MAX_BYTES: u64 = 1099511627776

/** A type's place in memory. */
export class IrModelLayout {
  /** How many bytes one takes, the padding after it included. */
  size: u64
  /** What its address is a multiple of. */
  align: u64
  /** Where each field of a struct begins. */
  offsets: u64[]

  /**
   * Makes a layout.
   *
   * @param size how many bytes one takes
   * @param align what its address is a multiple of
   * @param offsets where each field of a struct begins
   */
  constructor(size: u64, align: u64, offsets: u64[]) {
    this.size = size
    this.align = align
    this.offsets = offsets
  }
}

/**
 * Checks that a module is for a target whose layout is the one modelled. A
 * module that names no layout takes its target's, which nish makes 64-bit.
 *
 * @param m the module
 * @returns nothing of note, or why it cannot be modelled
 */
export const irModelLayoutCheck = (m: IrModule): Result<boolean, string> => {
  let wide = m.layout === ""
  let start = 0
  const text = `${m.layout}-`
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) !== 45) {
      continue
    }
    const part = text.substring(start, i)
    start = i + 1
    if (part === "E" || part.startsWith("ni:") || (part.startsWith("p:") && !part.startsWith("p:64:64"))) {
      return Err(`${m.path}:1: UNSUPPORTED the data layout part ${part}`)
    }
    if (part.startsWith("i64:64") || part.startsWith("p:64:64")) {
      wide = true
    }
  }
  return wide ? Ok(true) : Err(`${m.path}:1: UNSUPPORTED a data layout that does not align i64 to 64 bits`)
}

/**
 * Finds what a named struct stands for.
 *
 * @param c the evaluation
 * @param m the module the type is written in
 * @param type any type
 * @returns the struct a name stands for, or the type itself when it is no name
 */
export const irModelResolve = (c: IrModelCtx, m: IrModule, type: IrType): Result<IrType, string> => {
  if (type.kind !== IrTypeKind.Named) {
    return Ok(type)
  }
  const at = m.structAt.get(type.name)
  if (at !== undefined && at >= 0 && at < m.structs.length) {
    const body = m.structs[at].body
    if (body !== null) {
      return Ok(body)
    }
  }
  return Err(irModelRefusal(c, `the size of %${type.name}, which has no body`))
}

const irModelRound = (at: u64, align: u64): u64 => (align > 1 ? (at + align - 1) & ~(align - 1) : at)

const irModelScalar = (size: u64): IrModelLayout => new IrModelLayout(size, size, [])

/**
 * Lays a type out.
 *
 * @param c the evaluation
 * @param m the module the type is written in
 * @param type the type
 * @param depth how deep in other types it is, from 0
 * @returns its layout, or why it has none
 */
export const irModelLayout = (c: IrModelCtx, m: IrModule, type: IrType, depth: i32): Result<IrModelLayout, string> => {
  const t = irModelResolve(c, m, type).orReturn()
  if (depth > 32) {
    return Err(irModelRefusal(c, "a type nested more than 32 deep"))
  }
  if (t.kind === IrTypeKind.Int && t.bits > 0 && t.bits <= 64) {
    let size: u64 = 1
    while (size < 8 && size * 8 < toU64(toU32(t.bits))) {
      size = size * 2
    }
    return Ok(irModelScalar(size))
  }
  if (t.kind === IrTypeKind.Ptr || t.kind === IrTypeKind.Double) {
    return Ok(irModelScalar(8))
  }
  if (t.kind === IrTypeKind.Float) {
    return Ok(irModelScalar(4))
  }
  if (t.kind === IrTypeKind.Array && t.elems.length > 0 && t.count >= 0) {
    const one = irModelLayout(c, m, t.elems[0], toI32(toU32(depth) + 1)).orReturn()
    const count = toU64(t.count)
    if (one.size !== 0 && count > IR_MODEL_MAX_BYTES / one.size) {
      return Err(irModelRefusal(c, `an array of ${t.count} elements`))
    }
    return Ok(new IrModelLayout(one.size * count, one.align, []))
  }
  if (t.kind !== IrTypeKind.Struct) {
    const what = t.kind === IrTypeKind.Int ? `an integer of ${t.bits} bits` : `a value of type ${String(t.kind)}`
    return Err(irModelRefusal(c, `${what} in memory`))
  }
  const offsets: u64[] = []
  let at: u64 = 0
  let align: u64 = 1
  for (const e of t.elems) {
    const one = irModelLayout(c, m, e, toI32(toU32(depth) + 1)).orReturn()
    const step = t.packed ? toU64(1) : one.align
    at = irModelRound(at, step)
    offsets.push(at)
    at = at + one.size
    align = step > align ? step : align
    if (at > IR_MODEL_MAX_BYTES) {
      return Err(irModelRefusal(c, `a struct of ${at} bytes`))
    }
  }
  return Ok(new IrModelLayout(irModelRound(at, align), align, offsets))
}
