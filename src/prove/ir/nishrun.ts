/**
 * `prove/ir/nishrun` — what a compiled Nish function does on given inputs:
 * the value it returns, its panic or its fault, and the memory of each array
 * it was given.
 *
 * One program is written that calls the function on every input, and is built
 * the way any Nish program is. Each input has a run of its own, since a panic
 * or a fault ends the process.
 *
 * An array's memory is only known when the call returns: a failed check leaves
 * with `_exit`, so nothing of the program runs after it.
 */

import { writeFileSync } from "nish:fs"
import { split, trimEnd } from "nish/text"
import { diagWrapError } from "../../core/diag"
import { joinPath, makeTempDir, realpathOrNull, relativePath } from "../../core/fs"
import { hexRandom } from "../../core/hex"
import { ProcessResult, runProcess } from "../../core/process"
import { emitQuote } from "../../spec/emit/lit"
import { runNishLinkArgv } from "../../spec/run/run"
import { sampleIntText, sampleIntWrap, sampleParseInt } from "../../spec/sample/ints"
import { ProveEnum, ProveFn, ProveProgram } from "../program"
import { irNishRemove } from "./nish"
import { IrNishType, irNishMayShare, irNishMembers, irNishType, irNishTypes } from "./nishfacts"
import { IrAnswer, IrEnd, IrFactKind, IrInput, IrInputArg } from "./types"

/** How long the compiler may take to build the program, in milliseconds. */
const IR_NISH_BUILD_MS: i32 = 120000

/** How long one call may take, in milliseconds. */
const IR_NISH_RUN_MS: i32 = 10000

/**
 * What is in a message the run-time writes when it stops a program itself, as
 * it does out of memory. That says nothing about the function, and no check the
 * compiler put in the function has this in its message.
 */
const IR_NISH_RUNTIME: string = "nish:"

/**
 * The same for the run-time's shared memory. The standard library's own panics
 * start with other paths, such as `nish/sync/ring:`.
 */
const IR_NISH_RUNTIME_SHM: string = "nish/sync/shm:"

/** The program being written, and what reading its output needs. */
class IrNishDriver {
  program: ProveProgram
  fn: ProveFn
  /** The type of each parameter. */
  types: IrNishType[]
  /** The type of the result, or null for `void`. */
  returns: IrNishType | null
  /** The folder the program is in, with no link in its path. */
  dir: string
  /** The line after which the program prints its answer; the function cannot know it. */
  mark: string
  imports: string[] = []
  /** The functions that print an enum's value. */
  shows: string[] = []
  /** The enums imported, each as `Enum<i>` and printed by `showEnum<i>`. */
  enums: string[] = []

  constructor(program: ProveProgram, fn: ProveFn, types: IrNishType[], returns: IrNishType | null, dir: string) {
    this.program = program
    this.fn = fn
    this.types = types
    this.returns = returns
    this.dir = dir
    this.mark = `answer ${hexRandom(16)}`
  }

  /** What the program imports one of the modules from. */
  from(module: i32): Result<string, string> {
    const modules = this.program.modules
    if (module < 0 || module >= modules.length) {
      return Err(`${this.fn.name} is in no module of the program`)
    }
    const from = modules[module]
    const path = from.path
    const stem = path.endsWith(".ts") ? path.substring(0, path.length - 3) : path
    const start = from.fn("main")
    if (start?.exported ?? false) {
      return Err(
        `UNSUPPORTED module ${path}: it is a program of its own, with a main or top-level statements, so no other can import it`,
      )
    }
    if (stem.startsWith("std/")) {
      return realpathOrNull(path) === null
        ? Ok(`nish/${stem.substring(4)}`)
        : Err(`UNSUPPORTED module ${path}: it could be nish's own or the file of that path`)
    }
    // A link in the path stays in it: the compiler takes an import's `..` off as
    // text, so a module imported from its link's target has other neighbours.
    const here = realpathOrNull(".")
    return here === null
      ? Err(`cannot resolve ${path}: the working folder is gone`)
      : Ok(relativePath(this.dir, joinPath(here, stem)))
  }

