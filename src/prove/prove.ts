/**
 * `prove/prove` — `vector prove`: claims about Nish functions, proved for
 * every input.
 *
 * A claim is an exported Nish function that returns `boolean`, in a file of
 * its own that imports the functions it is about. Its parameters are the
 * inputs, all of them, and it holds when it returns `true` and nothing in it
 * panics whatever they are.
 */

import { dirname, realpathOrNull } from "../core/fs"
import { runProcess } from "../core/process"
import { QueryAnswer } from "../core/smt"
import { runNishDumpArgv } from "../spec/run/run"
import { ProveSample, proveAsk, proveCallText, proveConform, proveSamples, proveShow } from "./conform"
import { ProveFn, ProveProgram, proveReadProgram } from "./program"
import { ProveCtx, ProveVal, proveApply, proveDeclare, proveWidth } from "./smt"

const PROVE_DUMP_MS: i32 = 120000

/** The claim holds for every input. */
export const CLAIM_PROVEN: string = "PROVEN"
/** z3 found an input the claim is false or panics for. */
export const CLAIM_REFUTED: string = "REFUTED"
/** The claim is true whatever the functions it calls answer, so it says nothing about them. */
export const CLAIM_TRIVIAL: string = "TRIVIAL"
/** z3 did not decide it. */
export const CLAIM_UNKNOWN: string = "UNKNOWN"
/** The claim or a function it calls uses a form vector has no model of. */
export const CLAIM_UNSUPPORTED: string = "UNSUPPORTED"

/** One claim and what became of it. */
export class ClaimResult {
  /** The claim. */
  fn: ProveFn
  /** One of the `CLAIM_*` verdicts. */
  verdict: string
  /** Why, when it is not proven; "" when it is. */
  detail: string = ""
  /** The symbols of the imported functions it is about. */
  about: string[]

  /**
   * Makes a result.
   *
   * @param fn the claim
   * @param verdict one of the `CLAIM_*` verdicts
   */
  constructor(fn: ProveFn, verdict: string) {
    this.fn = fn
    this.verdict = verdict
    this.about = []
  }
}

/** What a run of `vector prove` found. */
export class ProveOutcome {
  /** Every claim, in the file's order. */
  claims: ClaimResult[]
  /** The functions the claims are about that were run, by name. */
  units: string[]
  /** How many inputs the compiled program was run on. */
  ran: i32 = 0
  /** Where the model and the compiled program differ; "" when they agree. */
  mismatch: string = ""

  /** Makes an outcome with no claims yet. */
  constructor() {
    this.claims = []
    this.units = []
  }
}

/**
 * Reads a program through the compiler's two dumps.
 *
 * @param nish the compiler
 * @param file the claims' file
 * @returns the program, or `Err` with the compiler's own message when it refuses it
 */
export const proveLoad = (nish: string, file: string): Result<ProveProgram, string> => {
  const ast = proveDump(nish, file, "--emit-ast").orReturn()
  const checked = proveDump(nish, file, "--emit-checked").orReturn()
  const program = proveReadProgram(ast, checked).orReturn()
  // <install>/bin/nish and <install>/libexec/nish both stand beside <install>/std.
  program.install = dirname(dirname(realpathOrNull(nish) ?? nish))
  return Ok(program)
}

const proveDump = (nish: string, file: string, flag: string): Result<string, string> => {
  const ran = runProcess(runNishDumpArgv(nish, file, flag), "", PROVE_DUMP_MS).orReturn()
  if (ran.timedOut || ran.status !== 0) {
    return Err(`nish refuses ${file}:\n${ran.stderr}`)
  }
  return Ok(ran.stdout)
}

/** A fresh constant per parameter of `fn`. */
const proveInputs = (c: ProveCtx, fn: ProveFn): Result<ProveVal[], string> => {
  const args: ProveVal[] = []
  for (const type of fn.types) {
    if (type !== "boolean" && proveWidth(type) === 0) {
      return Err(`${fn.name} takes ${type}, which vector cannot model yet`)
    }
    args.push(new ProveVal(type, proveDeclare(c, type)))
  }
  return Ok(args)
}

/** A claim's answer when z3 gives an input for it: the verdict, the input and what goes wrong. */
const proveRefuted = (
  c: ProveCtx,
  fn: ProveFn,
  args: ProveVal[],
  answer: QueryAnswer,
  samples: ProveSample[],
): ClaimResult => {
  const shown: string[] = []
  for (const a of args) {
    shown.push(proveShow(a.type, answer.value(a.term) ?? ""))
  }
  let why = "it is false"
  let expected = "false"
  for (const p of c.panics) {
    if (expected === "false" && (answer.value(p.term) ?? "") === "true") {
      why = `${p.what} at ${p.place}, which panics`
      expected = "a panic"
    }
  }
  const r = new ClaimResult(fn, CLAIM_REFUTED)
  r.detail = `${proveCallText(fn, shown)}: ${why}`
  samples.push(new ProveSample(fn, shown, expected))
  return r
}

/** Whether the claim still holds when the functions it calls may answer anything. */
const proveIsTrivial = (program: ProveProgram, fn: ProveFn): Result<string, string> => {
  const c = new ProveCtx(program, true)
  const args = proveInputs(c, fn).orReturn()
  const ret = proveApply(c, fn, args, "true").orReturn()
  const run = proveAsk(
    `(set-option :timeout 25000)\n${c.lines.join("\n")}\n(assert (not ${ret.term}))\n(echo "@@Q0")\n(check-sat)\n`,
    1,
  ).orReturn()
  return Ok(run.answers.length > 0 ? run.answers[0].result : "unknown")
}

