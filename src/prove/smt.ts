/**
 * `prove/smt` — the meaning of a Nish function, as SMT-LIB2 over bit-vectors.
 *
 * A function's body is evaluated symbolically: every branch is taken, each
 * local becomes a term, and `if` merges the two sides. An integer is a
 * bit-vector of its own width, so a wrap, a masked shift count and a
 * truncating conversion mean here what docs/LANGUAGE.md of nish says they
 * mean. What panics (a signed overflow, a division by zero, `MIN / -1`) is
 * recorded as a condition of its own. A form with no rule here is refused by
 * name and place, never approximated.
 */

import { ProveConst, ProveFn, ProveModule, ProveNode, ProveProgram } from "./program"

/** The most definitions one evaluation may make before it is refused. */
const PROVE_MAX_DEFS: i32 = 50000

/** A value: its Nish type and the SMT term for it. */
export class ProveVal {
  /** The Nish type, such as `u64` or `boolean`. */
  type: string
  /** The SMT term. */
  term: string

  /**
   * Makes a value.
   *
   * @param type its Nish type
   * @param term its SMT term
   */
  constructor(type: string, term: string) {
    this.type = type
    this.term = term
  }
}

/** Something that ends the program with a panic: when, and where. */
export class ProvePanic {
  /** The name of the Bool that holds exactly when it is reached. */
  term: string
  /** What panics, such as `+ overflows i32`. */
  what: string
  /** Where it is, as `path:line:col`. */
  place: string

  /**
   * Makes a panic.
   *
   * @param term the Bool that holds when it is reached
   * @param what what panics
   * @param place where it is
   */
  constructor(term: string, what: string, place: string) {
    this.term = term
    this.what = what
    this.place = place
  }
}

/** One evaluation: the definitions made so far and what was met on the way. */
export class ProveCtx {
  /** The program evaluated. */
  program: ProveProgram
  /** Whether a call into another module answers an arbitrary value instead of its body's. */
  havoc: boolean
  /** The script's declarations and definitions, in order. */
  lines: string[]
  /** Every panic met. */
  panics: ProvePanic[]
  /** The Bool each branch and each `return` is reached under. */
  arms: string[]
  /** The functions of other modules the entry module calls. */
  units: ProveFn[]
  /** The symbols of the functions being evaluated, outermost first. */
  stack: string[]

  /**
   * Makes an evaluation that has met nothing yet.
   *
   * @param program the program
   * @param havoc whether a call into another module answers an arbitrary value
   */
  constructor(program: ProveProgram, havoc: boolean) {
    this.program = program
    this.havoc = havoc
    this.lines = []
    this.panics = []
    this.arms = []
    this.units = []
    this.stack = []
  }
}

/** The locals in scope, and when this point is reached. */
class ProveScope {
  live: string
  names: string[]
  vals: ProveVal[]

  constructor(live: string) {
    this.live = live
    this.names = []
    this.vals = []
  }

  find(name: string): i32 {
    let found = -1
    for (let i = 0; i < this.names.length; i++) {
      if (this.names[i] === name) {
        found = i
      }
    }
    return found
  }

  fork(live: string): ProveScope {
    const s = new ProveScope(live)
    for (const n of this.names) {
      s.names.push(n)
    }
    for (const v of this.vals) {
      s.vals.push(v)
    }
    return s
  }
}

/** The call being evaluated: its function and what it has returned so far. */
class ProveFrame {
  fn: ProveFn
  module: ProveModule
  decls: ProveNode[]
  ret: string = ""

  constructor(fn: ProveFn, module: ProveModule) {
    this.fn = fn
    this.module = module
    this.decls = []
  }
}

/**
 * The width of an integer type.
 *
 * @param type the Nish type
 * @returns its bits, or 0 when vector has no model of the type
 */
export const proveWidth = (type: string): i32 =>
  type === "i32" || type === "u32"
    ? 32
    : type === "i64" || type === "u64"
      ? 64
      : type === "u8"
        ? 8
        : type === "u16"
          ? 16
          : 0

const proveSigned = (type: string): boolean => type === "i32" || type === "i64"

/**
 * The SMT sort of a type.
 *
 * @param type the Nish type
 * @returns the sort, or "" when vector has no model of the type
 */
