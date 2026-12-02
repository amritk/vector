import { Suite } from "nish/testing"
import { CheckContext } from "../../../src/spec/check"
import { contractParse } from "../../../src/spec/contract/read"
import { gateFidelity } from "../../../src/spec/gates/fidelity"
import { LoadedSource, SourceSet } from "../../../src/spec/source/load"
import { rfcParse } from "../../../src/spec/source/rfc"

// A run too long to be printed whole (RFC 6234's one million "a"): the
// fidelity gate binds it to one line that prints both its run, quoted or as
// hex, and its count. The RFC text goes through `rfcParse` with page footers
// and form feeds, as a real RFC's does.

const RG_DIGEST: string = "cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0"

/** A footer, form feed and header, as `rfcParse` reads page furniture. */
const rgBreak = (page: i32): string =>
  `\nAuthor                        Informational                     [Page ${page}]\n\f\nRFC 6234                      Example Spec                     May 2011\n`

/** A one-vector contract whose argument is `arg` (a literal's JSON). */
const rgContract = (arg: string): string => `{
  "contract": "c1",
  "source": {"title": "T", "rfc": 6234},
  "target": {"module": "nish/x"},
  "requirements": [{"id": "R1", "section": "1", "level": "MUST", "quote": "It MUST hash."}],
  "functions": [{"name": "f", "params": [{"name": "p", "type": "bytes"}], "returns": "string"}],
  "clauses": [
    {"kind": "vector", "id": "V1", "title": "t", "covers": ["R1"], "source": {"cite": {"section": "1"}}, "call": "f",
     "args": [${arg}], "expect": {"str": "${RG_DIGEST}"}}
  ]
}`

/** An RFC 6234 whose section 1 holds `body`, its last line ending in the digest. */
const rgRfc = (body: string): string =>
  [
    "Request for Comments: 6234",
    "",
    "1.  Tests",
    "",
    "   It MUST hash.",
    "",
    `${body} gives "${RG_DIGEST}".`,
    "",
    "2.  Other",
    "",
    "   Nothing.",
    "",
  ].join("\n")

/** The fidelity findings of the vector `arg` against section 1 holding `body`. */
const rgGate = (arg: string, body: string): string => {
  const ctx = new CheckContext("contracts/c1.json", ".")
  ctx.contract = contractParse(rgContract(arg), "c1").expect("parse")
  const set = new SourceSet()
  set.main = "rfc6234"
  set.sources.push(new LoadedSource("rfc6234", "r.txt", "r.txt", rfcParse(rgRfc(body))))
  ctx.sources = set
  return gateFidelity(ctx).join("\n")
}

/** `hex` written out `n` times. */
const rgTimes = (hex: string, n: i32): string => {
  let out = ""
  for (let i: i32 = 0; i < n; i += 1) {
    out = out + hex
  }
  return out
}

/** A run's JSON: `hex` repeated `n` times. */
const rgRun = (hex: string, n: i32): string => `{"hex": "${hex}", "repeat": ${n}}`

/** One row: a run, the section's text, and whether the gate accepts it. */
class RgRow {
  name: string
  arg: string
  body: string
  ok: boolean

  /**
   * @param name the row's name
   * @param arg the vector's argument, as JSON
   * @param body section 1's text
   * @param ok whether the gate accepts it
   */
  constructor(name: string, arg: string, body: string, ok: boolean) {
    this.name = name
    this.arg = arg
    this.body = body
    this.ok = ok
  }
}

const RG_MILLION: string = `{"hex": "61", "repeat": 1000000}`

