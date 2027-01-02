/**
 * `prove/ir/textparse` — the types, the constants and the attributes of
 * LLVM's textual IR, which a module's top level and a function's body share.
 * Each function starts on the first word of what it reads and ends on the word
 * after it.
 */

import {
  IrScan,
  IrWord,
  irScanCount,
  irScanExpect,
  irScanExpectKey,
  irScanIs,
  irScanIsKey,
  irScanName,
  irScanNext,
  irScanNumber,
  irScanRefuse,
  irScanShow,
} from "./textscan"
import {
  irVocabAttrArgs,
  irVocabFlag,
  irVocabFunctionAttr,
  irVocabOp,
  irVocabOtherType,
  irVocabParamAttr,
} from "./textvocab"
import { IrAttr, IrOp, IrType, IrTypeKind, IrValue, IrValueKind } from "./types"

/** The width of the integer type a word names, or 0 for any other word. */
const irParseWidth = (word: string): i32 => {
  const bits = word.startsWith("i") ? irScanCount(word.substring(1)) : toI64(0)
  return bits > 0 && bits <= 8388607 ? toI32(bits) : 0
}

/** The type a keyword names, or null for a word that names none. */
const irParseKeyType = (word: string): IrType | null => {
  const bits = irParseWidth(word)
  if (bits > 0) {
    const type = new IrType(IrTypeKind.Int)
    type.bits = bits
    return type
  }
  if (word === "void") {
    return new IrType(IrTypeKind.Void)
  }
  if (word === "ptr") {
    return new IrType(IrTypeKind.Ptr)
  }
  if (word === "float") {
    return new IrType(IrTypeKind.Float)
  }
  if (word === "double") {
    return new IrType(IrTypeKind.Double)
  }
  return word === "metadata" ? new IrType(IrTypeKind.Metadata) : null
}

/** Reads the fields of a struct from after its `{` to after its `}`. */
const irParseFields = (s: IrScan, packed: boolean): Result<IrType, string> => {
  const type = new IrType(IrTypeKind.Struct)
  type.packed = packed
  while (!irScanIs(s, "}")) {
    if (type.elems.length > 0) {
      irScanExpect(s, ",").orReturn()
    }
    type.elems.push(irParseType(s).orReturn())
  }
  irScanNext(s)
  return Ok(type)
}

/** Reads `N x T` and the mark that closes it. */
const irParseRow = (s: IrScan, kind: IrTypeKind, close: string): Result<IrType, string> => {
  const type = new IrType(kind)
  type.count = irScanCount(s.word)
  if (s.kind !== IrWord.Word || type.count < 0) {
    return Err(irScanRefuse(s, `${irScanShow(s)} where a number of elements belongs`))
  }
  irScanNext(s)
  irScanExpectKey(s, "x").orReturn()
  type.elems.push(irParseType(s).orReturn())
  irScanExpect(s, close).orReturn()
  return Ok(type)
}

/** Reads a type up to the marks that make it a pointer or a function. */
const irParseBaseType = (s: IrScan): Result<IrType, string> => {
  if (s.kind === IrWord.Local) {
    const type = new IrType(IrTypeKind.Named)
    type.name = s.word
    irScanNext(s)
    return Ok(type)
  }
  if (irScanIs(s, "{")) {
    irScanNext(s)
    return irParseFields(s, false)
  }
  if (irScanIs(s, "[")) {
    irScanNext(s)
    return irParseRow(s, IrTypeKind.Array, "]")
  }
  if (irScanIs(s, "<")) {
    irScanNext(s)
    if (!irScanIs(s, "{")) {
      return irParseRow(s, IrTypeKind.Vector, ">")
    }
    irScanNext(s)
    const type = irParseFields(s, true).orReturn()
    irScanExpect(s, ">").orReturn()
    return Ok(type)
  }
  const named = irParseKeyType(s.kind === IrWord.Word ? s.word : "")
  if (named === null) {
    return Err(irScanRefuse(s, `type ${irScanShow(s)}`))
  }
  irScanNext(s)
  return Ok(named)
}

/**
 * Reads a type: a typed or an opaque pointer, an integer, an aggregate, a
 * named struct, or a function type.
 *
 * @param s the scan, on the type's first word
 * @returns `Ok` with the type, or `Err` naming the word that is not one
 */
export const irParseType = (s: IrScan): Result<IrType, string> => {
  let type = irParseBaseType(s).orReturn()
  while (irScanIs(s, "*") || irScanIs(s, "(")) {
    const pointer = irScanIs(s, "*")
    const outer = new IrType(pointer ? IrTypeKind.Ptr : IrTypeKind.Func)
    outer.elems.push(type)
    irScanNext(s)
    while (!pointer && !irScanIs(s, ")")) {
      if (outer.elems.length > 1) {
        irScanExpect(s, ",").orReturn()
      }
      if (irScanIsKey(s, "...")) {
        outer.varargs = true
        irScanNext(s)
        break
      }
      outer.elems.push(irParseType(s).orReturn())
    }
    if (!pointer) {
      irScanExpect(s, ")").orReturn()
    }
    type = outer
  }
  return Ok(type)
}

