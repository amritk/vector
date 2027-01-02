// Runs a function's body on every input at once. Blocks are taken in an order
// where each comes after the ways into it, a loop is run turn by turn until no
// input takes another or the cap is reached, and a call runs the body of what
// it calls in place.
import { proveAsk } from "../ask"
import { PROVE_MAX_TURNS, ProvePanic } from "../smt"
import { irModelCalled } from "./modelcallee"
import { IrModelCfg, irModelShape } from "./modelcfg"
import {
  IR_MODEL_MAX_DEFS,
  IrModelCtx,
  IrModelKind,
  IrModelVal,
  irModelFault,
  irModelNot,
  irModelRefusal,
  irModelSplit,
} from "./modelctx"
import { IrModelEdge, irModelMeet } from "./modeledge"
import { irModelMath } from "./modelmath"
import { irModelCopy, irModelFill, irModelLife } from "./modelmemory"
import {
  irModelArgument,
  irModelAttached,
  irModelConfine,
  irModelNoReturn,
  irModelResult,
  irModelReturned,
} from "./modelpromise"
import { IrModelFrame, irModelKeep, irModelOperand, irModelStep } from "./modelstep"
import { irModelEnter, irModelLeave } from "./modeltag"
import { irModelCmp, irModelCond } from "./modelterm"
import { irModelDefined, irModelVoid } from "./modelvalue"
import { irBodyRead } from "./textbody"
import { irScanCount } from "./textscan"
import { IrAttr, IrBody, IrFunction, IrInst, IrModule, IrOp, IrType, IrTypeKind, IrValueKind } from "./types"

/** The most instructions that are run, over every turn and call. */
const IR_MODEL_MAX_STEPS: i32 = 1000000

/** A body that has been read, and its shape. */
class IrModelReady {
  /** The body. */
  body: IrBody
  /** Its shape. */
  cfg: IrModelCfg
  /** The variables that a `llvm.lifetime.start` brings to life. */
  late: string[]

  constructor(body: IrBody, cfg: IrModelCfg, late: string[]) {
    this.body = body
    this.cfg = cfg
    this.late = late
  }
}

/** The bodies read so far, and the calls that are running. */
export class IrModelRun {
  /** Each body read, in the order it was first called. */
  ready: IrModelReady[]
  /** Where a function's body is in `ready`, by its module's path and its name. */
  at: Map<string, i32>
  /** The functions that are running, outermost first. */
  stack: string[]

  /** Makes a run with nothing read. */
  constructor() {
    this.ready = []
    this.at = new Map<string, i32>()
    this.stack = []
  }
}

/** Reads a function's body, once. */
const irModelReadyFor = (
  c: IrModelCtx,
  run: IrModelRun,
  m: IrModule,
  fn: IrFunction,
  key: string,
): Result<IrModelReady, string> => {
  const old = run.at.get(key) ?? -1
  if (old >= 0 && old < run.ready.length) {
    return Ok(run.ready[old])
  }
  const body = irBodyRead(m, fn).orReturn()
  const params: string[] = []
  for (const p of fn.params) {
    params.push(p.name)
  }
  const late: string[] = []
  for (const b of body.blocks) {
    for (const i of b.insts) {
      if (i.intrinsic === "llvm.lifetime.start" && i.args.length > 0) {
        late.push(i.args[i.args.length - 1].value.text)
      }
    }
  }
  const made = new IrModelReady(body, irModelShape(body, params, c.path).orReturn(), late)
  run.at.set(key, run.ready.length)
  run.ready.push(made)
  return Ok(made)
}

