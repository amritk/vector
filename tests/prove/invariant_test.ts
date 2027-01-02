// The loops here are written as SMT terms by hand, the way any reader of
// programs could hand them over: nothing in this file reads a program.

import { Suite } from "nish/testing"
import { ProcessResult } from "../../src/core/process"
import { z3Verdicts } from "../../src/core/z3"
import {
  InvariantAnswer,
  InvariantLoop,
  InvariantPath,
  InvariantStated,
  InvariantVar,
  invariantGaveUp,
  invariantSolve,
  invariantSolveWithin,
} from "../../src/prove/invariant"

const WORD: string = "(_ BitVec 32)"
const LONG: string = "(_ BitVec 64)"

/** `quicRecoveryCbrt`: `lo = 0`, `hi = 40000`, `while (hi - lo > 1)`, and `mid` replaces one of them. */
const cubeRoot = (low: string, compare: string): InvariantLoop => {
  const loop = new InvariantLoop("recovery.ts:10", "test")
  loop.before.push(`(declare-const cube ${LONG})`)
  loop.entered = "(bvult cube (_ bv64000000000000 64))"
  loop.vars.push(new InvariantVar("lo", "v1", LONG, false, "(_ bv0 64)"))
  loop.vars.push(new InvariantVar("hi", "v2", LONG, false, "(_ bv40000 64)"))
  loop.turn.push("(define-fun test () Bool (bvugt (bvsub v2 v1) (_ bv1 64)))")
  loop.turn.push(`(define-fun mid () ${LONG} (bvudiv (bvadd v1 v2) (_ bv2 64)))`)
  loop.turn.push(`(define-fun small () Bool (${compare} (bvmul (bvmul mid mid) mid) cube))`)
  loop.paths.push(new InvariantPath("small", [low, "v2"], ""))
  loop.paths.push(new InvariantPath("(not small)", ["v1", "mid"], ""))
  return loop
}

const CUBE_INVARIANT: string =
  "(and (bvult v1 v2) (bvule v2 (_ bv40000 64)) (bvule (bvmul (bvmul v1 v1) v1) cube) (bvult cube (bvmul (bvmul v2 v2) v2)))"

/** The cube root with the invariant and the measure its source states. */
const cubeRootStated = (low: string, compare: string): InvariantLoop => {
  const loop = cubeRoot(low, compare)
  loop.invariants.push(new InvariantStated("cbrtInvariant", "recovery.ts:3", CUBE_INVARIANT, false))
  loop.measure = new InvariantStated("cbrtMeasure", "recovery.ts:7", "(bvsub v2 v1)", false)
  return loop
}

const BYTE_AT: string = "(select bytes v1)"

/** `httpFieldValueValid`: `for (i = 0; i < len; i++)` that returns at a byte the value may not hold. */
const fieldValue = (refused: string): InvariantLoop => {
  const loop = new InvariantLoop("field.ts:4", "(bvult v1 len)")
  loop.before.push("(declare-const bytes (Array (_ BitVec 32) (_ BitVec 8)))")
  loop.before.push(`(declare-const len ${WORD})`)
  loop.vars.push(new InvariantVar("i", "v1", WORD, false, "(_ bv0 32)"))
  loop.turn.push(`(define-fun c () (_ BitVec 8) ${BYTE_AT})`)
  loop.turn.push(`(define-fun bad () Bool ${refused})`)
  loop.turn.push(`(define-fun next () ${WORD} (bvadd v1 (_ bv1 32)))`)
  loop.paths.push(new InvariantPath("bad", [], "return"))
  loop.paths.push(new InvariantPath("(not bad)", ["next"], ""))
  return loop
}

/** A loop over one 32-bit counter from `entry`, with `n` known before it. */
const counter = (signed: boolean, entry: string, test: string, next: string): InvariantLoop => {
  const loop = new InvariantLoop("c.ts:2", test)
  loop.before.push(`(declare-const n ${WORD})`)
  loop.vars.push(new InvariantVar("i", "v1", WORD, signed, entry))
  loop.paths.push(new InvariantPath("true", [next], ""))
  return loop
}

const UP: string = "(bvadd v1 (_ bv1 32))"
const DOWN: string = "(bvsub v1 (_ bv1 32))"

/** `for (i = 0; i < n; i++)` */
const upTo = (): InvariantLoop => counter(false, "(_ bv0 32)", "(bvult v1 n)", UP)

const withInvariant = (loop: InvariantLoop, term: string): InvariantLoop => {
  loop.invariants.push(new InvariantStated("inv", "c.ts:1", term, false))
  return loop
}

const withMeasure = (loop: InvariantLoop, term: string, signed: boolean): InvariantLoop => {
  loop.measure = new InvariantStated("left", "c.ts:1", term, signed)
  return loop
}

/** What `invariantSolve` makes of a loop, on one line per part: why not and where, or the measure, the facts and the rest. */
const told = (loop: InvariantLoop): string => {
  const r = invariantSolve(loop)
  return r.isErr() ? `Err ${r.error}` : toldOf(r.value)
}

const toldOf = (a: InvariantAnswer): string => {
  if (a.reason === "") {
    return `measure ${a.measure}\nfacts ${a.facts.join(" ")}\nafter ${a.after.join(" ")}`
  }
  const none = a.facts.length === 0 && a.after.length === 0 && a.measure === ""
  return `${a.reason}\n${a.name} | ${a.step} | ${a.place}${none ? "" : "\nbut it has facts"}`
}

/** What is told of a loop whose stated invariant `inv` or measure `left` fails. */
const fails = (name: string, step: string, reason: string): string => `${reason}\n${name} | ${step} | c.ts:1`

