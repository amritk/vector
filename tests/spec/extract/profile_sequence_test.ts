import { Suite } from "nish/testing"
import { replaceAll, split } from "nish/text"
import { readTextOrNull } from "../../../src/core/fs"
import { Citation, Clause, ClauseKind, Contract } from "../../../src/spec/contract/types"
import { ProfileRefusal, ProfileRfcs, profileRead } from "../../../src/spec/profile/profile"
import { xmlDocParse } from "../../../src/spec/xml/doc"

// Sequences in the vector table: a `new C(…)` row and a row per method called
// on that object. The table of tests/fixtures/sequence/specs/tally.xml is
// replaced by each case's rows, one to a line, so a refusal's line is a row.

const PROFILE_SEQ_FIXTURE: string = "tests/fixtures/sequence/specs/tally.xml"
const PROFILE_SEQ_NEW: string =
  'Q|`new Tally(2, "a")`|not checked|R-TALLY, R-FULL, R-ROOT, R-THIRD, R-EMPTY, R-NONE|@|a tally'
const PROFILE_SEQ_ADD: string = "Q-ADD|`.add(3)`|not checked||@|add three"
const PROFILE_SEQ_TOTAL: string = "Q-TOTAL|`.total()`|`5`||@|the total"

/** One cell: `code` between backticks, `@` the section that states the values, else text. */
const profileSeqCell = (cell: string): string => {
  if (cell === "@") {
    return '<td align="left"><xref target="tally"/></td>'
  }
  if (cell.startsWith("`")) {
    return `<td align="left"><tt>${replaceAll(cell, "`", "")}</tt></td>`
  }
  return `<td align="left">${cell}</td>`
}

/** One row, its cells separated by `|`. */
const profileSeqRow = (row: string): string => {
  const cells = split(row, "|").map((x: string): string => profileSeqCell(x))
  return `<tr>${cells.join("")}</tr>`
}

/** The fixture with its vector rows replaced by `rows`, the first on the line of `<tbody>`, and its tolerances by `after`. */
const profileSeqXml = (xml: string, rows: string[], after: string): string => {
  const calls = xml.indexOf('<th align="left">Call</th>')
  const from = xml.indexOf("<tbody>", calls)
  const to = xml.indexOf("</tbody>", from)
  const table = xml.indexOf("</table>", to)
  const end = xml.indexOf("</section>", table)
  if (calls < 0 || from < 0 || to < 0 || table < 0 || end < 0) {
    return "no vector table"
  }
  const body = rows.map((r: string): string => profileSeqRow(r)).join("\n")
  return `${xml.substring(0, from)}<tbody>${body}</tbody></table>\n${after}${xml.substring(end, xml.length)}`
}

/** What the profile makes of `xml`: the contract, or each refusal as `row N: message`, a line past the rows as `after: message`. */
const profileSeqRead = (xml: string, rows: i32): Result<Contract, string> => {
  const doc = xmlDocParse(xml)
  if (doc.isErr()) {
    return Err(`xml ${doc.error.message}`)
  }
  const r = profileRead(doc.value, "specs/tally.xml", null, new ProfileRfcs())
  if (r.isOk()) {
    return Ok(r.value.contract)
  }
  const first = split(xml.substring(0, xml.indexOf("<tbody><tr><td")), "\n").length
  const out: string[] = []
  for (const f of r.error) {
    const n = toI64(f.line) - toI64(first) + 1
    const at = n < 1 ? `line ${f.line}` : n > toI64(rows) ? "after" : `row ${n}`
    out.push(`${at}: ${f.message}`)
  }
  return Err(out.join("\n"))
}

/** A call as `id call/args [source]`, `=` when it is checked: the section it cites, `spec` for a stated result, or nothing. */
const profileSeqCall = (k: Clause): string => {
  const src = k.source
  const cite: Citation | null = src === null ? null : src.cite
  const from = src === null ? "" : cite === null ? "spec" : cite.section
  return `${k.id} ${k.call}/${k.args.length}${k.expect === null ? "" : "="} [${from}]`
}

