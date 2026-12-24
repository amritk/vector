/**
 * `spec/emit/target` — what a test is emitted for: a language, the harness
 * that runs it in that language, and whether its slow vectors run.
 *
 * Every emitted test is a standalone program that `vector spec run` executes
 * and judges by its transcript. A harness other than `standalone` adds the
 * hooks a language's test framework discovers (pytest's `test_*` functions, cargo's `#[test]` functions,
 * `go test`'s `Test*` functions, node:test's `test()` calls),
 * so the same file also runs under that framework.
 */

import { Contract, FnSig, typesIsWindow } from "../contract/types"
import { vocabBaseOf, vocabIsWordType, vocabLanguages } from "../contract/vocab"

/** A test's language and harness, and whether its slow vectors run. */
export class EmitTarget {
  /** The language's vocabulary id: `nish` or one of `vocabLanguages`. */
  lang: string
  /** `standalone`, or the test framework the file also plugs into. */
  harness: string
  /** Whether an iterated vector marked slow runs (`--slow`); when false it is emitted skipped. */
  slow: boolean

  /**
   * Pairs a language with a harness.
   *
   * @param lang the language id
   * @param harness the harness
   */
  constructor(lang: string, harness: string) {
    this.lang = lang
    this.harness = harness
    this.slow = false
  }
}

/**
 * The languages vector emits tests for, `nish` first: the default.
 *
 * @returns the language ids
 */
export const emitTargetLanguages = (): string[] => ["nish", "python", "rust", "go", "typescript"]

/**
 * The harnesses a language's test can plug into, `standalone` first: the
 * default.
 *
 * @param lang a language id
 * @returns its harnesses; empty when vector emits no tests for it
 */
export const emitTargetHarnesses = (lang: string): string[] => {
  if (lang === "nish") {
    return ["standalone"]
  }
  if (lang === "python") {
    return ["standalone", "pytest"]
  }
  if (lang === "rust") {
    return ["standalone", "cargo"]
  }
  if (lang === "go") {
    return ["standalone", "gotest"]
  }
  if (lang === "typescript") {
    return ["standalone", "node"]
  }
  return []
}

/**
 * Reads `--lang` and `--harness`. Each defaults to the first its list names:
 * nish, and standalone.
 *
 * @param lang the `--lang` flag, or null
 * @param harness the `--harness` flag, or null
 * @returns the target, or why it is not one vector emits
 */
export const emitTargetParse = (lang: string | null, harness: string | null): Result<EmitTarget, string> => {
  const l = lang ?? "nish"
  const harnesses = emitTargetHarnesses(l)
  if (harnesses.length > 0) {
    const h = harness ?? harnesses[0]
    if (harnesses.indexOf(h) < 0) {
      return Err(`--harness ${h}: ${l} tests run ${harnesses.join(" or ")}`)
    }
    return Ok(new EmitTarget(l, h))
  }
  if (vocabLanguages().indexOf(l) >= 0) {
    return Err(`--lang ${l}: vector has no emitter for ${l} yet (it has: ${emitTargetLanguages().join(", ")})`)
  }
  return Err(`--lang ${l}: not a language (vector emits: ${emitTargetLanguages().join(", ")})`)
}

/**
 * The `--lang`, `--harness` and `--slow` flags that rebuild a target, for a
 * regenerate command: only those that differ from their default.
 *
 * @param t the target
 * @returns ` --lang <id>`, ` --harness <h>` and ` --slow` as needed; empty for the defaults
 */
export const emitTargetFlags = (t: EmitTarget): string => {
  const lang = t.lang === "nish" ? "" : ` --lang ${t.lang}`
  // A target from emitTargetParse names a language with a harness, so the
  // list is empty only for one built by hand, whose harness is no default.
  const harnesses = emitTargetHarnesses(t.lang)
  const isDefault = harnesses.length > 0 && t.harness === harnesses[0]
  const harness = isDefault ? "" : ` --harness ${t.harness}`
  return `${lang}${harness}${t.slow ? " --slow" : ""}`
}

