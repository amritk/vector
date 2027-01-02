/**
 * `prove/compare` — `vector prove --base`: for each function a change
 * touches, whether the version before and the version after answer the same
 * and panic on the same inputs. A function that did not change itself and
 * that uses nothing but what is the same is the same too, whatever it is
 * written with; any other is proven, or said not to be.
 */

import { split, splitLines } from "nish/text"
import { diagErrorText } from "../core/diag"
import { dirname, joinPath, readTextOrNull, realpathOrNull } from "../core/fs"
import { runProcess } from "../core/process"
import { gitdiffCompare, gitdiffTop } from "../spec/pr/gitdiff"
import { runDisposeScratch, runMakeScratch, runNishDumpArgv, runWriteInside } from "../spec/run/run"
import { ProveSample, proveConform } from "./conform"
import {
  EQUIV_DIFFERS,
  EQUIV_SAME,
  EQUIV_UNKNOWN,
  EQUIV_UNSUPPORTED,
  EquivResult,
  EquivSide,
  equivCompare,
} from "./equiv"
import {
  Graph,
  GraphDecl,
  GraphLoad,
  graphDiff,
  graphIsRetyped,
  graphIsType,
  graphOwn,
  graphReach,
  graphRead,
  graphRetyped,
  graphSignature,
} from "./graph"
import { ProveFn, ProveNode, ProveProgram, proveReadProgram, proveReadTrees, proveSlice } from "./program"
import { TreesPair, TreesSide, treesDispose, treesIsCompared, treesMake, treesPaths, treesUsers } from "./trees"

/** Only the version after has it. */
export const COMPARE_ADDED: string = "ADDED"
/** Only the version before has it. */
export const COMPARE_REMOVED: string = "REMOVED"
/** It is called another way in each version. */
export const COMPARE_RETYPED: string = "RETYPED"
/** Each version has its own; only said of a declaration that is not a function. */
export const COMPARE_CHANGED: string = "CHANGED"

const COMPARE_DUMP_MS: i32 = 300000
/** The file both dumps start from. */
const COMPARE_ENTRY: string = "vector-base-entry.ts"

/** One touched function, or a changed declaration that is not one. */
export class CompareRow {
  /** Its module's path, from the repository's top. */
  module: string
  /** Its name; `Class.method` for a method. */
  name: string
  /** `function`, `method`, or what else it declares. */
  kind: string
  /** Whether either version exports it. */
  exported: boolean = false
  /** What was found; of a declaration, `ADDED`, `REMOVED` or `CHANGED`. */
  result: EquivResult
  /** Whether it is changed itself. */
  isDirect: boolean = false
  /** The changed declarations it reaches, each `path#name`. */
  through: string[]
  /** The names of its parameters in the version after. */
  params: string[]

  /**
   * Makes a row.
   *
   * @param module its module's path
   * @param name its name
   * @param kind what it is
   * @param result what was found
   */
  constructor(module: string, name: string, kind: string, result: EquivResult) {
    this.module = module
    this.name = name
    this.kind = kind
    this.result = result
    this.through = []
    this.params = []
  }
}

/** What `vector prove --base` found. */
export class CompareOutcome {
  /** The commit compared with. */
  commit: string
  /** The path of the repository the functions are listed of; "" for all of it. */
  scope: string
  /** The most bytes a `u8[]` parameter was given. */
  maxLength: i32
  /** Every touched function and method. */
  functions: CompareRow[]
  /** Every changed declaration that is not one. */
  declarations: CompareRow[]
  /** The files that could not be read, each `side: path: message`. */
  refused: string[]
  /** The changed `.ts` files that are not compared. */
  skipped: string[]
  /** How many inputs the compiled programs were run on. */
  ran: i32 = 0
  /** Where a compiled program and its model differ; "" when they agree. */
  mismatch: string = ""

  /**
   * Makes an outcome with nothing found yet.
   *
   * @param commit the commit compared with
   * @param scope the path the functions are listed of, or ""
   * @param maxLength the most bytes a `u8[]` parameter is given
   */
  constructor(commit: string, scope: string, maxLength: i32) {
    this.commit = commit
    this.scope = scope
    this.maxLength = maxLength
    this.functions = []
    this.declarations = []
    this.refused = []
    this.skipped = []
  }

  /**
   * Whether vector can say of every touched function what the change did to
   * it: that it is SAME for every input, an input it DIFFERS on, or that
   * there is no one question to ask, as of a function one version lacks.
   *
   * @returns whether it can
   */
  isDecided(): boolean {
    let all = this.refused.length === 0 && this.mismatch.length === 0
    for (const row of this.functions) {
      const verdict = row.result.verdict
      const isLone = verdict === COMPARE_ADDED || verdict === COMPARE_REMOVED || verdict === COMPARE_RETYPED
      all = all && (isLone || verdict === EQUIV_SAME || verdict === EQUIV_DIFFERS)
    }
    return all
  }

  /**
   * Whether nothing a caller can see changed: every touched function is SAME
   * for every input, and no exported declaration changed.
   *
   * @returns whether it did not
   */
  isSame(): boolean {
    let same = this.refused.length === 0 && this.mismatch.length === 0
    for (const row of this.functions) {
      same = same && row.result.verdict === EQUIV_SAME
    }
    for (const row of this.declarations) {
      same = same && !row.exported && row.kind !== "code"
    }
    return same
  }
}

