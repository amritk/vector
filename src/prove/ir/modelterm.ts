/**
 * `prove/ir/modelterm` — bit vectors as SMT terms, worked out here whenever
 * every operand is a constant, so that a loop that counts to a constant ends
 * without asking z3.
 */

import { IrModelBits, IrModelCtx, irModelDef } from "./modelctx"

/**
 * Gives the constant with every bit of a width set.
 *
 * @param bits the width, 64 or less to mean anything
 * @returns the mask
 */
export const irModelMask = (bits: i32): u64 => {
  let out: u64 = ~toU64(0)
  if (bits < 64) {
    out = (toU64(1) << toU64(toU32(bits))) - 1
  }
  return out
}

const irModelTop = (bits: i32): u64 => irModelMask(bits) - (irModelMask(bits) >> 1)

/**
 * Makes a constant of 64 bits or fewer.
 *
 * @param bits its width
 * @param num the value, of which the low bits are kept
 * @returns the constant
 */
export const irModelConst = (bits: i32, num: u64): IrModelBits => {
  const v: u64 = num & irModelMask(bits)
  return new IrModelBits(bits, `(_ bv${v} ${bits})`, true, v, "")
}

/**
 * Makes a bit vector from a term, naming the term.
 *
 * @param c the evaluation
 * @param bits its width
 * @param term the SMT term
 * @returns the bit vector
 */
export const irModelTerm = (c: IrModelCtx, bits: i32, term: string): IrModelBits =>
  new IrModelBits(bits, irModelDef(c, `(_ BitVec ${bits})`, term), false, 0, "")

/**
 * Reads the decimal text of an integer.
 *
 * @param bits its width
 * @param text the text, which a `-` may begin; `true` and `false` are 1 and 0
 * @returns the constant
 */
export const irModelNumber = (bits: i32, text: string): IrModelBits => {
  if (text === "true") {
    return irModelConst(bits, 1)
  }
  const minus = text.startsWith("-")
  const digits = minus ? text.substring(1, text.length) : text
  if (bits > 64) {
    const wide = `(_ bv${digits} ${bits})`
    return new IrModelBits(bits, minus ? `(bvneg ${wide})` : wide, false, 0, "")
  }
  let v: u64 = 0
  for (let i = 0; i < digits.length; i++) {
    const d = digits.charCodeAt(i) - 48
    if (d >= 0 && d <= 9) {
      v = v * 10 + toU64(toU32(d))
    }
  }
  return irModelConst(bits, minus ? 0 - v : v)
}

/**
 * Makes one bit from a condition.
 *
 * @param cond the Bool
 * @returns 1 where it holds and 0 where it does not
 */
export const irModelBit = (cond: string): IrModelBits =>
  cond === "true" || cond === "false"
    ? irModelConst(1, cond === "true" ? 1 : 0)
    : new IrModelBits(1, `(ite ${cond} #b1 #b0)`, false, 0, cond)

/**
 * Reads one bit as a condition.
 *
 * @param c the evaluation
 * @param a the bit
 * @returns the Bool that it is 1
 */
export const irModelCond = (c: IrModelCtx, a: IrModelBits): string => {
  if (a.known) {
    return a.num === 0 ? "false" : "true"
  }
  return a.cond !== "" ? a.cond : irModelDef(c, "Bool", `(= ${a.term} #b1)`)
}

const irModelIsNegative = (bits: i32, v: u64): boolean => (v & irModelTop(bits)) !== 0

const irModelMagnitude = (bits: i32, v: u64): u64 => (irModelIsNegative(bits, v) ? (0 - v) & irModelMask(bits) : v)

// A known value with its sign copied into the bits above its width.
const irModelWiden = (bits: i32, v: u64): u64 => (irModelIsNegative(bits, v) ? v | ~irModelMask(bits) : v)

