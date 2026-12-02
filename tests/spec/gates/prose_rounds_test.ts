import { Suite } from "nish/testing"
import { split } from "nish/text"
import { CheckContext } from "../../../src/spec/check"
import { contractParse } from "../../../src/spec/contract/read"
import { gateFidelity } from "../../../src/spec/gates/fidelity"
import { gateWarnings } from "../../../src/spec/gates/note"
import { gateIntLabelCount } from "../../../src/spec/gates/text"
import { LoadedSource, SourceSet } from "../../../src/spec/source/load"
import { RfcDocument, rfcParse } from "../../../src/spec/source/rfc"
import { xmlRead } from "../../../src/spec/xml/doc"

/** The first round's derived key, as the RFC prints it. */
const PROSE_ROUNDS_TEST_DK1: string = "0102030405060708090a0b0c0d0e0f10"

/** The second round's derived key, as the RFC prints it. */
const PROSE_ROUNDS_TEST_DK2: string = "1112131415161718191a1b1c1d1e1f20"

/** The refusal of a string and a labelled value from different rounds. */
const PROSE_ROUNDS_TEST_OTHER: string = "so they are from different test cases"

/** The refusal of a string printed in no round. */
const PROSE_ROUNDS_TEST_OUTSIDE: string = 'outside every round of "c"'

/** The refusal of a string printed only where two rounds meet. */
const PROSE_ROUNDS_TEST_MEET: string = 'only where two rounds of "c" meet'

/**
 * The findings and warnings for vector W1, `f(p, c) = DK`, its `c` labelled
 * "c" and its expected value labelled "DK", citing §A.1 of `doc`.
 */
const proseRoundsTestRun = (doc: RfcDocument, p: string, c: i32, dk: string): string[] =>
  proseRoundsTestRunAt(doc, "A.1", p, c, dk)

/** proseRoundsTestRun's vector, citing section `sec` of `doc`. */
const proseRoundsTestRunAt = (doc: RfcDocument, sec: string, p: string, c: i32, dk: string): string[] =>
  proseRoundsTestRunWith(
    doc,
    sec,
    '{"name": "p", "type": "string"}, {"name": "c", "type": "i32"}',
    `{"str": "${p}"}, {"int": ${c}, "label": "c"}`,
    dk,
  )

/** The vector `f(p, s, c) = DK`, two printed strings, citing §A.1 of `doc`. */
const proseRoundsTestRunTwo = (doc: RfcDocument, p: string, s: string, c: i32, dk: string): string[] =>
  proseRoundsTestRunWith(
    doc,
    "A.1",
    '{"name": "p", "type": "string"}, {"name": "s", "type": "string"}, {"name": "c", "type": "i32"}',
    `{"str": "${p}"}, {"str": "${s}"}, {"int": ${c}, "label": "c"}`,
    dk,
  )

/** The vector with `params` and `args` (JSON), DK labelled "DK", citing section `sec` of `doc`. */
const proseRoundsTestRunWith = (doc: RfcDocument, sec: string, params: string, args: string, dk: string): string[] => {
  const contract = `{
  "contract": "c7",
  "source": {"title": "T", "rfc": 9000},
  "target": {"module": "nish/x"},
  "requirements": [{"id": "R1", "section": "1", "level": "MUST", "quote": "It MUST derive."}],
  "functions": [{"name": "f", "params": [${params}], "returns": "bytes"}],
  "clauses": [
    {"kind": "vector", "id": "W1", "title": "t", "covers": ["R1"], "source": {"cite": {"section": "${sec}"}}, "call": "f",
     "args": [${args}], "expect": {"hex": "${dk}", "label": "DK"}}
  ]
}`
  const ctx = new CheckContext("contracts/c7.json", ".")
  ctx.contract = contractParse(contract, "c7").expect("parse")
  const set = new SourceSet()
  set.main = "rfc9000"
  set.sources.push(new LoadedSource("rfc9000", "r.txt", "r.txt", doc))
  ctx.sources = set
  const out = gateFidelity(ctx)
  for (const n of gateWarnings(ctx)) {
    out.push(n.message)
  }
  return out
}

