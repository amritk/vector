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
  irScanEnded,
  irScanEnter,
  irScanExpect,
  irScanExpectKey,
  irScanIs,
  irScanIsKey,
  irScanName,
  irScanNext,
  irScanNumber,
  irScanRefusal,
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
  const depth = s.depth
  irScanEnter(s).orReturn()
  let type = irParseBaseType(s).orReturn()
  while (irScanIs(s, "*") || irScanIs(s, "(")) {
    irScanEnter(s).orReturn()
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
  s.depth = depth
  return Ok(type)
}

/** Whether two types are written the same. */
const irParseSame = (a: IrType, b: IrType): boolean => {
  const plain = a.kind === b.kind && a.bits === b.bits && a.count === b.count && a.name === b.name
  if (!plain || a.packed !== b.packed || a.varargs !== b.varargs || a.elems.length !== b.elems.length) {
    return false
  }
  for (let i = 0; i < a.elems.length && i < b.elems.length; i++) {
    if (!irParseSame(a.elems[i], b.elems[i])) {
      return false
    }
  }
  return true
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

/** Whether a type has the elements of an aggregate written between its brackets. */
const irParseHolds = (type: IrType, kind: IrTypeKind, packed: boolean, elems: IrValue[]): boolean => {
  if (type.kind === IrTypeKind.Named) {
    return kind === IrTypeKind.Struct
  }
  const fields = kind === IrTypeKind.Struct
  const count = fields ? toI64(type.elems.length) : type.count
  if (type.kind !== kind || type.packed !== packed || count !== toI64(elems.length)) {
    return false
  }
  for (let i = 0; i < elems.length; i++) {
    const at = fields ? i : 0
    if (at < 0 || at >= type.elems.length || !irParseSame(elems[i].type, type.elems[at])) {
      return false
    }
  }
  return true
}

/** Reads an aggregate's elements, each with its type, up to `close`. */
const irParseElems = (s: IrScan, type: IrType, close: string, packed: boolean): Result<IrValue, string> => {
  const value = new IrValue(IrValueKind.Aggregate, type, "")
  const line = s.line
  while (!irScanIs(s, close)) {
    if (value.elems.length > 0) {
      irScanExpect(s, ",").orReturn()
    }
    value.elems.push(irParseTyped(s).orReturn())
  }
  let kind = IrTypeKind.Struct
  if (close !== "}") {
    kind = close === "]" ? IrTypeKind.Array : IrTypeKind.Vector
  }
  if (!irParseHolds(type, kind, packed, value.elems)) {
    return Err(irScanRefusal(s.path, line, "constant whose elements are not those of its type"))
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
    const to = irParseType(s).orReturn()
    // A callee's type is a pointer to its function type. `ptr` leaves that out, and
    // so does a call written with only the type it returns.
    const open = to.elems.length === 0 || type.elems.length === 0
    const opaque = open && to.kind === IrTypeKind.Ptr && type.kind === IrTypeKind.Ptr
    if (!opaque && !irParseSame(to, type)) {
      return Err(irScanRefuse(s, `constant \`${String(op)}\` to a type that is not the constant's`))
    }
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

/** Whether a text is digits, decimal or hexadecimal, and at least one. */
const irParseAllOf = (text: string, hex: boolean): boolean => {
  for (let i = 0; i < text.length; i++) {
    const digit = irParseHex(text, i)
    if (digit < 0 || (!hex && digit > 9)) {
      return false
    }
  }
  return text.length > 0
}

/** The decimal digits a word stands for as an integer, or empty. */
const irParseDigits = (word: string): string => {
  if (word === "true") {
    return "1"
  }
  if (word === "false") {
    return "0"
  }
  return irParseAllOf(word.startsWith("-") ? word.substring(1) : word, false) ? word : ""
}

/** Whether a text is a number with a point in it, such as `-1.5e+00`. */
const irParseIsDecimal = (text: string): boolean => {
  const point = text.indexOf(".")
  if (point < 0 || point >= text.length || !irParseAllOf(text.substring(0, point), false)) {
    return false
  }
  const rest = text.substring(point + 1)
  const e = rest.indexOf("e")
  if (e < 0 || e >= rest.length) {
    return rest === "" || irParseAllOf(rest, false)
  }
  const power = rest.substring(e + 1)
  const signed = power.startsWith("+") || power.startsWith("-")
  return (
    (e === 0 || irParseAllOf(rest.substring(0, e), false)) && irParseAllOf(signed ? power.substring(1) : power, false)
  )
}

/**
 * Whether a text is a floating-point constant: a number, its bits after `0x` or
 * `f0x`, or from LLVM 23 an infinity or a NaN by name.
 */
const irParseIsReal = (text: string): boolean => {
  if (text.startsWith("0x") || text.startsWith("f0x")) {
    return irParseAllOf(text.substring(text.startsWith("f") ? 3 : 2), true)
  }
  if (!text.startsWith("+") && !text.startsWith("-")) {
    return irParseIsDecimal(text)
  }
  const size = text.substring(1)
  if (size === "inf" || size === "qnan") {
    return true
  }
  if ((size.startsWith("nan(0x") || size.startsWith("snan(0x")) && size.endsWith(")")) {
    return irParseAllOf(size.substring(size.startsWith("s") ? 7 : 6, size.length - 1), true)
  }
  return irParseIsDecimal(size)
}

/** Reads a floating-point constant, which is kept as it is printed. */
const irParseReal = (s: IrScan, type: IrType): Result<IrValue, string> => {
  const wrong = irScanRefuse(s, `value ${irScanShow(s)}`)
  let text = ""
  // `+inf` and `1.5e+00`: a `+` is no part of a word.
  if (!irScanIs(s, "+")) {
    text = s.word
    irScanNext(s)
  }
  if (irScanIs(s, "+") && (text === "" || text.endsWith("e"))) {
    irScanNext(s)
    text = `${text}+${s.word}`
    irScanNext(s)
  }
  if (text.endsWith("nan") && irScanIs(s, "(")) {
    irScanNext(s)
    text = `${text}(${s.word})`
    irScanNext(s)
    irScanExpect(s, ")").orReturn()
  }
  return irParseIsReal(text) ? Ok(new IrValue(IrValueKind.Real, type, text)) : Err(wrong)
}

/** Whether a type is one whose constants are floating-point numbers. */
const irParseIsFloat = (type: IrType): boolean => type.kind === IrTypeKind.Float || type.kind === IrTypeKind.Double

/** Reads the constant a keyword or a number is. */
const irParseWordValue = (s: IrScan, type: IrType): Result<IrValue, string> => {
  const op = irVocabOp(s.word)
  if (irParseIsExprOp(op)) {
    return irParseExpr(s, type, op)
  }
  const digits = type.kind === IrTypeKind.Int ? irParseDigits(s.word) : ""
  const kind = digits === "" ? irParseKeyValue(s.word) : IrValueKind.Int
  if (kind === IrValueKind.Local) {
    if (irParseIsFloat(type)) {
      return irParseReal(s, type)
    }
    return Err(irScanRefuse(s, `value ${irScanShow(s)}`))
  }
  irScanNext(s)
  return Ok(new IrValue(kind, type, digits))
}

/** Reads a value of a type, with the scan already inside it. */
const irParseInner = (s: IrScan, type: IrType): Result<IrValue, string> => {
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
    const item = type.kind === IrTypeKind.Array && type.elems.length > 0 ? type.elems[0].bits : 0
    if (item !== 8 || type.count !== toI64(value.bytes.length)) {
      return Err(irScanRefuse(s, "constant whose bytes are not those of its type"))
    }
    irScanNext(s)
    return Ok(value)
  }
  if (irScanIs(s, "[")) {
    irScanNext(s)
    return irParseElems(s, type, "]", false)
  }
  if (irScanIs(s, "{")) {
    irScanNext(s)
    return irParseElems(s, type, "}", false)
  }
  if (irScanIs(s, "+") && irParseIsFloat(type)) {
    return irParseReal(s, type)
  }
  if (!irScanIs(s, "<")) {
    return Err(irScanRefuse(s, `value ${irScanShow(s)}`))
  }
  irScanNext(s)
  if (!irScanIs(s, "{")) {
    return irParseElems(s, type, ">", false)
  }
  irScanNext(s)
  const packed = irParseElems(s, type, "}", true).orReturn()
  irScanExpect(s, ">").orReturn()
  return Ok(packed)
}

/**
 * Reads a value whose type is already known.
 *
 * @param s the scan, on the value's first word
 * @param type the value's type
 * @returns `Ok` with the value, or `Err` naming the word that is not one
 */
export const irParseValue = (s: IrScan, type: IrType): Result<IrValue, string> => {
  const depth = s.depth
  irScanEnter(s).orReturn()
  const value = irParseInner(s, type).orReturn()
  s.depth = depth
  return Ok(value)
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
    if (irScanEnded(s)) {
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
    return Ok(new IrAttr(name, [`${irScanNumber(s, IrWord.Word).orReturn()}`]))
  }
  irScanExpect(s, "(").orReturn()
  const line = s.line
  const args = irParseParts(s, ")").orReturn()
  if (!irParseArgsFit(name, args)) {
    return Err(irScanRefusal(s.path, line, `attribute \`${name}(${args.join(", ")})\``))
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
      attrs.push(new IrAttr(`#${irScanNumber(s, IrWord.Hash).orReturn()}`, []))
    } else if (s.kind === IrWord.Word && (ofFunction ? irVocabFunctionAttr(s.word) : irVocabParamAttr(s.word))) {
      const name = s.word
      irScanNext(s)
      attrs.push(irParseAttrArgs(s, name).orReturn())
    } else {
      return Ok(attrs)
    }
  }
}
