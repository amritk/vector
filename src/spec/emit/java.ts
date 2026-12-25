/**
 * `spec/emit/java` — a contract and its samples as a Java test.
 *
 * The test is one compilation unit in the unnamed package that builds with
 * `javac` and the JDK alone (Java 11 or later): run, it checks every clause
 * and prints the transcript `vector spec run` judges, line for line what the
 * Nish test prints. With the junit harness its class also has one `@Test`
 * method per clause, so JUnit 5 runs the same checks.
 *
 * The functions under test are found by the language table's rules: each
 * name in lowerCamelCase (or the contract's java override), a static method
 * of the class its module names (`nish/crypto/hkdf` is `nish.crypto.Hkdf`).
 * A bytes value is `byte[]`, a string `String`, an optional input a nullable
 * reference, and a refusing result an `Optional`, empty for the refusal. An
 * out function takes `byte[] out, int at` and returns the `int` end, or an
 * `OptionalInt` when it can refuse.
 *
 * Java has no unsigned types, so u8 and u16 are passed as `int`, u32 as
 * `long`, and u64 as a `long` holding its 64 bits. Inside the test every
 * integer is a `long`: the value itself, or a u64's bits. A result outside
 * its contract type (a u8 that came back as -1) is refused, never masked.
 */

import { split } from "nish/text"
import { langModuleIn, langNameIn, langPascalSegment } from "../../lang/names"
import { checkSamplesOf, Sample, SampleTable } from "../check"
import { charsCodePointAt, charsSequenceLength } from "../contract/chars"
import { contractF64Bits, contractF64Parse } from "../contract/f64"
import {
  Clause,
  ClauseKind,
  Contract,
  Expr,
  ExprKind,
  FnSig,
  Literal,
  LitKind,
  OutBuffer,
  Param,
  typesIsWords,
  typesWordsKey,
} from "../contract/types"
import { TypeEnv, typeEnvBind, typeIntBase, typeOf } from "../contract/typing"
import {
  vocabBaseOf,
  vocabBigEndian,
  vocabByteWidth,
  vocabFitsInt,
  vocabHas,
  vocabIsIntType,
  vocabIsOptional,
  vocabIsWordType,
  vocabReadOps,
  vocabReadType,
  vocabValueType,
  vocabWriteOps,
} from "../contract/vocab"
import {
  classesCallArgs,
  classesFnName,
  classesIn,
  classesMakeArgs,
  classesNull,
  classesProjectArgs,
  classesRefusals,
  classesUsed,
} from "./classes"
import { EmitOptions, emitClauseFn, emitClauseLines, emitHeaderLines, emitTestName, emitUndefinedWhy } from "./emit"
import { EMIT_SLOW_SKIP, emitF64IsFinite, emitHexPieces, emitWordDigits, emitWordsWant } from "./lit"
import {
  emitTargetCapacity,
  emitTargetFirst,
  emitTargetOutArgs,
  emitTargetOutFns,
  emitTargetSequenceRefusals,
  emitTargetWindowArgs,
} from "./target"

/** What emitting one Java test has gathered so far. */
class EmitJavaContext {
  c: Contract
  opts: EmitOptions
  /** The names in scope: the forall variables, then let bindings. */
  env: TypeEnv
  /** What the emitter could not write, found while emitting. */
  errors: string[]

  constructor(c: Contract, opts: EmitOptions) {
    this.c = c
    this.opts = opts
    this.env = new TypeEnv(c.functions, true)
    this.errors = []
  }
}

/**
 * The most bytes of modified UTF-8 the test puts in one string constant: a
 * class file holds at most 65535 (JVMS §4.4.7), so longer text is joined at
 * run time from pieces.
 */
const EMIT_JAVA_CONSTANT_MAX: i32 = 60000

/** The keywords, reserved words and literals no Java identifier may be (JLS §3.9, §3.10). */
const emitJavaKeywords = (): string[] => [
  "_",
  "abstract",
  "assert",
  "boolean",
  "break",
  "byte",
  "case",
  "catch",
  "char",
  "class",
  "const",
  "continue",
  "default",
  "do",
  "double",
  "else",
  "enum",
  "extends",
  "false",
  "final",
  "finally",
  "float",
  "for",
  "goto",
  "if",
  "implements",
  "import",
  "instanceof",
  "int",
  "interface",
  "long",
  "native",
  "new",
  "null",
  "package",
  "private",
  "protected",
  "public",
  "return",
  "short",
  "static",
  "strictfp",
  "super",
  "switch",
  "synchronized",
  "this",
  "throw",
  "throws",
  "transient",
  "true",
  "try",
  "void",
  "volatile",
  "while",
]

/** Whether `n` is an ASCII Java identifier: a letter or `_`, then letters, digits and `_`, and no keyword. */
const emitJavaIsIdent = (n: string): boolean => {
  if (n.length === 0) {
    return false
  }
  for (let i = 0; i < n.length; i++) {
    const c = toI32(n.charCodeAt(i))
    const digit = c >= 48 && c <= 57
    const ok = digit || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95
    if (!ok || (i === 0 && digit)) {
      return false
    }
  }
  return emitJavaKeywords().indexOf(n) < 0
}

/**
 * A contract function's name in the test: its java override, or the language
 * table's lowerCamelCase.
 *
 * @param f the function
 * @returns the Java method name
 */
export const emitJavaName = (f: FnSig): string => langNameIn("java", f.name, true, f.names)

/**
 * The class that holds a contract module's functions, with its package: by
 * the language table's rules, or the contract's java override for the target.
 *
 * @param c the contract
 * @param module one of its modules
 * @returns the qualified name, such as `nish.crypto.Hkdf`
 */
export const emitJavaModule = (c: Contract, module: string): string =>
  langModuleIn("java", module, module === c.target.module ? c.target.modules : null)

/**
 * The name of the class a contract's test defines, which `java` is asked to
 * run: the contract's id in UpperCamelCase, then `Test`, the ending
 * surefire looks for.
 *
 * @param c the contract
 * @returns the class name, such as `HkdfSha256Test`
 */
export const emitJavaClass = (c: Contract): string => {
  const chars: string[] = []
  const id = c.contract
  for (let i = 0; i < id.length; i++) {
    const at = toI32(id.charCodeAt(i))
    const keep = (at >= 48 && at <= 57) || (at >= 65 && at <= 90) || (at >= 97 && at <= 122)
    chars.push(keep ? id.substring(i, i + 1) : "-")
  }
  const name = `${split(chars.join(""), "-")
    .map((seg: string): string => (seg === "" ? "" : langPascalSegment(seg)))
    .join("")}Test`
  return emitJavaIsIdent(name) ? name : `_${name}`
}

/** Why a module's class cannot be named from the test, or null when it can. */
const emitJavaModuleRefusal = (module: string, at: string): string | null => {
  const segments = split(at, ".")
  for (const seg of segments) {
    if (!emitJavaIsIdent(seg)) {
      return `${module}: its Java class ${at} has a segment "${seg}" that is not a Java identifier: give it a java module in the contract`
    }
  }
  return segments.length > 1
    ? null
    : `${module}: its Java class ${at} is in no package: give it a java module in the contract, such as app.${at}`
}

/** Why a class, make or projection cannot have a Java name, or null when it can. */
const emitJavaNameUse = (name: string, _method: boolean): string | null =>
  emitJavaIsIdent(name) ? null : "is a keyword or not a Java identifier"

/**
 * What in a contract the Java test cannot express, found before any output:
 * a function whose Java name is a keyword or not an identifier, a module
 * whose class is not a dotted name in a package, two functions of one class
 * with one name, two clause ids that make the same check name, and an f64
 * forall variable, which the sampler does not draw yet. Every call is
 * qualified by its package, so no name under test meets one the test defines.
 * What it refuses of a class is `classesRefusals`'.
 *
 * @param c the contract
 * @returns one message per refusal; empty when Java can express it all
 */
export const emitJavaRefusals = (c: Contract): string[] => {
  const out: string[] = emitTargetSequenceRefusals(c, "Java")
  const names: string[] = []
  const modules: string[] = []
  for (const f of c.functions) {
    const module = f.module ?? c.target.module
    const at = emitJavaModule(c, module)
    if (modules.indexOf(module) < 0) {
      modules.push(module)
      const why = emitJavaModuleRefusal(module, at)
      if (why !== null) {
        out.push(why)
      }
    }
    const n = emitJavaName(f)
    if (!emitJavaIsIdent(n)) {
      out.push(
        `${f.name}: its Java name ${n} is a keyword or not a Java identifier: give it a java name in the contract`,
      )
    }
    const key = `${at} ${n}`
    if (names.indexOf(key) >= 0) {
      out.push(`${f.name}: its Java name ${n} is another function's too`)
    }
    names.push(key)
  }
  for (const r of classesRefusals(c, "java", "Java", true, emitJavaNameUse)) {
    out.push(r)
  }
  const fns: string[] = []
  for (const k of c.clauses) {
    const fn = emitClauseFn(k)
    if (fns.indexOf(fn) >= 0) {
      out.push(`${k.id}: its check would be ${fn}, which an earlier clause's id already makes`)
    }
    fns.push(fn)
    for (const v of k.forall) {
      if (v.type === "f64") {
        out.push(`${k.id}: ${v.name} is f64: the sampler has no f64 forall variable yet, so there are no samples`)
      }
    }
  }
  return out
}

