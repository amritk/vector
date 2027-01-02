/**
 * `prove/conform` — vector's model of a function, held to the compiled one.
 *
 * A proof is about the model in `prove/smt`, and a mistake there would prove
 * the wrong thing. So every function a claim calls, and the claim itself, is
 * also compiled and run: on an input z3 picks for each branch, on one for
 * each panic, and on the corners of its parameters' ranges. The model's
 * answer and the binary's must be the same on every one. When the function is
 * too much for z3 in one script, the model is evaluated on fixed inputs, and
 * z3 is asked alone about each branch none of them reaches. A corner or a
 * branch that stays undecided is refused, never left out.
 */

import { basename, dirname, joinPath, makeTempDir, realpathOrNull, relativePath } from "../core/fs"
import { runProcess } from "../core/process"
import { QueryAnswer } from "../core/smt"
import { emitQuote } from "../spec/emit/lit"
import { runNishLinkArgv, runRemove } from "../spec/run/run"
import { proveAsk } from "./ask"
import { PROVE_ENUM, ProveEnum, ProveFn, ProveProgram } from "./program"
import {
  ProveCtx,
  ProvePanic,
  ProveVal,
  proveAnyOf,
  proveApply,
  proveBase,
  proveDef,
  proveInputs,
  proveIsBytes,
  proveRange,
  proveSignedLiteral,
  proveSort,
  proveWidth,
} from "./smt"

/** The most branches and panics of one function that are sampled; one with more is refused. */
const PROVE_MAX_ARMS: i32 = 200
/** How many inputs are taken from the corners of the parameters' ranges. */
const PROVE_CORNERS: i32 = 16
/** How many more inputs the model is evaluated on when z3 cannot unroll the function. */
const PROVE_SPREAD: i32 = 50
/** 2^32: dividing a u64 by it leaves the upper half. Written so because a linter that takes this for JavaScript refuses a shift by 32. */
const PROVE_HALF: u64 = 4294967296
/** What each sampling script starts with. Past its memory z3 answers with an error; without a cap the system kills it. */
const PROVE_LIMITS: string = "(set-option :memory_max_size 1500)\n(set-option :timeout 2500)\n"
/** The most milliseconds the build of the samples' program may take. */
const PROVE_BUILD_MS: i32 = 120000
/** The most milliseconds one sample may run. */
const PROVE_RUN_MS: i32 = 10000
/** What a sample expects when the model panics. */
const PROVE_PANICS: string = "a panic"
/** What a sample of a function that returns nothing expects when the model does not panic. */
const PROVE_RETURNED: string = "returned"
/** The argument a sample gives for a string, whose text nothing modelled can depend on. */
const PROVE_MESSAGE: string = '"a message"'

/** One input to run, and what the model answers for it. */
export class ProveSample {
  /** The function run. */
  fn: ProveFn
  /** Its arguments, as Nish literals. */
  args: string[]
  /** What the model answers: the printed value, `returned` for none, or `a panic`. */
  expected: string

  /**
   * Makes a sample.
   *
   * @param fn the function run
   * @param args its arguments, as Nish literals
   * @param expected what the model answers
   */
  constructor(fn: ProveFn, args: string[], expected: string) {
    this.fn = fn
    this.args = args
    this.expected = expected
  }
}

/**
 * A z3 value as Nish writes it: `#xff` as a `u8` is `255`.
 *
 * @param type the Nish type
 * @param atom the value z3 printed
 * @returns the literal, or "" when the value is not one of the type
 */
export const proveShow = (type: string, atom: string): string => {
  if (type === "boolean") {
    return atom === "true" || atom === "false" ? atom : ""
  }
  if (!atom.startsWith("#x") || toI32(atom.length) !== 2 + proveWidth(type) / 4) {
    return ""
  }
  let v: u64 = 0
  for (let i = 2; i < atom.length; i++) {
    const c = atom.charCodeAt(i)
    const digit = c >= 48 && c <= 57 ? c - 48 : c >= 97 && c <= 102 ? c - 87 : -1
    if (digit < 0) {
      return ""
    }
    v = (v << 4) | toU64(digit)
  }
  const base = proveBase(type)
  return base === "i32" ? `${toI32(v)}` : base === "i64" ? `${toI64(v)}` : `${v}`
}

