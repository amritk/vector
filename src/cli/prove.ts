/**
 * `cli/prove` — `vector prove`: prove claims about Nish functions, read from
 * their source, or with `--base` that a change leaves what they do as it was.
 *
 * It exits 0 when every claim is `PROVEN` and the compiled program answered
 * as vector's model did on every input it was run on. A claim with any other
 * verdict exits 1, `BOUNDED` included: it holds for arrays up to a length,
 * which is not what the claim says. One that says so itself is `PROVEN`. A
 * `MISMATCH` (the model and the compiled program differ), a file nish refuses
 * and a tool that cannot run exit 2. With `--base` it exits 0 when every
 * function the change touches has an answer, `DIFFERS` included, and with
 * `--same` too only when nothing a caller can see changed.
 */

import { Cli, CliArgument, CliFlag, ParseResult } from "nish/cli-args"
import { EXIT_PASS, EXIT_REFUSED, EXIT_USAGE, report, usageError } from "../core/diag"
import { basename, dirname, joinPath, realpathOrNull } from "../core/fs"
import { outJsonRender } from "../core/outjson"
import { CompareOutcome, compareVersions } from "../prove/compare"
import { comparedJson, comparedText } from "../prove/compared"
import { PROVE_MAX_LENGTH } from "../prove/program"
import { CLAIM_BOUNDED, CLAIM_PROVEN, ProveOutcome, proveFile } from "../prove/prove"
import { gitdiffBaseProblem, gitdiffTop } from "../spec/pr/gitdiff"
import { runDisposeScratch, runMakeScratch } from "../spec/run/run"

/** The id `vector prove` is parsed to. */
export const PROVE_ID: i32 = 11

/** The most `--max-length` may be. */
const PROVE_LENGTH_CAP: i32 = 1024

/** `vector prove`, declared on a `Cli`: its handles and its handler. */
export class ProveCommand {
  /** The `--nish <bin>` flag. */
  nishFlag: CliFlag
  /** The `--nish-root <dir>` flag. */
  nishRootFlag: CliFlag
  /** The `--max-length <n>` flag. */
  maxLengthFlag: CliFlag
  /** The `--base <ref>` flag. */
  baseFlag: CliFlag
  /** The `--json` flag. */
  jsonFlag: CliFlag
  /** The `--same` flag. */
  sameFlag: CliFlag
  /** The `[path]` argument: the claims, or with `--base` what to compare. */
  claimsArg: CliArgument

  /**
   * Holds what `registerProve` declared for `vector prove`.
   *
   * @param nishFlag the `--nish <bin>` flag
   * @param nishRootFlag the `--nish-root <dir>` flag
   * @param maxLengthFlag the `--max-length <n>` flag
   * @param baseFlag the `--base <ref>` flag
   * @param jsonFlag the `--json` flag
   * @param sameFlag the `--same` flag
   * @param claimsArg the `[path]` argument
   */
  constructor(
    nishFlag: CliFlag,
    nishRootFlag: CliFlag,
    maxLengthFlag: CliFlag,
    baseFlag: CliFlag,
    jsonFlag: CliFlag,
    sameFlag: CliFlag,
    claimsArg: CliArgument,
  ) {
    this.nishFlag = nishFlag
    this.nishRootFlag = nishRootFlag
    this.maxLengthFlag = maxLengthFlag
    this.baseFlag = baseFlag
    this.jsonFlag = jsonFlag
    this.sameFlag = sameFlag
    this.claimsArg = claimsArg
  }

  /**
   * Runs the command.
   *
   * @param r the parsed arguments
   * @returns the exit code
   */
  run(r: ParseResult): i32 {
    const file = r.readPositional(this.claimsArg) ?? ""
    const root = r.readValue(this.nishRootFlag)
    const nish = r.readValue(this.nishFlag)
    if (root !== null && nish !== null) {
      return report(usageError("prove: give --nish or --nish-root, not both"))
    }
    const length = r.readValue(this.maxLengthFlag)
    const maxLength = length === null ? PROVE_MAX_LENGTH : proveLengthOf(length)
    if (maxLength < 0) {
      return report(usageError(`prove: --max-length ${length ?? ""} is not a number from 1 to ${PROVE_LENGTH_CAP}`))
    }
    const base = r.readValue(this.baseFlag)
    if (base !== null) {
      const compared = proveAgainst(base, file, nish ?? "nish", root ?? "", maxLength)
      if (compared.isErr()) {
        return report(usageError(`prove: ${compared.error}`))
      }
      return provePrintCompared(compared.value, base, r.readFlag(this.jsonFlag), r.readFlag(this.sameFlag))
    }
    if (r.readFlag(this.jsonFlag)) {
      return report(usageError("prove: --json goes with --base"))
    }
    if (r.readFlag(this.sameFlag)) {
      return report(usageError("prove: --same goes with --base"))
    }
    if (file.length === 0) {
      return report(usageError("prove: give a file of claims, or --base <ref> to compare two versions"))
    }
    const outcome = root === null ? proveFile(nish ?? "nish", file, maxLength) : proveInRoot(root, file, maxLength)
    if (outcome.isErr()) {
      return report(usageError(`prove: ${outcome.error}`))
    }
    return provePrint(outcome.value, maxLength)
  }
}

/** The number `--max-length` gives; -1 when it is not one it may be. */
const proveLengthOf = (text: string): i32 => {
  for (let n = 1; n <= PROVE_LENGTH_CAP; n++) {
    if (`${n}` === text) {
      return n
    }
  }
  return -1
}

