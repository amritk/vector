/**
 * The shape of one function's body: which block may follow which, which
 * blocks form a loop, and which values a block needs from the ones before it.
 *
 * Blocks run in reverse postorder, where every block comes after all the
 * blocks that lead to it except through a loop's own jump back. A graph with a
 * cycle entered at two places has no such order, and is refused.
 */

import { irScanRefusal } from "./textscan"
import { IrBlock, IrBody, IrInst, IrOp, IrValue, IrValueKind } from "./types"

/** A loop: a block that is jumped back to, and every block on a way there. */
export class IrModelLoop {
  /** The block it begins at, the only one entered from outside. */
  header: i32
  /** The smallest loop this one is inside, or -1. */
  parent: i32
  /** For each block, whether it is in the loop, inner loops included. */
  has: boolean[]
  /** How many blocks are in it. */
  size: i32

  /**
   * Makes a loop of its header alone.
   *
   * @param header the block it begins at
   * @param has for each block, whether it is in the loop
   */
  constructor(header: i32, has: boolean[]) {
    this.header = header
    this.parent = -1
    this.has = has
    this.size = 1
  }
}

/** The shape of a body. Blocks are their places in `IrBody.blocks`. */
export class IrModelCfg {
  /** The blocks that can be reached, each after those that lead to it. */
  order: i32[]
  /** Where each block is in `order`, or -1 when nothing reaches it. */
  rank: i32[]
  /** The blocks each block may go to, in the order it names them. */
  next: i32[][]
  /** The loops, each with a different header. */
  loops: IrModelLoop[]
  /** The smallest loop each block is in, or -1. */
  owner: i32[]
  /** The number of each local value, by its name. */
  locals: Map<string, i32>
  /** The locals each block uses, or passes on, without defining them. */
  needs: i32[][]

  /** Makes the shape of a body with no blocks. */
  constructor() {
    this.order = []
    this.rank = []
    this.next = []
    this.loops = []
    this.owner = []
    this.locals = new Map<string, i32>()
    this.needs = []
  }
}

/**
 * Says whether an instruction ends a block.
 *
 * @param op what it does
 * @returns whether nothing may follow it
 */
export const irModelEnds = (op: IrOp): boolean =>
  op === IrOp.Br || op === IrOp.Switch || op === IrOp.Ret || op === IrOp.Unreachable

/** The blocks an instruction may go to; a phi's labels are where it came from. */
const irModelTargets = (labels: Map<string, i32>, inst: IrInst, path: string): Result<i32[], string> => {
  const out: i32[] = []
  for (const label of inst.labels) {
    const at = labels.get(label)
    if (at === undefined) {
      return Err(irScanRefusal(path, inst.line, `a jump to %${label}, which is no block`))
    }
    out.push(at)
  }
  return Ok(out)
}

/** Takes the last number off a list, or -1 when it is empty. */
const irModelTake = (list: i32[]): i32 => {
  const at = list.length - 1
  const last = at >= 0 && at < list.length ? list[at] : -1
  if (list.length > 0) {
    list.pop()
  }
  return last
}

/** Puts the blocks in reverse postorder, without recursion: a body may be one long chain. */
const irModelOrder = (g: IrModelCfg): void => {
  const seen: boolean[] = g.next.map((_n: i32[]): boolean => false)
  const stack: i32[] = [0]
  const turn: i32[] = [0]
  const post: i32[] = []
  if (seen.length > 0) {
    seen[0] = true
  }
  while (stack.length > 0 && turn.length > 0) {
    const at = irModelTake(stack)
    const edge = irModelTake(turn)
    const next: i32[] = at >= 0 && at < g.next.length ? g.next[at] : []
    if (edge >= 0 && edge < next.length) {
      const to = next[edge]
      stack.push(at)
      turn.push(edge + 1)
      if (to >= 0 && to < seen.length && !seen[to]) {
        seen[to] = true
        stack.push(to)
        turn.push(0)
      }
    } else {
      post.push(at)
    }
  }
  while (post.length > 0) {
    const at = irModelTake(post)
    if (at >= 0 && at < g.rank.length) {
      g.rank[at] = g.order.length
    }
    g.order.push(at)
  }
}

