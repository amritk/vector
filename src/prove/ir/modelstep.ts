// What one instruction does, other than a call or the end of a block: its
// operands are looked up, its checks are recorded, and its value is kept.

import { IrModelCfg } from "./modelcfg"
import { IrModelCtx, IrModelKind, IrModelRole, IrModelVal, irModelRefusal } from "./modelctx"
import { IrModelEdge } from "./modeledge"
import { irModelGep } from "./modelgep"
import { irModelConstant } from "./modelglobal"
import { IR_MODEL_MAX_BYTES, irModelLayout } from "./modellayout"
import { irModelLife, irModelLoad, irModelMake, irModelStore } from "./modelmemory"
import {
  irModelBinary,
  irModelCast,
  irModelChoose,
  irModelCompared,
  irModelExtract,
  irModelFreeze,
  irModelInsert,
} from "./modelop"
import { irModelAttached } from "./modelpromise"
import { irModelConst } from "./modelterm"
import { irModelPoint, irModelVoid } from "./modelvalue"
import { irParseIsCast } from "./textparse"
import { IrBody, IrFunction, IrInst, IrModule, IrOp, IrType, IrTypeKind, IrValue, IrValueKind } from "./types"

/** One call of a function while its body runs. */
export class IrModelFrame {
  /** The module the function is in. */
  m: IrModule
  /** The function. */
  fn: IrFunction
  /** Its body. */
  body: IrBody
  /** The shape of its body. */
  cfg: IrModelCfg
  /** The value of each local by its slot, void until it has one. */
  vals: IrModelVal[]
  /** The ways into each block that have been taken and not yet followed. */
  pending: IrModelEdge[][]
  /** The ways out, each with the value it returns. */
  returns: IrModelEdge[]
  /** The variables that are not alive until a `llvm.lifetime.start` says so. */
  late: string[]
  /** The block that is running. */
  at: i32

  /**
   * Makes a call that has not started.
   *
   * @param m the module the function is in
   * @param fn the function
   * @param body its body
   * @param cfg the shape of its body
   * @param late the variables that are not alive at first
   */
  constructor(m: IrModule, fn: IrFunction, body: IrBody, cfg: IrModelCfg, late: string[]) {
    this.m = m
    this.fn = fn
    this.body = body
    this.cfg = cfg
    this.vals = []
    this.pending = []
    this.returns = []
    this.late = late
    this.at = -1
    for (const _name of cfg.locals.keys()) {
      this.vals.push(irModelVoid())
    }
    for (const _block of body.blocks) {
      const none: IrModelEdge[] = []
      this.pending.push(none)
    }
  }
}

/** Says whether a value is of the kind and width a type asks for. */
const irModelIsOf = (val: IrModelVal, type: IrType): boolean => {
  if (type.kind === IrTypeKind.Int) {
    return val.kind === IrModelKind.Int && val.bits.bits === type.bits
  }
  return type.kind === IrTypeKind.Ptr ? val.kind === IrModelKind.Ptr : val.kind === IrModelKind.Agg
}

/**
 * Looks an operand up.
 *
 * @param c the evaluation
 * @param f the call whose body it is in
 * @param v the operand
 * @returns its value, or why it has none
 */
export const irModelOperand = (c: IrModelCtx, f: IrModelFrame, v: IrValue): Result<IrModelVal, string> => {
  if (v.kind !== IrValueKind.Local) {
    return irModelConstant(c, f.m, v)
  }
  const slot = f.cfg.locals.get(v.text) ?? -1
  if (slot >= 0 && slot < f.vals.length) {
    const val = f.vals[slot]
    if (irModelIsOf(val, v.type)) {
      return Ok(val)
    }
  }
  return Err(irModelRefusal(c, `%${v.text}, which has no value of that type here`))
}

/**
 * Keeps the value an instruction made, when it is one that makes a value.
 *
 * @param f the call whose body it is in
 * @param name the instruction's name, without its `%`
 * @param val the value
 */
export const irModelKeep = (f: IrModelFrame, name: string, val: IrModelVal): void => {
  const slot = f.cfg.locals.get(name) ?? -1
  if (slot >= 0 && slot < f.vals.length) {
    f.vals[slot] = val
  }
}

/** The alignment a load or store is made with: what it says, or what its type has. */
const irModelAlignOf = (c: IrModelCtx, f: IrModelFrame, inst: IrInst, type: IrType): Result<u64, string> =>
  inst.align > 0 ? Ok(toU64(inst.align)) : Ok(irModelLayout(c, f.m, type, 0).orReturn().align)

