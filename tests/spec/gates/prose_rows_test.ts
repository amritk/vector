import { Suite } from "nish/testing"
import { CheckContext } from "../../../src/spec/check"
import { contractParse } from "../../../src/spec/contract/read"
import { gateFidelity } from "../../../src/spec/gates/fidelity"
import { gateWarnings } from "../../../src/spec/gates/note"
import { LoadedSource, SourceSet } from "../../../src/spec/source/load"
import { RfcDocument, rfcParse } from "../../../src/spec/source/rfc"
import { xmlRead } from "../../../src/spec/xml/doc"

/** The function every vector here calls: a key and a count in, a string out. */
const PROSE_ROWS_TEST_FN: string = `{"name": "f", "params": [{"name": "s", "type": "string"}, {"name": "n", "type": "i32"}], "returns": "string"}`

/** The refusal of values no one example holds together. */
const PROSE_ROWS_TEST_APART: string = "but never "

/**
 * The findings and warnings for vector W1, `f("dGhl", 4096) = "s3pP"`,
 * citing section `id` of `doc`, read from `file`.
 */
const proseRowsTestRun = (doc: RfcDocument, file: string, id: string): string[] =>
  proseRowsTestRunFrom(doc, file, `{"cite": {"section": "${id}"}}`)

/**
 * The findings and warnings for vector W1, `f("dGhl", 4096) = "s3pP"`, its
 * source the JSON `source`, reading `doc` from `file`.
 */
const proseRowsTestRunFrom = (doc: RfcDocument, file: string, source: string): string[] => {
  const contract = `{
  "contract": "c6",
  "source": {"title": "T", "rfc": 9000},
  "target": {"module": "nish/x"},
  "requirements": [{"id": "R1", "section": "1", "level": "MUST", "quote": "It MUST derive."}],
  "functions": [${PROSE_ROWS_TEST_FN}],
  "clauses": [
    {"kind": "vector", "id": "W1", "title": "t", "covers": ["R1"], "source": ${source}, "call": "f",
     "args": [{"str": "dGhl"}, {"int": 4096}], "expect": {"str": "s3pP"}}
  ]
}`
  const ctx = new CheckContext("contracts/c6.json", ".")
  ctx.contract = contractParse(contract, "c6").expect("parse")
  const set = new SourceSet()
  set.main = "rfc9000"
  set.sources.push(new LoadedSource("rfc9000", file, file, doc))
  ctx.sources = set
  const out = gateFidelity(ctx)
  for (const n of gateWarnings(ctx)) {
    out.push(n.message)
  }
  return out
}

/** Page furniture as rfcParse reads it: a footer, a form feed and a header. */
const proseRowsTestBreak = (page: i32): string =>
  `\nAuthor                        Informational                     [Page ${page}]\n\f\nRFC 9000                       Example Spec                     May 2021\n`

/**
 * A text RFC whose section A.1 is `body`'s lines; a line `|~` breaks the page
 * there and a line `H` is a table's heading row between its borders.
 */
const proseRowsTestText = (body: string[]): RfcDocument => {
  const out = ["Request for Comments: 9000", "", "1.  Rules", "", "   It MUST derive.", "", "A.1.  Examples", ""]
  for (const line of body) {
    if (line === "H") {
      out.push(PROSE_ROWS_TEST_RULE)
      out.push("   | key    | n    | answer |")
      out.push(PROSE_ROWS_TEST_RULE)
    } else {
      out.push(line === "|~" ? proseRowsTestBreak(140) : line)
    }
  }
  return rfcParse(`${out.join("\n")}\n`)
}

/** An XML RFC whose section 2 is `body`, its markup. */
const proseRowsTestXml = (body: string): RfcDocument =>
  xmlRead(
    `<rfc number="9000"><middle><section><name>Rules</name><t>It MUST derive.</t></section><section><name>Examples</name>${body}</section></middle></rfc>`,
    "r.xml",
  ).expect("xml")

/** Whether `got` is what `want` asks: nothing when it is "", else at least one message, each holding it. */
const proseRowsTestIs = (t: Suite, name: string, got: string[], want: string): void => {
  let ok = want.length === 0 ? got.length === 0 : got.length > 0
  for (const g of got) {
    ok = ok && g.indexOf(want) >= 0
  }
  t.ok(name, ok)
  if (!ok) {
    console.log(`${name}:\n${got.join("\n")}`)
  }
}

