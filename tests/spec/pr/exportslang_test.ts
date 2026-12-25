/**
 * `spec exports --lang`: in each language a changed module is judged on its
 * contract. Each row runs dist/vector on a git repository and asserts its exit
 * status, report and message.
 */

import { Suite } from "nish/testing"
import { realpathOrNull } from "../../../src/core/fs"
import { sha256Hex } from "../../../src/core/hex"
import { runProcess } from "../../../src/core/process"
import { emitParsePackages } from "../../../src/spec/emit/packages"
import { exportsCheckIn } from "../../../src/spec/pr/exports"
import { prTestCommit, prTestGit, prTestRemove, prTestRepo, prTestWrite } from "./repo"

/** The plain text of a one-section RFC 9999. */
const EXPORTSLANG_TEST_RFC: string = "Request for Comments: 9999\n\f\n1.  Introduction\n\n   It MUST work.\n"

/** A contract testing `twiceUp` in `module`, with `scoped` as its outOfScope entries. */
const exportslangTestContract = (id: string, module: string, scoped: string): string => `{
  "contract": "${id}",
  "source": {"title": "T", "rfc": 9999, "sha256": "${sha256Hex(EXPORTSLANG_TEST_RFC)}"},
  "target": {"module": "${module}"},
  "requirements": [{"id": "R1", "section": "1", "level": "MUST", "quote": "It MUST work."}],
  "functions": [{"name": "twiceUp", "params": [{"name": "x", "type": "i32"}], "returns": "i32"}],
  "outOfScope": [${scoped}],
  "clauses": [{"kind": "vector", "id": "V1", "title": "t", "covers": ["R1"],
    "source": {"cite": {"section": "1"}}, "call": "twiceUp", "args": [{"int": 1}], "expect": {"int": 2}}]
}`

/** A language's module at the fork point, and as changes leave it. */
class ExportslangTestCase {
  lang: string
  ext: string
  /** `twiceUp` alone. */
  base: string
  /** The same, with only comments, private names and test code added. */
  quiet: string
  /** `twiceUp` changed and an export `spareOne` added, beside code in strings. */
  added: string
  /** The two functions as the language spells them. */
  twice: string
  spare: string
  /** `base` with a statement that exports what the reader cannot name, and the report of it. */
  unnamed: string
  why: string
  /** A module it cannot read, and why. */
  torn: string
  tornWhy: string

  constructor(
    lang: string,
    ext: string,
    base: string,
    quiet: string,
    added: string,
    twice: string,
    spare: string,
    unnamed: string,
    why: string,
    torn: string,
    tornWhy: string,
  ) {
    this.lang = lang
    this.ext = ext
    this.base = base
    this.quiet = quiet
    this.added = added
    this.twice = twice
    this.spare = spare
    this.unnamed = unnamed
    this.why = why
    this.torn = torn
    this.tornWhy = tornWhy
  }
}

const EXPORTSLANG_TEST_TS: string = "export function twiceUp(x: number): number {\n  return x + x\n}\n"
const EXPORTSLANG_TEST_PY: string = "def twice_up(x: int) -> int:\n    return x + x\n"
const EXPORTSLANG_TEST_GO: string = "package m\n\nfunc TwiceUp(x int32) int32 {\n\treturn x + x\n}\n"
const EXPORTSLANG_TEST_RS: string = "pub fn twice_up(x: i32) -> i32 {\n    x + x\n}\n"

