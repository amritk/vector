/**
 * `spec/contract/shape` — the checks on a contract's values once its structure
 * has been read: the patterns ids, sections, modules and literals are written
 * in, the enums, the bounds of property variables, the source declarations
 * and the references to them, and the free text copied into the generated
 * test. Every error is reported, each at its path.
 */

import { trim } from "nish/text"
import { capacityNames, capacityParse, capacityShow } from "./capacity"
import {
  charsFirstControl,
  charsHasLetter,
  charsIsAbs,
  charsIsF64Text,
  charsIsId,
  charsIsIdent,
  charsIsLowerHex,
  charsIsModule,
  charsIsSection,
  charsIsStringText,
  charsIsUtf8Text,
  charsIsWordList,
  charsTestVector,
} from "./chars"
import { contractF64Bits, contractF64FromBits, contractF64IsNaN, contractF64Overflows, contractF64Parse } from "./f64"
import {
  LITERALS_MAX_REPEAT,
  LITERALS_PRINTABLE,
  LITERALS_REPEAT_SIZE,
  literalsByteLength,
  literalsPrintable,
} from "./literals"
import {
  AllowedSurvivor,
  Citation,
  ClassSig,
  Clause,
  ClauseKind,
  Contract,
  Exclusion,
  Expr,
  ExprKind,
  FnSig,
  ForallVar,
  Iterate,
  Literal,
  LitKind,
  NameOverride,
  ObjectArg,
  OutBuffer,
  OutOfScope,
  Projection,
  SourceDecl,
  Tail,
  Tolerance,
  Truncate,
  TYPES_VOID,
  typesCallCount,
  typesClass,
  typesIsWords,
  typesMethod,
  typesWordsKey,
  VectorSourceKind,
} from "./types"
import { typeCallsIn, typeOfLiteral } from "./typing"
import {
  vocabCompareDecimal,
  vocabFitsInt,
  vocabHas,
  vocabIntMax,
  vocabIntMin,
  vocabIsIntType,
  vocabLevels,
  vocabOps,
  vocabSigTypes,
  vocabWordDigits,
} from "./vocab"

/** The longest bytes or string value a property variable may range over. */
export const SHAPE_MAX_LEN: i32 = 4096

/**
 * The names the generated test declares itself: its helpers, its locals and
 * the globals it uses. A contract function may not take one of them.
 *
 * @returns the reserved names
 */
export const shapeTestNames = (): string[] => [
  "hexOf",
  "hexOrNull",
  "unhex",
  "nibble",
  "bytesEq",
  "isNullBytes",
  "concatBytes",
  "sliceBytes",
  "fillBytes",
  "flipBit",
  "bitwiseBytes",
  "remI32",
  "remI64",
  "remU8",
  "remU16",
  "remU32",
  "remU64",
  "eqF64Bits",
  "nearUlpsF64",
  "isNearUlps",
  "intBytes",
  "bytesInt",
  "strEq",
  "isNullStr",
  "strOrNull",
  "shiftCase",
  "utf8Bytes",
  "asciiOrNull",
  "charAtStr",
  "copyBytes",
  "Unwrap",
  "unwrapStr",
  "main",
  "Suite",
  "Secret",
  "expose",
  "secret",
  "wipe",
  "t",
  "i",
  "u",
  "r",
  "out",
  "holds",
  "why",
  "ran",
  "code",
  "nonce",
  "process",
  "console",
  "toI32",
  "toI64",
  "toU8",
  "toU16",
  "toU32",
  "toU64",
  "toF64",
  "f64ToBits",
  "bitsToF64",
]

/**
 * The prefixes of the names the generated test gives its own functions and
 * values; a contract function may not start with one.
 *
 * @returns the reserved prefixes
 */
export const shapeTestPrefixes = (): string[] => ["plain_", "clause_", "table_", "v_", "a_", "s_", "seq_"]

/**
 * The named character classes a string variable's alphabet may use.
 *
 * @returns the class names, in order
 */
export const shapeAlphabetClasses = (): string[] => [
  "hexdigit",
  "HEXDIGIT",
  "digit",
  "alpha",
  "space",
  "ascii-printable",
]

/** The characters lo..hi, then lo2..hi2 (none when lo2 > hi2). */
const shapeRange = (lo: i32, hi: i32, lo2: i32, hi2: i32): string[] => {
  const out: string[] = []
  // c stops below hi and hi is pushed on its own, so c++ cannot pass it.
  for (let c = lo; c < hi; c++) {
    out.push(String.fromCharCode(c))
  }
  if (lo <= hi) {
    out.push(String.fromCharCode(hi))
  }
  for (let c = lo2; c < hi2; c++) {
    out.push(String.fromCharCode(c))
  }
  if (lo2 <= hi2) {
    out.push(String.fromCharCode(hi2))
  }
  return out
}

/**
 * The characters an alphabet entry spells: a class's characters, or the one
 * character it is.
 *
 * @param entry a class name or one character
 * @returns the characters, in order, or null for an unknown class
 */
export const shapeAlphabetChars = (entry: string): string[] | null => {
  if (entry === "hexdigit") {
    return shapeRange(0x30, 0x39, 0x61, 0x66)
  }
  if (entry === "HEXDIGIT") {
    return shapeRange(0x30, 0x39, 0x41, 0x46)
  }
  if (entry === "digit") {
    return shapeRange(0x30, 0x39, 1, 0)
  }
  if (entry === "alpha") {
    return shapeRange(0x41, 0x5a, 0x61, 0x7a)
  }
  if (entry === "space") {
    return [" ", "\t", "\n", "\r"]
  }
  if (entry === "ascii-printable") {
    return shapeRange(0x20, 0x7e, 1, 0)
  }
  if (entry.length === 1 && charsIsStringText(entry)) {
    return [entry]
  }
  return null
}

/**
 * The file a nish module lives in, from the nish root: `nish/crypto/hkdf` is
 * `std/crypto/hkdf.ts`.
 *
 * @param module a module path
 * @returns its file, or null for a module outside nish
 */
export const shapeNishModuleFile = (module: string): string | null => {
  if (!module.startsWith("nish/")) {
    return null
  }
  const rest = module.substring(5, module.length)
  if (rest.length === 0 || !shapeIsRepoPath(rest)) {
    return null
  }
  return `std/${rest}.ts`
}