// What SMT-LIB says each operation gives, division by zero and shifts past the width included.
const irModelFold = (op: string, bits: i32, a: u64, b: u64): u64 => {
  const mask = irModelMask(bits)
  const width = toU64(toU32(bits))
  if (op === "bvadd") {
    return a + b
  }
  if (op === "bvsub") {
    return a - b
  }
  if (op === "bvmul") {
    return a * b
  }
  if (op === "bvand") {
    return a & b
  }
  if (op === "bvor") {
    return a | b
  }
  if (op === "bvxor") {
    return a ^ b
  }
  if (op === "bvshl") {
    return b < width && b < 64 ? a << b : 0
  }
  if (op === "bvlshr") {
    return b < width && b < 64 ? a >> b : 0
  }
  if (op === "bvudiv") {
    return b !== 0 ? a / b : mask
  }
  if (op === "bvurem") {
    return b !== 0 ? a % b : a
  }
  const minus = irModelIsNegative(bits, a)
  if (op === "bvashr") {
    const fill: u64 = minus ? mask : 0
    return b < width && b < 64 ? (irModelWiden(bits, a) >> b) | (b === 0 ? 0 : fill << (width - b)) : fill
  }
  const x = irModelMagnitude(bits, a)
  const y = irModelMagnitude(bits, b)
  if (op === "bvsrem") {
    const left = y !== 0 ? x % y : x
    return minus ? 0 - left : left
  }
  const whole = y !== 0 ? x / y : mask
  return minus === irModelIsNegative(bits, b) ? whole : 0 - whole
}

/**
 * Works out a two-operand operation.
 *
 * @param c the evaluation
 * @param op the SMT operation: one of `bvadd` `bvsub` `bvmul` `bvand` `bvor`
 *   `bvxor` `bvshl` `bvlshr` `bvashr` `bvudiv` `bvurem` `bvsdiv` `bvsrem`
 * @param a the first operand
 * @param b the second, of the same width
 * @returns the result, which wraps
 */
export const irModelBin = (c: IrModelCtx, op: string, a: IrModelBits, b: IrModelBits): IrModelBits => {
  if (a.known && b.known) {
    return irModelConst(a.bits, irModelFold(op, a.bits, a.num, b.num))
  }
  const onLeft = op === "bvadd" || op === "bvor" || op === "bvxor"
  if (b.known && b.num === 0 && (onLeft || op === "bvsub" || op === "bvshl" || op === "bvlshr" || op === "bvashr")) {
    return a
  }
  if (a.known && a.num === 0 && onLeft) {
    return b
  }
  if (op === "bvmul" && ((a.known && a.num === 1) || (b.known && b.num === 0))) {
    return b
  }
  if (op === "bvmul" && ((b.known && b.num === 1) || (a.known && a.num === 0))) {
    return a
  }
  return irModelTerm(c, a.bits, `(${op} ${a.term} ${b.term})`)
}

const irModelCompare = (op: string, bits: i32, a: u64, b: u64): boolean => {
  const top = irModelTop(bits)
  if (op === "=") {
    return a === b
  }
  if (op === "bvult") {
    return a < b
  }
  if (op === "bvule") {
    return a <= b
  }
  if (op === "bvslt") {
    return (a ^ top) < (b ^ top)
  }
  return (a ^ top) <= (b ^ top)
}

/**
 * Compares two bit vectors.
 *
 * @param c the evaluation
 * @param op one of `=` `bvult` `bvule` `bvslt` `bvsle`
 * @param a the first operand
 * @param b the second, of the same width
 * @returns the Bool that the comparison holds
 */
export const irModelCmp = (c: IrModelCtx, op: string, a: IrModelBits, b: IrModelBits): string => {
  if (a.known && b.known) {
    return irModelCompare(op, a.bits, a.num, b.num) ? "true" : "false"
  }
  if (a.term === b.term) {
    return op === "=" || op === "bvule" || op === "bvsle" ? "true" : "false"
  }
  return irModelDef(c, "Bool", `(${op} ${a.term} ${b.term})`)
}