const exportslangTestCases = (): ExportslangTestCase[] => [
  new ExportslangTestCase(
    "typescript",
    ".ts",
    EXPORTSLANG_TEST_TS,
    `/* export const a = 1 */\nconst hidden = /export const b = "/\n${EXPORTSLANG_TEST_TS}`,
    "const text = `\nexport const no = 1\n`\nexport function twiceUp(x: number): number {\n  return 2 * x\n}\nexport const spareOne = 1\n",
    "twiceUp",
    "spareOne",
    `${EXPORTSLANG_TEST_TS}export * from "./other"\n`,
    'line 4: an export it cannot name: export * from "./other"',
    "export const a = `\n",
    "line 1: a module it cannot read: line 1: a template literal that never closes",
  ),
  new ExportslangTestCase(
    "python",
    ".py",
    EXPORTSLANG_TEST_PY,
    `# def a(): pass\nimport os\n_hidden = "def b(): pass"\n${EXPORTSLANG_TEST_PY}\nif __name__ == "__main__":\n    result = twice_up(1)\n`,
    'def twice_up(x: int) -> int:\n    """\ndef no(): pass\n    """\n    return 2 * x\n\n\ndef spare_one():\n    inner = 1\n',
    "twice_up",
    "spare_one",
    `${EXPORTSLANG_TEST_PY}from other import *\n`,
    "line 3: a re-export from another module it cannot resolve",
    'a = """\n',
    "line 1: a module it cannot read: line 1: a string that never closes",
  ),
  new ExportslangTestCase(
    "go",
    ".go",
    EXPORTSLANG_TEST_GO,
    "package m\n\n// func A() {}\nfunc hidden() {}\n\nfunc TwiceUp(x int32) int32 {\n\treturn x + x\n}\n",
    "package m\n\nvar text = `\nfunc No() {}\n`\n\nfunc TwiceUp(x int32) int32 {\n\treturn 2 * x\n}\n\nfunc SpareOne() {}\n",
    "TwiceUp",
    "SpareOne",
    `${EXPORTSLANG_TEST_GO}func (o Other) Do() {}\n`,
    "line 6: a method of Other, which another file declares",
    "package m\nvar a = `\n",
    "line 1: a module it cannot read: line 2: a string that never closes",
  ),
  new ExportslangTestCase(
    "rust",
    ".rs",
    EXPORTSLANG_TEST_RS,
    `/* pub fn a() {} */\npub(crate) fn hidden<'a>(x: &'a str) {}\n${EXPORTSLANG_TEST_RS}\n#[cfg(test)]\nmod tests {\n    pub fn b() {}\n}\n`,
    'const TEXT: &str = r#"\npub fn no() {}\n"#;\npub fn twice_up(x: i32) -> i32 {\n    2 * x\n}\npub fn spare_one() {}\n',
    "twice_up",
    "spare_one",
    `${EXPORTSLANG_TEST_RS}pub use other::*;\n`,
    "line 4: a re-export from another module it cannot resolve",
    'const A: &str = "\n',
    "line 1: a module it cannot read: line 1: a string that never closes",
  ),
]

/** `text` with every `from` written `to`. */
const exportslangTestSwap = (text: string, from: string, to: string): string => {
  let out = ""
  let rest = text
  let at = rest.indexOf(from)
  while (at >= 0) {
    out = `${out}${rest.substring(0, at)}${to}`
    rest = rest.substring(at + from.length, rest.length)
    at = rest.indexOf(from)
  }
  return `${out}${rest}`
}

/** Runs `vector spec exports` with `<d>` and `<o>` in `args` written as the directories: its status, output and errors. */
const exportslangTestRun = (vector: string, d: string, o: string, args: string[]): string => {
  const argv = [vector, "spec", "exports", "--base", "main"]
  for (const a of args) {
    argv.push(exportslangTestSwap(exportslangTestSwap(a, "<d>", d), "<o>", o))
  }
  const r = runProcess(argv, "", 100000)
  if (r.isErr()) {
    return r.error
  }
  const said = `${r.value.status} | ${r.value.stdout} | ${r.value.stderr}`
  return exportslangTestSwap(exportslangTestSwap(said, o, "<o>"), d, "<d>")
}

/** The arguments that judge `contracts` in `lang`. */
const exportslangTestArgs = (lang: string, contracts: string[]): string[] => {
  const out = ["--lang", lang, "--package", "acme=<d>/src"]
  for (const c of contracts) {
    out.push(c)
  }
  return out
}

