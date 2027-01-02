/**
 * `spec/run` — running an emitted test against a nish install, and reading
 * its transcript back in the contract's terms: which requirement each
 * `PASS` / `FAIL` line speaks to, and whether the transcript is the one the
 * test's own `main` wrote.
 */

import { splitLines } from "nish/text"
import { diagErrorText } from "../../core/diag"
import { basename, joinPath, makeTempDir, mkdirAll, realpathOrNull } from "../../core/fs"
import { hexRandom, toHex } from "../../core/hex"
import { runProcess } from "../../core/process"
import { Clause, ClauseKind, Contract, Truncate } from "../contract/types"
import { EMIT_SLOW_SKIP, emitQuote } from "../emit/lit"

/** A clause's outcome, ordered from best to worst: a requirement takes its clauses' worst. */
export enum RunOutcome {
  /** The clause ran and held. */
  Pass = 0,
  /** A property with no samples, which the emitted test skips. */
  Skip = 1,
  /** The clause could not be run. */
  NotRun = 2,
  /** The clause ran and did not hold. */
  Fail = 3,
}

/**
 * An outcome's name, as reports show it.
 *
 * @param o the outcome
 * @returns `pass`, `skip`, `not-run` or `fail`
 */
export const runOutcomeName = (o: RunOutcome): string => {
  if (o === RunOutcome.Pass) {
    return "pass"
  }
  if (o === RunOutcome.Skip) {
    return "skip"
  }
  if (o === RunOutcome.Fail) {
    return "fail"
  }
  return "not-run"
}

/** What the transcript says of one clause. */
export class RunClause {
  /** The clause's id. */
  id: string
  /** Its outcome; `NotRun` when no line reported it. */
  outcome: RunOutcome
  /** The line that reported it, or "" when none did. */
  line: string
  /** Why it failed: the indented line after a `FAIL`, or "". */
  detail: string
  /** A failed property's smaller failing input, or that none was found; "" when the test printed neither. */
  shrunk: string
  /** Whether it is a slow iterated vector the test skipped because `--slow` was not passed. */
  slow: boolean
  /** The truncation its vector is held to, or null when it compares the whole result. */
  truncate: Truncate | null

  /**
   * Makes a clause that no line has reported yet.
   *
   * @param id the clause's id
   */
  constructor(id: string) {
    this.id = id
    this.outcome = RunOutcome.NotRun
    this.line = ""
    this.detail = ""
    this.shrunk = ""
    this.slow = false
    this.truncate = null
  }
}

/** A run's verdict: the status and each requirement's outcome. */
export class RunVerdict {
  /** SATISFIED: every clause passed. VIOLATED: one failed. ERROR: anything else. */
  status: string
  /** The requirements' ids, in contract order. */
  requirements: string[]
  /** Each requirement's outcome: the worst of the clauses that cover it. */
  outcomes: RunOutcome[]

  /** Makes an empty verdict. */
  constructor() {
    this.status = "ERROR"
    this.requirements = []
    this.outcomes = []
  }
}

/** Everything a run did: its verdict, its clauses and its transcript. */
export class RunResult {
  /** The verdict. */
  verdict: RunVerdict
  /** The contract's id. */
  contract: string
  /** The test's exit status, -1 when it timed out. */
  exitCode: i32
  /** Each clause, in contract order. */
  clauses: RunClause[]
  /** Why the transcript cannot be trusted; any entry makes the run an ERROR. */
  integrity: string[]
  /** The test's standard output. */
  stdout: string
  /** The test's standard error. */
  stderr: string

  /**
   * Makes a result.
   *
   * @param contract the contract's id
   * @param exitCode the test's exit status
   * @param stdout its standard output
   * @param stderr its standard error
   */
  constructor(contract: string, exitCode: i32, stdout: string, stderr: string) {
    this.verdict = new RunVerdict()
    this.contract = contract
    this.exitCode = exitCode
    this.clauses = []
    this.integrity = []
    this.stdout = stdout
    this.stderr = stderr
  }
}

/** A clause line's outcome and id: `PASS  [V1] …` → Pass, "V1"; null for any other line. */
class RunLine {
  outcome: RunOutcome
  id: string
  constructor(outcome: RunOutcome, id: string) {
    this.outcome = outcome
    this.id = id
  }
}

const runReadLine = (line: string): RunLine | null => {
  if (line.length < 8 || line.substring(4, 7) !== "  [") {
    return null
  }
  const word = line.substring(0, 4)
  let o = RunOutcome.NotRun
  if (word === "PASS") {
    o = RunOutcome.Pass
  } else if (word === "FAIL") {
    o = RunOutcome.Fail
  } else if (word === "SKIP") {
    o = RunOutcome.Skip
  } else {
    return null
  }
  const close = toI32(line.indexOf("]", 7))
  if (close <= 7) {
    return null
  }
  return new RunLine(o, line.substring(7, close))
}

/** The first of `clauses` with id `id`, as runClauseIndex finds it; null when none has it. */
const runClauseOf = (clauses: Clause[], id: string): Clause | null => {
  for (const k of clauses) {
    if (k.id === id) {
      return k
    }
  }
  return null
}

