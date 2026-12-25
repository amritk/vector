/**
 * `cli/prove` — `vector prove`: prove claims about Nish functions, read from
 * their source.
 *
 * It exits 0 when every claim is `PROVEN` and the compiled program answered
 * as vector's model did on every input it was run on. A claim with any other
 * verdict exits 1, `BOUNDED` included: it holds for arrays up to a length,
 * which is not what the claim says. One that says so itself is `PROVEN`. A
 * `MISMATCH` (the model and the compiled program differ), a file nish refuses
 * and a tool that cannot run exit 2.
 */

import { Cli, CliArgument, CliFlag, ParseResult } from "nish/cli-args"
import { EXIT_PASS, EXIT_REFUSED, EXIT_USAGE, report, usageError } from "../core/diag"
import { PROVE_MAX_LENGTH } from "../prove/program"
import { CLAIM_BOUNDED, CLAIM_PROVEN, ProveOutcome, proveFile } from "../prove/prove"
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
  /** The `<claims.ts>` argument. */
  claimsArg: CliArgument

  /**
   * Holds what `registerProve` declared for `vector prove`.
   *
   * @param nishFlag the `--nish <bin>` flag
   * @param nishRootFlag the `--nish-root <dir>` flag
   * @param maxLengthFlag the `--max-length <n>` flag
   * @param claimsArg the `<claims.ts>` argument
   */
  constructor(nishFlag: CliFlag, nishRootFlag: CliFlag, maxLengthFlag: CliFlag, claimsArg: CliArgument) {
    this.nishFlag = nishFlag
    this.nishRootFlag = nishRootFlag
    this.maxLengthFlag = maxLengthFlag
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
  const claimsArg = cli
    .tryArgument(handle, "<claims.ts>", "a Nish file whose exported boolean functions are the claims")
    .orReturn()
  return Ok(new ProveCommand(nishFlag, nishRootFlag, maxLengthFlag, claimsArg))
}
