/**
 * `prove/equiv` — whether two versions of one function answer the same and
 * panic on the same inputs. Both are evaluated on the same symbolic
 * arguments, and z3 is asked for an input that tells them apart: by what they
 * answer, or by what they leave in an array they were given. What it
 * says is about vector's model; the samples picked here are what the two
 * compiled programs are run on to check it.
 */

import { split } from "nish/text"
import { QueryAnswer } from "../core/smt"
import { proveAsk } from "./ask"
import { PROVE_PANICS, ProveSample, ProveTold, proveSamples, proveTell, proveToldSample } from "./conform"
import { ProveFn, ProveProgram } from "./program"
import {
  PROVE_MAX_TURNS,
  ProveBytes,
  ProveCtx,
  ProvePanic,
  ProveRun,
  ProveVal,
  proveAnyOf,
  proveApply,
  proveBlockers,
  proveBytesOf,
  proveDeclare,
  proveDef,
  proveInputs,
  proveIsBytes,
} from "./smt"

/** Both versions answer the same and panic on the same inputs, whatever the input. */
export const EQUIV_SAME: string = "SAME"
/** They do for arrays up to a length, and longer ones are not proven. */
export const EQUIV_BOUNDED: string = "SAME_UP_TO_LENGTH"
/** An input tells them apart. */
export const EQUIV_DIFFERS: string = "DIFFERS"
/** z3 did not decide it. */
export const EQUIV_UNKNOWN: string = "UNKNOWN"
/** One version uses a form vector has no model of. */
export const EQUIV_UNSUPPORTED: string = "UNSUPPORTED"

/** Why two arrays with the same bytes do not pass: a caller that writes to one would tell them apart. */
const EQUIV_SWAPS: string =
  "both return the same bytes, but may return two different arrays, which vector cannot compare yet"

/** One version of a function: the program it is in and the function. */
export class EquivSide {
  /** `before` or `after`. */
  name: string
  /** The directory every path of this version starts with, left out of what is said; "" for none. */
  dir: string = ""
  /** The program. */
  program: ProveProgram
  /** The function. */
  fn: ProveFn
  /** The inputs to run the compiled function on, and what the model answers. */
  samples: ProveSample[]

  /**
   * Makes a version with nothing to run yet.
   *
   * @param name `before` or `after`
   * @param program the program
   * @param fn the function in it
   */
  constructor(name: string, program: ProveProgram, fn: ProveFn) {
    this.name = name
    this.program = program
    this.fn = fn
    this.samples = []
  }
}

/** What the comparison of two versions found. */
export class EquivResult {
  /** One of the `EQUIV_*` verdicts. */
  verdict: string
  /** Why, when it is not SAME. */
  detail: string = ""
  /** What vector has no model of, each after the version it is in: `before: `, `after: ` or `both: `. */
  blockers: string[]
  /** The input that tells the versions apart, as `ProveSample.args` has it for the version after. */
  input: string[]
  /** What the version before answers for it. */
  before: string = ""
  /** What the version after answers for it. */
  after: string = ""
  /** Whether both may panic on an input and each say something else: another message, or another kind of panic. */
  panicChanged: boolean = false

  /**
   * Makes a result.
   *
   * @param verdict one of the `EQUIV_*` verdicts
   * @param detail why, or ""
   */
  constructor(verdict: string, detail: string) {
    this.verdict = verdict
    this.detail = detail
    this.blockers = []
    this.input = []
  }
}

/** Both versions evaluated on the same arguments. */
class EquivPair {
  /** The evaluation of the version before, whose lines hold both. */
  before: ProveRun
  /** The evaluation of the version after. */
  after: ProveRun
  /** What is true of an input that tells them apart. */
  differs: string = ""
  /** What is true of an input they answer with two arrays that hold the same bytes; "false" when they return none. */
  swaps: string = "false"

  /** Makes a pair with nothing asked about it yet. */
  constructor(before: ProveRun, after: ProveRun) {
    this.before = before
    this.after = after
  }
}

/** What is true when two arrays do not hold the same: another length, or another byte at some index. */
const equivHoldApart = (c: ProveCtx, a: ProveBytes, b: ProveBytes): string => {
  if (a.length === b.length && a.at === b.at) {
    return "false"
  }
  const k = proveDeclare(c, "u32")
  const at = `(and (bvult ${k} ${a.length}) (distinct (select ${a.at} ${k}) (select ${b.at} ${k})))`
  return `(or (distinct ${a.length} ${b.length}) ${at})`
}