/** `n` as four lowercase hex digits after `\u`: one UTF-16 code unit's escape. */
const emitJavaUnit = (n: i32): string => {
  // From the lowest digit up, each put in front, so no step can overflow.
  let out = ""
  let v = n
  for (let i = 0; i < 4; i++) {
    const d = v & 15
    out = `${"0123456789abcdef".substring(d, d + 1)}${out}`
    v = v >> 4
  }
  return `\\u${out}`
}

/** A control character as a three-digit octal escape (JLS §3.10.7), which no digit after it can extend. */
const emitJavaOctal = (n: i32): string => `\\${(n >> 6) & 7}${(n >> 3) & 7}${n & 7}`

/** Pieces of a string as one Java expression: a constant, or their concatenation at run time. */
const emitJavaJoin = (pieces: string[]): string => (pieces.length === 1 ? pieces[0] : `_cat(${pieces.join(", ")})`)

/**
 * Text as a Java string expression: `"` and `\` escaped, newline, tab and
 * carriage return as `\n`, `\t` and `\r`, any other control character as an
 * octal escape, and every non-ASCII one as the `\uXXXX` of its UTF-16 units
 * (a surrogate pair above U+FFFF), so the source is ASCII. Text too long
 * for one class file constant is joined at run time from pieces.
 *
 * @param s the text
 * @returns it in double quotes, or a `_cat` of such pieces
 */
export const emitJavaQuote = (s: string): string => {
  const pieces: string[] = []
  let out: string[] = []
  // What the piece so far takes in a class file, in modified UTF-8.
  let size: i32 = 0
  // In u32, so the steps cannot overflow: each is 1 to 4 bytes, inside the text.
  let j: u32 = 0
  while (j < toU32(s.length)) {
    const cp = charsCodePointAt(s, toI32(j))
    const n = toU32(charsSequenceLength(s, toI32(j)))
    if (size > EMIT_JAVA_CONSTANT_MAX) {
      pieces.push(`"${out.join("")}"`)
      out = []
      size = 0
    }
    // At most two units of three bytes each.
    size += cp > 0xffff ? 6 : cp > 0x7f || cp === 0 ? 3 : 1
    if (cp === 0x22 || cp === 0x5c) {
      out.push(`\\${s.substring(toI32(j), toI32(j + 1))}`)
    } else if (cp === 0x0a) {
      out.push("\\n")
    } else if (cp === 0x09) {
      out.push("\\t")
    } else if (cp === 0x0d) {
      out.push("\\r")
    } else if (cp < 0x20 || cp === 0x7f) {
      out.push(emitJavaOctal(cp))
    } else if (cp >= 0xd800 && cp <= 0xdfff) {
      out.push("\\ufffd")
    } else if (cp > 0xffff) {
      const above = toI32(toI64(cp) - 0x10000)
      out.push(`${emitJavaUnit(0xd800 | ((above >> 10) & 0x3ff))}${emitJavaUnit(0xdc00 | (above & 0x3ff))}`)
    } else if (cp > 0x7f) {
      out.push(emitJavaUnit(cp))
    } else {
      out.push(s.substring(toI32(j), toI32(j + n)))
    }
    j += n
  }
  pieces.push(`"${out.join("")}"`)
  return emitJavaJoin(pieces)
}

/** ASCII digits as Java string constants no longer than a class file holds, pushed onto `out`. */
const emitJavaDigits = (digits: string, out: string[]): void => {
  if (digits.length <= EMIT_JAVA_CONSTANT_MAX) {
    out.push(`"${digits}"`)
    return
  }
  out.push(`"${digits.substring(0, EMIT_JAVA_CONSTANT_MAX)}"`)
  emitJavaDigits(digits.substring(EMIT_JAVA_CONSTANT_MAX, digits.length), out)
}

/** A bytes literal's hex as a Java string expression: each long run built with `repeat`. */
const emitJavaHexText = (lit: Literal): string => {
  const out: string[] = []
  for (const p of emitHexPieces(lit)) {
    if (p.count === 1) {
      emitJavaDigits(p.hex, out)
    } else {
      out.push(`${emitJavaQuote(p.hex)}.repeat(${p.count})`)
    }
  }
  return emitJavaJoin(out)
}

/** The Java type that holds a contract value inside the test (`long` for every integer); null for none. */
const emitJavaHeld = (t: string): string | null => {
  const vt = vocabBaseOf(vocabValueType(t))
  if (vt === "bytes") {
    return "byte[]"
  }
  if (vt === "string") {
    return "String"
  }
  if (vt === "bool") {
    return "boolean"
  }
  if (vt === "f64") {
    return "double"
  }
  if (vocabIsWordType(vt)) {
    return vt === "words16" ? "int[]" : "long[]"
  }
  return vocabIsIntType(vt) ? "long" : null
}

/** A decimal in [0, 2^64) as a hex `long` literal of its 64 bits. */
const emitJavaBits = (text: string): string => {
  // Digit by digit in hex, from the lowest up: each decimal digit multiplies by ten and adds.
  let hex: i32[] = []
  for (let i = 0; i < text.length; i++) {
    let carry = toI32(text.charCodeAt(i)) & 15
    const next: i32[] = []
    for (const d of hex) {
      const v = (d & 15) * 10 + (carry & 15)
      next.push(v & 15)
      carry = v >> 4
    }
    if (carry > 0) {
      next.push(carry & 15)
    }
    hex = next
  }
  let out = ""
  for (const d of hex) {
    const at = d & 15
    out = `${"0123456789abcdef".substring(at, at + 1)}${out}`
  }
  return `0x${out}L`
}

/**
 * An integer literal as the `long` the test holds it in: its value, or the
 * bits of a u64 past the largest `long`, in hex.
 *
 * @param text the decimal text
 * @returns the Java expression, such as `42L` or `0xffffffffffffffffL`
 */
export const emitJavaInt = (text: string): string => (vocabFitsInt(text, "i64") ? `${text}L` : emitJavaBits(text))

/**
 * An f64 literal, from its binary64 bits so every value (-0, a NaN's
 * payload, the infinities) is the one the contract means.
 *
 * @param text the literal's decimal text
 * @param bits its bits as 16 hex digits, or null to compute them
 * @returns the Java expression
 */
export const emitJavaF64 = (text: string, bits: string | null): string =>
  `Double.longBitsToDouble(0x${bits ?? contractF64Bits(contractF64Parse(text))}L)`

/** An integer wrapped to type `ty`, which a `long` already is at 64 bits. */
const emitJavaWrap = (s: string, ty: string): string => (ty === "i64" || ty === "u64" ? s : `_${ty}(${s})`)

/** An int literal where an integer of type `want` goes: as it is when it fits, else wrapped. */
const emitJavaIntLit = (text: string, want: string | null): string => {
  const w: string | null = want === null ? null : typeIntBase(want)
  return w === null || vocabFitsInt(text, w) ? emitJavaInt(text) : emitJavaWrap(emitJavaInt(text), w)
}

/** A word-array literal, read at run time from its hex so an array of any length is a constant. */
const emitJavaWords = (lit: Literal): string => {
  const words: string[] = []
  for (const w of lit.words) {
    words.push(emitWordDigits(w))
  }
  const helper = typesWordsKey(lit.kind) === "words16" ? "_w16" : "_w64"
  return `${helper}(${emitJavaQuote(words.join(" "))})`
}

/** A literal as the test holds it. */
const emitJavaLiteral = (lit: Literal, want: string | null): string => {
  if (lit.kind === LitKind.Null) {
    return "null"
  }
  if (lit.kind === LitKind.Bool) {
    return lit.flag ? "true" : "false"
  }
  if (lit.kind === LitKind.Int) {
    return emitJavaIntLit(lit.text, want)
  }
  if (lit.kind === LitKind.F64) {
    return emitJavaF64(lit.text, lit.bits)
  }
  if (lit.kind === LitKind.Str) {
    return emitJavaQuote(lit.text)
  }
  if (typesIsWords(lit.kind)) {
    return emitJavaWords(lit)
  }
  return `_h(${emitJavaHexText(lit)})`
}

