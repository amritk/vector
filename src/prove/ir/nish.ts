/**
 * `prove/ir/nish` — the IR of a Nish program, from the compiler that builds
 * it. `nishfacts.ts` says what the source guarantees about a function's
 * parameters, and `nishrun.ts` runs it.
 *
 * The compiler writes its IR before any optimiser sees it, one file for each
 * module, and `-g` adds the debug information that names each parameter.
 */

import { readdirSync } from "nish:fs"
import { trim } from "nish/text"
import { joinPath, makeTempDir, readTextOrNull } from "../../core/fs"
import { runProcess } from "../../core/process"
import { runNishDumpArgv, runRemove } from "../../spec/run/run"
import { irTextRead } from "./text"
import { IrModule } from "./types"

/** How long the compiler may take to write its IR, in milliseconds. */
const IR_NISH_MS: i32 = 120000

/** A Nish program's IR, and which compiler wrote it. */
export class IrNish {
  /** What the compiler calls itself, such as `nish 0.72.0`. */
  version: string
  /** The program's modules, by file name. */
  modules: IrModule[]

  /**
   * Makes a program's IR.
   *
   * @param version what the compiler calls itself
   * @param modules the program's modules
   */
  constructor(version: string, modules: IrModule[]) {
    this.version = version
    this.modules = modules
  }

  /**
   * The module that defines a function.
   *
   * @param symbol the symbol the function compiles to
   * @returns the module, or `Err` when none defines it, or more than one does
   */
  defining(symbol: string): Result<IrModule, string> {
    let found: IrModule | null = null
    for (const m of this.modules) {
      const at = m.functionAt.get(symbol) ?? -1
      if (at >= 0 && at < m.functions.length && m.functions[at].defined) {
        if (found !== null) {
          return Err(`both ${found.path} and ${m.path} define @${symbol}`)
        }
        found = m
      }
    }
    return found === null ? Err(`no module of the IR defines @${symbol}`) : Ok(found)
  }
}

/**
 * A result whose failure says what it was about.
 *
 * @param result the result
 * @param before what to write before the failure
 * @param after what to write after it
 * @returns the same value, or `Err` with the failure between the two
 */
export const irNishUnder = <T>(result: Result<T, string>, before: string, after: string): Result<T, string> => {
  const why: string | null = result.isErr() ? `${before}${result.error}${after}` : null
  if (why !== null) {
    return Err(why)
  }
  return result
}

/**
 * Asks the compiler which version it is.
 *
 * @param nish the compiler
 * @returns what it calls itself, such as `nish 0.72.0`, or `Err` when it does not say
 */
export const irNishVersion = (nish: string): Result<string, string> => {
  const ran = runProcess([nish, "--version"], "", IR_NISH_MS).orReturn()
  const version = trim(ran.stdout)
  if (ran.status !== 0 || version.length === 0) {
    return Err(`${nish} does not say which version it is:\n${ran.stderr}`)
  }
  return Ok(version)
}

/** Has the compiler write the IR of `file` into `dir`, and reads each module. */
const irNishWrite = (nish: string, file: string, dir: string, version: string): Result<IrModule[], string> => {
  const argv = runNishDumpArgv(nish, file, "-g")
  argv.push("-o")
  argv.push(`${dir}/`)
  const ran = runProcess(argv, "", IR_NISH_MS).orReturn()
  if (ran.timedOut) {
    return Err(`${version} did not write the IR of ${file} within ${IR_NISH_MS / 1000} seconds`)
  }
  if (ran.status !== 0) {
    return Err(`nish refuses ${file}:\n${ran.stderr}`)
  }
  const listed = readdirSync(dir)
  if (listed.isErr()) {
    return Err(`cannot list ${dir} (errno ${listed.error})`)
  }
  const modules: IrModule[] = []
  for (const name of listed.value) {
    if (!name.endsWith(".ll")) {
      continue
    }
    const text = readTextOrNull(joinPath(dir, name))
    if (text === null) {
      return Err(`cannot read ${name}, the IR of ${file}`)
    }
    modules.push(irNishUnder(irTextRead(name, text), "", ` (the IR ${version} wrote for ${file})`).orReturn())
  }
  return modules.length > 0 ? Ok(modules) : Err(`${version} wrote no IR for ${file}`)
}

/**
 * Gets a Nish program's IR from the compiler. It is written to a temporary
 * folder, which is removed, so a module's path is only its file's name.
 *
 * @param nish the compiler
 * @param file the program's entry module
 * @returns the IR of every module, or `Err` with the compiler's message when it
 *   refuses the program, or naming what vector does not know in the IR
 */
export const irNishObtain = (nish: string, file: string): Result<IrNish, string> => {
  const version = irNishVersion(nish).orReturn()
  const dir = makeTempDir("vector-ir-").orReturn()
  const modules = irNishWrite(nish, file, dir, version)
  const gone = runRemove(dir)
  if (gone.isErr()) {
    console.error(`vector: warning: prove: ${gone.error}`)
  }
  return Ok(new IrNish(version, modules.orReturn()))
}
