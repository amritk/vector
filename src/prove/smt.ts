/**
 * `prove/smt` — the meaning of a Nish function, as SMT-LIB2 over bit-vectors.
 *
 * A function's body is evaluated symbolically: every branch is taken, each
 * local becomes a term, and `if` merges the two sides. An integer is a
 * bit-vector of its own width, so a wrap, a masked shift count and a
 * truncating conversion mean here what docs/LANGUAGE.md of nish says they
 * mean. What panics (a signed overflow, a division by zero, `MIN / -1`, a
 * value outside the `integer<Lo, Hi>` it enters) is recorded as a condition
 * of its own. A form with no rule here is refused by name and place, never
 * approximated.
 *
 * A loop is unrolled. Where the unrolling stops, the inputs that would need
 * one more turn are recorded as an overrun, and nothing is proven until z3
 * shows there are none. So what decides when to stop (a counter whose value
 * is known, or a question to z3) can only cost an answer, never make one wrong.
 *
 * A `u8[]` is a reference, and a heap says what each array holds: its length
 * and its bytes. So a write through one name is read through every other name
 * of the same array, and two parameters may be one array (`proveEvaluate`). A
 * read or write outside an array panics, whatever the type of the index. What
 * changes a length, such as `push`, is refused.
 *
 * An enum is the i32 it is at run time: one of its members, or the 0 nish
 * fills an array of them with. A string has no term: it may be handed to
 * `panic`, through parameters perhaps, and any other use is refused.
 *
 * An evaluation ends at the first form it refuses. `proveBlockers` then makes
 * another that lists the rest: it notes each refusal, puts a value of no
 * meaning in the place of what was refused, and goes on. It answers with
 * refusals alone, so no verdict can come from one of those values.
 */

import { split } from "nish/text"
import { proveAsk } from "./ask"
import { PROVE_ENUM, ProveConst, ProveFn, ProveModule, ProveNode, ProveProgram } from "./program"

/** The most definitions one evaluation may make before it is refused. */
const PROVE_MAX_DEFS: i32 = 50000
/** The most turns of a loop that are unrolled. */
export const PROVE_MAX_TURNS: i32 = 256

/** The turns of a loop after which an evaluation of any length gives up, when z3 cannot say that they end. */
const PROVE_LONG_TURNS: u32 = 32

/** The type of a value that stands for one vector could not model; no Nish type is spelled so. */
const PROVE_UNKNOWN: string = "<unknown>"

/** The sort of an array's bytes: one at every index, of which those below its length mean something. */
const PROVE_BYTES: string = "(Array (_ BitVec 32) (_ BitVec 8))"

/** The bytes of an array with none. */
const PROVE_NO_BYTES: string = "((as const (Array (_ BitVec 32) (_ BitVec 8))) #x00)"

/**
 * What an array holds at one point of an evaluation: its length and its bytes.
 * They are two terms: z3 is far slower on one value that holds both.
 */
export class ProveBytes {
  /** The term for its length, 32 bits wide. */
  length: string
  /** The term for its bytes, an SMT array of them. */
  at: string
  /** Whether `size` is the length it always has; as `ProveVal.known`, no proof rests on it. */
  known: boolean = false
  /** Its length when known. */
  size: i32 = 0

  /**
   * Makes the contents of an array.
   *
   * @param length the term for its length
   * @param at the term for its bytes
   */
  constructor(length: string, at: string) {
    this.length = length
    this.at = at
  }
}

/** A value: its Nish type and the SMT term for it. */
export class ProveVal {
  /** The Nish type, such as `u64` or `boolean`. */
  type: string
  /** The SMT term; of a `u8[]`, the number of the array it refers to. */
  term: string
  /** Of a `u8[]`, the number of every array it may refer to, one of them its `term`; none for another type. */
  targets: i32[]
  /** Whether `value` is what it always is. Only the unrolling of loops asks, and no proof rests on it. */
  known: boolean = false
  /** Its value when known; 1 and 0 for true and false. */
  value: i32 = 0

  /**
   * Makes a value.
   *
   * @param type its Nish type
   * @param term its SMT term
   */
  constructor(type: string, term: string) {
    this.type = type
    this.term = term
    this.targets = []
  }

  /**
   * The same value read as another type of its sort.
   *
   * @param type the Nish type
   * @returns the value
   */
  as(type: string): ProveVal {
    const v = new ProveVal(type, this.term)
    v.known = this.known
    v.value = this.value
    for (const t of this.targets) {
      v.targets.push(t)
    }
    return v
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
  /** What the panics met say, in order: what panics, and each message literal as it is written, with when it is reached. */
  said: ProvePanic[]
  /** What ends an unrolled loop too early: the inputs that need another turn, and the loop's place. */
  overruns: ProvePanic[]
  /** The place in the source of each branch met, one entry however often it is met. */
  armKeys: string[]
  /** For each of `armKeys`, the Bool that holds when it is reached. */
  arms: string[]
  /** The functions of other modules the entry module calls. */
  units: ProveFn[]
  /** How many calls of `panic` were met: each ends its path, as a `return` does. */
  ends: u32 = 0
  /** When `havoc`, the Bool each call of a unit for no value is reached by: it may panic there. */
  mayPanic: string[]
  /** The module constants that are arrays, as `<module>:<name>`, once they are defined. */
  tableKeys: string[]
  /** For each of `tableKeys`, the array. */
  tables: ProveVal[]
  /** Every array met, by number: what it held when it was made. The parameters' come first. */
  objects: ProveBytes[]
  /** How many of `objects` are the parameters'. */
  params: i32 = 0
  /** Whether parameters may be one array; `proveEvaluate` decides. */
  shared: boolean = false
  /** Whether it was met that parameters being one array can matter: one is written to, or two are compared. */
  shares: boolean = false
  /** What each of `objects` holds when the evaluation ends; one that is missing was never written to. */
  left: ProveBytes[]
  /** The symbols of the functions being evaluated, outermost first. */
  stack: string[]
  /** Whether arrays have any length, so that a loop over one is given up on early rather than unrolled in full. */
  long: boolean = false
  /** The most bytes an array of this evaluation has, unless it is `long`. */
  longest: i32
  /** This listing's mark on the nodes it has met when the evaluation lists blockers; 0 when it is a proof's. */
  listing: u32 = 0
  /** The refusals a listing has met, each once. */
  blockers: string[]

  /**
   * Makes an evaluation that has met nothing yet.
   *
   * @param program the program
   * @param havoc whether a call into another module answers an arbitrary value
   */
  constructor(program: ProveProgram, havoc: boolean) {
    this.program = program
    this.havoc = havoc
    this.longest = program.maxLength
    this.lines = []
    this.panics = []
    this.said = []
    this.overruns = []
    this.armKeys = []
    this.arms = []
    this.units = []
    this.mayPanic = []
    this.tableKeys = []
    this.tables = []
    this.objects = []
    this.left = []
    this.stack = []
    this.blockers = []
  }

  /**
   * Records that a branch is reached, joined to its other visits: a branch
   * in a loop or in a function called twice is one branch.
   *
   * @param key the branch's place in the source
   * @param live the Bool that holds when it is reached this time
   */
  arm(key: string, live: string): void {
    for (let i = 0; i < this.arms.length && i < this.armKeys.length; i++) {
      if (this.armKeys[i] === key) {
        const joined = proveDef(this, "Bool", `(or ${this.arms[i]} ${live})`)
        if (i < this.arms.length) {
          this.arms[i] = joined
        }
        return
      }
    }
    this.armKeys.push(key)
    this.arms.push(live)
  }
}

/** The locals in scope, what each array holds, and when this point is reached. */
class ProveScope {
  live: string
  names: string[]
  vals: ProveVal[]
  /** What each array of `ProveCtx.objects` holds here; one past the end has not been written to. */
  heap: ProveBytes[]

  constructor(live: string) {
    this.live = live
    this.names = []
    this.vals = []
    this.heap = []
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
    s.heap = proveCopyHeap(this.heap)
    return s
  }
}

const proveCopyHeap = (heap: ProveBytes[]): ProveBytes[] => {
  const out: ProveBytes[] = []
  for (const b of heap) {
    out.push(b)
  }
  return out
}

/** The loop being unrolled, or the switch: where `break` and `continue` left it from. */
class ProveLoop {
  /** Whether it is a switch, which a `continue` is not about. */
  isSwitch: boolean
  breaks: ProveScope[]
  continues: ProveScope[]

  constructor(isSwitch: boolean) {
    this.isSwitch = isSwitch
    this.breaks = []
    this.continues = []
  }
}

/** The call being evaluated: its function and what it has returned so far. */
class ProveFrame {
  fn: ProveFn
  module: ProveModule
  decls: ProveNode[]
  loops: ProveLoop[]
  /** What it has returned so far, when that is a value. */
  ret: ProveVal | null = null
  /** How many times it was left by a `return`. */
  returns: u32 = 0
  /** What each array holds where it was left. */
  heap: ProveBytes[]