/** Takes the way from the running block to another one, when `live`. */
const irModelGo = (c: IrModelCtx, f: IrModelFrame, to: i32, live: string): Result<boolean, string> => {
  if (live === "false") {
    return Ok(false)
  }
  const blocks = f.body.blocks
  if (
    to < 0 ||
    to >= blocks.length ||
    to >= f.pending.length ||
    to >= f.cfg.needs.length ||
    f.at < 0 ||
    f.at >= blocks.length
  ) {
    return Err(irModelRefusal(c, "a jump to no block"))
  }
  const from = blocks[f.at].label
  const target = blocks[to]
  const edges = f.pending[to]
  const vals: IrModelVal[] = []
  for (const slot of f.cfg.needs[to]) {
    vals.push(slot >= 0 && slot < f.vals.length ? f.vals[slot] : irModelVoid())
  }
  // Every phi reads what its operand is now, so two that swap values do swap.
  const before = c.live
  c.live = live
  for (const phi of target.insts) {
    if (phi.op !== IrOp.Phi) {
      break
    }
    const at = phi.labels.indexOf(from)
    if (at < 0 || at >= phi.operands.length) {
      return Err(irModelRefusal(c, `%${phi.name}, a phi with no value for the block %${from}`))
    }
    vals.push(irModelOperand(c, f, phi.operands[at]).orReturn())
  }
  c.live = before
  edges.push(new IrModelEdge(live, c.mem.slice(0, c.mem.length), vals))
  return Ok(true)
}

/** Ends a block: takes every way out of it. */
const irModelEnd = (c: IrModelCtx, f: IrModelFrame, inst: IrInst): Result<boolean, string> => {
  irModelAttached(c, f.m, inst.op, inst.attached, null, null).orReturn()
  const next: i32[] = f.at >= 0 && f.at < f.cfg.next.length ? f.cfg.next[f.at] : []
  if (inst.op === IrOp.Ret) {
    const vals: IrModelVal[] = []
    vals.push(inst.operands.length > 0 ? irModelOperand(c, f, inst.operands[0]).orReturn() : irModelVoid())
    f.returns.push(new IrModelEdge(c.live, c.mem.slice(0, c.mem.length), vals))
  } else if (inst.op === IrOp.Unreachable) {
    irModelFault(c, "true", "code marked unreachable")
  } else if (inst.op === IrOp.Br && next.length === 1) {
    irModelGo(c, f, next[0], c.live).orReturn()
  } else if (inst.op === IrOp.Br && next.length === 2 && inst.operands.length === 1) {
    const cond = irModelOperand(c, f, inst.operands[0]).orReturn()
    irModelDefined(c, cond, "a branch on a value")
    const sides = irModelSplit(c, c.live, irModelCond(c, cond.bits))
    for (let i = 0; i < sides.length && i < next.length; i++) {
      irModelGo(c, f, next[i], sides[i]).orReturn()
    }
  } else if (inst.op === IrOp.Switch && next.length > 0 && next.length === inst.operands.length) {
    const val = irModelOperand(c, f, inst.operands[0]).orReturn()
    irModelDefined(c, val, "a switch on a value")
    let rest = c.live
    for (let i = 1; i < next.length && i < inst.operands.length; i++) {
      const arm = irModelOperand(c, f, inst.operands[i]).orReturn()
      const sides = irModelSplit(c, rest, irModelCmp(c, "=", val.bits, arm.bits))
      if (sides.length === 2) {
        irModelGo(c, f, next[i], sides[0]).orReturn()
        rest = sides[1]
      }
    }
    irModelGo(c, f, next[0], rest).orReturn()
  } else {
    return Err(irModelRefusal(c, `a ${String(inst.op)} of this shape`))
  }
  return Ok(true)
}

