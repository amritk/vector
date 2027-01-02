/**
 * `prove/program` — a checked Nish program, read from what the compiler
 * prints: the tree of every module from `nish --emit-ast`, and the constants,
 * signatures, locals and imports its checker recorded from
 * `nish --emit-checked`. vector has no Nish parser and no Nish type checker
 * of its own; every type here is the compiler's.
 */

import { wrappingAdd, wrappingMul, wrappingSub } from "nish:unsafe"
import { split, trim } from "nish/text"
import { joinPath, readTextOrNull } from "../core/fs"

/** One node of a module's syntax tree. */
export class ProveNode {
  /** The node's kind with its flags, as the compiler prints it, such as `VAR+const`. */
  kind: string
  /** The byte offset the node starts at in its file. */
  start: i32
  /** The name, operator or literal the node carries; "" when it has none. */
  text: string
  /** The node's children, in source order. */
  children: ProveNode[]
  /** The byte offset after its last character. */
  end: i32 = 0
  /** The last listing of blockers that met this node, or walked this function; 0 for none. */
  listing: u32 = 0

  /**
   * Makes a node with no children yet.
   *
   * @param kind the kind and flags
   * @param start the byte offset it starts at
   * @param text the name, operator or literal it carries
   */
  constructor(kind: string, start: i32, text: string) {
    this.kind = kind
    this.start = start
    this.text = text
    this.children = []
  }

  /**
   * The child at an index.
   *
   * @param i the index
   * @returns the child, or an `ABSENT` node, which no rule accepts, when there is none
   */
  child(i: i32): ProveNode {
    return i >= 0 && i < this.children.length ? this.children[i] : new ProveNode("ABSENT", this.start, "")
  }
}

/** A module constant, with the value the checker folded it to. */
export class ProveConst {
  /** The constant's name. */
  name: string
  /** Its type. */
  type: string
  /** Its value, as the compiler prints it. */
  value: string
  /** Whether its module exports it. */
  exported: boolean = false

  /**
   * Makes a constant.
   *
   * @param name its name
   * @param type its type
   * @param value its folded value
   */
  constructor(name: string, type: string, value: string) {
    this.name = name
    this.type = type
    this.value = value
  }
}

/** An enum whose every member is an integer: what a value of it may be. */
export class ProveEnum {
  /** Its name, which nothing else at the top of a module of the program has. */
  name: string
  /** The index of its module in the program. */
  module: i32
  /** Whether its module exports it. */
  exported: boolean
  /** Its members' names, in source order. */
  members: string[]
  /** Its members' values, at the same index; two may be the same. */
  values: i32[]

  /**
   * Makes an enum with no members yet.
   *
   * @param name its name
   * @param module the index of its module
   * @param exported whether its module exports it
   */
  constructor(name: string, module: i32, exported: boolean) {
    this.name = name
    this.module = module
    this.exported = exported
    this.members = []
    this.values = []
  }
}

/** What the type of a modelled enum starts with here; no type the compiler prints does. */
export const PROVE_ENUM: string = "enum "

/** A function: the types the checker gave it, and its tree. */
export class ProveFn {
  /** The function's name in its module. */
  name: string
  /** The symbol it compiles to, unique in the program. */
  symbol: string
  /** The index of its module in the program. */
  module: i32
  /** Whether its module exports it. */
  exported: boolean = false
  /** Its parameters' names. */
  params: string[]
  /** Its parameters' types, at the same index. */
  types: string[]
  /** Its return type. */
  returns: string
  /** Its locals' names, in source order. */
  locals: string[]
  /** Its locals' types, at the same index. */
  localTypes: string[]
  /** Its tree, or null when the dump holds none for it. */
  node: ProveNode | null = null

  /**
   * Makes a function with no parameters, locals or tree yet.
   *
   * @param name its name
   * @param symbol the symbol it compiles to
   * @param module the index of its module
   * @param returns its return type
   */
  constructor(name: string, symbol: string, module: i32, returns: string) {
    this.name = name
    this.symbol = symbol
    this.module = module
    this.returns = returns
    this.params = []
    this.types = []
    this.locals = []
    this.localTypes = []
  }
}

