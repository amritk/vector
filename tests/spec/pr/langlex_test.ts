/**
 * The lexer the mutate and exports gates read Rust with: what
 * is code, what is a string or a comment, and what is refused.
 */

import { Suite } from "nish/testing"
import { langlexAt, langlexDec, langlexInc, langlexIs, langlexTokens } from "../../../src/spec/pr/langlex"
import { LEX_STRING } from "../../../src/spec/pr/lex"

/** A module's text and its tokens, joined by a space: `~` starts a line and `s` a string. */
class LanglexTestRow {
  text: string
  want: string

  constructor(text: string, want: string) {
    this.text = text
    this.want = want
  }
}

/** The tokens of a module, as LanglexTestRow writes them, or the lexer's error. */
const langlexTestDump = (text: string): string => {
  const r = langlexTokens(text)
  if (r.isErr()) {
    return r.error
  }
  const out: string[] = []
  for (const t of r.value) {
    const mark = t.newline ? "~" : ""
    const kind = t.kind === LEX_STRING ? "s" : ""
    out.push(`${mark}${kind}${t.text}`)
  }
  return out.join(" ")
}

const langlexTestRows = (t: Suite, rows: LanglexTestRow[]): void => {
  for (const row of rows) {
    t.eqStr(`rust: ${row.text}`, langlexTestDump(row.text), row.want)
  }
}