/** A vector's argument as the test holds it: a computed one calls its function on its own arguments. */
const emitJavaVecArg = (ctx: EmitJavaContext, lit: Literal, ty: string): string => {
  if (lit.kind !== LitKind.Call) {
    return emitJavaLiteral(lit, vocabValueType(ty))
  }
  const g = emitJavaFn(ctx, lit.text)
  if (g === null) {
    ctx.errors.push(`no function ${lit.text} for a computed argument`)
    return ""
  }
  const inner: string[] = []
  const params = g.params
  for (let j = 0; j < lit.parts.length && j < params.length; j++) {
    inner.push(emitJavaLiteral(lit.parts[j], vocabValueType(params[j].type)))
  }
  return emitJavaCall(ctx, g, inner)
}

const emitJavaFn = (ctx: EmitJavaContext, name: string): FnSig | null => {
  for (const f of ctx.c.functions) {
    if (f.name === name) {
      return f
    }
  }
  return null
}

const emitJavaTypeOf = (ctx: EmitJavaContext, e: Expr): string => {
  const errors: string[] = []
  return vocabValueType(typeOf(e, ctx.env, "", errors) ?? "null")
}

/** An integer of type `natural` where `want` is wanted, wrapped to `want` when the two differ. */
const emitJavaConv = (s: string, natural: string, want: string | null): string => {
  const w: string | null = want === null ? null : typeIntBase(want)
  return w !== null && natural !== w && vocabIsIntType(natural) ? emitJavaWrap(s, w) : s
}

/** The integer type an arithmetic or comparison op's operands share. */
const emitJavaOperands = (ctx: EmitJavaContext, e: Expr): string => {
  for (const x of e.args) {
    if (x.kind !== ExprKind.Lit) {
      const t = emitJavaTypeOf(ctx, x)
      if (vocabIsIntType(t)) {
        return t
      }
    }
  }
  return emitJavaArgType(ctx, e, 0)
}

/** Records `msg` in `errors` unless it is already there. */
const emitJavaAddOnce = (errors: string[], msg: string): void => {
  if (errors.indexOf(msg) < 0) {
    errors.push(msg)
  }
}

/**
 * Argument `i` of an op, or null once its absence is recorded: a checked
 * contract gives every op its arity, so only a contract built by hand lacks one.
 */
const emitJavaArgAt = (ctx: EmitJavaContext, e: Expr, i: i32): Expr | null => {
  if (i >= 0 && i < e.args.length) {
    return e.args[i]
  }
  emitJavaAddOnce(ctx.errors, `${e.name} has no argument ${i}`)
  return null
}

/** The type of argument `i` of an op ("null" once its absence is recorded). */
const emitJavaArgType = (ctx: EmitJavaContext, e: Expr, i: i32): string => {
  const x = emitJavaArgAt(ctx, e, i)
  return x === null ? "null" : emitJavaTypeOf(ctx, x)
}

/** Argument `i` of an op, wanted at `want` ("" once its absence is recorded). */
const emitJavaArg = (ctx: EmitJavaContext, e: Expr, i: i32, want: string | null): string => {
  const x = emitJavaArgAt(ctx, e, i)
  return x === null ? "" : emitJavaExpr(ctx, x, want)
}

/**
 * A value the test holds, as a parameter of type `ty` takes it: an integer
 * narrower than 64 bits is cast from the `long` that holds it, and a literal
 * is written at its own width.
 */
const emitJavaPass = (s: string, ty: string): string => {
  const t = vocabValueType(ty)
  const cast = t === "i8" ? "(byte) " : t === "i16" ? "(short) " : "(int) "
  if (!vocabIsIntType(t) || t === "u32" || t === "i64" || t === "u64") {
    return s
  }
  // A literal is digits and an `L`; anything else ends in `)` or a name.
  const digits = s.endsWith("L") ? s.substring(0, s.length - 1) : ""
  if (digits !== "" && vocabFitsInt(digits, "i32")) {
    return cast === "(int) " ? digits : `${cast}${digits}`
  }
  return `${cast}${s}`
}

/** The largest value of an unsigned type that Java holds in a wider signed one, as a literal; null for any other. */
const emitJavaMax = (t: string): string | null => {
  if (t === "u8") {
    return "0xffL"
  }
  if (t === "u16" || t === "words16") {
    return "0xffffL"
  }
  return t === "u32" || t === "words32" ? "0xffffffffL" : null
}

/** A function under test, by its class's full name. */
const emitJavaQualified = (ctx: EmitJavaContext, sig: FnSig): string =>
  `${emitJavaModule(ctx.c, sig.module ?? ctx.c.target.module)}.${emitJavaName(sig)}`

/** Values the test holds, one per contract parameter, as the function under test takes them. */
const emitJavaPassed = (sig: FnSig, args: string[]): string[] => {
  const passed: string[] = []
  const params = sig.params
  for (let i = 0; i < args.length && i < params.length; i++) {
    passed.push(emitJavaPass(args[i], params[i].type))
  }
  // Java evaluates arguments left to right, so _windowLen is this window's length.
  return emitTargetWindowArgs(sig, passed, "_window(", "), 3, _windowLen")
}

/** What a class vector binds an object with, in a test that has one. */
const EMIT_JAVA_MADE: string = `  // _made is an object a make or the function under test answers, null when it refused.
  static <T> T _made(T x) {
    return x;
  }

  static <T> T _made(java.util.Optional<T> x) {
    return x == null ? null : x.orElse(null);
  }`

/**
 * The wrapper the test calls an out function through: `_OutFault.write` hands
 * it a buffer between guard bytes and answers the bytes it wrote.
 */
const emitJavaOutFn = (ctx: EmitJavaContext, sig: FnSig, out: OutBuffer): string => {
  const cap = emitTargetCapacity(
    sig,
    out.capacity,
    (name: string): string => `(double) a_${name}.length`,
    (text: string): string => `${text}.0`,
    ctx.errors,
  )
  const names = sig.params.map((p: Param): string => `a_${p.name}`)
  const typed = sig.params.map((p: Param): string => `${emitJavaHeld(p.type) ?? "Object"} a_${p.name}`)
  const args = emitTargetOutArgs(out, emitJavaPassed(sig, names))
  const write = vocabIsOptional(vocabValueType(sig.returns)) ? "writeOpt" : "write"
  const lines: string[] = [
    `  static byte[] _out_${sig.name}(${emitTargetFirst("_OutFault _of", typed)}) {`,
    `    return _of.${write}(${emitJavaQuote(sig.name)}, ${cap},`,
    `        (out, at) -> ${emitJavaQualified(ctx, sig)}(${args.join(", ")}));`,
    "  }",
  ]
  return lines.join("\n")
}

/**
 * A call of a function under test on values the test holds, and its result
 * as the test holds one: a refusal null, a null that is no refusal refused,
 * and an integer outside its contract type refused.
 */
const emitJavaCall = (ctx: EmitJavaContext, sig: FnSig, args: string[]): string => {
  if (sig.out !== null) {
    return `_out_${sig.name}(${emitTargetFirst("_of", args)})`
  }
  return emitJavaNorm(sig, `${emitJavaQualified(ctx, sig)}(${emitJavaPassed(sig, args).join(", ")})`)
}

/** A call's text as the value the test holds for `sig`'s result, which `emitJavaCall` describes. */
const emitJavaNorm = (sig: FnSig, call: string): string => {
  const ret = vocabValueType(sig.returns)
  const base = vocabBaseOf(ret)
  const name = emitJavaQuote(sig.name)
  const max = emitJavaMax(base)
  if (vocabIsIntType(ret)) {
    return max === null ? call : `_in(${name}, ${call}, ${max})`
  }
  if (ret === "bool" || ret === "f64") {
    return call
  }
  const got = `${vocabIsOptional(ret) ? "_opt" : "_got"}(${name}, ${call})`
  return max === null ? got : `_in(${name}, ${got}, ${max})`
}

/**
 * A class vector's call: each object is built first and bound as
 * `_obj_<name>`, and a result with a projection as `_proj`, failing the check
 * when either is null. An object's class is a top-level one in the package of
 * the module's class, whose static methods the makes and projections are.
 */
