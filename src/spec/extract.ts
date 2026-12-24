/**
 * `spec/extract` — `vector spec extract`: an RFC XML v3 spec (xml2rfc's output
 * for a kramdown-rfc spec) to its canonical contract. The profile
 * (spec/profile) reads the contract; extract records what the profile cannot
 * know, the bytes it read, runs the gates `spec check` runs, and writes the
 * contract in one canonical form, so a committed contract can be checked
 * against its spec with `--check`. It never touches the network: an RFC found
 * nowhere is an error that says how to fetch it.
 */

import { JSON_VALUE_ARRAY, JSON_VALUE_OBJECT } from "nish/json-value"
import { diagErrorText, diagWrapError } from "../core/diag"
import { basename, dirname, joinPath, readTextOrNull, realpathOrNull } from "../core/fs"
import { sha256Hex } from "../core/hex"
import { jsonIntMember, jsonMember, jsonStringMember, newJsonDocument, parseJson } from "../core/json"
import { CheckContext, CheckNote, CheckReport, checkAddReader, checkContractWith, checkGates } from "./check"
import { AllowedSurvivor, Contract, SourceDecl } from "./contract/types"
import { contractWrite } from "./contract/write"
import {
  ProfileLocator,
  ProfileMd,
  ProfileRead,
  ProfileRefusal,
  ProfileRfcs,
  profileLocate,
  profileMdRead,
  profileRead,
  profileRefusalAt,
  profileRefusalPlace,
  profileWhere,
  profileWhereText,
} from "./profile/profile"
import { hiddenDropBreaks, hiddenProblem } from "./source/hidden"
import { SourceReaderKind, SourceReaders, sourceReaderFor, sourceReadersAdd, sourceReadersDefault } from "./source/load"
import { SourceRead, sourceCandidate, sourceLabel, sourceReadConfined } from "./source/path"
import { RfcDocument } from "./source/rfc"
import { vectorFileIsSource } from "./source/vectorfile"
import { XmlDocument, xmlDocParse } from "./xml/doc"

/** The suffix of the file beside a contract that holds its allowSurvivors. */
export const EXTRACT_SIDECAR_SUFFIX: string = ".survivors.json"

/** What extracting a spec gave: the contract's text, or why there is none. */
export class ExtractOutcome {
  /** The canonical contract; "" when there are refusals or errors. */
  text: string
  /**
   * Why the spec is refused (exit 1), each at a file and line. The profile's
   * refusals come with the ts-interface block's first, the block-count
   * refusal at their head, then the rest in XML document order; the gates'
   * findings, given only when the profile reads, as extractGateRefusals
   * orders them.
   */
  refusals: ProfileRefusal[]
  /** Why nothing could be judged (exit 2): an input that cannot be read. */
  errors: string[]
  /** Makes an empty outcome. */
  constructor() {
    this.text = ""
    this.refusals = []
    this.errors = []
  }
}

/** A file of test vectors read for the profile, and how messages name it. */
class ExtractFile {
  read: SourceRead
  label: string
  constructor(read: SourceRead, label: string) {
    this.read = read
    this.label = label
  }
}

/** An RFC read for the profile: its document, where it was read, and its bytes' hash. */
class ExtractRfc {
  doc: RfcDocument
  read: SourceRead
  label: string
  constructor(doc: RfcDocument, read: SourceRead, label: string) {
    this.doc = doc
    this.read = read
    this.label = label
  }
}

/** One extraction's inputs and what has been read for it. */
class ExtractContext {
  xmlPath: string
  contractPath: string
  root: string
  readers: SourceReaders
  rfcs: Map<i32, ExtractRfc>
  /** Why an RFC could not be read, by number. */
  rfcProblems: Map<i32, string>
  /** Each file of test vectors read, by the name the spec gives it. */
  files: Map<string, ExtractFile>
  out: ExtractOutcome
  constructor(xmlPath: string, contractPath: string, root: string, readers: SourceReaders) {
    this.xmlPath = xmlPath
    this.contractPath = contractPath
    this.root = root
    this.readers = readers
    this.rfcs = new Map<i32, ExtractRfc>()
    this.rfcProblems = new Map<i32, string>()
    this.files = new Map<string, ExtractFile>()
    this.out = new ExtractOutcome()
  }
}

/**
 * The readers extract reads sources with: an RFC's plain text and RFC XML v3.
 *
 * @returns the registry, or why `.xml` could not be registered
 */