const SHAPE_OVERFLOW: string =
  "is past binary64's largest finite value and rounds to an infinity (IEEE 754-2019 §7.4); write Infinity or -Infinity if that is meant"
const SHAPE_F64_TEXT: string = "decimal text (RFC 8259 §6 number syntax), NaN, Infinity or -Infinity"

class ShapeContext {
  c: Contract
  errors: string[]
  ids: string[]
  constructor(c: Contract) {
    this.c = c
    this.errors = []
    this.ids = []
  }
}

const shapeFail = (s: ShapeContext, at: string, message: string): void => {
  s.errors.push(`${at}: ${message}`)
}

/** Free text: non-empty, and one line without control characters. */
const shapeText = (s: ShapeContext, v: string, at: string): void => {
  if (trim(v) === "") {
    shapeFail(s, at, "a non-empty string")
    return
  }
  const ch = charsFirstControl(v)
  if (ch !== null) {
    shapeFail(
      s,
      at,
      `one line of text, without control characters (found ${ch}); it is copied into comments in the generated test`,
    )
  }
}

const shapeSection = (s: ShapeContext, v: string, at: string): void => {
  if (!charsIsSection(v)) {
    shapeFail(s, at, "a section number")
  }
}

const shapeModule = (s: ShapeContext, v: string, at: string): void => {
  if (!charsIsModule(v)) {
    shapeFail(
      s,
      at,
      "a module path <root>/<segment>/…, each segment [a-z][a-z0-9_]*(-[a-z0-9][a-z0-9_]*)*, words joined by single - (RFC 3986 §3.3)",
    )
  }
}

const shapeOverrides = (s: ShapeContext, v: NameOverride[] | null, at: string): void => {
  if (v === null) {
    return
  }
  for (const o of v) {
    if (o.value === "") {
      shapeFail(s, `${at}.${o.language}`, "a non-empty string")
    }
  }
}

/** A reference to a declared source; null means the main source. */
const shapeSourceRef = (s: ShapeContext, v: string | null, at: string): void => {
  if (v === null) {
    return
  }
  const id: string = v
  if (!vocabHas(s.ids, id)) {
    const declared = s.ids.length > 0 ? s.ids.join(", ") : "none declared"
    shapeFail(s, at, `"${id}" is not an id from contract.sources (${declared})`)
  }
}

/** A literal; `part` when it is a concat's part, the one place a format constant may stand. */
const shapeLiteral = (s: ShapeContext, lit: Literal, at: string, part: boolean): void => {
  const format = lit.format
  const cited = lit.formatCite
  if (format !== null && cited !== null) {
    shapeFail(s, `${at}.formatCite`, "a format constant has a reason or a citation, not both")
  } else if (format !== null) {
    shapeFormat(s, lit, format, `${at}.format`, part)
  } else if (cited !== null) {
    shapeFormatCite(s, lit, cited, `${at}.formatCite`, part)
  }
  const label = lit.label
  if (label !== null && !charsHasLetter(label)) {
    shapeFail(s, `${at}.label`, "the name the RFC prints the value under, with a letter")
  }
  const unchecked = lit.unchecked
  if (unchecked !== null && trim(unchecked) === "") {
    shapeFail(s, `${at}.unchecked`, "a non-empty reason")
  }
  if (lit.kind === LitKind.Hex) {
    if (!charsIsLowerHex(lit.text, -1)) {
      shapeFail(s, `${at}.hex`, "lowercase hex with an even number of digits")
    } else if (lit.repeat > 1 && literalsByteLength(lit) > toI64(LITERALS_MAX_REPEAT)) {
      shapeFail(s, `${at}.repeat`, LITERALS_REPEAT_SIZE)
    }
  } else if (lit.kind === LitKind.Str) {
    if (!charsIsUtf8Text(lit.text)) {
      shapeFail(s, `${at}.str`, "a string of Unicode scalar values (an unpaired surrogate is none)")
    }
  } else if (lit.kind === LitKind.F64) {
    shapeF64Literal(s, lit, at)
  } else if (lit.kind === LitKind.Call) {
    if (!charsIsIdent(lit.text)) {
      shapeFail(s, `${at}.call`, "a function name")
    }
    for (let i = 0; i < lit.parts.length; i++) {
      shapeLiteral(s, lit.parts[i], `${at}.args[${i}]`, false)
    }
  } else if (lit.kind === LitKind.Concat) {
    const parts = lit.parts
    let formats = 0
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i]
      shapeLiteral(s, part, `${at}.concat[${i}]`, true)
      // formats counts parts before i, so it is at most i.
      if ((part.format !== null || part.formatCite !== null) && formats <= i) {
        formats = formats + 1
      }
    }
    if (formats > 1) {
      shapeFail(s, at, "at most one format part: a concat's other parts are printed in the RFC")
    } else if (formats === 1 && lit.parts.length < 2) {
      shapeFail(s, at, "a format part needs another part, printed in the RFC, beside it")
    }
  } else if (typesIsWords(lit.kind)) {
    const key = typesWordsKey(lit.kind)
    const digits = vocabWordDigits(key)
    if (!charsIsWordList(lit.words, digits)) {
      shapeFail(s, `${at}.${key}`, `words of ${digits} lowercase hex digits, with 0x on every word or on none`)
    }
  }
}

/** A format constant: a hex concat part the RFC does not print, taken on its reason. */
const shapeFormat = (s: ShapeContext, lit: Literal, format: string, fat: string, part: boolean): void => {
  if (trim(format) === "") {
    shapeFail(s, fat, "a non-empty reason")
  } else {
    shapeFormatPlace(s, lit, fat, part)
  }
}

/** A format constant that cites the section printing it: one whole section, of a declared source. */
const shapeFormatCite = (s: ShapeContext, lit: Literal, cite: Citation, fat: string, part: boolean): void => {
  shapeSourceRef(s, cite.source, `${fat}.source`)
  shapeSection(s, cite.section, `${fat}.section`)
  if (cite.testCase !== null) {
    shapeFail(s, `${fat}.case`, "a format constant cites a whole section, not one test case")
  } else {
    shapeFormatPlace(s, lit, fat, part)
  }
}