const emitJavaClassCall = (
  ctx: EmitJavaContext,
  sig: FnSig,
  given: string[],
  name: string,
  steps: string[],
): string => {
  const args = emitJavaPassed(sig, given)
  const at = emitJavaModule(ctx.c, sig.module ?? ctx.c.target.module)
  const segments = split(at, ".")
  // emitJavaModuleRefusal leaves only a class in a package: the prefix is the package and its dot.
  const own = segments.length > 0 ? segments[segments.length - 1] : ""
  const pkg = at.substring(0, at.length - own.length)
  for (const o of sig.objects ?? []) {
    const make = o.make === "new" ? `new ${pkg}${o.className}` : `${at}.${classesFnName(ctx.c, sig, "java", o.make)}`
    const made = `${make}(${classesMakeArgs(o, args).join(", ")})`
    emitJavaClassLet(steps, `_obj_${o.name}`, made, `${name}, ${emitJavaQuote(classesNull(o))}`)
  }
  const call = `${emitJavaQualified(ctx, sig)}(${classesCallArgs(sig, args, "_obj_").join(", ")})`
  const p = sig.project
  if (p === null) {
    return emitJavaNorm(sig, call)
  }
  emitJavaClassLet(steps, "_proj", call, `${name}, ${emitJavaQuote(`${sig.name} returned null`)}`)
  const read = classesProjectArgs(sig, args)
  const fn = classesFnName(ctx.c, sig, "java", p.call)
  return emitJavaNorm(
    sig,
    p.call.startsWith(".") ? `_proj.${fn}(${read.join(", ")})` : `${at}.${fn}(${emitTargetFirst("_proj", read)})`,
  )
}

/** Binds `v` to the object `made` answers, or fails the check with `fail`'s arguments. */
const emitJavaClassLet = (steps: string[], v: string, made: string, fail: string): void => {
  steps.push(`var ${v} = _made(${made});`)
  steps.push(`if (${v} == null) {`)
  steps.push(`  return _t.fail(${fail});`)
  steps.push("}")
}

/** An expression as a value where a value of type `want` goes (null: its own type). */
const emitJavaExpr = (ctx: EmitJavaContext, e: Expr, want: string | null): string => {
  if (e.kind === ExprKind.Var) {
    return emitJavaConv(`v_${e.name}`, emitJavaTypeOf(ctx, e), want)
  }
  if (e.kind === ExprKind.Call) {
    const sig = emitJavaFn(ctx, e.name)
    if (sig === null) {
      ctx.errors.push(`unknown function ${e.name}`)
      return ""
    }
    // typingCall checks a call's arity at extraction; this guards a contract built by hand.
    if (e.args.length !== sig.params.length) {
      ctx.errors.push(`${e.name} takes ${sig.params.length} arguments, got ${e.args.length}`)
      return ""
    }
    const args: string[] = []
    const params = sig.params
    for (let i = 0; i < e.args.length && i < params.length; i++) {
      args.push(emitJavaExpr(ctx, e.args[i], vocabValueType(params[i].type)))
    }
    return emitJavaConv(emitJavaCall(ctx, sig, args), vocabValueType(sig.returns), want)
  }
  if (e.kind === ExprKind.Let) {
    ctx.errors.push("a let may only open the assert")
    return ""
  }
  if (e.kind === ExprKind.Lit) {
    const lit = e.lit
    return lit === null ? "" : emitJavaLiteral(lit, want)
  }
  return emitJavaOp(ctx, e, want)
}

/** The ops on bytes and strings, which go through a helper; null for any other op. */
const emitJavaHelperOp = (ctx: EmitJavaContext, e: Expr): string | null => {
  const op = e.name
  if (op === "zeros") {
    return `_fill(0L, ${emitJavaArg(ctx, e, 0, null)})`
  }
  if (vocabHas(vocabWriteOps(), op)) {
    return `_intBytes(${emitJavaArg(ctx, e, 0, null)}, ${vocabByteWidth(op)}, ${vocabBigEndian(op)})`
  }
  if (vocabHas(vocabReadOps(), op)) {
    const read = `_bytesInt(_u, ${emitJavaArg(ctx, e, 0, null)}, ${vocabByteWidth(op)}, ${vocabBigEndian(op)})`
    return emitJavaWrap(read, vocabReadType(op))
  }
  if (op === "lower" || op === "upper") {
    const tail = op === "lower" ? ", 'A', 'Z', 32)" : ", 'a', 'z', -32)"
    return `_shiftCase(${emitJavaArg(ctx, e, 0, null)}${tail}`
  }
  // These ops' helpers are named for them.
  if (op === "utf8" || op === "ascii" || op === "strLen") {
    return `_${op}(${emitJavaArg(ctx, e, 0, null)})`
  }
  if (["fill", "flipBit", "charAt", "concat", "strConcat"].indexOf(op) >= 0) {
    return `_${op}(${emitJavaArg(ctx, e, 0, null)}, ${emitJavaArg(ctx, e, 1, null)})`
  }
  if (op === "slice") {
    const b = emitJavaArg(ctx, e, 0, null)
    return `_slice(${b}, ${emitJavaArg(ctx, e, 1, null)}, ${emitJavaArg(ctx, e, 2, null)})`
  }
  const bitwise = ["xor", "bitAnd", "bitOr"].indexOf(op)
  if (bitwise >= 0) {
    return `_bitwise(${emitJavaArg(ctx, e, 0, null)}, ${emitJavaArg(ctx, e, 1, null)}, ${bitwise})`
  }
  return null
}

/**
 * A comparison: arrays and strings by content, where a null equals only a
 * null, and a u64's order through its unsigned one.
 */
const emitJavaCompare = (ctx: EmitJavaContext, e: Expr, op: string): string => {
  const l = emitJavaArgType(ctx, e, 0)
  const r = emitJavaArgType(ctx, e, 1)
  const side = l === "null" ? r : l
  const equality = op === "==" || op === "!="
  const t: string | null = vocabIsIntType(side) ? emitJavaOperands(ctx, e) : null
  const a = emitJavaArg(ctx, e, 0, t)
  const b = emitJavaArg(ctx, e, 1, t)
  if (!equality && t !== null && t === "u64") {
    return `(Long.compareUnsigned(${a}, ${b}) ${op} 0)`
  }
  if (t !== null || (equality && (side === "bool" || side === "f64"))) {
    return `(${a} ${op} ${b})`
  }
  if (!equality) {
    ctx.errors.push(`Java cannot order ${l} and ${r} with ${op}`)
    return ""
  }
  return `${op === "==" ? "" : "!"}_same(${a}, ${b})`
}

/** An operator application. */
const emitJavaOp = (ctx: EmitJavaContext, e: Expr, want: string | null): string => {
  const op = e.name
  const viaHelper = emitJavaHelperOp(ctx, e)
  if (viaHelper !== null) {
    return emitJavaConv(viaHelper, emitJavaTypeOf(ctx, e), want)
  }
  if (op === "len") {
    return emitJavaConv(`_len(${emitJavaArg(ctx, e, 0, null)})`, "i32", want)
  }
  if (op === "unwrap") {
    return `_u.get(${emitJavaArg(ctx, e, 0, null)})`
  }
  if (op === "isNull") {
    return `(${emitJavaArg(ctx, e, 0, null)} == null)`
  }
  if (op === "notNull") {
    return `(${emitJavaArg(ctx, e, 0, null)} != null)`
  }
  if (op === "+" || op === "-" || op === "*") {
    const t = emitJavaOperands(ctx, e)
    // Java's long arithmetic wraps, and its low bits are the narrower type's.
    const sum = `(${emitJavaArg(ctx, e, 0, t)} ${op} ${emitJavaArg(ctx, e, 1, t)})`
    return emitJavaConv(emitJavaWrap(sum, t), t, want)
  }
  if (op === "%") {
    const t = emitJavaOperands(ctx, e)
    const helper = t === "u64" ? "_remUnsigned" : "_rem"
    return emitJavaConv(`${helper}(${emitJavaArg(ctx, e, 0, t)}, ${emitJavaArg(ctx, e, 1, t)})`, t, want)
  }
  if (op === "<" || op === "<=" || op === ">" || op === ">=" || op === "==" || op === "!=") {
    return emitJavaCompare(ctx, e, op)
  }
  if (op === "and" || op === "or") {
    const parts: string[] = []
    for (let i = 0; i < e.args.length; i++) {
      parts.push(emitJavaArg(ctx, e, i, null))
    }
    return `(${parts.join(op === "and" ? " && " : " || ")})`
  }
  if (op === "not") {
    return `(!${emitJavaArg(ctx, e, 0, null)})`
  }
  if (op === "implies") {
    return `(!${emitJavaArg(ctx, e, 0, null)} || ${emitJavaArg(ctx, e, 1, null)})`
  }
  ctx.errors.push(`Java has no spelling for the op ${op}`)
  return ""
}

