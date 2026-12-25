/**
 * The mutants found in a Python, Rust or Go module: one small module a row,
 * and the changed line each mutant leaves. A row's neighbours are the look-
 * alikes no mutant may touch.
 */

import { Suite } from "nish/testing"
import { splitLines, trim } from "nish/text"
import { GitdiffFile } from "../../../src/spec/pr/gitdiff"
import { langsitesOf } from "../../../src/spec/pr/langsites"

/** A module, the line changed in it, and `op: what the line becomes` for each mutant. */
class LangsitesTestRow {
  lang: string
  text: string
  line: i32
  want: string

  constructor(lang: string, text: string, line: i32, want: string) {
    this.lang = lang
    this.text = text
    this.line = line
    this.want = want
  }
}

/** The mutants of line `line`, or the error; a line that decides with none ends in `undecided`. */
const langsitesTestShow = (lang: string, text: string, line: i32): string => {
  const changed = new GitdiffFile("m")
  changed.ranges = [line, line]
  const r = langsitesOf(lang, text, changed, ["f"])
  if (r.isErr()) {
    return r.error
  }
  const got: string[] = []
  for (const m of r.value.mutants) {
    got.push(`${m.id.substring(m.id.indexOf(m.op))}: ${trim(m.after)}`)
  }
  if (r.value.undecided.length > 0) {
    got.push("undecided")
  }
  if (r.value.outside > 0) {
    got.push("outside")
  }
  return got.join(" ¦ ")
}

const langsitesTestRows = (t: Suite, rows: LangsitesTestRow[]): void => {
  for (const row of rows) {
    const lines = splitLines(row.text)
    const at = row.line - 1
    const name = at >= 0 && at < lines.length ? trim(lines[at]) : row.text
    t.eqStr(`${row.lang} ${name}`, langsitesTestShow(row.lang, row.text, row.line), row.want)
  }
}

