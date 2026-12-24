/**
 * `spec mutate --lang`: in each language a module is mutated in a copy of its
 * repository and the language's own toolchain runs the emitted test on every
 * mutant. Each row runs dist/vector and asserts its exit status, report and
 * message.
 */

import { Suite } from "nish/testing"
import { readTextOrNull, realpathOrNull } from "../../../src/core/fs"
import { sha256Hex } from "../../../src/core/hex"
import { runProcess } from "../../../src/core/process"
import { mutatelangSupported } from "../../../src/spec/pr/mutatelang"
import { prTestCommit, prTestGit, prTestRemove, prTestRepo, prTestWrite } from "./repo"

/** The plain text of a one-section RFC 9999. */
const MUTATELANG_TEST_RFC: string = "Request for Comments: 9999\n\f\n1.  Introduction\n\n   It MUST work.\n"

/** One vector of the contract: `twiceUp(x)` is `want`. */
const mutatelangTestVector = (id: string, x: i32, want: i32): string =>
  `{"kind": "vector", "id": "${id}", "title": "t", "covers": ["R1"],
     "source": {"cite": {"section": "1"}}, "call": "twiceUp", "args": [{"int": ${x}}], "expect": {"int": ${want}}}`

/** A contract testing `twiceUp` in `module` by `vectors`. */
const mutatelangTestContract = (module: string, vectors: string[], more: string): string => `{
  "contract": "c1",
  "source": {"title": "T", "rfc": 9999, "sha256": "${sha256Hex(MUTATELANG_TEST_RFC)}"},
  "target": {"module": "${module}"},
  "requirements": [{"id": "R1", "section": "1", "level": "MUST", "quote": "It MUST work."}],
  "functions": [{"name": "twiceUp", "params": [{"name": "x", "type": "i32"}], "returns": "i32"}],
  "clauses": [${vectors.join(",\n    ")}]${more}
}
`

/** A mutant that survives when 5 is never tried. */
class MutatelangTestSurvivor {
  /** Its line and column. */
  at: string
  op: string
  /** Which of the operator's changes, as its id ends. */
  variant: string
  after: string

  constructor(at: string, op: string, variant: string, after: string) {
    this.at = at
    this.op = op
    this.variant = variant
    this.after = after
  }
}

/** A language's module, whose `twiceUp(x)` is x above 5 and `x * 2 + 1` up to it, and what mutating it reports. */
class MutatelangTestCase {
  lang: string
  ext: string
  /** The module as the change leaves it. */
  module: string
  /** What the module says for "times two", and for "times three". */
  twice: string
  thrice: string
  /** Every mutant of the reached code, its outcome before it, when the test tells each apart. */
  killed: string
  /** The note on the changed lines the contract's function does not reach. */
  outside: string
  /** The two mutants a test that never tries 5 lets through. */
  survivors: MutatelangTestSurvivor[]
  /** The line of those survivors. */
  line: i32
  /** A test that never loads the module, passing. */
  stray: string

  constructor(
    lang: string,
    ext: string,
    module: string,
    twice: string,
    thrice: string,
    killed: string,
    outside: string,
    survivors: MutatelangTestSurvivor[],
    line: i32,
    stray: string,
  ) {
    this.lang = lang
    this.ext = ext
    this.module = module
    this.twice = twice
    this.thrice = thrice
    this.killed = killed
    this.outside = outside
    this.survivors = survivors
    this.line = line
    this.stray = stray
  }
}

const MUTATELANG_TEST_TYPESCRIPT: string = `/** Not code: 1 + 2 < 3. */
/* Nor
   return 4 + 5 */

/** Not reached. */
export const spare = (x: number): number => x + 7

const splits = (s: string): number => s.split(/[/"'\`] < 1/).length

export function twiceUp(x: number): number {
  const one: number | 1 = splits("4 < 5") // 5 + 5
  return x > 5 ? x : x * 2 + one
}
`

