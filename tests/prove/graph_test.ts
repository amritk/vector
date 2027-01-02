import { Suite } from "nish/testing"
import { joinPath, makeTempDir, realpathOrNull } from "../../src/core/fs"
import { runProcess } from "../../src/core/process"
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
  graphTarget,
} from "../../src/prove/graph"
import { ProveNode, proveReadTrees } from "../../src/prove/program"
import { runNishDumpArgv } from "../../src/spec/run/run"
import { prTestRemove, prTestWrite } from "../spec/pr/repo"

const NISH: string = ".nish/bin/nish"

/** The trees of `names` in `dir`, each by its name and as the first module that loads it has it. */
const graphTrees = (dir: string, names: string[]): ProveNode[] => {
  const out: ProveNode[] = []
  const seen = new Set<string>()
  for (const entry of names) {
    const ran = runProcess(runNishDumpArgv(NISH, joinPath(dir, entry), "--emit-ast"), "", 30000).expect("nish runs")
    for (const tree of proveReadTrees(ran.stdout).expect(ran.stderr)) {
      const name = tree.text.startsWith(`${dir}/`) ? tree.text.substring(toI32(dir.length) + 1, tree.text.length) : ""
      if (names.indexOf(name) >= 0 && !seen.has(name)) {
        seen.add(name)
        const kept = new ProveNode(tree.kind, tree.start, name)
        kept.end = tree.end
        for (const child of tree.children) {
          kept.children.push(child)
        }
        out.push(kept)
      }
    }
  }
  return out
}

/** The graph of modules given as text, in a directory that is removed again. */
const graphOfTexts = (names: string[], texts: string[], isStd: boolean, loads: GraphLoad[]): Graph => {
  const made = makeTempDir("vector-graph-test-").expect("a temp directory")
  const dir = realpathOrNull(made) ?? made
  for (let i = 0; i < names.length; i++) {
    prTestWrite(dir, names[i], texts[i]).expect("the module")
  }
  const g = graphRead(dir, graphTrees(dir, names), isStd, loads)
  prTestRemove(made)
  return g.expect("the graph")
}

/** The graph of one module `a.ts`. */
const graphOfText = (text: string): Graph => graphOfTexts(["a.ts"], [text], false, [])

/** What a declaration names besides itself. */
const graphOthers = (d: GraphDecl): string => {
  const out: string[] = []
  for (const key of d.refs) {
    if (key !== d.key) {
      out.push(key)
    }
  }
  return out.join(" ")
}

const graphGet = (g: Graph, key: string): GraphDecl => {
  const d = g.find(key)
  if (d === null) {
    panic(`no ${key}`)
  }
  return d
}

/** The names of the declarations of `g` that are changed, then of those that are touched. */
const graphMarked = (g: Graph): string => {
  const changed: string[] = []
  const touched: string[] = []
  for (const d of g.decls) {
    if (d.changed) {
      changed.push(d.name)
    }
    if (d.touched) {
      touched.push(d.name)
    }
  }
  return `${changed.join(" ")} | ${touched.join(" ")}`
}

/** What a change of `a.ts` marks in the version after. */
const graphChange = (before: string, after: string): string => {
  const b = graphOfText(before)
  const a = graphOfText(after)
  graphDiff(b, a)
  return graphMarked(a)
}

const graphTestTargets = (t: Suite): void => {
  const specifiers: string[] = ["./b", "./b.ts", "../b", "nish/bytes", "nish:secret", "other"]
  const targets: string[] = ["src/b.ts", "src/b.ts", "b.ts", "std/bytes.ts", "std/secret.ts", "other.ts"]
  for (let i = 0; i < specifiers.length; i++) {
    t.eqStr(`the module "${specifiers[i]}" is`, graphTarget("src/a.ts", specifiers[i]), targets[i])
  }
}