/** The first of a run's clauses with id `id`, which runParse makes one per contract clause, in order; null when none has it. */
const runRunClauseOf = (clauses: RunClause[], id: string): RunClause | null => {
  for (const r of clauses) {
    if (r.id === id) {
      return r
    }
  }
  return null
}

const runClauseIndex = (c: Contract, id: string): i32 => {
  for (let i = 0; i < c.clauses.length; i++) {
    if (c.clauses[i].id === id) {
      return i
    }
  }
  return -1
}

/** Whether a line is what an emitted test prints once it has shrunk a failing sample. */
const runIsShrunk = (line: string): boolean =>
  line.startsWith("      shrunk (tries: ") || line.startsWith("      no smaller input failed the same way (tries: ")

/**
 * Reads a test's output: each clause's outcome from the line that reports
 * it (`PASS  [id] …`, `FAIL  [id] …` with its reason indented on the next
 * line, `SKIP  [id] …`). A line naming no clause of the contract is ignored;
 * a clause no line names is not-run. A skip of a vector the contract marks
 * slow, with the slow reason, is marked slow: left out on purpose.
 *
 * @param c the contract
 * @param stdout the test's standard output
 * @returns one entry per clause, in contract order
 */
export const runParse = (c: Contract, stdout: string): RunClause[] => {
  const out: RunClause[] = []
  for (const k of c.clauses) {
    const r = new RunClause(k.id)
    r.truncate = k.truncate
    out.push(r)
  }
  const lines = splitLines(stdout)
  // The failed property whose shrinking the lines may still report.
  let failed: RunClause | null = null
  for (let i = 0; i < lines.length; i++) {
    const m = runReadLine(lines[i])
    if (m === null) {
      // The module may print while its input is shrunk, so the test's own line
      // is the last one before the next clause or the end.
      if (lines[i].startsWith("vector-done ")) {
        failed = null
      } else if (failed !== null && runIsShrunk(lines[i])) {
        failed.shrunk = lines[i].substring(6, lines[i].length)
      }
      continue
    }
    failed = null
    // out holds one clause per contract clause, with its id, in contract
    // order: the first of each with this id is the same clause, or neither is.
    const r = runRunClauseOf(out, m.id)
    const k = runClauseOf(c.clauses, m.id)
    if (r === null || k === null) {
      continue
    }
    r.outcome = m.outcome
    r.line = lines[i]
    r.detail = ""
    r.shrunk = ""
    const it = k.iterate
    r.slow = m.outcome === RunOutcome.Skip && (it?.slow ?? false) && lines[i].endsWith(` (${EMIT_SLOW_SKIP})`)
    if (m.outcome === RunOutcome.Fail && i + 1 < lines.length && lines[i + 1].startsWith("      ")) {
      r.detail = lines[i + 1].substring(6, lines[i + 1].length)
      if (k.kind === ClauseKind.Property && r.detail.startsWith("sample ")) {
        failed = r
      }
    }
  }
  return out
}

/** An end line's nonce and bits: `vector-done <nonce> <bits>`; null for any other line. */
class RunEnd {
  nonce: string
  bits: string
  constructor(nonce: string, bits: string) {
    this.nonce = nonce
    this.bits = bits
  }
}

const runReadEnd = (line: string): RunEnd | null => {
  const head = "vector-done "
  if (!line.startsWith(head)) {
    return null
  }
  const rest = line.substring(head.length, line.length)
  const sp = toI32(rest.indexOf(" "))
  if (sp <= 0) {
    return null
  }
  const nonce = rest.substring(0, sp)
  const spaced = rest.substring(sp, rest.length)
  const bits = spaced.substring(1, spaced.length)
  for (let i = 0; i < bits.length; i++) {
    const b = bits.substring(i, i + 1)
    if (b !== "0" && b !== "1") {
      return null
    }
  }
  for (let i = 0; i < nonce.length; i++) {
    const ch = toI32(nonce.charCodeAt(i))
    if (ch <= 32 || ch === 127) {
      return null
    }
  }
  return new RunEnd(nonce, bits)
}

/**
 * Checks that a transcript is the one the emitted test wrote. The module
 * under test runs in the same process and can print anything, so a clause
 * line alone proves nothing: the run must reach the end of `main` (its
 * `vector-done <nonce> <bits>` line, with the nonce this run passed in), every
 * clause must be reported once and before that line, and each printed outcome
 * must match what the clause returned to `main` (pass and skip return true).
 *
 * @param c the contract
 * @param stdout the test's standard output
 * @param nonce the nonce the run passed the test
 * @param clauses the clauses as runParse read them
 * @returns each reason the transcript cannot be trusted; empty when it can
 */
