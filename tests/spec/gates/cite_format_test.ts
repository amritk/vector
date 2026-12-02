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

/** The findings of a vector P1 whose expect's format constant 04 cites section `section` of rfc5480, the doc. */
const citeFormatTestGate = (doc: RfcDocument, section: string, source: string): string[] => {
  const src = source.length === 0 ? "" : `"source": "${source}", `
  const contract = `{
  "contract": "c9",
  "source": {"title": "T", "rfc": 9000},
  "sources": [{"id": "rfc5480", "rfc": 5480, "file": "rfc5480.txt", "sha256": "00"}],
  "target": {"module": "nish/x"},
  "requirements": [{"id": "R1", "section": "1", "level": "MUST", "quote": "Points start 0x04 here."}],
  "functions": [{"name": "f", "params": [{"name": "p", "type": "bytes"}], "returns": "bytes"}],
  "clauses": [
    {"kind": "vector", "id": "P1", "title": "t", "covers": ["R1"], "source": {"cite": {"section": "3"}}, "call": "f",
     "args": [{"hex": "aabb", "label": "input"}],
     "expect": {"concat": [{"hex": "04", "formatCite": {${src}"section": "${section}"}}, {"hex": "c0ffee01", "label": "output"}]}}
  ]
}`
  const ctx = new CheckContext("contracts/c9.json", ".")
  ctx.contract = contractParse(contract, "c9").expect("parse")
  const set = new SourceSet()
  set.main = "rfc9000"
  set.sources.push(new LoadedSource("rfc9000", "rfc9000.txt", "rfc9000.txt", doc))
  set.sources.push(new LoadedSource("rfc5480", "rfc5480.txt", "rfc5480.txt", doc))
  ctx.sources = set
  return gateFidelity(ctx)
}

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

  // The gate: a cited section that prints the constant passes; one that does not is refused, by name.
  const doc = citeFormatTestDoc(
    ["   It is indicated", "|~", "   by 0x04 here."],
    ["   input:  aabb", "   output: c0ffee01"],
  )
  t.eqStr("the gate: printed in another source's section", citeFormatTestGate(doc, "2", "rfc5480").join("\n"), "")
  t.eqStr("the gate: printed in the main source's section", citeFormatTestGate(doc, "4", "").join("\n"), "")
  t.eqStr(
    "the gate: a section that does not print it",
    citeFormatTestGate(doc, "3", "rfc5480").join("\n"),
    'P1.expect.concat[0]: rfc5480 §3 ("Examples") does not print the format constant 04, as 0x04 or a whole value: cite the section that does, or give the reason the RFC does not print it',
  )
  t.eqStr(
    "the gate: the main source, by its place",
    citeFormatTestGate(doc, "3", "").join("\n"),
    'P1.expect.concat[0]: RFC §3 ("Examples") does not print the format constant 04, as 0x04 or a whole value: cite the section that does, or give the reason the RFC does not print it',
  )
  t.eqStr(
    "the gate: a section the source lacks",
    citeFormatTestGate(doc, "9", "rfc5480").join("\n"),
    "P1.expect.concat[0]: RFC 9000 has no section 9",
  )
  return t.done()
}
