/**
 * The gates end to end: `dist/vector spec frozen|exports|mutate` run in a
 * throwaway repository per case, so the result never depends on the state of
 * vector's own working tree. Build `dist/vector` first.
 */

import { Suite } from "nish/testing"
import { replaceAll } from "nish/text"
import { mkdirAll, readTextOrNull } from "../../../src/core/fs"
import { sha256Hex } from "../../../src/core/hex"
import { runProcess } from "../../../src/core/process"
import { gitdiffTop } from "../../../src/spec/pr/gitdiff"
import { prTestCommit, prTestGit, prTestRemove, prTestRepo, prTestWrite } from "./repo"

/** The plain text of a one-section RFC 4648. */
const E2E_TEST_RFC: string = "Request for Comments: 4648\n\f\n1.  Introduction\n\n   It MUST work.\n"

/** A contract on nish/hex testing `enc`, whose source pins `sha`. */
const e2eTestContract = (sha: string): string => `{
  "contract": "c1",
  "source": {"title": "T", "rfc": 4648, "sha256": "${sha}"},
  "target": {"module": "nish/hex"},
  "requirements": [{"id": "R1", "section": "1", "level": "MUST", "quote": "It MUST work."}],
  "functions": [{"name": "enc", "params": [{"name": "b", "type": "bytes"}], "returns": "string"}],
  "clauses": [
    {"kind": "vector", "id": "V1", "title": "t", "covers": ["R1"],
     "source": {"cite": {"section": "1"}}, "call": "enc", "args": [{"hex": "00"}], "expect": {"str": "00"}}
  ]
}
`

/** The module at the base. */
const E2E_TEST_HEX: string = "/** Encodes. */\nexport const enc = (b: string): string => b\n"

/**
 * A stub compiler: refuses the canary, and otherwise links a "binary" that
 * runs the test as a shell script, so every mutant survives.
 */
const E2E_TEST_NISH: string = `#!/bin/sh
root=$(cd "$(dirname "$0")/.." && pwd)
if grep -q 'canary' "$root/std/hex.ts"; then
  echo "std/hex.ts:9:1: syntax error: canary" >&2
  exit 1
fi
printf '#!/bin/sh\\ncd "%s" && exec sh "%s"\\n' "$root" "$1" > "$4"
chmod +x "$4"
`

/**
 * Runs vector's own `dist/vector`, found from the top of the checkout the
 * test runs in, with `args`, clearing the variables that would point git at
 * another repository: its exit status and standard output, with `dir` shown
 * as `<repo>`.
 */
const e2eTestRun = (dir: string, args: string[]): string => e2eTestRunWith(dir, [], args)

/**
 * Runs `dist/vector` as e2eTestRun does, with the variables `env`
 * (`NAME=value`) set after the clearing.
 */
const e2eTestRunWith = (dir: string, env: string[], args: string[]): string => {
  const self = gitdiffTop(".")
  if (self.isErr()) {
    return `cannot find vector's checkout: ${self.error}`
  }
  const argv: string[] = ["env", "-u", "GIT_DIR", "-u", "GIT_WORK_TREE", "-u", "GIT_INDEX_FILE"]
  for (const e of env) {
    argv.push(e)
  }
  argv.push(`${self.value}/dist/vector`)
  for (const a of args) {
    argv.push(a)
  }
  const r = runProcess(argv, "", 120000)
  if (r.isErr()) {
    return `cannot run dist/vector (build it first): ${r.error}`
  }
  const top = gitdiffTop(dir)
  const out = top.isOk() ? replaceAll(r.value.stdout, top.value, "<repo>") : r.value.stdout
  return `exit ${r.value.status}\n${replaceAll(out, dir, "<repo>")}${replaceAll(r.value.stderr, dir, "<repo>")}`
}