/** Runs one block, when some input reaches it. */
const irModelBlock = (c: IrModelCtx, run: IrModelRun, f: IrModelFrame, b: i32): Result<boolean, string> => {
  if (b < 0 || b >= f.pending.length || b >= f.body.blocks.length || b >= f.cfg.needs.length) {
    return Ok(false)
  }
  const block = f.body.blocks[b]
  const needs = f.cfg.needs[b]
  const edges = f.pending[b]
  const none: IrModelEdge[] = []
  f.pending[b] = none
  c.line = block.line
  const into = irModelMeet(c, edges).orReturn()
  c.live = into.live
  if (c.live === "false") {
    return Ok(false)
  }
  f.at = b
  c.mem = into.mem.slice(0, into.mem.length)
  for (let i = 0; i < needs.length && i < into.vals.length; i++) {
    const slot = needs[i]
    if (slot >= 0 && slot < f.vals.length) {
      f.vals[slot] = into.vals[i]
    }
  }
  let phi = needs.length
  for (const inst of block.insts) {
    c.line = inst.line
    c.steps = toI32(toU32(c.steps) + 1)
    if (c.steps > IR_MODEL_MAX_STEPS || c.defs.length > IR_MODEL_MAX_DEFS) {
      return Err(irModelRefusal(c, "a function that takes too many steps to follow"))
    }
    if (inst.op === IrOp.Phi) {
      if (phi >= 0 && phi < into.vals.length) {
        const val = into.vals[phi]
        irModelKeep(f, inst.name, val)
        irModelAttached(c, f.m, inst.op, inst.attached, val, null).orReturn()
      }
      phi = toI32(toU32(phi) + 1)
    } else if (inst.op === IrOp.Br || inst.op === IrOp.Switch || inst.op === IrOp.Ret || inst.op === IrOp.Unreachable) {
      irModelEnd(c, f, inst).orReturn()
    } else if (inst.op === IrOp.Call) {
      irModelCall(c, run, f, inst).orReturn()
    } else {
      irModelStep(c, f, inst).orReturn()
    }
    if (c.live === "false") {
      return Ok(true)
    }
  }
  return Ok(true)
}

/** Says whether some input may make a term true, which it may when z3 does not answer. */
const irModelMayHold = (c: IrModelCtx, term: string): boolean => {
  const script = `(set-option :timeout 1000)\n${c.defs.join("\n")}\n(assert ${term})\n(echo "@@Q0")\n(check-sat)\n`
  const run = proveAsk(script, 1)
  if (run.isErr()) {
    return true
  }
  const answers = run.value.answers
  return answers.length === 0 || answers[0].result !== "unsat"
}

/** Runs a loop turn by turn, and leaves what goes out of it waiting. */
const irModelTurns = (
  c: IrModelCtx,
  run: IrModelRun,
  f: IrModelFrame,
  loop: i32,
  header: i32,
): Result<boolean, string> => {
  let turn = 0
  let probe = 1
  let start = ""
  while (header >= 0 && header < f.pending.length && header < f.body.blocks.length) {
    c.line = f.body.blocks[header].line
    const edges = f.pending[header]
    const back = irModelMeet(c, edges).orReturn()
    const waiting: IrModelEdge[] = []
    f.pending[header] = waiting
    if (back.live === "false") {
      return Ok(true)
    }
    if (turn === 0) {
      start = back.live
    }
    let over = turn > PROVE_MAX_TURNS
    if (turn === probe && !over) {
      probe = toI32(toU32(probe) * 2)
      over = back.live !== start && !irModelMayHold(c, back.live)
    }
    if (over) {
      c.overruns.push(new ProvePanic(back.live, "the loop", `${c.path}:${c.line}`))
      return Ok(true)
    }
    waiting.push(back)
    irModelRegion(c, run, f, loop).orReturn()
    turn = toI32(toU32(turn) + 1)
  }
  return Ok(true)
}

/** Runs the blocks of a loop, or of the body outside any with -1, each inner loop as one. */
const irModelRegion = (c: IrModelCtx, run: IrModelRun, f: IrModelFrame, region: i32): Result<boolean, string> => {
  for (const b of f.cfg.order) {
    const own = b >= 0 && b < f.cfg.owner.length ? f.cfg.owner[b] : -1
    if (own === region) {
      irModelBlock(c, run, f, b).orReturn()
    } else if (own >= 0 && own < f.cfg.loops.length) {
      const loop = f.cfg.loops[own]
      if (loop.header === b && loop.parent === region) {
        irModelTurns(c, run, f, own, b).orReturn()
      }
    }
  }
  return Ok(true)
}