/** Its mutants: the string, the regular expression and the comments have none, and one only to a type is stillborn. */
const MUTATELANG_TEST_TYPESCRIPT_REPORT: string = `  stillborn src/deep/m.ts:11:21 bitwise: const one: number & 1 = splits("4 < 5") // 5 + 5
  stillborn src/deep/m.ts:11:23 int: const one: number | 2 = splits("4 < 5") // 5 + 5
  stillborn src/deep/m.ts:11:23 int: const one: number | 0 = splits("4 < 5") // 5 + 5
  killed src/deep/m.ts:12:12 relational: return x >= 5 ? x : x * 2 + one
  killed src/deep/m.ts:12:14 int: return x > 6 ? x : x * 2 + one
  killed src/deep/m.ts:12:14 int: return x > 4 ? x : x * 2 + one
  killed src/deep/m.ts:12:16 ternary-false: return (x > 5) && false ? x : x * 2 + one
  killed src/deep/m.ts:12:16 ternary-true: return (x > 5) || true ? x : x * 2 + one
  killed src/deep/m.ts:12:24 arithmetic: return x > 5 ? x : x / 2 + one
  killed src/deep/m.ts:12:26 int: return x > 5 ? x : x * 3 + one
  killed src/deep/m.ts:12:26 int: return x > 5 ? x : x * 1 + one
  killed src/deep/m.ts:12:28 arithmetic: return x > 5 ? x : x * 2 - one
  killed src/deep/m.ts:12:3 return-null: return null
`

const MUTATELANG_TEST_PYTHON: string = `"""Not code: 1 + 2 < 3.
return 4 + 5"""


# Not reached: 1 < 2
def spare(x): return x + 7


def splits(s: str) -> int:
    return len(s.split(r"\\" < 1"))


def twice_up(x: "int | None") -> int:
    one: int | 1 = splits(f"4 < {x}" "6 + 7")  # 5 + 5
    if x > 5:
        return x
    return x * 2 + one
`

/** Its mutants: the docstring, the strings and the comments have none, and one only to an annotation is stillborn. */
const MUTATELANG_TEST_PYTHON_REPORT: string = `  killed src/deep/m.py:10:5 return-null: return None
  stillborn src/deep/m.py:14:14 bitwise: one: int & 1 = splits(f"4 < {x}" "6 + 7")  # 5 + 5
  stillborn src/deep/m.py:14:16 int: one: int | 2 = splits(f"4 < {x}" "6 + 7")  # 5 + 5
  stillborn src/deep/m.py:14:16 int: one: int | 0 = splits(f"4 < {x}" "6 + 7")  # 5 + 5
  killed src/deep/m.py:14:5 delete-statement: pass  # 5 + 5
  killed src/deep/m.py:15:5 if-false: if False:
  killed src/deep/m.py:15:10 relational: if x >= 5:
  killed src/deep/m.py:15:12 int: if x > 6:
  killed src/deep/m.py:15:12 int: if x > 4:
  killed src/deep/m.py:16:9 return-null: return None
  killed src/deep/m.py:17:14 arithmetic: return x // 2 + one
  killed src/deep/m.py:17:16 int: return x * 3 + one
  killed src/deep/m.py:17:16 int: return x * 1 + one
  killed src/deep/m.py:17:18 arithmetic: return x * 2 - one
  killed src/deep/m.py:17:5 return-null: return None
`

const MUTATELANG_TEST_GO: string = `// Package m is not code: 1 + 2 < 3.
package m

/* Nor
return 4 + 5 */

// Spare is not reached.
func Spare(x int32) int32 { return x + 7 }

func splits(s string, sep rune) int32 {
	return int32(len(s)) - int32(sep)
}

// TwiceUp is x above 5.
func TwiceUp(x int32) int32 {
	one := splits(\`4 < 5 \\\`, '\\'') + 33 // 5 + 5
	if x > 5 {
		return x
	}
	return x*2 + one
}
`

