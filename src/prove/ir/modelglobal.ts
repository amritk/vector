/**
 * `prove/ir/modelglobal` — the globals of every module, and the values an
 * instruction writes out: numbers, `null`, `undef`, symbols and the constant
 * expressions over them. A constant holds its initial value. A global that can
 * change holds anything, because the function may run at any time.
 */

import { IrModelBits, IrModelCell, IrModelCtx, IrModelRole, IrModelVal, irModelRefusal } from "./modelctx"
import { irModelGep } from "./modelgep"
import { irModelLayout, irModelResolve } from "./modellayout"
import { irModelAnyBytes, irModelMake, irModelScalarSize, irModelZeroBytes } from "./modelmemory"
import { irModelBinary, irModelCast } from "./modelop"
import { irModelConst, irModelNumber } from "./modelterm"
import { irModelAgg, irModelBlank, irModelInt, irModelNull, irModelPoint } from "./modelvalue"
import { irParseIsCast } from "./textparse"
import { IrGlobal, IrModule, IrOp, IrType, IrTypeKind, IrValue, IrValueKind } from "./types"

// The most cells one initial value may take.
const IR_MODEL_MAX_CELLS: i32 = 16384

// What a symbol stands for: the global, and the module that says so.
class IrModelSymbol {
  m: IrModule
  g: IrGlobal
  constant: boolean
  align: u64

  constructor(m: IrModule, g: IrGlobal, constant: boolean, align: u64) {
    this.m = m
    this.g = g
    this.constant = constant
    this.align = align
  }
}

const irModelOwn = (linkage: string): boolean => linkage === "private" || linkage === "internal"

// Whether the linker may put another definition in this one's place.
const irModelReplaceable = (linkage: string): boolean =>
  linkage === "weak" || linkage === "linkonce" || linkage === "common" || linkage === "extern_weak"

const irModelKey = (m: IrModule, g: IrGlobal): string =>
  irModelOwn(g.linkage) ? `${m.path}\n${g.name}` : `\n${g.name}`

const irModelAlignment = (c: IrModelCtx, m: IrModule, g: IrGlobal): Result<u64, string> => {
  const own = irModelLayout(c, m, g.type, 0).orReturn().align
  return Ok(g.align > 0 ? toU64(toU32(g.align)) : own)
}

const irModelGlobalNamed = (m: IrModule, name: string): IrGlobal | null => {
  const at = m.globalAt.get(name)
  return at !== undefined && at >= 0 && at < m.globals.length ? m.globals[at] : null
}

// Finds the definition a symbol means, in whichever module has it.
const irModelSymbol = (c: IrModelCtx, m: IrModule, name: string): Result<IrModelSymbol, string> => {
  const near = irModelGlobalNamed(m, name)
  if (near === null) {
    const what = m.functionAt.has(name) ? `the address of the function @${name}` : `@${name}, which is no global`
    return Err(irModelRefusal(c, what))
  }
  const nearAlign = irModelAlignment(c, m, near).orReturn()
  if (irModelOwn(near.linkage)) {
    return Ok(new IrModelSymbol(m, near, near.constant, nearAlign))
  }
  const size = irModelLayout(c, m, near.type, 0).orReturn().size
  let constant = true
  let align = nearAlign
  for (const other of c.modules) {
    const g = irModelGlobalNamed(other, name)
    if (g === null || irModelOwn(g.linkage)) {
      continue
    }
    if (irModelReplaceable(g.linkage)) {
      return Err(irModelRefusal(c, `@${name}, whose linkage is ${g.linkage}`))
    }
    const a = irModelAlignment(c, other, g).orReturn()
    if (g.init !== null) {
      return Ok(new IrModelSymbol(other, g, g.constant, a))
    }
    if (irModelLayout(c, other, g.type, 0).orReturn().size !== size) {
      return Err(irModelRefusal(c, `@${name}, which two files declare with different sizes`))
    }
    constant = constant && g.constant
    if (a < align) {
      align = a
    }
  }
  return Ok(new IrModelSymbol(m, near, constant, align))
}

const irModelHole = (at: u64): IrModelCell => new IrModelCell(at, 1, irModelInt(irModelConst(8, 0), "true"))

const irModelHoles = (out: IrModelCell[], from: u64, to: u64): void => {
  for (let at = from; at < to && out.length <= IR_MODEL_MAX_CELLS; at++) {
    out.push(irModelHole(at))
  }
}