/**
 * The value a run-time 0 that is no member of an enum is written as. A cast or
 * a literal is refused; an array is what such a 0 comes from.
 */
const proveZeroOf = (e: ProveEnum): string => `new Array<${e.name}>(1)[0]`

/** An enum's value as Nish writes it: the first member that has it, `Kind.Mid`; "" for none. */
const proveShowEnum = (e: ProveEnum, value: string): string => {
  const members = e.members
  const values = e.values
  for (let i = 0; i < members.length && i < values.length; i++) {
    if (`${values[i]}` === value) {
      return `${e.name}.${members[i]}`
    }
  }
  return value === "0" ? proveZeroOf(e) : ""
}

/**
 * What to read from a model to show a value: the value, or the length and each
 * byte of a `u8[]`; nothing for a string or for no value.
 *
 * @param c the context, which an array's parts are defined in
 * @param v the value
 * @returns the names to pass to `get-value`, and then to `proveShowRead`
 */
export const proveReads = (c: ProveCtx, v: ProveVal): string[] => {
  if (v.term.length === 0) {
    return []
  }
  if (!proveIsBytes(v.type)) {
    return [v.term]
  }
  const names: string[] = [proveDef(c, "(_ BitVec 32)", `(bytesLen ${v.term})`)]
  for (let k = 0; k < c.longest; k++) {
    names.push(proveDef(c, "(_ BitVec 8)", `(select (bytesAt ${v.term}) (_ bv${k} 32))`))
  }
  return names
}

/**
 * The value a model gives, as Nish writes it: `[1, 255]` for a `u8[]`.
 *
 * @param program the program, which declares the enums
 * @param type the Nish type
 * @param names what `proveReads` answered for the value
 * @param a the answer that holds the model
 * @returns the literal, or "" when the model leaves out part of it
 */
export const proveShowRead = (program: ProveProgram, type: string, names: string[], a: QueryAnswer): string => {
  if (type === "string" || type === "void") {
    return type === "void" ? PROVE_RETURNED : PROVE_MESSAGE
  }
  if (names.length === 0) {
    return ""
  }
  const e = program.enumOf(type)
  if (e !== null) {
    return proveShowEnum(e, proveShow("i32", a.value(names[0]) ?? ""))
  }
  if (!proveIsBytes(type)) {
    return proveShow(type, a.value(names[0]) ?? "")
  }
  const size = proveShow("u32", a.value(names[0]) ?? "")
  const bytes: string[] = []
  for (let k = 1; k < names.length && `${bytes.length}` !== size; k++) {
    const byte = proveShow("u8", a.value(names[k]) ?? "")
    if (byte === "") {
      return ""
    }
    bytes.push(byte)
  }
  return `${bytes.length}` === size ? `[${bytes.join(", ")}]` : ""
}

/**
 * `f(a = 1, b = 2)`, for a report.
 *
 * @param fn the function
 * @param args its arguments, as Nish literals
 * @returns the call
 */
export const proveCallText = (fn: ProveFn, args: string[]): string => {
  const parts: string[] = []
  for (let i = 0; i < args.length && i < fn.params.length; i++) {
    parts.push(`${fn.params[i]} = ${args[i]}`)
  }
  return `${fn.name}(${parts.join(", ")})`
}

/** The `j`th corner of a type's range, as an SMT term: the ends, zero, and the halves. */
const proveCorner = (type: string, j: u32): string => {
  const ends = proveRange(type)
  if (ends.length === 2) {
    // One past an end is not in the range, so z3 finds no such input and the corner is left out.
    const end = j % 2 === 0 ? ends[0] : ends[1]
    return j % 4 < 2 ? end : `(${j % 2 === 0 ? "bvadd" : "bvsub"} ${end} (_ bv${(j % 16) / 4 + 1} 32))`
  }
  if (type === "boolean") {
    return j % 2 === 0 ? "false" : "true"
  }
  const w = proveWidth(type)
  const top = `(bvshl (_ bv1 ${w}) (_ bv${toU32(w) - 1} ${w}))`
  const half = `(bvshl (_ bv1 ${w}) (_ bv${w / 2} ${w}))`
  const k = j % 9
  if (k < 4) {
    return `(_ bv${k} ${w})`
  }
  return k === 4
    ? `(bvnot (_ bv0 ${w}))`
    : k === 5
      ? top
      : k === 6
        ? `(bvnot ${top})`
        : k === 7
          ? half
          : `(bvnot ${half})`
}

