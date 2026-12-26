/**
 * `@amritk/vector` — the package's entry point, the module a Nish program
 * reaches with `import { … } from "@amritk/vector"`. It holds the command
 * line (`vectorRun`, which `src/main.ts` calls with the process's arguments)
 * and the two proofs as functions of JSON text, which read no file and print
 * nothing.
 */

import { Style } from "nish/cli"
import { Cli, finish, PARSE_HELP, ROOT } from "nish/cli-args"
import { DIFF_ID, registerDiff } from "./cli/diff"
import { PROVE_ID, registerProve } from "./cli/prove"
import { registerSpecCheck, SPEC_CHECK_ID } from "./cli/spec-check"
import { registerSpecEmit, SPEC_EMIT_ID } from "./cli/spec-emit"
import { registerSpecExports, SPEC_EXPORTS_ID } from "./cli/spec-exports"
import { registerSpecExtract, SPEC_EXTRACT_ID } from "./cli/spec-extract"
import { registerSpecFrozen, SPEC_FROZEN_ID } from "./cli/spec-frozen"
import { registerSpecMutate, SPEC_MUTATE_ID } from "./cli/spec-mutate"
import { registerSpecRun, SPEC_RUN_ID } from "./cli/spec-run"
import { registerSpecStale, SPEC_STALE_ID } from "./cli/spec-stale"
import { registerVerify, VERIFY_ID } from "./cli/verify"
import { EXIT_USAGE, report, usageError } from "./core/diag"
import { joinPath } from "./core/fs"
import { newJsonDocument, parseJson } from "./core/json"
import { sourceInstallRoot } from "./spec/source/path"
import { outJsonRender } from "./verify/emit/outjson"
import { diffOutcomeJson, diffPrograms } from "./verify/equiv/diff"
import { verifyOutcomeJson, verifySpecAndProgram } from "./verify/verify"

/** The version `vector --version` prints; kept equal to package.json's. */
export const VECTOR_VERSION: string = "0.9.0" // x-release-please-version

/** Where docs/AI.md is read when the binary's checkout does not hold it. */
const VECTOR_AI_DOC_URL: string = "https://github.com/amritk/vector/blob/main/docs/AI.md"

/**
 * Where an agent reads vector's rules, traps first, as the top-level help's
 * Agents section names it: `<root>/docs/AI.md` when that file exists, else
 * its URL on GitHub (a binary built from the npm library, which holds only
 * src/).
 *
 * @param root the checkout the binary was built from (sourceInstallRoot)
 * @returns the path of docs/AI.md under `root`, or its GitHub URL
 */
export const vectorAgentsDoc = (root: string): string => {
  const path = joinPath(root, "docs/AI.md")
  return realpathSync(path).isOk() && !isDirectorySync(path) ? path : VECTOR_AI_DOC_URL
}

/**
 * Runs vector's command line over `args`, as `vector <args>` would: it
 * prints what the command prints, and `--help`, `--version` and a usage
 * error end the process, as they do for the binary.
 *
 * @param args the words after the program's name, such as `["verify", "spec.json", "program.json"]`
 * @returns the exit code: 0 pass, 1 refused, 2 usage, I/O or tool failure, or a replay `MISMATCH`
 */
export const vectorRun = (args: string[]): i32 => {
  const ran = vectorDispatch(args)
  if (ran.isErr()) {
    return report(usageError(ran.error))
  }
  return ran.value
}

/**
 * Declares vector's commands, parses `args` and runs the command they name.
 *
 * @param args the words after the program's name
 * @returns the command's exit code, or `Err` when a declaration is refused,
 *   which is a bug in vector's own command tree
 */