  /** The number of an enum in the program, which is imported and given its printer the first time. */
  enumAt(e: ProveEnum): Result<i32, string> {
    const at = toI32(this.enums.indexOf(e.name))
    if (at >= 0) {
      return Ok(at)
    }
    if (!e.exported) {
      return Err(`UNSUPPORTED enum ${e.name}: it is not exported, so a program cannot pass or print it`)
    }
    const n = toI32(this.enums.length)
    const from = this.from(e.module).orReturn()
    this.enums.push(e.name)
    this.imports.push(`import { ${e.name} as Enum${n} } from ${emitQuote(from)}`)
    const lines: string[] = [`const showEnum${n} = (k: Enum${n}): string => {`]
    for (const value of irNishMembers(e)) {
      lines.push(`  if (k === ${irNishMember(e, n, value)}) return "${value}"`)
    }
    lines.push('  return "no member"')
    lines.push("}")
    this.shows.push(lines.join("\n"))
    return Ok(n)
  }

  /** A scalar type, or an array's element type, as the program writes it. */
  written(type: IrNishType): Result<string, string> {
    const e = type.members
    return e === null ? Ok(type.written) : Ok(`Enum${this.enumAt(e).orReturn()}`)
  }

  /** A value of a scalar type, or an array's element type, as the program writes it. */
  literal(type: IrNishType, value: string): Result<string, string> {
    if (!type.has(value)) {
      return Err(`${value.length === 0 ? "nothing" : value} is no value of ${type.written}`)
    }
    if (type.kind === IrFactKind.Bool) {
      return Ok(value === "1" ? "true" : "false")
    }
    const e = type.members
    if (e === null) {
      return Ok(value)
    }
    return Ok(irNishMember(e, this.enumAt(e).orReturn(), value))
  }

  /** What prints the value `term` has, in decimal. */
  shown(type: IrNishType, term: string): Result<string, string> {
    if (type.kind === IrFactKind.Bool) {
      return Ok(`(${term} ? "1" : "0")`)
    }
    const e = type.members
    return Ok(e === null ? `\`\${${term}}\`` : `showEnum${this.enumAt(e).orReturn()}(${term})`)
  }
}

/** The value `value` of the enum imported as `Enum<n>`, as the program writes it. */
const irNishMember = (e: ProveEnum, n: i32, value: string): string => {
  const members = e.members
  const values = e.values
  for (let i = 0; i < members.length && i < values.length; i++) {
    const member = members[i]
    if (`${values[i]}` === value) {
      return `Enum${n}.${member}`
    }
  }
  // Only 0 can have no member, and a new array is where a program finds it.
  return `new Array<Enum${n}>(1)[0]`
}

/** The elements an array's memory holds, each in decimal. */
const irNishElements = (type: IrNishType, bytes: u8[]): Result<string[], string> => {
  const values: string[] = []
  let value: u64 = 0
  let held: u64 = 0
  for (const b of bytes) {
    value = value | (toU64(b) << (held & 63))
    held = held + 8
    if (held === toU64(type.width())) {
      values.push(sampleIntText(sampleIntWrap(toI64(value), type.base), type.base))
      value = 0
      held = 0
    }
  }
  return held === 0 ? Ok(values) : Err(`${bytes.length} bytes are no whole number of ${type.written}`)
}

/** Writes the array `a<i>`, or finds the earlier parameter's array it is in `terms`. */
const irNishArray = (
  d: IrNishDriver,
  type: IrNishType,
  arg: IrInputArg,
  i: i32,
  terms: string[],
  lines: string[],
): Result<string, string> => {
  const types = d.types
  if (arg.sameAs.length > 0) {
    const at = toI32(d.fn.params.indexOf(arg.sameAs))
    if (at < 0 || at >= terms.length || at >= types.length || !irNishMayShare(types[at], type)) {
      return Err(`it cannot be the same array as ${arg.sameAs}`)
    }
    return arg.bytes.length === 0 ? Ok(terms[at]) : Err(`it is ${arg.sameAs}'s array, and has bytes of its own`)
  }
  const values: string[] = []
  for (const value of irNishElements(type, arg.bytes).orReturn()) {
    values.push(d.literal(type, value).orReturn())
  }
  lines.push(`    const a${i}: ${d.written(type).orReturn()}[] = [${values.join(", ")}]`)
  return Ok(`a${i}`)
}

/** Writes one argument, after those of `terms`; the term to pass for it. */
const irNishArg = (
  d: IrNishDriver,
  arg: IrInputArg,
  i: i32,
  terms: string[],
  lines: string[],
): Result<string, string> => {
  const types = d.types
  const params = d.fn.params
  if (i < 0 || i >= types.length || i >= params.length || arg.name !== params[i]) {
    return Err(`the source has another parameter at place ${toI64(i) + 1}`)
  }
  const type = types[i]
  if (type.array) {
    return arg.value.length === 0
      ? irNishArray(d, type, arg, i, terms, lines)
      : Err("it is an array, and was given a value")
  }
  if (arg.bytes.length > 0 || arg.sameAs.length > 0) {
    return Err("it is no array, and was given one")
  }
  const literal = d.literal(type, arg.value).orReturn()
  lines.push(`    const a${i}: ${d.written(type).orReturn()} = ${literal}`)
  return Ok(`a${i}`)
}

