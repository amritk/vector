/**
 * `prove/ir/textbody` — a function's body: its blocks, their instructions, and
 * what the debug information says about its variables. An instruction is read
 * to the end of its line, so that no flag, operand or attachment is passed
 * over.
 */

import { irMetaField, irMetaGroups, irMetaNumber, irMetaTuple } from "./textmeta"
import {
  irParseAttrs,
  irParseFlags,
  irParseIsCast,
  irParseParts,
  irParseStartsType,
  irParseType,
  irParseTyped,
  irParseValue,
} from "./textparse"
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
import { irVocabAttach, irVocabIntrinsic, irVocabOp, irVocabPredicate, irVocabPromise } from "./textvocab"
import {
  IrArg,
  IrAttach,
  IrBlock,
  IrBody,
  IrDebug,
  IrFunction,
  IrInst,
  IrModule,
  IrOp,
  IrType,
  IrTypeKind,
  IrValue,
  IrValueKind,
} from "./types"

/** A body being read. */
class IrBodyRead {
  /** The module it is in. */
  m: IrModule
  /** The function it is of. */
  fn: IrFunction
  /** The place in the module's text. */
  s: IrScan
  /** What has been read of it. */
  body: IrBody
  /** The instructions of the block being read. */
  insts: IrInst[]

  constructor(m: IrModule, fn: IrFunction) {
    this.m = m
    this.fn = fn
    this.s = new IrScan(m.path, m.text, fn.bodyAt, fn.line)
    this.body = new IrBody()
    this.insts = []
  }
}

/** Whether an instruction leaves its block. */
const irBodyEnds = (op: IrOp): boolean =>
  op === IrOp.Ret || op === IrOp.Br || op === IrOp.Switch || op === IrOp.Unreachable

/** Whether an operation works on two integers and gives a third. */
const irBodyIsBinary = (op: IrOp): boolean =>
  op === IrOp.Add ||
  op === IrOp.Sub ||
  op === IrOp.Mul ||
  op === IrOp.Udiv ||
  op === IrOp.Sdiv ||
  op === IrOp.Urem ||
  op === IrOp.Srem ||
  op === IrOp.Shl ||
  op === IrOp.Lshr ||
  op === IrOp.Ashr ||
  op === IrOp.And ||
  op === IrOp.Or ||
  op === IrOp.Xor

/**
 * Moves past a comma, and says whether another operand follows it: what does
 * not is an attachment or an alignment, which `irBodyTail` reads.
 */
const irBodyMore = (s: IrScan): boolean => {
  if (!irScanIs(s, ",")) {
    return false
  }
  irScanNext(s)
  return s.kind !== IrWord.Meta && !irScanIsKey(s, "align")
}

/** Reads `, T v` into an instruction's operands. */
const irBodyNext = (s: IrScan, inst: IrInst): Result<boolean, string> => {
  irScanExpect(s, ",").orReturn()
  inst.operands.push(irParseTyped(s).orReturn())
  return Ok(true)
}

/** Reads `label %x` into the blocks an instruction names. */
const irBodyLabel = (s: IrScan, inst: IrInst): Result<boolean, string> => {
  irScanExpectKey(s, "label").orReturn()
  inst.labels.push(irScanName(s, IrWord.Local).orReturn())
  return Ok(true)
}

/** Reads the `, 1, 0` that says which field of an aggregate is meant. */
const irBodyIndexes = (s: IrScan, inst: IrInst): Result<boolean, string> => {
  while (irBodyMore(s)) {
    inst.indexes.push(irScanNumber(s).orReturn())
  }
  return inst.indexes.length > 0 ? Ok(true) : Err(irScanRefuse(s, `\`${String(inst.op)}\` with no index`))
}

/** The type one step into an aggregate, or null when there is no such field. */
const irBodyField = (m: IrModule, outer: IrType, field: i32): IrType | null => {
  let type = outer
  if (outer.kind === IrTypeKind.Named) {
    const at = m.structAt.get(outer.name)
    const index = at !== undefined ? at : -1
    const body: IrType | null = index >= 0 && index < m.structs.length ? m.structs[index].body : null
    if (body === null) {
      return null
    }
    type = body
  }
  if (type.kind === IrTypeKind.Array && toI64(field) < type.count && type.elems.length > 0) {
    return type.elems[0]
  }
  return type.kind === IrTypeKind.Struct && field >= 0 && field < type.elems.length ? type.elems[field] : null
}