/** Where a format constant may stand: a bare hex part of a concat. */
const shapeFormatPlace = (s: ShapeContext, lit: Literal, fat: string, part: boolean): void => {
  // read takes a format only on a hex literal, so the place is all to check.
  if (!part) {
    shapeFail(s, fat, "a format constant is a hex part of a concat")
  } else if (lit.label !== null || lit.unchecked !== null) {
    shapeFail(s, fat, "a format constant has no label and is not unchecked: it is taken on its reason or its citation")
  } else if (lit.repeat >= 0) {
    shapeFail(s, fat, "a format constant is its hex, not a repeated run")
  }
}

const shapeF64Literal = (s: ShapeContext, lit: Literal, at: string): void => {
  const text = lit.text
  if (!charsIsF64Text(text)) {
    shapeFail(s, `${at}.f64`, SHAPE_F64_TEXT)
    return
  }
  if (contractF64Overflows(text)) {
    shapeFail(s, `${at}.f64`, `"${text}" ${SHAPE_OVERFLOW}`)
    return
  }
  const bitsOrNull = lit.bits
  if (bitsOrNull === null) {
    return
  }
  const bits: string = bitsOrNull
  if (!charsIsLowerHex(bits, 16)) {
    shapeFail(s, `${at}.bits`, "the binary64 encoding as 16 lowercase hex digits (IEEE 754-2019 §3.4)")
    return
  }
  const x = contractF64Parse(text)
  if (contractF64IsNaN(x)) {
    const decoded = contractF64FromBits(bits)
    if (decoded.isErr() || !contractF64IsNaN(decoded.value)) {
      shapeFail(s, `${at}.bits`, `${bits} is not a NaN encoding`)
    }
    return
  }
  const want = contractF64Bits(x)
  if (want !== bits) {
    shapeFail(s, `${at}.bits`, `${text} reads as ${want} (roundTiesToEven, IEEE 754-2019 §5.12.2), not ${bits}`)
  }
}

/**
 * No cited format constant in an expression: the fidelity gate checks a
 * citation against its section only in a vector's args and expect.
 */
const shapeNoFormatCite = (s: ShapeContext, lit: Literal, at: string): void => {
  for (let i = 0; i < lit.parts.length; i++) {
    const part = lit.parts[i]
    const pat = `${at}.concat[${i}]`
    if (part.formatCite !== null) {
      shapeFail(
        s,
        `${pat}.formatCite`,
        "a cited format constant stands in a vector's args or expect, where it is checked",
      )
    } else {
      shapeNoFormatCite(s, part, pat)
    }
  }
}

const shapeExpr = (s: ShapeContext, e: Expr, at: string): void => {
  if (e.kind === ExprKind.Lit) {
    const lit = e.lit
    if (lit !== null) {
      shapeLiteral(s, lit, at, false)
      shapeNoFormatCite(s, lit, at)
    }
    return
  }
  if (e.kind === ExprKind.Var) {
    if (!charsIsIdent(e.name)) {
      shapeFail(s, `${at}.var`, "an identifier")
    }
    return
  }
  if (e.kind === ExprKind.Let) {
    for (let i = 0; i < e.binds.length; i++) {
      const b = e.binds[i]
      const bat = `${at}.let[${i}]`
      if (!charsIsIdent(b.name)) {
        shapeFail(s, `${bat}.name`, "an identifier")
      }
      shapeExpr(s, b.value, `${bat}.value`)
    }
    const body = e.body
    if (body !== null) {
      shapeExpr(s, body, `${at}.in`)
    }
    return
  }
  if (e.kind === ExprKind.Call) {
    if (!charsIsIdent(e.name)) {
      shapeFail(s, `${at}.call`, "an identifier")
    }
  } else if (!vocabHas(vocabOps(), e.name)) {
    shapeFail(s, `${at}.op`, `one of ${vocabOps().join(" ")}`)
  }
  for (let i = 0; i < e.args.length; i++) {
    shapeExpr(s, e.args[i], `${at}.args[${i}]`)
  }
}

/** `source` and `sources`, collecting the declared source ids. */
const shapeSources = (s: ShapeContext): void => {
  const c = s.c
  const src = c.source
  shapeText(s, src.title, "contract.source.title")
  const sha = src.sha256
  if (sha !== null && !charsIsLowerHex(sha, 64)) {
    shapeFail(s, "contract.source.sha256", "64 lowercase hex digits")
  }
  const decls = c.sources
  // `rfc` names the main source; `main` names it among `sources` instead.
  const rfcForm = src.rfc >= 1 || decls === null
  const mainId = rfcForm && src.rfc >= 1 ? `rfc${src.rfc}` : ""
  if (rfcForm) {
    if (mainId === "") {
      shapeFail(s, "contract.source.rfc", "the RFC number")
    }
    if (src.main !== null) {
      shapeFail(s, "contract.source.main", "only with contract.sources")
      if (decls !== null) {
        shapeFail(s, "contract.source.rfc", "with contract.source.main, give the RFC number on its entry there")
      }
    }
  }
  if (decls === null) {
    if (mainId !== "") {
      s.ids.push(mainId)
    }
    return
  }
  if (decls.length === 0) {
    shapeFail(s, "contract.sources", "a non-empty array")
    return
  }
  const ds: SourceDecl[] = decls
  for (let i = 0; i < ds.length; i++) {
    const d = ds[i]
    const at = `sources[${i}]`
    if (!charsIsId(d.id)) {
      shapeFail(s, `${at}.id`, "an id")
    } else if (vocabHas(s.ids, d.id)) {
      shapeFail(s, `${at}.id`, `duplicate source id "${d.id}"`)
    } else {
      s.ids.push(d.id)
    }
    const path = d.path
    if (path !== null) {
      if (path === "") {
        shapeFail(s, `${at}.path`, "a file path")
      } else if (path.startsWith("/")) {
        shapeFail(s, `${at}.path`, `a path relative to the contract, not ${path}`)
      }
    }
    if (d.rfc < 1 && path === null) {
      shapeFail(s, at, `needs "rfc", "path" or both`)
    }
    const file = d.file
    if (file !== null && !shapeIsRepoPath(file)) {
      shapeFail(s, `${at}.file`, "a path inside the repo, with / separators, like rfcs/rfc4648.txt")
    }
    const dsha = d.sha256
    if (dsha !== null && !charsIsLowerHex(dsha, 64)) {
      shapeFail(s, `${at}.sha256`, "64 lowercase hex digits")
    }
    if (d.id === mainId && d.rfc >= 1 && d.rfc !== src.rfc) {
      shapeFail(s, `${at}.rfc`, `${src.rfc}, as contract.source.rfc says`)
    }
  }
  if (mainId !== "") {
    if (!vocabHas(s.ids, mainId)) {
      s.ids.push(mainId)
    }
  } else if (!rfcForm) {
    const main = src.main
    if (main === null || !vocabHas(s.ids, main)) {
      shapeFail(s, "contract.source.main", "the id of the main source in contract.sources")
    }
  }
}