/** A repository whose main branch pins a contract on the RFC; the work branch changes it. */
const e2eTestFrozen = (t: Suite, dir: string): Result<boolean, string> => {
  prTestWrite(dir, "rfcs/rfc4648.txt", E2E_TEST_RFC).orReturn()
  prTestWrite(dir, "contracts/c.json", e2eTestContract(sha256Hex(E2E_TEST_RFC))).orReturn()
  prTestWrite(dir, "contracts/bad.json", e2eTestContract(sha256Hex("not the RFC"))).orReturn()
  prTestWrite(dir, "src/x.ts", "x\n").orReturn()
  prTestCommit(dir, "base").orReturn()
  prTestGit(dir, ["checkout", "-q", "-b", "work"]).orReturn()
  prTestWrite(dir, "src/x.ts", "y\n").orReturn()
  t.eqStr(
    "frozen passes an implementation change",
    e2eTestRun(dir, ["spec", "frozen", "--base", "main", "--repo", dir, "contracts/c.json"]),
    "exit 0\nspec frozen against main: OK\n\n  ✓ contract contracts/c.json\n  implementation src/x.ts\n",
  )
  t.eqStr(
    "frozen refuses a contract outside the repository",
    e2eTestRun(dir, ["spec", "frozen", "--base", "main", "--repo", dir, "../c.json"]),
    "exit 1\nspec frozen against main: FAILED\n\n  ✗ contract ../c.json\n  implementation src/x.ts\n\nproblems:\n  ✗ ../c.json: a contract path may not climb with ..: give it from the repository's top\n",
  )
  t.eqStr(
    "frozen refuses a contract whose source does not match its hash",
    e2eTestRun(dir, ["spec", "frozen", "--base", "main", "--repo", dir, "contracts/bad.json"]),
    "exit 1\nspec frozen against main: FAILED\n\n  ✗ contract contracts/bad.json\n  implementation src/x.ts\n\nproblems:\n  ✗ contracts/bad.json: source rfc4648 (rfcs/rfc4648.txt) has SHA-256 20be475fef2752375647b5ee6dcbefdc61110ae85127921ced8b7a27f89f1178, but the contract pins 00cf257b010dc944bc7d9a6fa1d4380aed315e8a4b32d646e8b4c94773be2318: the source changed\n",
  )
  prTestWrite(dir, "specs/s.md", "s\n").orReturn()
  prTestWrite(dir, ".git/global", `[core]\n\texcludesFile = ${dir}/.git/global-ignore\n`).orReturn()
  prTestWrite(dir, ".git/global-ignore", "*.md\n").orReturn()
  t.eqStr(
    "frozen refuses a change to both sides",
    e2eTestRun(dir, ["spec", "frozen", "--base", "main", "--repo", dir, "contracts/c.json"]),
    "exit 1\nspec frozen against main: FAILED\n\n  ✓ contract contracts/c.json\n  spec specs/s.md\n  implementation src/x.ts\n\nproblems:\n  ✗ the change touches the spec side (specs/s.md) and the implementation (src/x.ts): change them in separate PRs\n",
  )
  t.eqStr(
    "frozen reads the repository named, whatever git's variables say",
    e2eTestRunWith(
      dir,
      [
        `GIT_DIR=${dir}/nowhere`,
        "GIT_WORK_TREE=/",
        `GIT_INDEX_FILE=${dir}/nowhere-index`,
        "GIT_EXTERNAL_DIFF=false",
        "GIT_PREFIX=src/",
        "GIT_CONFIG_PARAMETERS='diff.noprefix'='true'",
        "GIT_CONFIG_COUNT=1",
        "GIT_CONFIG_KEY_0=status.showUntrackedFiles",
        "GIT_CONFIG_VALUE_0=no",
        `GIT_CONFIG_GLOBAL=${dir}/.git/global`,
      ],
      ["spec", "frozen", "--base", "main", "--repo", dir, "contracts/c.json"],
    ),
    "exit 1\nspec frozen against main: FAILED\n\n  ✓ contract contracts/c.json\n  spec specs/s.md\n  implementation src/x.ts\n\nproblems:\n  ✗ the change touches the spec side (specs/s.md) and the implementation (src/x.ts): change them in separate PRs\n",
  )
  return Ok(true)
}