/** Reads `extractvalue T v, 1, 0`, whose type is that of the field. */
const irBodyExtract = (c: IrBodyRead, inst: IrInst): Result<boolean, string> => {
  const from = irParseTyped(c.s).orReturn()
  inst.operands.push(from)
  irBodyIndexes(c.s, inst).orReturn()
  let type = from.type
  for (const index of inst.indexes) {
    const field = irBodyField(c.m, type, index)
    if (field === null) {
      return Err(irScanRefuse(c.s, `index ${index} of \`extractvalue\`, which its type does not have`))
    }
    type = field
  }
  inst.type = type
  return Ok(true)
}

/** Reads `icmp slt T a, b`, whose type is one bit for each thing compared. */
const irBodyCompare = (s: IrScan, inst: IrInst): Result<boolean, string> => {
  while (s.kind === IrWord.Word && !irVocabPredicate(s.word)) {
    if (s.word !== "samesign") {
      return Err(irScanRefuse(s, `flag ${irScanShow(s)} on \`icmp\``))
    }
    inst.flags.push(s.word)
    irScanNext(s)
  }
  inst.pred = irScanName(s, IrWord.Word).orReturn()
  const left = irParseTyped(s).orReturn()
  irScanExpect(s, ",").orReturn()
  inst.operands.push(left)
  inst.operands.push(irParseValue(s, left.type).orReturn())
  const bit = new IrType(IrTypeKind.Int)
  bit.bits = 1
  inst.type = bit
  if (left.type.kind === IrTypeKind.Vector) {
    inst.type = new IrType(IrTypeKind.Vector)
    inst.type.count = left.type.count
    inst.type.elems.push(bit)
  }
  return Ok(true)
}

/** Reads `phi T [ v, %from ], …`. */
const irBodyPhi = (s: IrScan, inst: IrInst): Result<boolean, string> => {
  inst.type = irParseType(s).orReturn()
  do {
    irScanExpect(s, "[").orReturn()
    inst.operands.push(irParseValue(s, inst.type).orReturn())
    irScanExpect(s, ",").orReturn()
    inst.labels.push(irScanName(s, IrWord.Local).orReturn())
    irScanExpect(s, "]").orReturn()
  } while (irBodyMore(s))
  return Ok(true)
}

/** Reads `switch T v, label %else [ T 1, label %one … ]`, over several lines. */
const irBodySwitch = (s: IrScan, inst: IrInst): Result<boolean, string> => {
  inst.operands.push(irParseTyped(s).orReturn())
  irScanExpect(s, ",").orReturn()
  irBodyLabel(s, inst).orReturn()
  irScanExpect(s, "[").orReturn()
  for (;;) {
    while (s.kind === IrWord.Line) {
      irScanNext(s)
    }
    if (irScanIs(s, "]")) {
      irScanNext(s)
      return Ok(true)
    }
    inst.operands.push(irParseTyped(s).orReturn())
    irScanExpect(s, ",").orReturn()
    irBodyLabel(s, inst).orReturn()
  }
}

/** Reads `br label %x`, or `br i1 c, label %then, label %else`. */
const irBodyBranch = (s: IrScan, inst: IrInst): Result<boolean, string> => {
  if (irScanIsKey(s, "label")) {
    return irBodyLabel(s, inst)
  }
  inst.operands.push(irParseTyped(s).orReturn())
  irScanExpect(s, ",").orReturn()
  irBodyLabel(s, inst).orReturn()
  irScanExpect(s, ",").orReturn()
  return irBodyLabel(s, inst)
}