/** Locals for the lets that open `assert`, pushed onto `out`; answers the expression they scope over. */
const emitJavaBindings = (ctx: EmitJavaContext, assert: Expr, indent: string, out: string[]): Expr => {
  let e = assert
  while (e.kind === ExprKind.Let) {
    for (const b of e.binds) {
      const ty = emitJavaTypeOf(ctx, b.value)
      const held = emitJavaHeld(ty)
      if (held === null) {
        ctx.errors.push(`Java cannot hold the let ${b.name}, of type ${ty}`)
      }
      out.push(`${indent}${held ?? ""} v_${b.name} = ${emitJavaExpr(ctx, b.value, null)};`)
      typeEnvBind(ctx.env, b.name, ty)
    }
    const body = e.body
    if (body === null) {
      return e
    }
    e = body
  }
  return e
}

/**
 * Text for a `//` comment. Java reads `\u` escapes before it reads comments
 * (JLS §3.3), so one in a quote could end the line or refuse to compile: a
 * space goes between the two.
 *
 * @param s one line of text
 * @returns it with every `\u` written `\ u`
 */
export const emitJavaCommentText = (s: string): string => {
  return split(s, "\\u").join("\\ u")
}

/** Lines as a `//` comment, an empty one as a bare `//`. */
const emitJavaComment = (lines: string[], indent: string): string =>
  lines.map((l: string): string => (l === "" ? `${indent}//` : `${indent}// ${emitJavaCommentText(l)}`)).join("\n")

/** A clause's check as the method of its own nested class `_C<i>`, under the requirements it covers. */
const emitJavaClause = (ctx: EmitJavaContext, k: Clause, i: i32, body: string[]): string => {
  const lines: string[] = [emitJavaComment(emitClauseLines(ctx.c, k), "  ")]
  lines.push(`  static final class _C${i} {`)
  lines.push(`    static boolean ${emitClauseFn(k)}(_Suite _t) throws Throwable {`)
  for (const l of body) {
    lines.push(`      ${l}`)
  }
  lines.push("    }")
  lines.push("  }")
  return lines.join("\n")
}

/** A vector clause's check, as the lines of its method. */
const emitJavaVector = (ctx: EmitJavaContext, k: Clause): string[] => {
  const sig = emitJavaFn(ctx, k.call)
  const expect = k.expect
  if (sig === null || expect === null) {
    ctx.errors.push(`${k.id}: no function ${k.call} or no expected value`)
    return []
  }
  const name = emitJavaQuote(emitTestName(k))
  const it = k.iterate
  if ((it?.slow ?? false) && !ctx.opts.slow) {
    return [`return _t.skip(${name}, "${EMIT_SLOW_SKIP}");`]
  }
  // literalsSettleVector checks a vector's arity at extraction; this guards a contract built by hand.
  if (k.args.length !== sig.params.length) {
    ctx.errors.push(`${k.id}: ${k.call} takes ${sig.params.length} arguments, got ${k.args.length}`)
    return []
  }
  const args: string[] = []
  const params = sig.params
  for (let i = 0; i < k.args.length && i < params.length; i++) {
    args.push(emitJavaVecArg(ctx, k.args[i], params[i].type))
  }
  const steps: string[] = []
  const writes = emitTargetOutFns(ctx.c.functions, [k]).length > 0
  if (writes) {
    steps.push("_OutFault _of = new _OutFault();")
  }
  if (it !== null) {
    for (const step of emitJavaIterate(ctx, k, sig, args, name)) {
      steps.push(step)
    }
  }
  let call = "it_r"
  if (it === null) {
    call = classesIn(sig) ? emitJavaClassCall(ctx, sig, args, name, steps) : emitJavaCall(ctx, sig, args)
  }
  if (writes) {
    if (it === null) {
      steps.push(`${emitJavaHeld(sig.returns) ?? ""} o_r = ${call};`)
      call = "o_r"
    }
    steps.push("if (!_of.why.isEmpty()) {")
    steps.push(`  return _t.fail(${name}, _of.why);`)
    steps.push("}")
  }
  const ret = vocabValueType(sig.returns)
  const base = vocabBaseOf(ret)
  let body = ""
  const tr = k.truncate
  if (ret === "bytes" && tr !== null) {
    body = `_t.eqStr(${name}, _hexPrefix(${call}, ${tr.bytes}), ${emitJavaHexText(expect)})`
  } else if (base === "bytes") {
    const want = expect.kind === LitKind.Null ? '"null"' : emitJavaHexText(expect)
    body = `_t.eqStr(${name}, _hexOf(${call}), ${want})`
  } else if (ret === "bool") {
    body = `_t.eqBool(${name}, ${call}, ${expect.flag ? "true" : "false"})`
  } else if (vocabIsIntType(ret)) {
    body = `_t.eqInt(${name}, ${call}, ${emitJavaIntLit(expect.text, ret)}, ${ret === "u64"})`
  } else if (ret === "f64") {
    body = emitJavaVectorF64(k, expect, name, call)
  } else if (ret === "string") {
    body = `_t.eqStr(${name}, ${call}, ${emitJavaQuote(expect.text)})`
  } else if (ret === "string?") {
    const want = expect.kind === LitKind.Null ? "null" : `"${expect.text}"`
    body = `_t.eqStr(${name}, _strOrNull(${call}), ${emitJavaQuote(want)})`
  } else if (vocabIsWordType(base)) {
    const want = expect.kind === LitKind.Null ? "null" : emitWordsWant(expect)
    body = `_t.eqStr(${name}, _wordsOf(${call}, ${base.substring(5, 7)}), ${emitJavaQuote(want)})`
  } else {
    ctx.errors.push(`${k.id}: Java cannot check a ${sig.returns} result`)
  }
  steps.push(`return ${body};`)
  return steps
}

/**
 * An iterated vector's calls, up to the last result bound as `it_r`: the
 * arguments (`it_a<i>`, by position) start as the vector's and are rebound
 * to its `next` after each call; a null result at any step fails the clause,
 * naming the step.
 */
const emitJavaIterate = (ctx: EmitJavaContext, k: Clause, sig: FnSig, args: string[], name: string): string[] => {
  const it = k.iterate
  if (it === null) {
    return []
  }
  const n = it.names.length
  // shapeIterate refuses names, next and parameters of different counts at extraction; this guards a contract built by hand.
  if (it.next.length !== n || sig.params.length !== n) {
    ctx.errors.push(
      `${k.id}: the iterate has ${n} names and ${it.next.length} next for ${sig.params.length} parameters`,
    )
    return []
  }
  const lines: string[] = []
  const vars: string[] = []
  const params = sig.params
  for (let i = 0; i < it.names.length && i < params.length && i < args.length; i++) {
    const p = params[i]
    const a = args[i]
    const t = emitJavaHeld(p.type) ?? ""
    vars.push(`it_a${i}`)
    lines.push(`${t} it_a${i} = ${a};`)
  }
  const optional = vocabIsOptional(vocabValueType(sig.returns))
  const held = emitJavaHeld(sig.returns) ?? ""
  lines.push(`for (long it_i = 1; it_i < ${it.count}L; it_i++) {`)
  lines.push(`  ${held} it_s = ${emitJavaCall(ctx, sig, vars)};`)
  if (optional) {
    lines.push("  if (it_s == null) {")
    lines.push(`    return _t.fail(${name}, "step " + it_i + " of ${it.count}: ${sig.name} returned null");`)
    lines.push("  }")
  }
  const next = it.next
  for (let i = 0; i < next.length && i < params.length; i++) {
    const e = next[i]
    const p = params[i]
    const v = e.kind === ExprKind.Call ? "it_s" : `it_a${toI32(it.names.indexOf(e.name))}`
    lines.push(`  ${emitJavaHeld(p.type) ?? ""} it_n${i} = ${v};`)
  }
  for (let i = 0; i < it.next.length; i++) {
    lines.push(`  it_a${i} = it_n${i};`)
  }
  lines.push("}")
  lines.push(`${held} it_r = ${emitJavaCall(ctx, sig, vars)};`)
  if (optional) {
    lines.push("if (it_r == null) {")
    lines.push(`  return _t.fail(${name}, "step ${it.count} of ${it.count}: ${sig.name} returned null");`)
    lines.push("}")
  }
  return lines
}

/**
 * An f64 vector's check: bit for bit, or within its tolerance; a
 * non-finite expected value is checked bit for bit whatever the tolerance.
 */
const emitJavaVectorF64 = (k: Clause, expect: Literal, name: string, call: string): string => {
  const want = emitJavaF64(expect.text, expect.bits)
  const tol = k.tolerance
  if (tol === null || !emitF64IsFinite(expect.text, expect.bits)) {
    return `_t.eqF64Bits(${name}, ${call}, ${want})`
  }
  if (!tol.isUlps) {
    return `_t.nearF64(${name}, ${call}, ${want}, ${emitJavaF64(tol.abs, null)})`
  }
  return `_t.nearUlpsF64(${name}, ${call}, ${want}, ${tol.ulps}L)`
}