/** A nish checkout whose std/hex.ts the work branch changes. */
const e2eTestModule = (t: Suite, dir: string): Result<boolean, string> => {
  prTestWrite(dir, "nish/std/hex.ts", E2E_TEST_HEX).orReturn()
  prTestWrite(dir, "c.json", e2eTestContract(sha256Hex(E2E_TEST_RFC))).orReturn()
  prTestCommit(dir, "base").orReturn()
  prTestGit(dir, ["checkout", "-q", "-b", "work"]).orReturn()
  const root = `${dir}/nish`
  const contract = `${dir}/c.json`
  t.eqStr(
    "exports passes an unchanged module",
    e2eTestRun(dir, ["spec", "exports", "--base", "main", "--nish-root", root, contract]),
    "exit 0\nspec exports of std/hex.ts against main: OK\n",
  )
  t.eqStr(
    "exports refuses a root without the module",
    e2eTestRun(dir, ["spec", "exports", "--base", "main", "--nish-root", dir, contract]),
    "exit 1\nspec exports of std/hex.ts against main: FAILED\n\nproblems:\n  ✗ std/hex.ts exists neither at the fork point nor now: is <repo> the nish checkout?\n",
  )
  t.eqStr(
    "mutate refuses a change with nothing to mutate",
    e2eTestRun(dir, [
      "spec",
      "mutate",
      "--base",
      "main",
      "--nish-root",
      root,
      "--nish",
      "bin/nish",
      "--test",
      `${dir}/t.ts`,
      contract,
    ]),
    "exit 1\nspec mutate std/hex.ts against main: FAILED\n\nproblems:\n  ✗ no mutants: the change adds no line of std/hex.ts that can be mutated\n",
  )
  t.eqStr(
    "mutate fails for a root without the module",
    e2eTestRun(dir, ["spec", "mutate", "--base", "main", "--nish-root", dir, "--test", `${dir}/t.ts`, contract]),
    "exit 2\nvector: spec mutate: <repo>/std/hex.ts cannot be read: is <repo> the nish checkout?\n",
  )
  prTestWrite(dir, "nish/bin/nish", E2E_TEST_NISH).orReturn()
  runProcess(["chmod", "+x", "--", `${root}/bin/nish`], "", 10000).orReturn()
  prTestWrite(dir, "t.sh", "exit 0\n").orReturn()
  const other = "export const other = (): i32 => 1 + 2\n"
  prTestWrite(dir, "nish/std/hex.ts", `${E2E_TEST_HEX}${other}`).orReturn()
  t.eqStr(
    "mutate refuses a change only outside the tested functions, naming what it left",
    e2eTestRun(dir, [
      "spec",
      "mutate",
      "--base",
      "main",
      "--nish-root",
      root,
      "--nish",
      "bin/nish",
      "--test",
      `${dir}/t.sh`,
      contract,
    ]),
    "exit 1\nspec mutate std/hex.ts against main: FAILED\n\nnotes:\n  - 1 changed line outside the tested functions was not mutated: other\n\nproblems:\n  ✗ no mutants: no line the change adds to std/hex.ts lies in code the contract's functions reach\n",
  )
  prTestWrite(
    dir,
    "nish/std/hex.ts",
    `/** Encodes. */\nexport const enc = (b: string): string => b.slice(1)\n${other}`,
  ).orReturn()
  t.eqStr(
    "mutate still runs the tested function's changed line, and notes the other",
    e2eTestRun(dir, [
      "spec",
      "mutate",
      "--base",
      "main",
      "--nish-root",
      root,
      "--nish",
      "bin/nish",
      "--test",
      `${dir}/t.sh`,
      contract,
    ]),
    [
      "exit 1\nspec mutate std/hex.ts against main: FAILED\n\n",
      "  survived std/hex.ts:2:51 int: export const enc = (b: string): string => b.slice(2)\n",
      "  survived std/hex.ts:2:51 int: export const enc = (b: string): string => b.slice(0)\n\n",
      "notes:\n  - 1 changed line outside the tested functions was not mutated: other\n\nproblems:\n",
      "  ✗ survivor std/hex.ts:2 (2:51:int:+1): `export const enc = (b: string): string => b.slice(2)` passes the test: behaviour no requirement pins down\n",
      "  ✗ survivor std/hex.ts:2 (2:51:int:-1): `export const enc = (b: string): string => b.slice(0)` passes the test: behaviour no requirement pins down\n",
    ].join(""),
  )
  prTestWrite(
    dir,
    "nish/std/hex.ts",
    `/** Encodes. */\nexport const enc = (b: string): string => b // as it came\n${other}`,
  ).orReturn()
  t.eqStr(
    "mutate refuses a tested function whose changed lines hold no mutant, not claiming they lie outside",
    e2eTestRun(dir, [
      "spec",
      "mutate",
      "--base",
      "main",
      "--nish-root",
      root,
      "--nish",
      "bin/nish",
      "--test",
      `${dir}/t.sh`,
      contract,
    ]),
    "exit 1\nspec mutate std/hex.ts against main: FAILED\n\nnotes:\n  - 1 changed line outside the tested functions was not mutated: other\n\nproblems:\n  ✗ no mutants: no line the change adds to std/hex.ts in code the contract's functions reach can be mutated\n",
  )
  prTestWrite(dir, "nish/std/hex.ts", `${E2E_TEST_HEX}\n/** New. */\nexport const fresh = (): i32 => 1\n`).orReturn()
  t.eqStr(
    "exports refuses an untested export",
    e2eTestRun(dir, ["spec", "exports", "--base", "main", "--nish-root", root, contract]),
    "exit 1\nspec exports of std/hex.ts against main: FAILED\n\n  added fresh\n\nproblems:\n  ✗ export fresh is added, but the contract neither tests it nor lists it in outOfScope with a reason\n",
  )
  prTestWrite(dir, "nish/std/hex.ts", `${E2E_TEST_HEX}export const pair = x < 1, y > (z)\n`).orReturn()
  t.eqStr(
    "exports refuses an export it cannot split, naming its line",
    e2eTestRun(dir, ["spec", "exports", "--base", "main", "--nish-root", root, contract]),
    "exit 1\nspec exports of std/hex.ts against main: FAILED\n\n  unnamed export const pair = x < 1, y > (z)\n\nproblems:\n  ✗ line 3: an export it cannot split into names: export const pair = x < 1, y > (z): a comma or an angle bracket it cannot place, so it may declare more than one name: give it a declaration of its own the contract can test, since the gate refuses what it cannot name\n",
  )
  return Ok(true)
}

