/**
 * `prove/invariant` — what one loop keeps true, and whether it ends.
 *
 * A reader runs one turn of the loop from constants that stand for any state,
 * and hands it over as SMT-LIB2 terms in an `InvariantLoop`. This module asks z3
 * which invariants hold each time the loop's test is reached, looks for a
 * measure that every turn makes smaller, and returns the facts that hold after
 * the loop, or the reason there are none. It knows nothing of how the program
 * was read.
 *
 * An invariant comes from the caller (stated) or from a guess made from the
 * loop's test and its entry values. A guess z3 does not prove is dropped. A
 * stated invariant never is: the answer names it, the step that failed and its
 * place. An answer of `unknown` counts as a failure.
 */

import { parseSexp, renderSexp, Sexp } from "../core/smt"
import { proveAsk } from "./ask"

/** How long z3 may take over one question. */
const INVARIANT_QUERY_MS: i32 = 5000
/** How long z3 may take over one loop, all its questions together. */
const INVARIANT_LOOP_MS: i32 = 60000
/** How many guesses are made of one kind: invariants, measures, equalities after the loop. */
const INVARIANT_GUESSES: i32 = 64

/** A variable the loop changes. */
export class InvariantVar {
  /** What the source calls it. */
  name: string
  /** The SMT constant that stands for its value when the test is reached. */
  term: string
  /** The constant's SMT sort. */
  sort: string
  /** Whether its type compares as signed. */
  signed: boolean
  /** Its value when the loop is first reached, as a term over the lines before the loop. */
  entry: string

  /**
   * Describes a changed variable.
   *
   * @param name what the source calls it
   * @param term the SMT constant that stands for it; `invariantSolve` declares it
   * @param sort the constant's SMT sort
   * @param signed whether its type compares as signed
   * @param entry its value when the loop is first reached
   */
  constructor(name: string, term: string, sort: string, signed: boolean, entry: string) {
    this.name = name
    this.term = term
    this.sort = sort
    this.signed = signed
    this.entry = entry
  }
}

/** One way through a turn, from the loop's test to the next test or out of the loop. */
export class InvariantPath {
  /** When the turn goes this way, given that the test held. */
  cond: string
  /** Each changed variable's next value, in the order of `vars`; empty when the path leaves. */
  next: string[]
  /** How the path leaves the loop (`break`, `return`, `panic`); empty when it goes on. */
  leaves: string

  /**
   * Describes one way through a turn.
   *
   * @param cond when the turn goes this way, given that the test held
   * @param next each changed variable's next value, or none when the path leaves
   * @param leaves how the path leaves the loop, or "" when it goes on
   */
  constructor(cond: string, next: string[], leaves: string) {
    this.cond = cond
    this.next = next
    this.leaves = leaves
  }
}

/** An invariant or a measure someone wrote down. */
export class InvariantStated {
  /** What a message calls it. */
  name: string
  /** Where it is written. */
  place: string
  /** What it says, as a term over the changed variables and the lines. */
  term: string
  /** For a measure, whether its type compares as signed. */
  signed: boolean

  /**
   * Describes a stated invariant or measure.
   *
   * @param name what a message calls it
   * @param place where it is written
   * @param term what it says: a `Bool` for an invariant, a bit-vector for a measure
   * @param signed for a measure, whether its type compares as signed
   */
  constructor(name: string, place: string, term: string, signed: boolean) {
    this.name = name
    this.place = place
    this.term = term
    this.signed = signed
  }
}

/**
 * One loop as SMT terms. The state it is about is the one in which the loop's
 * test is reached. For a `do` loop that is after the first turn, which the
 * caller has run to find the entry values.
 *
 * The caller answers for two things z3 is not asked: the paths cover every turn,
 * and what the lines assert is true.
 *
 * No term or line of the turn, and no entry value, may hold a quoted symbol
 * (`|v|`): `invariantSolve` refuses the loop with an `Err`.
 */
