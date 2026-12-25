/**
 * `spec/gates/coverage` — every binding requirement is checked by some
 * clause, and every clause checks the module under test. Covering a
 * requirement is a claim, so the clause making it must call a function of the
 * target module: a property whose assertion calls nothing, or only reference
 * functions (HMAC under HKDF), holds whatever the implementation does. A
 * recommendation (SHOULD and the like) no clause checks is a warning; a
 * permission (MAY, OPTIONAL) no clause checks is nothing to report.
 */

import { jsonStringifyString } from "nish/json"
import { CheckContext } from "../check"
import { Clause, ClauseKind, Requirement } from "../contract/types"
import { typeCallsIn } from "../contract/typing"
import { vocabIsBinding, vocabIsPermission } from "../contract/vocab"
import { sourceMainId } from "../source/load"
import { rfcNormalize } from "../source/rfc"
import { gateFunction, gateTargets } from "./cite"
import { gateIssue, gateWarn } from "./note"

/** A requirement's citation in a message: `§2.2`, or `rfc2104 §2`. */
const gateCoverageCite = (ctx: CheckContext, r: Requirement): string => {
  const s = r.source
  return s === null || s === sourceMainId(ctx.contract) ? `§${r.section}` : `${s} §${r.section}`
}

/** Byte order of two names, for sorting. */
const gateCoverageOrder = (x: string, y: string): i32 => {
  // The common prefix decides; past it, the shorter name sorts first.
  for (let i = 0; i < x.length && i < y.length; i++) {
    const d = x.charCodeAt(i) - y.charCodeAt(i)
    if (d !== 0) {
      return d
    }
  }
  return x.length - y.length
}

/** Whether some step of the sequences `runs` calls `method`. */
const gateCoverageCalled = (runs: Clause[], method: string): boolean => {
  for (const k of runs) {
    for (const s of k.steps) {
      if (s.call === method) {
        return true
      }
    }
  }
  return false
}

/**
 * The coverage gate. It fills `ctx.coverage` with the clauses covering each
 * requirement, for the report.
 *
 * @param ctx the check's context, holding the contract
 * @returns each finding
 */
export const gateCoverage = (ctx: CheckContext): string[] => {
  const out: string[] = []
  const c = ctx.contract
  const g = "coverage"
  const cov = new Map<string, string[]>()
  for (const r of c.requirements) {
    const none: string[] = []
    cov.set(r.id, none)
  }
  for (const k of c.clauses) {
    for (const id of k.covers) {
      const list = cov.get(id)
      if (list === undefined) {
        gateIssue(ctx, out, g, k.id, `cites requirement "${id}", which the contract does not state`)
      } else if (list.indexOf(k.id) < 0) {
        list.push(k.id)
      }
    }
  }
  ctx.coverage = cov
  const rfc = c.sources === null ? "RFC " : ""
  for (const r of c.requirements) {
    const list = cov.get(r.id)
    if (list !== undefined && list.length > 0) {
      continue
    }
    const what = `${r.level} requirement (${rfc}${gateCoverageCite(ctx, r)}) is not checked by any clause`
    if (vocabIsBinding(r.level)) {
      gateIssue(ctx, out, g, r.id, what)
    } else if (!vocabIsPermission(r.level)) {
      gateWarn(ctx, g, r.id, `${what}: ${jsonStringifyString(rfcNormalize(r.quote))}`)
    }
  }
  const targets = gateTargets(c)
  const module = c.target.module
  const classes = c.classes ?? []
  if (targets.length === 0 && classes.length === 0) {
    gateIssue(
      ctx,
      out,
      g,
      "functions",
      `${module}, the module under test, declares no function, so no clause can test it`,
    )
  }
  for (const x of classes) {
    const name = x.make.name
    const runs = c.clauses.filter((k: Clause): boolean => k.kind === ClauseKind.Sequence && k.call === name)
    if (runs.length === 0) {
      gateIssue(ctx, out, g, name, `no sequence builds ${name}, so nothing here tests it`)
      continue
    }
    for (const m of x.methods) {
      if (!gateCoverageCalled(runs, m.name)) {
        gateWarn(ctx, g, name, `no sequence calls ${name}.${m.name}, so nothing here tests it`)
      }
    }
  }
  let anyProperty = false
  for (const k of c.clauses) {
    if (k.kind === ClauseKind.Vector) {
      if (gateFunction(c, k.call) !== null && targets.indexOf(k.call) < 0) {
        gateIssue(
          ctx,
          out,
          g,
          k.id,
          `calls ${k.call}, a reference function, not a function of ${module}, the module under test, so it checks nothing here`,
        )
      }
      continue
    }
    if (k.kind === ClauseKind.Sequence) {
      // Its class is the module under test's: a class block names no other module.
      continue
    }
    anyProperty = true
    const a = k.assert
    const nothing: string[] = []
    const calls = a !== null ? typeCallsIn(a) : nothing
    if (calls.length === 0) {
      gateIssue(
        ctx,
        out,
        g,
        k.id,
        "the assertion calls none of the functions under test, so it holds whatever the implementation does and checks nothing",
      )
    } else if (!calls.some((f: string): boolean => targets.indexOf(f) >= 0)) {
      const sorted = calls.slice(0).sort(gateCoverageOrder)
      gateIssue(
        ctx,
        out,
        g,
        k.id,
        `the assertion calls only reference functions (${sorted.join(", ")}), none of ${module}, the module under test, so it checks nothing here`,
      )
    }
  }
  if (!anyProperty) {
    gateWarn(ctx, g, "clauses", "no property clauses: the contract checks only the RFC's own vectors")
  }
  return out
}