/**
 * A nish checkout whose std/net/quic-packet.ts the work branch changes: a
 * module path with a hyphen in a segment maps to the file of that name.
 */
const e2eTestHyphenModule = (t: Suite, dir: string): Result<boolean, string> => {
  const contract = replaceAll(e2eTestContract(sha256Hex(E2E_TEST_RFC)), '"nish/hex"', '"nish/net/quic-packet"')
  prTestWrite(dir, "nish/std/net/quic-packet.ts", E2E_TEST_HEX).orReturn()
  prTestWrite(dir, "c.json", contract).orReturn()
  prTestCommit(dir, "base").orReturn()
  prTestGit(dir, ["checkout", "-q", "-b", "work"]).orReturn()
  const root = `${dir}/nish`
  const c = `${dir}/c.json`
  t.eqStr(
    "exports maps nish/net/quic-packet to std/net/quic-packet.ts",
    e2eTestRun(dir, ["spec", "exports", "--base", "main", "--nish-root", root, c]),
    "exit 0\nspec exports of std/net/quic-packet.ts against main: OK\n",
  )
  t.eqStr(
    "mutate maps nish/net/quic-packet to std/net/quic-packet.ts",
    e2eTestRun(dir, [
      "spec",
      "mutate",
      "--base",
      "main",
      "--nish-root",
      root,
      "--nish",
      "bin/nish",
      "--test",
      `${dir}/t.ts`,
      c,
    ]),
    "exit 1\nspec mutate std/net/quic-packet.ts against main: FAILED\n\nproblems:\n  ✗ no mutants: the change adds no line of std/net/quic-packet.ts that can be mutated\n",
  )
  prTestWrite(
    dir,
    "nish/std/net/quic-packet.ts",
    `${E2E_TEST_HEX}\n/** New. */\nexport const fresh = (): i32 => 1\n`,
  ).orReturn()
  t.eqStr(
    "exports reads the hyphenated file's change",
    e2eTestRun(dir, ["spec", "exports", "--base", "main", "--nish-root", root, c]),
    "exit 1\nspec exports of std/net/quic-packet.ts against main: FAILED\n\n  added fresh\n\nproblems:\n  ✗ export fresh is added, but the contract neither tests it nor lists it in outOfScope with a reason\n",
  )
  return Ok(true)
}

