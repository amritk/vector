import { Suite } from "nish/testing"
import { irTextRead } from "../../../src/prove/ir/text"
import { irMetaField, irMetaGroups, irMetaNumber, irMetaSource, irMetaTuple } from "../../../src/prove/ir/textmeta"
import { irScanCount } from "../../../src/prove/ir/textscan"
import { IrAttr, IrFunction, IrModule } from "../../../src/prove/ir/types"

const TEXT: string = `attributes #0 = { nounwind "a"="b" }
attributes #7 = { cold }
!llvm.ident = !{!1}
!1 = distinct !DISubprogram(name: "put", linkageName: "name", scope: !20, file: !2, line: 12, type: !30, spFlags: DISPFlagDefinition)
!2 = !DIFile(filename: "a\\22b.c", directory: "/src")
!3 = !{i8 0, i8 -2}
!4 = !{}
!5 = !{!1, !2}
!6 = !{i8 0
!7 = !DIFile(filename: "/abs/a.c", directory: "/src")
!8 = !DIFile(filename: "a.c", directory: "")
!9 = !DIFile(filename: "a.c", directory: ".")
!10 = !DIFile(directory: "/src")
!11 = !DISubprogram(name: "g", file: !7)
!12 = !DISubprogram(name: "g", file: !8)
!13 = !DISubprogram(name: "g", file: !9)
!14 = !DISubprogram(name: "g", file: !10)
!15 = !DISubprogram(name: "g")
!16 = !DISubprogram(file: !2)
!17 = !DIRange(big: 2147483648, most: 2147483647, less: -1)
!18 = !"text"
!19 = !DIEnumerator(kind: name, name: "real")`

const metaModule = (): IrModule => irTextRead("m.ll", TEXT).expect("the module")

/** A node, a field, and what the field holds. */
const metaFields = (): string[][] => [
  ["1", "name", "put"],
  ["1", "linkageName", "name"],
  ["1", "line", "12"],
  ["1", "file", "2"],
  ["1", "spFlags", "DISPFlagDefinition"],
  ["1", "unit", ""],
  ["1", "DISPFlagDefinition", ""],
  ["2", "filename", 'a"b.c'],
  ["2", "name", ""],
  ["18", "name", ""],
  ["19", "name", "real"],
  ["99", "name", ""],
]

/** A node, a field, and the field as a number. */
const metaNumbers = (): string[][] => [
  ["1", "line", "12"],
  ["1", "file", "2"],
  ["1", "name", "-1"],
  ["1", "unit", "-1"],
  ["17", "big", "-1"],
  ["17", "most", "2147483647"],
  ["17", "less", "-1"],
]

/** A node, and the list it is or why it is not one. */
const metaTuples = (): string[][] => [
  ["3", "i8 0|i8 -2"],
  ["4", "m.ll:7: UNSUPPORTED metadata `!4`, which is an empty list"],
  ["5", "!1|!2"],
  ["6", "m.ll:9: UNSUPPORTED the end of line where `}` belongs"],
  ["1", "m.ll:4: UNSUPPORTED metadata `!1`, which is not a list of constants"],
  ["18", "m.ll:21: UNSUPPORTED metadata `!18`, which is not a list of constants"],
  ["99", "m.ll:40: UNSUPPORTED metadata `!99`, which the module does not have"],
]

/** A subprogram's node, and the name and the file it gives. */
const metaSources = (): string[][] => [
  ["1", 'put in /src/a"b.c'],
  ["11", "g in /abs/a.c"],
  ["12", "g in a.c"],
  ["13", "g in a.c"],
  ["14", "g in "],
  ["15", "g in "],
  ["16", ' in /src/a"b.c'],
]

const metaNode = (text: string): i32 => toI32(irScanCount(text))

export const main = (): i32 => {
  const t = new Suite("prove/ir/textmeta")
  const m = metaModule()
  for (const row of metaFields()) {
    t.eqStr(`!${row[0]} ${row[1]}`, irMetaField(m, metaNode(row[0]), row[1]), row[2])
  }
  for (const row of metaNumbers()) {
    t.eqStr(`!${row[0]} ${row[1]} as a number`, `${irMetaNumber(m, metaNode(row[0]), row[1])}`, row[2])
  }
  for (const row of metaTuples()) {
    const list = irMetaTuple(m, metaNode(row[0]), 40)
    t.eqStr(`the list !${row[0]}`, list.isErr() ? list.error : list.value.join("|"), row[1])
  }
  for (const row of metaSources()) {
    const fn = new IrFunction("f", 1)
    fn.subprogram = metaNode(row[0])
    irMetaSource(m, fn)
    t.eqStr(`the source of !${row[0]}`, `${fn.sourceName} in ${fn.file}`, row[1])
  }
  const bare = new IrFunction("f", 1)
  irMetaSource(m, bare)
  t.eqStr("no subprogram, no source", bare.sourceName + bare.file, "")

  const attrs = [new IrAttr("#7", []), new IrAttr("mustprogress", []), new IrAttr("#0", [])]
  const all = irMetaGroups(m, attrs, 3).expect("both groups are there")
  const names = all.map((a): string => `${a.name}${a.args.length > 0 ? ` is ${a.args.join("|")}` : ""}`)
  t.eqStr("groups are replaced in order", names.join(", "), 'cold, mustprogress, nounwind, "a" is b')
  const missing = irMetaGroups(m, [new IrAttr("#1", [])], 3)
  const why = missing.isErr() ? missing.error : "read"
  t.eqStr("a group that is not there", why, "m.ll:3: UNSUPPORTED attribute group `#1`, which the module does not have")
  return t.done()
}
