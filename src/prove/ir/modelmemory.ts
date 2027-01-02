/**
 * `prove/ir/modelmemory` — the byte memory. Each local, global and array is an
 * object of its own with a size. Its bytes are an SMT array, little endian,
 * with the values last written at constant offsets kept beside it whole, so
 * that a pointer or a constant that was stored is read back as what it was.
 */

import {
  IrModelBits,
  IrModelCell,
  IrModelContent,
  IrModelCtx,
  IrModelKind,
  IrModelObject,
  IrModelPlace,
  IrModelRole,
  IrModelVal,
  irModelAnd,
  irModelAssert,
  irModelDeclare,
  irModelDef,
  irModelFault,
  irModelNot,
  irModelOr,
  irModelPick,
  irModelRefusal,
} from "./modelctx"
import { irModelTouch } from "./modeltag"
import {
  irModelBin,
  irModelBit,
  irModelCmp,
  irModelConcat,
  irModelCond,
  irModelConst,
  irModelCut,
  irModelExtend,
  irModelIte,
  irModelTerm,
} from "./modelterm"
import { irModelDefined, irModelInt, irModelMerge, irModelNull, irModelWithPoison } from "./modelvalue"
import { IrType, IrTypeKind } from "./types"

const irModelBytesSort = (): string => "(Array (_ BitVec 64) (_ BitVec 8))"

const irModelFlagsSort = (): string => "(Array (_ BitVec 64) Bool)"

/**
 * Makes an object.
 *
 * @param c the evaluation
 * @param name what the IR calls it
 * @param role what it is
 * @param size its size in bytes
 * @param align the alignment its address has
 * @param bytes the SMT array of its bytes, or nothing when none is written yet
 * @returns the object's number
 */
export const irModelMake = (
  c: IrModelCtx,
  name: string,
  role: IrModelRole,
  size: IrModelBits,
  align: u64,
  bytes: string,
): i32 => {
  const id = c.objects.length
  const object = new IrModelObject(name, role, size, align, c.mem.length)
  const content = new IrModelContent(id, bytes, bytes === "" ? "true" : "false", [], "false")
  if (role === IrModelRole.Constant || role === IrModelRole.Param) {
    object.fixed = content
  } else {
    c.mem.push(content)
  }
  c.objects.push(object)
  return id
}

/**
 * Makes an array of bytes nothing is known about.
 *
 * @param c the evaluation
 * @returns its name
 */
export const irModelAnyBytes = (c: IrModelCtx): string => irModelDeclare(c, irModelBytesSort())

/**
 * Makes an array of bytes that are all 0.
 *
 * @param c the evaluation
 * @returns its name
 */
export const irModelZeroBytes = (c: IrModelCtx): string =>
  irModelDef(c, irModelBytesSort(), `((as const ${irModelBytesSort()}) #x00)`)

// What an object holds now, or null once the call that made it has ended.
const irModelHeld = (c: IrModelCtx, id: i32): IrModelContent | null => {
  if (id < 0 || id >= c.objects.length) {
    return null
  }
  const object = c.objects[id]
  if (object.fixed !== null) {
    return object.fixed
  }
  const slot = object.slot
  if (slot >= 0 && slot < c.mem.length && c.mem[slot].owner === id) {
    return c.mem[slot]
  }
  return null
}

/**
 * Begins or ends the life of a local.
 *
 * @param c the evaluation
 * @param id the object
 * @param dead whether it ends
 */
export const irModelLife = (c: IrModelCtx, id: i32, dead: boolean): void => {
  const held = irModelHeld(c, id)
  if (held !== null && id >= 0 && id < c.objects.length) {
    const slot = c.objects[id].slot
    if (slot >= 0 && slot < c.mem.length) {
      c.mem[slot] = new IrModelContent(id, "", "true", [], dead ? "true" : "false")
    }
  }
}

const irModelAt = (c: IrModelCtx, off: IrModelBits, add: u64): IrModelBits =>
  irModelBin(c, "bvadd", off, irModelConst(64, add))

const irModelWidth = (size: u64): i32 => toI32(toU32(size) * 8)