/** The contract's vector clauses: each its own call, and a sequence's its steps after it. */
const profileSeqShow = (c: Contract): string => {
  const out: string[] = []
  for (const k of c.clauses) {
    if (k.kind === ClauseKind.Property) {
      continue
    }
    const calls: string[] = [profileSeqCall(k)]
    for (const s of k.steps) {
      calls.push(profileSeqCall(s))
    }
    out.push(`${k.kind === ClauseKind.Sequence ? "sequence" : "vector"} ${calls.join("; ")}`)
  }
  return out.join("\n")
}

/** Reads the fixture with `rows` and `after`: what it holds, or its refusals. */
const profileSeqCase = (xml: string, rows: string[], after: string): string => {
  const r = profileSeqRead(profileSeqXml(xml, rows, after), rows.length)
  return r.isErr() ? r.error : profileSeqShow(r.value)
}

/** One case: what it tests, its rows, what follows the table, and what is expected. */
class ProfileSeqRow {
  name: string
  rows: string[]
  after: string
  want: string
  constructor(name: string, rows: string[], after: string, want: string) {
    this.name = name
    this.rows = rows
    this.after = after
    this.want = want
  }
}

/** The forms that read. */
const profileSeqAccepted = (): ProfileSeqRow[] => {
  const both = "sequence Q Tally/2 [3]; Q-ADD add/1 [3]; Q-TOTAL total/0= [3]"
  return [
    new ProfileSeqRow("a construction and its steps", [PROFILE_SEQ_NEW, PROFILE_SEQ_ADD, PROFILE_SEQ_TOTAL], "", both),
    new ProfileSeqRow(
      "the steps keep the rows' order",
      [PROFILE_SEQ_NEW, PROFILE_SEQ_TOTAL, PROFILE_SEQ_ADD],
      "",
      "sequence Q Tally/2 [3]; Q-TOTAL total/0= [3]; Q-ADD add/1 [3]",
    ),
    new ProfileSeqRow(
      "a second new row begins a second sequence",
      [
        PROFILE_SEQ_NEW,
        PROFILE_SEQ_TOTAL,
        'P|`new Tally(0, "b")`|not checked|R-EMPTY|@|another',
        "P-EMPTY|`.empty()`|`true`||@|nothing added",
      ],
      "",
      "sequence Q Tally/2 [3]; Q-TOTAL total/0= [3]\nsequence P Tally/2 [3]; P-EMPTY empty/0= [spec]",
    ),
    new ProfileSeqRow(
      "a vector after a sequence is no step of it",
      [PROFILE_SEQ_NEW, PROFILE_SEQ_TOTAL, "Z|`tallyZero()`|`0`|R-TALLY|@|zero"],
      "",
      "sequence Q Tally/2 [3]; Q-TOTAL total/0= [3]\nvector Z tallyZero/0= [3]",
    ),
    new ProfileSeqRow(
      "an unchecked call without arguments has no source",
      [PROFILE_SEQ_NEW, "Q-SEEN|`.seen()`|not checked|||read and drop", PROFILE_SEQ_TOTAL],
      "",
      "sequence Q Tally/2 [3]; Q-SEEN seen/0 []; Q-TOTAL total/0= [3]",
    ),
    new ProfileSeqRow(
      "a method's result left unchecked is not an error beside a checked one",
      [PROFILE_SEQ_NEW, "Q-ALL|`.addAll([03])`|not checked||@|add a byte", PROFILE_SEQ_TOTAL],
      "",
      "sequence Q Tally/2 [3]; Q-ALL addAll/1 [3]; Q-TOTAL total/0= [3]",
    ),
  ]
}