const NO_MEASURE: string = "no measure found for the loop at c.ts:2\n |  | c.ts:2"

const testCubeRoot = (t: Suite): void => {
  t.eqStr(
    "cube root: the stated invariant and measure hold",
    told(cubeRootStated("mid", "bvule")),
    [
      "measure (bvsub v2 v1)",
      `facts (bvult v1 v2) (bvule v2 (_ bv40000 64)) (bvule (bvmul (bvmul v1 v1) v1) cube) (bvult cube (bvmul (bvmul v2 v2) v2)) (bvuge v1 (_ bv0 64)) (bvuge (bvsub v2 v1) (_ bv1 64))`,
      "after (not test) (= v2 (bvadd v1 (_ bv1 64)))",
    ].join("\n"),
  )
  const broken =
    "cbrtInvariant does not hold after a turn of the loop at recovery.ts:10\ncbrtInvariant | after a turn | recovery.ts:3"
  t.eqStr(
    "cube root: lo = mid + 1 breaks the invariant",
    told(cubeRootStated("(bvadd mid (_ bv1 64))", "bvule")),
    broken,
  )
  t.eqStr("cube root: < for <= breaks the invariant", told(cubeRootStated("mid", "bvult")), broken)
  t.eqStr(
    "cube root: with nothing stated no measure is found",
    told(cubeRoot("mid", "bvule")),
    "no measure found for the loop at recovery.ts:10\n |  | recovery.ts:10",
  )
  const stuck = cubeRootStated("v1", "bvule")
  t.eqStr(
    "cube root: a turn that keeps lo can change nothing",
    told(stuck),
    "cbrtMeasure is not always smaller after a turn of the loop at recovery.ts:10\ncbrtMeasure | after a turn | recovery.ts:7",
  )
}

const testFieldValue = (t: Suite): void => {
  const noneWhere = (range: string): string =>
    `(forall ((earlier (_ BitVec 32))) (=> (and ${range}) (not (let ((v1 earlier)) (let ((c (select bytes v1))) (let ((bad (or (= c #x00) (= c #x0a) (= c #x0d)))) bad))))))`
  const noneBefore = noneWhere("(bvule (_ bv0 32) earlier) (bvult earlier v1)")
  const noneAfter = noneWhere("(bvult v1 earlier) (bvule earlier (_ bv0 32))")
  const found = "(or (= c #x00) (= c #x0a) (= c #x0d))"
  const byte = told(fieldValue(found))
  t.eqStr(
    "bytes: i is bounded, and no earlier byte was refused",
    byte,
    [
      "measure (bvsub len v1)",
      `facts (bvuge v1 (_ bv0 32)) (bvule v1 len) ${noneBefore} ${noneAfter}`,
      "after (not (bvult v1 len))",
    ].join("\n"),
  )
  // What a reader proves from the facts after the loop: every byte is allowed.
  const proves = (refused: string): InvariantLoop => {
    const loop = fieldValue(refused)
    loop.invariants.push(
      new InvariantStated(
        "allowed",
        "field.ts:1",
        `(forall ((k ${WORD})) (=> (bvult k v1) (not (or (= (select bytes k) #x00) (= (select bytes k) #x0a) (= (select bytes k) #x0d)))))`,
        false,
      ),
    )
    return loop
  }
  t.ok("bytes: the stated conformance holds", told(proves(found)).startsWith("measure (bvsub len v1)\n"))
  t.eqStr(
    "bytes: CR let through breaks it",
    told(proves("(or (= c #x00) (= c #x0a))")),
    "allowed does not hold after a turn of the loop at field.ts:4\nallowed | after a turn | field.ts:1",
  )
}

const loopRow = (t: Suite, name: string, loop: InvariantLoop, want: string): void => {
  t.eqStr(name, told(loop), want)
}

/** A loop that counts up, with `line` added to its turn. */
const lineRow = (t: Suite, line: string, want: string): void => {
  const loop = upTo()
  loop.turn.push(line)
  t.eqStr(`refused: ${line}`, told(loop), want)
}

