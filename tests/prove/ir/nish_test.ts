import { Suite } from "nish/testing"
import { trim } from "nish/text"
import { makeTempDir, readTextOrNull, realpathOrNull } from "../../../src/core/fs"
import { IrNish, irNishObtain, irNishRemove, irNishVersion } from "../../../src/prove/ir/nish"
import { irTextRead } from "../../../src/prove/ir/text"
import { irBodyRead } from "../../../src/prove/ir/textbody"
import { IrModule } from "../../../src/prove/ir/types"

const NISH: string = ".nish/bin/nish"
const CALLS: string = "tests/fixtures/prove-ir/nish/calls.ts"

const isIn = (why: string, part: string): boolean => why.indexOf(part) >= 0

const moduleOf = (path: string, text: string): IrModule => {
  return irTextRead(path, text).expect("the module reads")
}

const definedIn = (ir: IrNish, symbol: string): string => {
  const found = ir.defining(symbol)
  return found.isOk() ? found.value.path : found.error
}

export const main = (): i32 => {
  const t = new Suite("prove/ir/nish")

  const version = irNishVersion(NISH)
  const pinned = readTextOrNull(".nish-version")
  t.ok(
    "the version is what the compiler reports",
    version.isOk() && pinned !== null && version.value === `nish ${trim(pinned)}`,
  )
  const silent = irNishVersion("test")
  t.ok("a compiler that reports no version is refused", silent.isErr() && isIn(silent.error, "test does not say"))
  const failing = irNishVersion("false")
  t.ok("a compiler that fails is refused", failing.isErr() && isIn(failing.error, "false does not say"))
  t.ok("a compiler that is not there is refused", irNishVersion("/nowhere/nish").isErr())

  const dir = makeTempDir("vector-ir-").expect("a folder is made")
  irNishRemove(dir)
  t.ok("a folder is removed", realpathOrNull(dir) === null)

  const ir = irNishObtain(NISH, CALLS).expect("calls.ts has IR")
  t.ok("the IR says which compiler wrote it", version.isOk() && ir.version === version.value)
  t.ok("each module has its own IR", ir.modules.length === 2)
  t.ok("a function of the entry module is in its IR", definedIn(ir, "swapIn") === "calls.ll")
  t.ok("a function of an imported module is in that one's", definedIn(ir, "twice") === "lib.ll")
  t.ok("a function that is nowhere is refused", definedIn(ir, "nowhere") === "no module of the IR defines @nowhere")
  const calls = ir.defining("swapIn").expect("calls.ts defines swapIn")
  const at = calls.functionAt.get("swapIn") ?? -1
  const body = irBodyRead(calls, calls.functions[at]).expect("the body reads")
  t.ok("the IR names the parameters", body.params.join(" ") === "buf at v")

  const text = "define i32 @f() {\n  ret i32 0\n}\n"
  const a = moduleOf("a.ll", text)
  const b = moduleOf("b.ll", text)
  const declared = moduleOf("c.ll", "declare i32 @f()\n")
  t.ok(
    "two modules that define one symbol are refused",
    definedIn(new IrNish("n", [a, b]), "f") === "both a.ll and b.ll define @f",
  )
  t.ok("a module that only declares it does not define it", definedIn(new IrNish("n", [declared, b]), "f") === "b.ll")

  const refused = irNishObtain(NISH, "tests/fixtures/prove-ir/nish/refused.ts")
  t.ok(
    "a program nish refuses is refused with its message",
    refused.isErr() && isIn(refused.error, "nowhere") && isIn(refused.error, "nish refuses tests/"),
  )
  const fake: string[][] = [
    ["nothing", "nish fake wrote no IR for nothing"],
    ["other", "nish fake wrote no IR for other"],
    ["folder", "cannot read a.ll, the IR of folder"],
    ["gone", "cannot list "],
    ["bad", " (the IR nish fake wrote for bad)"],
  ]
  for (const r of fake) {
    const got = irNishObtain("tests/fixtures/prove-ir/nish/fake.sh", r[0])
    const why = got.isErr() ? got.error : "no refusal"
    t.ok(`IR the compiler did not write as asked is refused: ${r[0]}: ${why}`, isIn(why, r[1]))
  }
  // The stand-in refuses this one with the folder it was told to write to.
  const where = irNishObtain("tests/fixtures/prove-ir/nish/fake.sh", "where")
  const told = where.isErr() ? where.error.substring("nish refuses where:\n".length) : ""
  t.ok("the IR is written to a temporary folder", isIn(told, "/vector-ir-"))
  t.ok("the folder the IR was in is removed", realpathOrNull(told) === null)
  t.ok("a file that is not there is refused", irNishObtain(NISH, "tests/fixtures/prove-ir/nish/none.ts").isErr())
  return t.done()
}
