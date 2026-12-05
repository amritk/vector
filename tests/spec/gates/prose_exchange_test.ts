import { Suite } from "nish/testing"
import { CheckContext } from "../../../src/spec/check"
import { contractParse } from "../../../src/spec/contract/read"
import { gateExchanges } from "../../../src/spec/gates/exchange"
import { gateFidelity } from "../../../src/spec/gates/fidelity"
import { LoadedSource, SourceSet } from "../../../src/spec/source/load"
import { RfcDocument, RfcSection, rfcNormalize, rfcParse } from "../../../src/spec/source/rfc"

/**
 * The fidelity findings for vector X1, `f(ascii "pencil", "Zg==", i 4096) =
 * "s3pP"`, as RFC 7677 section 3 prints its example, citing section `id`.
 */
const proseExchangeTestRun = (doc: RfcDocument, id: string): string[] => {
  const contract = `{
  "contract": "c7",
  "source": {"title": "T", "rfc": 9000},
  "target": {"module": "nish/x"},
  "requirements": [{"id": "R1", "section": "1", "level": "MUST", "quote": "It MUST derive."}],
  "functions": [{"name": "f", "params": [{"name": "p", "type": "bytes"}, {"name": "s", "type": "string"}, {"name": "i", "type": "i32"}], "returns": "string"}],
  "clauses": [
    {"kind": "vector", "id": "X1", "title": "t", "covers": ["R1"], "source": {"cite": {"section": "${id}"}}, "call": "f",
     "args": [{"ascii": "pencil"}, {"str": "Zg=="}, {"int": 4096, "label": "i"}], "expect": {"str": "s3pP"}}
  ]
}`
  const ctx = new CheckContext("contracts/c7.json", ".")
  ctx.contract = contractParse(contract, "c7").expect("parse")
  const set = new SourceSet()
  set.main = "rfc9000"
  set.sources.push(new LoadedSource("rfc9000", "r.txt", "r.txt", doc))
  ctx.sources = set
  return gateFidelity(ctx)
}

/** Page furniture as rfcParse reads it: a footer, a form feed and a header. */
const proseExchangeTestBreak = (): string =>
  `\nAuthor                        Informational                     [Page 7]\n\f\nRFC 9000                       Example Spec                     May 2021\n`

/** A text RFC whose section A.1 is `body`'s lines; a line `|~` breaks the page there. */
const proseExchangeTestText = (body: string[]): RfcDocument => {
  const out = ["Request for Comments: 9000", "", "1.  Rules", "", "   It MUST derive.", "", "A.1.  Examples", ""]
  for (const line of body) {
    out.push(line === "|~" ? proseExchangeTestBreak() : line)
  }
  return rfcParse(`${out.join("\n")}\n`)
}

/** Section `id` of `doc`, or an empty one. */
const proseExchangeTestSection = (doc: RfcDocument, id: string): RfcSection => {
  for (const s of doc.sections) {
    if (s.id === id) {
      return s
    }
  }
  return new RfcSection("", "", [], [])
}

/** Line `i` of a section, trimmed, or "?" outside it. */
const proseExchangeTestLine = (sec: RfcSection, i: i32): string =>
  i >= 0 && i < sec.lines.length ? rfcNormalize(sec.lines[i]) : "?"

/** The example's introducing paragraph. */
const PROSE_EXCHANGE_TEST_INTRO: string = "   This is an example.  The password 'pencil' is used."

/** The example's first two messages, the salt after `s=` inside the second. */
const proseExchangeTestHead = (): string[] => [
  "   C: n,,n=user,r=abc",
  "",
  "   S: r=abcdef,",
  "      s=Zg==,i=4096",
  "",
]

/** The example's last message. */
const PROSE_EXCHANGE_TEST_LAST: string = "   S: v=xyz"

/** A row: its name, the section's lines, and "" when it pairs, else what every finding holds. */
class ProseExchangeTestRow {
  name: string
  body: string[]
  want: string
  constructor(name: string, body: string[], want: string) {
    this.name = name
    this.body = body
    this.want = want
  }
}

/** `a` then `b`. */
const proseExchangeTestJoin = (a: string[], b: string[]): string[] => {
  const out: string[] = []
  for (const x of a) {
    out.push(x)
  }
  for (const x of b) {
    out.push(x)
  }
  return out
}

/** The example with `tail` after its first two messages, introduced by `intro`. */
const proseExchangeTestWith = (intro: string[], tail: string[]): string[] =>
  proseExchangeTestJoin(proseExchangeTestJoin(intro, [""]), proseExchangeTestJoin(proseExchangeTestHead(), tail))