const testGuesses = (t: Suite): void => {
  loopRow(
    t,
    "guess: a counter that goes up to an unsigned n",
    upTo(),
    "measure (bvsub n v1)\nfacts (bvuge v1 (_ bv0 32)) (bvule v1 n)\nafter (not (bvult v1 n))",
  )
  loopRow(
    t,
    "guess: a counter that goes down to 0",
    counter(false, "n", "(bvugt v1 (_ bv0 32))", DOWN),
    "measure (bvsub v1 (_ bv0 32))\nfacts (bvule v1 n) (bvuge v1 (_ bv0 32))\nafter (not (bvugt v1 (_ bv0 32)))",
  )
  // Only a signed measure can go to -1, and it may: no turn starts there.
  loopRow(
    t,
    "guess: a signed counter that ends below 0",
    counter(true, "n", "(bvsge v1 (_ bv0 32))", DOWN),
    "measure (bvsub v1 (_ bv0 32))\nfacts (bvsle v1 n)\nafter (not (bvsge v1 (_ bv0 32)))",
  )
  loopRow(
    t,
    "guess: a test for not equal",
    counter(true, "(_ bv0 32)", "(not (= v1 (_ bv8 32)))", UP),
    "measure (bvsub (_ bv8 32) v1)\nfacts (bvsge v1 (_ bv0 32)) (bvsle v1 (_ bv8 32))\nafter (not (not (= v1 (_ bv8 32))))",
  )
  loopRow(
    t,
    "guess: a test for not equal, the other way round",
    counter(false, "(_ bv0 32)", "(not (= (_ bv8 32) v1))", UP),
    "measure (bvsub (_ bv8 32) v1)\nfacts (bvuge v1 (_ bv0 32)) (bvuge (_ bv8 32) v1)\nafter (not (not (= (_ bv8 32) v1)))",
  )
  loopRow(
    t,
    "guess: a counter that stays equal never ends",
    counter(false, "(_ bv0 32)", "(bvult v1 n)", "v1"),
    NO_MEASURE,
  )
  loopRow(t, "guess: <= the highest value never ends", counter(false, "(_ bv0 32)", "(bvule v1 n)", UP), NO_MEASURE)
  loopRow(
    t,
    "guess: a step of 2 can wrap past n",
    counter(true, "(_ bv0 32)", "(bvslt v1 n)", "(bvadd v1 (_ bv2 32))"),
    NO_MEASURE,
  )
  loopRow(t, "guess: a loop that tests nothing never ends", counter(false, "n", "true", UP), NO_MEASURE)

  const byTwo = counter(true, "(_ bv0 32)", "(bvslt v1 n)", "(bvadd v1 (_ bv2 32))")
  byTwo.paths = [
    new InvariantPath("(bvsgt v1 (_ bv2147483645 32))", [], "panic"),
    new InvariantPath("(bvsle v1 (_ bv2147483645 32))", ["(bvadd v1 (_ bv2 32))"], ""),
  ]
  const two = told(byTwo)
  t.ok("guess: a step of 2 that panics for a wrap ends, its bound overshot", two.startsWith("measure (bvsub n v1)\n"))
  t.ok("guess: and is not said to stay at or below n", two.indexOf("(bvsle v1 n)") < 0)

  loopRow(
    t,
    "guess: what the entry value and the test both suggest is one fact",
    counter(false, "(_ bv0 32)", "(= v1 (_ bv0 32))", UP),
    "measure (bvsub (_ bv0 32) v1)\nfacts (bvuge v1 (_ bv0 32))\nafter (not (= v1 (_ bv0 32)))",
  )
  // `n - v1` shrinks in this signedness only, and goes below zero before the loop is left.
  const sinks = counter(true, "(_ bv8 32)", "(not (= v1 (_ bv5 32)))", "(bvsub v1 (_ bv2 32))")
  sinks.paths = [
    new InvariantPath("(bvslt v1 (_ bv4294967196 32))", [], "break"),
    new InvariantPath("(bvsge v1 (_ bv4294967196 32))", ["(bvsub v1 (_ bv2 32))"], ""),
  ]
  loopRow(t, "guess: a signed measure that goes below zero is not one", sinks, NO_MEASURE)
  // Only a comparison says what two sides have to do with each other.
  loopRow(
    t,
    "guess: an implication in the test is no comparison",
    counter(false, "(_ bv0 32)", "(and (bvult v1 n) (=> (bvult v1 n) (bvult v1 n)))", UP),
    "measure (bvsub n v1)\nfacts (bvuge v1 (_ bv0 32)) (bvule v1 n)\nafter (not (and (bvult v1 n) (=> (bvult v1 n) (bvult v1 n))))",
  )
  const flag = counter(false, "(_ bv0 32)", "(and (bvult v1 n) (= v2 true))", UP)
  flag.vars.push(new InvariantVar("go", "v2", "Bool", false, "true"))
  flag.paths = [new InvariantPath("true", [UP, "v2"], "")]
  loopRow(
    t,
    "guess: nor is an equality of truth values",
    flag,
    "measure (bvsub n v1)\nfacts (bvuge v1 (_ bv0 32)) (bvule v1 n)\nafter (not (and (bvult v1 n) (= v2 true)))",
  )

  const never = upTo()
  never.paths = [new InvariantPath("true", [], "break")]
  t.ok("guess: a loop no path goes on in needs no measure", told(never).startsWith("measure \nfacts "))
}

