import { mkdirSync, readFileSync, writeFileSync } from "nish:fs"
import { Suite } from "nish/testing"
import { replaceAll } from "nish/text"
import { makeTempDir } from "../../../src/core/fs"
import { runProcess } from "../../../src/core/process"
import { SampleTable } from "../../../src/spec/check"
import { contractParse } from "../../../src/spec/contract/read"
import { Contract, FnSig } from "../../../src/spec/contract/types"
import {
  classesCallArgs,
  classesFnName,
  classesGoNew,
  classesImport,
  classesIn,
  classesMakeArgs,
  classesNames,
  classesNull,
  classesProjectArgs,
  classesRefusals,
  classesUsed,
} from "../../../src/spec/emit/classes"
import { emitGoRefusals } from "../../../src/spec/emit/go"
import { emitJavaRefusals } from "../../../src/spec/emit/java"
import { emitPyRefusals } from "../../../src/spec/emit/python"
import { emitRsRefusals } from "../../../src/spec/emit/rust"
import { emitTsRefusals } from "../../../src/spec/emit/typescript"
import { ShapeBug, shapeEmit, shapeLangs, shapeLive } from "./shapes"

// Class arguments and results in Python, Rust, Go, TypeScript and Java. The Nish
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

  t.eqStr("a make is named by the language", classesFnName(c, sign, "python", "keyMake"), "key_make")
  t.eqStr("a method loses its dot", classesFnName(c, zone, "go", ".offsetAt"), "OffsetAt")
  const named = classesContract(['"name": "zoneName",'], ['"name": "zoneName", "names": {"python": "zname"},'])
  t.eqStr("a declared function keeps its override", classesFnName(named, sign, "python", "zoneName"), "zname")
  t.eqStr("in its own language only", classesFnName(named, sign, "rust", "zoneName"), "zone_name")
  const other = classesContract(
    ['"name": "zoneName",'],
    ['"name": "zoneName", "module": "fixture/other", "names": {"python": "zname"},'],
  )
  t.eqStr("and its own module only", classesFnName(other, sign, "python", "zoneName"), "zone_name")
  t.eqStr("a Go constructor", classesGoNew("HmacKey"), "NewHmacKey")
  t.eqStr("of a class in lower case", classesGoNew("zone"), "NewZone")

  t.eqStr("Python names a make", classesNamed(c, "sign", "python"), "keyMake=key_make")
  t.eqStr("Rust also its class", classesNamed(c, "sign", "rust"), "HmacKey=HmacKey keyMake=key_make")
  t.eqStr("TypeScript a constructed class", classesNamed(c, "signNew", "typescript"), "HmacKey=HmacKey")
  t.eqStr("Go its constructor", classesNamed(c, "signNew", "go"), "new HmacKey=NewHmacKey")
  t.eqStr("Java a constructed class", classesNamed(c, "signNew", "java"), "HmacKey=HmacKey")
  t.eqStr("and a make by its method", classesNamed(c, "sign", "java"), "keyMake=keyMake")
  t.eqStr("a method", classesNamed(c, "zoneAt", "typescript"), ".offsetAt=.offsetAt")
  t.eqStr("Rust the result's class", classesNamed(c, "zoneName", "rust"), "TzifZone=TzifZone zoneLabel=zone_label")

  const names = ["sign", "key_make"]
  classesImport(c, sign, "python", names)
  classesImport(c, zone, "python", names)
  classesImport(c, classesFn(c, "zoneName"), "python", names)
  t.eqStr("an import is listed once, a method never", names.join(), "sign,key_make,zone_label")
}

/** What the languages refuse of a class, each beside a neighbour they accept. */
const classesRefused = (t: Suite, c: Contract): void => {
  t.eqLines("the fixture refuses nothing", classesRefusals(c, "python", "Python", false, classesUse), [])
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
    "sign: taken's Python name taken is a keyword: name it otherwise in the module",
    "sign: held's Python name held is a name the test uses: name it otherwise in the module",
    "bump: taken's Python name taken is a keyword: name it otherwise in the module",
    "zoneAt: .taken's Python name taken is a keyword: name it otherwise in the module",
    "",
    // A method is never imported, so it may share a function's name.
    "",
    "signNew: taken's Python name taken is a keyword: name it otherwise in the module",
    "",
    "",
  ]
  for (let i = 0; i < from.length && i < to.length && i < want.length; i++) {
    const got = classesRefusals(classesContract([from[i]], [to[i]]), "python", "Python", false, classesUse)
    t.eqStr(`${from[i]} called ${to[i]}`, got.join("\n"), want[i])
  }

  // `KeyMake` and `keyMake` are one Python name for two things.
  const clash = classesContract(['"zoneLabel"'], ['"KeyMake"'])
  t.eqLines("two things with one name", classesRefusals(clash, "python", "Python", false, classesUse), [
    "zoneName: KeyMake's Python name key_make is also what fixture/klass keyMake is called",
  ])
  const apart = classesContract(
    ['"name": "sign",', '"name": "zoneName",', '"zoneLabel"'],
    ['"name": "sign", "module": "fixture/other",', '"name": "zoneName",', '"KeyMake"'],
  )
  t.eqLines(
    "in two modules they clash when imports share a scope",
    classesRefusals(apart, "go", "Go", false, classesUse),
    ["zoneName: KeyMake's Go name KeyMake is also what fixture/other keyMake is called"],
  )
  t.eqLines("and not when each module has its own", classesRefusals(apart, "go", "Go", true, classesUse), [])
}