/** What is true when two runs that both end do not answer the same, or leave something else in an array they were given. */
const equivUnequal = (pair: EquivPair): string => {
  const b = pair.before
  const a = pair.after
  const c = b.c
  const apart: string[] = ["false"]
  if (proveIsBytes(b.ret.type)) {
    apart.push(equivHoldApart(c, proveBytesOf(c, c.left, b.ret), proveBytesOf(a.c, a.c.left, a.ret)))
  } else if (b.ret.type !== "void") {
    apart.push(`(distinct ${b.ret.term} ${a.ret.term})`)
  }
  // By number, so an array two parameters share is asked about once, and one nobody was given is as it was.
  for (let id: i32 = 0; id < c.params; id++) {
    const own = new ProveVal("u8[]", `(_ bv${id} 32)`)
    own.targets.push(id)
    apart.push(equivHoldApart(c, proveBytesOf(c, c.left, own), proveBytesOf(a.c, a.c.left, own)))
  }
  return `(or ${apart.join(" ")})`
}

/** Evaluates both versions, whose arrays are one where `shared` lets them. */
const equivEvaluateOnce = (b: EquivSide, a: EquivSide, long: boolean, shared: boolean): Result<EquivPair, string> => {
  const before = new ProveCtx(b.program, false)
  const after = new ProveCtx(a.program, false)
  before.long = long
  after.long = long
  before.shared = shared
  after.shared = shared
  const args = proveInputs(before, b.fn).orReturn()
  // Both are given the same arrays, so those have the same numbers. What either makes has numbers of its own.
  for (const given of before.objects) {
    after.objects.push(given)
  }
  after.params = before.params
  const first = proveApply(before, b.fn, args, "true").orReturn()
  // One script, so a name either takes is taken for both.
  after.lines = before.lines
  const second = proveApply(after, a.fn, args, "true").orReturn()
  const longest = Math.max(before.longest, after.longest)
  before.longest = longest
  after.longest = longest
  const pair = new EquivPair(new ProveRun(before, args, first), new ProveRun(after, args, second))
  const pb = proveDef(before, "Bool", proveAnyOf(before.panics))
  const pa = proveDef(before, "Bool", proveAnyOf(after.panics))
  // Where one version alone panics they are told apart already, so after that `pb` stands for both.
  pair.differs = `(or (distinct ${pb} ${pa}) (and (not ${pb}) ${equivUnequal(pair)}))`
  if (proveIsBytes(b.fn.returns)) {
    // Only an array both were given is the same one in both.
    const same = `(and (= ${first.term} ${second.term}) (bvult ${first.term} (_ bv${before.params} 32)))`
    pair.swaps = `(and (not ${pb}) (not ${same}))`
  }
  return Ok(pair)
}

/**
 * Evaluates both versions; `Err` with the refusal when a form in one has no
 * model. Two of their arrays may be one array where that can matter to
 * either, as `proveEvaluate` has it.
 */
const equivEvaluate = (b: EquivSide, a: EquivSide, long: boolean): Result<EquivPair, string> => {
  const apart = equivEvaluateOnce(b, a, long, false).orReturn()
  const shares = apart.before.c.shares || apart.after.c.shares
  return shares && apart.before.c.params > 1 ? equivEvaluateOnce(b, a, long, true) : Ok(apart)
}

/** A text with the version's directory left out of its paths. */
const equivPlaced = (text: string, side: EquivSide): string =>
  side.dir.length > 0 ? split(text, `${side.dir}/`).join("") : text

/** What stands between each version and a model of it. */
const equivBlocked = (b: EquivSide, a: EquivSide, error: string): EquivResult => {
  const r = new EquivResult(EQUIV_UNSUPPORTED, "")
  for (const side of [b, a]) {
    const c = new ProveCtx(side.program, false)
    const args = proveInputs(c, side.fn)
    let refused = args.isErr() ? args.error : ""
    if (args.isOk()) {
      const applied = proveApply(c, side.fn, args.value, "true")
      refused = applied.isErr() ? applied.error : ""
    }
    if (refused.length > 0) {
      for (const blocker of proveBlockers(side.program, side.fn, refused)) {
        const said = equivPlaced(blocker, side)
        const twin = toI32(r.blockers.indexOf(`before: ${said}`))
        if (twin >= 0 && twin < r.blockers.length) {
          r.blockers[twin] = `both: ${said}`
        } else {
          r.blockers.push(`${side.name}: ${said}`)
        }
      }
    }
  }
  r.detail = r.blockers.length > 0 ? "" : error
  return r
}

