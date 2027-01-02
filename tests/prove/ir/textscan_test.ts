import { Suite } from "nish/testing"
import {
  IrScan,
  IrWord,
  irScanCount,
  irScanEnded,
  irScanEnter,
  irScanExpect,
  irScanExpectKey,
  irScanIs,
  irScanIsKey,
  irScanLineEnd,
  irScanName,
  irScanNext,
  irScanNumber,
  irScanRefusal,
  irScanRefuse,
  irScanShow,
} from "../../../src/prove/ir/textscan"

/** A scan on the first word of `text`, which starts on line 7. */
const scanOn = (text: string): IrScan => {
  const s = new IrScan("m.ll", text, 0, 7)
  irScanNext(s)
  return s
}

/** Every word of `text`, as its kind, its text and its line. */
const scanWords = (text: string): string => {
  const s = scanOn(text)
  const out: string[] = []
  while (s.kind !== IrWord.End && out.length < 99) {
    out.push(`${String(s.kind)}[${s.kind === IrWord.Line ? "" : s.word}]${s.line}`)
    irScanNext(s)
  }
  return out.join(" ")
}

/** What a scan over `text` shows its first word as. */
const scanShown = (text: string): string => irScanShow(scanOn(text))

/** The number at the start of `text`, when it is of `kind`, and the word after it, or the refusal. */
const scanNumberOf = (text: string, kind: IrWord): string => {
  const s = scanOn(text)
  const r = irScanNumber(s, kind)
  if (r.isErr()) {
    return r.error
  }
  return `${r.value} then ${s.word}`
}

/** The refusal of a reader that moves past something, or the word after it. */
const scanPast = (s: IrScan, r: Result<boolean, string>): string => (r.isErr() ? r.error : s.word)

