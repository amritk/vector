/**
 * `prove/compared` — what `vector prove --base` prints: a line for each touched
 * function, or the same as JSON for a program to read.
 */

import {
  OutJson,
  outJsonArray,
  outJsonBool,
  outJsonInt,
  outJsonNull,
  outJsonObject,
  outJsonString,
  outJsonStrings,
} from "../core/outjson"
import { CompareOutcome, CompareRow } from "./compare"
import { EQUIV_BOUNDED, EQUIV_DIFFERS, EQUIV_SAME } from "./equiv"

/** How many of a function's blockers are printed: one that reaches far can have hundreds. */
const COMPARED_BLOCKERS: i32 = 5

/** `1 input`, `2 inputs`. */
const comparedCount = (n: i32, one: string, many: string): string => `${n} ${n === 1 ? one : many}`

/** A changed declaration as it is read: `LIMIT in src/limits.ts`. */
const comparedReached = (key: string): string => {
  const at = toI32(key.indexOf("#"))
  return at < 0 ? key : `${key.substring(toI32(toU32(at) + 1))} in ${key.substring(0, at)}`
}

/** An input as it is printed: with the parameters' names when one is given another's array. */
const comparedInput = (row: CompareRow): string[] => {
  const input = row.result.input
  let isShared = false
  for (const value of input) {
    isShared = isShared || row.params.indexOf(value) >= 0
  }
  const out: string[] = []
  for (let i = 0; i < input.length; i++) {
    out.push(isShared && i < row.params.length ? `${row.params[i]} = ${input[i]}` : input[i])
  }
  return out
}

/** The lines under a row's own. */
const comparedDetails = (row: CompareRow): string[] => {
  const r = row.result
  const out: string[] = []
  if (r.verdict === EQUIV_DIFFERS) {
    out.push(`${row.name}(${comparedInput(row).join(", ")})`)
    out.push(`before: ${r.before}`)
    out.push(`after: ${r.after}`)
  }
  if (r.detail.length > 0) {
    out.push(r.detail)
  }
  let hidden: i32 = 0
  for (let i = 0; i < r.blockers.length; i++) {
    if (i < COMPARED_BLOCKERS) {
      out.push(r.blockers[i])
    } else {
      hidden++
    }
  }
  if (hidden > 0) {
    out.push(`and ${hidden} more, which --json lists`)
  }
  if (r.panicChanged) {
    out.push("a panic may say something else than before, on the same inputs")
  }
  if (!row.isDirect && row.through.length > 0) {
    const named: string[] = []
    for (const key of row.through) {
      named.push(comparedReached(key))
    }
    out.push(`unchanged itself; it reaches ${named.join(", ")}`)
  }
  return out
}

/** The verdict as it is printed: one that holds up to a length says so. */
const comparedVerdict = (verdict: string, maxLength: i32): string =>
  verdict === EQUIV_BOUNDED ? `SAME up to length ${maxLength}` : verdict

/** The last lines: how many are the same, and what was not looked at. */
const comparedTotals = (o: CompareOutcome, out: string[]): void => {
  const same: string[] = []
  const bounded: string[] = []
  const all = toI32(o.functions.length)
  for (const row of o.functions) {
    if (row.result.verdict === EQUIV_SAME) {
      same.push(row.name)
    } else if (row.result.verdict === EQUIV_BOUNDED) {
      bounded.push(row.name)
    }
  }
  out.push(
    all === 0
      ? o.refused.length > 0
        ? "no function could be compared"
        : `no function is touched since ${o.commit.substring(0, 12)}`
      : `${same.length} of ${comparedCount(all, "touched function is", "touched functions are")} the same for every input`,
  )
  if (bounded.length > 0) {
    out.push(`${bounded.length} more the same only for arrays of length 0..${o.maxLength}, which does not pass`)
  }
  if (o.ran > 0) {
    out.push(`the compiled programs answered as vector's model did on ${comparedCount(o.ran, "input", "inputs")}`)
  }
  if (o.skipped.length > 0) {
    out.push(`not compared: ${o.skipped.join(", ")}`)
  }
}