/**
 * A nish checkout whose class a sequence tests: `exports` counts the class as
 * tested, not one named like it, and `mutate` mutates a changed method.
 */
const e2eTestClass = (t: Suite, dir: string): Result<boolean, string> => {
  const contract = `{
  "contract": "c1",
  "source": {"title": "T", "rfc": 4648, "sha256": "${sha256Hex(E2E_TEST_RFC)}"},
  "target": {"module": "nish/hex"},
  "requirements": [{"id": "R1", "section": "1", "level": "MUST", "quote": "It MUST work."}],
  "functions": [],
  "classes": [{"name": "Enc", "params": [], "methods": [{"name": "size", "params": [], "returns": "i32"}]}],
  "clauses": [
    {"kind": "sequence", "id": "S1", "title": "t", "covers": ["R1"], "call": "Enc", "args": [], "steps": [
      {"id": "S1-A", "title": "a", "source": {"cite": {"section": "1"}}, "call": "size", "args": [], "expect": {"int": 1}}]}
  ]
}
`
  const module = (size: string, more: string): string =>
    `/** Encodes. */\nexport class Enc {\n  size(): i32 {\n    return ${size}\n  }\n}\n${more}`
  prTestWrite(dir, "nish/std/hex.ts", module("3", "")).orReturn()
  prTestWrite(dir, "c.json", contract).orReturn()
  prTestWrite(dir, "nish/bin/nish", E2E_TEST_NISH).orReturn()
  prTestWrite(dir, "t.sh", "exit 0\n").orReturn()
  const root = `${dir}/nish`
  runProcess(["chmod", "+x", "--", `${root}/bin/nish`], "", 10000).orReturn()
  prTestCommit(dir, "base").orReturn()
  prTestGit(dir, ["checkout", "-q", "-b", "work"]).orReturn()
  const c = `${dir}/c.json`
  prTestWrite(dir, "nish/std/hex.ts", module("7", "")).orReturn()
  t.eqStr(
    "exports counts a changed class a sequence builds as tested",
    e2eTestRun(dir, ["spec", "exports", "--base", "main", "--nish-root", root, c]),
    "exit 0\nspec exports of std/hex.ts against main: OK\n\n  changed Enc (tested)\n",
  )
  const mutate = [
    "spec",
    "mutate",
    "--base",
    "main",
    "--nish-root",
    root,
    "--nish",
    "bin/nish",
    "--test",
    `${dir}/t.sh`,
    c,
  ]
  t.eqStr(
    "mutate reaches a changed method of the class",
    e2eTestRun(dir, mutate),
    "exit 1\nspec mutate std/hex.ts against main: FAILED\n\n  survived std/hex.ts:4:12 int: return 8\n  survived std/hex.ts:4:12 int: return 6\n  survived std/hex.ts:4:5 return-null: return null\n\nproblems:\n  ✗ survivor std/hex.ts:4 (4:12:int:+1): `return 8` passes the test: behaviour no requirement pins down\n  ✗ survivor std/hex.ts:4 (4:12:int:-1): `return 6` passes the test: behaviour no requirement pins down\n  ✗ survivor std/hex.ts:4 (4:5:return-null): `return null` passes the test: behaviour no requirement pins down\n",
  )
  prTestWrite(dir, "nish/std/hex.ts", module("3", "export class Encs {\n  n: i32 = 5\n}\n")).orReturn()
  t.eqStr(
    "exports refuses a class no sequence builds, though its name starts like one",
    e2eTestRun(dir, ["spec", "exports", "--base", "main", "--nish-root", root, c]),
    "exit 1\nspec exports of std/hex.ts against main: FAILED\n\n  added Encs\n\nproblems:\n  ✗ export Encs is added, but the contract neither tests it nor lists it in outOfScope with a reason\n",
  )
  t.eqStr(
    "mutate leaves the other class",
    e2eTestRun(dir, mutate),
    "exit 1\nspec mutate std/hex.ts against main: FAILED\n\nnotes:\n  - 1 changed line outside the tested functions was not mutated: Encs\n\nproblems:\n  ✗ no mutants: no line the change adds to std/hex.ts lies in code the contract's functions reach\n",
  )
  return Ok(true)
}

