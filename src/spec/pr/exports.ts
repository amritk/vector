/**
 * `spec/pr/exports` — every export a PR adds to or changes in a contract's
 * target module is tested by the contract (one of its `functions`) or listed
 * in its `outOfScope` with a reason, so no new surface lands untested. An
 * export is compared by its declaration's text (gitdiffExports) between the
 * fork point from the base and the work tree. Deleting an export the contract
 * tests fails too: its test can no longer build. A change that adds an export
 * the scanner cannot name or resolve (`export *`, a re-export from another
 * module, `export { a }` of an imported `a`) fails closed.
 *
 * With a language other than nish the module is one a `--package` places, in
 * its own repository, its exports are langexportsOf's, and the contract's
 * names are compared as that language spells them.
 */

import { splitLines, trim } from "nish/text"
import { basename, dirname, readTextOrNull, realpathOrNull } from "../../core/fs"
import { langNameIn } from "../../lang/names"
import { contractLoadFile } from "../contract/contract"
import { shapeNishModuleFile } from "../contract/shape"
import { Contract } from "../contract/types"
import { EmitPackages, emitModuleFile } from "../emit/packages"
import { emitTargetExt } from "../emit/target"
import { GitdiffExport, gitdiffForkPoint, gitdiffPrefix, gitdiffShow, gitdiffTop } from "./gitdiff"
import { langexportsOf } from "./langexports"
import { PrReport } from "./report"

/** One export the change added, changed or deleted. */
export class ExportsChange {
  /** The name it exports; for an unnamed export, the line that declares it. */
  name: string
  /** "added", "changed", "deleted", or "unnamed" for an export the scanner cannot name or resolve. */
  kind: string
  /** For an unnamed export, where it is and why it cannot be named; "" otherwise. */
  why: string

  /**
   * Makes a change.
   *
   * @param name the name it exports
   * @param kind "added", "changed", "deleted" or "unnamed"
   * @param why where an unnamed export is and why it cannot be named, or ""
   */
  constructor(name: string, kind: string, why: string) {
    this.name = name
    this.kind = kind
    this.why = why
  }
}

/** The export named `name`, or null. */
const exportsFind = (list: GitdiffExport[], name: string): GitdiffExport | null => {
  for (const e of list) {
    if (e.name === name) {
      return e
    }
  }
  return null
}

/** Whether `list` has an unnamed export whose text is `body`. */
const exportsHasUnnamed = (list: GitdiffExport[], body: string): boolean => {
  for (const e of list) {
    if (e.name.length === 0 && e.body === body) {
      return true
    }
  }
  return false
}

/**
 * The exports that differ between two versions of a module: added and
 * changed in the order the new text declares them, then the deleted in the
 * order the old one did. An export the scanner cannot name or resolve is
 * "unnamed" unless the old text has it word for word.
 *
 * @param before the module at the fork point; "" when it did not exist
 * @param after the module now; "" when it is gone
 * @returns the changes
 */
export const exportsDiff = (before: string, after: string): ExportsChange[] => exportsDiffIn("nish", before, after)

/**
 * The exports that differ between two versions of a module in any language
 * vector reads (exportsDiff says how).
 *
 * @param lang "nish", "typescript", "python", "rust" or "go"
 * @param before the module at the fork point; "" when it did not exist
 * @param after the module now; "" when it is gone
 * @returns the changes
 */
export const exportsDiffIn = (lang: string, before: string, after: string): ExportsChange[] => {
  const old = langexportsOf(lang, before)
  const now = langexportsOf(lang, after)
  const out: ExportsChange[] = []
  const seen = new Set<string>()
  for (const e of now) {
    if (e.name.length === 0) {
      if (!exportsHasUnnamed(old, e.body)) {
        // An empty body has no lines; its first line is then empty.
        const lines = splitLines(e.body)
        const first = trim(lines.length > 0 ? lines[0] : "")
        out.push(new ExportsChange(first, "unnamed", `line ${e.line}: ${e.problem}`))
      }
      continue
    }
    if (seen.has(e.name)) {
      continue
    }
    seen.add(e.name)
    const was = exportsFind(old, e.name)
    if (was === null) {
      out.push(new ExportsChange(e.name, "added", ""))
    } else if (was.body !== e.body) {
      out.push(new ExportsChange(e.name, "changed", ""))
    }
  }
  // A module it cannot read has no exports to compare: nothing is known to be deleted.
  if (lang !== "nish" && now.length === 1 && now[0].problem.startsWith("a module it cannot read")) {
    return out
  }
  for (const e of old) {
    if (e.name.length > 0 && !seen.has(e.name)) {
      seen.add(e.name)
      out.push(new ExportsChange(e.name, "deleted", ""))
    }
  }
  return out
}

