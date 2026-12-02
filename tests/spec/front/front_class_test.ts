import { Suite } from "nish/testing"
import { FnSig } from "../../../src/spec/contract/types"
import { frontParseInterface } from "../../../src/spec/front/front"

// A class parameter's /* make */ and a class result's /* project */, read by
// the ts-interface front: what each gives, and each refusal with its place.

/** One signature as the contract holds it: params, objects, projection and result. */
const frontClassSig = (f: FnSig): string => {
  const params: string[] = []
  for (const p of f.params) {
    params.push(`${p.name}: ${p.type}`)
  }
  const objs: string[] = []
  const os = f.objects
  if (os !== null) {
    for (const o of os) {
      objs.push(`${o.name}=${o.className}@${o.at}+${o.count} by ${o.make}`)
    }
  }
  const pj = f.project
  const proj = pj === null ? "-" : `${pj.className} ${pj.call} +${pj.count}`
  return `${f.name}(${params.join(", ")}): ${f.returns} [${objs.join("; ")}] {${proj}}`
}

/** What parsing `text` gives: each signature, or the refusal at its place. */
const frontClassParse = (text: string): string => {
  const r = frontParseInterface(`// module: nish/m\n${text}`)
  if (r.isErr()) {
    const e = r.error
    return e.length === 1 ? `${e[0].message} @${e[0].line}:${e[0].col}` : `${e.length} refusals`
  }
  const out: string[] = []
  for (const f of r.value.functions) {
    out.push(frontClassSig(f))
  }
  return out.join(" ; ")
}

export const main = (): i32 => {
  const t = new Suite("spec/front class")
  const ok: string[][] = [
    [
      "export function sign(key: HmacKey /* make jwtHmacKey(alg: string, secret: u8[]) */, msg: u8[]): u8[]",
      "sign(alg: string, secret: bytes, msg: bytes): bytes [key=HmacKey@0+2 by jwtHmacKey] {-}",
    ],
    [
      "export function sign(msg: u8[], key: HmacKey /* make new HmacKey(k: u8[]) */): u8[]",
      "sign(msg: bytes, k: bytes): bytes [key=HmacKey@1+1 by new] {-}",
    ],
    [
      "export function derive(s: Scratch /* make scratchNew() */, ikm: u8[]): u8[]",
      "derive(ikm: bytes): bytes [s=Scratch@0+0 by scratchNew] {-}",
    ],
    [
      "export function zone(tzif: u8[]): TzifZone | null /* project .offsetAt(at: i64): i64 */",
      "zone(tzif: bytes, at: i64): i64 [] {TzifZone .offsetAt +1}",
    ],
    [
      "export const zone = (tzif: u8[]): TzifZone /* project zoneName(): string */",
      "zone(tzif: bytes): string [] {TzifZone zoneName +0}",
    ],
    [
      "export function f(a: A /* make aNew(x: i32,) */, b: B /* make new B() */): C /* project .v(y: u8): boolean */",
      "f(x: i32, y: u8): bool [a=A@0+1 by aNew; b=B@1+0 by new] {C .v +1}",
    ],
  ]
  for (const row of ok) {
    t.eqStr(`reads ${row[0]}`, frontClassParse(row[0]), row[1])
  }
  const no: string[][] = [
    [
      "export function f(key: HmacKey, m: u8[]): u8[]",
      "`f(key)` is a class, HmacKey; say how the test builds it, like /* make makeHmacKey(key: u8[]) */ or /* make new HmacKey(key: u8[]) */ @2:31",
    ],
    [
      "export function f(key: HmacKey // make k(a: i32)\n): u8[]",
      "`f(key)` is a class, HmacKey; say how the test builds it, like /* make makeHmacKey(key: u8[]) */ or /* make new HmacKey(key: u8[]) */ @2:32",
    ],
    [
      "export function f(key: HmacKey /* build k(a: i32) */): u8[]",
      "`f(key)` is a class, HmacKey; say how the test builds it, like /* make makeHmacKey(key: u8[]) */ or /* make new HmacKey(key: u8[]) */ @2:32",
    ],
    [
      "export function f(key: HmacKey /* make new Other(a: i32) */): u8[]",
      "`f(key)` is a class, HmacKey: in /* make */, new Other builds no HmacKey; write new HmacKey @2:32",
    ],
    [
      "export function f(key: HmacKey /* make k(a: number) */): u8[]",
      "`f(key)` is a class, HmacKey: in /* make */, `number` is not a ts-interface type; use",
    ],
    [
      "export function f(key: HmacKey /* make k(a: Other) */): u8[]",
      "`f(key)` is a class, HmacKey: in /* make */, `a` is a class, Other: these parameters are plain values @2:32",
    ],
    [
      "export function f(a: i32, key: HmacKey /* make k(a: i32) */): u8[]",
      "`f(key)` is a class, HmacKey: in /* make */, `f` has two parameters named `a` @2:40",
    ],
    [
      "export function f(key: HmacKey /* make k(a: i32) extra */): u8[]",
      "`f(key)` is a class, HmacKey: in /* make */, nothing goes after the signature, not `extra` @2:32",
    ],
    ["export function f(key: HmacKey /* make k a: i32) */): u8[]", "`f(key)` is a class, HmacKey: in /* make */,"],
    ["export function f(key: HmacKey /* make */): u8[]", "`f(key)` is a class, HmacKey: in /* make */,"],
    [
      "export function f(m: u8[]): Zone",
      "`f` returns a class, Zone; say how the test reads it back, like /* project .toBytes(): u8[] */ @2:33",
    ],
    [
      "export function f(m: u8[]): Zone /* project .at(t: i64): Other */",
      "`f` returns a class, Zone: in /* project */, .at returns a class, Other; a projection returns a plain type @2:34",
    ],
    [
      "export function f(m: u8[]): Zone /* project .at(t: i64): Other | null */",
      "`f` returns a class, Zone: in /* project */, .at returns a class, Other | null; a projection returns a plain type @2:34",
    ],
    [
      "export function f(m: u8[]): Zone /* project .at(m: i64): i64 */",
      "`f` returns a class, Zone: in /* project */, `f` has two parameters named `m` @2:34",
    ],
    ["export function f(m: u8[]): Zone /* project .at(t: i64) */", "`f` returns a class, Zone: in /* project */,"],
  ]
  for (const row of no) {
    const got = frontClassParse(row[0])
    t.ok(`refuses ${row[0]}: ${got}`, got.startsWith(row[1]))
  }
  // A lower-case type is not a class: the plain refusal stands.
  t.ok(
    "a lower-case unknown type is no class",
    frontClassParse("export function f(a: zone): i32").indexOf("is not a ts-interface type") >= 0,
  )
  return t.done()
}