const langsitesTestPython = (t: Suite): void => {
  langsitesTestRows(t, [
    new LangsitesTestRow(
      "python",
      "def f(a, b):\n    x = a == b",
      2,
      "relational: x = a != b ¦ delete-statement: pass",
    ),
    new LangsitesTestRow(
      "python",
      "def f(a, b):\n    x = a != b",
      2,
      "relational: x = a == b ¦ delete-statement: pass",
    ),
    new LangsitesTestRow("python", "def f(a, b):\n    x = a < b", 2, "relational: x = a <= b ¦ delete-statement: pass"),
    new LangsitesTestRow("python", "def f(a, b):\n    x = a <= b", 2, "relational: x = a < b ¦ delete-statement: pass"),
    new LangsitesTestRow("python", "def f(a, b):\n    x = a > b", 2, "relational: x = a >= b ¦ delete-statement: pass"),
    new LangsitesTestRow("python", "def f(a, b):\n    x = a >= b", 2, "relational: x = a > b ¦ delete-statement: pass"),
    new LangsitesTestRow("python", "def f(a, b):\n    x = a and b", 2, "logical: x = a or b ¦ delete-statement: pass"),
    new LangsitesTestRow("python", "def f(a, b):\n    x = a or b", 2, "logical: x = a and b ¦ delete-statement: pass"),
    new LangsitesTestRow(
      "python",
      "def f(a, b):\n    x = a + b - a",
      2,
      "arithmetic: x = a - b - a ¦ arithmetic: x = a + b + a ¦ delete-statement: pass",
    ),
    new LangsitesTestRow("python", "def f(a, b):\n    x = a * b", 2, "arithmetic: x = a // b ¦ delete-statement: pass"),
    new LangsitesTestRow("python", "def f(a, b):\n    x = a / b", 2, "arithmetic: x = a * b ¦ delete-statement: pass"),
    new LangsitesTestRow("python", "def f(a, b):\n    x = a // b", 2, "arithmetic: x = a * b ¦ delete-statement: pass"),
    new LangsitesTestRow("python", "def f(a, b):\n    x = a ** b", 2, "arithmetic: x = a * b ¦ delete-statement: pass"),
    new LangsitesTestRow("python", "def f(a, b):\n    x = a % b", 2, "arithmetic: x = a * b ¦ delete-statement: pass"),
    new LangsitesTestRow(
      "python",
      "def f(a, b):\n    x = a & b | a ^ b",
      2,
      "bitwise: x = a | b | a ^ b ¦ bitwise: x = a & b & a ^ b ¦ bitwise: x = a & b | a & b ¦ delete-statement: pass",
    ),
    new LangsitesTestRow(
      "python",
      "def f(a, b):\n    x = a << b >> a",
      2,
      "bitwise: x = a >> b >> a ¦ bitwise: x = a << b << a ¦ delete-statement: pass",
    ),
    new LangsitesTestRow(
      "python",
      "def f(a, b):\n    x = a is b",
      2,
      "relational: x = a is not b ¦ delete-statement: pass",
    ),
    new LangsitesTestRow(
      "python",
      "def f(a, b):\n    x = a is not b",
      2,
      "relational: x = a is b ¦ delete-statement: pass",
    ),
    new LangsitesTestRow(
      "python",
      "def f(a, b):\n    x = a in b",
      2,
      "relational: x = a not in b ¦ delete-statement: pass",
    ),
    new LangsitesTestRow(
      "python",
      "def f(a, b):\n    x = a not in b",
      2,
      "relational: x = a in b ¦ delete-statement: pass",
    ),
    new LangsitesTestRow("python", "def f(a, b):\n    x = not a", 2, "drop-not: x = a ¦ delete-statement: pass"),
    new LangsitesTestRow("python", "def f(a, b):\n    x = [-a, *b, +a]", 2, "delete-statement: pass"),
    new LangsitesTestRow("python", "def f(a, b):\n    g(*a, **b)", 2, "delete-statement: pass"),
    new LangsitesTestRow("python", "def f(a, b):\n    x = lambda *q: -q", 2, "delete-statement: pass"),
    new LangsitesTestRow("python", "def f(a, b):\n    x -= a", 2, "delete-statement: pass"),
    new LangsitesTestRow(
      "python",
      "def f(a, b):\n    x = f'{a + b} + {a!r:>{b}}'",
      2,
      "arithmetic: x = f'{a - b} + {a!r:>{b}}' ¦ delete-statement: pass",
    ),
    new LangsitesTestRow("python", "def f(a, b):\n    x = '1 + 2'  # 3 + 4", 2, "delete-statement: pass  # 3 + 4"),
    new LangsitesTestRow(
      "python",
      "def f(a, b):\n    x = b'1' + r'\\d'",
      2,
      "arithmetic: x = b'1' - r'\\d' ¦ delete-statement: pass",
    ),
    new LangsitesTestRow(
      "python",
      "def f(a, b):\n    x = 7",
      2,
      "int:+1: x = 8 ¦ int:-1: x = 6 ¦ delete-statement: pass",
    ),
    new LangsitesTestRow(
      "python",
      "def f(a, b):\n    x = 0",
      2,
      "int:+1: x = 1 ¦ int:-1: x = -1 ¦ delete-statement: pass",
    ),
    new LangsitesTestRow("python", "def f(a, b):\n    x = 1.5", 2, "delete-statement: pass"),
    new LangsitesTestRow("python", "def f(a, b):\n    x = 0x1f", 2, "delete-statement: pass"),
    new LangsitesTestRow("python", "def f(a, b):\n    x = 1_000", 2, "delete-statement: pass"),
    new LangsitesTestRow("python", "def f(a, b):\n    x = 1234567890", 2, "delete-statement: pass"),
    new LangsitesTestRow("python", "def f(a, b):\n    x = 007", 2, "delete-statement: pass"),
    new LangsitesTestRow("python", "def f(a, b):\n    x = 1j", 2, "delete-statement: pass"),
    new LangsitesTestRow(
      "python",
      "def f(a, b):\n    x = 'a'[0]",
      2,
      "int:+1: x = 'a'[1] ¦ int:-1: x = 'a'[-1] ¦ delete-statement: pass",
    ),
    new LangsitesTestRow("python", "def f(a, b):\n    if a: g()", 2, "if-false: if False: g()"),
    new LangsitesTestRow(
      "python",
      "def f(a, b):\n    if a < b:\n        g()",
      2,
      "if-false: if False: ¦ relational: if a <= b:",
    ),
    new LangsitesTestRow("python", "def f(a, b):\n    while a:\n        g()", 2, "while-false: while False:"),
    new LangsitesTestRow(
      "python",
      "def f(a, b):\n    if (a and\n        b):\n        g()",
      2,
      "if-false: if False and (a and ¦ logical: if (a or",
    ),
    new LangsitesTestRow(
      "python",
      "def f(a, b):\n    if a and \\\n        b:\n        g()",
      2,
      "if-false: if False and a and \\ ¦ logical: if a or \\",
    ),
    new LangsitesTestRow("python", "def f(a, b):\n    if False:\n        g()", 2, ""),
    new LangsitesTestRow("python", "def f(a, b):\n    if (lambda: a)():\n        g()", 2, "if-false: if False:"),
    new LangsitesTestRow("python", "def f(a, b):\n    if lambda: a:\n        g()", 2, "if-false: if False:"),
    new LangsitesTestRow("python", "def f(a, b):\n    if x[a:b]:\n        g()", 2, "if-false: if False:"),
    new LangsitesTestRow(
      "python",
      "def f(a, b):\n    x = a if b else a",
      2,
      "ternary-false: x = a if False else a ¦ ternary-true: x = a if True else a ¦ delete-statement: pass",
    ),
    new LangsitesTestRow(
      "python",
      "def f(a, b):\n    x = (a if b\n        else a)",
      2,
      "ternary-false: x = (a if False ¦ ternary-true: x = (a if True",
    ),
    new LangsitesTestRow(
      "python",
      "def f(a, b):\n    x = [c for c in a if c in b]",
      2,
      "if-false: x = [c for c in a if False] ¦ relational: x = [c for c in a if c not in b] ¦ delete-statement: pass",
    ),
    new LangsitesTestRow(
      "python",
      "def f(a, b):\n    x = [c for c in a if c]",
      2,
      "if-false: x = [c for c in a if False] ¦ delete-statement: pass",
    ),
    new LangsitesTestRow(
      "python",
      "def f(a, b):\n    x = [c for c in a if c if b]",
      2,
      "if-false: x = [c for c in a if False if b] ¦ if-false: x = [c for c in a if c if False] ¦ delete-statement: pass",
    ),
    new LangsitesTestRow("python", "def f(a, b):\n    for c in a:\n        g()", 2, ""),
    new LangsitesTestRow(
      "python",
      "def f(a, b):\n    for c in (d in a for d in b):\n        g()",
      2,
      "relational: for c in (d not in a for d in b):",
    ),
    new LangsitesTestRow("python", "def f(a, b):\n    x = a", 2, "delete-statement: pass"),
    new LangsitesTestRow("python", "def f(a, b):\n    g(a)", 2, "delete-statement: pass"),
    new LangsitesTestRow("python", "def f(a, b):\n    x.y = a; g(b)", 2, "delete-statement: pass"),
    new LangsitesTestRow("python", "def f(a, b):\n    return", 2, "delete-statement: pass"),
    new LangsitesTestRow("python", "def f(a, b):\n    return a", 2, "return-null: return None"),
    new LangsitesTestRow("python", "def f(a, b):\n    return None", 2, ""),
    new LangsitesTestRow("python", "def f(a, b):\n    return a, b", 2, "return-null: return None"),
    new LangsitesTestRow("python", "def f(a, b):\n    return a; g()", 2, ""),
    new LangsitesTestRow("python", "def f(a, b):\n    x = '''a\n    b'''", 2, ""),
    new LangsitesTestRow("python", "def f(a, b):\n    x = (a,\n        b)", 2, ""),
    new LangsitesTestRow("python", "def f(a, b):\n    'doc'", 2, ""),
    new LangsitesTestRow("python", "def f(a, b):\n    ...", 2, ""),
    new LangsitesTestRow("python", "def f(a, b):\n    pass", 2, ""),
    new LangsitesTestRow("python", "def f(a, b):\n    x: int", 2, ""),
    new LangsitesTestRow("python", "def f(a, b):\n    x: int = a", 2, "delete-statement: pass"),
    new LangsitesTestRow("python", "def f(a, b):\n    import os", 2, ""),
    new LangsitesTestRow("python", "def f(a, b):\n    from os import path as q", 2, ""),
    new LangsitesTestRow("python", "def f(a, b):\n    global x", 2, ""),
    new LangsitesTestRow("python", "def f(a, b):\n    raise E(a)", 2, "delete-statement: pass"),
    new LangsitesTestRow("python", "def f(a, b):\n    assert a", 2, "delete-statement: pass"),
    new LangsitesTestRow("python", "def f(a, b):\n    del a", 2, "delete-statement: pass"),
    new LangsitesTestRow("python", "def f(a, b):\n    yield a", 2, "delete-statement: pass"),
    new LangsitesTestRow("python", "def f(a, b):\n    break", 2, "delete-statement: pass"),
    new LangsitesTestRow("python", "def f(a, b):\n    @a", 2, ""),
    new LangsitesTestRow("python", "def f(a, b):\n    type X = int", 2, ""),
    new LangsitesTestRow("python", "def f(a, b):\n    type = a", 2, "delete-statement: pass"),
    new LangsitesTestRow("python", "def f(a, b):\n    print(a)", 2, "delete-statement: pass"),
    new LangsitesTestRow("python", "def f(a, b):\n    try: g()", 2, ""),
    new LangsitesTestRow("python", "def f(a, b):\n    else: g()", 2, ""),
    new LangsitesTestRow("python", "def f(a, b):\n    g(a)  # and b", 2, "delete-statement: pass  # and b"),
    new LangsitesTestRow(
      "python",
      "def f(a, b):\n    if a:\n        g()\n    elif b:\n        g()",
      4,
      "if-false: elif False:",
    ),
    new LangsitesTestRow(
      "python",
      "def f(a, b):\n    match a:\n        case b if b:\n            g()",
      3,
      "if-false: case b if False:",
    ),
    new LangsitesTestRow(
      "python",
      "def f(a, b):\n    if (a and\n        b < a):\n        g()",
      3,
      "relational: b <= a):",
    ),
    new LangsitesTestRow("python", "def g(a):\n    return a\ndef f(a):\n    return a", 2, "outside"),
    new LangsitesTestRow(
      "python",
      "def f(a: 1 = 2) -> 3:\n    return a",
      1,
      "int:+1: def f(a: 2 = 2) -> 3: ¦ int:-1: def f(a: 0 = 2) -> 3: ¦ int:+1: def f(a: 1 = 3) -> 3: ¦ int:-1: def f(a: 1 = 1) -> 3: ¦ int:+1: def f(a: 1 = 2) -> 4: ¦ int:-1: def f(a: 1 = 2) -> 2:",
    ),
    new LangsitesTestRow("python", "def f(a):\n    return (", 2, "line 2: a `(` that never closes"),
    new LangsitesTestRow("python", "@g(1)\ndef f(a):\n    return a", 1, "int:+1: @g(2) ¦ int:-1: @g(0)"),
    new LangsitesTestRow(
      "python",
      "def f(a):\r\n    return a + b\r\n",
      2,
      "arithmetic: return a - b ¦ return-null: return None",
    ),
  ])
}

