/** What a `getelementptr` computes, and the promise `inbounds` makes about it. */

import {
  IrModelBits,
  IrModelCtx,
  IrModelKind,
  IrModelPlace,
  IrModelVal,
  irModelAnd,
  irModelFault,
  irModelNot,
  irModelOr,
  irModelRefusal,
} from "./modelctx"
import { irModelLayout, irModelResolve } from "./modellayout"
import { irModelBin, irModelCmp, irModelConst, irModelExtend, irModelOver } from "./modelterm"
import { irModelPtr } from "./modelvalue"
import { IrModule, IrType, IrTypeKind } from "./types"

// One index's distance in bytes, and whether computing it overflows.
class IrModelStep {
  by: IrModelBits
  over: string

  constructor(by: IrModelBits, over: string) {
    this.by = by
    this.over = over
  }
}

const irModelStride = (c: IrModelCtx, m: IrModule, type: IrType, index: IrModelBits): Result<IrModelStep, string> => {
  const size = irModelConst(64, irModelLayout(c, m, type, 0).orReturn().size)
  if (index.bits > 64) {
    // Cutting an index would drop what makes it out of bounds.
    return Err(irModelRefusal(c, `a getelementptr index of ${index.bits} bits`))
  }
  const wide = irModelExtend(c, index, 64, true)
  return Ok(new IrModelStep(irModelBin(c, "bvmul", wide, size), irModelOver(c, "bvsmulo", wide, size)))
}

const irModelSteps = (
  c: IrModelCtx,
  m: IrModule,
  over: IrType,
  indexes: IrModelVal[],
): Result<IrModelStep[], string> => {
  const steps: IrModelStep[] = []
  let at = over
  for (let i = 0; i < indexes.length; i++) {
    const index = indexes[i]
    if (index.kind !== IrModelKind.Int) {
      return Err(irModelRefusal(c, "a getelementptr index that is not an integer"))
    }
    if (i === 0) {
      steps.push(irModelStride(c, m, at, index.bits).orReturn())
      continue
    }
    const t = irModelResolve(c, m, at).orReturn()
    if (t.kind === IrTypeKind.Array && t.elems.length > 0) {
      at = t.elems[0]
      steps.push(irModelStride(c, m, at, index.bits).orReturn())
      continue
    }
    const layout = irModelLayout(c, m, t, 0).orReturn()
    const field = index.bits.num
    if (
      t.kind !== IrTypeKind.Struct ||
      !index.bits.known ||
      field >= toU64(toU32(layout.offsets.length)) ||
      field >= toU64(toU32(t.elems.length))
    ) {
      return Err(irModelRefusal(c, `a getelementptr into a ${String(t.kind)} by this index`))
    }
    steps.push(new IrModelStep(irModelConst(64, layout.offsets[toI32(field)]), "false"))
    at = t.elems[toI32(field)]
  }
  return Ok(steps)
}

// Whether an offset is in the object, or one past its end; for an address in no object, whether it stayed put.
const irModelWithin = (c: IrModelCtx, place: IrModelPlace, off: IrModelBits): string =>
  place.object >= 0 && place.object < c.objects.length
    ? irModelCmp(c, "bvule", off, c.objects[place.object].size)
    : irModelCmp(c, "=", off, place.off)

/**
 * Computes an address from another and a path of indexes. With `inbounds`,
 * the start and every address on the way must be in the object or one past its
 * end, and no multiplication may overflow: each is a check.
 *
 * @param c the evaluation
 * @param m the module that names the types
 * @param over the type the first index counts
 * @param flags its flags as written
 * @param base where it starts
 * @param indexes the indexes
 * @returns the address, or why it cannot be modelled
 */
export const irModelGep = (
  c: IrModelCtx,
  m: IrModule,
  over: IrType,
  flags: string[],
  base: IrModelVal,
  indexes: IrModelVal[],
): Result<IrModelVal, string> => {
  const inbounds = flags.indexOf("inbounds") >= 0
  const upward = flags.indexOf("nuw") >= 0
  for (const flag of flags) {
    if (!inbounds || (flag !== "inbounds" && flag !== "nusw" && flag !== "nuw")) {
      return Err(irModelRefusal(c, `the flag ${flag} on getelementptr without inbounds`))
    }
  }
  if (base.kind !== IrModelKind.Ptr) {
    return Err(irModelRefusal(c, "a getelementptr of a value that is not a pointer"))
  }
  const steps = irModelSteps(c, m, over, indexes).orReturn()
  let poison = base.poison
  for (const index of indexes) {
    poison = irModelOr(c, poison, index.poison)
  }
  const sound = irModelNot(c, poison)
  const zero = irModelConst(64, 0)
  // Staying put is in bounds anywhere, but not by a multiplication that wraps to 0.
  const still = steps.every((s: IrModelStep): boolean => s.by.known && s.by.num === 0 && s.over === "false")
  const places: IrModelPlace[] = []
  for (const p of base.places) {
    const name = p.object >= 0 && p.object < c.objects.length ? c.objects[p.object].name : "any object"
    let off = p.off
    let bad = inbounds && !still ? irModelNot(c, irModelWithin(c, p, off)) : "false"
    for (const s of steps) {
      off = irModelBin(c, "bvadd", off, s.by)
      if (inbounds && !still) {
        bad = irModelOr(c, bad, irModelOr(c, s.over, irModelNot(c, irModelWithin(c, p, off))))
      }
    }
    irModelFault(c, irModelAnd(c, sound, irModelAnd(c, p.when, bad)), `an address computed outside ${name}`)
    places.push(new IrModelPlace(p.when, p.object, off, p.tag))
  }
  if (upward) {
    let down = "false"
    for (const s of steps) {
      down = irModelOr(c, down, irModelCmp(c, "bvslt", s.by, zero))
    }
    irModelFault(c, irModelAnd(c, sound, down), "a getelementptr that breaks its nuw")
  }
  return Ok(irModelPtr(places, poison))
}