/** The footer of page 140. */
const PROSE_ROUNDS_TEST_FOOT: string = "Author                        Informational                     [Page 140]"

/** The header of page 141, after its form feed. */
const PROSE_ROUNDS_TEST_HEAD: string = "\fRFC 9000                       Example Spec                     May 2021"

/**
 * A text RFC whose §A.1 is `body`'s lines. A line `|~` breaks the page there,
 * with blank lines around the footer, the form feed and the header; `|<` puts the
 * footer right after the line before, so the break lands on the blank line
 * after the header; `|>` puts the header right before the line after, so the
 * break lands on that line.
 */
const proseRoundsTestText = (body: string[]): RfcDocument => {
  const out = ["Request for Comments: 9000", "", "1.  Rules", "", "   It MUST derive.", "", "A.1.  Examples", ""]
  const foot = PROSE_ROUNDS_TEST_FOOT
  const head = PROSE_ROUNDS_TEST_HEAD
  for (const line of body) {
    if (line === "|~") {
      out.push(`\n${foot}\n\f\nRFC 9000                       Example Spec                     May 2021\n`)
    } else if (line === "|<") {
      out.push(`${foot}\n${head}\n`)
    } else if (line === "|>") {
      out.push(`\n${foot}\n${head}`)
    } else {
      out.push(line)
    }
  }
  return rfcParse(`${out.join("\n")}\n`)
}

/** An XML RFC whose section 2 is `body`, its markup. */
const proseRoundsTestXml = (body: string): RfcDocument =>
  xmlRead(
    `<rfc number="9000"><middle><section><name>Rules</name><t>It MUST derive.</t></section><section><name>Examples</name>${body}</section></middle></rfc>`,
    "r.xml",
  ).expect("xml")

/** One table-driven case: a name, §A.1's lines, the vector's p, c and DK, and the finding ("" for none). */
class ProseRoundsTestCase {
  name: string
  lines: string[]
  p: string
  c: i32
  dk: string
  want: string
  constructor(name: string, lines: string[], p: string, c: i32, dk: string, want: string) {
    this.name = name
    this.lines = lines
    this.p = p
    this.c = c
    this.dk = dk
    this.want = want
  }
}

/** A case: its name, lines, p, c, DK and the finding wanted. */
const proseRoundsTestCase = (
  name: string,
  lines: string[],
  p: string,
  c: i32,
  dk: string,
  want: string,
): ProseRoundsTestCase => new ProseRoundsTestCase(name, lines, p, c, dk, want)

/** Two rounds, each its own paragraph: P, then c, then DK. */
const proseRoundsTestTwo = (): string[] => [
  '   P = "passwd"',
  "   c = 1",
  `   DK = ${PROSE_ROUNDS_TEST_DK1}`,
  "",
  '   P = "Password"',
  "   c = 2",
  `   DK = ${PROSE_ROUNDS_TEST_DK2}`,
]

/** Whether `got` is what `want` asks: nothing when it is "", else at least one message, each holding it. */
const proseRoundsTestIs = (t: Suite, name: string, got: string[], want: string): void => {
  let ok = want.length === 0 ? got.length === 0 : got.length > 0
  for (const g of got) {
    ok = ok && g.indexOf(want) >= 0
  }
  t.ok(name, ok)
  if (!ok) {
    console.log(`${name}:\n${got.join("\n")}`)
  }
}

