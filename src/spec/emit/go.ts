/**
 * `spec/emit/go` — a contract and its samples as a Go test.
 *
 * The test is one `package main` file that builds with `go build` and the
 * standard library alone: run, it checks every clause and prints the
 * transcript `vector spec run` judges, line for line what the Nish test
 * prints. With the gotest harness it also defines one
 * `func Test_<clause>(*testing.T)` per clause, so `go test` runs the same
 * checks.
 *
 * The functions under test are found by the language table's rules: each
 * name in exported MixedCaps (or the contract's go override), called through
 * its module's import path, which `--package` places for `spec run`. A bytes
 * value is `[]byte`, a string `string`, an optional input `*[]byte` or
 * `*string`, nil when absent, and a refusing result `(T, error)`. The
 * contract's `+`, `-` and `*` wrap, as Go's do.
 */

import { langModuleIn, langNameIn } from "../../lang/names"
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
import { TypeEnv, typeEnvBind, typeIntBase, typeOf, typeOfInt } from "../contract/typing"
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
  classesGoNew,
  classesIn,
  classesMakeArgs,
  classesNull,
  classesProjectArgs,
  classesRefusals,
  classesUsed,
} from "./classes"
import {
  EmitOptions,
  emitClauseFn,
  emitClauseLines,
  emitHeaderLines,
  emitSortedUnique,
  emitTestName,
  emitUndefinedWhy,
} from "./emit"
import { EMIT_SLOW_SKIP, emitF64IsFinite, emitHexText, emitWordsList, emitWordsWant } from "./lit"
import {
  SHRINK_GO,
  shrinkAlphabet,
  shrinkBits,
  shrinkDown,
  shrinkFn,
  shrinkLeast,
  shrinkTo,
  shrinkWanted,
} from "./shrink"
import {
  emitTargetCalled,
  emitTargetCapacity,
  emitTargetFirst,
  emitTargetOutArgs,
  emitTargetOutFns,
  emitTargetSequenceRefusals,
  emitTargetWindowArgs,
} from "./target"

/** What emitting one Go test has gathered so far. */
class EmitGoContext {
  c: Contract
  opts: EmitOptions
  /** The names in scope: the forall variables, then let bindings. */
  env: TypeEnv
  /** The modules the test imports, in order; the i-th is imported as `_m<i>`. */
  modules: string[]
  /** What the emitter could not write, found while emitting. */
  errors: string[]

  constructor(c: Contract, opts: EmitOptions) {
    this.c = c
    this.opts = opts
    this.env = new TypeEnv(c.functions, true)
    this.modules = []
    this.errors = []
  }
}

/**
 * A contract function's name in the test: its go override, or the language
 * table's exported MixedCaps.
 *
 * @param f the function
 * @returns the Go name
 */
export const emitGoName = (f: FnSig): string => langNameIn("go", f.name, true, f.names)

/** The import path of a contract module: its path, or the contract's go override for the target. */
const emitGoModule = (c: Contract, module: string): string =>
  langModuleIn("go", module, module === c.target.module ? c.target.modules : null)

const emitGoFn = (ctx: EmitGoContext, name: string): FnSig | null => {
  for (const f of ctx.c.functions) {
    if (f.name === name) {
      return f
    }
  }
  return null
}

/** Whether `n` is an exported Go identifier: a capital ASCII letter, then letters, digits and `_`. */
const emitGoIsExported = (n: string): boolean => {
  if (n.length === 0) {
    return false
  }
  for (let i = 0; i < n.length; i++) {
    const c = toI32(n.charCodeAt(i))
    const upper = c >= 65 && c <= 90
    const ok = upper || (c >= 97 && c <= 122) || (c >= 48 && c <= 57) || c === 95
    if (!ok || (i === 0 && !upper)) {
      return false
    }
  }
  return true
}

/** Why a name cannot be called from the test, a function's or a method's, or null. */
const emitGoNameUse = (n: string, _method: boolean): string | null =>
  emitGoIsExported(n) ? null : "is not exported (it must start with a capital)"

/**
 * What in a contract the Go test cannot express, found before any output:
 * a function whose Go name is not an exported identifier (a package's
 * functions are called from outside it, so the name starts with a capital),
 * two functions of one module with one Go name, two clause ids that make the
 * same check name, and an f64 forall variable, which the sampler does not
 * draw yet. Every call is qualified by its package, so no name under test
 * meets one the test defines.
 *
 * @param c the contract
 * @returns one message per refusal; empty when Go can express it all
 */