export const extractReaders = (): Result<SourceReaders, string> => {
  const readers = sourceReadersDefault()
  sourceReadersAdd(readers, ".xml", SourceReaderKind.Xml).orReturn()
  return Ok(readers)
}

/**
 * The contract a spec is extracted to when no `-o` names one:
 * contracts/<name>.json beside the spec's directory.
 *
 * @param xmlPath the spec's path
 * @returns the contract's path
 */
export const extractDefaultContractPath = (xmlPath: string): string =>
  joinPath(dirname(xmlPath), `../contracts/${extractStem(basename(xmlPath), ".xml")}.json`)

/**
 * The sidecar beside a contract that holds its allowSurvivors:
 * contracts/<name>.survivors.json.
 *
 * @param contractPath the contract's path
 * @returns the sidecar's path
 */
const extractSurvivorsPath = (contractPath: string): string =>
  joinPath(dirname(contractPath), `${extractStem(basename(contractPath), ".json")}${EXTRACT_SIDECAR_SUFFIX}`)

/**
 * The markdown a spec is built from, as scripts/build-spec.sh reads it: the
 * `.md` beside it with its base name. Null when it is not on disk, so a
 * refusal never names a file that is not there.
 *
 * @param xmlPath the spec's path
 * @returns the markdown's path, or null
 */
const extractMdBeside = (xmlPath: string): string | null => {
  if (!xmlPath.endsWith(".xml")) {
    return null
  }
  const md = `${xmlPath.substring(0, xmlPath.length - 4)}.md`
  if (realpathSync(md).isErr() || isDirectorySync(md)) {
    return null
  }
  return md
}

const extractStem = (name: string, ext: string): string =>
  name.endsWith(ext) ? name.substring(0, name.length - ext.length) : name

/**
 * The path of `to` relative to the directory `from`, both absolute and
 * resolved, with `/` separators.
 *
 * @param from the directory
 * @param to the file
 * @returns the relative path, like `../specs/x.xml`
 */
const extractRelative = (from: string, to: string): string => {
  const a = extractParts(from)
  const b = extractParts(to)
  let same = 0
  while (same < a.length && same < b.length && a[same] === b[same]) {
    same = same + 1
  }
  const parts: string[] = []
  for (let i = same; i < a.length; i++) {
    parts.push("..")
  }
  for (let i = same; i < b.length; i++) {
    parts.push(b[i])
  }
  return parts.length === 0 ? "." : parts.join("/")
}

/** `path` made absolute against the working directory, with `.` and `..` resolved lexically, as the old extractor's `resolve` did. */
const extractAbsolute = (path: string): string => {
  const full = path.startsWith("/") ? path : `${realpathSync(".").unwrapOr("")}/${path}`
  const out: string[] = []
  for (const p of extractParts(full)) {
    if (p === "..") {
      if (out.length > 0) {
        out.pop()
      }
    } else if (p !== ".") {
      out.push(p)
    }
  }
  return `/${out.join("/")}`
}

const extractParts = (path: string): string[] => {
  const out: string[] = []
  let start = 0
  for (let i = 0; i < path.length; i++) {
    if (path.charCodeAt(i) === 0x2f) {
      if (i > start) {
        out.push(path.substring(start, i))
      }
      start = i + 1
    }
  }
  if (path.length > start) {
    out.push(path.substring(start, path.length))
  }
  return out
}

/** Reads RFC `n` as the contract at `ctx.contractPath` would, or records why it cannot be. */
const extractLoadRfc = (ctx: ExtractContext, n: i32): void => {
  if (ctx.rfcs.has(n) || ctx.rfcProblems.has(n)) {
    return
  }
  const got = extractReadRfc(ctx, n)
  if (got.isErr()) {
    ctx.rfcProblems.set(n, got.error)
  } else {
    ctx.rfcs.set(n, got.value)
  }
}

