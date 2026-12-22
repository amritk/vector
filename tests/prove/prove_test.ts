import { Cli, ROOT } from "nish/cli-args"
import { Suite } from "nish/testing"
import { registerProve } from "../../src/cli/prove"
import { ProveSample } from "../../src/prove/conform"
import { ProveFn } from "../../src/prove/program"
import { CLAIM_PROVEN, CLAIM_REFUTED, CLAIM_TRIVIAL, proveClaim, proveFile, proveLoad } from "../../src/prove/prove"

const NISH: string = ".nish/bin/nish"
const DIR: string = "tests/fixtures/prove"

export const main = (): i32 => {
  const t = new Suite("prove/prove")
  const cli = new Cli("vector", "0.0.0", "test")
  t.ok("registerProve declares", registerProve(cli, ROOT).isOk())
  t.ok("declared twice is an Err, not a panic", registerProve(cli, ROOT).isErr())

  const program = proveLoad(NISH, `${DIR}/bad-claims.ts`).expect("the program")
  const names: string[] = ["halfIsSmaller", "halfIsLess", "nextIsMore", "neverRuns", "alone"]
  const verdicts: string[] = [CLAIM_PROVEN, CLAIM_REFUTED, CLAIM_REFUTED, CLAIM_TRIVIAL, CLAIM_TRIVIAL]
  const units: ProveFn[] = []
  const samples: ProveSample[] = []
  for (let i = 0; i < names.length && i < verdicts.length; i++) {
    const fn = program.modules[0].fn(names[i])
    if (fn === null) {
      t.fail(names[i], "not in the program")
      continue
    }
    t.eqStr(names[i], proveClaim(program, fn, units, samples).expect("z3").verdict, verdicts[i])
  }
  t.eqI32("only a proven claim's functions are its units", toI32(units.length), 1)
  t.eqI32("a counterexample is kept to be run", toI32(samples.length), 2)
  t.eqStr("a false claim is expected to print false", samples[0].expected, "false")
  t.eqStr("one that overflows is expected to panic", samples[1].expected, "a panic")

  t.ok("a file nish refuses", proveLoad(NISH, `${DIR}/ill-typed.ts`).isErr())
  t.ok("a file with no claim", proveFile(NISH, `${DIR}/no-claims.ts`).isErr())
  const lied = proveFile(`${DIR}/lying-nish.sh`, `${DIR}/half-claims.ts`).expect("run")
  t.ok("a binary that differs from the model is a mismatch", lied.mismatch.length > 0)
  return t.done()
}