/** A path part that is not empty, `.` or `..`. */
const shapeIsPathPart = (part: string): boolean => part !== "" && part !== "." && part !== ".."

/** A repo-relative path: `/`-separated, no empty, `.` or `..` part, no backslash. */
const shapeIsRepoPath = (p: string): boolean => {
  if (p.indexOf("\\") >= 0) {
    return false
  }
  // Each part ends at a "/" or at the end of `p`.
  let start = 0
  for (let i = 0; i < p.length; i++) {
    if (p.charCodeAt(i) === 0x2f) {
      if (!shapeIsPathPart(p.substring(start, i))) {
        return false
      }
      start = i + 1
    }
  }
  return shapeIsPathPart(p.substring(start, p.length))
}

/** Whether the generated test uses a name itself, so that it cannot import one spelt so. */
const shapeTaken = (name: string): boolean => {
  if (vocabHas(shapeTestNames(), name)) {
    return true
  }
  return shapeTestPrefixes().some((p: string): boolean => name.startsWith(p))
}

const shapeTakenText = (name: string, what: string): string =>
  `"${name}" is a name the generated test uses itself (its helpers and locals, and names starting ${shapeTestPrefixes().join(" ")}), so the test cannot ${what}`

const shapeParams = (s: ShapeContext, f: FnSig, at: string): void => {
  const sig = vocabSigTypes()
  for (let j = 0; j < f.params.length; j++) {
    const p = f.params[j]
    const pat = `${at}.params[${j}]`
    if (!charsIsIdent(p.name)) {
      shapeFail(s, `${pat}.name`, "an identifier")
    }
    shapeOverrides(s, p.names, `${pat}.names`)
    if (!vocabHas(sig, p.type)) {
      shapeFail(s, `${pat}.type`, `one of ${sig.join(" ")}`)
    }
    const form = p.form
    if (form !== null) {
      if (form !== "window") {
        shapeFail(s, `${pat}.form`, `"window", or absent`)
      } else if (p.type !== "bytes") {
        shapeFail(s, `${pat}.form`, `absent: a window is a bytes parameter, not ${p.type}`)
      }
    }
  }
}

/** The classes sequences build: identifiers, plain parameters, and methods returning a plain value or `void`. */
const shapeClasses = (s: ShapeContext): void => {
  const xs: ClassSig[] = s.c.classes ?? []
  if (s.c.classes !== null && xs.length === 0) {
    shapeFail(s, "contract.classes", "a non-empty array, or absent")
  }
  for (let i = 0; i < xs.length; i++) {
    const x = xs[i]
    const at = `classes[${i}]`
    const name = x.make.name
    if (!charsIsIdent(name)) {
      shapeFail(s, `${at}.name`, "a class name")
    } else if (shapeTaken(name)) {
      shapeFail(s, `${at}.name`, shapeTakenText(name, "build such a class"))
    }
    shapePlainParams(s, x.make, at)
    if (x.methods.length === 0) {
      shapeFail(s, `${at}.methods`, "a non-empty array")
    }
    shapeMethods(s, x, at)
  }
}

/** A class's methods: each named, with plain parameters, returning one plain value or nothing. */
const shapeMethods = (s: ShapeContext, x: ClassSig, at: string): void => {
  const sig = vocabSigTypes()
  for (let j = 0; j < x.methods.length; j++) {
    const m = x.methods[j]
    const mat = `${at}.methods[${j}]`
    if (!charsIsIdent(m.name) || m.name === "constructor") {
      shapeFail(s, `${mat}.name`, "a method name")
    }
    shapePlainParams(s, m, mat)
    if (m.returns !== TYPES_VOID && !vocabHas(sig, m.returns)) {
      shapeFail(s, `${mat}.returns`, `void, or one of ${sig.join(" ")}`)
    }
  }
}

/** A constructor's or method's parameters, each one plain value. */
const shapePlainParams = (s: ShapeContext, f: FnSig, at: string): void => {
  shapeParams(s, f, at)
  for (let j = 0; j < f.params.length; j++) {
    if (f.params[j].form !== null) {
      shapeFail(s, `${at}.params[${j}].form`, "absent: a constructor or method takes a parameter as one value")
    }
  }
}

const shapeFunctions = (s: ShapeContext): void => {
  const fns = s.c.functions
  if (fns.length === 0 && s.c.classes === null) {
    shapeFail(s, "contract.functions", "a non-empty array")
  }
  const sig = vocabSigTypes()
  for (let i = 0; i < fns.length; i++) {
    const f = fns[i]
    const at = `functions[${i}]`
    const module = f.module
    if (module !== null) {
      shapeModule(s, module, `${at}.module`)
    }
    shapeOverrides(s, f.names, `${at}.names`)
    if (!charsIsIdent(f.name)) {
      shapeFail(s, `${at}.name`, "an identifier")
    } else if (shapeTaken(f.name)) {
      shapeFail(s, `${at}.name`, shapeTakenText(f.name, "call such a function"))
    }
    if (!vocabHas(sig, f.returns)) {
      shapeFail(s, `${at}.returns`, `one of ${sig.join(" ")}`)
    }
    shapeParams(s, f, at)
    const out = f.out
    if (out !== null) {
      shapeOut(s, f, out, `${at}.out`)
    }
    const project = f.project
    if (project !== null) {
      shapeProject(s, f, project, `${at}.project`)
    }
    const objects = f.objects
    if (objects !== null) {
      shapeObjects(s, f, objects, `${at}.objects`)
    }
  }
}

/** Whether `f` takes an object or returns one, which only the Nish emitter builds and projects. */
const shapeHasObjects = (f: FnSig): boolean => f.objects !== null || f.project !== null