const testSeveral = (t: Suite): void => {
  // for (i = 0, j = n; i < j; i++, j--), by way of a name and a conjunction.
  const meet = new InvariantLoop("c.ts:2", "go")
  meet.before.push(`(declare-const n ${WORD})`)
  meet.before.push("(declare-datatypes ((Pair 0)) (((pair (one Bool)))))")
  meet.vars.push(new InvariantVar("i", "v1", WORD, false, "(_ bv0 32)"))
  meet.vars.push(new InvariantVar("j", "v2", WORD, false, "n"))
  meet.vars.push(new InvariantVar("seen", "v3", "Bool", false, "false"))
  meet.turn.push("(define-fun low () Bool (bvult v1 v2))")
  meet.turn.push("(define-fun go () Bool (ite low (not v3) false))")
  meet.paths.push(new InvariantPath("true", [UP, "v2", "v3"], ""))
  t.eqStr(
    "several: two variables that meet are equal after the loop",
    told(meet),
    [
      "measure (bvsub v2 v1)",
      "facts (bvuge v1 (_ bv0 32)) (bvuge v2 n) (bvule v2 n) (bvule v1 v2)",
      "after (not go)",
    ].join("\n"),
  )
  // Without `seen` in the test, only the meeting ends it.
  meet.turn = ["(define-fun low () Bool (bvult v1 v2))", "(define-fun go () Bool (and low true))"]
  t.ok("several: the equality holds when only it ends the loop", told(meet).endsWith("after (not go) (= v1 v2)"))

  // Counts with the second variable alone, and leaves by the last path, or when a flag is set.
  const last = new InvariantLoop("c.ts:2", "(or (not (= v2 n)) false)")
  last.before = ["(declare-const xs (Array (_ BitVec 32) (_ BitVec 32)))", `(declare-const n ${WORD})`]
  last.vars.push(new InvariantVar("seen", "v1", "Bool", false, "false"))
  last.vars.push(new InvariantVar("i", "v2", WORD, false, "(_ bv0 32)"))
  last.vars.push(new InvariantVar("odd", "v3", "Bool", false, "false"))
  last.paths = [
    new InvariantPath("v1", [], "return"),
    new InvariantPath("(and (not v1) (not (= (select xs v2) n)))", ["v1", "(bvadd v2 (_ bv1 32))", "(not v3)"], ""),
    new InvariantPath("(and (not v1) (= (select xs v2) n))", [], "return"),
  ]
  const lastTold = told(last)
  t.ok("several: the distance to what the second variable must reach", lastTold.startsWith("measure (bvsub n v2)\n"))
  t.ok("several: the last exit was not taken earlier", lastTold.indexOf("(bvult earlier v2)") < 0)
  last.paths[2] = new InvariantPath("(= (select xs v2) n)", [], "return")
  t.ok("several: and is known when it turns on the counter", told(last).indexOf("(bvult earlier v2)") > 0)
  t.ok("several: flags are not compared as numbers", lastTold.endsWith("\nafter (not (or (not (= v2 n)) false))"))

  const many = new InvariantLoop("c.ts:2", "(bvult v0 (_ bv9 32))")
  const next: string[] = ["(bvadd v0 (_ bv1 32))"]
  many.vars.push(new InvariantVar("i", "v0", WORD, false, "(_ bv0 32)"))
  for (let i = 1; i < 40; i++) {
    many.vars.push(new InvariantVar(`x${i}`, `v${i}`, WORD, false, "(_ bv7 32)"))
    next.push(`v${i}`)
  }
  many.paths.push(new InvariantPath("true", next, ""))
  const capped = told(many)
  t.ok("several: the 64th guess is made", capped.indexOf("(bvule v31 (_ bv7 32))") > 0)
  t.ok("several: the 65th is not", capped.indexOf("(bvuge v32 (_ bv7 32))") < 0)
  t.ok("several: and the measure is found all the same", capped.startsWith("measure (bvsub (_ bv9 32) v0)\n"))
}

const testLeaves = (t: Suite): void => {
  // Down from n, and out at the first k for which the array holds 0.
  const search = counter(false, "n", "(bvugt v1 (_ bv0 32))", DOWN)
  search.before.push("(declare-const xs (Array (_ BitVec 32) (_ BitVec 32)))")
  search.paths = [
    new InvariantPath("(= (select xs v1) (_ bv0 32))", [], "return"),
    new InvariantPath("(not (= (select xs v1) (_ bv0 32)))", [DOWN], ""),
  ]
  const passed = `(forall ((k ${WORD})) (=> (and (bvult v1 k) (bvule k n)) (not (= (select xs k) (_ bv0 32)))))`
  t.ok(
    "leaves: a search downwards knows what it passed",
    told(search).indexOf("(bvult v1 earlier) (bvule earlier n)") > 0,
  )
  withInvariant(search, passed)
  t.ok("leaves: and so does the stated invariant", told(search).startsWith("measure "))

  // What it starts from has the name that the guess would bind.
  const named = counter(false, "earlier_", "(bvugt v1 (_ bv0 32))", DOWN)
  named.before = search.before.slice(0)
  named.before.push(`(declare-const earlier_ ${WORD})`)
  named.paths = search.paths
  t.ok(
    "leaves: the name a guess binds is not one the loop uses",
    told(named).indexOf(
      "(forall ((earlier__ (_ BitVec 32))) (=> (and (bvult v1 earlier__) (bvule earlier__ earlier_))",
    ) > 0,
  )

  // Signed, it starts below zero, where an unsigned range would be another one.
  const below = counter(true, "(_ bv4294967291 32)", "(bvslt v1 (_ bv5 32))", UP)
  below.before.push("(declare-const xs (Array (_ BitVec 32) (_ BitVec 32)))")
  below.paths = [
    new InvariantPath("(= (select xs v1) (_ bv0 32))", [], "return"),
    new InvariantPath("(not (= (select xs v1) (_ bv0 32)))", [UP], ""),
  ]
  withInvariant(
    below,
    `(forall ((k ${WORD})) (=> (and (bvsle (_ bv4294967291 32) k) (bvslt k v1)) (not (= (select xs k) (_ bv0 32)))))`,
  )
  const signed = told(below)
  t.ok(
    "leaves: a signed search from below zero knows what it passed",
    signed.indexOf("(bvsle (_ bv4294967291 32) earlier) (bvslt earlier v1)") > 0,
  )
  t.ok("leaves: and not more than that", signed.indexOf("(bvslt v1 earlier) (bvsle earlier (_ bv4294967291 32))") > 0)

  // `while (i !== r)`, where every turn leaves `r` open: it need not end.
  const chased = counter(false, "(_ bv0 32)", "(not (= v1 r))", UP)
  chased.turn.push(`(declare-const r ${WORD})`)
  loopRow(t, "leaves: a test against an open value gives no measure", chased, NO_MEASURE)
  // The distance to `r` shrinks in a turn, but the next turn has another `r`.
  chased.test = "(bvult v1 r)"
  loopRow(t, "leaves: nor does the distance to one", chased, NO_MEASURE)

  // A turn asserts that `r` is below n, but at the exit no turn has run: n can be 0.
  const unrun = upTo()
  unrun.vars.push(new InvariantVar("j", "v2", WORD, false, "(_ bv5 32)"))
  unrun.turn = [`(declare-const r ${WORD})`, "(assert (bvult r n))"]
  unrun.paths = [new InvariantPath("true", [UP, UP], "")]
  withInvariant(unrun, "(ite (= v1 (_ bv0 32)) (= v2 (_ bv5 32)) (= v2 v1))")
  t.ok(
    "leaves: what a turn asserts is not known where the test fails",
    told(unrun).endsWith("\nafter (not (bvult v1 n))"),
  )

  // The value the exit turns on is open: nothing says it was the same on an earlier turn.
  const open = fieldValue("(= c other)")
  open.turn = ["(declare-const other (_ BitVec 8))", "(assert (not (= other #x00)))"]
  open.turn.push(`(define-fun c () (_ BitVec 8) ${BYTE_AT})`)
  open.turn.push("(define-fun bad () Bool (= c other))")
  open.turn.push(`(define-fun next () ${WORD} (bvadd v1 (_ bv1 32)))`)
  const opened = told(open)
  t.ok("leaves: an exit on an open value is understood", opened.startsWith("measure (bvsub len v1)\n"))
  t.ok("leaves: and says nothing of earlier turns", opened.indexOf("forall") < 0)
  t.ok(
    "leaves: what the turn asserts of an open value is used",
    told(withMeasure(opensTo("(assert (= step (_ bv1 32)))"), "(bvsub n v1)", false)).startsWith("measure "),
  )
  // Neither assert is enough by itself.
  const two = opensTo("(assert (bvuge step (_ bv1 32)))")
  two.turn.push("(assert (bvule step (_ bv1 32)))")
  t.ok("leaves: and so is all it asserts", told(withMeasure(two, "(bvsub n v1)", false)).startsWith("measure "))
  t.eqStr(
    "leaves: an open value can be any",
    told(withMeasure(opensTo("(assert true)"), "(bvsub n v1)", false)),
    fails("left", "after a turn", "left is not always smaller after a turn of the loop at c.ts:2"),
  )
}