export class InvariantLoop {
  /** Where the loop is, as a message names it. */
  place: string
  /** Whether the loop tests after its turn (`do`), which only changes a message. */
  late: boolean = false
  /** The SMT lines before the loop. They may not name a changed variable's constant. */
  before: string[] = []
  /** When the loop is reached, as a term over `before`. */
  entered: string = "true"
  /** The variables the loop changes. */
  vars: InvariantVar[] = []
  /** The lines of the test and one turn, one form each: definitions, declarations, asserts. */
  turn: string[] = []
  /** The loop's test, as a term over `vars` and `turn`. */
  test: string
  /** Every way through a turn. */
  paths: InvariantPath[] = []
  /**
   * The invariants someone stated. What the caller knows of a changed variable
   * besides, such as the range of its type, goes here too: it is proved like the
   * rest, never assumed.
   */
  invariants: InvariantStated[] = []
  /** The measure someone stated, or `null` to guess one. */
  measure: InvariantStated | null = null

  /**
   * Describes a loop that changes nothing yet; the caller fills in the rest.
   *
   * @param place where the loop is, as a message names it
   * @param test the loop's test
   */
  constructor(place: string, test: string) {
    this.place = place
    this.test = test
  }
}

/** What is known of a loop: its facts and its measure, or why there are none. */
export class InvariantAnswer {
  /** Why the loop is not understood; empty when it is, and only then do the facts count. */
  reason: string = ""
  /** The stated invariant or measure that failed; empty when the reason is another. */
  name: string = ""
  /**
   * The step at which it failed: `on entry`, `after the first turn`, `after a turn` or `at the start of a turn`.
   * Empty when it was refused before any, for depending on a value a turn leaves open.
   */
  step: string = ""
  /** Where the failed invariant is written, or where the loop is when none was stated. */
  place: string = ""
  /** What holds each time the test is reached, so also on a path that leaves. */
  facts: string[] = []
  /** What holds besides once the test has failed: that it failed, and equalities between variables. */
  after: string[] = []
  /** What every turn makes smaller, stated or guessed; empty when none was stated and no path goes on. */
  measure: string = ""
}

/** What a term depends on, through the turn's definitions. */
class InvariantReach {
  vars: string[] = []
  fresh: boolean = false
  /** Every name the term reaches. */
  seen: Map<string, boolean>

  constructor() {
    this.seen = new Map<string, boolean>()
  }
}

/** A comparison in the loop's test. */
class InvariantCompare {
  left: string
  right: string
  signed: boolean

  constructor(left: string, right: string, signed: boolean) {
    this.left = left
    this.right = right
    this.signed = signed
  }
}

/** One loop being solved: its turn's definitions, and the time left to ask in. */
class InvariantCtx {
  loop: InvariantLoop
  queryMs: i32
  leftMs: i32
  /** Every line but the turn's asserts. */
  lines: string[] = []
  asserts: string[] = []
  vars: Map<string, boolean>
  fresh: Map<string, boolean>
  defs: Map<string, Sexp>
  /** The names in `defs` that depend on a changed variable, in the order the turn defines them. */
  moving: string[] = []

  constructor(loop: InvariantLoop, queryMs: i32, loopMs: i32) {
    this.loop = loop
    this.queryMs = queryMs
    this.leftMs = loopMs
    this.vars = new Map<string, boolean>()
    this.fresh = new Map<string, boolean>()
    this.defs = new Map<string, Sexp>()
  }
}

/** One item of a list, or an empty atom past its end. */
const invariantItem = (term: Sexp, at: i32): Sexp =>
  at >= 0 && at < term.items.length ? term.items[at] : new Sexp("", false, [])

const invariantWalk = (ctx: InvariantCtx, term: Sexp, out: InvariantReach): void => {
  for (const item of term.items) {
    invariantWalk(ctx, item, out)
  }
  if (term.isList || out.seen.has(term.atom)) {
    return
  }
  out.seen.set(term.atom, true)
  if (ctx.vars.has(term.atom)) {
    out.vars.push(term.atom)
  }
  if (ctx.fresh.has(term.atom)) {
    out.fresh = true
  }
  const def = ctx.defs.get(term.atom)
  if (def !== undefined) {
    invariantWalk(ctx, def, out)
  }
}