/** One forall variable's sample table, as an array: integers and bools as they are, bytes as hex, strings quoted. */
const emitJavaTable = (
  ctx: EmitJavaContext,
  name: string,
  type: string,
  j: i32,
  samples: Sample[],
  out: string[],
): void => {
  const elem = type === "bytes" ? "String" : (emitJavaHeld(type) ?? "")
  const vals: string[] = []
  for (const s of samples) {
    // The sampler gives every sample a value for each variable; this guards a table built by hand.
    if (j < 0 || j >= s.args.length) {
      emitJavaAddOnce(ctx.errors, `a sample has no value for ${name}`)
      return
    }
    const lit = s.args[j]
    vals.push(type === "bytes" ? emitJavaHexText(lit) : emitJavaLiteral(lit, type))
  }
  out.push(`${elem}[] table_${name} = {`)
  for (const v of vals) {
    out.push(`  ${v},`)
  }
  out.push("};")
}

/** A property clause's check, as the lines of its method: a loop over its baked samples. */
const emitJavaProperty = (ctx: EmitJavaContext, k: Clause, samples: Sample[]): string[] => {
  const name = emitJavaQuote(emitTestName(k))
  const count = samples.length
  const out: string[] = []
  const assert = k.assert
  if (count === 0 || assert === null) {
    return [`return _t.skip(${name}, "no samples");`]
  }
  for (let j = 0; j < k.forall.length; j++) {
    const v = k.forall[j]
    emitJavaTable(ctx, v.name, v.type, j, samples, out)
  }
  const undefinedWhy = emitUndefinedWhy(assert)
  out.push(`for (int _i = 0; _i < ${count}; _i++) {`)
  ctx.env = new TypeEnv(ctx.c.functions, true)
  const shown: string[] = []
  for (const v of k.forall) {
    typeEnvBind(ctx.env, v.name, v.type)
    const cell = `table_${v.name}[_i]`
    const held = emitJavaHeld(v.type) ?? ""
    out.push(`  ${held} v_${v.name} = ${v.type === "bytes" ? `_h(${cell})` : cell};`)
    if (v.type === "bytes" || v.type === "string") {
      shown.push(`"len(${v.name}) = " + ${v.type === "bytes" ? "_len" : "_strLen"}(v_${v.name})`)
    } else {
      shown.push(`"${v.name} = " + ${v.type === "bool" ? `v_${v.name}` : `_show(v_${v.name}, ${v.type === "u64"})`}`)
    }
  }
  if (undefinedWhy !== null) {
    out.push("  _Unwrap _u = new _Unwrap();")
  }
  const writes = emitTargetOutFns(ctx.c.functions, [k]).length > 0
  if (writes) {
    out.push("  _OutFault _of = new _OutFault();")
  }
  const body = emitJavaBindings(ctx, assert, "  ", out)
  out.push(`  boolean _holds = ${emitJavaExpr(ctx, body, null)};`)
  // A write out of bounds is said first: what the sample then compared is not the function's.
  const fault = writes ? "!_of.why.isEmpty() || " : ""
  const why = writes ? "!_of.why.isEmpty() ? _of.why : " : ""
  if (undefinedWhy !== null) {
    out.push(`  if (${fault}_u.saw || !_holds) {`)
    out.push(`    String _why = ${why}_u.saw ? ${emitJavaQuote(undefinedWhy)} : "the assertion is false";`)
  } else {
    out.push(`  if (${fault}!_holds) {`)
    out.push(`    String _why = ${why}"the assertion is false";`)
  }
  out.push(`    String _where = ${shown.length === 0 ? '""' : shown.join(' + ", " + ')};`)
  out.push(`    return _t.fail(${name}, "sample " + (_i + 1) + " of ${count} (" + _where + "): " + _why);`)
  out.push("  }")
  out.push("}")
  out.push(`return _t.ok(${emitJavaQuote(`${emitTestName(k)} — ${count} samples`)});`)
  return out
}

