/**
 * `spec/pr/mutatelang` — the languages `spec mutate` runs in, and how it
 * builds and runs a Rust test: nish's steps are mutaterun's own. Both keep the
 * same two steps: a build that writes the marker `mutant.bin`, the test's
 * binary, when the mutant compiles, then the run that judges it.
 */

import { split, splitLines } from "nish/text"
import { joinPath } from "../../core/fs"
import { vocabRemoved } from "../contract/vocab"
import { runRustc } from "../run/command"

/**
 * The languages `spec mutate` runs in.
 *
 * @returns their ids, as `--lang` takes them
 */
export const mutatelangSupported = (): string[] => ["nish", "rust"]

/**
 * Reads a `--lang` value.
 *
 * @param lang the flag's value, or null when it was not given
 * @returns the language, nish by default, or `Err` naming one that was removed or never supported
 */
export const mutatelangParse = (lang: string | null): Result<string, string> => {
  const id = lang ?? "nish"
  const removed = vocabRemoved(id)
  if (removed !== null) {
    return Err(removed)
  }
  const known = mutatelangSupported()
  return known.indexOf(id) >= 0 ? Ok(id) : Err(`--lang ${id} is not supported: use ${known.join(", ")}`)
}

/**
 * The argv of a Rust slot's build: it exits 0 having written `mutant.bin`
 * when the module compiles.
 *
 * @param dir the slot's directory
 * @param test the test, in the slot's copy of its repository
 * @returns the argv
 */
export const mutatelangBuildArgv = (dir: string, test: string): string[] => [
  runRustc(),
  "--edition",
  "2021",
  "--crate-name",
  "vector_test",
  "-C",
  "overflow-checks=on",
  "--error-format=short",
  "-o",
  joinPath(dir, "mutant.bin"),
  test,
]

/** Whether `line` starts with `<path>.rs:<digits>:`, as a compiler locates an error. */
const mutatelangLocated = (line: string): boolean => {
  const parts = split(line, ":")
  if (parts.length < 3 || !parts[0].endsWith(".rs") || parts[1].length === 0) {
    return false
  }
  const digits = parts[1]
  for (let i = 0; i < digits.length; i++) {
    const c = digits.charCodeAt(i)
    if (c < 0x30 || c > 0x39) {
      return false
    }
  }
  return true
}

/**
 * Whether a failed Rust build is rustc refusing the module, not the tool
 * failing: an error located in a source file. A crash, a kill, a linker that
 * is missing or a full disk locates none.
 *
 * @param status the build's exit status
 * @param log what it printed
 * @returns true when the mutant is stillborn
 */
export const mutatelangRefused = (status: i32, log: string): boolean => {
  if (status !== 1) {
    return false
  }
  let located = false
  for (const line of splitLines(log)) {
    if (line.startsWith("error: linking") || line.startsWith("error: internal compiler error")) {
      return false
    }
    located = located || (line.indexOf(": error") > 0 && mutatelangLocated(line))
  }
  return located
}
