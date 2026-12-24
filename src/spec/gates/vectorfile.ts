/**
 * `spec/gates/vectorfile` — the part of the fidelity gate that checks the
 * vectors taken from a pinned file of test vectors. It takes nothing from the
 * contract but each `vectorFiles` entry's mapping: vectorFileExpand computes
 * the vectors and counts that mapping gives from the file's own text, and
 * every clause and count in the contract must equal them.
 */

import { CheckContext } from "../check"
import { Clause, FileCase, FnSig, Literal, VectorFile } from "../contract/types"
import { contractClauseText, contractLiteralText } from "../contract/write"
import { SourceSet, sourceFind } from "../source/load"
import { VectorFileCases, vectorFileExpand, vectorFilterText } from "../source/vectorfile"
import { gateIssue } from "./note"

const GATE_VECTORFILE: string = "fidelity"

/** How much of each value a message shows on either side of the first difference. */
const GATE_VECTORFILE_NEAR: i32 = 24

/** `text` around index `at`, with "…" where it was cut. */
const gateFileNear = (text: string, at: i32): string => {
  const from: i32 = at > GATE_VECTORFILE_NEAR ? at - GATE_VECTORFILE_NEAR : 0
  const before = text.substring(from, at)
  const rest = text.substring(at, text.length)
  const cut = rest.length > GATE_VECTORFILE_NEAR
  return `${from > 0 ? "…" : ""}${before}${cut ? `${rest.substring(0, GATE_VECTORFILE_NEAR)}…` : rest}`
}

/** Both texts around where they first differ: `is X, but the file gives Y`. */
const gateFileDiffer = (have: string, want: string): string => {
  let i: i32 = 0
  while (i < have.length && i < want.length && have.charCodeAt(i) === want.charCodeAt(i)) {
    i += 1
  }
  return `is ${gateFileNear(have, i)}, but the file gives ${gateFileNear(want, i)}`
}

/** A literal's canonical text; "" for none. */
const gateFileLit = (lit: Literal | null): string => (lit === null ? "" : contractLiteralText(lit))

/** Every way a contract's vector differs from the one its case makes, each at its field. */
const gateFileCompare = (ctx: CheckContext, out: string[], k: Clause, want: Clause, named: string): void => {
  const g = GATE_VECTORFILE
  let found = false
  if (k.id !== want.id) {
    found = true
    gateIssue(ctx, out, g, `${k.id}.id`, `${named} makes the vector ${want.id}`)
  }
  if (k.title !== want.title) {
    found = true
    gateIssue(ctx, out, g, `${k.id}.title`, `${named}: the title ${gateFileDiffer(k.title, want.title)}`)
  }
  const covers = k.covers.join(", ")
  const wantCovers = want.covers.join(", ")
  if (covers !== wantCovers) {
    found = true
    gateIssue(ctx, out, g, `${k.id}.covers`, `${named}: covers ${covers}, but its entry covers ${wantCovers}`)
  }
  if (k.call !== want.call) {
    found = true
    gateIssue(ctx, out, g, `${k.id}.call`, `${named}: calls ${k.call}, but its entry calls ${want.call}`)
  }
  const args = k.args
  const wantArgs = want.args
  if (args.length === wantArgs.length) {
    for (let i = 0; i < args.length; i++) {
      const have = contractLiteralText(args[i])
      const wanted = i < wantArgs.length ? contractLiteralText(wantArgs[i]) : ""
      if (have !== wanted) {
        found = true
        gateIssue(ctx, out, g, `${k.id}.args[${i}]`, `${named}: the argument ${gateFileDiffer(have, wanted)}`)
      }
    }
  }
  const expect = gateFileLit(k.expect)
  const wantExpect = gateFileLit(want.expect)
  if (expect !== wantExpect) {
    found = true
    gateIssue(ctx, out, g, `${k.id}.expect`, `${named}: the expected value ${gateFileDiffer(expect, wantExpect)}`)
  }
  if (!found && contractClauseText(k) !== contractClauseText(want)) {
    gateIssue(ctx, out, g, k.id, `${named}: the vector is not the one its case makes`)
  }
}

/** One count the contract records against the one the file gives. */
const gateFileCount = (ctx: CheckContext, out: string[], at: string, what: string, have: i64, want: i64): void => {
  if (have !== want) {
    gateIssue(ctx, out, GATE_VECTORFILE, at, `${what} is recorded as ${have} case(s), but the file gives ${want}`)
  }
}

