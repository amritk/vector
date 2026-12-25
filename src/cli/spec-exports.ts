/**
 * `cli/spec-exports` — `vector spec exports`: refuse a new export its contract does not cover.
 *
 * Every export the change adds to or changes in a contract's target module
 * is one a contract targeting that module tests or lists out of scope
 * (`spec/pr/exports`). Several contracts may be given: a module two of them
 * target is judged on what they cover together. With `--lang`, the modules
 * are Python, Rust, Go or TypeScript ones that `--package` places.
 */

import { Cli, CliArgument, CliFlag, ParseResult } from "nish/cli-args"
import { report, usageError } from "../core/diag"
import { emitParsePackages } from "../spec/emit/packages"
import { prCliBase, prCliFinish, prCliFormat } from "../spec/pr/cli"
import { exportsCheckAll, exportsCheckIn } from "../spec/pr/exports"
import { mutatelangParse } from "../spec/pr/mutatelang"

/** The id `vector spec exports` is parsed to. */
export const SPEC_EXPORTS_ID: i32 = 9

/** `vector spec exports`, declared on a `Cli`: its handles and its handler. */
export class SpecExportsCommand {
  /** The `--base <ref>` flag. */
  baseFlag: CliFlag
  /** The `--lang <id>` flag. */
  langFlag: CliFlag
  /** The `--nish-root <dir>` flag. */
  nishRootFlag: CliFlag
  /** The repeatable `--package <name>=<dir>` flag. */
  packageFlag: CliFlag
  /** The `--format <f>` flag. */
  formatFlag: CliFlag
  /** The `<contracts.json...>` argument. */
  contractsArg: CliArgument

  /**
   * Holds what `registerSpecExports` declared for `vector spec exports`.
   *
   * @param baseFlag the `--base <ref>` flag
   * @param langFlag the `--lang <id>` flag
   * @param nishRootFlag the `--nish-root <dir>` flag
   * @param packageFlag the repeatable `--package <name>=<dir>` flag
   * @param formatFlag the `--format <f>` flag
   * @param contractsArg the `<contracts.json...>` argument
   */
  constructor(
    baseFlag: CliFlag,
    langFlag: CliFlag,
    nishRootFlag: CliFlag,
    packageFlag: CliFlag,
    formatFlag: CliFlag,
    contractsArg: CliArgument,
  ) {
    this.baseFlag = baseFlag
    this.langFlag = langFlag
    this.nishRootFlag = nishRootFlag
    this.packageFlag = packageFlag
    this.formatFlag = formatFlag
    this.contractsArg = contractsArg
  }

  /**
   * Runs the command: exit 0 when every changed export is tested or out of
   * scope, 1 when not, 2 for bad usage, an unreadable contract or a git failure.
   *
   * @param r the parsed arguments
   * @returns the exit code
   */
  run(r: ParseResult): i32 {
    const format = prCliFormat(r, this.formatFlag)
    if (format.isErr()) {
      return report(usageError(`spec exports: ${format.error}`))
    }
    const base = prCliBase(r, this.baseFlag)
    if (base.isErr()) {
      return report(usageError(`spec exports: ${base.error}`))
    }
    const parsed = mutatelangParse(r.readValue(this.langFlag))
    if (parsed.isErr()) {
      return report(usageError(`spec exports: ${parsed.error}`))
    }
    const lang = parsed.value
    const root = r.readValue(this.nishRootFlag)
    const contracts = r.readPositionals(this.contractsArg)
    const given = r.readValues(this.packageFlag)
    if (lang !== "nish") {
      if (root !== null) {
        return report(
          usageError(`spec exports: --nish-root is for nish: with --lang ${lang}, --package places the module`),
        )
      }
      const packages = emitParsePackages(given, lang)
      if (packages.isErr()) {
        return report(usageError(`spec exports: ${packages.error}`))
      }
      return prCliFinish("spec exports", exportsCheckIn(contracts, lang, packages.value, base.value), format.value)
    }
    if (given.length > 0) {
      return report(
        usageError(
          "spec exports: --package places a module of --lang typescript, python, go or rust; a nish/ module is found by --nish-root",
        ),
      )
    }
    if (root === null) {
      return report(usageError("spec exports: --nish-root <dir> is required: the nish checkout holding the module"))
    }
    return prCliFinish("spec exports", exportsCheckAll(contracts, root, base.value), format.value)
  }
}

/**
 * Declares `vector spec exports` on the command tree.
 *
 * @param cli the command tree
 * @param parent the handle to declare it under
 * @returns the declared command, whose `run` handles it, or `Err` when the
 *   declaration is refused (a vector bug)
 */
export const registerSpecExports = (cli: Cli, parent: i32): Result<SpecExportsCommand, string> => {
  const handle = cli
    .tryCommand(parent, "exports", SPEC_EXPORTS_ID, "Refuse a new export its contract does not cover")
    .orReturn()
  const baseFlag = cli.tryFlag(handle, "--base <ref>", "the commit the change is against").orReturn()
  const langFlag = cli
    .tryFlag(handle, "--lang <id>", "the language of the module: nish, typescript, python, go or rust (default: nish)")
    .orReturn()
  const nishRootFlag = cli
    .tryFlag(handle, "--nish-root <dir>", "a nish checkout: finds the module and the compiler")
    .orReturn()
  const packageFlag = cli
    .tryFlag(
      handle,
      "--package <pkg>",
      "a package of your own, <name>=<dir>: modules <name>/<path> are <dir>/<path> and the extension of --lang (repeatable)",
    )
    .orReturn()
  cli.tryRepeatable(packageFlag.handle).orReturn()
  const formatFlag = cli.tryFlag(handle, "--format <f>", "text (default), markdown (a PR comment) or json").orReturn()
  const contractsArg = cli
    .tryArgument(handle, "<contracts.json...>", "the contracts; a module several target is judged on all of them")
    .orReturn()
  return Ok(new SpecExportsCommand(baseFlag, langFlag, nishRootFlag, packageFlag, formatFlag, contractsArg))
}