/** The `j`th corner of an enum: a member, or 0. */
const proveEnumCorner = (e: ProveEnum, j: u32): string => {
  const values = e.values
  const turns = toU32(values.length) + 1
  const at = turns !== 0 ? toI32(j % turns) : 0
  return proveSignedLiteral(`${at >= 0 && at < values.length ? values[at] : 0}`)
}

/** The bytes of the `j`th corner of a `u8[]` of at most `most`: full, empty, or one off either, of rising or extreme bytes. */
const proveBytesCorner = (most: i32, j: u32): i32[] => {
  const by = j % 4
  const size = by === 0 ? most : by === 1 ? 0 : by === 2 ? Math.min(1, most) : most > 0 ? most - 1 : 0
  const fill = (j / 4) % 4
  const bytes: i32[] = []
  for (let k: i32 = 0; k < size; k++) {
    bytes.push(fill === 0 ? (k + 1) % 256 : fill === 1 ? 255 : fill === 2 ? 0 : k % 2 === 0 ? 128 : 127)
  }
  return bytes
}

/** That `v` is the `j`th corner of its type. */
const provePin = (c: ProveCtx, type: string, v: string, j: u32): string => {
  if (type === "string") {
    return "true"
  }
  const e = c.program.enumOf(type)
  if (e !== null) {
    return `(= ${v} ${proveEnumCorner(e, j)})`
  }
  if (!proveIsBytes(type)) {
    return `(= ${v} ${proveCorner(type, j)})`
  }
  const bytes = proveBytesCorner(c.program.maxLength, j)
  const pins: string[] = [`(= (bytesLen ${v}) (_ bv${bytes.length} 32))`]
  for (let k = 0; k < bytes.length; k++) {
    pins.push(`(= (select (bytesAt ${v}) (_ bv${k} 32)) (_ bv${bytes[k]} 8))`)
  }
  return `(and ${pins.join(" ")})`
}

/**
 * The `n`th number of a fixed sequence with no pattern to it, so that a run
 * repeats exactly: SplitMix64's steps, with multipliers short enough for biome.
 */
const proveMix = (n: u64): u64 => {
  let z: u64 = (n + 1) * 0x1e3779b97f4a7d
  z = (z ^ (z >> 30)) * 0x1f58476d1ce4e5
  z = (z ^ (z >> 27)) * 0x14d049bb133111
  return z ^ (z >> 31)
}

/** A value of a type made from a number: of an integer, one of any size up to its width, and half of them negated. */
const proveSpread = (type: string, n: u64): string => {
  const mixed = proveMix(n)
  const ends = proveRange(type)
  if (ends.length === 2) {
    const span = `(bvadd (bvsub ${ends[1]} ${ends[0]}) (_ bv1 32))`
    return `(bvadd ${ends[0]} (bvurem (_ bv${mixed / PROVE_HALF} 32) ${span}))`
  }
  if (type === "boolean") {
    return mixed % 2 === 0 ? "false" : "true"
  }
  const w = proveWidth(type)
  const more = proveMix(mixed)
  const shift = `(bvurem (_ bv${more % 128} ${w}) (_ bv${w} ${w}))`
  const size = `(bvlshr (_ bv${mixed >> (64 - toU64(w))} ${w}) ${shift})`
  return more / PROVE_HALF < 2147483648 ? size : `(bvneg ${size})`
}

/** The bytes of a `u8[]` of at most `most` made from a number. */
const proveBytesSpread = (most: i32, n: u64): i32[] => {
  const mixed = proveMix(n)
  const sizes = toU64(most) + 1
  const size = sizes !== 0 ? toI32(mixed % sizes) : 0
  const bytes: i32[] = []
  for (let k: i32 = 0; k < size; k++) {
    bytes.push(toI32(proveMix(mixed + toU64(k)) % 256))
  }
  return bytes
}

