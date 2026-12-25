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

const langexportsTestPython = (t: Suite): void => {
  const rows: LangexportsRow[] = [
    new LangexportsRow("no module", "", ""),
    new LangexportsRow(
      "public names, no import",
      "import os\nfrom a import b\nX, _y = 1, 2\nN: int = 3\ndef f():\n    z = 1\ndef _g(): pass\nclass C: pass\nasync def h(): pass\n",
      "X N f C h",
    ),
    new LangexportsRow("a decorated function", "@cache\ndef f(): pass\n", "f"),
    new LangexportsRow("a name called match", "match = 1\n", "match"),
    new LangexportsRow("a name in a string or a comment", 's = """\ndef f(): pass\n"""\n# def g(): pass\n', "s"),
    new LangexportsRow("overloads are one export", "def f(a): pass\ndef f(b): pass\n", "f"),
    new LangexportsRow("the main block", 'def f(): pass\nif __name__ == "__main__":\n    x = f()\n', "f"),
    new LangexportsRow(
      "names in a block",
      "try:\n    from a import f\nexcept ImportError:\n    def f():\n        inner = 1\n    _g = 1\n    T = 2\n",
      "!1 a block that declares f, T",
    ),
    new LangexportsRow("a name after an inline header", "if a: X = 1\n", "!1 a block that declares X"),
    new LangexportsRow("after a header with a slice", "if a[1:2]: X = 1\n", "!1 a block that declares X"),
    new LangexportsRow("a block that binds nothing public", "for i in r:\n    _T[i] = 1\n", ""),
    new LangexportsRow(
      "a decorated class in a block",
      "if a:\n    @b\n    class C:\n        x = 1\n",
      "!1 a block that declares C",
    ),
    new LangexportsRow("a star import", "\nfrom a import *\n", "!2 a re-export from another module it cannot resolve"),
    new LangexportsRow(
      "a marked re-export",
      "from a import b as b\n",
      "!1 a re-export from another module it cannot resolve",
    ),
    new LangexportsRow("a renamed import", "from a import b as c\n", ""),
    new LangexportsRow("a function's own import", "def f():\n    from a import b as b\n", "f"),
    new LangexportsRow(
      "__all__ picks",
      '__all__ = ["f", "_g",]\ndef f(): pass\ndef _g(): pass\ndef h(): pass\n',
      "f _g",
    ),
    new LangexportsRow("a typed __all__ tuple", "__all__: tuple = ('f', )\ndef f(): pass\ndef h(): pass\n", "f"),
    new LangexportsRow(
      "__all__ lists an import",
      'from a import b\n__all__ = ["b"]\n',
      "!2 __all__ lists b, which no top-level statement of the module declares",
    ),
    new LangexportsRow(
      "a computed __all__",
      '__all__ = ["f"] + a.__all__\ndef f(): pass\n',
      "f !1 an __all__ that is not one literal list of names",
    ),
    new LangexportsRow(
      "an extended __all__",
      '__all__ = ["f"]\n__all__ += ["g"]\ndef f(): pass\ndef g(): pass\n',
      "f g !1 an __all__ that is not one literal list of names",
    ),
    new LangexportsRow(
      "joined strings in __all__",
      '__all__ = ["f" "g"]\ndef f(): pass\n',
      "f !1 an __all__ that is not one literal list of names",
    ),
    new LangexportsRow(
      "text it cannot lex",
      's = "a\n',
      "!1 a module it cannot read: line 1: a string that never closes",
    ),
  ]
  langexportsTestRows(t, "python", rows)
  const re = 'from a import b\n__all__ = ["b"]\n'
  t.eqStr("python: a listed import kept", langexportsTestDiff("python", re, `${re}_x = 1\n`), "")
  t.eqStr(
    "python: a listed import from elsewhere",
    langexportsTestDiff("python", re, 'from c import b\n__all__ = ["b"]\n'),
    'unnamed "b" in __all__',
  )
  t.eqStr(
    "python: comments and other names do not change an export",
    langexportsTestDiff("python", "def f():\n    return 1\n", "# new\n_a = 1\ndef f():\n    return 1\n"),
    "",
  )
  t.eqStr(
    "python: a second declaration of a name changes it",
    langexportsTestDiff("python", "def f(): pass\n", "def f(): pass\nf = g\n"),
    "changed f",
  )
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
    new LangexportsRow("in a string or a comment", 'const A: &str = "\npub fn a() {}\n";\n/* pub fn b() {} */\n', ""),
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
  for (const r of impls) {
    t.eqStr(`rust: ${r.name}`, langexportsTestDiff("rust", kept, `${kept}${r.text}`), r.want)
  }
  t.eqStr(
    "rust: test code inside an impl is cut out",
    langexportsTestBody("rust", "pub struct A;\nimpl A { fn a() {}\n#[cfg(test)]\nfn b() {}\nfn c() {} }\n", "A"),
    "pub struct A;\nimpl A { fn a() {}\n\nfn c() {} }",
  )
}

