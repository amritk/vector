/**
 * `cli/prove` — `vector prove`: prove claims about Nish functions, read from
 * their source.
 *
 * It exits 0 when every claim is `PROVEN` and the compiled program answered
 * as vector's model did on every input it was run on. A claim with any other
 * verdict exits 1. A `MISMATCH` (the model and the compiled program differ),
 * a file nish refuses and a tool that cannot run exit 2.
 */

import { Cli, CliArgument, CliFlag, ParseResult } from "nish/cli-args"
import { EXIT_PASS, EXIT_REFUSED, EXIT_USAGE, report, usageError } from "../core/diag"
import { CLAIM_PROVEN, ProveOutcome, proveFile } from "../prove/prove"
import { runDisposeScratch, runMakeScratch } from "../spec/run/run"

/** The id `vector prove` is parsed to. */
export const PROVE_ID: i32 = 11

/** `vector prove`, declared on a `Cli`: its handles and its handler. */
export class ProveCommand {
  /** The `--nish <bin>` flag. */
  nishFlag: CliFlag
  /** The `--nish-root <dir>` flag. */
  nishRootFlag: CliFlag
  /** The `<claims.ts>` argument. */
  claimsArg: CliArgument

  /**
   * Holds what `registerProve` declared for `vector prove`.
   *
   * @param nishFlag the `--nish <bin>` flag
   * @param nishRootFlag the `--nish-root <dir>` flag
   * @param claimsArg the `<claims.ts>` argument
   */
  constructor(nishFlag: CliFlag, nishRootFlag: CliFlag, claimsArg: CliArgument) {
    this.nishFlag = nishFlag
    this.nishRootFlag = nishRootFlag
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
    const outcome = root === null ? proveFile(nish ?? "nish", file) : proveInRoot(root, file)
    if (outcome.isErr()) {
      return report(usageError(`prove: ${outcome.error}`))
    }
    return provePrint(outcome.value)
  }
}

/** Proves `file` with a scratch install whose `std/` is `root`'s, removed afterwards. */
const proveInRoot = (root: string, file: string): Result<ProveOutcome, string> => {
  const s = runMakeScratch(root, [], []).orReturn()
  const out = proveFile(s.nish, file)
  const gone = runDisposeScratch(s)
  if (gone.isErr()) {
    console.error(`vector: warning: prove: ${gone.error}`)
  }
  return out
}

/** Prints the outcome and answers its exit code. */
const provePrint = (o: ProveOutcome): i32 => {
  // The verdicts are about a model that is wrong here, so none is printed.
  if (o.mismatch.length > 0) {
    console.log(`MISMATCH  ${o.mismatch}: this is a bug in vector, not in your program — please report it`)
    return EXIT_USAGE
  }
  let proven: u32 = 0
  for (const c of o.claims) {
    console.log(`${c.verdict}  ${c.fn.name}`)
    if (c.detail.length > 0) {
      console.log(`  ${c.detail}`)
    }
    if (c.verdict === CLAIM_PROVEN) {
      proven = proven + 1
    }
  }
  console.log("")
  console.log(`${proven} of ${o.claims.length} ${o.claims.length === 1 ? "claim" : "claims"} proven for every input`)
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
  const claimsArg = cli
    .tryArgument(handle, "<claims.ts>", "a Nish file whose exported boolean functions are the claims")
    .orReturn()
  return Ok(new ProveCommand(nishFlag, nishRootFlag, claimsArg))
}