/** Per language, the text of the right module each bug replaces, and the refusals its emitter gives. */
const classesBugs = (lang: string): ShapeBug[] => {
  const py = lang === "python"
  const rs = lang === "rust"
  const go = lang === "go"
  const pick = (a: string, b: string, c: string, d: string, e: string, l: string): string =>
    l === "python" ? a : l === "rust" ? b : l === "go" ? c : l === "java" ? e : d
  const nulls =
    "V-AT: zoneAt returned null\nV-NAME: zoneName returned null\nV-KEYED: zoneKeyed returned null\nV-WIN: zoneWindow returned null"
  const nullsAll = `${nulls}\nV-ABBREV: zoneAbbrev returned null\nV-ABBREV-NONE: zoneAbbrev returned null`
  return [
    new ShapeBug("the make refuses a good key", "HS256", "HS512", "V-SIGN: keyMake returned null for key"),
    new ShapeBug(
      "the message is dropped",
      pick("key.k + m", "[&key.k[..], m].concat()", "key.k...), m...)", "[...key.k, ...m]", "out.writeBytes(m)", lang),
      pick(
        "key.k",
        "[&key.k[..], &m[..0]].concat()",
        "key.k...), m[:0]...)",
        "[...key.k]",
        "out.writeBytes(new byte[0])",
        lang,
      ),
      'V-SIGN: expected "010203", got "0102"\nV-NEW: expected "0a0b0c", got "0a"\nV-SECRET: expected "0a0b0c", got "0a"',
    ),
    new ShapeBug(
      "the zone is never read",
      pick("len(b) == 1", "b.len() == 1", "len(b) == 1", "b.length === 1", "b.length == 1", lang),
      pick("len(b) == 9", "b.len() == 9", "len(b) == 9", "b.length === 9", "b.length == 9", lang),
      py || !(rs || go) ? nullsAll : nulls,
    ),
    new ShapeBug(
      "the offset ignores the zone",
      pick(
        "self.base if at > 0 else 0",
        "if at > 0 { self.base } else { 0 }",
        "return z.base",
        "at > 0n ? this.base : 0n",
        "at > 0 ? base : 0",
        lang,
      ),
      pick("0", "at - at", "return 0", "0n", "at - at", lang),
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
      pick(
        'f"T{self.base}" if at > 0 else None',
        'if at > 0 { Some(format!("T{}", self.base)) } else { None }',
        '"", errors.New("no abbreviation")',
        // biome-ignore lint/suspicious/noTemplateCurlyInString: the fixture's own template
        "at > 0n ? `T${this.base}` : null",
        'at > 0 ? Optional.of("T" + base) : Optional.empty()',
        lang,
      ),
      pick(
        'f"T{self.base}"',
        'if at > 9 { None } else { Some(format!("T{}", self.base)) }',
        '"T7", nil',
        // biome-ignore lint/suspicious/noTemplateCurlyInString: the fixture's own template
        "`T${this.base}`",
        'Optional.of("T" + base)',
        lang,
      ),
      'V-ABBREV-NONE: expected "null", got ""T7""',
    ),
    new ShapeBug(
      "the numbers around the object are swapped",
      pick(
        "a + 10 * len(key.k) + b",
        "a + 10 * key.k.len() as u32 + b",
        "a + 10*uint32(len(key.k)) + b",
        "a + 10 * key.k.length + b",
        "a + 10 * key.k.length + b",
        lang,
      ),
      pick(
        "a + 10 * len(key.k) + a",
        "a + 10 * key.k.len() as u32 + a",
        "a + 10*uint32(len(key.k)) + a",
        "a + 10 * key.k.length + a",
        "a + 10 * key.k.length + a",
        lang,
      ),
      "V-MIX: expected 25, got 22",
    ),
  ]
}

/** What `lang`'s emitter refuses of a contract. */
const classesOf = (c: Contract, lang: string): string[] =>
  lang === "python"
    ? emitPyRefusals(c)
    : lang === "rust"
      ? emitRsRefusals(c)
      : lang === "go"
        ? emitGoRefusals(c)
        : lang === "java"
          ? emitJavaRefusals(c)
          : emitTsRefusals(c)

