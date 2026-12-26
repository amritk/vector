import { Suite } from "nish/testing"
import { CellError, literalsParseCall, literalsSettleArgs } from "../../../src/spec/contract/literals"
import { contractParse } from "../../../src/spec/contract/read"
import { contractShapeErrors } from "../../../src/spec/contract/shape"
import {
  Clause,
  Contract,
  FnSig,
  Param,
  typesCalls,
  typesClass,
  typesMethod,
  typesSig,
} from "../../../src/spec/contract/types"
import { contractWrite } from "../../../src/spec/contract/write"

// The contract's classes and sequences: what is read, written back and
// refused, each refusal one edit away from a contract that is accepted.

const SEQ_BASE: string = `{
  "contract": "c1",
  "source": {"title": "T", "rfc": 4648},
  "target": {"module": "nish/hex"},
  "requirements": [{"id": "R1", "section": "3.1", "level": "MUST", "quote": "Q"}],
  "functions": [{"name": "enc", "params": [{"name": "b", "type": "bytes"}], "returns": "string"}],
  "classes": [
    {"name": "Hash", "params": [{"name": "n", "type": "i32"}], "methods": [
      {"name": "add", "params": [{"name": "b", "type": "bytes"}], "returns": "void"},
      {"name": "sum", "params": [], "returns": "bytes"},
      {"name": "mean", "params": [], "returns": "f64"}]}
  ],
  "clauses": [
    {"kind": "vector", "id": "V1", "title": "t", "covers": ["R1"],
     "source": {"cite": {"section": "10"}}, "call": "enc", "args": [{"hex": "00"}], "expect": {"str": "00"}},
    {"kind": "sequence", "id": "Q1", "title": "q", "covers": ["R1"],
     "source": {"cite": {"section": "9"}}, "call": "Hash", "args": [{"int": 1}], "steps": [
       {"id": "Q1-A", "title": "a", "source": {"cite": {"section": "9"}}, "call": "add", "args": [{"hex": "01"}]},
       {"id": "Q1-B", "title": "b", "call": "sum", "args": []},
       {"id": "Q1-C", "title": "c", "source": {"cite": {"section": "9"}}, "call": "sum", "args": [], "expect": {"hex": "02"}},
       {"id": "Q1-D", "title": "d", "source": {"cite": {"section": "9"}}, "call": "mean", "args": [], "expect": {"f64": "0.5"}, "tolerance": {"ulps": 2, "section": "9", "quote": "Q"}}
     ]}
  ]
}`

/** The base contract with its one occurrence of `find` replaced. */
const seqEdit = (find: string, put: string): string => {
  const i = SEQ_BASE.indexOf(find)
  if (i < 0 || SEQ_BASE.indexOf(find, i + 1) >= 0) {
    return `the base does not hold this once: ${find}`
  }
  return SEQ_BASE.slice(0, i) + put + SEQ_BASE.slice(i + find.length)
}

/** What reading a contract says: its shape's refusals, or nothing. */
const seqErrors = (text: string): string => {
  const c = contractParse(text, "seq")
  return (c.isErr() ? c.error : contractShapeErrors(c.value)).join(" | ")
}

const seqClause = (c: Contract, id: string): Clause | null => {
  for (const k of c.clauses) {
    if (k.id === id) {
      return k
    }
  }
  return null
}

const seqSigShown = (f: FnSig | null): string => (f === null ? "-" : `${f.name}/${f.params.length}: ${f.returns}`)

