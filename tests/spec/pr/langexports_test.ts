/**
 * `spec exports --lang`: the names each language exports, the statements that
 * make up an export's body, and what the reader cannot name, which the gate
 * refuses instead of passing over.
 */

import { Suite } from "nish/testing"
import { exportsDiffIn } from "../../../src/spec/pr/exports"
import { langexportsOf } from "../../../src/spec/pr/langexports"

/** The exports of a module as `name name !line problem`. */
const langexportsTestNames = (lang: string, text: string): string => {
  const out: string[] = []
  for (const e of langexportsOf(lang, text)) {
    out.push(e.name.length > 0 ? e.name : `!${e.line} ${e.problem}`)
  }
  return out.join(" ")
}

/** The body of the export `name`. */
const langexportsTestBody = (lang: string, text: string, name: string): string => {
  for (const e of langexportsOf(lang, text)) {
    if (e.name === name) {
      return e.body
    }
  }
  return "(none)"
}

/** The changes between two versions as `kind name`. */
const langexportsTestDiff = (lang: string, before: string, after: string): string => {
  const out: string[] = []
  for (const c of exportsDiffIn(lang, before, after)) {
    out.push(`${c.kind} ${c.name}`)
  }
  return out.join("; ")
}

/** One module and the exports it has. */
class LangexportsRow {
  name: string
  text: string
  want: string

  constructor(name: string, text: string, want: string) {
    this.name = name
    this.text = text
    this.want = want
  }
}

const langexportsTestRows = (t: Suite, lang: string, rows: LangexportsRow[]): void => {
  for (const r of rows) {
    t.eqStr(`${lang}: ${r.name}`, langexportsTestNames(lang, r.text), r.want)
  }
}