// A value as the bits it takes in memory: an integer, or a pointer known to be null.
const irModelRaw = (c: IrModelCtx, val: IrModelVal, size: u64): Result<IrModelBits, string> => {
  const width = irModelWidth(size)
  if (val.poison === "true") {
    return Ok(irModelConst(width, 0))
  }
  if (val.kind === IrModelKind.Int) {
    return Ok(irModelExtend(c, val.bits, width, false))
  }
  if (val.kind === IrModelKind.Ptr && val.places.length === 1 && val.places[0].object < 0) {
    const off = val.places[0].off
    return off.known ? Ok(off) : Err(irModelRefusal(c, "the bytes of a pointer"))
  }
  return Err(irModelRefusal(c, "the bytes of a pointer"))
}

// The content with its cells written into its arrays, for an offset that is no constant.
const irModelFlat = (c: IrModelCtx, held: IrModelContent, size: IrModelBits): Result<IrModelContent, string> => {
  if (held.cells.length === 0 && held.bytes !== "") {
    return Ok(held)
  }
  const old = held.flat
  if (old !== null) {
    return Ok(old)
  }
  let bytes = held.bytes === "" ? irModelZeroBytes(c) : held.bytes
  let covered: u64 = 0
  let clean = true
  for (const cell of held.cells) {
    covered = covered + cell.size
    clean = clean && cell.val.poison === "false"
  }
  const whole = clean && (held.unset === "false" || (size.known && covered === size.num))
  let unset = whole ? "false" : held.unset
  if (!whole && (unset === "true" || unset === "false")) {
    unset = irModelDef(c, irModelFlagsSort(), `((as const ${irModelFlagsSort()}) ${unset})`)
  }
  let pending = 0
  for (const cell of held.cells) {
    const raw = irModelRaw(c, cell.val, cell.size).orReturn()
    for (let i: u64 = 0; i < cell.size; i++) {
      const at = irModelConst(64, cell.at + i).term
      bytes = `(store ${bytes} ${at} ${irModelCut(c, raw, irModelWidth(i), 8).term})`
      if (!whole) {
        unset = `(store ${unset} ${at} ${cell.val.poison})`
      }
    }
    pending++
    if (pending === 8) {
      pending = 0
      bytes = irModelDef(c, irModelBytesSort(), bytes)
      unset = irModelDef(c, irModelFlagsSort(), unset)
    }
  }
  const out = new IrModelContent(
    held.owner,
    irModelDef(c, irModelBytesSort(), bytes),
    irModelDef(c, irModelFlagsSort(), unset),
    [],
    held.dead,
  )
  held.flat = out
  return Ok(out)
}

const irModelUnsetAt = (c: IrModelCtx, unset: string, at: IrModelBits): string =>
  unset === "true" || unset === "false" ? unset : irModelDef(c, "Bool", `(select ${unset} ${at.term})`)

// One byte from the arrays alone.
const irModelByte = (c: IrModelCtx, held: IrModelContent, at: IrModelBits): IrModelVal =>
  held.bytes === ""
    ? irModelInt(irModelConst(8, 0), "true")
    : irModelInt(irModelTerm(c, 8, `(select ${held.bytes} ${at.term})`), irModelUnsetAt(c, held.unset, at))

// `size` bytes as one integer, whatever was stored there.
const irModelBytesAt = (
  c: IrModelCtx,
  held: IrModelContent,
  objectSize: IrModelBits,
  off: IrModelBits,
  size: u64,
): Result<IrModelVal, string> => {
  const from = off.known ? held : irModelFlat(c, held, objectSize).orReturn()
  let out = irModelConst(8, 0)
  let poison = "false"
  for (let i: u64 = 0; i < size; i++) {
    const at = irModelAt(c, off, i)
    let byte = irModelByte(c, from, at)
    if (off.known) {
      for (const cell of from.cells) {
        if (at.num >= cell.at && at.num - cell.at < cell.size) {
          const raw = irModelRaw(c, cell.val, cell.size).orReturn()
          const whole = i === 0 && off.num + size <= cell.at + cell.size
          const low = irModelWidth(at.num - cell.at)
          if (whole) {
            return Ok(irModelInt(irModelCut(c, raw, low, irModelWidth(size)), cell.val.poison))
          }
          byte = irModelInt(irModelCut(c, raw, low, 8), cell.val.poison)
        }
      }
    }
    poison = irModelOr(c, poison, byte.poison)
    out = i === 0 ? byte.bits : irModelConcat(c, byte.bits, out)
  }
  return Ok(irModelInt(out, poison))
}