/** Counts up to `n` by a value the turn leaves open. */
const opensTo = (says: string): InvariantLoop => {
  const loop = counter(false, "(_ bv0 32)", "(bvult v1 n)", "(bvadd v1 step)")
  loop.turn = [`(declare-const step ${WORD})`, says]
  return loop
}

const testStated = (t: Suite): void => {
  const entry = "inv does not hold on entry to the loop at c.ts:2"
  const turn = "inv does not hold after a turn of the loop at c.ts:2"
  loopRow(t, "stated: false on entry", withInvariant(upTo(), "(bvugt v1 (_ bv0 32))"), fails("inv", "on entry", entry))
  loopRow(
    t,
    "stated: broken by a turn",
    withInvariant(upTo(), "(bvult v1 (_ bv5 32))"),
    fails("inv", "after a turn", turn),
  )
  loopRow(
    t,
    "stated: broken in its second part",
    withInvariant(upTo(), "(and (bvule v1 n) (bvult v1 (_ bv5 32)))"),
    fails("inv", "after a turn", turn),
  )
  loopRow(
    t,
    "stated: false on entry in the second part of an ite",
    withInvariant(upTo(), "(ite (bvule v1 n) (= v1 n) false)"),
    fails("inv", "on entry", entry),
  )
  loopRow(
    t,
    "stated: false on entry in the condition of an ite",
    withInvariant(upTo(), "(ite (= v1 n) (bvule v1 n) false)"),
    fails("inv", "on entry", entry),
  )
  // Split, this one would say that v1 stays 0.
  loopRow(
    t,
    "stated: an ite that is no conjunction stays whole",
    withInvariant(upTo(), "(ite (= v1 (_ bv0 32)) true (bvule v1 n))"),
    "measure (bvsub n v1)\nfacts (ite (= v1 (_ bv0 32)) true (bvule v1 n)) (bvuge v1 (_ bv0 32)) (bvule v1 n)\nafter (not (bvult v1 n))",
  )
  // No conjunction either, though it ends in `false`: at 0 its first two parts do not both have to hold.
  loopRow(
    t,
    "stated: an implication to false is not split",
    withInvariant(upTo(), "(=> (bvule v1 n) (bvuge v1 (_ bv0 32)) false)"),
    fails("inv", "on entry", entry),
  )
  const typed = upTo()
  typed.turn.push("(declare-datatypes ((Pair 0)) (((pair (one Bool)))))")
  t.ok("stated: a turn may declare a type", told(typed).startsWith("measure (bvsub n v1)\n"))
  const named = withInvariant(upTo(), "both")
  named.turn.push("(define-fun one () Bool (bvule v1 n))")
  named.turn.push("(define-fun both () Bool (and one (bvule v1 n)))")
  loopRow(
    t,
    "stated: a named conjunction is split, and a fact said twice is kept once",
    named,
    "measure (bvsub n v1)\nfacts one (bvule v1 n) (bvuge v1 (_ bv0 32))\nafter (not (bvult v1 n))",
  )
  const repeated = withInvariant(upTo(), "(bvule v1 n)")
  loopRow(
    t,
    "stated: a guess that says the same is not kept beside it",
    repeated,
    "measure (bvsub n v1)\nfacts (bvule v1 n) (bvuge v1 (_ bv0 32))\nafter (not (bvult v1 n))",
  )
  const second = withInvariant(upTo(), "(bvule v1 n)")
  second.invariants.push(new InvariantStated("other", "c.ts:9", "(= v1 (_ bv0 32))", false))
  t.eqStr(
    "stated: the one that fails is named, not the first",
    told(second),
    "other does not hold after a turn of the loop at c.ts:2\nother | after a turn | c.ts:9",
  )
  const late = withInvariant(upTo(), "(bvugt v1 (_ bv0 32))")
  late.late = true
  loopRow(
    t,
    "stated: a do loop's entry is its first turn",
    late,
    fails("inv", "after the first turn", "inv does not hold after the first turn of the loop at c.ts:2"),
  )
  const reached = withInvariant(upTo(), "(bvugt n (_ bv3 32))")
  loopRow(t, "stated: what led to the loop is not known", reached, fails("inv", "on entry", entry))
  reached.entered = "(bvugt n (_ bv3 32))"
  t.ok("stated: what led to the loop is used", told(reached).startsWith("measure "))
  // The second path breaks it, and only the second.
  const paths = withInvariant(upTo(), "(bvule v1 n)")
  paths.paths = [
    new InvariantPath("(bvult v1 (_ bv9 32))", [UP], ""),
    new InvariantPath("(bvuge v1 (_ bv9 32))", ["(_ bv4294967295 32)"], ""),
  ]
  loopRow(t, "stated: broken on the second path", paths, fails("inv", "after a turn", turn))

  const smaller = "left is not always smaller after a turn of the loop at c.ts:2"
  const below = "left can be below zero at the start of a turn of the loop at c.ts:2"
  // The second path changes nothing, and only the second.
  const stuck = upTo()
  stuck.paths = [
    new InvariantPath("(bvult v1 (_ bv9 32))", [UP], ""),
    new InvariantPath("(bvuge v1 (_ bv9 32))", ["v1"], ""),
  ]
  loopRow(t, "stated: no measure is found when the second path stays", stuck, NO_MEASURE)
  loopRow(
    t,
    "stated: a measure that the second path keeps",
    withMeasure(stuck, "(bvsub n v1)", false),
    fails("left", "after a turn", smaller),
  )
  // Each turn leaves j anywhere in its type's range, and only the range keeps i from wrapping.
  const ranged = counter(false, "(_ bv0 32)", "(bvult v1 v2)", "(bvadd v1 (_ bv2 32))")
  ranged.vars.push(new InvariantVar("j", "v2", WORD, false, "(_ bv9 32)"))
  ranged.turn = [`(declare-const any ${WORD})`]
  ranged.paths = [new InvariantPath("true", ["(bvadd v1 (_ bv2 32))", "(bvand any (_ bv255 32))"], "")]
  withMeasure(ranged, "(bvsub (_ bv300 32) v1)", false)
  loopRow(t, "stated: a measure that needs a type's range", ranged, fails("left", "after a turn", smaller))
  withInvariant(ranged, "(bvule v2 (_ bv255 32))")
  t.ok("stated: and has it once the range is stated", told(ranged).startsWith("measure (bvsub (_ bv300 32) v1)\n"))
  const until = counter(false, "(_ bv0 32)", "(bvule v1 n)", UP)
  loopRow(
    t,
    "stated: a measure that stays equal",
    withMeasure(upTo(), "n", false),
    fails("left", "after a turn", smaller),
  )
  loopRow(
    t,
    "stated: a measure that wraps below zero",
    withMeasure(until, "(bvsub n v1)", false),
    fails("left", "after a turn", smaller),
  )
  loopRow(
    t,
    "stated: a signed measure below zero",
    withMeasure(counter(true, "n", "(bvsgt v1 (_ bv4294967291 32))", DOWN), "v1", true),
    fails("left", "at the start of a turn", below),
  )
  t.ok(
    "stated: a signed measure may be zero at the start of a turn",
    told(withMeasure(counter(true, "n", "(bvsge v1 (_ bv0 32))", DOWN), "v1", true)).startsWith("measure v1\n"),
  )
  t.eqStr(
    "stated: a measure read as unsigned is not one when it goes to -1",
    told(withMeasure(counter(true, "n", "(bvsge v1 (_ bv0 32))", DOWN), "v1", false)),
    fails("left", "after a turn", smaller),
  )
}