/**
 * Runs a function's body on arguments whose promises have been checked.
 *
 * @param c the evaluation; `live` says afterwards when the function returned
 * @param run the bodies read and the calls running
 * @param m the module the function is in
 * @param fn the function, which has a body
 * @param args its arguments
 * @returns what it returns, void when it returns nothing or never returns
 */
export const irModelBody = (
  c: IrModelCtx,
  run: IrModelRun,
  m: IrModule,
  fn: IrFunction,
  args: IrModelVal[],
): Result<IrModelVal, string> => {
  const key = `${m.path}\n${fn.name}`
  if (run.stack.indexOf(key) >= 0) {
    return Err(irModelRefusal(c, `a call of @${fn.name}, which calls itself`))
  }
  const path = c.path
  const line = c.line
  const base = c.mem.length
  c.path = m.path
  c.line = fn.line
  const ready = irModelReadyFor(c, run, m, fn, key).orReturn()
  const f = new IrModelFrame(m, fn, ready.body, ready.cfg, ready.late)
  for (let i = 0; i < fn.params.length && i < args.length; i++) {
    irModelKeep(f, fn.params[i].name, args[i])
  }
  f.at = 0
  irModelGo(c, f, 0, c.live).orReturn()
  run.stack.push(key)
  irModelRegion(c, run, f, -1).orReturn()
  run.stack.pop()
  // What the function's own variables held ends with it.
  const ends: IrModelEdge[] = []
  for (const e of f.returns) {
    ends.push(new IrModelEdge(e.live, e.mem.slice(0, base), e.vals))
  }
  const end = irModelMeet(c, ends).orReturn()
  c.live = end.live
  c.mem = ends.length > 0 ? end.mem : c.mem.slice(0, base)
  c.path = path
  c.line = line
  return Ok(end.vals.length > 0 ? end.vals[0] : irModelVoid())
}

/** Several lists of attributes as one that says each thing once. */
const irModelAttrs = (lists: IrAttr[][]): IrAttr[] => {
  const all: IrAttr[] = []
  for (const list of lists) {
    for (const a of list) {
      if (!all.some((b: IrAttr): boolean => b.name === a.name && b.args.join(",") === a.args.join(","))) {
        all.push(a)
      }
    }
  }
  return all
}

/** Says whether two types are the same to a call from one module to another. */
const irModelSameType = (a: IrType, b: IrType, one: boolean): boolean => {
  if (a.kind !== b.kind || a.bits !== b.bits || a.count !== b.count || a.packed !== b.packed) {
    return false
  }
  if (a.kind === IrTypeKind.Ptr) {
    return true
  }
  if (a.kind === IrTypeKind.Named) {
    return one && a.name === b.name
  }
  if (a.elems.length !== b.elems.length) {
    return false
  }
  for (let i = 0; i < a.elems.length && i < b.elems.length; i++) {
    if (!irModelSameType(a.elems[i], b.elems[i], one)) {
      return false
    }
  }
  return true
}

/** Ends the program with a panic, which a function that promised to return or not to unwind may not reach. */
const irModelPanicked = (c: IrModelCtx, what: string, unwinds: boolean): void => {
  for (const s of c.scopes) {
    if (s.willreturn) {
      irModelFault(c, "true", `${what} in a function promised to return`)
    }
    if (s.nounwind && unwinds) {
      irModelFault(c, "true", `${what} in a function promised not to unwind`)
    }
  }
  c.panics.push(new ProvePanic(c.live, what, `${c.path}:${c.line}`))
  c.live = "false"
}