/**
 * The report as lines of text.
 *
 * @param o what was found
 * @returns the lines
 */
export const comparedText = (o: CompareOutcome): string[] => {
  const out: string[] = []
  // The verdicts are about a model that is wrong here, so none is printed.
  if (o.mismatch.length > 0) {
    out.push(`MISMATCH  ${o.mismatch}: this is a bug in vector, not in your program — please report it`)
    return out
  }
  for (const row of o.functions) {
    out.push(`${comparedVerdict(row.result.verdict, o.maxLength)}  ${row.module}  ${row.name}`)
    for (const line of comparedDetails(row)) {
      out.push(`  ${line}`)
    }
  }
  for (const row of o.declarations) {
    out.push(`${row.result.verdict}  ${row.module}  ${row.kind} ${row.name}`)
    for (const line of comparedDetails(row)) {
      out.push(`  ${line}`)
    }
  }
  for (const why of o.refused) {
    out.push(`UNSUPPORTED  ${why}`)
  }
  if (out.length > 0) {
    out.push("")
  }
  comparedTotals(o, out)
  return out
}

/** A text, or null for "". */
const comparedTextOrNull = (text: string): OutJson => (text.length > 0 ? outJsonString(text) : outJsonNull())

/** One function as JSON. */
const comparedFunctionJson = (row: CompareRow, maxLength: i32): OutJson => {
  const r = row.result
  const input = outJsonArray()
  for (let i = 0; i < r.input.length; i++) {
    const value = r.input[i]
    input.add(
      outJsonObject()
        .put("name", outJsonString(i < row.params.length ? row.params[i] : ""))
        .put("value", outJsonString(value)),
    )
  }
  return outJsonObject()
    .put("function", outJsonString(row.name))
    .put("module", outJsonString(row.module))
    .put("kind", outJsonString(row.kind))
    .put("exported", outJsonBool(row.exported))
    .put("verdict", outJsonString(r.verdict))
    .put("maxLength", r.verdict === EQUIV_BOUNDED ? outJsonInt(maxLength) : outJsonNull())
    .put("detail", outJsonString(r.detail))
    .put("blockers", outJsonStrings(r.blockers))
    .put("input", input)
    .put("before", comparedTextOrNull(r.before))
    .put("after", comparedTextOrNull(r.after))
    .put("panicMessageChanged", outJsonBool(r.panicChanged))
    .put("changed", outJsonBool(row.isDirect))
    .put("through", outJsonStrings(row.through))
}

/**
 * The report as JSON.
 *
 * @param o what was found
 * @param base the ref compared with, as it was given
 * @returns an object that names every touched function and its verdict
 */
export const comparedJson = (o: CompareOutcome, base: string): OutJson => {
  const functions = outJsonArray()
  const declarations = outJsonArray()
  // The verdicts are about a model that is wrong here, so none is given.
  const isSound = o.mismatch.length === 0
  for (const row of o.functions) {
    if (isSound) {
      functions.add(comparedFunctionJson(row, o.maxLength))
    }
  }
  for (const row of o.declarations) {
    if (isSound) {
      declarations.add(
        outJsonObject()
          .put("name", outJsonString(row.name))
          .put("module", outJsonString(row.module))
          .put("kind", outJsonString(row.kind))
          .put("exported", outJsonBool(row.exported))
          .put("change", outJsonString(row.result.verdict))
          .put("detail", outJsonString(row.result.detail))
          .put("through", outJsonStrings(row.through)),
      )
    }
  }
  return outJsonObject()
    .put("base", outJsonString(base))
    .put("commit", outJsonString(o.commit))
    .put("path", outJsonString(o.scope))
    .put("maxLength", outJsonInt(o.maxLength))
    .put("decided", outJsonBool(o.isDecided()))
    .put("same", outJsonBool(o.isSame()))
    .put("mismatch", comparedTextOrNull(o.mismatch))
    .put("functions", functions)
    .put("declarations", declarations)
    .put("refused", outJsonStrings(o.refused))
    .put("skipped", outJsonStrings(o.skipped))
    .put("ran", outJsonInt(o.ran))
}
