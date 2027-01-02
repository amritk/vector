/**
 * `prove/graph` — what a module declares at its top level and what each
 * declaration names, read from the trees of `nish --emit-ast`, so that
 * `vector prove --base` knows which functions a change reaches. A name counts
 * as used wherever it is written, a local of the same name included: a
 * function too many is compared, never one too few.
 */

import { joinPath, readTextOrNull, realpathOrNull } from "../core/fs"
import { gitdiffCompare } from "../spec/pr/gitdiff"
import { lexTokens } from "../spec/pr/lex"
import { proveNormalize } from "./conform"
import { ProveNode, proveSlice } from "./program"

/** The name a module's statements outside any declaration go under. */
export const GRAPH_CODE: string = "top-level code"

/** One top-level declaration of a module. */
export class GraphDecl {
  /** `path#name`, which no other declaration of its version has. */
  key: string
  /** Its module's path, from the version's directory. */
  path: string
  /** Its name. */
  name: string
  /** `function`, `constant`, `enum`, `class`, `interface`, `type` or `code`. */
  kind: string
  /** Whether its module exports it. */
  exported: boolean
  /** Its tree. */
  node: ProveNode
  /** What it is made of: its tree's shape, its tokens and the declarations it names. Comments and layout are not in it. */
  own: string = ""
  /** The keys of the declarations it names. */
  refs: string[]
  /** Whether the other version has no declaration of this key that is made of the same. */
  changed: boolean = false
  /** Whether it is changed, or reaches one that is. */
  touched: boolean = false

  /**
   * Makes a declaration that names nothing yet.
   *
   * @param path its module's path
   * @param name its name
   * @param kind what it declares
   * @param exported whether its module exports it
   * @param node its tree
   */
  constructor(path: string, name: string, kind: string, exported: boolean, node: ProveNode) {
    this.key = `${path}#${name}`
    this.path = path
    this.name = name
    this.kind = kind
    this.exported = exported
    this.node = node
    this.refs = []
  }
}

/** The declarations of one version. */
export class Graph {
  /** Every declaration, module by module. */
  decls: GraphDecl[]
  /** Where each key is in `decls`. */
  at: Map<string, i32>
  /** The key each name of a module stands for, by `path#name`; an import's is its own module's. */
  names: Map<string, string>

  /** Makes a graph with no declarations. */
  constructor() {
    this.decls = []
    this.at = new Map<string, i32>()
    this.names = new Map<string, string>()
  }

  /**
   * The declaration with a key.
   *
   * @param key `path#name`
   * @returns the declaration, or null when the version has none
   */
  find(key: string): GraphDecl | null {
    const at = this.at.get(key) ?? -1
    return at >= 0 && at < this.decls.length ? this.decls[at] : null
  }
}

/** What a tree's kind declares; "" for an import and for what is not a declaration. */
const graphKindOf = (kind: string): string => {
  const at = toI32(kind.indexOf("+"))
  const base = at < 0 ? kind : kind.substring(0, at)
  return base === "FUNCTION"
    ? "function"
    : base === "MODULE_CONST"
      ? "constant"
      : base === "ENUM"
        ? "enum"
        : base === "CLASS"
          ? "class"
          : base === "INTERFACE"
            ? "interface"
            : base === "TYPE_ALIAS"
              ? "type"
              : ""
}

/** Whether a tree's kind carries the `export` flag. */
const graphIsExported = (kind: string): boolean => `${kind}+`.indexOf("+export+") >= 0

/** A kind without its `export` flag, which says nothing about what a declaration does. */
const graphUnexported = (kind: string): string => {
  const at = toI32(kind.indexOf("+export"))
  return at < 0 ? kind : `${kind.substring(0, at)}${kind.substring(toI32(toU32(at) + 7))}`
}

/** Whether a node is a piece of text, which its tree gives a number for, the order it was met in. */
const graphIsText = (node: ProveNode): boolean => node.kind === "STRING" || node.kind === "TEMPLATE_TEXT"

