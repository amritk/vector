import { Suite } from "nish/testing"
import { charsFromCodePoint } from "../../../src/spec/contract/chars"
import {
  CellError,
  LITERALS_BYTES,
  LITERALS_CALL_PLACE,
  LITERALS_MAX_REPEAT,
  LITERALS_REPEAT_COUNT,
  LITERALS_REPEAT_INLINE,
  LITERALS_REPEAT_RUN,
  LITERALS_REPEAT_SIZE,
  LITERALS_WORDS,
  literalsCallGroupMessage,
  literalsKindOf,
  literalsLabelledMessage,
  literalsParse,
  literalsParseCall,
  literalsQuote,
  literalsRepeatText,
  literalsSettle,
  literalsSettleVector,
  RawKind,
  RawLiteral,
} from "../../../src/spec/contract/literals"
import {
  FnSig,
  Literal,
  LitKind,
  OutBuffer,
  Param,
  typesIsWindow,
  typesIsWords,
  typesWordsKey,
} from "../../../src/spec/contract/types"
import { typeIntBase } from "../../../src/spec/contract/typing"
import { specTestRepeat } from "../repeat"

/** A raw kind's name. */
const litTestKind = (k: RawKind): string => {
  const kinds: RawKind[] = [
    RawKind.Str,
    RawKind.Bytes,
    RawKind.Empty,
    RawKind.Null,
    RawKind.Bool,
    RawKind.Int,
    RawKind.F64,
    RawKind.Labelled,
    RawKind.LabelledInt,
    RawKind.Repeat,
    RawKind.Concat,
    RawKind.Words,
    RawKind.Call,
  ]
  const names: string[] = [
    "str",
    "bytes",
    "empty",
    "null",
    "bool",
    "int",
    "f64",
    "labelled",
    "labelled-int",
    "repeat",
    "concat",
    "words",
    "call",
  ]
  for (let i = 0; i < kinds.length; i++) {
    if (kinds[i] === k) {
      return names[i]
    }
  }
  return "?"
}

/** A raw literal as text: `kind:text[ label][ hex][ xcount][ (parts)]`. */
const litTestRaw = (r: RawLiteral): string => {
  let out = `${litTestKind(r.kind)}:${r.text}`
  const label = r.label
  if (label !== null) {
    out = `${out} label=${label}`
  }
  const hex = r.hex
  if (hex !== null) {
    out = `${out} hex=${hex}`
  }
  if (r.kind === RawKind.Repeat) {
    out = `${out} x${r.count}`
  }
  if (r.kind === RawKind.Bool) {
    out = `${out} ${r.flag ? "true" : "false"}`
  }
  if (r.kind === RawKind.Words) {
    out = `${out} words=${r.words.join(",")}`
  }
  if (r.kind === RawKind.Concat || r.kind === RawKind.Call) {
    out = `${out} (${r.parts.map((p: RawLiteral): string => litTestRaw(p)).join(", ")})`
  }
  return out
}

/** A settled literal as text, in the contract's JSON shape. */
const litTestLit = (l: Literal): string => {
  const extra: string[] = []
  if (l.repeat >= 0) {
    extra.push(`repeat:${l.repeat}`)
  }
  const label = l.label
  if (label !== null) {
    extra.push(`label:${label}`)
  }
  const tail = extra.length > 0 ? ` ${extra.join(" ")}` : ""
  if (l.kind === LitKind.Hex) {
    return `{hex:${l.text}${tail}}`
  }
  if (l.kind === LitKind.Ascii) {
    return `{ascii:${l.text}${tail}}`
  }
  if (l.kind === LitKind.Str) {
    return `{str:${l.text}${tail}}`
  }
  if (l.kind === LitKind.Int) {
    return `{int:${l.text}${l.quoted ? " quoted" : ""}${tail}}`
  }
  if (l.kind === LitKind.F64) {
    return `{f64:${l.text} bits:${l.bits ?? ""}${tail}}`
  }
  if (l.kind === LitKind.Bool) {
    return `{bool:${l.flag ? "true" : "false"}}`
  }
  if (l.kind === LitKind.Null) {
    return "{null}"
  }
  if (typesIsWords(l.kind)) {
    return `{${typesWordsKey(l.kind)}:${l.words.join(",")}${tail}}`
  }
  if (l.kind === LitKind.Call) {
    return `{call:${l.text}(${l.parts.map((p: Literal): string => litTestLit(p)).join(",")})}`
  }
  return `{concat:${l.parts.map((p: Literal): string => litTestLit(p)).join(",")}}`
}

/** The raw literal of `text`, or its refusal as `message @col`. */
const litTestParse = (text: string): string => {
  const r = literalsParse(text)
  return r.isOk() ? litTestRaw(r.value) : `${r.error.message} @${r.error.col}`
}

/** As litTestParse, with the words bytes carry for a word-array type. */
const litTestParseWords = (text: string): string => {
  const r = literalsParse(text)
  if (r.isErr()) {
    return `${r.error.message} @${r.error.col}`
  }
  const raw = r.value
  return raw.kind === RawKind.Bytes && raw.words.length > 0
    ? `${litTestRaw(raw)} words=${raw.words.join(",")}`
    : litTestRaw(raw)
}

/** The call of `text`, or its refusal. */
const litTestCall = (text: string): string => {
  const r = literalsParseCall(text)
  if (r.isErr()) {
    return `${r.error.message} @${r.error.col}`
  }
  return `${r.value.call}(${r.value.args.map((a: RawLiteral): string => litTestRaw(a)).join(", ")})`
}

/** `text` parsed and settled where `ty` goes, or the refusal. */
const litTestSettle = (text: string, ty: string | null): string => {
  const raw = literalsParse(text)
  if (raw.isErr()) {
    return `parse: ${raw.error.message}`
  }
  const lit = literalsSettle(raw.value, ty)
  return lit.isOk() ? litTestLit(lit.value) : lit.error
}

/** A signature. */
const litTestFn = (name: string, params: string[], returns: string): FnSig => {
  const fn = new FnSig()
  fn.name = name
  for (let i = 0; i + 1 < params.length; i += 2) {
    const p = new Param()
    p.name = params[i]
    p.type = params[i + 1]
    fn.params.push(p)
  }
  fn.returns = returns
  return fn
}