/** Some modules of one version, read as one program. */
class CompareLoad {
  side: TreesSide
  paths: string[]
  program: ProveProgram
  samples: ProveSample[]
  /** The functions the samples are of. */
  keys: string[]
  /** The text added to each module of `paths`. */
  added: string[]

  constructor(side: TreesSide, paths: string[], program: ProveProgram) {
    this.side = side
    this.paths = paths
    this.program = program
    this.samples = []
    this.keys = []
    this.added = []
    for (const _ of paths) {
      this.added.push("")
    }
  }
}

/** One version as it is compared. */
class CompareVersion {
  side: TreesSide
  isStd: boolean
  trees: ProveNode[]
  graph: Graph
  loads: CompareLoad[]
  /** What nish says of a module it refuses, by path. */
  refusals: Map<string, string>
  /** The modules whose declarations are not in the graph, because nish cannot parse one or what it imports. */
  unread: string[]

  constructor(side: TreesSide, isStd: boolean) {
    this.side = side
    this.isStd = isStd
    this.trees = []
    this.graph = new Graph()
    this.loads = []
    this.refusals = new Map<string, string>()
    this.unread = []
  }

  /** The program that holds module `path`. */
  load(path: string): CompareLoad | null {
    for (const l of this.loads) {
      if (l.paths.indexOf(path) >= 0) {
        return l
      }
    }
    return null
  }
}

/** A function both versions have, found by its key, and where it stands. */
class CompareFinding {
  key: string
  result: EquivResult
  /** Whether it is SAME because all it uses is, without a proof of its own. */
  isCongruent: boolean = false
  /** Whether its samples could not be run, so that its verdict does not stand. */
  isUnrun: boolean = false

  constructor(key: string, result: EquivResult) {
    this.key = key
    this.result = result
  }
}

/** Declarations that reach one another, such as two functions that call each other or a class and what uses it. */
class CompareGroup {
  keys: string[]
  /** Whether what is said of it holds: until then nothing is known. */
  isKnown: boolean = false
  /** Whether all of them are the same, because none changed itself and all they use outside the group is the same. */
  isSame: boolean = false
  /** Whether what a panic says changed in something they use. */
  panicChanged: boolean = false

  constructor() {
    this.keys = []
  }
}

/** The groups of the touched declarations, found by Tarjan's algorithm. */
class CompareGroups {
  /** Each key's group. */
  of: Map<string, CompareGroup>
  /** The keys looked at. */
  met: Set<string>
  /** The lowest place, in the order they were looked at, that each key is known to reach. */
  low: Map<string, i32>
  /** The keys whose group is not complete. */
  stack: string[]

  constructor() {
    this.of = new Map<string, CompareGroup>()
    this.met = new Set<string>()
    this.low = new Map<string, i32>()
    this.stack = []
  }
}

/** The comparison while it goes on. */
class CompareRun {
  before: CompareVersion
  after: CompareVersion
  maxLength: i32
  /** What was found, in the order it was. */
  findings: CompareFinding[]
  /** Where each key is in `findings`. */
  at: Map<string, i32>
  /** Whether each declaration that is not a function is the same. */
  plain: Map<string, boolean>
  groups: CompareGroups

  constructor(before: CompareVersion, after: CompareVersion, maxLength: i32) {
    this.before = before
    this.after = after
    this.maxLength = maxLength
    this.findings = []
    this.at = new Map<string, i32>()
    this.plain = new Map<string, boolean>()
    this.groups = new CompareGroups()
  }

  finding(key: string): CompareFinding | null {
    const at = this.at.get(key) ?? -1
    return at >= 0 && at < this.findings.length ? this.findings[at] : null
  }
}

/** A message with the side's directory taken out of its paths. */
const compareClean = (text: string, side: TreesSide): string => split(text, `${side.dir}/`).join("")

/** What a module of a version is imported as from the version's directory. */
const compareSpecifier = (path: string, isStd: boolean): string => {
  const stem = path.substring(0, path.length - 3)
  return isStd && stem.startsWith("std/") ? `nish/${stem.substring(4)}` : `./${stem}`
}

/** Writes the file that imports `name<i>` from each module, or the same name from all. */
const compareWriteEntry = (v: CompareVersion, paths: string[], names: string[]): Result<string, string> => {
  const lines: string[] = []
  for (let i = 0; i < paths.length && i < names.length; i++) {
    lines.push(`import { ${names[i]} as vectorBase${i} } from "${compareSpecifier(paths[i], v.isStd)}"`)
  }
  const text = `${lines.join("\n")}\n\nexport const main = (): void => {}\n`
  runWriteInside(v.side.dir, [COMPARE_ENTRY], [text], "the copy", "its entry").orReturn()
  return Ok(joinPath(v.side.dir, COMPARE_ENTRY))
}

/** One of the compiler's dumps, through a file: it can be longer than a child's output may be. */
const compareDump = (v: CompareVersion, file: string, flag: string): Result<string, string> => {
  const out = joinPath(v.side.dir, "vector-base-dump.txt")
  const argv: string[] = ["sh", "-c", 'out=$1; shift; exec "$@" > "$out"', "sh", out]
  for (const a of runNishDumpArgv(v.side.nish, file, flag)) {
    argv.push(a)
  }
  const ran = runProcess(argv, "", COMPARE_DUMP_MS).orReturn()
  if (ran.timedOut || ran.status !== 0) {
    return Err(ran.timedOut ? "it took too long" : compareClean(ran.stderr, v.side))
  }
  return Ok(readTextOrNull(out) ?? "")
}

