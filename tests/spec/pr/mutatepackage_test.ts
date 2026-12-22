/**
 * `spec mutate --package`: a module of your own is mutated in a copy of the
 * repository it lives in, against the real compiler in .nish/. Each row runs
 * dist/vector and asserts its exit status, report and message.
 */

import { Suite } from "nish/testing"
import { readTextOrNull, realpathOrNull } from "../../../src/core/fs"
import { sha256Hex } from "../../../src/core/hex"
import { runProcess } from "../../../src/core/process"
import { prTestCommit, prTestGit, prTestRemove, prTestRepo, prTestWrite } from "./repo"

/** The plain text of a one-section RFC 9999. */
const MUTATEPACKAGE_TEST_RFC: string =
  "Request for Comments: 9999\n\f\n1.  Introduction\n\n   It MUST work, iterated 3 times.\n"

/** The module as the change leaves it: line 5 is what every row mutates. */
const MUTATEPACKAGE_TEST_MODULE: string = `import { dep } from "dep"
import { seven } from "./seven"

/** 7. */
export const k = (): i32 => seven() + 1

/** Capped. */
export const f = (x: i32): i32 => dep(x)
`

/** A contract testing `k()` is 8 and `f` is `g`, with `target`, `g`'s module and any more members. */
const mutatepackageTestContract = (target: string, helper: string, more: string): string => `{
  "contract": "c1",
  "source": {"title": "T", "rfc": 9999, "sha256": "${sha256Hex(MUTATEPACKAGE_TEST_RFC)}"},
  "target": {"module": "${target}"},
  "requirements": [{"id": "R1", "section": "1", "level": "MUST", "quote": "It MUST work, iterated 3 times."}],
  "functions": [
    {"name": "k", "params": [], "returns": "i32"},
    {"name": "f", "params": [{"name": "x", "type": "i32"}], "returns": "i32"},
    {"name": "g", "params": [{"name": "x", "type": "i32"}], "returns": "i32", "module": "${helper}"}
  ],
  "clauses": [
    {"kind": "vector", "id": "V1", "title": "t", "covers": ["R1"],
     "source": {"cite": {"section": "1"}}, "call": "k", "args": [], "expect": {"int": 8}},
    {"kind": "property", "id": "P1", "title": "t", "covers": ["R1"],
     "forall": [{"name": "x", "type": "i32", "min": 0, "max": 9}],
     "assert": {"op": "==", "args": [{"call": "f", "args": [{"var": "x"}]}, {"call": "g", "args": [{"var": "x"}]}]}}
  ]${more}
}
`

/** A hand-written test that `<name>()` from `from` is 8. */
const mutatepackageTestProgram = (name: string, from: string): string => `import { Suite } from "nish/testing"
import { ${name} } from "${from}"

export const main = (): i32 => {
  const t = new Suite("own")
  t.eqI64("8", toI64(${name}()), 8)
  return t.done()
}
`