export const runTranscript = (c: Contract, stdout: string, nonce: string, clauses: RunClause[]): string[] => {
  const problems: string[] = []
  const lines = splitLines(stdout)
  // The end lines are listed, not counted: a list's length cannot overflow.
  const otherEnds: i32[] = []
  const mineEnds: i32[] = []
  let end = -1
  let bits = ""
  for (let i = 0; i < lines.length; i++) {
    const e = runReadEnd(lines[i])
    if (e === null) {
      continue
    }
    if (e.nonce !== nonce) {
      otherEnds.push(i)
    } else {
      if (mineEnds.length === 0) {
        end = i
        bits = e.bits
      }
      mineEnds.push(i)
    }
  }
  const others = otherEnds.length
  const mine = mineEnds.length
  if (others > 0) {
    problems.push(
      `${others} vector-done line(s) with the wrong nonce: something other than the test's main printed them`,
    )
  }
  if (mine === 0) {
    problems.push(
      "the test never reached the end of main (no vector-done line with this run's nonce): it stopped early, or the module exited the process",
    )
    return problems
  }
  if (mine > 1) {
    problems.push(`${mine} vector-done lines carry this run's nonce`)
  }
  // Each report's clause index, one entry per line that reports a clause.
  const reported: i32[] = []
  for (let i = 0; i < lines.length; i++) {
    const m = runReadLine(lines[i])
    if (m === null) {
      continue
    }
    const at = runClauseIndex(c, m.id)
    if (at < 0) {
      continue
    }
    reported.push(at)
    if (i > end) {
      problems.push(`[${m.id}] reported after the test's main had finished`)
    }
  }
  for (let i = 0; i < c.clauses.length; i++) {
    const id = c.clauses[i].id
    const times: i32[] = []
    for (const at of reported) {
      if (at === i) {
        times.push(at)
      }
    }
    if (times.length > 1) {
      problems.push(`[${id}] reported ${times.length} times; a clause reports once`)
    }
  }
  if (bits.length !== c.clauses.length) {
    problems.push(`the end line records ${bits.length} clause result(s), but the contract has ${c.clauses.length}`)
    return problems
  }
  for (let i = 0; i < c.clauses.length; i++) {
    const o = i < clauses.length ? clauses[i].outcome : RunOutcome.NotRun
    const returned = bits.substring(i, i + 1) === "1"
    const printed = o === RunOutcome.Pass || o === RunOutcome.Skip
    if (o === RunOutcome.NotRun || returned !== printed) {
      problems.push(`[${c.clauses[i].id}] returned ${returned} to main, but its line says ${runOutcomeName(o)}`)
    }
  }
  return problems
}

const runRank = (o: RunOutcome): i32 => {
  if (o === RunOutcome.Pass) {
    return 0
  }
  if (o === RunOutcome.Skip) {
    return 1
  }
  return o === RunOutcome.NotRun ? 2 : 3
}

/**
 * Judges a run. Each requirement takes the worst outcome of the clauses that
 * cover it (not-run when none does), leaving out a slow vector skipped for
 * want of `--slow`: one covered only by those is a skip. The run is an ERROR
 * when its transcript cannot be trusted; else VIOLATED when a clause failed;
 * else an ERROR when a clause other than a slow skip did not pass, every
 * clause was a slow skip, or the test exited nonzero; else SATISFIED, over what ran.
 *
 * @param c the contract
 * @param clauses the clauses as runParse read them
 * @param exitCode the test's exit status
 * @param integrity the problems runTranscript found
 * @returns the verdict
 */
export const runJudge = (c: Contract, clauses: RunClause[], exitCode: i32, integrity: string[]): RunVerdict => {
  const v = new RunVerdict()
  for (const r of c.requirements) {
    let worst = RunOutcome.Pass
    let any = false
    let slow = false
    for (let i = 0; i < c.clauses.length; i++) {
      if (c.clauses[i].covers.indexOf(r.id) < 0) {
        continue
      }
      if (i < clauses.length && clauses[i].slow) {
        slow = true
        continue
      }
      any = true
      const o = i < clauses.length ? clauses[i].outcome : RunOutcome.NotRun
      if (runRank(o) > runRank(worst)) {
        worst = o
      }
    }
    v.requirements.push(r.id)
    v.outcomes.push(any ? worst : slow ? RunOutcome.Skip : RunOutcome.NotRun)
  }
  let failed = false
  let unpassed = false
  let passed = false
  let skippedSlow = false
  for (const k of clauses) {
    if (k.outcome === RunOutcome.Fail) {
      failed = true
    } else if (k.outcome === RunOutcome.Pass) {
      passed = true
    } else if (k.slow) {
      skippedSlow = true
    } else {
      unpassed = true
    }
  }
  if (integrity.length > 0) {
    v.status = "ERROR"
  } else if (failed) {
    v.status = "VIOLATED"
  } else if (unpassed || (skippedSlow && !passed) || exitCode !== 0 || clauses.length !== c.clauses.length) {
    v.status = "ERROR"
  } else {
    v.status = "SATISFIED"
  }
  return v
}

/**
 * A fresh nonce for one run: 16 random bytes as hex (`hexRandom`, which is
 * enough: the nonce closes accidental output, not a forged end line). It is
 * passed to the test on the command line, never written into its source, so
 * the build stays cacheable.
 *
 * @returns 32 lowercase hex digits
 */
export const runNonce = (): string => hexRandom(16)

/** A scratch nish install: a copy of a seed whose std is a root's std plus overrides. */
export class RunScratch {
  /** The install's root: bin/, libexec/, runtime/, std/. */
  dir: string
  /** The compiler to run: `<dir>/libexec/nish`, never a wrapper. */
  nish: string

  /**
   * Makes a scratch handle.
   *
   * @param dir the install's root
   */
  constructor(dir: string) {
    this.dir = dir
    this.nish = joinPath(dir, "libexec/nish")
  }
}

