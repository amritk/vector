/**
 * What an instruction on integers computes, and each way it can be undefined.
 *
 * A promise in the IR, such as `nsw`, makes the result poison when it is
 * broken. Here it is a check at the instruction itself, which refuses a little
 * more than LLVM does: a broken promise whose result nobody looks at is still
 * reported. In return no value carries a hidden condition.
 */

import {
  IrModelBits,
  IrModelCtx,
  IrModelKind,
  IrModelVal,
  irModelAnd,
  irModelDeclare,
  irModelFault,
  irModelNot,
  irModelOr,
  irModelRefusal,
} from "./modelctx"
import { irModelAddress } from "./modelmemory"
import { irModelLooked } from "./modeltag"
import {
  irModelBin,
  irModelBit,
  irModelCmp,
  irModelCond,
  irModelConst,
  irModelCut,
  irModelExtend,
  irModelIte,
  irModelNumber,
  irModelOver,
} from "./modelterm"
import { irModelAgg, irModelInt, irModelMerge, irModelPoint, irModelWithPoison } from "./modelvalue"
import { IrOp, IrType, IrTypeKind } from "./types"

/**
 * Gives a small number at any width, known only where constants can be folded.
 *
 * @param bits the width
 * @param num the number
 * @returns the constant
 */
export const irModelSmall = (bits: i32, num: i32): IrModelBits =>
  bits > 64 ? irModelNumber(bits, `${num}`) : irModelConst(bits, toU64(toI64(num)))

/**
 * Adds a condition under which a value is undefined, to every part of it.
 *
 * @param c the evaluation
 * @param val the value
 * @param poison the Bool that it is undefined
 * @returns the value with the condition
 */
export const irModelTaint = (c: IrModelCtx, val: IrModelVal, poison: string): IrModelVal => {
  if (val.kind !== IrModelKind.Agg) {
    return irModelWithPoison(val, irModelOr(c, val.poison, poison))
  }
  return irModelAgg(val.fields.map((f: IrModelVal): IrModelVal => irModelTaint(c, f, poison)))
}

// The SMT-LIB name of an operation, or empty for what is not one.
const irModelOpName = (op: IrOp): string => {
  switch (op) {
    case IrOp.Add:
      return "bvadd"
    case IrOp.Sub:
      return "bvsub"
    case IrOp.Mul:
      return "bvmul"
    case IrOp.Udiv:
      return "bvudiv"
    case IrOp.Sdiv:
      return "bvsdiv"
    case IrOp.Urem:
      return "bvurem"
    case IrOp.Srem:
      return "bvsrem"
    case IrOp.Shl:
      return "bvshl"
    case IrOp.Lshr:
      return "bvlshr"
    case IrOp.Ashr:
      return "bvashr"
    case IrOp.And:
      return "bvand"
    case IrOp.Or:
      return "bvor"
    case IrOp.Xor:
      return "bvxor"
    default:
      return ""
  }
}

// The condition under which a flag's promise is broken, or null for a flag the operation does not have.
const irModelOpBroken = (
  c: IrModelCtx,
  op: IrOp,
  flag: string,
  a: IrModelBits,
  b: IrModelBits,
  out: IrModelBits,
): string | null => {
  const signed = flag === "nsw"
  if (signed || flag === "nuw") {
    if (op === IrOp.Add) {
      return irModelOver(c, signed ? "bvsaddo" : "bvuaddo", a, b)
    }
    if (op === IrOp.Sub) {
      return irModelOver(c, signed ? "bvssubo" : "bvusubo", a, b)
    }
    if (op === IrOp.Mul) {
      return irModelOver(c, signed ? "bvsmulo" : "bvumulo", a, b)
    }
    if (op === IrOp.Shl) {
      const back = irModelBin(c, signed ? "bvashr" : "bvlshr", out, b)
      return irModelNot(c, irModelCmp(c, "=", back, a))
    }
  }
  if (flag === "exact" && (op === IrOp.Udiv || op === IrOp.Sdiv)) {
    const left = irModelBin(c, op === IrOp.Udiv ? "bvurem" : "bvsrem", a, b)
    return irModelNot(c, irModelCmp(c, "=", left, irModelSmall(a.bits, 0)))
  }
  if (flag === "exact" && (op === IrOp.Lshr || op === IrOp.Ashr)) {
    return irModelNot(c, irModelCmp(c, "=", irModelBin(c, "bvshl", out, b), a))
  }
  if (flag === "disjoint" && op === IrOp.Or) {
    return irModelNot(c, irModelCmp(c, "=", irModelBin(c, "bvand", a, b), irModelSmall(a.bits, 0)))
  }
  return null
}

