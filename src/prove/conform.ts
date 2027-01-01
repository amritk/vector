/**
 * `prove/conform` — vector's model of a function, held to the compiled one.
 *
 * A proof is about the model in `prove/smt`, and a mistake there would prove
 * the wrong thing. So every function a claim calls, and the claim itself, is
 * also compiled and run: on an input z3 picks for each branch, on one for
 * each panic, and on the corners of its parameters' ranges. The model's
 * answer and the binary's must be the same on every one.
 */

import { basename, dirname, joinPath, makeTempDir, realpathOrNull, relativePath } from "../core/fs"
import { runProcess } from "../core/process"
import { QueryAnswer } from "../core/smt"
import { emitQuote } from "../spec/emit/lit"
import { runNishLinkArgv, runRemove } from "../spec/run/run"
import { proveAsk } from "./ask"
import { PROVE_ENUM, ProveEnum, ProveFn, ProveProgram } from "./program"
import {
  ProveBytes,
  ProveCtx,
  ProvePanic,
  ProveRun,
  ProveVal,
  proveAnyOf,
  proveBase,
  proveBytesOf,
  proveDef,
  proveEvaluate,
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
/** The most milliseconds the build of the samples' program may take. */
const PROVE_BUILD_MS: i32 = 120000
/** The most milliseconds one sample may run. */
const PROVE_RUN_MS: i32 = 10000
/** What a sample expects when the model panics. */
export const PROVE_PANICS: string = "a panic"
/** What a sample of a function that returns nothing expects when the model does not panic. */
const PROVE_RETURNED: string = "returned"
/** The argument a sample gives for a string, whose text nothing modelled can depend on. */
const PROVE_MESSAGE: string = '"a message"'

/** One input to run, and what the model answers for it. */
export class ProveSample {
  /** The function run. */
  fn: ProveFn
  /** Its arguments, as Nish literals; an array that is an earlier parameter's is that parameter's name. */
  args: string[]
  /**
   * What the model answers: the printed value, `returned` for none, or `a
   * panic`. What it leaves in each array it could write to follows, as in
   * `3 with xs = [1, 2]`.
   */
  expected: string

  /**
   * Makes a sample.
   *
   * @param fn the function run
   * @param args its arguments, as Nish literals, or an earlier parameter's name for the same array
   * @param expected what the model answers, and leaves in its arrays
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
 * What to read from a model to show what an array holds: its length and each byte.
 *
 * @param c the context, which the parts are defined in
 * @param bytes what the array holds
 * @returns the names to pass to `get-value`, and then to `proveShowRead`
 */
export const proveReads = (c: ProveCtx, bytes: ProveBytes): string[] => {
  const names: string[] = [proveDef(c, "(_ BitVec 32)", bytes.length)]
  for (let k = 0; k < c.longest; k++) {
    names.push(proveDef(c, "(_ BitVec 8)", `(select ${bytes.at} (_ bv${k} 32))`))
  }
  return names
}

/** What to read from a model to tell one run of a function: what it is given, answers and leaves in its arrays. */
export class ProveTold {
  /** The function. */
  fn: ProveFn
  /** For each parameter, its value, or what its own array held; none for a string. */
  args: string[][]
  /** For each parameter that may be an earlier one's array, which array it is; "" for others. */
  refs: string[]
  /** For each parameter that is an array, the number of its own; "" for others. */
  owns: string[]
  /** What it returns; none for no value. */
  ret: string[]
  /** For each parameter the function may write to, what it holds afterwards; none for others. */
  left: string[][]

  /**
   * Makes a telling with nothing to read yet.
   *
   * @param fn the function
   */
  constructor(fn: ProveFn) {
    this.fn = fn
    this.args = []
    this.refs = []
    this.owns = []
    this.ret = []
    this.left = []
  }

  /**
   * Every name to read.
   *
   * @returns the names to pass to `get-value`
   */
  names(): string[] {
    const all: string[] = []
    for (const name of this.ret) {
      all.push(name)
    }
    for (const ref of this.refs) {
      if (ref.length > 0) {
        all.push(ref)
      }
    }
    for (const arg of this.args) {
      for (const name of arg) {
        all.push(name)
      }
    }
    for (const after of this.left) {
      for (const name of after) {
        all.push(name)
      }
    }
    return all
  }
}

/**
 * Defines what to read from a model to tell a run.
 *
 * @param run the run, whose context the names are defined in
 * @param fn the function it is of
 * @returns what to read
 */
export const proveTell = (run: ProveRun, fn: ProveFn): ProveTold => {
  const c = run.c
  const told = new ProveTold(fn)
  for (let i = 0; i < run.args.length && i < fn.types.length; i++) {
    const v = run.args[i]
    const type = fn.types[i]
    const none: string[] = []
    const last = v.targets.length - 1
    const own = last >= 0 && last < v.targets.length ? v.targets[last] : -1
    told.refs.push(last > 0 ? v.term : "")
    told.owns.push(own >= 0 ? `${own}` : "")
    if (own >= 0 && own < c.objects.length) {
      told.args.push(proveReads(c, c.objects[own]))
    } else {
      told.args.push(v.term.length > 0 ? [v.term] : none)
    }
    // Nothing is written through a `readonly u8[]`; an array it shares with another is shown there.
    told.left.push(type === "u8[]" ? proveReads(c, proveBytesOf(c, c.left, v)) : none)
  }
  if (proveIsBytes(run.ret.type)) {
    told.ret = proveReads(c, proveBytesOf(c, c.left, run.ret))
  } else if (run.ret.term.length > 0) {
    // Read by name: the answer itself may be a literal, which a model has no value for.
    told.ret = [proveDef(c, proveSort(run.ret.type), run.ret.term)]
  }
  return told
}

/**
 * A model as the run it is of.
 *
 * @param program the program, which declares the enums
 * @param told what was read
 * @param a the answer that holds the model
 * @param ends what the function answers, or "" to read it from the model
 * @returns the run, or null when the model leaves out part of it
 */
export const proveToldSample = (
  program: ProveProgram,
  told: ProveTold,
  a: QueryAnswer,
  ends: string,
): ProveSample | null => {
  const fn = told.fn
  const args: string[] = []
  const arrays: string[] = []
  const left: string[] = []
  for (let i = 0; i < told.args.length && i < fn.types.length && i < fn.params.length; i++) {
    const type = fn.types[i]
    const param = fn.params[i]
    const reads = told.args[i]
    const ref = i < told.refs.length ? told.refs[i] : ""
    const own = i < told.owns.length ? told.owns[i] : ""
    const is = ref.length > 0 ? proveShow("u32", a.value(ref) ?? "") : own
    const at = is.length > 0 ? toI32(arrays.indexOf(is)) : -1
    arrays.push(own.length > 0 ? is : "")
    if (ref.length > 0 && is.length === 0) {
      return null
    }
    const shown = at >= 0 && at < fn.params.length ? fn.params[at] : proveShowRead(program, type, reads, a)
    if (shown.length === 0) {
      return null
    }
    args.push(shown)
    if (type === "u8[]" && i < told.left.length) {
      const after = proveShowRead(program, "u8[]", told.left[i], a)
      if (after.length === 0) {
        return null
      }
      left.push(`${param} = ${after}`)
    }
  }
  const ret = ends.length > 0 ? ends : proveShowRead(program, fn.returns, told.ret, a)
  if (ret.length === 0) {
    return null
  }
  return new ProveSample(fn, args, ret === PROVE_PANICS || left.length === 0 ? ret : `${ret} with ${left.join(", ")}`)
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

/** That `v` is the `j`th corner of its type: of an enum, a member or 0. */
const provePin = (c: ProveCtx, type: string, v: string, j: u32): string => {
  if (type === "string") {
    return "true"
  }
  const e = c.program.enumOf(type)
  if (e !== null) {
    const values = e.values
    const turns = toU32(values.length) + 1
    const at = turns !== 0 ? toI32(j % turns) : 0
    return `(= ${v} ${proveSignedLiteral(`${at >= 0 && at < values.length ? values[at] : 0}`)})`
  }
  return `(= ${v} ${proveCorner(type, j)})`
}

/** That an array is the `j`th corner: full, empty, or one off either, of rising or extreme bytes. */
const provePinBytes = (c: ProveCtx, held: ProveBytes, j: u32): string => {
  const most = c.program.maxLength
  const by = j % 4
  const size = by === 0 ? most : by === 1 ? 0 : by === 2 ? Math.min(1, most) : most > 0 ? most - 1 : 0
  const fill = (j / 4) % 4
  const pins: string[] = [`(= ${held.length} (_ bv${size} 32))`]
  for (let k: i32 = 0; k < size; k++) {
    const byte = fill === 0 ? (k + 1) % 256 : fill === 1 ? 255 : fill === 2 ? 0 : k % 2 === 0 ? 128 : 127
    pins.push(`(= (select ${held.at} (_ bv${k} 32)) (_ bv${byte} 8))`)
  }
  return `(and ${pins.join(" ")})`
}

/**
 * That every parameter is at a corner picked by `j`. Where arrays may be one,
 * they are all apart when `share` is negative; otherwise `share` picks which of
 * them are the first one: all, or one of the others.
 */
const provePins = (c: ProveCtx, fn: ProveFn, args: ProveVal[], j: u32, share: i32): string => {
  const pins: string[] = ["true"]
  const arrays = c.params
  const one = arrays > 0 && share >= 0 ? share % arrays : 0
  let step: u32 = 1
  for (let i = 0; i < args.length && i < fn.types.length; i++) {
    const v = args[i]
    const type = fn.types[i]
    const turn = j * step + toU32(i)
    const last = v.targets.length - 1
    if (last >= 0 && last < v.targets.length) {
      const own = v.targets[last]
      const isFirst = share >= 0 && own > 0 && (one === 0 || one === own)
      pins.push(`(= ${v.term} (_ bv${isFirst ? 0 : own} 32))`)
      if (!isFirst && own >= 0 && own < c.objects.length) {
        pins.push(provePinBytes(c, c.objects[own], turn))
      }
    } else {
      pins.push(provePin(c, type, v.term, turn))
    }
    step = step * 2 + 1
  }
  return `(and ${pins.join(" ")})`
}

/** One query of a script: `assertion`, and the values to read when it is sat. */
const proveQuery = (id: i32, assertion: string, values: string[]): string =>
  `(push 1)\n(assert ${assertion})\n(echo "@@Q${id}")\n(check-sat)\n(get-value (${values.join(" ")}))\n(pop 1)`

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
 * Picks the inputs a function is run on: one per branch and per panic that
 * can be reached, and the corners of its parameters' ranges.
 *
 * @param program the program
 * @param fn the function
 * @param out the list the samples are added to
 * @returns `Ok(true)`, or `Err` when the function has no model, has too many
 *   branches, or z3 cannot say whether a branch is reachable
 */
export const proveSamples = (program: ProveProgram, fn: ProveFn, out: ProveSample[]): Result<boolean, string> => {
  const run = proveEvaluate(program, fn, false, false).orReturn()
  const c = run.c
  const args = run.args
  // Past the last turn of a loop that was unrolled, the model has no answer to compare.
  c.lines.push(`(assert (not ${proveAnyOf(c.overruns)}))`)
  const asks = provePanicSites(c.panics)
  const lines = c.lines
  lines.push(`(define-fun panics () Bool ${proveAnyOf(c.panics)})`)
  const told = proveTell(run, fn)
  for (const arm of c.arms) {
    asks.push(`(and ${arm} (not panics))`)
  }
  if (asks.length > PROVE_MAX_ARMS) {
    return Err(`${fn.name} has ${asks.length} branches and panics, and vector samples at most ${PROVE_MAX_ARMS}`)
  }
  const branches = asks.length
  for (let j = 0; j < PROVE_CORNERS; j++) {
    asks.push(provePins(c, fn, args, toU32(j), -1))
  }
  for (let j = 0; c.shared && j < PROVE_CORNERS; j++) {
    asks.push(provePins(c, fn, args, toU32(j), j))
  }
  const values = told.names()
  values.push("panics")
  for (let i = 0; i < asks.length; i++) {
    lines.push(proveQuery(i, asks[i], values))
  }
  const before = out.length
  const ran = proveAsk(`(set-option :timeout 2500)\n${lines.join("\n")}\n`, toI32(asks.length)).orReturn()
  for (let i = 0; i < ran.answers.length; i++) {
    const a = ran.answers[i]
    if (a.result === "sat") {
      const panics = a.value("panics") ?? ""
      const sample = proveToldSample(program, told, a, panics === "true" ? PROVE_PANICS : "")
      if (sample === null || panics.length === 0) {
        return Err(`z3 gave an input for ${fn.name} that vector cannot read, a bug in vector`)
      }
      out.push(sample)
    } else if (a.result !== "unsat" && i < branches) {
      return Err(`z3 cannot say whether a branch of ${fn.name} is reached, so it was not run there`)
    }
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
    const left: string[] = []
    calls.push(`  if (which === "${i}") {`)
    for (let k = 0; k < s.args.length && k < s.fn.types.length; k++) {
      const given = s.args[k]
      const takes = s.fn.types[k]
      const isArray = proveIsBytes(takes)
      // A parameter's name is that parameter's array: no literal is a name.
      const same = isArray ? toI32(s.fn.params.indexOf(given)) : -1
      const type = isArray ? "u8[]" : proveWritten(takes)
      calls.push(`    const a${k}: ${type} = ${same >= 0 ? `a${same}` : given}`)
      names.push(`a${k}`)
      if (takes === "u8[]" && k < s.fn.params.length) {
        left.push(`${s.fn.params[k]} = \${showBytes(a${k})}`)
      }
    }
    for (const type of s.fn.types) {
      proveUseEnum(program, dir, type, enums, imports)
    }
    const shown = proveUseEnum(program, dir, s.fn.returns, enums, imports)
    const answer = `run${at}(${names.join(", ")})`
    const bytes = proveIsBytes(s.fn.returns)
    const show = bytes ? "showBytes" : shown !== null ? `show${shown.name}` : ""
    const after = left.length > 0 ? ` with ${left.join(", ")}` : ""
    if (s.fn.returns === "void") {
      calls.push(`    ${answer}\n    console.log(\`${PROVE_RETURNED}${after}\`)`)
    } else {
      calls.push(`    const ret = ${answer}\n    console.log(\`\${${show}(ret)}${after}\`)`)
    }
    shows = bytes || left.length > 0 ? PROVE_SHOW_BYTES : shows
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