/** Proves `file` with a scratch install whose `std/` is `root`'s, removed afterwards. */
const proveInRoot = (root: string, file: string, maxLength: i32): Result<ProveOutcome, string> => {
  const s = runMakeScratch(root, [], []).orReturn()
  const out = proveFile(s.nish, file, maxLength)
  const gone = runDisposeScratch(s)
  if (gone.isErr()) {
    console.error(`vector: warning: prove: ${gone.error}`)
  }
  return out
}

/** Compares the work tree with `base`, for the functions of `path` or of the whole repository. */
const proveAgainst = (
  base: string,
  path: string,
  nish: string,
  root: string,
  maxLength: i32,
): Result<CompareOutcome, string> => {
  const problem = gitdiffBaseProblem(base)
  if (problem !== null) {
    return Err(problem)
  }
  if (path.length === 0) {
    return compareVersions(".", base, "", nish, root, maxLength)
  }
  // A removed file, or a whole directory, is still a path of the version before.
  const parts: string[] = []
  let at = path
  while (!isDirectorySync(at) && dirname(at) !== at) {
    parts.push(basename(at))
    at = dirname(at)
  }
  const found = gitdiffTop(at).orReturn()
  const top = realpathOrNull(found) ?? found
  let real = realpathOrNull(at) ?? at
  for (let i = parts.length - 1; i >= 0; i--) {
    real = joinPath(real, parts[i])
  }
  const scope = real === top ? "" : real.startsWith(`${top}/`) ? real.substring(toI32(toU32(top.length) + 1)) : real
  return compareVersions(at, base, scope, nish, root, maxLength)
}

/** Prints what the comparison found and answers its exit code. */
const provePrintCompared = (o: CompareOutcome, base: string, isJson: boolean, mustBeSame: boolean): i32 => {
  if (isJson) {
    console.log(outJsonRender(comparedJson(o, base)))
  } else {
    for (const line of comparedText(o)) {
      console.log(line)
    }
  }
  const passes = mustBeSame ? o.isSame() : o.isDecided()
  return o.mismatch.length > 0 ? EXIT_USAGE : passes ? EXIT_PASS : EXIT_REFUSED
}

/** Prints the outcome and answers its exit code. */
const provePrint = (o: ProveOutcome, maxLength: i32): i32 => {
  // The verdicts are about a model that is wrong here, so none is printed.
  if (o.mismatch.length > 0) {
    console.log(`MISMATCH  ${o.mismatch}: this is a bug in vector, not in your program — please report it`)
    return EXIT_USAGE
  }
  let proven: u32 = 0
  let bounded: u32 = 0
  for (const c of o.claims) {
    console.log(`${c.verdict}  ${c.fn.name}`)
    if (c.detail.length > 0) {
      console.log(`  ${c.detail}`)
    }
    if (c.verdict === CLAIM_PROVEN) {
      proven = proven + 1
    }
    if (c.verdict === CLAIM_BOUNDED) {
      bounded = bounded + 1
    }
  }
  console.log("")
  console.log(`${proven} of ${o.claims.length} ${o.claims.length === 1 ? "claim" : "claims"} proven for every input`)
  if (bounded > 0) {
    console.log(`${bounded} more proven only for arrays of length 0..${maxLength}, which does not pass`)
  }
  if (o.ran > 0) {
    const about = o.units.length > 0 ? ` (${o.units.join(", ")})` : ""
    console.log(
      `the compiled program answered as vector's model did on ${o.ran} ${o.ran === 1 ? "input" : "inputs"}${about}`,
    )
  }
  return proven === toU32(o.claims.length) ? EXIT_PASS : EXIT_REFUSED
}

/**
 * Declares `vector prove` on the command tree.
 *
 * @param cli the command tree
 * @param parent the handle to declare it under
 * @returns the declared command, whose `run` handles it, or `Err` when the
 *   declaration is refused (a vector bug)
 */
export const registerProve = (cli: Cli, parent: i32): Result<ProveCommand, string> => {
  const handle = cli
    .tryCommand(parent, "prove", PROVE_ID, "Prove claims about Nish functions for every input")
    .orReturn()
  const nishFlag = cli.tryFlag(handle, "--nish <bin>", "the nish compiler (default: nish)").orReturn()
  const nishRootFlag = cli
    .tryFlag(handle, "--nish-root <dir>", "a nish checkout: its std/, built with its last release")
    .orReturn()
  const maxLengthFlag = cli
    .tryFlag(handle, "--max-length <n>", "the longest array to prove claims for (default 16)")
    .orReturn()
  const baseFlag = cli
    .tryFlag(handle, "--base <ref>", "prove the functions changed since <ref> do as they did, with no claims")
    .orReturn()
  const jsonFlag = cli.tryFlag(handle, "--json", "with --base, print the result as JSON").orReturn()
  const sameFlag = cli
    .tryFlag(handle, "--same", "with --base, also fail when a function or an exported declaration changed")
    .orReturn()
  const claimsArg = cli
    .tryArgument(
      handle,
      "[path]",
      "a Nish file whose exported boolean functions are the claims; with --base, the file or directory to compare",
    )
    .orReturn()
  return Ok(new ProveCommand(nishFlag, nishRootFlag, maxLengthFlag, baseFlag, jsonFlag, sameFlag, claimsArg))
}
