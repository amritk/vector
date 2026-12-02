import { Suite } from "nish/testing"
import { makeTempDir } from "../../../src/core/fs"
import { SampleTable } from "../../../src/spec/check"
import { contractParse } from "../../../src/spec/contract/read"
import { Contract, FnSig } from "../../../src/spec/contract/types"
import { EmitOptions, emitProgram, emitRefusals } from "../../../src/spec/emit/emit"
import { emitWriteFile } from "../../../src/spec/emit/file"
import { emitTargetWindowRefusal } from "../../../src/spec/emit/target"
import { runFormat } from "../../../src/spec/run/command"
import { RunOutcome, runTestFile } from "../../../src/spec/run/run"

/**
 * A contract over classes: `sign` takes a key a make builds from an algorithm
 * and its bytes, `signNew` one its constructor builds, `bump` a scratch
 * object made from nothing, and `zoneAt` and `zoneName` return a zone read
 * back through a method and through a function; `zoneKeyed` takes an object
 * named `r` and returns a zone, so the two locals must not collide.
 */
const classEmitContract = (extra: string, clause: string): string => `{
  "contract": "class-emit",
  "source": {"title": "T", "rfc": 9999},
  "target": {"module": "fixture/klass"},
  "requirements": [{"id": "R-1", "section": "1", "level": "MUST", "quote": "It MUST sign."}],
  "functions": [
    {"name": "sign", "params": [{"name": "alg", "type": "string"}, {"name": "k", "type": "bytes"}, {"name": "m", "type": "bytes"}],
      "returns": "bytes", "objects": [{"name": "key", "class": "HmacKey", "make": "keyMake", "at": 0, "count": 2}]},
    {"name": "signNew", "params": [{"name": "k", "type": "bytes"}, {"name": "m", "type": "bytes"}],
      "returns": "bytes", "objects": [{"name": "key", "class": "HmacKey", "make": "new", "at": 0, "count": 1}]},
    {"name": "bump", "params": [{"name": "n", "type": "u32"}],
      "returns": "u32", "objects": [{"name": "s", "class": "Scratch", "make": "scratchNew", "at": 1, "count": 0}]},
    {"name": "zoneAt", "params": [{"name": "b", "type": "bytes"}, {"name": "at", "type": "i64"}],
      "returns": "i64", "project": {"class": "TzifZone", "call": ".offsetAt", "count": 1}},
    {"name": "zoneName", "params": [{"name": "b", "type": "bytes"}],
      "returns": "string", "project": {"class": "TzifZone", "call": "zoneLabel", "count": 0}},
    {"name": "zoneKeyed", "params": [{"name": "k", "type": "bytes"}, {"name": "b", "type": "bytes"}, {"name": "at", "type": "i64"}],
      "returns": "i64", "objects": [{"name": "r", "class": "HmacKey", "make": "new", "at": 0, "count": 1}],
      "project": {"class": "TzifZone", "call": ".offsetAt", "count": 1}}${extra}
  ],
  "clauses": [${clause}
    {"kind": "vector", "id": "V-SIGN", "title": "made key", "covers": ["R-1"], "source": {"cite": {"section": "1"}},
     "call": "sign", "args": [{"str": "HS256"}, {"hex": "0102"}, {"hex": "03"}], "expect": {"hex": "010203"}},
    {"kind": "vector", "id": "V-NEW", "title": "new key", "covers": ["R-1"], "source": {"cite": {"section": "1"}},
     "call": "signNew", "args": [{"hex": "0a"}, {"hex": "0b0c"}], "expect": {"hex": "0a0b0c"}},
    {"kind": "vector", "id": "V-BUMP", "title": "scratch", "covers": ["R-1"], "source": {"cite": {"section": "1"}},
     "call": "bump", "args": [{"int": 4}], "expect": {"int": 5}},
    {"kind": "vector", "id": "V-AT", "title": "offset", "covers": ["R-1"], "source": {"cite": {"section": "1"}},
     "call": "zoneAt", "args": [{"hex": "07"}, {"int": 1}], "expect": {"int": 7}},
    {"kind": "vector", "id": "V-NAME", "title": "name", "covers": ["R-1"], "source": {"cite": {"section": "1"}},
     "call": "zoneName", "args": [{"hex": "07"}], "expect": {"str": "UTC+7"}},
    {"kind": "vector", "id": "V-KEYED", "title": "an object named r", "covers": ["R-1"], "source": {"cite": {"section": "1"}},
     "call": "zoneKeyed", "args": [{"hex": "01"}, {"hex": "07"}, {"int": 1}], "expect": {"int": 7}}
  ]
}`

