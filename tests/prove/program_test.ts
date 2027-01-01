import { Suite } from "nish/testing"
import { runProcess } from "../../src/core/process"
import { ProveProgram, proveReadProgram, proveReadTrees } from "../../src/prove/program"
import { ProveCtx, proveApply, proveInputs } from "../../src/prove/smt"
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

  // An enum is known by its name alone, so only one declaration may have it.
  const member = (name: string, init: string): string =>
    `      ENUM_MEMBER 0 9\n        IDENT 0 1 ${name}\n${init === "" ? "        EMPTY 0 0\n" : init}`
  const enumOf = (name: string, members: string): string =>
    `  ENUM+export 0 9\n    IDENT 0 1 ${name}\n    LIST 0 9\n${members}`
  const literal = (text: string): string => `        NUMBER 5 6 ${text}\n`
  const minus = (text: string): string => `        UNARY+prefix 5 6 -\n          NUMBER 5 6 ${text}\n`
  const enums: string[] = [
    member("A", "") + member("B", literal("7")) + member("C", ""),
    member("A", minus("3")) + member("B", ""),
    member("A", literal("2147483647")),
    member("A", minus("2147483648")),
    member("A", literal("2147483648")),
    member("A", literal("2147483647")) + member("B", ""),
    member("A", minus("2147483649")),
    member("A", literal("0x10")),
    member("A", literal("1_0")),
    member("A", literal("1.0")),
    member("A", literal("18446744073709551617")),
    member("A", "        STRING 5 8 #1\n"),
    member("A", "        IDENT 5 6 K\n"),
    member("A", "        UNARY+prefix 5 6 ~\n          NUMBER 5 6 1\n"),
    "",
  ]
  const enumTypes: string[] = [
    "enum E{A=0,B=7,C=8}",
    "enum E{A=-3,B=-2}",
    "enum E{A=2147483647}",
    "enum E{A=-2147483648}",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
  ]
  const entry =
    "SOURCE_FILE a.ts\n  FUNCTION+export 0 9\n    IDENT 1 2 f\n    LIST 3 4\n    TYPE_REF 5 6 E\n    IDENT 7 8 e\n    LIST 0 0\n"
  const checkedEnum = "module a.ts (entry)\nfunction f(e: E): E -> @f [exported]\n  local e: E\n"
  for (let i = 0; i < enums.length && i < enumTypes.length; i++) {
    const one = proveReadProgram(entry + enumOf("E", enums[i]), checkedEnum).expect("an enum")
    t.eqStr(`the enum ${i}`, one.enumType("E"), enumTypes[i])
    const fn = one.modules[0].fns[0]
    const named = enumTypes[i] === "" ? "E" : enumTypes[i]
    t.eqStr(`its parameter, its result and its local ${i}`, `${fn.types[0]} ${fn.returns}`, `${named} ${named}`)
  }
  const e0 = enumOf("E", enums[0])
  const unlistedToo = proveReadProgram(`${entry}${e0}SOURCE_FILE b.ts\n${e0}`, checkedEnum).expect("two enums")
  t.eqStr("an enum an unlisted module declares too", unlistedToo.enumType("E"), "")
  const classToo = `${entry}${e0}SOURCE_FILE b.ts\n  CLASS 0 9\n    IDENT 0 1 E\n`
  t.eqStr("a name a class has too", proveReadProgram(classToo, checkedEnum).expect("a class").enumType("E"), "")
  const unlistedOnly = `${entry}SOURCE_FILE b.ts\n${e0}`
  t.eqStr(
    "an enum only an unlisted module declares",
    proveReadProgram(unlistedOnly, checkedEnum).expect("one enum").enumType("E"),
    enumTypes[0],
  )
  t.eqStr("no enum of the name", unlistedToo.enumType("F"), "")

  // What nish refuses itself, so that no source reaches the rule: each is
  // refused here too, and not modelled as something near it.
  const ident = (name: string): string => `      IDENT 0 1 ${name}\n`
  const bodies: string[] = [
    `    BINARY 0 9 <\n${ident("e")}${ident("e")}`,
    `    BINARY 0 9 +\n${ident("e")}${ident("e")}`,
    `    CONDITIONAL 0 9\n${ident("b")}${ident("s")}${ident("s")}`,
    `    CALL 0 9\n      MEMBER 0 9 clz32\n        IDENT 0 4 Math\n      LIST 5 6\n        IDENT 5 6 w\n`,
    `    CALL 0 9\n      MEMBER 0 9 clz32\n        IDENT 0 4 Math\n      LIST 5 6\n        IDENT 5 6 n\n        IDENT 5 6 n\n`,
    `    BLOCK 0 9\n      SWITCH 0 9\n        IDENT 0 1 b\n        LIST 0 9\n          CASE 0 9\n            TRUE 0 1\n            LIST 0 9\n`,
    `    BLOCK 0 9\n      SWITCH 0 9\n        IDENT 0 1 n\n        LIST 0 9\n          DEFAULT 0 9\n            LIST 0 9\n              VAR+const 0 9\n`,
    `    BLOCK 0 9\n      EXPR_STMT 0 9\n        CALL 0 9\n          IDENT 0 1 panic\n          LIST 0 0\n`,
    `    CALL 0 9\n      IDENT 0 1 panic\n      LIST 0 9\n        STRING 0 1 #1\n`,
  ]
  const refusals: string[] = [
    "`<` on an enum",
    "on enum E",
    "a choice between two of type string",
    "`Math.clz32` of u64",
    "`Math.clz32` of i32",
    "a switch on boolean",
    "a local declared directly in a clause",
    "a call of `panic`",
    "a call of `panic`",
  ]
  const signature = "function f(e: E, b: boolean, s: string, w: u64, n: i32): i32 -> @f [exported]\n"
  let params = ""
  for (const name of ["e", "b", "s", "w", "n"]) {
    params = `${params}      PARAM 0 1\n        IDENT 0 1 ${name}\n        TYPE_REF 0 1 T\n`
  }
  for (let i = 0; i < bodies.length && i < refusals.length; i++) {
    const tree = `SOURCE_FILE a.ts\n  FUNCTION+export 0 9\n    IDENT 0 1 f\n    LIST 0 9\n${params}    TYPE_REF 0 1 i32\n${bodies[i]}    LIST 0 0\n${e0}`
    const read = proveReadProgram(tree, `module a.ts (entry)\n${signature}`).expect(refusals[i])
    const fn = read.modules[0].fns[0]
    const ctx = new ProveCtx(read, false)
    const done = proveApply(ctx, fn, proveInputs(ctx, fn).expect("the inputs"), "true")
    t.contains(`${refusals[i]} is refused`, done.isErr() ? done.error : "", refusals[i])
  }

  const gives = proveReadProgram(
    "SOURCE_FILE a.ts\n  FUNCTION+export 0 9\n    IDENT 0 1 f\n    LIST 0 9\n    TYPE_REF 0 1 void\n    BLOCK 0 9\n      RETURN 0 9\n        NUMBER 0 1 1\n    LIST 0 0\n",
    "module a.ts (entry)\nfunction f(): void -> @f [exported]\n",
  ).expect("a void function")
  t.contains("a value a void function returns is refused", programCall(gives), "a value returned by a function of type")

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

  const argv = runNishDumpArgv(".nish/bin/nish", "tests/fixtures/prove/bad.ts", "--emit-ast")
  const ran = runProcess(argv, "", 60000).expect("run nish")
  t.eqI32("nish dumps a module that may panic", ran.status, 0)
  t.ok("a real dump reads", proveReadTrees(ran.stdout).isOk())
  return t.done()
}
