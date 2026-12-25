import { Suite } from "nish/testing"
import { splitLines } from "nish/text"
import { makeTempDir } from "../../../src/core/fs"
import { runProcess } from "../../../src/core/process"
import { contractLoadFile } from "../../../src/spec/contract/contract"
import { Contract } from "../../../src/spec/contract/types"
import {
  RunClause,
  RunResult,
  runFormatJson,
  runFormatMarkdown,
  runFormatText,
  runParse,
  runRemove,
  runTestCommand,
} from "../../../src/spec/run/run"

const SMALL: string = `      shrunk (tries: 3): b = hex "00"`
const NONE: string = "      no smaller input failed the same way (tries: 9)"
const FAILED: string = "FAIL  [P-ENC-LEN] x\n      sample 1 of 4 (len(b) = 9): the assertion is false"

const shrinkClauseOf = (clauses: RunClause[], id: string): RunClause | null => {
  for (const k of clauses) {
    if (k.id === id) {
      return k
    }
  }
  return null
}

const shrinkRead = (c: Contract, id: string, out: string): string =>
  shrinkClauseOf(runParse(c, out), id)?.shrunk ?? "no such clause"

/** A transcript's shrunk line reaches the clause it was printed for, and no other. */
const shrinkParse = (t: Suite, c: Contract): void => {
  const rows: string[][] = [
    // [what, the clause, the output, the shrunk text read]
    ["the line under a failed sample", "P-ENC-LEN", `${FAILED}\n${SMALL}\n`, `shrunk (tries: 3): b = hex "00"`],
    ["none smaller", "P-ENC-LEN", `${FAILED}\n${NONE}\n`, "no smaller input failed the same way (tries: 9)"],
    ["no line at all", "P-ENC-LEN", `${FAILED}\n`, ""],
    [
      "what the module prints between is passed over",
      "P-ENC-LEN",
      `${FAILED}\nhello\n${SMALL}\n`,
      `shrunk (tries: 3): b = hex "00"`,
    ],
    [
      "a look-alike the module prints first",
      "P-ENC-LEN",
      `${FAILED}\n      shrunk (tries: 1): b = hex "ff"\n${SMALL}\n`,
      `shrunk (tries: 3): b = hex "00"`,
    ],
    ["a line after the next clause", "P-ENC-LEN", `${FAILED}\nPASS  [P-ENC-LOWER] y\n${SMALL}\n`, ""],
    ["nor is it the next clause's", "P-ENC-LOWER", `${FAILED}\nPASS  [P-ENC-LOWER] y\n${SMALL}\n`, ""],
    ["a line after the end line", "P-ENC-LEN", `${FAILED}\nvector-done ab 0\n${SMALL}\n`, ""],
    ["a vector is never shrunk", "V1", `FAIL  [V1] x\n      sample 1 of 4: y\n${SMALL}\n`, ""],
    ["a property that failed another way", "P-ENC-LEN", `FAIL  [P-ENC-LEN] x\n      it raised\n${SMALL}\n`, ""],
    ["a property that passed", "P-ENC-LEN", `PASS  [P-ENC-LEN] x\n      sample 1 of 4: y\n${SMALL}\n`, ""],
    ["a line with less indent", "P-ENC-LEN", `${FAILED}\n     shrunk (tries: 3): b\n`, ""],
    ["a line of another shape", "P-ENC-LEN", `${FAILED}\n      shrunk b\n`, ""],
    ["a clause reported again loses the first's", "P-ENC-LEN", `${FAILED}\n${SMALL}\n${FAILED}\n`, ""],
  ]
  for (const r of rows) {
    t.eqStr(r[0], shrinkRead(c, r[1], r[2]), r[3])
  }
}

/** Runs `script` with sh as the emitted test of `c`; the nonce is its `$1`. */
const shrinkSh = (c: Contract, script: string, timeoutMs: i32): RunResult =>
  runTestCommand(c, ["sh", "-c", script, "sh"], timeoutMs).expect("run a stub test")

/** A transcript from a shell stub: P-ENC-LEN's failed sample, then `then`, then every other clause and the end line. */
const shrinkStub = (c: Contract, then: string): string => {
  const out: string[] = [
    `echo "FAIL  [P-ENC-LEN] x"; echo "      sample 1 of 4 (len(b) = 9): the assertion is false"`,
    then,
  ]
  let bits = ""
  for (const k of c.clauses) {
    if (k.id === "P-ENC-LEN") {
      bits = `${bits}0`
    } else {
      out.push(`echo "PASS  [${k.id}] y"`)
      bits = `${bits}1`
    }
  }
  out.push(`echo "vector-done $1 ${bits}"; exit 1`)
  return out.join("\n")
}