const extractReadRfc = (ctx: ExtractContext, n: i32): Result<ExtractRfc, string> => {
  const decl = new SourceDecl()
  decl.id = `rfc${n}`
  decl.rfc = n
  const exts: string[] = []
  for (const e of ctx.readers.entries) {
    exts.push(e.ext)
  }
  const candidate = sourceCandidate(decl, ctx.contractPath, ctx.root, exts).orReturn()
  const read = sourceReadConfined(decl, candidate, ctx.contractPath, ctx.root).orReturn()
  const label = sourceLabel(read.real, ctx.contractPath, ctx.root)
  if (label === null) {
    return Err(`source ${decl.id}: ${read.real} is in no place a contract at ${ctx.contractPath} can name it from`)
  }
  const reader = sourceReaderFor(ctx.readers, read.real)
  if (reader === null) {
    return Err(`source ${decl.id}: no reader is registered for ${label}`)
  }
  // An RFC's line-break hints are dropped (hiddenDropBreaks); its pin stays the file's bytes.
  const text = hiddenDropBreaks(read.text)
  const hidden = hiddenProblem(text, label)
  if (hidden !== null) {
    return Err(`source ${decl.id}: ${hidden}`)
  }
  const doc = diagWrapError(reader.read(text, label), `source ${decl.id}: `, "")
  if (doc.isErr()) {
    return Err(doc.error)
  }
  if (doc.value.number !== n) {
    return Err(`source ${decl.id}: ${label} is RFC ${doc.value.number}, not RFC ${n}`)
  }
  return Ok(new ExtractRfc(doc.value, read, label))
}

/** The sidecar's allowSurvivors; null when there is no sidecar. */
const extractSurvivors = (path: string): Result<AllowedSurvivor[] | null, string> => {
  if (realpathSync(path).isErr()) {
    const none: AllowedSurvivor[] | null = null
    return Ok(none)
  }
  const text = readTextOrNull(path)
  if (text === null) {
    return Err(`cannot read ${path}`)
  }
  const doc = newJsonDocument()
  const root = parseJson(doc, text, path).orReturn()
  const want = `${path}: expected {"allowSurvivors": [...]}`
  if (doc.kind(root) !== JSON_VALUE_OBJECT) {
    return Err(want)
  }
  // The member's own reason is dropped: `want` shows the shape expected.
  const found = jsonMember(doc, root, "allowSurvivors", JSON_VALUE_ARRAY)
  if (diagErrorText(found) !== null) {
    return Err(want)
  }
  const list = found.unwrapOr(0)
  const out: AllowedSurvivor[] = []
  for (let i = 0; i < doc.length(list); i++) {
    const e = doc.at(list, i)
    const at = `${path}: allowSurvivors[${i}]`
    if (doc.kind(e) !== JSON_VALUE_OBJECT) {
      return Err(`${at}: expected an object`)
    }
    // A member left out keeps its default, so the shape gate refuses each
    // one missing, by name; one of the wrong type is an error here.
    const s = new AllowedSurvivor()
    if (doc.kind(doc.get(e, "file")) !== 0) {
      const file = diagWrapError(jsonStringMember(doc, e, "file"), `${at}: `, "")
      if (file.isErr()) {
        return Err(file.error)
      }
      s.file = file.value
    }
    if (doc.kind(doc.get(e, "line")) !== 0) {
      const line = diagWrapError(jsonIntMember(doc, e, "line"), `${at}: `, "")
      if (line.isErr()) {
        return Err(line.error)
      }
      s.line = line.value
    }
    if (doc.kind(doc.get(e, "reason")) !== 0) {
      const reason = diagWrapError(jsonStringMember(doc, e, "reason"), `${at}: `, "")
      if (reason.isErr()) {
        return Err(reason.error)
      }
      s.reason = reason.value
    }
    out.push(s)
  }
  return Ok(out)
}

/** A path from the contract's directory to a file the spec names, beside the spec. */
const extractBeside = (ctx: ExtractContext, name: string): string =>
  extractRelative(extractAbsolute(dirname(ctx.contractPath)), extractAbsolute(joinPath(dirname(ctx.xmlPath), name)))

/** Reads the file of test vectors a spec names, as the contract's gates will. */
const extractReadFile = (ctx: ExtractContext, name: string): Result<ExtractFile, string> => {
  const decl = new SourceDecl()
  decl.id = name
  decl.path = extractBeside(ctx, name)
  const candidate = sourceCandidate(decl, ctx.contractPath, ctx.root, []).orReturn()
  const read = sourceReadConfined(decl, candidate, ctx.contractPath, ctx.root).orReturn()
  const label = sourceLabel(read.real, ctx.contractPath, ctx.root)
  if (label === null) {
    return Err(`source ${name}: ${read.real} is in no place a contract at ${ctx.contractPath} can name it from`)
  }
  const hidden = hiddenProblem(read.text, label)
  return hidden !== null ? Err(`source ${name}: ${hidden}`) : Ok(new ExtractFile(read, label))
}