/** A compiler stub for a seed: links a test binary that passes, reading no std at all. */
const E2E_TEST_BLIND_NISH: string = `#!/bin/sh
printf '#!/bin/sh\\nexit 0\\n' > "$4"
chmod +x "$4"
`

/** The copy path's stub: refuses the canary in the copy it sits in, and links a binary that passes. */
const E2E_TEST_COPY_NISH: string = `#!/bin/sh
root=$(cd "$(dirname "$0")/.." && pwd)
if grep -q 'canary' "$root/std/m.ts"; then
  echo "std/m.ts:9:1: syntax error: canary" >&2
  exit 1
fi
printf '#!/bin/sh\\nexit 0\\n' > "$4"
chmod +x "$4"
`

/** A test of nish/m's `lt` that kills every mutant of its comparison. */
const E2E_TEST_LT: string = `import { lt } from "nish/m"

/** Exits 0 only when lt is less-than. */
export const main = (): i32 => (lt(1, 2) && !lt(2, 1) && !lt(1, 1) ? 0 : 1)
`

/** The argv of `spec mutate` on the overlay repository's `root`, with `more` flags. */
const e2eTestOverlayArgs = (dir: string, root: string, more: string[]): string[] => {
  const a: string[] = ["spec", "mutate", "--base", "main", "--nish-root", `${dir}/${root}`]
  for (const m of more) {
    a.push(m)
  }
  a.push("--test")
  a.push(`${dir}/t.ts`)
  a.push(`${dir}/c.json`)
  return a
}

/**
 * Roots with no --nish: each slot is a scratch install from the root's seed
 * with its std/ laid over it. vector's own nish install serves as the seed,
 * by symlink, so nothing is built: an install root and a checkout with only
 * build/seed both kill the mutants; a seed that ignores the std/ laid over
 * it fails the canary; and --nish still copies the checkout instead.
 */