/**
 * Says how many bytes a scalar takes in memory.
 *
 * @param c the evaluation
 * @param type an integer of 64 bits or fewer, or a pointer
 * @returns 1, 2, 4 or 8, or why the type is not read or written here
 */
export const irModelScalarSize = (c: IrModelCtx, type: IrType): Result<u64, string> => {
  if (type.kind === IrTypeKind.Ptr) {
    return Ok(toU64(8))
  }
  if (type.kind === IrTypeKind.Int) {
    const bits = type.bits
    if (bits > 0 && bits <= 8) {
      return Ok(toU64(1))
    }
    if (bits === 16 || bits === 32 || bits === 64) {
      return Ok(toU64(toU32(bits)) / 8)
    }
    return Err(irModelRefusal(c, `a load or store of an integer of ${bits} bits`))
  }
  return Err(irModelRefusal(c, `a load or store of type ${String(type.kind)}`))
}

const irModelRead = (
  c: IrModelCtx,
  held: IrModelContent,
  object: IrModelObject,
  off: IrModelBits,
  size: u64,
  type: IrType,
): Result<IrModelVal, string> => {
  const isPtr = type.kind === IrTypeKind.Ptr
  if (off.known) {
    for (const cell of held.cells) {
      const same = cell.val.kind === (isPtr ? IrModelKind.Ptr : IrModelKind.Int)
      if (cell.at === off.num && cell.size === size && same && (isPtr || cell.val.bits.bits === type.bits)) {
        return Ok(cell.val)
      }
    }
  }
  const raw = irModelBytesAt(c, held, object.size, off, size).orReturn()
  if (isPtr) {
    if (raw.poison !== "true" && !(raw.bits.known && raw.bits.num === 0)) {
      return Err(irModelRefusal(c, `a pointer made from the bytes of ${object.name}`))
    }
    return Ok(irModelWithPoison(irModelNull(), raw.poison))
  }
  if (type.bits === raw.bits.bits) {
    return Ok(raw)
  }
  // A byte that holds more than the type's bits was never stored as that type.
  const over = irModelCut(c, raw.bits, type.bits, toI32(toU32(raw.bits.bits) - toU32(type.bits)))
  const bad = irModelNot(c, irModelCmp(c, "=", over, irModelConst(over.bits, 0)))
  const low = irModelCut(c, raw.bits, 0, type.bits)
  const val = type.bits === 1 ? irModelBit(irModelCond(c, low)) : low
  return Ok(irModelInt(val, irModelOr(c, raw.poison, bad)))
}

// What is left of a cell once the bytes from `at` to `end` are written over.
const irModelTrim = (c: IrModelCtx, cell: IrModelCell, at: u64, end: u64): Result<IrModelCell[], string> => {
  const out: IrModelCell[] = []
  const last = cell.at + cell.size
  if (last <= at || cell.at >= end) {
    out.push(cell)
    return Ok(out)
  }
  if (cell.at >= at && last <= end) {
    return Ok(out)
  }
  const raw = irModelRaw(c, cell.val, cell.size).orReturn()
  if (cell.at < at) {
    const size = at - cell.at
    out.push(new IrModelCell(cell.at, size, irModelInt(irModelCut(c, raw, 0, irModelWidth(size)), cell.val.poison)))
  }
  if (last > end) {
    const size = last - end
    const low = irModelCut(c, raw, irModelWidth(end - cell.at), irModelWidth(size))
    out.push(new IrModelCell(end, size, irModelInt(low, cell.val.poison)))
  }
  return Ok(out)
}

