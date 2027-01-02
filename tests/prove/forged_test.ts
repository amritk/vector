/**
 * `vector prove` when z3 does not decide, or lies. Nish has no setenv, so
 * this spawns dist/vector with tests/fixtures/mismatch-z3/z3, which runs the
 * real z3 and rewrites what it prints with a sed script.
 */

import { Suite } from "nish/testing"
import { realpathOrNull } from "../../src/core/fs"
import { runProcess } from "../../src/core/process"
import { prTestCommit, prTestRemove, prTestRepo, prTestWrite } from "../spec/pr/repo"

/** Proves `claims` with a z3 whose output goes through the sed script `forge`. */
const forgedRun = (real: string, forge: string, claims: string): string => {
  const argv = [
    "env",
    `VECTOR_Z3=${realpathOrNull("tests/fixtures/mismatch-z3/z3") ?? ""}`,
    `VECTOR_REAL_Z3=${real}`,
    `VECTOR_FORGE=${forge}`,
    "dist/vector",
    "prove",
    `tests/fixtures/prove/${claims}`,
    "--nish",
    ".nish/bin/nish",
  ]
  const run = runProcess(argv, "", 120000)
  if (run.isErr()) return `spawn failed: ${run.error}`
  return `exit ${run.value.status}\n${run.value.stdout}${run.value.stderr}`
}

/** Compares two versions of a module with a z3 whose output goes through the sed script `forge`. */
const forgedBase = (real: string, forge: string, dir: string): string => {
  const argv = [
    "env",
    `VECTOR_Z3=${realpathOrNull("tests/fixtures/mismatch-z3/z3") ?? ""}`,
    `VECTOR_REAL_Z3=${real}`,
    `VECTOR_FORGE=${forge}`,
    "dist/vector",
    "prove",
    "--base",
    "main",
    dir,
    "--nish",
    ".nish/bin/nish",
  ]
  const run = runProcess(argv, "", 120000)
  if (run.isErr()) return `spawn failed: ${run.error}`
  return `exit ${run.value.status}\n${run.value.stdout}${run.value.stderr}`
}

/** Only z3's `unsat` is a yes, for each question `--base` asks. */
const forgedTestBase = (t: Suite, real: string): void => {
  const dir = prTestRepo("vector-forged-test-").expect("a repository")
  const arrays = "export const pick = (a: u8[], b: u8[]): u8[] => "
  prTestWrite(dir, "a.ts", `${arrays}(a.length > 0 ? a : b)\n`).expect("a file")
  prTestCommit(dir, "base").expect("a commit")
  prTestWrite(dir, "a.ts", `${arrays}(a.length === 0 ? b : a)\n`).expect("a file")
  const rows: string[][] = [
    ["s/x/x/", "exit 0\nSAME  a.ts  pick\n"],
    ["/@@Q0/{n;s/^unsat/unknown/}", "exit 1\nUNKNOWN  a.ts  pick\n  z3 did not decide it in 25 s"],
    ["/@@Q1/{n;s/^unsat/unknown/}", "exit 1\nUNKNOWN  a.ts  pick\n  z3 did not decide whether every loop ends"],
    ["/@@Q2/{n;s/^unsat/unknown/}", "exit 1\nUNSUPPORTED  a.ts  pick\n  both return the same bytes, but"],
    // The last answer of all is whether it is the same for longer arrays too.
    ["$s/^unsat/unknown/", "exit 1\nSAME up to length 16  a.ts  pick\n"],
    // It said there is an input, and gave none.
    ["/@@Q0/{n;s/^unsat/sat/}", "exit 2\n"],
  ]
  for (const row of rows) {
    const shown = forgedBase(real, row[0], dir)
    t.eqStr(`an answer through ${row[0]}`, shown.substring(0, row[1].length), row[1])
  }
  prTestRemove(dir)
}

export const main = (): i32 => {
  const t = new Suite("prove/forged")
  const fromEnv = getenv("VECTOR_Z3")
  const real = realpathOrNull(fromEnv !== null && fromEnv !== "" ? fromEnv : ".z3/z3") ?? ""

  const honest = forgedRun(real, "s/x/x/", "half-claims.ts")
  t.ok("the real answers prove it", honest.startsWith("exit 0\nPROVEN  halfIsSmaller\n"))

  const undecided = forgedRun(real, "s/^unsat/unknown/", "half-claims.ts")
  t.ok("an undecided claim is UNKNOWN", undecided.startsWith("exit 1\nUNKNOWN  halfIsSmaller\n  z3 did not decide it"))

  const unweighed = forgedRun(real, "s/^sat/unknown/", "half-claims.ts")
  t.ok("so is one z3 cannot tell from a trivial one", unweighed.startsWith("exit 1\nUNKNOWN  halfIsSmaller\n"))
  t.contains("and why", unweighed, "whether it says anything")

  // The pseudocode's one counterexample is truncated = 1; at 200 the claim holds.
  const lied = forgedRun(real, "s/#x0000000000000001/#x00000000000000c8/", "pseudocode-claims.ts")
  t.ok(
    "a counterexample the program does not confirm is a MISMATCH",
    lied.startsWith("exit 2\nMISMATCH  staysInRange("),
  )
  t.ok("and no verdict is printed", lied.indexOf("REFUTED") < 0)

  // An output of one query and no model is a loop asking whether to stop, and
  // here the answer is always yes. The proof's own query must notice.
  const short = forgedRun(real, "N;$s/^@@Q0\\nsat$/@@Q0\\nunsat/", "bits-claims.ts")
  t.ok("a loop stopped too early is never PROVEN", short.startsWith("exit 1\nUNKNOWN  countsBits\n  the loop at "))

  const broken = forgedRun(real, 's/^sat/(error "line 1: x")/', "half-claims.ts")
  t.ok("a script z3 rejects is a failure, not a verdict", broken.startsWith("exit 2\n"))

  // A claim over an array: whatever z3 leaves open, the verdict is the weaker one.
  const whole = forgedRun(real, "s/x/x/", "at-claims.ts")
  t.ok("the real answers prove it for every length", whole.startsWith("exit 0\nPROVEN  readsWhereItIs\n"))
  const open = forgedRun(real, "s/^unsat/unknown/", "at-claims.ts")
  t.ok("an undecided array claim is UNKNOWN", open.startsWith("exit 1\nUNKNOWN  readsWhereItIs\n"))
  t.ok("and neither proven nor bounded", open.indexOf("PROVEN") < 0 && open.indexOf("BOUNDED") < 0)
  // An output of one query and no model is also the check for longer arrays.
  for (const said of ["unknown", "sat"]) {
    const longer = forgedRun(real, `N;$s/^@@Q0\\nunsat$/@@Q0\\n${said}/`, "at-claims.ts")
    t.ok(
      `${said} for longer arrays leaves it BOUNDED`,
      longer.startsWith("exit 1\nBOUNDED  readsWhereItIs\n  proven only for arrays of length 0..16;"),
    )
  }
  // neverSixteen breaks at 16 bytes alone; one fewer and the program says it holds.
  const shorter = forgedRun(real, "s/#x00000010/#x0000000f/", "bytes-bad-claims.ts")
  t.ok("forged bytes are a MISMATCH", shorter.startsWith("exit 2\nMISMATCH  "))
  forgedTestBase(t, real)
  return t.done()
}