/**
 * Every form in a text the caller wrote, as one list: `parseSexp` by itself
 * stops after the first. A quoted symbol is refused: to z3 `|v|` is `v`, and a
 * walk that looks a name up would miss it.
 */
const invariantForms = (text: string): Result<Sexp, string> => {
  const read = parseSexp(`(${text})`)
  if (text.indexOf("|") >= 0) {
    return Err(`a loop's term has a quoted symbol: ${text}`)
  }
  return read === null ? Err(`a loop's term does not parse: ${text}`) : Ok(read)
}

/** Parses the one term that `text` holds. */
const invariantParse = (text: string): Result<Sexp, string> => {
  const forms = invariantForms(text).orReturn()
  return forms.items.length === 1 ? Ok(invariantItem(forms, 0)) : Err(`a loop's term does not parse: ${text}`)
}

const invariantReach = (ctx: InvariantCtx, term: string): Result<InvariantReach, string> => {
  const out = new InvariantReach()
  invariantWalk(ctx, invariantParse(term).orReturn(), out)
  return Ok(out)
}

/** Reads the turn's lines, so that a term can be asked about at another state than the one they were run from. */
const invariantRead = (loop: InvariantLoop, queryMs: i32, loopMs: i32): Result<InvariantCtx, string> => {
  const ctx = new InvariantCtx(loop, queryMs, loopMs)
  for (const line of loop.before) {
    ctx.lines.push(line)
  }
  for (const v of loop.vars) {
    ctx.vars.set(invariantParse(v.term).orReturn().atom, true)
    ctx.lines.push(`(declare-const ${v.term} ${v.sort})`)
  }
  for (const path of loop.paths) {
    if (path.leaves === "" && path.next.length !== loop.vars.length) {
      return Err(`a turn of the loop at ${loop.place} does not give each changed variable its next value`)
    }
  }
  for (const line of loop.turn) {
    const forms = invariantForms(line).orReturn()
    const form = invariantItem(forms, 0)
    const head = forms.items.length === 1 ? invariantItem(form, 0).atom : ""
    const name = invariantItem(form, 1).atom
    if (head === "assert") {
      const reach = new InvariantReach()
      invariantWalk(ctx, form, reach)
      if (reach.vars.length > 0) {
        return Err(`a turn of the loop at ${loop.place} asserts something of a changed variable: ${line}`)
      }
      ctx.asserts.push(line)
      continue
    }
    if (head === "define-fun" && form.items.length === 5 && renderSexp(invariantItem(form, 2)) === "()") {
      const body = invariantItem(form, 4)
      const reach = new InvariantReach()
      invariantWalk(ctx, body, reach)
      if (reach.vars.length > 0) {
        ctx.moving.push(name)
      }
      ctx.defs.set(name, body)
    } else if (head === "declare-const") {
      ctx.fresh.set(name, true)
    } else if (head !== "declare-datatypes") {
      return Err(`a turn of the loop at ${loop.place} has a line that is not understood: ${line}`)
    }
    ctx.lines.push(line)
  }
  return Ok(ctx)
}

/**
 * A term at another state: `values` for the changed variables. The turn's
 * definitions were made from the variables' constants, which a `let` does not
 * reach into, so each one the term needs is bound again inside it.
 */
const invariantAt = (ctx: InvariantCtx, term: string, values: string[]): Result<string, string> => {
  const reach = invariantReach(ctx, term).orReturn()
  if (reach.vars.length === 0) {
    return Ok(term)
  }
  const binds: string[] = []
  for (let i = 0; i < ctx.loop.vars.length && i < values.length; i++) {
    binds.push(`(${ctx.loop.vars[i].term} ${values[i]})`)
  }
  const open: string[] = [`(let (${binds.join(" ")}) `]
  const close: string[] = [")"]
  for (const name of ctx.moving) {
    const def = ctx.defs.get(name)
    if (def !== undefined && reach.seen.has(name)) {
      open.push(`(let ((${name} ${renderSexp(def)})) `)
      close.push(")")
    }
  }
  return Ok(`${open.join("")}${term}${close.join("")}`)
}