/** A vector settled against `fn`: its literals, or its refusals one per line. */
const litTestVector = (fn: FnSig, call: string, expect: string): string => {
  const c = literalsParseCall(call)
  const e = literalsParse(expect)
  if (c.isErr() || e.isErr()) {
    return "parse failed"
  }
  const r = literalsSettleVector(fn, c.value.args, e.value, [fn])
  if (r.isErr()) {
    return r.error.map((x: CellError): string => `${x.cell}: ${x.message}`).join("\n")
  }
  return `${r.value.args.map((a: Literal): string => litTestLit(a)).join(" ")} -> ${litTestLit(r.value.expect)}`
}

/** A vector settled against `fn`, with `fns` the functions a computed argument may call. */
/** The computed-argument table: each row's function, vector call and expected outcome. */
class LitTestRows {
  fns: FnSig[] = []
  calls: string[] = []
  outs: string[] = []
}

const litTestRow = (rows: LitTestRows, fn: FnSig, call: string, out: string): void => {
  rows.fns.push(fn)
  rows.calls.push(call)
  rows.outs.push(out)
}

const litTestVectorIn = (fn: FnSig, fns: FnSig[], call: string, expect: string): string => {
  const c = literalsParseCall(call)
  if (c.isErr()) {
    return `${c.error.message} @${c.error.col}`
  }
  const e = literalsParse(expect)
  if (e.isErr()) {
    return `Expected: ${e.error.message} @${e.error.col}`
  }
  const r = literalsSettleVector(fn, c.value.args, e.value, fns)
  if (r.isErr()) {
    return r.error.map((x: CellError): string => `${x.cell}: ${x.message}`).join("\n")
  }
  return `${r.value.args.map((a: Literal): string => litTestLit(a)).join(" ")} -> ${litTestLit(r.value.expect)}`
}