/**
 * The names a contract tests in its target module: its functions whose
 * module is the target's, or not given, and, in Nish, the classes its
 * sequences build.
 *
 * @param c the contract
 * @param lang the module's language, whose spelling the names have (langNameIn); nish keeps the contract's
 * @returns the names
 */
export const exportsTested = (c: Contract, lang: string): string[] => {
  const out: string[] = []
  for (const f of c.functions) {
    const m = f.module
    if (m === null || m === c.target.module) {
      out.push(lang === "nish" ? f.name : langNameIn(lang, f.name, true, f.names))
    }
  }
  // Only the Nish test builds a class (emitTargetSequenceRefusals), so in another language it is untested.
  if (lang === "nish") {
    for (const x of c.classes ?? []) {
      out.push(x.make.name)
    }
  }
  return out
}

/**
 * Whether an outOfScope entry `listed` is the export `name`: as written, or,
 * for a name in the contract's own camelCase, as `lang` spells a function.
 */
const exportsLists = (lang: string, listed: string, name: string): boolean => {
  if (listed === name || lang === "nish") {
    return listed === name
  }
  const c = listed.length > 0 ? listed.charCodeAt(0) : 0
  return c >= 0x61 && c <= 0x7a && langNameIn(lang, listed, true, null) === name
}

/** The first reason any of the contracts gives for leaving `name` out of scope, or null. */
const exportsOutOfScope = (cs: Contract[], lang: string, name: string): string | null => {
  for (const c of cs) {
    const list = c.outOfScope
    if (list !== null) {
      for (const o of list) {
        if (exportsLists(lang, o.name, name) && trim(o.reason).length > 0) {
          return o.reason
        }
      }
    }
  }
  return null
}

/**
 * Judges a module's changed exports against a contract.
 *
 * @param r the report to fill
 * @param c the contract
 * @param changes the exports that changed (exportsDiff)
 */
export const exportsJudge = (r: PrReport, c: Contract, changes: ExportsChange[]): void =>
  exportsJudgeAll(r, [c], "nish", changes, "")

/**
 * Judges a module's changed exports against every contract that targets it:
 * an export is covered when any of them tests it, or, when none does, any
 * lists it in outOfScope with a reason. One module tested by two specs (HMAC
 * by RFC 4231, PBKDF2 by RFC 7914) is judged on what the two cover together,
 * where each alone leaves the other's functions uncovered.
 *
 * @param r the report to fill
 * @param cs the contracts, all targeting the module
 * @param lang the module's language
 * @param changes the exports that changed (exportsDiff)
 * @param where what each line starts with: "" for one module, `<file>: ` when the report covers several
 */
export const exportsJudgeAll = (
  r: PrReport,
  cs: Contract[],
  lang: string,
  changes: ExportsChange[],
  where: string,
): void => {
  const tested: string[] = []
  for (const c of cs) {
    for (const name of exportsTested(c, lang)) {
      tested.push(name)
    }
  }
  for (const ch of changes) {
    if (ch.kind === "unnamed") {
      r.items.push(`${where}unnamed ${ch.name}`)
      r.problems.push(
        `${where}${ch.why}: give it a declaration of its own the contract can test, since the gate refuses what it cannot name`,
      )
      continue
    }
    const isTested = tested.indexOf(ch.name) >= 0
    const reason = exportsOutOfScope(cs, lang, ch.name)
    r.items.push(`${where}${ch.kind} ${ch.name}${isTested ? " (tested)" : ""}`)
    if (ch.kind === "deleted") {
      if (isTested) {
        const who = cs.length > 1 ? "a contract" : "the contract"
        r.problems.push(`${where}export ${ch.name} is deleted, but ${who} tests it: its test can no longer build`)
      } else {
        const tail = reason !== null ? ", so its outOfScope entry can go" : ""
        const who = cs.length > 1 ? "no contract tests it" : "the contract does not test it"
        r.notes.push(`${where}export ${ch.name} is deleted; ${who}${tail}`)
      }
    } else if (!isTested) {
      if (reason !== null) {
        r.notes.push(`${where}export ${ch.name} is ${ch.kind}, out of scope: ${reason}`)
      } else {
        const tail =
          cs.length > 1
            ? "no contract tests it or lists it in outOfScope with a reason"
            : "the contract neither tests it nor lists it in outOfScope with a reason"
        r.problems.push(`${where}export ${ch.name} is ${ch.kind}, but ${tail}`)
      }
    }
  }
}