/** Takes in the trees of a dump that are not there yet, by their path in the version. */
const compareKeepTrees = (v: CompareVersion, dump: string): Result<boolean, string> => {
  const inside = `${v.side.dir}/`
  for (const tree of proveReadTrees(dump).orReturn()) {
    const isInside = tree.text.startsWith(inside)
    const path = isInside ? tree.text.substring(inside.length) : tree.text
    let isKnown = path === COMPARE_ENTRY || (!isInside && !v.isStd)
    for (const t of v.trees) {
      isKnown = isKnown || t.text === path
    }
    if (!isKnown) {
      const kept = new ProveNode(tree.kind, tree.start, path)
      kept.end = tree.end
      for (const child of tree.children) {
        kept.children.push(child)
      }
      v.trees.push(kept)
    }
  }
  return Ok(true)
}

/** The first line of a compiler's message. */
const compareFirst = (text: string): string => {
  for (const line of split(text, "\n")) {
    if (line.length > 0) {
      return line
    }
  }
  return "nish gives no reason"
}

/** The first or second half of a list. */
const compareHalf = (paths: string[], isSecond: boolean): string[] => {
  const out: string[] = []
  for (let i = 0; i < paths.length; i++) {
    if (i >= paths.length / 2 === isSecond) {
      out.push(paths[i])
    }
  }
  return out
}

/** Reads the trees of `paths` and of all they import; halves the list to find a file nish cannot parse. */
const compareReadTrees = (v: CompareVersion, paths: string[]): Result<boolean, string> => {
  if (paths.length === 0) {
    return Ok(true)
  }
  const names: string[] = []
  for (const _ of paths) {
    names.push("vectorBaseNone")
  }
  const dump = compareDump(v, compareWriteEntry(v, paths, names).orReturn(), "--emit-ast")
  if (dump.isOk()) {
    return compareKeepTrees(v, dump.value)
  }
  if (paths.length > 1) {
    compareReadTrees(v, compareHalf(paths, false)).orReturn()
    return compareReadTrees(v, compareHalf(paths, true))
  }
  const path = paths.length > 0 ? paths[0] : ""
  // Some modules can only be read as the program's first.
  const alone = compareDump(v, joinPath(v.side.dir, path), "--emit-ast")
  if (alone.isOk()) {
    return compareKeepTrees(v, alone.value)
  }
  v.unread.push(path)
  v.refusals.set(path, `nish refuses it: ${compareFirst(alone.error)}`)
  return Ok(true)
}

/** Reads what `v` has of the modules the other version's trees hold: one no longer imported is still there. */
const compareReadTwins = (v: CompareVersion, other: CompareVersion): Result<boolean, string> => {
  const known = new Set<string>()
  for (const t of v.trees) {
    known.add(t.text)
  }
  for (const path of v.unread) {
    known.add(path)
  }
  const size = known.size
  const paths: string[] = []
  for (const t of other.trees) {
    if (!known.has(t.text) && realpathOrNull(joinPath(v.side.dir, t.text)) !== null) {
      paths.push(t.text)
    }
  }
  compareReadTrees(v, paths).orReturn()
  for (const t of v.trees) {
    known.add(t.text)
  }
  return Ok(known.size > size)
}

/** Which modules nish loads for each of the standard library's, asked one by one; none outside it. */
const compareLoads = (v: CompareVersion): Result<GraphLoad[], string> => {
  const loads: GraphLoad[] = []
  if (!v.isStd) {
    return Ok(loads)
  }
  const script =
    'nish=$1; shift; for m in "$@"; do echo "MODULE $m"; "$nish" "$m" --emit-ast 2>&1 | grep "^SOURCE_FILE "; done; true'
  const argv: string[] = ["sh", "-c", script, "sh", v.side.nish]
  const inside = `${v.side.dir}/`
  for (const t of v.trees) {
    argv.push(`${inside}${t.text}`)
  }
  const ran = runProcess(argv, "", COMPARE_DUMP_MS).orReturn()
  if (ran.timedOut) {
    return Err("nish took too long to say which modules it loads")
  }
  for (const line of splitLines(ran.stdout)) {
    const isModule = line.startsWith("MODULE ")
    const from = line.indexOf(" ")
    const named = from < 0 ? "" : line.substring(toI32(toU32(toI32(from)) + 1))
    const path = named.startsWith(inside) ? named.substring(inside.length) : named
    if (isModule) {
      loads.push(new GraphLoad(path, []))
    } else if (loads.length > 0) {
      loads[loads.length - 1].loaded.push(path)
    }
  }
  return Ok(loads)
}

/** A module's own text, with the `export` of a `main` blanked: only a program's first module may export one. */
const compareImportable = (v: CompareVersion, path: string): Result<string, string> => {
  const text = readTextOrNull(joinPath(v.side.dir, path))
  if (text === null) {
    return Err(`cannot read ${path}`)
  }
  const main = v.graph.find(`${path}#main`)
  if (main === null || !main.exported || !proveSlice(text, main.node).startsWith("export")) {
    return Ok(text)
  }
  const at = main.node.start
  return Ok(`${text.substring(0, at)}      ${text.substring(toI32(toU32(at) + 6))}`)
}

/** The name `vectorBaseLoad<i>` module `path` is given to be imported by. */
const compareLoadName = (v: CompareVersion, path: string): string => {
  for (let i = 0; i < v.trees.length; i++) {
    if (v.trees[i].text === path) {
      return `vectorBaseLoad${i}`
    }
  }
  return "vectorBaseLoad"
}