/** A projection: a class, a method or function to call, and its parameters at the end. */
const shapeProject = (s: ShapeContext, f: FnSig, p: Projection, at: string): void => {
  if (!charsIsIdent(p.className)) {
    shapeFail(s, `${at}.class`, "a class name")
  }
  const call = p.call
  if (!charsIsIdent(call.startsWith(".") ? call.substring(1) : call)) {
    shapeFail(s, `${at}.call`, "a method as .name, or a function name")
  }
  if (p.count < 0 || p.count > toI32(f.params.length)) {
    shapeFail(s, `${at}.count`, `a count in 0..${f.params.length}, how many parameters at the end are the projection's`)
  }
  if (f.out !== null) {
    shapeFail(s, at, "absent: a function with an out buffer returns no object")
  }
}

/** The objects: each a class built by make from its own run of plain parameters, in order. */
const shapeObjects = (s: ShapeContext, f: FnSig, objects: ObjectArg[], at: string): void => {
  if (objects.length === 0) {
    shapeFail(s, at, "a non-empty array, or absent")
  }
  if (f.out !== null) {
    shapeFail(s, at, "absent: a function with an out buffer takes no object")
  }
  const end = typesCallCount(f)
  let from: i32 = 0
  const names: string[] = []
  for (let i = 0; i < objects.length; i++) {
    const o = objects[i]
    const oat = `${at}[${i}]`
    if (!charsIsIdent(o.name)) {
      shapeFail(s, `${oat}.name`, "an identifier")
    } else if (names.indexOf(o.name) >= 0) {
      shapeFail(s, `${oat}.name`, `a name no other object of ${f.name} has`)
    }
    names.push(o.name)
    if (!charsIsIdent(o.className)) {
      shapeFail(s, `${oat}.class`, "a class name")
    }
    if (o.make !== "new" && !charsIsIdent(o.make)) {
      shapeFail(s, `${oat}.make`, "a function name, or new for the class's constructor")
    }
    const stop = toI64(o.at) + toI64(o.count)
    if (o.at < from || o.at > end || o.count < 0 || stop > toI64(end)) {
      shapeFail(
        s,
        `${oat}.at`,
        `a run of parameters in ${from}..${end}, after the last object's and before the projection's`,
      )
      continue
    }
    const ps = f.params
    for (let j = o.at; j >= 0 && j < ps.length && toI64(j) < stop; j++) {
      if (ps[j].form !== null) {
        shapeFail(s, `${oat}.at`, `a run without ${ps[j].name}, a window: make takes plain values`)
      }
    }
    from = toI32(stop)
  }
}

/** An out buffer: where its pair goes, a bytes result, and a capacity in its one spelling over bytes lengths. */
const shapeOut = (s: ShapeContext, f: FnSig, out: OutBuffer, at: string): void => {
  if (out.at < 0 || out.at > toI32(f.params.length)) {
    shapeFail(s, `${at}.at`, `an index in 0..${f.params.length}, where among the parameters the (out, at) pair goes`)
  }
  if (f.returns !== "bytes" && f.returns !== "bytes?") {
    shapeFail(s, `${at}`, `absent: an out buffer's function returns bytes or bytes?, not ${f.returns}`)
  }
  const e = capacityParse(out.capacity)
  if (e.isErr()) {
    shapeFail(s, `${at}.capacity`, `a capacity; it ${e.error}`)
    return
  }
  const shown = capacityShow(e.value)
  if (shown !== out.capacity) {
    shapeFail(s, `${at}.capacity`, `"${shown}", the one spelling of that capacity`)
  }
  for (const n of capacityNames(e.value)) {
    let found = false
    for (const p of f.params) {
      found = found || (p.name === n && p.type === "bytes")
    }
    if (!found) {
      shapeFail(s, `${at}.capacity`, `reads ${n}.length, but ${n} is not a bytes parameter of ${f.name}`)
    }
  }
}

const shapeRequirements = (s: ShapeContext): void => {
  const reqs = s.c.requirements
  if (reqs.length === 0) {
    shapeFail(s, "contract.requirements", "a non-empty array")
  }
  const levels = vocabLevels()
  for (let i = 0; i < reqs.length; i++) {
    const r = reqs[i]
    const at = `requirements[${i}]`
    shapeSourceRef(s, r.source, `${at}.source`)
    if (!charsIsId(r.id)) {
      shapeFail(s, `${at}.id`, "an id")
    }
    if (!charsIsSection(r.section)) {
      shapeFail(s, `${at}.section`, `a section number like "2.3" or "A.1"`)
    }
    if (!vocabHas(levels, r.level)) {
      shapeFail(s, `${at}.level`, `one of ${levels.join(", ")}`)
    }
    shapeText(s, r.quote, `${at}.quote`)
  }
  const xs = s.c.exclusions
  if (xs === null) {
    return
  }
  const ys: Exclusion[] = xs
  for (let i = 0; i < ys.length; i++) {
    const x = ys[i]
    const at = `exclusions[${i}]`
    shapeSourceRef(s, x.source, `${at}.source`)
    shapeSection(s, x.section, `${at}.section`)
    shapeText(s, x.quote, `${at}.quote`)
    shapeText(s, x.reason, `${at}.reason`)
  }
}

const shapeTolerance = (s: ShapeContext, t: Tolerance, at: string): void => {
  if (!t.isUlps) {
    if (!charsIsAbs(t.abs)) {
      shapeFail(s, `${at}.abs`, "a non-negative decimal as text")
    } else if (contractF64Overflows(t.abs)) {
      shapeFail(s, `${at}.abs`, `"${t.abs}" ${SHAPE_OVERFLOW}`)
    }
  }
  shapeSourceRef(s, t.source, `${at}.source`)
  shapeSection(s, t.section, `${at}.section`)
  shapeText(s, t.quote, `${at}.quote`)
}

/** The declared function named `name`; null when none is. */
const shapeFn = (s: ShapeContext, name: string): FnSig | null => {
  for (const f of s.c.functions) {
    if (f.name === name) {
      return f
    }
  }
  return null
}

/** Whether `e` is the vector's call on exactly its iterate names, in order. */
const shapeIsIterateCall = (e: Expr, call: string, names: string[]): boolean => {
  if (e.kind !== ExprKind.Call || e.name !== call || e.args.length !== names.length) {
    return false
  }
  const args = e.args
  for (let i = 0; i < names.length; i++) {
    if (i >= args.length) {
      return false
    }
    const a = args[i]
    if (a.kind !== ExprKind.Var || a.name !== names[i]) {
      return false
    }
  }
  return true
}