// Lists what an initial value puts in memory. `exact` lists all of it that is not
// plain zero. Without it only what stays undefined is listed, for a global that
// may have changed since; a null `v` is the value of a declaration.
const irModelSpread = (
  c: IrModelCtx,
  m: IrModule,
  type: IrType,
  v: IrValue | null,
  at: u64,
  out: IrModelCell[],
  exact: boolean,
): Result<boolean, string> => {
  const t = irModelResolve(c, m, type).orReturn()
  const size = irModelLayout(c, m, t, 0).orReturn().size
  if (out.length > IR_MODEL_MAX_CELLS) {
    return Err(irModelRefusal(c, `an initial value of more than ${IR_MODEL_MAX_CELLS} parts`))
  }
  const kind = v === null ? IrValueKind.Zero : v.kind
  if (t.kind === IrTypeKind.Struct) {
    const offsets = irModelLayout(c, m, t, 0).orReturn().offsets
    let end = at
    for (let i = 0; i < t.elems.length && i < offsets.length; i++) {
      const from = at + offsets[i]
      // `zeroinitializer` writes the padding too; fields written out leave it undefined.
      if (v === null || kind !== IrValueKind.Zero) {
        irModelHoles(out, end, from)
      }
      const part = v !== null && kind === IrValueKind.Aggregate && i < v.elems.length ? v.elems[i] : v
      irModelSpread(c, m, t.elems[i], part, from, out, exact).orReturn()
      end = from + irModelLayout(c, m, t.elems[i], 0).orReturn().size
    }
    if (v === null || kind !== IrValueKind.Zero) {
      irModelHoles(out, end, at + size)
    }
    return Ok(true)
  }
  if (t.kind === IrTypeKind.Array && t.elems.length > 0) {
    if (v !== null && kind === IrValueKind.Bytes) {
      for (let i = 0; exact && i < v.bytes.length && i <= IR_MODEL_MAX_CELLS; i++) {
        const byte = irModelInt(irModelConst(8, toU64(v.bytes[i])), "false")
        out.push(new IrModelCell(at + toU64(toU32(i)), 1, byte))
      }
      return Ok(true)
    }
    const step = irModelLayout(c, m, t.elems[0], 0).orReturn().size
    const before = out.length
    for (let i: i64 = 0; i < t.count; i++) {
      const n = toI32(i)
      const part = v !== null && kind === IrValueKind.Aggregate && n >= 0 && n < v.elems.length ? v.elems[n] : v
      irModelSpread(c, m, t.elems[0], part, at + toU64(i) * step, out, exact).orReturn()
      if (kind === IrValueKind.Zero && out.length === before) {
        break // Every element is the same, and this one is plain zero.
      }
    }
    return Ok(true)
  }
  if (kind === IrValueKind.Undef || kind === IrValueKind.Poison) {
    if (t.kind === IrTypeKind.Ptr) {
      out.push(new IrModelCell(at, size, irModelBlank(c, m, t, "true").orReturn()))
    } else {
      irModelHoles(out, at, at + size)
    }
    return Ok(true)
  }
  if (v === null || (kind === IrValueKind.Zero && t.kind !== IrTypeKind.Ptr)) {
    return Ok(true)
  }
  if (!exact) {
    // A sum of constants may be undefined, and stays so until something is stored.
    if (kind === IrValueKind.Expr) {
      irModelHoles(out, at, at + size)
    }
    return Ok(true)
  }
  irModelScalarSize(c, t).orReturn()
  const val = kind === IrValueKind.Zero ? irModelNull() : irModelConstant(c, m, v).orReturn()
  out.push(new IrModelCell(at, size, val))
  return Ok(true)
}

// Makes the object of a global, on the line of the IR that declares it.
const irModelGlobalMake = (c: IrModelCtx, s: IrModelSymbol): Result<i32, string> => {
  const size: IrModelBits = irModelConst(64, irModelLayout(c, s.m, s.g.type, 0).orReturn().size)
  const cells: IrModelCell[] = []
  if (!s.constant) {
    irModelSpread(c, s.m, s.g.type, s.g.init, 0, cells, false).orReturn()
    const id = irModelMake(c, `@${s.g.name}`, IrModelRole.Global, size, s.align, irModelAnyBytes(c))
    if (c.mem.length > 0) {
      for (const cell of cells) {
        c.mem[c.mem.length - 1].cells.push(cell)
      }
    }
    c.globals.set(irModelKey(s.m, s.g), id)
    return Ok(id)
  }
  const bytes = s.g.init === null ? irModelAnyBytes(c) : irModelZeroBytes(c)
  const id = irModelMake(c, `@${s.g.name}`, IrModelRole.Constant, size, s.align, bytes)
  // Known before its value is read, because a constant may hold its own address.
  c.globals.set(irModelKey(s.m, s.g), id)
  irModelSpread(c, s.m, s.g.type, s.g.init, 0, cells, true).orReturn()
  if (id >= 0 && id < c.objects.length) {
    const fixed = c.objects[id].fixed
    if (fixed !== null) {
      for (const cell of cells) {
        fixed.cells.push(cell)
      }
    }
  }
  return Ok(id)
}