/** One imported name, and what the checker bound it to. */
export class ProveImport {
  /** The name the importing module uses. */
  local: string
  /** What it is bound to: `function @<symbol>`, `const <name>`, `builtin <name>` and so on. */
  target: string
  /** The module specifier it was imported from. */
  from: string

  /**
   * Makes an import.
   *
   * @param local the name in the importing module
   * @param from the module specifier
   * @param target what the checker bound it to
   */
  constructor(local: string, from: string, target: string) {
    this.local = local
    this.from = from
    this.target = target
  }
}

/** One module of the program. */
export class ProveModule {
  /** The path the compiler prints for it. */
  path: string
  /** Its tree. */
  tree: ProveNode
  /** Its constants. */
  consts: ProveConst[]
  /** Its functions. */
  fns: ProveFn[]
  /** Its imports. */
  imports: ProveImport[]

  /**
   * Makes a module that declares nothing yet.
   *
   * @param path the path the compiler prints
   * @param tree its tree
   */
  constructor(path: string, tree: ProveNode) {
    this.path = path
    this.tree = tree
    this.consts = []
    this.fns = []
    this.imports = []
  }

  /**
   * The function a module declares under a name.
   *
   * @param name the name
   * @returns the function, or null when it declares none
   */
  fn(name: string): ProveFn | null {
    for (const f of this.fns) {
      if (f.name === name) {
        return f
      }
    }
    return null
  }

  /**
   * Whether a name means something of this module's own, declared or
   * imported, where it would otherwise be a global such as `panic`.
   *
   * @param name the name
   * @returns true when it does
   */
  binds(name: string): boolean {
    for (const node of this.tree.children) {
      for (const spec of node.child(0).children) {
        if (node.kind.startsWith("IMPORT") && spec.text === name) {
          return true
        }
      }
    }
    return proveDeclared(this.tree, name) > 0
  }

  /**
   * The import a module binds to a name.
   *
   * @param local the name in this module
   * @returns the import, or null when there is none
   */
  imported(local: string): ProveImport | null {
    for (const i of this.imports) {
      if (i.local === local) {
        return i
      }
    }
    return null
  }
}

/** `line:col`, both from 1, of a byte offset in `text`. */
const proveLineCol = (text: string, at: i32): string => {
  let line: u32 = 1
  let col: u32 = 1
  for (let i = 0; i < text.length && i < at; i++) {
    if (text.charCodeAt(i) === 10) {
      line = line + 1
      col = 1
    } else {
      col = col + 1
    }
  }
  return `${line}:${col}`
}

/** The most bytes a `u8[]` parameter is given unless the user says otherwise. */
export const PROVE_MAX_LENGTH: i32 = 16

/** A whole checked program; module 0 is the entry. */
export class ProveProgram {
  /** Every module, in the compiler's order. */
  modules: ProveModule[]
  /** The trees of the modules the checker lists nothing for: nothing in one may be answered for. */
  unlisted: ProveNode[]
  /** How many listings of blockers have been made, which tells their marks on the nodes apart. */
  listings: u32 = 0
  /** The enums that are modelled: a value of one has the type `enum <name>`. */
  enums: ProveEnum[]
  /** The nish install whose `std/` the program's `std/` paths are in; "" when unknown. */
  install: string = ""
  /** The most bytes a `u8[]` parameter is given: a proof covers the lengths up to it. */
  maxLength: i32

  /** Makes a program with no modules. */
  constructor() {
    this.modules = []
    this.unlisted = []
    this.enums = []
    this.maxLength = PROVE_MAX_LENGTH
  }