/** Reads modules as one program, and when nish refuses them together, in halves. */
const compareLoad = (v: CompareVersion, paths: string[], maxLength: i32): Result<boolean, string> => {
  if (paths.length === 0) {
    return Ok(true)
  }
  const names: string[] = []
  for (const path of paths) {
    names.push(compareLoadName(v, path))
  }
  const entry = compareWriteEntry(v, paths, names).orReturn()
  const checked = compareDump(v, entry, "--emit-checked")
  if (checked.isOk()) {
    const ast = compareDump(v, entry, "--emit-ast").orReturn()
    const read = proveReadProgram(ast, checked.value)
    if (read.isOk()) {
      const program = read.value
      const nish = v.side.nish
      program.install = v.isStd ? v.side.dir : dirname(dirname(realpathOrNull(nish) ?? nish))
      program.maxLength = maxLength
      v.loads.push(new CompareLoad(v.side, paths, program))
      return Ok(true)
    }
    if (paths.length === 1) {
      v.refusals.set(paths[0], compareClean(read.error, v.side))
      return Ok(true)
    }
  } else if (paths.length === 1) {
    v.refusals.set(paths[0], `nish refuses it: ${compareFirst(checked.error)}`)
    return Ok(true)
  }
  compareLoad(v, compareHalf(paths, false), maxLength).orReturn()
  return compareLoad(v, compareHalf(paths, true), maxLength)
}

/** Whether a declaration is a touched function of a module that is compared. */
const compareIsAsked = (d: GraphDecl, isStd: boolean): boolean =>
  d.kind === "function" && d.touched && treesIsCompared(d.path, isStd)

/** Loads the modules of one version that hold a touched function in either. */
const compareLoadAll = (v: CompareVersion, other: CompareVersion, maxLength: i32): Result<boolean, string> => {
  const wanted = new Set<string>()
  for (const g of [v.graph, other.graph]) {
    for (const d of g.decls) {
      if (compareIsAsked(d, v.isStd)) {
        wanted.add(d.path)
      }
    }
  }
  const paths: string[] = []
  for (const tree of v.trees) {
    if (wanted.has(tree.text)) {
      const text = compareImportable(v, tree.text).orReturn()
      const loaded = `${text}\nexport const ${compareLoadName(v, tree.text)} = (): void => {}\n`
      runWriteInside(v.side.dir, [tree.text], [loaded], "the copy", "a module").orReturn()
      paths.push(tree.text)
    }
  }
  return compareLoad(v, paths, maxLength)
}

/** A function in the program that holds it. */
const compareFind = (l: CompareLoad, path: string, name: string): ProveFn | null => {
  for (const m of l.program.modules) {
    if (m.path === path || m.path === joinPath(l.side.dir, path)) {
      return m.fn(name)
    }
  }
  return null
}

/** A function's types as its module writes them: `(u8[], i32) => i32`. */
const compareTypes = (v: CompareVersion, d: GraphDecl): string => {
  const text = readTextOrNull(joinPath(v.side.dir, d.path)) ?? ""
  const types: string[] = []
  for (const param of d.node.child(1).children) {
    types.push(proveSlice(text, param.child(1)))
  }
  return `(${types.join(", ")}) => ${proveSlice(text, d.node.child(2))}`
}

/** What is said when a function is not called the same way in both versions; null when it is. */
const compareRetyped = (run: CompareRun, b: GraphDecl, a: GraphDecl): EquivResult | null => {
  if (graphSignature(b.node) !== graphSignature(a.node)) {
    const was = compareTypes(run.before, b)
    const is = compareTypes(run.after, a)
    return new EquivResult(COMPARE_RETYPED, `it was ${was} and is ${is}`)
  }
  const g = run.before.graph
  const h = run.after.graph
  for (const changed of [graphRetyped(g, h, b), graphRetyped(h, g, a)]) {
    if (changed.length > 0) {
      return new EquivResult(COMPARE_RETYPED, `its type ${changed[0]} changed`)
    }
  }
  return b.exported && !a.exported ? new EquivResult(COMPARE_RETYPED, "it is no longer exported") : null
}

/** Adds the exported function a sample calls `fn` through, and the samples. */
const compareAddSamples = (l: CompareLoad, d: GraphDecl, side: EquivSide, k: i32): void => {
  const text = readTextOrNull(joinPath(l.side.dir, d.path)) ?? ""
  const params: string[] = []
  const names: string[] = []
  for (const param of d.node.child(1).children) {
    const name = `a${names.length}`
    params.push(`${name}: ${proveSlice(text, param.child(1))}`)
    names.push(name)
  }
  const call = `${d.name}(${names.join(", ")})`
  const body = side.fn.returns === "void" ? call : `return ${call}`
  const called = `vectorBaseRun${k}`
  const wrapper = `export const ${called} = (${params.join(", ")}): ${proveSlice(text, d.node.child(2))} => {\n  ${body}\n}\n`
  const at = toI32(l.paths.indexOf(d.path))
  if (at >= 0 && at < l.added.length) {
    l.added[at] = `${l.added[at]}${wrapper}`
  }
  const stem = d.path.substring(0, d.path.length - 3)
  const isStd = l.program.install === l.side.dir
  for (const s of side.samples) {
    s.called = called
    s.from = isStd ? `nish/${stem.substring(4)}` : joinPath(l.side.dir, stem)
    l.samples.push(s)
  }
  l.keys.push(d.key)
}