/** The suite's class, the checks' interface, and every helper a check calls, inside the test's class. */
const EMIT_JAVA_RUNTIME: string = `  // _Suite is one PASS, FAIL or SKIP line per check, then a tally: nish/testing's transcript.
  static final class _Suite {
    final String name;
    int passed = 0;
    int failed = 0;
    int skipped = 0;
    final java.util.List<String> failures = new java.util.ArrayList<>();
    String detail = "";

    _Suite(String name) {
      this.name = name;
    }

    boolean ok(String name) {
      passed++;
      _say("PASS  " + name);
      return true;
    }

    boolean fail(String name, String detail) {
      failed++;
      failures.add(name);
      this.detail = detail;
      _say("FAIL  " + name);
      if (!detail.isEmpty()) {
        _say("      " + detail);
      }
      return false;
    }

    boolean skip(String name, String reason) {
      skipped++;
      detail = reason;
      _say("SKIP  " + name + " (" + reason + ")");
      return true;
    }

    int done() {
      if (!failures.isEmpty()) {
        _say("failed: " + String.join(", ", failures));
      }
      _say(name + ": " + passed + " passed, " + failed + " failed, " + skipped + " skipped");
      return failed > 0 ? 1 : 0;
    }

    boolean eqStr(String name, String actual, String expected) {
      return actual.equals(expected)
          ? ok(name)
          : fail(name, "expected \\"" + expected + "\\", got \\"" + actual + "\\"");
    }

    boolean eqInt(String name, long actual, long expected, boolean unsigned) {
      return actual == expected
          ? ok(name)
          : fail(name, "expected " + _show(expected, unsigned) + ", got " + _show(actual, unsigned));
    }

    boolean eqBool(String name, boolean actual, boolean expected) {
      return actual == expected ? ok(name) : fail(name, "expected " + expected + ", got " + actual);
    }

    boolean eqF64Bits(String name, double actual, double expected) {
      return Double.doubleToRawLongBits(actual) == Double.doubleToRawLongBits(expected)
          ? ok(name)
          : fail(name, "expected " + _f64s(expected) + ", got " + _f64s(actual) + " (other binary64 bits)");
    }

    boolean nearF64(String name, double actual, double expected, double tolerance) {
      return Math.abs(actual - expected) <= tolerance
          ? ok(name)
          : fail(name, "expected " + _f64s(expected) + " +/- " + _f64s(tolerance) + ", got " + _f64s(actual));
    }

    boolean nearUlpsF64(String name, double actual, double expected, long ulps) {
      long a = _ordered(actual);
      long b = _ordered(expected);
      long apart = a > b ? a - b : b - a;
      return !Double.isNaN(actual) && !Double.isNaN(expected) && Long.compareUnsigned(apart, ulps) <= 0
          ? ok(name)
          : fail(name, "expected " + _f64s(expected) + " within " + ulps + " ulps, got " + _f64s(actual));
    }
  }

  // _Check is a clause's check: whether it passed, or was skipped.
  interface _Check {
    boolean run(_Suite _t) throws Throwable;
  }

  // _Refused is a result no value of its contract type: what it says is the check's detail.
  static final class _Refused extends RuntimeException {
    private static final long serialVersionUID = 1L;

    _Refused(String why) {
      super(why);
    }
  }

  // The transcript is UTF-8 with \\n line ends on every platform, whatever System.out is set to.
  private static final java.io.PrintStream _out =
      new java.io.PrintStream(
          new java.io.FileOutputStream(java.io.FileDescriptor.out), true, java.nio.charset.StandardCharsets.UTF_8);

  static void _say(String line) {
    _out.print(line + "\\n");
    _out.flush();
  }

  // _run is a clause's check; one that throws fails, with what it threw.
  static boolean _run(_Suite t, _Check check, String name) {
    try {
      return check.run(t);
    } catch (_Refused e) {
      return t.fail(name, e.getMessage());
    } catch (Throwable e) {
      return t.fail(name, "panicked: " + e.toString().replace('\\r', ' ').replace('\\n', ' '));
    }
  }

  static String _show(long n, boolean unsigned) {
    return unsigned ? Long.toUnsignedString(n) : Long.toString(n);
  }

  // _f64s is x as the other emitted tests show an f64: NaN, inf, a decimal
  // with a fraction from 1e-4 up to 1e16, else the shortest exponent form.
  static String _f64s(double x) {
    if (Double.isNaN(x)) {
      return "NaN";
    }
    String sign = Double.doubleToRawLongBits(x) < 0 ? "-" : "";
    double a = Math.abs(x);
    if (Double.isInfinite(a)) {
      return sign + "inf";
    }
    if (a == 0) {
      return sign + "0.0";
    }
    java.math.BigDecimal exact = new java.math.BigDecimal(a);
    java.math.BigDecimal d = exact;
    for (int p = 1; p <= 17; p++) {
      d = exact.round(new java.math.MathContext(p, java.math.RoundingMode.HALF_EVEN));
      if (d.doubleValue() == a) {
        break;
      }
    }
    d = d.stripTrailingZeros();
    if (a >= 1e-4 && a < 1e16) {
      String s = d.toPlainString();
      return sign + (s.indexOf('.') < 0 ? s + ".0" : s);
    }
    String digits = d.unscaledValue().toString();
    String tail = digits.length() > 1 ? "." + digits.substring(1) : "";
    return sign + digits.charAt(0) + tail + "e" + (d.precision() - d.scale() - 1);
  }

  // _ordered is x's place on the line of binary64 bit patterns, where -0 meets +0.
  static long _ordered(double x) {
    long n = Double.doubleToRawLongBits(x);
    return n < 0 ? -(n & 0x7fffffffffffffffL) : n;
  }

  static String _cat(String... pieces) {
    return String.join("", pieces);
  }

  static byte[] _h(String s) {
    byte[] out = new byte[s.length() / 2];
    for (int i = 0; i < out.length; i++) {
      out[i] = (byte) ((Character.digit(s.charAt(2 * i), 16) << 4) | Character.digit(s.charAt(2 * i + 1), 16));
    }
    return out;
  }

  static String _hexOf(byte[] b) {
    if (b == null) {
      return "null";
    }
    StringBuilder s = new StringBuilder(2 * b.length);
    for (byte x : b) {
      s.append(Character.forDigit((x >> 4) & 15, 16)).append(Character.forDigit(x & 15, 16));
    }
    return s.toString();
  }

  static String _hexPrefix(byte[] b, int n) {
    if (b.length < n) {
      return "a " + b.length + "-byte result, shorter than the " + n + " bytes it is truncated to";
    }
    return _hexOf(java.util.Arrays.copyOf(b, n));
  }

  static String _strOrNull(String s) {
    return s == null ? "null" : "\\"" + s + "\\"";
  }

  static long[] _w64(String text) {
    if (text.isEmpty()) {
      return new long[0];
    }
    String[] words = text.split(" ");
    long[] out = new long[words.length];
    for (int i = 0; i < out.length; i++) {
      out[i] = Long.parseUnsignedLong(words[i], 16);
    }
    return out;
  }

  static int[] _w16(String text) {
    long[] wide = _w64(text);
    int[] out = new int[wide.length];
    for (int i = 0; i < out.length; i++) {
      out[i] = (int) wide[i];
    }
    return out;
  }

  // _wordsOf is a word array as its failure shows it, each word at its full width in hex.
  static String _wordsOf(long[] w, int bits) {
    if (w == null) {
      return "null";
    }
    StringBuilder s = new StringBuilder("[");
    for (int i = 0; i < w.length; i++) {
      s.append(i == 0 ? "" : " ");
      for (int at = bits - 4; at >= 0; at -= 4) {
        s.append(Character.forDigit((int) (w[i] >>> at) & 15, 16));
      }
    }
    return s.append("]").toString();
  }

  static String _wordsOf(int[] w, int bits) {
    return w == null ? "null" : _wordsOf(java.util.Arrays.stream(w).asLongStream().toArray(), bits);
  }

  // _got is a result that is no optional, so never null.
  static <T> T _got(String fn, T x) {
    if (x == null) {
      throw new _Refused(fn + " returned null, which is no value of its type");
    }
    return x;
  }

  // _opt is a refusing result as a nullable reference: null for the refusal.
  static <T> T _opt(String fn, java.util.Optional<T> x) {
    if (x == null) {
      throw new _Refused(fn + " returned null, where a refusal is Optional.empty()");
    }
    return x.orElse(null);
  }

  // _in is an unsigned result in the wider signed type that holds it: one outside 0 to max is refused.
  static long _in(String fn, long x, long max) {
    if (x < 0 || x > max) {
      throw new _Refused(fn + " returned " + x + ", outside 0 to " + max);
    }
    return x;
  }

  static long[] _in(String fn, long[] w, long max) {
    for (int i = 0; w != null && i < w.length; i++) {
      _in(fn, w[i], max);
    }
    return w;
  }

  static int[] _in(String fn, int[] w, long max) {
    for (int i = 0; w != null && i < w.length; i++) {
      _in(fn, w[i], max);
    }
    return w;
  }

  // _same is equality by content: a null equals only a null.
  static boolean _same(Object a, Object b) {
    return java.util.Objects.deepEquals(a, b);
  }

  // An integer wrapped to each type, as the long that holds it.
  static long _i8(long x) {
    return (byte) x;
  }

  static long _u8(long x) {
    return x & 0xffL;
  }

  static long _i16(long x) {
    return (short) x;
  }

  static long _u16(long x) {
    return x & 0xffffL;
  }

  static long _i32(long x) {
    return (int) x;
  }

  static long _u32(long x) {
    return x & 0xffffffffL;
  }

  // _rem is a % b, and 0 when b is 0.
  static long _rem(long a, long b) {
    return b == 0 ? 0 : a % b;
  }

  static long _remUnsigned(long a, long b) {
    return b == 0 ? 0 : Long.remainderUnsigned(a, b);
  }

  static long _len(byte[] b) {
    return b.length;
  }

  // _windowLen is the length of the window _window last laid out.
  static int _windowLen = 0;

  // _window is b between guard bytes, three on each side: passed with the offset 3 and _windowLen.
  static byte[] _window(byte[] b) {
    byte[] w = new byte[b.length + 6];
    java.util.Arrays.fill(w, 0, 3, (byte) 0xa5);
    System.arraycopy(b, 0, w, 3, b.length);
    java.util.Arrays.fill(w, b.length + 3, w.length, (byte) 0x5a);
    _windowLen = b.length;
    return w;
  }

  // _slice is b from lo up to hi, both kept within it, and empty when hi is below lo.
  static byte[] _slice(byte[] b, long lo, long hi) {
    int from = (int) Math.max(0, Math.min(lo, b.length));
    int to = (int) Math.max(from, Math.min(hi, b.length));
    return java.util.Arrays.copyOfRange(b, from, to);
  }

  // _fill is n bytes, each v's low one; none when n is negative.
  static byte[] _fill(long v, long n) {
    byte[] out = new byte[(int) Math.max(0, n)];
    java.util.Arrays.fill(out, (byte) v);
    return out;
  }

  // _flipBit is b with one bit flipped, its index taken modulo the bits b has.
  static byte[] _flipBit(byte[] b, long bit) {
    byte[] out = b.clone();
    if (out.length > 0) {
      long at = Math.floorMod(bit, 8L * out.length);
      out[(int) (at >> 3)] ^= (byte) (1 << (at & 7));
    }
    return out;
  }

  // _bitwise is a and b xored (k is 0), anded (1) or ored (2), the shorter read as if zeros followed it.
  static byte[] _bitwise(byte[] a, byte[] b, int k) {
    byte[] out = new byte[Math.max(a.length, b.length)];
    for (int i = 0; i < out.length; i++) {
      int x = i < a.length ? a[i] : 0;
      int y = i < b.length ? b[i] : 0;
      out[i] = (byte) (k == 0 ? x ^ y : k == 1 ? x & y : x | y);
    }
    return out;
  }

  // _intBytes is n's low w bytes, two's complement, the most significant first when be is true.
  static byte[] _intBytes(long n, int w, boolean be) {
    byte[] out = new byte[w];
    for (int i = 0; i < w; i++) {
      out[be ? w - 1 - i : i] = (byte) (n >> (8 * i));
    }
    return out;
  }

  // _bytesInt is the integer in b's w bytes; at another length it marks u and stands in 0.
  static long _bytesInt(_Unwrap u, byte[] b, int w, boolean be) {
    if (b.length != w) {
      u.saw = true;
      return 0;
    }
    long n = 0;
    for (int i = 0; i < w; i++) {
      n = (n << 8) | (b[be ? i : w - 1 - i] & 0xffL);
    }
    return n;
  }

  // _utf8 is a string's UTF-8; one with half a surrogate pair has none.
  static byte[] _utf8(String s) {
    try {
      java.nio.ByteBuffer b =
          java.nio.charset.StandardCharsets.UTF_8.newEncoder().encode(java.nio.CharBuffer.wrap(s));
      byte[] out = new byte[b.remaining()];
      b.get(out);
      return out;
    } catch (java.nio.charset.CharacterCodingException e) {
      throw new _Refused("a string with half a surrogate pair, which has no UTF-8");
    }
  }

  static long _strLen(String s) {
    return _utf8(s).length;
  }

  // _charAt is the byte of s's UTF-8 at i as a string: "" outside it, U+FFFD for one that is not ASCII.
  static String _charAt(String s, long i) {
    byte[] b = _utf8(s);
    if (i < 0 || i >= b.length) {
      return "";
    }
    byte x = b[(int) i];
    return x < 0 ? "\\ufffd" : String.valueOf((char) x);
  }

  // _ascii is bytes as the ASCII text they are, or null when one is not ASCII.
  static String _ascii(byte[] b) {
    for (byte x : b) {
      if (x < 0) {
        return null;
      }
    }
    return new String(b, java.nio.charset.StandardCharsets.US_ASCII);
  }

  // _shiftCase is s with each character from lo to hi moved by delta.
  static String _shiftCase(String s, char lo, char hi, int delta) {
    StringBuilder out = new StringBuilder(s.length());
    for (int i = 0; i < s.length(); i++) {
      char c = s.charAt(i);
      out.append(c >= lo && c <= hi ? (char) (c + delta) : c);
    }
    return out.toString();
  }

  static byte[] _concat(byte[] a, byte[] b) {
    byte[] out = java.util.Arrays.copyOf(a, a.length + b.length);
    System.arraycopy(b, 0, out, a.length, b.length);
    return out;
  }

  static String _strConcat(String a, String b) {
    return a + b;
  }

  // _Unwrap is what a sample's unwraps and reads saw: one of a null, or of
  // bytes at another length, marks it and stands in an empty value.
  static final class _Unwrap {
    boolean saw = false;

    byte[] get(byte[] x) {
      saw |= x == null;
      return x == null ? new byte[0] : x;
    }

    String get(String x) {
      saw |= x == null;
      return x == null ? "" : x;
    }

    int[] get(int[] x) {
      saw |= x == null;
      return x == null ? new int[0] : x;
    }

    long[] get(long[] x) {
      saw |= x == null;
      return x == null ? new long[0] : x;
    }
  }

  interface _Write {
    int into(byte[] out, int at);
  }

  interface _WriteOpt {
    java.util.OptionalInt into(byte[] out, int at);
  }

  // _OutFault is what the out buffers a check handed out showed wrong: the first fault, or "".
  static final class _OutFault {
    String why = "";

    byte[] note(String why) {
      if (this.why.isEmpty()) {
        this.why = why;
      }
      return new byte[0];
    }

    // write is the bytes fn wrote.
    byte[] write(String fn, double room, _Write call) {
      return writeOpt(fn, room, (out, at) -> java.util.OptionalInt.of(call.into(out, at)));
    }

    // writeOpt is the bytes fn wrote, or null when it refused: call(out, at)
    // with at = 5 and 5 more bytes after its capacity, all guards.
    byte[] writeOpt(String fn, double room, _WriteOpt call) {
      if (!(room <= 1048576)) {
        String shown =
            Double.isNaN(room) || Double.isInfinite(room)
                ? Double.toString(room)
                : java.math.BigDecimal.valueOf(room).stripTrailingZeros().toPlainString();
        return note(fn + "'s capacity is " + shown + " on this sample, not at most 2^20");
      }
      int last = 5 + (int) room;
      byte[] out = new byte[last + 5];
      java.util.Arrays.fill(out, (byte) 0xa5);
      java.util.OptionalInt got = call.into(out, 5);
      if (got == null) {
        throw new _Refused(fn + " returned null, where a refusal is OptionalInt.empty()");
      }
      if (!got.isPresent()) {
        return null;
      }
      int end = got.getAsInt();
      if (end < 5 || end > last) {
        return note(fn + " returned end " + end + " outside [at, at + capacity] = [5, " + last + "]");
      }
      for (int i = 0; i < out.length; i++) {
        if ((i < 5 || i >= end) && out[i] != (byte) 0xa5) {
          return note(fn + " wrote outside [at, end) = [5, " + end + "), at " + i);
        }
      }
      return java.util.Arrays.copyOfRange(out, 5, end);
    }
  }`

