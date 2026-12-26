/**
 * The lexer the mutate and exports gates read Python, Rust and Go with: what
 * is code, what is a string or a comment, and what is refused.
 */

import { Suite } from "nish/testing"
import { langlexAt, langlexDec, langlexInc, langlexIs, langlexTokens } from "../../../src/spec/pr/langlex"
import { LEX_STRING, LEX_TEMPLATE } from "../../../src/spec/pr/lex"

/** A module's text and its tokens, joined by a space: `~` starts a line, `s` a string and `t` a format string's text. */
class LanglexTestRow {
  lang: string
  text: string
  want: string

  constructor(lang: string, text: string, want: string) {
    this.lang = lang
    this.text = text
    this.want = want
  }
}

/** The tokens of a module, as LanglexTestRow writes them, or the lexer's error. */
const langlexTestDump = (lang: string, text: string): string => {
  const r = langlexTokens(lang, text)
  if (r.isErr()) {
    return r.error
  }
  const out: string[] = []
  for (const t of r.value) {
    const mark = t.newline ? "~" : ""
    const kind = t.kind === LEX_STRING ? "s" : t.kind === LEX_TEMPLATE ? "t" : ""
    out.push(`${mark}${kind}${t.text}`)
  }
  return out.join(" ")
}

const langlexTestRows = (t: Suite, rows: LanglexTestRow[]): void => {
  for (const row of rows) {
    t.eqStr(`${row.lang}: ${row.text}`, langlexTestDump(row.lang, row.text), row.want)
  }
}

const langlexTestPython = (t: Suite): void => {
  langlexTestRows(t, [
    new LanglexTestRow("python", "a = 1 # b < c\nd", "~a = 1 ~d"),
    new LanglexTestRow("python", "a = (1,\n  2)\nb", "~a = ( 1 , 2 ) ~b"),
    new LanglexTestRow("python", "a = 1 + \\\n 2\nb", "~a = 1 + 2 ~b"),
    new LanglexTestRow("python", "a = 1 + \\\r\n 2\r\nb", "~a = 1 + 2 ~b"),
    new LanglexTestRow("python", "'a # b' + \"c\"", "~s'a # b' + s\"c\""),
    new LanglexTestRow("python", "'a\\' < b'", "~s'a\\' < b'"),
    new LanglexTestRow("python", "r'a\\' < b' c", "~sr'a\\' < b' c"),
    new LanglexTestRow("python", '"""a\n"b" < c\n""" d', '~s"""a\n"b" < c\n""" d'),
    new LanglexTestRow("python", "'''a''b''' c", "~s'''a''b''' c"),
    new LanglexTestRow("python", "Rb'a' br\"b\" u'c' xb'd'", "~sRb'a' sbr\"b\" su'c' xb s'd'"),
    new LanglexTestRow("python", "'' + \"\"", "~s'' + s\"\""),
    new LanglexTestRow("python", "f'a < {b + 1} > c' d", "~tf'a <  { b + 1 } t > c' d"),
    new LanglexTestRow("python", "f'{{a}}'", "~tf'{{a}}'"),
    new LanglexTestRow("python", "f'{a!r}{b!=c}'", "~tf' { a t!r } { b != c } t'"),
    new LanglexTestRow("python", "f'{a:>{w + 1}}' b", "~tf' { a t:> { w + 1 } } t' b"),
    new LanglexTestRow("python", "f'{a!s:>8}'", "~tf' { a t!s t:>8 } t'"),
    new LanglexTestRow("python", "f'{a[1:2]}{(lambda x: x)(1)}'", "~tf' { a [ 1 : 2 ] } { ( lambda x : x ) ( 1 ) } t'"),
    new LanglexTestRow("python", "f'{a['b']}'", "~tf' { a [ s'b' ] } t'"),
    new LanglexTestRow("python", "f'\\{a}\\'' b", "~tf'\\ { a } t\\'' b"),
    new LanglexTestRow("python", "f'\\N{EM DASH}{a}'", "~tf'\\N{EM DASH} { a } t'"),
    new LanglexTestRow("python", "rf'\\N{a}'", "~trf'\\N { a } t'"),
    new LanglexTestRow("python", 'f"""{\na\n}"""\nb', '~tf""" { a } t""" ~b'),
    new LanglexTestRow("python", "t'{a}'", "~tt' { a } t'"),
    new LanglexTestRow("python", "a // b ** c -> d := e", "~a // b ** c -> d := e"),
    new LanglexTestRow("python", "1e-5 + 0x1e-5 + 1_000.5j-.5", "~1e-5 + 0x1e - 5 + 1_000.5j - .5"),
    new LanglexTestRow("python", "a = 'b\nc'", "line 1: a string that never closes"),
    new LanglexTestRow("python", "a\nf'b", "line 2: a string that never closes"),
    new LanglexTestRow("python", "f'{a", "line 1: a string's field that never closes"),
    new LanglexTestRow("python", 'f"""{a # b\n}"""', "line 1: a comment inside a string's field"),
    new LanglexTestRow("python", "a\n(b", "line 2: a `(` that never closes"),
    new LanglexTestRow("python", "(a\n]", "line 2: a `]` that does not close the `(` opened on line 1"),
    new LanglexTestRow("python", "a)", "line 1: a `)` that closes nothing"),
  ])
}