  /**
   * The function a symbol names.
   *
   * @param symbol the symbol, without its `@`
   * @returns the function, or null when the program has none
   */
  bySymbol(symbol: string): ProveFn | null {
    for (const m of this.modules) {
      for (const f of m.fns) {
        if (f.symbol === symbol) {
          return f
        }
      }
    }
    return null
  }

  /**
   * Whether a module the checker lists nothing for declares a constant, so
   * that an import of one of that name may mean it.
   *
   * @param name the constant's name
   * @returns true when one does
   */
  hides(name: string): boolean {
    for (const tree of this.unlisted) {
      for (const node of tree.children) {
        for (const decl of node.child(0).children) {
          if (decl.kind === "VAR_DECL" && decl.child(0).text === name) {
            return true
          }
        }
      }
    }
    return false
  }

  /**
   * The modelled enum a type is.
   *
   * @param type the type, such as `enum Kind`
   * @returns the enum, or null when the type is none
   */
  enumOf(type: string): ProveEnum | null {
    for (const e of this.enums) {
      if (type === `${PROVE_ENUM}${e.name}`) {
        return e
      }
    }
    return null
  }

  /**
   * The modelled enum a name means at the top of a module, which declares it
   * or imports it, under another name perhaps.
   *
   * @param module the module's index
   * @param local the name there
   * @returns the enum, or null when the name means none
   */
  enumNamed(module: i32, local: string): ProveEnum | null {
    if (module < 0 || module >= this.modules.length) {
      return null
    }
    for (const node of this.modules[module].tree.children) {
      if (node.kind.startsWith("IMPORT")) {
        for (const spec of node.child(0).children) {
          if (spec.kind === "IMPORT_SPEC" && spec.text === local) {
            return this.enumOf(`${PROVE_ENUM}${spec.child(0).text}`)
          }
        }
      }
    }
    const own = this.enumOf(`${PROVE_ENUM}${local}`)
    return own !== null && own.module === module ? own : null
  }

  /**
   * Where a byte offset is, for a message.
   *
   * @param module the module's index
   * @param at the byte offset
   * @returns `path:line:col`, or `path (byte N)` when the source cannot be read
   */
  place(module: i32, at: i32): string {
    if (module < 0 || module >= this.modules.length) {
      return "?"
    }
    const path = this.modules[module].path
    const text = readTextOrNull(path.startsWith("std/") ? joinPath(this.install, path) : path)
    if (text === null || at < 0 || at > text.length) {
      return `${path} (byte ${at})`
    }
    return `${path}:${proveLineCol(text, at)}`
  }

  /**
   * A node's source text.
   *
   * @param module its module's index
   * @param node the node
   * @returns the text, or "" when the source cannot be read
   */
  source(module: i32, node: ProveNode): string {
    if (module < 0 || module >= this.modules.length) {
      return ""
    }
    const path = this.modules[module].path
    const text = readTextOrNull(path.startsWith("std/") ? joinPath(this.install, path) : path)
    return text === null ? "" : proveSlice(text, node)
  }
}

/**
 * The part of a module's source that is a node.
 *
 * @param text the module's source
 * @param node a node of its tree
 * @returns the node's text, or "" when its offsets are not in `text`
 */
export const proveSlice = (text: string, node: ProveNode): string =>
  node.start >= 0 && node.start <= node.end && node.end <= text.length ? text.substring(node.start, node.end) : ""

/** `text` up to the first `mark`, or all of it when there is none. */
const proveBefore = (text: string, mark: string): string => {
  const at = toI32(text.indexOf(mark))
  return at < 0 ? text : text.substring(0, at)
}

/** `text` after the first `mark`, or "" when there is none. */
const proveAfter = (text: string, mark: string): string => {
  const at = toI32(text.indexOf(mark))
  return at < 0 ? "" : text.substring(toI32(toU32(at) + toU32(mark.length)))
}

