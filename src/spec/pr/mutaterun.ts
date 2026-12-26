/**
 * `spec/pr/mutaterun` — runs a test against each mutant of a module, several
 * at once. Each job gets a slot of its own: with no `--nish`, a scratch
 * install of the root's seed with the root's std/ laid over it (`run`'s
 * scratch); with `--nish`, a copy of the whole root (its .git left behind).
 * Either way the slot's compiler builds against its own std/ holding its own
 * mutant. A module of your own that a `--package` places is mutated in a copy
 * of the repository it lives in instead, with the test in that copy, so its
 * relative imports reach the mutant; the slots then share one compiler, since
 * nothing of nish is mutated. A mutant runs in two steps, both
 * timed: `runNishLinkArgv` builds the test against it, with the no-panic
 * rule relaxed (so a panic the mutant reaches kills it at run time rather than
 * refusing its build), and a build
 * the compiler refuses with an error located in the module or the test makes
 * it stillborn, while any other failed build (a crash, a kill, a full disk,
 * no binary) stops the run, as the tool's failure, not the mutant's; one
 * that runs past its time is counted apart (MUTATE_BUILD_TIMED_OUT); then `<bin>` runs, and
 * a nonzero exit kills it, while running past its time is counted apart
 * (MUTATE_TIMED_OUT), as neither a kill nor a survival. Every slot runs the
 * unmutated baseline first, so a broken slot cannot pass off as a kill. A
 * module in another language is always one a package places, and its two steps
 * are mutatelang's. The test is given, not made here: generating it is `verify/emit`'s.
 */

import { splitLines, trim } from "nish/text"
import { diagErrorText, diagWrapError, EXIT_USAGE } from "../../core/diag"
import {
  closeQuietly,
  dirname,
  joinPath,
  makeTempDir,
  mkdirAll,
  readTextOrNull,
  realpathOrNull,
  unlinkQuietly,
} from "../../core/fs"
import { hexRandom } from "../../core/hex"
import { runProcess } from "../../core/process"
import { langNameIn } from "../../lang/names"
import { contractLoadFile } from "../contract/contract"
import { shapeNishModuleFile } from "../contract/shape"
import { Contract } from "../contract/types"
import { emitContractFile } from "../emit/file"
import { EmitPackages, emitContractModules, emitModuleFile } from "../emit/packages"
import { EmitTarget, emitTargetExt, emitTargetParse } from "../emit/target"
import { runMakeScratchIn, runNishLinkArgv, runSeedOf, runWriteInside } from "../run/run"
import { gitdiffChanged, gitdiffPrefix, gitdiffTop, gitdiffTreePaths } from "./gitdiff"
import { langsitesOf } from "./langsites"
import {
  MUTATE_BUILD_TIMED_OUT,
  MUTATE_KILLED,
  MUTATE_STILLBORN,
  MUTATE_SURVIVED,
  MUTATE_TIMED_OUT,
  MutateMutant,
  mutateApply,
  mutateJudge,
  mutateOutsideNote,
  mutatePick,
  mutateSitesIn,
} from "./mutate"
import {
  MutatelangSlot,
  mutatelangBuildArgv,
  mutatelangParsesOnly,
  mutatelangRefused,
  mutatelangTestArgv,
} from "./mutatelang"
import { PrReport } from "./report"

/** The longest making a slot (copying a checkout or an install) may take, in milliseconds. */
export const MUTATERUN_COPY_MS: i32 = 120000
/** The least time a mutant's build or run is given, in milliseconds. */
export const MUTATERUN_MIN_TIMEOUT_MS: i32 = 10000

/** How to run the test against the mutants. */
export class MutateRun {
  /** The nish root: an install, or a checkout (with build/seed, or the compiler `nish` names). */
  nishRoot: string
  /** The module mutated, from the nish root, such as std/hex.ts; from `top` when that is set. */
  file: string
  /** The compiler, from the nish root, such as build/nish, to copy the checkout; "" to build with the root's seed (runSeedOf) with its std/ laid over it. */
  nish: string
  /** The test program, an absolute path; "" to emit it from the contract, as `spec emit` does. */
  test: string
  /** The emitted test's source, written beside the scratch copies when `test` is ""; null until emitted. */
  program: string | null = null
  /** How many mutants run at once. */
  jobs: i32
  /** The most milliseconds a build or run may take; 0 or less for three times the baseline's, at least MUTATERUN_MIN_TIMEOUT_MS. */
  timeoutMs: i32
  /** The language of the module and its test; any but nish needs no nish install, and a package to place the module. */
  lang: string = "nish"
  /** Where the modules of your own project live. */
  packages: EmitPackages = new EmitPackages()
  /** The repository holding the module, resolved, when a package places it; "" for a nish module. */
  top: string = ""
  /** The test, from `top`, when that is set: each slot runs its own copy's. */
  testIn: string = ""
  /** The files, from `top`, the test needs in each slot's copy of the repository. */
  needs: string[] = []

  /**
   * Makes the settings for a run.
   *
   * @param nishRoot the nish install or checkout
   * @param file the module, from the nish root ("" until the contract names it)
   * @param nish the compiler, from the nish root; "" for the root's seed with its std/ laid over it
   * @param test the test program, an absolute path; "" to emit it from the contract
   * @param jobs how many mutants run at once; below 1 is 1, above the machine's CPUs is their count
   * @param timeoutMs the time limit per step; 0 or less to derive it from the baseline
   */
  constructor(nishRoot: string, file: string, nish: string, test: string, jobs: i32, timeoutMs: i32) {
    this.nishRoot = nishRoot
    this.file = file
    this.nish = nish
    this.test = test
    const cpus = availableParallelism()
    this.jobs = jobs < 1 ? 1 : jobs > cpus ? cpus : jobs
    this.timeoutMs = timeoutMs
  }
}

/** One slot, a scratch install or a copy of the checkout, and what runs in it. */
class MutaterunSlot {
  /** The slot's directory. */
  dir: string
  /** The running child's pid, or 0 when the slot is idle. */
  pid: i32 = 0
  /** Whether the child is the build (true) or the test binary (false). */
  building: boolean
  /** The index of the mutant in the slot, or -1. */
  mutant: i32 = -1
  /** When the child started, from monotonicNanos. */
  started: i64 = 0
  /** How many nanoseconds the child may run. */
  span: i64 = 0

