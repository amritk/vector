/**
 * How the mutate gate splits a Python, Go or Rust module into declarations,
 * and which of them the contract's functions reach.
 */

import { Suite } from "nish/testing"
import { langlexAt, langlexTokens } from "../../../src/spec/pr/langlex"
import {
  langscopeAny,
  langscopeGoEnds,
  langscopeGoReceiver,
  langscopePast,
  langscopePythonTargets,
  langscopeReach,
  langscopeRustAttributes,
  langscopeRustItem,
  langscopeSplit,
} from "../../../src/spec/pr/langscope"
import { LexToken } from "../../../src/spec/pr/lex"
import { ScopeDecl, scopeLastLine } from "../../../src/spec/pr/scope"

/** One module and its split: `names first-last` each, `+` reached, `!` excluded. */
class LangscopeTestRow {
  lang: string
  text: string
  want: string

  constructor(lang: string, text: string, want: string) {
    this.lang = lang
    this.text = text
    this.want = want
  }
}

/** The split of `text` as the function `f` reaches it, on one line. */
const langscopeTestShow = (lang: string, text: string): string => {
  const s = langscopeReach(lang, text, ["f"])
  if (s.whole !== "") {
    return s.whole
  }
  const out: string[] = []
  for (const d of s.decls) {
    const mark = d.excluded ? "!" : d.reached ? "+" : ""
    out.push(`${mark}${d.names.join(",")} ${d.first}-${d.last}`)
  }
  return out.join("; ")
}

const langscopeTestRows = (t: Suite, rows: LangscopeTestRow[]): void => {
  for (const r of rows) {
    t.eqStr(`${r.lang}: ${r.text}`, langscopeTestShow(r.lang, r.text), r.want)
  }
}

const langscopeTestPython = (t: Suite): void => {
  const p = "python"
  const f = "def f():\n  return a"
  langscopeTestRows(t, [
    new LangscopeTestRow(p, `a = 1\nb = 2\n${f}`, "+a 1-1; b 2-2; +f 3-4"),
    new LangscopeTestRow(p, `import a\nfrom b import c\n${f}`, "+f 3-4"),
    new LangscopeTestRow(p, `a = b = 1\n${f}`, "+a,b 1-1; +f 2-3"),
    new LangscopeTestRow(p, `a, c = 1, 2\n(d, e) = 3, 4\n${f}`, "+a,c 1-1; d,e 2-2; +f 3-4"),
    new LangscopeTestRow(p, `a: int = 1\nb: int = 1\nb += 1\n${f}`, "+a 1-1; b 2-2; b 3-3; +f 4-5"),
    new LangscopeTestRow(p, `x.a = 1\nx[0] = 1\nprint(1)\n${f}`, "+ 1-1; + 2-2; + 3-3; +f 4-5"),
    new LangscopeTestRow(p, `a = 1; b = 2\n${f}`, "+a 1-1; b 1-1; +f 2-3"),
    new LangscopeTestRow(p, `a = [\n1,\n]\n${f}`, "+a 1-3; +f 4-5"),
    new LangscopeTestRow(p, `@g\n@h(1)\ndef f():\n  a = 1; b = 2\ndef k(): return 1`, "+f 1-4; k 5-5"),
    new LangscopeTestRow(p, `async def f():\n  pass\nclass C:\n  x = 1\ntype T = int`, "+f 1-2; C 3-4; T 5-5"),
    new LangscopeTestRow(p, `if x:\n  a = 1\nelse:\n  a = 2\n${f}`, "+ 1-4; +f 5-6"),
    new LangscopeTestRow(p, `try:\n  a = 1\nexcept E:\n  a = 2\nfinally:\n  b\n${f}`, "+ 1-6; +f 7-8"),
    new LangscopeTestRow(p, `${f}\nif __name__ == "__main__":\n  f()\n`, "+f 1-2; ! 3-4"),
    new LangscopeTestRow(p, `${f}\nif __name__ == "__main__":\n  f()\nelse:\n  g()\n`, "+f 1-2; + 3-6"),
    new LangscopeTestRow(p, `${f}\nif __name__ == "main":\n  f()\n`, "+f 1-2; + 3-4"),
    new LangscopeTestRow(p, `def f(x):\n  return f"{b}"\nb = 1\na = "b c"\nc = 1`, "+f 1-2; +b 3-3; a 4-4; c 5-5"),
    new LangscopeTestRow(p, '"""doc\nf\n"""\ndef f():\n  pass', "+ 1-3; +f 4-5"),
    new LangscopeTestRow(p, "a = 1", "the contract's function f is not a top-level declaration of the module"),
    new LangscopeTestRow(p, "a = (", "the module cannot be lexed: line 1: a `(` that never closes"),
  ])
}