/** A string pairs with the round of a repeated label it is printed in, and with no other. */
const proseRoundsTestRows = (t: Suite): void => {
  const dk1 = PROSE_ROUNDS_TEST_DK1
  const dk2 = PROSE_ROUNDS_TEST_DK2
  const two = proseRoundsTestTwo()
  const rows: ProseRoundsTestCase[] = [
    proseRoundsTestCase("the first round", two, "passwd", 1, dk1, ""),
    proseRoundsTestCase("the second round", two, "Password", 2, dk2, ""),
    proseRoundsTestCase(
      "the first round's string, the second's c and DK",
      two,
      "passwd",
      2,
      dk2,
      PROSE_ROUNDS_TEST_OTHER,
    ),
    proseRoundsTestCase(
      "the first round's string and c, the second's DK",
      two,
      "passwd",
      1,
      dk2,
      'the round of the 1st of 2 "DK"',
    ),
    proseRoundsTestCase(
      "the string after its round's labels",
      ["   c = 1", `   DK = ${dk1}`, '   P = "passwd"', "", "   c = 2", `   DK = ${dk2}`, '   P = "Password"'],
      "passwd",
      1,
      dk1,
      "",
    ),
    proseRoundsTestCase(
      "the string in a paragraph before every round",
      ['   The password is "passwd".', "", "   c = 1", `   DK = ${dk1}`, "", "   c = 2", `   DK = ${dk2}`],
      "passwd",
      1,
      dk1,
      PROSE_ROUNDS_TEST_OUTSIDE,
    ),
    proseRoundsTestCase(
      "the string in its own paragraph after its round",
      ["   c = 1", `   DK = ${dk1}`, "", '   P = "passwd"', "", "   c = 2", `   DK = ${dk2}`],
      "passwd",
      1,
      dk1,
      PROSE_ROUNDS_TEST_OUTSIDE,
    ),
    proseRoundsTestCase(
      "the string between two rounds of one paragraph",
      ["   c = 1", `   DK = ${dk1}`, '   P = "passwd"', "   c = 2", `   DK = ${dk2}`],
      "passwd",
      1,
      dk1,
      PROSE_ROUNDS_TEST_MEET,
    ),
    proseRoundsTestCase(
      "the string on the next round's label line",
      ["   c = 1", `   DK = ${dk1}`, '   c = 2 for "passwd"', `   DK = ${dk2}`],
      "passwd",
      1,
      dk1,
      PROSE_ROUNDS_TEST_OTHER,
    ),
    proseRoundsTestCase(
      "a round split by a page break",
      ['   P = "passwd"', "   c = 1", "|~", `   DK = ${dk1}`, "", '   P = "Password"', "   c = 2", `   DK = ${dk2}`],
      "passwd",
      1,
      dk1,
      "",
    ),
    // A page break is no paragraph break: a string between the two rounds
    // it splits is in both.
    proseRoundsTestCase(
      "two rounds split only by a page break, the string between them",
      ['   P = "passwd"', "   c = 1", `   DK = ${dk1}`, "|~", '   P = "Password"', "   c = 2", `   DK = ${dk2}`],
      "Password",
      2,
      dk2,
      PROSE_ROUNDS_TEST_MEET,
    ),
    proseRoundsTestCase(
      "two rounds split only by a page break, each string after its round's labels",
      ["   c = 1", `   DK = ${dk1}`, '   P = "passwd"', "|~", "   c = 2", `   DK = ${dk2}`, '   P = "Password"'],
      "Password",
      2,
      dk2,
      "",
    ),
    proseRoundsTestCase(
      "two rounds split only by a page break, the string of the other",
      ['   P = "passwd"', "   c = 1", `   DK = ${dk1}`, "|~", '   P = "Password"', "   c = 2", `   DK = ${dk2}`],
      "passwd",
      2,
      dk2,
      PROSE_ROUNDS_TEST_OTHER,
    ),
    proseRoundsTestCase(
      "a round split where its gap begins",
      [
        '   P = "passwd"',
        "   c = 1",
        "|<",
        "",
        `   DK = ${dk1}`,
        "",
        '   P = "Password"',
        "   c = 2",
        `   DK = ${dk2}`,
      ],
      "passwd",
      1,
      dk1,
      "",
    ),
    proseRoundsTestCase(
      "a round split where its gap ends",
      [
        '   P = "passwd"',
        "   c = 1",
        "",
        "|>",
        `   DK = ${dk1}`,
        "",
        '   P = "Password"',
        "   c = 2",
        `   DK = ${dk2}`,
      ],
      "passwd",
      1,
      dk1,
      "",
    ),
    proseRoundsTestCase(
      "the string on its round's label line, the next round in the paragraph",
      ['   c = 1 for "passwd"', `   DK = ${dk1}`, "   c = 2", `   DK = ${dk2}`],
      "passwd",
      1,
      dk1,
      "",
    ),
    proseRoundsTestCase(
      "the string printed twice in its round",
      ['   P = "passwd"', "   c = 1", '   again "passwd"', `   DK = ${dk1}`, "", "   c = 2", `   DK = ${dk2}`],
      "passwd",
      1,
      dk1,
      "",
    ),
    // A page break joins two paragraphs only when the sentence before it goes on.
    proseRoundsTestCase(
      "a sentence that ends before a page break, its round after it",
      ['   The password is "passwd".', "|~", "   c = 1", `   DK = ${dk1}`, "", "   c = 2", `   DK = ${dk2}`],
      "passwd",
      1,
      dk1,
      PROSE_ROUNDS_TEST_OUTSIDE,
    ),
    proseRoundsTestCase(
      "a sentence that goes on across a page break into its round",
      ['   The password "passwd" goes with', "|~", "   c = 1", `   DK = ${dk1}`, "", "   c = 2", `   DK = ${dk2}`],
      "passwd",
      1,
      dk1,
      "",
    ),
    proseRoundsTestCase(
      "the string in a round of c and in one of DK, never both",
      ["   c = 1", '   "passwd"', "", `   DK = ${dk1}`, '   "passwd"', "", "   c = 2", "", `   DK = ${dk2}`],
      "passwd",
      1,
      dk1,
      `W1: args[0] "passwd" is printed in RFC §A.1 ("Examples"), but in no one round of args[1] (one of 2 "c"), expect (one of 2 "DK") together, so nothing pairs them as one test case`,
    ),
    // The same, with a third DK: that refusal is the only one, not a second
    // on the labels' counts.
    proseRoundsTestCase(
      "the string in a round of c and in one of DK, never both, DK printed thrice",
      [
        "   c = 1",
        '   "passwd"',
        "",
        `   DK = ${dk1}`,
        '   "passwd"',
        "",
        "   c = 2",
        "",
        `   DK = ${dk2}`,
        "",
        `   DK = ${dk2}`,
      ],
      "passwd",
      1,
      dk1,
      `W1: args[0] "passwd" is printed in RFC §A.1 ("Examples"), but in no one round of args[1] (one of 2 "c"), expect (one of 3 "DK") together, so nothing pairs them as one test case`,
    ),
  ]
  for (const r of rows) {
    proseRoundsTestIs(t, r.name, proseRoundsTestRun(proseRoundsTestText(r.lines), r.p, r.c, r.dk), r.want)
  }
}

