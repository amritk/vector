import { Suite } from "nish/testing"
import { outJsonRender } from "../../src/core/outjson"
import { CompareOutcome, CompareRow } from "../../src/prove/compare"
import { comparedJson, comparedText } from "../../src/prove/compared"
import { EquivResult } from "../../src/prove/equiv"

const comparedRow = (name: string, kind: string, verdict: string, detail: string): CompareRow =>
  new CompareRow("src/a.ts", name, kind, new EquivResult(verdict, detail))

/** An outcome with a row of each kind. */
const comparedOutcome = (): CompareOutcome => {
  const o = new CompareOutcome("0123456789abcdef", "src", 8)
  const same = comparedRow("same", "function", "SAME", "")
  same.exported = true
  same.through.push("src/b.ts#LIMIT")
  same.result.panicChanged = true
  const bounded = comparedRow("bounded", "function", "SAME_UP_TO_LENGTH", "why")
  bounded.isDirect = true
  const apart = comparedRow("apart", "function", "DIFFERS", "")
  apart.isDirect = true
  apart.params.push("n")
  apart.result.input.push("1")
  apart.result.before = "2"
  apart.result.after = "3"
  const blocked = comparedRow("blocked", "method", "UNSUPPORTED", "")
  blocked.isDirect = true
  for (let i = 0; i < 7; i++) {
    blocked.result.blockers.push(`blocker ${i}`)
  }
  o.functions.push(same)
  o.functions.push(bounded)
  o.functions.push(apart)
  o.functions.push(blocked)
  o.declarations.push(comparedRow("LIMIT", "constant", "CHANGED", ""))
  o.refused.push("after: src/c.ts: no")
  o.skipped.push("src/a_test.ts")
  o.ran = 1
  return o
}

const comparedTestText = (t: Suite): void => {
  const o = comparedOutcome()
  t.eqLines("the report", comparedText(o), [
    "SAME  src/a.ts  same",
    "  a panic may say something else than before, on the same inputs",
    "  unchanged itself; it reaches LIMIT in src/b.ts",
    "SAME up to length 8  src/a.ts  bounded",
    "  why",
    "DIFFERS  src/a.ts  apart",
    "  apart(1)",
    "  before: 2",
    "  after: 3",
    "UNSUPPORTED  src/a.ts  blocked",
    "  blocker 0",
    "  blocker 1",
    "  blocker 2",
    "  blocker 3",
    "  blocker 4",
    "  and 2 more, which --json lists",
    "CHANGED  src/a.ts  constant LIMIT",
    "UNSUPPORTED  after: src/c.ts: no",
    "",
    "1 of 4 touched functions are the same for every input",
    "1 more the same only for arrays of length 0..8, which does not pass",
    "the compiled programs answered as vector's model did on 1 input",
    "not compared: src/a_test.ts",
  ])
  const none = new CompareOutcome("0123456789abcdef", "", 8)
  t.eqLines("nothing touched", comparedText(none), ["no function is touched since 0123456789ab"])
  none.refused.push("after: src/c.ts: no")
  t.eqLines("nothing that could be read", comparedText(none), [
    "UNSUPPORTED  after: src/c.ts: no",
    "",
    "no function could be compared",
  ])
  o.mismatch = "src/a.ts: f(1): 1, not 2"
  t.eqLines("a mismatch leaves no verdict", comparedText(o), [
    "MISMATCH  src/a.ts: f(1): 1, not 2: this is a bug in vector, not in your program — please report it",
  ])
}

const comparedTestJson = (t: Suite): void => {
  const o = comparedOutcome()
  const text = outJsonRender(comparedJson(o, "main"))
  t.containsAll("the whole", text, [
    '"base": "main"',
    '"commit": "0123456789abcdef"',
    '"path": "src"',
    '"same": false',
    '"mismatch": null',
    '"ran": 1',
    '"after: src/c.ts: no"',
    '"src/a_test.ts"',
  ])
  t.contains(
    "a function that differs",
    text,
    `"verdict": "DIFFERS",
      "maxLength": null,
      "detail": "",
      "blockers": [],
      "input": [
        {
          "name": "n",
          "value": "1"
        }
      ],
      "before": "2",
      "after": "3",
      "panicMessageChanged": false,
      "changed": true,
      "through": []`,
  )
  t.contains("a bound is a number", text, '"verdict": "SAME_UP_TO_LENGTH",\n      "maxLength": 8')
  t.contains("no blocker is left out", text, '"blocker 6"')
  t.contains("a declaration", text, '"kind": "constant",\n      "exported": false,\n      "change": "CHANGED"')
  o.mismatch = "src/a.ts: f(1): 1, not 2"
  const wrong = outJsonRender(comparedJson(o, "main"))
  t.containsAll("a mismatch leaves no verdict", wrong, [
    '"functions": []',
    '"declarations": []',
    '"mismatch": "src/a.ts: f(1): 1, not 2"',
  ])
}

const comparedTestSame = (t: Suite): void => {
  const o = new CompareOutcome("", "", 8)
  t.ok("nothing touched is the same", o.isSame() && o.isDecided())
  o.functions.push(comparedRow("f", "function", "SAME", ""))
  o.declarations.push(comparedRow("LIMIT", "constant", "CHANGED", ""))
  t.ok("so is a constant no one can import", o.isSame())
  o.declarations[0].exported = true
  t.ok("not one they can", !o.isSame())
  t.ok("though what changed is known", o.isDecided())
  o.declarations[0].exported = false
  o.declarations[0].kind = "code"
  t.ok("nor what runs when the module is loaded", !o.isSame())
  const verdicts: string[] = ["SAME_UP_TO_LENGTH", "DIFFERS", "UNKNOWN", "UNSUPPORTED", "ADDED", "REMOVED", "RETYPED"]
  for (const verdict of verdicts) {
    const other = new CompareOutcome("", "", 8)
    other.functions.push(comparedRow("f", "function", "SAME", ""))
    other.functions.push(comparedRow("g", "function", verdict, ""))
    t.ok(`${verdict} is not`, !other.isSame())
    const isOpen = verdict === "SAME_UP_TO_LENGTH" || verdict === "UNKNOWN" || verdict === "UNSUPPORTED"
    t.eqBool(`whether ${verdict} is an answer`, other.isDecided(), !isOpen)
    other.functions.push(comparedRow("h", "function", "SAME", ""))
    t.eqBool(`whether ${verdict} is one before others`, other.isDecided(), !isOpen)
  }
  const refused = new CompareOutcome("", "", 8)
  refused.refused.push("x")
  t.ok("nor is a file nish cannot read", !refused.isSame() && !refused.isDecided())
  const wrong = new CompareOutcome("", "", 8)
  wrong.mismatch = "x"
  t.ok("nor a mismatch", !wrong.isSame() && !wrong.isDecided())
}

export const main = (): i32 => {
  const t = new Suite("prove/compared")
  comparedTestText(t)
  comparedTestJson(t)
  comparedTestSame(t)
  return t.done()
}