/**
 * Computes an operation on two integers, with a check for each way it can be
 * undefined: a division by zero or one that overflows, a shift by the width or
 * more, and each promise its flags make.
 *
 * @param c the evaluation
 * @param op the operation, from `add` to `xor`
 * @param flags its flags as written
 * @param x the left operand
 * @param y the right operand
 * @returns the result, or why it cannot be modelled
 */
export const irModelBinary = (
  c: IrModelCtx,
  op: IrOp,
  flags: string[],
  x: IrModelVal,
  y: IrModelVal,
): Result<IrModelVal, string> => {
  const name = irModelOpName(op)
  if (name === "" || x.kind !== IrModelKind.Int || y.kind !== IrModelKind.Int || x.bits.bits !== y.bits.bits) {
    return Err(irModelRefusal(c, `${String(op)} of these operands`))
  }
  const a = x.bits
  const b = y.bits
  const bits = a.bits
  const poison = irModelOr(c, x.poison, y.poison)
  const sound = irModelNot(c, poison)
  const signed = op === IrOp.Sdiv || op === IrOp.Srem
  if (signed || op === IrOp.Udiv || op === IrOp.Urem) {
    // An undefined operand could be the one the division is undefined for.
    irModelFault(c, poison, `a ${String(op)} of a value that is undefined`)
    const zero = irModelSmall(bits, 0)
    irModelFault(c, irModelAnd(c, sound, irModelCmp(c, "=", b, zero)), `a ${String(op)} by zero`)
    if (signed) {
      // Only zero and the smallest number are their own negation.
      const least = irModelAnd(
        c,
        irModelCmp(c, "=", irModelBin(c, "bvsub", zero, a), a),
        irModelNot(c, irModelCmp(c, "=", a, zero)),
      )
      const minus = irModelCmp(c, "=", b, irModelSmall(bits, -1))
      irModelFault(c, irModelAnd(c, sound, irModelAnd(c, least, minus)), `a ${String(op)} that overflows`)
    }
  }
  if (op === IrOp.Shl || op === IrOp.Lshr || op === IrOp.Ashr) {
    // The width itself always fits in that many bits, so the comparison is exact at any width.
    const wide = irModelNot(c, irModelCmp(c, "bvult", b, irModelSmall(bits, bits)))
    irModelFault(c, irModelAnd(c, sound, wide), `a ${String(op)} by ${bits} or more`)
  }
  const out = irModelBin(c, name, a, b)
  for (const flag of flags) {
    const broken = irModelOpBroken(c, op, flag, a, b, out)
    if (broken === null) {
      return Err(irModelRefusal(c, `the flag ${flag} on ${String(op)}`))
    }
    irModelFault(c, irModelAnd(c, sound, broken), `a ${String(op)} that breaks its ${flag}`)
  }
  return Ok(irModelInt(irModelLogic(c, op, a, b, out), poison))
}

// Keeps what is a Bool a Bool: an `and` of two comparisons is one the solver need not take apart.
const irModelLogic = (c: IrModelCtx, op: IrOp, a: IrModelBits, b: IrModelBits, out: IrModelBits): IrModelBits => {
  if (a.bits !== 1 || out.known) {
    return out
  }
  const x = irModelCond(c, a)
  const y = irModelCond(c, b)
  if (op === IrOp.And) {
    return irModelBit(irModelAnd(c, x, y))
  }
  if (op === IrOp.Or) {
    return irModelBit(irModelOr(c, x, y))
  }
  if (op === IrOp.Xor && b.known && b.num === 1) {
    return irModelBit(irModelNot(c, x))
  }
  return out
}

/**
 * Compares two integers as an `icmp` predicate does.
 *
 * @param c the evaluation
 * @param pred the predicate, such as `slt`
 * @param a the left operand
 * @param b the right operand
 * @returns the Bool, or why the predicate is not known
 */
export const irModelPredicate = (
  c: IrModelCtx,
  pred: string,
  a: IrModelBits,
  b: IrModelBits,
): Result<string, string> => {
  if (pred === "eq") {
    return Ok(irModelCmp(c, "=", a, b))
  }
  if (pred === "ne") {
    return Ok(irModelNot(c, irModelCmp(c, "=", a, b)))
  }
  if (pred === "ult" || pred === "slt") {
    return Ok(irModelCmp(c, pred === "ult" ? "bvult" : "bvslt", a, b))
  }
  if (pred === "ule" || pred === "sle") {
    return Ok(irModelCmp(c, pred === "ule" ? "bvule" : "bvsle", a, b))
  }
  if (pred === "ugt" || pred === "sgt") {
    return Ok(irModelCmp(c, pred === "ugt" ? "bvult" : "bvslt", b, a))
  }
  if (pred === "uge" || pred === "sge") {
    return Ok(irModelCmp(c, pred === "uge" ? "bvule" : "bvsle", b, a))
  }
  return Err(irModelRefusal(c, `the predicate ${pred}`))
}