const graphTestDecls = (t: Suite): void => {
  const g = graphOfText(
    `import { far as near } from "./b"
/** A comment. */
export const LIMIT: i32 = 5
const f = (n: i32): i32 => near(n) + LIMIT
enum Mode { Off, On }
export class Box { held: i32 = 0 }
interface Shape { side: i32 }
type Size = integer<0, 5>
`,
  )
  const said: string[] = []
  for (const d of g.decls) {
    said.push(`${d.kind} ${d.key} ${d.exported ? "exported" : "own"} [${graphOthers(d)}]`)
  }
  t.eqLines("what a module declares", said, [
    "constant a.ts#LIMIT exported []",
    "function a.ts#f own [a.ts#LIMIT b.ts#far]",
    "enum a.ts#Mode own []",
    "class a.ts#Box exported []",
    "interface a.ts#Shape own []",
    "type a.ts#Size own []",
  ])
  const types: string[] = []
  for (const d of g.decls) {
    if (graphIsType(d)) {
      types.push(d.name)
    }
  }
  t.eqStr("a class is not a type by name alone", types.join(" "), "Mode Shape Size")
  t.ok("a key nothing declares is not found", g.find("a.ts#none") === null)
  // Only the entry may have statements of its own, which nish makes its `main`, so this one is imported.
  const texts: string[] = ['import { a } from "./b"\n', "console.log(1)\nexport const a: i32 = 1\nconsole.log(a)\n"]
  const loose = graphOfTexts(["e.ts", "b.ts"], texts, false, [])
  t.eqStr("statements outside a declaration are one", loose.decls[0].key, "b.ts#top-level code")
  t.eqStr("with what each of them names", graphOthers(loose.decls[0]), "b.ts#a")
  t.ok("a module whose source is gone is refused", graphRead("/nonexistent", [loose.decls[0].node], false, []).isErr())
  t.ok("unless the compiler makes it itself", graphRead("/nonexistent", [loose.decls[0].node], true, []).isOk())
}

const graphTestChanges = (t: Suite): void => {
  const f = "const g = (n: i32): i32 => n\nexport const f = (n: i32): i32 => g(n) + 1\n"
  t.eqStr("a comment and layout change nothing", graphChange(f, `// New.\n\n${f}`), " | ")
  t.eqStr("neither does `export`", graphChange(f, `export ${f}`), " | ")
  t.eqStr(
    "a body does, and it touches its callers",
    graphChange(f, `const g = (n: i32): i32 => n + 1${f.substring(28)}`),
    "g | g f",
  )
  const say = 'const say = (): string => "one"\n'
  t.eqStr("what a string says counts", graphChange(say, 'const say = (): string => "two"\n'), "say | say")
  t.eqStr(
    "where a line ends a statement counts",
    graphChange("const f = (): void => {\n  return\n  g()\n}\n", "const f = (): void => {\n  return g()\n}\n"),
    "f | f",
  )
  t.eqStr(
    "the class behind an interface counts",
    graphChange(
      "interface A { n: i32 }\nclass B implements A { n: i32 = 1 }\nconst f = (a: A): i32 => a.n\n",
      "interface A { n: i32 }\nclass B implements A { n: i32 = 2 }\nconst f = (a: A): i32 => a.n\n",
    ),
    "B | A B f",
  )
  const b = graphOfTexts(
    ["a.ts", "b.ts"],
    ['import { x } from "./b"\nconst f = (): i32 => x()\n', "export const x = (): i32 => 1\n"],
    false,
    [],
  )
  const a = graphOfTexts(
    ["a.ts", "b.ts"],
    ['import { y as x } from "./b"\nconst f = (): i32 => x()\n', "export const x = (): i32 => 1\n"],
    false,
    [],
  )
  graphDiff(b, a)
  const loose = [
    "console.log(1)\nexport const a: i32 = 1\nconsole.log(a)\n",
    "console.log(3)\nexport const a: i32 = 1\nconsole.log(a)\n",
  ].map((text: string): Graph => graphOfTexts(["e.ts", "b.ts"], ['import { a } from "./b"\n', text], false, []))
  graphDiff(loose[0], loose[1])
  t.eqStr("so does the first of two statements", graphMarked(loose[1]), "top-level code | top-level code")
  t.eqStr("so does what an import is of", graphMarked(a), "f | f")
}