/** Proves two versions of a function the same, or says what stands in the way. */
const compareProve = (run: CompareRun, b: GraphDecl, a: GraphDecl): Result<EquivResult, string> => {
  const lb = run.before.load(b.path)
  const la = run.after.load(a.path)
  const fb: ProveFn | null = lb === null ? null : compareFind(lb, b.path, b.name)
  const fa: ProveFn | null = la === null ? null : compareFind(la, a.path, a.name)
  if (lb === null || la === null || fb === null || fa === null) {
    return Ok(new EquivResult(EQUIV_UNSUPPORTED, `nish does not list ${b.name} in both versions`))
  }
  const before = new EquivSide("before", lb.program, fb)
  const after = new EquivSide("after", la.program, fa)
  before.dir = lb.side.dir
  after.dir = la.side.dir
  const r = equivCompare(before, after).orReturn()
  const k = toI32(run.findings.length)
  if (before.samples.length > 0) {
    compareAddSamples(lb, b, before, k)
  }
  if (after.samples.length > 0) {
    compareAddSamples(la, a, after, k)
  }
  return Ok(r)
}

/** What nish said of a module it refuses in either version; "" when it refuses neither. */
const compareRefusal = (run: CompareRun, path: string): string => {
  for (const v of [run.before, run.after]) {
    const why = v.refusals.get(path) ?? ""
    if (why.length > 0) {
      return `${v.side.name}: ${why}`
    }
  }
  return ""
}

/** What a declaration reaches in one step, in either version. */
const compareRefs = (run: CompareRun, key: string): string[] => {
  const out: string[] = []
  for (const g of [run.before.graph, run.after.graph]) {
    const d = g.find(key)
    if (d !== null) {
      for (const to of d.refs) {
        if (out.indexOf(to) < 0) {
          out.push(to)
        }
      }
    }
  }
  return out
}

/** Whether either version's declaration is touched. */
const compareIsTouched = (run: CompareRun, key: string): boolean => {
  const b = run.before.graph.find(key)
  const a = run.after.graph.find(key)
  return (b !== null && b.touched) || (a !== null && a.touched)
}

/** Puts a declaration, and all it reaches, in their groups. */
const compareGroup = (run: CompareRun, key: string): void => {
  const gs = run.groups
  const at = toI32(gs.met.size)
  let low = at
  gs.met.add(key)
  gs.low.set(key, at)
  gs.stack.push(key)
  for (const to of compareRefs(run, key)) {
    if (!compareIsTouched(run, to) || gs.of.has(to)) {
      continue
    }
    if (!gs.met.has(to)) {
      compareGroup(run, to)
    }
    const reached = gs.low.get(to) ?? low
    low = reached < low ? reached : low
  }
  gs.low.set(key, low)
  if (low === at) {
    const group = new CompareGroup()
    let more = true
    while (more && gs.stack.length > 0) {
      const top = gs.stack.length - 1
      const member = top >= 0 && top < gs.stack.length ? gs.stack[top] : key
      gs.stack.pop()
      group.keys.push(member)
      gs.of.set(member, group)
      more = member !== key
    }
  }
}

/** Whether a declaration did not change itself, and nish reads it in both versions. */
const compareIsKept = (run: CompareRun, key: string): boolean => {
  const b = run.before.graph.find(key)
  const a = run.after.graph.find(key)
  return (
    b !== null &&
    a !== null &&
    b.kind === a.kind &&
    !b.changed &&
    !a.changed &&
    compareRefusal(run, a.path).length === 0
  )
}

/** Whether what a panic says changed in a declaration, or in something it uses. */
const comparePanics = (run: CompareRun, key: string): boolean => {
  const f = run.finding(key)
  if (f !== null) {
    return f.result.panicChanged
  }
  const group = run.groups.of.get(key)
  return group !== undefined && group.panicChanged
}

/**
 * The group of a touched declaration, and whether it is the same in both
 * versions with no proof of its own. It is when none of the group changed
 * itself and all they reach outside it is the same: the calls they make of
 * one another are then the same by induction on the calls made.
 */
const compareRests = (run: CompareRun, key: string): Result<CompareGroup, string> => {
  if (!run.groups.of.has(key)) {
    compareGroup(run, key)
  }
  const group = run.groups.of.get(key) ?? new CompareGroup()
  if (group.isKnown) {
    return Ok(group)
  }
  group.isKnown = true
  let same = group.keys.length > 0
  for (const member of group.keys) {
    same = same && compareIsKept(run, member)
  }
  for (const member of group.keys) {
    for (const to of compareRefs(run, member)) {
      if (same && group.keys.indexOf(to) < 0) {
        same = compareSettle(run, to).orReturn()
        group.panicChanged = group.panicChanged || comparePanics(run, to)
      }
    }
  }
  group.isSame = same
  return Ok(group)
}

/** Finds out about one function both versions have. */
const compareFunction = (run: CompareRun, b: GraphDecl, a: GraphDecl): Result<boolean, string> => {
  const refusal = compareRefusal(run, b.path)
  const retyped = compareRetyped(run, b, a)
  const found = new CompareFinding(b.key, new EquivResult(EQUIV_UNSUPPORTED, refusal))
  if (retyped !== null) {
    found.result = retyped
  } else if (refusal.length > 0) {
    // Nothing more can be said of a module nish refuses.
  } else {
    const group = compareRests(run, b.key).orReturn()
    found.isCongruent = group.isSame
    found.result = group.isSame ? new EquivResult(EQUIV_SAME, "") : compareProve(run, b, a).orReturn()
    found.result.panicChanged = found.result.panicChanged || (group.isSame && group.panicChanged)
  }
  run.at.set(b.key, toI32(run.findings.length))
  const same = found.result.verdict === EQUIV_SAME
  run.findings.push(found)
  return Ok(same)
}