/**
 * Where a nish root keeps the install to copy: an install itself (it has
 * `libexec/nish`, like `.nish/`), or a checkout's last release at
 * `build/seed`.
 *
 * @param nishRoot a nish install or checkout
 * @returns the seed's directory, or `Err` when the root has neither
 */
export const runSeedOf = (nishRoot: string): Result<string, string> => {
  if (isExecutableSync(joinPath(nishRoot, "libexec/nish"))) {
    return Ok(nishRoot)
  }
  const seed = joinPath(nishRoot, "build/seed")
  if (isExecutableSync(joinPath(seed, "libexec/nish"))) {
    return Ok(seed)
  }
  return Err(`${nishRoot} is neither a nish install (libexec/nish) nor a checkout with build/seed`)
}

/**
 * Whether a path is a relative path under `std/` with no `..` part: the only
 * places an override may write.
 *
 * @param rel the path
 * @returns true when it is under std/
 */
export const runIsStdPath = (rel: string): boolean => {
  if (!rel.startsWith("std/") || rel.length <= 4) {
    return false
  }
  const parts: string[] = []
  let start = 0
  for (let i = 0; i < rel.length; i++) {
    if (rel.substring(i, i + 1) === "/") {
      parts.push(rel.substring(start, i))
      start = i + 1
    }
  }
  parts.push(rel.substring(start, rel.length))
  for (const p of parts) {
    if (p === ".." || p === "." || p.length === 0) {
      return false
    }
  }
  return true
}

/**
 * Removes a directory and everything below it.
 *
 * @param dir the directory
 * @returns Ok once it is gone, else why it could not be removed
 */
export const runRemove = (dir: string): Result<boolean, string> => {
  const r = runProcess(["rm", "-rf", dir], "", 120000).orReturn()
  if (r.status !== 0) {
    return Err(`cannot remove ${dir}: ${r.stderr}`)
  }
  return Ok(true)
}

const runCopy = (from: string, to: string): Result<boolean, string> => {
  const r = runProcess(["cp", "-RP", from, to], "", 120000).orReturn()
  if (r.status !== 0) {
    return Err(`cannot copy ${from} to ${to}: ${r.stderr}`)
  }
  return Ok(true)
}

/**
 * Removes a scratch install and everything in it.
 *
 * @param s the scratch install
 * @returns `Ok(true)`, or `Err` when it could not be removed
 */
export const runDisposeScratch = (s: RunScratch): Result<boolean, string> => runRemove(s.dir)

/**
 * Refuses a path whose directory is reached through a symlink: each part of
 * `rel`'s directory that exists must resolve to itself under `base`, so
 * creating or writing below it stays inside `base`.
 */
const runCheckInside = (base: string, rel: string, where: string, what: string): Result<boolean, string> => {
  for (let at = 0; at < rel.length; at++) {
    if (rel.substring(at, at + 1) !== "/") {
      continue
    }
    const full = joinPath(base, rel.substring(0, at))
    if (lstatOwnerModeSync(full).isErr()) {
      return Ok(true)
    }
    const real = realpathOrNull(full)
    if (real === null || real !== full) {
      return Err(`${where}: ${rel.substring(0, at)} is a symlink, which ${what} ${rel} would write through`)
    }
  }
  return Ok(true)
}

/**
 * Writes each of `texts` at its path in `paths`, from `dir`, as a regular
 * file of its own. A path whose directory is reached through a symlink is
 * refused before anything is written; a path that is itself a link is
 * unlinked (never what it points at) and created afresh, so no write leaves
 * `dir`.
 *
 * @param dir the directory the paths are from, such as a scratch install or a copy of a checkout
 * @param paths the files to write, each relative to `dir`
 * @param texts what each file holds
 * @param where what `dir` is, for the message, such as "scratch"
 * @param what what each file is, for the message, such as "override"
 * @returns `Ok(true)`, or `Err` naming the part of a path that is a symlink, or a file that cannot be written
 */
export const runWriteInside = (
  dir: string,
  paths: string[],
  texts: string[],
  where: string,
  what: string,
): Result<boolean, string> => {
  const base = realpathOrNull(dir)
  if (base === null) {
    return Err(`cannot resolve ${dir}`)
  }
  if (texts.length !== paths.length) {
    return Err(`${where}: ${paths.length} ${what} path(s) but ${texts.length} text(s)`)
  }
  for (const rel of paths) {
    runCheckInside(base, rel, where, what).orReturn()
  }
  // The lengths are equal, checked above: `i < texts.length` only proves texts[i].
  for (let i = 0; i < paths.length && i < texts.length; i++) {
    const target = joinPath(base, paths[i])
    const text = texts[i]
    const name = basename(target)
    if (name.length >= target.length) {
      return Err(`cannot write ${target}: it names no file in a directory`)
    }
    const parent = target.substring(0, target.length - name.length - 1)
    mkdirAll(parent, 0o755).orReturn()
    // The file itself may be a link: remove it (never what it points at),
    // then create the file afresh, refusing to follow anything in its place.
    const gone = unlinkSync(target)
    if (gone.isErr() && gone.error !== 2) {
      return Err(`cannot replace ${target} (errno ${gone.error})`)
    }
    const n = createFileSync(target, text, 0o644)
    if (n.isErr()) {
      return Err(`cannot write ${target} (errno ${n.error})`)
    }
  }
  return Ok(true)
}