  constructor(fn: ProveFn, module: ProveModule) {
    this.fn = fn
    this.module = module
    this.decls = []
    this.loops = []
    this.heap = []
  }
}

const proveSigned = (type: string): boolean => type === "i32" || type === "i64"

/**
 * A decimal i32 as a term.
 *
 * @param text the digits, after a `-` perhaps
 * @returns the term, 32 bits wide
 */
export const proveSignedLiteral = (text: string): string =>
  text.startsWith("-") ? `(bvneg (_ bv${text.substring(1)} 32))` : `(_ bv${text} 32)`

/**
 * The ends of a ranged type.
 *
 * @param type the Nish type
 * @returns the terms for `Lo` and `Hi` of `integer<Lo, Hi>`; none for any other type
 */
export const proveRange = (type: string): string[] => {
  const comma = toI32(type.indexOf(", "))
  if (!type.startsWith("integer<") || !type.endsWith(">") || comma < 9) {
    return []
  }
  const high = type.substring(toI32(toU32(comma) + 2), type.length - 1)
  return [proveSignedLiteral(type.substring(8, comma)), proveSignedLiteral(high)]
}

/**
 * The type an operator reads a value of a type as.
 *
 * @param type the Nish type
 * @returns `i32` for `integer<Lo, Hi>`, `u8[]` for `readonly u8[]`, and any other type as it is
 */
export const proveBase = (type: string): string =>
  type === "readonly u8[]" ? "u8[]" : proveRange(type).length === 2 ? "i32" : type

/**
 * Whether a type is the one array vector has a model of.
 *
 * @param type the Nish type
 * @returns true for `u8[]` and `readonly u8[]`
 */
export const proveIsBytes = (type: string): boolean => proveBase(type) === "u8[]"

/**
 * The condition that a term is in a type's range.
 *
 * @param type the Nish type
 * @param term a term of its sort
 * @returns the condition, or "" when the type is not `integer<Lo, Hi>`
 */
export const proveInRange = (type: string, term: string): string => {
  const ends = proveRange(type)
  return ends.length === 2 ? `(and (bvsle ${ends[0]} ${term}) (bvsle ${term} ${ends[1]}))` : ""
}

/**
 * The condition that one of some recorded conditions holds.
 *
 * @param list panics or overruns
 * @returns the condition, false for none
 */
export const proveAnyOf = (list: ProvePanic[]): string => {
  const terms: string[] = ["false"]
  for (const p of list) {
    terms.push(p.term)
  }
  return `(or ${terms.join(" ")})`
}

/**
 * The width of an integer type.
 *
 * @param type the Nish type
 * @returns its bits, or 0 when vector has no model of the type
 */
export const proveWidth = (type: string): i32 => {
  const base = proveBase(type)
  if (base === "i32" || base === "u32") return 32
  if (base === "i64" || base === "u64") return 64
  return base === "u8" ? 8 : base === "u16" ? 16 : 0
}

/**
 * The SMT sort of a type.
 *
 * @param type the Nish type
 * @returns the sort, that of a reference for a `u8[]`, or "" when vector has no model of the type
 */
export const proveSort = (type: string): string => {
  if (type === "boolean") {
    return "Bool"
  }
  const w = type.startsWith(PROVE_ENUM) || proveIsBytes(type) ? 32 : proveWidth(type)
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
 * Declares an arbitrary value of a type; one of `integer<Lo, Hi>` is in range,
 * and one of an enum is a member or 0, which `new Array<Kind>(1)` holds whatever the members are.
 *
 * @param c the evaluation
 * @param type the Nish type, which must have a sort and not be an array
 * @returns the name of the constant
 */
export const proveDeclare = (c: ProveCtx, type: string): string => {
  const sort = proveSort(type)
  const name = `v${c.lines.length}`
  c.lines.push(`(declare-const ${name} ${sort})`)
  const inRange = proveInRange(type, name)
  if (inRange.length > 0) {
    c.lines.push(`(assert ${inRange})`)
  }
  const e = c.program.enumOf(type)
  if (e !== null) {
    const any: string[] = [`(= ${name} (_ bv0 32))`]
    for (const value of e.values) {
      any.push(`(= ${name} ${proveSignedLiteral(`${value}`)})`)
    }
    c.lines.push(`(assert (or ${any.join(" ")}))`)
  }
  return name
}

const proveVal = (c: ProveCtx, type: string, term: string): ProveVal =>
  new ProveVal(type, proveDef(c, proveSort(type), term))

/** Adds an array that holds `bytes`, and refers to it. */
const proveNewArray = (c: ProveCtx, bytes: ProveBytes): ProveVal => {
  const id = toI32(c.objects.length)
  c.objects.push(bytes)
  const v = new ProveVal("u8[]", `(_ bv${id} 32)`)
  v.targets.push(id)
  return v
}

/**
 * Declares what an array may hold: anything, of any length nish can count, which is an i32.
 *
 * @param c the evaluation
 * @returns its length and bytes
 */
export const proveAnyBytes = (c: ProveCtx): ProveBytes => {
  const length = proveDeclare(c, "i32")
  c.lines.push(`(assert (bvsge ${length} (_ bv0 32)))`)
  const at = `v${c.lines.length}`
  c.lines.push(`(declare-const ${at} ${PROVE_BYTES})`)
  return new ProveBytes(length, at)
}

/** An arbitrary value of a type with a sort; a `u8[]` is a new array that holds anything. */
const proveArbitrary = (c: ProveCtx, type: string): ProveVal =>
  proveIsBytes(type) ? proveNewArray(c, proveAnyBytes(c)) : new ProveVal(proveBase(type), proveDeclare(c, type))

/** An array of `size` bytes, all given by the term `at`. */
const proveSized = (c: ProveCtx, size: i32, at: string): ProveVal => {
  const bytes = new ProveBytes(`(_ bv${size} 32)`, proveDef(c, PROVE_BYTES, at))
  bytes.known = true
  bytes.size = size
  c.longest = Math.max(c.longest, size)
  return proveNewArray(c, bytes)
}

/** What array `id` holds in `heap`. */
const proveHeld = (c: ProveCtx, heap: ProveBytes[], id: i32): ProveBytes =>
  id >= 0 && id < heap.length
    ? heap[id]
    : id >= 0 && id < c.objects.length
      ? c.objects[id]
      : new ProveBytes(PROVE_UNKNOWN, PROVE_UNKNOWN)

/** What an array holds when it is `a` if `cond` holds, and `b` if not. */
const proveJoinBytes = (c: ProveCtx, cond: string, a: ProveBytes, b: ProveBytes): ProveBytes => {
  if (a.length === b.length && a.at === b.at) {
    return a
  }
  const out = new ProveBytes(
    a.length === b.length ? a.length : proveDef(c, "(_ BitVec 32)", `(ite ${cond} ${a.length} ${b.length})`),
    a.at === b.at ? a.at : proveDef(c, PROVE_BYTES, `(ite ${cond} ${a.at} ${b.at})`),
  )
  out.known = a.known && b.known && a.size === b.size
  out.size = a.size
  return out
}

/** The heap that is `a` if `cond` holds, and `b` if not. An array only one of them has met is unused by the other. */
const proveJoinHeaps = (c: ProveCtx, cond: string, a: ProveBytes[], b: ProveBytes[]): ProveBytes[] => {
  const out: ProveBytes[] = []
  for (let id = 0; id < Math.max(a.length, b.length); id++) {
    out.push(proveJoinBytes(c, cond, proveHeld(c, a, id), proveHeld(c, b, id)))
  }
  return out
}

/** The value that is `a` if `cond` holds, and `b` if not, both of one type. */
const proveJoin = (c: ProveCtx, cond: string, a: ProveVal, b: ProveVal): ProveVal => {
  if (a.term === b.term) {
    return a
  }
  const v = proveVal(c, a.type, `(ite ${cond} ${a.term} ${b.term})`)
  for (const t of a.targets) {
    v.targets.push(t)
  }
  for (const t of b.targets) {
    if (v.targets.indexOf(t) < 0) {
      v.targets.push(t)
    }
  }
  return v
}

/**
 * What the array a `u8[]` refers to holds.
 *
 * @param c the evaluation
 * @param heap what each array holds
 * @param array the `u8[]`
 * @returns its length and bytes
 */
export const proveBytesOf = (c: ProveCtx, heap: ProveBytes[], array: ProveVal): ProveBytes => {
  let out: ProveBytes | null = null
  for (const id of array.targets) {
    const held = proveHeld(c, heap, id)
    out = out === null ? held : proveJoinBytes(c, `(= ${array.term} (_ bv${id} 32))`, held, out)
  }
  return out ?? new ProveBytes(PROVE_UNKNOWN, PROVE_UNKNOWN)
}

/** Makes array `id` hold `bytes` from here on, if it is the one `array` refers to. */
const proveHold = (c: ProveCtx, s: ProveScope, array: ProveVal, id: i32, bytes: ProveBytes): void => {
  c.shares = c.shares || id < c.params
  while (s.heap.length <= id && s.heap.length < c.objects.length) {
    s.heap.push(proveHeld(c, s.heap, toI32(s.heap.length)))
  }
  if (id >= 0 && id < s.heap.length) {
    const only = array.targets.length === 1
    const now = only ? bytes : proveJoinBytes(c, `(= ${array.term} (_ bv${id} 32))`, bytes, s.heap[id])
    if (id < s.heap.length) {
      s.heap[id] = now
    }
  }
}

/** Whether `array` may be a module's own table, which nothing may write to. */
const proveMayBeTable = (c: ProveCtx, array: ProveVal): boolean => {
  for (const table of c.tables) {
    for (const id of table.targets) {
      if (array.targets.indexOf(id) >= 0) {
        return true
      }
    }
  }
  return false
}

/** Notes the value `v` always has, when it fits its type and an i32. */
const proveKnow = (v: ProveVal, value: i64): ProveVal => {
  const low: i64 = v.type === "i32" || v.type === "i64" ? -2147483648 : 0
  const high: i64 = v.type === "u8" ? 255 : v.type === "u16" ? 65535 : 2147483647
  if (value >= low && value <= high) {
    v.known = true
    v.value = toI32(value)
  }
  return v
}

/** Notes the value of `a op b` when both are known, for the operators loop counters use. */
const proveKnowArith = (v: ProveVal, op: string, a: ProveVal, b: ProveVal): ProveVal => {
  if (!a.known || !b.known) {
    return v
  }
  const x = toI64(a.value)
  const y = toI64(b.value)
  if (op === "+") return proveKnow(v, x + y)
  if (op === "-") return proveKnow(v, x - y)
  if (op === "*") return proveKnow(v, x * y)
  // Nish masks a count to the width, so one past it is left unknown.
  if (x < 0 || y < 0 || y > 30 || y >= toI64(proveWidth(v.type))) return v
  if (op === "<<") return proveKnow(v, x << y)
  return op === ">>" || op === ">>>" ? proveKnow(v, x >> y) : v
}

const proveKnowCompare = (v: ProveVal, op: string, a: ProveVal, b: ProveVal): ProveVal => {
  if (a.known && b.known) {
    const x = a.value
    const y = b.value
    const less = op === "<" || op === "<=" ? x < y : op === ">" || op === ">=" ? x > y : false
    const same = op === "===" || op === "<=" || op === ">=" ? x === y : op === "!==" ? x !== y : false
    v.known = true
    v.value = less || same ? 1 : 0
  }
  return v
}

const proveRefuse = (c: ProveCtx, f: ProveFrame, node: ProveNode, what: string): string =>
  `${c.program.place(f.fn.module, node.start)}: ${f.fn.name} uses ${what}, which vector cannot model yet`

/** Adds a refusal to the listing, unless it only follows from an earlier one: it is about a stand-in's type. */
const proveNote = (c: ProveCtx, why: string): void => {
  if (why.indexOf(PROVE_UNKNOWN) >= 0) {
    return
  }
  for (const b of c.blockers) {
    if (b === why) {
      return
    }
  }
  c.blockers.push(why)
}

/** Ends a proof's evaluation at a refusal; a listing notes it and goes on. */
const proveHalt = (c: ProveCtx, why: string): Result<boolean, string> => {
  if (c.listing === 0) {
    return Err(why)
  }
  proveNote(c, why)
  return Ok(true)
}

/** The value a listing goes on with where a proof would have ended. */
const proveStandIn = (c: ProveCtx, type: string): ProveVal =>
  proveSort(type) === "" ? new ProveVal(PROVE_UNKNOWN, PROVE_UNKNOWN) : proveArbitrary(c, type)

/** The refusal of a name with no value here. A listing says nothing of a local: what declares it was refused. */
const proveNoName = (c: ProveCtx, f: ProveFrame, node: ProveNode): string => {
  if (c.listing !== 0) {
    for (const local of f.fn.locals) {
      if (local === node.text) {
        return PROVE_UNKNOWN
      }
    }
  }
  return proveRefuse(c, f, node, `\`${node.text}\``)
}

/** What a node vector has no rule for is called in a refusal. */
const proveForm = (node: ProveNode): string => {
  const k = node.kind
  if (k.startsWith("FOR")) return "a loop over an array"
  if (k === "BREAK" || k === "CONTINUE") return "a jump to a label"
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
  const v = new ProveVal(k.type, negative ? `(bvneg ${lit})` : lit)
  return digits.length > 9 ? v : proveKnow(v, negative ? -toI64(parseInt(digits)) : toI64(parseInt(digits)))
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
  // the same name are told apart by neither, so that is no answer. A module
  // the checker lists nothing for counts too.
  const wanted = from.target.substring(6)
  if (c.program.hides(wanted)) {
    return null
  }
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

/**
 * The array a module constant is, defined once; null when its elements are not
 * all written out. Only one its own module alone can name is read.
 */
const proveTable = (c: ProveCtx, f: ProveFrame, k: ProveConst): ProveVal | null => {
  if (!proveIsBytes(k.type) || k.exported || !k.value.startsWith("[") || !k.value.endsWith("]")) {
    return null
  }
  const key = `${f.fn.module}:${k.name}`
  for (let i = 0; i < c.tableKeys.length && i < c.tables.length; i++) {
    if (c.tableKeys[i] === key) {
      return c.tables[i]
    }
  }
  const inner = k.value.substring(1, k.value.length - 1)
  const none: string[] = []
  const items = inner.length === 0 ? none : split(inner, ", ")
  let at = PROVE_NO_BYTES
  for (let i = 0; i < items.length; i++) {
    if (!proveIsDigits(items[i]) || items[i].length > 3 || parseInt(items[i]) > 255) {
      return null
    }
    at = `(store ${at} (_ bv${i} 32) (_ bv${items[i]} 8))`
  }
  const v = proveSized(c, toI32(items.length), at)
  c.tableKeys.push(key)
  c.tables.push(v)
  return v
}

/** The enum member `node` is, such as `Kind.Mid`; null when it is something else. */
const proveMember = (c: ProveCtx, f: ProveFrame, s: ProveScope, node: ProveNode): ProveVal | null => {
  const of = node.child(0)
  if (node.kind !== "MEMBER" || of.kind !== "IDENT" || s.find(of.text) >= 0) {
    return null
  }
  const e = c.program.enumNamed(f.fn.module, of.text)
  if (e === null) {
    return null
  }
  const members = e.members
  const values = e.values
  for (let i = 0; i < members.length && i < values.length; i++) {
    if (members[i] === node.text) {
      const v = new ProveVal(`${PROVE_ENUM}${e.name}`, proveSignedLiteral(`${values[i]}`))
      v.known = true
      v.value = values[i]
      return v
    }
  }
  return null
}

/** Whether `name` is nish's own global in this scope, and nothing the module or the function calls so. */
const proveIsGlobal = (f: ProveFrame, s: ProveScope, name: string): boolean => s.find(name) < 0 && !f.module.binds(name)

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
    const known = callee.text === "min" || callee.text === "max" || callee.text === "clz32"
    if (known && proveIsGlobal(f, s, "Math")) {
      out.builtin = callee.text
      return Ok(out)
    }
    return Err(proveRefuse(c, f, node, `\`Math.${callee.text}\``))
  }
  if (callee.kind === "MEMBER") {
    return Err(proveRefuse(c, f, node, `a call of the method \`${callee.text}\``))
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
      const type = proveBase(s.vals[at].type)
      return type === PROVE_UNKNOWN ? Err(PROVE_UNKNOWN) : Ok(type)
    }
    const con = proveFindConst(c, f.module, node.text)
    return con !== null ? Ok(proveBase(con.type)) : Err(proveNoName(c, f, node))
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
  // An element and a length have one type each, whatever the array is made of; so an array literal has none of its own.
  if (k === "ARRAY") {
    return Ok("")
  }
  if (k === "INDEX") {
    proveArrayType(c, f, s, node, node.child(0)).orReturn()
    return Ok("u8")
  }
  const member = proveMember(c, f, s, node)
  if (member !== null) {
    return Ok(member.type)
  }
  if (k === "MEMBER" && node.text === "length") {
    proveArrayType(c, f, s, node, node.child(0)).orReturn()
    return Ok("i32")
  }
  if (k === "CALL") {
    const callee = proveCallee(c, f, s, node).orReturn()
    const fn = callee.fn
    if (fn !== null) {
      return Ok(proveBase(fn.returns))
    }
    if (callee.builtin.startsWith("to")) {
      return Ok(
        callee.builtin === "toI32" ? "i32" : callee.builtin === "toI64" ? "i64" : `u${callee.builtin.substring(3)}`,
      )
    }
    if (callee.builtin === "clz32") {
      return Ok("i32")
    }
    return proveJoinTypes(c, f, s, node.child(1).child(0), node.child(1).child(1))
  }
  return Err(proveRefuse(c, f, node, proveForm(node)))
}

/** Refuses `node`, which reads the array `from`, unless nish types that as a `u8[]`. */
const proveArrayType = (
  c: ProveCtx,
  f: ProveFrame,
  s: ProveScope,
  node: ProveNode,
  from: ProveNode,
): Result<string, string> => {
  const type = proveTypeOf(c, f, s, from).orReturn()
  return type === "u8[]" ? Ok(type) : Err(proveRefuse(c, f, node, proveForm(node)))
}

/** The array `from` that `node` reads. */
const proveArrayOf = (
  c: ProveCtx,
  f: ProveFrame,
  s: ProveScope,
  node: ProveNode,
  from: ProveNode,
): Result<ProveVal, string> => {
  const type = proveArrayType(c, f, s, node, from).orReturn()
  return proveExprAs(c, f, s, from, type)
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
  c.said.push(new ProvePanic(term, what, ""))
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
    return Ok(proveKnowArith(proveVal(c, a.type, `(bv${name} ${pair})`), op, a, b))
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
    return Ok(proveKnowArith(proveVal(c, a.type, `(${name} ${a.term} ${count})`), op, a, b))
  }
  return Err(proveRefuse(c, f, node, `the operator \`${op}\``))
}

