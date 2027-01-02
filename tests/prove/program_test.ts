import { Suite } from "nish/testing"
import { runProcess } from "../../src/core/process"
import {
  PROVE_ENUM,
  ProveEnum,
  ProveNode,
  ProveProgram,
  proveReadProgram,
  proveReadTrees,
  proveSlice,
} from "../../src/prove/program"
import { ProveCtx, proveApply } from "../../src/prove/smt"
import { runNishDumpArgv } from "../../src/spec/run/run"

const TREE: string = "SOURCE_FILE a.ts\n  FUNCTION+export 0 9\n    IDENT 1 2 f\n    LIST 3 4\nSOURCE_FILE b.ts\n"
const CHECKED: string =
  "module a.ts (entry)\nfunction f(a: integer<0, 5>, b: i64): boolean -> @f [exported]\n  local 1:2 x: i32 (const)\nmodule b.ts\nconst K: u8 = 7 [exported]\n"

/** The error of a pair of dumps that must be refused; "" when it was read. */
const programRefusal = (ast: string, checked: string): string => {
  const r = proveReadProgram(ast, checked)
  return r.isErr() ? r.error : ""
}

/** Why the entry's first function, which takes nothing, could not be modelled; "" when it was. */
const programCall = (program: ProveProgram): string => {
  const fns = program.modules[0].fns
  if (fns.length === 0) {
    return "no function"
  }
  const r = proveApply(new ProveCtx(program, false), fns[0], [], "true")
  return r.isErr() ? r.error : ""
}

/** A tree of module `path` that declares enum `name`, each of `inits` what one member is set to. */
const programEnumTree = (path: string, name: string, inits: string[]): string => {
  let out = `SOURCE_FILE ${path}\n  ENUM+export 0 9\n    IDENT 1 2 ${name}\n    LIST 3 9\n`
  for (let i = 0; i < inits.length; i++) {
    out = `${out}      ENUM_MEMBER 4 5\n        IDENT 4 5 M${i}\n        ${inits[i]}\n`
  }
  return out
}

const programNumber = (text: string): string => `NUMBER 4 5 ${text}`

const programMinus = (text: string): string => `UNARY+prefix 4 5 -\n          NUMBER 4 5 ${text}`

/** The values of the members of an enum set to `inits`; "none" when it is not modelled. */
const programValues = (inits: string[]): string => {
  const p = proveReadProgram(programEnumTree("a.ts", "Kind", inits), "module a.ts (entry)\n").expect("the enum")
  const e = p.enumOf(`${PROVE_ENUM}Kind`)
  if (e === null) {
    return "none"
  }
  const out: string[] = []
  for (const value of e.values) {
    out.push(`${value}`)
  }
  return out.join(" ")
}