/** Fills in what the profile cannot know: `$schema`, the hashes, paths and files read, and the sidecar. */
const extractComplete = (ctx: ExtractContext, c: Contract, specSha: string): Result<boolean, string> => {
  const dirReal = realpathOrNull(dirname(ctx.contractPath))
  if (dirReal === null) {
    return Err(`${dirname(ctx.contractPath)}: no such directory, to write ${ctx.contractPath} in`)
  }
  const rfcsReal = realpathOrNull(joinPath(dirReal, "../rfcs"))
  // `$schema` and a spec's `path` are both lexical, as the old extractor's were,
  // so one symlink names both from where the contract sees them.
  const dirLex = extractAbsolute(dirname(ctx.contractPath))
  c.schema = extractRelative(dirLex, extractAbsolute(joinPath(ctx.root, "schemas/rfc-contract.json")))
  const mainRfc = c.source.rfc
  c.source.sha256 = specSha
  const sources = c.sources
  if (sources !== null) {
    for (const d of sources) {
      if (vectorFileIsSource(c, d.id)) {
        // The profile gives the name the spec writes; the contract's path starts from its own directory.
        const name = d.path ?? ""
        const file = ctx.files.get(name)
        if (file === undefined) {
          return Err(`${name} was named but not read`)
        }
        d.path = extractBeside(ctx, name)
        d.file = file.label
        d.sha256 = file.read.sha256
        continue
      }
      if (d.rfc < 1) {
        // Lexical, as the old extractor was, so a symlinked specs/ names the spec where the contract sees it.
        d.path = extractRelative(dirLex, extractAbsolute(ctx.xmlPath))
        // Under an RFC main, `source.sha256` is the RFC's, so the spec's own entry pins the spec.
        if (mainRfc >= 1) {
          d.sha256 = specSha
        }
        continue
      }
      const got = ctx.rfcs.get(d.rfc)
      if (got === undefined) {
        return Err(`rfc${d.rfc} was cited but not read`)
      }
      const at = dirname(got.read.real)
      const local = at === dirReal || (rfcsReal !== null && at === rfcsReal)
      d.path = local && d.rfc !== mainRfc ? extractRelative(dirReal, got.read.real) : null
      d.file = got.label
      d.sha256 = got.read.sha256
    }
  }
  // An RFC main source is what the module implements, so its hash, not the spec's, is the source's.
  if (mainRfc >= 1) {
    const main = ctx.rfcs.get(mainRfc)
    if (main === undefined) {
      return Err(`rfc${mainRfc} is the main source but was not read`)
    }
    c.source.sha256 = main.read.sha256
  }
  c.allowSurvivors = extractSurvivors(extractSurvivorsPath(ctx.contractPath)).orReturn()
  return Ok(true)
}

/**
 * Reads the contract under the profile. The spec's text names its files of
 * test vectors, so the first reading says which to load, and a second reads
 * their cases; a file that cannot be read is an error of the extraction.
 */
const extractProfile = (
  ctx: ExtractContext,
  doc: XmlDocument,
  md: ProfileMd | null,
  rfcs: ProfileRfcs,
): Result<ProfileRead, ProfileRefusal[]> => {
  const first = profileRead(doc, ctx.xmlPath, md, rfcs)
  if (rfcs.missing.length > 0 || rfcs.missingFiles.length === 0) {
    return first
  }
  for (const name of rfcs.missingFiles) {
    const got = extractReadFile(ctx, name)
    if (got.isErr()) {
      ctx.out.errors.push(got.error)
    } else {
      ctx.files.set(name, got.value)
      rfcs.files.set(name, got.value.read.text)
    }
  }
  return ctx.out.errors.length > 0 ? first : profileRead(doc, ctx.xmlPath, md, rfcs)
}

/**
 * Extracts the canonical contract for a spec: reads the spec and every RFC
 * it references, reads the contract under the profile, records the bytes
 * read, and runs the gates `spec check` runs.
 *
 * @param xmlPath the spec, RFC XML v3
 * @param contractPath where the contract is to be written, which its relative paths are from
 * @param root vector's root, whose rfcs/ is searched last and whose schemas/ `$schema` names
 * @param readers the source readers (extractReaders)
 * @returns the contract's text, or every refusal, or the errors that stopped it
 */