/** A vector's `tail`: its expect is the last `bytes` of the value its args[arg] starts. */
const shapeTail = (s: ShapeContext, k: Clause, t: Tail, at: string): void => {
  // read holds bytes to 1..65536 and arg to 0..255; the arg is checked against this vector.
  if (t.arg < 0 || t.arg >= k.args.length) {
    shapeFail(s, `${at}.arg`, `args[${t.arg}] is no argument: the vector has ${k.args.length}`)
  }
  if (trim(t.reason) === "") {
    shapeFail(s, `${at}.reason`, "a non-empty reason")
  }
  if (k.truncate !== null || k.iterate !== null || k.tolerance !== null) {
    shapeFail(s, at, "a tail's expect is the printed bytes themselves: drop the truncate, iterate or tolerance")
  }
  // Only a cited value is checked whole; a command or the spec vouches for no layout.
  const src = k.source
  if (src === null || src.kind !== VectorSourceKind.Cite) {
    shapeFail(s, at, "a tail ends a value a source prints: the vector's source is a cite")
  }
}

/** A vector's `truncate`: a bytes result held to its first `bytes`, which are the whole expect. */
const shapeTruncate = (s: ShapeContext, k: Clause, t: Truncate, at: string): void => {
  if (t.bytes < 1 || t.bytes > 65536) {
    shapeFail(s, at, "a length of 1..65536 bytes")
  }
  if (t.unit !== "bits" && t.unit !== "bytes") {
    shapeFail(s, at, "a length in bits or bytes")
  }
  if (k.tolerance !== null) {
    shapeFail(s, at, "a truncated vector compares bytes exactly; drop the tolerance")
  }
  if (k.iterate !== null) {
    shapeFail(s, at, "a vector is truncated or iterated, not both")
  }
  const expect = k.expect
  if (expect === null) {
    return
  }
  const n = literalsByteLength(expect)
  if (n < 0) {
    shapeFail(s, at, `a truncated vector's expect is bytes, not ${typeOfLiteral(expect)}`)
  } else if (n !== t.bytes) {
    shapeFail(
      s,
      at,
      `the expect is ${n} bytes, so the truncation is ${n} bytes (${n << 3} bits), not ${t.bytes} bytes (${t.bytes << 3} bits)`,
    )
  }
}

/** A vector's `iterate`: a count in range, one name and one next element per parameter, at least one the call. */
const shapeIterate = (s: ShapeContext, k: Clause, it: Iterate, at: string): void => {
  if (it.count < 1 || it.count > 1000000000) {
    shapeFail(s, `${at}.count`, "an integer in 1..1000000000")
  }
  if (k.tolerance !== null) {
    shapeFail(s, at, "an iterated vector compares its last result exactly; drop the tolerance")
  }
  const expect = k.expect
  if (expect !== null && (expect.kind === LitKind.Null || expect.kind === LitKind.Bool)) {
    shapeFail(s, at, "an iterated vector's expect is a value its call returns, not null or a bool")
  }
  const sig = shapeFn(s, k.call)
  const arity = sig === null ? -1 : sig.params.length
  if (arity >= 0 && it.names.length !== arity) {
    shapeFail(s, `${at}.names`, `one name per parameter of ${k.call}: ${arity}, got ${it.names.length}`)
  }
  const names = it.names
  for (let i = 0; i < names.length; i++) {
    const n = names[i]
    if (!charsIsIdent(n)) {
      shapeFail(s, `${at}.names[${i}]`, "an identifier")
    } else if (shapeFn(s, n) !== null) {
      shapeFail(s, `${at}.names[${i}]`, `"${n}" shadows a function`)
    }
    for (let j = 0; j < i; j++) {
      if (j >= names.length) {
        // Unreachable: j < i < names.length. Fail closed all the same.
        shapeFail(s, `${at}.names[${j}]`, "missing")
        break
      }
      if (names[j] === n) {
        shapeFail(s, `${at}.names[${i}]`, `"${n}" repeats names[${j}]`)
      }
    }
  }
  if (arity >= 0 && it.next.length !== arity) {
    shapeFail(s, `${at}.next`, `one element per parameter of ${k.call}: ${arity}, got ${it.next.length}`)
  }
  let calls: u32 = 0
  for (let i = 0; i < it.next.length; i++) {
    const e = it.next[i]
    if (e.kind === ExprKind.Var) {
      if (!vocabHas(it.names, e.name)) {
        shapeFail(s, `${at}.next[${i}]`, `"${e.name}" is not one of the names`)
      }
    } else if (e.kind === ExprKind.Call) {
      if (!shapeIsIterateCall(e, k.call, it.names)) {
        shapeFail(s, `${at}.next[${i}]`, `a call is ${k.call} on the names, in order`)
      }
      calls++
    } else {
      shapeFail(s, `${at}.next[${i}]`, `a name or ${k.call} on the names`)
    }
  }
  if (calls === 0 && it.next.length > 0) {
    shapeFail(s, `${at}.next`, `no element is ${k.call} on the names, so nothing feeds the result back`)
  }
}

const shapeNeedSection = (s: ShapeContext, k: Clause, at: string): void => {
  const sec = k.section
  if (sec === null || !charsIsSection(sec)) {
    shapeFail(
      s,
      `${at}.section`,
      "the section number printing the args, in the main source or the one sectionSource names",
    )
  }
}

