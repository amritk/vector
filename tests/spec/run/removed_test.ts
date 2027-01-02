/**
 * `--lang` in the four commands that take it: a language vector once had is
 * refused by name and told apart from one it never had, and nish and Rust pass.
 * Each row runs dist/vector and asserts its exit status and message.
 */

import { Suite } from "nish/testing"
import { realpathOrNull } from "../../../src/core/fs"
import { ProcessResult, runProcess } from "../../../src/core/process"

/** What `spec <command>` answers to `--lang <lang>`, beside what it always needs. */
const removedRun = (vector: string, command: string, lang: string): Result<ProcessResult, string> => {
  const argv = [vector, "spec", command, "contracts/vector-core-hex.json", "--lang", lang]
  if (command === "emit") {
    argv.push("-o")
    argv.push(`dist/removed-${lang}.txt`)
  }
  if (command === "exports" || command === "mutate") {
    argv.push("--base")
    argv.push("no-such-commit")
  }
  return runProcess(argv, "", 100000)
}

/** The exit status and how the output starts once `spec <command>` took a language vector has: what it asks for next. */
const removedPast = (command: string, lang: string): string => {
  const gate = command === "exports" || command === "mutate"
  if (lang === "nish") {
    return gate
      ? `2 | vector: spec ${command}: --nish-root <dir> is required`
      : "1 | vector: contracts/vector-core-hex.json: vector/core/hex is not a nish/ module"
  }
  if (gate) {
    return `2 | vector: spec ${command}: contracts/vector-core-hex.json: no --package <name>=<dir> says where the rust module`
  }
  return command === "emit" ? "0 | wrote dist/removed-rust.txt" : "1 | ERROR: vector-core-hex (exit 1)"
}

/** Checks one command: each removed language, then its neighbours. */
const removedCommand = (t: Suite, vector: string, command: string): Result<boolean, string> => {
  for (const lang of ["python", "go", "java", "typescript"]) {
    const r = removedRun(vector, command, lang).orReturn()
    t.eqStr(
      `spec ${command} --lang ${lang}`,
      `${r.status} | ${r.stdout} | ${r.stderr}`,
      `2 |  | vector: spec ${command}: --lang ${lang}: vector no longer supports ${lang}; it was removed (vector emits: nish, rust)\n`,
    )
  }
  for (const lang of ["zig", "cobol"]) {
    const r = removedRun(vector, command, lang).orReturn()
    t.eqI32(`spec ${command} --lang ${lang} is refused`, r.status, 2)
    t.ok(`spec ${command} names ${lang}`, r.stderr.startsWith(`vector: spec ${command}: --lang ${lang}`))
    t.ok(`spec ${command} never had ${lang}`, r.stderr.indexOf("removed") < 0)
  }
  for (const lang of ["nish", "rust"]) {
    const r = removedRun(vector, command, lang).orReturn()
    const want = removedPast(command, lang)
    const got = `${r.status} | ${r.stdout}${r.stderr}`
    t.ok(`spec ${command} takes ${lang}: ${want}: ${got}`, got.startsWith(want))
  }
  return Ok(true)
}

/** Runs every command's rows. */
const removedAll = (t: Suite): Result<boolean, string> => {
  const vector = realpathOrNull("dist/vector")
  if (vector === null) {
    return Err("no dist/vector: run npm run build from the repository's top")
  }
  for (const command of ["emit", "run", "exports", "mutate"]) {
    removedCommand(t, vector, command).orReturn()
  }
  return Ok(true)
}

/** Checks the refusal of each removed language. */
export const main = (): i32 => {
  const t = new Suite("spec --lang removed")
  const r = removedAll(t)
  t.ok(r.isOk() ? "every row ran" : r.error, r.isOk())
  return t.done()
}