/**
 * The extension of a module's source file, and of the test, in a language.
 *
 * @param lang a language id
 * @returns `.ts` for nish and typescript, `.py` for python, `.rs` for rust, `.go` for go
 */
export const emitTargetExt = (lang: string): string => {
  if (lang === "python") {
    return ".py"
  }
  if (lang === "go") {
    return ".go"
  }
  return lang === "rust" ? ".rs" : ".ts"
}

/**
 * Why a function cannot be tested in a language whose emitter has no word
 * arrays yet: it takes or returns one. Only the Nish emitter holds them.
 *
 * @param f the function
 * @param language the language's name, as a message spells it (`Rust`)
 * @returns the refusal, or null when no parameter or result is a word array
 */
export const emitTargetWordsRefusal = (f: FnSig, language: string): string | null => {
  const types: string[] = [vocabBaseOf(f.returns)]
  for (const p of f.params) {
    types.push(vocabBaseOf(p.type))
  }
  for (const t of types) {
    if (vocabIsWordType(t)) {
      return `${f.name}: word arrays (${t}) are not emitted for ${language} yet; emit the Nish test`
    }
  }
  return null
}

/** Why a function that takes or returns a class is not tested in `language`. */
const emitTargetClassRefusal = (f: FnSig, language: string): string | null => {
  const tail = `which is not emitted for ${language} yet; emit the Nish test`
  for (const o of f.objects ?? []) {
    const by = o.make === "new" ? `new ${o.className}` : o.make
    return `${f.name}: ${o.name} is a ${o.className} built by ${by}, ${tail}`
  }
  const p = f.project
  if (p !== null) {
    return `${f.name}: its result is a ${p.className} read back by ${p.call}, ${tail}`
  }
  return null
}

/**
 * Why a function cannot be tested in a language whose emitter has no windows
 * yet: a parameter is a window, which the real function takes as
 * `(buf, off, len)`, or it takes a class built from plain values or returns
 * one read back through a projection. Only the Nish emitter expands either.
 *
 * @param f the function
 * @param language the language's name, as a message spells it (`Rust`)
 * @returns the refusal, naming the first class argument or result or else
 *   every window, or null when there is neither
 */
export const emitTargetWindowRefusal = (f: FnSig, language: string): string | null => {
  const obj = emitTargetClassRefusal(f, language)
  if (obj !== null) {
    return obj
  }
  const names: string[] = []
  for (const p of f.params) {
    if (typesIsWindow(p)) {
      names.push(p.name)
    }
  }
  if (names.length === 0) {
    return null
  }
  const what = names.length === 1 ? `${names[0]} is a window` : `${names.join(", ")} are windows`
  return `${f.name}: ${what} (buf, off, len), which is not emitted for ${language} yet; emit the Nish test`
}

/**
 * Why a function cannot be tested in a language whose emitter has no out
 * buffers yet: the function writes its result into `(out, at)` and returns
 * where it stopped. Only the Nish emitter guards one.
 *
 * @param f the function
 * @param language the language's name, as a message spells it (`Rust`)
 * @returns the refusal, or null when the function has no out buffer
 */
export const emitTargetOutRefusal = (f: FnSig, language: string): string | null =>
  f.out === null
    ? null
    : `${f.name}: its result is an out buffer (out, at) -> end, which is not emitted for ${language} yet; emit the Nish test`

/**
 * Why a contract's sequences cannot be tested in a language whose emitter
 * builds no object yet: each class is one its sequences construct and then
 * call step by step. Only the Nish emitter does.
 *
 * @param c the contract
 * @param language the language's name, as a message spells it (`Rust`)
 * @returns one refusal per class; empty when the contract has none
 */
export const emitTargetSequenceRefusals = (c: Contract, language: string): string[] => {
  const out: string[] = []
  for (const x of c.classes ?? []) {
    const n = x.make.name
    out.push(
      `${n}: a sequence builds it by new ${n} and calls it step by step, which is not emitted for ${language} yet; emit the Nish test`,
    )
  }
  return out
}