const langsitesTestGo = (t: Suite): void => {
  langsitesTestRows(t, [
    new LangsitesTestRow(
      "go",
      "func f(a int, b int) int {\n\tx = a == b && a != b || a < b\n\treturn a\n}",
      2,
      "relational: x = a != b && a != b || a < b ¦ logical: x = a == b || a != b || a < b ¦ relational: x = a == b && a == b || a < b ¦ logical: x = a == b && a != b && a < b ¦ relational: x = a == b && a != b || a <= b ¦ delete-statement: ",
    ),
    new LangsitesTestRow(
      "go",
      "func f(a int, b int) int {\n\tx = a <= b\n\treturn a\n}",
      2,
      "relational: x = a < b ¦ delete-statement: ",
    ),
    new LangsitesTestRow(
      "go",
      "func f(a int, b int) int {\n\tx = a > b\n\treturn a\n}",
      2,
      "relational: x = a >= b ¦ delete-statement: ",
    ),
    new LangsitesTestRow(
      "go",
      "func f(a int, b int) int {\n\tx = a >= b\n\treturn a\n}",
      2,
      "relational: x = a > b ¦ delete-statement: ",
    ),
    new LangsitesTestRow(
      "go",
      "func f(a int, b int) int {\n\tx = a + b - a\n\treturn a\n}",
      2,
      "arithmetic: x = a - b - a ¦ arithmetic: x = a + b + a ¦ delete-statement: ",
    ),
    new LangsitesTestRow(
      "go",
      "func f(a int, b int) int {\n\tx = a*b\n\treturn a\n}",
      2,
      "arithmetic: x = a/b ¦ delete-statement: ",
    ),
    new LangsitesTestRow(
      "go",
      "func f(a int, b int) int {\n\tx = a / b % a\n\treturn a\n}",
      2,
      "arithmetic: x = a * b % a ¦ arithmetic: x = a / b * a ¦ delete-statement: ",
    ),
    new LangsitesTestRow(
      "go",
      "func f(a int, b int) int {\n\tx = a & b | a ^ b\n\treturn a\n}",
      2,
      "bitwise: x = a | b | a ^ b ¦ bitwise: x = a & b & a ^ b ¦ bitwise: x = a & b | a & b ¦ delete-statement: ",
    ),
    new LangsitesTestRow(
      "go",
      "func f(a int, b int) int {\n\tx = a &^ b\n\treturn a\n}",
      2,
      "bitwise: x = a & b ¦ delete-statement: ",
    ),
    new LangsitesTestRow(
      "go",
      "func f(a int, b int) int {\n\tx = a << b >> a\n\treturn a\n}",
      2,
      "bitwise: x = a >> b >> a ¦ bitwise: x = a << b << a ¦ delete-statement: ",
    ),
    new LangsitesTestRow("go", "func f(a int, b int) int {\n\tx = -a\n\treturn a\n}", 2, "delete-statement: "),
    new LangsitesTestRow("go", "func f(a int, b int) int {\n\tx = &a\n\treturn a\n}", 2, "delete-statement: "),
    new LangsitesTestRow(
      "go",
      "func f(a int, b int) int {\n\tx = !a\n\treturn a\n}",
      2,
      "drop-not: x = a ¦ delete-statement: ",
    ),
    new LangsitesTestRow("go", "func f(a int, b int) int {\n\tx += a\n\treturn a\n}", 2, "delete-statement: "),
    new LangsitesTestRow("go", "func f(a int, b int) int {\n\tx++\n\treturn a\n}", 2, "delete-statement: "),
    new LangsitesTestRow("go", "func f(a int, b int) int {\n\tx := a\n\treturn a\n}", 2, ""),
    new LangsitesTestRow("go", "func f(a int, b int) int {\n\tx := []*T{a}\n\treturn a\n}", 2, ""),
    new LangsitesTestRow("go", "func f(a int, b int) int {\n\tvar y *T\n\treturn a\n}", 2, ""),
    new LangsitesTestRow(
      "go",
      "func f(a int, b int) int {\n\tvar y = a * b\n\treturn a\n}",
      2,
      "arithmetic: var y = a / b",
    ),
    new LangsitesTestRow("go", "func f(a int, b int) int {\n\tc <- a\n\treturn a\n}", 2, "delete-statement: "),
    new LangsitesTestRow("go", "func f(a int, b int) int {\n\tx = <-c\n\treturn a\n}", 2, "delete-statement: "),
    new LangsitesTestRow(
      "go",
      'func f(a int, b int) int {\n\tx = "1 + 2" // 3 + 4\n\treturn a\n}',
      2,
      "delete-statement: // 3 + 4",
    ),
    new LangsitesTestRow("go", "func f(a int, b int) int {\n\tx = `1 + 2`\n\treturn a\n}", 2, "delete-statement: "),
    new LangsitesTestRow(
      "go",
      "func f(a int, b int) int {\n\tx = '1' + 1 /* 2 */\n\treturn a\n}",
      2,
      "arithmetic: x = '1' - 1 /* 2 */ ¦ int:+1: x = '1' + 2 /* 2 */ ¦ int:-1: x = '1' + 0 /* 2 */ ¦ delete-statement: /* 2 */",
    ),
    new LangsitesTestRow("go", "func f(a int, b int) int {\n\tx = 07\n\treturn a\n}", 2, "delete-statement: "),
    new LangsitesTestRow("go", "func f(a int, b int) int {\n\tx = 1.5\n\treturn a\n}", 2, "delete-statement: "),
    new LangsitesTestRow("go", "func f(a int, b int) int {\n\tx = 1e3\n\treturn a\n}", 2, "delete-statement: "),
    new LangsitesTestRow("go", "func f(a int, b int) int {\n\tx = 0x1f\n\treturn a\n}", 2, "delete-statement: "),
    new LangsitesTestRow(
      "go",
      "func f(a int, b int) int {\n\tif a < b { g() }\n\treturn a\n}",
      2,
      "if-false: if (a < b) && false { g() } ¦ relational: if a <= b { g() }",
    ),
    new LangsitesTestRow(
      "go",
      "func f(a int, b int) int {\n\tif a < b {\n\t\tg()\n\t}\n\treturn a\n}",
      2,
      "if-false: if (a < b) && false { ¦ relational: if a <= b {",
    ),
    new LangsitesTestRow(
      "go",
      "func f(a int, b int) int {\n\tif x := g(); x > a {\n\t\tg()\n\t}\n\treturn a\n}",
      2,
      "if-false: if x := g(); (x > a) && false { ¦ relational: if x := g(); x >= a {",
    ),
    new LangsitesTestRow(
      "go",
      "func f(a int, b int) int {\n\tif a &&\n\t\tb {\n\t\tg()\n\t}\n\treturn a\n}",
      2,
      "if-false: if false && a && ¦ logical: if a ||",
    ),
    new LangsitesTestRow(
      "go",
      "func f(a int, b int) int {\n\tif func() bool { return a }() {\n\t\tg()\n\t}\n\treturn a\n}",
      2,
      "undecided",
    ),
    new LangsitesTestRow("go", "func f(a int, b int) int {\n\tif false {\n\t\tg()\n\t}\n\treturn a\n}", 2, ""),
    new LangsitesTestRow(
      "go",
      "func f(a int, b int) int {\n\tfor a < b {\n\t\tg()\n\t}\n\treturn a\n}",
      2,
      "while-false: for (a < b) && false { ¦ relational: for a <= b {",
    ),
    new LangsitesTestRow(
      "go",
      "func f(a int, b int) int {\n\tfor i := 0; i < a; i++ {\n\t\tg()\n\t}\n\treturn a\n}",
      2,
      "int:+1: for i := 1; i < a; i++ { ¦ int:-1: for i := -1; i < a; i++ { ¦ relational: for i := 0; i <= a; i++ {",
    ),
    new LangsitesTestRow("go", "func f(a int, b int) int {\n\tfor i := range a {\n\t\tg()\n\t}\n\treturn a\n}", 2, ""),
    new LangsitesTestRow("go", "func f(a int, b int) int {\n\tfor {\n\t\tg()\n\t}\n\treturn a\n}", 2, ""),
    new LangsitesTestRow(
      "go",
      "func f(a int, b int) int {\n\tswitch a {\n\tcase b:\n\t\tg()\n\t}\n\treturn a\n}",
      2,
      "",
    ),
    new LangsitesTestRow("go", "func f(a int, b int) int {\n\tg(a)\n\treturn a\n}", 2, "delete-statement: "),
    new LangsitesTestRow("go", "func f(a int, b int) int {\n\tg(\n\t\ta,\n\t)\n\treturn a\n}", 2, ""),
    new LangsitesTestRow("go", "func f(a int, b int) int {\n\t_ = a\n\treturn a\n}", 2, ""),
    new LangsitesTestRow("go", "func f(a int, b int) int {\n\t_ = g(a)\n\treturn a\n}", 2, "delete-statement: "),
    new LangsitesTestRow("go", "func f(a int, b int) int {\n\tx := func() { g() }\n\treturn a\n}", 2, ""),
    new LangsitesTestRow("go", "func f(a int, b int) int {\n\tdefer g()\n\treturn a\n}", 2, "delete-statement: "),
    new LangsitesTestRow("go", "func f(a int, b int) int {\n\tgo g()\n\treturn a\n}", 2, "delete-statement: "),
    new LangsitesTestRow("go", "func f(a int, b int) int {\n\treturn a\n\treturn a\n}", 2, "return-default: return 0"),
    new LangsitesTestRow(
      "go",
      "func f(a int, b int) int {\n\treturn 0\n\treturn a\n}",
      2,
      "int:+1: return 1 ¦ int:-1: return -1",
    ),
    new LangsitesTestRow("go", "func f(a int, b int) int {\n\ttype T int\n\treturn a\n}", 2, ""),
    new LangsitesTestRow("go", "func f(a int, b int) int {\n\tconst y = a\n\treturn a\n}", 2, ""),
    new LangsitesTestRow(
      "go",
      "func f(a int, b int) int {\n\tx = g(func() int {\n\t\treturn a\n\t})\n\treturn a\n}",
      2,
      "",
    ),
    new LangsitesTestRow("go", "func f(a int, b int) int {\n\t*x = a\n\treturn a\n}", 2, "delete-statement: "),
    new LangsitesTestRow("go", "func f(a int, b int) int {\n\tL: g()\n\treturn a\n}", 2, "delete-statement: "),
    new LangsitesTestRow("go", "func f(a int, b int) int {\n\tx = a +\n\t\tb\n\treturn a\n}", 2, "arithmetic: x = a -"),
    new LangsitesTestRow("go", "func f(a int, b int) int {\n\tgoto L\n\treturn a\n}", 2, "delete-statement: "),
    new LangsitesTestRow("go", "func f(a int, b int) int {\n\tx = a +\n\t\tb\n\treturn a\n}", 3, ""),
    new LangsitesTestRow(
      "go",
      "func f(a int, b int) int {\n\tx = g(func() string {\n\t\treturn a\n\t})\n\treturn a\n}",
      3,
      'return-default: return ""',
    ),
    new LangsitesTestRow(
      "go",
      "func f(a int, b int) int {\n\tswitch a {\n\tcase b:\n\t\tg()\n\t}\n\treturn a\n}",
      3,
      "",
    ),
    new LangsitesTestRow(
      "go",
      "func f(a int, b int) int {\n\tswitch a {\n\tcase b:\n\t\tg()\n\t}\n\treturn a\n}",
      4,
      "delete-statement: ",
    ),
    new LangsitesTestRow(
      "go",
      "func f(a int, b int) int {\n\tif a {\n\t\treturn a\n\t}\n\treturn a\n}",
      3,
      "return-default: return 0",
    ),
    new LangsitesTestRow("go", "func f(a int, b int)  {\n\treturn a, b\n\treturn a\n}", 2, ""),
    new LangsitesTestRow(
      "go",
      "func f(a int, b int) (int, error) {\n\treturn a, b\n\treturn a\n}",
      2,
      "return-default: return 0, nil",
    ),
    new LangsitesTestRow(
      "go",
      "func f(a int, b int) (n int, err error) {\n\treturn a, b\n\treturn a\n}",
      2,
      "return-default: return 0, nil",
    ),
    new LangsitesTestRow(
      "go",
      "func f(a int, b int) (a, b string) {\n\treturn a, b\n\treturn a\n}",
      2,
      'return-default: return "", ""',
    ),
    new LangsitesTestRow(
      "go",
      "func f(a int, b int) *T {\n\treturn a, b\n\treturn a\n}",
      2,
      "return-default: return nil",
    ),
    new LangsitesTestRow(
      "go",
      "func f(a int, b int) []byte {\n\treturn a, b\n\treturn a\n}",
      2,
      "return-default: return nil",
    ),
    new LangsitesTestRow(
      "go",
      "func f(a int, b int) map[int]T {\n\treturn a, b\n\treturn a\n}",
      2,
      "return-default: return nil",
    ),
    new LangsitesTestRow(
      "go",
      "func f(a int, b int) T {\n\treturn a, b\n\treturn a\n}",
      2,
      "return-default: return *new(T)",
    ),
    new LangsitesTestRow(
      "go",
      "func f(a int, b int) p.T {\n\treturn a, b\n\treturn a\n}",
      2,
      "return-default: return *new(p.T)",
    ),
    new LangsitesTestRow(
      "go",
      "func f(a int, b int) bool {\n\treturn a, b\n\treturn a\n}",
      2,
      "return-default: return false",
    ),
    new LangsitesTestRow(
      "go",
      "func f(a int, b int) (x T) {\n\treturn a, b\n\treturn a\n}",
      2,
      "return-default: return *new(T)",
    ),
    new LangsitesTestRow(
      "go",
      "func f(a int, b int) func() int {\n\treturn a, b\n\treturn a\n}",
      2,
      "return-default: return nil",
    ),
    new LangsitesTestRow(
      "go",
      "func f(a int, b int) interface{ M() } {\n\treturn a, b\n\treturn a\n}",
      2,
      "return-default: return *new(interface{ M() })",
    ),
    new LangsitesTestRow(
      "go",
      "func f(a int, b int) [4]byte {\n\treturn a, b\n\treturn a\n}",
      2,
      "return-default: return *new([4]byte)",
    ),
    new LangsitesTestRow(
      "go",
      "func f(a int, b int) (int, []T) {\n\treturn a, b\n\treturn a\n}",
      2,
      "return-default: return 0, nil",
    ),
    new LangsitesTestRow(
      "go",
      "func f(a int, b int) chan int {\n\treturn a, b\n\treturn a\n}",
      2,
      "return-default: return *new(chan int)",
    ),
    new LangsitesTestRow(
      "go",
      "func f(a int, b int) interface{} {\n\treturn a, b\n\treturn a\n}",
      2,
      "return-default: return *new(interface{})",
    ),
    new LangsitesTestRow(
      "go",
      "func f(a int, b int) struct{ x int } {\n\treturn a, b\n\treturn a\n}",
      2,
      "return-default: return *new(struct{ x int })",
    ),
    new LangsitesTestRow(
      "go",
      "func f(a int, b int) []func() int {\n\treturn a, b\n\treturn a\n}",
      2,
      "return-default: return nil",
    ),
    new LangsitesTestRow("go", "func f(a int, b int) (n int) {\n\treturn\n\treturn a\n}", 2, "delete-statement: "),
    new LangsitesTestRow("go", "type T struct {\n\tf int\n\tg *T\n}\nfunc f() T {\n\treturn T{}\n}", 3, ""),
    new LangsitesTestRow("go", "func (t *T) f() int {\n\treturn a\n}", 2, "return-default: return 0"),
    new LangsitesTestRow("go", "func f[K any](a K) string {\n\treturn a\n}", 2, 'return-default: return ""'),
    new LangsitesTestRow("go", "var g = 1\nfunc f() int {\n\treturn a\n}", 1, "outside"),
    new LangsitesTestRow("go", 'import "x"\nfunc f() int {\n\treturn a\n}', 3, "return-default: return 0"),
    new LangsitesTestRow("go", "func f() int {\n\treturn 'a\n}", 2, "line 2: a string that never closes"),
    new LangsitesTestRow(
      "go",
      "func f(a int, b int) int {\n\tx = a[i]*b\n\treturn a\n}",
      2,
      "arithmetic: x = a[i]/b ¦ delete-statement: ",
    ),
  ])
}

