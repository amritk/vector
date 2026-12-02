import { Suite } from "nish/testing"
import { toHex } from "../../../src/core/hex"
import { Literal, LitKind } from "../../../src/spec/contract/types"
import { sampleLiteral } from "../../../src/spec/sample/eval"

/** A hex literal: `hex` repeated `n` times. */
const slRun = (hex: string, n: i32): Literal => {
  const lit = new Literal(LitKind.Hex, hex)
  lit.repeat = n
  return lit
}

/** Checks that the sampler expands a repeated hex literal to its full bytes. */
export const main = (): i32 => {
  const t = new Suite("spec/sample literal")
  const three = sampleLiteral(slRun("6162", 3)).expect("three")
  t.eqI64("a run of 3: length", toI64(three.bytes.length), toI64(6))
  t.eqStr("a run of 3: bytes", toHex(three.bytes), "616261626162")
  const one = sampleLiteral(slRun("6162", 1)).expect("one")
  t.eqStr("a run of 1: bytes", toHex(one.bytes), "6162")
  const million = sampleLiteral(slRun("61", 1000000)).expect("million")
  t.eqI64("a run of 1000000: length", toI64(million.bytes.length), toI64(1000000))
  let all = true
  for (const b of million.bytes) {
    if (b !== 0x61) {
      all = false
    }
  }
  t.ok("a run of 1000000: every byte is the run's", all)
  return t.done()
}
