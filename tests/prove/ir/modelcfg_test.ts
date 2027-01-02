import { Suite } from "nish/testing"
import { IrModelCfg, irModelEnds, irModelShape } from "../../../src/prove/ir/modelcfg"
import { irTextRead } from "../../../src/prove/ir/text"
import { irBodyRead } from "../../../src/prove/ir/textbody"
import { IrBlock, IrBody, IrInst, IrOp, IrType, IrTypeKind } from "../../../src/prove/ir/types"

/** One body, and its shape in words: see `drawn`. */
class Row {
  name: string
  body: string
  want: string

  constructor(name: string, body: string, want: string) {
    this.name = name
    this.body = body
    this.want = want
  }
}

const shaped = (body: string): Result<IrModelCfg, string> => {
  const m = irTextRead("m.ll", `define i32 @f(i1 %c, i32 %n) {\n${body}\n}\n`).expect("the module reads")
  const f = m.functions[0]
  return irModelShape(
    irBodyRead(m, f).expect("the body reads"),
    f.params.map((p): string => p.name),
    "m.ll",
  )
}

const numbers = (list: i32[]): string => list.map((n: i32): string => `${n}`).join(" ")

/** The order, each loop as `header(blocks)<parent`, each block's loop, and what each block needs. */
const drawn = (body: string): string => {
  const made = shaped(body)
  if (made.isErr()) {
    return made.error
  }
  const g = made.value
  const loops: string[] = []
  for (const loop of g.loops) {
    const has: string[] = []
    for (let i = 0; i < loop.has.length; i += 1) {
      if (loop.has[i]) {
        has.push(`${i}`)
      }
    }
    loops.push(`${loop.header}(${has.join(" ")})<${loop.parent}`)
  }
  const names: string[] = []
  for (const name of g.locals.keys()) {
    names.push(name)
  }
  const needs: string[] = []
  for (const list of g.needs) {
    const sorted = list.map((id: i32): string => names[id])
    sorted.sort((a: string, b: string): i32 => toI32(a.charCodeAt(0)) - toI32(b.charCodeAt(0)))
    needs.push(sorted.join(","))
  }
  return `${numbers(g.order)} | ${loops.join(" ")} | ${numbers(g.owner)} | ${needs.join(" ")}`
}

/** What is said of a body whose one block holds these instructions, which the reader would refuse first. */
const held = (ops: IrOp[]): string => {
  const body = new IrBody()
  const block = new IrBlock("a", 4)
  for (const op of ops) {
    block.insts.push(new IrInst(op, "", new IrType(IrTypeKind.Void), 5))
  }
  body.blocks.push(block)
  const made = irModelShape(body, [], "m.ll")
  return made.isErr() ? made.error : "shaped"
}

export const main = (): i32 => {
  const t = new Suite("prove/ir/modelcfg")
  const rows: Row[] = [
    new Row("one block", "a:\n  ret i32 %n", "0 |  | -1 | n"),
    new Row(
      "a diamond, whose phi takes its values on the edges",
      `a:
  br i1 %c, label %b, label %d
b:
  %x = add i32 %n, 1
  br label %e
d:
  br label %e
e:
  %p = phi i32 [ %x, %b ], [ %n, %d ]
  ret i32 %p`,
      "0 2 1 3 |  | -1 -1 -1 -1 | c,n n n ",
    ),
    new Row(
      "a block nothing reaches",
      "a:\n  ret i32 %n\nb:\n  br label %a2\na2:\n  br label %b",
      "0 |  | -1 -1 -1 | n  ",
    ),
    new Row(
      "a loop keeps what is used after it, and not its own phi",
      `a:
  br label %h
h:
  %i = phi i32 [ 0, %a ], [ %j, %b ]
  %q = icmp slt i32 %i, %n
  br i1 %q, label %b, label %x
b:
  %j = add i32 %i, 1
  br label %h
x:
  ret i32 %i`,
      "0 1 3 2 | 1(1 2)<-1 | -1 0 0 -1 | n n i,n i",
    ),
    new Row(
      "a loop inside a loop, left for the outer one's next turn",
      `a:
  br label %o
o:
  br i1 %c, label %i, label %x
i:
  br i1 %c, label %i2, label %o
i2:
  br i1 %c, label %i, label %x
x:
  ret i32 0`,
      "0 1 2 3 4 | 1(1 2 3)<-1 2(2 3)<0 | -1 0 1 1 -1 | c c c c ",
    ),
    new Row(
      "two jumps back to one header are one loop",
      `a:
  br label %h
h:
  br i1 %c, label %l, label %r
l:
  br i1 %c, label %h, label %x
r:
  br label %h
x:
  ret i32 0`,
      "0 1 3 2 4 | 1(1 2 3)<-1 | -1 0 0 0 -1 | c c c c ",
    ),
    new Row(
      "a block that jumps to itself",
      "a:\n  br label %h\nh:\n  br i1 %c, label %h, label %x\nx:\n  ret i32 %n",
      "0 1 2 | 1(1)<-1 | -1 0 -1 | c,n c,n n",
    ),
    new Row(
      "a cycle with two ways in",
      `a:
  br i1 %c, label %l, label %r
l:
  br label %r
r:
  br i1 %c, label %l, label %x
x:
  ret i32 0`,
      "m.ll:4: UNSUPPORTED a loop that is entered at two places",
    ),
    new Row("a jump back to the entry", "a:\n  br label %a", "m.ll:2: UNSUPPORTED a jump back to the entry block"),
    new Row("a jump to no block", "a:\n  br label %z", "m.ll:3: UNSUPPORTED a jump to %z, which is no block"),
    new Row(
      "two blocks of one name",
      "a:\n  br label %b\nb:\n  ret i32 0\nb:\n  ret i32 1",
      "m.ll:6: UNSUPPORTED a second block named %b",
    ),
    new Row(
      "two values of one name",
      "a:\n  %x = add i32 %n, 1\n  %x = add i32 %n, 2\n  ret i32 %x",
      "m.ll:4: UNSUPPORTED a second value named %x",
    ),
    new Row(
      "a value passed to a call and one a switch reads",
      "a:\n  switch i32 %n, label %b [ i32 1, label %d ]\nb:\n  %x = call i32 @f(i1 %c, i32 %n)\n  ret i32 %x\nd:\n  ret i32 1",
      "0 2 1 |  | -1 -1 -1 | c,n c,n ",
    ),
  ]
  for (const r of rows) {
    t.eqStr(r.name, drawn(r.body), r.want)
  }
  t.eqStr("a block that stops", held([IrOp.Ret, IrOp.Add]), "m.ll:5: UNSUPPORTED code after the end of a block")
  t.eqStr("a block that does not end", held([IrOp.Add]), "m.ll:5: UNSUPPORTED a block that does not end")
  t.eqStr("a block with nothing in it", held([]), "m.ll:0: UNSUPPORTED a block with nothing in it")
  t.eqStr("a block that is well made", held([IrOp.Add, IrOp.Ret]), "shaped")
  t.eqStr(
    "what ends a block",
    [IrOp.Br, IrOp.Switch, IrOp.Ret, IrOp.Unreachable, IrOp.Call, IrOp.Phi]
      .map((o: IrOp): string => `${irModelEnds(o)}`)
      .join(" "),
    "true true true true false false",
  )
  return t.done()
}