/**
 * Whether two arrays can only be parameters. Whether two others are one array
 * is a question about where nish puts them, which vector has no model of.
 */
const proveAreParams = (c: ProveCtx, a: ProveVal, b: ProveVal): boolean => {
  for (const id of a.targets) {
    if (id >= c.params) return false
  }
  for (const id of b.targets) {
    if (id >= c.params) return false
  }
  return true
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
  if (proveIsBytes(a.type) && a.type === b.type && (op === "===" || op === "!==") && proveAreParams(c, a, b)) {
    c.shares = true
    return Ok(proveVal(c, "boolean", op === "===" ? `(= ${pair})` : `(not (= ${pair}))`))
  }
  if (a.type !== b.type || proveSort(a.type) === "" || proveIsBytes(a.type)) {
    return Err(proveRefuse(c, f, node, `\`${op}\` on ${a.type} and ${b.type}`))
  }
  if (op === "===") {
    return Ok(proveKnowCompare(proveVal(c, "boolean", `(= ${pair})`), op, a, b))
  }
  if (op === "!==") {
    return Ok(proveKnowCompare(proveVal(c, "boolean", `(not (= ${pair}))`), op, a, b))
  }
  // nish refuses an order on these. Should a later one allow it, it has no model here.
  if (proveWidth(a.type) === 0) {
    return Err(proveRefuse(c, f, node, `\`${op}\` on ${a.type === "boolean" ? "booleans" : a.type}`))
  }
  const sign = proveSigned(a.type) ? "s" : "u"
  const rel = op === "<" ? "lt" : op === "<=" ? "le" : op === ">" ? "gt" : "ge"
  return Ok(proveKnowCompare(proveVal(c, "boolean", `(bv${sign}${rel} ${pair})`), op, a, b))
}