export const proveSort = (type: string): string => {
  if (type === "boolean") {
    return "Bool"
  }
  const w = proveWidth(type)
  return w === 0 ? "" : `(_ BitVec ${w})`
}

/**
 * Defines a term under a fresh name.
 *
 * @param c the evaluation
 * @param sort the term's sort
 * @param term the term
 * @returns the name
 */
export const proveDef = (c: ProveCtx, sort: string, term: string): string => {
  const name = `t${c.lines.length}`
  c.lines.push(`(define-fun ${name} () ${sort} ${term})`)
  return name
}

/**
 * Declares an arbitrary value of a type.
 *
 * @param c the evaluation
 * @param type the Nish type, which must have a sort
 * @returns the name of the constant
 */
export const proveDeclare = (c: ProveCtx, type: string): string => {
  const name = `v${c.lines.length}`
  c.lines.push(`(declare-const ${name} ${proveSort(type)})`)
  return name
}

const proveVal = (c: ProveCtx, type: string, term: string): ProveVal =>
  new ProveVal(type, proveDef(c, proveSort(type), term))

const proveRefuse = (c: ProveCtx, f: ProveFrame, node: ProveNode, what: string): string =>
  `${c.program.place(f.fn.module, node.start)}: ${f.fn.name} uses ${what}, which vector cannot model yet`

/** What a node vector has no rule for is called in a refusal. */
const proveForm = (node: ProveNode): string => {
  const k = node.kind
  if (k === "WHILE" || k === "DO" || k.startsWith("FOR")) return "a loop"
  if (k === "INDEX") return "an array or string access"
  if (k.startsWith("MEMBER")) return `the property \`${node.text}\``
  if (k === "STRING" || k === "TEMPLATE") return "a string"
  if (k === "NEW" || k === "ARRAY" || k === "OBJECT") return "an object or an array"
  if (k === "SWITCH") return "a switch"
  if (k === "BINARY") return `the operator \`${node.text}\``
  if (k.startsWith("UNARY")) return `\`${node.text}\` inside an expression`
  if (k === "NULL") return "null"
  return `a ${k} node`
}

/** `digits` with zeros in front, `size` long; "" when it is already longer. */
const provePad = (digits: string, size: i32): string => {
  let out = digits
  while (out.length > size && out.startsWith("0")) {
    out = out.substring(1)
  }
  if (out.length > size) {
    return ""
  }
  while (out.length < size) {
    out = `0${out}`
  }
  return out
}

const proveIsDigits = (text: string): boolean => {
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    if (c < 48 || c > 57) {
      return false
    }
  }
  return text.length > 0
}

/** A non-negative integer literal as a term of a width; "" when it is not one vector reads. */
const proveLiteral = (text: string, width: i32): string => {
  if (text.startsWith("0x") || text.startsWith("0X")) {
    const hex = provePad(text.substring(2), width / 4)
    return hex.length === 0 ? "" : `#x${hex}`
  }
  if (text.startsWith("0b") || text.startsWith("0B")) {
    const bits = provePad(text.substring(2), width)
    return bits.length === 0 ? "" : `#b${bits}`
  }
  return proveIsDigits(text) ? `(_ bv${text} ${width})` : ""
}

/** A module constant's folded value; null when its type or value has no model. */
const proveConstVal = (k: ProveConst): ProveVal | null => {
  if (k.type === "boolean") {
    return k.value === "true" || k.value === "false" ? new ProveVal(k.type, k.value) : null
  }
  const w = proveWidth(k.type)
  const negative = k.value.startsWith("-")
  const digits = negative ? k.value.substring(1) : k.value
  if (w === 0 || !proveIsDigits(digits)) {
    return null
  }
  const lit = proveLiteral(digits, w)
  return new ProveVal(k.type, negative ? `(bvneg ${lit})` : lit)
}

/** The constant a name means in a module, its own or imported; null when it is none. */
const proveFindConst = (c: ProveCtx, m: ProveModule, name: string): ProveConst | null => {
  for (const k of m.consts) {
    if (k.name === name) {
      return k
    }
  }
  const from = m.imported(name)
  if (from === null || !from.target.startsWith("const ")) {
    return null
  }
  // The dump names the constant and not its module: two modules that declare
  // the same name are told apart by neither, so that is no answer.
  const wanted = from.target.substring(6)
  let found: ProveConst | null = null
  let count = 0
  for (const other of c.program.modules) {
    for (const k of other.consts) {
      if (k.name === wanted) {
        found = k
        count = count > 0 ? 2 : 1
      }
    }
  }
  return count === 1 ? found : null
}