const irModelWrite = (
  c: IrModelCtx,
  held: IrModelContent,
  object: IrModelObject,
  off: IrModelBits,
  size: u64,
  val: IrModelVal,
): Result<IrModelContent, string> => {
  if (off.known) {
    const cells: IrModelCell[] = []
    for (const cell of held.cells) {
      const left = irModelTrim(c, cell, off.num, off.num + size).orReturn()
      for (const x of left) {
        cells.push(x)
      }
    }
    cells.push(new IrModelCell(off.num, size, val))
    return Ok(new IrModelContent(held.owner, held.bytes, held.unset, cells, held.dead))
  }
  const flat = irModelFlat(c, held, object.size).orReturn()
  const raw = irModelRaw(c, val, size).orReturn()
  const clean = flat.unset === "false" && val.poison === "false"
  let bytes = flat.bytes
  let unset = flat.unset === "false" && !clean ? `((as const ${irModelFlagsSort()}) false)` : flat.unset
  for (let i: u64 = 0; i < size; i++) {
    const at = irModelAt(c, off, i).term
    bytes = `(store ${bytes} ${at} ${irModelCut(c, raw, irModelWidth(i), 8).term})`
    unset = clean ? "false" : `(store ${unset} ${at} ${val.poison})`
  }
  bytes = irModelDef(c, irModelBytesSort(), bytes)
  unset = irModelDef(c, irModelFlagsSort(), unset)
  return Ok(new IrModelContent(held.owner, bytes, unset, [], held.dead))
}

/**
 * Gives an object's address, declaring it the first time: aligned, not null,
 * and apart from every object it cannot overlap.
 *
 * @param c the evaluation
 * @param id the object
 * @returns the address
 */
export const irModelBase = (c: IrModelCtx, id: i32): IrModelBits => {
  if (id < 0 || id >= c.objects.length) {
    return irModelConst(64, 0)
  }
  const object = c.objects[id]
  if (object.address === "") {
    object.address = irModelDeclare(c, "(_ BitVec 64)")
    const at = new IrModelBits(64, object.address, false, 0, "")
    const low = irModelBin(c, "bvand", at, irModelConst(64, object.align - 1))
    const empty = irModelCmp(c, "=", object.size, irModelConst(64, 0))
    irModelAssert(c, irModelCmp(c, "=", low, irModelConst(64, 0)))
    irModelAssert(c, irModelOr(c, empty, irModelNot(c, irModelCmp(c, "=", at, irModelConst(64, 0)))))
    irModelAssert(
      c,
      irModelCmp(c, "bvule", at, irModelBin(c, "bvsub", irModelConst(64, 0), irModelAt(c, object.size, 1))),
    )
    for (let i = 0; i < c.objects.length; i++) {
      irModelApart(c, id, i)
    }
  }
  return new IrModelBits(64, object.address, false, 0, "")
}

// Two objects that are alive at once do not overlap, unless the caller or the
// linker may have made them the same.
const irModelApart = (c: IrModelCtx, one: i32, other: i32): void => {
  const x = irModelHeld(c, one)
  const y = irModelHeld(c, other)
  if (one === other || x === null || y === null || one < 0 || other < 0) {
    return
  }
  if (one >= c.objects.length || other >= c.objects.length) {
    return
  }
  const a = c.objects[one]
  const b = c.objects[other]
  const local = a.role === IrModelRole.Local || b.role === IrModelRole.Local
  const param = a.role === IrModelRole.Param || b.role === IrModelRole.Param
  // Two constants may be merged into one.
  const merged = a.role === IrModelRole.Constant && b.role === IrModelRole.Constant
  if (b.address === "" || !(local || (!param && !merged))) {
    return
  }
  const start = new IrModelBits(64, a.address, false, 0, "")
  const next = new IrModelBits(64, b.address, false, 0, "")
  const before = irModelCmp(c, "bvule", irModelBin(c, "bvadd", start, a.size), next)
  const after = irModelCmp(c, "bvule", irModelBin(c, "bvadd", next, b.size), start)
  const gone = irModelOr(c, irModelNot(c, c.live), irModelOr(c, x.dead, y.dead))
  irModelAssert(c, irModelOr(c, gone, irModelOr(c, before, after)))
}

/**
 * Gives the address a pointer holds.
 *
 * @param c the evaluation
 * @param val the pointer
 * @returns the address, 64 bits
 */
export const irModelAddress = (c: IrModelCtx, val: IrModelVal): IrModelBits => {
  let out = irModelConst(64, 0)
  let first = true
  for (const p of val.places) {
    const at = p.object < 0 ? p.off : irModelBin(c, "bvadd", irModelBase(c, p.object), p.off)
    out = first ? at : irModelIte(c, p.when, at, out)
    first = false
  }
  return out
}