/** Reads `getelementptr T, T* p, i64 1, …`. */
const irBodyStep = (s: IrScan, inst: IrInst): Result<boolean, string> => {
  inst.over = irParseType(s).orReturn()
  irBodyNext(s, inst).orReturn()
  while (irBodyMore(s)) {
    inst.operands.push(irParseTyped(s).orReturn())
  }
  for (const operand of inst.operands) {
    if (operand.type.kind === IrTypeKind.Vector) {
      return Err(irScanRefuse(s, "`getelementptr` over a vector"))
    }
  }
  inst.type = new IrType(IrTypeKind.Ptr)
  return Ok(true)
}

/** Reads `ret void` or `ret T v`. */
const irBodyReturn = (s: IrScan, inst: IrInst): Result<boolean, string> => {
  const type = irParseType(s).orReturn()
  if (type.kind !== IrTypeKind.Void) {
    inst.operands.push(irParseValue(s, type).orReturn())
  }
  return Ok(true)
}

/** Reads `alloca T`, with the count when one is written. */
const irBodyAlloca = (s: IrScan, inst: IrInst): Result<boolean, string> => {
  inst.over = irParseType(s).orReturn()
  inst.type = new IrType(IrTypeKind.Ptr)
  if (irBodyMore(s)) {
    inst.operands.push(irParseTyped(s).orReturn())
  }
  return Ok(true)
}

/** Reads what follows an operation that works on two values of one type. */
const irBodyBinary = (s: IrScan, inst: IrInst): Result<boolean, string> => {
  const left = irParseTyped(s).orReturn()
  irScanExpect(s, ",").orReturn()
  inst.operands.push(left)
  inst.operands.push(irParseValue(s, left.type).orReturn())
  inst.type = left.type
  return Ok(true)
}

/** Reads `select i1 c, T a, T b`, or `insertvalue T v, T f, 1`. */
const irBodyPick = (s: IrScan, inst: IrInst): Result<boolean, string> => {
  const first = irParseTyped(s).orReturn()
  inst.type = first.type
  inst.operands.push(first)
  irScanExpect(s, ",").orReturn()
  const second = irParseTyped(s).orReturn()
  inst.operands.push(second)
  if (inst.op === IrOp.Insertvalue) {
    return irBodyIndexes(s, inst)
  }
  inst.type = second.type
  return irBodyNext(s, inst)
}

/** Reads an instruction's operands, by what its operation takes. */
const irBodyOperands = (c: IrBodyRead, inst: IrInst): Result<boolean, string> => {
  const s = c.s
  const op = inst.op
  if (op === IrOp.Icmp) {
    return irBodyCompare(s, inst)
  }
  if (op === IrOp.Br) {
    return irBodyBranch(s, inst)
  }
  inst.flags = irParseFlags(s, op).orReturn()
  if (irBodyIsBinary(op)) {
    return irBodyBinary(s, inst)
  }
  if (irParseIsCast(op)) {
    inst.operands.push(irParseTyped(s).orReturn())
    irScanExpectKey(s, "to").orReturn()
    inst.type = irParseType(s).orReturn()
    return Ok(true)
  }
  switch (op) {
    case IrOp.Select:
    case IrOp.Insertvalue:
      return irBodyPick(s, inst)
    case IrOp.Phi:
      return irBodyPhi(s, inst)
    case IrOp.Alloca:
      return irBodyAlloca(s, inst)
    case IrOp.Getelementptr:
      return irBodyStep(s, inst)
    case IrOp.Extractvalue:
      return irBodyExtract(c, inst)
    case IrOp.Ret:
      return irBodyReturn(s, inst)
    case IrOp.Switch:
      return irBodySwitch(s, inst)
    case IrOp.Load:
      inst.type = irParseType(s).orReturn()
      return irBodyNext(s, inst)
    case IrOp.Store:
      inst.operands.push(irParseTyped(s).orReturn())
      return irBodyNext(s, inst)
    case IrOp.Freeze:
      inst.operands.push(irParseTyped(s).orReturn())
      inst.type = inst.operands.length > 0 ? inst.operands[0].type : inst.type
      return Ok(true)
    default:
      return Ok(true)
  }
}