/** What a call's callee is: a function of the program, or a builtin's name. */
class ProveCallee {
  fn: ProveFn | null = null
  builtin: string = ""
}

const PROVE_GLOBALS: string = " toI32 toI64 toU8 toU16 toU32 toU64 "
const PROVE_WRAPPING: string = " wrappingAdd wrappingSub wrappingMul "

const proveCallee = (c: ProveCtx, f: ProveFrame, s: ProveScope, node: ProveNode): Result<ProveCallee, string> => {
  const callee = node.child(0)
  const out = new ProveCallee()
  if (callee.kind === "MEMBER" && callee.child(0).kind === "IDENT" && callee.child(0).text === "Math") {
    if ((callee.text === "min" || callee.text === "max") && s.find("Math") < 0) {
      out.builtin = callee.text
      return Ok(out)
    }
    return Err(proveRefuse(c, f, node, `\`Math.${callee.text}\``))
  }
  if (callee.kind !== "IDENT" || s.find(callee.text) >= 0) {
    return Err(proveRefuse(c, f, node, "a call of something other than a named function"))
  }
  const name = callee.text
  const own = f.module.fn(name)
  if (own !== null) {
    out.fn = own
    return Ok(out)
  }
  const from = f.module.imported(name)
  if (from === null) {
    if (PROVE_GLOBALS.indexOf(` ${name} `) >= 0) {
      out.builtin = name
      return Ok(out)
    }
  } else if (from.target.startsWith("function @")) {
    const fn = c.program.bySymbol(from.target.substring(10))
    if (fn !== null) {
      out.fn = fn
      return Ok(out)
    }
  } else if (from.target.startsWith("builtin ") && PROVE_WRAPPING.indexOf(` ${from.target.substring(8)} `) >= 0) {
    out.builtin = from.target.substring(8)
    return Ok(out)
  }
  return Err(proveRefuse(c, f, node, `a call of \`${name}\``))
}

const proveIsCompare = (op: string): boolean =>
  op === "===" || op === "!==" || op === "<" || op === "<=" || op === ">" || op === ">="

/** The type `a` and `b` share; "" when both are literals, whose type comes from around them. */
const proveJoinTypes = (
  c: ProveCtx,
  f: ProveFrame,
  s: ProveScope,
  a: ProveNode,
  b: ProveNode,
): Result<string, string> => {
  const left = proveTypeOf(c, f, s, a).orReturn()
  return left.length > 0 ? Ok(left) : proveTypeOf(c, f, s, b)
}

/** The type of an expression; "" for one made of number literals alone. */
const proveTypeOf = (c: ProveCtx, f: ProveFrame, s: ProveScope, node: ProveNode): Result<string, string> => {
  const k = node.kind
  if (k === "NUMBER") {
    return Ok("")
  }
  if (k === "TRUE" || k === "FALSE") {
    return Ok("boolean")
  }
  if (k === "PAREN") {
    return proveTypeOf(c, f, s, node.child(0))
  }
  if (k === "IDENT") {
    const at = s.find(node.text)
    if (at >= 0 && at < s.vals.length) {
      return Ok(s.vals[at].type)
    }
    const con = proveFindConst(c, f.module, node.text)
    return con !== null ? Ok(con.type) : Err(proveRefuse(c, f, node, `\`${node.text}\``))
  }
  if (k === "UNARY+prefix") {
    return node.text === "!" ? Ok("boolean") : proveTypeOf(c, f, s, node.child(0))
  }
  if (k === "BINARY") {
    if (proveIsCompare(node.text) || node.text === "&&" || node.text === "||") {
      return Ok("boolean")
    }
    return proveJoinTypes(c, f, s, node.child(0), node.child(1))
  }
  if (k === "CONDITIONAL") {
    return proveJoinTypes(c, f, s, node.child(1), node.child(2))
  }
  if (k === "CALL") {
    const callee = proveCallee(c, f, s, node).orReturn()
    const fn = callee.fn
    if (fn !== null) {
      return Ok(fn.returns)
    }
    if (callee.builtin.startsWith("to")) {
      return Ok(
        callee.builtin === "toI32" ? "i32" : callee.builtin === "toI64" ? "i64" : `u${callee.builtin.substring(3)}`,
      )
    }
    return proveJoinTypes(c, f, s, node.child(1).child(0), node.child(1).child(1))
  }
  return Err(proveRefuse(c, f, node, proveForm(node)))
}

