import { Suite } from "nish/testing"
import { readTextOrNull } from "../../../src/core/fs"
import {
  HexValue,
  RfcDocument,
  RfcSection,
  rfcHexPrinted,
  rfcHexValues,
  rfcParse,
  rfcSection,
} from "../../../src/spec/source/rfc"

/** The section `id` of `doc`, or an empty one when it is missing. */
const rfcQuotedTestSection = (doc: RfcDocument, id: string): RfcSection => {
  const s = rfcSection(doc, id)
  if (s === null) {
    return new RfcSection(id, "missing", [], [])
  }
  return s
}

/** The hex values of a one-section RFC whose body is `body`, their hex joined by spaces. */
const rfcQuotedTestValues = (body: string): string => {
  const text = `Request for Comments: 1\n\f\n1.  Intro\n\n${body}\n`
  return rfcHexValues(rfcQuotedTestSection(rfcParse(text), "1"))
    .map((v: HexValue): string => v.hex)
    .join(" ")
}

/** A page break as an RFC prints one: a `[Page 1]` footer, a form feed and a running header. */
const rfcQuotedTestBreak = (): string =>
  [
    "",
    "Author                        Informational                     [Page 1]",
    "\f",
    "RFC 1                         Example Spec                     May 2020",
    "",
  ].join("\n")

/** Runs the C string-literal hex reader's table, and the real RFC 6234 section 8.5 digest. */
export const main = (): i32 => {
  const t = new Suite("spec/source rfc quoted hex")
  const rows: string[][] = [
    ["one literal in a code line", '   { TEST1, 3, "BA7816BF8F01" },', "ba7816bf8f01"],
    ["a literal split over two lines joins", '   { TEST1, 3, "BA7816BF"\n     "8F01CFEA" },', "ba7816bf8f01cfea"],
    [
      "a literal split over a page break joins",
      `   { TEST1, 3, "BA7816BF"\n${rfcQuotedTestBreak()}\n     "8F01CFEA" },`,
      "ba7816bf8f01cfea",
    ],
    [
      "a next line that does not open with a literal ends the value",
      '   { TEST1, 3, "BA7816BF"\n   { TEST2, 3, "8F01CFEA" },',
      "ba7816bf 8f01cfea",
    ],
    [
      "a literal that closes its line is not continued",
      '   { TEST1, 3, "BA7816BF" },\n     "8F01CFEA" },',
      "ba7816bf 8f01cfea",
    ],
    ["literals split by blanks are one value", '   x = "AB01" "CD02";', "ab01cd02"],
    ["literals split by a comma are two", '   x = { "AB01", "CD02" };', "ab01 cd02"],
    ["an odd-length literal is not hex", '   x = "abc";', ""],
    ["a literal with a non-hex letter is not hex", '   x = "abg0";', ""],
    ["a run with a non-hex literal is not hex", '   x = "AB01" "xyz0";', ""],
    ["a run opening with a non-hex literal is not hex", '   x = "xyz0" "AB01";', ""],
    [
      "a line whose first literal is not its first thing does not continue the one above",
      '   x = "AB01"\n   y, "CD02", "EF03";',
      "ab01 cd02 ef03",
    ],
    ["a literal opening a line does not continue a dump above", '   0a0b0c0d\n   "AB01";', "0a0b0c0d ab01"],
    ["an escaped quote is not a literal's end", '   x = "\\"AB01";', ""],
    ["an unclosed literal is not read", '   x = "AB01', ""],
    ["prose quoting a string after a literal is not C", '   hexEncode([00 0f]) returns "000ff0ff". See [10].', ""],
    ["a sentence ending after a literal is not C", '   The digest is "AB01CD02".', ""],
    ["a word after a literal is not C", '   "AB01" is the key', ""],
    ["C closing punctuation after a literal is", '   f("AB01"));', "ab01"],
    ["a brace and comma after a literal are C", '   { "AB01" },', "ab01"],
    ["a semicolon after a literal is C", '   x = "AB01";', "ab01"],
    ["an opening parenthesis after a literal is not C", '   x = "AB01" ();', ""],
    ["an opening brace after a literal is not C", '   x = "AB01" {', ""],
    ["a text line between two literals parts them", '   x = "AB01"\n   and then\n   "CD02";', "ab01 cd02"],
  ]
  for (const r of rows) {
    t.eqStr(r[0], rfcQuotedTestValues(r[1]), r[2])
  }
  const real = readTextOrNull("tests/fixtures/bytes-literals/rfcs/rfc6234.txt") ?? ""
  t.ok("the real RFC 6234 reads", real.length > 0)
  const sec = rfcQuotedTestSection(rfcParse(real), "8.5")
  const digest = "cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0"
  t.ok("RFC 6234 section 8.5 prints test 3's digest", rfcHexPrinted(sec, digest))
  t.ok(
    "RFC 6234 section 8.5 does not print an altered digest",
    !rfcHexPrinted(sec, "cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd1"),
  )
  return t.done()
}
