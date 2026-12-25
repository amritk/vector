import { Suite } from "nish/testing"
import { replaceAll } from "nish/text"
import { makeTempDir, mkdirAll, readTextOrNull } from "../../../src/core/fs"
import { vectorRun } from "../../../src/index"
import { CheckContext, CheckLeftover } from "../../../src/spec/check"
import { contractParse } from "../../../src/spec/contract/read"
import { reportSnapshot, SNAPSHOT_HEADER } from "../../../src/spec/report/snapshot"
import { runRemove } from "../../../src/spec/run/run"
import { LoadedSource, SourceSet } from "../../../src/spec/source/load"
import { rfcParse } from "../../../src/spec/source/rfc"

/** The contract, its RFC and its snapshot the goldens use too. */
const SNAPSHOT_TEST_DIR: string = "tests/fixtures/snapshot"

/** Section 10 stands after 2, and 2's quote is only in its subsection. */
const SNAPSHOT_TEST_RFC: string = `Request for Comments: 9999

2.  Rules

   B MUST be b.  A MUST be a.

2.1.  Sub

   C MUST be c.

10.  More

   It MAY rest.  Then it stops.  It MAY rest.
`

/** The second source, whose section 2 is not the main one's. */
const SNAPSHOT_TEST_OTHER: string = `Request for Comments: 2104

2.  Keys

   K MUST be long and SHOULD be random and MUST be kept.
`

/** Requirements out of the source's order, one kind of clause each, both, and none. */
const SNAPSHOT_TEST_C: string = `{
  "contract": "c1",
  "source": {"title": "T", "rfc": 9999},
  "sources": [{"id": "rfc2104", "rfc": 2104}],
  "target": {"module": "nish/x"},
  "requirements": [
    {"id": "R-C", "section": "2", "level": "MUST", "quote": "C MUST be c."},
    {"id": "R-A", "section": "2", "level": "MUST", "quote": "A MUST\\n   be a."},
    {"id": "R-B", "section": "2", "level": "MUST", "quote": "B MUST be b."}
  ],
  "exclusions": [
    {"source": "rfc2104", "section": "2", "quote": "K MUST be long and SHOULD be random and MUST be kept.", "reason": "the \\"caller's\\"\\n key"},
    {"section": "10", "quote": "Then it stops.", "reason": "prose"}
  ],
  "functions": [{"name": "f", "params": [{"name": "b", "type": "bytes"}], "returns": "bool"}],
  "clauses": [
    {"kind": "property", "id": "P1", "title": "t", "covers": ["R-A", "R-B"],
     "forall": [{"name": "x", "type": "bytes", "minLen": 0, "maxLen": 9}], "assert": {"call": "f", "args": [{"var": "x"}]}},
    {"kind": "vector", "id": "V1", "title": "t", "covers": ["R-A"],
     "source": {"cite": {"section": "2"}}, "call": "f", "args": [{"hex": ""}], "expect": {"bool": true}},
    {"kind": "vector", "id": "V2", "title": "t", "covers": ["R-A", "R-C"],
     "source": {"cite": {"section": "2"}}, "call": "f", "args": [{"hex": "00"}], "expect": {"bool": true}}
  ]
}`

/** The snapshot of the contract over its two sources, with a sentence left over twice. */
const snapshotTestText = (contract: string): string => {
  const ctx = new CheckContext("contracts/c1.json", ".")
  ctx.contract = contractParse(contract, "c1").expect("parse")
  const set = new SourceSet()
  set.main = "rfc9999"
  set.sources.push(new LoadedSource("rfc9999", "/abs/r.txt", "r.txt", rfcParse(SNAPSHOT_TEST_RFC)))
  set.sources.push(new LoadedSource("rfc2104", "/abs/h.txt", "h.txt", rfcParse(SNAPSHOT_TEST_OTHER)))
  ctx.sources = set
  ctx.leftovers.push(new CheckLeftover("10", "MAY", "It MAY rest.", 38))
  ctx.leftovers.push(new CheckLeftover("10", "MAY", "It MAY rest.", 10))
  return reportSnapshot(ctx)
}

/** Copies the fixture's contract, edited, and its RFC into `dir`. */
const snapshotTestCopy = (dir: string, from: string, to: string): void => {
  mkdirAll(`${dir}/contracts`, 0o755).expect("mkdir")
  mkdirAll(`${dir}/rfcs`, 0o755).expect("mkdir")
  const contract = readTextOrNull(`${SNAPSHOT_TEST_DIR}/contracts/snapshot.json`) ?? ""
  const rfc = readTextOrNull(`${SNAPSHOT_TEST_DIR}/rfcs/rfc9999.txt`) ?? ""
  writeFileSync(`${dir}/contracts/snapshot.json`, replaceAll(contract, from, to)).expect("write")
  writeFileSync(`${dir}/rfcs/rfc9999.txt`, rfc).expect("write")
}