/** Whether a declaration is the same in both versions for every input, as far as can be told. */
const compareSettle = (run: CompareRun, key: string): Result<boolean, string> => {
  const b = run.before.graph.find(key)
  const a = run.after.graph.find(key)
  if (b === null || a === null) {
    // A name neither declares is the compiler's own; of any other module, it is not known what it stands for.
    return Ok(b === null && a === null && key.startsWith("std/"))
  }
  if (!b.touched && !a.touched) {
    return Ok(true)
  }
  if (b.kind === "function" && a.kind === "function") {
    if (run.at.has(key)) {
      const f = run.finding(key)
      return Ok(f !== null && f.result.verdict === EQUIV_SAME)
    }
    return compareFunction(run, b, a)
  }
  const known = run.plain.get(key)
  if (known !== undefined) {
    return Ok(known)
  }
  const group = compareRests(run, key).orReturn()
  run.plain.set(key, group.isSame)
  return Ok(group.isSame)
}

/** Runs the samples of each load; the first answer that is not its model's ends it. */
const compareRunAll = (run: CompareRun, out: CompareOutcome): Result<boolean, string> => {
  for (const v of [run.before, run.after]) {
    for (const l of v.loads) {
      if (l.samples.length === 0) {
        continue
      }
      for (let i = 0; i < l.paths.length && i < l.added.length; i++) {
        const path = l.paths[i]
        const added = l.added[i]
        const text = readTextOrNull(joinPath(v.side.dir, path)) ?? ""
        runWriteInside(v.side.dir, [path], [`${text}${added}`], "the copy", "a module").orReturn()
      }
      const ran = proveConform(l.program, v.side.nish, l.samples)
      if (ran.isErr()) {
        for (const key of l.keys) {
          const f = run.finding(key)
          if (f !== null) {
            f.result = new EquivResult(EQUIV_UNKNOWN, `${v.side.name}: ${compareClean(ran.error, v.side)}`)
            f.isUnrun = true
          }
        }
        continue
      }
      if (ran.value.length > 0) {
        out.mismatch = `${v.side.name}: ${ran.value}`
        return Ok(true)
      }
      out.ran = toI32(toU32(out.ran) + toU32(l.samples.length))
    }
  }
  return Ok(true)
}

/** A function whose samples could not be run, that what rests on `key` rests on; null when there is none. */
const compareUnrun = (run: CompareRun, key: string): GraphDecl | null => {
  const seen = new Set<string>()
  const queue: string[] = [key]
  seen.add(key)
  for (let i = 0; i < queue.length; i++) {
    const at = queue[i]
    for (const to of compareRefs(run, at)) {
      const on = run.finding(to)
      if (on !== null && on.isUnrun) {
        return run.after.graph.find(to)
      }
      if (!seen.has(to) && compareIsTouched(run, to)) {
        seen.add(to)
        queue.push(to)
      }
    }
  }
  return null
}

/** Takes back what was said of a declaration because of a function whose samples could not be run. */
const compareDemote = (run: CompareRun): void => {
  let isAny = false
  for (const f of run.findings) {
    isAny = isAny || f.isUnrun
  }
  if (!isAny) {
    return
  }
  for (const f of run.findings) {
    const on: GraphDecl | null = f.isCongruent ? compareUnrun(run, f.key) : null
    if (on !== null) {
      f.result = new EquivResult(EQUIV_UNKNOWN, `it rests on ${on.name} in ${on.path}, which is UNKNOWN`)
    }
  }
  for (const d of run.after.graph.decls) {
    if ((run.plain.get(d.key) ?? false) && compareUnrun(run, d.key) !== null) {
      run.plain.set(d.key, false)
    }
  }
}

/** Whether a path is in the part of the repository that is listed. */
const compareInScope = (path: string, scope: string): boolean =>
  scope.length === 0 || path === scope || path.startsWith(`${scope}/`)

/** Adds the changed declarations one version's reaches. */
const compareAddReached = (row: CompareRow, g: Graph, from: GraphDecl | null): void => {
  if (from === null) {
    return
  }
  for (const d of graphReach(g, from)) {
    if (d.changed && row.through.indexOf(d.key) < 0) {
      row.through.push(d.key)
    }
  }
}

/** Says which changed declarations a row's own reaches, in either version. */
const compareReaches = (run: CompareRun, row: CompareRow, b: GraphDecl | null, a: GraphDecl | null): void => {
  row.exported = (b !== null && b.exported) || (a !== null && a.exported)
  row.isDirect = (b !== null && b.changed) || (a !== null && a.changed)
  compareAddReached(row, run.after.graph, a)
  compareAddReached(row, run.before.graph, b)
}

/** The row of a declaration only one version has, or seems to when nish cannot read the other's module; null when both have it. */
const compareLone = (run: CompareRun, b: GraphDecl | null, a: GraphDecl | null): EquivResult | null => {
  const d: GraphDecl | null = b === null ? a : a === null ? b : null
  if (d === null) {
    return null
  }
  const lacks = b === null ? run.before : run.after
  return lacks.unread.indexOf(d.path) >= 0
    ? new EquivResult(EQUIV_UNSUPPORTED, `${lacks.side.name}: ${lacks.refusals.get(d.path) ?? ""}`)
    : new EquivResult(b === null ? COMPARE_ADDED : COMPARE_REMOVED, "")
}

