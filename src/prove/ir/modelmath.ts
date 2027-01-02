/** What LLVM's intrinsics on integers compute. */

import {
  IrModelBits,
  IrModelCtx,
  IrModelKind,
  IrModelVal,
  irModelAnd,
  irModelFault,
  irModelNot,
  irModelOr,
  irModelRefusal,
} from "./modelctx"
import { irModelSmall } from "./modelop"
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
  irModelOver,
} from "./modelterm"
import { irModelAgg, irModelInt } from "./modelvalue"

// `llvm.<s|u><op>.with.overflow` and `llvm.<s|u><op>.sat` as the SMT-LIB operation, or empty.
const irModelMathOp = (word: string): string => {
  if (word === "add" || word === "sub" || word === "mul") {
    return `bv${word}`
  }
  return ""
}

// The value a saturating operation stops at when it overflows.
const irModelMathLimit = (c: IrModelCtx, signed: boolean, op: string, a: IrModelBits): IrModelBits => {
  const zero = irModelConst(a.bits, 0)
  if (!signed) {
    return op === "bvsub" ? zero : irModelSmall(a.bits, -1)
  }
  const most = irModelBin(c, "bvlshr", irModelSmall(a.bits, -1), irModelConst(a.bits, 1))
  const least = irModelBin(c, "bvadd", most, irModelConst(a.bits, 1))
  // An overflow goes past the limit on the left operand's side.
  return irModelIte(c, irModelCmp(c, "bvslt", a, zero), least, most)
}

// How many zeros come before the first one bit, from the top or from the bottom.
const irModelMathZeros = (c: IrModelCtx, a: IrModelBits, top: boolean): IrModelBits => {
  let out = irModelSmall(a.bits, a.bits)
  for (let i = 0; i < a.bits && i < 64; i++) {
    const at = top ? i : a.bits - 1 - i
    const count = top ? a.bits - 1 - i : at
    if (at >= 0 && at < a.bits) {
      out = irModelIte(c, irModelCond(c, irModelCut(c, a, at, 1)), irModelSmall(a.bits, count), out)
    }
  }
  return out
}

const irModelMathOnes = (c: IrModelCtx, a: IrModelBits): IrModelBits => {
  let out = irModelConst(a.bits, 0)
  for (let i = 0; i < a.bits && i < 64; i++) {
    out = irModelBin(c, "bvadd", out, irModelExtend(c, irModelCut(c, a, i, 1), a.bits, false))
  }
  return out
}

// The same bits in pieces of `step`, the last piece first.
const irModelMathTurned = (c: IrModelCtx, a: IrModelBits, step: i32): IrModelBits => {
  let out = irModelCut(c, a, 0, step)
  for (let i = step; i < a.bits && i < 64; i += step) {
    out = irModelConcat(c, out, irModelCut(c, a, i, step))
  }
  return out
}

// Shifts a pair of numbers as one and keeps one half: `fshl` the high, `fshr` the low.
const irModelMathFunnel = (
  c: IrModelCtx,
  left: boolean,
  a: IrModelBits,
  b: IrModelBits,
  by: IrModelBits,
): IrModelBits => {
  const bits = a.bits
  if (bits === 1) {
    // Every amount is a multiple of the width.
    return left ? a : b
  }
  const turn = irModelBin(c, "bvurem", by, irModelSmall(bits, bits))
  const rest = irModelBin(c, "bvsub", irModelSmall(bits, bits), turn)
  const high = irModelBin(c, "bvshl", a, left ? turn : rest)
  const low = irModelBin(c, "bvlshr", b, left ? rest : turn)
  // A shift by the whole width gives zero, which is what the other half leaves then.
  return irModelBin(c, "bvor", high, low)
}