/** The `j`th literal input for parameter `i`, as an SMT term: the corner the first script pins it to, and then the spread. */
const proveLiteralOf = (c: ProveCtx, type: string, i: i32, j: i32, corner: u32): string => {
  const isCorner = j < PROVE_CORNERS
  const n = toU64(j) * 64 + toU64(i)
  const e = c.program.enumOf(type)
  if (e !== null) {
    return proveEnumCorner(e, isCorner ? corner : toU32(proveMix(n) / PROVE_HALF))
  }
  if (!proveIsBytes(type)) {
    return isCorner ? proveCorner(type, corner) : proveSpread(type, n)
  }
  const most = c.program.maxLength
  const bytes = isCorner ? proveBytesCorner(most, corner) : proveBytesSpread(most, n)
  let at = "((as const (Array (_ BitVec 32) (_ BitVec 8))) #x00)"
  for (let k = 0; k < bytes.length; k++) {
    at = `(store ${at} (_ bv${k} 32) (_ bv${bytes[k]} 8))`
  }
  return `(bytes (_ bv${bytes.length} 32) ${at})`
}

/** One query of a script: `assertion`, and the values to read when it is sat. */
const proveQuery = (id: i32, assertion: string, values: string[]): string =>
  `(push 1)\n(assert ${assertion})\n(echo "@@Q${id}")\n(check-sat)\n(get-value (${values.join(" ")}))\n(pop 1)`

/** The sample an answer describes; null when z3 left out a value. */
const proveSampleOf = (
  program: ProveProgram,
  fn: ProveFn,
  a: QueryAnswer,
  vars: string[][],
  ret: string[],
  panic: string,
): ProveSample | null => {
  const args: string[] = []
  for (let i = 0; i < vars.length && i < fn.types.length; i++) {
    args.push(proveShowRead(program, fn.types[i], vars[i], a))
  }
  const panics = a.value(panic) ?? ""
  const expected = panics === "true" ? PROVE_PANICS : proveShowRead(program, fn.returns, ret, a)
  for (const arg of args) {
    if (arg.length === 0) {
      return null
    }
  }
  return expected.length === 0 || panics.length === 0 ? null : new ProveSample(fn, args, expected)
}

/** One condition per place that panics and way it does, however often a loop or a call visits it. */
const provePanicSites = (panics: ProvePanic[]): string[] => {
  const sites: string[] = []
  const terms: string[] = []
  for (const p of panics) {
    const site = `${p.place} ${p.what}`
    const at = toI32(sites.indexOf(site))
    if (at >= 0 && at < terms.length) {
      terms[at] = `${terms[at]} ${p.term}`
    } else {
      sites.push(site)
      terms.push(p.term)
    }
  }
  const asks: string[] = []
  for (const t of terms) {
    asks.push(`(or ${t})`)
  }
  return asks
}

/**
 * Whether z3 ran out of memory or time, as against crashing, refusing the
 * script or not running at all: then a smaller script may still be answered.
 * A status of 137 is the system killing it for its memory.
 *
 * @param error what `proveAsk` failed with
 * @returns true when the script was too much for z3
 */
export const proveSpent = (error: string): boolean =>
  error.indexOf("out of memory") >= 0 || error.indexOf(" did not finish ") >= 0 || error.indexOf(" exited 137 ") >= 0

/** The sampling of one function: its model, the branches to reach, and the samples found. */
class ProveSampling {
  c: ProveCtx
  fn: ProveFn
  args: ProveVal[]
  /** For each branch and panic, the condition that it is reached. */
  branches: string[] = []
  /** For each of `branches`, whether an input reaches it or z3 says that none does. */
  settled: boolean[] = []
  /** For each input made of corners, whether it is a sample or z3 says that the model does not allow it. */
  cornered: boolean[] = []
  /** What to read for each argument, and for the answer. */
  vars: string[][] = []
  answer: string[] = []
  out: ProveSample[]

  constructor(c: ProveCtx, fn: ProveFn, args: ProveVal[], out: ProveSample[]) {
    this.c = c
    this.fn = fn
    this.args = args
    this.out = out
  }

  /** Every name to read from a model. */
  values(): string[] {
    const values: string[] = []
    for (const names of this.vars) {
      for (const name of names) {
        values.push(name)
      }
    }
    for (const name of this.answer) {
      values.push(name)
    }
    values.push("panics")
    return values
  }