/** A line of the tree dump, `<KIND> <start> <end>[ <text>]`, as a node; null when it is not one. */
const proveTreeLine = (line: string): ProveNode | null => {
  const kind = proveBefore(line, " ")
  const span = proveAfter(line, " ")
  const start = proveBefore(span, " ")
  const end = proveAfter(span, " ")
  if (kind.length === 0 || start.length === 0 || end.length === 0) {
    return null
  }
  const node = new ProveNode(kind, parseInt(start), proveAfter(end, " "))
  node.end = parseInt(proveBefore(end, " "))
  return node
}

/**
 * Reads the trees `nish --emit-ast` prints, one per module.
 *
 * @param text what the compiler printed
 * @returns a `SOURCE_FILE` node per module, its text the module's path, or
 *   `Err` naming the first line that is not a node
 */
export const proveReadTrees = (text: string): Result<ProveNode[], string> => {
  const files: ProveNode[] = []
  const open: ProveNode[] = []
  for (const raw of split(text, "\n")) {
    if (raw.length === 0) {
      continue
    }
    if (raw.startsWith("SOURCE_FILE ")) {
      const file = new ProveNode("SOURCE_FILE", 0, raw.substring(12))
      files.push(file)
      while (open.length > 0) {
        open.pop()
      }
      open.push(file)
      continue
    }
    let spaces = 0
    while (spaces >= 0 && spaces < raw.length && raw.charCodeAt(spaces) === 32) {
      spaces = spaces + 1
    }
    const depth = spaces / 2
    const node = proveTreeLine(raw.substring(spaces))
    if (node === null || depth < 1 || depth > open.length || spaces % 2 !== 0) {
      return Err(`vector cannot read this line of nish --emit-ast: ${raw}`)
    }
    while (open.length > 0 && open.length > depth) {
      open.pop()
    }
    if (open.length > 0) {
      open[open.length - 1].children.push(node)
    }
    open.push(node)
  }
  return Ok(files)
}

/** `a: i32, b: integer<0, 5>` cut at the commas outside every bracket. */
const proveParams = (text: string): string[] => {
  const out: string[] = []
  let depth: u32 = 0
  let start = 0
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i)
    if (ch === 60 || ch === 40 || ch === 123) {
      depth = depth + 1
    } else if ((ch === 62 || ch === 41 || ch === 125) && depth > 0) {
      depth = depth - 1
    } else if (ch === 44 && depth === 0) {
      out.push(trim(text.substring(start, i)))
      start = i + 1
    }
  }
  out.push(trim(text.substring(start)))
  return out
}

/** `function f(a: i32, b: u8): i64 -> @f [exported]` as a function; null when it is not one. */
const proveSignature = (line: string, module: i32): ProveFn | null => {
  const head = proveBefore(line, " -> @")
  const tail = proveAfter(line, " -> @")
  const name = proveBefore(head, "(")
  const returns = proveAfter(head, "): ")
  if (tail.length === 0 || returns.length === 0) {
    return null
  }
  const fn = new ProveFn(name, proveBefore(tail, " ["), module, returns)
  fn.exported = proveAfter(tail, " [").startsWith("exported")
  const inner = proveAfter(proveBefore(head, "): "), "(")
  if (inner.length > 0) {
    for (const p of proveParams(inner)) {
      fn.params.push(proveBefore(p, ": "))
      fn.types.push(proveAfter(p, ": "))
    }
  }
  return fn
}

/** Gives each function of `m` its tree. */
const proveAttach = (m: ProveModule): void => {
  for (const node of m.tree.children) {
    if (node.kind === "FUNCTION" || node.kind === "FUNCTION+export") {
      const fn = m.fn(node.child(0).text)
      if (fn !== null) {
        fn.node = node
      }
    }
  }
}

/** How many declarations at the top of `tree`, imports left out, have the name `name`. */
const proveDeclared = (tree: ProveNode, name: string): u32 => {
  let count: u32 = 0
  for (const node of tree.children) {
    if (node.child(0).kind === "IDENT" && node.child(0).text === name) {
      count = count + 1
    }
    for (const decl of node.child(0).children) {
      if (decl.kind === "VAR_DECL" && decl.child(0).text === name) {
        count = count + 1
      }
    }
  }
  return count
}