const irModelOverflows = (op: string, bits: i32, a: u64, b: u64): boolean => {
  const mask = irModelMask(bits)
  const sum = (a + b) & mask
  const gap = (a - b) & mask
  const x = op === "bvsmulo" ? irModelMagnitude(bits, a) : a
  const y = op === "bvsmulo" ? irModelMagnitude(bits, b) : b
  const mixed = irModelIsNegative(bits, a) !== irModelIsNegative(bits, b)
  const half = irModelTop(bits)
  const most = op === "bvsmulo" ? (mixed ? half : half - 1) : mask
  if (op === "bvuaddo") {
    return sum < a
  }
  if (op === "bvusubo") {
    return a < b
  }
  if (op === "bvsaddo") {
    return irModelIsNegative(bits, (a ^ sum) & (b ^ sum))
  }
  if (op === "bvssubo") {
    return irModelIsNegative(bits, (a ^ b) & (a ^ gap))
  }
  return y !== 0 && x > most / y
}

/**
 * Says whether an operation goes past what its width holds.
 *
 * @param c the evaluation
 * @param op one of `bvuaddo` `bvusubo` `bvumulo` `bvsaddo` `bvssubo` `bvsmulo`
 * @param a the first operand
 * @param b the second, of the same width
 * @returns the Bool that it does
 */
export const irModelOver = (c: IrModelCtx, op: string, a: IrModelBits, b: IrModelBits): string => {
  if (a.known && b.known) {
    return irModelOverflows(op, a.bits, a.num, b.num) ? "true" : "false"
  }
  if ((b.known && b.num === 0) || (a.known && a.num === 0 && (op === "bvuaddo" || op === "bvsaddo"))) {
    return "false"
  }
  return irModelDef(c, "Bool", `(${op} ${a.term} ${b.term})`)
}

/**
 * Takes one of two bit vectors.
 *
 * @param c the evaluation
 * @param cond which to take
 * @param a what it is when `cond` holds
 * @param b what it is when it does not
 * @returns the bit vector
 */
export const irModelIte = (c: IrModelCtx, cond: string, a: IrModelBits, b: IrModelBits): IrModelBits => {
  if (cond === "true" || a.term === b.term) {
    return a
  }
  if (cond === "false") {
    return b
  }
  return irModelTerm(c, a.bits, `(ite ${cond} ${a.term} ${b.term})`)
}

/**
 * Takes some of a bit vector's bits.
 *
 * @param c the evaluation
 * @param a the bit vector
 * @param low the lowest bit to take
 * @param bits how many to take
 * @returns those bits
 */
export const irModelCut = (c: IrModelCtx, a: IrModelBits, low: i32, bits: i32): IrModelBits => {
  if (low === 0 && bits === a.bits) {
    return a
  }
  if (a.known && low >= 0 && low < 64) {
    return irModelConst(bits, a.num >> toU64(low))
  }
  const high = toI32(toU32(low) + toU32(bits) - 1)
  return irModelTerm(c, bits, `((_ extract ${high} ${low}) ${a.term})`)
}

/**
 * Widens a bit vector.
 *
 * @param c the evaluation
 * @param a the bit vector
 * @param bits the width to give it, no less than it has
 * @param signed whether the new bits copy its sign rather than being 0
 * @returns the wider one
 */
export const irModelExtend = (c: IrModelCtx, a: IrModelBits, bits: i32, signed: boolean): IrModelBits => {
  if (bits === a.bits) {
    return a
  }
  if (a.known && bits <= 64) {
    return irModelConst(bits, signed ? irModelWiden(a.bits, a.num) : a.num)
  }
  const more = toI32(toU32(bits) - toU32(a.bits))
  return irModelTerm(c, bits, `((_ ${signed ? "sign" : "zero"}_extend ${more}) ${a.term})`)
}

/**
 * Puts two bit vectors side by side.
 *
 * @param c the evaluation
 * @param high the upper bits
 * @param low the lower bits
 * @returns both as one
 */
export const irModelConcat = (c: IrModelCtx, high: IrModelBits, low: IrModelBits): IrModelBits => {
  const bits = toI32(toU32(high.bits) + toU32(low.bits))
  if (high.known && low.known && bits <= 64) {
    return irModelConst(bits, (high.num << toU64(toU32(low.bits))) | low.num)
  }
  return irModelTerm(c, bits, `(concat ${high.term} ${low.term})`)
}