/**
 * Proves one claim.
 *
 * @param program the program
 * @param fn the claim
 * @param units the list the functions it is about are added to
 * @param samples the list a counterexample is added to, for the compiled program to confirm
 * @returns the verdict, or `Err` when z3 could not be run
 */
export const proveClaim = (
  program: ProveProgram,
  fn: ProveFn,
  units: ProveFn[],
  samples: ProveSample[],
): Result<ClaimResult, string> => {
  const c = new ProveCtx(program, false)
  const inputs = proveInputs(c, fn)
  if (inputs.isErr()) {
    return Ok(proveUnsupported(fn, inputs.error))
  }
  const args = inputs.value
  const applied = proveApply(c, fn, args, "true")
  if (applied.isErr()) {
    return Ok(proveUnsupported(fn, applied.error))
  }
  if (c.units.length === 0) {
    const r = new ClaimResult(fn, CLAIM_TRIVIAL)
    r.detail = "it calls no imported function, so there is nothing it is about"
    return Ok(r)
  }
  const fails: string[] = [`(not ${applied.value.term})`]
  const values: string[] = []
  for (const a of args) {
    values.push(a.term)
  }
  for (const p of c.panics) {
    fails.push(p.term)
    values.push(p.term)
  }
  const read = values.length > 0 ? `(get-value (${values.join(" ")}))\n` : ""
  const run = proveAsk(
    `(set-option :timeout 50000)\n${c.lines.join("\n")}\n(assert (or ${fails.join(" ")}))\n(echo "@@Q0")\n(check-sat)\n${read}`,
    1,
  ).orReturn()
  if (run.answers.length === 0) {
    return Err("z3 answered nothing")
  }
  const answer = run.answers[0]
  if (answer.result === "sat") {
    return Ok(proveRefuted(c, fn, args, answer, samples))
  }
  if (answer.result !== "unsat") {
    const r = new ClaimResult(fn, CLAIM_UNKNOWN)
    r.detail = "z3 did not decide it in 50 s"
    return Ok(r)
  }
  const free = proveIsTrivial(program, fn).orReturn()
  if (free !== "sat") {
    const r = new ClaimResult(fn, free === "unsat" ? CLAIM_TRIVIAL : CLAIM_UNKNOWN)
    r.detail =
      free === "unsat"
        ? "it is true whatever the functions it calls answer, so it says nothing about them"
        : "z3 did not decide whether it says anything about the functions it calls"
    return Ok(r)
  }
  const proven = new ClaimResult(fn, CLAIM_PROVEN)
  for (const u of c.units) {
    proven.about.push(u.symbol)
    let known = false
    for (const v of units) {
      known = known || v.symbol === u.symbol
    }
    if (!known) {
      units.push(u)
    }
  }
  return Ok(proven)
}

const proveUnsupported = (fn: ProveFn, why: string): ClaimResult => {
  const r = new ClaimResult(fn, CLAIM_UNSUPPORTED)
  r.detail = why
  return r
}

/**
 * Proves every claim in a file, then runs the compiled program against the
 * model the proofs are about.
 *
 * @param nish the compiler
 * @param file the claims' file
 * @returns the outcome, or `Err` when the file has no claim, nish refuses it,
 *   or a tool could not be run
 */
export const proveFile = (nish: string, file: string): Result<ProveOutcome, string> => {
  const program = proveLoad(nish, file).orReturn()
  const out = new ProveOutcome()
  const units: ProveFn[] = []
  const samples: ProveSample[] = []
  if (program.modules.length > 0) {
    for (const fn of program.modules[0].fns) {
      if (fn.exported && fn.returns !== "boolean") {
        out.claims.push(
          proveUnsupported(fn, `it returns ${fn.returns}; a claim returns boolean, and a helper is not exported`),
        )
      } else if (fn.exported) {
        out.claims.push(proveClaim(program, fn, units, samples).orReturn())
      }
    }
  }
  if (out.claims.length === 0) {
    return Err(`${file} exports no function, so it makes no claim`)
  }
  for (const u of units) {
    proveSampleOrDemote(program, u, samples, out)
  }
  for (const claim of out.claims) {
    if (claim.verdict === CLAIM_PROVEN) {
      const picked = proveSamples(program, claim.fn, samples)
      if (picked.isErr()) {
        claim.verdict = CLAIM_UNKNOWN
        claim.detail = picked.error
      }
    }
  }
  if (samples.length > 0) {
    out.mismatch = proveConform(program, nish, samples).orReturn()
    out.ran = toI32(samples.length)
  }
  return Ok(out)
}

/** Samples a function claims are about; when it cannot be, no claim about it stays proven. */
const proveSampleOrDemote = (program: ProveProgram, u: ProveFn, samples: ProveSample[], out: ProveOutcome): void => {
  const picked = proveSamples(program, u, samples)
  if (picked.isErr()) {
    for (const claim of out.claims) {
      if (claim.verdict === CLAIM_PROVEN && claim.about.indexOf(u.symbol) >= 0) {
        claim.verdict = CLAIM_UNKNOWN
        claim.detail = picked.error
      }
    }
    return
  }
  out.units.push(u.name)
}