/** The digit a character code is, in base 16 at most; 99 when it is none. */
const proveDigit = (code: i32): i64 => {
  if (code >= 48 && code <= 57) {
    return toI64(code) - 48
  }
  const lower = code >= 65 && code <= 70 ? code + 32 : code
  return lower >= 97 && lower <= 102 ? toI64(lower) - 87 : 99
}

/** The value of an integer literal below 2^32; -1 for any other, one with a leading zero included. */
const proveWhole = (text: string): i64 => {
  const hex = text.startsWith("0x") || text.startsWith("0X")
  const bits = text.startsWith("0b") || text.startsWith("0B")
  const base: i64 = hex ? 16 : bits ? 2 : 10
  const digits = hex || bits ? text.substring(2) : text
  if (digits.length === 0 || (base === 10 && digits.length > 1 && digits.startsWith("0"))) {
    return -1
  }
  let value: i64 = 0
  for (let i = 0; i < digits.length; i++) {
    const d = proveDigit(toI32(digits.charCodeAt(i)))
    // No longer than a 32-bit number in base 2, so no step of this can wrap.
    if (d >= base || digits.length > 32) {
      return -1
    }
    value = wrappingAdd(wrappingMul(value, base), d)
    if (value > 4294967295) {
      return -1
    }
  }
  return value
}

/** The enum `node` declares; null when a member is anything but an i32 written out, or one more than the last. */
const proveReadEnum = (node: ProveNode, module: i32): ProveEnum | null => {
  const out = new ProveEnum(node.child(0).text, module, node.kind === "ENUM+export")
  let next: i32 = 0
  let full = false
  for (const member of node.child(1).children) {
    const init = member.child(1)
    const minus = init.kind === "UNARY+prefix" && init.text === "-"
    const number = minus ? init.child(0) : init
    if (member.kind !== "ENUM_MEMBER" || (number.kind !== "NUMBER" && init.kind !== "EMPTY")) {
      return null
    }
    const size = number.kind === "NUMBER" ? proveWhole(number.text) : toI64(next)
    if (init.kind === "EMPTY" ? full : size < 0 || size > (minus ? 2147483648 : 2147483647)) {
      return null
    }
    const value = toI32(minus ? wrappingSub(0, size) : size)
    out.members.push(member.child(0).text)
    out.values.push(value)
    full = value === 2147483647
    next = value < 2147483647 ? value + 1 : 0
  }
  return out.members.length > 0 ? out : null
}

/**
 * Finds the enums of a program and gives every parameter, result and local of
 * one its `enum <name>` type. The dumps print a type's name and not its
 * module, so an enum whose name anything else in the program has is left
 * alone, and is then a type of no model.
 */
const proveAttachEnums = (program: ProveProgram, trees: ProveNode[]): void => {
  for (let i = 0; i < program.modules.length; i++) {
    for (const node of program.modules[i].tree.children) {
      if (!node.kind.startsWith("ENUM")) {
        continue
      }
      const read = proveReadEnum(node, i)
      let count: u32 = 0
      for (const tree of trees) {
        count = count + proveDeclared(tree, node.child(0).text)
      }
      if (read !== null && count === 1) {
        program.enums.push(read)
      }
    }
  }
  for (const m of program.modules) {
    for (const fn of m.fns) {
      const node = fn.node
      // A type parameter may have an enum's name, and then hides it.
      if (node !== null && node.child(4).children.length === 0) {
        fn.returns = proveEnumType(program, fn.returns)
        for (let i = 0; i < fn.types.length; i++) {
          fn.types[i] = proveEnumType(program, fn.types[i])
        }
        for (let i = 0; i < fn.localTypes.length; i++) {
          fn.localTypes[i] = proveEnumType(program, fn.localTypes[i])
        }
      }
    }
  }
}

