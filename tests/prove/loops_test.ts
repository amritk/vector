import { Suite } from "nish/testing"
import { CLAIM_BOUNDED, CLAIM_PROVEN, CLAIM_UNKNOWN, proveClaim, proveLoad } from "../../src/prove/prove"

const NISH: string = ".nish/bin/nish"
const DIR: string = "tests/fixtures/prove"

/** Checks the verdict on each claim of `file`, before its functions are run, and that its detail holds `details`. */
const loopsVerdicts = (t: Suite, file: string, names: string[], verdicts: string[], details: string[]): void => {
  const program = proveLoad(NISH, `${DIR}/${file}`).expect(file)
  for (let i = 0; i < names.length && i < verdicts.length && i < details.length; i++) {
    const fn = program.modules[0].fn(names[i])
    if (fn === null) {
      t.fail(names[i], `not in ${file}`)
      continue
    }
    const claim = proveClaim(program, fn, [], []).expect("z3")
    t.eqStr(names[i], claim.verdict, verdicts[i])
    t.contains(`${names[i]} says why`, claim.detail, details[i])
  }
}

export const main = (): i32 => {
  const t = new Suite("prove/loops")
  loopsVerdicts(
    t,
    "guessed-claims.ts",
    ["noneOver", "countsBoth", "comesDown", "turnsOnce", "countsOuter", "foundIsEven"],
    [CLAIM_PROVEN, CLAIM_PROVEN, CLAIM_PROVEN, CLAIM_PROVEN, CLAIM_PROVEN, CLAIM_PROVEN],
    ["", "", "", "", "", ""],
  )
  const unproven: string = "the invariants vector guessed for its loops do not prove it"
  loopsVerdicts(
    t,
    "guessed-not-claims.ts",
    ["neverAMillion", "sixteenAtMost", "stuckIsZero", "sumIsNotNegative", "turnsNoMore", "countsSlowly"],
    [CLAIM_UNKNOWN, CLAIM_BOUNDED, CLAIM_UNKNOWN, CLAIM_BOUNDED, CLAIM_UNKNOWN, CLAIM_UNKNOWN],
    [
      unproven,
      unproven,
      "no measure found for the loop at",
      unproven,
      unproven,
      "a loop in a loop, with no fixed number of turns",
    ],
  )
  return t.done()
}