const langexportsTestGo = (t: Suite): void => {
  const rows: LangexportsRow[] = [
    new LangexportsRow(
      "capitalized names",
      'package p\n\nimport "fmt"\n\nfunc A() {}\nfunc b() {}\nvar C, d = 1, 2\ntype E struct{ F int }\nconst (\n\tG = 1\n\th = 2\n)\ntype i int\n',
      "A C E G",
    ),
    new LangexportsRow("generic function", "package p\nfunc A[T any](x T) {}\n", "A"),
    new LangexportsRow(
      "methods",
      "package p\ntype A struct{}\ntype b struct{}\nfunc (a *A) M() {}\nfunc (a A) n() {}\nfunc (x b) O() {}\n",
      "A",
    ),
    new LangexportsRow(
      "a method of another file's type",
      "package p\nfunc (a *A[T]) M() {}\nfunc (a *A[T]) n() {}\n",
      "!2 a method of A, which another file declares",
    ),
    new LangexportsRow("a capital past ASCII", "package p\nfunc É() {}\n", "É"),
    new LangexportsRow(
      "in a raw string or a comment",
      "package p\nvar a = `\nfunc A() {}\n`\n/*\nfunc B() {}\n*/\n",
      "",
    ),
    new LangexportsRow("the ends of the alphabet", "package p\nvar A, Z, _a, a, z = 1, 2, 3, 4, 5\n", "A Z"),
  ]
  langexportsTestRows(t, "go", rows)
  const kept = "package p\ntype A struct{}\nconst (\n\tB = 1\n\tC = 2\n)\n"
  t.eqStr("go: a new method", langexportsTestDiff("go", kept, `${kept}func (a A) M() {}\n`), "changed A")
  t.eqStr("go: a new private method", langexportsTestDiff("go", kept, `${kept}func (a A) m() {}\n`), "")
  t.eqStr(
    "go: one constant of a group",
    langexportsTestDiff("go", kept, "package p\ntype A struct{}\nconst (\n\tB = 1\n\tC = 3\n)\n"),
    "changed C",
  )
  const iota = "package p\nconst (\n\tA = iota\n\tB\n)\n"
  t.eqStr(
    "go: a constant put before others that count",
    langexportsTestDiff("go", iota, "package p\nconst (\n\tz = iota\n\tA\n\tB\n)\n"),
    "changed A; changed B",
  )
}

const langexportsTestTypescript = (t: Suite): void => {
  const rows: LangexportsRow[] = [
    new LangexportsRow(
      "declarations",
      "export const a = (x: number): number => x\nexport async function b() {}\nexport interface C { x: number }\nexport enum D { E }\nexport type F = string\nexport abstract class G {}\nexport declare const h: number\nexport const enum I { J }\nconst k = /export const l = 1/\n",
      "a b C D F G h I",
    ),
    new LangexportsRow(
      "statements with no semicolon",
      "#!/usr/bin/env node\ninterface A {\n  x: number\n}\nexport function b<T>(x: T): T {\n  return x\n}\nconst c = 1\nexport default c\nexport class D { static e = 1 }\n",
      "b default D",
    ),
    new LangexportsRow(
      "a destructured export",
      "export const { a } = b\n",
      "!1 an export it cannot name: export const { a } = b",
    ),
    new LangexportsRow("a star export", 'export * from "./a"\n', '!1 an export it cannot name: export * from "./a"'),
    new LangexportsRow("a list", "const a = 1\nexport { a as b }\n", "b"),
    new LangexportsRow("in a template or a comment", "const a = `\nexport const b = 1\n`\n// export const c = 1\n", ""),
  ]
  langexportsTestRows(t, "typescript", rows)
  const re = "export const a = /b/g\n"
  t.eqStr("typescript: a regular expression", langexportsTestNames("typescript", re), "a")
  t.eqStr("typescript: changed", langexportsTestDiff("typescript", re, "export const a = /c/g\n"), "changed a")
  t.ok("nish has no regular expression", langexportsTestNames("nish", re).startsWith("!1 a module it cannot read"))
  t.eqStr("nish: as before", langexportsTestNames("nish", "export const a = 1\n"), "a")
}

export const main = (): i32 => {
  const t = new Suite("langexports")
  langexportsTestPython(t)
  langexportsTestRust(t)
  langexportsTestGo(t)
  langexportsTestTypescript(t)
  return t.done()
}
