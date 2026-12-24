import { Suite } from "nish/testing"
import { checkAddSample, Sample, SampleTable } from "../../../src/spec/check"
import { contractLoadFile } from "../../../src/spec/contract/contract"
import { Clause, Contract, Literal, LitKind, Truncate } from "../../../src/spec/contract/types"
import { EmitOptions, emitProgram } from "../../../src/spec/emit/emit"
import { emitGoProgram } from "../../../src/spec/emit/go"
import { emitJavaProgram } from "../../../src/spec/emit/java"
import { emitHexLong, emitHexPieces, emitHexText } from "../../../src/spec/emit/lit"
import { emitParsePackages, emitResolveModules } from "../../../src/spec/emit/packages"
import { emitPyProgram } from "../../../src/spec/emit/python"
import { emitRsProgram } from "../../../src/spec/emit/rust"
import { emitTargetExt, emitTargetHarnesses } from "../../../src/spec/emit/target"
import { emitTsProgram } from "../../../src/spec/emit/typescript"

const LONG_FORMS: string = "tests/spec/emit/fixtures/forms.json"

/** `run` repeated `count` times, as a hex literal. */
const longRun = (run: string, count: i32): Literal => {
  const lit = new Literal(LitKind.Hex, run)
  lit.repeat = count
  return lit
}

/** A concat of `parts`. */
const longCat = (parts: Literal[]): Literal => {
  const lit = new Literal(LitKind.Concat, "")
  lit.parts = parts
  return lit
}

/** `s` written `n` times. */
const longTimes = (s: string, n: i32): string => {
  const out: string[] = []
  for (let k = 0; k < n; k++) {
    out.push(s)
  }
  return out.join("")
}

/** The clause `id` of `c`. */
const longClause = (c: Contract, id: string): Clause => {
  for (const k of c.clauses) {
    if (k.id === id) {
      return k
    }
  }
  return c.clauses[0]
}

/**
 * The forms contract with long runs at each site: V-B's arg and expect are
 * 61 x4097, V-SECRET's are concats holding one, V-SECRET-BASE's are 62
 * x4096, one byte under the line; IT-XOR returns plain bytes, 66 x4097,
 * and IT-B a truncated 67 x4097; P-BITS samples a long run and one under.
 */
const longContract = (): Contract => {
  const c = contractLoadFile(LONG_FORMS).expect("load")
  const b = longClause(c, "V-B")
  b.args = [longRun("61", 4097)]
  b.expect = longRun("61", 4097)
  const s = longClause(c, "V-SECRET")
  s.args = [longCat([new Literal(LitKind.Hex, "00"), longRun("6162", 3000)]), new Literal(LitKind.Hex, "e6db")]
  s.expect = longCat([longRun("63", 5000), new Literal(LitKind.Ascii, "z"), new Literal(LitKind.Hex, "01")])
  const base = longClause(c, "V-SECRET-BASE")
  base.args = [longRun("62", 4096)]
  base.expect = longRun("62", 4096)
  const plain = longClause(c, "IT-XOR")
  plain.iterate = null
  plain.expect = longRun("66", 4097)
  const cut = longClause(c, "IT-B")
  cut.iterate = null
  cut.call = "xorB"
  cut.args = [new Literal(LitKind.Hex, "0f"), new Literal(LitKind.Hex, "f0")]
  cut.truncate = new Truncate(toI64(4097), "bytes")
  cut.expect = longRun("67", 4097)
  return c
}

/** P-BITS's samples: a long run and a run one byte under the line. */
const longSamples = (): SampleTable => {
  const t = new SampleTable()
  checkAddSample(t, new Sample("P-BITS", [longRun("64", 4097), longRun("65", 4096)], "long"))
  return t
}