export const main = (): i32 => {
  const t = new Suite("prove/ir/textscan")
  const words: string[][] = [
    ["add nsw i32 -1", "word[add]7 word[nsw]7 word[i32]7 word[-1]7"],
    ["AZ az_.$-09", "word[AZ]7 word[az_.$-09]7"],
    ['%x %"a b" %0', "local[x]7 local[a b]7 local[0]7"],
    ['@f @"g h"', "global[f]7 global[g h]7"],
    ['!dbg !4 !{ !"s"', "metadata[dbg]7 metadata[4]7 metadata[]7 mark[{]7 metadata[]7 string[s]7"],
    ["#12 #dbg_value(", "group[12]7 group[dbg_value]7 mark[(]7"],
    ['"a\\22b" c"\\00" c x', "string[a\\22b]7 bytes[\\00]7 word[c]7 word[x]7"],
    ["a ; b c\nd\n\n e", "word[a]7 end of line[]7 word[d]8 end of line[]8 end of line[]9 word[e]10"],
    ["\ta\r\nb;", "word[a]7 end of line[]7 word[b]8"],
    ["i8* [", "word[i8]7 mark[*]7 mark[[]7"],
    ['"ab\nc', 'mark["]7 word[ab]7 end of line[]7 word[c]8'],
    ['"ab', 'mark["]7 word[ab]7'],
    ["`", "mark[`]7"],
    ["", ""],
  ]
  for (const row of words) {
    t.eqStr(`the words of ${row[0]}`, scanWords(row[0]), row[1])
  }

  t.eqI32("a line's end", irScanLineEnd("ab\ncd", 0), 2)
  t.eqI32("a line's end from its newline", irScanLineEnd("ab\ncd", 2), 2)
  t.eqI32("the last line's end", irScanLineEnd("ab\ncd", 3), 5)

  t.ok("a mark is itself", irScanIs(scanOn("*"), "*"))
  t.ok("a mark is not another", !irScanIs(scanOn("*"), "("))
  t.ok("a string is not a mark", !irScanIs(scanOn('"*"'), "*"))
  t.ok("a keyword is itself", irScanIsKey(scanOn("to"), "to"))
  t.ok("a keyword is not another", !irScanIsKey(scanOn("to"), "x"))
  t.ok("a local is not a keyword", !irScanIsKey(scanOn("%to"), "to"))

  t.eqStr("a local is shown with its sign", scanShown("  %x y"), "`%x`")
  t.eqStr("a string is shown with its quotes", scanShown('"a b" c'), '`"a b"`')
  t.eqStr("a line's end is shown in words", scanShown("\nx"), "the end of line")
  t.eqStr("the text's end is shown in words", scanShown(""), "the end of file")
  t.eqStr("a refusal of a line", irScanRefusal("a.ll", 3, "type `x`"), "a.ll:3: UNSUPPORTED type `x`")
  t.ok("the end of a line ends it", irScanEnded(scanOn("\nx")))
  t.ok("the end of the text ends it", irScanEnded(scanOn("")))
  t.ok("a word does not end it", !irScanEnded(scanOn("x")))
  t.eqStr("a refusal says where", irScanRefuse(scanOn("x"), "type `x`"), "m.ll:7: UNSUPPORTED type `x`")

  const mark = scanOn("( y")
  t.eqStr("past a mark", scanPast(mark, irScanExpect(mark, "(")), "y")
  const wrong = scanOn("( y")
  t.eqStr(
    "not past another mark",
    scanPast(wrong, irScanExpect(wrong, ")")),
    "m.ll:7: UNSUPPORTED `(` where `)` belongs",
  )
  const key = scanOn("to y")
  t.eqStr("past a keyword", scanPast(key, irScanExpectKey(key, "to")), "y")
  const other = scanOn("ot y")
  t.eqStr(
    "not past another keyword",
    scanPast(other, irScanExpectKey(other, "to")),
    "m.ll:7: UNSUPPORTED `ot` where `to` belongs",
  )

  const named = scanOn("%x y")
  t.eqStr("a name", irScanName(named, IrWord.Local).expect("the name"), "x")
  t.eqStr("a name is moved past", named.word, "y")
  const sort = irScanName(scanOn("@x"), IrWord.Local)
  t.eqStr("a name of another sort", sort.isErr() ? sort.error : "", "m.ll:7: UNSUPPORTED `@x` where a local belongs")
  const empty = irScanName(scanOn("% x"), IrWord.Local)
  t.eqStr("a sign with no name", empty.isErr() ? empty.error : "", "m.ll:7: UNSUPPORTED `%` where a local belongs")

  const counts: string[] = ["0", "9", "42", "9999999999999999"]
  for (const count of counts) {
    t.eqStr(`the number ${count}`, `${irScanCount(count)}`, count)
  }
  const none: string[] = ["", "-1", "1a", "/", ":", "1.5", "10000000000000000"]
  for (const word of none) {
    t.eqStr(`no number in "${word}"`, `${irScanCount(word)}`, "-1")
  }

  t.eqStr("a number", scanNumberOf("8 x", IrWord.Word), "8 then x")
  t.eqStr("the largest number", scanNumberOf("2147483647 x", IrWord.Word), "2147483647 then x")
  t.eqStr("a node's number", scanNumberOf("!0 x", IrWord.Meta), "0 then x")
  t.eqStr("a group's number", scanNumberOf("#3 x", IrWord.Hash), "3 then x")
  const noNumbers = (): string[][] => [
    ["2147483648", "`2147483648`"],
    ["x", "`x`"],
    ['"8"', '`"8"`'],
    ["!0", "`!0`"],
    ["#0", "`#0`"],
  ]
  for (const row of noNumbers()) {
    t.eqStr(
      `${row[0]} is no number`,
      scanNumberOf(row[0], IrWord.Word),
      `m.ll:7: UNSUPPORTED ${row[1]} where a number belongs`,
    )
  }
  t.ok("a number is no node", scanNumberOf("8", IrWord.Meta).startsWith("m.ll:7: UNSUPPORTED `8` where"))

  const deep = scanOn("x")
  let entered = 0
  while (entered < 300 && irScanEnter(deep).isOk()) {
    entered += 1
  }
  t.eqI32("the levels a scan may enter", entered, 256)
  const tooDeep = irScanEnter(deep)
  t.eqStr("one level more", tooDeep.isErr() ? tooDeep.error : "", "m.ll:7: UNSUPPORTED nesting deeper than 256")
  return t.done()
}