/** The vector table's Call and Expected cells, read and settled by type. */
export const main = (): i32 => {
  const t = new Suite("spec/contract literals")
  const times = charsFromCodePoint(0xd7)
  const labelled = literalsLabelledMessage()
  t.ok("the labelled message shows the sign", labelled.endsWith(`\`Label = 22 ${times} 0b\``))

  // Each form.
  t.eqStr("a string", litTestParse('"f\\u00e9\\n"'), `str:f${charsFromCodePoint(0xe9)}\n`)
  t.eqStr("a surrogate pair", litTestParse('"\\ud83d\\ude00"'), `str:${charsFromCodePoint(0x1f600)}`)
  t.eqStr("a bad escape", litTestParse('"a\\q"'), "a quoted string is a JSON string; bad escape @1")
  t.eqStr(
    "a raw tab in a string",
    litTestParse('"a\tb"'),
    "a quoted string is a JSON string; U+0009 is a control character; write it as an escape @1",
  )
  // Any Unicode scalar value, raw or escaped; a control character only as an escape; no lone surrogate.
  const kana = `${charsFromCodePoint(0x65e5)}${charsFromCodePoint(0x672c)}${charsFromCodePoint(0x8a9e)}`
  const strIn: string[] = [
    `"${charsFromCodePoint(0xe9)}"`,
    `"${kana}"`,
    `"${charsFromCodePoint(0x1f600)}"`,
    '"\\u65e5"',
    '"\\u0001"',
    '"\\ud7ff"',
    '"\\ue000"',
    `"${charsFromCodePoint(0xfffd)}"`,
    `"a${charsFromCodePoint(0x7f)}"`,
    `"a${charsFromCodePoint(0x85)}"`,
    `"a${charsFromCodePoint(0x2028)}"`,
    `"a${charsFromCodePoint(0x1f)}"`,
    '"\\ud800"',
    '"\\udfff"',
    '"\\ud83d\\u0041"',
    '"\\udc00\\ud800"',
    `"a${charsFromCodePoint(0xe9).substring(0, 1)}"`,
  ]
  const strOut: string[] = [
    `str:${charsFromCodePoint(0xe9)}`,
    `str:${kana}`,
    `str:${charsFromCodePoint(0x1f600)}`,
    `str:${charsFromCodePoint(0x65e5)}`,
    `str:${charsFromCodePoint(1)}`,
    `str:${charsFromCodePoint(0xd7ff)}`,
    `str:${charsFromCodePoint(0xe000)}`,
    `str:${charsFromCodePoint(0xfffd)}`,
    "a quoted string is a JSON string; U+007F is a control character; write it as an escape @1",
    "a quoted string is a JSON string; U+0085 is a control character; write it as an escape @1",
    "a quoted string is a JSON string; U+2028 is a control character; write it as an escape @1",
    "a quoted string is a JSON string; U+001F is a control character; write it as an escape @1",
    "a quoted string is a JSON string; the escape for U+D800 is a surrogate without its pair @1",
    "a quoted string is a JSON string; the escape for U+DFFF is a surrogate without its pair @1",
    "a quoted string is a JSON string; the escape for U+D83D is a surrogate without its pair @1",
    "a quoted string is a JSON string; the escape for U+DC00 is a surrogate without its pair @1",
    "a quoted string is a JSON string; it is not well-formed UTF-8 @1",
  ]
  for (let i = 0; i < strIn.length; i++) {
    t.eqStr(`string ${i}`, litTestParse(strIn[i]), strOut[i])
  }
  t.eqStr("an unclosed string", litTestParse('"ab'), "not a literal @1")
  t.eqStr("bytes", litTestParse("[00 0f ff]"), "bytes:000fff")
  t.eqStr("no bytes", litTestParse("[]"), "bytes:")
  t.eqStr("adjacent pairs", litTestParse("[000f]"), "bytes:000f")
  t.ok("uppercase bytes are refused", litTestParse("[0F]").endsWith("@1"))
  t.ok("two spaces are refused", litTestParse("[00  0f]").startsWith("bytes are lowercase hex pairs"))
  t.eqStr("empty", litTestParse("(empty)"), "empty:")
  t.eqStr("null", litTestParse("null"), "null:")
  t.eqStr("true", litTestParse("true"), "bool: true")
  t.eqStr("a word starting with null", litTestParse("nullx"), "not a literal @1")
  t.eqStr("an int", litTestParse("-42"), "int:-42")
  t.eqStr("a big int", litTestParse("18446744073709551615"), "int:18446744073709551615")
  t.eqStr("an f64", litTestParse("-1.5e-3"), "f64:-1.5e-3")
  t.eqStr("NaN", litTestParse("NaN"), "f64:NaN")
  t.eqStr("-Infinity", litTestParse("-Infinity"), "f64:-Infinity")
  t.eqStr("a leading zero", litTestParse("042"), "not a literal @1")
  t.eqStr("1.", litTestParse("1."), "unexpected text after the value @2")
  t.eqStr("a concat", litTestParse('concat([00], "a")'), "concat: (bytes:00, str:a)")
  t.eqStr("a nested concat", litTestParse("concat(concat([00]))"), "concat does not nest; list every part @8")
  t.eqStr("an empty concat", litTestParse("concat()"), "concat needs at least one part @1")
  const bars = charsFromCodePoint(0x2016)
  t.eqStr("the double bar", litTestParse(`[00] ${bars} [01]`), "unexpected text after the value @6")
  t.eqStr("the double bar alone", litTestParse(`${bars} [01]`), `\`${bars}\` is not a literal; write concat(a, b) @1`)
  t.eqStr("a column counts characters", litTestCall(`f("${charsFromCodePoint(0xe9)}" x)`), "expected `,` or `)` @7")
  t.eqStr("a call", litTestCall("f(1, [00])"), "f(int:1, bytes:00)")
  t.eqStr("no arguments", litTestCall("f()"), "f()")
  t.eqStr("not a call", litTestCall("1f(1)"), "a call is `name(args...)` @1")
  t.eqStr("text after a call", litTestCall("f(1) x"), "unexpected text after the value @6")

  // A labelled int.
  t.eqStr("L = 42", litTestParse("L = 42"), "labelled-int:42 label=L hex=42")
  t.eqStr("L = 7", litTestParse("L = 7"), "labelled-int:7 label=L")
  t.eqStr("Out Len = -1", litTestParse("Out Len = -1"), "labelled-int:-1 label=Out Len")
  t.eqStr("L = 00 is bytes", litTestParse("L = 00"), "labelled:00 label=L")
  t.eqStr("L = 0b0b is bytes", litTestParse("L = 0b0b"), "labelled:0b0b label=L")
  t.eqStr(
    "a label as RFC 8439 prints one",
    litTestParse("32-bit fixed-common part = 07000000"),
    "labelled:07000000 label=32-bit fixed-common part",
  )
  t.eqStr(
    "a label as RFC 7748 prints one, with a comma-grouped count",
    litTestParse("After 1,000,000 iterations = 7c39"),
    "labelled:7c39 label=After 1,000,000 iterations",
  )
  t.eqStr(
    "a label as RFC 8032 prints one, with a parenthesised group",
    litTestParse("MESSAGE (length 1 byte) = 72"),
    "labelled-int:72 label=MESSAGE (length 1 byte) hex=72",
  )
  t.eqStr(
    "the comma and paren in a group do not split a call",
    litTestCall("f(K = 4c, M (after 1,000 runs) = 72, L = 0b)"),
    "f(labelled:4c label=K, labelled-int:72 label=M (after 1,000 runs) hex=72, labelled:0b label=L)",
  )
  t.eqStr(
    "a group with no comma in a call",
    litTestCall("f(SECRET KEY = 4c, MESSAGE (length 1 byte) = 72)"),
    "f(labelled:4c label=SECRET KEY, labelled-int:72 label=MESSAGE (length 1 byte) hex=72)",
  )
  t.eqStr("a group is not the first label word", litTestParse("(length 1 byte) = 72"), "not a literal @1")
  t.eqStr("a bare comma in a group is no label", litTestCall("f(K = 4c, M (length 1, byte) = 72)"), "not a literal @11")
  t.eqStr("a second group is no label", litTestParse("M (a) (b) = 72"), "not a literal @1")
  t.eqStr("an unclosed group is no label", litTestParse("M (length 1 byte = 72"), "not a literal @1")
  t.eqStr("an empty group is no label", litTestParse("M () = 72"), "not a literal @1")
  t.eqStr(
    "a group label in a call",
    litTestCall("f(A (x) = 01, B = 02)"),
    "f(labelled:01 label=A (x), labelled:02 label=B)",
  )
  t.eqStr(
    "a group label in a concat",
    litTestSettle("concat(M (x) = 01, [00])", "bytes"),
    "{concat:{hex:01 label:M (x)},{hex:00}}",
  )
  t.eqStr("a nested group is no label", litTestParse("M (a (b)) = 72"), "not a literal @1")
  t.eqStr(
    "a group with a comma-grouped count",
    litTestParse("M (after 1,000 runs) = 72"),
    "labelled-int:72 label=M (after 1,000 runs) hex=72",
  )
  // Labels as RFC 7748 Section 6.1 prints them: an apostrophe inside a word,
  // and one `, alias` whose word may join a group that holds `, `.
  const labelRows: string[][] = [
    ["Alice's private key, a = 0b0b", "labelled:0b0b label=Alice's private key, a"],
    ["Alice's public key, X25519(a, 9) = 0b0b", "labelled:0b0b label=Alice's public key, X25519(a, 9)"],
    ["Bob's private key, b = 0b0b", "labelled:0b0b label=Bob's private key, b"],
    ["Bob's public key, X25519(b, 9) = 0b0b", "labelled:0b0b label=Bob's public key, X25519(b, 9)"],
    ["Their shared secret, K = 0b0b", "labelled:0b0b label=Their shared secret, K"],
    ["Alice's key = 0b0b", "labelled:0b0b label=Alice's key"],
    ["key, X25519(a) = 0b0b", "labelled:0b0b label=key, X25519(a)"],
    ["key, f(a, b, c) = 0b0b", "labelled:0b0b label=key, f(a, b, c)"],
    ["key, f(a b) = 0b0b", "labelled:0b0b label=key, f(a b)"],
    ["key, f(1,000 runs, b) = 0b0b", "labelled:0b0b label=key, f(1,000 runs, b)"],
    ["M (x), m = 0b0b", "labelled:0b0b label=M (x), m"],
    ["'Alice key = 0b0b", "not a literal @1"],
    ["Alice' key = 0b0b", "not a literal @1"],
    ["Alice''s key = 0b0b", "not a literal @1"],
    ["Alice's' key = 0b0b", "not a literal @1"],
    ["Alice'9 key = 0b0b", "not a literal @1"],
    ["Alice 's key = 0b0b", "not a literal @1"],
    ["key,a = 0b0b", "not a literal @1"],
    ["key ,a = 0b0b", "not a literal @1"],
    ["key ,  a = 0b0b", "not a literal @1"],
    ["key, , a = 0b0b", "not a literal @1"],
    ["key,  a = 0b0b", "not a literal @1"],
    ["key, a, b = 0b0b", "not a literal @1"],
    ["key, = 0b0b", "not a literal @1"],
    ["key, a b = 0b0b", "not a literal @1"],
    ["key, 'a = 0b0b", "not a literal @1"],
    ["key, X25519(a,9) = 0b0b", "not a literal @1"],
    ["key, X25519(a, ) = 0b0b", "not a literal @1"],
    ["key, X25519(, a) = 0b0b", "not a literal @1"],
    ["key, X25519() = 0b0b", "not a literal @1"],
    ["key, X25519((a)) = 0b0b", "not a literal @1"],
    ["key, X25519(a, 9 = 0b0b", "not a literal @1"],
    ["key, X25519(a, 9) (b) = 0b0b", "not a literal @1"],
    ["key, X25519 (a, 9) = 0b0b", "not a literal @1"],
    ["key, X25519(a, 9)b = 0b0b", "not a literal @1"],
    ["M (a, 9) = 0b0b", "not a literal @1"],
    // At most one group: one in the words leaves none for the alias.
    ["M (x), f(a) = 0b0b", "not a literal @1"],
    ["M (a b), X25519(a, 9) = 0b0b", "not a literal @1"],
    ["M (x), a = 0b0b", "labelled:0b0b label=M (x), a"],
    ["Alice's'b private key = 0b0b", "labelled:0b0b label=Alice's'b private key"],
    ["key, a'b = 0b0b", "labelled:0b0b label=key, a'b"],
    ["key, f(1,000, b) = 0b0b", "not a literal @1"],
  ]
  for (let i = 0; i < labelRows.length; i++) {
    t.eqStr(`the label ${labelRows[i][0]}`, litTestParse(labelRows[i][0]), labelRows[i][1])
  }
  // Call labels as RFC 7914 Section 11 prints them: a group of `name=value`
  // pairs, `, ` apart, each value an integer or a quoted string.
  const groupMsg = literalsCallGroupMessage()
  const callRows: string[][] = [
    [
      'PBKDF2-HMAC-SHA-256 (P="passwd", S="salt", c=1, dkLen=64) = 55ac',
      'labelled:55ac label=PBKDF2-HMAC-SHA-256 (P="passwd", S="salt", c=1, dkLen=64)',
    ],
    ['S (P="") = 00', 'labelled:00 label=S (P="")'],
    ['S (P=" ~") = 00', 'labelled:00 label=S (P=" ~")'],
    ['S (P="a b)c, d=1") = 00', 'labelled:00 label=S (P="a b)c, d=1")'],
    ["S (dk_Len2=64) = 00", "labelled:00 label=S (dk_Len2=64)"],
    ["S (c=1) = 7", "labelled-int:7 label=S (c=1)"],
    ["S (c=1) x = 00", "labelled:00 label=S (c=1) x"],
    ['S (P="passwd, c=1) = 00', `${groupMsg} @4`],
    ['S (P="a\tb") = 00', `${groupMsg} @4`],
    [`S (P="a${charsFromCodePoint(0x7f)}") = 00`, `${groupMsg} @4`],
    [`S (P="${charsFromCodePoint(0xe9)}") = 00`, `${groupMsg} @4`],
    ['S (P="a", c=2, P="b") = 00', "the call label names `P` twice @16"],
    ["S (c=1, c=1) = 00", "the call label names `c` twice @9"],
    ["S (c=1,d=2) = 00", `${groupMsg} @7`],
    ["S (c=1 , d=2) = 00", `${groupMsg} @7`],
    ["S (c=1, d=) = 00", `${groupMsg} @9`],
    ["S (c=(1)) = 00", `${groupMsg} @4`],
    ["S (c=x) = 00", `${groupMsg} @4`],
    ["S (c=-1) = 00", `${groupMsg} @4`],
    ["S (c=1x) = 00", `${groupMsg} @7`],
    ["S (c=1, length 1 byte) = 00", `${groupMsg} @9`],
    ["S (c=1, =2) = 00", `${groupMsg} @9`],
    ["S (=1) = 00", "not a literal @1"],
    ["S (1c=1) = 00", "not a literal @1"],
    ["S (c-d=1) = 00", "not a literal @1"],
    ["S (c = 1) = 00", "not a literal @1"],
    ["S (a b=1) = 00", "not a literal @1"],
    ["S c=1 = 00", "not a literal @1"],
    ["S (c=1) (d=2) = 00", "not a literal @1"],
    ["S (x) (c=1) = 00", "not a literal @1"],
    ["key, X25519(c=1) = 00", "not a literal @1"],
  ]
  for (let i = 0; i < callRows.length; i++) {
    t.eqStr(`the call label ${callRows[i][0]}`, litTestParse(callRows[i][0]), callRows[i][1])
  }
  t.eqStr(
    "a call label's comma does not end the argument",
    litTestCall('f(S (P="a, b", c=1) = 00, K = 11)'),
    'f(labelled:00 label=S (P="a, b", c=1), labelled-int:11 label=K hex=11)',
  )
  // The comma ends the argument unless the alias after it is a label's.
  const split: string[][] = [
    ["f(Key = 00, b = 11)", "f(labelled:00 label=Key, labelled-int:11 label=b hex=11)"],
    ["f(NaN, a = 00)", "f(f64:NaN, labelled:00 label=a)"],
    ["f(Infinity, a = 00)", "f(f64:Infinity, labelled:00 label=a)"],
    ["f(-Infinity, a = 00)", "f(f64:-Infinity, labelled:00 label=a)"],
    ["f(1e5, a = 00)", "f(f64:1e5, labelled:00 label=a)"],
    ["f(1E5, a = 00)", "f(f64:1E5, labelled:00 label=a)"],
    ["f(true, a = 00)", "f(bool: true, labelled:00 label=a)"],
    ["f(null, a = 00)", "f(null:, labelled:00 label=a)"],
    ["f(1, a = 00)", "f(int:1, labelled:00 label=a)"],
    [
      "f(Alice's private key, a = 0b, Bob's public key, X25519(b, 9) = 0c)",
      "f(labelled:0b label=Alice's private key, a, labelled:0c label=Bob's public key, X25519(b, 9))",
    ],
  ]
  for (let i = 0; i < split.length; i++) {
    t.eqStr(`the call ${split[i][0]}`, litTestCall(split[i][0]), split[i][1])
  }
  t.eqStr(
    "a labelled empty value",
    litTestParse("MESSAGE (length 0 bytes) = (empty)"),
    "labelled: label=MESSAGE (length 0 bytes)",
  )
  t.eqStr(
    "a labelled empty value as []",
    litTestParse("MESSAGE (length 0 bytes) = []"),
    "labelled: label=MESSAGE (length 0 bytes)",
  )
  t.eqStr(
    "settled empty bytes",
    litTestSettle("MESSAGE (length 0 bytes) = (empty)", "bytes"),
    "{hex: label:MESSAGE (length 0 bytes)}",
  )
  t.eqStr(
    "72 settled where bytes go",
    litTestSettle("MESSAGE (length 1 byte) = 72", "bytes"),
    "{hex:72 label:MESSAGE (length 1 byte)}",
  )
  t.eqStr(
    "an empty value in a call",
    litTestCall("f(K = 9d, MESSAGE (length 0 bytes) = [])"),
    "f(labelled:9d label=K, labelled: label=MESSAGE (length 0 bytes))",
  )
  t.eqStr("text after (empty) is refused", litTestParse("M = (empty) x"), "unexpected text after the value @13")
  t.eqStr("a badly grouped number is no label word", litTestParse("After 1,00 iterations = 7c39"), "not a literal @1")
  t.eqStr("a bare number is no label", litTestParse("1,000 = 7c39"), "unexpected text after the value @2")
  t.eqStr("an int where an i32 goes", litTestSettle("L = 42", "i32"), "{int:42 label:L}")
  t.eqStr("an int where a u32 goes", litTestSettle("L = 42", "u32?"), "{int:42 label:L}")
  t.eqStr("hex where bytes go", litTestSettle("L = 42", "bytes"), "{hex:42 label:L}")
  t.eqStr("hex past the last parameter", litTestSettle("L = 42", null), "{hex:42 label:L}")
  t.eqStr("digits that are not pairs stay an int", litTestSettle("L = 7", "bytes"), "{int:7 label:L}")
  t.ok("the int base", (typeIntBase("u8?") ?? "") === "u8" && typeIntBase("bytes") === null)

  // Settling by type.
  t.eqStr("a string where bytes go", litTestSettle('"ab"', "bytes"), "{ascii:ab}")
  t.eqStr("a string where a string goes", litTestSettle('"ab"', "string?"), "{str:ab}")
  t.eqStr("a string where null goes", litTestSettle('"ab"', "null"), "{ascii:ab}")
  t.eqStr(
    "a string where an int goes",
    litTestSettle('"ab"', "u8"),
    'the types do not settle "ab": a quoted string goes where bytes or a string does, not u8',
  )
  t.eqStr(
    "a string past the last parameter",
    litTestSettle('"ab"', null),
    'the types do not settle "ab": a quoted string goes where bytes or a string does, not past the last parameter',
  )
  t.eqStr(
    "non-ASCII where bytes go",
    litTestSettle('"caf\\u00e9\\u0000"', "bytes"),
    'a quoted string is printable ASCII, tab, LF and CR only; "caf\\u00e9\\u0000" is not',
  )
  t.ok(
    "a control where bytes go",
    litTestSettle('"a\\u0000"', "bytes").startsWith("a quoted string is printable ASCII"),
  )
  // Where a string goes: any Unicode text but a control other than tab, LF and CR.
  const ctlRefused = "a quoted string is printable ASCII, tab, LF and CR only; "
  const strSettle: string[][] = [
    ['"caf\\u00e9"', `{str:caf${charsFromCodePoint(0xe9)}}`],
    ['"\\u65e5\\u672c"', `{str:${charsFromCodePoint(0x65e5)}${charsFromCodePoint(0x672c)}}`],
    ['"\\ud83d\\ude00"', `{str:${charsFromCodePoint(0x1f600)}}`],
    ['"a\\tb\\nc\\rd"', "{str:a\tb\nc\rd}"],
    ['"~\\u00a0"', `{str:~${charsFromCodePoint(0xa0)}}`],
    ['"caf\\u00e9\\u0000"', `${ctlRefused}"caf\\u00e9\\u0000" is not`],
    ['"\\u001f"', `${ctlRefused}"\\u001f" is not`],
    ['"\\u007f"', `${ctlRefused}"\\u007f" is not`],
    ['"\\u0085"', `${ctlRefused}"\\u0085" is not`],
    ['"\\u009f"', `${ctlRefused}"\\u009f" is not`],
    ['"\\u2028"', `${ctlRefused}"\\u2028" is not`],
  ]
  for (const row of strSettle) {
    t.eqStr(`settle ${row[0]} where a string goes`, litTestSettle(row[0], "string"), row[1])
  }
  t.eqStr("quote escapes", literalsQuote(`a"\\\n${charsFromCodePoint(0x1f600)}`), '"a\\"\\\\\\n\\ud83d\\ude00"')
  t.eqStr("an int where an f64 goes", litTestSettle("1", "f64"), "{f64:1 bits:3ff0000000000000}")
  t.eqStr("an f64", litTestSettle("-0.5", null), "{f64:-0.5 bits:bfe0000000000000}")
  t.eqStr(
    "an f64 past the largest",
    litTestSettle("1e309", "f64"),
    "1e309 is past the largest f64; write Infinity or -Infinity",
  )
  t.eqStr("a JSON-safe int", litTestSettle("9007199254740991", "u64"), "{int:9007199254740991}")
  t.eqStr("an int past 2^53 - 1 is quoted", litTestSettle("9007199254740992", "u64"), "{int:9007199254740992 quoted}")
  t.eqStr("empty", litTestSettle("(empty)", "bytes"), "{ascii:}")
  t.eqStr("false", litTestSettle("false", "bool"), "{bool:false}")
  t.eqStr("null", litTestSettle("null", "bytes?"), "{null}")
  t.eqStr("a concat", litTestSettle('concat([00], "a", 2 x 0b)', null), "{concat:{hex:00},{ascii:a},{hex:0b repeat:2}}")
  t.eqStr("a concat of an int", litTestSettle("concat(L = 7)", "bytes"), "a concat part is bytes, not an int")
  t.eqStr("a concat of a bool", litTestSettle("concat(true)", "bytes"), "a concat part is bytes, not bool")
  const intLit = new Literal(LitKind.Int, "1")
  t.ok("kind names", literalsKindOf(intLit) === "an int" && literalsKindOf(new Literal(LitKind.Hex, "00")) === "bytes")

  // Vectors.
  const fkn = litTestFn("f", ["key", "bytes", "n", "u32"], "bytes")
  t.eqStr(
    "by each parameter's type",
    litTestVector(fkn, "f(K = 42, L = 42)", "OKM = 10"),
    "{hex:42 label:K} {int:42 label:L} -> {hex:10 label:OKM}",
  )
  t.eqStr(
    "secret-bytes is bytes",
    litTestVector(litTestFn("g", ["k", "secret-bytes"], "string"), 'g("k")', '"v"'),
    "{ascii:k} -> {str:v}",
  )
  t.eqStr(
    "ints that do not fit",
    litTestVector(fkn, "f(K = 7, L = -1)", "[]"),
    "Call: argument 1 of f (key) is bytes, not an int 7\nCall: argument 2 of f (n) is u32, not an int -1",
  )
  t.eqStr(
    "bytes and out-of-range ints where an int goes",
    litTestVector(
      litTestFn("f", ["a", "i32", "b", "i32", "c", "u32"], "i32"),
      "f(L = 0a, L = 00, L = 4294967296)",
      "R = 07",
    ),
    [
      "Call: argument 1 of f (a) is i32, not bytes",
      "Call: argument 2 of f (b) is i32, not bytes (`L = 00` has a leading zero, so it is bytes)",
      "Call: argument 3 of f (c) is u32, not an int 4294967296",
      "Expected: f returns i32, not bytes (`R = 07` has a leading zero, so it is bytes)",
    ].join("\n"),
  )
  t.eqStr(
    "the argument count",
    litTestVector(fkn, 'f([00], 1, "x")', "[]"),
    [
      "Call: f takes 2 argument(s), not 3",
      'Call: the types do not settle "x": a quoted string goes where bytes or a string does, not past the last parameter',
    ].join("\n"),
  )
  t.eqStr("a bad expected value", litTestVector(fkn, "f([00], 1)", "true"), "Expected: f returns bytes, not bool")

  // Labelled refusals, with the column.
  for (const text of ["L = -0", "L = 4x", "L = ", "L = 42]", "L = 42.0", "L = 042"]) {
    t.eqStr(`refuses ${text}`, litTestParse(text), `${labelled} @1`)
  }
  t.eqStr("a labelled refusal in a call", litTestCall("f(1, L = 0A)"), `${labelled} @6`)

  // A repeated run.
  const ikm = "repeat:0b x22"
  t.eqStr("with the sign", litTestParse(`22 ${times} 0b`), ikm)
  t.eqStr("with x", litTestParse("22 x 0b"), ikm)
  t.eqStr("labelled", litTestParse(`IKM = 22 ${times} 0b`), "repeat:0b label=IKM x22")
  t.eqStr("no spaces", litTestParse(`22${times}0b`), ikm)
  t.eqStr("a space before", litTestParse(`22 ${times}0b`), ikm)
  t.eqStr("the largest", litTestParse(`${LITERALS_MAX_REPEAT / 2} ${times} 00ff`), "repeat:00ff x8388608")
  t.eqStr("a million, as RFC 6234 prints", litTestParse(`1000000 ${times} 61`), "repeat:61 x1000000")
  t.eqStr("the largest single byte", litTestParse(`${LITERALS_MAX_REPEAT} ${times} 61`), "repeat:61 x16777216")
  t.ok("the inline limit is under the cap", LITERALS_REPEAT_INLINE < LITERALS_MAX_REPEAT)
  // literalsRepeatText doubles: each count, odd and even, gives exactly that many copies.
  const counts: i32[] = [-1, 0, 1, 2, 3, 4, 5, 7, 8, 9, 1000, 1023, 1024, 1025]
  for (const c of counts) {
    let want = ""
    for (let i = 0; i < (c < 1 ? 1 : c); i++) {
      want = `${want}0b1c`
    }
    t.eqStr(`${c} copies`, literalsRepeatText("0b1c", c), want)
  }
  t.eqStr("a million bytes", `${literalsRepeatText("61", 1000000).length}`, "2000000")
  t.eqStr("settled", litTestSettle(`22 ${times} 0b`, "bytes"), "{hex:0b repeat:22}")
  t.eqStr("settled with its label", litTestSettle("IKM = 22 x 0b", "bytes"), "{hex:0b repeat:22 label:IKM}")
  t.eqStr(
    "in a concat",
    litTestSettle(`concat(2 ${times} 0b, K = 3 ${times} ff, [00])`, "bytes"),
    "{concat:{hex:0b repeat:2},{hex:ff repeat:3 label:K},{hex:00}}",
  )
  t.eqStr("in a call", litTestCall(`f(2 ${times} 0b,1 x 00)`), "f(repeat:0b x2, repeat:00 x1)")

  // Repeat refusals, with the column.
  const cases: string[] = [
    `0 ${times} 0b`,
    LITERALS_REPEAT_COUNT,
    "1",
    `-1 ${times} 0b`,
    LITERALS_REPEAT_COUNT,
    "1",
    `01 ${times} 0b`,
    LITERALS_REPEAT_COUNT,
    "1",
    `${LITERALS_MAX_REPEAT + 1} ${times} 0b`,
    LITERALS_REPEAT_SIZE,
    "1",
    `${LITERALS_MAX_REPEAT} ${times} 0b0b`,
    LITERALS_REPEAT_SIZE,
    "1",
    `100000000 ${times} 0b`,
    LITERALS_REPEAT_SIZE,
    "1",
    `99999999999 ${times} 0b`,
    LITERALS_REPEAT_SIZE,
    "1",
    `100000000000000000000 ${times} 0b`,
    LITERALS_REPEAT_SIZE,
    "1",
    `${specTestRepeat("9", 400)} ${times} 0b`,
    LITERALS_REPEAT_SIZE,
    "1",
    `IKM = 0 ${times} 0b`,
    LITERALS_REPEAT_COUNT,
    "7",
    `22 ${times} 0`,
    LITERALS_REPEAT_RUN,
    "6",
    `22 ${times} 0B`,
    LITERALS_REPEAT_RUN,
    "6",
    "22 x ",
    LITERALS_REPEAT_RUN,
    "6",
    `IKM = 22 ${times} 0b0`,
    LITERALS_REPEAT_RUN,
    "12",
  ]
  for (let i = 0; i + 2 < cases.length; i += 3) {
    t.eqStr(`refuses ${cases[i]}`, litTestParse(cases[i]), `${cases[i + 1]} @${cases[i + 2]}`)
  }
  t.eqStr("a bracketed run", litTestCall(`f(22 ${times} [0b])`), `${LITERALS_REPEAT_RUN} @8`)
  t.eqStr("a run ends at a space", litTestParse(`2 ${times} 0b 0b`), "unexpected text after the value @8")

  // Word arrays: what a bracket of words reads as, and what it refuses.
  const words: string[] = [
    "[0x11111111 0x22222222]",
    "words: words=0x11111111,0x22222222",
    "[11111111 22222222]",
    "bytes:1111111122222222 words=11111111,22222222",
    "[1111 2222]",
    "bytes:11112222 words=1111,2222",
    "[0x1111]",
    "words: words=0x1111",
    "[0x0123456789abcdef]",
    "words: words=0x0123456789abcdef",
    "[0123456789abcdef 0000000000000000]",
    "bytes:0123456789abcdef0000000000000000 words=0123456789abcdef,0000000000000000",
    "[0x11111111\t0x22222222]",
    `${LITERALS_WORDS} @1`,
    "[0x11111111  0x22222222]",
    `${LITERALS_WORDS} @1`,
    "[ 0x11111111 0x22222222]",
    `${LITERALS_WORDS} @1`,
    "[0x11111111 0x22222222 ]",
    `${LITERALS_WORDS} @1`,
    "[11111111  22222222]",
    `${LITERALS_WORDS} @1`,
    "[1111\t2222]",
    `${LITERALS_WORDS} @1`,
    "State = [0x11111111  0x22222222]",
    `${LITERALS_WORDS} @9`,
    "[00  0f]",
    `${LITERALS_BYTES} @1`,
    "State = [0x11111111]",
    "words: label=State words=0x11111111",
    "State = [11111111 22222222]",
    "words: label=State words=11111111,22222222",
    "State = [1111]",
    "words: label=State words=1111",
    // RFC 8439 §2.2.1 prints its expected state under "After applying
    // QUARTERROUND(2, 7, 8, 13)": a call joined to its group, commas inside,
    // with no alias before it, is not a label, so that value is written unlabelled.
    "Sample ChaCha State = [879531e0 c5ecf37d]",
    "words: label=Sample ChaCha State words=879531e0,c5ecf37d",
    "After applying QUARTERROUND(2, 7, 8, 13) = [879531e0 c5ecf37d]",
    "not a literal @1",
    "[879531e0 c5ecf37d]",
    "bytes:879531e0c5ecf37d words=879531e0,c5ecf37d",
    "[00 0f]",
    "bytes:000f",
    "[000f]",
    "bytes:000f words=000f",
    "[0x111111111]",
    `${LITERALS_WORDS} @1`,
    "[0x111111]",
    `${LITERALS_WORDS} @1`,
    "[0x1111111g]",
    `${LITERALS_WORDS} @1`,
    "[1111111g]",
    `${LITERALS_WORDS} @1`,
    "[0x1111111F]",
    `${LITERALS_WORDS} @1`,
    "[0X11111111]",
    `${LITERALS_WORDS} @1`,
    "[0x11111111 22222222]",
    `${LITERALS_WORDS} @1`,
    "[11111111 0x22222222]",
    `${LITERALS_WORDS} @1`,
    "[1111 22222222]",
    "bytes:111122222222",
    "[0x1111 0x22222222]",
    `${LITERALS_WORDS} @1`,
    "[111111111]",
    `${LITERALS_WORDS} @1`,
    "[00 0x11]",
    `${LITERALS_WORDS} @1`,
    "[0x]",
    `${LITERALS_WORDS} @1`,
    "[0F]",
    `${LITERALS_BYTES} @1`,
    "[0x11111111",
    `${LITERALS_BYTES} @1`,
    "State = [00 0f]",
    `${labelled} @1`,
    "State = [0x1111111]",
    `${LITERALS_WORDS} @9`,
    "[0x11111111] x",
    "unexpected text after the value @14",
  ]
  for (let i = 0; i + 1 < words.length; i += 2) {
    t.eqStr(`words: ${words[i]}`, litTestParseWords(words[i]), words[i + 1])
  }

  // Settling: a word type reads a bracket's words; any other type keeps bytes.
  const settle: string[] = [
    "[0x11111111 0x22222222]",
    "words32",
    "{words32:0x11111111,0x22222222}",
    "[0x11111111 0x22222222]",
    "bytes",
    "{words32:0x11111111,0x22222222}",
    "[11111111 22222222]",
    "words32",
    "{words32:11111111,22222222}",
    "[11111111 22222222]",
    "words32?",
    "{words32:11111111,22222222}",
    "[11111111 22222222]",
    "bytes",
    "{hex:1111111122222222}",
    "[11111111 22222222]",
    "words16",
    "{words32:11111111,22222222}",
    "[1111 2222]",
    "words16",
    "{words16:1111,2222}",
    "[0x0123456789abcdef]",
    "words64",
    "{words64:0x0123456789abcdef}",
    "[00 0f]",
    "words32",
    "{hex:000f}",
    "State = [11111111]",
    "words32",
    "{words32:11111111 label:State}",
    "State = [11111111]",
    "bytes",
    "{words32:11111111 label:State}",
  ]
  for (let i = 0; i + 2 < settle.length; i += 3) {
    t.eqStr(`settles ${settle[i]} at ${settle[i + 1]}`, litTestSettle(settle[i], settle[i + 1]), settle[i + 2])
  }

  // A literal of one kind where another goes, for every width and bytes.
  const kinds: string[] = ["bytes", "words16", "words32", "words64"]
  const samples: string[] = ["[00 0f]", "[0x1111 0x2222]", "[0x11111111 0x22222222]", "[0x1111111111111111]"]
  const read: string[] = [
    "{hex:000f}",
    "{words16:0x1111,0x2222}",
    "{words32:0x11111111,0x22222222}",
    "{words64:0x1111111111111111}",
  ]
  for (const want of kinds) {
    const fn = litTestFn("f", ["x", want], want)
    for (let i = 0; i < samples.length; i++) {
      const got = kinds[i]
      const r = litTestVector(fn, `f(${samples[i]})`, samples[i])
      const expect =
        got === want
          ? `${read[i]} -> ${read[i]}`
          : `Call: argument 1 of f (x) is ${want}, not ${got}\nExpected: f returns ${want}, not ${got}`
      t.eqStr(`${samples[i]} where ${want} goes`, r, expect)
    }
  }
  const optional = litTestFn("f", ["x", "words32?"], "words32?")
  t.eqStr("null where words32? goes", litTestVector(optional, "f(null)", "null"), "{null} -> {null}")
  t.eqStr(
    "words32 where words32? goes",
    litTestVector(optional, "f([0x11111111])", "[11111111]"),
    "{words32:0x11111111} -> {words32:11111111}",
  )
  const ints = litTestFn("f", ["x", "words32", "a", "i32"], "words32")
  t.eqStr(
    "a decimal i32 beside words",
    litTestVector(ints, "f([11111111], 7)", "[22222222]"),
    "{words32:11111111} {int:7} -> {words32:22222222}",
  )
  // A computed argument: a call of a plain function of the module whose result is the parameter's type.
  const sign = litTestFn("sign", ["key", "bytes", "h", "bytes"], "bytes")
  const digest = litTestFn("digest", ["msg", "bytes"], "bytes")
  const count = litTestFn("count", ["msg", "bytes"], "i32")
  const maybe = litTestFn("maybe", ["msg", "bytes"], "bytes?")
  const pick = litTestFn("pick", ["key", "bytes", "h", "bytes?"], "bytes")
  const keyed = litTestFn("keyed", ["key", "bytes", "h", "secret-bytes"], "bytes")
  const refFn = litTestFn("ref", ["msg", "bytes"], "bytes")
  refFn.module = "nish/crypto/sha256"
  const outFn = litTestFn("into", ["msg", "bytes"], "bytes")
  outFn.out = new OutBuffer()
  const seal = litTestFn("seal", ["msg", "bytes"], "secret-bytes")
  const fns: FnSig[] = [sign, digest, count, maybe, pick, keyed, refFn, outFn, seal]
  const rows = new LitTestRows()
  const at2 = "Call: argument 2 of"
  litTestRow(rows, sign, "sign([01], digest([02]))", "{hex:01} {call:digest({hex:02})} -> {hex:0e0f}")
  litTestRow(
    rows,
    sign,
    "sign(KEY = 01, digest(MESSAGE = 02))",
    "{hex:01 label:KEY} {call:digest({hex:02 label:MESSAGE})} -> {hex:0e0f}",
  )
  litTestRow(
    rows,
    sign,
    "sign(digest([02]), digest([03]))",
    "{call:digest({hex:02})} {call:digest({hex:03})} -> {hex:0e0f}",
  )
  litTestRow(rows, sign, 'sign([01], digest("ab"))', "{hex:01} {call:digest({ascii:ab})} -> {hex:0e0f}")
  litTestRow(rows, sign, "sign([01], nope([02]))", `${at2} sign: "nope" is not a function of the ts-interface block`)
  litTestRow(rows, sign, "sign([01], sign([02]))", `${at2} sign: sign takes 2 argument(s), not 1`)
  litTestRow(
    rows,
    sign,
    "sign([01], ref([02]))",
    `${at2} sign: ref is a reference function; a computed argument calls a function of the module under test`,
  )
  litTestRow(
    rows,
    sign,
    "sign([01], into([02]))",
    `${at2} sign: into writes an out-buffer, makes an object or projects one; a computed argument calls a plain function`,
  )
  litTestRow(rows, sign, "sign([01], count([02]))", `${at2} sign: count returns i32, not bytes`)
  litTestRow(rows, sign, "sign([01], seal([02]))", `${at2} sign: seal returns secret-bytes, not bytes`)
  litTestRow(rows, sign, "sign([01], digest([02], [03]))", `${at2} sign: digest takes 1 argument(s), not 2`)
  litTestRow(rows, sign, "sign([01], digest())", `${at2} sign: digest takes 1 argument(s), not 0`)
  litTestRow(rows, sign, "sign([01], digest(7))", `${at2} sign: argument 1 of digest (msg) is bytes, not an int 7`)
  litTestRow(rows, sign, "sign([01], digest(digest([02])))", `${LITERALS_CALL_PLACE} @19`)
  litTestRow(rows, sign, "sign([01], concat([02], digest([02])))", `${LITERALS_CALL_PLACE} @25`)
  litTestRow(
    rows,
    pick,
    "pick([01], maybe([02]))",
    `${at2} pick: a computed argument fills a plain parameter, not bytes?`,
  )
  litTestRow(rows, pick, "pick([01], digest([02]))", `${at2} pick: digest returns bytes, not bytes?`)
  litTestRow(
    rows,
    keyed,
    "keyed([01], seal([02]))",
    `${at2} keyed: a computed argument fills a plain parameter, not secret-bytes`,
  )
  const callOf = rows.fns
  const callIn = rows.calls
  const callOut = rows.outs
  for (let i = 0; i < callIn.length && i < callOut.length && i < callOf.length; i++) {
    t.eqStr(`computed: ${callIn[i]}`, litTestVectorIn(callOf[i], fns, callIn[i], "[0e0f]"), callOut[i])
  }
  t.eqStr(
    "a call in the Expected cell",
    litTestVectorIn(sign, fns, "sign([01], [02])", "digest([02])"),
    `Expected: ${LITERALS_CALL_PLACE} @1`,
  )
  t.eqStr(
    "a call where only one function is known",
    litTestVector(sign, "sign([01], digest([02]))", "[0e0f]"),
    'Call: argument 2 of sign: "digest" is not a function of the ts-interface block',
  )

  // A parameter's form: only "window" is a window.
  const wp = new Param()
  t.ok("a parameter with no form is not a window", !typesIsWindow(wp))
  wp.form = "window"
  t.ok("a window form is a window", typesIsWindow(wp))
  wp.form = "Window"
  t.ok("another form is not a window", !typesIsWindow(wp))
  return t.done()
}