const runFillScratch = (
  s: RunScratch,
  nishRoot: string,
  seed: string,
  paths: string[],
  texts: string[],
): Result<boolean, string> => {
  const entries = readdirSync(seed)
  if (entries.isErr()) {
    return Err(`cannot read ${seed} (errno ${entries.error})`)
  }
  for (const e of entries.value) {
    if (e !== "std") {
      runCopy(joinPath(seed, e), joinPath(s.dir, e)).orReturn()
    }
  }
  // std/ is copied with its symlinks kept as links. A link nothing writes
  // through is harmless; an override must not write through one.
  runCopy(joinPath(nishRoot, "std"), joinPath(s.dir, "std")).orReturn()
  return runWriteInside(s.dir, paths, texts, "scratch", "override")
}

/** Where a scratch install comes from: the root, resolved, and its seed. */
class RunScratchSource {
  /** The nish root, resolved. */
  root: string
  /** The root's seed (runSeedOf). */
  seed: string

  /**
   * Makes a scratch's source.
   *
   * @param root the nish root, resolved
   * @param seed its seed
   */
  constructor(root: string, seed: string) {
    this.root = root
    this.seed = seed
  }
}

/** Checks the overrides and the root, and finds the root's seed, before anything is written. */
const runScratchSource = (nishRoot: string, paths: string[], texts: string[]): Result<RunScratchSource, string> => {
  if (paths.length !== texts.length) {
    return Err("scratch: the override paths and texts differ in number")
  }
  for (const p of paths) {
    if (!runIsStdPath(p)) {
      return Err(`scratch: override ${p} is not a path under std/`)
    }
  }
  const root = realpathOrNull(nishRoot)
  if (root === null) {
    return Err(`scratch: ${nishRoot} does not exist`)
  }
  const seed = runSeedOf(root).orReturn()
  if (!isDirectorySync(joinPath(root, "std"))) {
    return Err(`scratch: ${joinPath(root, "std")} does not exist`)
  }
  return Ok(new RunScratchSource(root, seed))
}

/**
 * Makes a scratch nish install: a copy of the root's seed (runSeedOf)
 * without its std, the root's own `std/`, and the overrides written over it.
 * `nish run` resolves `nish/…` imports to the std beside its binary, so a
 * test run with the scratch's compiler sees the overridden library and
 * nothing else does. An override reached through a symlink in `std/` is
 * refused; a link on the overridden file itself is replaced, never written
 * through, and every other link is left as it is.
 *
 * @param nishRoot a nish install or checkout
 * @param paths where each override goes, relative and under `std/`
 * @param texts each override's contents, matching `paths`
 * @returns the install, or `Err` when it could not be made (nothing is left behind)
 */
export const runMakeScratch = (nishRoot: string, paths: string[], texts: string[]): Result<RunScratch, string> => {
  const source = runScratchSource(nishRoot, paths, texts).orReturn()
  const s = new RunScratch(makeTempDir("vector-scratch-").orReturn())
  const unfilled = diagErrorText(runFillScratch(s, source.root, source.seed, paths, texts))
  if (unfilled !== null) {
    const gone = diagErrorText(runDisposeScratch(s))
    return Err(gone !== null ? `${unfilled}; ${gone}` : unfilled)
  }
  return Ok(s)
}

/**
 * Makes a scratch nish install as runMakeScratch does, but in `dir`, which
 * the caller made empty and removes: `spec mutate` keeps one per slot under
 * a scratch directory of its own.
 *
 * @param nishRoot a nish install or checkout
 * @param dir the empty directory to fill
 * @param paths where each override goes, relative and under `std/`
 * @param texts each override's contents, matching `paths`
 * @returns the install, or `Err` when it could not be made (what was written stays in `dir`)
 */
export const runMakeScratchIn = (
  nishRoot: string,
  dir: string,
  paths: string[],
  texts: string[],
): Result<RunScratch, string> => {
  const source = runScratchSource(nishRoot, paths, texts).orReturn()
  const s = new RunScratch(dir)
  runFillScratch(s, source.root, source.seed, paths, texts).orReturn()
  return Ok(s)
}

/**
 * Compiles and runs an emitted test with `nish run <file> <nonce>`, from a
 * scratch directory removed afterwards, and judges what it printed.
 *
 * @param c the contract the test was emitted from
 * @param source the test's text
 * @param nishBin the compiler
 * @param timeoutMs the most milliseconds the build and run may take
 * @returns the result, or `Err` when the compiler could not be started
 */
export const runTest = (c: Contract, source: string, nishBin: string, timeoutMs: i32): Result<RunResult, string> => {
  const dir = makeTempDir("vector-run-").orReturn()
  const file = joinPath(dir, "main.ts")
  const n = writeFileSync(file, source, 0o600)
  const ran: Result<RunResult, string> = n.isErr()
    ? Err(`cannot write ${file} (errno ${n.error})`)
    : runTestFile(c, file, nishBin, timeoutMs, false)
  const gone = runRemove(dir)
  if (gone.isErr()) {
    console.error(`vector: warning: spec run: ${gone.error}`)
  }
  return ran
}

