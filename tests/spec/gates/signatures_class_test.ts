import { Suite } from "nish/testing"
import { CheckContext } from "../../../src/spec/check"
import { contractParse } from "../../../src/spec/contract/read"
import { GateModuleSig, gateModuleClasses, gateSignatures } from "../../../src/spec/gates/signatures"

/** A contract whose class arguments and projections match the fixture module, or don't. */
const SIGNATURES_CLASS_C: string = `{
  "contract": "c1",
  "source": {"title": "T", "rfc": 9999},
  "target": {"module": "nish/m"},
  "requirements": [],
  "functions": [
    {"name": "sign", "params": [{"name": "alg", "type": "string"}, {"name": "secret", "type": "bytes"}, {"name": "msg", "type": "bytes"}], "returns": "bytes",
     "objects": [{"name": "key", "class": "HmacKey", "make": "jwtHmacKey", "at": 0, "count": 2}]},
    {"name": "signNew", "params": [{"name": "k", "type": "bytes"}, {"name": "msg", "type": "bytes"}], "returns": "bytes",
     "objects": [{"name": "key", "class": "HmacKey", "make": "new", "at": 0, "count": 1}]},
    {"name": "signMissing", "params": [{"name": "a", "type": "string"}], "returns": "bytes",
     "objects": [{"name": "key", "class": "HmacKey", "make": "missingKey", "at": 0, "count": 1}]},
    {"name": "signBad", "params": [{"name": "a", "type": "string"}], "returns": "bytes",
     "objects": [{"name": "key", "class": "HmacKey", "make": "badKey", "at": 0, "count": 1}]},
    {"name": "signNoClass", "params": [], "returns": "bytes",
     "objects": [{"name": "key", "class": "Missing", "make": "new", "at": 0, "count": 0}]},
    {"name": "signTwo", "params": [{"name": "n", "type": "u32"}, {"name": "alg", "type": "string"}, {"name": "secret", "type": "bytes"}, {"name": "msg", "type": "bytes"}], "returns": "bytes",
     "objects": [{"name": "key", "class": "HmacKey", "make": "jwtHmacKey", "at": 1, "count": 2}]},
    {"name": "signOrder", "params": [{"name": "n", "type": "u32"}, {"name": "alg", "type": "string"}, {"name": "secret", "type": "bytes"}, {"name": "msg", "type": "bytes"}], "returns": "bytes",
     "objects": [{"name": "key", "class": "HmacKey", "make": "jwtHmacKey", "at": 0, "count": 2}]},
    {"name": "tzifParse", "params": [{"name": "b", "type": "bytes"}, {"name": "at", "type": "i64"}], "returns": "i64",
     "project": {"class": "TzifZone", "call": ".offsetAt", "count": 1}},
    {"name": "tzifNamed", "params": [{"name": "b", "type": "bytes"}], "returns": "string",
     "project": {"class": "TzifZone", "call": "tzifZoneName", "count": 0}},
    {"name": "tzifNoMethod", "params": [{"name": "b", "type": "bytes"}], "returns": "string",
     "project": {"class": "TzifZone", "call": ".missing", "count": 0}},
    {"name": "tzifNoFn", "params": [{"name": "b", "type": "bytes"}], "returns": "string",
     "project": {"class": "TzifZone", "call": "zoneMissing", "count": 0}},
    {"name": "tzifWrong", "params": [{"name": "b", "type": "bytes"}, {"name": "at", "type": "i32"}], "returns": "i64",
     "project": {"class": "TzifZone", "call": ".offsetAt", "count": 1}},
    {"name": "tzifWrongFn", "params": [{"name": "b", "type": "bytes"}], "returns": "u32",
     "project": {"class": "TzifZone", "call": ".name", "count": 0}},
    {"name": "tzifPlain", "params": [{"name": "b", "type": "bytes"}, {"name": "at", "type": "i64"}], "returns": "i64",
     "project": {"class": "TzifZone", "call": ".offsetAt", "count": 1}},
    {"name": "tzifClassFn", "params": [{"name": "b", "type": "bytes"}], "returns": "bytes",
     "project": {"class": "TzifZone", "call": "zoneAsClass", "count": 0}},
    {"name": "tzifFnAt", "params": [{"name": "b", "type": "bytes"}, {"name": "at", "type": "i64"}], "returns": "i64",
     "project": {"class": "TzifZone", "call": "zoneOffsetAt", "count": 1}},
    {"name": "tzifFnAtWrong", "params": [{"name": "b", "type": "bytes"}, {"name": "at", "type": "i32"}], "returns": "i64",
     "project": {"class": "TzifZone", "call": "zoneOffsetAt", "count": 1}},
    {"name": "tzifFnAtMissing", "params": [{"name": "b", "type": "bytes"}], "returns": "i64",
     "project": {"class": "TzifZone", "call": "zoneOffsetAt", "count": 0}}
  ],
  "clauses": []
}`