const langlexTestRust = (t: Suite): void => {
  langlexTestRows(t, [
    new LanglexTestRow("a // b\nc /* d /* e */ f */ g", "~a ~c g"),
    new LanglexTestRow("(a,\nb)", "~( a , ~b )"),
    new LanglexTestRow(
      "&'a str 'b' '\\'' '\\u{1F600}' b'c' b'\\''",
      "~& 'a str s'b' s'\\'' s'\\u{1F600}' sb'c' sb'\\''",
    ),
    new LanglexTestRow("'static 'x: loop '<' '\"' 'é' '😀' a", "~'static 'x : loop s'<' s'\"' s'é' s'😀' a"),
    new LanglexTestRow("'_' '_ '1'", "~s'_' '_ s'1'"),
    new LanglexTestRow('"a\n\\" < b" c"d" b"e"', '~s"a\n\\" < b" sc"d" sb"e"'),
    new LanglexTestRow('r"a\\" r#"b" < c"# br##"d"# e"## f', '~sr"a\\" sr#"b" < c"# sbr##"d"# e"## f'),
    new LanglexTestRow("r#type br r #", "~type br r #"),
    new LanglexTestRow(
      "1..2 1.max(2) 1.5e-3 2usize-1 t.0.1 0..=9",
      "~1 .. 2 1 . max ( 2 ) 1.5e-3 2usize - 1 t . 0 . 1 0 ..= 9",
    ),
    new LanglexTestRow("0x1e-5 1e5f32 1_f64", "~0x1e - 5 1e5f32 1_f64"),
    new LanglexTestRow("1_000.5 1e+3 2E+4", "~1_000.5 1e+3 2E+4"),
    new LanglexTestRow("\uFEFFa < b", "~a < b"),
    new LanglexTestRow("#!/usr/bin/env x < y\na", "~a"),
    new LanglexTestRow("#![no_std]\na", "~# ! [ no_std ] ~a"),
    new LanglexTestRow("a>>=b=>c::d->e", "~a >>= b => c :: d -> e"),
    new LanglexTestRow("x = 9;", "~x = 9 ;"),
    new LanglexTestRow("x = Z - 1;", "~x = Z - 1 ;"),
    new LanglexTestRow("let é = 1;", "~let é = 1 ;"),
    new LanglexTestRow("\ta;", "~a ;"),
    new LanglexTestRow("a;\r\nb;", "~a ; ~b ;"),
    new LanglexTestRow("let c = '+\n';", "line 1: a string that never closes"),
    new LanglexTestRow("/* a /* b */", "line 1: a comment that never closes"),
    new LanglexTestRow('r#"a"', "line 1: a string that never closes"),
    new LanglexTestRow("'\\n", "line 1: a string that never closes"),
    new LanglexTestRow("{\na", "line 1: a `{` that never closes"),
    new LanglexTestRow("(a\n]", "line 2: a `]` that does not close the `(` opened on line 1"),
    new LanglexTestRow("a\n)", "line 2: a `)` that closes nothing"),
    new LanglexTestRow('a\n"b', "line 2: a string that never closes"),
    new LanglexTestRow("a)", "line 1: a `)` that closes nothing"),
    new LanglexTestRow("a\n(b", "line 2: a `(` that never closes"),
    new LanglexTestRow(".5 0b1-1 0o7-1", "~. 5 0b1 - 1 0o7 - 1"),
    new LanglexTestRow("1_0 a_1 _a z9 Z9 A0", "~1_0 a_1 _a z9 Z9 A0"),
    new LanglexTestRow("a &= b |= c ^= d << e <<= f", "~a &= b |= c ^= d << e <<= f"),
    new LanglexTestRow("a ... b .. c ..= d", "~a ... b .. c ..= d"),
    new LanglexTestRow("&&a || b != c == d <= e >= f", "~&& a || b != c == d <= e >= f"),
    new LanglexTestRow("a += b -= c *= d /= e %= f", "~a += b -= c *= d /= e %= f"),
    new LanglexTestRow("1.. 1.a 1._a 1.e2", "~1 .. 1 . a 1 . _a 1 . e2"),
    new LanglexTestRow("0xF.a 0XAFaf-1 1e 1e-", "~0xF . a 0XAFaf - 1 1e 1e-"),
    new LanglexTestRow("1E-3-2 1.5E+2+1", "~1E-3 - 2 1.5E+2 + 1"),
    new LanglexTestRow("/**/a", "~a"),
    new LanglexTestRow("a /", "~a /"),
    new LanglexTestRow('r"', "line 1: a string that never closes"),
    new LanglexTestRow('r##"a"#', "line 1: a string that never closes"),
    new LanglexTestRow('r#"a\nb"# c', '~sr#"a\nb"# c'),
    new LanglexTestRow("[a}", "line 1: a `}` that does not close the `[` opened on line 1"),
    new LanglexTestRow("{}[]()", "~{ } [ ] ( )"),
    new LanglexTestRow("/", "~/"),
    new LanglexTestRow("/* a\n*/ b", "~b"),
    new LanglexTestRow('"\\', "line 1: a string that never closes"),
    new LanglexTestRow('cr"a" cr#"b"c"#', '~scr"a" scr#"b"c"#'),
    new LanglexTestRow("0.5 01", "~0.5 01"),
    new LanglexTestRow("0e-1 0E+1", "~0e-1 0E+1"),
    new LanglexTestRow("0_1.5", "~0_1.5"),
    new LanglexTestRow("1.5.0", "~1.5 . 0"),
    new LanglexTestRow("1f-1 2_-1", "~1f - 1 2_ - 1"),
    new LanglexTestRow("0xe-1 0xE+1", "~0xe - 1 0xE + 1"),
    new LanglexTestRow("0x1.0 1u8.0", "~0x1 . 0 1u8 . 0"),
    new LanglexTestRow('a"b" for"c"', '~a s"b" for s"c"'),
    new LanglexTestRow('b"a\\"b"', '~sb"a\\"b"'),
    new LanglexTestRow('b#"a"#', '~b # s"a" #'),
    new LanglexTestRow("r 1", "~r 1"),
    new LanglexTestRow("a/b", "~a / b"),
    new LanglexTestRow("a*b", "~a * b"),
    new LanglexTestRow("1/2*3", "~1 / 2 * 3"),
    new LanglexTestRow("a // b", "~a"),
  ])
}

/** Every token's line and depth: a bracket has the depth outside it. */
const langlexTestPlaces = (t: Suite): void => {
  const r = langlexTokens('a = "b\n"\nf(c)')
  if (r.isErr()) {
    t.eqStr("places", r.error, "")
    return
  }
  const out: string[] = []
  for (const k of r.value) {
    out.push(`${k.line}:${k.depth}`)
  }
  t.eqStr("places", out.join(" "), "1:0 1:0 1:0 3:0 3:0 3:1 3:0")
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
  langlexTestRust(t)
  langlexTestPlaces(t)
  return t.done()
}