  /**
   * Makes a slot.
   *
   * @param dir the slot's directory
   */
  constructor(dir: string) {
    this.dir = dir
    this.building = false
  }
}

/**
 * The argv that runs `argv` with its output, both streams, in `log`, with
 * colour off (`NO_COLOR`, and no `FORCE_COLOR` or `CLICOLOR_FORCE`) so a
 * diagnostic reads as plain text. Where
 * `setsid` exists the step leads a process group of its own, so a timeout
 * kills what it started too; setsid execs in place, keeping the pid.
 */
const mutaterunLogged = (log: string, argv: string[]): string[] => {
  const out: string[] = [
    "sh",
    "-c",
    'out=$1; shift; unset FORCE_COLOR CLICOLOR_FORCE; NO_COLOR=1; export NO_COLOR; if command -v setsid >/dev/null 2>&1; then exec setsid "$@" >"$out" 2>&1; fi; exec "$@" >"$out" 2>&1',
    "sh",
    log,
  ]
  for (const a of argv) {
    out.push(a)
  }
  return out
}

/**
 * The compiler a slot builds with: the scratch install's own, or the
 * checkout's copy. When the module is in a repository of your own nothing of
 * nish is mutated, so every slot shares the scratch install beside them, or
 * uses the checkout's compiler where it stands.
 */
const mutaterunCompiler = (run: MutateRun, dir: string): string => {
  if (run.top === "") {
    return joinPath(dir, run.nish === "" ? "libexec/nish" : run.nish)
  }
  return run.nish === "" ? joinPath(dirname(dir), "nish/libexec/nish") : joinPath(run.nishRoot, run.nish)
}

/** Where a slot holds the module's tree: the slot itself, or its copy of the module's repository. */
const mutaterunTree = (run: MutateRun, dir: string): string => (run.top === "" ? dir : joinPath(dir, "tree"))

/** The test a slot builds: the one given or emitted for all, or the copy's own. */
const mutaterunTest = (run: MutateRun, dir: string): string =>
  run.top === "" ? run.test : joinPath(mutaterunTree(run, dir), run.testIn)

/** A slot's paths as another language's steps take them: every package inside the repository, from the slot's copy. */
const mutaterunLangSlot = (run: MutateRun, dir: string): MutatelangSlot => {
  const tree = mutaterunTree(run, dir)
  const placed: string[] = []
  const names = run.packages.names
  const dirs = run.packages.dirs
  for (let i = 0; i < names.length && i < dirs.length; i++) {
    const name = names[i]
    const real = realpathOrNull(dirs[i]) ?? ""
    const rel = real === run.top ? "" : mutaterunInside(run.top, real)
    if (rel !== null) {
      placed.push(`${name}=${rel === "" ? tree : joinPath(tree, rel)}`)
    }
  }
  return new MutatelangSlot(
    dir,
    joinPath(tree, run.file),
    joinPath(dir, "original"),
    mutaterunTest(run, dir),
    placed.join("\n"),
  )
}

/** The build's argv in a slot. */
const mutaterunBuildArgv = (run: MutateRun, dir: string): string[] =>
  mutaterunLogged(
    joinPath(dir, "mutant.log"),
    run.lang === "nish"
      ? runNishLinkArgv(mutaterunCompiler(run, dir), mutaterunTest(run, dir), joinPath(dir, "mutant.bin"))
      : mutatelangBuildArgv(run.lang, mutaterunLangSlot(run, dir)),
  )

/** The argv that runs the built test in a slot: a failure kills the mutant whatever its smallest input, so nothing is shrunk. */
const mutaterunTestArgv = (run: MutateRun, dir: string): string[] => {
  const argv: string[] = ["env", "VECTOR_NO_SHRINK=1"]
  const test =
    run.lang === "nish" ? [joinPath(dir, "mutant.bin")] : mutatelangTestArgv(run.lang, mutaterunLangSlot(run, dir))
  for (const a of test) {
    argv.push(a)
  }
  return mutaterunLogged(joinPath(dir, "mutant.log"), argv)
}

/** Copies the nish checkout but its .git into `dest`. */
const mutaterunCopy = (root: string, dest: string): Result<boolean, string> => {
  mkdirAll(dest, 0o700).orReturn()
  const r = runProcess(
    ["sh", "-c", 'tar -C "$1" --exclude=./.git -cf - . | tar -C "$2" -xf -', "sh", root, dest],
    "",
    MUTATERUN_COPY_MS,
  ).orReturn()
  if (r.status !== 0 || r.timedOut) {
    return Err(`cannot copy ${root} to ${dest}: ${r.stderr}`)
  }
  return Ok(true)
}

/**
 * Makes what the slots share when the module is in a repository of your own,
 * in `scratch`: with no `--nish`, the scratch install that builds; and an
 * archive of the repository's files as they are now, but the ones git ignores.
 */
const mutaterunShared = (run: MutateRun, scratch: string): Result<boolean, string> => {
  if (run.lang === "nish" && run.nish === "") {
    const nish = joinPath(scratch, "nish")
    mkdirAll(nish, 0o700).orReturn()
    runMakeScratchIn(run.nishRoot, nish, [], []).orReturn()
  }
  const list = joinPath(scratch, "files")
  const paths: string[] = []
  for (const p of gitdiffTreePaths(run.top).orReturn()) {
    paths.push(`./${p}${String.fromCharCode(0)}`)
  }
  const n = createFileSync(list, paths.join(""), 0o600)
  if (n.isErr()) {
    return Err(`cannot write ${list} (errno ${n.error})`)
  }
  return mutaterunTar(
    ["tar", "-C", run.top, "--exclude=.git", "-cf", joinPath(scratch, "tree.tar"), "--null", "-T", list],
    `cannot copy ${run.top}`,
  )
}

/** Runs `argv`, a step of copying a repository: `Err` starting with `what` when it fails. */
const mutaterunTar = (argv: string[], what: string): Result<boolean, string> => {
  const r = runProcess(argv, "", MUTATERUN_COPY_MS).orReturn()
  if (r.status !== 0) {
    return Err(`${what}: ${r.timedOut ? `it ran past ${MUTATERUN_COPY_MS} ms` : trim(r.stderr)}`)
  }
  return Ok(true)
}

/**
 * Links each node_modules above the module that git ignores, and so the copy
 * lacks, into the copy `tree`: nish resolves a bare import through them.
 */