/** Two printed strings: each is checked, the second after the first pairs. */
const proseRoundsTestTwoStrings = (t: Suite): void => {
  const dk1 = PROSE_ROUNDS_TEST_DK1
  const dk2 = PROSE_ROUNDS_TEST_DK2
  const lines = [
    '   P = "passwd"',
    "   c = 1",
    `   DK = ${dk1}`,
    "",
    '   P = "passwd", S = "NaCl"',
    "   c = 2",
    `   DK = ${dk2}`,
  ]
  const doc = proseRoundsTestText(lines)
  proseRoundsTestIs(
    t,
    "two strings, both of the second round",
    proseRoundsTestRunTwo(doc, "passwd", "NaCl", 2, dk2),
    "",
  )
  proseRoundsTestIs(
    t,
    "two strings, the first paired by the first round, the second only in the second",
    proseRoundsTestRunTwo(doc, "passwd", "NaCl", 1, dk1),
    PROSE_ROUNDS_TEST_OTHER,
  )
}

/**
 * The rounds are read line by line (gateRoundStarts): the printings of a
 * labelled integer counted on each line add up to those counted in the text.
 */
const proseRoundsTestCounts = (t: Suite): void => {
  const texts: string[][] = [
    ["two lines", "c = 1\nc = 2", "2"],
    ["two on a line", "c = 1 c = 2\nc = 3", "3"],
    ["the value on the next line", "c =\n1", "0"],
    ["the separator on the next line", "c\n= 1", "0"],
    ["a sign at a line's end", "c = -\n1", "0"],
    ["0 at a line's end, x after it", "c = 0\nx1", "1"],
    ["a label in a word", "xc = 1\nc = 2", "1"],
    ["0x at a line's end", "c: 0x\n1f", "0"],
    ["a blank line", "c = 4096\n\nc = 1", "2"],
  ]
  for (const r of texts) {
    let sum = 0
    for (const line of split(r[1], "\n")) {
      sum = sum + gateIntLabelCount(line, "c")
    }
    const whole = gateIntLabelCount(r[1], "c")
    t.eqStr(`counts: ${r[0]}`, `${whole} ${sum}`, `${r[2]} ${r[2]}`)
  }
}

