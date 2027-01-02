import { readFileSync } from "nish:fs"
import { Suite } from "nish/testing"
import { replaceAll } from "nish/text"
import { SampleTable } from "../../../src/spec/check"
import { contractParse } from "../../../src/spec/contract/read"
import { Contract, FnSig } from "../../../src/spec/contract/types"
import {
  classesCallArgs,
  classesFnName,
  classesImport,
  classesIn,
  classesMakeArgs,
  classesNames,
  classesNull,
  classesProjectArgs,
  classesRefusals,
} from "../../../src/spec/emit/classes"
import { emitRsRefusals } from "../../../src/spec/emit/rust"
import { ShapeBug, shapeLive } from "./shapes"

// Class arguments and results in Rust. The Nish
// emitter's are in class_test.ts.

/** The klass fixture's contract, with each `from` replaced by the `to` beside it. */
const classesContract = (from: string[], to: string[]): Contract => {
  let text = readFileSync("tests/spec/emit/fixtures/klass/klass.json").expect("the contract")
  for (let i = 0; i < from.length && i < to.length; i++) {
    text = replaceAll(text, from[i], to[i])
  }
  return contractParse(text, "klass").expect("parse the class contract")
}

/** The contract's function `name`. */
const classesFn = (c: Contract, name: string): FnSig => {
  for (const f of c.functions) {
    if (f.name === name) {
      return f
    }
  }
  return c.functions[0]
}

/** The names a function's class vectors use in `lang`, a method's dotted. */
const classesNamed = (c: Contract, name: string, lang: string): string => {
  const out: string[] = []
  for (const n of classesNames(c, classesFn(c, name), lang)) {
    out.push(`${n.contract}=${n.method ? "." : ""}${n.name}`)
  }
  return out.join(" ")
}

/** Why the table's emitter cannot use a name: `taken` is a keyword, `held` one only a method may have. */
const classesUse = (n: string, method: boolean): string | null =>
  n === "taken" ? "is a keyword" : n === "held" && !method ? "is a name the test uses" : null

/** The neutral helpers every emitter shares. */
const classesHelpers = (t: Suite, c: Contract): void => {
  const sign = classesFn(c, "sign")
  const mix = classesFn(c, "mix")
  const bump = classesFn(c, "bump")
  const zone = classesFn(c, "zoneAt")
  t.ok("a function that takes an object has a class", classesIn(sign))
  t.ok("so has one that returns one", classesIn(zone))
  const plain = new FnSig()
  t.ok("a plain function has none", !classesIn(plain))

  const objects = sign.objects ?? []
  for (const o of objects) {
    t.eqStr("a make takes its run", classesMakeArgs(o, ["a", "b", "c"]).join(), "a,b")
    t.eqStr("a make's null names the make", classesNull(o), "keyMake returned null for key")
  }
  for (const o of mix.objects ?? []) {
    t.eqStr("a run in the middle", classesMakeArgs(o, ["a", "b", "c"]).join(), "b")
    t.eqStr("a constructor's null names the class", classesNull(o), "new HmacKey returned null for key")
  }
  for (const o of bump.objects ?? []) {
    t.eqStr("an empty run", classesMakeArgs(o, ["a"]).join(), "")
  }
  t.eqStr("an object goes first", classesCallArgs(sign, ["a", "b", "c"], "&").join(), "&key,c")
  t.eqStr("in the middle", classesCallArgs(mix, ["a", "b", "c"], "&").join(), "a,&key,c")
  t.eqStr("or last", classesCallArgs(bump, ["a"], "&").join(), "a,&s")
  t.eqStr("a projection's argument is not the call's", classesCallArgs(zone, ["a", "b"], "&").join(), "a")
  t.eqStr("it is the projection's", classesProjectArgs(zone, ["a", "b"]).join(), "b")
  t.eqStr("a function without one has none", classesProjectArgs(sign, ["a", "b", "c"]).join(), "")

  t.eqStr("a make is named by the language", classesFnName(c, sign, "rust", "keyMake"), "key_make")
  t.eqStr("a method loses its dot", classesFnName(c, zone, "rust", ".offsetAt"), "offset_at")
  const named = classesContract(['"name": "zoneName",'], ['"name": "zoneName", "names": {"rust": "zname"},'])
  t.eqStr("a declared function keeps its override", classesFnName(named, sign, "rust", "zoneName"), "zname")
  t.eqStr("in its own language only", classesFnName(named, sign, "nish", "zoneName"), "zoneName")
  const other = classesContract(
    ['"name": "zoneName",'],
    ['"name": "zoneName", "module": "fixture/other", "names": {"rust": "zname"},'],
  )
  t.eqStr("and its own module only", classesFnName(other, sign, "rust", "zoneName"), "zone_name")

  t.eqStr("Rust names a make and its class", classesNamed(c, "sign", "rust"), "HmacKey=HmacKey keyMake=key_make")
  t.eqStr("a constructed class once", classesNamed(c, "signNew", "rust"), "HmacKey=HmacKey")
  t.eqStr("a method", classesNamed(c, "zoneAt", "rust"), "TzifZone=TzifZone .offsetAt=.offset_at")
  t.eqStr("the result's class", classesNamed(c, "zoneName", "rust"), "TzifZone=TzifZone zoneLabel=zone_label")
  t.eqStr("another language's makes alone", classesNamed(c, "sign", "nish"), "keyMake=keyMake")

  const names = ["sign", "key_make"]
  classesImport(c, sign, "rust", names)
  classesImport(c, zone, "rust", names)
  classesImport(c, classesFn(c, "zoneName"), "rust", names)
  t.eqStr("an import is listed once, a method never", names.join(), "sign,key_make,HmacKey,TzifZone,zone_label")
}

