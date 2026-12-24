/**
 * `spec/report/json` — the check's report as one JSON object, for tools:
 * `{status, contract, issues, warnings, coverage, samples, sources,
 * truncations, byteParts, vectorFiles}`.
 */

import { jsonStringifyString } from "nish/json"
import { CheckContext, CheckNote, CheckReport, CheckSampleStat } from "../check"
import { Citation, VectorFile, VectorFilter } from "../contract/types"
import { vectorFilterText } from "../source/vectorfile"
import {
  ReportFormat,
  reportFormats,
  reportIssues,
  reportSampleCount,
  reportSourceRuns,
  reportStatus,
  reportVectorFiles,
  reportWarnings,
} from "./common"

/** A JSON string. */
const reportQ = (s: string): string => jsonStringifyString(s)

/** A JSON array of strings. */
const reportStrings = (xs: string[]): string => `[${xs.map(reportQ).join(",")}]`

/** A cited format constant's `,"cite":{...}`; nothing for one taken on its reason. */
const reportFormatCite = (cite: Citation | null): string => {
  if (cite === null) {
    return ""
  }
  const src = cite.source
  return `,"cite":{"source":${src === null ? "null" : reportQ(src)},"section":${reportQ(cite.section)}}`
}

/**
 * The report as JSON on one line: the status, every finding and warning with
 * its gate and place, which clauses cover each requirement, each property's
 * sampling, each source command's run, and each vector held to its result's
 * first bytes (`{"bits": 128}` or `{"bytes": 16}`, as the contract writes it),
 * and each vector's format constants and tail with their reasons (a cited
 * constant's section as `cite`), and how many cases each `vectorFiles` entry
 * takes from its file and leaves out, with each reason.
 *
 * @param ctx the check's context, after the gates ran
 * @param report what the gates found
 * @returns the JSON text
 */
export const reportJson = (ctx: CheckContext, report: CheckReport): string => {
  const issues = reportIssues(ctx, report).map(
    (i): string => `{"gate":${reportQ(i.gate)},"at":${reportQ(i.at)},"message":${reportQ(i.message)}}`,
  )
  const warnings = reportWarnings(ctx).map(
    (w: CheckNote): string => `{"gate":${reportQ(w.gate)},"at":${reportQ(w.at)},"message":${reportQ(w.message)}}`,
  )
  const coverage: string[] = []
  for (const req of ctx.contract.requirements) {
    const by = ctx.coverage.get(req.id)
    coverage.push(`${reportQ(req.id)}:${reportStrings(by === undefined ? [] : by)}`)
  }
  const samples = ctx.sampleStats.map(
    (s: CheckSampleStat): string =>
      `${reportQ(s.clause)}:{"count":${reportSampleCount(ctx, s.clause)},"boundary":${s.boundary},"random":${s.random},"inhabited":${s.inhabited},"notes":${reportStrings(s.notes)}}`,
  )
  const sources = reportSourceRuns(ctx).map(
    (r): string =>
      `${reportQ(r.clause)}:{"command":${reportQ(r.command)},"outcome":${reportQ(r.outcome)},"detail":${reportQ(r.detail)}}`,
  )
  const truncations: string[] = []
  for (const k of ctx.contract.clauses) {
    const tr = k.truncate
    if (tr !== null) {
      truncations.push(`${reportQ(k.id)}:{${reportQ(tr.unit)}:${tr.count()}}`)
    }
  }
  const parts: string[] = []
  for (const k of ctx.contract.clauses) {
    const formats = reportFormats(ctx.contract, k).map(
      (f: ReportFormat): string =>
        `{"at":${reportQ(f.at)},"hex":${reportQ(f.hex)},"reason":${reportQ(f.reason)}${reportFormatCite(f.cite)}}`,
    )
    const t = k.tail
    if (formats.length > 0 || t !== null) {
      const tail = t === null ? "null" : `{"arg":${t.arg},"bytes":${t.bytes},"reason":${reportQ(t.reason)}}`
      parts.push(`${reportQ(k.id)}:{"formats":[${formats.join(",")}],"tail":${tail}}`)
    }
  }
  const files = reportVectorFiles(ctx.contract).map((f: VectorFile): string => {
    const left = f.filters.map(
      (x: VectorFilter): string =>
        `{"by":${reportQ(vectorFilterText(x))},"count":${x.count},"reason":${reportQ(x.reason)}}`,
    )
    if (f.limit >= 0) {
      left.push(`{"by":"Limit ${f.limit} of a kind","count":${f.over},"reason":${reportQ(f.limitReason)}}`)
    }
    return `${reportQ(f.id)}:{"source":${reportQ(f.source)},"total":${f.total},"taken":${f.taken},"left":[${left.join(",")}]}`
  })
  return `{"status":${reportQ(reportStatus(report))},"contract":${reportQ(ctx.contract.contract)},"issues":[${issues.join(",")}],"warnings":[${warnings.join(",")}],"coverage":{${coverage.join(",")}},"samples":{${samples.join(",")}},"sources":{${sources.join(",")}},"truncations":{${truncations.join(",")}},"byteParts":{${parts.join(",")}},"vectorFiles":{${files.join(",")}}}`
}