export const extractContract = (
  xmlPath: string,
  contractPath: string,
  root: string,
  readers: SourceReaders,
): ExtractOutcome => {
  const ctx = new ExtractContext(xmlPath, contractPath, root, readers)
  const out = ctx.out
  const text = readTextOrNull(xmlPath)
  const specReal = realpathOrNull(xmlPath)
  if (text === null || specReal === null || isDirectorySync(xmlPath)) {
    out.errors.push(`cannot read ${xmlPath}`)
    return out
  }
  const md = profileMdRead(extractMdBeside(xmlPath))
  const hidden = hiddenProblem(text, xmlPath)
  if (hidden !== null) {
    out.refusals.push(new ProfileRefusal(xmlPath, 0, 0, hidden))
    return out
  }
  const parsed = xmlDocParse(text)
  if (parsed.isErr()) {
    const e = parsed.error
    const w = profileWhere(e.line, e.mdLine, e.markLine, xmlPath, md, "")
    const see = e.see
    const message =
      see !== null
        ? `${e.message} ${profileWhereText(profileWhere(see.line, see.mdLine, see.markLine, xmlPath, md, ""))}`
        : e.message
    out.refusals.push(profileRefusalAt(w, e.col, message))
    return out
  }
  const doc = parsed.value
  const rfcs = new ProfileRfcs()
  for (const r of doc.references) {
    if (r.rfc >= 1) {
      extractLoadRfc(ctx, r.rfc)
      const got = ctx.rfcs.get(r.rfc)
      if (got !== undefined) {
        rfcs.docs.set(r.rfc, got.doc)
      }
    }
  }
  const read = extractProfile(ctx, doc, md, rfcs)
  if (out.errors.length > 0) {
    return out
  }
  if (rfcs.missing.length > 0) {
    for (const n of rfcs.missing) {
      extractLoadRfc(ctx, n)
      const why = ctx.rfcProblems.get(n)
      out.errors.push(why !== undefined ? why : `rfc${n} was asked for but not read`)
    }
    return out
  }
  if (read.isErr()) {
    out.refusals = read.error
    return out
  }
  return extractFinish(ctx, read.value, sha256Hex(text))
}

/** A gate refusal before it is placed: its line, and whether it is the sidecar's. */
class ExtractGateRow {
  refusal: ProfileRefusal
  sidecar: boolean
  constructor(refusal: ProfileRefusal, sidecar: boolean) {
    this.refusal = refusal
    this.sidecar = sidecar
  }
}

/** Adds a gate's finding as a row: the sidecar's, the main source's section's, or placed by its `at`. */
const extractGateRowAdd = (
  rows: ExtractGateRow[],
  locator: ProfileLocator,
  sidecar: string,
  mainRfc: i32,
  gate: string,
  at: string,
  message: string,
): void => {
  if (at.startsWith("allowSurvivors") || message.startsWith("allowSurvivors")) {
    rows.push(new ExtractGateRow(new ProfileRefusal(sidecar, 0, 0, `${gate}: ${message}`), true))
    return
  }
  // A section of the main source (`§2`) is no part of the spec: the line
  // naming that source places it, and the message says which section.
  if (at.startsWith("\u00a7")) {
    const of = mainRfc >= 1 ? ` of RFC${mainRfc}` : ""
    const text = `${gate}: Section ${at.substring("\u00a7".length)}${of}: ${message}`
    rows.push(new ExtractGateRow(profileRefusalAt(profileLocate(locator, "source.main"), 0, text), false))
    return
  }
  // A note the locator places is at its part's line, which says where; one
  // it cannot place falls to the root, so its `at` stays in the text and two
  // root notes with one message stay two.
  const text = at.length > 0 && !extractPlaced(locator, at) ? `${gate}: ${at}: ${message}` : `${gate}: ${message}`
  rows.push(new ExtractGateRow(profileRefusalAt(profileLocate(locator, at), 0, text), false))
}

/** Whether the locator holds `at` or a dotted prefix of it, as profileLocate looks it up. */
const extractPlaced = (locator: ProfileLocator, at: string): boolean => {
  let k = at
  while (k.length > 0) {
    if (locator.at.has(k)) {
      return true
    }
    let dot = k.length - 1
    while (dot >= 0 && k.charCodeAt(dot) !== 0x2e) {
      dot = dot - 1
    }
    if (dot < 0) {
      return false
    }
    k = k.substring(0, dot)
  }
  return false
}