/** What `invariantGaveUp` makes of the message `runZ3` has for a z3 that ended as `out`. */
const gaveUpRow = (t: Suite, name: string, out: ProcessResult, expected: string): void => {
  const run = z3Verdicts(out, "/z3", 3, 5000)
  t.ok(`limits: ${name} fails`, run.isErr())
  if (run.isErr()) {
    t.eqStr(`limits: ${name}: ${run.error}`, invariantGaveUp(run.error) ? "gave up" : "broken", expected)
  }
}

const testLimits = (t: Suite): void => {
  const within = (loop: InvariantLoop, queryMs: i32, loopMs: i32): string => {
    const r = invariantSolveWithin(loop, queryMs, loopMs)
    return r.isErr() ? `Err ${r.error}` : toldOf(r.value)
  }
  const up = upTo()
  const unknown = (what: string): string => `z3 could not tell whether ${what} the loop at c.ts:2`
  t.eqStr("limits: no time at all finds nothing", within(up, 5000, 0), NO_MEASURE)
  t.eqStr("limits: nor does less than one question's", within(up, 5000, 4999), NO_MEASURE)
  t.eqStr("limits: a question may not take forever", within(up, 0, 5000), NO_MEASURE)
  t.ok("limits: one question at a time is enough", within(up, 5000, 9000).startsWith("measure (bvsub n v1)\n"))
  t.eqStr(
    "limits: a measure with no time left is not one",
    within(withMeasure(up, "(bvsub n v1)", false), 5000, 0),
    fails("left", "after a turn", unknown("left is smaller after a turn of")),
  )
  t.eqStr(
    "limits: nor is a signed one said to stay above zero",
    within(withMeasure(up, "(bvsub n v1)", true), 5000, 0),
    fails("left", "at the start of a turn", unknown("left stays at or above zero at the start of a turn of")),
  )
  t.eqStr(
    "limits: an invariant with no time left does not hold",
    within(withInvariant(up, "(bvule v1 n)"), 5000, 0),
    fails("inv", "on entry", unknown("inv holds on entry to")),
  )
  // Two 32-bit factors of a 64-bit product take z3 far more than a millisecond.
  const wide = (name: string): string => `(concat (_ bv0 32) ${name})`
  const product = `(= (bvmul ${wide("a")} ${wide("b")}) (_ bv18446743979220271189 64))`
  const hard = upTo()
  hard.before.push(`(declare-const a ${WORD})`)
  hard.before.push(`(declare-const b ${WORD})`)
  withInvariant(hard, `(not ${product})`)
  t.eqStr(
    "limits: z3 answers unknown",
    within(hard, 1, 60000),
    fails("inv", "on entry", unknown("inv holds on entry to")),
  )
  // No two factors make a prime, which z3 cannot tell in time. On entry v1 is 0 and nothing is asked of them.
  const prime = `(= (bvmul ${wide("a")} ${wide("b")}) (_ bv9223372036854775783 64))`
  const later = `(or (= v1 (_ bv0 32)) (not ${prime}))`
  const turned = upTo()
  turned.before = hard.before
  withInvariant(turned, later)
  t.eqStr(
    "limits: z3 answers unknown about a turn",
    within(turned, 300, 60000),
    fails("inv", "after a turn", unknown("inv holds after a turn of")),
  )
  turned.invariants = []
  withInvariant(turned, "(not (= v1 (_ bv10 32)))")
  // A path z3 cannot decide, and a second one that breaks the invariant for certain.
  turned.paths = [
    new InvariantPath(prime, ["(_ bv10 32)"], ""),
    new InvariantPath("(= v1 (_ bv9 32))", ["(_ bv10 32)"], ""),
  ]
  t.eqStr(
    "limits: a counterexample on one path counts, whatever z3 makes of another",
    within(turned, 300, 60000),
    fails("inv", "after a turn", "inv does not hold after a turn of the loop at c.ts:2"),
  )
  // The guess `v1 <= lim` is as hard on entry, and takes the time the easy measure would need.
  const spent = counter(false, `(ite ${prime} (_ bv5 32) (_ bv0 32))`, "(bvult v1 lim)", UP)
  spent.before = hard.before.slice(0)
  spent.before.push(`(define-fun lim () ${WORD} (ite ${prime} (_ bv0 32) n))`)
  withMeasure(spent, "(bvsub lim v1)", false)
  t.ok(
    "limits: one hard guess leaves time for the measure",
    within(spent, 300, 60000).startsWith("measure (bvsub lim v1)\n"),
  )
  t.eqStr(
    "limits: unless the loop has no more than that",
    within(spent, 300, 500),
    fails("left", "after a turn", unknown("left is smaller after a turn of")),
  )
  // Nothing but two guesses, both hard on entry, and time for the first of them alone.
  const gone = new InvariantLoop(
    "c.ts:2",
    `(bvult (ite go (_ bv1 32) (_ bv0 32)) (ite ${prime} (ite (= n (_ bv0 32)) (_ bv0 32) (_ bv9 32)) (_ bv1 32)))`,
  )
  gone.before = hard.before
  gone.vars.push(new InvariantVar("go", "go", "Bool", false, "true"))
  gone.paths.push(new InvariantPath("true", ["false"], ""))
  withMeasure(gone, "n", false)
  t.eqStr(
    "limits: a question that takes all the time leaves none",
    within(gone, 300, 300),
    fails("left", "after a turn", unknown("left is smaller after a turn of")),
  )
  // One half of each claim is as hard, and the other is false.
  const halves = upTo()
  halves.before = hard.before
  withInvariant(halves, `(and (not ${prime}) (= v1 (_ bv1 32)))`)
  t.eqStr(
    "limits: a counterexample on entry counts before what z3 cannot tell",
    within(halves, 300, 60000),
    fails("inv", "on entry", "inv does not hold on entry to the loop at c.ts:2"),
  )
  halves.invariants = []
  withInvariant(halves, `(and ${later} (= v1 (_ bv0 32)))`)
  t.eqStr(
    "limits: and after a turn",
    within(halves, 300, 60000),
    fails("inv", "after a turn", "inv does not hold after a turn of the loop at c.ts:2"),
  )
  halves.invariants = []
  withMeasure(halves, `(ite ${prime} (_ bv4294967295 32) (_ bv7 32))`, true)
  t.eqStr(
    "limits: and for a measure",
    within(halves, 300, 60000),
    fails("left", "after a turn", "left is not always smaller after a turn of the loop at c.ts:2"),
  )
  // z3 gives up before it has answered.
  const starved = upTo()
  starved.before = hard.before.slice(0)
  starved.before.push("(set-option :memory_max_size 1)")
  withInvariant(starved, `(not ${prime})`)
  t.eqStr(
    "limits: a z3 out of memory is unknown",
    told(starved),
    fails("inv", "on entry", unknown("inv holds on entry to")),
  )
  starved.before.push("(declare-const bad Missing)")
  t.ok("limits: unless it had rejected a line", told(starved).startsWith("Err "))
  // The entry value alone is too much for z3 here, so every guess is given up, each at a question's full time.
  const costly = counter(false, `(ite ${prime} (_ bv5 32) (_ bv0 32))`, "(bvult v1 n)", UP)
  costly.before = hard.before.slice(0)
  costly.before.push("(set-option :memory_max_size 22)")
  withMeasure(costly, "(bvsub n v1)", false)
  t.ok(
    "limits: giving up leaves time for the measure",
    within(costly, 5000, 600000).startsWith("measure (bvsub n v1)\n"),
  )
  t.eqStr(
    "limits: unless it took all there was",
    within(costly, 5000, 20000),
    fails("left", "after a turn", unknown("left is smaller after a turn of")),
  )
  const memory = '(error "out of memory")'
  const sort = '(error "line 1 column 2: unknown sort")'
  gaveUpRow(t, "out of time", new ProcessResult(-1, "", "", true), "gave up")
  gaveUpRow(t, "killed", new ProcessResult(137, "", "", false), "gave up")
  gaveUpRow(t, "crashed", new ProcessResult(139, "", "Segmentation fault", false), "gave up")
  gaveUpRow(t, "out of memory", new ProcessResult(101, memory, "", false), "gave up")
  gaveUpRow(t, "out of memory, exit 0", new ProcessResult(0, memory, "", false), "gave up")
  gaveUpRow(t, "exit 1", new ProcessResult(1, "", "", false), "broken")
  gaveUpRow(t, "a rejected line", new ProcessResult(101, sort, "", false), "broken")
  gaveUpRow(t, "nothing said", new ProcessResult(0, "", "", false), "broken")
  t.ok("limits: no z3 is broken", !invariantGaveUp("failed to run z3 (/z3): no such file"))
  const silent = withInvariant(upTo(), "(bvule v1 n)")
  silent.before.push("(exit)")
  t.ok("limits: a z3 that says nothing is an error", told(silent).startsWith("Err z3 ("))
}

