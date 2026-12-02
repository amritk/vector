import { Suite } from "nish/testing"
import { CheckContext } from "../../../src/spec/check"
import { contractParse } from "../../../src/spec/contract/read"
import { gateFidelity } from "../../../src/spec/gates/fidelity"
import { gateWarnings } from "../../../src/spec/gates/note"
import { LoadedSource, SourceSet } from "../../../src/spec/source/load"
import { RfcDocument, rfcParse } from "../../../src/spec/source/rfc"

/** The warning on a count no sentence pairs with its byte arrays. */
const PROSE_BYTES_TEST_LOOSE: string = 'the integer 4096 has no "label" to find it by'

/** The refusal of values no one sentence holds together, in full. */
const PROSE_BYTES_TEST_APART: string =
  'P1.args[2]: the integer 4096 is printed in RFC §3 ("Examples"), but never in one sentence with args[0] "pencil", args[1] 0x5b6d99ab, expect 0xc0ffee01, so nothing pairs it with them as one test case'

/**
 * The findings and warnings for vector P1, `f(pass, salt, 4096) = 0xc0ffee01`
 * with `pass` the byte array `ascii`, citing section 3 of a text RFC whose
 * section 3 is `body`'s lines (`|~` a page break), then a dump of the salt and the output under
 * the labels the vector names.
 */
const proseBytesTestRun = (ascii: string, salt: string, body: string[]): string[] => {
  const contract = `{
  "contract": "c9",
  "source": {"title": "T", "rfc": 9000},
  "target": {"module": "nish/x"},
  "requirements": [{"id": "R1", "section": "1", "level": "MUST", "quote": "It MUST derive."}],
  "functions": [{"name": "f", "params": [{"name": "p", "type": "bytes"}, {"name": "s", "type": "bytes"}, {"name": "i", "type": "i32"}], "returns": "bytes"}],
  "clauses": [
    {"kind": "vector", "id": "P1", "title": "t", "covers": ["R1"], "source": {"cite": {"section": "3"}}, "call": "f",
     "args": [{"ascii": "${ascii}"}, {"hex": "${salt}", "label": "salt"}, {"int": 4096}],
     "expect": {"hex": "c0ffee01", "label": "output"}}
  ]
}`
  const lines = ["Request for Comments: 9000", "", "1.  Rules", "", "   It MUST derive.", "", "3.  Examples", ""]
  for (const line of body) {
    // `|~` breaks the page there, with blank lines around its footer and header.
    lines.push(
      line === "|~"
        ? "\nAuthor                        Informational                     [Page 140]\n\f\nRFC 9000                       Example Spec                     May 2021\n"
        : line,
    )
  }
  lines.push("")
  lines.push(`   salt:   ${salt}`)
  lines.push("   output: c0ffee01")
  const doc: RfcDocument = rfcParse(`${lines.join("\n")}\n`)
  const ctx = new CheckContext("contracts/c9.json", ".")
  ctx.contract = contractParse(contract, "c9").expect("parse")
  const set = new SourceSet()
  set.main = "rfc9000"
  set.sources.push(new LoadedSource("rfc9000", "rfc9000.txt", "rfc9000.txt", doc))
  ctx.sources = set
  const out = gateFidelity(ctx)
  for (const n of gateWarnings(ctx)) {
    out.push(n.message)
  }
  return out
}

/** One table-driven case: a name, the password and salt, the section's lines and the finding. */
class ProseBytesTestCase {
  name: string
  ascii: string
  salt: string
  lines: string[]
  want: string
  constructor(name: string, ascii: string, salt: string, lines: string[], want: string) {
    this.name = name
    this.ascii = ascii
    this.salt = salt
    this.lines = lines
    this.want = want
  }
}

/** A case named `name` for password "pencil" and salt `salt`, its section `lines`, wanting `want`. */
const proseBytesTestCase = (name: string, salt: string, lines: string[], want: string): ProseBytesTestCase =>
  new ProseBytesTestCase(name, "pencil", salt, lines, want)

/** Whether `got` is what `want` asks: nothing when it is "", else at least one message, each holding it. */
const proseBytesTestIs = (t: Suite, name: string, got: string[], want: string): void => {
  let ok = want.length === 0 ? got.length === 0 : got.length > 0
  for (const g of got) {
    ok = ok && g.indexOf(want) >= 0
  }
  t.ok(name, ok)
  if (!ok) {
    console.log(`${name}:\n${got.join("\n")}`)
  }
}