/** One table-driven case: a name, the source (lines or markup) and the finding. */
class ProseRowsTestCase {
  name: string
  lines: string[]
  want: string
  constructor(name: string, lines: string[], want: string) {
    this.name = name
    this.lines = lines
    this.want = want
  }
}

/** A case named `name`, its source `lines`, wanting `want`. */
const proseRowsTestCase = (name: string, lines: string[], want: string): ProseRowsTestCase =>
  new ProseRowsTestCase(name, lines, want)

/** A case named `name`, its source the XML `markup`, wanting `want`. */
const proseRowsTestMarkup = (name: string, markup: string, want: string): ProseRowsTestCase =>
  new ProseRowsTestCase(name, [markup], want)

/** A text table's border line. */
const PROSE_ROWS_TEST_RULE: string = "   +--------+------+--------+"

/** Text tables (xml2rfc v3's `|` rows between `+` borders): each row a name, the section's lines and the finding. */
const proseRowsTestTextRows = (t: Suite): void => {
  const rule = PROSE_ROWS_TEST_RULE
  const rows: ProseRowsTestCase[] = [
    proseRowsTestCase("one row", ["H", '   | "dGhl" | 4096 | "s3pP" |', rule], ""),
    proseRowsTestCase("one row, no bottom border", ["H", '   | "dGhl" | 4096 | "s3pP" |', "", "   The end."], ""),
    proseRowsTestCase(
      "one row, its cells wrapped",
      ["H", '   | "dGhl" | 4096 |        |', '   |        |      | "s3pP" |', rule],
      "",
    ),
    proseRowsTestCase(
      "the next row",
      ["H", '   | "dGhl" | 4096 |        |', rule, '   |        |      | "s3pP" |', rule],
      PROSE_ROWS_TEST_APART,
    ),
    proseRowsTestCase(
      "the next row, no border between",
      ["H", '   | "dGhl" | 4096 | x      |', '   | y      | 1    | "s3pP" |', rule],
      PROSE_ROWS_TEST_APART,
    ),
    proseRowsTestCase(
      "a row split by a page break",
      ["H", '   | "dGhl" | 4096 |        |', "|~", '   |        |      | "s3pP" |', rule],
      "",
    ),
    proseRowsTestCase(
      "another table",
      ["H", '   | "dGhl" | 4096 |        |', rule, "", "H", '   |        |      | "s3pP" |', rule],
      PROSE_ROWS_TEST_APART,
    ),
    proseRowsTestCase(
      "two tables split only by a page break",
      ["H", '   | "dGhl" | 4096 |        |', "|~", "H", '   |        |      | "s3pP" |', rule],
      PROSE_ROWS_TEST_APART,
    ),
    proseRowsTestCase(
      "a sentence after the row",
      ["H", '   | "dGhl" | 4096 |        |', '   It gives "s3pP".'],
      PROSE_ROWS_TEST_APART,
    ),
    proseRowsTestCase(
      "a sentence before the row",
      ['   The key "dGhl" is long:', "H", '   |        | 4096 | "s3pP" |', rule],
      PROSE_ROWS_TEST_APART,
    ),
    // A lone `|` or `+` is no table line: the sentence goes on past it.
    proseRowsTestCase("a lone | in a sentence", ['   The key "dGhl" with', "   |", '   4096 gives "s3pP".'], ""),
    // A line is a row's only with a `|` at both ends: one at either end alone is prose.
    proseRowsTestCase("a line that opens with |", ['   The key "dGhl" with', '   | 4096 gives "s3pP".'], ""),
    proseRowsTestCase("a line that ends with |", ['   The key "dGhl" with 4096 |', '   gives "s3pP".'], ""),
    proseRowsTestCase(
      "a borderless row's blank first cell after a blank line, still its row",
      ['   | "dGhl" | 4096 |        |', "", '   |        |      | "s3pP" |'],
      "",
    ),
    proseRowsTestCase(
      "a borderless row's blank first cell on the next line",
      ['   | "dGhl" | 4096 |        |', '   |        |      | "s3pP" |'],
      "",
    ),
    proseRowsTestCase("a lone + in a sentence", ['   The key "dGhl" with', "   +", '   4096 gives "s3pP".'], ""),
    // A border is a table's edge: a sentence does not go on past it.
    proseRowsTestCase(
      "a - border in a sentence",
      ['   The key "dGhl" with', "   +------+", '   4096 gives "s3pP".'],
      PROSE_ROWS_TEST_APART,
    ),
    proseRowsTestCase(
      "a = border in a sentence",
      ['   The key "dGhl" with', "   +======+", '   4096 gives "s3pP".'],
      PROSE_ROWS_TEST_APART,
    ),
    proseRowsTestCase(
      "a + line with a letter in a sentence",
      ['   The key "dGhl" with', "   +--x--+", '   4096 gives "s3pP".'],
      "",
    ),
    proseRowsTestCase(
      "a sentence before a borderless row",
      ['   The key "dGhl" is long:', '   |        | 4096 | "s3pP" |'],
      PROSE_ROWS_TEST_APART,
    ),
    // The PBKDF2 vectors of RFC 6070 and RFC 7914 laid out as a table, one
    // case a row, with no sentence in the section: each row pairs alone.
    proseRowsTestCase(
      "a PBKDF2 table, no sentence",
      [
        "   +----------+------+--------+",
        "   | P        | c    | DK     |",
        "   +==========+======+========+",
        '   | "passwd" | 1    | "x"    |',
        "   +----------+------+--------+",
        '   | "dGhl"   | 4096 | "s3pP" |',
        "   +----------+------+--------+",
      ],
      "",
    ),
    proseRowsTestCase(
      "a PBKDF2 table, the DK a row down",
      [
        "   +----------+------+--------+",
        "   | P        | c    | DK     |",
        "   +==========+======+========+",
        '   | "dGhl"   | 4096 | "x"    |',
        "   +----------+------+--------+",
        '   | "passwd" | 1    | "s3pP" |',
        "   +----------+------+--------+",
      ],
      PROSE_ROWS_TEST_APART,
    ),
    proseRowsTestCase("prose, no table", ['   The key "dGhl" with 4096 gives "s3pP".'], ""),
    proseRowsTestCase("prose, no sentence end", ['   The key "dGhl" with 4096 gives "s3pP"'], PROSE_ROWS_TEST_APART),
  ]
  for (const r of rows) {
    proseRowsTestIs(t, `text: ${r.name}`, proseRowsTestRun(proseRowsTestText(r.lines), "r.txt", "A.1"), r.want)
  }
}

