/**
 * `spec/source/vectorfile` — a pinned file of test vectors in Wycheproof's
 * JSON format, and the vectors a contract's `vectorFiles` entry takes from it.
 *
 * A file holds `testGroups`, each with its own members (`keySize`) and its
 * `tests`; a case has a `tcId`, a `comment`, `flags`, a `result` (`valid`,
 * `invalid` or `acceptable`) and its inputs and output, bytes as lowercase
 * hex. An entry says which member each argument is, what each result expects,
 * and which cases it leaves out. vectorFileExpand is the one reading of an
 * entry: extraction writes what it returns into the contract, and `spec check`
 * runs it again on the pinned file and refuses a contract that differs, so no
 * value, count or case in the contract is taken on its own word.
 *
 * Nothing is dropped silently: each filter and the limit count what they
 * leave out, one that leaves out nothing is refused, and a case whose result
 * the entry gives no expectation is refused, never skipped.
 */

import {
  JSON_VALUE_ARRAY,
  JSON_VALUE_BOOLEAN,
  JSON_VALUE_NULL,
  JSON_VALUE_NUMBER,
  JSON_VALUE_OBJECT,
  JSON_VALUE_STRING,
  JsonDocument,
  JsonValue,
} from "nish/json-value"
import { diagWrapError } from "../../core/diag"
import { jsonIntMember, jsonMember, jsonStringMember, newJsonDocument, parseJson } from "../../core/json"
import { charsFirstControl, charsIsLowerHex } from "../contract/chars"
import { literalsSettleVector, RawKind, RawLiteral } from "../contract/literals"
import {
  Clause,
  ClauseKind,
  Contract,
  FileCase,
  FnSig,
  VectorFile,
  VectorFilter,
  VectorSource,
  VectorSourceKind,
} from "../contract/types"
import { vocabBaseOf, vocabHas, vocabIsIntType, vocabValueType } from "../contract/vocab"
import { gitdiffCompare } from "../pr/gitdiff"
import { hiddenProblem } from "./hidden"

/** The most cases one entry takes: past it, a contract and its tests stop being readable. */
export const VECTOR_FILE_MAX_CASES: i32 = 256

/** One case of a file, before an entry reads its members. */
class VectorFileCase {
  /** The index of its group in `testGroups`. */
  group: i32
  /** Its group. */
  groupNode: JsonValue
  /** The case. */
  node: JsonValue
  /** Its `tcId`. */
  tcId: i64
  /** Its `comment`. */
  comment: string
  /** Its `result`. */
  result: string
  /** Its `flags`. */
  flags: string[]
  /** Makes a case. */
  constructor(
    group: i32,
    groupNode: JsonValue,
    node: JsonValue,
    tcId: i64,
    comment: string,
    result: string,
    flags: string[],
  ) {
    this.group = group
    this.groupNode = groupNode
    this.node = node
    this.tcId = tcId
    this.comment = comment
    this.result = result
    this.flags = flags
  }
}

/** The vectors an entry takes from its file, and the count of what it left out. */
export class VectorFileCases {
  /** The vectors, in the file's order. */
  clauses: Clause[]
  /** How many cases the file holds. */
  total: i64
  /** How many cases each filter leaves out, in the entry's order. */
  left: i64[]
  /** How many the limit leaves out. */
  over: i64
  /** The group of each `tcId` in the file. */
  groups: Map<string, i64>
  /** Starts with no case. */
  constructor() {
    this.clauses = []
    this.total = 0
    this.left = []
    this.over = 0
    this.groups = new Map<string, i64>()
  }
}

/** A case as messages and test titles name it: `tcId 4, "comment" [Flag]`. */
const vectorFileCaseName = (c: VectorFileCase): string => {
  const comment = c.comment.length > 0 ? `, "${c.comment}"` : ""
  const flags = c.flags.length > 0 ? ` [${c.flags.join(", ")}]` : ""
  return `tcId ${c.tcId}${comment}${flags}`
}