const mutaterunLinkPackages = (run: MutateRun, tree: string): Result<boolean, string> => {
  const file = run.file
  for (let at = 0; at < file.length; at++) {
    if (at > 0 && file.charCodeAt(at) !== 0x2f) {
      continue
    }
    const rel = joinPath(file.substring(0, at), "node_modules")
    const from = joinPath(run.top, rel)
    const to = joinPath(tree, rel)
    if (isDirectorySync(from) && lstatOwnerModeSync(to).isErr()) {
      mutaterunTar(["ln", "-s", "--", from, to], `cannot link ${from}`).orReturn()
    }
  }
  return Ok(true)
}

/**
 * Makes a slot in `dest` for a module in a repository of your own: a copy of
 * the repository (mutaterunShared's archive), the module written in it afresh
 * as `text`, and the emitted test beside it when there is one. Nothing is
 * written through a symlinked directory (runWriteInside), and a file the test
 * needs that the copy lacks, one git ignores, is refused.
 */
const mutaterunTreeIn = (run: MutateRun, dest: string, text: string): Result<boolean, string> => {
  const tree = mutaterunTree(run, dest)
  mkdirAll(tree, 0o700).orReturn()
  mutaterunTar(["tar", "-C", tree, "-xf", joinPath(dirname(dest), "tree.tar")], `cannot copy ${run.top}`).orReturn()
  runWriteInside(tree, [run.file], [text], `the copy of ${run.top}`, "the module").orReturn()
  if (run.lang !== "nish") {
    const original = joinPath(dest, "original")
    const n = createFileSync(original, text, 0o600)
    if (n.isErr()) {
      return Err(`cannot write ${original} (errno ${n.error})`)
    }
  }
  for (const p of run.needs) {
    if (realpathSync(joinPath(tree, p)).isErr()) {
      return Err(`${run.top} is copied without ${p}, which the test needs: git ignores it`)
    }
  }
  mutaterunLinkPackages(run, tree).orReturn()
  const program = run.program
  if (program !== null) {
    const test = mutaterunTest(run, dest)
    const n = createFileSync(test, program, 0o644)
    if (n.isErr()) {
      return Err(`cannot write the emitted test ${test} (errno ${n.error})`)
    }
  }
  return Ok(true)
}

/**
 * Makes a slot in `dest`: with no `--nish`, a scratch install, the root's
 * seed with its std/ laid over it and the module written in it as `text`
 * (runMakeScratchIn); with one, a copy of the checkout, its symlinks kept,
 * with the module written afresh as a regular file. The copy is refused when
 * a directory on the module's path is a symlink, since the canary and every
 * mutant would be written through it, into the checkout or past it.
 */
const mutaterunSlotIn = (run: MutateRun, dest: string, text: string): Result<boolean, string> => {
  if (run.top !== "") {
    return mutaterunTreeIn(run, dest, text)
  }
  if (run.nish !== "") {
    mutaterunCopy(run.nishRoot, dest).orReturn()
    return runWriteInside(dest, [run.file], [text], `the copy of ${run.nishRoot}`, "the module")
  }
  mkdirAll(dest, 0o700).orReturn()
  runMakeScratchIn(run.nishRoot, dest, [run.file], [text]).orReturn()
  return Ok(true)
}

/** The last lines of a step's log, for a message. */
const mutaterunLogTail = (dir: string): string => {
  const text = readFileSync(joinPath(dir, "mutant.log")).unwrapOr("")
  const t = text.length > 400 ? text.substring(text.length - 400) : text
  return t.length > 0 ? t : "(no output)"
}

/** What the unmutated module did: how long it took, or why the test refuses it. */
class MutaterunBaseline {
  /** How long the build and the run took, in milliseconds. */
  ms: i64
  /** Why the test fails on the unmutated module, or "" when it passes. */
  refusal: string

  /**
   * Makes a baseline's result.
   *
   * @param ms how long both steps took
   * @param refusal why the test fails there, or ""
   */
  constructor(ms: i64, refusal: string) {
    this.ms = ms
    this.refusal = refusal
  }
}

/**
 * Builds and runs the test against the unmutated module, in `dir`. The
 * compiler refusing the module or the test, or the test failing, refuses
 * the change; a build that runs past its time, fails with no located error
 * or writes no binary is the tool's failure.
 *
 * @returns how long both steps took or why the test refuses, or `Err` when the tool fails
 */
const mutaterunBaseline = (run: MutateRun, dir: string, limitMs: i32): Result<MutaterunBaseline, string> => {
  const start = monotonicNanos()
  unlinkQuietly(joinPath(dir, "mutant.bin"))
  const build = runProcess(mutaterunBuildArgv(run, dir), "", limitMs).orReturn()
  if (build.timedOut) {
    return Err(`the unmutated module's build ran past ${limitMs} ms: ${mutaterunLogTail(dir)}`)
  }
  if (build.status !== 0) {
    const log = readFileSync(joinPath(dir, "mutant.log")).unwrapOr("")
    if (!mutaterunRefused(run, dir, build.status, log)) {
      return Err(
        `the unmutated module's build exits ${build.status} with no error located in ${run.file}: ${mutaterunLogTail(dir)}`,
      )
    }
    return Ok(new MutaterunBaseline(0, `it does not build: ${mutaterunLogTail(dir)}`))
  }
  if (realpathSync(joinPath(dir, "mutant.bin")).isErr()) {
    return Err(`the unmutated module's build exits 0 but writes no binary: ${mutaterunLogTail(dir)}`)
  }
  const test = runProcess(mutaterunTestArgv(run, dir), "", limitMs).orReturn()
  if (test.timedOut) {
    return Ok(new MutaterunBaseline(0, `it ran past ${limitMs} ms`))
  }
  if (test.status !== 0) {
    return Ok(new MutaterunBaseline(0, `it exits ${test.status}: ${mutaterunLogTail(dir)}`))
  }
  const now = monotonicNanos()
  if (start < 0 || now < start) {
    return Err(`the monotonic clock read ${start} ns and then ${now} ns`)
  }
  return Ok(new MutaterunBaseline((now - start) / toI64(1000000), ""))
}

/**
 * Writes `text` to `path`. writeFileSync answers a failure with its errno
 * instead of aborting; this prints and exits as its old abort did.
 */