/** An XML `<table>` of rows, each row's cells. */
const proseRowsTestTable = (rows: string[][]): string => {
  let out = "<table><thead><tr><th>key</th><th>n</th><th>answer</th></tr></thead><tbody>"
  for (const r of rows) {
    out = `${out}<tr>${r.map((c: string): string => `<td>${c}</td>`).join("")}</tr>`
  }
  return `${out}</tbody></table>`
}

/** XML tables: each row a name, section 2's markup and the finding. */
const proseRowsTestXmlRows = (t: Suite): void => {
  const rows: ProseRowsTestCase[] = [
    proseRowsTestMarkup("one row", proseRowsTestTable([['"dGhl"', "4096", '"s3pP"']]), ""),
    proseRowsTestMarkup("one row, an empty cell in it", proseRowsTestTable([['"dGhl"', "", "4096", '"s3pP"']]), ""),
    proseRowsTestMarkup(
      "one row, a sentence in a cell",
      proseRowsTestTable([['"dGhl"', "4096", 'It gives "s3pP"']]),
      "",
    ),
    proseRowsTestMarkup(
      "the next row",
      proseRowsTestTable([
        ['"dGhl"', "4096", ""],
        ["", "", '"s3pP"'],
      ]),
      PROSE_ROWS_TEST_APART,
    ),
    proseRowsTestMarkup(
      "the next row, after an empty last cell",
      proseRowsTestTable([
        ['"dGhl"', "4096", ""],
        ['"s3pP"', "", ""],
      ]),
      PROSE_ROWS_TEST_APART,
    ),
    // 4096 and 1 are bare words, which no blank line splits (xmlBareCell): only the row's mark ends it.
    proseRowsTestMarkup(
      "the next row, bare cells between",
      proseRowsTestTable([
        ['"dGhl"', "4096"],
        ["1", '"s3pP"'],
      ]),
      PROSE_ROWS_TEST_APART,
    ),
    proseRowsTestMarkup(
      "another table",
      `${proseRowsTestTable([['"dGhl"', "4096", ""]])}${proseRowsTestTable([["", "", '"s3pP"']])}`,
      PROSE_ROWS_TEST_APART,
    ),
    proseRowsTestMarkup(
      "a paragraph after the row",
      `${proseRowsTestTable([['"dGhl"', "4096", ""]])}<t>It gives "s3pP".</t>`,
      PROSE_ROWS_TEST_APART,
    ),
    proseRowsTestMarkup(
      "a paragraph before a row, no heading",
      '<t>The key "dGhl"</t><table><tbody><tr><td>4096</td><td>"s3pP"</td></tr></tbody></table>',
      PROSE_ROWS_TEST_APART,
    ),
    proseRowsTestMarkup(
      "a paragraph before the row",
      `<t>The key "dGhl"</t>${proseRowsTestTable([["", "4096", '"s3pP"']])}`,
      PROSE_ROWS_TEST_APART,
    ),
    proseRowsTestMarkup(
      "a PBKDF2 table, no sentence",
      proseRowsTestTable([
        ['"passwd"', "1", '"x"'],
        ['"dGhl"', "4096", '"s3pP"'],
        ['"pass"', "2", '"y"'],
      ]),
      "",
    ),
    proseRowsTestMarkup("prose, no table", '<t>The key "dGhl" with 4096 gives "s3pP".</t>', ""),
  ]
  for (const r of rows) {
    proseRowsTestIs(t, `xml: ${r.name}`, proseRowsTestRun(proseRowsTestXml(r.lines.join("")), "r.xml", "2"), r.want)
  }
}

