/**
 * `prove/ir/modelctx` — what one evaluation of an IR function keeps: the SMT
 * definitions made so far, the memory as it is now, and every panic, fault and
 * overrun met on the way.
 */

import { ProvePanic } from "../smt"
import { irScanRefusal } from "./textscan"
import { IrModule } from "./types"

/** The most definitions one script may hold. */
export const IR_MODEL_MAX_DEFS: i32 = 200000

/** A bit vector: a constant where that is known, else an SMT term. */
export class IrModelBits {
  /** Its width in bits. */
  bits: i32
  /** Its SMT term, a literal when it is known. */
  term: string
  /** Whether it is a constant of 64 bits or fewer. */
  known: boolean
  /** The constant, when it is known. */
  num: u64
  /** For one bit that came from a condition, the Bool that it is 1; else empty. */
  cond: string

  /**
   * Makes a bit vector.
   *
   * @param bits its width
   * @param term its SMT term
   * @param known whether it is a constant
   * @param num the constant
   * @param cond the Bool that one bit came from, or nothing
   */
  constructor(bits: i32, term: string, known: boolean, num: u64, cond: string) {
    this.bits = bits
    this.term = term
    this.known = known
    this.num = num
    this.cond = cond
  }
}

/** One place a pointer may point to. */
export class IrModelPlace {
  /** The Bool that the pointer points here; exactly one place's holds. */
  when: string
  /** The object, or -1 for none: then `off` is the whole address. */
  object: i32
  /** How many bytes after the object's start. */
  off: IrModelBits
  /** The promise it was passed under, an index into `IrModelCtx.tags`, or -1. */
  tag: i32

  /**
   * Makes a place.
   *
   * @param when the Bool that the pointer points here
   * @param object the object, or -1
   * @param off how many bytes after its start
   * @param tag the promise it was passed under, or -1
   */
  constructor(when: string, object: i32, off: IrModelBits, tag: i32) {
    this.when = when
    this.object = object
    this.off = off
    this.tag = tag
  }
}

/** What kind of value an `IrModelVal` is. */
export enum IrModelKind {
  /** No value: what a `void` call gives. */
  Void = "void",
  /** An integer. */
  Int = "integer",
  /** A pointer. */
  Ptr = "pointer",
  /** A struct or an array. */
  Agg = "aggregate",
}

/** A value of the function. */
export class IrModelVal {
  /** Which sort it is. */
  kind: IrModelKind
  /** The integer, when it is one. */
  bits: IrModelBits
  /** The Bool that it is undefined: poison, `undef`, or memory never written. */
  poison: string
  /** Where a pointer may point. */
  places: IrModelPlace[]
  /** An aggregate's fields. */
  fields: IrModelVal[]

  /**
   * Makes a value; the `irModel…` functions are the usual way.
   *
   * @param kind which sort it is
   * @param bits the integer
   * @param poison the Bool that it is undefined
   * @param places where a pointer may point
   * @param fields an aggregate's fields
   */
  constructor(kind: IrModelKind, bits: IrModelBits, poison: string, places: IrModelPlace[], fields: IrModelVal[]) {
    this.kind = kind
    this.bits = bits
    this.poison = poison
    this.places = places
    this.fields = fields
  }
}

/** A value kept at a constant offset of an object. */
export class IrModelCell {
  /** Its first byte. */
  at: u64
  /** How many bytes it takes. */
  size: u64
  /** The value. */
  val: IrModelVal

  /**
   * Makes a cell.
   *
   * @param at its first byte
   * @param size how many bytes it takes
   * @param val the value
   */
  constructor(at: u64, size: u64, val: IrModelVal) {
    this.at = at
    this.size = size
    this.val = val
  }
}

/**
 * What an object holds at one moment. What it says never changes, so that two
 * paths can share one.
 */
export class IrModelContent {
  /** The object it belongs to, so that a slot used again is not mistaken. */
  owner: i32
  /** The SMT array of its bytes, or empty when nothing was written there. */
  bytes: string
  /** The SMT array of which bytes are undefined; `true` or `false` for all or none. */
  unset: string
  /** The values written since at constant offsets, none of them overlapping. */
  cells: IrModelCell[]
  /** The Bool that its life has ended, or not yet begun. */
  dead: string
  /** The same content with no cells, once something has asked for it. */
  flat: IrModelContent | null