/** `spec check --snapshot` on the copy in `dir`, with or without `--update`. */
const snapshotTestRun = (dir: string, file: string, update: boolean): i32 => {
  const argv = ["spec", "check", `${dir}/contracts/snapshot.json`, "--snapshot", file]
  if (update) {
    argv.push("--update")
  }
  return vectorRun(argv)
}

/** The snapshot's lines and order, and `spec check --snapshot --update` on real files. */
export const main = (): i32 => {
  const t = new Suite("spec/report/snapshot")
  const text = snapshotTestText(SNAPSHOT_TEST_C)
  t.eqStr(
    "one line each, in the sources' order",
    text,
    [
      SNAPSHOT_HEADER,
      "# Written by `vector spec check <contract.json> --snapshot <file> --update`. Do not edit.",
      `§2 MUST tested(property) R-B "B MUST be b."`,
      `§2 MUST tested(vector, property) R-A "A MUST be a."`,
      `§2 MUST tested(vector) R-C "C MUST be c."`,
      `§10 MAY untested "It MAY rest."`,
      `§10 - excluded "Then it stops." reason "prose"`,
      `§10 MAY untested "It MAY rest."`,
      `rfc2104 §2 MUST/SHOULD excluded "K MUST be long and SHOULD be random and MUST be kept." reason "the \\"caller's\\" key"`,
      "",
    ].join("\n"),
  )
  const untested = replaceAll(SNAPSHOT_TEST_C, `"covers": ["R-A", "R-B"]`, `"covers": ["R-A"]`)
  t.eqStr(
    "a requirement no clause covers changes its line alone",
    snapshotTestText(untested),
    replaceAll(text, "MUST tested(property) R-B", "MUST untested R-B"),
  )

  const dir = makeTempDir("vector-snapshot-").expect("a temporary directory")
  const file = `${dir}/contracts/snapshot.coverage.txt`
  const want = readTextOrNull(`${SNAPSHOT_TEST_DIR}/contracts/snapshot.coverage.txt`) ?? "-"
  snapshotTestCopy(dir, "snapshot", "snapshot")
  t.eqI32("a missing snapshot differs", snapshotTestRun(dir, file, false), 1)
  t.ok("comparing writes nothing", readTextOrNull(file) === null)
  t.eqI32("--update writes it", snapshotTestRun(dir, file, true), 0)
  t.eqStr("the same wherever the contract is", readTextOrNull(file) ?? "null", want)
  t.eqI32("then it matches", snapshotTestRun(dir, file, false), 0)
  snapshotTestCopy(dir, "printing is the caller's", "out of scope")
  t.eqI32("a reworded reason differs", snapshotTestRun(dir, file, false), 1)
  t.eqStr("and the file is kept", readTextOrNull(file) ?? "null", want)
  t.eqI32("--update over an old snapshot", snapshotTestRun(dir, file, true), 0)
  t.eqStr(
    "one change is one line",
    readTextOrNull(file) ?? "null",
    replaceAll(want, "printing is the caller's", "out of scope"),
  )
  snapshotTestCopy(dir, "MUST be at least", "MUST be at most")
  t.eqI32("a refused contract", snapshotTestRun(dir, `${dir}/refused.txt`, true), 1)
  t.ok("writes no snapshot", readTextOrNull(`${dir}/refused.txt`) === null)
  snapshotTestCopy(dir, "snapshot", "snapshot")
  writeFileSync(`${dir}/notes.txt`, "my notes\n").expect("write")
  t.eqI32("a file that is not a snapshot", snapshotTestRun(dir, `${dir}/notes.txt`, true), 2)
  t.eqStr("is not written over", readTextOrNull(`${dir}/notes.txt`) ?? "null", "my notes\n")
  t.eqI32("a directory cannot be compared", snapshotTestRun(dir, `${dir}/rfcs`, false), 2)
  t.eqI32("a directory", snapshotTestRun(dir, `${dir}/rfcs`, true), 2)
  t.eqI32("a file in no directory", snapshotTestRun(dir, `${dir}/none/a.txt`, true), 2)
  t.ok("the directory is removed", runRemove(dir).isOk())
  return t.done()
}