const mutaterunWrite = (path: string, text: string): void => {
  if (writeFileSync(path, text, 0o644).isErr()) {
    console.error(`nish: cannot write ${path}`)
    process.exit(1)
  }
}

/** A negative errno's number, without the sign; `${-n}` would overflow at the least i32. */
const mutaterunErrno = (n: i32): string => `${n}`.substring(1)

/** The line the canary build appends to the module: no module can hold it. */
const MUTATERUN_CANARY: string = "\n)vector mutate canary(\n"

/**
 * Checks that the compiler builds from the slot in `dir`: the module, made
 * unparseable there, must be refused with an error located in it. A compiler
 * that reads another install's std (an installed wrapper that execs by
 * absolute path, or a seed that does not read the std/ laid over it) builds
 * it anyway, and would let every mutant pass unseen, so that is a tool
 * failure. The module is restored after.
 */
const mutaterunCanary = (run: MutateRun, dir: string, text: string, limitMs: i32): Result<boolean, string> => {
  const module = joinPath(mutaterunTree(run, dir), run.file)
  mutaterunWrite(module, `${text}${MUTATERUN_CANARY}`)
  if (run.lang !== "nish" && mutatelangParsesOnly(run.lang)) {
    // The build reads only the module: whether the test imports this copy of it shows when the test runs.
    const ran = runProcess(mutaterunTestArgv(run, dir), "", limitMs)
    if (ran.isOk() && ran.value.status === 0 && !ran.value.timedOut) {
      return Err(
        `the test passes even with ${run.file} made unparseable in the copy of ${run.top}, so it does not import that copy's module`,
      )
    }
  }
  unlinkQuietly(joinPath(dir, "mutant.bin"))
  const build = runProcess(mutaterunBuildArgv(run, dir), "", limitMs)
  mutaterunWrite(module, text)
  const b = build.orReturn()
  if (b.timedOut) {
    return Err(`the canary build (the module made unparseable) ran past ${limitMs} ms: ${mutaterunLogTail(dir)}`)
  }
  if (b.status === 0 && run.top !== "") {
    return Err(
      `the test builds even with ${run.file} made unparseable in the copy of ${run.top}, so it does not import that copy's module`,
    )
  }
  if (b.status === 0 && run.nish === "") {
    return Err(
      `the seed's compiler (${runSeedOf(run.nishRoot).unwrapOr(run.nishRoot)}/libexec/nish) builds the test even with ${run.file} made unparseable in the std/ laid over it, so it does not read that std: give --nish a compiler built in the checkout`,
    )
  }
  if (b.status === 0) {
    return Err(
      `the compiler ${run.nish} builds the test even with ${run.file} made unparseable in the copy, so it does not read the copy (an installed wrapper that execs another install by absolute path?): give a --nish that builds from the checkout it sits in`,
    )
  }
  const log = readFileSync(joinPath(dir, "mutant.log")).unwrapOr("")
  if (!mutaterunRefused(run, dir, b.status, log)) {
    return Err(
      `the canary build (the module made unparseable) exits ${b.status} with no error located in ${run.file}: ${mutaterunLogTail(dir)}`,
    )
  }
  return Ok(true)
}

/** Starts the next step in a slot: `argv`, ending by `limitMs` from now. */
const mutaterunStart = (
  slot: MutaterunSlot,
  argv: string[],
  building: boolean,
  limitMs: i32,
): Result<boolean, string> => {
  if (building) {
    unlinkQuietly(joinPath(slot.dir, "mutant.bin"))
  }
  const pid = spawn(argv)
  if (pid < 0) {
    return Err(`cannot start ${argv.length > 0 ? argv[0] : "an empty argv"} (errno ${mutaterunErrno(pid)})`)
  }
  const now = monotonicNanos()
  slot.pid = pid
  slot.building = building
  slot.started = now
  slot.span = toI64(limitMs) * toI64(1000000)
  return Ok(true)
}

/** Kills a step and its process group, then reaps it. */
const mutaterunKill = (pid: i32): void => {
  const group = runProcess(["kill", "-9", "--", `-${pid}`], "", MUTATERUN_MIN_TIMEOUT_MS)
  if (group.isErr() || group.value.status !== 0) {
    kill(pid, 9)
  }
  waitPid(pid, 0)
}

/** Settles a mutant and frees its slot. */
const mutaterunSettle = (slot: MutaterunSlot, mutants: MutateMutant[], outcome: i32): void => {
  const m = slot.mutant
  // A slot holds a mutant's index; one past the list leaves that mutant pending, which the report names.
  if (m >= 0 && m < mutants.length) {
    mutants[m].outcome = outcome
  }
  slot.pid = 0
  slot.mutant = -1
}

/** What one step's exit did: how many mutants it settled (0 or 1), and why the run cannot go on, or "". */
class MutaterunStep {
  /** Mutants settled: 0 when the build passed and the test started. */
  settled: i32
  /** Why the run cannot go on, or "". */
  failure: string

  /**
   * Makes a step's result.
   *
   * @param settled mutants settled
   * @param failure why the run cannot go on, or ""
   */
  constructor(settled: i32, failure: string) {
    this.settled = settled
    this.failure = failure
  }
}

/** Whether `text[from, to)` is one or more digits. */
const mutaterunDigits = (text: string, from: i32, to: i32): boolean => {
  if (to <= from || from < 0 || to > text.length) {
    return false
  }
  for (let i = from; i < to; i++) {
    const c = text.charCodeAt(i)
    if (c < 0x30 || c > 0x39) {
      return false
    }
  }
  return true
}

/** Whether `text` is one or more lowercase letters. */
const mutaterunWord = (text: string): boolean => {
  if (text.length === 0) {
    return false
  }
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    if (c < 0x61 || c > 0x7a) {
      return false
    }
  }
  return true
}

/**
 * The path of a compiler diagnostic line, `<path>:<line>:<col>: [word ]error: …`,
 * or "" when the line is not one.
 */