/** Byte arrays in prose: a password by its quoted text, a salt by its hex as printed. */
const proseBytesTestRows = (t: Suite): void => {
  const salt = "5b6d99ab"
  const rows: ProseBytesTestCase[] = [
    proseBytesTestCase(
      "both byte arrays in the sentence",
      salt,
      ["   With password 'pencil', salt 5b6d99ab and 4096 iterations the", "   output c0ffee01 follows."],
      "",
    ),
    proseBytesTestCase(
      "the password in double quotes",
      salt,
      ['   With password "pencil", salt 5b6d99ab and 4096 iterations the', "   output c0ffee01 follows."],
      "",
    ),
    proseBytesTestCase(
      "the salt as 0x and upper case",
      salt,
      ["   With password 'pencil', salt 0x5B6D99AB and 4096 iterations the", "   output c0ffee01 follows."],
      "",
    ),
    proseBytesTestCase(
      "the salt bare in upper case",
      salt,
      ["   With password 'pencil', salt 5B6D99AB and 4096 iterations the", "   output c0ffee01 follows."],
      "",
    ),
    proseBytesTestCase(
      "a salt whose only hex letter is a",
      "1234567a",
      ["   With password 'pencil', salt 1234567a and 4096 iterations the", "   output c0ffee01 follows."],
      "",
    ),
    proseBytesTestCase(
      "a salt whose only hex letter is f",
      "1234567f",
      ["   With password 'pencil', salt 1234567f and 4096 iterations the", "   output c0ffee01 follows."],
      "",
    ),
    proseBytesTestCase(
      "the salt only in a dump, not in the sentence",
      salt,
      ["   With password 'pencil' and 4096 iterations the output c0ffee01", "   follows."],
      PROSE_BYTES_TEST_LOOSE,
    ),
    proseBytesTestCase(
      "the password unquoted",
      salt,
      [
        "   With password pencil, salt 5b6d99ab and 4096 iterations the",
        "   output c0ffee01 follows.",
        "",
        '   password = "pencil"',
      ],
      PROSE_BYTES_TEST_LOOSE,
    ),
    proseBytesTestCase(
      "the password in mismatched quotes",
      salt,
      [
        "   With password 'pencil\", salt 5b6d99ab and 4096 iterations the",
        "   output c0ffee01 follows.",
        "",
        '   password = "pencil"',
      ],
      PROSE_BYTES_TEST_LOOSE,
    ),
    proseBytesTestCase(
      "the salt in the neighbouring sentence",
      salt,
      [
        "   The salt 5b6d99ab is random.  With password 'pencil' and 4096",
        "   iterations the output c0ffee01 follows.",
      ],
      PROSE_BYTES_TEST_APART,
    ),
    proseBytesTestCase(
      "the password in the neighbouring sentence",
      salt,
      ["   The password 'pencil' is short.  With salt 5b6d99ab and 4096", "   iterations the output c0ffee01 follows."],
      PROSE_BYTES_TEST_APART,
    ),
    proseBytesTestCase(
      "the salt within a longer token",
      salt,
      ["   With password 'pencil', salt 5b6d99abff and 4096 iterations the", "   output c0ffee01 follows."],
      PROSE_BYTES_TEST_LOOSE,
    ),
    proseBytesTestCase(
      "a salt of digits alone is a number, not its hex",
      "12345678",
      ["   With password 'pencil', salt 12345678 and 4096 iterations the", "   output c0ffee01 follows."],
      PROSE_BYTES_TEST_LOOSE,
    ),
    proseBytesTestCase(
      "a salt of digits alone with 0x",
      "12345678",
      ["   With password 'pencil', salt 0x12345678 and 4096 iterations the", "   output c0ffee01 follows."],
      "",
    ),
    proseBytesTestCase(
      "a salt whose only digit is 0",
      "0abcdefa",
      ["   With password 'pencil', salt 0abcdefa and 4096 iterations the", "   output c0ffee01 follows."],
      "",
    ),
    proseBytesTestCase(
      "a salt whose only digit is 9",
      "9abcdefa",
      ["   With password 'pencil', salt 9abcdefa and 4096 iterations the", "   output c0ffee01 follows."],
      "",
    ),
    // Bare hex of letters alone is an English word, never a byte array's hex.
    proseBytesTestCase(
      "a one-byte salt that is a word",
      "be",
      ["   With password 'pencil' the salt must be 4096 iterations and the", "   output c0ffee01 follows."],
      PROSE_BYTES_TEST_LOOSE,
    ),
    proseBytesTestCase(
      "a one-byte salt of letters, with 0x",
      "be",
      ["   With password 'pencil', salt 0xbe and 4096 iterations the", "   output c0ffee01 follows."],
      "",
    ),
    proseBytesTestCase(
      "a one-byte salt of a digit and a letter, bare",
      "0b",
      ["   With password 'pencil', salt 0b and 4096 iterations the", "   output c0ffee01 follows."],
      "",
    ),
    proseBytesTestCase(
      "a salt that is a word",
      "face",
      ["   With password 'pencil', face 4096 iterations and the output", "   c0ffee01 follows."],
      PROSE_BYTES_TEST_LOOSE,
    ),
    proseBytesTestCase(
      "a salt of letters, with 0x",
      "face",
      ["   With password 'pencil', salt 0xFACE and 4096 iterations the", "   output c0ffee01 follows."],
      "",
    ),
    proseBytesTestCase(
      "a sentence across a page break",
      salt,
      ["   With password 'pencil', salt 5b6d99ab and 4096 iterations the", "|~", "   output c0ffee01 follows."],
      "",
    ),
    proseBytesTestCase(
      "a sentence that ends before a page break",
      salt,
      ["   With password 'pencil' and salt 5b6d99ab.", "|~", "   With 4096 iterations the output c0ffee01 follows."],
      PROSE_BYTES_TEST_APART,
    ),
    proseBytesTestCase(
      // A lower-case line after the break would go on a sentence, but this one has ended, so
      // the paragraph ends too and `this value` chains onto nothing.
      "a sentence that ends before a page break, the next in lower case",
      salt,
      [
        "   With password 'pencil' and salt 5b6d99ab.",
        "|~",
        "   with this value, 4096 iterations give output c0ffee01.",
      ],
      PROSE_BYTES_TEST_APART,
    ),
  ]
  for (const r of rows) {
    proseBytesTestIs(t, r.name, proseBytesTestRun(r.ascii, r.salt, r.lines), r.want)
  }
}

/** Byte arrays as tokens of a prose example (gateProseCount). */
export const main = (): i32 => {
  const t = new Suite("spec/gates prose bytes")
  proseBytesTestRows(t)
  return t.done()
}