/** Reads `!name !4`, and the constants of a node that bounds a value. */
const irBodyAttach = (c: IrBodyRead): Result<IrAttach, string> => {
  const s = c.s
  const name = s.word
  if (!irVocabAttach(name)) {
    return Err(irScanRefuse(s, `attachment ${irScanShow(s)}`))
  }
  irScanNext(s)
  if (s.kind !== IrWord.Meta) {
    return Err(irScanRefuse(s, `${irScanShow(s)} where the node of \`!${name}\` belongs`))
  }
  const node = irScanNumber(s).orReturn()
  const args: string[] = irVocabPromise(name) ? irMetaTuple(c.m, node, s.line).orReturn() : []
  return Ok(new IrAttach(name, node, args))
}

/** Reads what ends an instruction: its alignment, its attachments, its line. */
const irBodyTail = (c: IrBodyRead, inst: IrInst): Result<boolean, string> => {
  const s = c.s
  const memory = inst.op === IrOp.Load || inst.op === IrOp.Store || inst.op === IrOp.Alloca
  while (s.kind !== IrWord.Line) {
    if (irScanIs(s, ",")) {
      irScanNext(s)
    }
    if (s.kind === IrWord.Meta) {
      inst.attached.push(irBodyAttach(c).orReturn())
    } else if (memory && irScanIsKey(s, "align")) {
      irScanNext(s)
      inst.align = irScanNumber(s).orReturn()
    } else {
      return Err(irScanRefuse(s, `${irScanShow(s)} at the end of \`${String(inst.op)}\``))
    }
  }
  return Ok(true)
}

/** Reads the variable or its address in a debug statement, when it is a value. */
const irBodyDebugValue = (s: IrScan): Result<IrValue | null, string> => {
  if (s.kind !== IrWord.Meta) {
    return Ok(irParseTyped(s).orReturn())
  }
  // `!DIArgList(…)` or `!{}`: computed from several values, or from none.
  irScanNext(s)
  const close = irScanIs(s, "{") ? "}" : ")"
  irScanNext(s)
  irParseParts(s, close).orReturn()
  const none: IrValue | null = null
  return Ok(none)
}

/** Reads `, !4`, with the `metadata` an intrinsic's argument has before it. */
const irBodyDebugNode = (s: IrScan, call: boolean): Result<i32, string> => {
  irScanExpect(s, ",").orReturn()
  if (call) {
    irScanExpectKey(s, "metadata").orReturn()
  }
  return irScanNumber(s)
}

/**
 * Reads the arguments of a debug intrinsic or of a debug record, from after the
 * `(` to after the `)`.
 */
const irBodyDebug = (c: IrBodyRead, address: boolean, call: boolean): Result<boolean, string> => {
  const s = c.s
  const line = s.line
  if (call) {
    irScanExpectKey(s, "metadata").orReturn()
  }
  const value = irBodyDebugValue(s).orReturn()
  const node = irBodyDebugNode(s, call).orReturn()
  irScanExpect(s, ",").orReturn()
  if (call) {
    irScanExpectKey(s, "metadata").orReturn()
  }
  if (s.kind !== IrWord.Meta || s.word !== "DIExpression") {
    return Err(irScanRefuse(s, `${irScanShow(s)} where \`!DIExpression\` belongs`))
  }
  irScanNext(s)
  irScanExpect(s, "(").orReturn()
  const direct = irParseParts(s, ")").orReturn().length === 0
  if (!call) {
    irBodyDebugNode(s, false).orReturn()
  }
  irScanExpect(s, ")").orReturn()
  const own = irMetaNumber(c.m, node, "scope") === c.fn.subprogram
  const arg = own ? irMetaNumber(c.m, node, "arg") : 0
  const name = irMetaField(c.m, node, "name")
  c.body.debug.push(new IrDebug(address, direct ? value : null, name, arg > 0 ? arg : 0, line))
  return Ok(true)
}

/** Reads a call's arguments, from after the `(` to after the `)`. */
const irBodyArgs = (s: IrScan, inst: IrInst): Result<boolean, string> => {
  while (!irScanIs(s, ")")) {
    if (inst.args.length > 0) {
      irScanExpect(s, ",").orReturn()
    }
    const type = irParseType(s).orReturn()
    const attrs = irParseAttrs(s, false).orReturn()
    inst.args.push(new IrArg(irParseValue(s, type).orReturn(), attrs))
  }
  irScanNext(s)
  return Ok(true)
}