/**
 * Says whether a place is a multiple of an alignment.
 *
 * @param c the evaluation
 * @param place the place
 * @param align the alignment, a power of two
 * @returns the Bool that it is
 */
export const irModelAligned = (c: IrModelCtx, place: IrModelPlace, align: u64): string => {
  let at = place.off
  if (place.object >= 0 && place.object < c.objects.length && c.objects[place.object].align % align !== 0) {
    at = irModelBin(c, "bvadd", irModelBase(c, place.object), place.off)
  }
  const mask = irModelConst(64, align - 1)
  return irModelCmp(c, "=", irModelBin(c, "bvand", at, mask), irModelConst(64, 0))
}

/**
 * Says whether `size` bytes from a place are all inside its object.
 *
 * @param c the evaluation
 * @param place the place
 * @param size how many bytes
 * @returns the Bool that they are
 */
export const irModelInside = (c: IrModelCtx, place: IrModelPlace, size: u64): string => {
  if (place.object < 0 || place.object >= c.objects.length) {
    return "false"
  }
  const whole = c.objects[place.object].size
  const count = irModelConst(64, size)
  const left = irModelBin(c, "bvsub", whole, place.off)
  return irModelAnd(c, irModelCmp(c, "bvule", place.off, whole), irModelCmp(c, "bvule", count, left))
}

/**
 * Says whether an object's life is over, or has not begun.
 *
 * @param c the evaluation
 * @param id the object
 * @returns the Bool that it is not alive
 */
export const irModelDead = (c: IrModelCtx, id: i32): string => {
  const held = irModelHeld(c, id)
  return held !== null ? held.dead : "true"
}

// Every way an access can be undefined, each a check; then the places it may be at.
const irModelAccess = (
  c: IrModelCtx,
  ptr: IrModelVal,
  size: u64,
  align: u64,
  write: boolean,
): Result<IrModelPlace[], string> => {
  const verb = write ? "a store" : "a load"
  irModelDefined(c, ptr, `${verb} at an address`)
  const out: IrModelPlace[] = []
  for (const p of ptr.places) {
    if (p.object < 0 || p.object >= c.objects.length) {
      irModelFault(c, p.when, `${verb} at null or at an address in no object`)
      continue
    }
    const object = c.objects[p.object]
    if (write && object.role === IrModelRole.Param) {
      return Err(irModelRefusal(c, `a store into ${object.name}, an array parameter`))
    }
    if (
      write &&
      object.role === IrModelRole.Global &&
      c.objects.some((o: IrModelObject): boolean => o.role === IrModelRole.Param)
    ) {
      return Err(irModelRefusal(c, `a store into ${object.name}, which an array parameter may be part of`))
    }
    const outside = irModelNot(c, irModelInside(c, p, size))
    irModelFault(c, irModelAnd(c, p.when, outside), `${verb} outside ${object.name}`)
    irModelFault(c, irModelAnd(c, p.when, irModelDead(c, p.object)), `${verb} of ${object.name}, which is not alive`)
    const skew = irModelNot(c, irModelAligned(c, p, align))
    irModelFault(c, irModelAnd(c, p.when, skew), `${verb} of ${object.name} that is not aligned to ${align}`)
    if (write && object.role === IrModelRole.Constant) {
      irModelFault(c, p.when, `a store into ${object.name}, which is constant`)
      continue
    }
    irModelTouch(c, p, object, write).orReturn()
    if (irModelHeld(c, p.object) !== null) {
      out.push(p)
    }
  }
  return Ok(out)
}

// The caller says what each element of an array is between; that holds of every whole one.
const irModelNarrow = (
  c: IrModelCtx,
  place: IrModelPlace,
  object: IrModelObject,
  size: u64,
  val: IrModelVal,
): Result<boolean, string> => {
  if (object.elemBits === 0) {
    return Ok(true)
  }
  if (toI32(toU32(size) * 8) !== object.elemBits || val.kind !== IrModelKind.Int) {
    return Err(irModelRefusal(c, `a load of ${size} bytes from ${object.name}, whose elements are not that size`))
  }
  const le = object.signed ? "bvsle" : "bvule"
  const raw = irModelExtend(c, val.bits, object.elemBits, false).term
  const fits = irModelDef(c, "Bool", `(and (${le} ${object.min} ${raw}) (${le} ${raw} ${object.max}))`)
  const step = irModelCmp(c, "=", irModelBin(c, "bvand", place.off, irModelConst(64, size - 1)), irModelConst(64, 0))
  const real = irModelAnd(c, step, irModelInside(c, place, size))
  irModelAssert(c, irModelOr(c, irModelNot(c, real), fits))
  return Ok(true)
}

