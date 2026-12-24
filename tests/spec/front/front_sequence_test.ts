import { Suite } from "nish/testing"
import { ClassSig, FnSig } from "../../../src/spec/contract/types"
import { frontParseInterface } from "../../../src/spec/front/front"

// A class block of a ts-interface: the constructor and methods a sequence of
// calls uses, and each refusal with its place next to the form it is one
// character or one word away from.

/** One signature: its name, parameters and result. */
const frontSeqSig = (f: FnSig): string => {
  const params: string[] = []
  for (const p of f.params) {
    params.push(`${p.name}: ${p.type}`)
  }
  return `${f.name}(${params.join(", ")}): ${f.returns}`
}

/** One class: its construction, then its methods in order. */
const frontSeqClass = (x: ClassSig): string => {
  const params: string[] = []
  for (const p of x.make.params) {
    params.push(`${p.name}: ${p.type}`)
  }
  const out: string[] = [`new ${x.make.name}(${params.join(", ")})`]
  for (const m of x.methods) {
    out.push(frontSeqSig(m))
  }
  return out.join("; ")
}

/** What parsing `text` after the module line gives, or the refusal at its place. */
const frontSeqParse = (text: string): string => {
  const r = frontParseInterface(`// module: nish/m\n${text}`)
  if (r.isErr()) {
    const e = r.error
    return e.length === 1 ? `${e[0].message} @${e[0].line}:${e[0].col}` : `${e.length} refusals`
  }
  const out: string[] = []
  for (const f of r.value.functions) {
    out.push(frontSeqSig(f))
  }
  for (const x of r.value.classes) {
    out.push(frontSeqClass(x))
  }
  return out.join(" ; ")
}

export const main = (): i32 => {
  const t = new Suite("spec/front sequence")
  const rows: string[][] = [
    // Read as declared.
    [
      "export class H { constructor(n: i32); add(b: u8[]): void; sum(): u8[] }",
      "new H(n: i32); add(b: bytes): void; sum(): bytes",
    ],
    [
      "export class H { constructor(n: i32); add(b: u8[]): void; sum(): u8[]; }",
      "new H(n: i32); add(b: bytes): void; sum(): bytes",
    ],
    ["export class H { sum(): u8[] }", "new H(); sum(): bytes"],
    ["export class H { constructor(); sum(): u8[] | null }", "new H(); sum(): bytes?"],
    [
      "export function f(): i32\nexport class H { sum(): i32 }\nexport function g(): i32",
      "f(): i32 ; g(): i32 ; new H(); sum(): i32",
    ],
    ["export class H { sum(): i32 }\nexport class K { sum(): i32 }", "new H(); sum(): i32 ; new K(); sum(): i32"],
    ["export class H {\n  // The total.\n  sum(): i32 // of all\n}", "new H(); sum(): i32"],
    [
      "export class H { sum(): i32 }\n// module: nish/other\nexport function g(): i32",
      "g(): i32 ; new H(); sum(): i32",
    ],
    // The constructor.
    [
      "export class H { constructor(); constructor(n: i32); sum(): i32 }",
      "`H` declares one constructor, before its methods @2:33",
    ],
    ["export class H { sum(): i32; constructor() }", "`H` declares one constructor, before its methods @2:30"],
    // Methods.
    ["export class H { sum(): i32; sum(n: i32): i32 }", "`H.sum` is declared twice @2:30"],
    ["export class H { sum(): i32; sums(n: i32): i32 }", "new H(); sum(): i32; sums(n: i32): i32"],
    ["export class H { }", "`H` declares no method, so no step can call it @2:18"],
    ["export class H { constructor(n: i32) }", "`H` declares no method, so no step can call it @2:38"],
    [
      "export class H { sum(): i32 { return 1 } }",
      "a ts-interface declares signatures only; remove the body of `H.sum` @2:29",
    ],
    [
      "export class H { constructor() { } sum(): i32 }",
      "a ts-interface declares signatures only; remove the body of `H.constructor` @2:32",
    ],
    ["export class H { sum(): i32 add(): void }", "expected `;`, got `add` @2:29"],
    [
      "export class H { sum(): i32 /* i.e. all */ }",
      "`H.sum`: a method's result is one plain value and takes no comment @2:29",
    ],
    [
      "export class H { sum(): K }",
      "`K` is not a ts-interface type; use u8[], string, boolean, i8, i16, i32, i64, u8, u16, u32, u64, f64, Secret<u8[]>, u16[], u32[], u64[], each optionally `| null` @2:25",
    ],
    [
      "export class H { sum(): Widget[] }",
      "`Widget[]` is not a ts-interface type; use u8[], string, boolean, i8, i16, i32, i64, u8, u16, u32, u64, f64, Secret<u8[]>, u16[], u32[], u64[], each optionally `| null` @2:25",
    ],
    ["export class H { sum() }", "expected `:`, got `}` @2:24"],
    // Parameters.
    ["export class H { add(k: K): void }", "`k` is a class, K: these parameters are plain values @2:25"],
    ["export class H { constructor(k: K); sum(): i32 }", "`k` is a class, K: these parameters are plain values @2:33"],
    ["export class H { add(a: i32, a: i32): void }", "`add` has two parameters named `a` @2:30"],
    ["export class H { add(a: i32, b: i32): void }", "new H(); add(a: i32, b: i32): void"],
    [
      "export class H { add(a: void): void }",
      "`void` is not a ts-interface type; use u8[], string, boolean, i8, i16, i32, i64, u8, u16, u32, u64, f64, Secret<u8[]>, u16[], u32[], u64[], each optionally `| null` @2:25",
    ],
    [
      "export class H { add(a: u8[] /* out[4] */): void }",
      "`add(a)`: a parameter here is one plain value and takes no comment @2:30",
    ],
    [
      "export class H { constructor(a: u8[] /* secret */); sum(): i32 }",
      "`H(a)`: a parameter here is one plain value and takes no comment @2:38",
    ],
    // Names and places.
    ["export class h { sum(): i32 }", "`h` is not a class name: it starts with a capital @2:14"],
    ["export class H { sum(): i32 }\nexport class H { add(): i32 }", "`H` is declared twice @3:14"],
    [
      "export function f(): i32\n// module: nish/other\nexport class H { sum(): i32 }",
      "`H` is after `// module: nish/other`: only the module under test, nish/m, declares a class @4:14",
    ],
    [
      "export class H {\n  sum(): i32;\n  // module: nish/other\n  add(): i32\n}",
      "a module line goes between signatures, on its own line; move it out of this one @4:3",
    ],
    // A function still returns a value.
    [
      "export function f(): void",
      "`void` is not a ts-interface type; use u8[], string, boolean, i8, i16, i32, i64, u8, u16, u32, u64, f64, Secret<u8[]>, u16[], u32[], u64[], each optionally `| null` @2:22",
    ],
    ["class H { sum(): i32 }", "expected `export`, got `class` @2:1"],
  ]
  for (const r of rows) {
    t.eqStr(r[0], frontSeqParse(r[0]), r[1])
  }
  return t.done()
}
