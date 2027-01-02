import { Suite } from "nish/testing"
import { split } from "nish/text"
import { IrNish, irNishObtain } from "../../../src/prove/ir/nish"
import {
  IR_NISH_MAX_LENGTH,
  IrNishType,
  irNishFacts,
  irNishMayShare,
  irNishMembers,
  irNishType,
  irNishTypes,
} from "../../../src/prove/ir/nishfacts"
import { irBodyRead } from "../../../src/prove/ir/textbody"
import { IrBody, IrFact, IrFactKind, IrFunction, IrLength } from "../../../src/prove/ir/types"
import { ProveFn, ProveProgram } from "../../../src/prove/program"
import { proveLoad } from "../../../src/prove/prove"

const NISH: string = ".nish/bin/nish"
const CALLS: string = "tests/fixtures/prove-ir/nish/calls.ts"

const fnOf = (program: ProveProgram, name: string): ProveFn => {
  for (const m of program.modules) {
    const f = m.fn(name)
    if (f !== null) {
      return f
    }
  }
  panic(`no function ${name}`)
}

class Read {
  ir: IrFunction
  body: IrBody
  constructor(ir: IrFunction, body: IrBody) {
    this.ir = ir
    this.body = body
  }
}

const readOf = (ir: IrNish, symbol: string): Read => {
  const m = ir.defining(symbol).expect("the function is in the IR")
  for (const f of m.functions) {
    if (f.name === symbol) {
      return new Read(f, irBodyRead(m, f).expect("the body reads"))
    }
  }
  panic(`no @${symbol}`)
}

const kindOf = (k: IrFactKind): string =>
  k === IrFactKind.Int ? "int" : k === IrFactKind.Bool ? "bool" : k === IrFactKind.Enum ? "enum" : "array"

/** `name kind sign+bits min..max {members} ro =others`, each part only when it says something. */
const shown = (f: IrFact): string => {
  const members = f.members.length > 0 ? ` {${f.members.join(",")}}` : ""
  const others = f.mayBe.length > 0 ? ` =${f.mayBe.join(",")}` : ""
  const sign = f.signed ? "i" : "u"
  const length =
    f.kind === IrFactKind.Array && !(f.length === IrLength.Own && f.maxLength === IR_NISH_MAX_LENGTH) ? " length?" : ""
  return `${f.name} ${kindOf(f.kind)} ${sign}${f.bits} ${f.min}..${f.max}${members}${f.readonly ? " ro" : ""}${others}${length}`
}

const factsOf = (program: ProveProgram, fn: ProveFn, r: Read): string => {
  const facts = irNishFacts(program, fn, r.ir, r.body)
  if (facts.isErr()) {
    return facts.error
  }
  const parts: string[] = []
  for (const f of facts.value.params) {
    parts.push(shown(f))
  }
  return parts.join(" | ")
}

const I32: string = "-2147483648..2147483647"
const I64: string = "-9223372036854775808..9223372036854775807"
const U64: string = "0..18446744073709551615"

const typeOf = (program: ProveProgram, fn: ProveFn, written: string): IrNishType => {
  const type = irNishType(program, fn, written)
  if (type === null) {
    panic(`no type ${written}`)
  }
  return type
}

const row = (t: Suite, name: string, got: string, want: string): void => {
  if (!t.ok(name, got === want)) {
    console.error(`  got  ${got}\n  want ${want}`)
  }
}