/** A table's rounds: its cells are one paragraph, its rows' blank lines split them. */
const proseRoundsTestXmlRows = (t: Suite): void => {
  const dk1 = PROSE_ROUNDS_TEST_DK1
  const dk2 = PROSE_ROUNDS_TEST_DK2
  const table = `<table><tbody><tr><td>P = "passwd"</td><td>c = 1</td><td>DK = ${dk1}</td></tr><tr><td>P = "Password"</td><td>c = 2</td><td>DK = ${dk2}</td></tr></tbody></table>`
  const doc = proseRoundsTestXml(table)
  proseRoundsTestIs(t, "xml: the first row", proseRoundsTestRunAt(doc, "2", "passwd", 1, dk1), "")
  proseRoundsTestIs(t, "xml: the second row", proseRoundsTestRunAt(doc, "2", "Password", 2, dk2), "")
  proseRoundsTestIs(
    t,
    "xml: the first row's string, the second's c and DK",
    proseRoundsTestRunAt(doc, "2", "passwd", 2, dk2),
    PROSE_ROUNDS_TEST_OTHER,
  )
  proseRoundsTestIs(
    t,
    "xml: the string in a paragraph before the table",
    proseRoundsTestRunAt(
      proseRoundsTestXml(
        `<t>The password is "passwd".</t><table><tbody><tr><td>c = 1</td><td>DK = ${dk1}</td></tr><tr><td>c = 2</td><td>DK = ${dk2}</td></tr></tbody></table>`,
      ),
      "2",
      "passwd",
      1,
      dk1,
    ),
    PROSE_ROUNDS_TEST_OUTSIDE,
  )
  const art = `<artwork>c = 1\nDK = ${dk1}\nP = "passwd"\nc = 2\nDK = ${dk2}</artwork>`
  proseRoundsTestIs(
    t,
    "xml: the string between two rounds of one figure",
    proseRoundsTestRunAt(proseRoundsTestXml(art), "2", "passwd", 1, dk1),
    PROSE_ROUNDS_TEST_MEET,
  )
}

/** A printed string paired with one of several labelled values by its round. */
export const main = (): i32 => {
  const t = new Suite("spec/gates/prose rounds")
  proseRoundsTestRows(t)
  proseRoundsTestXmlRows(t)
  proseRoundsTestTwoStrings(t)
  proseRoundsTestCounts(t)
  return t.done()
}