/** The contracts that target one module, in the order the command line first names it. */
class ExportsModule {
  /** The module's file, from the nish root or the top of its own repository, such as std/crypto/hmac.ts. */
  file: string
  /** The contracts targeting it. */
  contracts: Contract[]

  /**
   * Makes a group.
   *
   * @param file the module's file
   * @param first the first contract targeting it
   */
  constructor(file: string, first: Contract) {
    this.file = file
    this.contracts = [first]
  }

  /**
   * Whether a contract with id `id` is already in the group: the same
   * contract given twice is judged once, as one contract.
   *
   * @param id the contract's id
   * @returns true when one of the group's contracts has that id
   */
  has(id: string): boolean {
    for (const c of this.contracts) {
      if (c.contract === id) {
        return true
      }
    }
    return false
  }
}

/** Adds `c` to the group of the module `file`, or starts one. */
const exportsGroup = (modules: ExportsModule[], file: string, c: Contract): void => {
  for (const m of modules) {
    if (m.file === file) {
      if (!m.has(c.contract)) {
        m.contracts.push(c)
      }
      return
    }
  }
  modules.push(new ExportsModule(file, c))
}

/**
 * Checks the exports a change makes to a contract's target module, in the
 * nish checkout at `nishRoot`, against its fork point from `base`.
 *
 * @param contractPath the contract file
 * @param nishRoot the nish checkout, a git work tree, whose std/ holds the module
 * @param base the ref the change is against
 * @returns the report, or `Err` when the contract cannot be read, its target
 *   is outside nish, the module exists but cannot be read, or git fails
 */
export const exportsCheck = (contractPath: string, nishRoot: string, base: string): Result<PrReport, string> =>
  exportsCheckAll([contractPath], nishRoot, base)

/**
 * Checks the exports a change makes to every module the contracts target:
 * each module once, against all the contracts that target it (exportsJudgeAll).
 *
 * @param contractPaths the contract files, at least one
 * @param nishRoot the nish checkout, a git work tree, whose std/ holds the modules
 * @param base the ref the change is against
 * @returns the report, or `Err` when no contract is given, a contract cannot
 *   be read, a target is outside nish, a module exists but cannot be read, or git fails
 */
export const exportsCheckAll = (contractPaths: string[], nishRoot: string, base: string): Result<PrReport, string> => {
  if (contractPaths.length === 0) {
    return Err("no contract given")
  }
  const modules: ExportsModule[] = []
  for (const contractPath of contractPaths) {
    const loaded = contractLoadFile(contractPath)
    if (loaded.isErr()) {
      return Err(`${contractPath}: not a contract: ${loaded.error.join("; ")}`)
    }
    const c = loaded.value
    const file = shapeNishModuleFile(c.target.module)
    if (file === null) {
      return Err(`${contractPath}: target.module ${c.target.module} is not a nish module (nish/<path>)`)
    }
    exportsGroup(modules, file, c)
  }
  const fork = gitdiffForkPoint(nishRoot, base).orReturn()
  const prefix = gitdiffPrefix(nishRoot).orReturn()
  const top = gitdiffTop(nishRoot).orReturn()
  const files: string[] = []
  for (const m of modules) {
    files.push(m.file)
  }
  const r = new PrReport("exports", `spec exports of ${files.join(", ")} against ${base}`)
  for (const m of modules) {
    const before = gitdiffShow(top, fork, `${prefix}${m.file}`).orReturn()
    const after = readTextOrNull(`${nishRoot}/${m.file}`)
    if (after === null && realpathSync(`${nishRoot}/${m.file}`).isOk()) {
      return Err(
        `${nishRoot}/${m.file} exists but cannot be read as text: it is not deleted, so its exports cannot be judged`,
      )
    }
    if (before === null && after === null) {
      r.problems.push(`${m.file} exists neither at the fork point nor now: is ${nishRoot} the nish checkout?`)
      continue
    }
    const where = modules.length > 1 ? `${m.file}: ` : ""
    exportsJudgeAll(r, m.contracts, "nish", exportsDiff(before ?? "", after ?? ""), where)
  }
  return Ok(r)
}

