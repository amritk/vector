/**
 * `spec/emit/packages` — `--package <name>=<dir>`: where the modules of your
 * own project live, so a test can import a module outside nish/.
 *
 * A contract names a module `<name>/<path>`; mapping the package `<name>` to
 * `<dir>` makes that the file `<dir>/<path>.ts`, which the test imports by its
 * relative path from the directory the test is written in. A test in another
 * language reads `<dir>/<path>` with that language's extension (`.py`); a
 * Java one reads the class the module is, `<dir>/<parent>/<Class>.java`.
 */

import { split } from "nish/text"
import { basename, dirname, joinPath, realpathOrNull, relativePath } from "../../core/fs"
import { Contract } from "../contract/types"
import { EmitOptions } from "./emit"
import { emitJavaModule } from "./java"

/** Package names and the directories they map to, in the order given. */
export class EmitPackages {
  /** Each package's name, such as `vector`. */
  names: string[]
  /** The directory each package's modules live in, such as `src`. */
  dirs: string[]

  /** Makes an empty map: every module must be a nish/ one. */
  constructor() {
    this.names = []
    this.dirs = []
  }
}

/** Whether `p` is a path part: not empty, `.` or `..`. */
const emitPathPartOk = (p: string): boolean => p.length !== 0 && p !== "." && p !== ".."

/** Whether `path` is parts joined by `/`, none empty, `.` or `..`, and no `\`. */
const emitPathPartsOk = (path: string): boolean => {
  if (path.length === 0 || path.indexOf("\\") >= 0) {
    return false
  }
  let start = 0
  for (let i = 0; i < path.length; i++) {
    if (path.charCodeAt(i) === 47) {
      if (!emitPathPartOk(path.substring(start, i))) {
        return false
      }
      start = i + 1
    }
  }
  return emitPathPartOk(path.substring(start, path.length))
}

/** Whether `s` holds a control character (below 0x20, or 0x7f), such as a newline. */
const emitHasControl = (s: string): boolean => {
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    if (c < 32 || c === 127) {
      return true
    }
  }
  return false
}

/**
 * Reads the `--package` flags, each `<name>=<dir>`. A name is a module path's
 * leading parts (`vector`, `acme/util`), and no name may be given twice. For
 * a Nish test `nish` is nish's own and cannot be mapped; a test in another
 * language maps it like any package, to that language's port of nish's
 * modules. A dir may not start with `-`, which a tool given it would read
 * as an option (`find -delete`), and neither part may hold a control
 * character, which would split the list a Go run reads one line at a time.
 *
 * @param flags the flags' values, in order
 * @param lang the test's language
 * @returns the map, or why a flag is malformed
 */
export const emitParsePackages = (flags: string[], lang: string): Result<EmitPackages, string> => {
  const m = new EmitPackages()
  for (const f of flags) {
    if (emitHasControl(f)) {
      return Err("--package: a control character, such as a newline, is no part of a name or dir")
    }
    const eq = f.indexOf("=")
    if (eq <= 0 || toI64(eq) === toI64(f.length) - 1) {
      return Err(`--package ${f}: expected <name>=<dir>`)
    }
    const name = f.substring(0, eq)
    const dir = f.substring(toI32(toI64(eq) + 1), f.length)
    if (!emitPathPartsOk(name)) {
      return Err(`--package ${f}: ${name} is not a package name (parts joined by /, none empty, . or ..)`)
    }
    if (dir.startsWith("-")) {
      return Err(`--package ${f}: ${dir} starts with -, which a tool would read as an option; write ./${dir}`)
    }
    if (lang === "nish" && (name === "nish" || name.startsWith("nish/"))) {
      return Err(`--package ${f}: nish/ modules are nish's own; give --nish-root to test them`)
    }
    if (m.names.indexOf(name) >= 0) {
      return Err(`--package ${f}: ${name} is mapped twice`)
    }
    m.names.push(name)
    m.dirs.push(dir)
  }
  return Ok(m)
}