/** The rows: each form the run and its count are printed in, and each look-alike. */
const rgRows = (): RgRow[] => [
  new RgRow("quoted run and count on one line", RG_MILLION, `      #define TEST3    "a"    /* times 1000000 */`, true),
  new RgRow(
    "hex run with 0x and count on one line",
    RG_MILLION,
    "      #define TEST3    0x61    /* times 1000000 */",
    true,
  ),
  new RgRow("bare hex run and count on one line", RG_MILLION, "      #define TEST3    61    /* times 1000000 */", true),
  new RgRow("upper-case hex run", rgRun("6a", 1000000), "      #define TEST3    0x6A    /* times 1000000 */", true),
  new RgRow("count with no run", RG_MILLION, "      #define TEST3    /* times 1000000 */", false),
  new RgRow("run with no count", RG_MILLION, `      #define TEST3    "a"`, false),
  new RgRow("another run, same count", RG_MILLION, `      #define TEST3    "b"    /* times 1000000 */`, false),
  new RgRow("another hex run, same count", RG_MILLION, "      #define TEST3    0x62    /* times 1000000 */", false),
  new RgRow("the run, another count", RG_MILLION, `      #define TEST3    "a"    /* times 999999 */`, false),
  new RgRow(
    "run and count on separate lines",
    RG_MILLION,
    `      #define TEST3    "a"\n      /* times 1000000 */`,
    false,
  ),
  new RgRow(
    "run and count either side of a page break",
    RG_MILLION,
    `      #define TEST3    "a"${rgBreak(1)}      /* times 1000000 */`,
    false,
  ),
  new RgRow(
    "two look-alike blocks split only by a page break",
    RG_MILLION,
    `      #define TEST3    "a"    /* times 999999 */${rgBreak(1)}      #define TEST4    "b"    /* times 1000000 */`,
    false,
  ),
  new RgRow(
    "the right block after a page break",
    RG_MILLION,
    `      #define TEST2    "b"    /* times 999999 */${rgBreak(1)}      #define TEST3    "a"    /* times 1000000 */`,
    true,
  ),
  // 4096 bytes is printed whole, so its run and count alone do not bind it.
  new RgRow("4096 bytes is not a long run", rgRun("61", 4096), `      "a"    /* times 4096 */`, false),
  new RgRow("4097 bytes is a long run", rgRun("61", 4097), `      "a"    /* times 4097 */`, true),
  new RgRow("4096 bytes of a two-byte run", rgRun("6162", 2048), `      "ab"    /* times 2048 */`, false),
  new RgRow("4098 bytes of a two-byte run", rgRun("6162", 2049), `      "ab"    /* times 2049 */`, true),
]

/** Checks each row, then the run's spelling in a refusal at each edge of printable ASCII. */
export const main = (): i32 => {
  const t = new Suite("spec/contract repeat gate")
  for (const r of rgRows()) {
    const got = rgGate(r.arg, r.body)
    if (r.ok) {
      t.eqStr(r.name, got, "")
    } else {
      t.ok(`${r.name}: refused`, got.length > 0)
    }
  }
  // A literal written out whole is matched as printed hex, however long, never as a run.
  const whole = rgGate(rgRun(rgTimes("61", 4097), 1), `      "a"    /* times 1 */`)
  t.ok("4097 bytes with repeat 1 is matched as printed hex", whole.indexOf("the 4097-byte args[0] is not printed") >= 0)
  t.ok("4097 bytes with repeat 1 is not a run", whole.indexOf("too long to be printed whole") < 0)
  t.ok(
    "a refusal names the run and count",
    rgGate(RG_MILLION, "      nothing").indexOf(`the run "a" repeated 1000000 times is too long to be printed whole`) >=
      0,
  )
  // A run spelling printable ASCII (0x20 to 0x7e) is named as text; any other byte, as hex.
  const edges: string[][] = [
    ["411f42", "411f42"],
    ["412042", `"A B"`],
    ["417e42", `"A~B"`],
    ["417f42", "417f42"],
  ]
  for (const e of edges) {
    const got = rgGate(rgRun(e[0], 2000), "      nothing")
    t.ok(`${e[0]} is named ${e[1]}`, got.indexOf(`the run ${e[1]} repeated 2000 times`) >= 0)
  }
  t.eqStr("a run spelling A B binds as quoted text", rgGate(rgRun("412042", 2000), `      "A B" times 2000`), "")
  t.ok(
    "a run with 0x1f does not bind as quoted text",
    rgGate(rgRun("411f42", 2000), `      "A\u001fB" times 2000`).length > 0,
  )
  t.eqStr("a run with 0x1f binds as hex", rgGate(rgRun("411f42", 2000), "      0x411F42 times 2000"), "")
  // A run whose text a blank would change on normalizing (leading, trailing
  // or doubled) is named as hex, and binds only where its hex is printed.
  const blanks: string[][] = [
    ["206162", `" ab"`],
    ["616220", `"ab "`],
    ["41202042", `"A  B"`],
  ]
  for (const e of blanks) {
    const got = rgGate(rgRun(e[0], 2000), "      nothing")
    t.ok(`${e[0]} is named as hex`, got.indexOf(`the run ${e[0]} repeated 2000 times`) >= 0)
    t.ok(`${e[0]} does not bind as ${e[1]}`, rgGate(rgRun(e[0], 2000), `      ${e[1]} times 2000`).length > 0)
    t.eqStr(`${e[0]} binds as hex`, rgGate(rgRun(e[0], 2000), `      0x${e[0]} times 2000`), "")
  }
  return t.done()
}