/** Reads a call from its first word; a debug intrinsic's is no instruction. */
const irBodyCall = (c: IrBodyRead, inst: IrInst): Result<boolean, string> => {
  const s = c.s
  if (!irScanIsKey(s, "call")) {
    inst.flags.push(s.word)
    irScanNext(s)
  }
  irScanExpectKey(s, "call").orReturn()
  inst.resultAttrs = irParseAttrs(s, false).orReturn()
  if (!irParseStartsType(s)) {
    return Err(irScanRefuse(s, `${irScanShow(s)} on \`call\``))
  }
  const type = irParseType(s).orReturn()
  const pointer = new IrType(IrTypeKind.Ptr)
  inst.type = type
  if (type.kind === IrTypeKind.Func && type.elems.length > 0) {
    inst.type = type.elems[0]
    pointer.elems.push(type)
  }
  const callee = irParseValue(s, pointer).orReturn()
  inst.callee = callee
  if (callee.kind === IrValueKind.Global && callee.text.startsWith("llvm.")) {
    inst.intrinsic = irVocabIntrinsic(callee.text)
    if (inst.intrinsic === "") {
      return Err(irScanRefuse(s, `intrinsic \`@${callee.text}\``))
    }
  }
  irScanExpect(s, "(").orReturn()
  const debug = inst.intrinsic.startsWith("llvm.dbg.")
  if (debug) {
    irBodyDebug(c, inst.intrinsic === "llvm.dbg.declare", true).orReturn()
  } else {
    irBodyArgs(s, inst).orReturn()
  }
  inst.attrs = irMetaGroups(c.m, irParseAttrs(s, true).orReturn(), s.line).orReturn()
  irBodyTail(c, inst).orReturn()
  if (!debug) {
    c.insts.push(inst)
  }
  return Ok(true)
}

/** Reads one instruction to the end of its line, and says what it was. */
const irBodyInst = (c: IrBodyRead): Result<IrOp, string> => {
  const s = c.s
  const line = s.line
  let name = ""
  if (s.kind === IrWord.Local) {
    name = s.word
    irScanNext(s)
    irScanExpect(s, "=").orReturn()
  }
  const op = irVocabOp(s.kind === IrWord.Word ? s.word : "")
  if (op === IrOp.None) {
    return Err(irScanRefuse(s, `instruction ${irScanShow(s)}`))
  }
  const inst = new IrInst(op, name, new IrType(IrTypeKind.Void), line)
  if (op === IrOp.Call) {
    irBodyCall(c, inst).orReturn()
    return Ok(op)
  }
  irScanNext(s)
  irBodyOperands(c, inst).orReturn()
  irBodyTail(c, inst).orReturn()
  c.insts.push(inst)
  return Ok(op)
}

/** Reads `#dbg_value(…)`, which newer compilers write for the intrinsic. */
const irBodyRecord = (c: IrBodyRead): Result<boolean, string> => {
  const s = c.s
  const address = s.word === "dbg_declare"
  if (!address && s.word !== "dbg_value") {
    return Err(irScanRefuse(s, `debug record ${irScanShow(s)}`))
  }
  irScanNext(s)
  irScanExpect(s, "(").orReturn()
  irBodyDebug(c, address, false).orReturn()
  return s.kind === IrWord.Line ? Ok(true) : Err(irScanRefuse(s, `${irScanShow(s)} after a debug record`))
}

/** Whether a scan is on a block's label, `name:`. */
const irBodyAtLabel = (s: IrScan): boolean => {
  const at = s.at
  const named = s.kind === IrWord.Word || s.kind === IrWord.Text
  return named && at >= 0 && at < s.text.length && s.text.charCodeAt(at) === 58
}

/** The number LLVM gives an entry block that writes no label. */
const irBodyEntry = (fn: IrFunction): string => {
  let n: u32 = 0
  for (const param of fn.params) {
    if (irScanCount(param.name) >= 0) {
      n++
    }
  }
  return `${n}`
}