/** The time left once `spent` of it has gone. */
const invariantLess = (left: i32, spent: i32): i32 => (spent >= 0 && spent < left ? left - spent : 0)

/**
 * Whether `runZ3`'s message says that z3 ran and gave up: out of time, out of
 * memory, or killed. One that rejects a line, exits 1 or says nothing did not:
 * the script or the program is wrong.
 *
 * @param error the message `runZ3` failed with
 * @returns whether the questions it was asked count as `unknown`
 */
export const invariantGaveUp = (error: string): boolean =>
  error.indexOf(") did not finish ") >= 0 ||
  error.indexOf('(error "out of memory")') >= 0 ||
  (error.indexOf(") exited ") >= 0 && error.indexOf(") exited 1 ") < 0 && error.indexOf("(error ") < 0)

/**
 * Asks whether every query of each group is contradictory under `lines`: a
 * group's answer is `unsat` when they all are, `sat` when one is, and else `unknown`. The
 * queries share a script, which is faster than one each. A script asks only as
 * many as could all run out their time within what the loop has left; a query
 * with no time left is `unknown`, and so is every query of a script z3 stopped
 * in the middle of, out of memory or of time.
 */
const invariantAsk = (ctx: InvariantCtx, lines: string[], groups: string[][]): Result<string[], string> => {
  const queries: string[] = []
  const owners: i32[] = []
  for (let i = 0; i < groups.length; i++) {
    for (const query of groups[i]) {
      queries.push(query)
      owners.push(i)
    }
  }
  const preamble = `${ctx.lines.join("\n")}\n(assert ${ctx.loop.entered})\n${lines.join("\n")}\n`
  const each = ctx.queryMs
  const answers: string[] = []
  while (answers.length < queries.length) {
    const script: string[] = [`(set-option :timeout ${each})\n${preamble}`]
    const fits = each > 0 ? ctx.leftMs / each : 0
    for (let i: i32 = answers.length; i < queries.length && script.length <= fits; i++) {
      script.push(`(push 1)\n${queries[i]}\n(echo "@@Q${script.length - 1}")\n(check-sat)\n(pop 1)\n`)
    }
    if (script.length === 1) {
      answers.push("unknown")
      continue
    }
    const run = proveAsk(script.join(""), script.length - 1)
    if (run.isErr()) {
      if (!invariantGaveUp(run.error)) {
        return Err(run.error)
      }
      for (let i = 1; i < script.length; i++) {
        ctx.leftMs = invariantLess(ctx.leftMs, each)
        answers.push("unknown")
      }
      continue
    }
    ctx.leftMs = invariantLess(ctx.leftMs, run.value.millis)
    for (const answer of run.value.answers) {
      answers.push(answer.result)
    }
  }
  const out: string[] = groups.map((_) => "unsat")
  for (let i = 0; i < answers.length && i < owners.length; i++) {
    const at = owners[i]
    if (at >= 0 && at < out.length && (out[at] === "unsat" || answers[i] === "sat")) {
      out[at] = answers[i]
    }
  }
  return Ok(out)
}

/**
 * Whether a term depends on a value a turn leaves open. A stated invariant or
 * measure may not: after the next turn it would be about another value of the
 * same name.
 */
const invariantOpen = (ctx: InvariantCtx, term: string): Result<boolean, string> =>
  Ok(invariantReach(ctx, term).orReturn().fresh)

/** What `term` stands for, when it is a name the turn defines. */
const invariantBody = (ctx: InvariantCtx, term: Sexp): Sexp => {
  const def = ctx.defs.get(term.atom)
  return def === undefined ? term : invariantBody(ctx, def)
}