/** The four lookups every gate walks a sequence with. */
const seqLookups = (t: Suite, c: Contract): void => {
  const q = seqClause(c, "Q1")
  const v = seqClause(c, "V1")
  if (q === null || v === null) {
    t.fail("lookups", "the base has no Q1 or V1")
    return
  }
  t.eqStr(
    "a sequence's calls are its construction, then its steps in order",
    typesCalls(q)
      .map((k: Clause): string => k.id)
      .join(" "),
    "Q1 Q1-A Q1-B Q1-C Q1-D",
  )
  t.ok("a vector's one call is itself", typesCalls(v).length === 1)
  const calls = typesCalls(q)
  const sigs: string[] = []
  for (const k of calls) {
    sigs.push(seqSigShown(typesSig(c, q, k)))
  }
  t.eqStr("each call's signature", sigs.join(" "), "Hash/1: void add/1: void sum/0: bytes sum/0: bytes mean/0: f64")
  t.eqStr("a vector's signature is its function's", seqSigShown(typesSig(c, v, v)), "enc/1: string")
  const x = typesClass(c, "Hash")
  if (x === null) {
    t.fail("typesClass", "finds no Hash")
    return
  }
  t.eqStr("a method by name", seqSigShown(typesMethod(x, "sum")), "sum/0: bytes")
  t.ok("no such method", typesMethod(x, "Sum") === null)
  t.ok("no such class", typesClass(c, "hash") === null)
}

/** An unchecked call's arguments, settled against add(n: u8): how many settle, or the refusals. */
const seqSettle = (call: string): string => {
  const f = new FnSig()
  f.name = "add"
  const p = new Param()
  p.name = "n"
  p.type = "u8"
  f.params.push(p)
  const raw = literalsParseCall(call).expect("a call")
  const r = literalsSettleArgs(f, raw.args)
  return r.isErr() ? r.error.map((e: CellError): string => `${e.cell}: ${e.message}`).join(" | ") : `${r.value.length}`
}