/** Makes the object of a local variable. */
const irModelAlloca = (
  c: IrModelCtx,
  f: IrModelFrame,
  inst: IrInst,
  count: IrModelVal | null,
): Result<IrModelVal, string> => {
  const over = inst.over
  if (over === null || f.at !== 0) {
    return Err(irModelRefusal(c, "an alloca outside the entry block"))
  }
  let times: u64 = 1
  if (count !== null) {
    if (count.kind !== IrModelKind.Int || !count.bits.known || count.poison !== "false") {
      return Err(irModelRefusal(c, "an alloca of a number of elements that is not a constant"))
    }
    times = count.bits.num
  }
  const layout = irModelLayout(c, f.m, over, 0).orReturn()
  if (layout.size !== 0 && times > IR_MODEL_MAX_BYTES / layout.size) {
    return Err(irModelRefusal(c, `an alloca of ${times} elements`))
  }
  const align = inst.align > 0 ? toU64(inst.align) : layout.align
  const id = irModelMake(c, `%${inst.name}`, IrModelRole.Local, irModelConst(64, layout.size * times), align, "")
  if (f.late.indexOf(inst.name) >= 0) {
    irModelLife(c, id, true)
  }
  return Ok(irModelPoint(id, irModelConst(64, 0), -1))
}

/** The value an instruction that only computes makes of its operands. */
const irModelComputed = (
  c: IrModelCtx,
  f: IrModelFrame,
  inst: IrInst,
  args: IrModelVal[],
): Result<IrModelVal, string> => {
  const over = inst.over
  if (inst.op === IrOp.Getelementptr && over !== null && args.length > 0) {
    return irModelGep(c, f.m, over, inst.flags, args[0], args.slice(1, args.length))
  }
  if (args.length === 3 && inst.op === IrOp.Select) {
    return irModelChoose(c, args[0], args[1], args[2])
  }
  if (args.length === 2) {
    if (inst.op === IrOp.Insertvalue) {
      return irModelInsert(c, args[0], args[1], inst.indexes, 0)
    }
    return inst.op === IrOp.Icmp
      ? irModelCompared(c, inst.pred, inst.flags, args[0], args[1])
      : irModelBinary(c, inst.op, inst.flags, args[0], args[1])
  }
  if (args.length === 1) {
    if (inst.op === IrOp.Extractvalue) {
      return irModelExtract(c, args[0], inst.indexes)
    }
    if (inst.op === IrOp.Freeze) {
      return irModelFreeze(c, args[0])
    }
    if (irParseIsCast(inst.op)) {
      return irModelCast(c, inst.op, inst.flags, args[0], inst.type)
    }
  }
  return Err(irModelRefusal(c, `${String(inst.op)} with ${args.length} operands`))
}

/**
 * Runs one instruction that is not a phi, a call or the end of a block.
 *
 * @param c the evaluation, which gains its checks and what it does to memory
 * @param f the call whose body it is in, which gains its value
 * @param inst the instruction
 * @returns whether it ran, or why it cannot be modelled
 */
export const irModelStep = (c: IrModelCtx, f: IrModelFrame, inst: IrInst): Result<boolean, string> => {
  const args: IrModelVal[] = []
  for (const o of inst.operands) {
    args.push(irModelOperand(c, f, o).orReturn())
  }
  if (inst.op === IrOp.Store) {
    if (args.length !== 2 || inst.operands.length !== 2) {
      return Err(irModelRefusal(c, `store with ${args.length} operands`))
    }
    const type = inst.operands[0].type
    irModelStore(c, type, args[0], args[1], irModelAlignOf(c, f, inst, type).orReturn()).orReturn()
    return irModelAttached(c, f.m, inst.op, inst.attached, null, args[1])
  }
  if (inst.op === IrOp.Load) {
    if (args.length !== 1) {
      return Err(irModelRefusal(c, `load with ${args.length} operands`))
    }
    const val = irModelLoad(c, inst.type, args[0], irModelAlignOf(c, f, inst, inst.type).orReturn()).orReturn()
    irModelKeep(f, inst.name, val)
    return irModelAttached(c, f.m, inst.op, inst.attached, val, args[0])
  }
  const val =
    inst.op === IrOp.Alloca
      ? irModelAlloca(c, f, inst, args.length > 0 ? args[0] : null).orReturn()
      : irModelComputed(c, f, inst, args).orReturn()
  irModelKeep(f, inst.name, val)
  return irModelAttached(c, f.m, inst.op, inst.attached, val, null)
}