export const emitGoRefusals = (c: Contract): string[] => {
  const out: string[] = emitTargetSequenceRefusals(c, "Go")
  const names: string[] = []
  for (const f of c.functions) {
    const n = emitGoName(f)
    const why = emitGoNameUse(n, false)
    if (why !== null) {
      out.push(`${f.name}: its Go name ${n} ${why}: give it a go name in the contract`)
    }
    const key = `${f.module ?? c.target.module} ${n}`
    if (names.indexOf(key) >= 0) {
      out.push(`${f.name}: its Go name ${n} is another function's too`)
    }
    names.push(key)
  }
  for (const why of classesRefusals(c, "go", "Go", true, emitGoNameUse)) {
    out.push(why)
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

/** `n` as `width` lowercase hex digits. */
const emitGoHex = (n: i32, width: i32): string => {
  // From the lowest digit up, each put in front, so no step can overflow.
  let out = ""
  let v = n
  for (let i = 0; i < width; i++) {
    const d = v & 15
    out = `${"0123456789abcdef".substring(d, d + 1)}${out}`
    v = v >> 4
  }
  return out
}

/**
 * Text as a Go string literal: `"` and `\` escaped, newline, tab and
 * carriage return as `\n`, `\t` and `\r`, any other control character and
 * every non-ASCII one as `\uXXXX`, and a scalar above U+FFFF as
 * `\UXXXXXXXX`, so the source is ASCII.
 *
 * @param s the text
 * @returns it in double quotes
 */
export const emitGoQuote = (s: string): string => {
  const out: string[] = ['"']
  // In u32, so the steps cannot overflow: each is 1 to 4 bytes, inside the text.
  let j: u32 = 0
  while (j < toU32(s.length)) {
    const cp = charsCodePointAt(s, toI32(j))
    const n = toU32(charsSequenceLength(s, toI32(j)))
    if (cp === 0x22 || cp === 0x5c) {
      out.push(`\\${s.substring(toI32(j), toI32(j + 1))}`)
    } else if (cp === 0x0a) {
      out.push("\\n")
    } else if (cp === 0x09) {
      out.push("\\t")
    } else if (cp === 0x0d) {
      out.push("\\r")
    } else if (cp >= 0xd800 && cp <= 0xdfff) {
      out.push("\\ufffd")
    } else if (cp > 0xffff) {
      out.push(`\\U${emitGoHex(cp, 8)}`)
    } else if (cp < 0x20 || cp >= 0x7f) {
      out.push(`\\u${emitGoHex(cp, 4)}`)
    } else {
      out.push(s.substring(toI32(j), toI32(j + n)))
    }
    j += n
  }
  out.push('"')
  return out.join("")
}

/** A type's value type, secret bytes read as bytes. */
const emitGoVt = (t: string): string => vocabValueType(t)

/** A contract value type as a Go type; null for one Go cannot hold. */
const emitGoType = (t: string): string | null => {
  const vt = emitGoVt(t)
  if (vt === "bytes") {
    return "[]byte"
  }
  if (vt === "bytes?") {
    return "*[]byte"
  }
  if (vt === "string" || vt === "bool") {
    return vt
  }
  if (vt === "string?") {
    return "*string"
  }
  if (vt === "f64") {
    return "float64"
  }
  if (vocabIsWordType(vocabBaseOf(vt))) {
    return `${vocabIsOptional(vt) ? "*" : ""}[]uint${vocabBaseOf(vt).substring(5, 7)}`
  }
  if (vocabIsIntType(vt)) {
    return vt.startsWith("u") ? `uint${vt.substring(1, vt.length)}` : `int${vt.substring(1, vt.length)}`
  }
  return null
}

/** An integer type's Go name. */
const emitGoIntType = (t: string): string => emitGoType(t) ?? "int64"

/**
 * An integer literal of type `ty`, converted so its width is exact.
 *
 * @param text the decimal text
 * @param ty the integer type
 * @returns the Go expression, such as `int32(42)`
 */
export const emitGoInt = (text: string, ty: string): string => `${emitGoIntType(ty)}(${text})`

/**
 * An f64 literal, from its binary64 bits so every value (-0, a NaN's
 * payload, the infinities) is the one the contract means.
 *
 * @param text the literal's decimal text
 * @param bits its bits as 16 hex digits, or null to compute them
 * @returns the Go expression
 */
export const emitGoF64 = (text: string, bits: string | null): string =>
  `math.Float64frombits(0x${bits ?? contractF64Bits(contractF64Parse(text))})`

/**
 * An int literal where an integer of type `want` goes: at `want` when it
 * fits, else at its own type and converted, through `_v` so the conversion
 * is not a constant one and wraps.
 */
const emitGoIntLit = (text: string, want: string | null): string => {
  const w: string | null = want === null ? null : typeIntBase(want)
  if (w !== null && vocabFitsInt(text, w)) {
    return emitGoInt(text, w)
  }
  const lit = emitGoInt(text, typeOfInt(text) ?? "i64")
  return w === null ? lit : `${emitGoIntType(w)}(_v(${lit}))`
}

/** A bytes literal's hex as a Go string expression: each long run built with strings.Repeat. */
const emitGoHexText = (lit: Literal): string => emitHexText(lit, "strings.Repeat(", ", ", ")", " + ")

/** A literal as a value: `[]byte` for bytes, a string for a string. */
const emitGoLiteral = (lit: Literal, want: string | null): string => {
  if (lit.kind === LitKind.Null) {
    return "nil"
  }
  if (lit.kind === LitKind.Bool) {
    return lit.flag ? "true" : "false"
  }
  if (lit.kind === LitKind.Int) {
    return emitGoIntLit(lit.text, want)
  }
  if (lit.kind === LitKind.F64) {
    return emitGoF64(lit.text, lit.bits)
  }
  if (lit.kind === LitKind.Str) {
    return emitGoQuote(lit.text)
  }
  if (typesIsWords(lit.kind)) {
    return `${emitGoType(typesWordsKey(lit.kind)) ?? ""}{${emitWordsList(lit, "")}}`
  }
  return `_h(${emitGoHexText(lit)})`
}

/** A literal passed straight to a parameter of type `ty`: a present optional points at its value. */
const emitGoLitArg = (lit: Literal, ty: string): string => {
  const t = emitGoVt(ty)
  if (lit.kind === LitKind.Null) {
    return "nil"
  }
  if (t === "bytes?" || t === "string?" || (typesIsWords(lit.kind) && vocabIsOptional(t))) {
    return `_some(${emitGoLiteral(lit, null)})`
  }
  return emitGoLiteral(lit, t)
}

/** A vector's argument where a value of type `ty` goes: a computed one calls its function on its own arguments. */
const emitGoVecArg = (ctx: EmitGoContext, lit: Literal, ty: string): string => {
  if (lit.kind !== LitKind.Call) {
    return emitGoLitArg(lit, ty)
  }
  const g = emitGoFn(ctx, lit.text)
  if (g === null) {
    ctx.errors.push(`no function ${lit.text} for a computed argument`)
    return ""
  }
  const inner: string[] = []
  const params = g.params
  for (let j = 0; j < lit.parts.length && j < params.length; j++) {
    inner.push(emitGoLitArg(lit.parts[j], params[j].type))
  }
  return emitGoCall(ctx, g, inner)
}

const emitGoTypeOf = (ctx: EmitGoContext, e: Expr): string => {
  const errors: string[] = []
  return emitGoVt(typeOf(e, ctx.env, "", errors) ?? "null")
}

/** An integer of type `natural` where `want` is wanted, converted to `want` when the two differ. */
const emitGoConv = (s: string, natural: string, want: string | null): string => {
  const w: string | null = want === null ? null : typeIntBase(want)
  if (w !== null && natural !== w && vocabIsIntType(natural)) {
    return `${emitGoIntType(w)}(${s})`
  }
  return s
}

/** The integer type an arithmetic or comparison op's operands share. */
const emitGoOperands = (ctx: EmitGoContext, e: Expr): string => {
  for (const x of e.args) {
    if (x.kind !== ExprKind.Lit) {
      const t = emitGoTypeOf(ctx, x)
      if (vocabIsIntType(t)) {
        return t
      }
    }
  }
  return emitGoArgType(ctx, e, 0)
}

/** Records `msg` in `errors` unless it is already there. */
const emitGoAddOnce = (errors: string[], msg: string): void => {
  if (errors.indexOf(msg) < 0) {
    errors.push(msg)
  }
}

/**
 * Argument `i` of an op, or null once its absence is recorded: a checked
 * contract gives every op its arity, so only a contract built by hand lacks one.
 */
const emitGoArgAt = (ctx: EmitGoContext, e: Expr, i: i32): Expr | null => {
  if (i >= 0 && i < e.args.length) {
    return e.args[i]
  }
  emitGoAddOnce(ctx.errors, `${e.name} has no argument ${i}`)
  return null
}

/** The type of argument `i` of an op ("null" once its absence is recorded). */
const emitGoArgType = (ctx: EmitGoContext, e: Expr, i: i32): string => {
  const x = emitGoArgAt(ctx, e, i)
  return x === null ? "null" : emitGoTypeOf(ctx, x)
}

/** Argument `i` of an op, wanted at `want` ("" once its absence is recorded). */
const emitGoArg = (ctx: EmitGoContext, e: Expr, i: i32, want: string | null): string => {
  const x = emitGoArgAt(ctx, e, i)
  return x === null ? "" : emitGoExpr(ctx, x, want)
}

/** An argument passed to a parameter of type `ty`; a present value meeting an optional parameter is pointed at. */
const emitGoCallArg = (ctx: EmitGoContext, e: Expr, ty: string): string => {
  const t = emitGoVt(ty)
  if (t === "bytes?" || t === "string?") {
    if (emitGoIsNullLit(e)) {
      return "nil"
    }
    const s = emitGoExpr(ctx, e, null)
    return vocabIsOptional(emitGoTypeOf(ctx, e)) ? s : `_some(${s})`
  }
  return emitGoExpr(ctx, e, t)
}

/** A function under test as the test names it: through its package. */
const emitGoQualified = (ctx: EmitGoContext, sig: FnSig): string =>
  `_m${toI32(ctx.modules.indexOf(sig.module ?? ctx.c.target.module))}.${emitGoName(sig)}`

/**
 * A call of a function under test; a refusing result becomes a pointer, nil
 * for the refusal. A function that writes into `(out, at)` is called through
 * its wrapper, which answers the bytes.
 */
const emitGoCall = (ctx: EmitGoContext, sig: FnSig, args: string[]): string => {
  if (sig.out !== null) {
    return `_out_${sig.name}(${emitTargetFirst("of", args)})`
  }
  return emitGoNorm(sig, `${emitGoQualified(ctx, sig)}(${emitTargetWindowArgs(sig, args, "_window(", ")").join(", ")})`)
}

/** A call's result as the test compares it: a refusing one becomes a pointer, nil for the refusal. */
const emitGoNorm = (sig: FnSig, call: string): string => {
  const ret = emitGoVt(sig.returns)
  if (ret === "bytes?") {
    return `_ob(${call})`
  }
  if (vocabIsOptional(ret) && vocabIsWordType(vocabBaseOf(ret))) {
    return `_ow(${call})`
  }
  return ret === "string?" ? `_os(${call})` : call
}

/**
 * The wrapper the test calls an out function through: `_OutFault.write` hands
 * it a buffer between guard bytes and answers the bytes it wrote.
 */
const emitGoOutFn = (ctx: EmitGoContext, sig: FnSig, out: OutBuffer): string => {
  const cap = emitTargetCapacity(
    sig,
    out.capacity,
    (name: string): string => `float64(len(a_${name}))`,
    (text: string): string => `float64(${text})`,
    ctx.errors,
  )
  const names = sig.params.map((p: Param): string => `a_${p.name}`)
  // emitGoRefusals has refused a parameter whose type Go cannot hold.
  const typed = sig.params.map((p: Param): string => `a_${p.name} ${emitGoType(p.type) ?? "any"}`)
  const args = emitTargetOutArgs(out, emitTargetWindowArgs(sig, names, "_window(", ")"))
  const optional = vocabIsOptional(emitGoVt(sig.returns))
  const lines: string[] = [
    `func _out_${sig.name}(${emitTargetFirst("of *_OutFault", typed)}) ${optional ? "*" : ""}[]byte {`,
    `\treturn of.${optional ? "writeOpt" : "write"}("${sig.name}", ${cap}, func(out []byte, at int) ${optional ? "(int, error)" : "int"} {`,
    `\t\treturn ${emitGoQualified(ctx, sig)}(${args.join(", ")})`,
    "\t})",
    "}",
  ]
  return lines.join("\n")
}

/** An expression as a value where a value of type `want` goes (null: its own type). */
const emitGoExpr = (ctx: EmitGoContext, e: Expr, want: string | null): string => {
  if (e.kind === ExprKind.Var) {
    return emitGoConv(`v_${e.name}`, emitGoTypeOf(ctx, e), want)
  }
  if (e.kind === ExprKind.Call) {
    const sig = emitGoFn(ctx, e.name)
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
      args.push(emitGoCallArg(ctx, e.args[i], params[i].type))
    }
    return emitGoConv(emitGoCall(ctx, sig, args), emitGoVt(sig.returns), want)
  }
  if (e.kind === ExprKind.Let) {
    ctx.errors.push("a let may only open the assert")
    return ""
  }
  if (e.kind === ExprKind.Lit) {
    const lit = e.lit
    return lit === null ? "" : emitGoLiteral(lit, want)
  }
  return emitGoOp(ctx, e, want)
}

/** The ops on bytes and strings, which go through a helper; null for any other op. */
const emitGoHelperOp = (ctx: EmitGoContext, e: Expr): string | null => {
  const op = e.name
  if (op === "zeros") {
    return `_fill(int64(0), ${emitGoArg(ctx, e, 0, null)})`
  }
  if (vocabHas(vocabWriteOps(), op)) {
    const x = emitGoArgAt(ctx, e, 0)
    if (x === null) {
      return ""
    }
    const lit = x.lit
    const natural = lit !== null ? (lit.text.startsWith("-") ? "i64" : "u64") : emitGoTypeOf(ctx, x)
    return `_intBytes(${emitGoExpr(ctx, x, natural)}, ${vocabByteWidth(op)}, ${vocabBigEndian(op)})`
  }
  if (vocabHas(vocabReadOps(), op)) {
    const read = `_bytesInt(u, ${emitGoArg(ctx, e, 0, null)}, ${vocabByteWidth(op)}, ${vocabBigEndian(op)})`
    const ty = vocabReadType(op)
    return ty === "u64" ? read : `${emitGoIntType(ty)}(${read})`
  }
  if (op === "lower" || op === "upper") {
    const tail = op === "lower" ? ", 65, 90, 32)" : ", 97, 122, -32)"
    return `_shiftCase(${emitGoArg(ctx, e, 0, null)}${tail}`
  }
  // These ops' helpers are named for them.
  if (op === "utf8" || op === "ascii" || op === "strLen") {
    return `_${op}(${emitGoArg(ctx, e, 0, null)})`
  }
  if (["fill", "flipBit", "charAt", "concat", "strConcat"].indexOf(op) >= 0) {
    return `_${op}(${emitGoArg(ctx, e, 0, null)}, ${emitGoArg(ctx, e, 1, null)})`
  }
  if (op === "slice") {
    const b = emitGoArg(ctx, e, 0, null)
    return `_slice(${b}, ${emitGoArg(ctx, e, 1, null)}, ${emitGoArg(ctx, e, 2, null)})`
  }
  const bitwise = ["xor", "bitAnd", "bitOr"].indexOf(op)
  if (bitwise >= 0) {
    return `_bitwise(${emitGoArg(ctx, e, 0, null)}, ${emitGoArg(ctx, e, 1, null)}, ${bitwise})`
  }
  return null
}

/** Whether a literal is the null literal. */
const emitGoIsNullLit = (e: Expr): boolean => {
  const lit = e.lit
  return e.kind === ExprKind.Lit && lit !== null && lit.kind === LitKind.Null
}

/**
 * A comparison. A side that is the null literal compares the other with
 * nil; bytes compare by content, and optionals by what they point at, a
 * plain value meeting an optional pointed at first.
 */
const emitGoCompare = (ctx: EmitGoContext, e: Expr, op: string): string => {
  const x0 = emitGoArgAt(ctx, e, 0)
  const x1 = emitGoArgAt(ctx, e, 1)
  if (x0 === null || x1 === null) {
    return ""
  }
  const l = emitGoTypeOf(ctx, x0)
  const r = emitGoTypeOf(ctx, x1)
  if (emitGoIsNullLit(x1) || emitGoIsNullLit(x0)) {
    const other = emitGoIsNullLit(x1) ? 0 : 1
    return `(${emitGoArg(ctx, e, other, null)} ${op} nil)`
  }
  const side = l === "null" ? r : l
  const t: string | null = vocabIsIntType(side) ? emitGoOperands(ctx, e) : null
  let a = emitGoArg(ctx, e, 0, t)
  let b = emitGoArg(ctx, e, 1, t)
  const lo = vocabIsOptional(l)
  const ro = vocabIsOptional(r)
  if (!lo && !ro && l !== "bytes") {
    return `(${a} ${op} ${b})`
  }
  if (lo && !ro) {
    b = `_some(${b})`
  }
  if (ro && !lo) {
    a = `_some(${a})`
  }
  const base = l === "bytes" || l === "bytes?" || r === "bytes?" ? (lo || ro ? "_eqob" : "_eqb") : "_eqo"
  if (op === "==") {
    return `${base}(${a}, ${b})`
  }
  if (op === "!=") {
    return `(!${base}(${a}, ${b}))`
  }
  ctx.errors.push(`Go cannot order ${l} and ${r} with ${op}`)
  return ""
}

/** An operator application. */
const emitGoOp = (ctx: EmitGoContext, e: Expr, want: string | null): string => {
  const op = e.name
  const viaHelper = emitGoHelperOp(ctx, e)
  if (viaHelper !== null) {
    return emitGoConv(viaHelper, emitGoTypeOf(ctx, e), want)
  }
  if (op === "len") {
    return emitGoConv(`int32(len(${emitGoArg(ctx, e, 0, null)}))`, "i32", want)
  }
  if (op === "unwrap") {
    const get = emitGoArgType(ctx, e, 0) === "string?" ? "s" : "b"
    return `u.${get}(${emitGoArg(ctx, e, 0, null)})`
  }
  if (op === "isNull") {
    return `(${emitGoArg(ctx, e, 0, null)} == nil)`
  }
  if (op === "notNull") {
    return `(${emitGoArg(ctx, e, 0, null)} != nil)`
  }
  if (op === "+" || op === "-" || op === "*" || op === "%") {
    const t = emitGoOperands(ctx, e)
    const helper = op === "+" ? "_add" : op === "-" ? "_sub" : op === "*" ? "_mul" : "_rem"
    return emitGoConv(`${helper}(${emitGoArg(ctx, e, 0, t)}, ${emitGoArg(ctx, e, 1, t)})`, t, want)
  }
  if (op === "<" || op === "<=" || op === ">" || op === ">=" || op === "==" || op === "!=") {
    return emitGoCompare(ctx, e, op)
  }
  if (op === "and" || op === "or") {
    const parts: string[] = []
    for (let i = 0; i < e.args.length; i++) {
      parts.push(emitGoArg(ctx, e, i, null))
    }
    return `(${parts.join(op === "and" ? " && " : " || ")})`
  }
  if (op === "not") {
    return `(!${emitGoArg(ctx, e, 0, null)})`
  }
  if (op === "implies") {
    return `(!${emitGoArg(ctx, e, 0, null)} || ${emitGoArg(ctx, e, 1, null)})`
  }
  ctx.errors.push(`Go has no spelling for the op ${op}`)
  return ""
}

/** `var`s for the lets that open `assert`, pushed onto `out`; answers the expression they scope over. */
const emitGoBindings = (ctx: EmitGoContext, assert: Expr, indent: string, out: string[]): Expr => {
  let e = assert
  while (e.kind === ExprKind.Let) {
    for (const b of e.binds) {
      const ty = emitGoTypeOf(ctx, b.value)
      const goTy = emitGoType(ty)
      if (goTy === null) {
        ctx.errors.push(`Go cannot hold the let ${b.name}, of type ${ty}`)
      }
      out.push(`${indent}var v_${b.name} ${goTy ?? ""} = ${emitGoExpr(ctx, b.value, null)}`)
      out.push(`${indent}_ = v_${b.name}`)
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

/** The comment above a clause's check: its title and each covered requirement quoted. */
const emitGoComment = (c: Contract, k: Clause): string => {
  const lines: string[] = []
  const body = emitClauseLines(c, k)
  for (let i = 0; i < body.length; i++) {
    lines.push(i > 0 && body[i] === "" ? "//" : `// ${body[i]}`)
  }
  return lines.join("\n")
}

/**
 * A class vector's call: `steps` builds each object, and the result a
 * projection reads back, each failing the clause by name when it is null.
 * `_made` takes a make that answers a value, a pointer or either with an error.
 *
 * @returns the text of the checked value
 */
const emitGoClassCall = (ctx: EmitGoContext, sig: FnSig, given: string[], name: string, steps: string[]): string => {
  const args = emitTargetWindowArgs(sig, given, "_window(", ")")
  const pkg = `_m${toI32(ctx.modules.indexOf(sig.module ?? ctx.c.target.module))}`
  for (const o of sig.objects ?? []) {
    const make = o.make === "new" ? classesGoNew(o.className) : classesFnName(ctx.c, sig, "go", o.make)
    const made = `${pkg}.${make}(${classesMakeArgs(o, args).join(", ")})`
    emitGoClassLet(steps, `_obj_${o.name}`, made, `${name}, ${emitGoQuote(classesNull(o))}`)
  }
  const call = `${emitGoQualified(ctx, sig)}(${classesCallArgs(sig, args, "_obj_").join(", ")})`
  const p = sig.project
  if (p === null) {
    return emitGoNorm(sig, call)
  }
  emitGoClassLet(steps, "_proj", call, `${name}, ${emitGoQuote(`${sig.name} returned null`)}`)
  const own = classesProjectArgs(sig, args)
  const fn = classesFnName(ctx.c, sig, "go", p.call)
  return emitGoNorm(
    sig,
    p.call.startsWith(".") ? `_proj.${fn}(${own.join(", ")})` : `${pkg}.${fn}(${emitTargetFirst("_proj", own)})`,
  )
}

/** Binds `v` to the object `made` answers, or fails the check with `fail`'s arguments. */
const emitGoClassLet = (steps: string[], v: string, made: string, fail: string): void => {
  steps.push(`\t${v}, ok := _made(${made})`)
  steps.push("\tif !ok {")
  steps.push(`\t\treturn t.fail(${fail})`)
  steps.push("\t}")
}

/** A vector clause's check. */
const emitGoVector = (ctx: EmitGoContext, k: Clause): string => {
  const sig = emitGoFn(ctx, k.call)
  const expect = k.expect
  if (sig === null || expect === null) {
    ctx.errors.push(`${k.id}: no function ${k.call} or no expected value`)
    return ""
  }
  const name = emitGoQuote(emitTestName(k))
  const it = k.iterate
  if ((it?.slow ?? false) && !ctx.opts.slow) {
    return `func ${emitClauseFn(k)}(t *Suite) bool {\n\treturn t.skip(${name}, "${EMIT_SLOW_SKIP}")\n}`
  }
  // literalsSettleVector checks a vector's arity at extraction; this guards a contract built by hand.
  if (k.args.length !== sig.params.length) {
    ctx.errors.push(`${k.id}: ${k.call} takes ${sig.params.length} arguments, got ${k.args.length}`)
    return ""
  }
  const args: string[] = []
  const params = sig.params
  for (let i = 0; i < k.args.length && i < params.length; i++) {
    args.push(emitGoVecArg(ctx, k.args[i], params[i].type))
  }
  const steps: string[] = []
  if (sig.out !== null) {
    steps.push("\tof := &_OutFault{}")
  }
  if (it !== null) {
    for (const s of emitGoIterate(ctx, k, sig, args, name)) {
      steps.push(s)
    }
  }
  let call = "it_r"
  if (it === null) {
    call = classesIn(sig) ? emitGoClassCall(ctx, sig, args, name, steps) : emitGoCall(ctx, sig, args)
  }
  if (sig.out !== null) {
    if (it === null) {
      steps.push(`\to_r := ${call}`)
      call = "o_r"
    }
    steps.push('\tif of.why != "" {')
    steps.push(`\t\treturn t.fail(${name}, of.why)`)
    steps.push("\t}")
  }
  const ret = emitGoVt(sig.returns)
  let body = ""
  const tr = k.truncate
  if (ret === "bytes" && tr !== null) {
    body = `t.eqStr(${name}, _hexPrefix(${call}, ${tr.bytes}), ${emitGoHexText(expect)})`
  } else if (ret === "bytes") {
    body = `t.eqStr(${name}, _hexOf(${call}), ${emitGoHexText(expect)})`
  } else if (ret === "bytes?") {
    const want = expect.kind === LitKind.Null ? '"null"' : emitGoHexText(expect)
    body = `t.eqStr(${name}, _ohex(${call}), ${want})`
  } else if (ret === "bool") {
    body = `t.eqBool(${name}, ${call}, ${expect.flag ? "true" : "false"})`
  } else if (vocabIsIntType(ret)) {
    body = `t.eqInt(${name}, fmt.Sprint(${call}), fmt.Sprint(${emitGoIntLit(expect.text, ret)}))`
  } else if (ret === "f64") {
    body = emitGoVectorF64(k, expect, name, call)
  } else if (ret === "string") {
    body = `t.eqStr(${name}, ${call}, ${emitGoQuote(expect.text)})`
  } else if (ret === "string?") {
    const want = expect.kind === LitKind.Null ? "null" : `"${expect.text}"`
    body = `t.eqStr(${name}, _strOrNull(${call}), ${emitGoQuote(want)})`
  } else if (vocabIsWordType(vocabBaseOf(ret))) {
    const want = expect.kind === LitKind.Null ? "null" : emitWordsWant(expect)
    body = `t.eqStr(${name}, ${vocabIsOptional(ret) ? "_owordsOf" : "_wordsOf"}(${call}), "${want}")`
  } else {
    ctx.errors.push(`${k.id}: Go cannot check a ${sig.returns} result`)
  }
  return `func ${emitClauseFn(k)}(t *Suite) bool {\n${steps.join("\n")}${steps.length > 0 ? "\n" : ""}\treturn ${body}\n}`
}

/**
 * An iterated vector's calls, up to the last result bound as `it_r`: the
 * arguments (`it_a<i>`, by position) start as the vector's and are rebound
 * to its `next` after each call; a nil result at any step fails the clause,
 * naming the step.
 */
const emitGoIterate = (ctx: EmitGoContext, k: Clause, sig: FnSig, args: string[], name: string): string[] => {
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
  const types: string[] = []
  const vars: string[] = []
  const params = sig.params
  for (let i = 0; i < it.names.length && i < params.length && i < args.length; i++) {
    const p = params[i]
    const a = args[i]
    const t = emitGoVt(p.type)
    types.push(t)
    vars.push(`it_a${i}`)
    lines.push(`\tvar it_a${i} ${emitGoType(t) ?? ""} = ${a}`)
  }
  const optional = vocabIsOptional(emitGoVt(sig.returns))
  lines.push(`\tfor it_i := 1; it_i < ${it.count}; it_i++ {`)
  lines.push(`\t\tit_s := ${emitGoCall(ctx, sig, vars)}`)
  if (optional) {
    lines.push("\t\tif it_s == nil {")
    lines.push(`\t\t\treturn t.fail(${name}, fmt.Sprintf("step %d of ${it.count}: ${sig.name} returned null", it_i))`)
    lines.push("\t\t}")
  }
  const next = it.next
  for (let i = 0; i < next.length && i < types.length; i++) {
    const e = next[i]
    const t = types[i]
    let v = `it_a${toI32(it.names.indexOf(e.name))}`
    if (e.kind === ExprKind.Call) {
      v = optional && !vocabIsOptional(t) ? "*it_s" : "it_s"
    }
    lines.push(`\t\tit_n${i} := ${v}`)
  }
  for (let i = 0; i < it.next.length; i++) {
    lines.push(`\t\tit_a${i} = it_n${i}`)
  }
  lines.push("\t}")
  lines.push(`\tit_r := ${emitGoCall(ctx, sig, vars)}`)
  if (optional) {
    lines.push("\tif it_r == nil {")
    lines.push(`\t\treturn t.fail(${name}, "step ${it.count} of ${it.count}: ${sig.name} returned null")`)
    lines.push("\t}")
  }
  return lines
}

/**
 * An f64 vector's check: bit for bit, or within its tolerance; a
 * non-finite expected value is checked bit for bit whatever the tolerance.
 */
const emitGoVectorF64 = (k: Clause, expect: Literal, name: string, call: string): string => {
  const want = emitGoF64(expect.text, expect.bits)
  const tol = k.tolerance
  if (tol === null || !emitF64IsFinite(expect.text, expect.bits)) {
    return `t.eqF64Bits(${name}, ${call}, ${want})`
  }
  if (!tol.isUlps) {
    return `t.nearF64(${name}, ${call}, ${want}, ${emitGoF64(tol.abs, null)})`
  }
  return `t.nearUlpsF64(${name}, ${call}, ${want}, ${tol.ulps})`
}

/** One forall variable's sample table, as a slice: integers and bools as they are, bytes as hex, strings quoted. */
const emitGoTable = (
  ctx: EmitGoContext,
  name: string,
  type: string,
  j: i32,
  samples: Sample[],
  out: string[],
): void => {
  const vals: string[] = []
  let elem = "string"
  for (const s of samples) {
    // The sampler gives every sample a value for each variable; this guards a table built by hand.
    if (j < 0 || j >= s.args.length) {
      emitGoAddOnce(ctx.errors, `a sample has no value for ${name}`)
      return
    }
    const lit = s.args[j]
    if (vocabIsIntType(type)) {
      elem = emitGoIntType(type)
      vals.push(lit.text)
    } else if (type === "bool") {
      elem = "bool"
      vals.push(lit.flag ? "true" : "false")
    } else if (type === "bytes") {
      vals.push(emitGoHexText(lit))
    } else {
      vals.push(emitGoQuote(lit.text))
    }
  }
  out.push(`\ttable_${name} := []${elem}{`)
  for (const v of vals) {
    out.push(`\t\t${v},`)
  }
  out.push("\t}")
}

/** A sampled variable's Go type. */
const emitGoVarType = (type: string): string =>
  type === "bytes" ? "[]byte" : type === "string" ? "string" : emitGoIntType(type)

/** The functions a property's check calls: whether an input fails and why, its `where`, and the shrinking of one that fails. */
const emitGoShrink = (ctx: EmitGoContext, k: Clause, assert: Expr): string => {
  const fn = emitClauseFn(k)
  const types = k.forall.map((v) => emitGoVarType(v.type)).join(", ")
  const params = k.forall.map((v) => `v_${v.name} ${emitGoVarType(v.type)}`).join(", ")
  const vars = k.forall.map((v) => `v_${v.name}`).join(", ")
  const out: string[] = []
  ctx.env = new TypeEnv(ctx.c.functions, true)
  for (const v of k.forall) {
    typeEnvBind(ctx.env, v.name, v.type)
  }
  const where = k.where
  if (where !== null) {
    const partial = emitUndefinedWhy(where) !== null
    out.push(`func ${shrinkFn("_where", fn)}(${params}) bool {`)
    if (partial) {
      out.push("\tu := &_Unwrap{}")
    }
    out.push(`\tholds := ${emitGoExpr(ctx, where, null)}`)
    out.push(partial ? "\treturn holds && !u.saw" : "\treturn holds")
    out.push("}")
    out.push("")
  }
  const why = emitUndefinedWhy(assert)
  out.push(`func ${shrinkFn("_fails", fn)}(${params}) string {`)
  if (why !== null) {
    out.push("\tu := &_Unwrap{}")
  }
  const writes = emitTargetOutFns(ctx.c.functions, [k]).length > 0
  if (writes) {
    out.push("\tof := &_OutFault{}")
  }
  const body = emitGoBindings(ctx, assert, "\t", out)
  out.push(`\tholds := ${emitGoExpr(ctx, body, null)}`)
  if (writes) {
    out.push('\tif of.why != "" {')
    out.push("\t\treturn of.why")
    out.push("\t}")
  }
  if (why !== null) {
    out.push("\tif u.saw {")
    out.push(`\t\treturn ${emitGoQuote(why)}`)
    out.push("\t}")
  }
  out.push("\tif !holds {")
  out.push(`\t\treturn "the assertion is false"`)
  out.push("\t}")
  out.push(`\treturn ""`)
  out.push("}")
  out.push("")
  const rows: string[] = []
  const reads: string[] = []
  const starts: string[] = []
  const shown: string[] = []
  const shownArgs: string[] = []
  const lines: string[] = []
  for (const v of k.forall) {
    const at = `xs[${reads.length}]`
    if (v.type === "bytes") {
      rows.push(`r_${v.name} string`)
      reads.push(`_bytes(${at})`)
      starts.push(`_numbers(_h(r_${v.name}))`)
      shown.push(`${v.name} = hex "%s"`)
      shownArgs.push(`_hexOf(v_${v.name})`)
    } else if (v.type === "string") {
      lines.push(`\ta_${v.name} := ${emitGoQuote(shrinkAlphabet(v))}`)
      rows.push(`r_${v.name} string`)
      reads.push(`_text(${at}, a_${v.name})`)
      starts.push(`_places(r_${v.name}, a_${v.name})`)
      shown.push(`${v.name} = %s`)
      shownArgs.push(`_quoted(v_${v.name})`)
    } else {
      const ty = emitGoIntType(v.type)
      const down = shrinkDown(v, `r_${v.name}`, shrinkTo(v))
      const to = shrinkBits(shrinkTo(v))
      rows.push(`r_${v.name} ${ty}`)
      reads.push(`${ty}(_back(${down}, ${at}, ${to}))`)
      starts.push(`_gap(${down}, uint64(r_${v.name}), ${to})`)
      shown.push(`${v.name} = %v`)
      shownArgs.push(`v_${v.name}`)
    }
  }
  const least = k.forall.map((v) => `${shrinkLeast(v)}`).join(", ")
  out.push(`func ${shrinkFn("_shrink", fn)}(${rows.join(", ")}, why string) string {`)
  for (const l of lines) {
    out.push(l)
  }
  out.push(`\tread := func(xs [][]uint64) (${types}) {`)
  out.push(`\t\treturn ${reads.join(", ")}`)
  out.push("\t}")
  out.push(`\ts := _shrink([][]uint64{${starts.join(", ")}}, []int{${least}}, func(xs [][]uint64) bool {`)
  const test = `${shrinkFn("_fails", fn)}(read(xs)) == why`
  out.push(`\t\treturn ${where === null ? test : `${shrinkFn("_where", fn)}(read(xs)) && ${test}`}`)
  out.push("\t})")
  out.push(`\t${vars} := read(s.xs)`)
  out.push(`\treturn fmt.Sprintf(${emitGoQuote(`%s${shown.join(", ")}`)}, s.said(), ${shownArgs.join(", ")})`)
  out.push("}")
  return out.join("\n")
}

/** A property clause's check: a loop over its baked samples. */
const emitGoProperty = (ctx: EmitGoContext, k: Clause, samples: Sample[]): string => {
  const name = emitGoQuote(emitTestName(k))
  const count = samples.length
  const out: string[] = [`func ${emitClauseFn(k)}(t *Suite) bool {`]
  const assert = k.assert
  if (count === 0 || assert === null) {
    out.push(`\treturn t.skip(${name}, "no samples")`)
    out.push("}")
    return out.join("\n")
  }
  for (let j = 0; j < k.forall.length; j++) {
    const v = k.forall[j]
    emitGoTable(ctx, v.name, v.type, j, samples, out)
  }
  out.push(`\tfor i := 0; i < ${count}; i++ {`)
  const shown: string[] = []
  const shownArgs: string[] = []
  for (const v of k.forall) {
    if (v.type === "bytes") {
      out.push(`\t\tv_${v.name} := _h(table_${v.name}[i])`)
      shown.push(`len(${v.name}) = %d`)
      shownArgs.push(`len(v_${v.name})`)
    } else if (v.type === "string") {
      out.push(`\t\tv_${v.name} := table_${v.name}[i]`)
      shown.push(`len(${v.name}) = %d`)
      shownArgs.push(`len(v_${v.name})`)
    } else {
      out.push(`\t\tv_${v.name} := table_${v.name}[i]`)
      shown.push(`${v.name} = %v`)
      shownArgs.push(`v_${v.name}`)
    }
  }
  const vars = k.forall.map((v) => `v_${v.name}`).join(", ")
  const rows = k.forall.map((v) => `table_${v.name}[i]`).join(", ")
  const where = emitGoQuote(`sample %d of ${count} (${shown.join(", ")}): %s`)
  out.push(`\t\twhy := ${shrinkFn("_fails", emitClauseFn(k))}(${vars})`)
  out.push(`\t\tif why != "" {`)
  out.push(`\t\t\tt.fail(${name}, fmt.Sprintf(${where}, i+1, ${shownArgs.join(", ")}, why))`)
  out.push("\t\t\treturn _shrunk(t, func() string {")
  out.push(`\t\t\t\treturn ${shrinkFn("_shrink", emitClauseFn(k))}(${rows}, why)`)
  out.push("\t\t\t})")
  out.push("\t\t}")
  out.push("\t}")
  out.push(`\treturn t.ok(${emitGoQuote(`${emitTestName(k)} — ${count} samples`)})`)
  out.push("}")
  return `${emitGoShrink(ctx, k, assert)}\n\n${out.join("\n")}`
}

/** The modules of the functions a test calls, each once, in the order of the functions' names. */
const emitGoModulesOf = (ctx: EmitGoContext, called: string[]): string[] => {
  const modules: string[] = []
  for (const n of emitSortedUnique(called)) {
    const f = emitGoFn(ctx, n)
    if (f !== null) {
      const mod = f.module ?? ctx.c.target.module
      if (modules.indexOf(mod) < 0) {
        modules.push(mod)
      }
    }
  }
  return modules
}

/** The import block: the standard library the runtime uses, `testing` for gotest, and each module as `_m<i>`. */
const emitGoImports = (ctx: EmitGoContext, harness: string): string => {
  const lines: string[] = ["import ("]
  const std = ["encoding/hex", "fmt", "math", "os"]
  if (classesUsed(ctx.c)) {
    std.push("reflect")
  }
  std.push("strconv")
  std.push("strings")
  if (harness === "gotest") {
    std.push("testing")
  }
  for (const s of std) {
    lines.push(`\t"${s}"`)
  }
  if (ctx.modules.length > 0) {
    lines.push("")
  }
  for (let i = 0; i < ctx.modules.length; i++) {
    lines.push(`\t_m${i} ${emitGoQuote(emitGoModule(ctx.c, ctx.modules[i]))}`)
  }
  lines.push(")")
  return lines.join("\n")
}

/** The suite and the helpers every test shares. */
const EMIT_GO_MADE: string = `// _made is the object a constructor answered, and false for a nil or an error.
func _made[T any](v T, err ...error) (T, bool) {
	for _, e := range err {
		if e != nil {
			return v, false
		}
	}
	r := reflect.ValueOf(&v).Elem()
	switch r.Kind() {
	case reflect.Pointer, reflect.Interface, reflect.Map, reflect.Slice, reflect.Func, reflect.Chan:
		return v, !r.IsNil()
	}
	return v, true
}`

const EMIT_GO_RUNTIME: string = `// Suite is one PASS, FAIL or SKIP line per check, then a tally: nish/testing's transcript.
type Suite struct {
	name     string
	passed   int
	failed   int
	skipped  int
	failures []string
	detail   string
}

func newSuite(name string) *Suite {
	return &Suite{name: name}
}

func (t *Suite) ok(name string) bool {
	t.passed++
	fmt.Printf("PASS  %s\\n", name)
	return true
}

func (t *Suite) fail(name string, detail string) bool {
	t.failed++
	t.failures = append(t.failures, name)
	t.detail = detail
	fmt.Printf("FAIL  %s\\n", name)
	if detail != "" {
		fmt.Printf("      %s\\n", detail)
	}
	return false
}

func (t *Suite) skip(name string, reason string) bool {
	t.skipped++
	t.detail = reason
	fmt.Printf("SKIP  %s (%s)\\n", name, reason)
	return true
}

func (t *Suite) done() int {
	if len(t.failures) > 0 {
		fmt.Printf("failed: %s\\n", strings.Join(t.failures, ", "))
	}
	fmt.Printf("%s: %d passed, %d failed, %d skipped\\n", t.name, t.passed, t.failed, t.skipped)
	if t.failed > 0 {
		return 1
	}
	return 0
}

func (t *Suite) eqStr(name string, actual string, expected string) bool {
	if actual == expected {
		return t.ok(name)
	}
	return t.fail(name, fmt.Sprintf("expected \\"%s\\", got \\"%s\\"", expected, actual))
}

func (t *Suite) eqInt(name string, actual string, expected string) bool {
	if actual == expected {
		return t.ok(name)
	}
	return t.fail(name, fmt.Sprintf("expected %s, got %s", expected, actual))
}

func (t *Suite) eqBool(name string, actual bool, expected bool) bool {
	if actual == expected {
		return t.ok(name)
	}
	return t.fail(name, fmt.Sprintf("expected %t, got %t", expected, actual))
}

func (t *Suite) eqF64Bits(name string, actual float64, expected float64) bool {
	if math.Float64bits(actual) == math.Float64bits(expected) {
		return t.ok(name)
	}
	return t.fail(name, fmt.Sprintf("expected %s, got %s (other binary64 bits)", _f64s(expected), _f64s(actual)))
}

func (t *Suite) nearF64(name string, actual float64, expected float64, tolerance float64) bool {
	if math.Abs(actual-expected) <= tolerance {
		return t.ok(name)
	}
	return t.fail(name, fmt.Sprintf("expected %s +/- %s, got %s", _f64s(expected), _f64s(tolerance), _f64s(actual)))
}

func (t *Suite) nearUlpsF64(name string, actual float64, expected float64, ulps uint64) bool {
	if !math.IsNaN(actual) && !math.IsNaN(expected) && _ulpsApart(_ordered(actual), _ordered(expected)) <= ulps {
		return t.ok(name)
	}
	return t.fail(name, fmt.Sprintf("expected %s within %d ulps, got %s", _f64s(expected), ulps, _f64s(actual)))
}

// _run is a clause's check; one that panics fails, with what it panicked with.
func _run(t *Suite, check func(*Suite) bool, name string) (passed bool) {
	defer func() {
		if e := recover(); e != nil {
			passed = t.fail(name, fmt.Sprintf("panicked: %v", e))
		}
	}()
	return check(t)
}

// _f64s is x as the other emitted tests show an f64: NaN, inf, a decimal
// with a fraction from 1e-4 up to 1e16, else the shortest exponent form.
func _f64s(x float64) string {
	if math.IsNaN(x) {
		return "NaN"
	}
	if math.IsInf(x, 0) {
		if x > 0 {
			return "inf"
		}
		return "-inf"
	}
	a := math.Abs(x)
	if a == 0 || (a >= 1e-4 && a < 1e16) {
		s := strconv.FormatFloat(x, 'f', -1, 64)
		if !strings.Contains(s, ".") {
			s += ".0"
		}
		return s
	}
	s := strconv.FormatFloat(x, 'e', -1, 64)
	at := strings.IndexByte(s, 'e')
	exp := strings.TrimLeft(s[at+2:], "0")
	if s[at+1] == '-' {
		exp = "-" + exp
	}
	return s[:at] + "e" + exp
}

// _ordered is x's place on the line of binary64 bit patterns, where -0 meets +0.
func _ordered(x float64) int64 {
	n := int64(math.Float64bits(x))
	if n < 0 {
		return -(n & 0x7fffffffffffffff)
	}
	return n
}

func _ulpsApart(a int64, b int64) uint64 {
	if a > b {
		return uint64(a) - uint64(b)
	}
	return uint64(b) - uint64(a)
}

func _h(s string) []byte {
	b, err := hex.DecodeString(s)
	if err != nil {
		panic(err)
	}
	return b
}

func _hexOf(b []byte) string {
	return hex.EncodeToString(b)
}

func _hexPrefix(b []byte, n int) string {
	if len(b) < n {
		return fmt.Sprintf("a %d-byte result, shorter than the %d bytes it is truncated to", len(b), n)
	}
	return hex.EncodeToString(b[:n])
}

func _ohex(b *[]byte) string {
	if b == nil {
		return "null"
	}
	return _hexOf(*b)
}

func _strOrNull(s *string) string {
	if s == nil {
		return "null"
	}
	return "\\"" + *s + "\\""
}

// _window is b between guard bytes, as a slice of b alone whose capacity runs into the guard.
func _window(b []byte) []byte {
	w := append([]byte{0xa5, 0xa5, 0xa5}, b...)
	w = append(w, 0x5a, 0x5a, 0x5a)
	return w[3 : 3+len(b)]
}

// _ob is a refusing bytes result as a pointer: nil for the refusal.
func _ob(b []byte, err error) *[]byte {
	if err != nil {
		return nil
	}
	return &b
}

// _os is a refusing string result as a pointer: nil for the refusal.
func _os(s string, err error) *string {
	if err != nil {
		return nil
	}
	return &s
}

// _ow is a refusing word-array result as a pointer: nil for the refusal.
func _ow[T _word](w []T, err error) *[]T {
	if err != nil {
		return nil
	}
	return &w
}

type _word interface {
	uint16 | uint32 | uint64
}

// _wordsOf is a word array as its failure shows it, each word at its full width in hex.
func _wordsOf[T _word](w []T) string {
	digits := 0
	for x := ^T(0); x != 0; x >>= 4 {
		digits++
	}
	out := make([]string, len(w))
	for i, x := range w {
		out[i] = fmt.Sprintf("%0*x", digits, x)
	}
	return "[" + strings.Join(out, " ") + "]"
}

func _owordsOf[T _word](w *[]T) string {
	if w == nil {
		return "null"
	}
	return _wordsOf(*w)
}

func _some[T any](x T) *T {
	return &x
}

// _v is x as it is, but not a constant, so converting it wraps.
func _v[T any](x T) T {
	return x
}

func _eqb(a []byte, b []byte) bool {
	return string(a) == string(b)
}

func _eqob(a *[]byte, b *[]byte) bool {
	if a == nil || b == nil {
		return a == nil && b == nil
	}
	return _eqb(*a, *b)
}

func _eqo[T comparable](a *T, b *T) bool {
	if a == nil || b == nil {
		return a == nil && b == nil
	}
	return *a == *b
}

type _ints interface {
	~int8 | ~int16 | ~int32 | ~int64 | ~uint8 | ~uint16 | ~uint32 | ~uint64
}

func _add[T _ints](a T, b T) T {
	return a + b
}

func _sub[T _ints](a T, b T) T {
	return a - b
}

func _mul[T _ints](a T, b T) T {
	return a * b
}

// _rem is the contract's a % b: truncating, and 0 when b is 0.
func _rem[T _ints](a T, b T) T {
	if b == 0 {
		return 0
	}
	return a % b
}

// _at is x clamped into [0, n].
func _at[T _ints](x T, n int) int {
	if x < 0 {
		return 0
	}
	if uint64(x) > uint64(n) {
		return n
	}
	return int(x)
}

// _slice is b[lo, hi), both ends clamped into b.
func _slice[L _ints, H _ints](b []byte, lo L, hi H) []byte {
	l := _at(lo, len(b))
	h := _at(hi, len(b))
	if h < l {
		h = l
	}
	return append([]byte{}, b[l:h]...)
}

func _fill[V _ints, N _ints](v V, n N) []byte {
	out := make([]byte, _at(n, math.MaxInt32))
	for i := range out {
		out[i] = byte(v)
	}
	return out
}

// _flipBit is a copy of b with bit (mod 8 * len(b)) inverted.
func _flipBit[T _ints](b []byte, bit T) []byte {
	out := append([]byte{}, b...)
	if len(out) > 0 {
		m := uint64(len(out)) * 8
		var at uint64
		if bit >= 0 {
			at = uint64(bit) % m
		} else {
			at = (m - uint64(-(int64(bit)+1))%m - 1) % m
		}
		out[at>>3] ^= 1 << (at & 7)
	}
	return out
}

// _bitwise is a and b byte by byte (k 0: xor, 1: and, 2: or); the shorter reads as zeros.
func _bitwise(a []byte, b []byte, k int) []byte {
	n := len(a)
	if len(b) > n {
		n = len(b)
	}
	out := make([]byte, n)
	for i := range out {
		var x, y byte
		if i < len(a) {
			x = a[i]
		}
		if i < len(b) {
			y = b[i]
		}
		switch k {
		case 1:
			out[i] = x & y
		case 2:
			out[i] = x | y
		default:
			out[i] = x ^ y
		}
	}
	return out
}

// _intBytes is n's w bytes, big-endian when be, a negative n in two's complement.
func _intBytes[T _ints](n T, w int, be bool) []byte {
	x := uint64(n)
	out := make([]byte, w)
	for i := range out {
		k := i
		if be {
			k = w - 1 - i
		}
		out[i] = byte(x >> (8 * k))
	}
	return out
}

// _bytesInt is the integer b's w bytes hold; any other length records on u, so the sample fails.
func _bytesInt(u *_Unwrap, b []byte, w int, be bool) uint64 {
	if len(b) != w {
		u.saw = true
		return 0
	}
	var x uint64
	for i := range b {
		k := w - 1 - i
		if be {
			k = i
		}
		x = x<<8 | uint64(b[k])
	}
	return x
}

func _utf8(s string) []byte {
	return []byte(s)
}

func _strLen(s string) int32 {
	return int32(len(s))
}

// _charAt is the byte at i as a string, or "" out of range.
func _charAt[T _ints](s string, i T) string {
	if i < 0 || uint64(i) >= uint64(len(s)) {
		return ""
	}
	if s[int(i)] >= 128 {
		return "\\ufffd"
	}
	return s[int(i) : int(i)+1]
}

func _ascii(b []byte) *string {
	for _, x := range b {
		if x >= 128 {
			return nil
		}
	}
	s := string(b)
	return &s
}

// _shiftCase is s with every character in [lo, hi] moved by delta (ASCII case mapping).
func _shiftCase(s string, lo rune, hi rune, delta rune) string {
	out := []rune{}
	for _, c := range s {
		if lo <= c && c <= hi {
			c += delta
		}
		out = append(out, c)
	}
	return string(out)
}

func _concat(a []byte, b []byte) []byte {
	return append(append([]byte{}, a...), b...)
}

func _strConcat(a string, b string) string {
	return a + b
}

// _Unwrap records a nil it unwraps and stands in empty, so the sample fails.
type _Unwrap struct {
	saw bool
}

func (u *_Unwrap) b(x *[]byte) []byte {
	if x == nil {
		u.saw = true
		return []byte{}
	}
	return *x
}

func (u *_Unwrap) s(x *string) string {
	if x == nil {
		u.saw = true
		return ""
	}
	return *x
}

// _OutFault is what the out buffers a check handed out showed wrong: the first fault, or "".
type _OutFault struct {
	why string
}

func (f *_OutFault) note(why string) *[]byte {
	if f.why == "" {
		f.why = why
	}
	return &[]byte{}
}

// writeOpt is the bytes fn wrote, or nil when it refused.
func (f *_OutFault) writeOpt(fn string, room float64, call func([]byte, int) (int, error)) *[]byte {
	return f.run(fn, room, call)
}

// write is the bytes fn wrote.
func (f *_OutFault) write(fn string, room float64, call func([]byte, int) int) []byte {
	return *f.run(fn, room, func(out []byte, at int) (int, error) { return call(out, at), nil })
}

// run is call(out, at) with at = 5 and 5 more bytes after its capacity, all guards.
func (f *_OutFault) run(fn string, room float64, call func([]byte, int) (int, error)) *[]byte {
	if !(room <= 1048576) {
		shown := strconv.FormatFloat(room, 'f', -1, 64)
		if math.IsInf(room, 0) {
			shown = "Infinity"
		}
		return f.note(fmt.Sprintf("%s's capacity is %s on this sample, not at most 2^20", fn, shown))
	}
	last := 5 + int(room)
	out := make([]byte, last+5)
	for i := range out {
		out[i] = 0xa5
	}
	end, err := call(out, 5)
	if err != nil {
		return nil
	}
	if end < 5 || end > last {
		return f.note(fmt.Sprintf("%s returned end %d outside [at, at + capacity] = [5, %d]", fn, end, last))
	}
	for i, x := range out {
		if (i < 5 || i >= end) && x != 0xa5 {
			return f.note(fmt.Sprintf("%s wrote outside [at, end) = [5, %d), at %d", fn, end, i))
		}
	}
	wrote := out[5:end]
	return &wrote
}`

/** The hook every gotest test calls. */
const EMIT_GO_GOTEST: string = `// _gotest is a clause's check as a go test: a failure fails it with its
// detail, and a check that skipped skips it.
func _gotest(tt *testing.T, check func(*Suite) bool, name string) {
	t := newSuite(name)
	if !_run(t, check, name) {
		tt.Fatal(t.detail)
	}
	if t.skipped > 0 {
		tt.Skip(t.detail)
	}
}`

/** `main`: every clause run in order, then the end line with the nonce `spec run` passes. */
const emitGoMain = (c: Contract): string => {
  const lines: string[] = ["func main() {", `\tt := newSuite(${emitGoQuote(c.contract)})`, '\tran := ""']
  for (const k of c.clauses) {
    lines.push(`\tif _run(t, ${emitClauseFn(k)}, ${emitGoQuote(emitTestName(k))}) {`)
    lines.push('\t\tran += "1"')
    lines.push("\t} else {")
    lines.push('\t\tran += "0"')
    lines.push("\t}")
  }
  lines.push("\tcode := t.done()")
  lines.push('\tnonce := "-"')
  lines.push("\tif len(os.Args) > 1 {")
  lines.push("\t\tnonce = os.Args[1]")
  lines.push("\t}")
  lines.push('\tfmt.Printf("vector-done %s %s\\n", nonce, ran)')
  lines.push("\tos.Exit(code)")
  lines.push("}")
  return lines.join("\n")
}

/** A clause's go test: `Test_` and the check's name after `clause_`. */
const emitGoGotest = (k: Clause): string => {
  const fn = emitClauseFn(k)
  return `func Test_${fn.substring(7, fn.length)}(tt *testing.T) {\n\t_gotest(tt, ${fn}, ${emitGoQuote(emitTestName(k))})\n}`
}

/**
 * The whole Go test for a contract: a header naming the contract's sha256,
 * the imports of the packages under test, the suite and helpers, one check
 * per clause under the requirements it covers, `main`, and with the gotest
 * harness one `func Test_<clause>` per clause.
 *
 * @param c the contract, already checked
 * @param table the property samples `checkContract` chose
 * @param opts the header's regenerate command and the contract's sha256
 * @param harness `standalone` or `gotest`
 * @returns the test's text, or every reason Go cannot express the contract
 */
export const emitGoProgram = (
  c: Contract,
  table: SampleTable,
  opts: EmitOptions,
  harness: string,
): Result<string, string[]> => {
  const refused = emitGoRefusals(c)
  if (refused.length > 0) {
    return Err(refused)
  }
  const ctx = new EmitGoContext(c, opts)
  const called: string[] = []
  for (const k of c.clauses) {
    for (const n of emitTargetCalled(k)) {
      called.push(n)
    }
  }
  ctx.modules = emitGoModulesOf(ctx, called)
  const bodies: string[] = []
  for (const f of emitTargetOutFns(c.functions, c.clauses)) {
    const out = f.out
    if (out !== null) {
      bodies.push(emitGoOutFn(ctx, f, out))
    }
  }
  for (const k of c.clauses) {
    if (k.kind === ClauseKind.Vector) {
      bodies.push(`${emitGoComment(c, k)}\n${emitGoVector(ctx, k)}`)
    } else {
      bodies.push(`${emitGoComment(c, k)}\n${emitGoProperty(ctx, k, checkSamplesOf(table, k.id))}`)
    }
  }
  if (ctx.errors.length > 0) {
    return Err(ctx.errors)
  }
  const header = emitHeaderLines(c, opts)
    .map((l: string): string => (l === "" ? "//" : `// ${l}`))
    .join("\n")
  const parts: string[] = [`${header}\n\npackage main`, emitGoImports(ctx, harness), EMIT_GO_RUNTIME]
  if (shrinkWanted(c, table)) {
    parts.push(SHRINK_GO)
  }
  if (classesUsed(c)) {
    parts.push(EMIT_GO_MADE)
  }
  for (const b of bodies) {
    parts.push(b)
  }
  parts.push(emitGoMain(c))
  if (harness === "gotest") {
    parts.push(EMIT_GO_GOTEST)
    for (const k of c.clauses) {
      parts.push(emitGoGotest(k))
    }
  }
  return Ok(`${parts.join("\n\n")}\n`)
}