const EMIT_JAVA_JUNIT: string = `  // _junit is a clause's check as a JUnit test: a failure fails it with its
  // detail, and a check that skipped aborts it, which JUnit reports as skipped.
  static void _junit(_Check check, String name) {
    _Suite t = new _Suite(name);
    if (!_run(t, check, name)) {
      org.junit.jupiter.api.Assertions.fail(t.detail);
    }
    org.junit.jupiter.api.Assumptions.assumeTrue(t.skipped == 0, t.detail);
  }`

/** How many clauses one method runs: a method's code is at most 65535 bytes (JVMS §4.7.3). */
const EMIT_JAVA_PART: i32 = 500

/** `main`: every clause run in order, then the end line with the nonce `spec run` passes. */
const emitJavaMain = (c: Contract): string => {
  const parts: string[] = []
  const lines: string[] = []
  for (let i = 0; i < c.clauses.length; i++) {
    const k = c.clauses[i]
    if (i % EMIT_JAVA_PART === 0) {
      const p = parts.length
      if (p > 0) {
        lines.push("  }\n")
      }
      parts.push(`    _part${p}(t, ran);`)
      lines.push(`  static void _part${p}(_Suite t, StringBuilder ran) {`)
    }
    const run = `_run(t, _C${i}::${emitClauseFn(k)}, ${emitJavaQuote(emitTestName(k))})`
    lines.push(`    ran.append(${run} ? '1' : '0');`)
  }
  if (parts.length > 0) {
    lines.push("  }\n")
  }
  lines.push("  public static void main(String[] args) {")
  lines.push(`    _Suite t = new _Suite(${emitJavaQuote(c.contract)});`)
  lines.push("    StringBuilder ran = new StringBuilder();")
  for (const p of parts) {
    lines.push(p)
  }
  lines.push("    int code = t.done();")
  lines.push('    _say("vector-done " + (args.length > 0 ? args[0] : "-") + " " + ran);')
  lines.push("    System.exit(code);")
  lines.push("  }")
  return lines.join("\n")
}

/** A clause's JUnit test, a method named as its check. */
const emitJavaJunit = (k: Clause, i: i32): string => {
  const fn = emitClauseFn(k)
  return `  @org.junit.jupiter.api.Test\n  void ${fn}() {\n    _junit(_C${i}::${fn}, ${emitJavaQuote(emitTestName(k))});\n  }`
}

/**
 * The whole Java test for a contract: a header naming the contract's sha256,
 * then one class (`emitJavaClass`) with the suite and helpers, one check per
 * clause under the requirements it covers, `main`, and with the junit
 * harness one `@Test` method per clause. Each check is a nested class of its
 * own, so no contract is too large for one class file's constants.
 *
 * @param c the contract, already checked
 * @param table the property samples `checkContract` chose
 * @param opts the header's regenerate command and the contract's sha256
 * @param harness `standalone` or `junit`
 * @returns the test's text, or every reason Java cannot express the contract
 */
export const emitJavaProgram = (
  c: Contract,
  table: SampleTable,
  opts: EmitOptions,
  harness: string,
): Result<string, string[]> => {
  const refused = emitJavaRefusals(c)
  if (refused.length > 0) {
    return Err(refused)
  }
  const ctx = new EmitJavaContext(c, opts)
  const parts: string[] = []
  parts.push(`${emitJavaComment(emitHeaderLines(c, opts), "")}\n\nfinal class ${emitJavaClass(c)} {`)
  for (let i = 0; i < c.clauses.length; i++) {
    const k = c.clauses[i]
    const body =
      k.kind === ClauseKind.Vector ? emitJavaVector(ctx, k) : emitJavaProperty(ctx, k, checkSamplesOf(table, k.id))
    parts.push(emitJavaClause(ctx, k, i, body))
  }
  for (const f of emitTargetOutFns(c.functions, c.clauses)) {
    const buffer = f.out
    if (buffer !== null) {
      parts.push(emitJavaOutFn(ctx, f, buffer))
    }
  }
  if (ctx.errors.length > 0) {
    return Err(ctx.errors)
  }
  parts.push(emitJavaMain(c))
  if (harness === "junit") {
    for (let i = 0; i < c.clauses.length; i++) {
      parts.push(emitJavaJunit(c.clauses[i], i))
    }
    parts.push(EMIT_JAVA_JUNIT)
  }
  if (classesUsed(c)) {
    parts.push(EMIT_JAVA_MADE)
  }
  parts.push(EMIT_JAVA_RUNTIME)
  return Ok(`${parts.join("\n\n")}\n}\n`)
}