/** A string that is copied into a test's name: one line, with no control character. */
const vectorFileText = (text: string, at: string): Result<string, string> => {
  const ch = charsFirstControl(text)
  if (ch !== null) {
    return Err(`${at} holds ${ch}, which cannot be in a test's name`)
  }
  // A \u escape spells a character the check of the file's own bytes never sees.
  const hidden = hiddenProblem(text, at)
  return hidden !== null ? Err(hidden) : Ok(text)
}

const vectorFileReadCase = (
  doc: JsonDocument,
  group: i32,
  groupNode: JsonValue,
  node: JsonValue,
  at: string,
): Result<VectorFileCase, string> => {
  const id = diagWrapError(jsonIntMember(doc, node, "tcId"), `${at}: `, "").orReturn()
  const named = `tcId ${id}`
  const result = diagWrapError(jsonStringMember(doc, node, "result"), `${named}: `, "").orReturn()
  if (!vocabHas(["valid", "invalid", "acceptable"], result)) {
    return Err(`${named}: its result is "${result}", not valid, invalid or acceptable`)
  }
  const comment = diagWrapError(jsonStringMember(doc, node, "comment"), `${named}: `, "").orReturn()
  const flags: string[] = []
  const list = diagWrapError(jsonMember(doc, node, "flags", JSON_VALUE_ARRAY), `${named}: `, "").orReturn()
  for (let i = 0; i < doc.length(list); i++) {
    const f = doc.at(list, i)
    if (doc.kind(f) !== JSON_VALUE_STRING) {
      return Err(`${named}: "flags" must be an array of strings`)
    }
    flags.push(vectorFileText(doc.string(f), `${named}: a flag`).orReturn())
  }
  const said = vectorFileText(comment, `${named}: its comment`).orReturn()
  return Ok(new VectorFileCase(group, groupNode, node, id, said, result, flags))
}

/** Every case of the file, in order: each `tcId` once, and as many as `numberOfTests` says. */
const vectorFileRead = (
  doc: JsonDocument,
  text: string,
  shown: string,
  groups: Map<string, i64>,
): Result<VectorFileCase[], string> => {
  const root = parseJson(doc, text, shown).orReturn()
  const list = diagWrapError(
    jsonMember(doc, root, "testGroups", JSON_VALUE_ARRAY),
    `${shown} is not a Wycheproof test-vector file: `,
    "",
  ).orReturn()
  const cases: VectorFileCase[] = []
  for (let g = 0; g < doc.length(list); g++) {
    const group = doc.at(list, g)
    const at = `${shown}: testGroups[${g}]`
    const tests = diagWrapError(jsonMember(doc, group, "tests", JSON_VALUE_ARRAY), `${at}: `, "").orReturn()
    for (let i = 0; i < doc.length(tests); i++) {
      const one = diagWrapError(
        vectorFileReadCase(doc, g, group, doc.at(tests, i), `testGroups[${g}].tests[${i}]`),
        `${shown}: `,
        "",
      ).orReturn()
      const key = `${one.tcId}`
      if (groups.has(key)) {
        return Err(`${shown}: tcId ${key} is given to two cases`)
      }
      groups.set(key, toI64(g))
      cases.push(one)
    }
  }
  const said = diagWrapError(jsonIntMember(doc, root, "numberOfTests"), `${shown}: `, "").orReturn()
  if (said !== toI64(cases.length)) {
    return Err(`${shown}: numberOfTests is ${said}, but it holds ${cases.length} case(s)`)
  }
  return Ok(cases)
}

/** A number, string or bool member as a filter writes it. */
const vectorFileScalar = (doc: JsonDocument, v: JsonValue): string | null => {
  const kind = doc.kind(v)
  if (kind === JSON_VALUE_STRING) {
    return doc.string(v)
  }
  if (kind === JSON_VALUE_NUMBER) {
    return doc.numberText(v)
  }
  if (kind === JSON_VALUE_BOOLEAN) {
    return doc.boolean(v) ? "true" : "false"
  }
  return null
}