/** Splits an invariant at its conjunctions, so that each is asked about by itself. */
const invariantConjuncts = (ctx: InvariantCtx, term: Sexp, seen: Map<string, boolean>, out: string[]): void => {
  const text = renderSexp(term)
  if (seen.has(text)) {
    return
  }
  seen.set(text, true)
  const body = invariantBody(ctx, term)
  const head = invariantItem(body, 0).atom
  if (head === "and") {
    for (let i = 1; i < body.items.length; i++) {
      invariantConjuncts(ctx, body.items[i], seen, out)
    }
  } else if (head === "ite" && invariantItem(body, 3).atom === "false") {
    invariantConjuncts(ctx, invariantItem(body, 1), seen, out)
    invariantConjuncts(ctx, invariantItem(body, 2), seen, out)
  } else {
    out.push(text)
  }
}

const invariantPush = (out: string[], term: string): void => {
  if (out.length < INVARIANT_GUESSES && out.indexOf(term) < 0) {
    out.push(term)
  }
}

const invariantIsNumber = (sort: string): boolean => sort.startsWith("(_ BitVec ")

/** Finds the comparisons in the loop's test that one of its changed variables can settle. */
const invariantCompares = (
  ctx: InvariantCtx,
  term: Sexp,
  seen: Map<string, boolean>,
  out: InvariantCompare[],
): void => {
  const body = invariantBody(ctx, term)
  const text = renderSexp(body)
  if (body.items.length === 0 || seen.has(text)) {
    return
  }
  seen.set(text, true)
  const head = invariantItem(body, 0).atom
  if (head === "and" || head === "or" || head === "not" || head === "ite") {
    for (const item of body.items) {
      invariantCompares(ctx, item, seen, out)
    }
    return
  }
  const reach = new InvariantReach()
  invariantWalk(ctx, body, reach)
  if (body.items.length !== 3 || reach.fresh || reach.vars.length === 0) {
    return
  }
  const left = renderSexp(invariantItem(body, 1))
  const right = renderSexp(invariantItem(body, 2))
  if (head === "=") {
    // Only a variable says how the two sides of an equality compare, or that they are numbers.
    for (const v of ctx.loop.vars) {
      const isLeft = invariantBody(ctx, invariantItem(body, 1)).atom === v.term
      const isRight = invariantBody(ctx, invariantItem(body, 2)).atom === v.term
      if ((isLeft || isRight) && invariantIsNumber(v.sort)) {
        out.push(new InvariantCompare(left, right, v.signed))
        return
      }
    }
  } else if (head.startsWith("bvs") || head.startsWith("bvu")) {
    out.push(new InvariantCompare(left, right, head.startsWith("bvs")))
  }
}

/**
 * Guesses invariants: each changed number stays on one side of its entry value
 * and of what the test compares it with, and no earlier element made the loop
 * leave.
 */
const invariantGuesses = (ctx: InvariantCtx, compares: InvariantCompare[]): Result<string[], string> => {
  const out: string[] = []
  for (const v of ctx.loop.vars) {
    if (invariantIsNumber(v.sort)) {
      const s = v.signed ? "s" : "u"
      invariantPush(out, `(bv${s}ge ${v.term} ${v.entry})`)
      invariantPush(out, `(bv${s}le ${v.term} ${v.entry})`)
    }
  }
  for (const c of compares) {
    const s = c.signed ? "s" : "u"
    invariantPush(out, `(bv${s}le ${c.left} ${c.right})`)
    invariantPush(out, `(bv${s}ge ${c.left} ${c.right})`)
  }
  // A line may declare the name that the guess binds, and an entry value read it.
  const lines = ctx.lines.join("\n")
  let earlier = "earlier"
  while (lines.indexOf(earlier) >= 0) {
    earlier = `${earlier}_`
  }
  for (const path of ctx.loop.paths) {
    const reach = invariantReach(ctx, path.cond).orReturn()
    if (path.leaves === "" || reach.fresh || reach.vars.length !== 1) {
      continue
    }
    const counter = reach.vars.join("")
    const values: string[] = []
    for (const v of ctx.loop.vars) {
      values.push(v.term === counter ? earlier : v.term)
    }
    const left = invariantAt(ctx, path.cond, values).orReturn()
    for (const v of ctx.loop.vars) {
      if (v.term === counter && invariantIsNumber(v.sort)) {
        const s = v.signed ? "s" : "u"
        const up = `(bv${s}le ${v.entry} ${earlier}) (bv${s}lt ${earlier} ${v.term})`
        const down = `(bv${s}lt ${v.term} ${earlier}) (bv${s}le ${earlier} ${v.entry})`
        invariantPush(out, `(forall ((${earlier} ${v.sort})) (=> (and ${up}) (not ${left})))`)
        invariantPush(out, `(forall ((${earlier} ${v.sort})) (=> (and ${down}) (not ${left})))`)
      }
    }
  }
  return Ok(out)
}