/** The command of PROSE_ROWS_TEST_COMMAND, which echoes the vector's arguments. */
const PROSE_ROWS_TEST_CMD: string = "python3 ref.py dGhl 4096"

/** A command source running PROSE_ROWS_TEST_CMD, its args section 2's. */
const PROSE_ROWS_TEST_COMMAND: string = `{"command": "python3 ref.py dGhl 4096"}, "section": "2"`

/** The refusal of a value printed twice in the paragraph that pairs the values. */
const PROSE_ROWS_TEST_TWICE: string = "printed more than once"

/**
 * A command source's own row, the one that prints its command, is its test
 * case: a value it prints again (in the command, the expected value or the
 * title) is not a second printing. Each row is a name, the source JSON,
 * section 2's markup and the finding.
 */
const proseRowsTestCommandRows = (t: Suite): void => {
  const call = '<tt>f("dGhl", 4096)</tt>'
  const cmd = `<tt>${PROSE_ROWS_TEST_CMD}</tt>`
  const rows: string[][] = [
    ["its own row, the command echoing 4096", PROSE_ROWS_TEST_COMMAND, proseRowsTestTable([[call, '"s3pP"', cmd]]), ""],
    [
      "its own row, the command its first cell",
      PROSE_ROWS_TEST_COMMAND,
      proseRowsTestTable([[cmd, call, '"s3pP"']]),
      "",
    ],
    [
      "its own row, 4096 in the title too",
      PROSE_ROWS_TEST_COMMAND,
      proseRowsTestTable([[call, '"s3pP"', cmd, "4096 rounds"]]),
      "",
    ],
    [
      "another command's row",
      PROSE_ROWS_TEST_COMMAND,
      proseRowsTestTable([[call, '"s3pP"', "<tt>python3 ref.py dGhl 4096 x</tt>"]]),
      PROSE_ROWS_TEST_TWICE,
    ],
    [
      "its command in a paragraph, not a row",
      PROSE_ROWS_TEST_COMMAND,
      `<t>The key "dGhl" with 4096 runs ${PROSE_ROWS_TEST_CMD}.</t>`,
      PROSE_ROWS_TEST_TWICE,
    ],
    [
      "a cited vector's row printing 4096 twice",
      '{"cite": {"section": "2"}}',
      proseRowsTestTable([['"dGhl"', "4096", '"s3pP"', "4096"]]),
      PROSE_ROWS_TEST_TWICE,
    ],
  ]
  for (const r of rows) {
    proseRowsTestIs(t, `command: ${r[0]}`, proseRowsTestRunFrom(proseRowsTestXml(r[2]), "r.xml", r[1]), r[3])
  }
}

/** A table row read as one prose sentence. */
export const main = (): i32 => {
  const t = new Suite("spec/gates/prose rows")
  proseRowsTestTextRows(t)
  proseRowsTestXmlRows(t)
  proseRowsTestCommandRows(t)
  return t.done()
}