/** Its mutants: the raw string, the rune and the comments have none, and one that leaves a variable unused is stillborn. */
const MUTATELANG_TEST_GO_REPORT: string = `  killed src/deep/m.go:11:23 arithmetic: return int32(len(s)) + int32(sep)
  killed src/deep/m.go:11:2 return-default: return 0
  killed src/deep/m.go:16:33 arithmetic: one := splits(\`4 < 5 \\\`, '\\'') - 33 // 5 + 5
  killed src/deep/m.go:16:35 int: one := splits(\`4 < 5 \\\`, '\\'') + 34 // 5 + 5
  killed src/deep/m.go:16:35 int: one := splits(\`4 < 5 \\\`, '\\'') + 32 // 5 + 5
  killed src/deep/m.go:17:2 if-false: if (x > 5) && false {
  killed src/deep/m.go:17:7 relational: if x >= 5 {
  killed src/deep/m.go:17:9 int: if x > 6 {
  killed src/deep/m.go:17:9 int: if x > 4 {
  killed src/deep/m.go:18:3 return-default: return 0
  killed src/deep/m.go:20:10 arithmetic: return x/2 + one
  killed src/deep/m.go:20:11 int: return x*3 + one
  killed src/deep/m.go:20:11 int: return x*1 + one
  killed src/deep/m.go:20:13 arithmetic: return x*2 - one
  stillborn src/deep/m.go:20:2 return-default: return 0
`

const MUTATELANG_TEST_RUST: string = `//! Not code: 1 + 2 < 3.
/* Nor /* nested */
return 4 + 5 */

/// Not reached.
pub fn spare(x: i32) -> i32 { x + 7 }

fn splits<'a>(s: &'a str, sep: char) -> i32 {
    s.split(sep).count() as i32
}

pub fn twice_up(x: i32) -> i32 {
    let one = splits(r#"4 < "5" + 5"#, '\\''); // 5 + 5
    if x > 5 {
        return x;
    }
    x * 2 + one
}

#[cfg(test)]
mod tests {
    #[test]
    fn it() { assert!(super::twice_up(1 + 1) < 6); }
}
`

/** Its mutants: the raw string, the lifetime, the character, the nested comment and the unit tests have none. */
const MUTATELANG_TEST_RUST_REPORT: string = `  killed src/deep/m.rs:9:5 return-default: Default::default()
  killed src/deep/m.rs:14:5 if-false: if false {
  killed src/deep/m.rs:14:10 relational: if x >= 5 {
  killed src/deep/m.rs:14:12 int: if x > 6 {
  killed src/deep/m.rs:14:12 int: if x > 4 {
  killed src/deep/m.rs:15:9 return-default: return Default::default();
  killed src/deep/m.rs:17:7 arithmetic: x / 2 + one
  killed src/deep/m.rs:17:9 int: x * 3 + one
  killed src/deep/m.rs:17:9 int: x * 1 + one
  killed src/deep/m.rs:17:11 arithmetic: x * 2 - one
  killed src/deep/m.rs:17:5 return-default: Default::default()
`

/** Every language's case. */
const mutatelangTestCases = (): MutatelangTestCase[] => [
  new MutatelangTestCase(
    "typescript",
    ".ts",
    MUTATELANG_TEST_TYPESCRIPT,
    "* 2",
    "* 3",
    MUTATELANG_TEST_TYPESCRIPT_REPORT,
    "1 changed line outside the tested functions was not mutated: spare",
    [
      new MutatelangTestSurvivor("12:12", "relational", "", "return x >= 5 ? x : x * 2 + one"),
      new MutatelangTestSurvivor("12:14", "int", ":-1", "return x > 4 ? x : x * 2 + one"),
    ],
    12,
    "export {}\n",
  ),
  new MutatelangTestCase(
    "python",
    ".py",
    MUTATELANG_TEST_PYTHON,
    "* 2",
    "* 3",
    MUTATELANG_TEST_PYTHON_REPORT,
    "1 changed line outside the tested functions was not mutated: spare",
    [
      new MutatelangTestSurvivor("15:10", "relational", "", "if x >= 5:"),
      new MutatelangTestSurvivor("15:12", "int", ":-1", "if x > 4:"),
    ],
    15,
    "pass\n",
  ),
  new MutatelangTestCase(
    "go",
    ".go",
    MUTATELANG_TEST_GO,
    "x*2",
    "x*3",
    MUTATELANG_TEST_GO_REPORT,
    "1 changed line outside the tested functions was not mutated: Spare",
    [
      new MutatelangTestSurvivor("17:7", "relational", "", "if x >= 5 {"),
      new MutatelangTestSurvivor("17:9", "int", ":-1", "if x > 4 {"),
    ],
    17,
    "package main\n\nfunc main() {}\n",
  ),
  new MutatelangTestCase(
    "rust",
    ".rs",
    MUTATELANG_TEST_RUST,
    "* 2",
    "* 3",
    MUTATELANG_TEST_RUST_REPORT,
    "2 changed lines outside the tested functions were not mutated: spare, tests, it",
    [
      new MutatelangTestSurvivor("14:10", "relational", "", "if x >= 5 {"),
      new MutatelangTestSurvivor("14:12", "int", ":-1", "if x > 4 {"),
    ],
    14,
    "fn main() {}\n",
  ),
]