/** Writes the call on one input, and what prints its answer. */
const irNishCall = (d: IrNishDriver, input: IrInput, which: i32): Result<string, string> => {
  const fn = d.fn
  if (input.args.length !== d.types.length) {
    return Err(`${fn.name} has ${d.types.length} parameters, and input ${which} gives ${input.args.length}`)
  }
  const lines: string[] = [`  if (which === "${which}") {`]
  const terms: string[] = []
  for (let i = 0; i < input.args.length; i++) {
    const arg = input.args[i]
    const where = `input ${which} of ${fn.name}, parameter ${arg.name}: `
    terms.push(diagWrapError(irNishArg(d, arg, toI32(i), terms, lines), where, "").orReturn())
  }
  const call = `run(${terms.join(", ")})`
  const returns = d.returns
  lines.push(returns === null ? `    ${call}` : `    const result = ${call}`)
  lines.push(`    console.log("\\n${d.mark}")`)
  lines.push(`    console.log(${returns === null ? '""' : d.shown(returns, "result").orReturn()})`)
  for (let i = 0; i < terms.length && i < d.types.length; i++) {
    const type = d.types[i]
    const term = terms[i]
    if (type.array) {
      lines.push(`    const p${i}: string[] = []`)
      lines.push(`    for (const x of ${term}) p${i}.push(${d.shown(type, "x").orReturn()})`)
      lines.push(`    console.log(p${i}.join(" "))`)
    }
  }
  lines.push("    return 0")
  lines.push("  }")
  return Ok(lines.join("\n"))
}

/** The whole program; `process.argv[1]` says which input it calls the function on. */
const irNishProgram = (d: IrNishDriver, inputs: IrInput[]): Result<string, string> => {
  d.imports.push(`import { ${d.fn.name} as run } from ${emitQuote(d.from(d.fn.module).orReturn())}`)
  const calls: string[] = []
  for (let i = 0; i < inputs.length; i++) {
    calls.push(irNishCall(d, inputs[i], toI32(i)).orReturn())
  }
  return Ok(
    `${d.imports.join("\n")}\n\n${d.shows.join("\n")}\nexport const main = (): i32 => {\n  const which = process.argv.length > 1 ? process.argv[1] : ""\n${calls.join("\n")}\n  return 3\n}\n`,
  )
}

/** The memory of an array whose elements the program printed on one line. */
const irNishMemory = (type: IrNishType, line: string): Result<u8[], string> => {
  const bytes: u8[] = []
  if (line.length === 0) {
    return Ok(bytes)
  }
  const size = type.width() / 8
  for (const value of split(line, " ")) {
    let left = toU64(sampleParseInt(value).orReturn())
    for (let k = 0; k < size; k++) {
      bytes.push(toU8(left & 255))
      left = left >> 8
    }
  }
  return Ok(bytes)
}

/** The answer of a call that returned, from what the program printed after its mark. */
const irNishReturned = (d: IrNishDriver, printed: string): Result<IrAnswer, string> => {
  const lines = split(printed, "\n")
  const answer = new IrAnswer(IrEnd.Returned, lines.length > 0 ? lines[0] : "", "")
  if (d.returns !== null) {
    sampleParseInt(answer.result).orReturn()
  }
  let at = 1
  for (const type of d.types) {
    if (type.array) {
      if (at < 0 || at >= lines.length) {
        return Err("its answer was cut short")
      }
      answer.arrays.push(irNishMemory(type, lines[at]).orReturn())
      at = at + 1
    }
  }
  return Ok(answer)
}

/**
 * The signal that stopped a program for what it did, or 0. A program stopped
 * by signal `n` ends with status 128 + `n`; these are ILL, TRAP, ABRT, BUS,
 * FPE and SEGV.
 */
const irNishSignal = (status: i32): i32 => {
  for (const signal of [4, 5, 6, 7, 8, 11]) {
    if (toI64(status) === toI64(signal) + 128) {
      return signal
    }
  }
  return 0
}