/** `enum <type>` when `type` is a modelled enum's name, and `type` when not. */
const proveEnumType = (program: ProveProgram, type: string): string =>
  program.enumOf(`${PROVE_ENUM}${type}`) === null ? type : `${PROVE_ENUM}${type}`

/** The one tree of the module at `path`; null when there is none, or more than one. */
const proveTreeAt = (trees: ProveNode[], path: string): ProveNode | null => {
  let found: ProveNode | null = null
  let count = 0
  for (const tree of trees) {
    if (tree.text === path) {
      found = tree
      count = count > 0 ? 2 : 1
    }
  }
  return count === 1 ? found : null
}

/**
 * Joins the two dumps of one program, module by module, by path.
 *
 * The checker lists no module it needed nothing of: the compiler loads
 * `std/array.ts` for a method such as `slice`, and drops it when the array
 * has that method built in. Such a tree is kept in `unlisted`, where nothing
 * is modelled. A listed module must have exactly one tree.
 *
 * @param ast what `nish --emit-ast` printed
 * @param checked what `nish --emit-checked` printed for the same program
 * @returns the program, or `Err` when a dump cannot be read or the two name different modules
 */
export const proveReadProgram = (ast: string, checked: string): Result<ProveProgram, string> => {
  const trees = proveReadTrees(ast).orReturn()
  const program = new ProveProgram()
  let m: ProveModule | null = null
  let fn: ProveFn | null = null
  let current = 0
  for (const line of split(checked, "\n")) {
    if (line.startsWith("module ")) {
      const path = proveBefore(proveBefore(line.substring(7), " (entry)"), " [package ")
      const tree = proveTreeAt(trees, path)
      for (const open of program.modules) {
        if (open.path === path) {
          return Err(`nish --emit-checked lists module ${path} twice`)
        }
      }
      if (tree === null) {
        return Err(`nish --emit-ast and --emit-checked disagree about module ${path}`)
      }
      current = toI32(program.modules.length)
      const opened = new ProveModule(path, tree)
      program.modules.push(opened)
      m = opened
      fn = null
    } else if (m !== null && line.startsWith("const ")) {
      const rest = proveBefore(line.substring(6), " [exported]")
      const type = proveBefore(proveAfter(rest, ": "), " = ")
      const read = new ProveConst(proveBefore(rest, ": "), type, proveAfter(rest, " = "))
      read.exported = line.endsWith(" [exported]")
      m.consts.push(read)
    } else if (m !== null && line.startsWith("import ")) {
      const rest = line.substring(7)
      const from = proveBefore(proveAfter(rest, ' from "'), '" -> ')
      m.imports.push(new ProveImport(proveBefore(rest, " from "), from, proveAfter(rest, '" -> ')))
    } else if (m !== null && line.startsWith("function ")) {
      const read = proveSignature(line.substring(9), current)
      if (read === null) {
        return Err(`vector cannot read this line of nish --emit-checked: ${line}`)
      }
      m.fns.push(read)
      fn = read
    } else if (fn !== null && line.startsWith("  local ")) {
      const rest = proveAfter(line.substring(8), " ")
      fn.locals.push(proveBefore(rest, ": "))
      fn.localTypes.push(proveBefore(proveAfter(rest, ": "), " ("))
    }
  }
  if (program.modules.length === 0 || trees.length === 0) {
    return Err("nish --emit-checked lists no module")
  }
  const entry = program.modules[0].path
  if (!checked.startsWith(`module ${entry} (entry)`) || trees[0].text !== entry) {
    return Err("nish --emit-ast and --emit-checked do not both list the entry module first")
  }
  for (const tree of trees) {
    let listed = false
    for (const module of program.modules) {
      listed = listed || module.path === tree.text
    }
    if (!listed) {
      program.unlisted.push(tree)
    }
  }
  for (const module of program.modules) {
    proveAttach(module)
  }
  proveAttachEnums(program, trees)
  return Ok(program)
}
