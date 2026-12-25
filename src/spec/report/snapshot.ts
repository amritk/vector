/**
 * `spec/report/snapshot` — a contract's coverage as text to commit, so a
 * requirement dropped, reworded or no longer tested is a line of a pull
 * request's diff. After its header it has one line for each requirement, each
 * exclusion, and each normative sentence of the main source that is neither:
 *
 *     §3.1 MUST tested(vector, property) R-LEN "It MUST return 32 bytes."
 *     §3.2 SHOULD untested R-LOG "It SHOULD log a failure."
 *     §4 MUST NOT excluded "It MUST NOT block." reason "timing is not modelled"
 *     §5 MAY untested "It MAY cache the key."
 *
 * The lines follow the sources, their sections and the text, not the
 * contract, so reordering the contract changes nothing. They name the kinds
 * of clause, not their ids or number, so adding a second vector changes
 * nothing either. No version, path or time is written.
 */

import { jsonStringifyString } from "nish/json"
import { CheckContext } from "../check"
import { Clause, ClauseKind } from "../contract/types"
import { gateKeywordName, gateKeywordUses } from "../gates/text"
import { SourceSet } from "../source/load"
import { RfcSection, rfcNormalize, rfcOwnSpans } from "../source/rfc"
import { reportCite, reportCovering } from "./common"

/** The first line of every snapshot, by which `--update` knows a file is one. */
export const SNAPSHOT_HEADER: string = "# vector coverage snapshot"

/** One line of the snapshot, and what places it. */
class SnapshotRow {
  /** Its source's, its section's and its text's place, then the order it was made in. */
  key: i32[]
  /** The line. */
  line: string
  constructor(key: i32[], line: string) {
    this.key = key
    this.line = line
  }
}

/** The order of two rows: the first place that differs. */
const snapshotOrder = (a: SnapshotRow, b: SnapshotRow): i32 => {
  for (let i = 0; i < a.key.length && i < b.key.length; i++) {
    if (a.key[i] !== b.key[i]) {
      return a.key[i] < b.key[i] ? -1 : 1
    }
  }
  return 0
}

/**
 * The source, section and text places of a quote. One that is only in a
 * subsection of the section it cites is placed after the section's own text.
 */
const snapshotPlace = (set: SourceSet, source: string | null, section: string, quote: string): i32[] => {
  const id = source === null ? set.main : source
  for (let s = 0; s < set.sources.length; s++) {
    if (set.sources[s].id !== id) {
      continue
    }
    const secs: RfcSection[] = set.sources[s].doc.sections
    for (let k = 0; k < secs.length; k++) {
      const sec = secs[k]
      if (sec.id === section) {
        const spans = rfcOwnSpans(sec, quote)
        return [s, k, spans.length > 0 ? spans[0] : rfcNormalize(sec.ownLines.join("\n")).length]
      }
    }
    return [s, secs.length, 0]
  }
  return [set.sources.length, 0, 0]
}

/** The kinds of clause that cover a requirement: `tested(vector, property)`, or `untested`. */
const snapshotTested = (ctx: CheckContext, id: string): string => {
  const by = reportCovering(ctx.contract, id)
  const kinds: string[] = []
  if (by.some((k: Clause): boolean => k.kind === ClauseKind.Vector)) {
    kinds.push("vector")
  }
  if (by.some((k: Clause): boolean => k.kind === ClauseKind.Property)) {
    kinds.push("property")
  }
  return kinds.length === 0 ? "untested" : `tested(${kinds.join(", ")})`
}

/** The keywords a quote uses, each once, joined by "/"; "-" when it uses none. */
const snapshotLevels = (quote: string): string => {
  const names: string[] = []
  const uses = gateKeywordUses(rfcNormalize(quote))
  // Two numbers a use, offset then keyword.
  for (let i = 1; i < uses.length; i++) {
    const name: string | null = i % 2 !== 0 ? gateKeywordName(uses[i]) : null
    if (name !== null && names.indexOf(name) < 0) {
      names.push(name)
    }
  }
  return names.length === 0 ? "-" : names.join("/")
}

/** Adds a line at a place, after the lines already added there. */
const snapshotAdd = (rows: SnapshotRow[], place: i32[], line: string): void => {
  place.push(rows.length)
  rows.push(new SnapshotRow(place, line))
}

/** A text as the snapshot writes it: on one line, quoted. */
const snapshotText = (s: string): string => jsonStringifyString(rfcNormalize(s))

/**
 * The coverage snapshot of a contract every gate passed.
 *
 * @param ctx the check's context, after the gates ran
 * @returns the snapshot's text, ending in a newline
 */
export const reportSnapshot = (ctx: CheckContext): string => {
  const c = ctx.contract
  const set = ctx.sources ?? new SourceSet()
  const rows: SnapshotRow[] = []
  for (const r of c.requirements) {
    snapshotAdd(
      rows,
      snapshotPlace(set, r.source, r.section, r.quote),
      `${reportCite(c, r.source, r.section)} ${r.level} ${snapshotTested(ctx, r.id)} ${r.id} ${snapshotText(r.quote)}`,
    )
  }
  const ex = c.exclusions
  if (ex !== null) {
    for (const x of ex) {
      snapshotAdd(
        rows,
        snapshotPlace(set, x.source, x.section, x.quote),
        `${reportCite(c, x.source, x.section)} ${snapshotLevels(x.quote)} excluded ${snapshotText(x.quote)} reason ${snapshotText(x.reason)}`,
      )
    }
  }
  for (const l of ctx.leftovers) {
    const place = snapshotPlace(set, null, l.section, l.text)
    // A sentence that stands twice in a section is placed where each one is.
    snapshotAdd(rows, [place[0], place[1], l.offset], `§${l.section} ${l.level} untested ${snapshotText(l.text)}`)
  }
  rows.sort(snapshotOrder)
  const out = [
    SNAPSHOT_HEADER,
    "# Written by `vector spec check <contract.json> --snapshot <file> --update`. Do not edit.",
  ]
  for (const row of rows) {
    out.push(row.line)
  }
  return `${out.join("\n")}\n`
}