/** The repository, its change and the contracts, under `d`; a second repository in `o`. */
const mutatepackageTestReady = (d: string, o: string): Result<boolean, string> => {
  prTestWrite(d, ".gitignore", "node_modules/\nignored/\n").orReturn()
  prTestWrite(d, "gone.txt", "deleted by the change, not yet committed\n").orReturn()
  prTestWrite(d, "src/m.ts", "").orReturn()
  // A package beside the module, where dep is at the repository's top.
  prTestWrite(d, "src/g.ts", 'import { near } from "near"\n\nexport const g = (x: i32): i32 => near(x)\n').orReturn()
  prTestWrite(
    d,
    "src/node_modules/near/package.json",
    '{"name": "near", "exports": {".": {"nish": "./i.ts"}}}',
  ).orReturn()
  prTestWrite(d, "src/node_modules/near/i.ts", "export const near = (x: i32): i32 => x\n").orReturn()
  // The shorter package's module of the same path: mutating it would be the wrong file.
  prTestWrite(d, "short/deep/m.ts", "export const k = (): i32 => 0\n").orReturn()
  prTestWrite(d, "node_modules/dep/package.json", '{"name": "dep", "exports": {".": {"nish": "./i.ts"}}}').orReturn()
  prTestWrite(d, "node_modules/dep/i.ts", "export const dep = (x: i32): i32 => x\n").orReturn()
  prTestWrite(d, "tests/own.ts", mutatepackageTestProgram("k", "../src/m")).orReturn()
  prTestWrite(d, "tests/other.ts", mutatepackageTestProgram("eight", "./eight")).orReturn()
  prTestWrite(d, "tests/eight.ts", "export const eight = (): i32 => 8\n").orReturn()
  runProcess(["ln", "-s", "--", "src", `${d}/link`], "", 10000).orReturn()
  prTestWrite(d, "ignored/own.ts", mutatepackageTestProgram("k", "../src/m")).orReturn()
  prTestCommit(d, "base").orReturn()
  prTestGit(d, ["checkout", "-q", "-b", "work"]).orReturn()
  prTestWrite(d, "src/m.ts", MUTATEPACKAGE_TEST_MODULE).orReturn()
  // Untracked, as a change under way has it.
  prTestWrite(d, "src/seven.ts", "export const seven = (): i32 => 7\n").orReturn()
  runProcess(["rm", "--", `${d}/gone.txt`], "", 10000).orReturn()
  prTestWrite(o, "g.ts", "export const g = (x: i32): i32 => x\n").orReturn()
  prTestWrite(o, "own.ts", mutatepackageTestProgram("k", "../src/m")).orReturn()
  prTestWrite(o, "loose/m.ts", MUTATEPACKAGE_TEST_MODULE).orReturn()
  prTestWrite(o, "rfc9999.txt", MUTATEPACKAGE_TEST_RFC).orReturn()
  const survivors = (file: string): string => `,\n  "allowSurvivors": [{"file": "${file}", "line": 5, "reason": "why"}]`
  prTestWrite(o, "c.json", mutatepackageTestContract("acme/deep/m", "acme/deep/g", "")).orReturn()
  prTestWrite(
    o,
    "named.json",
    mutatepackageTestContract("acme/deep/m", "acme/deep/g", survivors("src/m.ts")),
  ).orReturn()
  prTestWrite(o, "misnamed.json", mutatepackageTestContract("acme/deep/m", "acme/deep/g", survivors("m.ts"))).orReturn()
  prTestWrite(o, "far.json", mutatepackageTestContract("acme/deep/m", "far/g", "")).orReturn()
  prTestWrite(o, "nowhere.json", mutatepackageTestContract("acme/deep/m", "nowhere/g", "")).orReturn()
  prTestWrite(o, "loose.json", mutatepackageTestContract("far/loose/m", "far/g", "")).orReturn()
  prTestWrite(o, "missing.json", mutatepackageTestContract("acme/deep/none", "acme/deep/g", "")).orReturn()
  prTestWrite(o, "link.json", mutatepackageTestContract("via/m", "via/g", "")).orReturn()
  prTestWrite(o, "dots.json", mutatepackageTestContract("acmes/deep/m", "acme/deep/g", "")).orReturn()
  return Ok(true)
}