const vectorDispatch = (args: string[]): Result<i32, string> => {
  const cli = new Cli("vector", VECTOR_VERSION, "Prove small programs correct, and hold implementations to their specs")
  const verify = registerVerify(cli, ROOT).orReturn()
  const diff = registerDiff(cli, ROOT).orReturn()
  const prove = registerProve(cli, ROOT).orReturn()
  const spec = cli.tryGroup(ROOT, "spec", "Turn a spec into a contract and a test, and gate changes on it").orReturn()
  const extract = registerSpecExtract(cli, spec).orReturn()
  const check = registerSpecCheck(cli, spec).orReturn()
  const emit = registerSpecEmit(cli, spec).orReturn()
  const run = registerSpecRun(cli, spec).orReturn()
  const frozen = registerSpecFrozen(cli, spec).orReturn()
  const stale = registerSpecStale(cli, spec).orReturn()
  const exportsGate = registerSpecExports(cli, spec).orReturn()
  const mutate = registerSpecMutate(cli, spec).orReturn()

  const plain = new Style(false, false)
  const r = cli.parse(args, 0)
  if (r.kind === PARSE_HELP && r.command === ROOT) {
    // Not an epilog: the command-line reference copies epilogs, and this path is the checkout's.
    console.log(
      `${r.help(plain)}\n\nAgents\n  before using vector, read its rules, traps first:\n  ${vectorAgentsDoc(sourceInstallRoot())}`,
    )
    process.exit(0)
  }
  finish(r, plain, plain)
  if (r.id === VERIFY_ID) return Ok(verify.run(r))
  if (r.id === DIFF_ID) return Ok(diff.run(r))
  if (r.id === PROVE_ID) return Ok(prove.run(r))
  if (r.id === SPEC_EXTRACT_ID) return Ok(extract.run(r))
  if (r.id === SPEC_CHECK_ID) return Ok(check.run(r))
  if (r.id === SPEC_EMIT_ID) return Ok(emit.run(r))
  if (r.id === SPEC_RUN_ID) return Ok(run.run(r))
  if (r.id === SPEC_FROZEN_ID) return Ok(frozen.run(r))
  if (r.id === SPEC_STALE_ID) return Ok(stale.run(r))
  if (r.id === SPEC_EXPORTS_ID) return Ok(exportsGate.run(r))
  if (r.id === SPEC_MUTATE_ID) return Ok(mutate.run(r))
  console.error(r.help(plain))
  return Ok(EXIT_USAGE)
}

/**
 * Proves a program meets its spec plan, as `vector verify --json` does, from
 * the two documents' text rather than their files.
 *
 * @param specText the spec plan, as JSON text
 * @param programText the program, as JSON text
 * @returns `Ok` with the outcome `vector verify --json` prints (its `status`
 *   is PROVEN, REFUTED, UNKNOWN, INVALID or ERROR), or `Err` when either text
 *   is not JSON
 */
export const vectorVerifyJson = (specText: string, programText: string): Result<string, string> => {
  const specDoc = newJsonDocument()
  const specRoot = parseJson(specDoc, specText, "spec plan").orReturn()
  const programDoc = newJsonDocument()
  const programRoot = parseJson(programDoc, programText, "program").orReturn()
  const outcome = verifySpecAndProgram(specDoc, specRoot, programDoc, programRoot, "verify")
  return Ok(outJsonRender(verifyOutcomeJson(outcome)))
}

/**
 * Proves two versions of a program equivalent, or shows where they differ,
 * as `vector diff --json` does, from the two documents' text.
 *
 * @param oldText the program before, as JSON text
 * @param newText the program after, as JSON text
 * @returns `Ok` with the outcome `vector diff --json` prints (its `status` is
 *   EQUIVALENT, DIFFERENT, UNDECIDED, INVALID or ERROR), or `Err` when
 *   either text is not JSON
 */
export const vectorDiffJson = (oldText: string, newText: string): Result<string, string> => {
  const oldDoc = newJsonDocument()
  const oldRoot = parseJson(oldDoc, oldText, "old program").orReturn()
  const newDoc = newJsonDocument()
  const newRoot = parseJson(newDoc, newText, "new program").orReturn()
  return Ok(outJsonRender(diffOutcomeJson(diffPrograms(oldDoc, oldRoot, newDoc, newRoot))))
}