/** The rows refused, each with its look-alikes. */
const profileSeqRefused = (): ProfileSeqRow[] => {
  const z = "Z|`tallyZero()`|`0`|R-TALLY|@|zero"
  const nothing = "row 1: sequence Q checks nothing: every step is not checked; give at least one an Expected value"
  const stray = 'Call: .total is a step, but no "new" row begins a sequence directly above it'
  const span = "Expected: a step's is a single code span, or the words not checked as plain text"
  const source = "Source: say where the call's arguments and any Expected value come from"
  return [
    new ProfileSeqRow("nothing checked", [PROFILE_SEQ_NEW, PROFILE_SEQ_ADD], "", nothing),
    new ProfileSeqRow("nothing checked, with a vector after it", [PROFILE_SEQ_NEW, PROFILE_SEQ_ADD, z], "", nothing),
    new ProfileSeqRow(
      "nothing checked in the first of two",
      [
        PROFILE_SEQ_NEW,
        PROFILE_SEQ_ADD,
        'P|`new Tally(0, "b")`|not checked|R-EMPTY|@|another',
        "P-EMPTY|`.empty()`|`true`||@|nothing added",
      ],
      "",
      nothing,
    ),
    new ProfileSeqRow(
      "no step at all",
      [PROFILE_SEQ_NEW],
      "",
      'row 1: sequence Q has no step: a "new" row is followed by a row per method call, like .update([00])',
    ),
    new ProfileSeqRow("a step first in the table", [PROFILE_SEQ_TOTAL], "", `row 1: ${stray}`),
    new ProfileSeqRow(
      "a step after a vector",
      [PROFILE_SEQ_NEW, PROFILE_SEQ_TOTAL, z, "Q-T2|`.total()`|`5`||@|again"],
      "",
      `row 4: ${stray}`,
    ),
    new ProfileSeqRow(
      "a class the block does not declare",
      ['Q|`new Tale(2, "a")`|not checked|R-TALLY|@|a tale', PROFILE_SEQ_TOTAL],
      "",
      'row 1: "Tale" is not a class of the ts-interface block',
    ),
    new ProfileSeqRow(
      "a function built as a class",
      ["Q|`new tallyZero()`|not checked|R-TALLY||a function", PROFILE_SEQ_TOTAL],
      "",
      'row 1: "tallyZero" is not a class of the ts-interface block',
    ),
    new ProfileSeqRow(
      "a method the class does not declare",
      [PROFILE_SEQ_NEW, "Q-SUM|`.sum()`|`5`||@|the sum"],
      "",
      'row 2: "sum" is not a method of Tally in the ts-interface block',
    ),
    new ProfileSeqRow(
      "a function called as a method",
      [PROFILE_SEQ_NEW, "Q-SUM|`.tallyZero()`|`0`||@|zero"],
      "",
      'row 2: "tallyZero" is not a method of Tally in the ts-interface block',
    ),
    new ProfileSeqRow(
      "a step that covers",
      [PROFILE_SEQ_NEW, "Q-TOTAL|`.total()`|`5`|R-TALLY|@|the total"],
      "",
      `row 2: Covers: step Q-TOTAL is covered by its sequence's "new" row; leave it blank`,
    ),
    new ProfileSeqRow(
      "a new row with an expected value",
      ['Q|`new Tally(2, "a")`|`2`|R-TALLY|@|a tally', PROFILE_SEQ_TOTAL],
      "",
      'row 1: Expected: a "new" row builds the object and compares nothing; write not checked',
    ),
    new ProfileSeqRow("a blank Expected", [PROFILE_SEQ_NEW, "Q-TOTAL|`.total()`|||@|the total"], "", `row 2: ${span}`),
    new ProfileSeqRow(
      "not checked as code",
      [PROFILE_SEQ_NEW, "Q-ADD|`.total()`|`not checked`||@|the total"],
      "",
      "row 2: Expected: not a literal",
    ),
    new ProfileSeqRow(
      "Not checked, capitalized",
      [PROFILE_SEQ_NEW, "Q-ADD|`.add(3)`|Not checked||@|add"],
      "",
      `row 2: ${span}`,
    ),
    new ProfileSeqRow(
      "not checked, and more",
      [PROFILE_SEQ_NEW, "Q-ADD|`.add(3)`|not checked here||@|add"],
      "",
      `row 2: ${span}`,
    ),
    new ProfileSeqRow(
      "a vector left unchecked",
      [PROFILE_SEQ_NEW, PROFILE_SEQ_TOTAL, "Z|`tallyZero()`|not checked|R-TALLY|@|zero"],
      "",
      "row 3: cell must be a single code span",
    ),
    new ProfileSeqRow(
      "a value for a method that returns nothing",
      [PROFILE_SEQ_NEW, "Q-ADD|`.add(3)`|`5`||@|add three"],
      "",
      "row 2: Expected: add returns nothing, so write not checked",
    ),
    new ProfileSeqRow(
      "a source for a call that needs none",
      [PROFILE_SEQ_NEW, "Q-SEEN|`.seen()`|not checked||@|read", PROFILE_SEQ_TOTAL],
      "",
      "row 2: Source: the call has no arguments and nothing checked, so nothing comes from it; leave it blank",
    ),
    new ProfileSeqRow(
      "arguments without a source",
      [PROFILE_SEQ_NEW, "Q-ADD|`.add(3)`|not checked|||add", PROFILE_SEQ_TOTAL],
      "",
      `row 2: ${source}`,
    ),
    new ProfileSeqRow(
      "a result without a source",
      [PROFILE_SEQ_NEW, "Q-TOTAL|`.total()`|`5`|||the total"],
      "",
      `row 2: ${source}`,
    ),
    new ProfileSeqRow(
      "a construction's arguments without a source",
      ['Q|`new Tally(2, "a")`|not checked|R-TALLY||a tally', PROFILE_SEQ_TOTAL],
      "",
      `row 1: ${source}`,
    ),
    new ProfileSeqRow(
      "a command for a result that is not checked",
      [PROFILE_SEQ_NEW, "Q-ADD|`.add(3)`|not checked||`printf 5`|add", PROFILE_SEQ_TOTAL],
      "",
      "row 2: Source: the result is not checked, so only the arguments have a source, the section that prints them",
    ),
    new ProfileSeqRow(
      "a call as an argument",
      [PROFILE_SEQ_NEW, "Q-ADD|`.add(tallyZero())`|not checked||@|add", PROFILE_SEQ_TOTAL],
      "",
      "row 2: Call: a sequence's argument is a literal, not a call of a function",
    ),
    new ProfileSeqRow(
      "too many arguments, unchecked",
      [PROFILE_SEQ_NEW, "Q-ADD|`.add(3, 4)`|not checked||@|add", PROFILE_SEQ_TOTAL],
      "",
      "row 2: Call: add takes 1 argument(s), not 2",
    ),
    new ProfileSeqRow(
      "too many arguments, checked",
      [PROFILE_SEQ_NEW, "Q-TOTAL|`.total(1)`|`5`||@|the total"],
      "",
      "row 2: Call: total takes 0 argument(s), not 1",
    ),
    new ProfileSeqRow(
      "an argument of another type",
      [PROFILE_SEQ_NEW, 'Q-ADD|`.add("3")`|not checked||@|add', PROFILE_SEQ_TOTAL],
      "",
      'row 2: Call: the types do not settle "3": a quoted string goes where bytes or a string does, not i32',
    ),
    new ProfileSeqRow(
      "a result of another type",
      [PROFILE_SEQ_NEW, "Q-TOTAL|`.total()`|`true`||@|the total"],
      "",
      "row 2: Expected: total returns i32, not bool",
    ),
    new ProfileSeqRow(
      "a step without a title",
      [PROFILE_SEQ_NEW, "Q-TOTAL|`.total()`|`5`||@|"],
      "",
      "row 2: step Q-TOTAL has no title",
    ),
    new ProfileSeqRow(
      "a step short of a cell",
      [PROFILE_SEQ_NEW, "Q-TOTAL|`.total()`|`5`||@"],
      "",
      "row 2: a vector row has 6 cells, not 5",
    ),
    new ProfileSeqRow(
      "two steps with one id",
      [PROFILE_SEQ_NEW, PROFILE_SEQ_TOTAL, PROFILE_SEQ_TOTAL],
      "",
      "row 3: clause id Q-TOTAL is given twice",
    ),
    new ProfileSeqRow(
      "a step with its sequence's id",
      [PROFILE_SEQ_NEW, "Q|`.total()`|`5`||@|the total"],
      "",
      "row 2: clause id Q is given twice",
    ),
    new ProfileSeqRow(
      "a tolerance on a step that is not checked",
      [PROFILE_SEQ_NEW, "Q-ROOT|`.root()`|not checked|||the root", PROFILE_SEQ_TOTAL],
      '<t>Tolerance: Q-ROOT ulps 1, <xref target="tally"/>: "within 1 ulp of the square root of the total"</t>',
      "after: Q-ROOT's result is not checked, so nothing is compared within a tolerance",
    ),
    new ProfileSeqRow(
      "a tolerance on a step that is no float",
      [PROFILE_SEQ_NEW, PROFILE_SEQ_TOTAL],
      '<t>Tolerance: Q-TOTAL ulps 1, <xref target="tally"/>: "within 1 ulp of the square root of the total"</t>',
      "after: Q-TOTAL's total returns i32, and only an f64 result is compared within a tolerance",
    ),
    new ProfileSeqRow(
      "an iterated step",
      [PROFILE_SEQ_NEW, PROFILE_SEQ_TOTAL],
      "<t>Iterate: Q-TOTAL 2 times, n = <tt>total(n)</tt></t>",
      "after: Iterate: names Q-TOTAL, a call of a sequence; only a vector that is one call of a function takes one",
    ),
    new ProfileSeqRow(
      "an iterated sequence",
      [PROFILE_SEQ_NEW, PROFILE_SEQ_TOTAL],
      "<t>Iterate: Q 2 times, n = <tt>total(n)</tt></t>",
      "after: Iterate: names Q, a call of a sequence; only a vector that is one call of a function takes one",
    ),
    new ProfileSeqRow(
      "a truncated step",
      [PROFILE_SEQ_NEW, PROFILE_SEQ_TOTAL],
      "<t>Truncate: Q-TOTAL to 4 bytes</t>",
      "after: Truncate: names Q-TOTAL, a call of a sequence; only a vector that is one call of a function takes one",
    ),
    new ProfileSeqRow(
      "a step with a tail",
      [PROFILE_SEQ_NEW, PROFILE_SEQ_TOTAL],
      "<t>Tail: Q-TOTAL 4 bytes</t>",
      "after: Tail: names Q-TOTAL, a call of a sequence; only a vector that is one call of a function takes one",
    ),
    new ProfileSeqRow(
      "the class out of scope",
      [PROFILE_SEQ_NEW, PROFILE_SEQ_TOTAL],
      "<t>Out of scope: Tally, internal</t>",
      "after: Tally is a class under test, so it cannot be out of scope",
    ),
  ]
}