const irModelMathTwo = (
  c: IrModelCtx,
  name: string,
  a: IrModelBits,
  b: IrModelBits,
  bits: i32,
  poison: string,
): IrModelVal | null => {
  const signed = name.startsWith("s")
  const rest = name.length > 4 ? name.substring(4, name.length) : ""
  const op = name.length > 4 ? irModelMathOp(name.substring(1, 4)) : ""
  if (op !== "" && (rest === ".with.overflow" || (rest === ".sat" && op !== "bvmul"))) {
    const over = irModelOver(c, `bv${signed ? "s" : "u"}${name.substring(1, 4)}o`, a, b)
    const out = irModelBin(c, op, a, b)
    if (rest === ".sat") {
      return irModelInt(irModelIte(c, over, irModelMathLimit(c, signed, op, a), out), poison)
    }
    return irModelAgg([irModelInt(out, poison), irModelInt(irModelBit(over), poison)])
  }
  const less = irModelCmp(c, signed ? "bvslt" : "bvult", a, b)
  if (name === "smax" || name === "umax") {
    return irModelInt(irModelIte(c, less, b, a), poison)
  }
  if (name === "smin" || name === "umin") {
    return irModelInt(irModelIte(c, less, a, b), poison)
  }
  if (name === "scmp" || name === "ucmp") {
    const same = irModelCmp(c, "=", a, b)
    const sign = irModelIte(c, same, irModelConst(bits, 0), irModelConst(bits, 1))
    return irModelInt(irModelIte(c, less, irModelSmall(bits, -1), sign), poison)
  }
  return null
}

/**
 * Computes one of LLVM's intrinsics on integers, with a check for each promise
 * an argument of it makes.
 *
 * @param c the evaluation
 * @param intrinsic its name without the types, such as `llvm.smax`
 * @param args its arguments
 * @param bits the width of what it returns, when that is an integer
 * @returns the result, null when it is not one of these, or why it cannot be modelled
 */
export const irModelMath = (
  c: IrModelCtx,
  intrinsic: string,
  args: IrModelVal[],
  bits: i32,
): Result<IrModelMathResult, string> => {
  const name = intrinsic.startsWith("llvm.") ? intrinsic.substring(5, intrinsic.length) : ""
  let poison = "false"
  let whole = name !== "" && args.length > 0
  for (const arg of args) {
    poison = irModelOr(c, poison, arg.poison)
    // No arithmetic here folds or walks a number of more than 64 bits.
    whole = whole && arg.kind === IrModelKind.Int && arg.bits.bits <= 64
  }
  if (!whole) {
    return Ok(new IrModelMathResult(null))
  }
  const a = args[0].bits
  const sound = irModelNot(c, poison)
  if (name === "expect" && args.length === 2) {
    return Ok(new IrModelMathResult(args[0]))
  }
  if (args.length === 1) {
    if (name === "ctpop") {
      return Ok(new IrModelMathResult(irModelInt(irModelMathOnes(c, a), poison)))
    }
    if (name === "bitreverse" || (name === "bswap" && a.bits >= 16 && (a.bits & 15) === 0)) {
      return Ok(new IrModelMathResult(irModelInt(irModelMathTurned(c, a, name === "bswap" ? 8 : 1), poison)))
    }
  }
  if (args.length === 2 && (name === "abs" || name === "ctlz" || name === "cttz")) {
    const flag = args[1].bits
    if (!flag.known) {
      return Err(irModelRefusal(c, `${intrinsic} with a flag that is not a constant`))
    }
    const zero = irModelConst(a.bits, 0)
    const back = irModelBin(c, "bvsub", zero, a)
    const empty = irModelCmp(c, "=", a, zero)
    if (name === "abs") {
      const least = irModelAnd(c, irModelCmp(c, "=", back, a), irModelNot(c, empty))
      if (flag.num === 1) {
        irModelFault(c, irModelAnd(c, sound, least), "an llvm.abs of the smallest number")
      }
      return Ok(new IrModelMathResult(irModelInt(irModelIte(c, irModelCmp(c, "bvslt", a, zero), back, a), poison)))
    }
    if (flag.num === 1) {
      irModelFault(c, irModelAnd(c, sound, empty), `an ${intrinsic} of zero`)
    }
    return Ok(new IrModelMathResult(irModelInt(irModelMathZeros(c, a, name === "ctlz"), poison)))
  }
  if (args.length === 2 && args[1].bits.bits === a.bits) {
    return Ok(new IrModelMathResult(irModelMathTwo(c, name, a, args[1].bits, bits, poison)))
  }
  if (args.length === 3 && (name === "fshl" || name === "fshr")) {
    const out = irModelMathFunnel(c, name === "fshl", a, args[1].bits, args[2].bits)
    return Ok(new IrModelMathResult(irModelInt(out, poison)))
  }
  return Ok(new IrModelMathResult(null))
}

/** What an intrinsic gives, or null when it is not one on integers. */
export class IrModelMathResult {
  /** The result. */
  val: IrModelVal | null

  /**
   * Holds a result.
   *
   * @param val the result, or null
   */
  constructor(val: IrModelVal | null) {
    this.val = val
  }
}