/** Records a panic reached when this point is and `cond` holds. */
const provePanicWhen = (
  c: ProveCtx,
  f: ProveFrame,
  s: ProveScope,
  node: ProveNode,
  cond: string,
  what: string,
): void => {
  const term = proveDef(c, "Bool", `(and ${s.live} ${cond})`)
  c.panics.push(new ProvePanic(term, what, c.program.place(f.fn.module, node.start)))
}

/** `a op b` for two integers of one type. */
const proveArith = (
  c: ProveCtx,
  f: ProveFrame,
  s: ProveScope,
  node: ProveNode,
  op: string,
  a: ProveVal,
  b: ProveVal,
): Result<ProveVal, string> => {
  const w = proveWidth(a.type)
  if (w === 0 || a.type !== b.type) {
    return Err(proveRefuse(c, f, node, `\`${op}\` on ${a.type} and ${b.type}`))
  }
  const signed = proveSigned(a.type)
  const pair = `${a.term} ${b.term}`
  if (op === "+" || op === "-" || op === "*") {
    const name = op === "+" ? "add" : op === "-" ? "sub" : "mul"
    if (signed) {
      provePanicWhen(c, f, s, node, `(bvs${name}o ${pair})`, `\`${op}\` overflows ${a.type}`)
    }
    return Ok(proveVal(c, a.type, `(bv${name} ${pair})`))
  }
  if (op === "/" || op === "%") {
    provePanicWhen(c, f, s, node, `(= ${b.term} (_ bv0 ${w}))`, `\`${op}\` divides by zero`)
    if (signed) {
      provePanicWhen(c, f, s, node, `(bvsdivo ${pair})`, `\`${op}\` overflows ${a.type}`)
    }
    const name = op === "/" ? (signed ? "bvsdiv" : "bvudiv") : signed ? "bvsrem" : "bvurem"
    return Ok(proveVal(c, a.type, `(${name} ${pair})`))
  }
  if (op === "&" || op === "|" || op === "^") {
    return Ok(proveVal(c, a.type, `(${op === "&" ? "bvand" : op === "|" ? "bvor" : "bvxor"} ${pair})`))
  }
  if (op === "<<" || op === ">>" || op === ">>>") {
    // Nish masks the count to the width.
    const count = `(bvand ${b.term} (_ bv${toU32(w) - 1} ${w}))`
    const name = op === "<<" ? "bvshl" : op === ">>" && signed ? "bvashr" : "bvlshr"
    return Ok(proveVal(c, a.type, `(${name} ${a.term} ${count})`))
  }
  return Err(proveRefuse(c, f, node, `the operator \`${op}\``))
}

const proveCompare = (
  c: ProveCtx,
  f: ProveFrame,
  node: ProveNode,
  a: ProveVal,
  b: ProveVal,
): Result<ProveVal, string> => {
  const op = node.text
  const pair = `${a.term} ${b.term}`
  if (a.type !== b.type || proveSort(a.type) === "") {
    return Err(proveRefuse(c, f, node, `\`${op}\` on ${a.type} and ${b.type}`))
  }
  if (op === "===") {
    return Ok(proveVal(c, "boolean", `(= ${pair})`))
  }
  if (op === "!==") {
    return Ok(proveVal(c, "boolean", `(not (= ${pair}))`))
  }
  if (a.type === "boolean") {
    return Err(proveRefuse(c, f, node, `\`${op}\` on booleans`))
  }
  const sign = proveSigned(a.type) ? "s" : "u"
  const rel = op === "<" ? "lt" : op === "<=" ? "le" : op === ">" ? "gt" : "ge"
  return Ok(proveVal(c, "boolean", `(bv${sign}${rel} ${pair})`))
}

