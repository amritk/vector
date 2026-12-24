/**
 * `spec/gates/provenance` — every vector's expected value comes from
 * somewhere, and that holds. A `spec` source's section must state the null or
 * bool the vector expects. A `command` source must have printed it: until the
 * commands are run (`--run-sources`) the value is reported as unverified,
 * never as passed, and a command that failed or printed something else is a
 * finding. A `cite` source is the fidelity gate's. A computed argument, a
 * call of another function in a vector's Call cell, needs a sibling vector
 * citing that call's value whole (`gateComputedArg`).
 */

import { CheckContext, CheckSourceRun } from "../check"
import { Citation, Clause, ClauseKind, Contract, typesCalls, VectorSourceKind } from "../contract/types"
import { SourceSet, sourceFind, sourceMainId } from "../source/load"
import { RfcSection, rfcSection } from "../source/rfc"
import { gateCitedSection, gateCiteLabel, gatePlace, gateSources } from "./cite"
import { gateComputedArg, gateDerivedResult } from "./derive"
import { gateIssue, gateWarn } from "./note"
import { gateResultWord, gateStatesResult } from "./result"

const GATE_PROVENANCE: string = "provenance"

/** The run of a vector's command, or null when it was not run. */
const gateSourceRun = (ctx: CheckContext, id: string): CheckSourceRun | null => {
  for (const r of ctx.sourceRuns) {
    if (r.clause === id) {
      return r
    }
  }
  return null
}

/**
 * Whether a vector cites its inputs to one section of the main RFC and its
 * result to another, so its result may be derived (`spec/gates/derive`).
 * An RFC-profile spec extracts a `spec` source only from the `; result` form
 * (a bare section anchor is refused there); a contract written by hand with
 * an RFC as its main source, a `{"spec": B}` source and a `"section": A`
 * takes the same rule. A module spec's `spec` rows have a main source and
 * never match. The report reads it too, to show both citations.
 *
 * @param c the contract
 * @param k the clause
 * @returns whether k is a vector whose `spec` result is cited apart from its inputs
 */
export const gateResultApart = (c: Contract, k: Clause): boolean => {
  const s = k.source
  const inputs = k.section
  return (
    k.kind === ClauseKind.Vector &&
    s !== null &&
    s.kind === VectorSourceKind.Spec &&
    inputs !== null &&
    inputs !== s.text &&
    c.source.main === null &&
    c.source.rfc >= 1
  )
}

/**
 * The ids of the main source's requirements quoted from a section, each
 * requirement's section resolved in the RFC as `gateStatesResult` resolves it.
 */
const gateSectionReqs = (ctx: CheckContext, set: SourceSet, sec: RfcSection): string[] => {
  const main = sourceMainId(ctx.contract)
  const loaded = sourceFind(set, null)
  const out: string[] = []
  if (loaded === null) {
    return out
  }
  for (const r of ctx.contract.requirements) {
    const own = r.source
    const rsec = rfcSection(loaded.doc, r.section)
    if ((own === null || own === main) && rsec !== null && rsec.id === sec.id) {
      out.push(r.id)
    }
  }
  return out
}

/**
 * A spec source's section states the vector's expected result, or, for a
 * vector citing its result apart from its inputs, a property derives it.
 */
const gateSpecSource = (ctx: CheckContext, out: string[], k: Clause, section: string, step: boolean): void => {
  const g = GATE_PROVENANCE
  const set = gateSources(ctx, out, g)
  const at = `${k.id}.source`
  const sec = gateCitedSection(ctx, out, g, null, section, at)
  if (sec === null) {
    return
  }
  const cite = new Citation()
  cite.section = section
  const why = gateStatesResult(ctx.contract, set, k, cite, sec, gateResultWord(k.expect))
  if (why === null) {
    return
  }
  const place = gatePlace(set, null, section)
  const inputs = k.section
  // A property is over the functions, never a method, and a step's result
  // depends on the calls before it, so none derives it.
  if (step || inputs === null || !gateResultApart(ctx.contract, k)) {
    gateIssue(ctx, out, g, at, `${place} ("${sec.title}") does not state the expected result: ${why}`)
    return
  }
  const derived = gateDerivedResult(ctx.contract.clauses, gateSectionReqs(ctx, set, sec), k)
  if (derived !== null) {
    const apart = `the result citation of ${k.id} (inputs ${gateCiteLabel(set, null, inputs)})`
    gateIssue(
      ctx,
      out,
      g,
      at,
      `${place} ("${sec.title}"), ${apart}, does not state the expected result: ${why}; and no property derives it: ${derived}`,
    )
  }
}

/**
 * The provenance gate (see the module comment). It reads `ctx.sourceRuns`,
 * which the run-sources gate fills just before it.
 *
 * @param ctx the check's context, holding the contract
 * @returns each finding
 */
export const gateProvenance = (ctx: CheckContext): string[] => {
  const out: string[] = []
  const g = GATE_PROVENANCE
  const calls: Clause[] = []
  const steps: string[] = []
  for (const k of ctx.contract.clauses) {
    for (const call of typesCalls(k)) {
      calls.push(call)
      if (k.kind === ClauseKind.Sequence) {
        steps.push(call.id)
      }
    }
  }
  for (const k of calls) {
    const s = k.source
    for (let i = 0; i < k.args.length; i++) {
      const why = gateComputedArg(ctx.contract.clauses, k, k.args[i])
      if (why !== null) {
        gateIssue(ctx, out, g, `${k.id}.args[${i}]`, why)
      }
    }
    if (s === null) {
      continue
    }
    if (s.kind === VectorSourceKind.Spec) {
      gateSpecSource(ctx, out, k, s.text, steps.indexOf(k.id) >= 0)
    } else if (s.kind === VectorSourceKind.Command) {
      const run = gateSourceRun(ctx, k.id)
      const at = `${k.id}.source`
      if (run === null || run.outcome === "not run") {
        gateWarn(
          ctx,
          g,
          at,
          `source command not run (pass --run-sources): the expected value is unverified: $ ${s.text}`,
        )
      } else if (run.outcome !== "pass") {
        const detail = run.detail.length > 0 ? run.detail : "failed"
        gateIssue(ctx, out, g, at, `source command ${detail}: $ ${s.text}`)
      }
    }
  }
  return out
}