/** One signature as text. */
const signaturesClassText = (s: GateModuleSig): string => `${s.name}(${s.params.join(", ")}): ${s.returns}`

/** The signatures gate on class arguments and projected results. */
export const main = (): i32 => {
  const t = new Suite("spec/gates/signatures_class")
  const parsed = gateModuleClasses(
    "export class K {\n  readonly a: u8[]\n  constructor(k: u8[], n: i32) { if (n > 0) { this.a = k } }\n  get(i: i32): u8 { return this.a[i] }\n  inner(): void { const f = (): i32 => { return 1 } }\n}\nexport const k = (): u8 => 0\nclass Hidden {\n  h(): i32 { return 0 }\n}\nexport class Empty {}\n",
  )
  t.eqLines(
    "parsed classes",
    parsed.map((s: GateModuleSig): string => signaturesClassText(s)),
    ["K.constructor(u8[], i32): K", "K.get(i32): u8", "K.inner(): void"],
  )
  t.ok("no class", gateModuleClasses("export const a = (): i32 => 0").length === 0)

  const ctx = new CheckContext("contracts/c1.json", ".")
  ctx.contract = contractParse(SIGNATURES_CLASS_C, "c1").expect("parse")
  ctx.moduleFile = "tests/fixtures/class-sig/module.txt"
  t.eqLines("findings", gateSignatures(ctx), [
    "signMissing: signMissing(key) is built by missingKey, but nish/m does not export missingKey",
    "signBad: signBad(key) is built by badKey, declared (string) -> HmacKey, but nish/m has (string): u8[]",
    "signNoClass: signNoClass(key) is built by new Missing, but nish/m exports no class Missing with a constructor",
    "signOrder: declared (HmacKey, bytes, bytes) -> bytes, but nish/m has (u32, HmacKey, u8[]): u8[]",
    "signOrder: signOrder(key) is built by jwtHmacKey, declared (u32, string) -> HmacKey, but nish/m has (string, u8[]): HmacKey | null",
    "tzifNoMethod: tzifNoMethod is read back by .missing, but nish/m exports no class TzifZone with that method",
    "tzifNoFn: tzifNoFn is read back by zoneMissing, but nish/m does not export zoneMissing",
    "tzifWrong: tzifWrong is read back by .offsetAt, declared (i32) -> i64, but nish/m has (i64): i64",
    "tzifWrongFn: tzifWrongFn is read back by .name, declared () -> u32, but nish/m has (): string",
    "tzifPlain: declared (bytes) -> TzifZone, but nish/m has (u8[]): u32",
    "tzifClassFn: tzifClassFn is read back by zoneAsClass, declared (TzifZone) -> bytes, but nish/m has (TzifZone): TzifZone",
    "tzifFnAtWrong: tzifFnAtWrong is read back by zoneOffsetAt, declared (TzifZone, i32) -> i64, but nish/m has (TzifZone, i64): i64",
    "tzifFnAtMissing: tzifFnAtMissing is read back by zoneOffsetAt, declared (TzifZone) -> i64, but nish/m has (TzifZone, i64): i64",
  ])
  return t.done()
}
