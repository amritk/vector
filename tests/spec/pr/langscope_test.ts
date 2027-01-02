/**
 * How the mutate gate splits a Rust module into declarations,
 * and which of them the contract's functions reach.
 */

import { Suite } from "nish/testing"
import { langlexAt, langlexTokens } from "../../../src/spec/pr/langlex"
import {
  langscopeAny,
  langscopePast,
  langscopeReach,
  langscopeRustAttributes,
  langscopeRustItem,
  langscopeSplit,
} from "../../../src/spec/pr/langscope"
import { LexToken } from "../../../src/spec/pr/lex"
import { ScopeDecl, scopeLastLine } from "../../../src/spec/pr/scope"

/** One module and its split: `names first-last` each, `+` reached, `!` excluded. */
class LangscopeTestRow {
  text: string
  want: string

  constructor(text: string, want: string) {
    this.text = text
    this.want = want
  }
}

/** The split of `text` as the function `f` reaches it, on one line. */
const langscopeTestShow = (text: string): string => {
  const s = langscopeReach(text, ["f"])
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
    t.eqStr(`rust: ${r.text}`, langscopeTestShow(r.text), r.want)
  }
}

const langscopeTestRust = (t: Suite): void => {
  const f = "pub fn f() -> i32 {\n  a\n}"
  langscopeTestRows(t, [
    new LangscopeTestRow(`const a: i32 = 1;\nstatic mut b: [u8; 2] = [1, 2];\n${f}`, "+a 1-1; b 2-2; +f 3-5"),
    new LangscopeTestRow(`#![allow(x)]\n#[inline]\npub(crate) const fn a() -> i32 {\n1 }\n${f}`, "+a 2-4; +f 5-7"),
    new LangscopeTestRow(`pub unsafe extern "C" fn a() {}\nunsafe fn b() {}\n${f}`, "+a 1-1; b 2-2; +f 3-5"),
    new LangscopeTestRow(
      `struct a { x: i32 }\nstruct b(i32);\nenum c { D }\ntype e = i32;\n${f}`,
      "+a 1-1; b 2-2; c 3-3; e 4-4; +f 5-7",
    ),
    new LangscopeTestRow(
      `impl X for a {\n  fn g() {}\n}\nimpl b { fn h() {} }\ntrait c { fn a(); }\n${f}`,
      "+X,a,g 1-3; b,h 4-4; +c,a 5-5; +f 6-8",
    ),
    new LangscopeTestRow(
      `const _: () = assert!(true);\nfoo! { x }\nmacro_rules! a { () => {} }\nmacro_rules! b { () => {} }\n${f}`,
      "+ 1-1; + 2-2; +a 3-3; b 4-4; +f 5-7",
    ),
    new LangscopeTestRow(
      `use x::{a, b};\nuse y::c;\nuse z::*;\nmod a;\nmod d { fn e() {} }\n${f}`,
      "+x,a,b 1-1; y,c 2-2; + 3-3; +a 4-4; d 5-5; +f 6-8",
    ),
    new LangscopeTestRow(`const a: X<{ 1 }> = X {};\nfn g() -> [u8; { 2 }] { [0, 0] }\n${f}`, "+a 1-1; g 2-2; +f 3-5"),
    new LangscopeTestRow(
      `${f}\n#[cfg(test)]\nmod tests {\n  fn a() {}\n}\nconst b: i32 = 1;`,
      "!tests 4-7; +f 1-3; b 8-8",
    ),
    new LangscopeTestRow(
      `${f}\n#[test]\nfn t() {}\n#[tokio::test]\nasync fn u() {}\n#[bench]\nfn v() {}`,
      "!t 4-5; !u 6-7; !v 8-9; +f 1-3",
    ),
    new LangscopeTestRow(
      `${f}\n#[cfg(all(test, unix))]\nuse x::y;\n#[cfg(not(test))]\nfn g() {}\n#[cfg_attr(test, x)]\nfn h() {}`,
      "!x,y 4-5; +f 1-3; g 6-7; h 8-9",
    ),
    new LangscopeTestRow(`fn f() {\n  #[cfg(test)]\n  let x = 1;\n  g()\n}`, "! 2-3; +f 1-5"),
    new LangscopeTestRow(`struct f {\n  #[cfg(test)]\n  x: i32,\n  y: i32\n}`, "! 2-3; +f 1-5"),
    new LangscopeTestRow(`fn f() {}\nmod m {\n  #![cfg(test)]\n  fn g() {}\n}`, "! 3-4; +f 1-1; m 2-5"),
    new LangscopeTestRow(`const N: i32 = 1;\nconst M: i32 = 2;\nfn f() { println!("{N}"); }`, "+ 1-1; M 2-2; +f 3-3"),
    new LangscopeTestRow(`fn g<'f>(x: &'f str) {}\nfn f() {}`, "g 1-1; +f 2-2"),
    new LangscopeTestRow("const a: u8 = 1;", "the contract's function f is not a top-level declaration of the module"),
    new LangscopeTestRow("fn a() {", "the module cannot be lexed: line 1: a `{` that never closes"),
  ])
}

/** The tokens of `text`; none when it does not lex. */
const langscopeTestTokens = (text: string): LexToken[] => {
  const none: LexToken[] = []
  return langlexTokens(text).unwrapOr(none)
}

/** The helpers the mutate engine shares, each on a hit and a miss. */
const langscopeTestHelpers = (t: Suite): void => {
  const none: ScopeDecl[] = []
  const rust = langscopeTestTokens("#[a(b)] pub(crate) fn f() {}")
  t.ok("past the attribute's bracket", langscopePast(rust, 1) === 7)
  t.ok("past a token that opens nothing", langscopePast(rust, 0) === 1)
  t.ok("past the attribute", langscopeRustAttributes(rust, 0) === 7)
  t.ok("no attribute", langscopeRustAttributes(rust, 7) === 7)
  t.ok("a token among the words", langscopeAny(rust, 7, ["fn", "pub"]))
  t.ok("a token that is none of them", !langscopeAny(rust, 7, ["fn", "("]))
  t.ok("a token's last line", scopeLastLine(langlexAt(rust, 7)).unwrapOr(0) === 1)
  const long = langscopeTestTokens('f(\n"a\nb")')
  t.ok("the last line of a string over two", scopeLastLine(langlexAt(long, 2)).unwrapOr(0) === 3)
  t.ok("the item's fn", langscopeRustItem(rust, 0) === 11)
  const toks = langscopeTestTokens("const a: u8 = 1;")
  t.ok("one declaration", langscopeSplit(toks).unwrapOr(none).length === 1)
}

export const main = (): i32 => {
  const t = new Suite("spec/pr/langscope")
  langscopeTestRust(t)
  langscopeTestHelpers(t)
  return t.done()
}