const mutaterunDiagnosticPath = (line: string): string => {
  let at = line.indexOf(":")
  while (at > 0 && at < line.length) {
    const a = line.indexOf(":", at + 1)
    const b = a < 0 || a >= line.length ? -1 : line.indexOf(": ", a + 1)
    // `": "` found at `b` leaves two characters there, so `b + 2` is at most the length.
    if (
      a > 0 &&
      a < line.length &&
      b > 0 &&
      b < line.length - 1 &&
      mutaterunDigits(line, at + 1, a) &&
      mutaterunDigits(line, a + 1, b)
    ) {
      const rest = line.substring(b + 2)
      const e = rest.indexOf("error: ")
      const before = e < 0 ? "" : rest.substring(0, e)
      const word = before.length > 1 && before.endsWith(" ") && mutaterunWord(before.substring(0, before.length - 1))
      return e === 0 || word ? line.substring(0, at) : ""
    }
    at = line.indexOf(":", at + 1)
  }
  return ""
}

/** `text` without its terminal escapes: CSI sequences (`ESC [ … final`) and two-byte `ESC x`. */
const mutaterunPlain = (text: string): string => {
  if (text.indexOf("\x1b") < 0) {
    return text
  }
  const out: string[] = []
  let from = 0
  let i = 0
  while (i >= 0 && i < text.length) {
    if (text.charCodeAt(i) !== 0x1b) {
      i = i + 1
      continue
    }
    out.push(text.substring(from, i))
    let j = i + 1
    if (j < text.length && text.charCodeAt(j) === 0x5b) {
      j = j + 1
      while (j < text.length && (text.charCodeAt(j) < 0x40 || text.charCodeAt(j) > 0x7e)) {
        j = j + 1
      }
    }
    i = j < text.length ? j + 1 : j
    from = i
  }
  out.push(text.substring(from))
  return out.join("")
}

/** `path` without leading `./` segments. */
const mutaterunUndot = (path: string): string => {
  let p = path
  while (p.startsWith("./")) {
    p = p.substring(2)
  }
  return p
}

/**
 * Whether a log line is one of the compiler's tallies: `N error(s)`, or
 * `...and N more error(s)` when it stops listing them.
 */
const mutaterunTally = (line: string): boolean => {
  const rest = line.startsWith("...and ") ? line.substring(7) : line
  const sp = rest.indexOf(" ")
  if (sp <= 0 || sp >= rest.length || !mutaterunDigits(rest, 0, sp)) {
    return false
  }
  const tail = line.startsWith("...and ") ? rest.substring(sp + 1) : `more ${rest.substring(sp + 1)}`
  return tail === "more error" || tail === "more errors"
}

/**
 * Whether a diagnostic's path names the mutated module or the test: the
 * module as the compiler prints it, from the root (`std/m.ts`) or under the
 * copy, and the test as given; both without leading `./`, compared
 * exactly. A module in a repository of your own is named only under the copy:
 * `src/m.ts` would be the original, from the current directory.
 */
const mutaterunOwnPath = (run: MutateRun, dir: string, path: string): boolean => {
  const p = mutaterunUndot(path)
  const file = mutaterunUndot(run.file)
  const own = mutaterunUndot(joinPath(mutaterunTree(run, dir), file))
  return (run.top === "" && p === file) || p === own || p === mutaterunUndot(mutaterunTest(run, dir))
}

/**
 * Whether a failed build's log is the compiler refusing the mutant: some
 * line is an error diagnostic, and every unindented line that mentions an
 * error is one located in the mutated module or the test, or a tally of
 * them. Colour escapes are stripped first. Anything else, a crash, a kill
 * or a full disk, is not the mutant's doing. Another language's build is
 * judged by mutatelangRefused.
 */
const mutaterunRefused = (run: MutateRun, dir: string, status: i32, log: string): boolean => {
  if (run.lang !== "nish") {
    return mutatelangRefused(run.lang, status, mutaterunPlain(log))
  }
  let located = false
  for (const line of splitLines(mutaterunPlain(log))) {
    const c = line.length > 0 ? line.charCodeAt(0) : 0x20
    if (c === 0x20 || c === 0x09 || line.indexOf("error") < 0 || mutaterunTally(line)) {
      continue
    }
    if (!mutaterunOwnPath(run, dir, mutaterunDiagnosticPath(line))) {
      return false
    }
    located = true
  }
  return located
}

/** Handles a slot's step exiting with `status`: a built mutant moves on to its test, anything else settles it. */
const mutaterunExited = (
  run: MutateRun,
  slot: MutaterunSlot,
  mutants: MutateMutant[],
  status: i32,
  limitMs: i32,
): MutaterunStep => {
  if (slot.building && status === 0 && realpathSync(joinPath(slot.dir, "mutant.bin")).isErr()) {
    const tail = mutaterunLogTail(slot.dir)
    mutaterunSettle(slot, mutants, MUTATE_STILLBORN)
    return new MutaterunStep(1, `a mutant's build exits 0 but writes no binary: ${tail}`)
  }
  if (slot.building && status !== 0) {
    const log = readFileSync(joinPath(slot.dir, "mutant.log")).unwrapOr("")
    const tail = mutaterunLogTail(slot.dir)
    mutaterunSettle(slot, mutants, MUTATE_STILLBORN)
    if (mutaterunRefused(run, slot.dir, status, log)) {
      return new MutaterunStep(1, "")
    }
    return new MutaterunStep(
      1,
      `a mutant's build exits ${status} with no error located in ${run.file}, so the compiler failed, not the mutant: ${tail}`,
    )
  }
  if (slot.building && status === 0) {
    const started = mutaterunStart(slot, mutaterunTestArgv(run, slot.dir), false, limitMs)
    if (started.isErr()) {
      mutaterunSettle(slot, mutants, MUTATE_STILLBORN)
      return new MutaterunStep(1, started.error)
    }
    return new MutaterunStep(0, "")
  }
  mutaterunSettle(slot, mutants, status === 0 ? MUTATE_SURVIVED : MUTATE_KILLED)
  return new MutaterunStep(1, "")
}