/** A vector's `source` (where its expected value comes from) and the `section` it may need. */
const shapeVectorSource = (s: ShapeContext, k: Clause, at: string): void => {
  const src = k.source
  if (src === null) {
    return
  }
  const expect = k.expect
  const ek: LitKind = expect === null ? LitKind.Null : expect.kind
  const absent = expect === null
  if (src.kind === VectorSourceKind.Cite) {
    const cite = src.cite
    if (cite !== null) {
      shapeSourceRef(s, cite.source, `${at}.source.cite.source`)
      shapeSection(s, cite.section, `${at}.source.cite.section`)
      const tc = cite.testCase
      if (tc !== null && charsTestVector(tc) === 0) {
        shapeFail(
          s,
          `${at}.source.cite.case`,
          "a test case of the section, as Test Vector #N (N from 1, no leading zero)",
        )
      }
    }
    if (k.section !== null) {
      shapeFail(s, `${at}.section`, `a cited vector's args are read in source.cite; drop "section"`)
    }
  } else if (src.kind === VectorSourceKind.Command) {
    if (trim(src.text) === "") {
      shapeFail(s, `${at}.source.command`, "a shell command")
    }
    if (absent || !literalsPrintable(ek)) {
      shapeFail(s, `${at}.expect`, `${LITERALS_PRINTABLE}; an f64 or words has no one printed form`)
    }
    shapeNeedSection(s, k, at)
    shapeSourceRef(s, k.sectionSource, `${at}.sectionSource`)
    const top = s.c.source
    const main = top.rfc >= 1 ? `rfc${top.rfc}` : (top.main ?? "")
    const own = k.sectionSource
    if (own !== null && own === main) {
      shapeFail(s, `${at}.sectionSource`, `"${own}" is the main source; drop "sectionSource"`)
    }
  } else {
    if (!charsIsSection(src.text)) {
      shapeFail(s, `${at}.source.spec`, "a main-source section number")
    }
    if (absent || (ek !== LitKind.Null && ek !== LitKind.Bool)) {
      shapeFail(s, `${at}.expect`, "a spec source states only null or a bool; cite or compute any other value")
    }
    shapeNeedSection(s, k, at)
  }
  if (src.kind !== VectorSourceKind.Command && k.sectionSource !== null) {
    shapeFail(s, `${at}.sectionSource`, `only a command source's section is in another source; drop "sectionSource"`)
  }
}

const shapeForall = (s: ShapeContext, v: ForallVar, at: string): void => {
  if (!charsIsIdent(v.name)) {
    shapeFail(s, `${at}.name`, "an identifier")
  }
  if (vocabIsIntType(v.type)) {
    const lo = vocabIntMin(v.type)
    const hi = vocabIntMax(v.type)
    const ok = vocabFitsInt(v.min, v.type) && vocabFitsInt(v.max, v.type) && vocabCompareDecimal(v.min, v.max) <= 0
    if (!ok) {
      shapeFail(s, at, `${v.type} needs min <= max, both in ${lo}..${hi}`)
    }
  } else if (v.type === "f64") {
    const bounds = [v.min, v.max]
    let valid = true
    for (let i = 0; i < bounds.length; i++) {
      const key = i === 0 ? "min" : "max"
      if (!charsIsF64Text(bounds[i]) || bounds[i] === "NaN") {
        valid = false
        shapeFail(
          s,
          `${at}.${key}`,
          "decimal text (RFC 8259 §6 number syntax), Infinity or -Infinity (a bound cannot be NaN: it orders nothing, IEEE 754-2019 §5.11)",
        )
      } else if (contractF64Overflows(bounds[i])) {
        shapeFail(s, `${at}.${key}`, `"${bounds[i]}" ${SHAPE_OVERFLOW}`)
      }
    }
    if (valid && !(contractF64Parse(v.min) <= contractF64Parse(v.max))) {
      shapeFail(s, at, "f64 needs min <= max")
    }
  } else {
    if (v.minLen > v.maxLen) {
      shapeFail(s, at, `${v.type} needs integer 0 <= minLen <= maxLen <= ${SHAPE_MAX_LEN}`)
    }
    const alphabet = v.alphabet
    if (alphabet !== null) {
      if (alphabet.length === 0) {
        shapeFail(s, `${at}.alphabet`, "a non-empty array of characters and classes")
      }
      const chars: string[] = alphabet
      for (let i = 0; i < chars.length; i++) {
        if (shapeAlphabetChars(chars[i]) === null) {
          shapeFail(
            s,
            `${at}.alphabet[${i}]`,
            `one printable ASCII character (or tab, LF, CR) or a class: ${shapeAlphabetClasses().join(" ")}`,
          )
        }
      }
    }
  }
}

/**
 * One call of a sequence: its construction or a step. A call whose result is
 * not checked still says where its arguments are printed, and has no source
 * when it has none.
 */
const shapeSequenceCall = (s: ShapeContext, k: Clause, at: string): void => {
  for (let j = 0; j < k.args.length; j++) {
    if (k.args[j].kind === LitKind.Call) {
      shapeFail(s, `${at}.args[${j}]`, "a literal: a sequence's argument is not a call")
    } else {
      shapeLiteral(s, k.args[j], `${at}.args[${j}]`, false)
    }
  }
  const expect = k.expect
  const src = k.source
  if (expect !== null) {
    if (src === null) {
      shapeFail(s, `${at}.source`, "where the expected value comes from")
    }
    shapeLiteral(s, expect, `${at}.expect`, false)
    shapeVectorSource(s, k, at)
    return
  }
  if (k.tolerance !== null) {
    shapeFail(s, `${at}.tolerance`, "absent: the step's result is not checked")
  }
  if (src === null) {
    if (k.args.length > 0) {
      shapeFail(s, `${at}.source`, "where the arguments are printed")
    }
    if (k.section !== null || k.sectionSource !== null) {
      shapeFail(s, `${at}.section`, "absent: the call has no source")
    }
  } else if (k.args.length === 0) {
    shapeFail(s, `${at}.source`, "absent: the call has no arguments and nothing checked, so nothing comes from it")
  } else if (src.kind === VectorSourceKind.Cite) {
    shapeVectorSource(s, k, at)
  } else {
    // A command computes an expected value, and a section of our own states one.
    shapeFail(s, `${at}.source`, "a citation of the section that prints the arguments: no result is checked")
  }
}

/** A sequence: a construction, then steps that call the class's methods, at least one of them checked. */
const shapeSequence = (s: ShapeContext, k: Clause, at: string): void => {
  const x = typesClass(s.c, k.call)
  if (x === null) {
    shapeFail(s, `${at}.call`, `a class of "classes"`)
  }
  shapeSequenceCall(s, k, at)
  if (!k.steps.some((p: Clause): boolean => p.expect !== null)) {
    shapeFail(s, `${at}.steps`, "at least one step with an expect: a sequence that checks nothing tests nothing")
  }
  for (let i = 0; i < k.steps.length; i++) {
    const p = k.steps[i]
    const pat = `${at}.steps[${i}]`
    if (!charsIsId(p.id)) {
      shapeFail(s, `${pat}.id`, "an id")
    }
    shapeText(s, p.title, `${pat}.title`)
    const tol = p.tolerance
    if (tol !== null) {
      shapeTolerance(s, tol, `${pat}.tolerance`)
    }
    if (x !== null) {
      const m = typesMethod(x, p.call)
      if (m === null) {
        shapeFail(s, `${pat}.call`, `a method of ${k.call}`)
      } else if (m.returns === TYPES_VOID && p.expect !== null) {
        shapeFail(s, `${pat}.expect`, `absent: ${k.call}.${m.name} returns nothing`)
      }
    }
    shapeSequenceCall(s, p, pat)
  }
}