/** Evaluates `node` and refuses it unless its type is `type`. */
const proveExprAs = (
  c: ProveCtx,
  f: ProveFrame,
  s: ProveScope,
  node: ProveNode,
  type: string,
): Result<ProveVal, string> => {
  const v = proveExpr(c, f, s, node, type).orReturn()
  if (v.type !== type) {
    return Err(proveRefuse(c, f, node, `${v.type} where nish has ${type}`))
  }
  return Ok(v)
}

const proveBinary = (
  c: ProveCtx,
  f: ProveFrame,
  s: ProveScope,
  node: ProveNode,
  want: string,
): Result<ProveVal, string> => {
  const op = node.text
  if (op === "&&" || op === "||") {
    const a = proveExprAs(c, f, s, node.child(0), "boolean").orReturn()
    const before = s.live
    s.live = proveDef(c, "Bool", `(and ${before} ${op === "&&" ? a.term : `(not ${a.term})`})`)
    const b = proveExprAs(c, f, s, node.child(1), "boolean")
    s.live = before
    const right = b.orReturn()
    return Ok(proveVal(c, "boolean", `(${op === "&&" ? "and" : "or"} ${a.term} ${right.term})`))
  }
  const compare = proveIsCompare(op)
  const joined = proveJoinTypes(c, f, s, node.child(0), node.child(1)).orReturn()
  const type = joined.length > 0 ? joined : compare || proveWidth(want) === 0 ? "i32" : want
  const a = proveExprAs(c, f, s, node.child(0), type).orReturn()
  const b = proveExprAs(c, f, s, node.child(1), type).orReturn()
  return compare ? proveCompare(c, f, node, a, b) : proveArith(c, f, s, node, op, a, b)
}

const proveUnary = (
  c: ProveCtx,
  f: ProveFrame,
  s: ProveScope,
  node: ProveNode,
  want: string,
): Result<ProveVal, string> => {
  const op = node.text
  const arg = node.child(0)
  if (op === "!") {
    const v = proveExprAs(c, f, s, arg, "boolean").orReturn()
    return Ok(proveVal(c, "boolean", `(not ${v.term})`))
  }
  if (op !== "-" && op !== "~") {
    return Err(proveRefuse(c, f, node, proveForm(node)))
  }
  const v = proveExpr(c, f, s, arg, want).orReturn()
  if (proveWidth(v.type) === 0) {
    return Err(proveRefuse(c, f, node, `\`${op}\` on ${v.type}`))
  }
  // `-9223372036854775808` is one literal to nish, and no overflow.
  if (op === "-" && proveSigned(v.type) && arg.kind !== "NUMBER") {
    provePanicWhen(c, f, s, node, `(bvnego ${v.term})`, `\`-\` overflows ${v.type}`)
  }
  return Ok(proveVal(c, v.type, `(${op === "-" ? "bvneg" : "bvnot"} ${v.term})`))
}

const proveConditional = (
  c: ProveCtx,
  f: ProveFrame,
  s: ProveScope,
  node: ProveNode,
  want: string,
): Result<ProveVal, string> => {
  const cond = proveExprAs(c, f, s, node.child(0), "boolean").orReturn()
  const joined = proveJoinTypes(c, f, s, node.child(1), node.child(2)).orReturn()
  const type = joined.length > 0 ? joined : want.length > 0 ? want : "i32"
  const before = s.live
  s.live = proveDef(c, "Bool", `(and ${before} ${cond.term})`)
  c.arms.push(s.live)
  const a = proveExprAs(c, f, s, node.child(1), type)
  s.live = proveDef(c, "Bool", `(and ${before} (not ${cond.term}))`)
  c.arms.push(s.live)
  const b = proveExprAs(c, f, s, node.child(2), type)
  s.live = before
  const yes = a.orReturn()
  const no = b.orReturn()
  return Ok(proveVal(c, type, `(ite ${cond.term} ${yes.term} ${no.term})`))
}

/** `toU64(x)` and its kind: a sign or zero extension by the source, or a truncation. */
const proveConvert = (c: ProveCtx, v: ProveVal, to: string): ProveVal => {
  const from = proveWidth(v.type)
  const w = proveWidth(to)
  if (w === from) {
    return new ProveVal(to, v.term)
  }
  if (w < from) {
    return proveVal(c, to, `((_ extract ${toU32(w) - 1} 0) ${v.term})`)
  }
  return proveVal(c, to, `((_ ${proveSigned(v.type) ? "sign" : "zero"}_extend ${toU32(w) - toU32(from)}) ${v.term})`)
}