/** The resolved path of `path`, or, when the change deleted it, where it was: under its nearest parent that is left. */
const exportsResolve = (path: string): string => {
  let at = path
  let rest = ""
  while (true) {
    const real = realpathOrNull(at)
    if (real !== null) {
      return `${real}${rest}`
    }
    const up = dirname(at)
    if (up === at) {
      return path
    }
    rest = `/${basename(at)}${rest}`
    at = up
  }
}

/** The nearest directory above the file `path` that exists. */
const exportsParent = (path: string): string => {
  let at = dirname(path)
  while (realpathOrNull(at) === null && dirname(at) !== at) {
    at = dirname(at)
  }
  return at
}

/**
 * Checks the exports a change makes to every Python, Rust, Go or TypeScript
 * module the contracts target, each in the repository its `--package` places
 * it in, against that repository's fork point from `base`.
 *
 * @param contractPaths the contract files, at least one
 * @param lang "typescript", "python", "rust" or "go"
 * @param packages where each package's modules live (emitParsePackages)
 * @param base the ref the change is against
 * @returns the report, or `Err` when no contract is given, a contract cannot
 *   be read, no package places a target, a module exists but cannot be read, or git fails
 */
export const exportsCheckIn = (
  contractPaths: string[],
  lang: string,
  packages: EmitPackages,
  base: string,
): Result<PrReport, string> => {
  if (contractPaths.length === 0) {
    return Err("no contract given")
  }
  const modules: ExportsModule[] = []
  for (const contractPath of contractPaths) {
    const loaded = contractLoadFile(contractPath)
    if (loaded.isErr()) {
      return Err(`${contractPath}: not a contract: ${loaded.error.join("; ")}`)
    }
    const c = loaded.value
    const placed = emitModuleFile(packages, c.target.module, emitTargetExt(lang))
    if (placed === null) {
      return Err(`${contractPath}: no --package <name>=<dir> says where the ${lang} module ${c.target.module} lives`)
    }
    exportsGroup(modules, exportsResolve(placed), c)
  }
  const r = new PrReport("exports", "")
  const files: string[] = []
  for (const m of modules) {
    const top = gitdiffTop(exportsParent(m.file)).orReturn()
    const under = top.endsWith("/") ? top : `${top}/`
    if (!m.file.startsWith(under)) {
      return Err(`${m.file} is not inside its repository ${top}`)
    }
    const file = m.file.substring(under.length, m.file.length)
    files.push(file)
    const fork = gitdiffForkPoint(top, base).orReturn()
    const before = gitdiffShow(top, fork, file).orReturn()
    const after = readTextOrNull(m.file)
    if (after === null && realpathOrNull(m.file) !== null) {
      return Err(`${m.file} exists but cannot be read as text: it is not deleted, so its exports cannot be judged`)
    }
    if (before === null && after === null) {
      const module = m.contracts.length > 0 ? m.contracts[0].target.module : ""
      r.problems.push(`${file} exists neither at the fork point nor now: does --package place ${module} there?`)
      continue
    }
    const where = modules.length > 1 ? `${file}: ` : ""
    exportsJudgeAll(r, m.contracts, lang, exportsDiffIn(lang, before ?? "", after ?? ""), where)
  }
  r.title = `spec exports of ${files.join(", ")} against ${base}`
  return Ok(r)
}