/** The place of a block in the order, or -1. */
const irModelRank = (g: IrModelCfg, block: i32): i32 => (block >= 0 && block < g.rank.length ? g.rank[block] : -1)

/** The blocks that lead to each block, of those that can be reached. */
const irModelBefore = (g: IrModelCfg): i32[][] => {
  const before: i32[][] = g.next.map((_n: i32[]): i32[] => [])
  for (const from of g.order) {
    const next: i32[] = from >= 0 && from < g.next.length ? g.next[from] : []
    for (const to of next) {
      if (to >= 0 && to < before.length) {
        before[to].push(from)
      }
    }
  }
  return before
}

/** Adds to a loop every block on a way from `from` to its header; false when one of those ways begins outside it. */
const irModelGather = (loop: IrModelLoop, before: i32[][], from: i32): boolean => {
  const work: i32[] = [from]
  while (work.length > 0) {
    const at = irModelTake(work)
    if (at < 0 || at >= loop.has.length || at >= before.length || loop.has[at]) {
      continue
    }
    if (at === 0) {
      return false
    }
    loop.has[at] = true
    loop.size = toI32(toU32(loop.size) + 1)
    for (const prior of before[at]) {
      work.push(prior)
    }
  }
  return true
}

/**
 * Finds the loops. A jump back goes to a block no later in the order. Walking
 * backward from it must meet the loop's header before the entry block, or the
 * cycle has a second way in.
 */
const irModelLoops = (g: IrModelCfg, body: IrBody, path: string): Result<boolean, string> => {
  const before = irModelBefore(g)
  for (const header of g.order) {
    const all: i32[] = header >= 0 && header < before.length ? before[header] : []
    const back = all.filter((from: i32): boolean => irModelRank(g, from) >= irModelRank(g, header))
    if (back.length === 0) {
      continue
    }
    const line = header >= 0 && header < body.blocks.length ? body.blocks[header].line : 0
    if (header === 0) {
      return Err(irScanRefusal(path, line, "a jump back to the entry block"))
    }
    const loop = new IrModelLoop(
      header,
      g.next.map((_n: i32[], i: i32): boolean => i === header),
    )
    for (const from of back) {
      if (!irModelGather(loop, before, from)) {
        return Err(irScanRefusal(path, line, "a loop that is entered at two places"))
      }
    }
    g.loops.push(loop)
  }
  return Ok(true)
}

/** The smallest loop that has a block, other than one that begins at `not`. */
const irModelSmallest = (g: IrModelCfg, block: i32, not: i32): i32 => {
  let best = -1
  let size = 0
  for (let i = 0; i < g.loops.length; i += 1) {
    const loop = g.loops[i]
    if (loop.header !== not && block >= 0 && block < loop.has.length && loop.has[block]) {
      if (best < 0 || loop.size < size) {
        best = i
        size = loop.size
      }
    }
  }
  return best
}

/** Adds the number of every local a value is made of. */
const irModelUses = (g: IrModelCfg, value: IrValue, out: Set<i32>): void => {
  if (value.kind === IrValueKind.Local) {
    const at = g.locals.get(value.text)
    if (at !== undefined) {
      out.add(at)
    }
  }
  for (const part of value.elems) {
    irModelUses(g, part, out)
  }
}

/** The locals a block uses before it defines them, and those it defines. */
class IrModelTraffic {
  uses: Set<i32>
  makes: Set<i32>

  constructor() {
    this.uses = new Set<i32>()
    this.makes = new Set<i32>()
  }
}

/** Reads what one block uses and defines. A phi's operands are used by the block it came from. */
const irModelBlockTraffic = (g: IrModelCfg, block: IrBlock): IrModelTraffic => {
  const t = new IrModelTraffic()
  const met = new Set<i32>()
  for (const inst of block.insts) {
    if (inst.op !== IrOp.Phi) {
      for (const value of inst.operands) {
        irModelUses(g, value, met)
      }
      for (const arg of inst.args) {
        irModelUses(g, arg.value, met)
      }
      const callee = inst.callee
      if (callee !== null) {
        irModelUses(g, callee, met)
      }
      for (const id of met.values()) {
        if (!t.makes.has(id)) {
          t.uses.add(id)
        }
      }
      met.clear()
    }
    const made = g.locals.get(inst.name)
    if (made !== undefined) {
      t.makes.add(made)
    }
  }
  return t
}