const proveBuiltin = (
  c: ProveCtx,
  f: ProveFrame,
  s: ProveScope,
  node: ProveNode,
  name: string,
  want: string,
): Result<ProveVal, string> => {
  const args = node.child(1)
  if (name.startsWith("to")) {
    const v = proveExpr(c, f, s, args.child(0), "").orReturn()
    if (args.children.length !== 1 || proveWidth(v.type) === 0) {
      return Err(proveRefuse(c, f, node, `\`${name}\` of ${v.type}`))
    }
    return Ok(proveConvert(c, v, proveTypeOf(c, f, s, node).orReturn()))
  }
  const joined = proveTypeOf(c, f, s, node).orReturn()
  const type = joined.length > 0 ? joined : proveWidth(want) > 0 ? want : "i32"
  if (args.children.length !== 2 || proveWidth(type) === 0) {
    return Err(proveRefuse(c, f, node, `\`${name}\` of ${args.children.length} arguments`))
  }
  const a = proveExprAs(c, f, s, args.child(0), type).orReturn()
  const b = proveExprAs(c, f, s, args.child(1), type).orReturn()
  const pair = `${a.term} ${b.term}`
  if (name === "min" || name === "max") {
    const less = proveSigned(type) ? "bvsle" : "bvule"
    return Ok(proveVal(c, type, `(ite (${less} ${pair}) ${name === "min" ? pair : `${b.term} ${a.term}`})`))
  }
  return Ok(
    proveVal(c, type, `(${name === "wrappingAdd" ? "bvadd" : name === "wrappingSub" ? "bvsub" : "bvmul"} ${pair})`),
  )
}

const proveCall = (
  c: ProveCtx,
  f: ProveFrame,
  s: ProveScope,
  node: ProveNode,
  want: string,
): Result<ProveVal, string> => {
  if (node.children.length !== 2) {
    return Err(proveRefuse(c, f, node, "a call with type arguments"))
  }
  const callee = proveCallee(c, f, s, node).orReturn()
  const fn = callee.fn
  if (fn === null) {
    return proveBuiltin(c, f, s, node, callee.builtin, want)
  }
  const given = node.child(1).children
  if (given.length !== fn.types.length) {
    return Err(proveRefuse(c, f, node, `a call of \`${fn.name}\` with ${given.length} arguments`))
  }
  const args: ProveVal[] = []
  const types = fn.types
  for (let i = 0; i < given.length && i < types.length; i++) {
    const type = types[i]
    if (proveSort(type) === "") {
      return Err(proveRefuse(c, f, node, `\`${fn.name}\`, which takes ${type}`))
    }
    args.push(proveExprAs(c, f, s, given[i], type).orReturn())
  }
  if (proveSort(fn.returns) === "") {
    return Err(proveRefuse(c, f, node, `\`${fn.name}\`, which returns ${fn.returns}`))
  }
  if (f.fn.module === 0 && fn.module !== 0) {
    let known = false
    for (const u of c.units) {
      known = known || u.symbol === fn.symbol
    }
    if (!known) {
      c.units.push(fn)
    }
    if (c.havoc) {
      return Ok(new ProveVal(fn.returns, proveDeclare(c, fn.returns)))
    }
  }
  return proveApply(c, fn, args, s.live)
}

const proveExpr = (
  c: ProveCtx,
  f: ProveFrame,
  s: ProveScope,
  node: ProveNode,
  want: string,
): Result<ProveVal, string> => {
  if (c.lines.length > PROVE_MAX_DEFS) {
    return Err(proveRefuse(c, f, node, `more than ${PROVE_MAX_DEFS} steps`))
  }
  const k = node.kind
  if (k === "NUMBER") {
    const type = proveWidth(want) > 0 ? want : "i32"
    const lit = proveLiteral(node.text, proveWidth(type))
    return lit.length > 0 ? Ok(new ProveVal(type, lit)) : Err(proveRefuse(c, f, node, `the literal \`${node.text}\``))
  }
  if (k === "TRUE") return Ok(new ProveVal("boolean", "true"))
  if (k === "FALSE") return Ok(new ProveVal("boolean", "false"))
  if (k === "PAREN") return proveExpr(c, f, s, node.child(0), want)
  if (k === "IDENT") {
    const at = s.find(node.text)
    if (at >= 0 && at < s.vals.length) {
      return Ok(s.vals[at])
    }
    const con = proveFindConst(c, f.module, node.text)
    const v: ProveVal | null = con === null ? null : proveConstVal(con)
    return v !== null ? Ok(v) : Err(proveRefuse(c, f, node, `\`${node.text}\``))
  }
  if (k === "BINARY") return proveBinary(c, f, s, node, want)
  if (k === "UNARY+prefix") return proveUnary(c, f, s, node, want)
  if (k === "CONDITIONAL") return proveConditional(c, f, s, node, want)
  if (k === "CALL") return proveCall(c, f, s, node, want)
  return Err(proveRefuse(c, f, node, proveForm(node)))
}