/** Runs every mutant over the slots, each settled by the end. */
const mutaterunLoop = (
  run: MutateRun,
  text: string,
  mutants: MutateMutant[],
  slots: MutaterunSlot[],
  limitMs: i32,
): Result<boolean, string> => {
  const loop = pollCreate()
  if (loop < 0) {
    return Err(`cannot make a poll loop (errno ${mutaterunErrno(loop)})`)
  }
  const ready: i32[] = [0, 0]
  let next = 0
  // A count of running steps: each start adds one and each settle takes one, so it never wraps.
  let busy: u32 = 0
  let failure = ""
  while (failure.length === 0 && (next < mutants.length || busy > 0)) {
    for (const slot of slots) {
      if (slot.pid === 0 && next < mutants.length && failure.length === 0) {
        mutaterunWrite(joinPath(mutaterunTree(run, slot.dir), run.file), mutateApply(text, mutants[next]))
        slot.mutant = toI32(next)
        next++
        const started = mutaterunStart(slot, mutaterunBuildArgv(run, slot.dir), true, limitMs)
        if (started.isErr()) {
          failure = started.error
        } else {
          busy++
        }
      }
    }
    let reaped = true
    while (reaped) {
      const w = waitPid(-1, 1)
      if (w.length < 2) {
        failure = `waitPid answered ${w.length} values, not a pid and a status`
        break
      }
      const wpid = w[0]
      const wstatus = w[1]
      reaped = wpid > 0
      for (const slot of slots) {
        if (reaped && slot.pid === wpid) {
          const step = mutaterunExited(run, slot, mutants, wstatus, limitMs)
          if (step.settled > 0) {
            busy--
          }
          if (step.failure.length > 0) {
            failure = step.failure
          }
        }
      }
    }
    const now = monotonicNanos()
    for (const slot of slots) {
      const started = slot.started
      const span = slot.span
      // Both are monotonicNanos readings, at least 0, so the difference cannot overflow.
      if (slot.pid !== 0 && (now < 0 || started < 0 || now - started > span)) {
        const late = waitPid(slot.pid, 1)
        if (late.length > 1 && late[0] === slot.pid) {
          const step = mutaterunExited(run, slot, mutants, late[1], limitMs)
          if (step.settled > 0) {
            busy--
          }
          if (step.failure.length > 0) {
            failure = step.failure
          }
        } else {
          mutaterunKill(slot.pid)
          mutaterunSettle(slot, mutants, slot.building ? MUTATE_BUILD_TIMED_OUT : MUTATE_TIMED_OUT)
          busy--
        }
      }
    }
    if (busy > 0) {
      pollWait(loop, ready, 20)
    }
  }
  for (const slot of slots) {
    if (slot.pid !== 0) {
      mutaterunKill(slot.pid)
      slot.pid = 0
    }
  }
  closeQuietly(loop)
  return failure.length > 0 ? Err(failure) : Ok(true)
}

/** Makes the slots, runs the baseline in each and the canary in the first, then the mutants. */
const mutaterunIn = (
  run: MutateRun,
  scratch: string,
  text: string,
  mutants: MutateMutant[],
): Result<string | null, string> => {
  const slots: MutaterunSlot[] = []
  if (run.top !== "") {
    mutaterunShared(run, scratch).orReturn()
  }
  const n = run.jobs < mutants.length ? run.jobs : toI32(mutants.length)
  for (let i = 0; i < n; i++) {
    const dir = joinPath(scratch, `slot${i}`)
    mutaterunSlotIn(run, dir, text).orReturn()
    slots.push(new MutaterunSlot(dir))
  }
  const first = run.timeoutMs > 0 ? run.timeoutMs : MUTATERUN_COPY_MS
  let slowest: i64 = 0
  for (let i = 0; i < slots.length; i++) {
    const where = i > 0 ? `in slot ${i + 1} of ${slots.length}, ` : ""
    const baseline = diagWrapError(mutaterunBaseline(run, slots[i].dir, first), where, "")
    if (baseline.isErr()) {
      return Err(baseline.error)
    }
    if (baseline.value.refusal.length > 0) {
      return Ok(`${where}${baseline.value.refusal}`)
    }
    if (baseline.value.ms > slowest) {
      slowest = baseline.value.ms
    }
  }
  if (slots.length < 1) {
    return Err(`no slot to run the mutants in: --jobs is ${run.jobs}`)
  }
  mutaterunCanary(run, slots[0].dir, text, first).orReturn()
  let limitMs = run.timeoutMs
  if (limitMs <= 0) {
    // With no timeout given, each baseline step stops by MUTATERUN_COPY_MS, so `slowest` is far below this.
    if (slowest < 0 || slowest > 715827882) {
      return Err(`the baseline took ${slowest} ms, too long to time three times over`)
    }
    const derived = slowest * toI64(3)
    limitMs = derived > toI64(MUTATERUN_MIN_TIMEOUT_MS) ? toI32(derived) : MUTATERUN_MIN_TIMEOUT_MS
  }
  mutaterunLoop(run, text, mutants, slots, limitMs).orReturn()
  const passed: string | null = null
  return Ok(passed)
}

/**
 * Runs the test against the unmutated module, then against each mutant,
 * setting each mutant's outcome. The slots are removed after.
 *
 * @param run where and how to run the test
 * @param text the module as it is
 * @param mutants the mutants to run, at least one
 * @returns `Ok(null)` when the test passed on the unmutated module and every
 *   mutant was run; `Ok(reason)` when it failed there, and no mutant was run;
 *   `Err` when the slots cannot be made, a step cannot start, or a
 *   build fails for the tool, not the module
 */
export const mutateRunAll = (run: MutateRun, text: string, mutants: MutateMutant[]): Result<string | null, string> => {
  const passed: string | null = null
  if (mutants.length === 0) {
    return Ok(passed)
  }
  const scratch = makeTempDir("vector-mutate-").orReturn()
  return mutaterunCleared(scratch, mutaterunWithTest(run, scratch, text, mutants))
}

/** The answer of a run in `scratch`, which is removed, whatever the run did. */
const mutaterunCleared = (scratch: string, result: Result<string | null, string>): Result<string | null, string> => {
  const removed = diagWrapError(
    runProcess(["rm", "-rf", "--", scratch], "", MUTATERUN_COPY_MS),
    `cannot remove ${scratch}: `,
    "",
  )
  if (removed.isErr() && result.isOk()) {
    return Err(removed.error)
  }
  return result
}

/**
 * Runs the mutants in `scratch`, first writing the emitted test there when
 * the run has a program but no test file. A module in a repository of your own
 * has it written in each slot's copy instead (mutaterunTreeIn).
 */
const mutaterunWithTest = (
  run: MutateRun,
  scratch: string,
  text: string,
  mutants: MutateMutant[],
): Result<string | null, string> => {
  const program = run.program
  if (run.top === "" && run.test === "" && program !== null) {
    const test = joinPath(scratch, "spec_test.ts")
    const n = createFileSync(test, program, 0o644)
    if (n.isErr()) {
      return Err(`cannot write the emitted test ${test} (errno ${n.error})`)
    }
    run.test = test
  }
  return mutaterunIn(run, scratch, text, mutants)
}

