/**
 * `spec/gates/ids` — the ids gate: every requirement, function, class
 * and clause id is unique, so a citation or a call names exactly one thing.
 */

import { CheckContext } from "../check"
import { ClassSig, Clause, FnSig, Requirement } from "../contract/types"
import { gateIssue } from "./note"

/** Records each id of `ids` already seen, as a finding of `what`. */
const gateIdsUnique = (ctx: CheckContext, out: string[], what: string, ids: string[]): void => {
  const seen = new Map<string, boolean>()
  for (const id of ids) {
    if (seen.has(id)) {
      gateIssue(ctx, out, "ids", id, `duplicate ${what} id "${id}"`)
    }
    seen.set(id, true)
  }
}

/** Whether function `f` has class `x`'s name. */
const gateIdsNamed = (f: FnSig, x: ClassSig): boolean => f.name === x.make.name

/**
 * The ids gate: a requirement, function, class, method or clause id given twice.
 *
 * @param ctx the check's context, holding the contract
 * @returns one finding per repeated id
 */
export const gateIds = (ctx: CheckContext): string[] => {
  const out: string[] = []
  const c = ctx.contract
  gateIdsUnique(
    ctx,
    out,
    "requirement",
    c.requirements.map((r: Requirement): string => r.id),
  )
  gateIdsUnique(
    ctx,
    out,
    "function",
    c.functions.map((f: FnSig): string => f.name),
  )
  const classes = c.classes ?? []
  gateIdsUnique(
    ctx,
    out,
    "class",
    classes.map((x: ClassSig): string => x.make.name),
  )
  for (const x of classes) {
    if (c.functions.some((f: FnSig): boolean => gateIdsNamed(f, x))) {
      gateIssue(ctx, out, "ids", x.make.name, `"${x.make.name}" is both a function and a class`)
    }
    gateIdsUnique(
      ctx,
      out,
      `${x.make.name} method`,
      x.methods.map((m: FnSig): string => m.name),
    )
  }
  // A step's id names it in a failure and in a source run, so it is one of the clauses'.
  const clauses: string[] = []
  for (const k of c.clauses) {
    clauses.push(k.id)
    for (const s of k.steps) {
      clauses.push(s.id)
    }
  }
  gateIdsUnique(ctx, out, "clause", clauses)
  return out
}