/** Every local a body declares, in source order. */
const proveDecls = (node: ProveNode, out: ProveNode[]): void => {
  if (node.kind === "VAR_DECL") {
    out.push(node)
  }
  for (const child of node.children) {
    proveDecls(child, out)
  }
}

const proveLocal = (c: ProveCtx, f: ProveFrame, s: ProveScope, decl: ProveNode): Result<boolean, string> => {
  let type = ""
  for (let i = 0; i < f.decls.length && i < f.fn.localTypes.length; i++) {
    if (f.decls[i].start === decl.start) {
      type = f.fn.localTypes[i]
    }
  }
  if (decl.child(0).kind !== "IDENT" || decl.child(2).kind === "EMPTY" || proveSort(type) === "") {
    return Err(proveRefuse(c, f, decl, type.length > 0 ? `a local of type ${type}` : "a local with no single value"))
  }
  const v = proveExprAs(c, f, s, decl.child(2), type).orReturn()
  s.names.push(decl.child(0).text)
  s.vals.push(v)
  return Ok(true)
}

/** What a local worth `old` holds after `x = e`, `x += e`, `x++` or their kind. */
const proveAssigned = (
  c: ProveCtx,
  f: ProveFrame,
  s: ProveScope,
  node: ProveNode,
  old: ProveVal,
): Result<ProveVal, string> => {
  if (node.kind.startsWith("UNARY") && (node.text === "++" || node.text === "--")) {
    const one = new ProveVal(old.type, proveLiteral("1", proveWidth(old.type)))
    return proveArith(c, f, s, node, node.text === "++" ? "+" : "-", old, one)
  }
  if (node.kind === "BINARY" && node.text === "=") {
    return proveExprAs(c, f, s, node.child(1), old.type)
  }
  if (node.kind === "BINARY" && node.text.endsWith("=") && !proveIsCompare(node.text)) {
    const by = proveExprAs(c, f, s, node.child(1), old.type).orReturn()
    return proveArith(c, f, s, node, node.text.substring(0, node.text.length - 1), old, by)
  }
  return Err(proveRefuse(c, f, node, proveForm(node)))
}

/** An assignment, as a statement. */
const proveAssign = (c: ProveCtx, f: ProveFrame, s: ProveScope, node: ProveNode): Result<boolean, string> => {
  const target = node.child(0)
  const at = target.kind === "IDENT" ? s.find(target.text) : -1
  if (at < 0 || at >= s.vals.length) {
    return Err(proveRefuse(c, f, node, "a write to something other than a local"))
  }
  const v = proveAssigned(c, f, s, node, s.vals[at]).orReturn()
  if (at < s.vals.length) {
    s.vals[at] = v
  }
  return Ok(true)
}

const proveIf = (c: ProveCtx, f: ProveFrame, s: ProveScope, node: ProveNode): Result<boolean, string> => {
  const cond = proveExprAs(c, f, s, node.child(0), "boolean").orReturn()
  const yes = s.fork(proveDef(c, "Bool", `(and ${s.live} ${cond.term})`))
  const no = s.fork(proveDef(c, "Bool", `(and ${s.live} (not ${cond.term}))`))
  c.arms.push(yes.live)
  c.arms.push(no.live)
  proveStmt(c, f, yes, node.child(1)).orReturn()
  proveStmt(c, f, no, node.child(2)).orReturn()
  s.live = proveDef(c, "Bool", `(or ${yes.live} ${no.live})`)
  const merged: ProveVal[] = []
  for (let i = 0; i < yes.vals.length && i < no.vals.length; i++) {
    const a = yes.vals[i]
    const b = no.vals[i]
    merged.push(a.term === b.term ? a : proveVal(c, a.type, `(ite ${cond.term} ${a.term} ${b.term})`))
  }
  s.vals = merged
  return Ok(true)
}