const langscopeTestGo = (t: Suite): void => {
  const g = "go"
  const f = "func f() int {\n\treturn a\n}"
  langscopeTestRows(t, [
    new LangscopeTestRow(g, `package p\nimport "x"\nconst a = 1\nvar b = 2\n${f}`, "+a 3-3; b 4-4; +f 5-7"),
    new LangscopeTestRow(g, `var (\n\ta = 1\n\tb, c = 2,\n\t\t3\n)\n${f}`, "+a 2-2; b,c 3-4; +f 6-8"),
    new LangscopeTestRow(g, `var (a = 1; b = 2)\n${f}`, "+a 1-1; b 1-1; +f 2-4"),
    new LangscopeTestRow(g, `const (\n\tb = iota\n\ta\n)\n${f}`, "+b,a 1-4; +f 5-7"),
    new LangscopeTestRow(g, `const (\n\tb = 1\n\ta\n)\n${f}`, "+b,a 1-4; +f 5-7"),
    new LangscopeTestRow(g, `const (\n\tb = 1\n\ta = 2\n)\n${f}`, "b 2-2; +a 3-3; +f 5-7"),
    new LangscopeTestRow(
      g,
      `type a struct {\n\tx int\n}\nfunc (r *a) m() {}\nfunc (b) n() {}\n${f}`,
      "+a 1-3; +a,m 4-4; b,n 5-5; +f 6-8",
    ),
    new LangscopeTestRow(g, `func init() {\n}\nfunc _() {}\nvar _ = 1\n${f}`, "+ 1-2; +_ 3-3; + 4-4; +f 5-7"),
    new LangscopeTestRow(g, `var a =\n\tfunc() int { return 1 }\nvar b func() int\n${f}`, "+a 1-2; b 3-3; +f 4-6"),
    new LangscopeTestRow(g, "func f() {\n\tvar a = 1\n}\nvar a = 1", "+f 1-3; +a 4-4"),
    new LangscopeTestRow(g, "x := 1\nfunc f() {}", "line 1: not a Go declaration"),
  ])
}

const langscopeTestRust = (t: Suite): void => {
  const r = "rust"
  const f = "pub fn f() -> i32 {\n  a\n}"
  langscopeTestRows(t, [
    new LangscopeTestRow(r, `const a: i32 = 1;\nstatic mut b: [u8; 2] = [1, 2];\n${f}`, "+a 1-1; b 2-2; +f 3-5"),
    new LangscopeTestRow(r, `#![allow(x)]\n#[inline]\npub(crate) const fn a() -> i32 {\n1 }\n${f}`, "+a 2-4; +f 5-7"),
    new LangscopeTestRow(r, `pub unsafe extern "C" fn a() {}\nunsafe fn b() {}\n${f}`, "+a 1-1; b 2-2; +f 3-5"),
    new LangscopeTestRow(
      r,
      `struct a { x: i32 }\nstruct b(i32);\nenum c { D }\ntype e = i32;\n${f}`,
      "+a 1-1; b 2-2; c 3-3; e 4-4; +f 5-7",
    ),
    new LangscopeTestRow(
      r,
      `impl X for a {\n  fn g() {}\n}\nimpl b { fn h() {} }\ntrait c { fn a(); }\n${f}`,
      "+X,a,g 1-3; b,h 4-4; +c,a 5-5; +f 6-8",
    ),
    new LangscopeTestRow(
      r,
      `const _: () = assert!(true);\nfoo! { x }\nmacro_rules! a { () => {} }\nmacro_rules! b { () => {} }\n${f}`,
      "+ 1-1; + 2-2; +a 3-3; b 4-4; +f 5-7",
    ),
    new LangscopeTestRow(
      r,
      `use x::{a, b};\nuse y::c;\nuse z::*;\nmod a;\nmod d { fn e() {} }\n${f}`,
      "+x,a,b 1-1; y,c 2-2; + 3-3; +a 4-4; d 5-5; +f 6-8",
    ),
    new LangscopeTestRow(
      r,
      `const a: X<{ 1 }> = X {};\nfn g() -> [u8; { 2 }] { [0, 0] }\n${f}`,
      "+a 1-1; g 2-2; +f 3-5",
    ),
    new LangscopeTestRow(
      r,
      `${f}\n#[cfg(test)]\nmod tests {\n  fn a() {}\n}\nconst b: i32 = 1;`,
      "!tests 4-7; +f 1-3; b 8-8",
    ),
    new LangscopeTestRow(
      r,
      `${f}\n#[test]\nfn t() {}\n#[tokio::test]\nasync fn u() {}\n#[bench]\nfn v() {}`,
      "!t 4-5; !u 6-7; !v 8-9; +f 1-3",
    ),
    new LangscopeTestRow(
      r,
      `${f}\n#[cfg(all(test, unix))]\nuse x::y;\n#[cfg(not(test))]\nfn g() {}\n#[cfg_attr(test, x)]\nfn h() {}`,
      "!x,y 4-5; +f 1-3; g 6-7; h 8-9",
    ),
    new LangscopeTestRow(r, `fn f() {\n  #[cfg(test)]\n  let x = 1;\n  g()\n}`, "! 2-3; +f 1-5"),
    new LangscopeTestRow(r, `struct f {\n  #[cfg(test)]\n  x: i32,\n  y: i32\n}`, "! 2-3; +f 1-5"),
    new LangscopeTestRow(r, `fn f() {}\nmod m {\n  #![cfg(test)]\n  fn g() {}\n}`, "! 3-4; +f 1-1; m 2-5"),
    new LangscopeTestRow(
      r,
      `const N: i32 = 1;\nconst M: i32 = 2;\nfn f() { println!("{N}"); }`,
      "+ 1-1; M 2-2; +f 3-3",
    ),
    new LangscopeTestRow(r, `fn g<'f>(x: &'f str) {}\nfn f() {}`, "g 1-1; +f 2-2"),
  ])
}