/** Keeps the terms whose answer is `unsat`: nothing contradicts them. */
const invariantProved = (terms: string[], answers: string[]): string[] => {
  const out: string[] = []
  for (let i = 0; i < terms.length && i < answers.length; i++) {
    if (answers[i] === "unsat") {
      out.push(terms[i])
    }
  }
  return out
}

/** Asks which of `terms` hold when the loop is first reached. */
const invariantOnEntry = (ctx: InvariantCtx, terms: string[]): Result<string[], string> => {
  const groups: string[][] = []
  const entries = ctx.loop.vars.map((v) => v.entry)
  for (const term of terms) {
    groups.push([`(assert (not ${invariantAt(ctx, term, entries).orReturn()}))`])
  }
  return invariantAsk(ctx, [], groups)
}

/** Two lists of terms as one. */
const invariantJoined = (first: string[], second: string[]): string[] => {
  const all = first.slice(0)
  for (const term of second) {
    all.push(term)
  }
  return all
}

/** The state a turn starts from: the facts hold, so does the test, and so does what the turn asserts. */
const invariantTurnLines = (ctx: InvariantCtx, facts: string[]): string[] => {
  const lines = facts.map((fact) => `(assert ${fact})`)
  lines.push(`(assert ${ctx.loop.test})`)
  for (const line of ctx.asserts) {
    lines.push(line)
  }
  return lines
}

/** Asks which of the facts hold after a turn that starts where all of them do: one query per fact and path. */
const invariantKept = (ctx: InvariantCtx, facts: string[]): Result<string[], string> => {
  const groups: string[][] = []
  for (const fact of facts) {
    const group: string[] = []
    for (const path of ctx.loop.paths) {
      if (path.leaves === "") {
        group.push(`(assert ${path.cond})\n(assert (not ${invariantAt(ctx, fact, path.next).orReturn()}))`)
      }
    }
    groups.push(group)
  }
  return invariantAsk(ctx, invariantTurnLines(ctx, facts), groups)
}

/**
 * The query that finds a measure below zero; none for an unsigned one. Zero is
 * written `term - term`, since a stated measure comes without its width.
 */
const invariantBelow = (term: string, signed: boolean): string[] => {
  const out: string[] = []
  if (signed) {
    out.push(`(assert (bvslt ${term} (bvsub ${term} ${term})))`)
  }
  return out
}

/** The queries that find a turn after which a measure is no smaller, one per path that goes on. */
const invariantStays = (ctx: InvariantCtx, term: string, signed: boolean): Result<string[], string> => {
  const out: string[] = []
  for (const path of ctx.loop.paths) {
    if (path.leaves === "") {
      const next = invariantAt(ctx, term, path.next).orReturn()
      out.push(`(assert ${path.cond})\n(assert (not (${signed ? "bvslt" : "bvult"} ${next} ${term})))`)
    }
  }
  return Ok(out)
}

/**
 * Finds a measure: the distance between the two sides of a comparison in the
 * test, either way round and in either signedness.
 *
 * Returns "" when none of them is one.
 */