  /**
   * Makes the content of an object.
   *
   * @param owner the object
   * @param bytes the SMT array of its bytes, or nothing
   * @param unset which bytes are undefined
   * @param cells the values written over them
   * @param dead the Bool that it is not alive
   */
  constructor(owner: i32, bytes: string, unset: string, cells: IrModelCell[], dead: string) {
    this.owner = owner
    this.bytes = bytes
    this.unset = unset
    this.cells = cells
    this.dead = dead
    this.flat = null
  }
}

/** What an object is. */
export enum IrModelRole {
  /** A local, made by an `alloca`. */
  Local = "local",
  /** A global that the program can write. */
  Global = "global",
  /** A global that nothing can write. */
  Constant = "constant",
  /** An array the caller passed, or the header that describes one. */
  Param = "array parameter",
}

/** One object of the byte memory. */
export class IrModelObject {
  /** What the IR calls it, for a message. */
  name: string
  /** What it is. */
  role: IrModelRole
  /** Its size in bytes. */
  size: IrModelBits
  /** The alignment its address is known to have. */
  align: u64
  /** Where in the memory its content is, unless nothing can write it. */
  slot: i32
  /** What it holds, for one that nothing can write. */
  fixed: IrModelContent | null
  /** Its address, or empty until something asks for it. */
  address: string
  /** An array parameter's element width in bits, when its values are narrowed. */
  elemBits: i32
  /** The least value of each element, when narrowed. */
  min: string
  /** The greatest value of each element, when narrowed. */
  max: string
  /** Whether its elements are signed. */
  signed: boolean
  /** The `!tbaa` type it is accessed as, or empty until one is given. */
  typed: string
  /** Whether it is accessed as more than one `!tbaa` type. */
  mixed: boolean
  /** Whether an access that gives a `!tbaa` type writes it. */
  stored: boolean

  /**
   * Makes an object.
   *
   * @param name what the IR calls it
   * @param role what it is
   * @param size its size in bytes
   * @param align the alignment its address has
   * @param slot where in the memory its content is
   */
  constructor(name: string, role: IrModelRole, size: IrModelBits, align: u64, slot: i32) {
    this.name = name
    this.role = role
    this.size = size
    this.align = align
    this.slot = slot
    this.fixed = null
    this.address = ""
    this.elemBits = 0
    this.min = ""
    this.max = ""
    this.signed = false
    this.typed = ""
    this.mixed = false
    this.stored = false
  }
}

/** How one object was used while a `noalias` pointer to it was held. */
export class IrModelUse {
  /** The object. */
  object: i32
  /** Whether the pointer itself was used. */
  through: boolean
  /** Whether some other pointer was used. */
  around: boolean
  /** Whether anything was written. */
  wrote: boolean

  /**
   * Makes the record of an object not used yet.
   *
   * @param object the object
   */
  constructor(object: i32) {
    this.object = object
    this.through = false
    this.around = false
    this.wrote = false
  }
}

/** What one call promised about a pointer it was passed. */
export class IrModelTag {
  /** The promise the pointer was under before, or -1. */
  parent: i32
  /** The call that made it, or -1 once that has ended. */
  frame: i32
  /** Whether nothing else reaches what it points to while the call runs. */
  noalias: boolean
  /** Whether it is never read through. */
  noread: boolean
  /** Whether it is never written through. */
  nowrite: boolean
  /** Whether it is not kept after the call. */
  noescape: boolean
  /** Whether its address is not looked at. */
  noaddress: boolean
  /** How the objects met were used, kept for `noalias`. */
  uses: IrModelUse[]

  /**
   * Makes a promise of nothing.
   *
   * @param parent the promise the pointer was under before, or -1
   * @param frame the call that makes it
   */
  constructor(parent: i32, frame: i32) {
    this.parent = parent
    this.frame = frame
    this.noalias = false
    this.noread = false
    this.nowrite = false
    this.noescape = false
    this.noaddress = false
    this.uses = []
  }
}