/** Adds what the phis of `block` take when it is reached from the block labelled `from`. */
const irModelPhiUses = (g: IrModelCfg, block: IrBlock, from: string, out: Set<i32>): void => {
  for (const inst of block.insts) {
    if (inst.op !== IrOp.Phi) {
      return
    }
    const at = inst.labels.indexOf(from)
    if (at >= 0 && at < inst.operands.length) {
      irModelUses(g, inst.operands[at], out)
    }
  }
}

/** Works out what each block needs, backward until nothing changes. */
const irModelNeeds = (g: IrModelCfg, body: IrBody): void => {
  const traffic = body.blocks.map((b: IrBlock): IrModelTraffic => irModelBlockTraffic(g, b))
  const needs = body.blocks.map((_b: IrBlock): Set<i32> => new Set<i32>())
  let changed = true
  while (changed) {
    changed = false
    for (let i = g.order.length - 1; i >= 0; i -= 1) {
      const at = i < g.order.length ? g.order[i] : -1
      if (at < 0 || at >= needs.length || at >= traffic.length || at >= g.next.length || at >= body.blocks.length) {
        continue
      }
      const mine = needs[at]
      const own = traffic[at]
      const next = g.next[at]
      const label = body.blocks[at].label
      const old = mine.size
      for (const id of own.uses.values()) {
        mine.add(id)
      }
      for (const to of next) {
        const out = new Set<i32>()
        if (to >= 0 && to < needs.length) {
          for (const id of needs[to].values()) {
            out.add(id)
          }
        }
        if (to >= 0 && to < body.blocks.length) {
          irModelPhiUses(g, body.blocks[to], label, out)
        }
        for (const id of out.values()) {
          if (!own.makes.has(id)) {
            mine.add(id)
          }
        }
      }
      changed = changed || mine.size !== old
    }
  }
  for (const set of needs) {
    const ids: i32[] = []
    for (const id of set.values()) {
      ids.push(id)
    }
    g.needs.push(ids)
  }
}

/**
 * Works out the shape of a body.
 *
 * @param body the body
 * @param params the names of its function's parameters, in order
 * @param path the module's path, for a refusal
 * @returns the shape, or why the body cannot be unrolled
 */
export const irModelShape = (body: IrBody, params: string[], path: string): Result<IrModelCfg, string> => {
  const g = new IrModelCfg()
  for (const name of params) {
    g.locals.set(name, g.locals.size)
  }
  const labels = new Map<string, i32>()
  for (let i = 0; i < body.blocks.length; i += 1) {
    const block = body.blocks[i]
    if (labels.has(block.label)) {
      return Err(irScanRefusal(path, block.line, `a second block named %${block.label}`))
    }
    labels.set(block.label, i)
    for (const inst of block.insts) {
      if (inst.name !== "") {
        if (g.locals.has(inst.name)) {
          return Err(irScanRefusal(path, inst.line, `a second value named %${inst.name}`))
        }
        g.locals.set(inst.name, g.locals.size)
      }
    }
  }
  for (const block of body.blocks) {
    for (let i = 0; i < block.insts.length; i += 1) {
      const inst = block.insts[i]
      const last = i === block.insts.length - 1
      if (irModelEnds(inst.op) !== last) {
        return Err(irScanRefusal(path, inst.line, last ? "a block that does not end" : "code after the end of a block"))
      }
      if (last) {
        g.next.push(irModelTargets(labels, inst, path).orReturn())
      }
    }
    g.rank.push(-1)
  }
  if (body.blocks.length === 0 || g.next.length !== body.blocks.length) {
    return Err(irScanRefusal(path, 0, "a block with nothing in it"))
  }
  irModelOrder(g)
  irModelLoops(g, body, path).orReturn()
  for (let i = 0; i < g.next.length; i += 1) {
    g.owner.push(irModelSmallest(g, i, -1))
  }
  for (const loop of g.loops) {
    loop.parent = irModelSmallest(g, loop.header, loop.header)
  }
  irModelNeeds(g, body)
  return Ok(g)
}