/**
 * Says whether a scan is on a word that starts a type, known or not, so that
 * what is left over before a type is told from the type.
 *
 * @param s the scan
 * @returns whether a type starts there
 */
export const irParseStartsType = (s: IrScan): boolean => {
  if (s.kind === IrWord.Word) {
    return irParseKeyType(s.word) !== null || irVocabOtherType(s.word)
  }
  return s.kind === IrWord.Local || s.kind === IrWord.Mark
}

/** The four bits a hexadecimal digit stands for, or -1. */
const irParseHex = (text: string, at: i32): i32 => {
  const c = at >= 0 && at < text.length ? text.charCodeAt(at) : 0
  if (c >= 48 && c <= 57) {
    return c - 48
  }
  if (c >= 65 && c <= 70) {
    return c - 55
  }
  return c >= 97 && c <= 102 ? c - 87 : -1
}

/**
 * Reads the bytes a `c"…"` string stands for.
 *
 * @param text what is between its quotes, where `\0A` is the byte 10
 * @returns the bytes
 */
export const irParseBytes = (text: string): u8[] => {
  const bytes: u8[] = []
  let i = 0
  while (i >= 0 && i < text.length) {
    const c = text.charCodeAt(i)
    const one = i + 1
    const two = one < text.length ? one + 1 : one
    const high = irParseHex(text, one)
    const low = two > one ? irParseHex(text, two) : -1
    i = one
    if (c === 92 && high >= 0 && high < 16 && low >= 0) {
      bytes.push(toU8((high << 4) | low))
      i = two < text.length ? two + 1 : two
    } else if (c === 92 && one < text.length && text.charCodeAt(one) === 92) {
      bytes.push(toU8(92))
      i = two
    } else {
      bytes.push(toU8(c))
    }
  }
  return bytes
}

/** Reads an aggregate's elements, each with its type, up to `close`. */
const irParseElems = (s: IrScan, type: IrType, close: string): Result<IrValue, string> => {
  const value = new IrValue(IrValueKind.Aggregate, type, "")
  while (!irScanIs(s, close)) {
    if (value.elems.length > 0) {
      irScanExpect(s, ",").orReturn()
    }
    value.elems.push(irParseTyped(s).orReturn())
  }
  irScanNext(s)
  return Ok(value)
}

/** Reads a constant that an instruction's name starts, such as `bitcast (…)`. */
const irParseExpr = (s: IrScan, type: IrType, op: IrOp): Result<IrValue, string> => {
  const value = new IrValue(IrValueKind.Expr, type, "")
  value.op = op
  irScanNext(s)
  value.flags = irParseFlags(s, op).orReturn()
  irScanExpect(s, "(").orReturn()
  if (op === IrOp.Getelementptr) {
    value.over = irParseType(s).orReturn()
    irScanExpect(s, ",").orReturn()
  }
  value.elems.push(irParseTyped(s).orReturn())
  while (irScanIs(s, ",")) {
    irScanNext(s)
    value.elems.push(irParseTyped(s).orReturn())
  }
  if (irParseIsCast(op)) {
    irScanExpectKey(s, "to").orReturn()
    irParseType(s).orReturn()
  }
  irScanExpect(s, ")").orReturn()
  return Ok(value)
}

/**
 * Says whether an operation turns a value into another type, written `to T`.
 *
 * @param op the operation
 * @returns whether it is a cast
 */
export const irParseIsCast = (op: IrOp): boolean =>
  op === IrOp.Trunc ||
  op === IrOp.Zext ||
  op === IrOp.Sext ||
  op === IrOp.Bitcast ||
  op === IrOp.Ptrtoint ||
  op === IrOp.Inttoptr

/** Whether LLVM 18 or later writes an operation over constants. */
const irParseIsExprOp = (op: IrOp): boolean =>
  op === IrOp.Getelementptr ||
  op === IrOp.Bitcast ||
  op === IrOp.Ptrtoint ||
  op === IrOp.Inttoptr ||
  op === IrOp.Trunc ||
  op === IrOp.Add ||
  op === IrOp.Sub

/**
 * Reads an operation's flags, refusing one it cannot carry.
 *
 * @param s the scan, on the word after the operation
 * @param op the operation
 * @returns `Ok` with the flags, or `Err` naming one vector does not know there
 */