/** Lists one function. */
const compareListFunction = (
  run: CompareRun,
  out: CompareOutcome,
  b: GraphDecl | null,
  a: GraphDecl | null,
): Result<boolean, string> => {
  const d = a ?? b
  if (d === null) {
    return Ok(true)
  }
  let result = compareLone(run, b, a)
  if (result === null && b !== null && a !== null) {
    if (b.kind !== a.kind) {
      result = new EquivResult(COMPARE_RETYPED, `it was a ${b.kind} and is a ${a.kind}`)
    } else {
      if (!run.at.has(a.key)) {
        compareFunction(run, b, a).orReturn()
      }
      const f = run.finding(a.key)
      result = f === null ? null : f.result
    }
  }
  const row = new CompareRow(d.path, d.name, "function", result ?? new EquivResult(EQUIV_UNKNOWN, ""))
  compareReaches(run, row, b, a)
  if (d.kind === "function") {
    for (const param of d.node.child(1).children) {
      row.params.push(param.child(0).text)
    }
  }
  out.functions.push(row)
  return Ok(true)
}

/** The methods of a class, and its constructor. */
const compareMethods = (d: GraphDecl | null): ProveNode[] => {
  const out: ProveNode[] = []
  if (d !== null && d.kind === "class") {
    for (const list of d.node.children) {
      for (const member of list.children) {
        if (list.kind === "LIST" && member.child(1).kind === "LIST") {
          out.push(member)
        }
      }
    }
  }
  return out
}

/** A class's method by name. */
const compareMethod = (methods: ProveNode[], name: string): ProveNode | null => {
  for (const m of methods) {
    if (m.child(0).text === name) {
      return m
    }
  }
  return null
}

/** Lists the methods of a touched class: vector has no model of one, so only what rests on nothing changed is SAME. */
const compareListMethods = (
  run: CompareRun,
  out: CompareOutcome,
  b: GraphDecl | null,
  a: GraphDecl | null,
): Result<boolean, string> => {
  const d = a ?? b
  if (d === null) {
    return Ok(true)
  }
  const was = compareMethods(b)
  const is = compareMethods(a)
  const wasText = readTextOrNull(joinPath(run.before.side.dir, d.path)) ?? ""
  const isText = readTextOrNull(joinPath(run.after.side.dir, d.path)) ?? ""
  const same = b !== null && a !== null && compareSettle(run, d.key).orReturn()
  const names: string[] = []
  for (const list of [is, was]) {
    for (const m of list) {
      if (names.indexOf(m.child(0).text) < 0) {
        names.push(m.child(0).text)
      }
    }
  }
  const lone = compareLone(run, b, a)
  for (const name of names) {
    const mb = compareMethod(was, name)
    const ma = compareMethod(is, name)
    const result =
      lone !== null
        ? lone
        : mb === null
          ? new EquivResult(COMPARE_ADDED, "")
          : ma === null
            ? new EquivResult(COMPARE_REMOVED, "")
            : same
              ? new EquivResult(EQUIV_SAME, "")
              : new EquivResult(EQUIV_UNSUPPORTED, "it is a method, which vector cannot model yet")
    const row = new CompareRow(d.path, `${d.name}.${name}`, "method", result)
    compareReaches(run, row, b, a)
    row.isDirect = mb === null || ma === null || graphOwn(wasText, mb) !== graphOwn(isText, ma)
    for (const param of (ma ?? mb ?? d.node).child(1).children) {
      row.params.push(param.child(0).text)
    }
    out.functions.push(row)
  }
  return Ok(true)
}

/** Lists a declaration that is not a function, when a caller can see that it changed. */
const compareListPlain = (
  run: CompareRun,
  out: CompareOutcome,
  b: GraphDecl | null,
  a: GraphDecl | null,
): Result<boolean, string> => {
  const d = a ?? b
  if (d === null) {
    return Ok(true)
  }
  const isDropped = b !== null && a !== null && b.exported && !a.exported
  const isSame = b !== null && a !== null && !isDropped && compareSettle(run, d.key).orReturn()
  if (isSame || (!d.changed && !d.exported && !isDropped)) {
    return Ok(true)
  }
  if (d.kind === "class" && !d.changed && !isDropped) {
    // A field starts as a literal, so what it reaches is in its methods, each a row of its own.
    return Ok(true)
  }
  const g = a === null ? run.before.graph : run.after.graph
  if (graphIsType(d) && !isDropped && !graphIsRetyped(g, d, new Set<string>())) {
    // It reaches a class that changed, and says the same of one as before.
    return Ok(true)
  }
  const lone = compareLone(run, b, a)
  const changed = new EquivResult(COMPARE_CHANGED, isDropped ? "it is no longer exported" : "")
  const row = new CompareRow(d.path, d.name, d.kind, lone ?? changed)
  compareReaches(run, row, b, a)
  out.declarations.push(row)
  return Ok(true)
}

/** Lists a touched declaration. */
const compareListOne = (
  run: CompareRun,
  out: CompareOutcome,
  b: GraphDecl | null,
  a: GraphDecl | null,
): Result<boolean, string> => {
  const isFunction = (b !== null && b.kind === "function") || (a !== null && a.kind === "function")
  if (isFunction) {
    return compareListFunction(run, out, b, a)
  }
  compareListPlain(run, out, b, a).orReturn()
  return compareListMethods(run, out, b, a)
}