export const main = (): i32 => {
  const t = new Suite("prove/program")
  const trees = proveReadTrees(TREE).expect("the trees")
  t.eqI32("a tree per module", toI32(trees.length), 2)
  t.eqStr("a node's kind", trees[0].child(0).kind, "FUNCTION+export")
  t.eqStr("a node's text", trees[0].child(0).child(0).text, "f")
  t.eqI32("a node's offset", trees[0].child(0).child(1).start, 3)
  t.eqStr("a child that is not there", trees[0].child(0).child(9).kind, "ABSENT")
  t.ok("a line that is no node", proveReadTrees("SOURCE_FILE a.ts\n  IDENT\n").isErr())
  t.ok("a node with no parent", proveReadTrees("SOURCE_FILE a.ts\n    IDENT 1 2\n").isErr())
  t.ok("a node before any module", proveReadTrees("  IDENT 1 2\n").isErr())
  t.ok("an odd indent", proveReadTrees("SOURCE_FILE a.ts\n   IDENT 1 2\n").isErr())

  const p = proveReadProgram(TREE, CHECKED).expect("the program")
  const f = p.modules[0].fns[0]
  t.eqStr("parameters", f.params.join("|"), "a|b")
  t.eqStr("a type with a comma in it is one type", f.types.join("|"), "integer<0, 5>|i64")
  t.eqStr("the result", f.returns, "boolean")
  t.ok("exported", f.exported)
  t.ok("its tree", f.node !== null)
  t.eqStr("its locals", `${f.locals.join("|")} ${f.localTypes.join("|")}`, "x i32")
  t.eqStr(
    "a constant",
    `${p.modules[1].consts[0].name} ${p.modules[1].consts[0].type} ${p.modules[1].consts[0].value}`,
    "K u8 7",
  )
  t.ok("a symbol", p.bySymbol("f") !== null)
  t.ok("no such symbol", p.bySymbol("g") === null)
  t.eqStr("a place in a file that is not there", p.place(1, 4), "b.ts (byte 4)")

  t.ok(
    "another module's tree",
    programRefusal(TREE, "module c.ts (entry)\n").indexOf("disagree about module c.ts") >= 0,
  )
  const fewer = proveReadProgram(TREE, "module a.ts (entry)\n").expect("a module the checker lists nothing for")
  t.eqI32("is not modelled", toI32(fewer.modules.length), 1)
  t.eqI32("is kept apart", toI32(fewer.unlisted.length), 1)
  t.eqStr("by its path", fewer.unlisted[0].text, "b.ts")
  t.eqI32("nothing is kept apart when all are listed", toI32(p.unlisted.length), 0)
  t.ok(
    "the entry not first",
    programRefusal(TREE, "module a.ts\nmodule b.ts (entry)\n").indexOf("entry module first") >= 0,
  )
  t.ok(
    "the entry's tree not first",
    programRefusal("SOURCE_FILE b.ts\nSOURCE_FILE a.ts\n", CHECKED).indexOf("entry module first") >= 0,
  )
  t.ok("no module listed", programRefusal(TREE, "").indexOf("lists no module") >= 0)
  t.ok("no tree", programRefusal("", "").indexOf("lists no module") >= 0)
  t.ok(
    "two trees of a listed module",
    programRefusal(`${TREE}SOURCE_FILE b.ts\n`, CHECKED).indexOf("disagree about module b.ts") >= 0,
  )
  t.ok(
    "a module listed twice",
    programRefusal(TREE, "module a.ts (entry)\nmodule b.ts\nmodule b.ts\n").indexOf("lists module b.ts twice") >= 0,
  )

  // The trees around an unlisted one keep their own modules, in any order.
  const three = `${TREE}SOURCE_FILE c.ts\n  IMPORT 0 9 ./d\n    LIST 0 9\n      IMPORT_SPEC 0 9 I\n        IDENT 0 1 I\n  MODULE_CONST+const 0 9\n    LIST 0 9\n      VAR_DECL 0 9\n        IDENT 0 1 C\n        TYPE_REF 2 4 u8\n        NUMBER 5 6 1\n`
  const middle = proveReadProgram(three, "module a.ts (entry)\nmodule c.ts\nconst C: u8 = 1\n").expect("without b.ts")
  t.eqStr("the tree of the module after it", middle.modules[1].tree.text, "c.ts")
  t.eqStr("the unlisted one", middle.unlisted[0].text, "b.ts")
  t.ok("a listed module hides nothing", !middle.hides("C"))
  const swapped = proveReadProgram(three, "module a.ts (entry)\nmodule c.ts\nmodule b.ts\n").expect("another order")
  t.eqStr("a module takes the tree of its path", swapped.modules[1].tree.text, "c.ts")
  t.eqStr("and not of its place", swapped.modules[2].tree.text, "b.ts")
  const without = proveReadProgram(three, "module a.ts (entry)\nmodule b.ts\n").expect("without c.ts")
  t.ok("an unlisted module hides its constant", without.hides("C"))
  t.ok("not one it imports", !without.hides("I"))
  t.ok("and no other name", !without.hides("f"))

  // `K` is imported, and two modules declare one. The dump does not say which
  // module an import means, so one the checker does not list still counts.
  const reads =
    "SOURCE_FILE a.ts\n  FUNCTION+export 0 9\n    IDENT 1 2 f\n    LIST 3 4\n    TYPE_REF 5 6 u8\n    IDENT 7 8 K\n    LIST 0 0\n"
  const declares =
    "  MODULE_CONST+export+const 0 9\n    LIST 0 9\n      VAR_DECL 0 9\n        IDENT 0 1 K\n        TYPE_REF 2 4 u8\n        NUMBER 5 6 7\n"
  const listed =
    'module a.ts (entry)\nimport K from "./b" -> const K\nfunction f(): u8 -> @f [exported]\nmodule b.ts\nconst K: u8 = 7 [exported]\n'
  const alone = proveReadProgram(`${reads}SOURCE_FILE b.ts\n${declares}`, listed).expect("one K")
  t.ok("a constant one module declares is read", programCall(alone) === "")
  const beside = proveReadProgram(`${reads}SOURCE_FILE b.ts\n${declares}SOURCE_FILE c.ts\n${declares}`, listed)
  t.contains("one an unlisted module declares too is not", programCall(beside.expect("two K")), "uses `K`")

  // A function of a module the checker lists nothing for has no body to read.
  const calls =
    "SOURCE_FILE a.ts\n  FUNCTION+export 0 9\n    IDENT 1 2 f\n    LIST 3 4\n    TYPE_REF 5 6 u8\n    CALL 7 8\n      IDENT 7 8 g\n      LIST 0 0\n    LIST 0 0\nSOURCE_FILE b.ts\n"
  const reached = proveReadProgram(
    calls,
    'module a.ts (entry)\nimport g from "./b" -> function @g\nfunction f(): u8 -> @f [exported]\n',
  ).expect("a call into it")
  t.contains("a call into an unlisted module", programCall(reached), "a call of `g`")

  t.ok(
    "a function line it cannot read is refused, not left out",
    programRefusal(TREE, "module a.ts (entry)\nfunction f(a: i32)\nmodule b.ts\n").indexOf("cannot read this line") >=
      0,
  )

  const next = "EMPTY 0 0"
  const inits: string[][] = [
    [next, next, next],
    [programNumber("5"), next, programNumber("5"), next],
    [programMinus("2"), next, next],
    [programNumber("0x1F"), programNumber("0b11"), programNumber("0xfF")],
    [programNumber("2147483647")],
    [programMinus("2147483648"), next],
    [programNumber("0")],
    // Each from here on has a neighbour above that is read.
    [programNumber("2147483648")],
    [programMinus("2147483649")],
    [programNumber("2147483647"), next],
    [programNumber("0x100000000")],
    [programNumber("0x10000000000000001")],
    [programNumber("0b100000000000000000000000000000001")],
    [programNumber("010")],
    [programNumber("1_0")],
    [programNumber("1.0")],
    [programNumber("1e1")],
    [programNumber("0x")],
    [programNumber("0b2")],
    ["STRING 4 5 a"],
    [programNumber("1"), "STRING 4 5 a"],
    ["UNARY+prefix 4 5 ~\n          NUMBER 4 5 1"],
    ["IDENT 4 5 OTHER"],
    [],
  ]
  const values: string[] = ["0 1 2", "5 6 5 6", "-2 -1 0", "31 3 255", "2147483647", "-2147483648 -2147483647", "0"]
  for (let i = 0; i < inits.length; i++) {
    t.eqStr(`enum ${i}`, programValues(inits[i]), i < values.length ? values[i] : "none")
  }

  // The dumps print an enum's name and not its module, so the name has to be the only one.
  const kind = programEnumTree("a.ts", "Kind", [next])
  const takes = "module a.ts (entry)\nfunction f(a: Kind, b: i32): Kind -> @f [exported]\n  local 1:2 x: Kind (const)\n"
  const body =
    "  FUNCTION+export 0 9\n    IDENT 1 2 f\n    LIST 3 4\n    TYPE_REF 5 6 Kind\n    NUMBER 7 8 1\n    LIST 0 0\n"
  const typed = proveReadProgram(`${kind}${body}`, takes).expect("one Kind")
  const typedFn = typed.modules[0].fns[0]
  t.eqStr("a parameter's type", typedFn.types.join("|"), "enum Kind|i32")
  t.eqStr("a result's", typedFn.returns, "enum Kind")
  t.eqStr("a local's", typedFn.localTypes.join("|"), "enum Kind")
  const clashes: string[] = [
    programEnumTree("b.ts", "Kind", [programNumber("1")]),
    "SOURCE_FILE b.ts\n  CLASS 0 9\n    IDENT 1 2 Kind\n",
    "SOURCE_FILE b.ts\n  TYPE_ALIAS 0 9\n    IDENT 1 2 Kind\n",
  ]
  for (const clash of clashes) {
    for (const checked of [`${takes}module b.ts\n`, takes]) {
      const two = proveReadProgram(`${kind}${body}${clash}`, checked).expect("two Kinds")
      t.ok("a name two modules declare is no enum", two.enumOf(`${PROVE_ENUM}Kind`) === null)
      t.eqStr("and its type stays as printed", two.modules[0].fns[0].types.join("|"), "Kind|i32")
    }
  }

  const imports =
    "SOURCE_FILE b.ts\n  IMPORT 0 9\n    LIST 1 8\n      IMPORT_SPEC 1 2 Sort\n        IDENT 3 4 Kind\n      IMPORT_SPEC 5 6 Other\n        IDENT 5 6 Other\n"
  const away = proveReadProgram(`${kind}${imports}`, "module a.ts (entry)\nmodule b.ts\n").expect("an import")
  const modules: i32[] = [0, 1, 1, 1, 0, -1, 2]
  const locals: string[] = ["Kind", "Sort", "Kind", "Other", "Sort", "Kind", "Kind"]
  for (let i = 0; i < modules.length && i < locals.length; i++) {
    const e: ProveEnum | null = away.enumNamed(modules[i], locals[i])
    t.eqStr(`${locals[i]} in module ${modules[i]}`, e === null ? "none" : e.name, i < 2 ? "Kind" : "none")
  }
  t.ok("a declared name is the module's own", away.modules[0].binds("Kind"))
  t.ok("so is an imported one", away.modules[1].binds("Sort"))
  t.ok("but not what it was called where it is from", !away.modules[1].binds("Kind"))
  t.ok("a name of neither is a global", !away.modules[1].binds("panic"))

  const argv = runNishDumpArgv(".nish/bin/nish", "tests/fixtures/prove/bad.ts", "--emit-ast")
  const ran = runProcess(argv, "", 60000).expect("run nish")
  t.eqI32("nish dumps a module that may panic", ran.status, 0)
  t.ok("a real dump reads", proveReadTrees(ran.stdout).isOk())

  const starts: i32[] = [2, 0, 3, -1, 4, 0]
  const ends: i32[] = [4, 6, 3, 2, 3, 7]
  const slices: string[] = ["cd", "abcdef", "", "", "", ""]
  for (let i = 0; i < starts.length && i < ends.length; i++) {
    const node = new ProveNode("IDENT", starts[i], "")
    node.end = ends[i]
    t.eqStr(`the text from ${starts[i]} to ${ends[i]}`, proveSlice("abcdef", node), slices[i])
  }
  return t.done()
}