/** What a call that is running may do to memory that existed before it. */
export class IrModelScope {
  /** The call, counted from 0. */
  frame: i32
  /** The first object made since it began. */
  first: i32
  /** Whether it may read memory its arguments point to. */
  argRead: boolean
  /** Whether it may write memory its arguments point to. */
  argWrite: boolean
  /** Whether it may read any other memory. */
  read: boolean
  /** Whether it may write any other memory. */
  write: boolean
  /** Whether it may not unwind. */
  nounwind: boolean
  /** Whether it must return. */
  willreturn: boolean
  /** The first object of the function that made it as a tail call, whose locals it may not reach, or -1. */
  tail: i32

  /**
   * Makes a scope that forbids nothing.
   *
   * @param frame the call
   * @param first the first object made since it began
   */
  constructor(frame: i32, first: i32) {
    this.frame = frame
    this.first = first
    this.argRead = true
    this.argWrite = true
    this.read = true
    this.write = true
    this.nounwind = false
    this.willreturn = false
    this.tail = -1
  }
}

/** One evaluation: the definitions so far, and the state at this moment. */
export class IrModelCtx {
  /** The modules a call may reach into; the first holds the function. */
  modules: IrModule[]
  /** The script's declarations, definitions and assertions, in order. */
  defs: string[]
  /** The name already given to a definition, by its sort and term. */
  named: Map<string, string>
  /** The path that two halves of a branch came from, by both their names. */
  halves: Map<string, string>
  /** How many names have been made. */
  names: i32
  /** What panics. */
  panics: ProvePanic[]
  /** What is undefined behaviour. */
  faults: ProvePanic[]
  /** Loops that go on past the turns unrolled. */
  overruns: ProvePanic[]
  /** Every object made, alive or not. */
  objects: IrModelObject[]
  /** The object of each global, by module path and name. */
  globals: Map<string, i32>
  /** Every promise made about a pointer. */
  tags: IrModelTag[]
  /** The promises of `noalias` made by calls that are running. */
  alone: i32[]
  /** The calls that are running, outermost first. */
  scopes: IrModelScope[]
  /** How many calls have begun. */
  frames: i32
  /** The Bool that execution is here. */
  live: string
  /** The content of each slot of the memory. */
  mem: IrModelContent[]
  /** Where execution is, as `path:line`. */
  path: string
  /** The line of the IR execution is at. */
  line: i32
  /** How many instructions have been evaluated. */
  steps: i32

  /**
   * Makes an evaluation that has met nothing yet.
   *
   * @param modules the modules a call may reach into
   */
  constructor(modules: IrModule[]) {
    this.modules = modules
    this.defs = []
    this.named = new Map<string, string>()
    this.halves = new Map<string, string>()
    this.names = 0
    this.panics = []
    this.faults = []
    this.overruns = []
    this.objects = []
    this.globals = new Map<string, i32>()
    this.tags = []
    this.alone = []
    this.scopes = []
    this.frames = 0
    this.live = "true"
    this.mem = []
    this.path = ""
    this.line = 0
    this.steps = 0
  }
}

/**
 * Writes the refusal of what execution is at.
 *
 * @param c the evaluation
 * @param what what is not modelled
 * @returns the message, `path:line: UNSUPPORTED what`
 */
export const irModelRefusal = (c: IrModelCtx, what: string): string => irScanRefusal(c.path, c.line, what)

/**
 * Makes a name no other definition has.
 *
 * @param c the evaluation
 * @returns the name
 */
export const irModelName = (c: IrModelCtx): string => {
  c.names = toI32(toU32(c.names) + 1)
  return `t${c.names}`
}

/**
 * Names a term, so that what uses it stays short.
 *
 * @param c the evaluation
 * @param sort its SMT sort
 * @param term the term
 * @returns the name, the same one for the same term
 */
export const irModelDef = (c: IrModelCtx, sort: string, term: string): string => {
  if (!term.startsWith("(") || term.startsWith("(_ bv")) {
    return term
  }
  const key = `${sort} ${term}`
  const old = c.named.get(key)
  if (old !== undefined) {
    return old
  }
  const name = irModelName(c)
  c.defs.push(`(define-fun ${name} () ${sort} ${term})`)
  c.named.set(key, name)
  return name
}

/**
 * Declares a value nothing is known about.
 *
 * @param c the evaluation
 * @param sort its SMT sort
 * @returns its name
 */