export const main = (): i32 => {
  const t = new Suite("prove/ir/nishfacts")
  const program = proveLoad(NISH, CALLS).expect("calls.ts loads")
  const ir = irNishObtain(NISH, CALLS).expect("calls.ts has IR")

  const facts: string[][] = [
    ["swapIn", `buf array u8 0..255 | at int i32 ${I32} | v int u8 0..255`],
    ["copyPlus", `from array u8 0..255 ro =to | to array u8 0..255 =from | other array i32 ${I32}`],
    [
      "scalars",
      `a int i32 ${I32} | b int i64 ${I64} | c int u8 0..255 | d int u16 0..65535 | e int u32 0..4294967295 | f int u64 ${U64} | g bool u1 0..1 | h int i32 -2..5`,
    ],
    ["nextKind", "k enum i32 -3..9 {0,-3,4,9} | ks array i32 -3..9 | mode enum i32 0..1 {0,1}"],
    [
      "fill",
      `a array i32 ${I32} =f | b array u16 0..65535 | c array u64 ${U64} | d array u8 0..1 | e array i32 1..9 ro | f array i32 ${I32} =a`,
    ],
    ["three", "a array u8 0..255 =b,c | b array u8 0..255 =a,c | c array u8 0..255 ro =a,b"],
    // No member is 0, which a new array is filled with.
    ["dup", "d enum i32 0..2 {0,1,2} | ds array i32 0..2"],
    ["below", "b enum i32 -7..0 {0,-7,-2} | bs array i32 -7..0"],
    ["hidden", "h enum i32 0..0 {0}"],
    ["alias", "k enum i32 0..1 {0,1} | ks array i32 0..1"],
    ["noise", ""],
    ["twice", `n int i32 ${I32}`],
  ]
  for (const r of facts) {
    const fn = fnOf(program, r[0])
    row(t, `the facts of ${r[0]}`, factsOf(program, fn, readOf(ir, fn.symbol)), r[1])
  }

  const unknown: string[][] = [
    ["text", "s", "string"],
    ["real", "x", "f64"],
    ["nested", "xss", "u8[][]"],
    ["maybe", "xs", "u8[] | null"],
    ["named", "n", "Name"],
    ["twin", "t", "Twin"],
    ["far", "t", "Twin"],
    ["any<Kind>", "ks", "Kind[]"],
  ]
  const plain = readOf(ir, "twice")
  for (const r of unknown) {
    const fn = fnOf(program, r[0])
    const want = `UNSUPPORTED parameter ${r[1]} of ${r[0]}: vector knows no facts about ${r[2]}`
    const types = irNishTypes(program, fn)
    row(t, `${r[2]} in ${r[0]} has no known facts`, types.isErr() ? types.error : "read", want)
    plain.ir.name = fn.symbol
    row(t, `${r[0]} gets no facts at all`, factsOf(program, fn, plain), want)
  }

  const types: string[][] = [
    ["u8", "u8 8 u8 0..255"],
    ["readonly i64[]", `i64 64 i64 ${I64} [] ro`],
    ["u32[]", "u32 32 u32 0..4294967295 []"],
    ["boolean", "boolean 8 u8 0..1"],
    ["integer<0, 5>", "integer<0, 5> 32 i32 0..5"],
    ["integer<-2147483648, 2147483647>", `integer<-2147483648, 2147483647> 32 i32 ${I32}`],
    ["Kind", "Kind 32 i32 -3..9"],
    ["enum Kind", "Kind 32 i32 -3..9"],
    ["readonly Kind[]", "Kind 32 i32 -3..9 [] ro"],
    ["", "none"],
    ["[]", "none"],
    ["i8", "none"],
    ["number", "none"],
    ["readonly u8", "none"],
    ["readonly readonly u8[]", "none"],
    ["u8[][]", "none"],
    ["u8[] | null", "none"],
    ["Set<u8>", "none"],
    ["integer<0>", "none"],
    ["integer<0, 5, 6>", "none"],
    ["integer<0, x>", "none"],
    ["integer<x, 5>", "none"],
    ["integer<0, 2147483648>", "none"],
    ["integer<-2147483649, 0>", "none"],
    ["integer<0, 5", "none"],
    ["xinteger<0, 5>", "none"],
    ["Nobody", "none"],
  ]
  const swapIn = fnOf(program, "swapIn")
  for (const r of types) {
    const type = irNishType(program, swapIn, r[0])
    const text =
      type === null
        ? "none"
        : `${type.written} ${type.width()} ${type.base} ${type.min}..${type.max}${type.array ? " []" : ""}${type.readonly ? " ro" : ""}`
    row(t, `the type '${r[0]}'`, text, r[1])
  }
  t.ok("a type parameter hides an enum of its name", irNishType(program, fnOf(program, "any<i32>"), "Kind") === null)

  const dup = program.enumOf("enum Dup")
  t.ok("an enum's values are 0 and each member's once", dup !== null && irNishMembers(dup).join(" ") === "0 1 2")

  const has: string[][] = [
    ["u8", "0 255", "-1 256 00 +1 x 1.0"],
    ["u64", "18446744073709551615 9223372036854775808", "-1 18446744073709551616"],
    ["i64", "-9223372036854775808 9223372036854775807", "9223372036854775808"],
    ["boolean", "0 1", "2 true"],
    ["integer<-2, 5>", "-2 0 5", "-3 6"],
    ["Kind", "0 -3 4 9", "-2 1 5 10 -4"],
    ["Kind[]", "0 9", "1"],
  ]
  for (const r of has) {
    const type: IrNishType = typeOf(program, swapIn, r[0])
    for (const v of split(r[1], " ")) {
      t.ok(`${v} is a value of ${r[0]}`, type.has(v))
    }
    for (const v of split(r[2], " ")) {
      t.ok(`${v} is no value of ${r[0]}`, !type.has(v))
    }
    t.ok(`nothing is no value of ${r[0]}`, !type.has(""))
  }

  const share: string[][] = [
    ["u8[]", "u8[]", "yes"],
    ["u8[]", "readonly u8[]", "yes"],
    ["u8[]", "boolean[]", "no"],
    ["i32[]", "Kind[]", "no"],
    ["i32[]", "u32[]", "no"],
    ["u8", "u8", "no"],
    ["u8[]", "u8", "no"],
    ["u8", "u8[]", "no"],
  ]
  for (const r of share) {
    const a: IrNishType = typeOf(program, swapIn, r[0])
    const b: IrNishType = typeOf(program, swapIn, r[1])
    row(t, `${r[0]} and ${r[1]} may be one array`, irNishMayShare(a, b) ? "yes" : "no", r[2])
  }

  // Each way the source and the IR can disagree, made by changing one of them.
  const body = readOf(ir, "swapIn")
  const names = body.body.params
  row(
    t,
    "another function's IR is refused",
    factsOf(program, swapIn, readOf(ir, "three")),
    "the IR is of @three, and swapIn compiles to @swapIn",
  )
  body.body.params = ["buf", "", "v"]
  row(
    t,
    "a parameter the IR does not name is refused",
    factsOf(program, swapIn, body),
    "the IR does not say which parameter of swapIn its parameter 2 is",
  )
  body.body.params = ["buf", "v", "at"]
  row(
    t,
    "two parameters the other way round are refused",
    factsOf(program, swapIn, body),
    "parameter 2 of swapIn is at in the source and v in the IR",
  )
  body.body.params = ["buf", "at"]
  row(t, "a name too few is refused", factsOf(program, swapIn, body), "the IR names 2 of the 3 parameters of swapIn")
  body.body.params = names
  const first = body.ir.params[0]
  const second = body.ir.params[1]
  const third = body.ir.params[2]
  body.ir.params = [first, second]
  row(
    t,
    "a parameter too few is refused",
    factsOf(program, swapIn, body),
    "swapIn has 3 parameters in the source and 2 in the IR",
  )
  body.ir.params = [first, third, second]
  row(
    t,
    "an integer of another width is refused",
    factsOf(program, swapIn, body),
    "parameter at of swapIn is not passed in the IR as i32 is",
  )
  body.ir.params = [second, second, third]
  row(
    t,
    "an integer for an array is refused",
    factsOf(program, swapIn, body),
    "parameter buf of swapIn is not passed in the IR as u8[] is",
  )
  body.ir.params = [first, first, third]
  row(
    t,
    "an array for an integer is refused",
    factsOf(program, swapIn, body),
    "parameter at of swapIn is not passed in the IR as i32 is",
  )
  const text = readOf(ir, "text")
  body.ir.params = [text.ir.params[0], second, third]
  row(
    t,
    "a pointer to something else for an array is refused",
    factsOf(program, swapIn, body),
    "parameter buf of swapIn is not passed in the IR as u8[] is",
  )
  body.ir.params = [first, second, third]
  swapIn.types = ["u8[]", "i32"]
  row(
    t,
    "a type too few is refused",
    factsOf(program, swapIn, body),
    "the compiler gives swapIn 3 parameters and 2 types",
  )
  return t.done()
}