/** Appends a refusal unless one with its place (file, line, XML line, column) and message is there. */
const extractGateKeep = (out: ProfileRefusal[], seen: Set<string>, r: ProfileRefusal): void => {
  const key = `${r.file}\u0000${r.line}\u0000${r.exactLine}\u0000${r.col}\u0000${r.message}`
  if (!seen.has(key)) {
    seen.add(key)
    out.push(r)
  }
}

/**
 * The gates' findings as refusals, each at the line of the part it is about.
 * A gate that places a finding (a note, gateIssue) is placed by the note's
 * `at` through the locator; a finding no note places is at the spec's root.
 * Each refusal is given once, since two fields of one part can break one
 * rule on one line. They are sorted in XML document order
 * (profileRefusalPlace), whichever line each prints: at one place, the
 * findings notes place in the notes' order, then those no note places in the
 * report's. A finding about allowSurvivors is the sidecar's, so it names that
 * file, after the rest in the order found.
 *
 * @param report what the gates found
 * @param notes where they placed each finding, and their warnings
 * @param locator where each part of the contract was read
 * @param sidecar the sidecar's path
 * @param mainRfc the main source's RFC number; 0 when the spec is its own
 * @returns the refusals, in order
 */
export const extractGateRefusals = (
  report: CheckReport,
  notes: CheckNote[],
  locator: ProfileLocator,
  sidecar: string,
  mainRfc: i32,
): ProfileRefusal[] => {
  const rows: ExtractGateRow[] = []
  const placed = new Set<string>()
  for (const n of notes) {
    if (!n.warning) {
      placed.add(`${n.gate}\u0000${n.at}: ${n.message}`)
      extractGateRowAdd(rows, locator, sidecar, mainRfc, n.gate, n.at, n.message)
    }
  }
  for (const f of report.findings) {
    if (!placed.has(`${f.gate}\u0000${f.message}`)) {
      extractGateRowAdd(rows, locator, sidecar, mainRfc, f.gate, "", f.message)
    }
  }
  const out: ProfileRefusal[] = []
  const seen = new Set<string>()
  const main = rows.filter((r: ExtractGateRow): boolean => !r.sidecar)
  main.sort((a: ExtractGateRow, b: ExtractGateRow): i32 => profileRefusalPlace(a.refusal, b.refusal))
  for (const r of main) {
    extractGateKeep(out, seen, r.refusal)
  }
  for (const r of rows) {
    if (r.sidecar) {
      extractGateKeep(out, seen, r.refusal)
    }
  }
  return out
}

const extractFinish = (ctx: ExtractContext, read: ProfileRead, specSha: string): ExtractOutcome => {
  const out = ctx.out
  const c = read.contract
  const done = extractComplete(ctx, c, specSha)
  if (done.isErr()) {
    out.errors.push(done.error)
    return out
  }
  const check = new CheckContext(ctx.contractPath, ctx.root)
  const added = checkAddReader(check, ".xml", SourceReaderKind.Xml)
  if (added.isErr()) {
    out.errors.push(added.error)
    return out
  }
  const report = checkContractWith(check, c, checkGates())
  const failure = check.toolFailure
  if (failure !== null) {
    out.errors.push(failure)
    return out
  }
  if (report.findings.length > 0) {
    out.refusals = extractGateRefusals(
      report,
      check.notes,
      read.locator,
      extractSurvivorsPath(ctx.contractPath),
      c.source.rfc,
    )
    return out
  }
  out.text = contractWrite(c)
  return out
}

/** Marks a last line that has no newline; JSON text holds no NUL. */
const EXTRACT_NO_EOL: string = "\u0000"

/**
 * One line of an edit script: " ", "-" or "+", the line, and each side's
 * index. The indexes are u32: each is below its side's i32 line count, so a
 * sum of two of them, or one plus one, fits.
 */
class ExtractOp {
  op: string
  line: string
  i: u32
  j: u32
  constructor(op: string, line: string, i: u32, j: u32) {
    this.op = op
    this.line = line
    this.i = i
    this.j = j
  }
}

