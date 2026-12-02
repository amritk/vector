import { Suite } from "nish/testing"
import { CheckContext } from "../../../src/spec/check"
import { contractParse } from "../../../src/spec/contract/read"
import { gateFidelity, gateFormatPrinted } from "../../../src/spec/gates/fidelity"
import { LoadedSource, SourceSet } from "../../../src/spec/source/load"
import { RfcDocument, RfcSection, rfcParse, rfcSection } from "../../../src/spec/source/rfc"

// A format constant that cites a section instead of a reason (`formatCite`)
// is printed there: as a token `0x04`, or as a whole dump value. The text
// goes through rfcParse with real `[Page N]` footers and `\f` headers.

/** A page break: blank lines, the footer, a form feed, the next page's header. */
const CITE_FORMAT_TEST_BREAK: string =
  "\nTurner                       Standards Track                    [Page 6]\n\f\nRFC 9000                       Example Spec                     May 2021\n"

/**
 * An RFC whose section 2 is `two`'s lines and section 3 is `three`'s (`|~` a
 * page break), between a section 1 and a section 4 that print `0x04`.
 */
const citeFormatTestDoc = (two: string[], three: string[]): RfcDocument => {
  const lines = ["Request for Comments: 9000", "", "1.  Intro", "", "   Points start 0x04 here.", ""]
  lines.push("2.  Encoding")
  lines.push("")
  for (const l of two) {
    lines.push(l === "|~" ? CITE_FORMAT_TEST_BREAK : l)
  }
  lines.push("")
  lines.push("3.  Examples")
  lines.push("")
  for (const l of three) {
    lines.push(l === "|~" ? CITE_FORMAT_TEST_BREAK : l)
  }
  lines.push("")
  lines.push("4.  Other")
  lines.push("")
  lines.push("   The other form is 0x04.")
  return rfcParse(`${lines.join("\n")}\n`)
}

/** Whether section `id` of the doc prints `hex`, as gateFormatPrinted says. */
const citeFormatTestPrinted = (doc: RfcDocument, id: string, hex: string): string => {
  const sec: RfcSection | null = rfcSection(doc, id)
  if (sec === null) {
    return "no section"
  }
  return gateFormatPrinted(sec, hex) ? "printed" : "not printed"
}

/** One row: section 2's lines, the hex, and whether section 2 prints it. */
class CiteFormatTestRow {
  name: string
  two: string[]
  hex: string
  want: string
  constructor(name: string, two: string[], hex: string, want: string) {
    this.name = name
    this.two = two
    this.hex = hex
    this.want = want
  }
}

/** The cited format constant 04 on P1's expect: `{"source": "<source>", "section": "<section>"}`. */
const citeFormatTestCite = (section: string, source: string): string =>
  `{"hex": "04", "formatCite": {${source.length === 0 ? "" : `"source": "${source}", `}"section": "${section}"}}`

/** The findings of a vector P1 with args `args` and expect `expect`, rfc9000 `main` and rfc5480 `other`. */
const citeFormatTestRun = (main: RfcDocument, other: RfcDocument, args: string, expect: string): string[] => {
  const contract = `{
  "contract": "c9",
  "source": {"title": "T", "rfc": 9000},
  "sources": [{"id": "rfc5480", "rfc": 5480, "file": "rfc5480.txt", "sha256": "00"}],
  "target": {"module": "nish/x"},
  "requirements": [{"id": "R1", "section": "1", "level": "MUST", "quote": "Points start 0x04 here."}],
  "functions": [{"name": "f", "params": [{"name": "p", "type": "bytes"}], "returns": "bytes"}],
  "clauses": [
    {"kind": "vector", "id": "P1", "title": "t", "covers": ["R1"], "source": {"cite": {"section": "3"}}, "call": "f",
     "args": [${args}], "expect": ${expect}}
  ]
}`
  const ctx = new CheckContext("contracts/c9.json", ".")
  ctx.contract = contractParse(contract, "c9").expect("parse")
  const set = new SourceSet()
  set.main = "rfc9000"
  set.sources.push(new LoadedSource("rfc9000", "rfc9000.txt", "rfc9000.txt", main))
  set.sources.push(new LoadedSource("rfc5480", "rfc5480.txt", "rfc5480.txt", other))
  ctx.sources = set
  return gateFidelity(ctx)
}

/** The findings of P1, whose expect's format constant 04 cites section `section` of `source`. */
const citeFormatTestGate = (main: RfcDocument, other: RfcDocument, section: string, source: string): string[] =>
  citeFormatTestRun(
    main,
    other,
    `{"hex": "aabb", "label": "input"}`,
    `{"concat": [${citeFormatTestCite(section, source)}, {"hex": "c0ffee01", "label": "output"}]}`,
  )