export const main = (): i32 => {
  const t = new Suite("spec/contract sequence")
  t.eqStr("the base is accepted", seqErrors(SEQ_BASE), "")
  const c = contractParse(SEQ_BASE, "seq").expect("the base parses")
  seqLookups(t, c)
  const w1 = contractWrite(c)
  const again = contractParse(w1, "seq").expect("the written base parses")
  t.eqStr("written and read again, it is the same", contractWrite(again), w1)
  t.ok(
    "the steps are written in order",
    w1.indexOf(`"Q1-A"`) < w1.indexOf(`"Q1-B"`) && w1.indexOf(`"Q1-C"`) < w1.indexOf(`"Q1-D"`),
  )
  t.ok("the class is written", w1.indexOf(`"classes"`) > 0 && w1.indexOf(`"returns": "void"`) > 0)
  t.eqStr("an argument that fits", seqSettle("add(255)"), "1")
  t.eqStr("one past its type", seqSettle("add(256)"), "Call: argument 1 of add (n) is u8, not an int 256")
  t.eqStr("one too many", seqSettle("add(1, 2)"), "Call: add takes 1 argument(s), not 2")

  const nCls = `"name": "Hash"`
  const pN = `{"name": "n", "type": "i32"}`
  const add = `{"name": "add", "params": [{"name": "b", "type": "bytes"}], "returns": "void"}`
  const head = `"source": {"cite": {"section": "9"}}, "call": "Hash", "args": [{"int": 1}], "steps"`
  const stepA = `"source": {"cite": {"section": "9"}}, "call": "add", "args": [{"hex": "01"}]`
  const stepB = `"title": "b", "call": "sum", "args": []`
  const stepC = `"source": {"cite": {"section": "9"}}, "call": "sum", "args": [], "expect": {"hex": "02"}`
  const stepD = `"source": {"cite": {"section": "9"}}, "call": "mean", "args": [], "expect": {"f64": "0.5"}, "tolerance": {"ulps": 2, "section": "9", "quote": "Q"}`
  const rows: string[][] = [
    // The classes.
    [nCls, `"name": "9H"`, `classes[0].name: a class name | clauses[1].call: a class of "classes"`],
    [
      nCls,
      `"name": "Suite"`,
      `classes[0].name: "Suite" is a name the generated test uses itself (its helpers and locals, and names starting plain_ clause_ table_ v_ a_ s_ seq_), so the test cannot build such a class | clauses[1].call: a class of "classes"`,
    ],
    [
      pN,
      `{"name": "n", "type": "Key"}`,
      "classes[0].params[0].type: one of bytes bytes? string string? bool bool? f64 f64? secret-bytes secret-bytes? i8 i8? i16 i16? i32 i32? i64 i64? u8 u8? u16 u16? u32 u32? u64 u64? words16 words16? words32 words32? words64 words64?",
    ],
    [
      pN,
      `{"name": "n", "type": "bytes", "form": "window"}`,
      "classes[0].params[0].form: absent: a constructor or method takes a parameter as one value",
    ],
    [
      add,
      `{"name": "constructor", "params": [], "returns": "void"}`,
      "classes[0].methods[0].name: a method name | clauses[1].steps[0].call: a method of Hash",
    ],
    [
      add,
      `{"name": "a-b", "params": [], "returns": "void"}`,
      "classes[0].methods[0].name: a method name | clauses[1].steps[0].call: a method of Hash",
    ],
    [
      add,
      add.slice(0, add.length - 7) + `"Void"}`,
      "classes[0].methods[0].returns: void, or one of bytes bytes? string string? bool bool? f64 f64? secret-bytes secret-bytes? i8 i8? i16 i16? i32 i32? i64 i64? u8 u8? u16 u16? u32 u32? u64 u64? words16 words16? words32 words32? words64 words64?",
    ],
    [
      add,
      `{"name": "add", "params": [{"name": "b", "type": "bytes", "form": "window"}], "returns": "void"}`,
      "classes[0].methods[0].params[0].form: absent: a constructor or method takes a parameter as one value",
    ],
    [
      add,
      `{"name": "add", "params": [{"name": "b", "type": "bytes"}], "returns": "void", "extra": 1}`,
      `classes[0].methods[0]: unknown field "extra"`,
    ],
    [
      add,
      `{"name": "add", "params": [{"name": "b", "type": "bytes"}]}`,
      "classes[0].methods[0].returns: missing; a string",
    ],
    [
      `"returns": "string"}`,
      `"returns": "void"}`,
      "functions[0].returns: one of bytes bytes? string string? bool bool? f64 f64? secret-bytes secret-bytes? i8 i8? i16 i16? i32 i32? i64 i64? u8 u8? u16 u16? u32 u32? u64 u64? words16 words16? words32 words32? words64 words64?",
    ],
    [
      `"classes": [`,
      `"classes": [{"name": "K", "params": [], "methods": []}, `,
      "classes[0].methods: a non-empty array",
    ],
    // The construction.
    [`"call": "Hash"`, `"call": "Hush"`, `clauses[1].call: a class of "classes"`],
    [head, `"call": "Hash", "args": [{"int": 1}], "steps"`, "clauses[1].source: where the arguments are printed"],
    [
      head,
      `"source": {"cite": {"section": "9"}}, "call": "Hash", "args": [], "steps"`,
      "clauses[1].source: absent: the call has no arguments and nothing checked, so nothing comes from it",
    ],
    [head, `"call": "Hash", "args": [], "steps"`, ""],
    [
      head,
      `"source": {"spec": "9"}, "call": "Hash", "args": [{"int": 1}], "steps"`,
      "clauses[1].source: a citation of the section that prints the arguments: no result is checked",
    ],
    [
      head,
      `"source": {"cite": {"section": "9"}}, "call": "Hash", "args": [{"int": 1}], "expect": {"int": 1}, "steps"`,
      `clauses[1]: unknown field "expect"`,
    ],
    // The steps.
    [stepA, `"call": "add", "args": [{"hex": "01"}]`, "clauses[1].steps[0].source: where the arguments are printed"],
    [
      stepA,
      `"source": {"spec": "9"}, "call": "add", "args": [{"hex": "01"}]`,
      "clauses[1].steps[0].source: a citation of the section that prints the arguments: no result is checked",
    ],
    [
      stepA,
      `"source": {"command": "x"}, "call": "add", "args": [{"hex": "01"}]`,
      "clauses[1].steps[0].source: a citation of the section that prints the arguments: no result is checked",
    ],
    [stepA, `${stepA}, "expect": {"hex": "01"}`, "clauses[1].steps[0].expect: absent: Hash.add returns nothing"],
    [
      stepA,
      `${stepA}, "tolerance": {"ulps": 2, "section": "9", "quote": "Q"}`,
      "clauses[1].steps[0].tolerance: absent: the step's result is not checked",
    ],
    [
      stepA,
      `"source": {"cite": {"section": "9"}}, "call": "put", "args": [{"hex": "01"}]`,
      "clauses[1].steps[0].call: a method of Hash",
    ],
    [
      stepA,
      `"source": {"cite": {"section": "9"}}, "call": "add", "args": [{"call": "enc", "args": [{"hex": "01"}]}]`,
      "clauses[1].steps[0].args[0]: a literal: a sequence's argument is not a call",
    ],
    [
      stepB,
      `"title": "b", "source": {"cite": {"section": "9"}}, "call": "sum", "args": []`,
      "clauses[1].steps[1].source: absent: the call has no arguments and nothing checked, so nothing comes from it",
    ],
    [
      stepB,
      `"title": "b", "section": "9", "call": "sum", "args": []`,
      "clauses[1].steps[1].section: absent: the call has no source",
    ],
    [stepB, `"title": "", "call": "sum", "args": []`, "clauses[1].steps[1].title: a non-empty string"],
    [
      stepC,
      `"call": "sum", "args": [], "expect": {"hex": "02"}`,
      "clauses[1].steps[2].source: where the expected value comes from",
    ],
    [
      stepC,
      `"source": {"spec": "9"}, "call": "sum", "args": [], "expect": {"hex": "02"}`,
      "clauses[1].steps[2].expect: a spec source states only null or a bool; cite or compute any other value | clauses[1].steps[2].section: the section number printing the args, in the main source or the one sectionSource names",
    ],
    [stepC, `${stepC}, "covers": ["R1"]`, `clauses[1].steps[2]: unknown field "covers"`],
    [
      stepD,
      `"source": {"cite": {"section": "9"}}, "call": "mean", "args": [], "expect": {"f64": "0.5"}, "tolerance": {"ulps": 0, "section": "9", "quote": "Q"}`,
      "",
    ],
    [stepD, stepD.slice(0, stepD.indexOf(`, "tolerance"`)), ""],
    [`"expect": {"str": "00"}}`, `"expect": {"str": "00"}, "steps": []}`, `clauses[0]: unknown field "steps"`],
    [`"id": "Q1-B"`, `"id": "Q1 B"`, "clauses[1].steps[1].id: an id"],
    [`"kind": "sequence"`, `"kind": "sequences"`, `clauses[1].kind: "vector", "property" or "sequence"`],
    [`"id": "Q1", "title": "q"`, `"id": "Q1", "title": ""`, "clauses[1].title: a non-empty string"],
    [`"functions": [{"name": "enc"`, `"functions": [{"name": "Hash"`, ""],
    [
      `"clauses": [`,
      `"outOfScope": [{"name": "Hash", "reason": "r"}], "clauses": [`,
      `outOfScope[0].name: "Hash" is a class the contract tests, so it cannot be out of scope`,
    ],
    [
      `"clauses": [`,
      `"outOfScope": [{"name": "enc", "reason": "r"}], "clauses": [`,
      `outOfScope[0].name: "enc" is a function the contract tests, so it cannot be out of scope`,
    ],
    [`"clauses": [`, `"outOfScope": [{"name": "Hasher", "reason": "r"}], "clauses": [`, ""],
  ]
  for (const r of rows) {
    t.eqStr(`${r[0]} -> ${r[1]}`, seqErrors(seqEdit(r[0], r[1])), r[2])
  }
  const bare = SEQ_BASE.slice(0, SEQ_BASE.indexOf(`,\n       {"id": "Q1-C"`))
  t.eqStr(
    "a sequence that checks nothing",
    seqErrors(`${bare}]}]}`),
    "clauses[1].steps: at least one step with an expect: a sequence that checks nothing tests nothing",
  )
  const none = `${SEQ_BASE.slice(0, SEQ_BASE.indexOf(`"classes"`))}"classes": [], ${SEQ_BASE.slice(SEQ_BASE.indexOf(`"clauses"`), SEQ_BASE.indexOf(`,\n    {"kind": "sequence"`))}]}`
  t.eqStr("no class at all", seqErrors(none), "contract.classes: a non-empty array, or absent")
  return t.done()
}