const shapeClauses = (s: ShapeContext): void => {
  const ks = s.c.clauses
  if (ks.length === 0) {
    shapeFail(s, "contract.clauses", "a non-empty array")
  }
  for (let i = 0; i < ks.length; i++) {
    const k = ks[i]
    const at = `clauses[${i}]`
    if (!charsIsId(k.id)) {
      shapeFail(s, `${at}.id`, "an id")
    }
    shapeText(s, k.title, `${at}.title`)
    if (k.covers.length === 0) {
      shapeFail(s, `${at}.covers`, "a non-empty array of requirement ids")
    }
    if (k.kind === ClauseKind.Vector) {
      const tol = k.tolerance
      if (tol !== null) {
        shapeTolerance(s, tol, `${at}.tolerance`)
      }
      shapeVectorSource(s, k, at)
      const it = k.iterate
      if (it !== null) {
        shapeIterate(s, k, it, `${at}.iterate`)
      }
      const tr = k.truncate
      if (tr !== null) {
        shapeTruncate(s, k, tr, `${at}.truncate`)
      }
      const tl = k.tail
      if (tl !== null) {
        shapeTail(s, k, tl, `${at}.tail`)
      }
      if (!charsIsIdent(k.call)) {
        shapeFail(s, `${at}.call`, "a function name")
      }
      for (let j = 0; j < k.args.length; j++) {
        shapeLiteral(s, k.args[j], `${at}.args[${j}]`, false)
      }
      const expect = k.expect
      if (expect !== null) {
        shapeLiteral(s, expect, `${at}.expect`, false)
      }
    } else if (k.kind === ClauseKind.Sequence) {
      shapeSequence(s, k, at)
    } else {
      for (let j = 0; j < k.forall.length; j++) {
        shapeForall(s, k.forall[j], `${at}.forall[${j}]`)
      }
      shapePropertyObjects(s, k, at)
      const where = k.where
      if (where !== null) {
        shapeExpr(s, where, `${at}.where`)
      }
      const assert = k.assert
      if (assert !== null) {
        shapeExpr(s, assert, `${at}.assert`)
      }
    }
  }
}

/** A property is refused when it calls a function that takes or returns an object: its samples are plain values. */
const shapePropertyObjects = (s: ShapeContext, k: Clause, at: string): void => {
  const seen: string[] = []
  const exprs: Expr[] = []
  const where = k.where
  if (where !== null) {
    exprs.push(where)
  }
  const assert = k.assert
  if (assert !== null) {
    exprs.push(assert)
  }
  for (const e of exprs) {
    for (const n of typeCallsIn(e)) {
      const f = shapeFn(s, n)
      if (f !== null && shapeHasObjects(f) && seen.indexOf(n) < 0) {
        seen.push(n)
        shapeFail(s, at, `a vector: a property cannot call ${n}, which takes or returns an object`)
      }
    }
  }
}

/** The functions and classes the contract tests in its target module. */
const shapeTested = (c: Contract): string[] => {
  const out: string[] = []
  for (const f of c.functions) {
    const m = f.module
    if (m === null || m === c.target.module) {
      out.push(f.name)
    }
  }
  for (const x of c.classes ?? []) {
    out.push(x.make.name)
  }
  return out
}

const shapeOutOfScope = (s: ShapeContext): void => {
  const xs = s.c.outOfScope
  if (xs === null) {
    return
  }
  const tested = shapeTested(s.c)
  const seen: string[] = []
  const ys: OutOfScope[] = xs
  for (let i = 0; i < ys.length; i++) {
    const x = ys[i]
    const at = `outOfScope[${i}]`
    shapeText(s, x.reason, `${at}.reason`)
    if (!charsIsIdent(x.name)) {
      shapeFail(s, `${at}.name`, "an identifier")
    } else {
      if (vocabHas(seen, x.name)) {
        shapeFail(s, `${at}.name`, `duplicate "${x.name}"`)
      }
      seen.push(x.name)
      if (vocabHas(tested, x.name)) {
        const what = typesClass(s.c, x.name) === null ? "function" : "class"
        shapeFail(s, `${at}.name`, `"${x.name}" is a ${what} the contract tests, so it cannot be out of scope`)
      }
    }
  }
}

const shapeAllowSurvivors = (s: ShapeContext): void => {
  const xs = s.c.allowSurvivors
  if (xs === null) {
    return
  }
  const target = shapeNishModuleFile(s.c.target.module)
  const seen: string[] = []
  const ys: AllowedSurvivor[] = xs
  for (let i = 0; i < ys.length; i++) {
    const x = ys[i]
    const at = `allowSurvivors[${i}]`
    shapeText(s, x.file, `${at}.file`)
    shapeText(s, x.reason, `${at}.reason`)
    if (x.file === "") {
      continue
    }
    if (target !== null && x.file !== target) {
      shapeFail(s, `${at}.file`, `${x.file} is not the target module's file ${target}`)
    }
    const key = `${x.file}:${x.line}`
    if (vocabHas(seen, key)) {
      shapeFail(s, at, `duplicate allowance for ${key}`)
    }
    seen.push(key)
  }
}

/**
 * Every error in a contract's values, once its structure has been read: the
 * patterns, enums, bounds, source references and free text the schema and
 * the generated test require.
 *
 * @param c a contract read by contractFromJson
 * @returns each error as `<path>: <what was wanted>`; empty when there is none
 */
export const contractShapeErrors = (c: Contract): string[] => {
  const s = new ShapeContext(c)
  if (!charsIsId(c.contract)) {
    shapeFail(s, "contract.contract", "an id ([A-Za-z0-9._-])")
  }
  shapeSources(s)
  shapeModule(s, c.target.module, "contract.target.module")
  shapeOverrides(s, c.target.modules, "contract.target.modules")
  shapeRequirements(s)
  shapeFunctions(s)
  shapeClasses(s)
  shapeOutOfScope(s)
  shapeAllowSurvivors(s)
  shapeClauses(s)
  return s.errors
}