  /** Adds the sample an answer describes. */
  add(a: QueryAnswer): Result<boolean, string> {
    const sample = proveSampleOf(this.c.program, this.fn, a, this.vars, this.answer, "panics")
    if (sample === null) {
      return Err(`z3 gave an input for ${this.fn.name} that vector cannot read, a bug in vector`)
    }
    this.out.push(sample)
    return Ok(true)
  }

  /** Records that branch `i` needs no further question. */
  settle(i: i32): void {
    if (i >= 0 && i < this.settled.length) {
      this.settled[i] = true
    }
  }

  /** Records that the `j`th input made of corners needs no further question. */
  corner(j: i32): void {
    if (j >= 0 && j < this.cornered.length) {
      this.cornered[j] = true
    }
  }

  /** Whether the `j`th input is one made of corners that is settled. */
  isCornered(j: i32): boolean {
    return j >= 0 && j < this.cornered.length && this.cornered[j]
  }

  /** Whether every branch and every corner is settled. */
  done(): boolean {
    return this.settled.indexOf(false) < 0 && this.cornered.indexOf(false) < 0
  }
}

/** The number that picks the corner of each parameter in the `j`th input made of corners. */
const proveCornerTurns = (j: i32, count: i32): u32[] => {
  const turns: u32[] = []
  let step: u32 = 1
  for (let i: i32 = 0; i < count; i++) {
    turns.push(toU32(j) * step + toU32(i))
    step = step * 2 + 1
  }
  return turns
}

/** What z3 answers to one sampling script of `count` queries: nothing when that is too much for it. */
const proveSampleAsk = (script: string, count: i32): Result<QueryAnswer[], string> => {
  const run = proveAsk(`${PROVE_LIMITS}${script}\n`, count)
  if (run.isErr()) {
    const none: QueryAnswer[] = []
    return proveSpent(run.error) ? Ok(none) : Err(run.error)
  }
  return Ok(run.value.answers)
}

/** Asks about every branch, and for the corners, in one script; either stays unsettled when that is too much for z3. */
const proveSampleAtOnce = (s: ProveSampling): Result<boolean, string> => {
  const values = s.values()
  const queries: string[] = []
  for (const branch of s.branches) {
    queries.push(proveQuery(toI32(queries.length), branch, values))
  }
  const first = queries.length
  for (let j: i32 = 0; j < PROVE_CORNERS; j++) {
    const pins: string[] = ["true"]
    const turns = proveCornerTurns(j, toI32(s.args.length))
    for (let i = 0; i < s.args.length && i < s.fn.types.length && i < turns.length; i++) {
      pins.push(provePin(s.c, s.fn.types[i], s.args[i].term, turns[i]))
    }
    queries.push(proveQuery(toI32(queries.length), `(and ${pins.join(" ")})`, values))
  }
  const script = `${s.c.lines.join("\n")}\n${queries.join("\n")}`
  const answers = proveSampleAsk(script, toI32(queries.length)).orReturn()
  for (let i = 0; i < answers.length; i++) {
    const a = answers[i]
    if (a.result === "sat") {
      s.add(a).orReturn()
    }
    if (a.result === "sat" || a.result === "unsat") {
      if (i < first) {
        s.settle(toI32(i))
      } else {
        s.corner(toI32(i - first))
      }
    }
  }
  return Ok(true)
}

/**
 * Evaluates the model on literal inputs, which needs no search, and settles the
 * branches they reach. An input is defined where the model declares it, so the
 * model's own assertions drop one it does not allow and one that overruns a loop.
 * A corner that is already a sample is asked about again only for the branches it
 * reaches, and one that z3 cannot evaluate is refused.
 */
