import { Cli, ROOT } from "nish/cli-args"
import { Suite } from "nish/testing"
import { registerProve } from "../../src/cli/prove"
import { runProcess } from "../../src/core/process"
import { ProveSample } from "../../src/prove/conform"
import { ProveFn } from "../../src/prove/program"
import {
  CLAIM_BOUNDED,
  CLAIM_PROVEN,
  CLAIM_REFUTED,
  CLAIM_TRIVIAL,
  proveClaim,
  proveFile,
  proveLoad,
} from "../../src/prove/prove"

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
  t.ok("a file with no claim", proveFile(NISH, `${DIR}/no-claims.ts`, 16).isErr())
  const lied = proveFile(`${DIR}/lying-nish.sh`, `${DIR}/half-claims.ts`, 16).expect("run")
  t.ok("a binary that differs from the model is a mismatch", lied.mismatch.length > 0)

  // Each side of the bound: a claim that breaks at 16 bytes, and one that breaks at 17.
  const bytes = proveLoad(NISH, `${DIR}/bytes-bad-claims.ts`).expect("the bytes")
  const sixteen = bytes.modules[0].fn("neverSixteen")
  const long = bytes.modules[0].fn("neverLong")
  if (sixteen === null || long === null) {
    t.fail("bytes-bad-claims.ts has neverSixteen and neverLong", "not found")
    return t.done()
  }
  const bounds: i32[] = [15, 16, 17]
  const atSixteen: string[] = [CLAIM_TRIVIAL, CLAIM_REFUTED, CLAIM_REFUTED]
  const atSeventeen: string[] = [CLAIM_BOUNDED, CLAIM_BOUNDED, CLAIM_REFUTED]
  for (let i = 0; i < bounds.length && i < atSixteen.length && i < atSeventeen.length; i++) {
    bytes.maxLength = bounds[i]
    t.eqStr(`neverSixteen to ${bounds[i]}`, proveClaim(bytes, sixteen, [], []).expect("z3").verdict, atSixteen[i])
    t.eqStr(`neverLong to ${bounds[i]}`, proveClaim(bytes, long, [], []).expect("z3").verdict, atSeventeen[i])
  }

  const lengths: string[] = ["0", "1", "1024", "1025", "-1", "x", "16x", "99999999999"]
  const exits: i32[] = [2, 0, 0, 2, 2, 2, 2, 2]
  for (let i = 0; i < lengths.length && i < exits.length; i++) {
    const argv = ["dist/vector", "prove", `${DIR}/at-claims.ts`, "--nish", NISH, `--max-length=${lengths[i]}`]
    const run = runProcess(argv, "", 120000).expect("dist/vector")
    t.eqI32(`--max-length=${lengths[i]}: ${run.stderr}`, run.status, exits[i])
  }
  return t.done()
}