/** The refusal of values no one example holds together. */
const PROSE_EXCHANGE_TEST_APART: string = "never on one line or in one sentence together"

/** Pairs the password in the introducing sentence with the proof in the transcript after it, and refuses each look-alike. */
export const main = (): i32 => {
  const t = new Suite("spec/gates/prose exchange")
  const intro = [PROSE_EXCHANGE_TEST_INTRO]
  const proof = "   C: c=biws,r=abcdef,p=s3pP"
  const rows: ProseExchangeTestRow[] = [
    new ProseExchangeTestRow(
      "the example right after its introduction",
      proseExchangeTestWith(intro, [proof, "", PROSE_EXCHANGE_TEST_LAST]),
      "",
    ),
    new ProseExchangeTestRow(
      "a page break between two messages",
      proseExchangeTestWith(intro, ["|~", proof, "", PROSE_EXCHANGE_TEST_LAST]),
      "",
    ),
    new ProseExchangeTestRow(
      "a page break inside a message, the proof on its deeper continuation",
      proseExchangeTestWith(intro, ["   C: c=biws,r=abcdef,", "|~", "      p=s3pP", "", PROSE_EXCHANGE_TEST_LAST]),
      "",
    ),
    new ProseExchangeTestRow(
      "the introduction split over a page break",
      proseExchangeTestWith(["   This is an example.  The password", "|~", "   'pencil' is used."], [proof]),
      "",
    ),
    new ProseExchangeTestRow(
      "the introduction split by a page break after a sentence is two paragraphs",
      proseExchangeTestWith(["   The password 'pencil' is used.", "|~", "   This is an example."], [proof]),
      PROSE_EXCHANGE_TEST_APART,
    ),
    new ProseExchangeTestRow(
      "another paragraph between the introduction and the example",
      proseExchangeTestWith([PROSE_EXCHANGE_TEST_INTRO, "", "   Another paragraph follows."], [proof]),
      PROSE_EXCHANGE_TEST_APART,
    ),
    new ProseExchangeTestRow(
      "an introduction ending no sentence",
      proseExchangeTestWith(["   This is an example.  The password 'pencil' is used"], [proof]),
      PROSE_EXCHANGE_TEST_APART,
    ),
    new ProseExchangeTestRow(
      "the password in an earlier sentence than the last",
      proseExchangeTestWith(["   The password 'pencil' is used.  This is an example."], [proof]),
      PROSE_EXCHANGE_TEST_APART,
    ),
    new ProseExchangeTestRow(
      "the proof in a block after the example, split from it only by a page break",
      proseExchangeTestWith(intro, ["   C: c=biws,r=abcdef,", "|~", "   p=s3pP"]),
      PROSE_EXCHANGE_TEST_APART,
    ),
    new ProseExchangeTestRow(
      "the proof on a deeper line after a blank line, no page break",
      proseExchangeTestWith(intro, ["   C: c=biws,r=abcdef,", "", "      p=s3pP"]),
      PROSE_EXCHANGE_TEST_APART,
    ),
    new ProseExchangeTestRow(
      "the proof in a block that opens no message",
      proseExchangeTestWith(intro, ["   c: c=biws,r=abcdef,p=s3pP"]),
      PROSE_EXCHANGE_TEST_APART,
    ),
    new ProseExchangeTestRow(
      "the proof printed twice",
      proseExchangeTestWith(intro, [proof, "", "   S: v=s3pP"]),
      PROSE_EXCHANGE_TEST_APART,
    ),
    new ProseExchangeTestRow(
      "the salt printed twice",
      proseExchangeTestWith(intro, [proof, "", "   S: s=Zg==,v=1"]),
      PROSE_EXCHANGE_TEST_APART,
    ),
    new ProseExchangeTestRow(
      "the proof on the transcript's first line",
      [PROSE_EXCHANGE_TEST_INTRO, "", proof, "", "   S: r=abcdef,", "      s=Zg==,i=4096"],
      "",
    ),
    new ProseExchangeTestRow(
      "the salt in an earlier sentence of the introduction, not the transcript",
      [
        "   The salt is s=Zg==, as shown.  The password 'pencil' is used.",
        "",
        "   C: n,,n=user,r=abc",
        "",
        "   S: r=abcdef,i=4096",
        "",
        proof,
      ],
      PROSE_EXCHANGE_TEST_APART,
    ),
    new ProseExchangeTestRow(
      "every value in the transcript, none in the introduction",
      proseExchangeTestWith(["   This is an example."], ["   C: n,,n=pencil,r=abc", "", proof]),
      PROSE_EXCHANGE_TEST_APART,
    ),
    new ProseExchangeTestRow(
      "no transcript: the values in plain paragraphs",
      [PROSE_EXCHANGE_TEST_INTRO, "", "   The salt is s=Zg==,i=4096", "", "   The proof is p=s3pP"],
      PROSE_EXCHANGE_TEST_APART,
    ),
  ]
  for (const r of rows) {
    const got = proseExchangeTestRun(proseExchangeTestText(r.body), "A.1")
    let ok = r.want.length === 0 ? got.length === 0 : got.length > 0
    for (const g of got) {
      ok = ok && (r.want.length === 0 || g.indexOf(r.want) >= 0)
    }
    if (!ok) {
      console.log(`${r.name}:\n  ${got.join("\n  ")}`)
    }
    t.ok(r.name, ok)
  }
  const split = proseExchangeTestText(
    proseExchangeTestWith(["   This is an example.  The password", "|~", "   'pencil' is used:"], [proof]),
  )
  const exs = gateExchanges(proseExchangeTestSection(split, "A.1"))
  t.ok("one exchange", exs.length === 1)
  for (const ex of exs) {
    t.eqStr(
      "its introduction joined over the page break",
      ex.intro,
      "This is an example. The password 'pencil' is used:",
    )
  }
  const shapes: ProseExchangeTestRow[] = [
    new ProseExchangeTestRow(
      "a transcript after its introduction",
      ["   Intro.", "", "   C: a", "", "   S: b"],
      "Intro. => C: a .. S: b",
    ),
    new ProseExchangeTestRow("a digit opens no message", ["   Intro.", "", "   1: a"], ""),
    new ProseExchangeTestRow("a word before the colon opens no message", ["   Intro.", "", "   Ca n,,n=user"], ""),
    new ProseExchangeTestRow("no blank after the colon opens no message", ["   Intro.", "", "   C:n,,n=user"], ""),
    new ProseExchangeTestRow(
      "an introduction ending with a colon",
      ["   Intro:", "", "   C: a"],
      "Intro: => C: a .. C: a",
    ),
    new ProseExchangeTestRow("an introduction ending no sentence", ["   Intro", "", "   C: a"], ""),
    new ProseExchangeTestRow(
      "a page break is not carried past a blank line",
      ["   Intro.", "", "   C: a", "|~", "   S: b", "", "      deeper"],
      "Intro. => C: a .. S: b",
    ),
    new ProseExchangeTestRow(
      "a deeper message moves the indent a continuation must pass",
      ["   Intro.", "", "   C: a", "", "      S: b", "|~", "      more"],
      "Intro. => C: a .. S: b",
    ),
    new ProseExchangeTestRow(
      "a continuation after a page break goes on the message",
      ["   Intro.", "", "   C: a", "|~", "      more"],
      "Intro. => C: a .. more",
    ),
    new ProseExchangeTestRow(
      "a paragraph above with no page break stays apart",
      ["   First para", "", "   Second para.", "", "   C: a"],
      "Second para. => C: a .. C: a",
    ),
    new ProseExchangeTestRow(
      "a paragraph above a page break that ends a sentence stays apart",
      ["   First para.", "|~", "   Second para.", "", "   C: a"],
      "Second para. => C: a .. C: a",
    ),
    new ProseExchangeTestRow(
      "a paragraph above a page break that ends no sentence goes on",
      ["   First para", "|~", "   second para.", "", "   C: a"],
      "First para second para. => C: a .. C: a",
    ),
    new ProseExchangeTestRow(
      "a message above a page break is not an introduction",
      ["   C: a", "|~", "   Second para.", "", "   C: b"],
      "Second para. => C: b .. C: b",
    ),
  ]
  for (const r of shapes) {
    const sec = proseExchangeTestSection(proseExchangeTestText(r.body), "A.1")
    const got: string[] = []
    for (const ex of gateExchanges(sec)) {
      got.push(`${ex.intro} => ${proseExchangeTestLine(sec, ex.first)} .. ${proseExchangeTestLine(sec, ex.last)}`)
    }
    t.eqStr(r.name, got.join(" | "), r.want)
  }
  const another = proseExchangeTestRun(
    rfcParse(
      `${["Request for Comments: 9000", "", "1.  Rules", "", "   It MUST derive.", "", "A.1.  Examples", "", PROSE_EXCHANGE_TEST_INTRO, "", "A.2.  More", ""].join("\n")}\n${proseExchangeTestHead().join("\n")}\n${proof}\n`,
    ),
    "A.2",
  )
  t.ok("the introduction in another section", another.length > 0)
  return t.done()
}