/**
 * The compiler flag every build of an emitted Nish test passes: it relaxes
 * the no-panic rule for every module the std's `noPanic` list leaves out, so
 * a panic in the implementation is reached at run time and fails the test
 * (it never reaches the end of `main`), instead of refusing its build. The
 * one line in the repository allowed to name it (`npm run allow-panics`).
 */
const RUN_RELAX_PANICS: string = "--allow-panics"

/**
 * The command that builds and runs a Nish test: `nish run <relax> <file>`,
 * or, when slow vectors run, `nish run --profile speed <relax> <file>`, with
 * RUN_RELAX_PANICS as `<relax>`. An optimized build costs about a second more
 * to compile, and runs a long iterated vector some ten times faster, so only
 * a run with `--slow` pays for it.
 *
 * @param nishBin the compiler
 * @param file the test
 * @param slow whether the test runs its slow vectors
 * @returns the command, without the nonce
 */
export const runNishArgv = (nishBin: string, file: string, slow: boolean): string[] =>
  slow ? [nishBin, "run", "--profile", "speed", RUN_RELAX_PANICS, file] : [nishBin, "run", RUN_RELAX_PANICS, file]

/**
 * The command that builds a Nish test into a binary, `<nish> <file> <relax>
 * --link <bin>`, with RUN_RELAX_PANICS as `<relax>`, as `spec mutate` builds
 * the test against each mutant: a panic the mutant reaches then fails the
 * test when it runs, and kills the mutant, instead of refusing its build.
 *
 * @param nishBin the compiler
 * @param file the test
 * @param bin the binary to link
 * @returns the command
 */
export const runNishLinkArgv = (nishBin: string, file: string, bin: string): string[] => [
  nishBin,
  file,
  RUN_RELAX_PANICS,
  "--link",
  bin,
]

/**
 * The command that prints one of the compiler's dumps of a program, `<nish>
 * <file> <relax> <dump>`, with RUN_RELAX_PANICS as `<relax>`: `prove` reads
 * a function that may panic, and says when it does, so the build is not
 * refused for it.
 *
 * @param nishBin the compiler
 * @param file the program's entry module
 * @param dump the dump's flag, such as `--emit-ast`
 * @returns the command
 */
export const runNishDumpArgv = (nishBin: string, file: string, dump: string): string[] => [
  nishBin,
  file,
  RUN_RELAX_PANICS,
  dump,
]

/**
 * Compiles and runs an emitted test already written to `file`, where its
 * relative imports resolve, with `runNishArgv` and a nonce, and judges what
 * it printed. The file is left where it is.
 *
 * @param c the contract the test was emitted from
 * @param file the test
 * @param nishBin the compiler
 * @param timeoutMs the most milliseconds the build and run may take
 * @param slow whether the test runs its slow vectors, built optimized
 * @returns the result, or `Err` when the compiler could not be started
 */
export const runTestFile = (
  c: Contract,
  file: string,
  nishBin: string,
  timeoutMs: i32,
  slow: boolean,
): Result<RunResult, string> => runTestCommand(c, runNishArgv(nishBin, file, slow), timeoutMs)

/** What a failed sample's report says when the run ended while it was being shrunk. */
const RUN_SHRINK_ENDED: string = "not shrunk: the test did not finish while trying smaller inputs"

/** The first failed sample in a run that has no shrunk input after it, or null. */
const runUnshrunk = (clauses: RunClause[]): RunClause | null => {
  for (const k of clauses) {
    if (k.outcome === RunOutcome.Fail && k.detail.startsWith("sample ") && k.shrunk === "") {
      return k
    }
  }
  return null
}

/**
 * Runs an emitted test with the command that runs it in its language, a fresh
 * nonce appended as its last argument, and judges what it printed. A smaller
 * input can crash or hang the module where the failing sample did not, so a
 * run that ended while one was being shrunk is run once more without
 * shrinking, and that second run is the result.
 *
 * @param c the contract the test was emitted from
 * @param argv the command: `nish run <file>`, or `sh -c` with a script that compiles and runs one
 * @param timeoutMs the most milliseconds the build and run may take
 * @returns the result, or `Err` when the command could not be started
 */
export const runTestCommand = (c: Contract, argv: string[], timeoutMs: i32): Result<RunResult, string> => {
  const first = runTestOnce(c, argv, timeoutMs).orReturn()
  const ended = runUnshrunk(first.clauses)
  if (first.integrity.length === 0 || ended === null) {
    return Ok(first)
  }
  const plain: string[] = ["env", "VECTOR_NO_SHRINK=1"]
  for (const a of argv) {
    plain.push(a)
  }
  const again = runTestOnce(c, plain, timeoutMs).orReturn()
  // What was shrunk before the run ended still stands for the same sample.
  for (const k of again.clauses) {
    const was = runRunClauseOf(first.clauses, k.id)
    if (was !== null && k.outcome === RunOutcome.Fail && k.detail === was.detail) {
      k.shrunk = k.id === ended.id ? RUN_SHRINK_ENDED : was.shrunk
    }
  }
  return Ok(again)
}