/** Runs one language's rows. */
const exportslangTestCase = (
  t: Suite,
  vector: string,
  c: ExportslangTestCase,
  d: string,
  o: string,
): Result<boolean, string> => {
  const file = `src/deep/m${c.ext}`
  prTestWrite(d, file, c.base).orReturn()
  prTestCommit(d, "base").orReturn()
  prTestGit(d, ["checkout", "-q", "-b", "work"]).orReturn()
  prTestWrite(o, "rfc9999.txt", EXPORTSLANG_TEST_RFC).orReturn()
  prTestWrite(o, "c.json", exportslangTestContract("c1", "acme/deep/m", "")).orReturn()
  const entry = (name: string): string => `{"name": "${name}", "reason": "a helper"}`
  prTestWrite(o, "camel.json", exportslangTestContract("c1", "acme/deep/m", entry("spareOne"))).orReturn()
  prTestWrite(o, "own.json", exportslangTestContract("c2", "acme/deep/m", entry(c.spare))).orReturn()
  const head = `spec exports of ${file} against main`

  prTestWrite(d, file, c.quiet).orReturn()
  t.eqStr(
    `${c.lang}: comments, private names and test code are no exports`,
    exportslangTestRun(vector, d, o, exportslangTestArgs(c.lang, ["<o>/c.json"])),
    `0 | ${head}: OK\n | `,
  )

  prTestWrite(d, file, c.added).orReturn()
  const items = `  changed ${c.twice} (tested)\n  added ${c.spare}\n`
  t.eqStr(
    `${c.lang}: an export no contract covers is refused`,
    exportslangTestRun(vector, d, o, exportslangTestArgs(c.lang, ["<o>/c.json"])),
    `1 | ${head}: FAILED\n\n${items}\nproblems:\n  ✗ export ${c.spare} is added, but the contract neither tests it nor lists it in outOfScope with a reason\n | `,
  )
  const scoped = `0 | ${head}: OK\n\n${items}\nnotes:\n  - export ${c.spare} is added, out of scope: a helper\n | `
  t.eqStr(
    `${c.lang}: unless it is out of scope, named as the contract names a function`,
    exportslangTestRun(vector, d, o, exportslangTestArgs(c.lang, ["<o>/camel.json"])),
    scoped,
  )
  t.eqStr(
    `${c.lang}: or as the module does, in either of its contracts`,
    exportslangTestRun(vector, d, o, exportslangTestArgs(c.lang, ["<o>/c.json", "<o>/own.json"])),
    scoped,
  )
  const pairs = emitParsePackages([`acme=${d}/src`], c.lang).orReturn()
  const checked = exportsCheckIn([`${o}/c.json`], c.lang, pairs, "main").orReturn()
  t.eqI32(`${c.lang}: exportsCheckIn answers the same`, toI32(checked.problems.length), 1)

  prTestWrite(d, file, c.unnamed).orReturn()
  const unnamed = exportslangTestRun(vector, d, o, exportslangTestArgs(c.lang, ["<o>/c.json"]))
  const unnamedSaid =
    unnamed.startsWith(`1 | ${head}: FAILED\n\n  unnamed `) &&
    unnamed.indexOf(`  ✗ ${c.why}: give it a declaration`) > 0
  t.ok(`${c.lang}: an export it cannot name is refused${unnamedSaid ? "" : `: ${unnamed}`}`, unnamedSaid)

  prTestWrite(d, file, c.torn).orReturn()
  const torn = exportslangTestRun(vector, d, o, exportslangTestArgs(c.lang, ["<o>/c.json"]))
  const tornSaid =
    torn.startsWith(`1 | ${head}: FAILED\n\n  unnamed `) &&
    torn.indexOf(`\nproblems:\n  ✗ ${c.tornWhy}: give it a declaration`) > 0 &&
    torn.indexOf("deleted") < 0
  t.ok(
    `${c.lang}: a module it cannot read is refused, and nothing else said of it${tornSaid ? "" : `: ${torn}`}`,
    tornSaid,
  )

  prTestGit(d, ["rm", "-q", "-f", file]).orReturn()
  t.eqStr(
    `${c.lang}: a tested export goes with its file`,
    exportslangTestRun(vector, d, o, exportslangTestArgs(c.lang, ["<o>/c.json"])),
    `1 | ${head}: FAILED\n\n  deleted ${c.twice} (tested)\n\nproblems:\n  ✗ export ${c.twice} is deleted, but the contract tests it: its test can no longer build\n | `,
  )
  return Ok(true)
}

/** A command line and what it answers, where <d> has no module. */
class ExportslangTestRefusal {
  args: string[]
  want: string

  constructor(args: string[], want: string) {
    this.args = args
    this.want = want
  }
}