/** Whether a declaration is to be looked at: touched in either version, or no longer exported. */
const compareIsListed = (b: GraphDecl | null, a: GraphDecl | null): boolean =>
  (b !== null && b.touched) || (a !== null && a.touched) || (b !== null && a !== null && b.exported && !a.exported)

/** Lists every touched declaration, module by module; a module's removed ones come last. */
const compareList = (run: CompareRun, out: CompareOutcome): Result<boolean, string> => {
  const paths: string[] = []
  for (const g of [run.before.graph, run.after.graph]) {
    for (const d of g.decls) {
      const isListed = treesIsCompared(d.path, run.after.isStd) && compareInScope(d.path, out.scope)
      if (isListed && paths.indexOf(d.path) < 0) {
        paths.push(d.path)
      }
    }
  }
  paths.sort(gitdiffCompare)
  for (const path of paths) {
    for (const a of run.after.graph.decls) {
      const b: GraphDecl | null = a.path === path ? run.before.graph.find(a.key) : null
      if (a.path === path && compareIsListed(b, a)) {
        compareListOne(run, out, b, a).orReturn()
      }
    }
    for (const b of run.before.graph.decls) {
      if (b.path === path && run.after.graph.find(b.key) === null) {
        compareListOne(run, out, b, null).orReturn()
      }
    }
  }
  return Ok(true)
}

/** Compares both versions of a repository. */
const compareTrees = (pair: TreesPair, scope: string, maxLength: i32): Result<CompareOutcome, string> => {
  const out = new CompareOutcome(pair.commit, scope, maxLength)
  for (const path of pair.skipped) {
    if (compareInScope(path, scope)) {
      out.skipped.push(path)
    }
  }
  for (const path of pair.linked) {
    if (compareInScope(path, scope)) {
      out.refused.push(`after: ${path}: it is a symlink, which vector does not follow`)
    }
  }
  const before = new CompareVersion(pair.before, pair.isStd)
  const after = new CompareVersion(pair.after, pair.isStd)
  const paths = treesPaths(pair).orReturn()
  let isHeld = scope.length === 0
  for (const path of paths) {
    isHeld = isHeld || compareInScope(path, scope)
  }
  if (!isHeld) {
    return Err(
      `${scope} holds no file that is compared: a .ts module that is not a test${pair.isStd ? ", under std/" : ""}`,
    )
  }
  for (const v of [before, after]) {
    compareReadTrees(v, treesUsers(pair, v.side, paths)).orReturn()
  }
  let isMore = true
  while (isMore) {
    const more = compareReadTwins(before, after).orReturn()
    isMore = compareReadTwins(after, before).orReturn() || more
  }
  for (const v of [before, after]) {
    for (const path of v.unread) {
      if (compareInScope(path, scope)) {
        out.refused.push(`${v.side.name}: ${path}: ${v.refusals.get(path) ?? ""}`)
      }
    }
    v.graph = graphRead(v.side.dir, v.trees, v.isStd, compareLoads(v).orReturn()).orReturn()
  }
  graphDiff(before.graph, after.graph)
  compareLoadAll(before, after, maxLength).orReturn()
  compareLoadAll(after, before, maxLength).orReturn()
  const run = new CompareRun(before, after, maxLength)
  // The rows hold the verdicts as they are once every compiled program has run.
  const first = new CompareOutcome(pair.commit, scope, maxLength)
  compareList(run, first).orReturn()
  compareRunAll(run, out).orReturn()
  compareDemote(run)
  compareList(run, out).orReturn()
  return Ok(out)
}

/**
 * Compares the work tree with the commit it forked from: every function a
 * change touches, directly or through what it uses.
 *
 * @param at a directory in the repository
 * @param base the ref to compare with
 * @param scope the path, from the repository's top, whose functions are listed; "" for all
 * @param nish the compiler, unless `nishRoot` names one
 * @param nishRoot a nish checkout, whose `std/` and last release are used, or ""
 * @param maxLength the most bytes a `u8[]` parameter is given
 * @returns what was found, or `Err` when a tool cannot run or nish can read nothing
 */
export const compareVersions = (
  at: string,
  base: string,
  scope: string,
  nish: string,
  nishRoot: string,
  maxLength: i32,
): Result<CompareOutcome, string> => {
  const top = gitdiffTop(at).orReturn()
  const root = nishRoot.length > 0 ? (realpathOrNull(nishRoot) ?? "") : ""
  if (nishRoot.length > 0 && root !== (realpathOrNull(top) ?? top)) {
    const none: string[] = []
    const s = runMakeScratch(nishRoot, none, none).orReturn()
    const out = compareWith(at, base, scope, s.nish, "", maxLength)
    compareWarn(diagErrorText(runDisposeScratch(s)))
    return out
  }
  return compareWith(at, base, scope, nish, nishRoot, maxLength)
}

/** Says what could not be removed afterwards. */
const compareWarn = (left: string | null): void => {
  if (left !== null) {
    console.error(`vector: warning: prove: ${left}`)
  }
}

/** Compares with the compiler settled, and removes both versions afterwards. */
const compareWith = (
  at: string,
  base: string,
  scope: string,
  nish: string,
  nishRoot: string,
  maxLength: i32,
): Result<CompareOutcome, string> => {
  if (nishRoot.length === 0) {
    // Else a compiler that is not there would read as one that refuses every module.
    runProcess([nish, "--version"], "", COMPARE_DUMP_MS).orReturn()
  }
  const pair = treesMake(at, base, nish, nishRoot).orReturn()
  const out = compareTrees(pair, scope, maxLength)
  compareWarn(treesDispose(pair))
  return out
}