/** One run of a test's command, judged. */
const runTestOnce = (c: Contract, argv: string[], timeoutMs: i32): Result<RunResult, string> => {
  const nonce = runNonce()
  const cmd: string[] = []
  for (const a of argv) {
    cmd.push(a)
  }
  cmd.push(nonce)
  const p = runProcess(cmd, "", timeoutMs).orReturn()
  const out = new RunResult(c.contract, p.status, runKeepTail(p.stdout), runKeepTail(p.stderr))
  if (p.timedOut) {
    out.integrity.push(`the test did not finish within ${timeoutMs} ms`)
  }
  out.clauses = runParse(c, p.stdout)
  for (const m of runTranscript(c, p.stdout, nonce, out.clauses)) {
    out.integrity.push(m)
  }
  out.verdict = runJudge(c, out.clauses, p.status, out.integrity)
  return Ok(out)
}

/** The most of a run's stdout or stderr a result keeps: its last 64 KiB. */
const RUN_KEEP_CHARS: i32 = 65536

/**
 * The end of a run's output, at most RUN_KEEP_CHARS bytes of it, starting
 * at a line's start so no line or character is kept in part.
 */
const runKeepTail = (text: string): string => {
  if (text.length <= RUN_KEEP_CHARS) {
    return text
  }
  const from = text.indexOf("\n", text.length - RUN_KEEP_CHARS - 1)
  if (from < 0) {
    return ""
  }
  const kept = text.substring(from, text.length)
  return kept.substring(1, kept.length)
}

/** The longest line of the module's output a report shows. */
const RUN_LINE_CHARS: i32 = 500

/**
 * A line the module printed, made safe to show in a terminal or in markdown:
 * a control character (an ANSI escape's ESC among them) becomes `\xNN`, a
 * backtick becomes `'`, and past RUN_LINE_CHARS bytes it is cut, between
 * characters, with `…`.
 *
 * @param text the line
 * @returns the line as a report shows it
 */
export const runEscape = (text: string): string => {
  const out: string[] = []
  let n = text.length > RUN_LINE_CHARS ? RUN_LINE_CHARS : text.length
  // The cut is in bytes: back off a UTF-8 continuation byte, so no character is split.
  while (n > 0 && n < text.length && (toI32(text.charCodeAt(n)) & 0xc0) === 0x80) {
    n -= 1
  }
  // n is at most text.length: the loop runs below both, and stops at the cut.
  for (let i = 0; i < text.length; i++) {
    if (i >= n) {
      break
    }
    const c = toI32(text.charCodeAt(i))
    if (c < 32 || c === 127) {
      const h = toHex([toU8(c)])
      out.push(`\\x${h}`)
    } else if (c === 96) {
      out.push("'")
    } else {
      out.push(text.substring(i, i + 1))
    }
  }
  if (n < text.length) {
    out.push("…")
  }
  return out.join("")
}

/** How many of the compiler's last lines an ERROR with no clause run shows. */
const RUN_TAIL_LINES: i32 = 20

const runTail = (text: string): string[] => {
  const lines = splitLines(text)
  const from = lines.length > RUN_TAIL_LINES ? lines.length - RUN_TAIL_LINES : 0
  const out: string[] = []
  for (let i = 0; i < lines.length; i++) {
    if (i >= from) {
      out.push(lines[i])
    }
  }
  return out
}

/**
 * The name of a verdict's `i`th requirement's outcome. runJudge gives each
 * requirement one outcome, and `spec run` exits 2 on a verdict whose lists
 * differ before it formats one, so the MISMATCH here is reached only by a
 * caller that formats such a verdict itself: it keeps the requirement in the
 * report rather than index past the outcomes.
 */
const runOutcomeAt = (v: RunVerdict, i: i32): string => {
  const outcomes = v.outcomes
  // Every caller counts i up from 0, but the prover sees only an i32: without
  // the lower bound, outcomes[i] is an unproven index.
  if (i >= 0 && i < outcomes.length) {
    return runOutcomeName(outcomes[i])
  }
  return "MISMATCH"
}

/** Why a run whose only clauses were slow skips is an ERROR. */
const RUN_SLOW_ONLY: string = "every vector was skipped as slow, so nothing ran: pass --slow"

/** Whether every clause was a slow vector skipped for want of `--slow`: runJudge's ERROR for a run with nothing to judge. */
const runSlowOnly = (clauses: RunClause[]): boolean => {
  for (const k of clauses) {
    if (!k.slow || k.outcome !== RunOutcome.Skip) {
      return false
    }
  }
  return clauses.length > 0
}

/** A truncated vector's note after its id, ` (first 128 bits)`; "" for one that compares the whole result. */
const runTruncation = (k: RunClause): string => {
  const tr = k.truncate
  return tr === null ? "" : ` (${tr.label()})`
}

/**
 * A run's result as text: the verdict, each requirement's outcome, each slow
 * vector skipped, each failed clause with its reason, and why the transcript
 * cannot be trusted.
 * An ERROR with no clause run shows the end of the compiler's output.
 *
 * @param r the result
 * @returns the report, one line per entry
 */