// Whether two pointers are to the same object, on every path, through the same promises.
const irModelTogether = (x: IrModelVal, y: IrModelVal): boolean =>
  x.places.length === 1 &&
  y.places.length === 1 &&
  x.places[0].object >= 0 &&
  x.places[0].object === y.places[0].object &&
  x.places[0].tag === y.places[0].tag

/**
 * Compares two integers or two pointers. Two pointers into one object are
 * equal when their offsets are; any other comparison is of the addresses,
 * which a promise not to capture a pointer forbids.
 *
 * @param c the evaluation
 * @param pred the predicate, such as `slt`
 * @param flags `samesign`, or nothing
 * @param x the left operand
 * @param y the right operand
 * @returns the bit, or why it cannot be modelled
 */
export const irModelCompared = (
  c: IrModelCtx,
  pred: string,
  flags: string[],
  x: IrModelVal,
  y: IrModelVal,
): Result<IrModelVal, string> => {
  const poison = irModelOr(c, x.poison, y.poison)
  let a = x.bits
  let b = y.bits
  if (x.kind === IrModelKind.Ptr && y.kind === IrModelKind.Ptr) {
    if ((pred === "eq" || pred === "ne") && irModelTogether(x, y)) {
      a = x.places[0].off
      b = y.places[0].off
    } else {
      irModelLooked(c, x).orReturn()
      irModelLooked(c, y).orReturn()
      a = irModelAddress(c, x)
      b = irModelAddress(c, y)
    }
  } else if (x.kind !== IrModelKind.Int || y.kind !== IrModelKind.Int || a.bits !== b.bits) {
    return Err(irModelRefusal(c, "icmp of these operands"))
  }
  for (const flag of flags) {
    if (flag !== "samesign") {
      return Err(irModelRefusal(c, `the flag ${flag} on icmp`))
    }
    const zero = irModelSmall(a.bits, 0)
    const less = irModelBit(irModelCmp(c, "bvslt", a, zero))
    const same = irModelCmp(c, "=", less, irModelBit(irModelCmp(c, "bvslt", b, zero)))
    irModelFault(c, irModelAnd(c, irModelNot(c, poison), irModelNot(c, same)), "an icmp that breaks its samesign")
  }
  return Ok(irModelInt(irModelBit(irModelPredicate(c, pred, a, b).orReturn()), poison))
}

/**
 * Converts a value to another type, with a check for each promise a flag makes.
 *
 * @param c the evaluation
 * @param op `trunc`, `zext`, `sext`, `bitcast`, `ptrtoint` or `inttoptr`
 * @param flags its flags as written
 * @param x the value
 * @param to the type it becomes
 * @returns the converted value, or why it cannot be modelled
 */
export const irModelCast = (
  c: IrModelCtx,
  op: IrOp,
  flags: string[],
  x: IrModelVal,
  to: IrType,
): Result<IrModelVal, string> => {
  const toInt = to.kind === IrTypeKind.Int
  const toPtr = to.kind === IrTypeKind.Ptr
  const a = x.bits
  if (op === IrOp.Ptrtoint && x.kind === IrModelKind.Ptr && toInt && flags.length === 0) {
    irModelLooked(c, x).orReturn()
    const at = irModelAddress(c, x)
    const out = to.bits < 64 ? irModelCut(c, at, 0, to.bits) : irModelExtend(c, at, to.bits, false)
    return Ok(irModelInt(out, x.poison))
  }
  if (op === IrOp.Bitcast && flags.length === 0) {
    if ((x.kind === IrModelKind.Ptr && toPtr) || (x.kind === IrModelKind.Int && toInt && a.bits === to.bits)) {
      return Ok(x)
    }
  }
  if (op === IrOp.Inttoptr && x.kind === IrModelKind.Int && toPtr && flags.length === 0) {
    if (!a.known) {
      return Err(irModelRefusal(c, "an inttoptr of a number that is not a constant"))
    }
    return Ok(irModelWithPoison(irModelPoint(-1, irModelConst(64, a.num), -1), x.poison))
  }
  const narrow = op === IrOp.Trunc && a.bits > to.bits
  const wider = (op === IrOp.Zext || op === IrOp.Sext) && a.bits < to.bits
  if (x.kind !== IrModelKind.Int || !toInt || !(narrow || wider)) {
    return Err(irModelRefusal(c, `${String(op)} to ${String(to.kind)} of this operand`))
  }
  const out = narrow ? irModelCut(c, a, 0, to.bits) : irModelExtend(c, a, to.bits, op === IrOp.Sext)
  const sound = irModelNot(c, x.poison)
  for (const flag of flags) {
    let kept = ""
    if (narrow && (flag === "nuw" || flag === "nsw")) {
      kept = irModelCmp(c, "=", irModelExtend(c, out, a.bits, flag === "nsw"), a)
    } else if (op === IrOp.Zext && flag === "nneg") {
      kept = irModelCmp(c, "bvsle", irModelSmall(a.bits, 0), a)
    } else {
      return Err(irModelRefusal(c, `the flag ${flag} on ${String(op)}`))
    }
    irModelFault(c, irModelAnd(c, sound, irModelNot(c, kept)), `a ${String(op)} that breaks its ${flag}`)
  }
  return Ok(irModelInt(out, x.poison))
}