const graphTestTypes = (t: Suite): void => {
  const tail =
    "interface Held { size: Size }\nclass Box { n: Size = 1 }\nconst f = (held: Held, n: i32): i32 => n\nconst g = (b: Box): i32 => 1\nconst h = (n: i32): Size => 1\n"
  const b = graphOfText(`type Size = integer<0, 5>\n${tail}`)
  const a = graphOfText(`type Size = integer<0, 6>\n${tail}`)
  graphDiff(b, a)
  t.eqStr("a parameter's type changed through another", graphRetyped(a, b, graphGet(a, "a.ts#f")).join(" "), "Held")
  t.eqStr("a class is not re-typed by what it holds", graphRetyped(a, b, graphGet(a, "a.ts#g")).join(" "), "")
  t.eqStr("an answer's type counts", graphRetyped(a, b, graphGet(a, "a.ts#h")).join(" "), "Size")
  const use = "const f = (k: Kind): i32 => 1\nexport const g = (k: i32): i32 => 1\n"
  for (const from of ["b", "nish/b"]) {
    const was = graphOfText(`import { Kind } from "./c"\n${use}`)
    const is = graphOfText(`import { Kind } from "${from}"\n${use}`)
    graphDiff(was, is)
    t.eqStr(`its name is of another from ${from}`, graphRetyped(is, was, graphGet(is, "a.ts#f")).join(" "), "Kind")
    t.eqStr("which a function without it is not", graphRetyped(is, was, graphGet(is, "a.ts#g")).join(" "), "")
  }
  t.ok("the type itself", graphIsRetyped(a, graphGet(a, "a.ts#Size"), new Set<string>()))
  t.ok("a function is no type", !graphIsRetyped(a, graphGet(a, "a.ts#f"), new Set<string>()))
  const reached: string[] = []
  for (const d of graphReach(a, graphGet(a, "a.ts#f"))) {
    reached.push(d.name)
  }
  t.eqStr("what is reached, the nearest first", reached.join(" "), "Held Size")
  const named = graphOfText(
    "const f = (a: i32, b: u8[]): i32 => a\nconst g = (c: i32, d: u8[]): i32 => 1\nconst h = (a: i32, b: i32[]): i32 => a\nconst k = (a: i32, b: u8[]): u32 => 1\n",
  )
  const sig = graphSignature(named.decls[0].node)
  t.eqStr("a parameter's name is not in a signature", graphSignature(named.decls[1].node), sig)
  t.ok("its type is", graphSignature(named.decls[2].node) !== sig)
  t.ok("so is the answer's", graphSignature(named.decls[3].node) !== sig)
  const text = "const f = (): i32 => 1 // one\n"
  const own = graphOwn(text, graphOfText(text).decls[0].node)
  const typed = graphSignature(graphOfText("const f = <T>(a: T): i32 => 1\n").decls[0].node)
  const bound = graphSignature(graphOfText("const f = <T, U>(a: T): i32 => 1\n").decls[0].node)
  t.ok("so are its type parameters", typed !== bound)
  t.ok("a declaration is made of its tokens", own.endsWith("=>\n1"))
  const shared = "export const f = (o: Opts): i32 => o.export\n"
  const ownShared = graphOwn(shared, graphOfText(shared).decls[0].node)
  const kept = shared.substring(7)
  t.eqStr("`export` in front is not one of them", ownShared, graphOwn(kept, graphOfText(kept).decls[0].node))
  t.ok("a property of that name is", ownShared.endsWith("o\n.\nexport"))
}

/** The modules nish loads for syntax alone, each with one declaration or two. */
const graphLibrary = (): string[][] => [
  ["std/array.ts", "export const map = (n: i32): i32 => n\nexport const filter = (n: i32): i32 => n\n"],
  ["std/collections.ts", "export class Map { n: i32 = 0 }\nexport const forEachMap = (n: i32): i32 => n\n"],
  ["std/sort.ts", "export const sortWith = (n: i32): i32 => n\n"],
  ["std/math.ts", "export const tanF64 = (n: f64): f64 => n\n"],
  ["std/failure.ts", "export const failed = (n: i32): i32 => n\n"],
  ["std/temporal.ts", "export const now = (n: i32): i32 => n\n"],
  ["std/date.ts", "export const day = (n: i32): i32 => n\n"],
  ["std/json-constraints.ts", "export const held = (n: i32): i32 => n\n"],
  ["std/odd.ts", "export const odd = (n: i32): i32 => n\nconst inner = (n: i32): i32 => n\n"],
]

