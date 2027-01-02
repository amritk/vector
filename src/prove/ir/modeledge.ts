// The ways into a block, and the one state they come to. Each way holds when
// it is taken, the memory it arrives with, and the locals the block needs.
// Several ways are folded from the last to the first, so the two sides of a
// branch meet as the condition they both came from.
import { IrModelContent, IrModelCtx, IrModelVal, irModelOr } from "./modelctx"
import { irModelJoin } from "./modelmemory"
import { irModelMerge } from "./modelvalue"

/** One way into a block, or out of a function. */
export class IrModelEdge {
  /** Whether it is taken, as a `Bool` term. */
  live: string
  /** What the objects in memory hold. */
  mem: IrModelContent[]
  /** The values it brings: the locals the block needs, then its phi nodes. */
  vals: IrModelVal[]

  /**
   * Makes a way.
   *
   * @param live whether it is taken
   * @param mem what the objects in memory hold
   * @param vals the values it brings
   */
  constructor(live: string, mem: IrModelContent[], vals: IrModelVal[]) {
    this.live = live
    this.mem = mem
    this.vals = vals
  }
}

/** Two ways as one: `a` when it is taken, or else `b`. */
const irModelMeetTwo = (c: IrModelCtx, a: IrModelEdge, b: IrModelEdge): Result<IrModelEdge, string> => {
  const mem: IrModelContent[] = []
  for (let i = 0; i < a.mem.length && i < b.mem.length; i++) {
    mem.push(irModelJoin(c, a.live, a.mem[i], b.mem[i]).orReturn())
  }
  const vals: IrModelVal[] = []
  for (let i = 0; i < a.vals.length && i < b.vals.length; i++) {
    vals.push(irModelMerge(c, a.live, a.vals[i], b.vals[i]).orReturn())
  }
  return Ok(new IrModelEdge(irModelOr(c, a.live, b.live), mem, vals))
}

/**
 * Brings every way into a block together.
 *
 * @param c the evaluation
 * @param edges the ways, of which no two are taken at once
 * @returns the state they come to, never taken when there is no way
 */
export const irModelMeet = (c: IrModelCtx, edges: IrModelEdge[]): Result<IrModelEdge, string> => {
  let at = edges.length - 1
  if (at < 0 || at >= edges.length) {
    return Ok(new IrModelEdge("false", [], []))
  }
  const last = edges[at]
  let all = new IrModelEdge(last.live, last.mem, last.vals)
  at--
  while (at >= 0 && at < edges.length) {
    all = irModelMeetTwo(c, edges[at], all).orReturn()
    at--
  }
  return Ok(all)
}
