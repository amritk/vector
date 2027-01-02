/**
 * `--lang` and `--harness` as the emitter reads them, and the comment text
 * every language's test shares: its header, and a clause's requirements.
 */

import { Suite } from "nish/testing"
import { contractLoadFile } from "../../../src/spec/contract/contract"
import { vocabRemoved } from "../../../src/spec/contract/vocab"
import { EmitOptions, emitClauseLines, emitHeaderLines } from "../../../src/spec/emit/emit"
import {
  EmitTarget,
  emitTargetExt,
  emitTargetFlags,
  emitTargetHarnesses,
  emitTargetLanguages,
  emitTargetParse,
} from "../../../src/spec/emit/target"

/** The message `--lang <lang> --harness <harness>` is refused with, "" when it is taken. */
const targetRefusal = (lang: string, harness: string | null): string => {
  const r = emitTargetParse(lang, harness)
  return r.isErr() ? r.error : ""
}

/** What the two flags accept, their defaults, and the flags that rebuild them. */
const targetFlags = (t: Suite): void => {
  t.eqStr("the languages, nish first", emitTargetLanguages().join(","), "nish,rust")
  t.eqStr("rust's harnesses", emitTargetHarnesses("rust").join(","), "standalone,cargo")
  t.eqStr("a language with no emitter has none", `${emitTargetHarnesses("cobol").length}`, "0")
  const d = emitTargetParse(null, null).expect("defaults")
  t.eqStr("the defaults", `${d.lang} ${d.harness}`, "nish standalone")
  t.eqStr("rust's default harness", emitTargetParse("rust", null).expect("rust").harness, "standalone")
  t.eqStr(
    "a language vector names but has no emitter for",
    targetRefusal("zig", null),
    "--lang zig: vector has no emitter for zig yet (it has: nish, rust)",
  )
  t.eqStr("not a language", targetRefusal("cobol", null), "--lang cobol: not a language (vector emits: nish, rust)")
  t.eqStr(
    "a harness the language has not",
    targetRefusal("nish", "cargo"),
    "--harness cargo: nish tests run standalone",
  )
  t.eqStr("defaults rebuild with no flags", emitTargetFlags(new EmitTarget("nish", "standalone")), "")
  t.eqStr("a language is a flag", emitTargetFlags(new EmitTarget("rust", "standalone")), " --lang rust")
  t.eqStr("so is a harness", emitTargetFlags(new EmitTarget("rust", "cargo")), " --lang rust --harness cargo")
  t.eqStr("the extensions", `${emitTargetExt("nish")} ${emitTargetExt("rust")}`, ".ts .rs")
}

/** The languages that were removed, and the neighbours that were not. */
const targetRemoved = (t: Suite): void => {
  for (const lang of ["python", "go", "java", "typescript"]) {
    const want = `--lang ${lang}: vector no longer supports ${lang}; it was removed (vector emits: nish, rust)`
    t.eqStr(`${lang} was removed`, vocabRemoved(lang) ?? "", want)
    t.eqStr(`${lang} is refused whatever the harness`, targetRefusal(lang, "nextest"), want)
  }
  for (const lang of ["nish", "rust", "zig", "cobol", "Python", ""]) {
    t.ok(`"${lang}" was not removed`, vocabRemoved(lang) === null)
  }
}

/** The pieces every language's test shares. */
const targetShared = (t: Suite): void => {
  const c = contractLoadFile("tests/spec/emit/fixtures/forms.json").expect("load")
  const opts = new EmitOptions("cd")
  const plain = emitHeaderLines(c, opts)
  t.ok("no command, no regenerate line", plain[1].endsWith("change the contract and regenerate."))
  opts.regenerate = "vector spec emit x.json --lang rust -o x.rs"
  const header = emitHeaderLines(c, opts)
  t.eqStr("the header names how to regenerate", header[2], "  vector spec emit x.json --lang rust -o x.rs.")
  t.eqStr("and ends with the sha256", header[header.length - 1], "vector-contract-sha256: cd")
  const lines = emitClauseLines(c, c.clauses[0])
  t.eqStr("a clause opens with its title", lines[0], c.clauses[0].title)
  t.eqStr("then a blank line before each requirement", lines[1], "")
}

export const main = (): i32 => {
  const t = new Suite("spec/emit target")
  targetFlags(t)
  targetRemoved(t)
  targetShared(t)
  return t.done()
}
