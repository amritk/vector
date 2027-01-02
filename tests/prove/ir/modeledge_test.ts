// `src/prove/ir/modeledge.ts`: which way's memory and values a block starts with.
import { Suite } from "nish/testing"
import { proveAsk } from "../../../src/prove/ask"
import { IrModelContent, IrModelCtx, IrModelRole, IrModelVal, irModelDeclare } from "../../../src/prove/ir/modelctx"
import { IrModelEdge, irModelMeet } from "../../../src/prove/ir/modeledge"
import { irModelLoad, irModelMake, irModelStore } from "../../../src/prove/ir/modelmemory"
import { irModelConst } from "../../../src/prove/ir/modelterm"
import { irModelInt, irModelNull, irModelPoint } from "../../../src/prove/ir/modelvalue"
import { IrType, IrTypeKind } from "../../../src/prove/ir/types"

export const main = (): i32 => {
  const t = new Suite("prove/ir/modeledge")
  const byte = new IrType(IrTypeKind.Int)
  byte.bits = 8
  const c = new IrModelCtx([])

  const none = irModelMeet(c, []).expect("no way")
  t.eqStr("a block no way leads to is not reached", none.live, "false")
  t.eqI32("and has no values", none.vals.length, 0)

  // Each of three ways stores its own number and brings its own number.
  const slot = irModelPoint(
    irModelMake(c, "%x", IrModelRole.Local, irModelConst(64, 1), 1, ""),
    irModelConst(64, 0),
    -1,
  )
  const start: IrModelContent = c.mem[0]
  const conds: string[] = []
  const ways: IrModelEdge[] = []
  for (let i = 0; i < 3; i++) {
    const cond = irModelDeclare(c, "Bool")
    conds.push(cond)
    const mem: IrModelContent[] = [start]
    c.mem = mem
    irModelStore(c, byte, irModelInt(irModelConst(8, toU64(10 + i)), "false"), slot, 1).expect("a store")
    const vals: IrModelVal[] = [irModelInt(irModelConst(8, toU64(20 + i)), "false")]
    ways.push(new IrModelEdge(cond, c.mem, vals))
  }
  const one = irModelMeet(c, [ways[1]]).expect("one way")
  t.eqStr("one way is taken as it is", one.live, conds[1])
  t.eqStr("with its value", one.vals[0].bits.term, "(_ bv21 8)")

  const all = irModelMeet(c, ways).expect("three ways")
  c.mem = all.mem
  const held = irModelLoad(c, byte, slot, 1).expect("a load")
  const script: string[] = [c.defs.join("\n")]
  for (let i = 0; i < 4; i++) {
    script.push("(push)")
    for (let j = 0; j < 3; j++) {
      script.push(`(assert (= ${conds[j]} ${i === j ? "true" : "false"}))`)
    }
    const want =
      i < 3
        ? `(and ${all.live} (= ${held.bits.term} (_ bv${10 + i} 8)) (= ${all.vals[0].bits.term} (_ bv${20 + i} 8)))`
        : `(not ${all.live})`
    script.push(`(assert (not ${want}))\n(echo "@@Q${i}")\n(check-sat)\n(pop)`)
  }
  const run = proveAsk(`${script.join("\n")}\n`, 4).expect("z3 takes the script")
  for (let i = 0; i < 4; i++) {
    t.eqStr(i < 3 ? `way ${i} brings its own memory and value` : "no way taken", run.answers[i].result, "unsat")
  }

  const mixed: IrModelVal[] = [irModelNull()]
  const bad = irModelMeet(c, [new IrModelEdge(conds[0], [], mixed), ways[1]])
  t.ok("ways that bring different kinds do not meet", bad.isErr())
  return t.done()
}