const langsitesTestRust = (t: Suite): void => {
  langsitesTestRows(t, [
    new LangsitesTestRow(
      "rust",
      "fn f(a: i32, b: i32) -> i32 {\n    x = a == b && a != b || a < b;\n    a\n}",
      2,
      "relational: x = a != b && a != b || a < b; ¦ logical: x = a == b || a != b || a < b; ¦ relational: x = a == b && a == b || a < b; ¦ logical: x = a == b && a != b && a < b; ¦ relational: x = a == b && a != b || a <= b; ¦ delete-statement: ",
    ),
    new LangsitesTestRow(
      "rust",
      "fn f(a: i32, b: i32) -> i32 {\n    x = a <= b;\n    a\n}",
      2,
      "relational: x = a < b; ¦ delete-statement: ",
    ),
    new LangsitesTestRow(
      "rust",
      "fn f(a: i32, b: i32) -> i32 {\n    x = a > b;\n    a\n}",
      2,
      "relational: x = a >= b; ¦ delete-statement: ",
    ),
    new LangsitesTestRow(
      "rust",
      "fn f(a: i32, b: i32) -> i32 {\n    x = a >= b;\n    a\n}",
      2,
      "relational: x = a > b; ¦ delete-statement: ",
    ),
    new LangsitesTestRow(
      "rust",
      "fn f(a: i32, b: i32) -> i32 {\n    x = a + b - a;\n    a\n}",
      2,
      "arithmetic: x = a - b - a; ¦ arithmetic: x = a + b + a; ¦ delete-statement: ",
    ),
    new LangsitesTestRow(
      "rust",
      "fn f(a: i32, b: i32) -> i32 {\n    x = a * b / a % b;\n    a\n}",
      2,
      "arithmetic: x = a / b / a % b; ¦ arithmetic: x = a * b * a % b; ¦ arithmetic: x = a * b / a * b; ¦ delete-statement: ",
    ),
    new LangsitesTestRow(
      "rust",
      "fn f(a: i32, b: i32) -> i32 {\n    x = a & b | a ^ b;\n    a\n}",
      2,
      "bitwise: x = a | b | a ^ b; ¦ bitwise: x = a & b & a ^ b; ¦ bitwise: x = a & b | a & b; ¦ delete-statement: ",
    ),
    new LangsitesTestRow(
      "rust",
      "fn f(a: i32, b: i32) -> i32 {\n    x = a << b >> a;\n    a\n}",
      2,
      "bitwise: x = a >> b >> a; ¦ bitwise: x = a << b << a; ¦ delete-statement: ",
    ),
    new LangsitesTestRow("rust", "fn f(a: i32, b: i32) -> i32 {\n    x = -a;\n    a\n}", 2, "delete-statement: "),
    new LangsitesTestRow("rust", "fn f(a: i32, b: i32) -> i32 {\n    x = &a;\n    a\n}", 2, "delete-statement: "),
    new LangsitesTestRow("rust", "fn f(a: i32, b: i32) -> i32 {\n    x = *a;\n    a\n}", 2, "delete-statement: "),
    new LangsitesTestRow(
      "rust",
      "fn f(a: i32, b: i32) -> i32 {\n    x = !a;\n    a\n}",
      2,
      "drop-not: x = a; ¦ delete-statement: ",
    ),
    new LangsitesTestRow("rust", "fn f(a: i32, b: i32) -> i32 {\n    x += a;\n    a\n}", 2, "delete-statement: "),
    new LangsitesTestRow(
      "rust",
      "fn f(a: i32, b: i32) -> i32 {\n    x = g(&a, &mut b);\n    a\n}",
      2,
      "delete-statement: ",
    ),
    new LangsitesTestRow("rust", "fn f(a: i32, b: i32) -> i32 {\n    let v: Vec<Vec<i32>> = a;\n    a\n}", 2, ""),
    new LangsitesTestRow("rust", "fn f(a: i32, b: i32) -> i32 {\n    let c = |x| x;\n    a\n}", 2, ""),
    new LangsitesTestRow(
      "rust",
      "fn f(a: i32, b: i32) -> i32 {\n    let c = move |x: &i32| -> i32 { *x };\n    a\n}",
      2,
      "",
    ),
    new LangsitesTestRow("rust", "fn f(a: i32, b: i32) -> i32 {\n    x = a..=b;\n    a\n}", 2, "delete-statement: "),
    new LangsitesTestRow("rust", "fn f(a: i32, b: i32) -> i32 {\n    x = a.0;\n    a\n}", 2, "delete-statement: "),
    new LangsitesTestRow(
      "rust",
      'fn f(a: i32, b: i32) -> i32 {\n    x = "1 + 2"; // 3 + 4\n    a\n}',
      2,
      "delete-statement: // 3 + 4",
    ),
    new LangsitesTestRow(
      "rust",
      'fn f(a: i32, b: i32) -> i32 {\n    x = r#"1 + "2"#;\n    a\n}',
      2,
      "delete-statement: ",
    ),
    new LangsitesTestRow(
      "rust",
      "fn f(a: i32, b: i32) -> i32 {\n    x = b'1' + 1u8 /* 2 */;\n    a\n}",
      2,
      "arithmetic: x = b'1' - 1u8 /* 2 */; ¦ int:+1: x = b'1' + 2u8 /* 2 */; ¦ int:-1: x = b'1' + 0u8 /* 2 */; ¦ delete-statement: ",
    ),
    new LangsitesTestRow(
      "rust",
      "fn f(a: i32, b: i32) -> i32 {\n    x = '\\'' as u8;\n    a\n}",
      2,
      "delete-statement: ",
    ),
    new LangsitesTestRow("rust", "fn f(a: i32, b: i32) -> i32 {\n    x = 1_000;\n    a\n}", 2, "delete-statement: "),
    new LangsitesTestRow("rust", "fn f(a: i32, b: i32) -> i32 {\n    x = 1.5;\n    a\n}", 2, "delete-statement: "),
    new LangsitesTestRow("rust", "fn f(a: i32, b: i32) -> i32 {\n    x = 0xff;\n    a\n}", 2, "delete-statement: "),
    new LangsitesTestRow(
      "rust",
      "fn f(a: i32, b: i32) -> i32 {\n    x = 10usize;\n    a\n}",
      2,
      "int:+1: x = 11usize; ¦ int:-1: x = 9usize; ¦ delete-statement: ",
    ),
    new LangsitesTestRow("rust", "fn f(a: i32, b: i32) -> i32 {\n    x = 1f32;\n    a\n}", 2, "delete-statement: "),
    new LangsitesTestRow("rust", "fn f(a: i32, b: i32) -> i32 {\n    let s: &'static str = a;\n    a\n}", 2, ""),
    new LangsitesTestRow(
      "rust",
      'fn f(a: i32, b: i32) -> i32 {\n    println!("{}", a);\n    a\n}',
      2,
      "delete-statement: ",
    ),
    new LangsitesTestRow("rust", "fn f(a: i32, b: i32) -> i32 {\n    assert!(a);\n    a\n}", 2, "delete-statement: "),
    new LangsitesTestRow(
      "rust",
      "fn f(a: i32, b: i32) -> i32 {\n    if a < b { g(); }\n    a\n}",
      2,
      "if-false: if false { g(); } ¦ relational: if a <= b { g(); }",
    ),
    new LangsitesTestRow(
      "rust",
      "fn f(a: i32, b: i32) -> i32 {\n    if a < b {\n        g();\n    }\n    a\n}",
      2,
      "if-false: if false { ¦ relational: if a <= b {",
    ),
    new LangsitesTestRow(
      "rust",
      "fn f(a: i32, b: i32) -> i32 {\n    while a {\n        g();\n    }\n    a\n}",
      2,
      "while-false: while false {",
    ),
    new LangsitesTestRow(
      "rust",
      "fn f(a: i32, b: i32) -> i32 {\n    if a &&\n        b {\n        g();\n    }\n    a\n}",
      2,
      "if-false: if false && a && ¦ logical: if a ||",
    ),
    new LangsitesTestRow("rust", "fn f(a: i32, b: i32) -> i32 {\n    if false {\n        g();\n    }\n    a\n}", 2, ""),
    new LangsitesTestRow(
      "rust",
      "fn f(a: i32, b: i32) -> i32 {\n    if let Some(x) = a {\n        g();\n    }\n    a\n}",
      2,
      "if-false: if let (Some(x), true) = (a, false) {",
    ),
    new LangsitesTestRow(
      "rust",
      "fn f(a: i32, b: i32) -> i32 {\n    while let Some(x) = a.pop() {\n        g();\n    }\n    a\n}",
      2,
      "while-false: while let (Some(x), true) = (a.pop(), false) {",
    ),
    new LangsitesTestRow(
      "rust",
      "fn f(a: i32, b: i32) -> i32 {\n    if let Some(x) = a && b {\n        g();\n    }\n    a\n}",
      2,
      "if-false: if false && let Some(x) = a && b { ¦ logical: if let Some(x) = a || b {",
    ),
    new LangsitesTestRow(
      "rust",
      "fn f(a: i32, b: i32) -> i32 {\n    if let Some(x) =\n        a {\n        g();\n    }\n    a\n}",
      2,
      "undecided",
    ),
    new LangsitesTestRow(
      "rust",
      "fn f(a: i32, b: i32) -> i32 {\n    if unsafe { a } {\n        g();\n    }\n    a\n}",
      2,
      "if-false: if false {",
    ),
    new LangsitesTestRow(
      "rust",
      "fn f(a: i32, b: i32) -> i32 {\n    for i in 0..a {\n        g();\n    }\n    a\n}",
      2,
      "int:+1: for i in 1..a { ¦ int:-1: for i in -1..a {",
    ),
    new LangsitesTestRow("rust", "fn f(a: i32, b: i32) -> i32 {\n    loop {\n        g();\n    }\n    a\n}", 2, ""),
    new LangsitesTestRow("rust", "fn f(a: i32, b: i32) -> i32 {\n    g(a);\n    a\n}", 2, "delete-statement: "),
    new LangsitesTestRow("rust", "fn f(a: i32, b: i32) -> i32 {\n    x = a;\n    a\n}", 2, "delete-statement: "),
    new LangsitesTestRow("rust", "fn f(a: i32, b: i32) -> i32 {\n    let x = a;\n    a\n}", 2, ""),
    new LangsitesTestRow(
      "rust",
      "fn f(a: i32, b: i32) -> i32 {\n    return a;\n    a\n}",
      2,
      "return-default: return Default::default();",
    ),
    new LangsitesTestRow(
      "rust",
      "fn f(a: i32, b: i32) -> i32 {\n    return Ok(a);\n    a\n}",
      2,
      "return-default: return Ok(Default::default());",
    ),
    new LangsitesTestRow(
      "rust",
      "fn f(a: i32, b: i32) -> i32 {\n    return Err(a);\n    a\n}",
      2,
      "return-default: return Ok(Default::default());",
    ),
    new LangsitesTestRow(
      "rust",
      "fn f(a: i32, b: i32) -> i32 {\n    return Ok(a) + b;\n    a\n}",
      2,
      "arithmetic: return Ok(a) - b; ¦ return-default: return Default::default();",
    ),
    new LangsitesTestRow(
      "rust",
      "fn f(a: i32, b: i32) -> i32 {\n    return 0;\n    a\n}",
      2,
      "int:+1: return 1; ¦ int:-1: return -1;",
    ),
    new LangsitesTestRow("rust", "fn f(a: i32, b: i32) -> i32 {\n    return Ok(());\n    a\n}", 2, ""),
    new LangsitesTestRow("rust", "fn f(a: i32, b: i32) -> i32 {\n    return;\n    a\n}", 2, "delete-statement: "),
    new LangsitesTestRow("rust", "fn f(a: i32, b: i32) -> i32 {\n    break;\n    a\n}", 2, "delete-statement: "),
    new LangsitesTestRow(
      "rust",
      "fn f(a: i32, b: i32) -> i32 {\n    x = X { a: b };\n    a\n}",
      2,
      "delete-statement: ",
    ),
    new LangsitesTestRow("rust", "fn f(a: i32, b: i32) -> i32 {\n    g(\n        a,\n    );\n    a\n}", 2, ""),
    new LangsitesTestRow("rust", "fn f(a: i32, b: i32) -> i32 {\n    a?;\n    a\n}", 2, "delete-statement: "),
    new LangsitesTestRow("rust", "fn f(a: i32, b: i32) -> i32 {\n    *x = a;\n    a\n}", 2, "delete-statement: "),
    new LangsitesTestRow("rust", "fn f(a: i32, b: i32) -> i32 {\n    #[allow(x = 1)]\n    a\n}", 2, ""),
    new LangsitesTestRow("rust", "fn f(a: i32, b: i32) -> i32 {\n    unsafe { g(a) };\n    a\n}", 2, ""),
    new LangsitesTestRow(
      "rust",
      "fn f(a: i32, b: i32) -> i32 {\n    match a { b => 1, _ => 2 };\n    a\n}",
      2,
      "int:+1: match a { b => 2, _ => 2 }; ¦ int:-1: match a { b => 0, _ => 2 }; ¦ int:+1: match a { b => 1, _ => 3 }; ¦ int:-1: match a { b => 1, _ => 1 };",
    ),
    new LangsitesTestRow(
      "rust",
      "fn f(a: i32, b: i32) -> i32 {\n    macro_rules! m { () => { 1 } }\n    a\n}",
      2,
      "int:+1: macro_rules! m { () => { 2 } } ¦ int:-1: macro_rules! m { () => { 0 } }",
    ),
    new LangsitesTestRow(
      "rust",
      "fn f(a: i32, b: i32) -> i32 {\n    match a {\n        x if x > b => g(),\n        _ => {\n            g();\n        }\n    }\n    a\n}",
      3,
      "if-false: x if false => g(), ¦ relational: x if x >= b => g(),",
    ),
    new LangsitesTestRow(
      "rust",
      "fn f(a: i32, b: i32) -> i32 {\n    match a {\n        x if x > b => g(),\n        _ => {\n            g();\n        }\n    }\n    a\n}",
      4,
      "",
    ),
    new LangsitesTestRow(
      "rust",
      "fn f(a: i32, b: i32) -> i32 {\n    match a {\n        x if x > b => g(),\n        _ => {\n            g();\n        }\n    }\n    a\n}",
      5,
      "delete-statement: ",
    ),
    new LangsitesTestRow(
      "rust",
      "fn f(a: i32, b: i32) -> i32 {\n    x = X {\n        a: b,\n        c\n    };\n    a\n}",
      4,
      "",
    ),
    new LangsitesTestRow("rust", "fn f(a: i32, b: i32) -> i32 {\n    a\n        .b()\n        .c();\n    a\n}", 3, ""),
    new LangsitesTestRow("rust", "fn f(a: i32, b: i32) -> i32 {\n    a\n        + b;\n    a\n}", 3, "arithmetic: - b;"),
    new LangsitesTestRow(
      "rust",
      "fn f(a: i32, b: i32) -> i32 {\n    if a {\n        b\n    } else {\n        a\n    }\n    a\n}",
      3,
      "return-default: Default::default()",
    ),
    new LangsitesTestRow(
      "rust",
      "fn f(a: i32, b: i32) -> i32 {\n    let y = {\n        a\n    };\n    a\n}",
      3,
      "return-default: Default::default()",
    ),
    new LangsitesTestRow(
      "rust",
      "fn f(a: i32, b: i32) -> i32 {\n    for i in a {\n        g();\n    }\n    a\n}",
      3,
      "delete-statement: ",
    ),
    new LangsitesTestRow(
      "rust",
      "fn f(a: i32, b: i32) -> i32 {\n    g();\n    a\n}",
      3,
      "return-default: Default::default()",
    ),
    new LangsitesTestRow(
      "rust",
      "fn f(a: i32, b: i32) -> i32 {\n    if a && let Some(x) = b {\n        g();\n    }\n    a\n}",
      2,
      "if-false: if false && a && let Some(x) = b { ¦ logical: if a || let Some(x) = b {",
    ),
    new LangsitesTestRow(
      "rust",
      "fn f() -> i32 {\n    a + 1\n}",
      2,
      "arithmetic: a - 1 ¦ int:+1: a + 2 ¦ int:-1: a + 0 ¦ return-default: Default::default()",
    ),
    new LangsitesTestRow("rust", "fn f() -> R {\n    Ok(a)\n}", 2, "return-default: Ok(Default::default())"),
    new LangsitesTestRow("rust", "fn f() -> R {\n    vec![]\n}", 2, ""),
    new LangsitesTestRow("rust", "fn f() {\n    unreachable!()\n}", 2, ""),
    new LangsitesTestRow(
      "rust",
      "impl X for f {\n    fn g() -> i32 {\n        a\n    }\n}",
      3,
      "return-default: Default::default()",
    ),
    new LangsitesTestRow("rust", "struct f {\n    x: i32\n}", 2, ""),
    new LangsitesTestRow("rust", "enum f {\n    A = 1,\n    B\n}", 2, "int:+1: A = 2, ¦ int:-1: A = 0,"),
    new LangsitesTestRow("rust", "trait f {\n    fn g();\n}", 2, ""),
    new LangsitesTestRow(
      "rust",
      "fn f() -> i32 { a }\n#[cfg(test)]\nmod tests {\n    fn g() { g(1); }\n}",
      4,
      "outside",
    ),
    new LangsitesTestRow("rust", "#[repr(align(8))]\nfn f() {}", 1, ""),
    new LangsitesTestRow("rust", "fn f() { '", 1, "line 1: a string that never closes"),
  ])
}

export const main = (): i32 => {
  const t = new Suite("spec/pr langsites")
  langsitesTestPython(t)
  langsitesTestGo(t)
  langsitesTestRust(t)
  return t.done()
}