const irModelGlobalAt = (c: IrModelCtx, s: IrModelSymbol): Result<i32, string> => {
  const live = c.live
  const path = c.path
  const line = c.line
  // What is wrong with an initial value is wrong on every path.
  c.live = "true"
  c.path = s.m.path
  c.line = s.g.line
  const made = irModelGlobalMake(c, s)
  if (made.isErr()) {
    c.globals.delete(irModelKey(s.m, s.g))
  }
  c.live = live
  c.path = path
  c.line = line
  return made
}

/**
 * Makes every global that can change, before the function starts, so that two
 * paths see the same one. One that cannot be modelled is refused when it is used.
 *
 * @param c the evaluation, with no other object made yet
 */
export const irModelGlobals = (c: IrModelCtx): void => {
  for (const m of c.modules) {
    for (const g of m.globals) {
      const found = irModelSymbol(c, m, g.name)
      if (found.isOk() && !found.value.constant && !c.globals.has(irModelKey(found.value.m, found.value.g))) {
        irModelGlobalAt(c, found.value).unwrapOr(-1)
      }
    }
  }
}

// The address of a symbol.
const irModelGlobalPtr = (c: IrModelCtx, m: IrModule, name: string): Result<IrModelVal, string> => {
  const s = irModelSymbol(c, m, name).orReturn()
  const at = c.globals.get(irModelKey(s.m, s.g))
  if (at !== undefined) {
    return Ok(irModelPoint(at, irModelConst(64, 0), -1))
  }
  if (!s.constant) {
    irModelSpread(c, s.m, s.g.type, s.g.init, 0, [], false).orReturn()
    return Err(irModelRefusal(c, `@${name}, which was not made before the function started`))
  }
  return Ok(irModelPoint(irModelGlobalAt(c, s).orReturn(), irModelConst(64, 0), -1))
}

/**
 * Evaluates a value that is no local: a number, a symbol, or an expression over
 * them.
 *
 * @param c the evaluation
 * @param m the module the value is written in
 * @param v the value
 * @returns what it is, or why vector does not model it
 */
export const irModelConstant = (c: IrModelCtx, m: IrModule, v: IrValue): Result<IrModelVal, string> => {
  const t = irModelResolve(c, m, v.type).orReturn()
  if (v.kind === IrValueKind.Int && t.kind === IrTypeKind.Int) {
    return Ok(irModelInt(irModelNumber(t.bits, v.text), "false"))
  }
  if (v.kind === IrValueKind.Null) {
    return Ok(irModelNull())
  }
  if (v.kind === IrValueKind.Zero) {
    return irModelBlank(c, m, t, "false")
  }
  if (v.kind === IrValueKind.Undef || v.kind === IrValueKind.Poison) {
    return irModelBlank(c, m, t, "true")
  }
  if (v.kind === IrValueKind.Global) {
    return irModelGlobalPtr(c, m, v.text)
  }
  if (v.kind !== IrValueKind.Aggregate && v.kind !== IrValueKind.Expr) {
    return Err(irModelRefusal(c, `a constant of type ${String(t.kind)} written as ${String(v.kind)}`))
  }
  const parts: IrModelVal[] = []
  for (const e of v.elems) {
    parts.push(irModelConstant(c, m, e).orReturn())
  }
  if (v.kind === IrValueKind.Aggregate) {
    if (t.kind !== IrTypeKind.Struct && t.kind !== IrTypeKind.Array) {
      return Err(irModelRefusal(c, `a value of type ${String(t.kind)}`))
    }
    return Ok(irModelAgg(parts))
  }
  const over = v.over
  if (v.op === IrOp.Getelementptr && over !== null && parts.length > 0) {
    return irModelGep(c, m, over, v.flags, parts[0], parts.slice(1))
  }
  if (irParseIsCast(v.op) && parts.length === 1) {
    return irModelCast(c, v.op, v.flags, parts[0], t)
  }
  if (parts.length === 2) {
    return irModelBinary(c, v.op, v.flags, parts[0], parts[1])
  }
  return Err(irModelRefusal(c, `a constant ${String(v.op)}`))
}
