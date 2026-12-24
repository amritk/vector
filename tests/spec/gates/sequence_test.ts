import { writeFileSync } from "nish:fs"
import { Suite } from "nish/testing"
import { joinPath, makeTempDir, mkdirAll, readTextOrNull } from "../../../src/core/fs"
import { CheckContext, checkContract, checkLines } from "../../../src/spec/check"
import { contractParse } from "../../../src/spec/contract/read"
import { gateWarnings } from "../../../src/spec/gates/note"

// The gates over a sequence: each call's bytes, source and types are checked
// as an ordinary vector's are, at the call's own id. The transcript contract
// quotes the real RFC 8448; the tally contract is a spec of vector's own.

const SEQ_GATE_TLS: string = "tests/fixtures/transcript"
const SEQ_GATE_TLS_JSON: string = "contracts/rfc8448-transcript.json"
const SEQ_GATE_TALLY: string = "tests/fixtures/sequence"
const SEQ_GATE_TALLY_JSON: string = "contracts/tally.json"

/** `text` with the first `from` after `mark` made `to`; "" when there is none. */
const seqGateEdit = (text: string, mark: string, from: string, to: string): string => {
  const start = text.indexOf(mark)
  if (start < 0) {
    return ""
  }
  const tail = text.slice(start)
  const at = tail.indexOf(from)
  if (at < 0) {
    return ""
  }
  return `${text.slice(0, start)}${tail.slice(0, at)}${to}${tail.slice(at + from.length)}`
}

/** What `spec check` finds in `text` as the contract at `path`, then each warning of a call never made. */
const seqGateFound = (path: string, root: string, text: string): string => {
  const parsed = contractParse(text, "c")
  if (!parsed.ok) {
    return `parse: ${parsed.error.join("|")}`
  }
  const ctx = new CheckContext(path, root)
  const out = checkLines(checkContract(ctx, parsed.value))
  for (const n of gateWarnings(ctx)) {
    if (n.message.indexOf("nothing here tests it") >= 0) {
      out.push(`warning: ${n.at}: ${n.message}`)
    }
  }
  return out.join("|")
}

class SeqGateRow {
  name: string
  mark: string
  from: string
  to: string
  want: string
  constructor(name: string, mark: string, from: string, to: string, want: string) {
    this.name = name
    this.mark = mark
    this.from = from
    this.to = to
    this.want = want
  }
}

const seqGateRows = (t: Suite, dir: string, json: string, rows: SeqGateRow[]): void => {
  const path = joinPath(dir, json)
  const text = readTextOrNull(path) ?? ""
  t.eqStr(`${json} is accepted`, seqGateFound(path, ".", text), "")
  for (const r of rows) {
    t.eqStr(r.name, seqGateFound(path, ".", seqGateEdit(text, r.mark, r.from, r.to)), r.want)
  }
}

/** The transcript tree copied to a temporary directory, with `from` in the RFC made `to`, and checked there. */
const seqGateCopied = (from: string, to: string): string => {
  const root = makeTempDir("vector-seq-gate-").expect("temp dir")
  for (const d of ["contracts", "specs", "rfcs"]) {
    mkdirAll(joinPath(root, d), 0o755).expect("mkdir")
  }
  for (const f of [SEQ_GATE_TLS_JSON, "specs/rfc8448-transcript.xml", "rfcs/rfc8448.txt"]) {
    const text = readTextOrNull(joinPath(SEQ_GATE_TLS, f)) ?? ""
    const copy = f === "rfcs/rfc8448.txt" ? seqGateEdit(text, "", from, to) : text
    writeFileSync(joinPath(root, f), copy).expect("write")
  }
  const path = joinPath(root, SEQ_GATE_TLS_JSON)
  return seqGateFound(path, root, readTextOrNull(path) ?? "")
}