/** The forms contract's test in `lang`, with long runs at each site; "" when refused. */
const longEmit = (lang: string): string => {
  const c = longContract()
  const opts = new EmitOptions("ab")
  if (lang === "nish") {
    const p = emitProgram(c, longSamples(), opts)
    return p.isOk() ? p.value : `refused: ${p.isErr() ? p.error.join("; ") : ""}`
  }
  const ext = emitTargetExt(lang)
  const dir = lang === "typescript" ? "tests/spec/emit/fixtures/typescript" : "tests/spec/emit/fixtures"
  const packages = emitParsePackages([`nish=${dir}`], lang).expect("parse")
  if (emitResolveModules(packages, c, ".", opts, ext).isErr()) {
    return "refused: modules"
  }
  const harness = emitTargetHarnesses(lang)[0]
  const p =
    lang === "go"
      ? emitGoProgram(c, longSamples(), opts, harness)
      : lang === "python"
        ? emitPyProgram(c, longSamples(), opts, harness)
        : lang === "rust"
          ? emitRsProgram(c, longSamples(), opts, harness)
          : lang === "java"
            ? emitJavaProgram(c, longSamples(), opts, harness)
            : emitTsProgram(c, longSamples(), opts, harness)
  return p.isOk() ? p.value : `refused: ${p.isErr() ? p.error.join("; ") : ""}`
}

/** One language's expected spelling of each site: arg, expect, concat arg, concat expect, table, plain bytes, truncated. */
class LongWant {
  lang: string
  sites: string[]

  /**
   * @param lang the target language
   * @param sites the substrings its program must hold
   */
  constructor(lang: string, sites: string[]) {
    this.lang = lang
    this.sites = sites
  }
}

/** The expected spelling of every site, per language. */
const longWants = (): LongWant[] => [
  new LongWant("nish", [
    'nonEmptyB(repeatHex("61", 4097))',
    ', hexOf(repeatHex("61", 4097)));',
    'unhex("00" + hexOf(repeatHex("6162", 3000)))',
    'hexOf(repeatHex("63", 5000)) + "7a01");',
    'hexOf(repeatHex("64", 4097)),',
    'hexOf(xorB(unhex("0f"), unhex("f0"))), hexOf(repeatHex("66", 4097)));',
    'hexPrefix(xorB(unhex("0f"), unhex("f0")), 4097), hexOf(repeatHex("67", 4097)));',
  ]),
  new LongWant("typescript", [
    'nonEmptyB(_h("61".repeat(4097)))',
    ', "61".repeat(4097))',
    '_h("00" + "6162".repeat(3000))',
    '"63".repeat(5000) + "7a01")',
    '"64".repeat(4097),',
    '_hex_of(_b(xorB(_h("0f"), _h("f0")))), "66".repeat(4097))',
    '_hex_prefix(_b(xorB(_h("0f"), _h("f0"))), 4097), "67".repeat(4097))',
  ]),
  new LongWant("python", [
    'non_empty_b((bytes.fromhex("61") * 4097))',
    ', ("61" * 4097))',
    'bytes.fromhex("00" + ("6162" * 3000))',
    '("63" * 5000) + "7a01")',
    '("64" * 4097),',
    '_hex_of(_b(xor_b(bytes.fromhex("0f"), bytes.fromhex("f0")))), ("66" * 4097))',
    '_hex_prefix(_b(xor_b(bytes.fromhex("0f"), bytes.fromhex("f0"))), 4097), ("67" * 4097))',
  ]),
  new LongWant("rust", [
    'non_empty_b(&_h(&"61".repeat(4097)))',
    ', &"61".repeat(4097))',
    '_h(&(String::new() + "00" + &"6162".repeat(3000)))',
    '&(String::new() + &"63".repeat(5000) + "7a01"))',
    '&"64".repeat(4097),',
    '&_hex_of(&_b(xor_b(&_h("0f"), &_h("f0")))), &"66".repeat(4097))',
    '&_hex_prefix(&_b(xor_b(&_h("0f"), &_h("f0"))), 4097), &"67".repeat(4097))',
  ]),
  new LongWant("go", [
    'NonEmptyB(_h(strings.Repeat("61", 4097)))',
    ', strings.Repeat("61", 4097))',
    '_h("00" + strings.Repeat("6162", 3000))',
    'strings.Repeat("63", 5000) + "7a01")',
    'strings.Repeat("64", 4097),',
    '_hexOf(_m0.XorB(_h("0f"), _h("f0"))), strings.Repeat("66", 4097))',
    '_hexPrefix(_m0.XorB(_h("0f"), _h("f0")), 4097), strings.Repeat("67", 4097))',
  ]),
  new LongWant("java", [
    'nish.Forms.nonEmptyB(_h("61".repeat(4097)))',
    '))), "61".repeat(4097))',
    '_h(_cat("00", "6162".repeat(3000)))',
    '_cat("63".repeat(5000), "7a01")',
    '"64".repeat(4097),',
    '"66".repeat(4097)',
    '4097), "67".repeat(4097))',
  ]),
]