/**
 * The module the contract tests: right when `bug` is "", or with one part
 * wrong: "make" gives null, "sign" drops the message, "parse" gives null,
 * "offset" ignores the zone, and "label" names it wrong.
 */
const classEmitModule = (bug: string): string => `export class HmacKey {
  k: u8[]
  constructor(k: u8[]) {
    this.k = k
  }
}

export class Scratch {
  n: u32
  constructor() {
    this.n = 1
  }
}

export class TzifZone {
  base: i64
  constructor(base: i64) {
    this.base = base
  }
  offsetAt(at: i64): i64 {
    return at > 0 ? ${bug === "offset" ? "0" : "this.base"} : 0
  }
}

export const keyMake = (alg: string, k: u8[]): HmacKey | null =>
  alg === "HS256"${bug === "make" ? ' && alg === ""' : ""} ? new HmacKey(k) : null

export const scratchNew = (): Scratch => new Scratch()

export const sign = (key: HmacKey, m: u8[]): u8[] => {
  const out: u8[] = []
  for (const b of key.k) {
    out.push(b)
  }
  ${bug === "sign" ? "" : "for (const b of m) {\n    out.push(b)\n  }"}
  return out
}

export const signNew = (key: HmacKey, m: u8[]): u8[] => sign(key, m)

export const bump = (n: u32, s: Scratch): u32 => n + s.n

export const zoneAt = (b: u8[]): TzifZone | null =>
  b.length === 1${bug === "parse" ? " && b.length === 0" : ""} ? new TzifZone(toI64(b[0])) : null

export const zoneName = (b: u8[]): TzifZone | null => zoneAt(b)

export const zoneKeyed = (r: HmacKey, b: u8[]): TzifZone | null => (r.k.length > 0 ? zoneAt(b) : null)

export const zoneLabel = (z: TzifZone): string => \`UTC+\${z.base${bug === "label" ? " + 1" : ""}}\`
`

/**
 * The verdict of the emitted test run against the module with `bug`, then
 * each failed clause as `id: detail`, or the failure.
 */
const classEmitRun = (c: Contract, dir: string, program: string, bug: string): string => {
  const wrote = emitWriteFile(`${dir}/klass.ts`, classEmitModule(bug))
  if (wrote.isErr()) {
    return wrote.error
  }
  const file = `${dir}/klass_check.ts`
  const w = emitWriteFile(file, program)
  if (w.isErr()) {
    return w.error
  }
  const r = runTestFile(c, file, ".nish/bin/nish", 110000, false)
  if (r.isErr()) {
    return r.error
  }
  if (r.value.verdict.status === "ERROR") {
    return runFormat(r.value, "text")
  }
  let out = r.value.verdict.status
  for (const k of r.value.clauses) {
    if (k.outcome === RunOutcome.Fail) {
      out = `${out}\n${k.id}: ${k.detail}`
    }
  }
  return out
}

/** The contract emitted for the local module, or the refusal's lines. */
const classEmitProgram = (c: Contract): string => {
  const opts = new EmitOptions("0000000000000000000000000000000000000000000000000000000000000000")
  opts.localModules = ["fixture/klass"]
  opts.localImports = ["./klass"]
  const p = emitProgram(c, new SampleTable(), opts)
  return p.isOk() ? p.value : `REFUSED\n${p.error.join("\n")}`
}

/** The contract's function `name`. */
const classEmitFn = (c: Contract, name: string): FnSig => {
  for (const f of c.functions) {
    if (f.name === name) {
      return f
    }
  }
  return c.functions[0]
}