/** `v` as a value of `type`: it enters a range by being in it, or panics. */
const proveEnter = (
  c: ProveCtx,
  f: ProveFrame,
  s: ProveScope,
  node: ProveNode,
  v: ProveVal,
  type: string,
): ProveVal => {
  const inRange = proveInRange(type, v.term)
  if (inRange.length === 0) {
    return v
  }
  provePanicWhen(c, f, s, node, `(not ${inRange})`, `a value outside ${type}`)
  return v.as(type)
}

/** Evaluates `node` as a value of `type`, and refuses it when nish would give it another. */
const proveExprAs = (
  c: ProveCtx,
  f: ProveFrame,
  s: ProveScope,
  node: ProveNode,
  type: string,
): Result<ProveVal, string> => {
  const base = proveBase(type)
  const v = proveExpr(c, f, s, node, base).orReturn()
  if (v.type !== base) {
    proveHalt(c, proveRefuse(c, f, node, `${v.type} where nish has ${type}`)).orReturn()
    return Ok(proveStandIn(c, type))
  }
  return Ok(proveEnter(c, f, s, node, v, type))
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
    const heap = proveCopyHeap(s.heap)
    const asked = op === "&&" ? a.term : `(not ${a.term})`
    s.live = proveDef(c, "Bool", `(and ${before} ${asked})`)
    const b = proveExprAs(c, f, s, node.child(1), "boolean")
    s.live = before
    s.heap = proveJoinHeaps(c, asked, s.heap, heap)
    const right = b.orReturn()
    const v = proveVal(c, "boolean", `(${op === "&&" ? "and" : "or"} ${a.term} ${right.term})`)
    const decides = op === "&&" ? 0 : 1
    if ((a.known && a.value === decides) || (right.known && right.value === decides)) {
      return Ok(proveKnow(v, toI64(decides)))
    }
    return Ok(a.known && right.known ? proveKnow(v, toI64(right.value)) : v)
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

/** What tells a branch from every other: where it is, and which side of it. */
const proveArmKey = (f: ProveFrame, node: ProveNode, side: string): string => `${f.fn.module}:${node.start}:${side}`

const proveConditional = (
  c: ProveCtx,
  f: ProveFrame,
  s: ProveScope,
  node: ProveNode,
  want: string,
): Result<ProveVal, string> => {
  const cond = proveExprAs(c, f, s, node.child(0), "boolean").orReturn()
  const joined = proveJoinTypes(c, f, s, node.child(1), node.child(2)).orReturn()
  const type = joined.length > 0 ? joined : want.length > 0 ? proveBase(want) : "i32"
  const before = s.live
  const heap = proveCopyHeap(s.heap)
  s.live = proveDef(c, "Bool", `(and ${before} ${cond.term})`)
  c.arm(proveArmKey(f, node, "yes"), s.live)
  const a = proveExprAs(c, f, s, node.child(1), type)
  const after = s.heap
  s.heap = heap
  s.live = proveDef(c, "Bool", `(and ${before} (not ${cond.term}))`)
  c.arm(proveArmKey(f, node, "no"), s.live)
  const b = proveExprAs(c, f, s, node.child(2), type)
  s.live = before
  s.heap = proveJoinHeaps(c, cond.term, after, s.heap)
  return Ok(proveJoin(c, cond.term, a.orReturn(), b.orReturn()))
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

/** How many zero bits come before the highest 1 of a 32-bit `term`; 32 for 0. */
const proveLeadingZeros = (c: ProveCtx, term: string): ProveVal => {
  const x = proveDef(c, "(_ BitVec 32)", term)
  let out = "(_ bv32 32)"
  for (let bit = 0; bit < 32; bit++) {
    out = `(ite (= ((_ extract ${bit} ${bit}) ${x}) #b1) (_ bv${31 - bit} 32) ${out})`
  }
  return proveVal(c, "i32", out)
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
  if (name === "clz32") {
    const v = proveExpr(c, f, s, args.child(0), "").orReturn()
    if (args.children.length !== 1 || (v.type !== "i32" && v.type !== "u32")) {
      return Err(proveRefuse(c, f, node, `\`Math.clz32\` of ${v.type}`))
    }
    return Ok(proveLeadingZeros(c, v.term))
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

/** `xs.length`. */
const proveLength = (c: ProveCtx, s: ProveScope, array: ProveVal): ProveVal => {
  const bytes = proveBytesOf(c, s.heap, array)
  const v = new ProveVal("i32", bytes.length)
  return bytes.known ? proveKnow(v, toI64(bytes.size)) : v
}

/** Where the index `i` is in `array`, as a term 32 bits wide; `node` panics unless `0 <= i < array.length`. */
const proveWithin = (
  c: ProveCtx,
  f: ProveFrame,
  s: ProveScope,
  node: ProveNode,
  array: ProveVal,
  i: ProveVal,
): string => {
  // Compared at 64 bits, where a negative index is above every length and none is cut down into the array.
  const wide = proveConvert(c, i, "i64").term
  const length = `((_ zero_extend 32) ${proveBytesOf(c, s.heap, array).length})`
  provePanicWhen(c, f, s, node, `(bvuge ${wide} ${length})`, "an index outside the array")
  return `((_ extract 31 0) ${wide})`
}

/** An element written or read: the array, and the index. */
class ProvePlace {
  array: ProveVal
  index: ProveVal

  constructor(array: ProveVal, index: ProveVal) {
    this.array = array
    this.index = index
  }
}

/** The element `xs[i]` names: `xs` and then `i`, evaluated. */
const provePlaceOf = (c: ProveCtx, f: ProveFrame, s: ProveScope, node: ProveNode): Result<ProvePlace, string> => {
  const array = proveArrayOf(c, f, s, node, node.child(0)).orReturn()
  const i = proveExpr(c, f, s, node.child(1), "i32").orReturn()
  return proveWidth(i.type) === 0
    ? Err(proveRefuse(c, f, node, `an array index of type ${i.type}`))
    : Ok(new ProvePlace(array, i))
}

/** What an element holds, which panics when it is outside its array. */
const proveElement = (c: ProveCtx, f: ProveFrame, s: ProveScope, node: ProveNode, at: ProvePlace): ProveVal => {
  const i = proveWithin(c, f, s, node, at.array, at.index)
  return proveVal(c, "u8", `(select ${proveBytesOf(c, s.heap, at.array).at} ${i})`)
}

/** `xs[i]`. */
const proveIndex = (c: ProveCtx, f: ProveFrame, s: ProveScope, node: ProveNode): Result<ProveVal, string> => {
  return Ok(proveElement(c, f, s, node, provePlaceOf(c, f, s, node).orReturn()))
}

/** `[a, b]` where nish has a `u8[]`. */
const proveArrayLiteral = (c: ProveCtx, f: ProveFrame, s: ProveScope, node: ProveNode): Result<ProveVal, string> => {
  let at = PROVE_NO_BYTES
  let size: i32 = 0
  for (const child of node.children) {
    const v = proveExprAs(c, f, s, child, "u8").orReturn()
    at = proveDef(c, PROVE_BYTES, `(store ${at} (_ bv${size} 32) ${v.term})`)
    size = toI32(toU32(size) + 1)
  }
  return Ok(proveSized(c, size, at))
}

/**
 * A string on its way to a `panic`: a literal, or a parameter, which only
 * another such string can have been given for.
 */
const proveString = (c: ProveCtx, f: ProveFrame, s: ProveScope, node: ProveNode): Result<ProveVal, string> => {
  const at = node.kind === "IDENT" ? s.find(node.text) : -1
  const held = at >= 0 && at < s.vals.length ? s.vals[at].type : ""
  if (node.kind === "STRING") {
    c.said.push(new ProvePanic(s.live, c.program.source(f.fn.module, node), ""))
  }
  if (node.kind === "STRING" || held === "string") {
    return Ok(new ProveVal("string", ""))
  }
  const why = proveRefuse(c, f, node, "a string that is not a literal or a parameter")
  proveHalt(c, held === PROVE_UNKNOWN ? PROVE_UNKNOWN : why).orReturn()
  node.listing = c.listing
  proveVisit(c, f, s, node)
  return Ok(new ProveVal("string", ""))
}

/** Whether `type` is an enum its module keeps to itself: a program that runs a sample cannot write a value of it. */
const proveIsKept = (c: ProveCtx, type: string): boolean => {
  const e = c.program.enumOf(type)
  return e !== null && !e.exported
}

/** The value of a call; `want` is `void` for one that is a statement, whose value is dropped. */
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
    if (type === "string") {
      args.push(proveString(c, f, s, given[i]).orReturn())
      continue
    }
    if (proveSort(type) === "") {
      proveHalt(c, proveRefuse(c, f, node, `\`${fn.name}\`, which takes ${type}`)).orReturn()
      proveVisitValue(c, f, s, node.child(1).child(i))
      args.push(proveStandIn(c, type))
      continue
    }
    args.push(proveExprAs(c, f, s, given[i], type).orReturn())
  }
  if (fn.returns !== "void" && proveSort(fn.returns) === "") {
    proveHalt(c, proveRefuse(c, f, node, `\`${fn.name}\`, which returns ${fn.returns}`)).orReturn()
  }
  if (f.fn.module === 0 && fn.module !== 0) {
    let known = false
    for (const u of c.units) {
      known = known || u.symbol === fn.symbol
    }
    if (!known) {
      c.units.push(fn)
    }
    let kept = proveIsKept(c, fn.returns)
    for (const type of fn.types) {
      kept = kept || proveIsKept(c, type)
    }
    if (kept) {
      proveHalt(c, proveRefuse(c, f, node, `\`${fn.name}\`, whose enum is not exported`)).orReturn()
    }
    if (c.havoc) {
      // It may also leave anything in an array it could write to.
      for (let i = 0; i < args.length && i < types.length; i++) {
        const array = args[i]
        const written = types[i] === "u8[]"
        for (const id of array.targets) {
          if (written) {
            proveHold(c, s, array, id, proveAnyBytes(c))
          }
        }
      }
    }
    if (c.havoc && want === "void") {
      c.mayPanic.push(s.live)
      return Ok(new ProveVal("void", ""))
    }
    if (c.havoc) {
      return Ok(proveArbitrary(c, fn.returns))
    }
  }
  return proveEnterCall(c, fn, args, s)
}

/** Whether a node reads a property of a local a listing has no value for: what declares it was refused. */
const proveFollows = (s: ProveScope, node: ProveNode): boolean => {
  if (node.kind !== "MEMBER") {
    return false
  }
  const of = node.child(0)
  const at = of.kind === "IDENT" ? s.find(of.text) : -1
  return at >= 0 && at < s.vals.length ? s.vals[at].type === PROVE_UNKNOWN : proveFollows(s, of)
}

/** The value of an expression; `want` is the type a literal in it takes. */
const proveExpr = (
  c: ProveCtx,
  f: ProveFrame,
  s: ProveScope,
  node: ProveNode,
  want: string,
): Result<ProveVal, string> => {
  const v = proveExprOf(c, f, s, node, want)
  if (c.listing === 0) {
    return v
  }
  node.listing = c.listing
  if (v.isOk()) {
    return v
  }
  // A listing may read a literal with no type around it, and refuse one that fits the type it has.
  if (node.kind !== "NUMBER" && !proveFollows(s, node)) {
    proveNote(c, v.error)
  }
  proveVisit(c, f, s, node)
  return Ok(proveStandIn(c, PROVE_UNKNOWN))
}

const proveExprOf = (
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
    if (lit.length === 0) {
      return Err(proveRefuse(c, f, node, `the literal \`${node.text}\``))
    }
    const v = new ProveVal(type, lit)
    return Ok(proveIsDigits(node.text) && node.text.length < 10 ? proveKnow(v, toI64(parseInt(node.text))) : v)
  }
  if (k === "TRUE") return Ok(new ProveVal("boolean", "true"))
  if (k === "FALSE") return Ok(new ProveVal("boolean", "false"))
  if (k === "PAREN") return proveExpr(c, f, s, node.child(0), want)
  if (k === "IDENT") {
    const at = s.find(node.text)
    if (at >= 0 && at < s.vals.length) {
      const held = s.vals[at]
      if (held.type === "string") {
        return Err(proveRefuse(c, f, node, "a string"))
      }
      return Ok(held.as(proveBase(held.type)))
    }
    const con = proveFindConst(c, f.module, node.text)
    if (con !== null && proveIsBytes(con.type)) {
      const table = proveTable(c, f, con)
      return table !== null ? Ok(table) : Err(proveRefuse(c, f, node, `the array \`${node.text}\` of a module`))
    }
    const v: ProveVal | null = con === null ? null : proveConstVal(con)
    return v !== null ? Ok(v) : Err(proveNoName(c, f, node))
  }
  if (k === "BINARY") return proveBinary(c, f, s, node, want)
  if (k === "UNARY+prefix") return proveUnary(c, f, s, node, want)
  if (k === "CONDITIONAL") return proveConditional(c, f, s, node, want)
  if (k === "CALL") return proveCall(c, f, s, node, want)
  if (k === "INDEX") return proveIndex(c, f, s, node)
  const member = proveMember(c, f, s, node)
  if (member !== null) return Ok(member)
  if (k === "MEMBER" && node.text === "length") {
    return Ok(proveLength(c, s, proveArrayOf(c, f, s, node, node.child(0)).orReturn()))
  }
  if (k === "ARRAY" && proveIsBytes(want)) return proveArrayLiteral(c, f, s, node)
  return Err(proveRefuse(c, f, node, proveForm(node)))
}

/** Whether a node is a value written out, which is refused with the type it has and not a second time. */
const proveIsWritten = (node: ProveNode): boolean =>
  node.kind === "STRING" || node.kind === "ARRAY" || node.kind === "OBJECT" || node.kind === "NEW"

const proveIsLoop = (node: ProveNode): boolean =>
  node.kind === "FOR" || node.kind === "WHILE" || node.kind === "DO" || node.kind === "FOR_OF"

/** Lists what is refused in a value whose own type already is. */
const proveVisitValue = (c: ProveCtx, f: ProveFrame, s: ProveScope, node: ProveNode): void => {
  if (proveIsWritten(node)) {
    proveVisit(c, f, s, node)
  } else {
    // A listing's evaluation answers a stand-in, never an Err.
    proveExpr(c, f, s, node, "").isErr()
  }
}

/**
 * Lists what is refused inside `node`, which was itself refused: every
 * statement and expression in it that this listing has not met yet.
 */
const proveVisit = (c: ProveCtx, f: ProveFrame, s: ProveScope, node: ProveNode): void => {
  const k = node.kind
  // What it names or declares comes first, and is no value of its own.
  const named = k === "CALL" || k === "NEW" || k === "INDEX" || k.startsWith("MEMBER")
  const declares = k === "VAR_DECL" || k === "FOR_OF"
  const leaves = k === "SWITCH" || proveIsLoop(node)
  if (leaves) {
    f.loops.push(new ProveLoop(k === "SWITCH"))
  }
  let first = true
  for (const child of node.children) {
    const skip = first && (declares || (named && child.kind === "IDENT"))
    first = false
    if (skip || child.listing === c.listing) {
      continue
    }
    // A call that was refused names its method already.
    if (k === "CALL" && child.kind === "MEMBER") {
      proveVisit(c, f, s, child)
      continue
    }
    proveVisitChild(c, f, s, child, k === "LIST" || k === "VAR_DECL")
  }
  if (leaves && f.loops.length > 0) {
    f.loops.pop()
  }
}

const proveVisitChild = (c: ProveCtx, f: ProveFrame, s: ProveScope, node: ProveNode, isValue: boolean): void => {
  const k = node.kind
  // A closure has names of its own, and a type no value.
  if (k === "EMPTY" || k === "ARROW" || k === "TEMPLATE_TEXT" || k.startsWith("TYPE_")) {
    return
  }
  if (k === "LIST" || k === "CASE" || k === "DEFAULT" || k === "PROPERTY" || k === "SPREAD") {
    proveVisit(c, f, s, node)
  } else if (
    proveIsLoop(node) ||
    k === "BLOCK" ||
    k.startsWith("VAR") ||
    k === "EXPR_STMT" ||
    k === "IF" ||
    k === "RETURN" ||
    k === "SWITCH" ||
    k === "BREAK" ||
    k === "CONTINUE" ||
    k === "THROW"
  ) {
    proveStmt(c, f, s, node).isErr()
  } else if (isValue) {
    proveVisitValue(c, f, s, node)
  } else {
    proveExpr(c, f, s, node, "").isErr()
  }
}

/** Whether an expression is an assignment, `x++` or their kind. */
const proveIsWrite = (node: ProveNode): boolean =>
  node.kind.startsWith("UNARY")
    ? node.text === "++" || node.text === "--"
    : node.kind === "BINARY" && node.text.endsWith("=") && !proveIsCompare(node.text)

/** Lists what is refused inside a statement that is one expression: an assignment's target is written, not read. */
const proveVisitWrite = (c: ProveCtx, f: ProveFrame, s: ProveScope, node: ProveNode): void => {
  if (!proveIsWrite(node)) {
    proveExpr(c, f, s, node, "").isErr()
    return
  }
  node.child(0).listing = c.listing
  if (node.child(0).kind !== "IDENT") {
    proveVisit(c, f, s, node.child(0))
  }
  proveVisit(c, f, s, node)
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

/** The type nish gives the local `decl` declares; "" when it lists none. */
const proveLocalType = (f: ProveFrame, decl: ProveNode): string => {
  let type = ""
  for (let i = 0; i < f.decls.length && i < f.fn.localTypes.length; i++) {
    if (f.decls[i].start === decl.start) {
      type = f.fn.localTypes[i]
    }
  }
  return type
}

const proveLocal = (c: ProveCtx, f: ProveFrame, s: ProveScope, decl: ProveNode): Result<boolean, string> => {
  const type = proveLocalType(f, decl)
  if (decl.child(0).kind !== "IDENT" || decl.child(2).kind === "EMPTY" || proveSort(type) === "") {
    const what = type.length > 0 ? `a local of type ${type}` : "a local with no single value"
    proveHalt(c, proveRefuse(c, f, decl, what)).orReturn()
    proveVisit(c, f, s, decl)
    s.names.push(decl.child(0).text)
    s.vals.push(proveStandIn(c, PROVE_UNKNOWN))
    return Ok(true)
  }
  const v = proveExprAs(c, f, s, decl.child(2), type).orReturn()
  s.names.push(decl.child(0).text)
  s.vals.push(v)
  return Ok(true)
}

/** What a local worth `old` holds after `x = e`, `x += e`, `x++` or their kind, before it enters a range. */
const proveAssigned = (
  c: ProveCtx,
  f: ProveFrame,
  s: ProveScope,
  node: ProveNode,
  old: ProveVal,
): Result<ProveVal, string> => {
  const type = proveBase(old.type)
  const was = old.as(type)
  if (node.kind.startsWith("UNARY") && (node.text === "++" || node.text === "--")) {
    const one = proveKnow(new ProveVal(type, proveLiteral("1", proveWidth(type))), 1)
    return proveArith(c, f, s, node, node.text === "++" ? "+" : "-", was, one)
  }
  if (node.kind === "BINARY" && node.text === "=") {
    return proveExprAs(c, f, s, node.child(1), type)
  }
  if (node.kind === "BINARY" && node.text.endsWith("=") && !proveIsCompare(node.text)) {
    const by = proveExprAs(c, f, s, node.child(1), type).orReturn()
    return proveArith(c, f, s, node, node.text.substring(0, node.text.length - 1), was, by)
  }
  return Err(proveRefuse(c, f, node, proveForm(node)))
}

/** A statement that is one expression: a call, whose value is dropped, or an assignment. */
const proveDo = (c: ProveCtx, f: ProveFrame, s: ProveScope, node: ProveNode): Result<boolean, string> => {
  const callee = node.child(0)
  if (node.kind !== "CALL") {
    return proveAssign(c, f, s, node)
  }
  if (callee.kind !== "IDENT" || callee.text !== "panic" || !proveIsGlobal(f, s, "panic")) {
    proveExpr(c, f, s, node, "void").orReturn()
    return Ok(true)
  }
  node.listing = c.listing
  proveString(c, f, s, node.child(1).child(0)).orReturn()
  provePanicWhen(c, f, s, node, "true", "a call of `panic`")
  c.ends = c.ends + 1
  // A listing goes on after it, as it does after a `return`.
  if (c.listing === 0) {
    s.live = "false"
  }
  return Ok(true)
}

/** An assignment, as a statement. */
const proveAssign = (c: ProveCtx, f: ProveFrame, s: ProveScope, node: ProveNode): Result<boolean, string> => {
  const done = proveAssignOf(c, f, s, node)
  if (c.listing === 0 || done.isOk()) {
    return done
  }
  proveNote(c, done.error)
  proveVisitWrite(c, f, s, node)
  return Ok(true)
}

/**
 * `xs[i] = e` or `xs[i] += e`. nish evaluates `xs`, `i` and then `e`; a
 * compound one reads the element before `e`, and checks the index again after.
 */
const proveStore = (
  c: ProveCtx,
  f: ProveFrame,
  s: ProveScope,
  node: ProveNode,
  target: ProveNode,
): Result<boolean, string> => {
  const type = proveTypeOf(c, f, s, target.child(0))
  if (type.isOk() && type.value !== "u8[]") {
    return Err(proveRefuse(c, f, node, "a write to an array of something other than u8"))
  }
  const at = provePlaceOf(c, f, s, target).orReturn()
  const old = node.text === "=" ? new ProveVal("u8", "") : proveElement(c, f, s, target, at)
  const v = proveAssigned(c, f, s, node, old).orReturn()
  if (proveMayBeTable(c, at.array)) {
    return Err(proveRefuse(c, f, node, "a write to a module's constant"))
  }
  const i = proveWithin(c, f, s, target, at.array, at.index)
  for (const id of at.array.targets) {
    const held = proveHeld(c, s.heap, id)
    const now = new ProveBytes(held.length, proveDef(c, PROVE_BYTES, `(store ${held.at} ${i} ${v.term})`))
    now.known = held.known
    now.size = held.size
    proveHold(c, s, at.array, id, now)
  }
  return Ok(true)
}

const proveAssignOf = (c: ProveCtx, f: ProveFrame, s: ProveScope, node: ProveNode): Result<boolean, string> => {
  if (!proveIsWrite(node)) {
    return Err(proveRefuse(c, f, node, proveForm(node)))
  }
  const target = node.child(0)
  if (target.kind === "INDEX") {
    return proveStore(c, f, s, node, target)
  }
  const at = target.kind === "IDENT" ? s.find(target.text) : -1
  if (at < 0 || at >= s.vals.length) {
    if (target.kind === "IDENT" && proveNoName(c, f, target) === PROVE_UNKNOWN) {
      return Err(PROVE_UNKNOWN)
    }
    return Err(proveRefuse(c, f, node, "a write to something other than a local"))
  }
  const old = s.vals[at]
  const v = proveEnter(c, f, s, node, proveAssigned(c, f, s, node, old).orReturn(), old.type)
  if (at < s.vals.length) {
    s.vals[at] = v
  }
  return Ok(true)
}

const proveIf = (c: ProveCtx, f: ProveFrame, s: ProveScope, node: ProveNode): Result<boolean, string> => {
  const cond = proveExprAs(c, f, s, node.child(0), "boolean").orReturn()
  const yes = s.fork(proveDef(c, "Bool", `(and ${s.live} ${cond.term})`))
  const no = s.fork(proveDef(c, "Bool", `(and ${s.live} (not ${cond.term}))`))
  c.arm(proveArmKey(f, node, "yes"), yes.live)
  c.arm(proveArmKey(f, node, "no"), no.live)
  proveStmt(c, f, yes, node.child(1)).orReturn()
  proveStmt(c, f, no, node.child(2)).orReturn()
  s.live = proveDef(c, "Bool", `(or ${yes.live} ${no.live})`)
  const merged: ProveVal[] = []
  for (let i = 0; i < yes.vals.length && i < no.vals.length; i++) {
    merged.push(proveJoin(c, cond.term, yes.vals[i], no.vals[i]))
  }
  s.vals = merged
  s.heap = proveJoinHeaps(c, cond.term, yes.heap, no.heap)
  return Ok(true)
}

/** Leaves the function from here, with what its arrays hold. */
const proveLeave = (c: ProveCtx, f: ProveFrame, s: ProveScope): void => {
  f.heap = f.returns === 0 ? proveCopyHeap(s.heap) : proveJoinHeaps(c, s.live, s.heap, f.heap)
  f.returns = f.returns + 1
  s.live = "false"
}

const proveReturn = (c: ProveCtx, f: ProveFrame, s: ProveScope, value: ProveNode): Result<boolean, string> => {
  if (f.fn.returns === "void") {
    // `return` alone, or `return g(x)` of a `g` that returns nothing either.
    if (value.kind !== "EMPTY" && value.kind !== "ABSENT") {
      proveDo(c, f, s, value).orReturn()
    }
    if (c.listing === 0) {
      proveLeave(c, f, s)
    }
    return Ok(true)
  }
  if (c.listing !== 0) {
    // What follows is listed too, so the path goes on.
    if (value.kind !== "EMPTY" && value.kind !== "ABSENT" && proveSort(f.fn.returns) === "") {
      proveVisitValue(c, f, s, value)
    } else if (value.kind !== "EMPTY" && value.kind !== "ABSENT") {
      proveExprAs(c, f, s, value, f.fn.returns).orReturn()
    }
    return Ok(true)
  }
  const v = proveExprAs(c, f, s, value, f.fn.returns).orReturn()
  c.arm(proveArmKey(f, value, "return"), s.live)
  const was = f.ret
  f.ret = was === null ? v : proveJoin(c, s.live, v, was)
  proveLeave(c, f, s)
  return Ok(true)
}

/**
 * A `switch`: the first `case` equal to the value, or `default` wherever it
 * stands, is where its clauses are entered, and each falls into the next.
 */
const proveSwitch = (c: ProveCtx, f: ProveFrame, s: ProveScope, node: ProveNode): Result<boolean, string> => {
  const typed = proveTypeOf(c, f, s, node.child(0)).orReturn()
  const type = typed.length > 0 ? typed : "i32"
  const over = proveExprAs(c, f, s, node.child(0), type).orReturn()
  // nish refuses a switch on anything else. Should a later one allow it, it has no model here.
  if (proveWidth(type) === 0 && !type.startsWith(PROVE_ENUM)) {
    return Err(proveRefuse(c, f, node, `a switch on ${type}`))
  }
  const clauses = node.child(1).children
  const enters: string[] = []
  let none = s.live
  let hasDefault = false
  for (const clause of clauses) {
    if (clause.kind === "DEFAULT") {
      hasDefault = true
      enters.push("")
      continue
    }
    if (clause.kind !== "CASE") {
      return Err(proveRefuse(c, f, clause, proveForm(clause)))
    }
    const label = proveExprAs(c, f, s, clause.child(0), type).orReturn()
    const same = proveDef(c, "Bool", `(= ${over.term} ${label.term})`)
    enters.push(proveDef(c, "Bool", `(and ${none} ${same})`))
    none = proveDef(c, "Bool", `(and ${none} (not ${same}))`)
  }
  const left = new ProveLoop(true)
  f.loops.push(left)
  const outer = s.names.length
  const entry = s.fork(none)
  if (c.listing === 0) {
    s.live = "false"
  }
  for (let i = 0; i < clauses.length && i < enters.length; i++) {
    const clause = clauses[i]
    if (c.listing === 0) {
      const from = entry.fork(clause.kind === "DEFAULT" ? none : enters[i])
      c.arm(proveArmKey(f, clause, "case"), from.live)
      proveMerge(c, s, from)
    }
    for (const child of clause.child(clause.kind === "DEFAULT" ? 0 : 1).children) {
      proveStmt(c, f, s, child).orReturn()
    }
    // nish refuses a declaration outside a block here. Should a later one allow it, it ends here.
    proveClose(s, outer)
  }
  if (f.loops.length > 0) {
    f.loops.pop()
  }
  if (c.listing !== 0) {
    return Ok(true)
  }
  if (!hasDefault) {
    c.arm(proveArmKey(f, node, "no case"), none)
    proveMerge(c, s, entry)
  }
  for (const from of left.breaks) {
    proveMerge(c, s, from)
  }
  return Ok(true)
}

const proveStmt = (c: ProveCtx, f: ProveFrame, s: ProveScope, node: ProveNode): Result<boolean, string> => {
  const done = proveStmtOf(c, f, s, node)
  if (c.listing === 0) {
    return done
  }
  node.listing = c.listing
  if (done.isErr()) {
    proveNote(c, done.error)
    proveVisit(c, f, s, node)
  }
  return Ok(true)
}

const proveStmtOf = (c: ProveCtx, f: ProveFrame, s: ProveScope, node: ProveNode): Result<boolean, string> => {
  const k = node.kind
  if (k === "EMPTY") {
    return Ok(true)
  }
  if (k === "BLOCK") {
    const outer = s.names.length
    for (const child of node.children) {
      proveStmt(c, f, s, child).orReturn()
    }
    proveClose(s, outer)
    return Ok(true)
  }
  if (k === "VAR" || k === "VAR+const") {
    for (const decl of node.child(0).children) {
      proveLocal(c, f, s, decl).orReturn()
    }
    return Ok(true)
  }
  if (k === "EXPR_STMT") return proveDo(c, f, s, node.child(0))
  if (k === "SWITCH") return proveSwitch(c, f, s, node)
  if (k === "IF") return proveIf(c, f, s, node)
  if (k === "RETURN") return proveReturn(c, f, s, node.child(0))
  if (proveIsLoop(node)) return proveLoop(c, f, s, node)
  if (k === "BREAK" || k === "CONTINUE") return proveJump(c, f, s, node)
  return Err(proveRefuse(c, f, node, proveForm(node)))
}

/** Joins the path `from` left by into `s`: at most one of the two is the one taken. */
const proveMerge = (c: ProveCtx, s: ProveScope, from: ProveScope): void => {
  if (from.live === "false") {
    return
  }
  const merged: ProveVal[] = []
  for (let i = 0; i < s.vals.length && i < from.vals.length; i++) {
    merged.push(s.live === "false" ? from.vals[i] : proveJoin(c, from.live, from.vals[i], s.vals[i]))
  }
  s.vals = merged
  s.heap = s.live === "false" ? proveCopyHeap(from.heap) : proveJoinHeaps(c, from.live, from.heap, s.heap)
  s.live = s.live === "false" ? from.live : proveDef(c, "Bool", `(or ${s.live} ${from.live})`)
}

/** The Bool that holds for an input that gets here with no panic before it. */
const proveArrives = (c: ProveCtx, live: string): string =>
  proveDef(c, "Bool", `(and ${live} (not ${proveAnyOf(c.panics)}))`)

/** Whether z3 finds, or cannot rule out, an input for `term`. */
const proveMayHold = (c: ProveCtx, term: string): boolean => {
  const run = proveAsk(
    `(set-option :timeout 1000)\n${c.lines.join("\n")}\n(assert ${term})\n(echo "@@Q0")\n(check-sat)\n`,
    1,
  )
  // A z3 that fails here fails the proof's own query too, which reports it.
  if (run.isErr()) {
    return true
  }
  const answers = run.value.answers
  return answers.length === 0 || answers[0].result !== "unsat"
}

/** The first or last clause of a `for`: nothing, a declaration, or one expression. */
const proveClause = (c: ProveCtx, f: ProveFrame, s: ProveScope, node: ProveNode): Result<boolean, string> =>
  node.kind === "EMPTY" || node.kind.startsWith("VAR") ? proveStmt(c, f, s, node) : proveDo(c, f, s, node)

/** What a `for (const x of xs)` goes over: `xs`, evaluated once, and the name each byte gets. */
class ProveEach {
  name: string
  array: ProveVal

  constructor(name: string, array: ProveVal) {
    this.name = name
    this.array = array
  }
}

/** What `node` goes over; null when it is another kind of loop. */
const proveEachOf = (c: ProveCtx, f: ProveFrame, s: ProveScope, node: ProveNode): Result<ProveEach | null, string> => {
  if (node.kind !== "FOR_OF") {
    const none: ProveEach | null = null
    return Ok(none)
  }
  const decl = node.child(0).child(0).child(0)
  if (decl.child(0).kind !== "IDENT" || proveLocalType(f, decl) !== "u8") {
    if (c.listing !== 0 && proveExpr(c, f, s, node.child(1), "").orReturn().type === PROVE_UNKNOWN) {
      return Err(PROVE_UNKNOWN)
    }
    return Err(proveRefuse(c, f, node, proveForm(node)))
  }
  return Ok(new ProveEach(decl.child(0).text, proveArrayOf(c, f, s, node, node.child(1)).orReturn()))
}

/** A loop's condition before turn `turn`: the one it states, or that `each` has a byte left. */
const proveGoesOn = (
  c: ProveCtx,
  f: ProveFrame,
  s: ProveScope,
  cond: ProveNode,
  each: ProveEach | null,
  turn: u32,
): Result<ProveVal, string> => {
  if (each === null) {
    return proveExprAs(c, f, s, cond, "boolean")
  }
  const bytes = proveBytesOf(c, s.heap, each.array)
  const v = proveVal(c, "boolean", `(bvslt (_ bv${turn} 32) ${bytes.length})`)
  return Ok(bytes.known ? proveKnow(v, toI64(turn) < toI64(bytes.size) ? 1 : 0) : v)
}

/** A loop, one turn at a time, until no input is seen to need another or `PROVE_MAX_TURNS` is reached. */
const proveLoop = (c: ProveCtx, f: ProveFrame, s: ProveScope, node: ProveNode): Result<boolean, string> => {
  const isFor = node.kind === "FOR"
  const isDo = node.kind === "DO"
  const each = proveEachOf(c, f, s, node).orReturn()
  const cond = node.child(isFor || isDo ? 1 : 0)
  const body = node.child(isFor ? 3 : isDo ? 0 : each !== null ? 2 : 1)
  const outer = s.names.length
  if (isFor) {
    proveClause(c, f, s, node.child(0)).orReturn()
  }
  const loop = new ProveLoop(false)
  f.loops.push(loop)
  if (c.listing !== 0) {
    // One turn meets every form in it.
    if (each !== null) {
      s.names.push(each.name)
      s.vals.push(proveStandIn(c, "u8"))
    } else if (cond.kind !== "EMPTY") {
      proveExprAs(c, f, s, cond, "boolean").orReturn()
    }
    proveStmt(c, f, s, body).orReturn()
    if (isFor) {
      proveClause(c, f, s, node.child(2)).orReturn()
    }
    if (f.loops.length > 0) {
      f.loops.pop()
    }
    proveClose(s, outer)
    return Ok(true)
  }
  let turn: u32 = 0
  let probe: u32 = 1
  let strays = false
  while (s.live !== "false") {
    let known = -1
    if (cond.kind !== "EMPTY" && !(isDo && turn === 0)) {
      const v = proveGoesOn(c, f, s, cond, each, turn).orReturn()
      const left = s.fork(proveDef(c, "Bool", `(and ${s.live} (not ${v.term}))`))
      loop.breaks.push(left)
      c.arm(proveArmKey(f, node, turn === 0 ? "never entered" : "left"), left.live)
      s.live = proveDef(c, "Bool", `(and ${s.live} ${v.term})`)
      known = v.known ? v.value : cond.kind === "TRUE" ? 1 : -1
    }
    if (known === 0 || turn >= toU32(PROVE_MAX_TURNS)) {
      proveOverrun(c, f, s, node)
      continue
    }
    // Asked at 1, 2, 4, … turns: a few questions, and at most twice the turns needed.
    if (turn === probe) {
      probe = probe * 2
      if ((known !== 1 || strays) && !proveMayHold(c, proveArrives(c, s.live))) {
        proveOverrun(c, f, s, node)
        continue
      }
      if (c.long && known !== 1 && turn >= PROVE_LONG_TURNS) {
        return Err(proveRefuse(c, f, node, "a loop over an array of any length"))
      }
    }
    c.arm(proveArmKey(f, node, turn === 0 ? "first turn" : "another turn"), s.live)
    if (each !== null) {
      s.names.push(each.name)
      s.vals.push(proveVal(c, "u8", `(select ${proveBytesOf(c, s.heap, each.array).at} (_ bv${turn} 32))`))
    }
    const returned = f.returns
    const jumps = loop.breaks.length
    const ends = c.ends
    proveStmt(c, f, s, body).orReturn()
    strays = strays || f.returns !== returned || loop.breaks.length !== jumps || c.ends !== ends
    for (const from of loop.continues) {
      proveMerge(c, s, from)
    }
    loop.continues = []
    if (each !== null) {
      proveClose(s, outer)
    }
    if (isFor && s.live !== "false") {
      proveClause(c, f, s, node.child(2)).orReturn()
    }
    turn = turn + 1
  }
  for (const from of loop.breaks) {
    proveMerge(c, s, from)
  }
  if (f.loops.length > 0) {
    f.loops.pop()
  }
  proveClose(s, outer)
  return Ok(true)
}

/** Stops unrolling a loop here: whatever input still wants a turn is an overrun. */
const proveOverrun = (c: ProveCtx, f: ProveFrame, s: ProveScope, node: ProveNode): void => {
  c.overruns.push(new ProvePanic(proveArrives(c, s.live), "the loop", c.program.place(f.fn.module, node.start)))
  s.live = "false"
}

/** `break` and `continue`: this path goes on where the loop, or the switch, says. */
const proveJump = (c: ProveCtx, f: ProveFrame, s: ProveScope, node: ProveNode): Result<boolean, string> => {
  const loops: ProveLoop[] = []
  for (const open of f.loops) {
    if (node.kind === "BREAK" || !open.isSwitch) {
      loops.push(open)
    }
  }
  if (loops.length === 0 || node.text.length > 0 || node.children.length > 0) {
    return Err(proveRefuse(c, f, node, proveForm(node)))
  }
  if (c.listing !== 0) {
    return Ok(true)
  }
  const loop = loops[loops.length - 1]
  const from = s.fork(s.live)
  if (node.kind === "BREAK") {
    loop.breaks.push(from)
  } else {
    loop.continues.push(from)
  }
  s.live = "false"
  return Ok(true)
}

/** Ends a block: the locals declared since there were `outer` are gone. */
const proveClose = (s: ProveScope, outer: i32): void => {
  while (s.names.length > 0 && s.names.length > outer) {
    s.names.pop()
  }
  while (s.vals.length > 0 && s.vals.length > outer) {
    s.vals.pop()
  }
}

/**
 * Evaluates a call from outside any function. What it leaves in each array is
 * in `c.left`.
 *
 * @param c the evaluation
 * @param fn the function called
 * @param args its arguments, one per parameter and of its type
 * @param live the Bool that holds when the call is reached
 * @returns what it returns, of type `void` when that is nothing, or `Err` naming the first form vector cannot model
 */
export const proveApply = (c: ProveCtx, fn: ProveFn, args: ProveVal[], live: string): Result<ProveVal, string> => {
  const s = new ProveScope(live)
  const ret = proveEnterCall(c, fn, args, s).orReturn()
  c.left = s.heap
  return Ok(ret)
}

/** Evaluates a call made from `from`, whose arrays it may write to. */
const proveEnterCall = (c: ProveCtx, fn: ProveFn, args: ProveVal[], from: ProveScope): Result<ProveVal, string> => {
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
  if (c.listing !== 0 && node.listing === c.listing) {
    return Ok(proveStandIn(c, fn.returns))
  }
  node.listing = c.listing
  const params = node.child(1).children
  const body = node.child(3)
  if (body.kind === "EMPTY") {
    return Err(proveRefuse(c, f, node, "code written outside nish"))
  }
  // A listing has noted the return type where the call is.
  const returns = c.listing !== 0 || fn.returns === "void" || proveSort(fn.returns) !== ""
  if (node.child(4).children.length > 0 || params.length !== args.length || !returns) {
    return Err(proveRefuse(c, f, node, `a signature of type parameters, defaults or ${fn.returns}`))
  }
  const s = new ProveScope(from.live)
  s.heap = proveCopyHeap(from.heap)
  for (let i = 0; i < params.length && i < args.length; i++) {
    const p = params[i]
    const arg = args[i]
    if (p.kind !== "PARAM" || p.children.length !== 2) {
      proveHalt(c, proveRefuse(c, f, p, "a default or optional parameter")).orReturn()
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
  const ends = c.ends
  const done = body.kind === "BLOCK" ? proveStmt(c, f, s, body) : proveReturn(c, f, s, body)
  if (c.stack.length > 0) {
    c.stack.pop()
  }
  done.orReturn()
  if (c.listing !== 0) {
    return Ok(proveStandIn(c, fn.returns))
  }
  if (fn.returns === "void") {
    // The end of the body is a way out too.
    if (s.live !== "false") {
      proveLeave(c, f, s)
    }
    from.heap = f.heap
    return Ok(new ProveVal("void", ""))
  }
  const ret = f.ret
  if (ret === null && c.ends !== ends) {
    // Nothing is returned on any path, and some panic: no input gets to read this.
    return Ok(proveArbitrary(c, fn.returns))
  }
  if (ret === null) {
    return Err(proveRefuse(c, f, node, "no return value"))
  }
  from.heap = f.heap
  return Ok(ret.as(proveBase(fn.returns)))
}

/** The array `own`, or any of those in `before`: a parameter that may be given the same array as an earlier one. */
const proveMayShare = (c: ProveCtx, own: ProveVal, before: ProveVal[]): ProveVal => {
  const any: string[] = []
  const v = new ProveVal("u8[]", proveDeclare(c, "u32"))
  for (const b of before) {
    if (proveIsBytes(b.type)) {
      any.push(`(= ${v.term} ${b.term})`)
      for (const id of b.targets) {
        if (v.targets.indexOf(id) < 0) {
          v.targets.push(id)
        }
      }
    }
  }
  c.lines.push(`(assert (or (= ${v.term} ${own.term}) ${any.join(" ")}))`)
  for (const id of own.targets) {
    v.targets.push(id)
  }
  return v
}

/** A function evaluated on arbitrary parameters. */
export class ProveRun {
  /** The evaluation. */
  c: ProveCtx
  /** The parameters. */
  args: ProveVal[]
  /** What it returns. */
  ret: ProveVal

  /**
   * Makes a run.
   *
   * @param c the evaluation
   * @param args the parameters
   * @param ret what it returns
   */
  constructor(c: ProveCtx, args: ProveVal[], ret: ProveVal) {
    this.c = c
    this.args = args
    this.ret = ret
  }
}

const proveEvaluateOnce = (
  program: ProveProgram,
  fn: ProveFn,
  havoc: boolean,
  long: boolean,
  shared: boolean,
): Result<ProveRun, string> => {
  const c = new ProveCtx(program, havoc)
  c.long = long
  c.shared = shared
  const args = proveInputs(c, fn).orReturn()
  return Ok(new ProveRun(c, args, proveApply(c, fn, args, "true").orReturn()))
}

/**
 * Evaluates a function on every input. Two of its arrays may be one array, as
 * nish lets a caller do. Where no parameter is written to and none are
 * compared, that answers what two arrays that hold the same do, so it is left
 * out; z3 decides sooner without.
 *
 * @param program the program
 * @param fn the function
 * @param havoc whether a call into another module answers, and writes, anything
 * @param long whether to take the inputs with an array over `program.maxLength`, and not those without
 * @returns the evaluation, or `Err` naming the first form vector cannot model
 */
export const proveEvaluate = (
  program: ProveProgram,
  fn: ProveFn,
  havoc: boolean,
  long: boolean,
): Result<ProveRun, string> => {
  const apart = proveEvaluateOnce(program, fn, havoc, long, false).orReturn()
  return apart.c.shares && apart.c.params > 1 ? proveEvaluateOnce(program, fn, havoc, long, true) : Ok(apart)
}

/**
 * An arbitrary value for each parameter of `fn`. An array has at most
 * `program.maxLength` bytes, or, in a `long` evaluation, any number of them
 * with one array longer than that: the inputs the first kind leaves out. In a
 * `shared` one, an array may be any of those before it instead of its own. A
 * string is one only for a function of another module, which samples run.
 *
 * @param c the context to declare them in
 * @param fn the function
 * @returns the values, or `Err` for a type with no model
 */
export const proveInputs = (c: ProveCtx, fn: ProveFn): Result<ProveVal[], string> => {
  const args: ProveVal[] = []
  const longer: string[] = []
  for (const type of fn.types) {
    if (type === "string" && fn.module !== 0) {
      args.push(new ProveVal(type, ""))
      continue
    }
    if (proveIsKept(c, type)) {
      proveHalt(c, `${fn.name} takes ${type}, which its module does not export`).orReturn()
    }
    if (proveSort(type) === "") {
      proveHalt(c, `${fn.name} takes ${type}, which vector cannot model yet`).orReturn()
      args.push(proveStandIn(c, type))
      continue
    }
    const v = proveArbitrary(c, type)
    if (!proveIsBytes(type)) {
      args.push(v)
      continue
    }
    const over = `(bvsgt ${proveBytesOf(c, [], v).length} (_ bv${c.program.maxLength} 32))`
    longer.push(over)
    if (!c.long) {
      c.lines.push(`(assert (not ${over}))`)
    }
    args.push(c.shared ? proveMayShare(c, v, args) : v)
  }
  c.params = toI32(c.objects.length)
  if (c.long) {
    c.lines.push(`(assert (or false ${longer.join(" ")}))`)
  }
  return Ok(args)
}

/**
 * Lists what stands between a function and a model of it, once an evaluation
 * of it was refused: the forms vector has no rule for, in it and in what it
 * calls. It is a lower bound. A form inside a closure, a function with type
 * parameters or one whose arguments do not match is not reached, and a value
 * whose type is refused is not refused again where it is used.
 *
 * @param program the program
 * @param fn the function
 * @param first the refusal its evaluation ended at
 * @returns the refusals, `first` first, each once
 */
export const proveBlockers = (program: ProveProgram, fn: ProveFn, first: string): string[] => {
  const c = new ProveCtx(program, false)
  program.listings = program.listings + 1
  c.listing = program.listings
  c.blockers.push(first)
  const args = proveInputs(c, fn)
  if (args.isOk()) {
    const done = proveApply(c, fn, args.value, "true")
    if (done.isErr()) {
      proveNote(c, done.error)
    }
  }
  return c.blockers
}