/** RFC 5480, apart from the main RFC: only its section 2 prints 0x04. */
const citeFormatTestOther = (): RfcDocument =>
  rfcParse(
    `${[
      "Request for Comments: 5480",
      "",
      "1.  Intro",
      "",
      "   Nothing here.",
      "",
      "2.  Encoding",
      "",
      "   The first octet is 0x04.",
      "",
      "3.  Examples",
      "",
      "   None.",
      "",
      "4.  Other",
      "",
      "   Nothing here either.",
    ].join("\n")}\n`,
  )

/** The refusal at `at` (P1's expect part 0 unless given) of a cited section `where` titled `title` that does not print 04. */
const citeFormatTestRefused = (where: string, title: string, at: string = "P1.expect.concat[0]"): string =>
  `${at}: ${where} ("${title}") does not print the format constant 04, as 0x04 or a whole value: cite the section that does, or give the reason the RFC does not print it`

/** An argument concat whose first part is `cite`. */
const citeFormatTestArg = (cite: string): string => `{"concat": [${cite}, {"hex": "aabb", "label": "input"}]}`

/** An expect whose nested concat's first part is `cite`. */
const citeFormatTestNest = (cite: string): string =>
  `{"concat": [{"concat": [${cite}, {"hex": "c0ffee01", "label": "output"}]}]}`