export const irParseFlags = (s: IrScan, op: IrOp): Result<string[], string> => {
  const flags: string[] = []
  while (s.kind === IrWord.Word && !irParseStartsType(s)) {
    if (!irVocabFlag(op, s.word)) {
      return Err(irScanRefuse(s, `flag ${irScanShow(s)} on \`${String(op)}\``))
    }
    flags.push(s.word)
    irScanNext(s)
  }
  return Ok(flags)
}

/** The kind of constant a keyword is, or `Local` when it is not one. */
const irParseKeyValue = (word: string): IrValueKind => {
  if (word === "null") {
    return IrValueKind.Null
  }
  if (word === "undef") {
    return IrValueKind.Undef
  }
  if (word === "poison") {
    return IrValueKind.Poison
  }
  return word === "zeroinitializer" ? IrValueKind.Zero : IrValueKind.Local
}

/** The decimal digits a word stands for as an integer, or empty. */
const irParseDigits = (word: string): string => {
  if (word === "true") {
    return "1"
  }
  if (word === "false") {
    return "0"
  }
  const digits = word.startsWith("-") ? word.substring(1) : word
  for (let i = 0; i < digits.length; i++) {
    const c = digits.charCodeAt(i)
    if (c < 48 || c > 57) {
      return ""
    }
  }
  return digits === "" ? "" : word
}

/** Whether a word is `0x` and bits, or is made of what a decimal number is. */
const irParseIsReal = (word: string): boolean => {
  const hex = word.startsWith("0x")
  for (let i = 0; i < word.length; i++) {
    const c = word.charCodeAt(i)
    // `-`, `.` and `e` are 45, 46 and 101; `0x` is there already.
    if (hex ? i > 1 && irParseHex(word, i) < 0 : (c < 48 || c > 57) && c !== 45 && c !== 46 && c !== 101) {
      return false
    }
  }
  return word.length > (hex ? 2 : 0)
}

/** Reads a floating-point constant, which is kept as it is printed. */
const irParseReal = (s: IrScan, type: IrType): Result<IrValue, string> => {
  let text = s.word
  irScanNext(s)
  // `1.5e+00`: the sign ends the word, and the exponent is another.
  if (irScanIs(s, "+")) {
    irScanNext(s)
    text = `${text}+${s.word}`
    irScanNumber(s).orReturn()
  }
  return Ok(new IrValue(IrValueKind.Real, type, text))
}

/** Reads the constant a keyword or a number is. */
const irParseWordValue = (s: IrScan, type: IrType): Result<IrValue, string> => {
  const op = irVocabOp(s.word)
  if (irParseIsExprOp(op)) {
    return irParseExpr(s, type, op)
  }
  if ((type.kind === IrTypeKind.Float || type.kind === IrTypeKind.Double) && irParseIsReal(s.word)) {
    return irParseReal(s, type)
  }
  const digits = type.kind === IrTypeKind.Int ? irParseDigits(s.word) : ""
  const kind = digits === "" ? irParseKeyValue(s.word) : IrValueKind.Int
  if (kind === IrValueKind.Local) {
    return Err(irScanRefuse(s, `value ${irScanShow(s)}`))
  }
  irScanNext(s)
  return Ok(new IrValue(kind, type, digits))
}

/**
 * Reads a value whose type is already known.
 *
 * @param s the scan, on the value's first word
 * @param type the value's type
 * @returns `Ok` with the value, or `Err` naming the word that is not one
 */
export const irParseValue = (s: IrScan, type: IrType): Result<IrValue, string> => {
  if (s.kind === IrWord.Word) {
    return irParseWordValue(s, type)
  }
  if (s.kind === IrWord.Local || s.kind === IrWord.Global) {
    const kind = s.kind === IrWord.Local ? IrValueKind.Local : IrValueKind.Global
    const value = new IrValue(kind, type, s.word)
    irScanNext(s)
    return Ok(value)
  }
  if (s.kind === IrWord.Bytes) {
    const value = new IrValue(IrValueKind.Bytes, type, "")
    value.bytes = irParseBytes(s.word)
    irScanNext(s)
    return Ok(value)
  }
  if (irScanIs(s, "[")) {
    irScanNext(s)
    return irParseElems(s, type, "]")
  }
  if (irScanIs(s, "{")) {
    irScanNext(s)
    return irParseElems(s, type, "}")
  }
  if (!irScanIs(s, "<")) {
    return Err(irScanRefuse(s, `value ${irScanShow(s)}`))
  }
  irScanNext(s)
  if (!irScanIs(s, "{")) {
    return irParseElems(s, type, ">")
  }
  irScanNext(s)
  const packed = irParseElems(s, type, "}").orReturn()
  irScanExpect(s, ">").orReturn()
  return Ok(packed)
}