/** The counts of an entry: every case is taken or counted as left out. */
const gateFileCounts = (ctx: CheckContext, out: string[], f: VectorFile, cases: VectorFileCases): void => {
  gateFileCount(ctx, out, `${f.id}.counts.total`, "the file's size", f.total, cases.total)
  gateFileCount(ctx, out, `${f.id}.counts.taken`, "what the entry takes", f.taken, toI64(cases.clauses.length))
  for (let i = 0; i < f.filters.length && i < cases.left.length; i++) {
    const x = f.filters[i]
    gateFileCount(ctx, out, `${f.id}.filters[${i}]`, `what "${vectorFilterText(x)}" leaves out`, x.count, cases.left[i])
  }
  if (f.limit >= 0) {
    gateFileCount(ctx, out, `${f.id}.limit.over`, `what "Limit ${f.limit} of a kind" leaves out`, f.over, cases.over)
  }
}

/** The case a clause was taken from, when that is a case of entry `id`. */
const gateFileCaseOf = (k: Clause, id: string): FileCase | null => {
  const src = k.source
  if (src === null) {
    return null
  }
  const of = src.file
  return of !== null && of.set === id ? of : null
}

/** The vector the entry takes from a case; null when it takes none. */
const gateFileWanted = (cases: VectorFileCases, tcId: i64): Clause | null => {
  for (const w of cases.clauses) {
    const src = w.source
    if (src !== null) {
      const of = src.file
      if (of !== null && of.tcId === tcId) {
        return w
      }
    }
  }
  return null
}

/** One entry's vectors and counts against its file. */
const gateFileEntry = (
  ctx: CheckContext,
  out: string[],
  f: VectorFile,
  cases: VectorFileCases,
  shown: string,
): void => {
  const g = GATE_VECTORFILE
  const seen = new Map<string, boolean>()
  for (const k of ctx.contract.clauses) {
    const of = gateFileCaseOf(k, f.id)
    if (of === null) {
      continue
    }
    const at = `${k.id}.source`
    const key = `${of.tcId}`
    const group: i64 | undefined = cases.groups.get(key)
    if (group === undefined) {
      gateIssue(ctx, out, g, at, `${shown} has no case with tcId ${key}`)
      continue
    }
    if (group !== of.group) {
      gateIssue(ctx, out, g, at, `tcId ${key} is in testGroups[${group}] of ${shown}, not testGroups[${of.group}]`)
      seen.set(key, true)
      continue
    }
    if (seen.has(key)) {
      gateIssue(ctx, out, g, at, `tcId ${key} of ${shown} is already taken by another vector of ${f.id}`)
      continue
    }
    seen.set(key, true)
    const want = gateFileWanted(cases, of.tcId)
    if (want === null) {
      gateIssue(ctx, out, g, at, `tcId ${key} of ${shown} is left out by what ${f.id} skips, takes or limits`)
      continue
    }
    gateFileCompare(ctx, out, k, want, `tcId ${key} of ${shown}`)
  }
  for (const w of cases.clauses) {
    const of = gateFileCaseOf(w, f.id)
    if (of !== null && !seen.has(`${of.tcId}`)) {
      gateIssue(
        ctx,
        out,
        g,
        f.id,
        `${w.title} is a case ${f.id} takes from ${shown}, but the contract has no vector for it`,
      )
    }
  }
  gateFileCounts(ctx, out, f, cases)
}

/**
 * Checks every `vectorFiles` entry: its vectors and counts are what its
 * mapping gives, computed again from the pinned file. A file that could not
 * be read was reported when the sources were.
 *
 * @param ctx the check's context, holding the contract
 * @param out the gate's findings, which each finding is added to
 * @param set the contract's sources, read
 */
export const gateVectorFiles = (ctx: CheckContext, out: string[], set: SourceSet): void => {
  const list = ctx.contract.vectorFiles
  if (list === null) {
    return
  }
  const files: VectorFile[] = list
  for (const f of files) {
    const loaded = sourceFind(set, f.source)
    let fn: FnSig | null = null
    for (const x of ctx.contract.functions) {
      if (x.name === f.call) {
        fn = x
      }
    }
    if (loaded === null || fn === null) {
      continue
    }
    const cases = vectorFileExpand(loaded.vectors, loaded.label, f, fn)
    if (cases.isErr()) {
      gateIssue(ctx, out, GATE_VECTORFILE, f.id, cases.error)
    } else {
      gateFileEntry(ctx, out, f, cases.value, loaded.label)
    }
  }
}