/** A tree's kinds and texts, without its offsets and the numbers strings go by. */
const graphShape = (node: ProveNode, out: string[]): void => {
  out.push(`(${graphUnexported(node.kind)} ${graphIsText(node) ? "" : node.text}`)
  for (const child of node.children) {
    graphShape(child, out)
  }
  out.push(")")
}

/**
 * What a function takes and answers, without the names of its parameters.
 *
 * @param node a function's tree
 * @returns its types as written, the same for two that are called the same way
 */
export const graphSignature = (node: ProveNode): string => {
  const out: string[] = []
  for (const param of node.child(1).children) {
    out.push(`(${param.kind} ${param.text}`)
    for (let i = 1; i < param.children.length; i++) {
      graphShape(param.children[i], out)
    }
  }
  graphShape(node.child(2), out)
  graphShape(node.child(4), out)
  return out.join("\n")
}

/**
 * A tree's shape and its tokens as they are written: the tree alone leaves
 * out what a string says, the tokens alone where a line ends a statement.
 *
 * @param text the module's source
 * @param node the tree
 * @returns what it is made of, the same for two that differ only in comments, layout and `export`
 */
export const graphOwn = (text: string, node: ProveNode): string => {
  const out: string[] = []
  graphShape(node, out)
  const slice = proveSlice(text, node)
  const tokens = lexTokens(slice)
  if (tokens.isErr()) {
    out.push(slice)
    return out.join("\n")
  }
  for (const t of tokens.value) {
    if (t.start > 0 || t.text !== "export") {
      out.push(t.text)
    }
  }
  return out.join("\n")
}