/** `text` with every `from` written `to`. */
const mutatelangTestSwap = (text: string, from: string, to: string): string => {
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

/** Runs `vector spec mutate --lang <lang>` on a contract in `o`: its status, output and errors, with the paths written `<d>` and `<o>`. */
const mutatelangTestRun = (vector: string, lang: string, d: string, o: string, args: string[]): string => {
  const argv = [vector, "spec", "mutate", "--base", "main", "--jobs", "4", "--lang", lang]
  argv.push("--package")
  argv.push(`acme=${d}/src`)
  for (const a of args) {
    argv.push(mutatelangTestSwap(mutatelangTestSwap(a, "<d>", d), "<o>", o))
  }
  const r = runProcess(argv, "", 100000)
  if (r.isErr()) {
    return r.error
  }
  const said = `${r.value.status} | ${r.value.stdout} | ${r.value.stderr}`
  return mutatelangTestSwap(mutatelangTestSwap(said, o, "<o>"), d, "<d>")
}

/** Runs one language's rows. */
const mutatelangTestCase = (
  t: Suite,
  vector: string,
  c: MutatelangTestCase,
  d: string,
  o: string,
): Result<boolean, string> => {
  const file = `src/deep/m${c.ext}`
  prTestWrite(d, file, "").orReturn()
  prTestWrite(d, `stray${c.ext}`, c.stray).orReturn()
  prTestCommit(d, "base").orReturn()
  prTestGit(d, ["checkout", "-q", "-b", "work"]).orReturn()
  prTestWrite(d, file, c.module).orReturn()
  prTestWrite(o, "rfc9999.txt", MUTATELANG_TEST_RFC).orReturn()
  const some = [mutatelangTestVector("V1", 0, 1), mutatelangTestVector("V2", 3, 7), mutatelangTestVector("V3", 6, 6)]
  const every = some.slice(0)
  every.push(mutatelangTestVector("V4", 5, 11))
  prTestWrite(o, "c.json", mutatelangTestContract("acme/deep/m", every, "")).orReturn()
  prTestWrite(o, "weak.json", mutatelangTestContract("acme/deep/m", some, "")).orReturn()
  const at = `{"file": "${file}", "line": ${c.line}, "reason": "5 is not said"}`
  prTestWrite(
    o,
    "allowed.json",
    mutatelangTestContract("acme/deep/m", some, `,\n  "allowSurvivors": [${at}]`),
  ).orReturn()
  const before = prTestGit(d, ["status", "--porcelain"]).orReturn()
  const head = `spec mutate ${file} against main`
  const note = `notes:\n  - ${c.outside}\n`
  t.eqStr(
    `${c.lang}: a test that tells every mutant apart passes`,
    mutatelangTestRun(vector, c.lang, d, o, ["<o>/c.json"]),
    `0 | ${head}: OK\n\n${c.killed}\n${note} | `,
  )
  let report = c.killed
  let problems = "problems:\n"
  let allowed = ""
  for (const m of c.survivors) {
    const row = `${file}:${m.at} ${m.op}: ${m.after}`
    const named = `survivor ${file}:${c.line} (${m.at}:${m.op}${m.variant})`
    report = mutatelangTestSwap(report, `  killed ${row}`, `  survived ${row}`)
    problems = `${problems}  ✗ ${named}: \`${m.after}\` passes the test: behaviour no requirement pins down\n`
    allowed = `${allowed}  - ${named} is allowed: 5 is not said\n`
  }
  t.eqStr(
    `${c.lang}: a test that never tries 5 lets the bound's mutants survive`,
    mutatelangTestRun(vector, c.lang, d, o, ["<o>/weak.json"]),
    `1 | ${head}: FAILED\n\n${report}\n${note}\n${problems} | `,
  )
  t.eqStr(
    `${c.lang}: which the contract may allow, with a reason`,
    mutatelangTestRun(vector, c.lang, d, o, ["<o>/allowed.json"]),
    `0 | ${head}: OK\n\n${report}\n${note}${allowed} | `,
  )
  // A language with no build of its own only parses the module, so its canary is the test's run.
  const does = c.lang === "typescript" || c.lang === "python" ? "passes" : "builds"
  t.eqStr(
    `${c.lang}: a test that never loads the module proves nothing`,
    mutatelangTestRun(vector, c.lang, d, o, ["<o>/c.json", "--test", `<d>/stray${c.ext}`]),
    `2 |  | vector: spec mutate: the test ${does} even with ${file} made unparseable in the copy of <d>, so it does not import that copy's module\n`,
  )
  prTestWrite(d, file, mutatelangTestSwap(c.module, c.twice, c.thrice)).orReturn()
  const broken = mutatelangTestRun(vector, c.lang, d, o, ["<o>/c.json"])
  t.ok(
    `${c.lang}: a broken module is refused, not mutated`,
    broken.startsWith(
      `1 | ${head}: FAILED\n\nproblems:\n  ✗ the test fails on the unmutated module, so it proves nothing: it exits 1: `,
    ) && broken.indexOf("[V2] t (R1)\n      expected 7, got 10\n") > 0,
  )
  prTestWrite(d, file, c.module).orReturn()
  t.eqStr(`${c.lang}: the module is as it was`, readTextOrNull(`${d}/${file}`) ?? "unreadable", c.module)
  t.eqStr(
    `${c.lang}: and nothing was left in its repository`,
    prTestGit(d, ["status", "--porcelain"]).orReturn(),
    before,
  )
  return Ok(true)
}

/** A command line refused before anything runs. */
class MutatelangTestRefusal {
  args: string[]
  want: string

  constructor(args: string[], want: string) {
    this.args = args
    this.want = want
  }
}

/** The refusals of the flags, each naming what is wrong. */
const mutatelangTestRefusals = (t: Suite, vector: string): Result<boolean, string> => {
  const placed =
    "2 |  | vector: spec mutate: --nish-root and --nish are for nish: with --lang typescript, --package places the module and its own toolchain runs the test\n"
  const rows: MutatelangTestRefusal[] = [
    new MutatelangTestRefusal(
      ["--lang", "java"],
      `2 |  | vector: spec mutate: --lang java is not supported: use ${mutatelangSupported().join(", ")}\n`,
    ),
    new MutatelangTestRefusal(["--lang", "typescript", "--nish-root", "."], placed),
    new MutatelangTestRefusal(["--lang", "typescript", "--nish", "nish"], placed),
    new MutatelangTestRefusal(
      ["--lang", "typescript"],
      "2 |  | vector: spec mutate: contracts/vector-core-hex.json: no --package <name>=<dir> says where the typescript module vector/core/hex lives\n",
    ),
  ]
  for (const row of rows) {
    const argv = [vector, "spec", "mutate", "contracts/vector-core-hex.json", "--base", "main"]
    for (const a of row.args) {
      argv.push(a)
    }
    const r = runProcess(argv, "", 100000).orReturn()
    t.eqStr(`refused: ${row.args.join(" ")}`, `${r.status} | ${r.stdout} | ${r.stderr}`, row.want)
  }
  return Ok(true)
}

/** Runs every language's rows, each in repositories of its own. */
const mutatelangTestAll = (t: Suite): Result<boolean, string> => {
  const vector = realpathOrNull("dist/vector")
  if (vector === null) {
    return Err("no dist/vector: run npm run build from the repository's top")
  }
  mutatelangTestRefusals(t, vector).orReturn()
  for (const c of mutatelangTestCases()) {
    const d = prTestRepo("mutatelang").orReturn()
    const o = prTestRepo("mutatelang-out").orReturn()
    const ran = mutatelangTestCase(t, vector, c, d, o)
    prTestRemove(d)
    prTestRemove(o)
    ran.orReturn()
  }
  return Ok(true)
}

export const main = (): i32 => {
  const t = new Suite("spec/pr mutatelang")
  const all = mutatelangTestAll(t)
  t.ok(all.isErr() ? all.error : "every case ran", all.isOk())
  return t.done()
}
