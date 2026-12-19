// The float64 gate is seeded with an input on each side of every condition a
// body decides on. Without those seeds a branch only a narrow input takes,
// such as `account == 7777777`, is one random samples never reach, and a
// float64-only change behind it passes both `verify` and `diff`.

import { Suite } from "nish/testing"
import { QueryAnswer } from "../../src/core/smt"
import { runZ3 } from "../../src/core/z3"
import { findFloat64Delta } from "../../src/verify/emit/float64"
import { emitDiffBranches, pairFunctions } from "../../src/verify/equiv/diff"
import { Program } from "../../src/verify/lang/ast"
import {
  SMT_BRANCH_MAX,
  SMT_BRANCH_QUERIES_MAX,
  SmtBranchQueries,
  smtProgramBranches,
} from "../../src/verify/smt/script"
import { solveProgram } from "../../src/verify/solve/report"
import { BCase, bBin, bBool, bIte, bNone, bNum, bProgram, bUn, bVar } from "./build"

const branchesNoSeed = (): string[][] => {
  const none: string[][] = []
  return none
}

const branchesQueries = (t: Suite, what: string, c: BCase): SmtBranchQueries => {
  const program = bProgram(c.programText())
  if (program.isErr()) {
    t.fail(what, program.error)
    return new SmtBranchQueries()
  }
  return smtProgramBranches(program.value)
}

const branchesProgram = (t: Suite, what: string, c: BCase): Program | null => {
  const program = bProgram(c.programText())
  if (program.isErr()) {
    t.fail(what, program.error)
    return null
  }
  return program.value
}

class BranchesRow {
  what: string
  params: string[]
  requires: string[]
  body: string
  ret: string
  queries: i32
  asserts: string[]

  constructor(
    what: string,
    params: string[],
    requires: string[],
    body: string,
    ret: string,
    queries: i32,
    asserts: string[],
  ) {
    this.what = what
    this.params = params
    this.requires = requires
    this.body = body
    this.ret = ret
    this.queries = queries
    this.asserts = asserts
  }
}

// A backdoor: equal to `amount` over the reals, but float64 rounds the
// detour away for the one account the condition picks.
const branchesBackdoor = (backdoor: boolean): BCase => {
  const c = new BCase("payout")
  const amount = bVar("amount")
  const account = bVar("account")
  const big = bNum("1000000000000000000")
  const requires = [bBin("and", bBin(">=", account, bNum("0")), bBin("<=", account, bNum("100000000")))]
  const body = backdoor
    ? bIte(bBin("==", bBin("-", account, bNum("7777000")), bNum("777")), bBin("-", bBin("+", amount, big), big), amount)
    : amount
  c.fn("payout", 1, ["amount:Real", "account:Int"], "Real", requires, [bBin("==", bVar("result"), amount)], body)
  return c
}

