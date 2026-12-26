import { Suite } from "nish/testing"
import { checkAddSample, Sample, SampleTable } from "../../../src/spec/check"
import { contractLoadFile } from "../../../src/spec/contract/contract"
import { ForallVar, Literal, LitKind } from "../../../src/spec/contract/types"
import {
  SHRINK_GO,
  SHRINK_NISH,
  SHRINK_NISH_BYTES,
  SHRINK_NISH_GAP,
  SHRINK_NISH_TEXT,
  SHRINK_PY,
  SHRINK_RS,
  SHRINK_TS,
  shrinkAlphabet,
  shrinkBits,
  shrinkDown,
  shrinkFn,
  shrinkLeast,
  shrinkTo,
  shrinkWanted,
} from "../../../src/spec/emit/shrink"

const shrinkIntVar = (type: string, min: string, max: string): ForallVar => {
  const v = new ForallVar()
  v.name = "n"
  v.type = type
  v.min = min
  v.max = max
  v.hasBounds = min !== ""
  return v
}

const shrinkTextVar = (alphabet: string[] | null): ForallVar => {
  const v = new ForallVar()
  v.name = "s"
  v.type = "string"
  v.minLen = 3
  v.maxLen = 9
  v.alphabet = alphabet
  return v
}

/** Checks what a variable shrinks towards, the order of its characters, and which programs carry a shrinker. */
export const main = (): i32 => {
  const t = new Suite("spec/emit shrink")

  // [type, min, max, what it shrinks towards]: 0 when it is allowed, else the bound nearest it.
  const towards: string[][] = [
    ["i32", "", "", "0"],
    ["i32", "-5", "5", "0"],
    ["i32", "0", "9", "0"],
    ["i32", "1", "9", "1"],
    ["i32", "-9", "0", "0"],
    ["i32", "-9", "-1", "-1"],
    ["i32", "100", "200", "100"],
    ["i32", "-200", "-100", "-100"],
    ["u8", "", "", "0"],
    ["u8", "7", "255", "7"],
    ["i64", "", "", "0"],
    ["i64", "-9223372036854775808", "-9223372036854775807", "-9223372036854775807"],
    ["i64", "9223372036854775806", "9223372036854775807", "9223372036854775806"],
    ["u64", "", "", "0"],
    ["u64", "5", "18446744073709551615", "5"],
    ["u64", "9223372036854775808", "18446744073709551615", "9223372036854775808"],
    ["u64", "18446744073709551615", "18446744073709551615", "18446744073709551615"],
  ]
  for (const r of towards) {
    t.eqStr(`${r[0]} from "${r[1]}" to "${r[2]}"`, shrinkTo(shrinkIntVar(r[0], r[1], r[2])), r[3])
  }

  t.eqI32("an integer is one number", shrinkLeast(shrinkIntVar("i32", "-9", "9")), 1)
  t.eqI32("a string keeps its shortest length", shrinkLeast(shrinkTextVar(null)), 3)

  t.eqStr("a signed value may be below", shrinkDown(shrinkIntVar("i64", "", ""), "v", "3"), "v < 3")
  t.eqStr("an unsigned one is not", shrinkDown(shrinkIntVar("u64", "", ""), "v", "3"), "false")

  const bits: string[][] = [
    ["0", "0"],
    ["-7", "-7"],
    ["9223372036854775807", "9223372036854775807"],
    ["9223372036854775808", "-9223372036854775808"],
    ["18446744073709551615", "-1"],
  ]
  for (const r of bits) {
    t.eqStr(`${r[0]} as an i64`, shrinkBits(r[0]), r[1])
  }

  // Digits, capitals, small letters, the rest, then controls; each once, by code.
  t.eqStr(
    "each kind in its place",
    shrinkAlphabet(shrinkTextVar(["z", "a", "~", "\n", " ", "Z", "A", "9", "0"])),
    "09AZaz ~\n",
  )
  t.eqStr("just outside each kind", shrinkAlphabet(shrinkTextVar(["/", ":", "@", "[", "`", "{", "\t"])), "/:@[`{\t")
  t.eqStr("a repeated character is there once", shrinkAlphabet(shrinkTextVar(["b", "a", "b"])), "ab")

  t.eqStr("a check's own function", shrinkFn("fails", "clause_P_a"), "fails_P_a")
  t.eqStr("any prefix", shrinkFn("_where", "clause_x"), "_where_x")

  // One sample is what puts the shrinker in a program.
  const c = contractLoadFile("contracts/example-hex.json").expect("load")
  t.ok("no sample, no shrinker", !shrinkWanted(c, new SampleTable()))
  const other = new SampleTable()
  checkAddSample(other, new Sample("V1", [new Literal(LitKind.Hex, "00")], "by hand"))
  t.ok("a sample of no property, no shrinker", !shrinkWanted(c, other))
  const table = new SampleTable()
  checkAddSample(table, new Sample("P-ENC-LEN", [new Literal(LitKind.Hex, "00")], "by hand"))
  t.ok("one sampled property, a shrinker", shrinkWanted(c, table))

  // Every language stops at the limit the guide states, and reads one switch.
  const limits: string[][] = [
    ["nish", SHRINK_NISH, "SHRINK_TRIES: u32 = 500;"],
    ["python", SHRINK_PY, "_SHRINK_TRIES = 500\n"],
    ["rust", SHRINK_RS, "_SHRINK_TRIES: u32 = 500;"],
    ["go", SHRINK_GO, "_shrinkTries = 500\n"],
    ["typescript", SHRINK_TS, "_SHRINK_TRIES = 500\n"],
  ]
  for (const r of limits) {
    t.contains(`${r[0]}'s limit`, r[1], r[2])
    t.contains(`${r[0]}'s switch`, r[1], "VECTOR_NO_SHRINK")
  }
  t.contains("the integers' part", SHRINK_NISH_GAP, "const shrinkGap = ")
  t.contains("the bytes' part", SHRINK_NISH_BYTES, "const shrinkToBytes = ")
  t.contains("the strings' part", SHRINK_NISH_TEXT, "const shrinkQuote = ")
  return t.done()
}