/** The block's edits a sequence's class can be refused for, and the scope list's. */
const profileSeqBlock = (t: Suite, xml: string): void => {
  const base = profileSeqXml(xml, [PROFILE_SEQ_NEW, PROFILE_SEQ_TOTAL], "")
  const cases: string[][] = [
    ["Suite", "class Suite: the generated test uses this name itself ("],
    ["Tally2", '"Tally" is not a class of the ts-interface block'],
  ]
  for (const row of cases) {
    const r = profileSeqRead(replaceAll(base, "export class Tally {", `export class ${row[0]} {`), 2)
    t.contains(`a class named ${row[0]}`, r.isErr() ? r.error : "read", row[1])
  }
  const own = replaceAll(replaceAll(base, "export class Tally {", "export class Suites {"), "new Tally(", "new Suites(")
  const r = profileSeqRead(own, 2)
  t.contains(
    "a class whose name only starts like a helper's reads",
    r.isErr() ? r.error : profileSeqShow(r.value),
    "sequence Q Suites/2",
  )
}

/** The vector table's sequences: what each reads to, and each refusal with its row. */
export const main = (): i32 => {
  const t = new Suite("spec/extract profile sequence")
  const xml = readTextOrNull(PROFILE_SEQ_FIXTURE) ?? ""
  t.ok("the fixture is there", xml.length > 0)
  for (const k of profileSeqAccepted()) {
    t.eqStr(k.name, profileSeqCase(xml, k.rows, k.after), k.want)
  }
  for (const k of profileSeqRefused()) {
    t.eqStr(`refused: ${k.name}`, profileSeqCase(xml, k.rows, k.after), k.want)
  }
  profileSeqBlock(t, xml)
  return t.done()
}