const langexportsTestRust = (t: Suite): void => {
  const re = "a re-export from another module it cannot resolve"
  const rows: LangexportsRow[] = [
    new LangexportsRow(
      "pub items",
      'pub fn a() {}\nfn b() {}\npub(crate) fn c() {}\npub const fn d() {}\npub unsafe extern "C" fn e() {}\npub const N: u8 = 1;\npub static mut S: u8 = 1;\npub struct P(pub u8);\npub type T = u8;\npub trait Q { fn q(); }\npub mod m { pub fn inner() {} }\n',
      "a d e N S P T Q m",
    ),
    new LangexportsRow("behind attributes", "#[inline]\n#[must_use]\npub fn a() {}\n", "a"),
    new LangexportsRow("a constant a string captures", 'pub const N: u8 = 1;\nfn f() { print!("{N}"); }\n', "N"),
    new LangexportsRow("a pub use", "use a::b;\npub use a::c;\npub(crate) use a::d;\n", `!2 ${re}`),
    new LangexportsRow("a pub extern crate", "extern crate a;\npub extern crate b;\n", `!2 ${re}`),
    new LangexportsRow(
      "test code",
      "pub fn a() {}\n#[cfg(test)]\nmod tests { pub fn b() {} }\n#[cfg(test)]\npub fn c() {}\n",
      "a",
    ),
    new LangexportsRow("a pub item under a feature", '#[cfg(feature = "x")]\npub fn a() {}\n', "a"),
    new LangexportsRow(
      "macros",
      "macro_rules! a { () => {} }\n#[macro_export]\nmacro_rules! b { () => {} }\na!();\n",
      "b",
    ),
    new LangexportsRow(
      "a macro given pub items",
      "std::thread_local! { pub static X: u8 = 1; }\n",
      "!1 a call of thread_local! that declares pub items",
    ),
    new LangexportsRow(
      "a macro that makes pub items",
      "macro_rules! m { ($n:ident) => { pub fn $n() {} } }\nm!(a);\n",
      "!2 a call of m! that declares pub items",
    ),
    new LangexportsRow(
      "impls of another module's type",
      "impl Far { fn a() {} }\nimpl Far { pub fn b() {} }\nimpl Clone for Far {}\n",
      "!2 an impl for Far, which another module declares !3 an impl for Far, which another module declares",
    ),
    new LangexportsRow(
      "impls of a private type or trait",
      "struct A;\ntrait B {}\nimpl A { pub fn a() {} }\nimpl Clone for A {}\nimpl B for u8 {}\n",
      "",
    ),
    new LangexportsRow("an empty module", "", ""),
    new LangexportsRow("one name twice", "pub fn a() {}\npub fn a() {}\n", "a"),
    new LangexportsRow(
      "text it cannot lex",
      'const S: &str = "a\n',
      "!1 a module it cannot read: line 1: a string that never closes",
    ),
    new LangexportsRow("a name that is not ASCII", "pub const É: u8 = 1;\n", "É"),
    new LangexportsRow("a generic function", "pub fn a<T>(x: T) {}\n", "a"),
    new LangexportsRow("an async function and a union", "pub async fn a() {}\npub union U { x: u8 }\n", "a U"),
    new LangexportsRow("a narrower pub", "pub(in a) fn b() {}\npub(super) fn c() {}\n", ""),
    new LangexportsRow("traits", "pub trait A { fn b(); }\npub unsafe trait B {}\n", "A B"),
    new LangexportsRow("modules", "pub mod a;\npub mod b { pub fn c() {} }\n", "a b"),
    new LangexportsRow("a static and a type", "pub static A: u8 = 1;\npub type B<T> = X<T>;\n", "A B"),
    new LangexportsRow("an exported macro", "#[macro_export]\nmacro_rules! a { () => {} }\n", "a"),
    new LangexportsRow(
      "a macro call that declares a pub item",
      "a! { pub b }\n",
      "!1 a call of a! that declares pub items",
    ),
    new LangexportsRow("a macro call that declares none", "a!(b);\n", ""),
    new LangexportsRow(
      "another module's type",
      "impl A { pub fn a() {} }\n",
      "!1 an impl for A, which another module declares",
    ),
    new LangexportsRow("an impl by path", "impl x::A { pub fn a() {} }\npub struct A;\n", "A"),
    new LangexportsRow("a negative impl", "pub struct B;\nimpl !Send for B {}\n", "B"),
    new LangexportsRow("a trait for another module's type", "impl A for x::B {}\npub trait A {}\n", "A"),
    new LangexportsRow("a raw name", "pub fn r#type() {}\n", "type"),
    new LangexportsRow("an enum and a struct with pub fields", "pub enum A { B }\npub struct C { pub d: u8 }\n", "A C"),
    new LangexportsRow("a const fn, and a constant with no name", "pub const fn a() {}\npub const _: u8 = 1;\n", "a"),
    new LangexportsRow(
      "a trait for built-in types",
      "pub trait A {}\nimpl A for Vec<u8> {}\nimpl A for (u8, u8) {}\nimpl A for [u8; 2] {}\n",
      "A",
    ),
    new LangexportsRow("pub at the end", "pub\n", "!1 a pub item it cannot name"),
    new LangexportsRow("pub fn at the end", "pub fn\n", "!1 a pub item it cannot name"),
    new LangexportsRow(
      "names at each end of the alphabet",
      "pub fn a() {}\npub fn z() {}\npub fn A() {}\npub fn Z() {}\npub fn _0() {}\n",
      "a z A Z _0",
    ),
    new LangexportsRow("in a string or a comment", 'const A: &str = "\npub fn a() {}\n";\n/* pub fn b() {} */\n', ""),
    new LangexportsRow("a modifier after the ABI", 'pub extern "C" unsafe fn a() {}\n', "a"),
    new LangexportsRow("a const unsafe fn", "pub const unsafe fn a() {}\n", "a"),
    new LangexportsRow("every modifier", 'pub const async unsafe extern "C" fn a() {}\n', "a"),
    new LangexportsRow("a const extern fn", 'pub const extern "C" fn a() {}\n', "a"),
  ]
  langexportsTestRows(t, "rust", rows)
  const kept = "pub struct A<T>(T);\npub trait B {}\n"
  const impls: LangexportsRow[] = [
    new LangexportsRow("a type's own impl", "impl<T: Into<Vec<u8>>> A<T> { fn a() {} }\n", "changed A"),
    new LangexportsRow("a trait for a type", "impl<T> Clone for A<T> where T: Clone {}\n", "changed A"),
    new LangexportsRow("a trait for a reference", "impl<'a, T> Clone for &'a mut A<T> {}\n", "changed A"),
    new LangexportsRow("a bound with for<'a>", "impl<T> A<T> where for<'a> T: Fn(&'a B) {}\n", "changed A"),
    new LangexportsRow("a trait for every type", "impl<T: AsRef<[u8]>> B for T {}\n", "changed B"),
    new LangexportsRow("a type inside another's", "impl From<A<u8>> for u8 {}\n", "changed A"),
    new LangexportsRow("a test's impl", "#[cfg(test)]\nimpl A<u8> { fn a() {} }\n", ""),
    new LangexportsRow("a private function", "fn a() {}\n", ""),
  ]
  const diffs: string[][] = [
    [
      "one of two",
      "pub const A: u8 = 1;\npub const B: u8 = 2;\n",
      "pub const A: u8 = 1;\npub const B: u8 = 3;\n",
      "changed B",
    ],
    ["a comment", "pub fn a() {}\n", "// x\npub fn a() {} // y\n", ""],
    ["a private item", "pub fn a() {}\nfn b() {}\n", "pub fn a() {}\nfn c() {}\n", ""],
    ["a second declaration", "pub fn a() {}\n", "pub fn a() {}\npub fn a() {}\n", "changed a"],
    ["a name that goes", "pub fn a() {}\n", "", "deleted a"],
    ["a name that comes", "pub fn a() {}\n", "pub fn a() {}\npub fn b() {}\n", "added b"],
    ["an attribute", "#[a]\npub fn a() {}\n", "#[b]\npub fn a() {}\n", "changed a"],
    ["a trait's impl", "pub trait A {}\nimpl A for u8 {}\n", "pub trait A {}\nimpl A for u16 {}\n", "changed A"],
    [
      "an impl of another trait",
      "pub struct A;\nimpl x::B for A {}\n",
      "pub struct A;\nimpl x::C for A {}\n",
      "changed A",
    ],
    ["a type in a tuple", "pub struct A;\n", "pub struct A;\nimpl X for (A, u8) {}\n", "changed A"],
    ["a type in an array", "pub struct A;\n", "pub struct A;\nimpl X for [A; 2] {}\n", "changed A"],
    ["a trait's argument", "pub struct A;\n", "pub struct A;\nimpl X<A> for Far {}\n", "changed A"],
    ["a where clause", "pub struct A;\n", "pub struct A;\nimpl X for Far where A: Y {}\n", "changed A"],
    [
      "an impl between two exports",
      "pub struct A;\npub struct B;\n",
      "pub struct A;\npub struct B;\nimpl From<A> for B {}\n",
      "changed B",
    ],
    ["a private macro", "macro_rules! a { () => {} }\n", "macro_rules! a { () => { 1 } }\n", ""],
    [
      "an exported macro",
      "#[macro_export]\nmacro_rules! a { () => {} }\n",
      "#[macro_export]\nmacro_rules! a { () => { 1 } }\n",
      "changed a",
    ],
    ["a bound that names a type", "pub struct A;\n", "pub struct A;\nimpl<F: Fn() -> A> X for F {}\n", "changed A"],
    ["a type in a dyn Fn", "pub struct A;\n", "pub struct A;\nimpl X for Box<dyn Fn(A) -> u8> {}\n", "changed A"],
  ]
  for (const d of diffs) {
    t.eqStr(`rust diff: ${d[0]}`, langexportsTestDiff("rust", d[1], d[2]), d[3])
  }
  for (const r of impls) {
    t.eqStr(`rust: ${r.name}`, langexportsTestDiff("rust", kept, `${kept}${r.text}`), r.want)
  }
  t.eqStr(
    "rust: test code inside an impl is cut out",
    langexportsTestBody("rust", "pub struct A;\nimpl A { fn a() {}\n#[cfg(test)]\nfn b() {}\nfn c() {} }\n", "A"),
    "pub struct A;\nimpl A { fn a() {}\n\nfn c() {} }",
  )
}

const langexportsTestNish = (t: Suite): void => {
  const re = "export const a = /b/g\n"
  t.ok("nish has no regular expression", langexportsTestNames("nish", re).startsWith("!1 a module it cannot read"))
  t.eqStr("nish: as before", langexportsTestNames("nish", "export const a = 1\n"), "a")
}

export const main = (): i32 => {
  const t = new Suite("langexports")
  langexportsTestRust(t)
  langexportsTestNish(t)
  return t.done()
}