const extractLines = (s: string): string[] => {
  if (s.length === 0) {
    return []
  }
  const eol = s.endsWith("\n")
  const body = eol ? s.substring(0, s.length - 1) : s
  const lines: string[] = []
  let start = 0
  for (let k = 0; k < body.length; k++) {
    if (body.charCodeAt(k) === 10) {
      lines.push(body.substring(start, k))
      start = k + 1
    }
  }
  const last = body.substring(start, body.length)
  lines.push(eol ? last : `${last}${EXTRACT_NO_EOL}`)
  return lines
}

const extractShown = (o: ExtractOp): string => {
  const t = `${o.op}${o.line}`
  return t.endsWith(EXTRACT_NO_EOL) ? `${t.substring(0, t.length - 1)}\n\\ No newline at end of file` : t
}

/** The most cells extractUnifiedDiff's table may hold, past which it diffs the changed lines whole. */
const EXTRACT_DIFF_CELLS: i32 = 4000000

/** One line of the old side's changed middle, and at each column of the new side whether to remove it there. */
class ExtractRow {
  line: string
  remove: boolean[]
  constructor(line: string, remove: boolean[]) {
    this.line = line
    this.remove = remove
  }
}

/** A row of `n + 1` zeros. */
const extractZeros = (n: i32): u32[] => {
  const row: u32[] = []
  for (let c = 0; c < n; c++) {
    row.push(0)
  }
  row.push(0)
  return row
}

/** `a`, last element first. */
const extractReversed = <T>(a: T[]): T[] => {
  const out: T[] = []
  for (let k = a.length; k > 0 && k <= a.length; k--) {
    out.push(a[k - 1])
  }
  return out
}

/**
 * One row per line of `xs`, in order, each recording where the longest common
 * subsequence of `xs` and `ys` removes it rather than adds the line of `ys`.
 * Built from the last line up, each row from the one below it, with both
 * rows' columns kept last column first so every cell reads only the cells
 * pushed before it. With `whole`, no choices are kept: every row removes.
 */
const extractTable = (xs: string[], ys: string[], whole: boolean): ExtractRow[] => {
  const ry = extractReversed(ys)
  const up: ExtractRow[] = []
  // below[t]: the longest common subsequence of the row below and ys[m - t..].
  let below = extractZeros(ys.length)
  for (let r = xs.length; r > 0 && r <= xs.length; r--) {
    const line = xs[r - 1]
    const row: u32[] = [0]
    const remove: boolean[] = []
    if (!whole) {
      let left: u32 = 0
      for (let t = 0; t < ry.length && t + 1 < below.length; t++) {
        if (ry[t] === line) {
          left = below[t] + 1
          remove.push(false)
        } else {
          const drop = below[t + 1] >= left
          left = drop ? below[t + 1] : left
          remove.push(drop)
        }
        row.push(left)
      }
    }
    below = row
    up.push(new ExtractRow(line, extractReversed(remove)))
  }
  return extractReversed(up)
}

/**
 * The edit script of `x` against `y`: their common head and tail as context,
 * and between them each line kept, removed or added, matched by the longest
 * common subsequence.
 */
const extractEditScript = (x: string[], y: string[]): ExtractOp[] => {
  const ops: ExtractOp[] = []
  let pre = 0
  while (pre < x.length && pre < y.length && x[pre] === y[pre]) {
    ops.push(new ExtractOp(" ", x[pre], toU32(pre), toU32(pre)))
    pre = pre + 1
  }
  // x[xm..] and y[ym..] are the common tail, which does not reach into the head.
  let xm = x.length
  let ym = y.length
  while (xm > pre && ym > pre && xm > 0 && xm <= x.length && ym > 0 && ym <= y.length && x[xm - 1] === y[ym - 1]) {
    xm = xm - 1
    ym = ym - 1
  }
  const xs: string[] = []
  for (let k = 0; k < x.length; k++) {
    if (k >= pre && k < xm) {
      xs.push(x[k])
    }
  }
  const ys: string[] = []
  for (let k = 0; k < y.length; k++) {
    if (k >= pre && k < ym) {
      ys.push(y[k])
    }
  }
  // Past EXTRACT_DIFF_CELLS the table is not built (it would hold too much):
  // the changed lines are given as one hunk, every old line removed, then
  // every new line added.
  const n = xs.length
  const whole = n > 0 && ys.length > toI32(EXTRACT_DIFF_CELLS / n)
  const p = toU32(pre)
  let i: u32 = 0
  let j = 0
  rows: for (const row of extractTable(xs, ys, whole)) {
    while (j < ys.length) {
      if (row.line === ys[j]) {
        ops.push(new ExtractOp(" ", row.line, p + i, p + toU32(j)))
        i = i + 1
        j = j + 1
        continue rows
      }
      if (j >= row.remove.length || row.remove[j]) {
        break
      }
      ops.push(new ExtractOp("+", ys[j], p + i, p + toU32(j)))
      j = j + 1
    }
    // A deletion before an insertion, as diff -u prints them.
    ops.push(new ExtractOp("-", row.line, p + i, p + toU32(j)))
    i = i + 1
  }
  for (; j < ys.length; j++) {
    ops.push(new ExtractOp("+", ys[j], p + i, p + toU32(j)))
  }
  for (let k = 0; k < x.length; k++) {
    if (k >= xm) {
      ops.push(new ExtractOp(" ", x[k], toU32(k), toU32(k) - toU32(xm) + toU32(ym)))
    }
  }
  return ops
}