/**
 * The file a module of your own project lives in: `<dir>/<path><ext>` for the
 * longest mapped package `<name>` that the module `<name>/<path>` starts with.
 *
 * @param m the map
 * @param module a contract's module path
 * @param ext the source file's extension in the test's language, such as `.ts`
 * @returns its file, or null when no package maps it or its path is malformed
 */
export const emitModuleFile = (m: EmitPackages, module: string, ext: string): string | null => {
  // emitParsePackages pushes a name and its dir together, so the two lists
  // are the same length; a map built by hand with fewer dirs maps no more names.
  let bestName: string | null = null
  let bestDir = ""
  for (let i = 0; i < m.names.length && i < m.dirs.length; i++) {
    const n = m.names[i]
    const d = m.dirs[i]
    if (module.startsWith(`${n}/`) && (bestName === null || n.length > bestName.length)) {
      bestName = n
      bestDir = d
    }
  }
  if (bestName === null) {
    return null
  }
  const rest = module.substring(`${bestName}/`.length, module.length)
  if (!emitPathPartsOk(rest)) {
    return null
  }
  return joinPath(bestDir, `${rest}${ext}`)
}

/**
 * The modules a contract names, its target's first, each once.
 *
 * @param c the contract
 * @returns the module paths
 */
export const emitContractModules = (c: Contract): string[] => {
  const out: string[] = [c.target.module]
  for (const f of c.functions) {
    const m = f.module
    if (m !== null && out.indexOf(m) < 0) {
      out.push(m)
    }
  }
  return out
}

/**
 * The file a module's Java class lives in: named for the class, in the
 * directory of the module's own, as a Java source tree has it
 * (`<dir>/crypto/Hkdf.java` for `nish/crypto/hkdf` with `nish=<dir>`).
 *
 * @param m the map
 * @param c the contract, whose java override may name another class
 * @param module one of its modules
 * @returns its file, or null when no package maps it or its path is malformed
 */
export const emitJavaModuleFile = (m: EmitPackages, c: Contract, module: string): string | null => {
  const file = emitModuleFile(m, module, "")
  if (file === null) {
    return null
  }
  const name = basename(split(emitJavaModule(c, module), ".").join("/"))
  return joinPath(dirname(file), `${name}.java`)
}

/**
 * Fills in how the test imports each of the contract's modules that a
 * package places: the relative path from `fromDir` to its file, without
 * its extension. A module no package places is left for the emitter: Nish
 * refuses it, and other languages import it by its module path.
 *
 * @param m the map
 * @param c the contract
 * @param fromDir the directory the test is written in; it must exist
 * @param opts where the imports go: `localModules` and `localImports`
 * @param ext the source file's extension in the test's language, such as `.ts`
 * @returns true, or why a placed module's file or `fromDir` does not resolve
 */
export const emitResolveModules = (
  m: EmitPackages,
  c: Contract,
  fromDir: string,
  opts: EmitOptions,
  ext: string,
): Result<boolean, string> => {
  if (m.names.length === 0) {
    return Ok(true)
  }
  const from = realpathOrNull(fromDir)
  if (from === null) {
    return Err(`${fromDir}: the test's directory does not exist`)
  }
  for (const mod of emitContractModules(c)) {
    const file = ext === ".java" ? emitJavaModuleFile(m, c, mod) : emitModuleFile(m, mod, ext)
    if (file === null) {
      continue
    }
    const real = realpathOrNull(file)
    if (real === null || !real.endsWith(ext)) {
      return Err(`${mod}: --package places it at ${file}, which does not exist`)
    }
    opts.localModules.push(mod)
    opts.localImports.push(relativePath(from, real.substring(0, toI32(toI64(real.length) - toI64(ext.length)))))
  }
  return Ok(true)
}

/**
 * The `--package` flags that rebuild a map, for a regenerate command.
 *
 * @param m the map
 * @returns ` --package <name>=<dir>` per package, joined; empty for none
 */
export const emitPackageFlags = (m: EmitPackages): string => {
  let out = ""
  // The lists are the same length (see emitModuleFile).
  for (let i = 0; i < m.names.length && i < m.dirs.length; i++) {
    const n = m.names[i]
    out = `${out} --package ${n}=${m.dirs[i]}`
  }
  return out
}