const exportslangTestRefusals = (t: Suite, vector: string, d: string, o: string): Result<boolean, string> => {
  prTestWrite(d, "README", "r").orReturn()
  prTestCommit(d, "base").orReturn()
  prTestWrite(o, "rfc9999.txt", EXPORTSLANG_TEST_RFC).orReturn()
  prTestWrite(o, "c.json", exportslangTestContract("c1", "acme/m", "")).orReturn()
  const at = "acme=<d>/src"
  const usage = (why: string): string => `2 |  | vector: spec exports: ${why}\n`
  const rows: ExportslangTestRefusal[] = [
    new ExportslangTestRefusal(
      ["--lang", "java", "--package", at, "<o>/c.json"],
      usage("--lang java is not supported: use nish, typescript, python, go, rust"),
    ),
    new ExportslangTestRefusal(
      ["--lang", "go", "--nish-root", "<d>", "--package", at, "<o>/c.json"],
      usage("--nish-root is for nish: with --lang go, --package places the module"),
    ),
    new ExportslangTestRefusal(
      ["--nish-root", "<d>", "--package", at, "<o>/c.json"],
      usage(
        "--package places a module of --lang typescript, python, go or rust; a nish/ module is found by --nish-root",
      ),
    ),
    new ExportslangTestRefusal(
      ["--lang", "nish", "<o>/c.json"],
      usage("--nish-root <dir> is required: the nish checkout holding the module"),
    ),
    new ExportslangTestRefusal(
      ["--lang", "rust", "<o>/c.json"],
      usage("<o>/c.json: no --package <name>=<dir> says where the rust module acme/m lives"),
    ),
    new ExportslangTestRefusal(
      ["--lang", "python", "--package", "acme", "<o>/c.json"],
      usage("--package acme: expected <name>=<dir>"),
    ),
    new ExportslangTestRefusal(
      ["--lang", "python", "--package", at, "<o>/c.json"],
      "1 | spec exports of src/m.py against main: FAILED\n\nproblems:\n  ✗ src/m.py exists neither at the fork point nor now: does --package place acme/m there?\n | ",
    ),
  ]
  for (const r of rows) {
    t.eqStr(`refused: ${r.args.join(" ")}`, exportslangTestRun(vector, d, o, r.args), r.want)
  }
  return Ok(true)
}

/** A class a sequence builds is tested in Nish alone, so another language's change to it is refused. */
const exportslangTestClass = (t: Suite, vector: string, d: string, o: string): Result<boolean, string> => {
  const enc = (size: string): string => `export class Enc {\n  size(): number {\n    return ${size}\n  }\n}\n`
  prTestWrite(d, "src/m.ts", enc("1")).orReturn()
  prTestCommit(d, "base").orReturn()
  prTestWrite(d, "src/m.ts", enc("2")).orReturn()
  prTestWrite(o, "rfc9999.txt", EXPORTSLANG_TEST_RFC).orReturn()
  const contract = `{
  "contract": "c1",
  "source": {"title": "T", "rfc": 9999, "sha256": "${sha256Hex(EXPORTSLANG_TEST_RFC)}"},
  "target": {"module": "acme/m"},
  "requirements": [{"id": "R1", "section": "1", "level": "MUST", "quote": "It MUST work."}],
  "functions": [],
  "classes": [{"name": "Enc", "params": [], "methods": [{"name": "size", "params": [], "returns": "i32"}]}],
  "clauses": [{"kind": "sequence", "id": "S1", "title": "t", "covers": ["R1"], "call": "Enc", "args": [], "steps": [
    {"id": "S1-A", "title": "a", "source": {"cite": {"section": "1"}}, "call": "size", "args": [], "expect": {"int": 1}}]}]
}`
  prTestWrite(o, "c.json", contract).orReturn()
  t.eqStr(
    "typescript: a class only the Nish test builds is not tested",
    exportslangTestRun(vector, d, o, exportslangTestArgs("typescript", ["<o>/c.json"])),
    "1 | spec exports of src/m.ts against main: FAILED\n\n  changed Enc\n\nproblems:\n  ✗ export Enc is changed, but the contract neither tests it nor lists it in outOfScope with a reason\n | ",
  )
  return Ok(true)
}

const exportslangTestAll = (t: Suite): Result<boolean, string> => {
  const vector = realpathOrNull("dist/vector")
  if (vector === null) {
    return Err("dist/vector is not built")
  }
  for (const c of exportslangTestCases()) {
    const d = prTestRepo("vector-exportslang-").orReturn()
    const o = prTestRepo("vector-exportslang-out-").orReturn()
    const ran = exportslangTestCase(t, vector, c, d, o)
    prTestRemove(d)
    prTestRemove(o)
    ran.orReturn()
  }
  const d = prTestRepo("vector-exportslang-").orReturn()
  const o = prTestRepo("vector-exportslang-out-").orReturn()
  const ran = exportslangTestRefusals(t, vector, d, o)
  prTestRemove(d)
  prTestRemove(o)
  ran.orReturn()
  const cd = prTestRepo("vector-exportslang-").orReturn()
  const co = prTestRepo("vector-exportslang-out-").orReturn()
  const classRan = exportslangTestClass(t, vector, cd, co)
  prTestRemove(cd)
  prTestRemove(co)
  classRan.orReturn()
  return Ok(true)
}

export const main = (): i32 => {
  const t = new Suite("spec/pr exportslang")
  const all = exportslangTestAll(t)
  t.ok(all.isErr() ? all.error : "every case ran", all.isOk())
  return t.done()
}
