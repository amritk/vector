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
  irScanRefusal,
  irScanRefuse,
  irScanShow,
} from "./textscan"
import { irVocabAttach, irVocabFlag, irVocabIntrinsic, irVocabOp, irVocabPredicate, irVocabPromise } from "./textvocab"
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
  IrParam,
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
    inst.indexes.push(irScanNumber(s, IrWord.Word).orReturn())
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

/** Reads what follows an operation that works on two values of one type. */
const irBodyBinary = (s: IrScan, inst: IrInst): Result<boolean, string> => {
  const left = irParseTyped(s).orReturn()
  irScanExpect(s, ",").orReturn()
  inst.operands.push(left)
  inst.operands.push(irParseValue(s, left.type).orReturn())
  inst.type = left.type
  return Ok(true)
}

/** Reads `icmp slt T a, b`, whose type is one bit for each thing compared. */
const irBodyCompare = (s: IrScan, inst: IrInst): Result<boolean, string> => {
  while (s.kind === IrWord.Word && !irVocabPredicate(s.word)) {
    if (!irVocabFlag(inst.op, s.word)) {
      return Err(irScanRefuse(s, `flag ${irScanShow(s)} on \`icmp\``))
    }
    inst.flags.push(s.word)
    irScanNext(s)
  }
  inst.pred = irScanName(s, IrWord.Word).orReturn()
  irBodyBinary(s, inst).orReturn()
  const compared = inst.type
  const bit = new IrType(IrTypeKind.Int)
  bit.bits = 1
  inst.type = bit
  if (compared.kind === IrTypeKind.Vector) {
    inst.type = new IrType(IrTypeKind.Vector)
    inst.type.count = compared.count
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

/** Reads `T v, label %x`: a value, and the block it leads to. */
const irBodyTarget = (s: IrScan, inst: IrInst): Result<boolean, string> => {
  inst.operands.push(irParseTyped(s).orReturn())
  irScanExpect(s, ",").orReturn()
  return irBodyLabel(s, inst)
}

/** Reads `switch T v, label %else [ T 1, label %one … ]`, over several lines. */
const irBodySwitch = (s: IrScan, inst: IrInst): Result<boolean, string> => {
  irBodyTarget(s, inst).orReturn()
  irScanExpect(s, "[").orReturn()
  for (;;) {
    while (s.kind === IrWord.Line) {
      irScanNext(s)
    }
    if (irScanIs(s, "]")) {
      irScanNext(s)
      return Ok(true)
    }
    irBodyTarget(s, inst).orReturn()
  }
}

/** Reads `br label %x`, or `br i1 c, label %then, label %else`. */
const irBodyBranch = (s: IrScan, inst: IrInst): Result<boolean, string> => {
  if (irScanIsKey(s, "label")) {
    return irBodyLabel(s, inst)
  }
  irBodyTarget(s, inst).orReturn()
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
  if (inst.operands.some((operand) => operand.type.kind === IrTypeKind.Vector)) {
    return Err(irScanRefuse(s, "`getelementptr` over a vector"))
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
    case IrOp.Freeze: {
      const value = irParseTyped(s).orReturn()
      inst.operands.push(value)
      inst.type = value.type
      return Ok(true)
    }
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
  const node = irScanNumber(s, IrWord.Meta).orReturn()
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
      inst.align = irScanNumber(s, IrWord.Word).orReturn()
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
  // `!DIArgList(…)`, `!{}` or `!5`: computed from several values, or from none.
  const none: IrValue | null = null
  const node = irScanCount(s.word) >= 0
  irScanNext(s)
  if (node) {
    return Ok(none)
  }
  const close = irScanIs(s, "{") ? "}" : ")"
  irScanNext(s)
  irParseParts(s, close).orReturn()
  return Ok(none)
}

/** Moves past the `metadata` that a debug intrinsic's argument has before it. */
const irBodyDebugWord = (s: IrScan, call: boolean): Result<boolean, string> =>
  call ? irScanExpectKey(s, "metadata") : Ok(true)

/** Reads `, !4`, with the `metadata` an intrinsic's argument has before it. */
const irBodyDebugNode = (s: IrScan, call: boolean): Result<i32, string> => {
  irScanExpect(s, ",").orReturn()
  irBodyDebugWord(s, call).orReturn()
  return irScanNumber(s, IrWord.Meta)
}

/** Moves past the last `count` arguments of a call or a record, and its `)`. */
const irBodySkip = (s: IrScan, count: i32): Result<string, string> => {
  const parts = irParseParts(s, ")").orReturn()
  return parts.length === count && parts.length > 0
    ? Ok(parts[parts.length - 1])
    : Err(irScanRefuse(s, `${parts.length} arguments where ${count} belong`))
}

/** Whether a debug location is in code inlined here, even from the same function. */
const irBodyInlined = (m: IrModule, location: i32): boolean => irMetaNumber(m, location, "inlinedAt") >= 0

/**
 * Reads the arguments of a debug intrinsic or of a debug record, from after the
 * `(` to after the `)`. `what` is the end of its name, such as `value`. A
 * record's location is its last argument; a call's follows it.
 */
const irBodyDebug = (c: IrBodyRead, what: string, call: boolean): Result<boolean, string> => {
  const s = c.s
  if (what === "label") {
    irBodySkip(s, call ? 1 : 2).orReturn()
    return Ok(true)
  }
  const line = s.line
  let inlined = false
  irBodyDebugWord(s, call).orReturn()
  const value = irBodyDebugValue(s).orReturn()
  const node = irBodyDebugNode(s, call).orReturn()
  irScanExpect(s, ",").orReturn()
  irBodyDebugWord(s, call).orReturn()
  if (s.kind !== IrWord.Meta || s.word !== "DIExpression") {
    return Err(irScanRefuse(s, `${irScanShow(s)} where \`!DIExpression\` belongs`))
  }
  irScanNext(s)
  irScanExpect(s, "(").orReturn()
  const steps = irParseParts(s, ")").orReturn()
  const part = steps.length === 3 && steps[0] === "DW_OP_LLVM_fragment"
  if (what === "assign") {
    // The store that made the assignment: its id, its address and their line.
    irScanExpect(s, ",").orReturn()
    const last = irBodySkip(s, call ? 3 : 4).orReturn()
    inlined = irBodyInlined(c.m, toI32(irScanCount(last.substring(1))))
  } else {
    if (!call) {
      inlined = irBodyInlined(c.m, irBodyDebugNode(s, false).orReturn())
    }
    irScanExpect(s, ")").orReturn()
  }
  const own = !inlined && irMetaNumber(c.m, node, "scope") === c.fn.subprogram
  const arg = own ? irMetaNumber(c.m, node, "arg") : 0
  const direct = steps.length === 0 || part
  const name = irMetaField(c.m, node, "name")
  const debug = new IrDebug(what === "declare", direct ? value : null, name, Math.max(arg, 0), line)
  debug.part = part
  c.body.debug.push(debug)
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

/** Reads a call from its first word; one that only describes the code is no instruction. */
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
  const before = c.body.debug.length
  // Says where a promise not to alias starts, and vector reads no such promise.
  const scope = inst.intrinsic === "llvm.experimental.noalias.scope.decl"
  if (debug) {
    irBodyDebug(c, inst.intrinsic.substring(9), true).orReturn()
  } else if (scope) {
    irBodySkip(s, 1).orReturn()
  } else {
    irBodyArgs(s, inst).orReturn()
  }
  inst.attrs = irMetaGroups(c.m, irParseAttrs(s, true).orReturn(), s.line).orReturn()
  irBodyTail(c, inst).orReturn()
  if (inst.attached.some((attach) => attach.name === "dbg" && irBodyInlined(c.m, attach.node))) {
    for (let i = before; i < c.body.debug.length; i++) {
      c.body.debug[i].arg = 0
    }
  }
  if (!debug && !scope) {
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
  const what = s.word.startsWith("dbg_") ? s.word.substring(4) : ""
  if (what !== "declare" && what !== "value" && what !== "assign" && what !== "label") {
    return Err(irScanRefuse(s, `debug record ${irScanShow(s)}`))
  }
  irScanNext(s)
  irScanExpect(s, "(").orReturn()
  irBodyDebug(c, what, false).orReturn()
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

/** What memory or a value holds: a variable, or only a part of it. */
class IrBodyHome {
  debug: IrDebug
  part: boolean

  constructor(debug: IrDebug, part: boolean) {
    this.debug = debug
    this.part = part
  }
}

/** A variable of the source that a parameter of the function held once. */
class IrBodyClaim {
  param: i32
  home: IrBodyHome

  constructor(param: i32, home: IrBodyHome) {
    this.param = param
    this.home = home
  }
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

/**
 * Notes that a value holds a variable, when both are parameters. Which of them
 * names the parameter is for `irBodyNames`, which knows their order.
 */
const irBodyClaim = (c: IrBodyRead, claims: IrBodyClaim[], value: IrValue, home: IrBodyHome): void => {
  const param = irBodyParam(c.fn, value)
  if (param >= 0) {
    claims.push(new IrBodyClaim(param, home))
  }
}

/**
 * Gathers what the debug statements say about the parameters themselves, and
 * about the memory the entry block saves one in, which is where an unoptimised
 * build says its variables are. A boolean is widened by a `zext` before it is
 * saved.
 */
const irBodyClaims = (c: IrBodyRead): IrBodyClaim[] => {
  const claims: IrBodyClaim[] = []
  const homes = new Map<string, IrBodyHome>()
  const widened = new Map<string, IrValue>()
  for (const debug of c.body.debug) {
    const value = debug.value
    if (value !== null && debug.arg > 0) {
      const home = new IrBodyHome(debug, debug.part)
      irBodyClaim(c, claims, value, home)
      if (debug.address && value.kind === IrValueKind.Local) {
        homes.set(value.text, home)
      }
    }
  }
  const entry: IrInst[] = c.body.blocks.length > 0 ? c.body.blocks[0].insts : []
  for (const inst of entry) {
    const operands = inst.operands
    const first = operands.length > 0 && operands[0].kind === IrValueKind.Local ? operands[0].text : ""
    if (inst.op === IrOp.Store && operands.length > 1 && operands[1].kind === IrValueKind.Local) {
      const value = operands[0]
      const home = homes.get(operands[1].text)
      const narrow = widened.get(first)
      if (home !== undefined) {
        irBodyClaim(c, claims, narrow !== undefined ? narrow : value, home)
      }
    } else if (inst.op === IrOp.Zext && operands.length > 0) {
      widened.set(inst.name, operands[0])
    } else if (inst.op === IrOp.Getelementptr || inst.op === IrOp.Bitcast) {
      const inside = homes.get(first)
      if (inside !== undefined) {
        homes.set(inst.name, new IrBodyHome(inside.debug, inside.part || inst.op === IrOp.Getelementptr))
      }
    }
  }
  return claims
}

/** Whether a parameter is where the caller wants the result, which no source names. */
const irBodyResult = (param: IrParam): boolean => param.attrs.some((attr) => attr.name === "sret")

/**
 * Whether a type of the source is always passed as at least one parameter: a
 * number, an enumeration or a pointer, under any names and qualifiers. A struct
 * may be passed as none, when it is empty.
 */
const irBodyPassed = (m: IrModule, type: i32): boolean => {
  let node = type
  let tag = irMetaField(m, node, "tag")
  for (let depth = 0; depth < 64 && irBodyRenames(tag); depth++) {
    node = irMetaNumber(m, node, "baseType")
    tag = irMetaField(m, node, "tag")
  }
  const scalar = tag === "" || tag === "DW_TAG_pointer_type" || tag === "DW_TAG_enumeration_type"
  return scalar && irMetaNumber(m, node, "size") > 0
}

/** Whether a tag is of a type that is passed as the one it is based on. */
const irBodyRenames = (tag: string): boolean =>
  tag === "DW_TAG_typedef" ||
  tag === "DW_TAG_const_type" ||
  tag === "DW_TAG_volatile_type" ||
  tag === "DW_TAG_restrict_type" ||
  tag === "DW_TAG_atomic_type"

/**
 * Whether each parameter is one of the source's, in the same place. It is when
 * there are as many of both and no type of the source can be passed as none,
 * since then none is passed as two either.
 */
const irBodyMatches = (m: IrModule, fn: IrFunction): boolean => {
  const list = irMetaNumber(m, irMetaNumber(m, fn.subprogram, "type"), "types")
  const types = irMetaTuple(m, list, fn.line)
  if (types.isErr()) {
    return false
  }
  // The first is what the function returns. `irMetaTuple` refuses an empty list.
  const all = types.value
  const params = 1 <= all.length ? all.slice(1) : all
  return (
    params.length === fn.params.filter((param) => !irBodyResult(param)).length &&
    params.every((type) => irBodyPassed(m, toI32(irScanCount(type.substring(1)))))
  )
}

/** Names each parameter as the source's in its place, where a claim says so. */
const irBodyPlaced = (fn: IrFunction, claims: IrBodyClaim[]): string[] => {
  const names: string[] = []
  let place = 0
  for (let i = 0; i < fn.params.length; i++) {
    let name = ""
    if (!irBodyResult(fn.params[i])) {
      place += 1
      for (const claim of claims) {
        if (claim.param === i && claim.home.debug.arg === place) {
          name = claim.home.debug.name
        }
      }
    }
    names.push(name)
  }
  return names
}

/**
 * Names the parameters of an unoptimised function in the order of the source:
 * each is the next one there, or a further part of the one before it. Where
 * both fit, or neither does, the order is lost, and neither that one nor any
 * after it has a name. Only where a variable lives is asked, never what value
 * it has, because a variable may be given another's value.
 */
const irBodyOrdered = (fn: IrFunction, claims: IrBodyClaim[]): string[] => {
  const names: string[] = []
  let last: u64 = 0
  let lost = false
  for (let i = 0; i < fn.params.length; i++) {
    if (lost || irBodyResult(fn.params[i])) {
      names.push("")
      continue
    }
    let next = ""
    let again = ""
    for (const claim of claims) {
      const debug = claim.home.debug
      const arg = toU64(debug.arg)
      if (claim.param !== i || !debug.address) {
        continue
      }
      if (arg === last + 1) {
        next = debug.name
      } else if (arg === last && claim.home.part) {
        again = debug.name
      }
    }
    lost = (next === "") === (again === "")
    names.push(lost ? "" : `${next}${again}`)
    if (again === "") {
      last += 1
    }
  }
  return names
}

/**
 * Names the parameters. Optimising drops debug statements and puts one
 * parameter's name on another that has its value, so what is left cannot show
 * that a struct was passed as two parameters. An optimised function has names
 * only where its type shows that each parameter is one of the source's, and
 * none when it is local, because LLVM may remove and add a local function's
 * parameters while its type stays what the source says.
 *
 * Passes picked by hand can do that to unoptimised output too, and its unit
 * still says it is not optimised. The pass that removes parameters marks the
 * function's type `DW_CC_nocall`, and a function so marked has no names.
 */
const irBodyNames = (c: IrBodyRead): void => {
  const fn = c.fn
  const type = irMetaNumber(c.m, fn.subprogram, "type")
  const claims: IrBodyClaim[] = irMetaField(c.m, type, "cc") === "DW_CC_nocall" ? [] : irBodyClaims(c)
  const unit = irMetaNumber(c.m, fn.subprogram, "unit")
  const optimised = irMetaField(c.m, unit, "isOptimized") !== "false"
  const local = fn.linkage === "internal" || fn.linkage === "private"
  if (irBodyMatches(c.m, fn) && !(optimised && local)) {
    c.body.params = irBodyPlaced(fn, claims)
  } else {
    c.body.params = irBodyOrdered(fn, optimised ? [] : claims)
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
    return Err(irScanRefusal(m.path, fn.line, `function \`@${fn.name}\`, which has no body here`))
  }
  const c = new IrBodyRead(m, fn)
  irBodyBlocks(c).orReturn()
  irBodyNames(c)
  return Ok(c.body)
}