const proveSampleLiterals = (s: ProveSampling): Result<boolean, string> => {
  const c = s.c
  const values = s.values()
  const reached: string[] = []
  const branches: string[] = []
  for (const branch of s.branches) {
    const name = `branch${reached.length}`
    reached.push(name)
    values.push(name)
    branches.push(`(define-fun ${name} () Bool ${branch})`)
  }
  // Where the model declares each parameter, and how a definition in its place begins.
  const declared: i32[] = []
  const heads: string[] = []
  for (const arg of s.args) {
    const sort = proveSort(arg.type)
    declared.push(toI32(c.lines.indexOf(`(declare-const ${arg.term} ${sort})`)))
    heads.push(`(define-fun ${arg.term} () ${sort}`)
  }
  const script: string[] = []
  const count = PROVE_CORNERS + PROVE_SPREAD
  for (let j: i32 = 0; j < count; j++) {
    const lines = c.lines.slice(0)
    const turns = proveCornerTurns(j, toI32(s.args.length))
    for (let i = 0; i < s.fn.types.length && i < declared.length && i < heads.length && i < turns.length; i++) {
      const at = declared[i]
      const define = `${heads[i]} ${proveLiteralOf(c, s.fn.types[i], toI32(i), j, turns[i])})`
      if (at >= 0 && at < lines.length) {
        lines[at] = define
      }
    }
    script.push(`(push 1)\n${lines.join("\n")}\n${branches.join("\n")}`)
    script.push(`(echo "@@Q${j}")\n(check-sat)\n(get-value (${values.join(" ")}))\n(pop 1)`)
  }
  const answers = proveSampleAsk(script.join("\n"), count).orReturn()
  for (let j = 0; j < answers.length; j++) {
    const a = answers[j]
    if (a.result === "sat") {
      if (!s.isCornered(toI32(j))) {
        s.add(a).orReturn()
      }
      for (let i = 0; i < reached.length; i++) {
        const value = a.value(reached[i])
        if (value !== null && value === "true") {
          s.settle(toI32(i))
        }
      }
    }
    if (a.result === "sat" || a.result === "unsat") {
      s.corner(toI32(j))
    }
  }
  return s.cornered.indexOf(false) < 0
    ? Ok(true)
    : Err(`z3 cannot evaluate ${s.fn.name} at a corner of its parameters' ranges, so it was not run there`)
}

/**
 * Asks about one branch in a script of its own: whether z3 settled it. The
 * script has no `push`, which would turn off most of z3's simplification and
 * with it the answer.
 */
const proveSampleBranch = (s: ProveSampling, branch: string): Result<boolean, string> => {
  const query = `(assert ${branch})\n(echo "@@Q0")\n(check-sat)\n(get-value (${s.values().join(" ")}))`
  for (const a of proveSampleAsk(`${s.c.lines.join("\n")}\n${query}`, 1).orReturn()) {
    if (a.result === "sat") {
      return s.add(a)
    }
    if (a.result === "unsat") {
      return Ok(true)
    }
  }
  return Ok(false)
}

/** Asks about each branch left on its own, and refuses when z3 cannot settle one. */
const proveSampleAlone = (s: ProveSampling): Result<boolean, string> => {
  for (let i = 0; i < s.branches.length && i < s.settled.length; i++) {
    if (!s.settled[i] && !proveSampleBranch(s, s.branches[i]).orReturn()) {
      return Err(`z3 cannot say whether a branch of ${s.fn.name} is reached, so it was not run there`)
    }
  }
  return Ok(true)
}

/**
 * Picks the inputs a function is run on: one per branch and per panic that
 * can be reached, and the corners of its parameters' ranges. When z3 cannot
 * settle every branch and corner in one script, the corners and a fixed spread
 * of other values are evaluated in the model, and z3 is asked alone about each
 * branch that none of them reaches.
 *
 * @param program the program
 * @param fn the function
 * @param out the list the samples are added to
 * @returns `Ok(true)`, or `Err` when the function has no model, has too many
 *   branches, or z3 cannot say whether a branch is reachable or what the
 *   answer is at a corner
 */