/**
 * Reads a type and a value of it.
 *
 * @param s the scan, on the type's first word
 * @returns `Ok` with the value, or `Err` naming the word that is neither
 */
export const irParseTyped = (s: IrScan): Result<IrValue, string> => {
  const type = irParseType(s).orReturn()
  return irParseValue(s, type)
}

/**
 * Reads the text between two brackets, split at the commas that are not inside
 * brackets of their own.
 *
 * @param s the scan, on the word after the opening bracket
 * @param close the closing bracket
 * @returns `Ok` with each part as the text has it, or `Err` when the bracket is
 *   not closed on the line
 */
export const irParseParts = (s: IrScan, close: string): Result<string[], string> => {
  const parts: string[] = []
  let depth = 0
  let from = s.start
  let to = from
  while (depth > 0 || !irScanIs(s, close)) {
    if (s.kind === IrWord.Line || s.kind === IrWord.End) {
      return Err(irScanRefuse(s, `${irScanShow(s)} where \`${close}\` belongs`))
    }
    if (irScanIs(s, ",") && depth === 0) {
      parts.push(s.text.substring(from, to))
      irScanNext(s)
      from = s.start
      to = from
      continue
    }
    if (irScanIs(s, "(") || irScanIs(s, "[") || irScanIs(s, "{")) {
      depth = depth < 1000000 ? depth + 1 : depth
    } else if (irScanIs(s, ")") || irScanIs(s, "]") || irScanIs(s, "}")) {
      depth = depth > 0 ? depth - 1 : depth
    }
    to = s.at
    irScanNext(s)
  }
  if (to > from || parts.length > 0) {
    parts.push(s.text.substring(from, to))
  }
  irScanNext(s)
  return Ok(parts)
}

/** Whether every part an attribute carries is something, and a number if it must be. */
const irParseArgsFit = (name: string, args: string[]): boolean => {
  const wanted = irVocabAttrArgs(name)
  if (wanted > 0 ? args.length !== wanted : args.length === 0) {
    return false
  }
  const numeric = name === "align" || name === "dereferenceable" || name === "dereferenceable_or_null"
  return !args.some((arg) => arg === "" || (numeric && irScanCount(arg) < 0))
}

/** Reads what an attribute carries, from the word after its name. */
const irParseAttrArgs = (s: IrScan, name: string): Result<IrAttr, string> => {
  const wanted = irVocabAttrArgs(name)
  if (wanted === 0 || (wanted === -2 && !irScanIs(s, "("))) {
    return Ok(new IrAttr(name, []))
  }
  // `align 8` on a parameter, `align=8` in a group.
  if (name === "align" && !irScanIs(s, "(")) {
    if (irScanIs(s, "=")) {
      irScanNext(s)
    }
    return Ok(new IrAttr(name, [`${irScanNumber(s).orReturn()}`]))
  }
  irScanExpect(s, "(").orReturn()
  const line = s.line
  const args = irParseParts(s, ")").orReturn()
  if (!irParseArgsFit(name, args)) {
    return Err(`${s.path}:${line}: UNSUPPORTED attribute \`${name}(${args.join(", ")})\``)
  }
  return Ok(new IrAttr(name, args))
}

/** Reads `"k"` or `"k"="v"`, an attribute only a code generator reads. */
const irParseTextAttr = (s: IrScan): Result<IrAttr, string> => {
  const name = `"${irScanName(s, IrWord.Text).orReturn()}"`
  if (!irScanIs(s, "=")) {
    return Ok(new IrAttr(name, []))
  }
  irScanNext(s)
  if (s.kind !== IrWord.Text) {
    return Err(irScanRefuse(s, `${irScanShow(s)} where a string belongs`))
  }
  const value = s.word
  irScanNext(s)
  return Ok(new IrAttr(name, [value]))
}

/**
 * Reads attributes for as long as there are known ones.
 *
 * @param s the scan, on the first of them
 * @param ofFunction whether they are a function's, and not a value's
 * @returns `Ok` with the attributes, where a group is one named `#` and its
 *   number, or `Err` when one does not carry what it must
 */
export const irParseAttrs = (s: IrScan, ofFunction: boolean): Result<IrAttr[], string> => {
  const attrs: IrAttr[] = []
  for (;;) {
    if (s.kind === IrWord.Text) {
      attrs.push(irParseTextAttr(s).orReturn())
    } else if (ofFunction && s.kind === IrWord.Hash) {
      attrs.push(new IrAttr(`#${irScanNumber(s).orReturn()}`, []))
    } else if (s.kind === IrWord.Word && (ofFunction ? irVocabFunctionAttr(s.word) : irVocabParamAttr(s.word))) {
      const name = s.word
      irScanNext(s)
      attrs.push(irParseAttrArgs(s, name).orReturn())
    } else {
      return Ok(attrs)
    }
  }
}