/** A make, class or method called what a language or its test keeps for itself, and the languages that refuse it. */
const classesReserved = (t: Suite, lang: string): void => {
  const own = "is one the test uses for its own"
  const from = ["keyMake", "keyMake", "keyMake", "HmacKey", ".offsetAt", ".offsetAt", "scratchNew", "scratchNew"]
  const to = ["match", "delete", "main", "Suite", ".class", ".main", "matches", "native"]
  const kept = `name main ${own}`
  const python = [
    "",
    "",
    `sign: main's Python ${kept}`,
    `signNew: Suite's Python name Suite ${own}`,
    "zoneAt: .class's Python name class is a keyword",
    "",
    "",
    "",
  ]
  const rust = [
    "sign: match's Rust name match is a keyword",
    "",
    `sign: main's Rust ${kept}`,
    `sign: Suite's Rust name Suite ${own}`,
    "",
    "",
    "",
    "",
  ]
  const go = ["", "", "", "", "", "", "", ""]
  const java = [
    "",
    "",
    "",
    "",
    "zoneAt: .class's Java name class is a keyword or not a Java identifier",
    "",
    "",
    "bump: native's Java name native is a keyword or not a Java identifier",
  ]
  const typescript = [
    "",
    "sign: delete's TypeScript name delete is a reserved word",
    `sign: main's TypeScript ${kept}`,
    `signNew: Suite's TypeScript name Suite ${own}`,
    "",
    "",
    "",
    "",
  ]
  const want =
    lang === "python" ? python : lang === "rust" ? rust : lang === "go" ? go : lang === "java" ? java : typescript
  for (let i = 0; i < from.length && i < to.length && i < want.length; i++) {
    const got = classesOf(classesContract([from[i]], [to[i]]), lang)
    const said = want[i] === "" ? "" : `${want[i]}: name it otherwise in the module`
    t.eqStr(`${lang}: ${from[i]} called ${to[i]}`, got.join("\n"), said)
  }
}

/** Class arguments and results in every language but Nish, run against a right module and broken ones. */
export const main = (): i32 => {
  const t = new Suite("spec/emit classes")
  const c = classesContract([], [])
  classesHelpers(t, c)
  classesRefused(t, c)
  const windows = contractParse(
    readFileSync("tests/spec/emit/fixtures/window/window.json").expect("the window contract"),
    "window",
  ).expect("parse the window contract")
  t.ok("the class contract uses classes", classesUsed(c))
  t.ok("a contract of windows uses none", !classesUsed(windows))
  windows.functions.push(classesFn(c, "sign"))
  t.ok("nor one whose class function no clause calls", !classesUsed(windows))

  const iterated = classesContract(
    ['"id": "V-BUMP",'],
    ['"id": "V-BUMP", "iterate": {"count": 2, "names": ["n"], "next": [{"call": "bump", "args": [{"var": "n"}]}]},'],
  )
  const table = new SampleTable()
  for (const lang of shapeLangs()) {
    shapeLive(t, "klass", lang, table, classesBugs(lang))
    t.eqLines(`${lang}: an iterated class vector is refused`, classesOf(iterated, lang), [
      "V-BUMP: an iterated vector cannot call bump, which takes or returns a class",
    ])
    classesReserved(t, lang)
  }
  // Go and Java check what a make answers with a helper, which a test without classes leaves out.
  const dir = makeTempDir("vector-classes-").expect("temp")
  mkdirSync(`${dir}/fixture`).expect("mkdir")
  for (const file of ["klass/klass.go", "window/window.go", "klass/Klass.java", "window/Window.java"]) {
    const text = readFileSync(`tests/spec/emit/fixtures/${file}`).expect("the module")
    writeFileSync(`${dir}/fixture/${file.substring(file.indexOf("/") + 1, file.length)}`, text, 0o600).expect("write")
  }
  const uses = shapeEmit(c, table, "go", "standalone", dir).expect("emit the classes")
  const plain = shapeEmit(windows, table, "go", "standalone", dir).expect("emit the windows")
  t.contains("go: a class needs reflect", uses, '"reflect"')
  t.ok("go: no class, no reflect", plain.indexOf("reflect") < 0 && plain.indexOf("_made") < 0)
  const made = shapeEmit(c, table, "java", "standalone", dir).expect("emit the classes")
  const unmade = shapeEmit(windows, table, "java", "standalone", dir).expect("emit the windows")
  t.contains("java: a class needs _made", made, "static <T> T _made(T x)")
  t.ok("java: no class, no _made", unmade.indexOf("_made") < 0)
  runProcess(["rm", "-rf", dir], "", 10000).expect("rm")
  return t.done()
}