export const proveSamples = (program: ProveProgram, fn: ProveFn, out: ProveSample[]): Result<boolean, string> => {
  const c = new ProveCtx(program, false)
  const args = proveInputs(c, fn).orReturn()
  const ret = proveApply(c, fn, args, "true").orReturn()
  // Past the last turn of a loop that was unrolled, the model has no answer to compare.
  c.lines.push(`(assert (not ${proveAnyOf(c.overruns)}))`)
  const s = new ProveSampling(c, fn, args, out)
  s.branches = provePanicSites(c.panics)
  c.lines.push(`(define-fun panics () Bool ${proveAnyOf(c.panics)})`)
  // Read by name: the answer itself may be a literal, which a model has no value for.
  const held = ret.type === "void" ? ret : new ProveVal(ret.type, proveDef(c, proveSort(ret.type), ret.term))
  s.answer = proveReads(c, held)
  for (const arm of c.arms) {
    s.branches.push(`(and ${arm} (not panics))`)
  }
  const count = s.branches.length
  if (count > PROVE_MAX_ARMS) {
    return Err(`${fn.name} has ${count} branches and panics, and vector samples at most ${PROVE_MAX_ARMS}`)
  }
  for (const _ of s.branches) {
    s.settled.push(false)
  }
  for (let j: i32 = 0; j < PROVE_CORNERS; j++) {
    s.cornered.push(false)
  }
  for (const v of args) {
    s.vars.push(proveReads(c, v))
  }
  const before = out.length
  proveSampleAtOnce(s).orReturn()
  if (!s.done()) {
    proveSampleLiterals(s).orReturn()
    proveSampleAlone(s).orReturn()
  }
  return out.length > before ? Ok(true) : Err(`z3 found no input to run ${fn.name} on`)
}

/** What the program prints a `u8[]` with, as `proveShowRead` shows it. */
const PROVE_SHOW_BYTES: string =
  'const showBytes = (xs: readonly u8[]): string => {\n  const parts: string[] = []\n  for (const x of xs) parts.push(`${x}`)\n  return `[${parts.join(", ")}]`\n}\n\n'

/** What the program prints an enum with, as `proveShowEnum` shows it. */
const proveShowerText = (e: ProveEnum): string => {
  const lines: string[] = [`const show${e.name} = (k: ${e.name}): string => {`]
  for (const member of e.members) {
    lines.push(`  if (k === ${e.name}.${member}) return "${e.name}.${member}"`)
  }
  lines.push(`  return k === ${proveZeroOf(e)} ? "${proveZeroOf(e)}" : "no member"`)
  return `${lines.join("\n")}\n}\n`
}

/** A type as a program writes it: one of a modelled enum is its name. */
const proveWritten = (type: string): string => (type.startsWith(PROVE_ENUM) ? type.substring(PROVE_ENUM.length) : type)

/** What the program in `dir` imports an enum from. */
const proveEnumFrom = (program: ProveProgram, dir: string, e: ProveEnum): string => {
  const modules = program.modules
  const at = e.module
  const path = at >= 0 && at < modules.length ? modules[at].path : ""
  const stem = path.endsWith(".ts") ? path.substring(0, path.length - 3) : path
  return stem.startsWith("std/")
    ? `nish/${stem.substring(4)}`
    : relativePath(dir, joinPath(dirname(realpathOrNull(path) ?? path), basename(stem)))
}

/** Imports the enum `type` is, if it is one, the first time it is met. */
const proveUseEnum = (
  program: ProveProgram,
  dir: string,
  type: string,
  enums: string[],
  imports: string[],
): ProveEnum | null => {
  const e = program.enumOf(type)
  if (e !== null && enums.indexOf(e.name) < 0) {
    enums.push(e.name)
    imports.push(`import { ${e.name} } from ${emitQuote(proveEnumFrom(program, dir, e))}`)
  }
  return e
}