/** Whether a filter matches a case; an error when its group has no such member. */
const vectorFileMatches = (doc: JsonDocument, x: VectorFilter, c: VectorFileCase): Result<boolean, string> => {
  if (x.on === "flag") {
    return Ok(vocabHas(c.flags, x.value))
  }
  if (x.on === "result") {
    return Ok(c.result === x.value)
  }
  if (x.on === "tcId") {
    return Ok(`${c.tcId}` === x.value)
  }
  const name = x.name ?? ""
  const have = vectorFileScalar(doc, doc.get(c.groupNode, name))
  if (have === null) {
    return Err(`testGroups[${c.group}] has no member ${name} that is a string, a number or a bool`)
  }
  return Ok(have === x.value)
}

/**
 * A filter as a spec writes it: `Skip flag SizeTooLarge`, `Take group keySize 128`.
 *
 * @param x the filter
 * @returns its verb, what it matches on, and the value
 */
export const vectorFilterText = (x: VectorFilter): string => {
  const name = x.name
  return `${x.take ? "Take" : "Skip"} ${x.on}${name !== null ? ` ${name}` : ""} ${x.value}`
}

/** What a member's JSON value is, for a message. */
const vectorFileKindName = (kind: i32): string => {
  if (kind === JSON_VALUE_OBJECT) {
    return "an object"
  }
  if (kind === JSON_VALUE_ARRAY) {
    return "an array"
  }
  if (kind === JSON_VALUE_NUMBER) {
    return "a number"
  }
  if (kind === JSON_VALUE_BOOLEAN) {
    return "a bool"
  }
  return kind === JSON_VALUE_NULL ? "null" : "a string"
}

/** Whether a JSON number is an integer in digits: no fraction, no exponent. */
const vectorFileIsWhole = (text: string): boolean => {
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i)
    if ((ch < 48 || ch > 57) && !(i === 0 && ch === 45)) {
      return false
    }
  }
  return true
}

/** A member's value as the literal a value of `type` is written as. */
const vectorFileLiteral = (doc: JsonDocument, v: JsonValue, type: string): Result<RawLiteral, string> => {
  const kind = doc.kind(v)
  const base = vocabValueType(vocabBaseOf(type))
  if (kind === JSON_VALUE_NULL) {
    return Ok(new RawLiteral(RawKind.Null, ""))
  }
  if (kind === JSON_VALUE_STRING && base === "bytes") {
    const hex = doc.string(v)
    if (hex.length === 0) {
      return Ok(new RawLiteral(RawKind.Empty, ""))
    }
    if (hex.length % 2 !== 0 || !charsIsLowerHex(hex, hex.length)) {
      return Err("is not whole bytes in lowercase hex")
    }
    return Ok(new RawLiteral(RawKind.Bytes, hex))
  }
  if (kind === JSON_VALUE_STRING && base === "string") {
    return Ok(new RawLiteral(RawKind.Str, doc.string(v)))
  }
  if (kind === JSON_VALUE_NUMBER && vocabIsIntType(base)) {
    const text = doc.numberText(v)
    if (!vectorFileIsWhole(text)) {
      return Err(`is ${text}, which is not a whole number in decimal digits`)
    }
    return Ok(new RawLiteral(RawKind.Int, text))
  }
  if (kind === JSON_VALUE_BOOLEAN && base === "bool") {
    const lit = new RawLiteral(RawKind.Bool, "")
    lit.flag = doc.boolean(v)
    return Ok(lit)
  }
  return Err(`is ${vectorFileKindName(kind)}, which cannot be read as ${type}`)
}