/** Checks that a run past 4096 bytes is built at run time at every site, in every language. */
export const main = (): i32 => {
  const t = new Suite("spec/emit long runs")
  const names = ["arg", "expect", "concat arg", "concat expect", "table", "plain bytes expect", "truncated expect"]
  for (const w of longWants()) {
    const p = longEmit(w.lang)
    t.ok(`${w.lang}: emitted`, !p.startsWith("refused"))
    for (let i: i32 = 0; i < w.sites.length; i += 1) {
      t.ok(`${w.lang}: ${names[i]} builds its run`, p.indexOf(w.sites[i]) >= 0)
    }
    t.ok(`${w.lang}: no 4097-byte run is spelled out`, p.indexOf(longTimes("61", 4097)) < 0)
    t.ok(`${w.lang}: no 4097-byte table run is spelled out`, p.indexOf(longTimes("64", 4097)) < 0)
    t.ok(`${w.lang}: no 4097-byte plain bytes run is spelled out`, p.indexOf(longTimes("66", 4097)) < 0)
    t.ok(`${w.lang}: no 4097-byte truncated run is spelled out`, p.indexOf(longTimes("67", 4097)) < 0)
    t.ok(`${w.lang}: a 4096-byte run stays inline`, p.indexOf(`"${longTimes("62", 4096)}"`) >= 0)
    t.ok(`${w.lang}: a 4096-byte table run stays inline`, p.indexOf(`"${longTimes("65", 4096)}"`) >= 0)
  }
  // The pieces themselves: a long run alone, the hex between runs merged, and
  // a run of exactly LITERALS_REPEAT_INLINE bytes written out.
  const cat = longCat([
    new Literal(LitKind.Hex, "00"),
    longRun("6162", 3000),
    new Literal(LitKind.Hex, "e6db"),
    longRun("6162", 2048),
    new Literal(LitKind.Ascii, "z"),
  ])
  const pieces = emitHexPieces(cat)
  const got: string[] = []
  for (const piece of pieces) {
    got.push(`${piece.hex.length > 12 ? `${piece.hex.length}` : piece.hex}x${piece.count}`)
  }
  t.eqStr("pieces: runs apart, the rest merged", got.join(" "), "00x1 6162x3000 8198x1")
  t.eqStr("pieces: the merged hex in order", pieces[2].hex, `e6db${longTimes("6162", 2048)}7a`)
  t.eqStr(
    "text: each piece in the language's form",
    emitHexText(cat, "R(", ", ", ")", " + ").slice(0, 26),
    `"00" + R("6162", 3000) + "`,
  )
  t.eqStr("text: no long run is one piece", emitHexText(longRun("61", 3), "R(", ",", ")", "+"), `"616161"`)
  t.eqStr("pieces: empty hex is one piece", `${emitHexPieces(new Literal(LitKind.Hex, "")).length}`, "1")
  t.ok("long: 2049 x 2 bytes", emitHexLong(longRun("6162", 2049)))
  t.ok("long: 2048 x 2 bytes is not", !emitHexLong(longRun("6162", 2048)))
  t.ok("long: in a concat's part", emitHexLong(longCat([new Literal(LitKind.Hex, "00"), longRun("61", 4097)])))
  t.ok("long: a short concat is not", !emitHexLong(longCat([new Literal(LitKind.Hex, "00"), longRun("61", 4096)])))
  return t.done()
}
