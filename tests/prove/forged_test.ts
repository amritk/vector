/**
 * `vector prove` when z3 does not decide, or lies. Nish has no setenv, so
 * this spawns dist/vector with tests/fixtures/mismatch-z3/z3, which runs the
 * real z3 and rewrites what it prints with a sed script.
 */

import { Suite } from "nish/testing"
import { realpathOrNull } from "../../src/core/fs"
import { runProcess } from "../../src/core/process"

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
  return t.done()
}