/** What a run of the program says the call did. */
const irNishAnswer = (d: IrNishDriver, ran: ProcessResult): Result<IrAnswer, string> => {
  if (ran.timedOut) {
    return Err(`it did not end within ${IR_NISH_RUN_MS / 1000} seconds`)
  }
  const parts = split(ran.stdout, `\n${d.mark}\n`)
  if (ran.status === 0 && parts.length === 2) {
    return irNishReturned(d, parts[1])
  }
  const returned = parts.length > 1
  const said = trimEnd(ran.stderr)
  // Anywhere, not at the start of a line: what the function wrote before it may
  // have ended with no newline, and another thread may write after it.
  if (said.indexOf(IR_NISH_RUNTIME) >= 0 || said.indexOf(IR_NISH_RUNTIME_SHM) >= 0) {
    return Err(`the run-time may have stopped it: ${said}`)
  }
  if (!returned && ran.status === 1 && said.length > 0) {
    return Ok(new IrAnswer(IrEnd.Panicked, "", said))
  }
  const signal = irNishSignal(ran.status)
  if (!returned && signal > 0) {
    return Ok(new IrAnswer(IrEnd.Faulted, "", `stopped by signal ${signal}`))
  }
  return Err(`it ended with status ${ran.status} and no answer`)
}

/** Writes and builds the program in the driver's folder, and runs it on each input. */
const irNishBuildAndRun = (nish: string, d: IrNishDriver, inputs: IrInput[]): Result<IrAnswer[], string> => {
  const file = joinPath(d.dir, "main.ts")
  const bin = joinPath(d.dir, "main")
  const wrote = writeFileSync(file, irNishProgram(d, inputs).orReturn())
  if (wrote.isErr()) {
    return Err(`cannot write ${file} (errno ${wrote.error})`)
  }
  const built = runProcess(runNishLinkArgv(nish, file, bin), "", IR_NISH_BUILD_MS).orReturn()
  if (built.timedOut) {
    return Err(`a program that calls ${d.fn.name} did not build within ${IR_NISH_BUILD_MS / 1000} seconds`)
  }
  if (built.status !== 0) {
    return Err(`cannot build a program that calls ${d.fn.name}:\n${built.stderr}`)
  }
  const answers: IrAnswer[] = []
  for (let i = 0; i < inputs.length; i++) {
    const ran = runProcess([bin, `${i}`], "", IR_NISH_RUN_MS).orReturn()
    answers.push(
      diagWrapError(irNishAnswer(d, ran), `cannot tell what ${d.fn.name} does on input ${i}: `, "").orReturn(),
    )
  }
  return Ok(answers)
}

/**
 * Calls a function in its compiled program, once for each input, and says what
 * each call did.
 *
 * A call that panicked, or that the machine stopped, has no arrays in its
 * answer: the process is gone before their memory can be read. The panic's
 * message is all the program wrote to standard error. A function that stops
 * the program some other way, or runs out of time, is an `Err`, and so is an
 * argument its parameter's type cannot have. So is a program the run-time
 * may have stopped, out of memory or of another resource: any that wrote
 * `nish:` or `nish/sync/shm:` to standard error, the function's own words
 * included.
 *
 * Only the exit status and standard error tell those apart, so a function
 * that calls `process.exit` can pass for another: with 1 after it wrote to
 * standard error for a panic, and with 128 and a signal's number for a fault.
 *
 * @param nish the compiler
 * @param program the program, from the compiler's checker
 * @param fn the function in it, which its module must export
 * @param inputs what to pass
 * @returns an answer for each input, in order, or `Err` when one cannot be given
 */
export const irNishRun = (
  nish: string,
  program: ProveProgram,
  fn: ProveFn,
  inputs: IrInput[],
): Result<IrAnswer[], string> => {
  const types = irNishTypes(program, fn).orReturn()
  const returns: IrNishType | null = fn.returns === "void" ? null : irNishType(program, fn, fn.returns)
  if (fn.returns !== "void" && (returns === null || returns.array)) {
    return Err(`UNSUPPORTED result of ${fn.name}: vector cannot read ${fn.returns} back from a program`)
  }
  if (!fn.exported) {
    return Err(`UNSUPPORTED function ${fn.name}: it is not exported, so a program cannot call it`)
  }
  if (fn.name.indexOf("<") >= 0) {
    return Err(`UNSUPPORTED function ${fn.name}: vector does not run an instance of a generic function`)
  }
  const none: IrAnswer[] = []
  if (inputs.length === 0) {
    return Ok(none)
  }
  const made = makeTempDir("vector-ir-").orReturn()
  const d = new IrNishDriver(program, fn, types, returns, realpathOrNull(made) ?? made)
  const answers = irNishBuildAndRun(nish, d, inputs)
  irNishRemove(made)
  return answers
}