/** The gates over sequences. */
export const main = (): i32 => {
  const t = new Suite("spec/gates/sequence")
  seqGateRows(t, SEQ_GATE_TLS, SEQ_GATE_TLS_JSON, [
    new SeqGateRow(
      "a step's expected value must be printed",
      '"TS-1-AP"',
      '"9608',
      '"9609',
      `fidelity: TS-1-AP.expect: the 32-byte expect is not printed in rfc8448 §3 ("Simple 1-RTT Handshake")`,
    ),
    new SeqGateRow(
      "so must a step's argument, though nothing is checked",
      '"TS-1-SH"',
      '"0200',
      '"0201',
      `fidelity: TS-1-SH.args[0]: the 90-byte args[0] is not printed in rfc8448 §3 ("Simple 1-RTT Handshake")`,
    ),
    new SeqGateRow(
      "the label's length is checked",
      '"TS-1-AP"',
      "hash (32 octets)",
      "hash (33 octets)",
      `fidelity: TS-1-AP.expect: the value is printed in rfc8448 §3 ("Simple 1-RTT Handshake") under "hash (32 octets)", not under "hash (33 octets)"`,
    ),
    new SeqGateRow(
      "the label is checked",
      '"TS-1-AP"',
      "hash (32 octets)",
      "finished (32 octets)",
      `fidelity: TS-1-AP.expect: the value is printed in rfc8448 §3 ("Simple 1-RTT Handshake") under "hash (32 octets)", not under "finished (32 octets)"`,
    ),
    new SeqGateRow(
      "a step's section must exist",
      '"TS-1-AP"',
      '"section": "3"',
      '"section": "99"',
      "fidelity: TS-1-AP: RFC 8448 has no section 99",
    ),
    new SeqGateRow(
      "a step's id is one of the clauses'",
      '"TS-2-EMPTY"',
      "TS-2-EMPTY",
      "TS-1-AP",
      `ids: TS-1-AP: duplicate clause id "TS-1-AP"`,
    ),
    new SeqGateRow(
      "two methods of one name",
      '"methods"',
      "[",
      '[{"name": "digest", "params": [], "returns": "bytes"},',
      `ids: digest: duplicate Transcript method id "digest"`,
    ),
  ])
  t.eqStr("the RFC as pinned is accepted", seqGateCopied("96 08 10 2a", "96 08 10 2a"), "")
  t.eqStr(
    "the RFC edited after extraction is refused",
    seqGateCopied("96 08 10 2a", "96 08 10 2b"),
    "fidelity: sources: source rfc8448 (rfcs/rfc8448.txt) has SHA-256 1abf3c79166ef3d8794d6bd8740c655d772fbc423328e640211308d8fd7a54ae, but the contract pins 6564d1376d1ec744fc7a9993da15ebc1b9be361908b166091f47ef605c537fba: the source changed, so nothing citing it can be checked",
  )
  seqGateRows(t, SEQ_GATE_TALLY, SEQ_GATE_TALLY_JSON, [
    new SeqGateRow(
      "a step's argument has the wrong type",
      '"Q-1-ADD"',
      '"int": 3',
      '"str": "3"',
      `typing: Q-1-ADD: args[0]: add(n) wants i32, got string|fidelity: Q-1-ADD.args[0]: the string "3" is only part of a longer value in §3 ("Tally"): it must be printed whole (in quotes, on a line of its own, ending a line after "=" or ":", or as a "name=value," attribute)`,
    ),
    new SeqGateRow(
      "a step has an argument too many",
      '"Q-1-TOTAL"',
      '"args": []',
      '"args": [{"int": 1}]',
      `typing: Q-1-TOTAL: total takes 0 argument(s), got 1|fidelity: Q-1-TOTAL.args[0]: the integer 1 is printed in §3 ("Tally"), but never in one sentence with expect 5, so nothing pairs it with them as one test case|fidelity: Q-1-TOTAL.expect: the integer 5 is printed in §3 ("Tally"), but never in one sentence with args[0] 1, so nothing pairs it with them as one test case`,
    ),
    new SeqGateRow(
      "a step's result has the wrong type",
      '"Q-1-TOTAL"',
      '"int": 5',
      '"bool": true',
      `typing: Q-1-TOTAL: expect: total returns i32, got bool|fidelity: Q-1-TOTAL.expect: §3 ("Tally") does not state the expected result: R-TALLY does not require "true" as the result (an affirmative MUST, SHALL or REQUIRED to, a result verb, then "true"); R-FULL does not require "true" as the result (an affirmative MUST, SHALL or REQUIRED to, a result verb, then "true"); R-ROOT does not require "true" as the result (an affirmative MUST, SHALL or REQUIRED to, a result verb, then "true"); R-THIRD does not require "true" as the result (an affirmative MUST, SHALL or REQUIRED to, a result verb, then "true")`,
    ),
    new SeqGateRow(
      "the constructor's argument has the wrong type",
      '"Q-2"',
      '"int": 0',
      '"bool": true',
      "typing: Q-2: args[0]: Tally(start) wants i32, got bool",
    ),
    new SeqGateRow(
      "a constructor parameter twice",
      '"start"',
      '"start"',
      '"label"',
      `typing: Tally: duplicate parameter "label"`,
    ),
    new SeqGateRow(
      "a method's parameter twice",
      '"add"',
      '"name": "n",',
      '"name": "n", "type": "i32"}, {"name": "n",',
      `typing: Tally.add: duplicate parameter "n"|typing: Q-1-ADD: add takes 2 argument(s), got 1`,
    ),
    new SeqGateRow(
      "a class never built",
      '"classes": [',
      "[",
      '[{"name": "Idle", "params": [], "methods": [{"name": "go", "params": [], "returns": "i32"}]},',
      "coverage: Idle: no sequence builds Idle, so nothing here tests it",
    ),
    new SeqGateRow(
      "a method never called",
      '"classes": [',
      '"methods": [',
      '"methods": [{"name": "idle", "params": [], "returns": "i32"},',
      "warning: Tally: no sequence calls Tally.idle, so nothing here tests it",
    ),
    new SeqGateRow(
      "a function named as the class",
      '"tallyZero"',
      "tallyZero",
      "Tally",
      `ids: Tally: "Tally" is both a function and a class`,
    ),
    new SeqGateRow(
      "a function whose name differs in case",
      '"functions": [',
      "[",
      '[{"name": "tally", "params": [], "returns": "i32"},',
      "",
    ),
    new SeqGateRow(
      "a class given twice",
      '"bytes?"',
      "]\n    }",
      ']\n    }, {"name": "Tally", "params": [], "methods": [{"name": "go", "params": [], "returns": "i32"}]}',
      `ids: Tally: duplicate class id "Tally"`,
    ),
    new SeqGateRow(
      "a method named as the function",
      '"classes": [',
      '"methods": [',
      '"methods": [{"name": "tallyZero", "params": [], "returns": "i32"},',
      "warning: Tally: no sequence calls Tally.tallyZero, so nothing here tests it",
    ),
    new SeqGateRow(
      "a spec source must state the step's result",
      '"Q-2-EMPTY"',
      '"bool": true',
      '"bool": false',
      `provenance: Q-2-EMPTY.source: §3 ("Tally") does not state the expected result: R-EMPTY does not require "false" as the result (an affirmative MUST, SHALL or REQUIRED to, a result verb, then "false"); R-NONE does not require "false" as the result (an affirmative MUST, SHALL or REQUIRED to, a result verb, then "false")`,
    ),
    new SeqGateRow(
      "a tolerance's sentence must be printed",
      '"Q-1-ROOT"',
      "within 1 ulp",
      "within 2 ulp",
      `fidelity: Q-1-ROOT.tolerance: quote not found in §3 ("Tally"): "within 2 ulp of the square root of the total"`,
    ),
  ])
  return t.done()
}