/** Class arguments and results in the Nish emitter, and their refusal by the others. */
export const main = (): i32 => {
  const t = new Suite("spec/emit class")
  const c = contractParse(classEmitContract("", ""), "class-emit").expect("parse the class contract")

  const names: string[] = ["sign", "signNew", "zoneAt", "zoneName", "bump"]
  const want: string[] = [
    "sign: key is a HmacKey built by keyMake, which is not emitted for Python yet; emit the Nish test",
    "signNew: key is a HmacKey built by new HmacKey, which is not emitted for Python yet; emit the Nish test",
    "zoneAt: its result is a TzifZone read back by .offsetAt, which is not emitted for Python yet; emit the Nish test",
    "zoneName: its result is a TzifZone read back by zoneLabel, which is not emitted for Python yet; emit the Nish test",
    "bump: s is a Scratch built by scratchNew, which is not emitted for Python yet; emit the Nish test",
  ]
  for (let i = 0; i < names.length; i++) {
    t.eqStr(`${names[i]} is refused`, emitTargetWindowRefusal(classEmitFn(c, names[i]), "Python") ?? "", want[i])
  }

  const program = classEmitProgram(c)
  t.ok("the program emits", !program.startsWith("REFUSED"))
  t.contains(
    "the make and the class are imported from the module",
    program,
    'import { HmacKey, Scratch, TzifZone, bump, keyMake, scratchNew, sign, signNew, zoneAt, zoneKeyed, zoneLabel, zoneName } from "./klass";',
  )
  t.contains(
    "a make is called on its run of arguments",
    program,
    '  const obj_key: HmacKey | null = keyMake("HS256", unhex("0102"));\n  if (obj_key === null) {\n    return t.fail(',
  )
  t.contains("and the object is passed in its place", program, 'sign(obj_key, unhex("03"))')
  t.contains("new builds with the constructor", program, 'const obj_key: HmacKey | null = new HmacKey(unhex("0a"));')
  t.contains("a scratch object takes no argument", program, "const obj_s: Scratch | null = scratchNew();")
  t.contains("and goes after the arguments before it", program, "bump(toU32(4), obj_s)")
  t.contains("a projected result is read back by its method", program, "proj_r.offsetAt(toI64(1))")
  t.contains("or by its function", program, "zoneLabel(proj_r)")
  t.contains(
    "an object named r keeps its own local beside the result's",
    program,
    'const obj_r: HmacKey | null = new HmacKey(unhex("01"));',
  )
  t.contains("and is passed to the call", program, 'const proj_r: TzifZone | null = zoneKeyed(obj_r, unhex("07"));')

  const iterated = contractParse(
    classEmitContract(
      "",
      '\n    {"kind": "vector", "id": "V-IT", "title": "iterated", "covers": ["R-1"], "source": {"cite": {"section": "1"}}, "call": "bump", "args": [{"int": 1}], "iterate": {"count": 2, "names": ["n"], "next": [{"call": "bump", "args": [{"var": "n"}]}]}, "expect": {"int": 3}},',
    ),
    "class-emit",
  )
  const keyed = contractParse(
    classEmitContract(
      ',\n    {"name": "signSecret", "params": [{"name": "k", "type": "secret-bytes"}], "returns": "bytes", "objects": [{"name": "key", "class": "HmacKey", "make": "new", "at": 0, "count": 0}]}',
      "",
    ),
    "class-emit",
  ).expect("parse the keyed contract")
  t.eqLines("a class beside a Secret is refused", emitRefusals(keyed, ["fixture/klass"]), [
    "signSecret: a class argument or result beside a Secret or a window is not emitted yet",
  ])
  const windowed = contractParse(
    classEmitContract(
      ',\n    {"name": "zoneWindow", "params": [{"name": "b", "type": "bytes", "form": "window"}], "returns": "string", "project": {"class": "TzifZone", "call": "zoneLabel", "count": 0}}',
      "",
    ),
    "class-emit",
  ).expect("parse the windowed contract")
  t.eqLines("a class beside a window is refused", emitRefusals(windowed, ["fixture/klass"]), [
    "zoneWindow: a class argument or result beside a Secret or a window is not emitted yet",
  ])
  t.ok("a plain contract refuses nothing", emitRefusals(c, ["fixture/klass"]).length === 0)
  if (iterated.isOk()) {
    t.eqLines("an iterated class vector is refused", emitRefusals(iterated.value, ["fixture/klass"]), [
      "V-IT: an iterated vector cannot call bump, which takes or returns a class",
    ])
  } else {
    t.fail("parse the iterated contract", iterated.error.join("; "))
  }

  const dir = makeTempDir("vector-class-emit-").expect("a scratch directory")
  t.eqStr("the right module satisfies it", classEmitRun(c, dir, program, ""), "SATISFIED")
  const bugs: string[] = ["make", "sign", "parse", "offset", "label"]
  const failed: string[] = [
    "V-SIGN: keyMake returned null for key",
    'V-SIGN: expected "010203", got "0102"\nV-NEW: expected "0a0b0c", got "0a"',
    "V-AT: zoneAt returned null\nV-NAME: zoneName returned null\nV-KEYED: zoneKeyed returned null",
    "V-AT: expected 7, got 0\nV-KEYED: expected 7, got 0",
    'V-NAME: expected "UTC+7", got "UTC+8"',
  ]
  for (let i = 0; i < bugs.length; i++) {
    t.eqStr(
      `a module with ${bugs[i]} wrong violates it`,
      classEmitRun(c, dir, program, bugs[i]),
      `VIOLATED\n${failed[i]}`,
    )
  }
  return t.done()
}