/** The value of member `name` of a case, or of its group: exactly one of them has it. */
const vectorFileMember = (
  doc: JsonDocument,
  c: VectorFileCase,
  name: string,
  type: string,
): Result<RawLiteral, string> => {
  const own = doc.get(c.node, name)
  const shared = doc.get(c.groupNode, name)
  if (doc.kind(own) !== 0 && doc.kind(shared) !== 0) {
    return Err(`"${name}" is a member of the case and of its group: which one is meant is not clear`)
  }
  const v = doc.kind(own) !== 0 ? own : shared
  if (doc.kind(v) === 0) {
    return Err(`neither the case nor its group has a member "${name}"`)
  }
  const lit = vectorFileLiteral(doc, v, type)
  return lit.isErr() ? diagWrapError(lit, `"${name}" `, "") : lit
}

/** What a case expects, by the word its result maps to: `true`, `false`, `null` or a member. */
const vectorFileExpect = (
  doc: JsonDocument,
  c: VectorFileCase,
  word: string,
  type: string,
): Result<RawLiteral, string> => {
  if (word === "null") {
    return Ok(new RawLiteral(RawKind.Null, ""))
  }
  if (word === "true" || word === "false") {
    const lit = new RawLiteral(RawKind.Bool, "")
    lit.flag = word === "true"
    return Ok(lit)
  }
  return vectorFileMember(doc, c, word, type)
}

/** The vector one case makes. */
const vectorFileClause = (
  doc: JsonDocument,
  c: VectorFileCase,
  entry: VectorFile,
  fn: FnSig,
): Result<Clause, string> => {
  const word = c.result === "valid" ? entry.expect : c.result === "invalid" ? entry.invalid : entry.acceptable
  if (word === null) {
    return Err(
      `its result is ${c.result}, and ${entry.id} does not say what that expects: give it an expectation ("${c.result} is null") or leave it out ("Skip: ${entry.id} result ${c.result}, <reason>")`,
    )
  }
  const args: RawLiteral[] = []
  for (let i = 0; i < entry.args.length && i < fn.params.length; i++) {
    args.push(vectorFileMember(doc, c, entry.args[i], fn.params[i].type).orReturn())
  }
  const expect = vectorFileExpect(doc, c, word, fn.returns).orReturn()
  const settled = literalsSettleVector(fn, args, expect, [])
  if (settled.isErr()) {
    const why: string[] = []
    for (const e of settled.error) {
      why.push(e.message)
    }
    return Err(why.join("; "))
  }
  const k = new Clause(ClauseKind.Vector)
  k.id = `${entry.id}-TC${c.tcId}`
  k.title = `${entry.title}: ${vectorFileCaseName(c)}`
  for (const r of entry.covers) {
    k.covers.push(r)
  }
  const of = new FileCase(entry.id)
  of.group = toI64(c.group)
  of.tcId = c.tcId
  const source = new VectorSource(VectorSourceKind.File)
  source.file = of
  k.source = source
  k.call = entry.call
  k.args = settled.value.args
  k.expect = settled.value.expect
  return Ok(k)
}

/** What makes two cases of one kind to a limit: their group, result and set of flags. */
const vectorFileKind = (c: VectorFileCase): string => {
  const flags: string[] = []
  for (const f of c.flags) {
    if (!vocabHas(flags, f)) {
      flags.push(f)
    }
  }
  const sorted = flags.sort(gitdiffCompare)
  return `${c.group}\n${c.result}\n${sorted.join("\n")}`
}

/** The cases `x` keeps of `cases`, with how many it leaves out counted into `out.left`. */
const vectorFileFilter = (
  doc: JsonDocument,
  x: VectorFilter,
  cases: VectorFileCase[],
  out: VectorFileCases,
): Result<VectorFileCase[], string> => {
  const kept: VectorFileCase[] = []
  for (const c of cases) {
    const matches = vectorFileMatches(doc, x, c).orReturn()
    if (matches === x.take) {
      kept.push(c)
    }
  }
  const left = toI64(cases.length) - toI64(kept.length)
  if (left === 0) {
    return Err(`"${vectorFilterText(x)}" leaves out no case: drop it, or correct what it names`)
  }
  out.left.push(left)
  return Ok(kept)
}