/**
 * Notes each slow vector of the contract at `contractPath` in `r`: the test
 * mutate emits skips it, as `spec emit` does without `--slow`, so no mutant
 * meets it.
 */
const mutaterunSlowNotes = (contractPath: string, r: PrReport): void => {
  const loaded = contractLoadFile(contractPath)
  if (loaded.isErr()) {
    return
  }
  for (const cl of loaded.value.clauses) {
    if (cl.iterate?.slow ?? false) {
      r.notes.push(
        `slow vector ${cl.id} was not run against the mutants: the emitted test skips it, as spec emit does without --slow`,
      )
    }
  }
}

/**
 * The contract's test as `spec emit` writes it in `fromDir`, for a run given no `--test`:
 * `Ok(null)` with the refusals added to `r` when the contract is refused,
 * `Err` when it cannot be read or a tool its check needs (z3) failed, which
 * the command exits 2 on.
 */
const mutaterunEmit = (
  contractPath: string,
  packages: EmitPackages,
  fromDir: string,
  target: EmitTarget,
  r: PrReport,
): Result<string | null, string> => {
  const emitted = emitContractFile(contractPath, null, packages, fromDir, target)
  if (emitted.isOk()) {
    mutaterunSlowNotes(contractPath, r)
    return Ok(emitted.value.program)
  }
  const none: string | null = null
  for (const d of emitted.error) {
    if (d.code === EXIT_USAGE) {
      return Err(d.message)
    }
    r.problems.push(`the contract's test cannot be emitted: ${d.message}`)
  }
  return Ok(none)
}

/**
 * Runs the mutants in `scratch`, emitting the contract's test first for a run
 * given no `--test`. When the contract is refused no mutant runs, the reasons
 * are in `r` and the run has no program. `unrunnable` is why the compiler
 * cannot run, or "": a refused contract is told first.
 */
const mutaterunEmitted = (
  contractPath: string,
  run: MutateRun,
  scratch: string,
  text: string,
  mutants: MutateMutant[],
  unrunnable: string,
  r: PrReport,
): Result<string | null, string> => {
  if (run.test === "") {
    // The test's imports of your own modules are relative to where it is
    // written: the scratch directory, or the top of the repository's copy,
    // where they are what they would be at the top of the repository.
    const from = run.top === "" ? scratch : run.top
    const target =
      run.lang === "nish" ? new EmitTarget("nish", "standalone") : emitTargetParse(run.lang, null).orReturn()
    const program = mutaterunEmit(contractPath, run.packages, from, target, r).orReturn()
    if (program === null) {
      return Ok(program)
    }
    run.program = program
  }
  if (unrunnable !== "") {
    return Err(unrunnable)
  }
  return mutaterunWithTest(run, scratch, text, mutants)
}

/**
 * Finds the contract's target module: a nish/ one under the nish root, or one
 * a `--package` places, whose repository the run then copies. Sets the run's
 * `file`, and `top` for the second.
 */
const mutaterunPlace = (contractPath: string, module: string, run: MutateRun): Result<boolean, string> => {
  const std = shapeNishModuleFile(module)
  const file: string | null = run.lang === "nish" ? std : null
  if (file !== null) {
    run.file = file
    return Ok(true)
  }
  const placed = emitModuleFile(run.packages, module, emitTargetExt(run.lang))
  if (placed === null && run.lang !== "nish") {
    return Err(`${contractPath}: no --package <name>=<dir> says where the ${run.lang} module ${module} lives`)
  }
  if (placed === null) {
    return Err(
      `${contractPath}: target.module ${module} is not a nish module (nish/<path>), and no --package <name>=<dir> says where it lives`,
    )
  }
  const real = realpathOrNull(placed)
  if (real === null) {
    return Err(`${module}: --package places it at ${placed}, which does not exist`)
  }
  const top = gitdiffTop(dirname(real)).orReturn()
  const rel = mutaterunInside(top, real)
  if (rel === null) {
    return Err(`${real} is not inside its repository ${top}`)
  }
  run.top = top
  run.file = rel
  return Ok(true)
}

/** The path of the resolved `file` from the directory `top`, or null when it is not inside. */
const mutaterunInside = (top: string, file: string): string | null => {
  const under = top.endsWith("/") ? top : `${top}/`
  return file.startsWith(under) ? file.substring(under.length, file.length) : null
}

/**
 * Finds what the test needs in each copy of the module's repository: the
 * `--test` file, or, for the emitted test, the contract's modules that a
 * package places. One outside the repository is refused, since the copy would
 * not have it where the test looks.
 */
const mutaterunNeeds = (c: Contract, run: MutateRun): Result<boolean, string> => {
  if (run.test !== "") {
    const given = mutaterunInside(run.top, realpathOrNull(run.test) ?? "")
    if (given === null) {
      return Err(
        `the test ${run.test} is outside ${run.top}, the repository each mutant is built in a copy of: it would not import the copy`,
      )
    }
    run.testIn = given
    run.needs.push(given)
    return Ok(true)
  }
  run.testIn = `vector-mutate-${hexRandom(8)}_test${emitTargetExt(run.lang)}`
  for (const m of emitContractModules(c)) {
    const placed = emitModuleFile(run.packages, m, emitTargetExt(run.lang))
    const real = realpathOrNull(placed ?? "")
    if (real === null) {
      // Emitting the test says why.
      continue
    }
    const rel = mutaterunInside(run.top, real)
    if (rel === null) {
      return Err(`${m}: ${real} is outside ${run.top}, the repository each mutant is built in a copy of`)
    }
    run.needs.push(rel)
  }
  return Ok(true)
}

/**
 * Whether `root` is a nish source checkout that has not been built: it has the
 * bootstrap script and the npm launcher, and no `build/nish`. Such a checkout
 * has no compiler that reads it, which a bare "not an executable file" hides.
 */
const mutaterunUnbuilt = (root: string): Result<boolean, string> => {
  const r = runProcess(
    [
      "test",
      "-f",
      joinPath(root, "scripts/bootstrap.sh"),
      "-a",
      "-f",
      joinPath(root, "bin/launcher.js"),
      "-a",
      "!",
      "-e",
      joinPath(root, "build/nish"),
    ],
    "",
    MUTATERUN_MIN_TIMEOUT_MS,
  ).orReturn()
  return Ok(r.status === 0)
}