/** `text` with every `from` written `to`. */
const mutatepackageTestSwap = (text: string, from: string, to: string): string => {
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

/** One run of `vector spec mutate`: what it is given after the common flags, and what it answers. */
class MutatepackageRow {
  name: string
  args: string[]
  want: string

  constructor(name: string, args: string[], want: string) {
    this.name = name
    this.args = args
    this.want = want
  }
}

const MUTATEPACKAGE_TEST_KILLED: string = `0 | spec mutate src/m.ts against main: OK

  killed src/m.ts:5:37 arithmetic: export const k = (): i32 => seven() - 1
  killed src/m.ts:5:39 int: export const k = (): i32 => seven() + 2
  killed src/m.ts:5:39 int: export const k = (): i32 => seven() + 0
 | `

/** The rows, over the repository `<d>` and the directory `<o>` outside it. */
const mutatepackageTestRows = (): MutatepackageRow[] => [
  new MutatepackageRow(
    "the longest package's module is mutated, and the emitted test kills each mutant",
    ["<o>/c.json"],
    MUTATEPACKAGE_TEST_KILLED,
  ),
  new MutatepackageRow(
    "a compiler under the nish root builds the copies",
    ["<o>/c.json", "--nish", "bin/nish"],
    MUTATEPACKAGE_TEST_KILLED,
  ),
  new MutatepackageRow(
    "a package reached through a link in the repository is the directory it links to",
    ["<o>/link.json", "--package", "via=<d>/link"],
    MUTATEPACKAGE_TEST_KILLED,
  ),
  new MutatepackageRow(
    "--test runs the copy's test, given by its path in the repository",
    ["<o>/c.json", "--test", "<d>/tests/own.ts"],
    MUTATEPACKAGE_TEST_KILLED,
  ),
  new MutatepackageRow(
    "a test outside the repository, whose name starts like the repository's, is refused",
    ["<o>/c.json", "--test", "<o>/own.ts"],
    "2 |  | vector: spec mutate: the test <o>/own.ts is outside <d>, the repository each mutant is built in a copy of: it would not import the copy\n",
  ),
  new MutatepackageRow(
    "a test git ignores is not in the copy",
    ["<o>/c.json", "--test", "<d>/ignored/own.ts"],
    "2 |  | vector: spec mutate: <d> is copied without ignored/own.ts, which the test needs: git ignores it\n",
  ),
  new MutatepackageRow(
    "a test that is not there cannot be read",
    ["<o>/c.json", "--test", "<d>/tests/none.ts"],
    "2 |  | vector: spec mutate: the test <d>/tests/none.ts cannot be read\n",
  ),
  new MutatepackageRow(
    "a test that never imports the module proves nothing",
    ["<o>/c.json", "--test", "<d>/tests/other.ts"],
    "2 |  | vector: spec mutate: the test builds even with src/m.ts made unparseable in the copy of <d>, so it does not import that copy's module\n",
  ),
  new MutatepackageRow(
    "a module the test calls from outside the repository is refused",
    ["<o>/far.json"],
    "2 |  | vector: spec mutate: far/g: <o>/g.ts is outside <d>, the repository each mutant is built in a copy of\n",
  ),
  new MutatepackageRow(
    "a module the test calls that no package places is spec emit's refusal",
    ["<o>/nowhere.json"],
    `1 | spec mutate src/m.ts against main: FAILED

problems:
  ✗ the contract's test cannot be emitted: nowhere/g is not a nish/ module: give --package <name>=<dir> to say where your own modules live
 | `,
  ),
  new MutatepackageRow(
    "a target outside any repository has no change to mutate",
    ["<o>/loose.json"],
    "2 |  | vector: spec mutate: git rev-parse --show-toplevel failed (exit 128): fatal: not a git repository (or any of the parent directories): .git\n",
  ),
  new MutatepackageRow(
    "a target its package has no file for",
    ["<o>/missing.json"],
    "2 |  | vector: spec mutate: acme/deep/none: --package places it at <d>/src/none.ts, which does not exist\n",
  ),
  new MutatepackageRow(
    "a target no package places, though one's name starts its first part",
    ["<o>/dots.json"],
    "2 |  | vector: spec mutate: <o>/dots.json: target.module acmes/deep/m is not a nish module (nish/<path>), and no --package <name>=<dir> says where it lives\n",
  ),
  new MutatepackageRow(
    "a malformed --package",
    ["<o>/c.json", "--package", "acme"],
    "2 |  | vector: spec mutate: --package acme: expected <name>=<dir>\n",
  ),
  new MutatepackageRow(
    "an allowance naming the module's file from its repository's top is read",
    ["<o>/named.json"],
    `1 | spec mutate src/m.ts against main: FAILED

  killed src/m.ts:5:37 arithmetic: export const k = (): i32 => seven() - 1
  killed src/m.ts:5:39 int: export const k = (): i32 => seven() + 2
  killed src/m.ts:5:39 int: export const k = (): i32 => seven() + 0

problems:
  ✗ allowSurvivors src/m.ts:5 is stale: the test killed every mutant of that line, so the allowance would only excuse whatever survives there next: remove it, or move it to the line it means
 | `,
  ),
  new MutatepackageRow(
    "an allowance naming another file is refused, not ignored",
    ["<o>/misnamed.json"],
    `1 | spec mutate src/m.ts against main: FAILED

  killed src/m.ts:5:37 arithmetic: export const k = (): i32 => seven() - 1
  killed src/m.ts:5:39 int: export const k = (): i32 => seven() + 2
  killed src/m.ts:5:39 int: export const k = (): i32 => seven() + 0

problems:
  ✗ allowSurvivors names m.ts, and the module mutated is src/m.ts
 | `,
  ),
]

/** Runs `vector spec mutate` with `args` over `d` and `o`: its status, output and errors, with both written as in the rows. */
const mutatepackageTestRun = (vector: string, nish: string, d: string, o: string, args: string[]): string => {
  const argv: string[] = [vector, "spec", "mutate", "--base", "main", "--jobs", "2", "--nish-root", nish]
  for (const p of [`acme=${d}/short`, `acme/deep=${d}/src`, `far=${o}`]) {
    argv.push("--package")
    argv.push(p)
  }
  for (const a of args) {
    argv.push(mutatepackageTestSwap(mutatepackageTestSwap(a, "<d>", d), "<o>", o))
  }
  const r = runProcess(argv, "", 100000)
  if (r.isErr()) {
    return r.error
  }
  const said = `${r.value.status} | ${r.value.stdout} | ${r.value.stderr}`
  return mutatepackageTestSwap(mutatepackageTestSwap(said, o, "<o>"), d, "<d>")
}

/** Runs every row, then a surviving mutant, and checks the repository was never written. */
const mutatepackageTestAll = (t: Suite, d: string, o: string): Result<boolean, string> => {
  mutatepackageTestReady(d, o).orReturn()
  const vector = realpathOrNull("dist/vector")
  const nish = realpathOrNull(".nish")
  if (vector === null || nish === null) {
    return Err("no dist/vector or .nish: run npm run build from the repository's top")
  }
  const before = prTestGit(d, ["status", "--porcelain"]).orReturn()
  for (const row of mutatepackageTestRows()) {
    t.eqStr(row.name, mutatepackageTestRun(vector, nish, d, o, row.args), row.want)
  }
  prTestWrite(o, "original", "#!/bin/sh\necho 'src/m.ts:5:1: error: the original' >&2\nexit 1\n").orReturn()
  runProcess(["chmod", "+x", "--", `${o}/original`], "", 10000).orReturn()
  t.eqStr(
    "an error in the original, not in the copy, is not the module's",
    mutatepackageTestRun(vector, o, d, o, ["<o>/c.json", "--nish", "original"]),
    "2 |  | vector: spec mutate: the unmutated module's build exits 1 with no error located in src/m.ts: src/m.ts:5:1: error: the original\n\n",
  )
  t.eqStr("the module is as it was", readTextOrNull(`${d}/src/m.ts`) ?? "unreadable", MUTATEPACKAGE_TEST_MODULE)
  t.eqStr("and nothing was left in its repository", prTestGit(d, ["status", "--porcelain"]).orReturn(), before)

  const bounded = mutatepackageTestSwap(MUTATEPACKAGE_TEST_MODULE, "seven() + 1", "(seven() < 9 ? 8 : 0)")
  prTestWrite(d, "src/m.ts", bounded).orReturn()
  const survived = mutatepackageTestRun(vector, nish, d, o, ["<o>/c.json"])
  t.ok(
    `a survivor is refused by its line: ${survived}`,
    survived.startsWith("1 | ") &&
      survived.indexOf("✗ survivor src/m.ts:5 (5:38:relational): `export const k = (): i32 => (seven() <= 9") >= 0,
  )
  const allowed = mutatepackageTestRun(vector, nish, d, o, ["<o>/named.json"])
  t.ok(
    `unless the contract allows it there: ${allowed}`,
    allowed.startsWith("0 | ") && allowed.indexOf("survivor src/m.ts:5 (5:38:relational) is allowed: why") >= 0,
  )
  return Ok(true)
}

/**
 * A stub compiler for nish/m: refuses the canary, fails unless the helper the
 * test imports is a file from where the test is, and otherwise links a
 * binary that passes only while k is 8.
 */
const MUTATEPACKAGE_TEST_NISH: string = `#!/bin/sh
root=$(cd "$(dirname "$0")/.." && pwd)
if grep -q canary "$root/std/m.ts"; then
  echo "std/m.ts:9:1: syntax error: canary" >&2
  exit 1
fi
g=$(sed -n 's/^import .* from "\\(.*\\/g\\)".*$/\\1/p' "$1")
if [ -z "$g" ] || [ ! -f "$(dirname "$1")/$g.ts" ]; then
  echo "the helper is not where the test imports it: $g" >&2
  exit 1
fi
printf '#!/bin/sh\\ncd "%s" && grep -q "=> 8" std/m.ts\\n' "$root" > "$4"
chmod +x "$4"
`

/** A nish/ module whose contract also calls a package's: --package places the helper alone. */
const mutatepackageTestNish = (t: Suite, d: string, o: string): Result<boolean, string> => {
  prTestWrite(d, "std/m.ts", "").orReturn()
  prTestWrite(d, "bin/nish", MUTATEPACKAGE_TEST_NISH).orReturn()
  runProcess(["chmod", "+x", "--", `${d}/bin/nish`], "", 10000).orReturn()
  prTestCommit(d, "base").orReturn()
  prTestGit(d, ["checkout", "-q", "-b", "work"]).orReturn()
  prTestWrite(d, "std/m.ts", "export const k = (): i32 => 8\nexport const f = (x: i32): i32 => x\n").orReturn()
  prTestWrite(o, "nish.json", mutatepackageTestContract("nish/m", "far/g", "")).orReturn()
  const vector = realpathOrNull("dist/vector") ?? "dist/vector"
  t.eqStr(
    "a nish/ module is mutated with a helper a package places",
    mutatepackageTestRun(vector, d, d, o, ["<o>/nish.json", "--nish", "bin/nish"]),
    `0 | spec mutate std/m.ts against main: OK

  killed std/m.ts:1:29 int: export const k = (): i32 => 9
  killed std/m.ts:1:29 int: export const k = (): i32 => 7
 | `,
  )
  return Ok(true)
}

/** Makes the repository and the directory beside it, whose path starts with the repository's. */
export const main = (): i32 => {
  const t = new Suite("spec/pr mutatepackage")
  const dir = prTestRepo("vector-mutate-package-")
  if (dir.isErr()) {
    t.fail("a repository", dir.error)
    return t.done()
  }
  const d = realpathOrNull(dir.value) ?? dir.value
  const all = mutatepackageTestAll(t, d, `${d}-beside`)
  if (all.isErr()) {
    t.fail("the repository's files", all.error)
  }
  const nish = prTestRepo("vector-mutate-package-nish-")
  if (nish.isErr()) {
    t.fail("a nish repository", nish.error)
  } else {
    const r = mutatepackageTestNish(t, realpathOrNull(nish.value) ?? nish.value, `${d}-beside`)
    if (r.isErr()) {
      t.fail("the nish repository's files", r.error)
    }
    prTestRemove(nish.value)
  }
  prTestRemove(d)
  prTestRemove(`${d}-beside`)
  return t.done()
}