/** The tokens of `text`; none when it does not lex. */
const langscopeTestTokens = (lang: string, text: string): LexToken[] => {
  const none: LexToken[] = []
  return langlexTokens(lang, text).unwrapOr(none)
}

/** The helpers the mutate engine shares, each on a hit and a miss. */
const langscopeTestHelpers = (t: Suite): void => {
  const none: ScopeDecl[] = []
  const rust = langscopeTestTokens("rust", "#[a(b)] pub(crate) fn f() {}")
  t.ok("past the attribute's bracket", langscopePast(rust, 1) === 7)
  t.ok("past a token that opens nothing", langscopePast(rust, 0) === 1)
  t.ok("past the attribute", langscopeRustAttributes(rust, 0) === 7)
  t.ok("no attribute", langscopeRustAttributes(rust, 7) === 7)
  t.ok("a token among the words", langscopeAny(rust, 7, ["fn", "pub"]))
  t.ok("a token that is none of them", !langscopeAny(rust, 7, ["fn", "("]))
  t.ok("a token's last line", scopeLastLine(langlexAt(rust, 7)).unwrapOr(0) === 1)
  const long = langscopeTestTokens("rust", 'f(\n"a\nb")')
  t.ok("the last line of a string over two", scopeLastLine(langlexAt(long, 2)).unwrapOr(0) === 3)
  t.ok("the item's fn", langscopeRustItem(rust, 0) === 11)
  const go = langscopeTestTokens("go", "func (r *T[K]) m() { return x + 1; break }")
  t.eqStr("the receiver's type", langscopeGoReceiver(go, 0), "T")
  t.eqStr("no receiver", langscopeGoReceiver(langscopeTestTokens("go", "func f() {}"), 0), "")
  const ends: string[] = []
  for (let i: i32 = 0; i < go.length; i++) {
    if (langscopeGoEnds(go, i)) {
      ends.push(go[i].text)
    }
  }
  t.eqStr("what a line break ends a Go statement after", ends.join(" "), "r T K ] ) m ) return x 1 ; break }")
  const targets: string[][] = [
    ["a = 1", "a"],
    ["a = b = 1", "a b"],
    ["a, b = 1, 2", "a b"],
    ["a: int = 1", "a"],
    ["a += 1", "a"],
    ["a.b = 1", ""],
    ["f(a=1)", ""],
    ["a == b", ""],
  ]
  for (const row of targets) {
    const text = row.length > 0 ? row[0] : ""
    const line = langscopeTestTokens("python", text)
    t.eqStr(
      `python binds: ${text}`,
      langscopePythonTargets(line, 0, line.length).join(" "),
      row.length > 1 ? row[1] : "",
    )
  }
  const toks = langscopeTestTokens("python", "a = 1")
  t.ok("one declaration", langscopeSplit("python", toks, "a = 1").unwrapOr(none).length === 1)
}

export const main = (): i32 => {
  const t = new Suite("spec/pr/langscope")
  langscopeTestPython(t)
  langscopeTestGo(t)
  langscopeTestRust(t)
  langscopeTestHelpers(t)
  return t.done()
}