/** Whether a byte can be part of a name. */
const graphIsWord = (c: i32): boolean =>
  (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95 || c === 36 || c >= 128

/** The names in `text`, each once, added to `out`. */
const graphWords = (text: string, out: Set<string>): void => {
  let start = -1
  for (let i = 0; i < text.length; i++) {
    const isWord = graphIsWord(text.charCodeAt(i))
    if (isWord && start < 0) {
      start = i
    } else if (!isWord && start >= 0) {
      out.add(text.substring(start, i))
      start = -1
    }
  }
  if (start >= 0) {
    out.add(text.substring(start))
  }
}

/** The names a tree holds: those that stand alone in `words`, and properties and methods in `members`. */
const graphCollect = (node: ProveNode, words: Set<string>, members: Set<string>): void => {
  if (!graphIsText(node)) {
    graphWords(node.text, node.kind.startsWith("MEMBER") ? members : words)
  }
  for (const child of node.children) {
    graphCollect(child, words, members)
  }
}

/**
 * The module an import names.
 *
 * @param path the importing module's path, from its version's directory
 * @param specifier what it imports from
 * @returns the imported module's path; of nish's own library, `std/` and its name
 */
export const graphTarget = (path: string, specifier: string): string => {
  const named = specifier.endsWith(".ts") ? specifier : `${specifier}.ts`
  // `nish:secret` has its source in `std/secret.ts`; `nish:unsafe`, which has none, names what no module declares.
  if (named.startsWith("nish/") || named.startsWith("nish:")) {
    return `std/${named.substring(5)}`
  }
  return named.startsWith(".") ? proveNormalize(`/${path}/../${named}`).substring(1) : named
}

/** Takes in a module's declarations and what its names stand for. */
const graphDeclare = (g: Graph, path: string, text: string, tree: ProveNode): void => {
  for (const node of tree.children) {
    if (node.kind.startsWith("IMPORT")) {
      const target = graphTarget(path, node.text)
      for (const spec of node.child(0).children) {
        const original = spec.child(0).text
        g.names.set(`${path}#${spec.text}`, `${target}#${original.length > 0 ? original : spec.text}`)
      }
      continue
    }
    const kind = graphKindOf(node.kind)
    const named = kind === "constant" ? node.child(0).child(0).child(0) : node.child(0)
    const isNamed = kind.length > 0 && named.kind === "IDENT"
    const decl = new GraphDecl(
      path,
      isNamed ? named.text : GRAPH_CODE,
      isNamed ? kind : "code",
      graphIsExported(node.kind),
      node,
    )
    decl.own = graphOwn(text, node)
    const known = g.find(decl.key)
    if (known !== null) {
      // Two statements, or a type and a value of one name: one declaration made of both.
      known.own = `${known.own}\n${decl.own}`
      const both = new ProveNode(known.node.kind, known.node.start, known.node.text)
      for (const part of known.node.children) {
        both.children.push(part)
      }
      both.end = known.node.end
      both.children.push(node)
      known.node = both
      continue
    }
    if (isNamed) {
      g.names.set(decl.key, decl.key)
    }
    g.at.set(decl.key, toI32(g.decls.length))
    g.decls.push(decl)
  }
}

/**
 * The standard library's modules nish loads for syntax alone, with no import,
 * as `xs.sort(f)` loads `std/sort.ts`. Their declarations go by the method or
 * the class that is written: `sort` is `sortWith`, and `Math.tan` `tanF64`.
 */
const graphBuiltins = (): string[] => ["std/array.ts", "std/collections.ts", "std/sort.ts", "std/math.ts"]

/** What is written for what `std/failure.ts` declares. */
const graphFailures = (): string[] => [
  "Error",
  "Failure",
  "FailureCode",
  "FailureField",
  "PublicFailure",
  "wrap",
  "wrapPublic",
  "context",
  "withContext",
  "withTime",
  "hasCode",
  "findCause",
  "errorChain",
  "errorText",
  "toLogJson",
  "toPublic",
]

/** The declarations of the modules nish loads for syntax alone. */
class GraphSyntax {
  /** Those that go by the name of a method or a class. */
  named: GraphDecl[]
  /** Those of a module that is used as a whole. */
  whole: GraphDecl[]
  failures: string[]

  constructor() {
    this.named = []
    this.whole = []
    this.failures = graphFailures()
  }
}

/** Finds the declarations of the modules nish loads for syntax alone. */
const graphSyntax = (g: Graph): GraphSyntax => {
  const out = new GraphSyntax()
  const builtins = graphBuiltins()
  const wholes: string[] = []
  for (const word of ["Temporal", "Date", "constraints", "Error"]) {
    wholes.push(graphWhole(word, out.failures))
  }
  for (const d of g.decls) {
    if (builtins.indexOf(d.path) >= 0) {
      out.named.push(d)
    } else if (wholes.indexOf(d.path) >= 0) {
      out.whole.push(d)
    }
  }
  return out
}

/** The module of the standard library all of which a word may stand for; "" when it is none. */
const graphWhole = (word: string, failures: string[]): string =>
  word === "Temporal"
    ? "std/temporal.ts"
    : word === "Date"
      ? "std/date.ts"
      : word === "constraints"
        ? "std/json-constraints.ts"
        : failures.indexOf(word) >= 0
          ? "std/failure.ts"
          : ""

/** Adds the declarations nish may take a word, or a member's name, for with no import. */
const graphImplied = (g: GraphSyntax, path: string, word: string, isMember: boolean, out: Set<string>): void => {
  for (const d of g.named) {
    if (d.path !== path && (isMember ? d.name.startsWith(word) : d.name === word)) {
      out.add(d.key)
    }
  }
  const whole = graphWhole(word, g.failures)
  for (const d of g.whole) {
    if (d.path !== path && d.path === whole) {
      out.add(d.key)
    }
  }
}

/** Finds what each declaration of a module names; `syntax` when the standard library is what is compared, else null. */
const graphRefer = (g: Graph, path: string, syntax: GraphSyntax | null): void => {
  for (const d of g.decls) {
    if (d.path !== path) {
      continue
    }
    const words = new Set<string>()
    const members = new Set<string>()
    graphCollect(d.node, words, members)
    const refs = new Set<string>()
    for (const word of words.values()) {
      const key = g.names.get(`${path}#${word}`) ?? ""
      if (key.length > 0) {
        refs.add(key)
      } else if (syntax !== null) {
        graphImplied(syntax, path, word, false, refs)
      }
    }
    if (syntax !== null) {
      for (const word of members.values()) {
        graphImplied(syntax, path, word, true, refs)
      }
    }
    for (const key of refs.values()) {
      d.refs.push(key)
    }
  }
}

/** The modules that are loaded with one, by the imports written and the references found. */
const graphReached = (edges: Map<string, string[]>, from: string): string[] => {
  const out: string[] = [from]
  const seen = new Set<string>()
  seen.add(from)
  for (let i = 0; i < out.length; i++) {
    const at = out[i]
    for (const to of edges.get(at) ?? []) {
      if (!seen.has(to)) {
        seen.add(to)
        out.push(to)
      }
    }
  }
  return out
}

/** A module nish was asked about by itself, and every module it loaded for it. */
export class GraphLoad {
  /** The module's path. */
  path: string
  /** The paths of those it loaded. */
  loaded: string[]

  /**
   * Makes the record of one module.
   *
   * @param path the module's path
   * @param loaded the paths of the modules nish loaded for it, itself included or not
   */
  constructor(path: string, loaded: string[]) {
    this.path = path
    this.loaded = loaded
  }
}

/**
 * Makes each declaration of a module name all of every module nish loads for
 * it that no import and no reference explains: what it is loaded for is not
 * known then.
 */
const graphExplain = (g: Graph, edges: Map<string, string[]>, loads: GraphLoad[]): void => {
  for (const d of g.decls) {
    const to = edges.get(d.path) ?? []
    for (const key of d.refs) {
      const on = g.find(key)
      if (on !== null && to.indexOf(on.path) < 0) {
        to.push(on.path)
      }
    }
    edges.set(d.path, to)
  }
  for (const load of loads) {
    const reached = graphReached(edges, load.path)
    const more: string[] = []
    for (const d of g.decls) {
      if (load.loaded.indexOf(d.path) >= 0 && reached.indexOf(d.path) < 0) {
        more.push(d.key)
      }
    }
    for (const d of g.decls) {
      if (d.path === load.path) {
        for (const key of more) {
          d.refs.push(key)
        }
      }
    }
  }
}

/** Has each interface reach the classes that implement it: a call through it runs one of theirs. */
const graphImplement = (g: Graph): void => {
  for (const d of g.decls) {
    if (d.kind === "class") {
      const words = new Set<string>()
      graphCollect(d.node.child(2), words, words)
      for (const word of words.values()) {
        const to = g.find(g.names.get(`${d.path}#${word}`) ?? "")
        if (to !== null && to.kind === "interface") {
          to.refs.push(d.key)
        }
      }
    }
  }
}

/**
 * Reads the declarations of one version's modules.
 *
 * @param dir the version's directory
 * @param trees a `SOURCE_FILE` node per module, its text the module's path in `dir`
 * @param isStd whether the modules are nish's own library, parts of which the language itself loads
 * @param loads what nish loads for each module of its library, asked one by one; none when it is not compared
 * @returns the graph, or `Err` when a module's source cannot be read
 */
export const graphRead = (
  dir: string,
  trees: ProveNode[],
  isStd: boolean,
  loads: GraphLoad[],
): Result<Graph, string> => {
  const g = new Graph()
  const edges = new Map<string, string[]>()
  for (const tree of trees) {
    const file = joinPath(dir, tree.text)
    if (isStd && realpathOrNull(file) === null) {
      // The compiler makes this module itself, and both versions have the same compiler.
      continue
    }
    const text = readTextOrNull(file)
    if (text === null) {
      return Err(`cannot read ${tree.text}`)
    }
    graphDeclare(g, tree.text, text, tree)
    const imported: string[] = []
    for (const node of tree.children) {
      if (node.kind.startsWith("IMPORT")) {
        imported.push(graphTarget(tree.text, node.text))
      }
    }
    edges.set(tree.text, imported)
  }
  const syntax: GraphSyntax | null = isStd ? graphSyntax(g) : null
  for (const tree of trees) {
    graphRefer(g, tree.text, syntax)
  }
  graphExplain(g, edges, loads)
  for (const d of g.decls) {
    d.refs.sort(gitdiffCompare)
    d.own = `${d.own}\n${d.refs.join("\n")}`
  }
  graphImplement(g)
  return Ok(g)
}

/**
 * Whether a declaration is a type that is nothing but what it names, which a
 * class is not.
 *
 * @param d the declaration
 * @returns whether it is an enum, an interface or an alias
 */
export const graphIsType = (d: GraphDecl): boolean => d.kind === "enum" || d.kind === "type" || d.kind === "interface"

/**
 * Whether a type, or a type it is made of, changed. A class that implements
 * an interface does not change the interface.
 *
 * @param g the version, marked by `graphDiff`
 * @param type the type
 * @param seen the types already looked at, which this adds to
 * @returns whether it means something else than in the other version
 */
export const graphIsRetyped = (g: Graph, type: GraphDecl, seen: Set<string>): boolean => {
  if (!graphIsType(type) || seen.has(type.key)) {
    return false
  }
  seen.add(type.key)
  let isRetyped = type.changed
  for (const key of type.refs) {
    const to: GraphDecl | null = isRetyped ? null : g.find(key)
    isRetyped = isRetyped || (to !== null && graphIsRetyped(g, to, seen))
  }
  return isRetyped
}

/**
 * The types a function's signature names that are not the same in both
 * versions: one that changed, or one imported from elsewhere under its name.
 *
 * @param g the version, marked by `graphDiff`
 * @param other the other version
 * @param fn the function, which both have
 * @returns their names, as the function's module writes them
 */
export const graphRetyped = (g: Graph, other: Graph, fn: GraphDecl): string[] => {
  const words = new Set<string>()
  for (const param of fn.node.child(1).children) {
    graphCollect(param.child(1), words, words)
  }
  graphCollect(fn.node.child(2), words, words)
  const out: string[] = []
  for (const word of words.values()) {
    const named = `${fn.path}#${word}`
    const key = g.names.get(named) ?? ""
    const d = g.find(key)
    if (key !== (other.names.get(named) ?? "") || (d !== null && graphIsRetyped(g, d, new Set<string>()))) {
      out.push(word)
    }
  }
  return out
}

/** Marks what one version has that the other has not, or has made of something else. */
const graphMark = (g: Graph, other: Graph): void => {
  for (const d of g.decls) {
    const twin = other.find(d.key)
    d.changed = twin === null || twin.own !== d.own
    d.touched = d.changed
  }
}

/** Marks what reaches a touched declaration, until nothing more does. */
const graphSpread = (g: Graph): void => {
  let more = true
  while (more) {
    more = false
    for (const d of g.decls) {
      for (const key of d.refs) {
        const to: GraphDecl | null = d.touched ? null : g.find(key)
        if (to !== null && to.touched) {
          d.touched = true
          more = true
        }
      }
    }
  }
}

/**
 * Marks each declaration of two versions that is changed, and each that
 * reaches one.
 *
 * @param before the version before
 * @param after the version after
 */
export const graphDiff = (before: Graph, after: Graph): void => {
  graphMark(before, after)
  graphMark(after, before)
  graphSpread(before)
  graphSpread(after)
}

/**
 * The declarations a declaration reaches, itself left out.
 *
 * @param g the version
 * @param from the declaration
 * @returns what it names, what that names, and so on, the nearest first
 */
export const graphReach = (g: Graph, from: GraphDecl): GraphDecl[] => {
  const seen = new Set<string>()
  const out: GraphDecl[] = []
  let queue: GraphDecl[] = [from]
  seen.add(from.key)
  while (queue.length > 0) {
    const next: GraphDecl[] = []
    for (const d of queue) {
      for (const key of d.refs) {
        const to: GraphDecl | null = seen.has(key) ? null : g.find(key)
        if (to !== null) {
          seen.add(key)
          next.push(to)
          out.push(to)
        }
      }
    }
    queue = next
  }
  return out
}
