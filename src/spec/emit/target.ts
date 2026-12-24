/**
 * `spec/emit/target` — what a test is emitted for: a language, the harness
 * that runs it in that language, and whether its slow vectors run.
 *
 * Every emitted test is a standalone program that `vector spec run` executes
 * and judges by its transcript. A harness other than `standalone` adds the
 * hooks a language's test framework discovers (pytest's `test_*` functions, cargo's `#[test]` functions,
 * `go test`'s `Test*` functions, node:test's `test()` calls, JUnit 5's `@Test` methods),
 * so the same file also runs under that framework.
 */

import { capacityIn, capacityParse } from "../contract/capacity"
import { Clause, ClauseKind, FnSig, LitKind, OutBuffer, typesIsWindow } from "../contract/types"
import { typeCallsIn } from "../contract/typing"
import { vocabLanguages } from "../contract/vocab"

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
export const emitTargetLanguages = (): string[] => ["nish", "python", "rust", "go", "typescript", "java"]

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
  if (lang === "java") {
    return ["standalone", "junit"]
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
 * @returns `.ts` for nish and typescript, `.py` for python, `.rs` for rust, `.go` for go, `.java` for java
 */
export const emitTargetExt = (lang: string): string => {
  if (lang === "python") {
    return ".py"
  }
  if (lang === "go") {
    return ".go"
  }
  if (lang === "java") {
    return ".java"
  }
  return lang === "rust" ? ".rs" : ".ts"
}

/**
 * Why a function cannot be tested in a language whose emitter has no classes
 * yet: it takes one built from plain values, or returns one read back through
 * a projection. Only the Nish emitter expands either.
 *
 * @param f the function
 * @param language the language's name, as a message spells it (`Rust`)
 * @returns the refusal, naming the first class argument or else the result,
 *   or null when there is neither
 */
export const emitTargetClassRefusal = (f: FnSig, language: string): string | null => {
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
 * A call's arguments, each window's wrapped: it goes through the test's
 * `_window`, which copies it between guard bytes. Most languages take a view of
 * the copy alone; Java takes `(buf, off, len)`, so `close` adds the offset and
 * the length there. The Nish emitter wraps the whole function instead.
 *
 * @param f the function called
 * @param args its arguments' text, one per parameter
 * @param open what goes before a window's text (`_window(`)
 * @param close what goes after it (`)`)
 * @returns the arguments, a window's wrapped
 */
export const emitTargetWindowArgs = (f: FnSig, args: string[], open: string, close: string): string[] => {
  const out: string[] = []
  const params = f.params
  for (let i = 0; i < args.length; i++) {
    const isWindow = i < params.length && typesIsWindow(params[i])
    out.push(isWindow ? `${open}${args[i]}${close}` : args[i])
  }
  return out
}

/**
 * The contract functions a clause's check calls: a vector's own and each one a
 * computed argument calls, or every call in a property's assertion.
 *
 * @param k the clause
 * @returns their contract names, repeated as they are called
 */
export const emitTargetCalled = (k: Clause): string[] => {
  const assert = k.assert
  if (k.kind !== ClauseKind.Vector) {
    return assert === null ? [] : typeCallsIn(assert)
  }
  const out: string[] = [k.call]
  for (const a of k.args) {
    if (a.kind === LitKind.Call) {
      out.push(a.text)
    }
  }
  return out
}

/**
 * The functions some clause calls that write into `(out, at)`, each once: the
 * test wraps each in an `_out_<name>` that hands it a guarded buffer.
 *
 * @param functions the contract's functions
 * @param clauses the clauses to look in
 * @returns those functions, in the contract's order
 */
export const emitTargetOutFns = (functions: FnSig[], clauses: Clause[]): FnSig[] => {
  const called: string[] = []
  for (const k of clauses) {
    for (const n of emitTargetCalled(k)) {
      called.push(n)
    }
  }
  return functions.filter((f: FnSig): boolean => f.out !== null && called.indexOf(f.name) >= 0)
}

/**
 * The arguments an out function is called with inside its wrapper: the
 * wrapper's own, with `out` and `at` where the function takes them.
 *
 * @param out where the buffer goes and how much it holds
 * @param args the other arguments, one per contract parameter
 * @returns the real call's arguments
 */
export const emitTargetOutArgs = (out: OutBuffer, args: string[]): string[] => {
  const all: string[] = []
  for (const a of args) {
    if (all.length === out.at) {
      all.push("out")
      all.push("at")
    }
    all.push(a)
  }
  if (all.length === out.at) {
    all.push("out")
    all.push("at")
  }
  return all
}

/**
 * An out function's capacity in a language's own spelling.
 *
 * @param f the function, for the message
 * @param capacity the capacity as the contract has it
 * @param len a `bytes` parameter's length as a double, given its name
 * @param num a whole number as a double, given its digits
 * @param errors where a capacity that cannot be read is said
 * @returns the expression, or "" once the error is recorded
 */
export const emitTargetCapacity = (
  f: FnSig,
  capacity: string,
  len: (name: string) => string,
  num: (text: string) => string,
  errors: string[],
): string => {
  const cap = capacityParse(capacity)
  if (cap.isErr()) {
    errors.push(`${f.name}: its capacity \`${capacity}\` ${cap.error}`)
    return ""
  }
  return capacityIn(cap.value, len, num)
}

/**
 * An argument or parameter list with one put before the rest.
 *
 * @param first the entry to put first
 * @param rest the others, in order
 * @returns the list, separated by commas
 */
export const emitTargetFirst = (first: string, rest: string[]): string => {
  const all: string[] = [first]
  for (const r of rest) {
    all.push(r)
  }
  return all.join(", ")
}