/**
 * Mutates the lines a change added to a contract's target module inside
 * the declarations its functions reach (scopeReach), in the nish checkout at
 * `run.nishRoot` or in the repository `run.packages` places it in, and runs
 * the test against each mutant.
 *
 * @param contractPath the contract file
 * @param base the ref the change is against
 * @param run where and how to run the test: its `file`, and `top` when a
 *   package places the module, are filled in from the contract
 * @param max the most mutants to run; 0 or less runs all
 * @returns the report, or `Err` when the contract cannot be read, its target
 *   is outside nish and no package places it, the root has no seed (and no `--nish`) or no compiler built, the
 *   module cannot be lexed, git fails or the runner cannot work
 */
export const mutateCheck = (contractPath: string, base: string, run: MutateRun, max: i32): Result<PrReport, string> => {
  const loaded = contractLoadFile(contractPath)
  if (loaded.isErr()) {
    return Err(`${contractPath}: not a contract: ${loaded.error.join("; ")}`)
  }
  const c = loaded.value
  mutaterunPlace(contractPath, c.target.module, run).orReturn()
  const file = run.file
  const own = run.top !== ""
  const root = own ? run.top : run.nishRoot
  const r = new PrReport("mutate", `spec mutate ${file} against ${base}`)
  const text = readTextOrNull(`${root}/${file}`)
  if (text === null) {
    return Err(`${root}/${file} cannot be read${own ? "" : `: is ${root} the nish checkout?`}`)
  }
  let compiler = ""
  let runnable = true
  if (run.lang !== "nish") {
    // The language's own toolchain builds the test: a missing one shows on the baseline.
  } else if (run.nish === "") {
    const seed = runSeedOf(run.nishRoot)
    if (diagErrorText(seed) !== null) {
      return Err(
        `${run.nishRoot} has no seed to build mutants with: neither libexec/nish (an install) nor build/seed/libexec/nish (a checkout). Fetch one there with \`bash scripts/fetch-seed.sh\` (no build needed), or give --nish a compiler built in the checkout`,
      )
    }
    compiler = `${seed.unwrapOr("")}/libexec/nish`
  } else {
    compiler = joinPath(run.nishRoot, run.nish)
    const status = runProcess(["test", "-f", compiler, "-a", "-x", compiler], "", MUTATERUN_MIN_TIMEOUT_MS).orReturn()
    runnable = status.status === 0
  }
  const launcher = run.nish === "bin/nish" || run.nish === "./bin/nish"
  if (run.nish !== "" && (!runnable || launcher) && mutaterunUnbuilt(run.nishRoot).orReturn()) {
    const what = runnable ? "is the npm launcher, not a compiler" : "is not an executable file"
    return Err(
      `the compiler ${compiler} ${what}: ${run.nishRoot} is a nish checkout with no build/nish. Build one there with \`bash scripts/fetch-seed.sh && npm run build\`, or \`NISH_BOOTSTRAP=<an installed nish> npm run build\`, then give --nish build/nish`,
    )
  }
  const prefix = gitdiffPrefix(root).orReturn()
  const changed = gitdiffChanged(root, base, [`${prefix}${file}`]).orReturn()
  let all: MutateMutant[] = []
  let outside = ""
  let reached = false
  if (changed.length > 0) {
    const firstChanged = changed[0]
    // The roots are the contract's own functions and classes, as shapeTested in
    // spec/contract/shape.ts takes them: one whose module is set to another
    // module is a reference the test calls, not code it tests. Keep the two
    // rules alike.
    const roots: string[] = []
    for (const f of c.functions) {
      const m = f.module
      if (m === null || m === c.target.module) {
        roots.push(run.lang === "nish" ? f.name : langNameIn(run.lang, f.name, true, f.names))
      }
    }
    for (const x of c.classes ?? []) {
      roots.push(x.make.name)
    }
    const sites = diagWrapError(
      run.lang === "nish" || run.lang === "typescript"
        ? mutateSitesIn(run.lang, text, firstChanged, roots)
        : langsitesOf(run.lang, text, firstChanged, roots),
      `${root}/${file} cannot be mutated: `,
      "",
    )
    if (sites.isErr()) {
      return Err(sites.error)
    }
    all = sites.value.mutants
    outside = mutateOutsideNote(sites.value)
    reached = sites.value.reached
    for (const u of sites.value.undecided) {
      r.problems.push(`${file}: ${u}`)
    }
    if (sites.value.whole !== "") {
      r.notes.push(`every changed line was mutated, not only the tested functions: ${sites.value.whole}`)
    }
  }
  const mutants = mutatePick(all, max)
  const dropped = toI32(all.length) - toI32(mutants.length)
  // A nish/ contract's allowances are held to its nish module, which is not the one another language's run mutates.
  const std = shapeNishModuleFile(c.target.module) ?? ""
  const elsewhere = run.lang === "nish" ? "" : std
  const allow = (c.allowSurvivors ?? []).filter((a): boolean => elsewhere === "" || a.file !== elsewhere)
  for (const a of allow) {
    // The contract's own check holds a nish/ target's to its file; a package's is only known here.
    if (a.file !== file) {
      r.problems.push(`allowSurvivors names ${a.file}, and the module mutated is ${file}`)
    }
  }
  if (mutants.length === 0) {
    mutateJudge(r, file, mutants, allow, null, dropped, outside, reached)
    return Ok(r)
  }
  if (run.test !== "" && realpathOrNull(run.test) === null) {
    return Err(`the test ${run.test} cannot be read`)
  }
  if (own) {
    mutaterunNeeds(c, run).orReturn()
  }
  const unrunnable = runnable ? "" : `the compiler ${compiler} is not an executable file`
  const scratch = makeTempDir("vector-mutate-").orReturn()
  const baseline = mutaterunCleared(
    scratch,
    mutaterunEmitted(contractPath, run, scratch, text, mutants, unrunnable, r),
  ).orReturn()
  if (run.test === "" && run.program === null) {
    return Ok(r)
  }
  mutateJudge(r, file, mutants, allow, baseline, dropped, outside, reached)
  return Ok(r)
}