/** What the languages refuse of a class, each beside a neighbour they accept. */
const classesRefused = (t: Suite, c: Contract): void => {
  t.eqLines("the fixture refuses nothing", classesRefusals(c, "rust", "Rust", classesUse), [])
  const from = [
    "keyMake",
    "keyMake",
    "scratchNew",
    ".offsetAt",
    ".offsetAt",
    ".offsetAt",
    "HmacKey",
    "zoneLabel",
    "zoneLabel",
  ]
  const to = ["taken", "held", "taken", ".taken", ".held", ".sign", "taken", "sign", "keyMake"]
  const want = [
    "sign: taken's Rust name taken is a keyword: name it otherwise in the module",
    "sign: held's Rust name held is a name the test uses: name it otherwise in the module",
    "bump: taken's Rust name taken is a keyword: name it otherwise in the module",
    "zoneAt: .taken's Rust name taken is a keyword: name it otherwise in the module",
    "",
    // A method is never imported, so it may share a function's name.
    "",
    "sign: taken's Rust name taken is a keyword: name it otherwise in the module",
    "",
    "",
  ]
  for (let i = 0; i < from.length && i < to.length && i < want.length; i++) {
    const got = classesRefusals(classesContract([from[i]], [to[i]]), "rust", "Rust", classesUse)
    t.eqStr(`${from[i]} called ${to[i]}`, got.join("\n"), want[i])
  }

  // `KeyMake` and `keyMake` are one Rust name for two things.
  const clash = classesContract(['"zoneLabel"'], ['"KeyMake"'])
  t.eqLines("two things with one name", classesRefusals(clash, "rust", "Rust", classesUse), [
    "zoneName: KeyMake's Rust name key_make is also what fixture/klass keyMake is called",
  ])
  const apart = classesContract(
    ['"name": "sign",', '"name": "zoneName",', '"zoneLabel"'],
    ['"name": "sign", "module": "fixture/other",', '"name": "zoneName",', '"KeyMake"'],
  )
  t.eqLines("in two modules they clash too", classesRefusals(apart, "rust", "Rust", classesUse), [
    "signNew: HmacKey's Rust name HmacKey is also what fixture/other HmacKey is called",
    "zoneName: KeyMake's Rust name key_make is also what fixture/other keyMake is called",
  ])
}