/** What panics in one version on an input, and where; "" when nothing does. */
const equivPanic = (c: ProveCtx, side: EquivSide, answer: QueryAnswer): string => {
  for (const p of c.panics) {
    if ((answer.value(p.term) ?? "") === "true") {
      return `${PROVE_PANICS}, ${p.what} at ${equivPlaced(p.place, side)}`
    }
  }
  return ""
}

/** Whether a run leaves an array it was given otherwise than it was. */
const equivWrites = (s: ProveSample): boolean => {
  let at = 0
  for (let i = 0; i < s.fn.types.length && i < s.args.length; i++) {
    if (s.fn.types[i] !== "u8[]") {
      continue
    }
    const given = s.args[i]
    const same = toI32(s.fn.params.indexOf(given))
    const was = same >= 0 && same < s.args.length ? s.args[same] : given
    if (at < s.left.length && s.left[at] !== was) {
      return true
    }
    at++
  }
  return false
}

/** The result for an input that tells the versions apart. */
const equivApart = (
  b: EquivSide,
  a: EquivSide,
  pair: EquivPair,
  told: ProveTold[],
  answer: QueryAnswer,
): Result<EquivResult, string> => {
  const r = new EquivResult(EQUIV_DIFFERS, "")
  const ended = equivPanic(pair.before.c, b, answer)
  const ends = equivPanic(pair.after.c, a, answer)
  const before: ProveSample | null =
    told.length > 0 ? proveToldSample(b.program, told[0], answer, equivEnds(ended)) : null
  const after: ProveSample | null =
    told.length > 1 ? proveToldSample(a.program, told[1], answer, equivEnds(ends)) : null
  if (before === null || after === null) {
    return Err(`z3 gave an input for ${b.fn.name} that vector cannot read, a bug in vector`)
  }
  const writes = equivWrites(before) || equivWrites(after)
  r.input = after.args
  r.before = ended.length > 0 ? ended : writes ? before.expected : before.ends
  r.after = ends.length > 0 ? ends : writes ? after.expected : after.ends
  b.samples.push(before)
  a.samples.push(after)
  return Ok(r)
}

/** What a run that panics as `equivPanic` says ends in, for `proveToldSample`. */
const equivEnds = (panicked: string): string => (panicked.length > 0 ? PROVE_PANICS : "")

/** Names the loop that goes on past its unrolling, when z3 found an input for one. */
const equivLoop = (b: EquivSide, a: EquivSide, pair: EquivPair, answer: QueryAnswer): string => {
  const versions: EquivSide[] = [b, a]
  const overruns: ProvePanic[][] = [pair.before.c.overruns, pair.after.c.overruns]
  for (let i = 0; i < overruns.length && i < versions.length; i++) {
    const version = versions[i]
    for (const o of overruns[i]) {
      if ((answer.value(o.term) ?? "") === "true") {
        return `${version.name}: the loop at ${equivPlaced(o.place, version)} can take more than ${PROVE_MAX_TURNS} turns, the most vector unrolls`
      }
    }
  }
  return "z3 did not decide whether every loop ends in the turns vector unrolls"
}

/** The command that reads `terms` from a model; "" for none. */
const equivRead = (terms: string[]): string => (terms.length > 0 ? `(get-value (${terms.join(" ")}))\n` : "")

/** Whether two versions that are the same up to the bound are for longer arrays too: only z3's `unsat` is a yes. */
const equivIsWhole = (b: EquivSide, a: EquivSide): Result<boolean, string> => {
  const evaluated = equivEvaluate(b, a, true)
  if (evaluated.isErr()) {
    return Ok(false)
  }
  const pair = evaluated.value
  const over = `(or ${proveAnyOf(pair.before.c.overruns)} ${proveAnyOf(pair.after.c.overruns)})`
  const run = proveAsk(
    `(set-option :timeout 10000)\n${pair.before.c.lines.join("\n")}\n(assert (or ${over} ${pair.differs} ${pair.swaps}))\n(echo "@@Q0")\n(check-sat)\n`,
    1,
  ).orReturn()
  return Ok(run.answers.length === 1 && run.answers[0].result === "unsat")
}

/** When a version reaches something that says `what`. */
const equivSaid = (c: ProveCtx, what: string): string => {
  const same: ProvePanic[] = []
  for (const said of c.said) {
    if (said.what === what) {
      same.push(said)
    }
  }
  return proveAnyOf(same)
}

/** What is true of an input that panics and may say something else in each version, wherever it does. */
const equivSpeaks = (pair: EquivPair): string => {
  const seen: string[] = []
  const apart: string[] = ["false"]
  for (const c of [pair.before.c, pair.after.c]) {
    for (const said of c.said) {
      if (seen.indexOf(said.what) < 0) {
        seen.push(said.what)
        apart.push(`(xor ${equivSaid(pair.before.c, said.what)} ${equivSaid(pair.after.c, said.what)})`)
      }
    }
  }
  return `(and ${proveAnyOf(pair.before.c.panics)} (or ${apart.join(" ")}))`
}