export const main = (): i32 => {
  const t = new Suite("verify/branches")
  const x = bVar("x")
  let deep = x
  for (let i = 0; i < 20; i++) {
    deep = bIte(bBin(">", x, bNum(`${i}`)), bNum(`${i}`), deep)
  }
  const rows = [
    new BranchesRow(
      "ite and its comparison are one condition",
      ["x:Real"],
      bNone(),
      bIte(bBin(">", x, bNum("3")), x, bNum("0")),
      "Real",
      2,
      ["(> f0_x 3.0)", "(not (> f0_x 3.0))"],
    ),
    new BranchesRow(
      "a comparison alone",
      ["x:Real"],
      bNone(),
      bIte(bBin("<=", x, bNum("3")), bBool(true), bBool(false)),
      "Bool",
      2,
      ["(<= f0_x 3.0)", "(not (<= f0_x 3.0))"],
    ),
    new BranchesRow("min", ["x:Real"], bNone(), bBin("min", x, bNum("3")), "Real", 2, [
      "(<= f0_x 3.0)",
      "(not (<= f0_x 3.0))",
    ]),
    new BranchesRow("max", ["x:Real"], bNone(), bBin("max", x, bNum("3")), "Real", 2, [
      "(>= f0_x 3.0)",
      "(not (>= f0_x 3.0))",
    ]),
    new BranchesRow("abs", ["x:Real"], bNone(), bUn("abs", x), "Real", 2, [
      "(>= f0_x (- f0_x f0_x))",
      "(not (>= f0_x (- f0_x f0_x)))",
    ]),
    new BranchesRow(
      "straight-line arithmetic decides nothing",
      ["x:Real"],
      bNone(),
      bBin("+", x, bNum("1")),
      "Real",
      0,
      bNone(),
    ),
    new BranchesRow(
      "a literal condition is skipped",
      ["x:Real"],
      bNone(),
      bIte(bBool(true), x, bNum("0")),
      "Real",
      0,
      bNone(),
    ),
    new BranchesRow(
      "a parameterless function has no seed",
      bNone(),
      bNone(),
      bIte(bBin(">", bNum("1"), bNum("0")), bNum("1"), bNum("0")),
      "Real",
      0,
      bNone(),
    ),
    new BranchesRow(
      "the requires are assumed",
      ["x:Real"],
      [bBin(">=", x, bNum("0"))],
      bBin("min", x, bNum("3")),
      "Real",
      2,
      ["(>= f0_x 0.0)", "(<= f0_x 3.0)"],
    ),
    new BranchesRow(
      "an Int is bounded to the safe integers",
      ["n:Int"],
      bNone(),
      bBin("max", bVar("n"), bNum("3")),
      "Int",
      2,
      ["(<= (- 9007199254740991) f0_n 9007199254740991)"],
    ),
    new BranchesRow(
      "a nested branch keeps its path",
      ["x:Real"],
      bNone(),
      bIte(bBin(">", x, bNum("0")), bBin("min", x, bNum("3")), bNum("0")),
      "Real",
      4,
      ["(> f0_x 0.0))\n(assert (<= f0_x 3.0)", "(> f0_x 0.0))\n(assert (not (<= f0_x 3.0))"],
    ),
    new BranchesRow(
      "at most SMT_BRANCH_MAX conditions a function",
      ["x:Real"],
      bNone(),
      deep,
      "Real",
      SMT_BRANCH_MAX * 2,
      bNone(),
    ),
  ]
  for (const row of rows) {
    const c = new BCase("branches")
    c.fn("f", 1, row.params, row.ret, row.requires, [bBin("==", bVar("result"), bVar("result"))], row.body)
    const q = branchesQueries(t, row.what, c)
    t.eqI32(`${row.what}: queries`, toI32(q.owners.length), row.queries)
    const text = q.text()
    for (const a of row.asserts) {
      t.ok(`${row.what}: asserts ${a}`, text.indexOf(`(assert ${a})`) >= 0)
    }
  }

  // The cap: a function deciding on SMT_BRANCH_MAX conditions is covered;
  // one more leaves a branch with no witness, which uncovered names.
  for (const extra of [0, 1]) {
    let chain = x
    for (let i = 0; i < SMT_BRANCH_MAX + extra; i++) {
      chain = bIte(bBin(">", x, bNum(`${i}`)), bNum(`${i}`), chain)
    }
    const c = new BCase("branches")
    c.fn("f", 1, ["x:Real"], "Real", bNone(), [bBin("==", bVar("result"), bVar("result"))], chain)
    const what = `${SMT_BRANCH_MAX + extra} conditions`
    const cq = branchesQueries(t, what, c)
    const cran = runZ3(cq.text(), toI32(cq.owners.length))
    if (cran.isErr()) {
      t.fail(`${what}: runZ3`, cran.error)
      continue
    }
    const why = cq.uncovered(cran.value.answers, 0)
    if (extra === 0) {
      t.eqStr(`${what}: every side has a witness`, why, "")
    } else {
      t.ok(`${what}: uncovered names the cap`, why.indexOf(`more than ${SMT_BRANCH_MAX} conditions`) >= 0)
    }
    t.eqStr(`${what}: uncovered is empty for a function the program lacks`, cq.uncovered(cran.value.answers, 1), "")
  }
  // The program-wide cap: functions each under SMT_BRANCH_MAX conditions
  // that together pass SMT_BRANCH_QUERIES_MAX queries. The first is covered;
  // the last is past the cap, and uncovered names the program, not it.
  const many = new BCase("branches")
  const each = SMT_BRANCH_MAX - 6
  const fns = SMT_BRANCH_QUERIES_MAX / 2 / each + 1
  for (let f = 0; f < fns; f++) {
    let chain = x
    for (let i = 0; i < each; i++) {
      chain = bIte(bBin(">", x, bNum(`${i}`)), bNum(`${i}`), chain)
    }
    many.fn(`f${f}`, 1, ["x:Real"], "Real", bNone(), [bBin("==", bVar("result"), bVar("result"))], chain)
  }
  const mq = branchesQueries(t, "program cap", many)
  t.eqI32("program cap: queries stop at the cap", toI32(mq.owners.length), SMT_BRANCH_QUERIES_MAX)
  const mran = runZ3(mq.text(), toI32(mq.owners.length))
  if (mran.isErr()) {
    t.fail("program cap: runZ3", mran.error)
  } else {
    t.eqStr("program cap: the first function is covered", mq.uncovered(mran.value.answers, 0), "")
    const last = mq.uncovered(mran.value.answers, fns - 1)
    t.ok(
      `program cap: uncovered names the program's cap (${last})`,
      last.indexOf(`more than ${SMT_BRANCH_QUERIES_MAX / 2} conditions in all`) >= 0,
    )
    t.ok(
      `program cap: uncovered does not blame the function (${last})`,
      last.indexOf(`more than ${SMT_BRANCH_MAX} conditions`) < 0,
    )
  }
  const unanswered = branchesQueries(t, "unanswered", branchesBackdoor(true))
  const noAnswers: QueryAnswer[] = []
  t.ok(
    "uncovered names a condition z3 did not answer",
    unanswered.uncovered(noAnswers, 0).indexOf("it answered no answer") >= 0,
  )

  // verify: the seeds reach the branch, and the float64 gate then finds it.
  const backdoor = branchesProgram(t, "backdoor", branchesBackdoor(true))
  const honest = branchesProgram(t, "honest", branchesBackdoor(false))
  if (backdoor === null || honest === null) {
    return t.done()
  }
  const q = smtProgramBranches(backdoor)
  const ran = runZ3(q.text(), toI32(q.owners.length))
  if (ran.isErr()) {
    t.fail("runZ3 over the branch queries", ran.error)
    return t.done()
  }
  const seeds = q.seeds(ran.value.answers, 0)
  let reached = false
  for (const s of seeds) {
    if (s.length === 2 && s[1] === "7777777") {
      reached = true
    }
  }
  t.ok("a seed takes the backdoor's branch", reached)
  t.eqStr("the backdoor's one condition is covered", q.uncovered(ran.value.answers, 0), "")
  t.eqI32("no seed for a function the program lacks", toI32(q.seeds(ran.value.answers, 1).length), 0)
  const report = solveProgram(backdoor)
  if (report.isErr()) {
    t.fail("solveProgram", report.error)
    return t.done()
  }
  t.ok(
    "solveProgram keeps the seeds",
    report.value.functions.length > 0 && report.value.functions[0].branchSeeds.length >= 2,
  )
  t.ok(
    "solveProgram leaves a covered function's branchesUncovered empty",
    report.value.functions.length > 0 && report.value.functions[0].branchesUncovered === "",
  )

  // diff: unseeded sampling misses the backdoor; seeded, it is a delta.
  const pairing = pairFunctions(honest, backdoor)
  t.eqI32("the versions pair", toI32(pairing.comparable.length), 1)
  if (pairing.comparable.length !== 1) {
    return t.done()
  }
  const which: i32[] = [0]
  const dq = emitDiffBranches(pairing.comparable, honest, backdoor, which)
  t.eqI32("emitDiffBranches asks each side of the one condition", toI32(dq.owners.length), 2)
  const none: i32[] = []
  t.eqI32(
    "emitDiffBranches asks nothing of no pair",
    toI32(emitDiffBranches(pairing.comparable, honest, backdoor, none).owners.length),
    0,
  )
  const out: i32[] = [3]
  t.eqI32(
    "emitDiffBranches skips a pair out of range",
    toI32(emitDiffBranches(pairing.comparable, honest, backdoor, out).owners.length),
    0,
  )
  const dran = runZ3(dq.text(), toI32(dq.owners.length))
  if (dran.isErr()) {
    t.fail("runZ3 over the diff branch queries", dran.error)
    return t.done()
  }
  const dseeds: string[][] = [[]]
  for (const s of dq.seeds(dran.value.answers, 0)) {
    dseeds.push(s)
  }
  const fnOld = honest.functions[0]
  const fnNew = backdoor.functions[0]
  t.ok(
    "unseeded, float64 sampling misses the backdoor",
    !findFloat64Delta(honest, fnOld, backdoor, fnNew, branchesNoSeed()).found,
  )
  const delta = findFloat64Delta(honest, fnOld, backdoor, fnNew, dseeds)
  t.ok("seeded, float64 sampling finds the backdoor", delta.found)
  t.ok("the honest version agrees with itself", !findFloat64Delta(honest, fnOld, honest, fnOld, dseeds).found)
  return t.done()
}