/** The last three ops of `ops`, or all of them when it holds fewer. */
const extractLast3 = (ops: ExtractOp[]): ExtractOp[] => {
  const out: ExtractOp[] = []
  let k = 0
  if (ops.length > 3) {
    k = ops.length - 3
  }
  for (; k >= 0 && k < ops.length; k++) {
    out.push(ops[k])
  }
  return out
}

/**
 * Appends to `out` the header and lines of `hunk`, a run of ops that holds a
 * change, closed by the first three unchanged lines of `after`.
 */
const extractHunkOut = (hunk: ExtractOp[], after: ExtractOp[], out: string[]): void => {
  for (let k = 0; k < 3 && k < after.length; k++) {
    hunk.push(after[k])
  }
  let started = false
  let aFirst: u32 = 0
  let bFirst: u32 = 0
  let aCount: u32 = 0
  let bCount: u32 = 0
  for (const o of hunk) {
    if (!started) {
      aFirst = o.i
      bFirst = o.j
      started = true
    }
    if (o.op !== "+") {
      aCount = aCount + 1
    }
    if (o.op !== "-") {
      bCount = bCount + 1
    }
  }
  const aFrom = aCount === 0 ? aFirst : aFirst + 1
  const bFrom = bCount === 0 ? bFirst : bFirst + 1
  out.push(`@@ -${aFrom},${aCount} +${bFrom},${bCount} @@`)
  for (const o of hunk) {
    out.push(extractShown(o))
  }
}

/**
 * `ops` as unified diff hunks under `--- aName` and `+++ bName`, with three
 * lines of context: a hunk runs from three unchanged lines before its first
 * change to three after its last, and two changes with at most six unchanged
 * lines between them share one.
 */
const extractHunks = (ops: ExtractOp[], aName: string, bName: string): string => {
  const out: string[] = [`--- ${aName}`, `+++ ${bName}`]
  // The open hunk, empty when none is; the unchanged lines after its last
  // change; and, with no hunk open, the last three unchanged lines.
  let hunk: ExtractOp[] = []
  let after: ExtractOp[] = []
  let before: ExtractOp[] = []
  for (const o of ops) {
    if (o.op !== " ") {
      if (hunk.length === 0) {
        hunk = before
        before = []
      }
      for (const a of after) {
        hunk.push(a)
      }
      after = []
      hunk.push(o)
    } else if (hunk.length === 0) {
      before.push(o)
      if (before.length > 3) {
        before = extractLast3(before)
      }
    } else {
      after.push(o)
      if (after.length > 6) {
        extractHunkOut(hunk, after, out)
        hunk = []
        before = extractLast3(after)
        after = []
      }
    }
  }
  if (hunk.length !== 0) {
    extractHunkOut(hunk, after, out)
  }
  return `${out.join("\n")}\n`
}

/**
 * A unified diff of `a` (the file `aName`) against `b` (`bName`), with three
 * lines of context, or "" when they are equal. Lines are matched by their
 * longest common subsequence.
 *
 * @param a the old text
 * @param b the new text
 * @param aName names the old text
 * @param bName names the new text
 * @returns the diff, ending in a newline, or ""
 */
export const extractUnifiedDiff = (a: string, b: string, aName: string, bName: string): string => {
  if (a === b) {
    return ""
  }
  return extractHunks(extractEditScript(extractLines(a), extractLines(b)), aName, bName)
}
