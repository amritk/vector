import { Suite } from "nish/testing"
import { runProcess } from "../../src/core/process"
import { proveReadProgram, proveReadTrees } from "../../src/prove/program"
import { runNishDumpArgv } from "../../src/spec/run/run"

const TREE: string = "SOURCE_FILE a.ts\n  FUNCTION+export 0 9\n    IDENT 1 2 f\n    LIST 3 4\nSOURCE_FILE b.ts\n"
const CHECKED: string =
  "module a.ts (entry)\nfunction f(a: integer<0, 5>, b: i64): boolean -> @f [exported]\n  local 1:2 x: i32 (const)\nmodule b.ts\nconst K: u8 = 7 [exported]\n"

/** The error of a pair of dumps that must be refused; "" when it was read. */
const programRefusal = (ast: string, checked: string): string => {
  const r = proveReadProgram(ast, checked)
  return r.isErr() ? r.error : ""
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
  t.ok("a module too few", programRefusal(TREE, "module a.ts (entry)\n").indexOf("disagree about the program") >= 0)
  t.ok(
    "the entry not first",
    programRefusal(TREE, "module a.ts\nmodule b.ts (entry)\n").indexOf("entry module first") >= 0,
  )
  t.ok(
    "a function line it cannot read is refused, not left out",
    programRefusal(TREE, "module a.ts (entry)\nfunction f(a: i32)\nmodule b.ts\n").indexOf("cannot read this line") >=
      0,
  )

  const argv = runNishDumpArgv(".nish/bin/nish", "tests/fixtures/prove/bad.ts", "--emit-ast")
  const ran = runProcess(argv, "", 60000).expect("run nish")
  t.eqI32("nish dumps a module that may panic", ran.status, 0)
  t.ok("a real dump reads", proveReadTrees(ran.stdout).isOk())
  return t.done()
}