const invariantMeasure = (ctx: InvariantCtx, facts: string[], compares: InvariantCompare[]): Result<string, string> => {
  const terms: string[] = []
  for (const c of compares) {
    invariantPush(terms, `(bvsub ${c.left} ${c.right})`)
    invariantPush(terms, `(bvsub ${c.right} ${c.left})`)
  }
  const groups: string[][] = []
  const owners: string[] = []
  for (const term of terms) {
    groups.push(invariantStays(ctx, term, false).orReturn())
    owners.push(term)
    groups.push(invariantJoined(invariantBelow(term, true), invariantStays(ctx, term, true).orReturn()))
    owners.push(term)
  }
  const answers = invariantAsk(ctx, invariantTurnLines(ctx, facts), groups).orReturn()
  for (let i = 0; i < answers.length && i < owners.length; i++) {
    if (answers[i] === "unsat") {
      return Ok(owners[i])
    }
  }
  return Ok("")
}

/**
 * The equalities between changed variables, `v = u` and `v = u + 1`, that hold
 * once the test has failed. What a turn asserts is left out: no turn is run
 * from there, and a turn may assert what holds only while the test does.
 */
const invariantEqualities = (ctx: InvariantCtx, facts: string[]): Result<string[], string> => {
  const guesses: string[] = []
  for (const v of ctx.loop.vars) {
    const sort = invariantParse(v.sort).orReturn()
    for (const u of ctx.loop.vars) {
      if (v.term !== u.term && v.sort === u.sort && invariantIsNumber(v.sort)) {
        if (guesses.indexOf(`(= ${u.term} ${v.term})`) < 0) {
          invariantPush(guesses, `(= ${v.term} ${u.term})`)
        }
        invariantPush(guesses, `(= ${v.term} (bvadd ${u.term} (_ bv1 ${invariantItem(sort, 2).atom})))`)
      }
    }
  }
  const groups: string[][] = []
  for (const guess of guesses) {
    groups.push([`(assert (not ${ctx.loop.test}))\n(assert (not ${guess}))`])
  }
  const lines = facts.map((fact) => `(assert ${fact})`)
  return Ok(invariantProved(guesses, invariantAsk(ctx, lines, groups).orReturn()))
}

/** Which answer to report, or -1 when all are `unsat`: a counterexample before a question z3 could not settle. */
const invariantWorst = (answers: string[]): i32 => {
  const wrong = answers.indexOf("sat")
  return wrong >= 0 ? wrong : answers.findIndex((answer) => answer !== "unsat")
}

/** An answer that names what failed. `says` is what z3 disproved, and `asks` the same as something it was asked. */
const invariantFailed = (
  loop: InvariantLoop,
  stated: InvariantStated,
  step: string,
  result: string,
  says: string,
  asks: string,
): InvariantAnswer => {
  const answer = new InvariantAnswer()
  const at = `${step} ${step === "on entry" ? "to" : "of"} the loop at ${loop.place}`
  answer.name = stated.name
  answer.step = step
  answer.place = stated.place
  answer.reason =
    result === "unknown" ? `z3 could not tell whether ${stated.name} ${asks} ${at}` : `${stated.name} ${says} ${at}`
  return answer
}

/** The answer for a stated invariant or measure that `invariantOpen` refuses. No step has run, so it names none. */
const invariantLeftOpen = (loop: InvariantLoop, stated: InvariantStated): InvariantAnswer => {
  const answer = new InvariantAnswer()
  answer.name = stated.name
  answer.place = stated.place
  answer.reason = `${stated.name} depends on a value that a turn of the loop at ${loop.place} leaves open`
  return answer
}

/**
 * Finds what a loop keeps true and why it ends. Asks z3 for no more than 5
 * seconds a question and 60 seconds a loop.
 *
 * @param loop the loop
 * @returns what is known of it, or why it is not understood; `Err` when z3
 *   cannot run or `loop` is not a description z3 can read, a bug in the caller
 */
export const invariantSolve = (loop: InvariantLoop): Result<InvariantAnswer, string> =>
  invariantSolveWithin(loop, INVARIANT_QUERY_MS, INVARIANT_LOOP_MS)