/** Reads the blocks up to the function's closing brace. */
const irBodyBlocks = (c: IrBodyRead): Result<boolean, string> => {
  const s = c.s
  let label = irBodyEntry(c.fn)
  let line = s.line
  let open = true
  let fresh = true
  irScanNext(s)
  while (!irScanIs(s, "}")) {
    if (s.kind === IrWord.Line) {
      irScanNext(s)
      continue
    }
    if (irBodyAtLabel(s)) {
      if (open && !fresh) {
        return Err(irScanRefuse(s, `block \`${label}\`, which nothing ends before ${irScanShow(s)}`))
      }
      label = s.word
      line = s.line
      open = true
      irScanNext(s)
      irScanNext(s)
    } else if (!open) {
      return Err(irScanRefuse(s, `${irScanShow(s)} after the end of block \`${label}\``))
    } else if (s.kind === IrWord.Hash) {
      irBodyRecord(c).orReturn()
    } else if (irBodyEnds(irBodyInst(c).orReturn())) {
      const block = new IrBlock(label, line)
      block.insts = c.insts
      c.insts = []
      c.body.blocks.push(block)
      open = false
    }
    fresh = false
  }
  return open ? Err(irScanRefuse(s, `block \`${label}\`, which nothing ends`)) : Ok(true)
}

/** Which parameter of a function a value is, or -1. */
const irBodyParam = (fn: IrFunction, value: IrValue): i32 => {
  for (let i = 0; i < fn.params.length; i++) {
    if (value.kind === IrValueKind.Local && fn.params[i].name === value.text) {
      return i
    }
  }
  return -1
}

/** Gives a parameter its name in the source, unless it has one. */
const irBodyName = (c: IrBodyRead, value: IrValue, name: string): void => {
  const at = irBodyParam(c.fn, value)
  if (at >= 0 && at < c.body.params.length && c.body.params[at] === "") {
    c.body.params[at] = name
  }
}

/**
 * Names the parameters: from the debug statements about one itself, then from
 * those about the memory the entry block saves one in, which is where an
 * unoptimised build says its variables are. A boolean is widened by a `zext`
 * before it is saved.
 */
const irBodyNames = (c: IrBodyRead): void => {
  const homes = new Map<string, string>()
  const widened = new Map<string, IrValue>()
  c.body.params = c.fn.params.map((_param) => "")
  for (const debug of c.body.debug) {
    const value = debug.value
    if (value !== null && debug.arg > 0) {
      irBodyName(c, value, debug.name)
      if (debug.address && value.kind === IrValueKind.Local) {
        homes.set(value.text, debug.name)
      }
    }
  }
  if (c.body.blocks.length === 0) {
    return
  }
  for (const inst of c.body.blocks[0].insts) {
    const operands = inst.operands
    if (inst.op === IrOp.Store && operands.length > 1) {
      const value = operands[0]
      const saved = homes.get(operands[1].text)
      const narrow = widened.get(value.text)
      irBodyName(c, narrow !== undefined ? narrow : value, saved !== undefined ? saved : "")
    } else if (inst.op === IrOp.Zext && operands.length > 0) {
      widened.set(inst.name, operands[0])
    } else if ((inst.op === IrOp.Getelementptr || inst.op === IrOp.Bitcast) && operands.length > 0) {
      const inside = homes.get(operands[0].text)
      if (inside !== undefined) {
        homes.set(inst.name, inside)
      }
    }
  }
}

/**
 * Reads a function's body.
 *
 * @param m the module the function is in
 * @param fn one of its functions that is defined
 * @returns `Ok` with the body, or `Err` naming what vector does not know in it
 *   and the line that is on
 */
export const irBodyRead = (m: IrModule, fn: IrFunction): Result<IrBody, string> => {
  if (!fn.defined) {
    return Err(`${m.path}:${fn.line}: UNSUPPORTED function \`@${fn.name}\`, which has no body here`)
  }
  const c = new IrBodyRead(m, fn)
  irBodyBlocks(c).orReturn()
  irBodyNames(c)
  return Ok(c.body)
}
