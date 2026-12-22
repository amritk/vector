/**
 * `prove/ask` — one z3 run for `vector prove`, taken whole or refused.
 */

import { runZ3, Z3Run } from "../core/z3"

/**
 * Runs a script and refuses one z3 did not take whole: a rejected definition
 * would leave a query answering another question.
 *
 * @param script the SMT-LIB2 script
 * @param count how many queries it asks
 * @returns z3's answers, or `Err` when it could not run or rejected a line
 */
export const proveAsk = (script: string, count: i32): Result<Z3Run, string> => {
  const run = runZ3(script, count).orReturn()
  for (const e of run.errors) {
    // `(get-value)` after `unsat` or `unknown` has no model to read; that is no rejection.
    if (e.indexOf("model is not available") < 0) {
      return Err(`z3 rejected vector's script, a bug in vector: ${e}`)
    }
  }
  return Ok(run)
}