/**
 * `invariantSolve` with its own time limits.
 *
 * @param loop the loop
 * @param queryMs how long z3 may take over one question, in milliseconds
 * @param loopMs how long it may take over all of them
 * @returns as `invariantSolve` does
 */
export const invariantSolveWithin = (
  loop: InvariantLoop,
  queryMs: i32,
  loopMs: i32,
): Result<InvariantAnswer, string> => {
  const ctx = invariantRead(loop, queryMs, loopMs).orReturn()
  const first = loop.late ? "after the first turn" : "on entry"
  const stated: string[] = []
  const owners: InvariantStated[] = []
  for (const inv of loop.invariants) {
    if (invariantOpen(ctx, inv.term).orReturn()) {
      return Ok(invariantLeftOpen(loop, inv))
    }
    const parts: string[] = []
    invariantConjuncts(ctx, invariantParse(inv.term).orReturn(), new Map<string, boolean>(), parts)
    for (const part of parts) {
      stated.push(part)
      owners.push(inv)
    }
  }
  const entry = invariantOnEntry(ctx, stated).orReturn()
  const wrong = invariantWorst(entry)
  if (wrong >= 0 && wrong < owners.length && wrong < entry.length) {
    return Ok(invariantFailed(loop, owners[wrong], first, entry[wrong], "does not hold", "holds"))
  }

  const compares: InvariantCompare[] = []
  invariantCompares(ctx, invariantParse(loop.test).orReturn(), new Map<string, boolean>(), compares)
  const made = invariantGuesses(ctx, compares)
    .orReturn()
    .filter((guess) => stated.indexOf(guess) < 0)
  let guesses = invariantProved(made, invariantOnEntry(ctx, made).orReturn())
  let facts = stated
  let settled = false
  while (!settled) {
    facts = invariantJoined(stated, guesses)
    const kept = invariantKept(ctx, facts).orReturn()
    const ours: string[] = []
    const others: string[] = []
    for (let i = 0; i < kept.length; i++) {
      if (i < stated.length) {
        ours.push(kept[i])
      } else {
        others.push(kept[i])
      }
    }
    const left = invariantProved(guesses, others)
    settled = left.length === guesses.length
    // With fewer facts a counterexample stays one. An `unknown` may be owed to a guess that is now dropped.
    const broken = invariantWorst(ours)
    if (broken >= 0 && broken < owners.length && broken < ours.length && (settled || ours[broken] === "sat")) {
      return Ok(invariantFailed(loop, owners[broken], "after a turn", ours[broken], "does not hold", "holds"))
    }
    guesses = left
  }

  const answer = new InvariantAnswer()
  const measure = loop.measure
  if (measure !== null) {
    if (invariantOpen(ctx, measure.term).orReturn()) {
      return Ok(invariantLeftOpen(loop, measure))
    }
    const queries = [
      invariantBelow(measure.term, measure.signed),
      invariantStays(ctx, measure.term, measure.signed).orReturn(),
    ]
    const answers = invariantAsk(ctx, invariantTurnLines(ctx, facts), queries).orReturn()
    const worst = invariantWorst(answers)
    if (worst >= 0 && worst < answers.length) {
      const result = answers[worst]
      return Ok(
        worst === 0
          ? invariantFailed(
              loop,
              measure,
              "at the start of a turn",
              result,
              "can be below zero",
              "stays at or above zero",
            )
          : invariantFailed(loop, measure, "after a turn", result, "is not always smaller", "is smaller"),
      )
    }
    answer.measure = measure.term
  } else if (loop.paths.some((path) => path.leaves === "")) {
    answer.measure = invariantMeasure(ctx, facts, compares).orReturn()
    if (answer.measure === "") {
      answer.reason = `no measure found for the loop at ${loop.place}`
      answer.place = loop.place
      return Ok(answer)
    }
  }
  answer.facts = facts
  answer.after.push(`(not ${loop.test})`)
  for (const equality of invariantEqualities(ctx, facts).orReturn()) {
    answer.after.push(equality)
  }
  return Ok(answer)
}