/**
 * Loads an integer or a pointer.
 *
 * @param c the evaluation
 * @param type its type
 * @param ptr where from
 * @param align what the address is promised to be a multiple of, a power of two
 * @returns the value, or why the load cannot be modelled
 */
export const irModelLoad = (c: IrModelCtx, type: IrType, ptr: IrModelVal, align: u64): Result<IrModelVal, string> => {
  const size = irModelScalarSize(c, type).orReturn()
  const places = irModelAccess(c, ptr, size, align, false).orReturn()
  const blank = type.kind === IrTypeKind.Ptr ? irModelNull() : irModelInt(irModelConst(type.bits, 0), "false")
  let out = irModelWithPoison(blank, "true")
  let first = true
  for (const p of places) {
    const held = irModelHeld(c, p.object)
    if (held === null || p.object < 0 || p.object >= c.objects.length) {
      continue
    }
    const object = c.objects[p.object]
    const val = irModelRead(c, held, object, p.off, size, type).orReturn()
    irModelNarrow(c, p, object, size, val).orReturn()
    out = first ? val : irModelMerge(c, p.when, val, out).orReturn()
    first = false
  }
  return Ok(out)
}

// Puts a value where a pointer may point, each object keeping what it had where the pointer points elsewhere.
const irModelPut = (
  c: IrModelCtx,
  places: IrModelPlace[],
  add: u64,
  size: u64,
  val: IrModelVal,
): Result<boolean, string> => {
  for (const p of places) {
    const held = irModelHeld(c, p.object)
    if (held === null || p.object < 0 || p.object >= c.objects.length) {
      continue
    }
    const object = c.objects[p.object]
    const next = irModelWrite(c, held, object, irModelAt(c, p.off, add), size, val).orReturn()
    if (object.slot >= 0 && object.slot < c.mem.length) {
      c.mem[object.slot] = irModelJoin(c, p.when, next, held).orReturn()
    }
  }
  return Ok(true)
}

/**
 * Stores an integer or a pointer.
 *
 * @param c the evaluation
 * @param type its type
 * @param val the value
 * @param ptr where to
 * @param align what the address is promised to be a multiple of, a power of two
 * @returns nothing of note, or why the store cannot be modelled
 */
export const irModelStore = (
  c: IrModelCtx,
  type: IrType,
  val: IrModelVal,
  ptr: IrModelVal,
  align: u64,
): Result<boolean, string> => {
  const size = irModelScalarSize(c, type).orReturn()
  const places = irModelAccess(c, ptr, size, align, true).orReturn()
  return irModelPut(c, places, 0, size, val)
}

// The largest power of two up to 8 that fits in what is left.
const irModelChunk = (left: u64): u64 => (left >= 8 ? 8 : left >= 4 ? 4 : left >= 2 ? 2 : 1)

// What `size` bytes hold, as the values to write elsewhere, each at how far in it is.
const irModelPieces = (
  c: IrModelCtx,
  held: IrModelContent,
  object: IrModelObject,
  off: IrModelBits,
  size: u64,
): Result<IrModelCell[], string> => {
  const out: IrModelCell[] = []
  let at: u64 = 0
  while (at < size) {
    const here = irModelAt(c, off, at)
    const left = size - at
    let step = irModelChunk(left)
    if (off.known) {
      const exact = held.cells.findIndex((x: IrModelCell): boolean => x.at === here.num && x.size <= left)
      if (exact >= 0 && exact < held.cells.length) {
        const cell = held.cells[exact]
        out.push(new IrModelCell(at, cell.size, cell.val))
        at = at + cell.size
        continue
      }
      // Up to where the next value starts, so that it is moved whole.
      for (const cell of held.cells) {
        if (cell.at > here.num && cell.at - here.num < step) {
          step = irModelChunk(cell.at - here.num)
        }
      }
    }
    out.push(new IrModelCell(at, step, irModelBytesAt(c, held, object.size, here, step).orReturn()))
    at = at + step
  }
  return Ok(out)
}