const e2eTestOverlay = (t: Suite, dir: string): Result<boolean, string> => {
  const self = gitdiffTop(".").orReturn()
  const contract = replaceAll(
    replaceAll(e2eTestContract(sha256Hex(E2E_TEST_RFC)), '"nish/hex"', '"nish/m"'),
    '"name": "enc"',
    '"name": "lt"',
  )
  prTestWrite(dir, "c.json", contract).orReturn()
  prTestWrite(dir, "t.ts", E2E_TEST_LT).orReturn()
  prTestWrite(dir, ".gitignore", "/install/libexec\n/install/runtime\n/install/build/\n/checkout/build/\n").orReturn()
  for (const root of ["install", "checkout", "blind"]) {
    prTestWrite(
      dir,
      `${root}/std/m.ts`,
      "/** Less than. */\nexport const lt = (a: i32, b: i32): boolean => b > a\n",
    ).orReturn()
  }
  for (const part of ["libexec", "runtime"]) {
    runProcess(["ln", "-s", `${self}/.nish/${part}`, `${dir}/install/${part}`], "", 10000).orReturn()
    mkdirAll(`${dir}/checkout/build/seed`, 0o755).orReturn()
    runProcess(["ln", "-s", `${self}/.nish/${part}`, `${dir}/checkout/build/seed/${part}`], "", 10000).orReturn()
  }
  // Blind stubs where a wrong pick would find them: an install's own libexec
  // wins over a build/seed beside it, and a checkout's build/nish is used
  // only when --nish names it. Either one used lets the mutants survive.
  prTestWrite(dir, "blind/libexec/nish", E2E_TEST_BLIND_NISH).orReturn()
  prTestWrite(dir, "install/build/seed/libexec/nish", E2E_TEST_BLIND_NISH).orReturn()
  prTestWrite(dir, "checkout/build/nish", E2E_TEST_BLIND_NISH).orReturn()
  prTestWrite(dir, "blind/bin/nish", E2E_TEST_COPY_NISH).orReturn()
  runProcess(
    [
      "chmod",
      "+x",
      "--",
      `${dir}/blind/libexec/nish`,
      `${dir}/install/build/seed/libexec/nish`,
      `${dir}/checkout/build/nish`,
      `${dir}/blind/bin/nish`,
    ],
    "",
    10000,
  ).orReturn()
  prTestCommit(dir, "base").orReturn()
  prTestGit(dir, ["checkout", "-q", "-b", "work"]).orReturn()
  for (const root of ["install", "checkout", "blind"]) {
    prTestWrite(
      dir,
      `${root}/std/m.ts`,
      "/** Less than. */\nexport const lt = (a: i32, b: i32): boolean => a - b < 0\n",
    ).orReturn()
  }
  const install = e2eTestRun(dir, e2eTestOverlayArgs(dir, "install", ["--jobs", "2"]))
  t.ok(
    `an install root with no --nish builds the mutants from its own libexec, not a build/seed beside it, and kills them: ${install}`,
    install.startsWith("exit 0\nspec mutate std/m.ts against main: OK\n") && install.indexOf("killed") >= 0,
  )
  t.ok(
    `with --jobs 2 there are at least two mutants, so two slots run: ${install}`,
    install.indexOf("killed", install.indexOf("killed") + 1) > 0,
  )
  const checkout = e2eTestRun(dir, e2eTestOverlayArgs(dir, "checkout", ["--max", "1"]))
  t.ok(
    `a checkout with build/seed builds the mutants on the seed with no --nish, not on its build/nish: ${checkout}`,
    checkout.startsWith("exit 0\nspec mutate std/m.ts against main: OK\n") && checkout.indexOf("killed") >= 0,
  )
  t.eqStr(
    "a seed whose compiler ignores the std/ laid over it fails the canary",
    e2eTestRun(dir, e2eTestOverlayArgs(dir, "blind", [])),
    "exit 2\nvector: spec mutate: the seed's compiler (<repo>/blind/libexec/nish) builds the test even with std/m.ts made unparseable in the std/ laid over it, so it does not read that std: give --nish a compiler built in the checkout\n",
  )
  const copied = e2eTestRun(dir, e2eTestOverlayArgs(dir, "blind", ["--nish", "bin/nish"]))
  t.ok(
    `--nish copies the checkout and builds with that compiler, not the seed: ${copied}`,
    copied.startsWith("exit 1\nspec mutate std/m.ts against main: FAILED\n") && copied.indexOf("survivor") >= 0,
  )
  for (const root of ["install", "checkout", "blind"]) {
    t.eqStr(
      `the ${root} root's own std/m.ts is never written`,
      readTextOrNull(`${dir}/${root}/std/m.ts`) ?? "(gone)",
      "/** Less than. */\nexport const lt = (a: i32, b: i32): boolean => a - b < 0\n",
    )
  }
  return Ok(true)
}

/** Runs `step` in a fresh repository, then removes it. */
const e2eTestIn = (t: Suite, prefix: string, step: (t: Suite, dir: string) => Result<boolean, string>): void => {
  const dir = prTestRepo(prefix)
  if (dir.isErr()) {
    t.fail("a repository", dir.error)
    return
  }
  const ran = step(t, dir.value)
  if (ran.isErr()) {
    t.fail(`the ${prefix} steps`, ran.error)
  }
  prTestRemove(dir.value)
}

/** The gates run as a user runs them, each in a repository of its own. */
export const main = (): i32 => {
  const t = new Suite("spec/pr e2e")
  e2eTestIn(t, "vector-e2e-frozen-", e2eTestFrozen)
  e2eTestIn(t, "vector-e2e-module-", e2eTestModule)
  e2eTestIn(t, "vector-e2e-hyphen-", e2eTestHyphenModule)
  e2eTestIn(t, "vector-e2e-class-", e2eTestClass)
  e2eTestIn(t, "vector-e2e-overlay-", e2eTestOverlay)
  return t.done()
}