export const irModelDeclare = (c: IrModelCtx, sort: string): string => {
  const name = irModelName(c)
  c.defs.push(`(declare-fun ${name} () ${sort})`)
  return name
}

/**
 * States a fact the caller guarantees. Nothing the IR promises goes here: a
 * promise is a check.
 *
 * @param c the evaluation
 * @param cond the Bool that holds
 */
export const irModelAssert = (c: IrModelCtx, cond: string): void => {
  if (cond !== "true") {
    c.defs.push(`(assert ${cond})`)
  }
}

/**
 * Negates a Bool.
 *
 * @param c the evaluation
 * @param a the Bool
 * @returns the Bool that holds when `a` does not
 */
export const irModelNot = (c: IrModelCtx, a: string): string => {
  if (a === "true") {
    return "false"
  }
  if (a === "false") {
    return "true"
  }
  const back = c.halves.get(`!${a}`)
  if (back !== undefined) {
    return back
  }
  const out = irModelDef(c, "Bool", `(not ${a})`)
  c.halves.set(`!${out}`, a)
  c.halves.set(`!${a}`, out)
  return out
}

/**
 * Joins two Bools that must both hold.
 *
 * @param c the evaluation
 * @param a one Bool
 * @param b the other
 * @returns the Bool that holds when both do
 */
export const irModelAnd = (c: IrModelCtx, a: string, b: string): string => {
  if (a === "true" || a === b) {
    return b
  }
  if (b === "true") {
    return a
  }
  if (a === "false" || b === "false" || (c.halves.get(`!${a}`) ?? "") === b) {
    return "false"
  }
  return irModelDef(c, "Bool", `(and ${a} ${b})`)
}

/**
 * Joins two Bools of which one must hold.
 *
 * @param c the evaluation
 * @param a one Bool
 * @param b the other
 * @returns the Bool that holds when either does
 */
export const irModelOr = (c: IrModelCtx, a: string, b: string): string => {
  if (a === "false" || a === b) {
    return b
  }
  if (b === "false") {
    return a
  }
  if (a === "true" || b === "true" || (c.halves.get(`!${a}`) ?? "") === b) {
    return "true"
  }
  const whole = c.halves.get(`${a}|${b}`)
  return whole !== undefined ? whole : irModelDef(c, "Bool", `(or ${a} ${b})`)
}

/**
 * Takes one of two Bools.
 *
 * @param c the evaluation
 * @param cond which to take
 * @param a what it is when `cond` holds
 * @param b what it is when it does not
 * @returns the Bool
 */
export const irModelPick = (c: IrModelCtx, cond: string, a: string, b: string): string => {
  if (a === b || cond === "true") {
    return a
  }
  if (cond === "false") {
    return b
  }
  if (a === "true") {
    return irModelOr(c, cond, b)
  }
  if (a === "false") {
    return irModelAnd(c, irModelNot(c, cond), b)
  }
  if (b === "false") {
    return irModelAnd(c, cond, a)
  }
  if (b === "true") {
    return irModelOr(c, irModelNot(c, cond), a)
  }
  return irModelDef(c, "Bool", `(ite ${cond} ${a} ${b})`)
}

/**
 * Splits a path in two on a condition, so that joining both halves again gives
 * the path back.
 *
 * @param c the evaluation
 * @param live the Bool that the path is taken
 * @param cond the condition
 * @returns the path where it holds, then the path where it does not
 */
export const irModelSplit = (c: IrModelCtx, live: string, cond: string): string[] => {
  const yes = irModelAnd(c, live, cond)
  const no = irModelAnd(c, live, irModelNot(c, cond))
  if (yes !== "false" && no !== "false") {
    c.halves.set(`${yes}|${no}`, live)
    c.halves.set(`${no}|${yes}`, live)
  }
  return [yes, no]
}

/**
 * Records undefined behaviour where execution is: a check that must be shown
 * never to fail, and never an assumption.
 *
 * @param c the evaluation
 * @param bad the Bool that the behaviour is undefined
 * @param what what goes wrong
 */
export const irModelFault = (c: IrModelCtx, bad: string, what: string): void => {
  const term = irModelAnd(c, c.live, bad)
  if (term !== "false") {
    c.faults.push(new ProvePanic(term, what, `${c.path}:${c.line}`))
  }
}