/** The alignment an argument of a copy or fill is promised to have. */
const irModelPromisedAlign = (attrs: IrAttr[]): u64 => {
  let align: u64 = 1
  for (const a of attrs) {
    if (a.name === "align" && a.args.length > 0) {
      const n = toU64(irScanCount(a.args[0]))
      if (n > align) {
        align = n
      }
    }
  }
  return align
}

/** Says whether a name is that of one of a body's own variables. */
const irModelIsAlloca = (body: IrBody, name: string): boolean => {
  for (const b of body.blocks) {
    for (const i of b.insts) {
      if (i.op === IrOp.Alloca && i.name === name) {
        return true
      }
    }
  }
  return false
}

/** Runs an intrinsic that is about memory, or ends the program, or says what holds; false when it is none of those. */
const irModelActed = (c: IrModelCtx, f: IrModelFrame, inst: IrInst, args: IrModelVal[]): Result<boolean, string> => {
  const name = inst.intrinsic
  if (name === "llvm.trap") {
    irModelPanicked(c, "a call of @llvm.trap", false)
    return Ok(true)
  }
  if (name === "llvm.assume" && args.length === 1) {
    irModelDefined(c, args[0], "an assumption of a value")
    irModelFault(c, irModelNot(c, irModelCond(c, args[0].bits)), "an assumption that does not hold")
    return Ok(true)
  }
  if (name === "llvm.lifetime.start" || name === "llvm.lifetime.end") {
    const last = args.length - 1
    if (last >= 0 && last < args.length && last < inst.args.length) {
      const places = args[last].places
      const ptr = inst.args[last].value
      if (ptr.kind === IrValueKind.Local && irModelIsAlloca(f.body, ptr.text) && places.length === 1) {
        irModelLife(c, places[0].object, name === "llvm.lifetime.end")
        return Ok(true)
      }
    }
    return Err(irModelRefusal(c, `${name} of anything but a variable`))
  }
  const copies = name === "llvm.memcpy" || name === "llvm.memmove"
  if ((copies || name === "llvm.memset") && args.length === 4 && inst.args.length === 4) {
    if (!args[3].bits.known || args[3].bits.num !== 0) {
      return Err(irModelRefusal(c, `a volatile ${name}`))
    }
    irModelDefined(c, args[2], `the length of a ${name}`)
    const align = irModelPromisedAlign(inst.args[0].attrs)
    if (copies) {
      const from = irModelPromisedAlign(inst.args[1].attrs)
      return irModelCopy(c, args[0], align, args[1], from, args[2].bits, name === "llvm.memcpy")
    }
    return irModelFill(c, args[0], align, args[1], args[2].bits)
  }
  return Ok(false)
}

/** Runs a call of an intrinsic. */
const irModelIntrinsic = (
  c: IrModelCtx,
  f: IrModelFrame,
  inst: IrInst,
  args: IrModelVal[],
): Result<IrModelVal, string> => {
  const callee = inst.callee
  const own = callee === null ? -1 : (f.m.functionAt.get(callee.text) ?? -1)
  const scope = irModelEnter(c)
  const given: IrModelVal[] = []
  for (let i = 0; i < args.length && i < inst.args.length; i++) {
    const what = `argument ${toI32(toU32(i) + 1)} of ${inst.intrinsic}`
    given.push(irModelArgument(c, f.m, args[i], inst.args[i].attrs, what, scope).orReturn())
  }
  let result = irModelVoid()
  if (!irModelActed(c, f, inst, given).orReturn()) {
    const bits = inst.type.kind === IrTypeKind.Int ? inst.type.bits : 0
    const made = irModelMath(c, inst.intrinsic, given, bits).orReturn().val
    if (made === null) {
      return Err(irModelRefusal(c, `a call of @${inst.intrinsic} with these operands`))
    }
    const lists: IrAttr[][] = [inst.resultAttrs]
    if (own >= 0 && own < f.m.functions.length) {
      lists.push(f.m.functions[own].resultAttrs)
    }
    irModelResult(c, made, irModelAttrs(lists), `the result of ${inst.intrinsic}`).orReturn()
    result = made
  }
  irModelLeave(c, scope, result).orReturn()
  return Ok(result)
}