const SAID: string = `echo '      shrunk (tries: 3): b = hex "00"'`
const ENDED: string = "not shrunk: the test did not finish while trying smaller inputs"

/** How many runs left a line in `dir` since the last count. */
const shrinkRuns = (dir: string): string => {
  const r = runProcess(["sh", "-c", `grep -c run ${dir}/n; : > ${dir}/n`], "", 10000).expect("count the runs")
  return splitLines(r.stdout)[0]
}

/** A run that ends while it shrinks is run once more without shrinking; no other run is. */
const shrinkAgain = (t: Suite, c: Contract): void => {
  const dir = makeTempDir("vector-shrink-").expect("a temp dir")
  const count = `echo run >> ${dir}/n\n`
  // [what, what the test does where it shrinks, the verdict, the shrunk text, how many runs]
  const rows: string[][] = [
    ["a shrunk run is run once", SAID, "VIOLATED", `shrunk (tries: 3): b = hex "00"`, "1"],
    ["a crash while shrinking", `[ -n "$VECTOR_NO_SHRINK" ] || kill -9 $$`, "VIOLATED", ENDED, "2"],
    ["a hang while shrinking", `[ -n "$VECTOR_NO_SHRINK" ] || exec sleep 30`, "VIOLATED", ENDED, "2"],
    ["a crash whatever is asked", "kill -9 $$", "ERROR", ENDED, "2"],
    ["a crash after it shrank", `${SAID}; kill -9 $$`, "ERROR", `shrunk (tries: 3): b = hex "00"`, "1"],
    ["shrinking switched off", ":", "VIOLATED", "", "1"],
  ]
  for (const r of rows) {
    const ran = shrinkSh(c, `${count}${shrinkStub(c, r[1])}`, 2000)
    t.eqStr(`${r[0]}: the verdict`, ran.verdict.status, r[2])
    t.eqStr(`${r[0]}: what it says`, shrinkClauseOf(ran.clauses, "P-ENC-LEN")?.shrunk ?? "", r[3])
    t.eqStr(`${r[0]}: the runs`, shrinkRuns(dir), r[4])
    const text = runFormatText(ran).join("\n")
    t.contains(`${r[0]}: the sample stays`, text, "sample 1 of 4 (len(b) = 9): the assertion is false")
  }
  // A second run that fails on another sample says nothing of the first's.
  const other = shrinkSh(
    c,
    `if [ -n "$VECTOR_NO_SHRINK" ]; then echo "FAIL  [P-ENC-LEN] x"; echo "      sample 2 of 4: z"; exit 1; fi\n${shrinkStub(c, "kill -9 $$")}`,
    2000,
  )
  t.eqStr("another sample is not called shrunk", shrinkClauseOf(other.clauses, "P-ENC-LEN")?.shrunk ?? "", "")
  t.ok("the stub's directory is removed", runRemove(dir).isOk())
}

/** Each report shows the shrunk input after the sample, escaped, and nothing when there is none. */
const shrinkFormats = (t: Suite, c: Contract): void => {
  const ran = shrinkSh(c, shrinkStub(c, `printf '      shrunk (tries: 3): s = "\\033\`"\\n'`), 5000)
  t.contains("text", runFormatText(ran).join("\n"), `assertion is false\n      shrunk (tries: 3): s = "\\x1b'"`)
  t.contains("markdown", runFormatMarkdown(ran), `assertion is false\`; \`shrunk (tries: 3): s = "\\x1b'"\``)
  t.contains("json", runFormatJson(ran), `assertion is false", "shrunk": "shrunk (tries: 3): s = \\"`)
  const plain = shrinkSh(c, shrinkStub(c, ":"), 5000)
  t.ok("json without one has no key", runFormatJson(plain).indexOf(`"shrunk"`) < 0)
  t.contains("markdown without one ends at the sample", runFormatMarkdown(plain), "assertion is false`\n")
}

/** Reads, retries and prints what an emitted test says of a shrunk sample. */
export const main = (): i32 => {
  const t = new Suite("spec/run shrink")
  const c = contractLoadFile("contracts/example-hex.json").expect("load")
  shrinkParse(t, c)
  shrinkAgain(t, c)
  shrinkFormats(t, c)
  return t.done()
}