/** The most bytes one `memcpy`, `memmove` or `memset` may cover. */
export const IR_MODEL_MAX_COPY: u64 = 4096

const irModelCounted = (c: IrModelCtx, size: IrModelBits): Result<u64, string> =>
  size.known && size.num <= IR_MODEL_MAX_COPY
    ? Ok(size.num)
    : Err(irModelRefusal(c, "a copy or fill of a length that is not a small constant"))

/**
 * Copies bytes, as `memcpy` and `memmove` do.
 *
 * @param c the evaluation
 * @param to where to
 * @param toAlign the alignment promised of it
 * @param from where from
 * @param fromAlign the alignment promised of it
 * @param size how many bytes
 * @param apart whether the two may not overlap unless they are equal
 * @returns nothing of note, or why the copy cannot be modelled
 */
export const irModelCopy = (
  c: IrModelCtx,
  to: IrModelVal,
  toAlign: u64,
  from: IrModelVal,
  fromAlign: u64,
  size: IrModelBits,
  apart: boolean,
): Result<boolean, string> => {
  const count = irModelCounted(c, size).orReturn()
  irModelDefined(c, to, "a copy to an address")
  irModelDefined(c, from, "a copy from an address")
  if (count === 0) {
    return Ok(true)
  }
  const sources = irModelAccess(c, from, count, fromAlign, false).orReturn()
  const places = irModelAccess(c, to, count, toAlign, true).orReturn()
  for (const s of sources) {
    for (const p of places) {
      if (apart && s.object === p.object) {
        const gap = irModelBin(c, "bvsub", s.off, p.off)
        const back = irModelBin(c, "bvsub", p.off, s.off)
        const near = irModelOr(c, irModelCmp(c, "bvult", gap, size), irModelCmp(c, "bvult", back, size))
        const other = irModelAnd(c, near, irModelNot(c, irModelCmp(c, "=", s.off, p.off)))
        irModelFault(c, irModelAnd(c, irModelAnd(c, s.when, p.when), other), "a memcpy between ranges that overlap")
      }
    }
  }
  if (sources.length !== 1) {
    return sources.length === 0 ? Ok(true) : Err(irModelRefusal(c, "a copy from one of several objects"))
  }
  const s = sources[0]
  const held = irModelHeld(c, s.object)
  if (held !== null && s.object >= 0 && s.object < c.objects.length) {
    const object = c.objects[s.object]
    if (object.elemBits !== 0) {
      return Err(irModelRefusal(c, `a copy from ${object.name}, whose elements have a range`))
    }
    const pieces = irModelPieces(c, held, object, s.off, count).orReturn()
    for (const x of pieces) {
      irModelPut(c, places, x.at, x.size, x.val).orReturn()
    }
  }
  return Ok(true)
}

/**
 * Fills bytes with one value, as `memset` does.
 *
 * @param c the evaluation
 * @param to where to
 * @param align the alignment promised of it
 * @param byte the value, 8 bits
 * @param size how many bytes
 * @returns nothing of note, or why the fill cannot be modelled
 */
export const irModelFill = (
  c: IrModelCtx,
  to: IrModelVal,
  align: u64,
  byte: IrModelVal,
  size: IrModelBits,
): Result<boolean, string> => {
  const count = irModelCounted(c, size).orReturn()
  irModelDefined(c, to, "a fill of an address")
  if (count === 0) {
    return Ok(true)
  }
  const places = irModelAccess(c, to, count, align, true).orReturn()
  const two = irModelConcat(c, byte.bits, byte.bits)
  const four = irModelConcat(c, two, two)
  const eight = irModelConcat(c, four, four)
  let at: u64 = 0
  while (at < count) {
    const step = irModelChunk(count - at)
    irModelPut(c, places, at, step, irModelInt(irModelCut(c, eight, 0, irModelWidth(step)), byte.poison)).orReturn()
    at = at + step
  }
  return Ok(true)
}

