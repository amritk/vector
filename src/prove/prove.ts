/**
 * `prove/prove` — `vector prove`: claims about Nish functions, proved for
 * every input.
 *
 * A claim is an exported Nish function that returns `boolean`, in a file of
 * its own that imports the functions it is about. Its parameters are the
 * inputs, all of them, and it holds when it returns `true` and nothing in it
 * panics whatever they are.
 *
 * A `u8[]` is tried up to a length. A claim proven that far is `BOUNDED`; it
 * is `PROVEN` only when z3 also says that no longer array breaks it.
 */

import { dirname, realpathOrNull } from "../core/fs"
import { runProcess } from "../core/process"
import { QueryAnswer } from "../core/smt"
import { runNishDumpArgv } from "../spec/run/run"
import { proveAsk } from "./ask"
import {
  ProveSample,
  proveCallText,
  proveConform,
  proveReads,
  proveSamples,
  proveShowRead,
  proveUncallable,
} from "./conform"
import { ProveFn, ProveProgram, proveReadProgram } from "./program"
import { PROVE_MAX_TURNS, ProveCtx, proveAnyOf, proveApply, proveBlockers, proveInputs, proveIsBytes } from "./smt"

const PROVE_DUMP_MS: i32 = 120000

/** The claim holds for every input. */
export const CLAIM_PROVEN: string = "PROVEN"
/** The claim holds for arrays up to a length, and longer ones are not proven. */
export const CLAIM_BOUNDED: string = "BOUNDED"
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