/** gateFormatPrinted, table-driven, and the fidelity gate on a cited format constant. */
export const main = (): i32 => {
  const t = new Suite("spec/gates cite format")
  const rows: CiteFormatTestRow[] = [
    new CiteFormatTestRow("0x04 in prose", ["   The point starts with 0x04 and then X."], "04", "printed"),
    new CiteFormatTestRow("0x04 ending a sentence", ["   The uncompressed form is 0x04."], "04", "printed"),
    new CiteFormatTestRow("0X04, case aside", ["   It starts with 0X04 here."], "04", "printed"),
    new CiteFormatTestRow(
      "0x04 just before a page break",
      ["   The uncompressed form is indicated", "   by 0x04 here.", "|~", "   The rest follows."],
      "04",
      "printed",
    ),
    new CiteFormatTestRow(
      "0x04 just after a page break",
      ["   The uncompressed form is indicated", "|~", "   by 0x04 here."],
      "04",
      "printed",
    ),
    new CiteFormatTestRow("bare 04, no 0x: a number, not hex", ["   The form is 04 here."], "04", "not printed"),
    new CiteFormatTestRow("0x0400, a longer token", ["   The form is 0x0400 here."], "04", "not printed"),
    new CiteFormatTestRow("0x404, a longer token", ["   The form is 0x404 here."], "04", "not printed"),
    new CiteFormatTestRow("0x05, another byte", ["   The form is 0x05 here."], "04", "not printed"),
    new CiteFormatTestRow("0x02 asked, 0x04 printed", ["   The form is 0x04 here."], "02", "not printed"),
    new CiteFormatTestRow("a whole dump value", ["   prefix: 04", "   point:  c0ffee01"], "04", "printed"),
    new CiteFormatTestRow("a dump value it only starts", ["   prefix: 04c0ffee01"], "04", "not printed"),
    new CiteFormatTestRow("nothing", ["   No constants here."], "04", "not printed"),
    new CiteFormatTestRow("0x0400, a two-byte constant", ["   The form is 0x0400 here."], "0400", "printed"),
    new CiteFormatTestRow("0x04 asked as 0400", ["   The form is 0x04 here."], "0400", "not printed"),
    new CiteFormatTestRow("0xA1, a letter constant", ["   The form is 0xA1 here."], "a1", "printed"),
    new CiteFormatTestRow("0xa1, lowercase", ["   The form is 0xa1 here."], "a1", "printed"),
    new CiteFormatTestRow("0xA1 asked as a2", ["   The form is 0xA1 here."], "a2", "not printed"),
    new CiteFormatTestRow("0x04 inside a word", ["   The form is ab0x04 here."], "04", "not printed"),
    new CiteFormatTestRow("0x04 inside 0x04ff", ["   The form is 0x04ff here."], "04", "not printed"),
    new CiteFormatTestRow(
      "a dump value just above a page break",
      ["   prefix: 04", "|~", "   The rest follows."],
      "04",
      "printed",
    ),
    new CiteFormatTestRow(
      "a dump value just below a page break",
      ["   The rest is first.", "|~", "   prefix: 04"],
      "04",
      "printed",
    ),
    new CiteFormatTestRow(
      "a dump value straddling a page break",
      ["   key:    0400", "|~", "           c0ff"],
      "0400c0ff",
      "printed",
    ),
    new CiteFormatTestRow(
      "a straddling dump's first line alone",
      ["   key:    0400", "|~", "           c0ff"],
      "0400",
      "not printed",
    ),
    new CiteFormatTestRow(
      "two dumps split by a page break, joined",
      ["   a:      0400", "|~", "   b:      c0ff"],
      "0400c0ff",
      "not printed",
    ),
    new CiteFormatTestRow(
      "two dumps split by a page break, the first",
      ["   a:      0400", "|~", "   b:      c0ff"],
      "0400",
      "printed",
    ),
    new CiteFormatTestRow(
      "two dumps split by a page break, the second",
      ["   a:      0400", "|~", "   b:      c0ff"],
      "c0ff",
      "printed",
    ),
  ]
  for (const r of rows) {
    t.eqStr(
      r.name,
      citeFormatTestPrinted(citeFormatTestDoc(r.two, ["   input:  aabb", "   output: c0ffee01"]), "2", r.hex),
      r.want,
    )
  }
  const sib = citeFormatTestDoc(["   No constants here."], ["   input:  aabb", "   output: c0ffee01"])
  t.eqStr("a sibling section's 0x04 is not this one's (before)", citeFormatTestPrinted(sib, "1", "04"), "printed")
  t.eqStr("a sibling section's 0x04 is not this one's", citeFormatTestPrinted(sib, "2", "04"), "not printed")
  t.eqStr("a sibling section's 0x04 is not this one's (after)", citeFormatTestPrinted(sib, "4", "04"), "printed")

  // A section counts its subsections: 2 holds 2.1, which prints 0x04; 2.2 does not.
  const nested = rfcParse(
    `${[
      "Request for Comments: 5480",
      "",
      "1.  Intro",
      "",
      "   Nothing here.",
      "",
      "2.  Encoding",
      "",
      "   The forms follow.",
      "",
      "2.1.  Uncompressed",
      "",
      "   The first octet is 0x04.",
      "",
      "2.2.  Compressed",
      "",
      "   The first octet is 0x02 or 0x03.",
    ].join("\n")}\n`,
  )
  t.eqStr("a parent section prints its subsection's constant", citeFormatTestPrinted(nested, "2", "04"), "printed")
  t.eqStr("the subsection that prints it", citeFormatTestPrinted(nested, "2.1", "04"), "printed")
  t.eqStr("a sibling subsection does not", citeFormatTestPrinted(nested, "2.2", "04"), "not printed")
  // The gate: a cited section that prints the constant passes; one that does not is refused, by name.
  // The main RFC (rfc9000) prints 0x04 in sections 1 and 4; rfc5480 only in section 2.
  const doc = citeFormatTestDoc(["   No constants here."], ["   input:  aabb", "   output: c0ffee01"])
  const other = citeFormatTestOther()
  t.eqStr(
    "the gate: printed in another source's section",
    citeFormatTestGate(doc, other, "2", "rfc5480").join("\n"),
    "",
  )
  t.eqStr(
    "the gate: another source's section, not the main one's",
    citeFormatTestGate(doc, other, "4", "rfc5480").join("\n"),
    citeFormatTestRefused("rfc5480 §4", "Other"),
  )
  t.eqStr("the gate: printed in the main source's section", citeFormatTestGate(doc, other, "4", "").join("\n"), "")
  t.eqStr(
    "the gate: the main source's section, not another's",
    citeFormatTestGate(doc, other, "2", "").join("\n"),
    citeFormatTestRefused("RFC §2", "Encoding"),
  )
  t.eqStr(
    "the gate: a section that does not print it",
    citeFormatTestGate(doc, other, "3", "rfc5480").join("\n"),
    citeFormatTestRefused("rfc5480 §3", "Examples"),
  )
  t.eqStr(
    "the gate: a section the source lacks",
    citeFormatTestGate(doc, other, "9", "rfc5480").join("\n"),
    "P1.expect.concat[0]: RFC 5480 has no section 9",
  )
  // A cited part in an argument, and one in a nested concat, are each gated.
  const expect = `{"hex": "c0ffee01", "label": "output"}`
  t.eqStr(
    "the gate: a cited argument part, printed",
    citeFormatTestRun(doc, other, citeFormatTestArg(citeFormatTestCite("2", "rfc5480")), expect).join("\n"),
    "",
  )
  t.eqStr(
    "the gate: a cited argument part, not printed",
    citeFormatTestRun(doc, other, citeFormatTestArg(citeFormatTestCite("3", "rfc5480")), expect).join("\n"),
    citeFormatTestRefused("rfc5480 §3", "Examples", "P1.args[0].concat[0]"),
  )
  const input = `{"hex": "aabb", "label": "input"}`
  const nestOk = citeFormatTestRun(doc, other, input, citeFormatTestNest(citeFormatTestCite("2", "rfc5480")))
  t.eqStr("the gate: a nested cited part, printed", nestOk.join("\n"), "")
  t.eqStr(
    "the gate: a nested cited part, not printed",
    citeFormatTestRun(doc, other, input, citeFormatTestNest(citeFormatTestCite("3", "rfc5480"))).join("\n"),
    citeFormatTestRefused("rfc5480 §3", "Examples", "P1.expect.concat[0].concat[0]"),
  )
  return t.done()
}