const irModelSort = (unset: string): string =>
  unset === "true" || unset === "false" ? `((as const ${irModelFlagsSort()}) ${unset})` : unset

// What a side of a join holds where only the other has a value of its own.
const irModelBelow = (c: IrModelCtx, held: IrModelContent, cell: IrModelCell): Result<IrModelVal, string> => {
  const isPtr = cell.val.kind === IrModelKind.Ptr
  if (held.bytes === "" || held.unset === "true") {
    return Ok(
      irModelWithPoison(isPtr ? irModelNull() : irModelInt(irModelConst(irModelWidth(cell.size), 0), "false"), "true"),
    )
  }
  const bare = new IrModelContent(held.owner, held.bytes, held.unset, [], held.dead)
  return irModelBytesAt(c, bare, irModelConst(64, 0), irModelConst(64, cell.at), cell.size)
}

// Two values of one range of bytes, as one: a narrow integer is widened to its
// bytes when the other is not the same width.
const irModelJoinCell = (
  c: IrModelCtx,
  cond: string,
  a: IrModelVal,
  b: IrModelVal,
  at: u64,
  size: u64,
): Result<IrModelCell, string> => {
  if (a.kind === IrModelKind.Int && b.kind === IrModelKind.Int && a.bits.bits !== b.bits.bits) {
    const x = irModelInt(irModelRaw(c, a, size).orReturn(), a.poison)
    const y = irModelInt(irModelRaw(c, b, size).orReturn(), b.poison)
    return Ok(new IrModelCell(at, size, irModelMerge(c, cond, x, y).orReturn()))
  }
  return Ok(new IrModelCell(at, size, irModelMerge(c, cond, a, b).orReturn()))
}

/**
 * Takes one of two contents of an object, where paths meet.
 *
 * @param c the evaluation
 * @param cond which to take
 * @param a what it holds when `cond` does
 * @param b what it holds when it does not
 * @returns the content, or why the two cannot be one
 */
export const irModelJoin = (
  c: IrModelCtx,
  cond: string,
  a: IrModelContent,
  b: IrModelContent,
): Result<IrModelContent, string> => {
  if (a === b || cond === "true") {
    return Ok(a)
  }
  if (cond === "false") {
    return Ok(b)
  }
  const dead = irModelPick(c, cond, a.dead, b.dead)
  let plain = a.bytes === b.bytes && a.unset === b.unset
  for (const x of a.cells) {
    if (
      b.cells.some(
        (y: IrModelCell): boolean =>
          y.at < x.at + x.size && x.at < y.at + y.size && !(y.at === x.at && y.size === x.size),
      )
    ) {
      plain = false
    }
  }
  if (plain) {
    const cells: IrModelCell[] = []
    for (const x of a.cells) {
      const at = b.cells.findIndex((y: IrModelCell): boolean => y.at === x.at)
      const other = at >= 0 && at < b.cells.length ? b.cells[at].val : irModelBelow(c, b, x).orReturn()
      cells.push(irModelJoinCell(c, cond, x.val, other, x.at, x.size).orReturn())
    }
    for (const y of b.cells) {
      if (!a.cells.some((x: IrModelCell): boolean => x.at === y.at)) {
        const other = irModelBelow(c, a, y).orReturn()
        cells.push(irModelJoinCell(c, cond, other, y.val, y.at, y.size).orReturn())
      }
    }
    return Ok(new IrModelContent(a.owner, a.bytes, a.unset, cells, dead))
  }
  const size = a.owner >= 0 && a.owner < c.objects.length ? c.objects[a.owner].size : irModelConst(64, 0)
  const x = irModelFlat(c, a, size).orReturn()
  const y = irModelFlat(c, b, size).orReturn()
  const bytes = x.bytes === y.bytes ? x.bytes : `(ite ${cond} ${x.bytes} ${y.bytes})`
  const unset = x.unset === y.unset ? x.unset : `(ite ${cond} ${irModelSort(x.unset)} ${irModelSort(y.unset)})`
  return Ok(
    new IrModelContent(
      a.owner,
      irModelDef(c, irModelBytesSort(), bytes),
      irModelDef(c, irModelFlagsSort(), unset),
      [],
      dead,
    ),
  )
}