/** A claim's answer when z3 gives an input for it: the verdict, the input and what goes wrong. */
const proveRefuted = (
  c: ProveCtx,
  fn: ProveFn,
  reads: string[][],
  answer: QueryAnswer,
  samples: ProveSample[],
): ClaimResult => {
  const shown: string[] = []
  for (let i = 0; i < reads.length && i < fn.types.length; i++) {
    shown.push(proveShowRead(fn.types[i], reads[i], answer))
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

/** The command that reads `terms` from a model; "" for none. */
const proveRead = (terms: string[]): string => (terms.length > 0 ? `(get-value (${terms.join(" ")}))\n` : "")

/** The answer for a claim no counterexample was found for, with a loop that may outlast its unrolling. */
const proveOverran = (c: ProveCtx, fn: ProveFn, answer: QueryAnswer): ClaimResult => {
  const r = new ClaimResult(fn, CLAIM_UNKNOWN)
  r.detail = "z3 did not decide whether every loop ends in the turns vector unrolls"
  let found = false
  for (const o of c.overruns) {
    // The first: past it the caller goes on with a value the call never returns, so a later one may not be real.
    if (!found && (answer.value(o.term) ?? "") === "true") {
      found = true
      r.detail = `the loop at ${o.place} can take more than ${PROVE_MAX_TURNS} turns, the most vector unrolls`
    }
  }
  return r
}

/**
 * Whether the claim still holds when the functions it calls may answer
 * anything. A call made as a statement answers nothing the claim could be
 * false by, so what it may do there is panic: a claim that reaches one says
 * that it does not.
 */
const proveIsTrivial = (program: ProveProgram, fn: ProveFn): Result<string, string> => {
  const c = new ProveCtx(program, true)
  const args = proveInputs(c, fn).orReturn()
  const ret = proveApply(c, fn, args, "true").orReturn()
  const over = proveAnyOf(c.overruns)
  const fails = `(or false ${c.mayPanic.join(" ")})`
  const run = proveAsk(
    `(set-option :timeout 25000)\n${c.lines.join("\n")}\n(push 1)\n(assert (and (not ${over}) (or (not ${ret.term}) ${fails})))\n(echo "@@Q0")\n(check-sat)\n(pop 1)\n(assert ${over})\n(echo "@@Q1")\n(check-sat)\n`,
    2,
  ).orReturn()
  if (run.answers.length !== 2) {
    return Err("z3 answered nothing")
  }
  // True on every input whose loops end in the turns unrolled is not yet true on every input.
  return Ok(run.answers[0].result === "unsat" && run.answers[1].result !== "unsat" ? "unknown" : run.answers[0].result)
}

/**
 * Whether a claim proven for arrays up to the bound holds for longer ones
 * too, as one that starts `xs.length > 16 || ` does. Only z3 saying that no
 * longer array fails, panics or outlasts a loop is a yes; a form that cannot
 * be evaluated for any length, or no answer, is a no.
 */
const proveIsWhole = (program: ProveProgram, fn: ProveFn): Result<boolean, string> => {
  const c = new ProveCtx(program, false)
  c.long = true
  const args = proveInputs(c, fn).orReturn()
  const applied = proveApply(c, fn, args, "true")
  if (applied.isErr()) {
    return Ok(false)
  }
  const fails = `(or (not ${applied.value.term}) ${proveAnyOf(c.panics)} ${proveAnyOf(c.overruns)})`
  const run = proveAsk(
    `(set-option :timeout 10000)\n${c.lines.join("\n")}\n(assert ${fails})\n(echo "@@Q0")\n(check-sat)\n`,
    1,
  ).orReturn()
  return Ok(run.answers.length === 1 && run.answers[0].result === "unsat")
}

/** A claim's detail: its one blocker, or a list of them that says it may not be all. */
const proveTellBlockers = (blockers: string[]): string =>
  blockers.length === 1 ? blockers[0] : `at least these ${blockers.length}:\n    ${blockers.join("\n    ")}`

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
  const uncallable = proveUncallable(program, fn)
  if (uncallable !== "") {
    return Ok(proveUnsupported(fn, proveTellBlockers(proveBlockers(program, fn, uncallable))))
  }
  const c = new ProveCtx(program, false)
  const inputs = proveInputs(c, fn)
  if (inputs.isErr()) {
    return Ok(proveUnsupported(fn, proveTellBlockers(proveBlockers(program, fn, inputs.error))))
  }
  const args = inputs.value
  const applied = proveApply(c, fn, args, "true")
  if (applied.isErr()) {
    return Ok(proveUnsupported(fn, proveTellBlockers(proveBlockers(program, fn, applied.error))))
  }
  if (c.units.length === 0) {
    const r = new ClaimResult(fn, CLAIM_TRIVIAL)
    r.detail = "it calls no imported function, so there is nothing it is about"
    return Ok(r)
  }
  const fails: string[] = [`(not ${applied.value.term})`]
  const values: string[] = []
  const reads: string[][] = []
  for (const a of args) {
    const names = proveReads(c, a)
    reads.push(names)
    for (const name of names) {
      values.push(name)
    }
  }
  for (const p of c.panics) {
    fails.push(p.term)
    values.push(p.term)
  }
  const over = proveAnyOf(c.overruns)
  const loops: string[] = []
  for (const o of c.overruns) {
    loops.push(o.term)
  }
  // Q0: an input that fails, among those whose loops all end. Q1: an input with a loop that goes on.
  const run = proveAsk(
    `(set-option :timeout 25000)\n${c.lines.join("\n")}\n(push 1)\n(assert (and (not ${over}) (or ${fails.join(" ")})))\n(echo "@@Q0")\n(check-sat)\n${proveRead(values)}(pop 1)\n(assert ${over})\n(echo "@@Q1")\n(check-sat)\n${proveRead(loops)}`,
    2,
  ).orReturn()
  if (run.answers.length !== 2) {
    return Err("z3 answered nothing")
  }
  const answer = run.answers[0]
  if (answer.result === "sat") {
    return Ok(proveRefuted(c, fn, reads, answer, samples))
  }
  if (answer.result !== "unsat") {
    const r = new ClaimResult(fn, CLAIM_UNKNOWN)
    r.detail = "z3 did not decide it in 25 s"
    return Ok(r)
  }
  if (run.answers[1].result !== "unsat") {
    return Ok(proveOverran(c, fn, run.answers[1]))
  }
  let bounded = false
  for (const type of fn.types) {
    bounded = bounded || proveIsBytes(type)
  }
  const lengths = `arrays of length 0..${program.maxLength}`
  const free = proveIsTrivial(program, fn).orReturn()
  if (free !== "sat") {
    const r = new ClaimResult(fn, free === "unsat" ? CLAIM_TRIVIAL : CLAIM_UNKNOWN)
    r.detail =
      free === "unsat"
        ? `it is true whatever the functions it calls answer${bounded ? ` for ${lengths}` : ""}, so it says nothing about them`
        : "z3 did not decide whether it says anything about the functions it calls"
    return Ok(r)
  }
  const whole = !bounded || proveIsWhole(program, fn).orReturn()
  const proven = new ClaimResult(fn, whole ? CLAIM_PROVEN : CLAIM_BOUNDED)
  if (!whole) {
    proven.detail = `proven only for ${lengths}; a longer one may still break it`
  }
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
 * @param maxLength the most bytes a `u8[]` parameter is given
 * @returns the outcome, or `Err` when the file has no claim, nish refuses it,
 *   or a tool could not be run
 */
export const proveFile = (nish: string, file: string, maxLength: i32): Result<ProveOutcome, string> => {
  const program = proveLoad(nish, file).orReturn()
  program.maxLength = maxLength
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
    if (proveHolds(claim)) {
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

/** Whether z3 proved the claim, for every input or up to the bound. */
const proveHolds = (claim: ClaimResult): boolean => claim.verdict === CLAIM_PROVEN || claim.verdict === CLAIM_BOUNDED

/** Samples a function claims are about; when it cannot be, no claim about it stays proven. */
const proveSampleOrDemote = (program: ProveProgram, u: ProveFn, samples: ProveSample[], out: ProveOutcome): void => {
  const picked = proveSamples(program, u, samples)
  if (picked.isErr()) {
    for (const claim of out.claims) {
      if (proveHolds(claim) && claim.about.indexOf(u.symbol) >= 0) {
        claim.verdict = CLAIM_UNKNOWN
        claim.detail = picked.error
      }
    }
    return
  }
  out.units.push(u.name)
}