/** The bugs of `fixtures/klass/klass.rs`. */
const classesBugs = (): ShapeBug[] => {
  const label = 'if at > 0 { Some(format!("T{}", self.base)) } else { None }'
  return [
    new ShapeBug("the make refuses a good key", "HS256", "HS512", "V-SIGN: keyMake returned null for key"),
    new ShapeBug(
      "the message is dropped",
      "[&key.k[..], m].concat()",
      "[&key.k[..], &m[..0]].concat()",
      'V-SIGN: expected "010203", got "0102"\nV-NEW: expected "0a0b0c", got "0a"\nV-SECRET: expected "0a0b0c", got "0a"',
    ),
    new ShapeBug(
      "the zone is never read",
      "b.len() == 1",
      "b.len() == 9",
      "V-AT: zoneAt returned null\nV-NAME: zoneName returned null\nV-KEYED: zoneKeyed returned null\nV-WIN: zoneWindow returned null",
    ),
    new ShapeBug(
      "the offset ignores the zone",
      "if at > 0 { self.base } else { 0 }",
      "at - at",
      "V-AT: expected 7, got 0\nV-KEYED: expected 7, got 0",
    ),
    new ShapeBug(
      "the label is wrong",
      "UTC+",
      "UTC-",
      'V-NAME: expected "UTC+7", got "UTC-7"\nV-WIN: expected "UTC+7", got "UTC-7"',
    ),
    new ShapeBug(
      "the abbreviation is always given",
      label,
      'if at > 9 { None } else { Some(format!("T{}", self.base)) }',
      'V-ABBREV-NONE: expected "null", got ""T7""',
    ),
    new ShapeBug(
      "the numbers around the object are swapped",
      "a + 10 * key.k.len() as u32 + b",
      "a + 10 * key.k.len() as u32 + a",
      "V-MIX: expected 25, got 22",
    ),
  ]
}

/** A make, class or method called what Rust or its test keeps for itself, each beside one that is free. */
const classesReserved = (t: Suite): void => {
  const own = "is one the test uses for its own"
  const from = ["keyMake", "keyMake", "keyMake", "HmacKey", ".offsetAt", ".offsetAt", "scratchNew", "scratchNew"]
  const to = ["match", "delete", "main", "Suite", ".class", ".main", "matches", "native"]
  const kept = `name main ${own}`
  const want = [
    "sign: match's Rust name match is a keyword",
    "",
    `sign: main's Rust ${kept}`,
    `sign: Suite's Rust name Suite ${own}`,
    "",
    "",
    "",
    "",
  ]
  for (let i = 0; i < from.length && i < to.length && i < want.length; i++) {
    const got = emitRsRefusals(classesContract([from[i]], [to[i]]))
    const said = want[i] === "" ? "" : `${want[i]}: name it otherwise in the module`
    t.eqStr(`reserved: ${from[i]} called ${to[i]}`, got.join("\n"), said)
  }
}

/** Class arguments and results in Rust, run against a right module and broken ones. */
export const main = (): i32 => {
  const t = new Suite("spec/emit classes")
  const c = classesContract([], [])
  classesHelpers(t, c)
  classesRefused(t, c)
  const iterated = classesContract(
    ['"id": "V-BUMP",'],
    ['"id": "V-BUMP", "iterate": {"count": 2, "names": ["n"], "next": [{"call": "bump", "args": [{"var": "n"}]}]},'],
  )
  shapeLive(t, "klass", new SampleTable(), classesBugs())
  t.eqLines("an iterated class vector is refused", emitRsRefusals(iterated), [
    "V-BUMP: an iterated vector cannot call bump, which takes or returns a class",
  ])
  classesReserved(t)
  return t.done()
}