export const runFormatText = (r: RunResult): string[] => {
  const out: string[] = [`${r.verdict.status}: ${r.contract} (exit ${r.exitCode})`]
  for (let i = 0; i < r.verdict.requirements.length; i++) {
    out.push(`  ${runOutcomeAt(r.verdict, i)}  ${r.verdict.requirements[i]}`)
  }
  for (const k of r.clauses) {
    if (k.slow) {
      out.push(`  skip  ${k.id}${runTruncation(k)} (slow; pass --slow)`)
    }
  }
  for (const k of r.clauses) {
    if (k.outcome === RunOutcome.Fail) {
      const line = `${runEscape(k.line)}${runTruncation(k)}`
      out.push(k.detail.length > 0 ? `${line}\n      ${runEscape(k.detail)}` : line)
      if (k.shrunk.length > 0) {
        out.push(`      ${runEscape(k.shrunk)}`)
      }
    }
  }
  for (const m of r.integrity) {
    out.push(`integrity: ${runEscape(m)}`)
  }
  if (r.verdict.status === "ERROR" && runSlowOnly(r.clauses)) {
    out.push(RUN_SLOW_ONLY)
  }
  let anyRan = false
  for (const k of r.clauses) {
    if (k.outcome !== RunOutcome.NotRun) {
      anyRan = true
    }
  }
  if (r.verdict.status === "ERROR" && !anyRan) {
    for (const l of runTail(`${r.stdout}${r.stderr}`)) {
      out.push(`  | ${runEscape(l)}`)
    }
  }
  return out
}

/**
 * A run's result as a markdown section for a PR comment: the verdict, then a
 * table of the requirements and their outcomes, then each slow vector
 * skipped, then each failure. What the
 * module printed goes only inside code spans, escaped by runEscape (which
 * leaves no backtick), so it cannot add links, HTML or table cells.
 *
 * @param r the result
 * @returns the markdown
 */
export const runFormatMarkdown = (r: RunResult): string => {
  const out: string[] = [`### \`${r.contract}\`: ${r.verdict.status}`, "", "| requirement | outcome |", "| --- | --- |"]
  for (let i = 0; i < r.verdict.requirements.length; i++) {
    out.push(`| ${r.verdict.requirements[i]} | ${runOutcomeAt(r.verdict, i)} |`)
  }
  const slow: string[] = []
  for (const k of r.clauses) {
    if (k.slow) {
      slow.push(`\`${k.id}\`${runTruncation(k)}`)
    }
  }
  if (slow.length > 0) {
    out.push("")
    out.push(`Skipped as slow (pass \`--slow\` to run): ${slow.join(", ")}`)
  }
  if (r.verdict.status === "ERROR" && runSlowOnly(r.clauses)) {
    out.push("")
    out.push(RUN_SLOW_ONLY)
  }
  for (const k of r.clauses) {
    if (k.outcome === RunOutcome.Fail) {
      out.push("")
      out.push(
        `- \`${runEscape(k.line)}\`${runTruncation(k)}${k.detail.length > 0 ? `: \`${runEscape(k.detail)}\`` : ""}${k.shrunk.length > 0 ? `; \`${runEscape(k.shrunk)}\`` : ""}`,
      )
    }
  }
  if (r.integrity.length > 0) {
    out.push("")
    out.push("The transcript cannot be trusted:")
    for (const m of r.integrity) {
      out.push(`- \`${runEscape(m)}\``)
    }
  }
  return `${out.join("\n")}\n`
}

/**
 * A run's result as JSON: `{contract, status, exit, requirements: {id:
 * outcome}, clauses: [{id, outcome, detail}], integrity: [...]}`. A failed
 * sample also has `"shrunk"`, the smaller input its test found. A slow
 * vector skipped for want of `--slow` also has `"slow": true`, and a vector
 * held to its result's first bytes has `"truncate"` as the contract writes it (`{"bits": 128}`).
 *
 * @param r the result
 * @returns the JSON text, without a trailing newline
 */
export const runFormatJson = (r: RunResult): string => {
  const reqs: string[] = []
  for (let i = 0; i < r.verdict.requirements.length; i++) {
    reqs.push(`${emitQuote(r.verdict.requirements[i])}: ${emitQuote(runOutcomeAt(r.verdict, i))}`)
  }
  const clauses: string[] = []
  for (const k of r.clauses) {
    const shrunk = k.shrunk === "" ? "" : `, "shrunk": ${emitQuote(k.shrunk)}`
    const slow = k.slow ? `, "slow": true` : ""
    const tr = k.truncate
    const cut = tr === null ? "" : `, "truncate": {${emitQuote(tr.unit)}: ${tr.count()}}`
    clauses.push(
      `{"id": ${emitQuote(k.id)}, "outcome": ${emitQuote(runOutcomeName(k.outcome))}, "detail": ${emitQuote(k.detail)}${shrunk}${slow}${cut}}`,
    )
  }
  const integrity: string[] = []
  for (const m of r.integrity) {
    integrity.push(emitQuote(m))
  }
  return `{"contract": ${emitQuote(r.contract)}, "status": ${emitQuote(r.verdict.status)}, "exit": ${r.exitCode}, "requirements": {${reqs.join(", ")}}, "clauses": [${clauses.join(", ")}], "integrity": [${integrity.join(", ")}]}`
}
