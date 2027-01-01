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
import { ProveFn, ProveProgram } from "./program"
import {
  ProveCtx,
  ProvePanic,
  ProveVal,
  proveAnyOf,
  proveApply,
  proveBase,
  proveDef,
  proveEnumMembers,
  proveEnumName,
  proveEnumValues,
  proveInputs,
  proveIsBytes,
  proveIsEnum,
  proveRange,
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
const PROVE_PANICS: string = "a panic"
/** What a sample of a void function expects when the model does not panic, and prints once it returned. */
const PROVE_RETURNS: string = "a return"
/** The text every string parameter is given, as Nish writes it: the model does not look at one. */
const PROVE_TEXT: string = '"text"'

/** One input to run, and what the model answers for it. */
export class ProveSample {
  /** The function run. */
  fn: ProveFn
  /** Its arguments, as Nish literals. */
  args: string[]
  /** What the model answers: the printed value, or `a panic`. */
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

/** The 0 of an enum with no member at 0, as Nish writes it. */
const proveEnumZero = (type: string): string => `new Array<${proveEnumName(type)}>(1)[0]`

/** An enum's value as Nish writes it: the first member that has it. */
const proveShowEnum = (type: string, atom: string): string => {
  const value = proveShow("i32", atom)
  for (const member of proveEnumMembers(type)) {
    if (member.value === value) {
      return `${proveEnumName(type)}.${member.name}`
    }
  }
  return value === "0" ? proveEnumZero(type) : ""
}

/** A Nish function that writes an enum's value as `proveShowEnum` does: nish has no text for one. */
const proveShowEnumText = (type: string, name: string): string => {
  const of = proveEnumName(type)
  const tests: string[] = []
  for (const member of proveEnumMembers(type)) {
    tests.push(`  if (x === ${of}.${member.name}) return ${emitQuote(`${of}.${member.name}`)}\n`)
  }
  return `const ${name} = (x: ${of}): string => {\n${tests.join("")}  return ${emitQuote(proveEnumZero(type))}\n}\n\n`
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
  if (proveIsEnum(type)) {
    return proveShowEnum(type, atom)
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
 * What to read from a model to show a value: the value, or the length and each
 * byte of a `u8[]`; nothing for a string, which has one value, or for what a
 * void function gives.
 *
 * @param c the context, which an array's parts are defined in
 * @param v the value
 * @returns the names to pass to `get-value`, and then to `proveShowRead`
 */
export const proveReads = (c: ProveCtx, v: ProveVal): string[] => {
  if (proveSort(v.type) === "") {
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
 * @param type the Nish type
 * @param names what `proveReads` answered for the value
 * @param a the answer that holds the model
 * @returns the literal, or "" when the model leaves out part of it
 */
export const proveShowRead = (type: string, names: string[], a: QueryAnswer): string => {
  if (type === "string") {
    return PROVE_TEXT
  }
  if (type === "void") {
    return PROVE_RETURNS
  }
  if (names.length === 0) {
    return ""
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
  if (proveIsEnum(type)) {
    const values = proveEnumValues(type)
    const size = values.length
    const at = size > 0 ? toI32(j % 65536) % size : 0
    return at >= 0 && at < values.length ? values[at] : "(_ bv0 32)"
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

/** That `v` is the `j`th corner of its type. For a `u8[]`: full, empty, or one off either, of rising or extreme bytes. */
const provePin = (c: ProveCtx, type: string, v: string, j: u32): string => {
  if (proveSort(type) === "") {
    return "true"
  }
  if (!proveIsBytes(type)) {
    return `(= ${v} ${proveCorner(type, j)})`
  }
  const most = c.program.maxLength
  const by = j % 4
  const size = by === 0 ? most : by === 1 ? 0 : by === 2 ? Math.min(1, most) : most > 0 ? most - 1 : 0
  const fill = (j / 4) % 4
  const pins: string[] = [`(= (bytesLen ${v}) (_ bv${size} 32))`]
  for (let k: i32 = 0; k < size; k++) {
    const byte = fill === 0 ? (k + 1) % 256 : fill === 1 ? 255 : fill === 2 ? 0 : k % 2 === 0 ? 128 : 127
    pins.push(`(= (select (bytesAt ${v}) (_ bv${k} 32)) (_ bv${byte} 8))`)
  }
  return `(and ${pins.join(" ")})`
}

/** One query of a script: `assertion`, and the values to read when it is sat. */
const proveQuery = (id: i32, assertion: string, values: string[]): string =>
  `(push 1)\n(assert ${assertion})\n(echo "@@Q${id}")\n(check-sat)\n(get-value (${values.join(" ")}))\n(pop 1)`

/** The sample an answer describes; null when z3 left out a value. */
const proveSampleOf = (
  fn: ProveFn,
  a: QueryAnswer,
  vars: string[][],
  ret: string[],
  panic: string,
): ProveSample | null => {
  const args: string[] = []
  for (let i = 0; i < vars.length && i < fn.types.length; i++) {
    args.push(proveShowRead(fn.types[i], vars[i], a))
  }
  const panics = a.value(panic) ?? ""
  const expected = panics === "true" ? PROVE_PANICS : proveShowRead(fn.returns, ret, a)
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

/** Where the claims' file has the enum `name` from, as an import; "" when it neither imports nor exports it. */
const proveEnumFrom = (program: ProveProgram, name: string): string => {
  if (program.modules.length === 0) {
    return ""
  }
  const entry = program.modules[0]
  for (const node of entry.tree.children) {
    if (node.kind === "ENUM+export" && node.child(0).text === name) {
      return `./${basename(entry.path).substring(0, basename(entry.path).indexOf(".ts"))}`
    }
    for (const spec of node.child(0).children) {
      if (node.kind.startsWith("IMPORT") && spec.kind === "IMPORT_SPEC" && spec.child(0).text === name) {
        return node.text
      }
    }
  }
  return ""
}

/** The enums in a function's signature. */
const proveEnumsOf = (fn: ProveFn): string[] => {
  const enums: string[] = []
  for (const type of fn.types) {
    if (proveIsEnum(type)) {
      enums.push(type)
    }
  }
  if (proveIsEnum(fn.returns)) {
    enums.push(fn.returns)
  }
  return enums
}

/**
 * What keeps the program that runs the samples from calling a function: an
 * enum in its signature that the claims' file does not name either.
 *
 * @param program the program
 * @param fn the function
 * @returns the reason, or "" when it can be called
 */
export const proveUncallable = (program: ProveProgram, fn: ProveFn): string => {
  for (const type of proveEnumsOf(fn)) {
    if (proveEnumFrom(program, proveEnumName(type)) === "") {
      return `${fn.name} has the enum ${proveEnumName(type)} in its signature, which the claims' file must import or export for vector to run it`
    }
  }
  return ""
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
  const uncallable = proveUncallable(program, fn)
  if (uncallable !== "") {
    return Err(uncallable)
  }
  const c = new ProveCtx(program, false)
  const args = proveInputs(c, fn).orReturn()
  const ret = proveApply(c, fn, args, "true").orReturn()
  // Past the last turn of a loop that was unrolled, the model has no answer to compare.
  c.lines.push(`(assert (not ${proveAnyOf(c.overruns)}))`)
  const asks = provePanicSites(c.panics)
  const lines = c.lines
  lines.push(`(define-fun panics () Bool ${proveAnyOf(c.panics)})`)
  // Read by name: the answer itself may be a literal, which a model has no value for.
  const sort = proveSort(ret.type)
  const answer = proveReads(c, sort === "" ? ret : new ProveVal(ret.type, proveDef(c, sort, ret.term)))
  for (const arm of c.arms) {
    asks.push(`(and ${arm} (not panics))`)
  }
  if (asks.length > PROVE_MAX_ARMS) {
    return Err(`${fn.name} has ${asks.length} branches and panics, and vector samples at most ${PROVE_MAX_ARMS}`)
  }
  const branches = asks.length
  for (let j = 0; j < PROVE_CORNERS; j++) {
    const pins: string[] = ["true"]
    let step: u32 = 1
    for (let i = 0; i < args.length && i < fn.types.length; i++) {
      pins.push(provePin(c, fn.types[i], args[i].term, toU32(j) * step + toU32(i)))
      step = step * 2 + 1
    }
    asks.push(`(and ${pins.join(" ")})`)
  }
  const values: string[] = []
  const vars: string[][] = []
  for (const v of args) {
    const names = proveReads(c, v)
    vars.push(names)
    for (const name of names) {
      values.push(name)
    }
  }
  for (const name of answer) {
    values.push(name)
  }
  values.push("panics")
  for (let i = 0; i < asks.length; i++) {
    lines.push(proveQuery(i, asks[i], values))
  }
  const before = out.length
  const run = proveAsk(`(set-option :timeout 2500)\n${lines.join("\n")}\n`, toI32(asks.length)).orReturn()
  for (let i = 0; i < run.answers.length; i++) {
    const a = run.answers[i]
    if (a.result === "sat") {
      const sample = proveSampleOf(fn, a, vars, answer, "panics")
      if (sample === null) {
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
  const enums: string[] = []
  let shows = ""
  let showsBytes = false
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i]
    let at = toI32(symbols.indexOf(s.fn.symbol))
    if (at < 0) {
      at = toI32(symbols.length)
      symbols.push(s.fn.symbol)
      let from = `./${basename(real).substring(0, basename(real).indexOf(".ts"))}`
      if (s.fn.module !== 0) {
        for (const m of entry.imports) {
          if (m.target === `function @${s.fn.symbol}`) {
            from = m.from
          }
        }
      }
      imports.push(`import { ${s.fn.name} as run${at} } from ${emitQuote(proveSpecifier(dir, real, from))}`)
    }
    for (const type of proveEnumsOf(s.fn)) {
      if (enums.indexOf(type) < 0) {
        const from = proveSpecifier(dir, real, proveEnumFrom(program, proveEnumName(type)))
        imports.push(`import { ${proveEnumName(type)} } from ${emitQuote(from)}`)
        shows = `${shows}${proveShowEnumText(type, `show${enums.length}`)}`
        enums.push(type)
      }
    }
    const names: string[] = []
    calls.push(`  if (which === "${i}") {`)
    for (let k = 0; k < s.args.length && k < s.fn.types.length; k++) {
      const type = s.fn.types[k]
      calls.push(`    const a${k}: ${proveIsEnum(type) ? proveEnumName(type) : type} = ${s.args[k]}`)
      names.push(`a${k}`)
    }
    const answer = `run${at}(${names.join(", ")})`
    const bytes = proveIsBytes(s.fn.returns)
    const shown = bytes
      ? `showBytes(${answer})`
      : proveIsEnum(s.fn.returns)
        ? `show${enums.indexOf(s.fn.returns)}(${answer})`
        : answer
    if (s.fn.returns === "void") {
      calls.push(`    ${answer}`)
      calls.push(`    console.log(${emitQuote(PROVE_RETURNS)})`)
    } else {
      calls.push(`    console.log(\`\${${shown}}\`)`)
    }
    showsBytes = showsBytes || bytes
    calls.push("  }")
  }
  return Ok(
    `${imports.join("\n")}\n\n${showsBytes ? PROVE_SHOW_BYTES : ""}${shows}export const main = (): i32 => {\n  const which = process.argv.length > 1 ? process.argv[1] : ""\n${calls.join("\n")}\n  return 0\n}\n`,
  )
}

/** What a file in `dir` imports to reach what the file `real` imports as `from`. */
const proveSpecifier = (dir: string, real: string, from: string): string =>
  from.startsWith(".") ? relativePath(dir, proveNormalize(joinPath(dirname(real), from))) : from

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