/**
 * Picks the inputs both compiled versions are run on: those that reach each
 * branch and panic of either, each expected to answer in both what the model
 * says for one.
 */
const equivSample = (b: EquivSide, a: EquivSide): Result<boolean, string> => {
  const picked: ProveSample[] = []
  proveSamples(b.program, b.fn, picked).orReturn()
  proveSamples(a.program, a.fn, picked).orReturn()
  for (const s of picked) {
    b.samples.push(s.of(b.fn))
    a.samples.push(s.of(a.fn))
  }
  return Ok(true)
}

/**
 * Compares two versions of one function, whose parameter and return types
 * are the same.
 *
 * @param b the version before; what to run it on is added to its samples
 * @param a the version after; what to run it on is added to its samples
 * @returns what was found, or `Err` when z3 could not be run
 */
export const equivCompare = (b: EquivSide, a: EquivSide): Result<EquivResult, string> => {
  if (b.fn.returns !== a.fn.returns || b.fn.types.join(", ") !== a.fn.types.join(", ")) {
    return Err(`${b.fn.name} has other types in each version, which is not one question: a bug in vector`)
  }
  const evaluated = equivEvaluate(b, a, false)
  if (evaluated.isErr()) {
    return Ok(equivBlocked(b, a, evaluated.error))
  }
  const pair = evaluated.value
  const lines = pair.before.c.lines
  const values: string[] = []
  const loops: string[] = []
  const told: ProveTold[] = [proveTell(pair.before, b.fn), proveTell(pair.after, a.fn)]
  for (const t of told) {
    for (const name of t.names()) {
      values.push(name)
    }
  }
  for (const c of [pair.before.c, pair.after.c]) {
    for (const p of c.panics) {
      values.push(p.term)
    }
    for (const o of c.overruns) {
      loops.push(o.term)
    }
  }
  const over = `(or ${proveAnyOf(pair.before.c.overruns)} ${proveAnyOf(pair.after.c.overruns)})`
  // Q0: an input that tells them apart, among those whose loops all end. Q1: an input with a loop that goes on.
  // Q2: an input both answer alike, but with two arrays. Q3: one both panic on, for which the message may differ.
  const run = proveAsk(
    `(set-option :timeout 25000)\n${lines.join("\n")}\n(push 1)\n(assert (and (not ${over}) ${pair.differs}))\n(echo "@@Q0")\n(check-sat)\n${equivRead(values)}(pop 1)\n(push 1)\n(assert ${over})\n(echo "@@Q1")\n(check-sat)\n${equivRead(loops)}(pop 1)\n(push 1)\n(assert ${pair.swaps})\n(echo "@@Q2")\n(check-sat)\n(pop 1)\n(assert ${equivSpeaks(pair)})\n(echo "@@Q3")\n(check-sat)\n`,
    4,
  ).orReturn()
  if (run.answers.length !== 4) {
    return Err("z3 answered nothing")
  }
  if (run.answers[0].result === "sat") {
    return equivApart(b, a, pair, told, run.answers[0])
  }
  if (run.answers[0].result !== "unsat") {
    return Ok(new EquivResult(EQUIV_UNKNOWN, "z3 did not decide it in 25 s"))
  }
  if (run.answers[1].result !== "unsat") {
    return Ok(new EquivResult(EQUIV_UNKNOWN, equivLoop(b, a, pair, run.answers[1])))
  }
  if (run.answers[2].result !== "unsat") {
    return Ok(new EquivResult(EQUIV_UNSUPPORTED, EQUIV_SWAPS))
  }
  const isSaidAlike = run.answers[3].result === "unsat"
  const sampled = equivSample(b, a)
  if (sampled.isErr()) {
    return Ok(new EquivResult(EQUIV_UNKNOWN, sampled.error))
  }
  let isBounded = false
  for (const type of b.fn.types) {
    isBounded = isBounded || proveIsBytes(type)
  }
  const isWhole = !isBounded || equivIsWhole(b, a).orReturn()
  const r = new EquivResult(isWhole ? EQUIV_SAME : EQUIV_BOUNDED, "")
  if (!isWhole) {
    r.detail = `proven only for arrays of length 0..${b.program.maxLength}; a longer one may still tell them apart`
  }
  r.panicChanged = !isSaidAlike
  return Ok(r)
}