const testRefused = (t: Suite): void => {
  const line = (text: string): string => `Err a turn of the loop at c.ts:2 has a line that is not understood: ${text}`
  for (const text of [
    "(define-fun f () Bool true) (declare-const g Bool)",
    "(define-fun f ((x Bool)) Bool x)",
    "(define-fun f () Bool)",
    "(declare-fun f () Bool)",
    "(push 1)",
    "",
    "assert",
  ]) {
    lineRow(t, text, line(text))
  }
  const changed = (text: string): string =>
    `Err a turn of the loop at c.ts:2 asserts something of a changed variable: ${text}`
  lineRow(t, "(assert (bvult v1 n))", changed("(assert (bvult v1 n))"))
  lineRow(t, "(assert (", "Err a loop's term does not parse: (assert (")
  const through = upTo()
  through.turn = ["(define-fun p () Bool (bvult v1 n))", "(assert (or p false))"]
  t.eqStr(
    "refused: an assert that reaches a changed variable through a name",
    told(through),
    changed("(assert (or p false))"),
  )

  const short = upTo()
  short.paths.push(new InvariantPath("false", [], ""))
  t.eqStr(
    "refused: a path that goes on without next values",
    told(short),
    "Err a turn of the loop at c.ts:2 does not give each changed variable its next value",
  )
  const long = upTo()
  long.paths = [new InvariantPath("true", [UP, UP], "")]
  t.eqStr(
    "refused: more next values than variables",
    told(long),
    "Err a turn of the loop at c.ts:2 does not give each changed variable its next value",
  )
  t.eqStr(
    "refused: a term with another after it",
    told(withInvariant(upTo(), "(bvule v1 n) false")),
    "Err a loop's term does not parse: (bvule v1 n) false",
  )
  const shaken = upTo()
  shaken.turn.push(`(declare-const open ${WORD})`)
  const leavesOpen = (name: string): string =>
    fails(name, "", `${name} depends on a value that a turn of the loop at c.ts:2 leaves open`)
  t.eqStr(
    "refused: a measure of an open value",
    told(withMeasure(shaken, "(bvsub open v1)", false)),
    leavesOpen("left"),
  )
  t.eqStr("refused: an invariant of an open value", told(withInvariant(shaken, "(bvule v1 open)")), leavesOpen("inv"))
  // To z3 `|v1|` is `v1`. Missed, the assert would leave the loop without a turn to ask about.
  const quoted = "(assert (= |v1| (bvadd |v1| (_ bv1 32))))"
  const isQuoted = (text: string): string => `Err a loop's term has a quoted symbol: ${text}`
  lineRow(t, quoted, isQuoted(quoted))
  t.eqStr("refused: a quoted symbol in an invariant", told(withInvariant(upTo(), "(= |v1| n)")), isQuoted("(= |v1| n)"))
  const renamed = upTo()
  renamed.vars = [new InvariantVar("i", "|v1|", WORD, false, "(_ bv0 32)")]
  t.eqStr("refused: a quoted constant for a variable", told(renamed), isQuoted("|v1|"))
  const unread = withInvariant(upTo(), "(bvule v1 missing)")
  t.ok("refused: a name z3 does not know", told(unread).startsWith("Err z3 rejected vector's script"))
}

export const main = (): i32 => {
  const t = new Suite("prove/invariant")
  testCubeRoot(t)
  testFieldValue(t)
  testGuesses(t)
  testSeveral(t)
  testLeaves(t)
  testStated(t)
  testLimits(t)
  testRefused(t)
  return t.done()
}