const langlexTestRust = (t: Suite): void => {
  langlexTestRows(t, [
    new LanglexTestRow("rust", "a // b\nc /* d /* e */ f */ g", "~a ~c g"),
    new LanglexTestRow("rust", "(a,\nb)", "~( a , ~b )"),
    new LanglexTestRow(
      "rust",
      "&'a str 'b' '\\'' '\\u{1F600}' b'c' b'\\''",
      "~& 'a str s'b' s'\\'' s'\\u{1F600}' sb'c' sb'\\''",
    ),
    new LanglexTestRow("rust", "'static 'x: loop '<' '\"' 'é' '😀' a", "~'static 'x : loop s'<' s'\"' s'é' s'😀' a"),
    new LanglexTestRow("rust", "'_' '_ '1'", "~s'_' '_ s'1'"),
    new LanglexTestRow("rust", '"a\n\\" < b" c"d" b"e"', '~s"a\n\\" < b" sc"d" sb"e"'),
    new LanglexTestRow("rust", 'r"a\\" r#"b" < c"# br##"d"# e"## f', '~sr"a\\" sr#"b" < c"# sbr##"d"# e"## f'),
    new LanglexTestRow("rust", "r#type br r #", "~type br r #"),
    new LanglexTestRow(
      "rust",
      "1..2 1.max(2) 1.5e-3 2usize-1 t.0.1 0..=9",
      "~1 .. 2 1 . max ( 2 ) 1.5e-3 2usize - 1 t . 0 . 1 0 ..= 9",
    ),
    new LanglexTestRow("rust", "0x1e-5 1e5f32 1_f64", "~0x1e - 5 1e5f32 1_f64"),
    new LanglexTestRow("rust", "#!/usr/bin/env x < y\na", "~a"),
    new LanglexTestRow("rust", "#![no_std]\na", "~# ! [ no_std ] ~a"),
    new LanglexTestRow("rust", "a>>=b=>c::d->e", "~a >>= b => c :: d -> e"),
    new LanglexTestRow("rust", "/* a /* b */", "line 1: a comment that never closes"),
    new LanglexTestRow("rust", 'r#"a"', "line 1: a string that never closes"),
    new LanglexTestRow("rust", "'\\n", "line 1: a string that never closes"),
    new LanglexTestRow("rust", "{\na", "line 1: a `{` that never closes"),
  ])
}

const langlexTestGo = (t: Suite): void => {
  langlexTestRows(t, [
    new LanglexTestRow("go", "a // b\nc /* d /* e */ g", "~a ~c g"),
    new LanglexTestRow(
      "go",
      "`a\\` + `b\n\"< c` 'd' '\\'' \"e\\\"\" f",
      "~s`a\\` + s`b\n\"< c` s'd' s'\\'' s\"e\\\"\" f",
    ),
    new LanglexTestRow("go", "a &^= b &^ c <- d := e... f++", "~a &^= b &^ c <- d := e ... f ++"),
    new LanglexTestRow("go", "0x1p-2 0x1.8p+1 1e+3 .5 1i 0b1-1 0x1e-1", "~0x1p-2 0x1.8p+1 1e+3 .5 1i 0b1 - 1 0x1e - 1"),
    new LanglexTestRow("go", '"a\nb"', "line 1: a string that never closes"),
    new LanglexTestRow("go", "`a", "line 1: a string that never closes"),
    new LanglexTestRow("go", "/* a", "line 1: a comment that never closes"),
    new LanglexTestRow("go", "\uFEFFpackage a", "~package a"),
  ])
}

/** Every token's line and depth: a bracket has the depth outside it. */
const langlexTestPlaces = (t: Suite): void => {
  const r = langlexTokens("python", 'a = """b\n"""\nf(c)\nf"{d}"')
  if (r.isErr()) {
    t.eqStr("places", r.error, "")
    return
  }
  const out: string[] = []
  for (const k of r.value) {
    out.push(`${k.line}:${k.depth}`)
  }
  t.eqStr("places", out.join(" "), "1:0 1:0 1:0 3:0 3:0 3:1 3:0 4:0 4:0 4:1 4:0 4:0")
  t.ok("a word", langlexIs(r.value, 0, "a"))
  t.ok("another word", !langlexIs(r.value, 0, "b"))
  t.ok("a string is not a word", !langlexIs(r.value, 2, langlexAt(r.value, 2).text))
  t.ok("before the first", !langlexIs(r.value, -1, "a"))
  t.eqStr("past the last", langlexAt(r.value, 99).text, "")
  t.eqI32("inc", langlexInc(1), 2)
  t.eqI32("inc holds", langlexInc(2147483647), 2147483647)
  t.eqI32("dec", langlexDec(1), 0)
  t.eqI32("dec holds", langlexDec(0), -1)
}

export const main = (): i32 => {
  const t = new Suite("langlex")
  langlexTestPython(t)
  langlexTestRust(t)
  langlexTestGo(t)
  langlexTestPlaces(t)
  return t.done()
}