/** The program that runs sample `argv[1]` and prints its answer. */
const proveRunnerText = (program: ProveProgram, dir: string, samples: ProveSample[]): Result<string, string> => {
  if (program.modules.length === 0) {
    return Err("the program has no modules")
  }
  const entry = program.modules[0]
  const real = realpathOrNull(entry.path)
  if (real === null) {
    return Err(`cannot resolve ${entry.path}`)
  }
  const symbols: string[] = []
  const imports: string[] = []
  const calls: string[] = []
  let shows = ""
  const enums: string[] = []
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i]
    let at = toI32(symbols.indexOf(s.fn.symbol))
    if (at < 0) {
      at = toI32(symbols.length)
      symbols.push(s.fn.symbol)
      let from = joinPath(dirname(real), basename(real).substring(0, basename(real).indexOf(".ts")))
      if (s.fn.module !== 0) {
        for (const m of entry.imports) {
          if (m.target === `function @${s.fn.symbol}`) {
            from = m.from.startsWith(".") ? joinPath(dirname(real), m.from) : m.from
          }
        }
      }
      const spec = from.startsWith("/") ? relativePath(dir, proveNormalize(from)) : from
      imports.push(`import { ${s.fn.name} as run${at} } from ${emitQuote(spec)}`)
    }
    const names: string[] = []
    calls.push(`  if (which === "${i}") {`)
    for (let k = 0; k < s.args.length && k < s.fn.types.length; k++) {
      calls.push(`    const a${k}: ${proveWritten(s.fn.types[k])} = ${s.args[k]}`)
      names.push(`a${k}`)
    }
    for (const type of s.fn.types) {
      proveUseEnum(program, dir, type, enums, imports)
    }
    const shown = proveUseEnum(program, dir, s.fn.returns, enums, imports)
    const answer = `run${at}(${names.join(", ")})`
    const bytes = proveIsBytes(s.fn.returns)
    const show = bytes ? "showBytes" : shown !== null ? `show${shown.name}` : ""
    if (s.fn.returns === "void") {
      calls.push(`    ${answer}\n    console.log("${PROVE_RETURNED}")`)
    } else {
      calls.push(`    console.log(\`\${${show}(${answer})}\`)`)
    }
    shows = bytes ? PROVE_SHOW_BYTES : shows
    calls.push("  }")
  }
  for (const name of enums) {
    const e = program.enumOf(`${PROVE_ENUM}${name}`)
    shows = e === null ? shows : `${shows}${proveShowerText(e)}\n`
  }
  return Ok(
    `${imports.join("\n")}\n\n${shows}export const main = (): i32 => {\n  const which = process.argv.length > 1 ? process.argv[1] : ""\n${calls.join("\n")}\n  return 0\n}\n`,
  )
}

/** An absolute path with its `.` and `..` parts resolved, as `relativePath` needs it. */
const proveNormalize = (path: string): string => {
  const kept: string[] = []
  let start = 0
  const text = `${path}/`
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) !== 47) {
      continue
    }
    const part = text.substring(start, i)
    start = i + 1
    if (part === "..") {
      if (kept.length > 0) {
        kept.pop()
      }
    } else if (part.length > 0 && part !== ".") {
      kept.push(part)
    }
  }
  return `/${kept.join("/")}`
}

/** Runs each sample in `bin`; the text of the first that answers another thing, or "". */
const proveRunAll = (bin: string, samples: ProveSample[]): Result<string, string> => {
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i]
    const ran = runProcess([bin, `${i}`], "", PROVE_RUN_MS).orReturn()
    const panicked = ran.status === 1 && ran.stdout.length === 0 && ran.stderr.length > 0
    const got = panicked
      ? PROVE_PANICS
      : ran.status === 0 && ran.stdout.endsWith("\n")
        ? ran.stdout.substring(0, ran.stdout.length - 1)
        : `exit ${ran.status}`
    if (got !== s.expected) {
      return Ok(`${proveCallText(s.fn, s.args)} is ${s.expected} in vector's model and ${got} in the compiled program`)
    }
  }
  return Ok("")
}

const proveBuildAndRun = (
  program: ProveProgram,
  nish: string,
  dir: string,
  samples: ProveSample[],
): Result<string, string> => {
  const real = realpathOrNull(dir) ?? dir
  const file = joinPath(real, "main.ts")
  const written = writeFileSync(file, proveRunnerText(program, real, samples).orReturn(), 0o600)
  if (written.isErr()) {
    return Err(`cannot write ${file} (errno ${written.error})`)
  }
  const bin = joinPath(real, "samples")
  const built = runProcess(runNishLinkArgv(nish, file, bin), "", PROVE_BUILD_MS).orReturn()
  if (built.status !== 0) {
    return Err(`the program that runs the samples does not build: ${built.stderr.substring(0, 2000)}`)
  }
  return proveRunAll(bin, samples)
}

/**
 * Compiles the program and runs every sample.
 *
 * @param program the program
 * @param nish the compiler
 * @param samples the inputs, and what the model answers for each
 * @returns "" when every answer is the model's, the first that is not, or
 *   `Err` when the program could not be built or run
 */
export const proveConform = (program: ProveProgram, nish: string, samples: ProveSample[]): Result<string, string> => {
  const dir = makeTempDir("vector-prove-").orReturn()
  const ran = proveBuildAndRun(program, nish, dir, samples)
  const gone = runRemove(dir)
  if (gone.isErr()) {
    console.error(`vector: warning: prove: ${gone.error}`)
  }
  return ran
}