const proveReturn = (c: ProveCtx, f: ProveFrame, s: ProveScope, value: ProveNode): Result<boolean, string> => {
  const v = proveExprAs(c, f, s, value, f.fn.returns).orReturn()
  c.arms.push(s.live)
  f.ret = f.ret === "" ? v.term : proveDef(c, proveSort(v.type), `(ite ${s.live} ${v.term} ${f.ret})`)
  s.live = "false"
  return Ok(true)
}

const proveStmt = (c: ProveCtx, f: ProveFrame, s: ProveScope, node: ProveNode): Result<boolean, string> => {
  const k = node.kind
  if (k === "EMPTY") {
    return Ok(true)
  }
  if (k === "BLOCK") {
    const outer = s.names.length
    for (const child of node.children) {
      proveStmt(c, f, s, child).orReturn()
    }
    while (s.names.length > 0 && s.names.length > outer) {
      s.names.pop()
    }
    while (s.vals.length > 0 && s.vals.length > outer) {
      s.vals.pop()
    }
    return Ok(true)
  }
  if (k === "VAR" || k === "VAR+const") {
    for (const decl of node.child(0).children) {
      proveLocal(c, f, s, decl).orReturn()
    }
    return Ok(true)
  }
  if (k === "EXPR_STMT") return proveAssign(c, f, s, node.child(0))
  if (k === "IF") return proveIf(c, f, s, node)
  if (k === "RETURN") return proveReturn(c, f, s, node.child(0))
  return Err(proveRefuse(c, f, node, proveForm(node)))
}

/**
 * Evaluates a call.
 *
 * @param c the evaluation
 * @param fn the function called
 * @param args its arguments, one per parameter and of its type
 * @param live the Bool that holds when the call is reached
 * @returns what it returns, or `Err` naming the first form vector cannot model
 */
export const proveApply = (c: ProveCtx, fn: ProveFn, args: ProveVal[], live: string): Result<ProveVal, string> => {
  const at = fn.module
  const node = fn.node
  if (at < 0 || at >= c.program.modules.length || node === null) {
    return Err(`nish --emit-ast holds no body for ${fn.name}`)
  }
  const f = new ProveFrame(fn, c.program.modules[at])
  for (const open of c.stack) {
    if (open === fn.symbol) {
      return Err(proveRefuse(c, f, node, "recursion"))
    }
  }
  const params = node.child(1).children
  const body = node.child(3)
  if (node.child(4).children.length > 0 || params.length !== args.length || proveSort(fn.returns) === "") {
    return Err(proveRefuse(c, f, node, `a signature of type parameters, defaults or ${fn.returns}`))
  }
  const s = new ProveScope(live)
  for (let i = 0; i < params.length && i < args.length; i++) {
    const p = params[i]
    const arg = args[i]
    if (p.kind !== "PARAM" || p.children.length !== 2) {
      return Err(proveRefuse(c, f, p, "a default or optional parameter"))
    }
    s.names.push(p.child(0).text)
    s.vals.push(arg)
  }
  // The checker lists a function's locals in source order; the types below are
  // matched to the tree by that order, so the two lists must be one list.
  proveDecls(body, f.decls)
  let same = f.decls.length === fn.locals.length
  for (let i = 0; i < f.decls.length && i < fn.locals.length; i++) {
    same = same && f.decls[i].child(0).text === fn.locals[i]
  }
  if (!same) {
    return Err(proveRefuse(c, f, node, "locals nish lists in another order than its tree"))
  }
  c.stack.push(fn.symbol)
  const done = body.kind === "BLOCK" ? proveStmt(c, f, s, body) : proveReturn(c, f, s, body)
  if (c.stack.length > 0) {
    c.stack.pop()
  }
  done.orReturn()
  if (f.ret === "") {
    return Err(proveRefuse(c, f, node, "no return value"))
  }
  return Ok(new ProveVal(fn.returns, f.ret))
}