/** Runs a call of a function that is not an intrinsic. */
const irModelFunctionCall = (
  c: IrModelCtx,
  run: IrModelRun,
  f: IrModelFrame,
  inst: IrInst,
  args: IrModelVal[],
): Result<IrModelVal, string> => {
  const to = irModelCalled(c, f.m, inst).orReturn()
  const fn = to.fn
  const what = `@${fn.name}`
  const one = to.m.path === f.m.path
  let fits =
    args.length === fn.params.length &&
    args.length === to.declared.params.length &&
    irModelSameType(inst.type, fn.returns, one)
  for (let i = 0; i < inst.args.length && i < fn.params.length; i++) {
    fits = fits && irModelSameType(inst.args[i].value.type, fn.params[i].type, one)
  }
  if (!fits) {
    return Err(irModelRefusal(c, `a call of ${what} whose arguments do not fit it`))
  }
  const caller = c.scopes.length > 0 ? c.scopes[c.scopes.length - 1].first : 0
  const scope = irModelEnter(c)
  if (inst.flags.indexOf("tail") >= 0 || inst.flags.indexOf("musttail") >= 0) {
    scope.tail = caller
  }
  const says = irModelAttrs([fn.attrs, to.declared.attrs, inst.attrs])
  irModelConfine(c, scope, says).orReturn()
  const given: IrModelVal[] = []
  for (
    let i = 0;
    i < args.length && i < inst.args.length && i < fn.params.length && i < to.declared.params.length;
    i++
  ) {
    const attrs = irModelAttrs([inst.args[i].attrs, to.declared.params[i].attrs, fn.params[i].attrs])
    given.push(irModelArgument(c, f.m, args[i], attrs, `argument ${toI32(toU32(i) + 1)} of ${what}`, scope).orReturn())
  }
  if (to.panics) {
    irModelPanicked(c, `a call of ${what}`, to.unwinds)
    irModelLeave(c, scope, irModelVoid()).orReturn()
    return Ok(irModelVoid())
  }
  const result = irModelBody(c, run, to.m, fn, given).orReturn()
  if (c.live !== "false") {
    if (irModelNoReturn(says)) {
      irModelFault(c, "true", `a return from ${what}, which is marked noreturn`)
    }
    const attrs = irModelAttrs([inst.resultAttrs, to.declared.resultAttrs, fn.resultAttrs])
    irModelResult(c, result, attrs, `the result of ${what}`).orReturn()
    for (
      let i = 0;
      i < given.length && i < inst.args.length && i < fn.params.length && i < to.declared.params.length;
      i++
    ) {
      const all = irModelAttrs([inst.args[i].attrs, to.declared.params[i].attrs, fn.params[i].attrs])
      if (all.some((a: IrAttr): boolean => a.name === "returned")) {
        irModelReturned(c, given[i], result, `the result of ${what}`).orReturn()
      }
    }
  }
  irModelLeave(c, scope, result).orReturn()
  return Ok(result)
}

/** Runs a call. */
const irModelCall = (c: IrModelCtx, run: IrModelRun, f: IrModelFrame, inst: IrInst): Result<boolean, string> => {
  const args: IrModelVal[] = []
  for (const a of inst.args) {
    args.push(irModelOperand(c, f, a.value).orReturn())
  }
  const val =
    inst.intrinsic === ""
      ? irModelFunctionCall(c, run, f, inst, args).orReturn()
      : irModelIntrinsic(c, f, inst, args).orReturn()
  if (c.live === "false") {
    return Ok(false)
  }
  const made: IrModelVal | null = val.kind === IrModelKind.Void ? null : val
  if (made !== null) {
    irModelKeep(f, inst.name, made)
  }
  return irModelAttached(c, f.m, inst.op, inst.attached, made, null)
}