/**
 * Chooses between two values. Only the chosen one's being undefined matters.
 *
 * @param c the evaluation
 * @param cond which, a bit
 * @param a the value for a set bit
 * @param b the value for a clear one
 * @returns the chosen value, or why they cannot be one value
 */
export const irModelChoose = (
  c: IrModelCtx,
  cond: IrModelVal,
  a: IrModelVal,
  b: IrModelVal,
): Result<IrModelVal, string> => {
  if (cond.kind !== IrModelKind.Int || cond.bits.bits !== 1) {
    return Err(irModelRefusal(c, "a select on anything but a bit"))
  }
  return Ok(irModelTaint(c, irModelMerge(c, irModelCond(c, cond.bits), a, b).orReturn(), cond.poison))
}

/**
 * Makes an undefined value some fixed one that nothing is known about.
 *
 * @param c the evaluation
 * @param val the value
 * @returns a value that is never undefined, or why there is none
 */
export const irModelFreeze = (c: IrModelCtx, val: IrModelVal): Result<IrModelVal, string> => {
  if (val.kind === IrModelKind.Agg) {
    const fields: IrModelVal[] = []
    for (const f of val.fields) {
      fields.push(irModelFreeze(c, f).orReturn())
    }
    return Ok(irModelAgg(fields))
  }
  if (val.poison === "false") {
    return Ok(val)
  }
  if (val.kind !== IrModelKind.Int) {
    return Err(irModelRefusal(c, "a freeze of a pointer that may be undefined"))
  }
  const bits = val.bits.bits
  const any = new IrModelBits(bits, irModelDeclare(c, `(_ BitVec ${bits})`), false, 0, "")
  return Ok(irModelInt(irModelIte(c, val.poison, any, val.bits), "false"))
}

/**
 * Takes one part out of a struct or an array.
 *
 * @param c the evaluation
 * @param val the whole
 * @param indexes the path to the part
 * @returns the part, or why there is none
 */
export const irModelExtract = (c: IrModelCtx, val: IrModelVal, indexes: i32[]): Result<IrModelVal, string> => {
  let at = val
  for (const i of indexes) {
    if (i < 0 || i >= at.fields.length) {
      return Err(irModelRefusal(c, `an extractvalue of part ${i}, which the value does not have`))
    }
    at = at.fields[i]
  }
  return Ok(at)
}

/**
 * Gives a struct or an array with one part changed.
 *
 * @param c the evaluation
 * @param val the whole
 * @param part the new part
 * @param indexes the path to where it goes
 * @param depth how much of the path is behind, 0 at first
 * @returns the new whole, or why there is none
 */
export const irModelInsert = (
  c: IrModelCtx,
  val: IrModelVal,
  part: IrModelVal,
  indexes: i32[],
  depth: i32,
): Result<IrModelVal, string> => {
  if (depth < 0 || depth >= indexes.length) {
    return Ok(part)
  }
  const i = indexes[depth]
  if (i < 0 || i >= val.fields.length) {
    return Err(irModelRefusal(c, `an insertvalue of part ${i}, which the value does not have`))
  }
  const fields = val.fields.slice(0, val.fields.length)
  fields[i] = irModelInsert(c, val.fields[i], part, indexes, depth + 1).orReturn()
  return Ok(irModelAgg(fields))
}
