/**
 * The mutants found in a Rust module: one small module a row,
 * and the changed line each mutant leaves. A row's neighbours are the look-
 * alikes no mutant may touch.
 */

import { Suite } from "nish/testing"
import { splitLines, trim } from "nish/text"
import { GitdiffFile } from "../../../src/spec/pr/gitdiff"
import { langsitesOf } from "../../../src/spec/pr/langsites"

/** A module, the line changed in it, and `op: what the line becomes` for each mutant. */
class LangsitesTestRow {
  text: string
  line: i32
  want: string

  constructor(text: string, line: i32, want: string) {
    this.text = text
    this.line = line
    this.want = want
  }
}

/** The mutants of line `line`, or the error; a line that decides with none ends in `undecided`. */
const langsitesTestShow = (text: string, line: i32): string => {
  const changed = new GitdiffFile("m")
  changed.ranges = [line, line]
  const r = langsitesOf(text, changed, ["f"])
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
    t.eqStr(`rust ${name}`, langsitesTestShow(row.text, row.line), row.want)
  }
}

const langsitesTestRust = (t: Suite): void => {
  langsitesTestRows(t, [
    new LangsitesTestRow(
      "fn f(a: i32, b: i32) -> i32 {\n    x = a == b && a != b || a < b;\n    a\n}",
      2,
      "relational: x = a != b && a != b || a < b; ¦ logical: x = a == b || a != b || a < b; ¦ relational: x = a == b && a == b || a < b; ¦ logical: x = a == b && a != b && a < b; ¦ relational: x = a == b && a != b || a <= b; ¦ delete-statement: ",
    ),
    new LangsitesTestRow(
      "fn f(a: i32, b: i32) -> i32 {\n    x = a <= b;\n    a\n}",
      2,
      "relational: x = a < b; ¦ delete-statement: ",
    ),
    new LangsitesTestRow(
      "fn f(a: i32, b: i32) -> i32 {\n    x = a > b;\n    a\n}",
      2,
      "relational: x = a >= b; ¦ delete-statement: ",
    ),
    new LangsitesTestRow(
      "fn f(a: i32, b: i32) -> i32 {\n    x = a >= b;\n    a\n}",
      2,
      "relational: x = a > b; ¦ delete-statement: ",
    ),
    new LangsitesTestRow(
      "fn f(a: i32, b: i32) -> i32 {\n    x = a + b - a;\n    a\n}",
      2,
      "arithmetic: x = a - b - a; ¦ arithmetic: x = a + b + a; ¦ delete-statement: ",
    ),
    new LangsitesTestRow(
      "fn f(a: i32, b: i32) -> i32 {\n    x = a * b / a % b;\n    a\n}",
      2,
      "arithmetic: x = a / b / a % b; ¦ arithmetic: x = a * b * a % b; ¦ arithmetic: x = a * b / a * b; ¦ delete-statement: ",
    ),
    new LangsitesTestRow(
      "fn f(a: i32, b: i32) -> i32 {\n    x = a & b | a ^ b;\n    a\n}",
      2,
      "bitwise: x = a | b | a ^ b; ¦ bitwise: x = a & b & a ^ b; ¦ bitwise: x = a & b | a & b; ¦ delete-statement: ",
    ),
    new LangsitesTestRow(
      "fn f(a: i32, b: i32) -> i32 {\n    x = a << b >> a;\n    a\n}",
      2,
      "bitwise: x = a >> b >> a; ¦ bitwise: x = a << b << a; ¦ delete-statement: ",
    ),
    new LangsitesTestRow("fn f(a: i32, b: i32) -> i32 {\n    x = -a;\n    a\n}", 2, "delete-statement: "),
    new LangsitesTestRow("fn f(a: i32, b: i32) -> i32 {\n    x = &a;\n    a\n}", 2, "delete-statement: "),
    new LangsitesTestRow("fn f(a: i32, b: i32) -> i32 {\n    x = *a;\n    a\n}", 2, "delete-statement: "),
    new LangsitesTestRow(
      "fn f(a: i32, b: i32) -> i32 {\n    x = !a;\n    a\n}",
      2,
      "drop-not: x = a; ¦ delete-statement: ",
    ),
    new LangsitesTestRow("fn f(a: i32, b: i32) -> i32 {\n    x += a;\n    a\n}", 2, "delete-statement: "),
    new LangsitesTestRow("fn f(a: i32, b: i32) -> i32 {\n    x = g(&a, &mut b);\n    a\n}", 2, "delete-statement: "),
    new LangsitesTestRow("fn f(a: i32, b: i32) -> i32 {\n    let v: Vec<Vec<i32>> = a;\n    a\n}", 2, ""),
    new LangsitesTestRow("fn f(a: i32, b: i32) -> i32 {\n    let c = |x| x;\n    a\n}", 2, ""),
    new LangsitesTestRow("fn f(a: i32, b: i32) -> i32 {\n    let c = move |x: &i32| -> i32 { *x };\n    a\n}", 2, ""),
    new LangsitesTestRow("fn f(a: i32, b: i32) -> i32 {\n    x = a..=b;\n    a\n}", 2, "delete-statement: "),
    new LangsitesTestRow("fn f(a: i32, b: i32) -> i32 {\n    x = a.0;\n    a\n}", 2, "delete-statement: "),
    new LangsitesTestRow(
      'fn f(a: i32, b: i32) -> i32 {\n    x = "1 + 2"; // 3 + 4\n    a\n}',
      2,
      "delete-statement: // 3 + 4",
    ),
    new LangsitesTestRow('fn f(a: i32, b: i32) -> i32 {\n    x = r#"1 + "2"#;\n    a\n}', 2, "delete-statement: "),
    new LangsitesTestRow(
      "fn f(a: i32, b: i32) -> i32 {\n    x = b'1' + 1u8 /* 2 */;\n    a\n}",
      2,
      "arithmetic: x = b'1' - 1u8 /* 2 */; ¦ int:+1: x = b'1' + 2u8 /* 2 */; ¦ int:-1: x = b'1' + 0u8 /* 2 */; ¦ delete-statement: ",
    ),
    new LangsitesTestRow("fn f(a: i32, b: i32) -> i32 {\n    x = '\\'' as u8;\n    a\n}", 2, "delete-statement: "),
    new LangsitesTestRow("fn f(a: i32, b: i32) -> i32 {\n    x = 1_000;\n    a\n}", 2, "delete-statement: "),
    new LangsitesTestRow("fn f(a: i32, b: i32) -> i32 {\n    x = 1.5;\n    a\n}", 2, "delete-statement: "),
    new LangsitesTestRow("fn f(a: i32, b: i32) -> i32 {\n    x = 0xff;\n    a\n}", 2, "delete-statement: "),
    new LangsitesTestRow(
      "fn f(a: i32, b: i32) -> i32 {\n    x = 10usize;\n    a\n}",
      2,
      "int:+1: x = 11usize; ¦ int:-1: x = 9usize; ¦ delete-statement: ",
    ),
    new LangsitesTestRow("fn f(a: i32, b: i32) -> i32 {\n    x = 1f32;\n    a\n}", 2, "delete-statement: "),
    new LangsitesTestRow("fn f(a: i32, b: i32) -> i32 {\n    let s: &'static str = a;\n    a\n}", 2, ""),
    new LangsitesTestRow('fn f(a: i32, b: i32) -> i32 {\n    println!("{}", a);\n    a\n}', 2, "delete-statement: "),
    new LangsitesTestRow("fn f(a: i32, b: i32) -> i32 {\n    assert!(a);\n    a\n}", 2, "delete-statement: "),
    new LangsitesTestRow(
      "fn f(a: i32, b: i32) -> i32 {\n    if a < b { g(); }\n    a\n}",
      2,
      "if-false: if false { g(); } ¦ relational: if a <= b { g(); }",
    ),
    new LangsitesTestRow(
      "fn f(a: i32, b: i32) -> i32 {\n    if a < b {\n        g();\n    }\n    a\n}",
      2,
      "if-false: if false { ¦ relational: if a <= b {",
    ),
    new LangsitesTestRow(
      "fn f(a: i32, b: i32) -> i32 {\n    while a {\n        g();\n    }\n    a\n}",
      2,
      "while-false: while false {",
    ),
    new LangsitesTestRow(
      "fn f(a: i32, b: i32) -> i32 {\n    if a &&\n        b {\n        g();\n    }\n    a\n}",
      2,
      "if-false: if false && a && ¦ logical: if a ||",
    ),
    new LangsitesTestRow("fn f(a: i32, b: i32) -> i32 {\n    if false {\n        g();\n    }\n    a\n}", 2, ""),
    new LangsitesTestRow(
      "fn f(a: i32, b: i32) -> i32 {\n    if let Some(x) = a {\n        g();\n    }\n    a\n}",
      2,
      "if-false: if let (Some(x), true) = (a, false) {",
    ),
    new LangsitesTestRow(
      "fn f(a: i32, b: i32) -> i32 {\n    while let Some(x) = a.pop() {\n        g();\n    }\n    a\n}",
      2,
      "while-false: while let (Some(x), true) = (a.pop(), false) {",
    ),
    new LangsitesTestRow(
      "fn f(a: i32, b: i32) -> i32 {\n    if let Some(x) = a && b {\n        g();\n    }\n    a\n}",
      2,
      "if-false: if false && let Some(x) = a && b { ¦ logical: if let Some(x) = a || b {",
    ),
    new LangsitesTestRow(
      "fn f(a: i32, b: i32) -> i32 {\n    if let Some(x) =\n        a {\n        g();\n    }\n    a\n}",
      2,
      "undecided",
    ),
    new LangsitesTestRow(
      "fn f(a: i32, b: i32) -> i32 {\n    if unsafe { a } {\n        g();\n    }\n    a\n}",
      2,
      "if-false: if false {",
    ),
    new LangsitesTestRow(
      "fn f(a: i32, b: i32) -> i32 {\n    for i in 0..a {\n        g();\n    }\n    a\n}",
      2,
      "int:+1: for i in 1..a { ¦ int:-1: for i in -1..a {",
    ),
    new LangsitesTestRow("fn f(a: i32, b: i32) -> i32 {\n    loop {\n        g();\n    }\n    a\n}", 2, ""),
    new LangsitesTestRow("fn f(a: i32, b: i32) -> i32 {\n    g(a);\n    a\n}", 2, "delete-statement: "),
    new LangsitesTestRow("fn f(a: i32, b: i32) -> i32 {\n    x = a;\n    a\n}", 2, "delete-statement: "),
    new LangsitesTestRow("fn f(a: i32, b: i32) -> i32 {\n    let x = a;\n    a\n}", 2, ""),
    new LangsitesTestRow(
      "fn f(a: i32, b: i32) -> i32 {\n    return a;\n    a\n}",
      2,
      "return-default: return Default::default();",
    ),
    new LangsitesTestRow(
      "fn f(a: i32, b: i32) -> i32 {\n    return Ok(a);\n    a\n}",
      2,
      "return-default: return Ok(Default::default());",
    ),
    new LangsitesTestRow(
      "fn f(a: i32, b: i32) -> i32 {\n    return Err(a);\n    a\n}",
      2,
      "return-default: return Ok(Default::default());",
    ),
    new LangsitesTestRow(
      "fn f(a: i32, b: i32) -> i32 {\n    return Ok(a) + b;\n    a\n}",
      2,
      "arithmetic: return Ok(a) - b; ¦ return-default: return Default::default();",
    ),
    new LangsitesTestRow(
      "fn f(a: i32, b: i32) -> i32 {\n    return 0;\n    a\n}",
      2,
      "int:+1: return 1; ¦ int:-1: return -1;",
    ),
    new LangsitesTestRow("fn f(a: i32, b: i32) -> i32 {\n    return Ok(());\n    a\n}", 2, ""),
    new LangsitesTestRow("fn f(a: i32, b: i32) -> i32 {\n    return Ok(Default::default());\n    a\n}", 2, ""),
    new LangsitesTestRow("fn f(a: i32, b: i32) -> i32 {\n    x = 007;\n    a\n}", 2, "delete-statement: "),
    new LangsitesTestRow(
      "fn f(a: i32, b: i32) -> i32 {\n    x = 7;\n    a\n}",
      2,
      "int:+1: x = 8; ¦ int:-1: x = 6; ¦ delete-statement: ",
    ),
    new LangsitesTestRow("fn f(a: i32, b: i32) -> i32 {\n    return;\n    a\n}", 2, "delete-statement: "),
    new LangsitesTestRow("fn f(a: i32, b: i32) -> i32 {\n    break;\n    a\n}", 2, "delete-statement: "),
    new LangsitesTestRow("fn f(a: i32, b: i32) -> i32 {\n    x = X { a: b };\n    a\n}", 2, "delete-statement: "),
    new LangsitesTestRow("fn f(a: i32, b: i32) -> i32 {\n    g(\n        a,\n    );\n    a\n}", 2, ""),
    new LangsitesTestRow("fn f(a: i32, b: i32) -> i32 {\n    a?;\n    a\n}", 2, "delete-statement: "),
    new LangsitesTestRow("fn f(a: i32, b: i32) -> i32 {\n    *x = a;\n    a\n}", 2, "delete-statement: "),
    new LangsitesTestRow("fn f(a: i32, b: i32) -> i32 {\n    #[allow(x = 1)]\n    a\n}", 2, ""),
    new LangsitesTestRow("fn f(a: i32, b: i32) -> i32 {\n    unsafe { g(a) };\n    a\n}", 2, ""),
    new LangsitesTestRow(
      "fn f(a: i32, b: i32) -> i32 {\n    match a { b => 1, _ => 2 };\n    a\n}",
      2,
      "int:+1: match a { b => 2, _ => 2 }; ¦ int:-1: match a { b => 0, _ => 2 }; ¦ int:+1: match a { b => 1, _ => 3 }; ¦ int:-1: match a { b => 1, _ => 1 };",
    ),
    new LangsitesTestRow(
      "fn f(a: i32, b: i32) -> i32 {\n    macro_rules! m { () => { 1 } }\n    a\n}",
      2,
      "int:+1: macro_rules! m { () => { 2 } } ¦ int:-1: macro_rules! m { () => { 0 } }",
    ),
    new LangsitesTestRow(
      "fn f(a: i32, b: i32) -> i32 {\n    match a {\n        x if x > b => g(),\n        _ => {\n            g();\n        }\n    }\n    a\n}",
      3,
      "if-false: x if false => g(), ¦ relational: x if x >= b => g(),",
    ),
    new LangsitesTestRow(
      "fn f(a: i32, b: i32) -> i32 {\n    match a {\n        x if x > b => g(),\n        _ => {\n            g();\n        }\n    }\n    a\n}",
      4,
      "",
    ),
    new LangsitesTestRow(
      "fn f(a: i32, b: i32) -> i32 {\n    match a {\n        x if x > b => g(),\n        _ => {\n            g();\n        }\n    }\n    a\n}",
      5,
      "delete-statement: ",
    ),
    new LangsitesTestRow(
      "fn f(a: i32, b: i32) -> i32 {\n    x = X {\n        a: b,\n        c\n    };\n    a\n}",
      4,
      "",
    ),
    new LangsitesTestRow("fn f(a: i32, b: i32) -> i32 {\n    a\n        .b()\n        .c();\n    a\n}", 3, ""),
    new LangsitesTestRow("fn f(a: i32, b: i32) -> i32 {\n    a\n        + b;\n    a\n}", 3, "arithmetic: - b;"),
    new LangsitesTestRow(
      "fn f(a: i32, b: i32) -> i32 {\n    if a {\n        b\n    } else {\n        a\n    }\n    a\n}",
      3,
      "return-default: Default::default()",
    ),
    new LangsitesTestRow(
      "fn f(a: i32, b: i32) -> i32 {\n    let y = {\n        a\n    };\n    a\n}",
      3,
      "return-default: Default::default()",
    ),
    new LangsitesTestRow(
      "fn f(a: i32, b: i32) -> i32 {\n    for i in a {\n        g();\n    }\n    a\n}",
      3,
      "delete-statement: ",
    ),
    new LangsitesTestRow("fn f(a: i32, b: i32) -> i32 {\n    g();\n    a\n}", 3, "return-default: Default::default()"),
    new LangsitesTestRow(
      "fn f(a: i32, b: i32) -> i32 {\n    if a && let Some(x) = b {\n        g();\n    }\n    a\n}",
      2,
      "if-false: if false && a && let Some(x) = b { ¦ logical: if a || let Some(x) = b {",
    ),
    new LangsitesTestRow(
      "fn f() -> i32 {\n    a + 1\n}",
      2,
      "arithmetic: a - 1 ¦ int:+1: a + 2 ¦ int:-1: a + 0 ¦ return-default: Default::default()",
    ),
    new LangsitesTestRow("fn f() -> R {\n    Ok(a)\n}", 2, "return-default: Ok(Default::default())"),
    new LangsitesTestRow("fn f() -> R {\n    vec![]\n}", 2, ""),
    new LangsitesTestRow("fn f() {\n    unreachable!()\n}", 2, ""),
    new LangsitesTestRow(
      "impl X for f {\n    fn g() -> i32 {\n        a\n    }\n}",
      3,
      "return-default: Default::default()",
    ),
    new LangsitesTestRow("struct f {\n    x: i32\n}", 2, ""),
    new LangsitesTestRow("enum f {\n    A = 1,\n    B\n}", 2, "int:+1: A = 2, ¦ int:-1: A = 0,"),
    new LangsitesTestRow("trait f {\n    fn g();\n}", 2, ""),
    new LangsitesTestRow("fn f() -> i32 { a }\n#[cfg(test)]\nmod tests {\n    fn g() { g(1); }\n}", 4, "outside"),
    new LangsitesTestRow("#[repr(align(8))]\nfn f() {}", 1, ""),
    new LangsitesTestRow("fn f() { '", 1, "line 1: a string that never closes"),
  ])
}

export const main = (): i32 => {
  const t = new Suite("spec/pr langsites")
  langsitesTestRust(t)
  return t.done()
}
