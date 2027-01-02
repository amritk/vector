// A parsed function as an SMT script: what it returns for every input, and
// when it panics, meets undefined behaviour, or outlives the turns vector runs
// a loop for.
import { ProvePanic } from "../smt"
import { IrModelCtx, IrModelKind, irModelFault, irModelRefusal } from "./modelctx"
import { irModelGlobals } from "./modelglobal"
import { IrModelInput, irModelInputs } from "./modelinput"
import { irModelLayoutCheck } from "./modellayout"
import { irModelArgument, irModelConfine, irModelNoReturn, irModelResult, irModelReturned } from "./modelpromise"
import { IrModelRun, irModelBody } from "./modelrun"
import { irModelEnter, irModelLeave } from "./modeltag"
import { irModelDefined } from "./modelvalue"
import { irBodyRead } from "./textbody"
import { IrFacts, IrModule } from "./types"

/** A function as terms over its inputs. */
export class IrModel {
  /** The definitions and the facts about the inputs, to put before any question. */
  script: string[]
  /** What the source's parameters are called in the script, in their order. */
  inputs: IrModelInput[]
  /** The result as a bit vector, empty when the function returns nothing. */
  result: string
  /** How many bits the result has, 0 when the function returns nothing. */
  bits: i32
  /** When the function returns. */
  returned: string
  /** Each way it ends in a panic. */
  panics: ProvePanic[]
  /** Each way it meets undefined behaviour. No other term says anything where one of these holds. */
  faults: ProvePanic[]
  /** Each way it takes more turns of a loop than were run. Nothing is known there. */
  overruns: ProvePanic[]

  /**
   * Makes a model of a function that was run.
   *
   * @param c the evaluation, once the function has ended
   * @param inputs its inputs
   * @param result what it returns, or nothing
   * @param bits how wide that is
   */
  constructor(c: IrModelCtx, inputs: IrModelInput[], result: string, bits: i32) {
    this.script = c.defs
    this.inputs = inputs
    this.result = result
    this.bits = bits
    this.returned = c.live
    this.panics = c.panics
    this.faults = c.faults
    this.overruns = c.overruns
  }
}

/**
 * Models a function, with every function it calls run in place.
 *
 * What the IR promises about the function's own parameters is checked against
 * what the source guarantees, not assumed.
 *
 * @param modules the files of the program, the function's own first
 * @param name the function's name in the IR
 * @param facts what the source guarantees about its parameters
 * @returns the model, or where and why the function is not modelled
 */
export const irModelFunction = (modules: IrModule[], name: string, facts: IrFacts): Result<IrModel, string> => {
  const c = new IrModelCtx(modules)
  if (modules.length === 0) {
    return Err(irModelRefusal(c, `@${name}, in no file`))
  }
  const m = modules[0]
  for (const each of modules) {
    irModelLayoutCheck(each).orReturn()
  }
  c.path = m.path
  const at = m.functionAt.get(name) ?? -1
  if (at < 0 || at >= m.functions.length || !m.functions[at].defined) {
    return Err(irModelRefusal(c, `@${name}, which the file does not define`))
  }
  const fn = m.functions[at]
  c.line = fn.line
  if (fn.varargs) {
    return Err(irModelRefusal(c, `@${name}, which takes any number of arguments`))
  }
  const body = irBodyRead(m, fn).orReturn()
  irModelGlobals(c)
  const entry = irModelInputs(c, m, fn, body.params, facts).orReturn()
  const scope = irModelEnter(c)
  irModelConfine(c, scope, fn.attrs).orReturn()
  const args = entry.values
  for (let i = 0; i < args.length && i < fn.params.length; i++) {
    args[i] = irModelArgument(c, m, args[i], fn.params[i].attrs, `parameter ${i + 1} of @${name}`, scope).orReturn()
  }
  const val = irModelBody(c, new IrModelRun(), m, fn, args).orReturn()
  const what = `the result of @${name}`
  if (val.kind !== IrModelKind.Int && val.kind !== IrModelKind.Void) {
    return Err(irModelRefusal(c, `${what}, which is not an integer`))
  }
  if (irModelNoReturn(fn.attrs)) {
    irModelFault(c, "true", `a return from @${name}, which is marked noreturn`)
  }
  irModelResult(c, val, fn.resultAttrs, what).orReturn()
  for (let i = 0; i < args.length && i < fn.params.length; i++) {
    if (fn.params[i].attrs.some((a): boolean => a.name === "returned")) {
      irModelReturned(c, args[i], val, what).orReturn()
    }
  }
  irModelDefined(c, val, what)
  // Nothing can keep a pointer yet: an array is read only and the result is a
  // number. A store into an array will make this the check that matters.
  irModelLeave(c, scope, val).orReturn()
  return val.kind === IrModelKind.Void
    ? Ok(new IrModel(c, entry.inputs, "", 0))
    : Ok(new IrModel(c, entry.inputs, val.bits.term, val.bits.bits))
}