/** The first `limit` cases of each kind (vectorFileKind). */
const vectorFileLimit = (cases: VectorFileCase[], limit: i64): VectorFileCase[] => {
  const seen = new Map<string, u32>()
  const kept: VectorFileCase[] = []
  for (const c of cases) {
    const kind = vectorFileKind(c)
    const n: u32 = seen.get(kind) ?? 0
    if (toI64(n) < limit) {
      seen.set(kind, n + 1)
      kept.push(c)
    }
  }
  return kept
}

/**
 * The vectors an entry takes from its file, computed from the file's text
 * alone: the entry's own counts are not read.
 *
 * @param text the file's text
 * @param shown what messages call the file
 * @param entry which members the arguments and result are, and what is left out
 * @param fn the function the entry calls
 * @returns the vectors and counts, or why the file or the entry cannot be read
 */
export const vectorFileExpand = (
  text: string,
  shown: string,
  entry: VectorFile,
  fn: FnSig,
): Result<VectorFileCases, string> => {
  const doc = newJsonDocument()
  const out = new VectorFileCases()
  let cases = vectorFileRead(doc, text, shown, out.groups).orReturn()
  out.total = toI64(cases.length)
  const invalid = entry.invalid
  if (invalid !== null && invalid === entry.expect) {
    return Err(`an invalid case expects ${invalid}, the same as a valid one, so the test could not tell them apart`)
  }
  for (const x of entry.filters) {
    const kept = diagWrapError(vectorFileFilter(doc, x, cases, out), `${shown}: `, "").orReturn()
    cases = kept
  }
  if (cases.length === 0) {
    return Err(`${shown}: every case is left out, so ${entry.id} tests nothing`)
  }
  if (entry.limit >= 0) {
    const kept = vectorFileLimit(cases, entry.limit)
    out.over = toI64(cases.length) - toI64(kept.length)
    if (out.over === 0) {
      return Err(`${shown}: a limit of ${entry.limit} of a kind leaves out no case: drop it`)
    }
    cases = kept
  }
  if (cases.length > VECTOR_FILE_MAX_CASES) {
    return Err(
      `${shown}: ${entry.id} takes ${cases.length} cases, more than the ${VECTOR_FILE_MAX_CASES} a contract keeps readable: choose with "Take:" or "Skip:", or take a few of each kind with "Limit: ${entry.id} 2 of a kind, <reason>"`,
    )
  }
  for (const c of cases) {
    const k = diagWrapError(vectorFileClause(doc, c, entry, fn), `${shown}: ${vectorFileCaseName(c)}: `, "").orReturn()
    out.clauses.push(k)
  }
  return Ok(out)
}

/**
 * Whether a source is a file of test vectors: a `vectorFiles` entry reads it.
 *
 * @param contract the contract
 * @param id the source's id
 * @returns true when an entry names it
 */
export const vectorFileIsSource = (contract: Contract, id: string): boolean => {
  const list = contract.vectorFiles
  if (list === null) {
    return false
  }
  const files: VectorFile[] = list
  for (const f of files) {
    if (f.source === id) {
      return true
    }
  }
  return false
}

/**
 * A `vectorFiles` entry's counts in words: `HKDF: 9 of 12 cases of
 * wycheproof`, then one line for each filter and the limit, with how many
 * cases it left out and why.
 *
 * @param f the entry
 * @returns the lines, the first naming the entry
 */
export const vectorFileCounts = (f: VectorFile): string[] => {
  const out: string[] = [`${f.id}: ${f.taken} of ${f.total} cases of ${f.source}`]
  for (const x of f.filters) {
    out.push(`left out ${x.count} by ${vectorFilterText(x)}: ${x.reason}`)
  }
  if (f.limit >= 0) {
    out.push(`left out ${f.over} by Limit ${f.limit} of a kind: ${f.limitReason}`)
  }
  return out
}