/** What function `f` of `std/a.ts` names, in a library that has `graphLibrary`'s modules. */
const graphLibraryRefs = (text: string, isStd: boolean, loads: GraphLoad[]): string => {
  const names: string[] = ["std/a.ts"]
  const texts: string[] = [text]
  for (const m of graphLibrary()) {
    names.push(m[0])
    texts.push(m[1])
  }
  return graphOthers(graphGet(graphOfTexts(names, texts, isStd, loads), "std/a.ts#f"))
}

const graphTestImplied = (t: Suite): void => {
  const rows: string[][] = [
    ["const f = (xs: i32[]): i32[] => xs.map(g)\n", "std/array.ts#map"],
    ["const f = (xs: i32[]): i32[] => xs.filter(g)\n", "std/array.ts#filter"],
    ["const f = (xs: i32[]): void => xs.sort(g)\n", "std/sort.ts#sortWith"],
    ["const f = (x: f64): f64 => Math.tan(x)\n", "std/math.ts#tanF64"],
    ["const f = (m: Map): i32 => 1\n", "std/collections.ts#Map"],
    ["const f = (m: i32): void => m.forEach(g)\n", "std/collections.ts#forEachMap"],
    ["const f = (e: Error): i32 => 1\n", "std/failure.ts#failed"],
    ["const f = (m: i32): string => errorText(m)\n", "std/failure.ts#failed"],
    ["const f = (m: i32): i32 => Temporal.now(m)\n", "std/temporal.ts#now"],
    ["const f = (d: Date): i32 => 1\n", "std/date.ts#day"],
    ["const f = (m: i32): i32 => constraints(m)\n", "std/json-constraints.ts#held"],
    // A name of its own, or one that only looks like a method's, is no use of the library.
    ["const Map = (n: i32): i32 => n\nconst f = (m: i32): i32 => Map(m)\n", "std/a.ts#Map"],
    ["const f = (map: i32): i32 => sortWit(map)\n", "std/array.ts#map"],
    ["const f = (tan: i32): i32 => tan\n", ""],
  ]
  for (const row of rows) {
    t.eqStr(
      `what is used with no import: ${row[0].substring(0, row[0].length - 1)}`,
      graphLibraryRefs(row[0], true, []),
      row[1],
    )
  }
  t.eqStr("only the library's own modules are read so", graphLibraryRefs(rows[0][0], false, []), "")
  const plain = "const f = (n: i32): i32 => n\n"
  const loads: GraphLoad[] = [new GraphLoad("std/a.ts", ["std/a.ts", "std/odd.ts"])]
  t.eqStr(
    "a load nothing explains is a use of all of it",
    graphLibraryRefs(plain, true, loads),
    "std/odd.ts#inner std/odd.ts#odd",
  )
  const imported = 'import { odd } from "./odd"\nconst f = (n: i32): i32 => n\nconst g = (n: i32): i32 => odd(n)\n'
  t.eqStr("one an import explains is not", graphLibraryRefs(imported, true, loads), "")
  const sorted: GraphLoad[] = [new GraphLoad("std/a.ts", ["std/sort.ts"])]
  t.eqStr(
    "nor one a method explains",
    graphLibraryRefs("const f = (n: i32): i32 => n\nconst g = (xs: i32[]): void => xs.sort(f)\n", true, sorted),
    "",
  )
}

export const main = (): i32 => {
  const t = new Suite("prove/graph")
  graphTestTargets(t)
  graphTestDecls(t)
  graphTestChanges(t)
  graphTestTypes(t)
  graphTestImplied(t)
  return t.done()
}
