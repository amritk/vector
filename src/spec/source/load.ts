/**
 * `spec/source/load` — a contract's sources, found, confined, pinned and
 * read. Each source the contract declares (and the one RFC `source.rfc`
 * names, when no `source.main` picks another) is located (sourceCandidate),
 * read only if it is spec text (sourceReadConfined), checked against the file
 * it records and the SHA-256 it pins, refused if it hides text from the gates
 * (hidden; an RFC's line-break hints are dropped first, hiddenDropBreaks),
 * and read into its sections by the reader its extension selects, whose
 * decoded text is checked for hidden text again (an XML reader turns
 * `&#1058;` into a Cyrillic Т the raw bytes never showed).
 * Every problem is collected, so one run names them all.
 */

import { diagWrapError } from "../../core/diag"
import { Contract, SourceDecl } from "../contract/types"
import { xmlRead } from "../xml/doc"
import { hiddenDropBreaks, hiddenProblem } from "./hidden"
import { SourceRead, sourceCandidate, sourceLabel, sourceReadConfined } from "./path"
import { RfcDocument, rfcRead } from "./rfc"
import { vectorFileIsSource } from "./vectorfile"

/** The format a source reader reads: which reader sourceReaderRead runs. */
export enum SourceReaderKind {
  /** An RFC's plain text, read by rfcRead. */
  Rfc = 1,
  /** The XML of an RFC or a spec (RFC XML v3), read by xmlRead. */
  Xml = 2,
}

/** Reads `text` into sections with the reader `kind` names; `name` names it in messages. */
const sourceReaderRead = (kind: SourceReaderKind, text: string, name: string): Result<RfcDocument, string> => {
  switch (kind) {
    case SourceReaderKind.Rfc:
      return rfcRead(text, name)
    default:
      return xmlRead(text, name)
  }
}

/** A reader and the file extension it reads. */
export class SourceReaderEntry {
  /** The extension, with its dot: ".txt". */
  ext: string
  /** The format files with that extension are read as. */
  kind: SourceReaderKind
  /**
   * Makes an entry.
   *
   * @param ext the extension, with its dot
   * @param kind the format files with that extension are read as
   */
  constructor(ext: string, kind: SourceReaderKind) {
    this.ext = ext
    this.kind = kind
  }

  /**
   * Reads a source's text into sections with this entry's reader.
   *
   * @param text the source's text
   * @param name what messages call it
   * @returns the document, or the reader's refusal
   */
  read(text: string, name: string): Result<RfcDocument, string> {
    return sourceReaderRead(this.kind, text, name)
  }
}

/** The readers a load may use, by file extension. */
export class SourceReaders {
  /** One entry per extension. */
  entries: SourceReaderEntry[]
  /** Makes an empty registry. */
  constructor() {
    this.entries = []
  }
}

/**
 * Registers a reader for an extension, replacing one already there.
 *
 * @param readers the registry
 * @param ext the extension, with its leading dot: ".xml"
 * @param kind the format files with that extension are read as
 * @returns `Ok(true)` when registered, `Err` when `ext` is not one leading dot
 *   and a name without another dot or a slash (sourceReaderFor could never
 *   select it). A caller must check it: on `Err` nothing is registered, and
 *   a source with that extension stays unreadable.
 */
export const sourceReadersAdd = (
  readers: SourceReaders,
  ext: string,
  kind: SourceReaderKind,
): Result<boolean, string> => {
  if (ext.length < 2 || ext.charCodeAt(0) !== 0x2e || ext.indexOf("/") >= 0 || ext.indexOf(".", 1) >= 0) {
    return Err(`a reader's extension is "${ext}": give it with its leading dot and nothing else, as ".xml"`)
  }
  for (const e of readers.entries) {
    if (e.ext === ext) {
      e.kind = kind
      return Ok(true)
    }
  }
  readers.entries.push(new SourceReaderEntry(ext, kind))
  return Ok(true)
}

/**
 * The readers every load has: an RFC's plain text, `.txt`, and the XML of an
 * RFC or a spec, `.xml`. Every command builds its readers from this one
 * place, so none can forget a source format; sourceReadersAdd adds or
 * replaces one.
 *
 * @returns a registry holding `.txt` and `.xml`
 */
export const sourceReadersDefault = (): SourceReaders => {
  const r = new SourceReaders()
  r.entries.push(new SourceReaderEntry(".txt", SourceReaderKind.Rfc))
  r.entries.push(new SourceReaderEntry(".xml", SourceReaderKind.Xml))
  return r
}

/** The extensions a registry has a reader for, in registration order. */
const sourceReadersExts = (readers: SourceReaders): string[] => {
  const out: string[] = []
  for (const e of readers.entries) {
    out.push(e.ext)
  }
  return out
}

/** Appends each of `lines` that `seen` does not hold yet to `parts`. */
const sourceDecodedAdd = (parts: string[], seen: Map<string, boolean>, lines: string[]): void => {
  for (const l of lines) {
    if (!seen.has(l)) {
      seen.set(l, true)
      parts.push(l)
    }
  }
}

/**
 * A document's text as its reader decoded it: every section's title, lines
 * and own lines, each distinct line once (a section's lines hold its own
 * lines and its subsections').
 */
const sourceDecodedText = (doc: RfcDocument): string => {
  const parts: string[] = []
  const seen = new Map<string, boolean>()
  for (const s of doc.sections) {
    sourceDecodedAdd(parts, seen, [s.title])
    sourceDecodedAdd(parts, seen, s.lines)
    sourceDecodedAdd(parts, seen, s.ownLines)
  }
  return parts.join("\n")
}

/**
 * Why a document's text, as its reader decoded it, hides text from the gates:
 * the hidden-text check (hiddenProblem) run on every section's title, lines
 * and own lines, since a reader that decodes escapes (`&#1058;` to a Cyrillic
 * Т) can make what its raw bytes never showed.
 *
 * @param doc the document a reader returned
 * @param shown what messages call the source
 * @returns the problem, or null when the decoded text hides nothing
 */
export const sourceDecodedProblem = (doc: RfcDocument, shown: string): string | null =>
  hiddenProblem(sourceDecodedText(doc), `${shown} as its reader decoded it`)

/** The extension of the last component of `path`, with its dot; "" without one. */
const sourceExtOf = (path: string): string => {
  let i = path.length - 1
  while (i >= 0) {
    const c = path.charCodeAt(i)
    if (c === 0x2f) {
      return ""
    }
    if (c === 0x2e) {
      return path.substring(i)
    }
    i = i - 1
  }
  return ""
}

/**
 * The entry that reads `path`, by its extension.
 *
 * @param readers the registry
 * @param path the file's path or name
 * @returns the entry, or null when no reader is registered for it
 */
export const sourceReaderFor = (readers: SourceReaders, path: string): SourceReaderEntry | null => {
  const ext = sourceExtOf(path)
  for (const e of readers.entries) {
    if (e.ext === ext) {
      return e
    }
  }
  return null
}

/** One source, read. */
export class LoadedSource {
  /** The id requirements and vectors cite it by. */
  id: string
  /** The resolved file it was read from. */
  file: string
  /** How its `file` records it (sourceLabel); the resolved file when none can. */
  label: string
  /** The source's sections, as its reader gave them; none when it is a file of test vectors. */
  doc: RfcDocument
  /** The text of a file of test vectors (vectorFileIsSource); "" for every other source. */
  vectors: string
  /**
   * Makes a loaded source.
   *
   * @param id the source's id
   * @param file the resolved file
   * @param label how its `file` records it
   * @param doc its sections
   */
  constructor(id: string, file: string, label: string, doc: RfcDocument) {
    this.id = id
    this.file = file
    this.label = label
    this.doc = doc
    this.vectors = ""
  }
}

/** A contract's sources: those read, and why the others were not. */
export class SourceSet {
  /** The id of the source a citation without one refers to; "" when none. */
  main: string
  /** The sources that were read, in declaration order. */
  sources: LoadedSource[]
  /** One message per source that could not be read. */
  problems: string[]
  /** Makes an empty set. */
  constructor() {
    this.main = ""
    this.sources = []
    this.problems = []
  }
}

/**
 * The sources a contract declares: its `sources`, and, unless `source.main`
 * names one of them, the RFC `source.rfc` names as the source `rfc<n>`, first
 * (left out when `sources` already declares that id).
 *
 * @param contract the contract
 * @returns the declarations, in order; empty when it names none
 */
export const sourceDecls = (contract: Contract): SourceDecl[] => {
  const out: SourceDecl[] = []
  const declared = contract.sources
  const n = contract.source.rfc
  if (contract.source.main === null && n >= 1) {
    let listed = false
    if (declared !== null) {
      for (const d of declared) {
        if (d.id === `rfc${n}`) {
          listed = true
        }
      }
    }
    if (!listed) {
      const d = new SourceDecl()
      d.id = `rfc${n}`
      d.rfc = n
      out.push(d)
    }
  }
  if (declared !== null) {
    for (const d of declared) {
      out.push(d)
    }
  }
  return out
}

/**
 * The id of a contract's main source: `source.main`, else `rfc<n>` from
 * `source.rfc`.
 *
 * @param contract the contract
 * @returns the id, or "" when it names neither
 */
export const sourceMainId = (contract: Contract): string => {
  const main = contract.source.main
  if (main !== null) {
    return main
  }
  return contract.source.rfc >= 1 ? `rfc${contract.source.rfc}` : ""
}

/**
 * Why the file read for a source is not the one it records: no `file` can
 * name it, its `file` names another, or its bytes are not the ones pinned.
 *
 * @param decl the source
 * @param pin the SHA-256 it pins, or null
 * @param read what was read
 * @param label how a `file` names it (sourceLabel), or null when none can
 * @returns the problem, or null when it is the file recorded
 */
export const sourceRecordedProblem = (
  decl: SourceDecl,
  pin: string | null,
  read: SourceRead,
  label: string | null,
): string | null => {
  const shown = label ?? read.real
  const file = decl.file
  if (file !== null) {
    if (label === null) {
      return `source ${decl.id} was read from ${shown}, which its file cannot name: it is under no specs/ or rfcs/ of the contract's repo, of the root or of the current directory, nor beside the contract`
    }
    if (label !== file) {
      return `source ${decl.id} was read from ${shown}, but its file is ${file}`
    }
  }
  if (pin !== null && read.sha256 !== pin) {
    return `source ${decl.id} (${shown}) has SHA-256 ${read.sha256}, but the contract pins ${pin}: the source changed`
  }
  return null
}

/** Reads one source, or says why it cannot be. */
const sourceLoadOne = (
  decl: SourceDecl,
  pin: string | null,
  contractPath: string,
  root: string,
  readers: SourceReaders,
  vectors: boolean,
): Result<LoadedSource, string> => {
  const exts = sourceReadersExts(readers)
  const candidate = sourceCandidate(decl, contractPath, root, exts).orReturn()
  const read = sourceReadConfined(decl, candidate, contractPath, root).orReturn()
  const label = sourceLabel(read.real, contractPath, root)
  const recorded = sourceRecordedProblem(decl, pin, read, label)
  if (recorded !== null) {
    return Err(recorded)
  }
  const shown = label ?? read.real
  if (vectors) {
    const covert = hiddenProblem(read.text, shown)
    if (covert !== null) {
      return Err(`source ${decl.id}: ${covert}`)
    }
    const file = new LoadedSource(decl.id, read.real, shown, new RfcDocument())
    file.vectors = read.text
    return Ok(file)
  }
  const reader = sourceReaderFor(readers, read.real)
  if (reader === null) {
    const ext = sourceExtOf(read.real)
    const kind = ext.length > 0 ? `a ${ext} file` : "a file without an extension"
    return Err(
      `source ${decl.id}: ${shown} is ${kind}, and no reader is registered for it: readers are registered for ${exts.join(", ")}`,
    )
  }
  // An RFC's line-break hints are dropped (hiddenDropBreaks); its pin stays the file's bytes.
  const text = decl.rfc >= 1 ? hiddenDropBreaks(read.text) : read.text
  const hidden = hiddenProblem(text, shown)
  if (hidden !== null) {
    return Err(`source ${decl.id}: ${hidden}`)
  }
  const doc = diagWrapError(reader.read(text, shown), `source ${decl.id}: `, "")
  if (doc.isErr()) {
    return Err(doc.error)
  }
  const decoded = sourceDecodedProblem(doc.value, shown)
  if (decoded !== null) {
    return Err(`source ${decl.id}: ${decoded}`)
  }
  if (decl.rfc >= 1 && doc.value.number !== decl.rfc) {
    return Err(`source ${decl.id}: ${shown} is RFC ${doc.value.number}, not RFC ${decl.rfc}`)
  }
  return Ok(new LoadedSource(decl.id, read.real, shown, doc.value))
}

/**
 * Reads every source a contract declares (sourceDecls), with the readers
 * sourceReadersDefault holds (`.txt` and `.xml`).
 *
 * @param contract the contract
 * @param contractPath the contract's own path, which `path` is relative to
 * @param root the install root, whose rfcs/ is searched third (before the
 *   current directory's), and whose specs/ and rfcs/ a source may be read from
 * @returns the sources read, and a problem for each one that was not
 */
export const sourceLoad = (contract: Contract, contractPath: string, root: string): SourceSet =>
  sourceLoadWith(contract, contractPath, root, sourceReadersDefault())

/**
 * Reads every source a contract declares (sourceDecls). A file is read only
 * if it is spec text (sourceReadConfined); it must be the file its `file`
 * records and match the SHA-256 it pins (the main source may pin it on
 * `source.sha256` instead), hide nothing from the gates, be read by the reader
 * its extension selects, and, when the declaration gives an RFC number, be
 * that RFC. A file of test vectors (vectorFileIsSource) has no reader: its
 * text is kept whole, for the gate that reads its cases.
 *
 * @param contract the contract
 * @param contractPath the contract's own path, which `path` is relative to
 * @param root the install root, whose rfcs/ is searched third (before the
 *   current directory's), and whose specs/ and rfcs/ a source may be read from
 * @param readers the readers, by extension
 * @returns the sources read, and a problem for each one that was not
 */
export const sourceLoadWith = (
  contract: Contract,
  contractPath: string,
  root: string,
  readers: SourceReaders,
): SourceSet => {
  const set = new SourceSet()
  set.main = sourceMainId(contract)
  for (const decl of sourceDecls(contract)) {
    let pin = decl.sha256
    if (pin === null && decl.id === set.main) {
      pin = contract.source.sha256
    }
    const one = sourceLoadOne(decl, pin, contractPath, root, readers, vectorFileIsSource(contract, decl.id))
    if (one.isErr()) {
      set.problems.push(one.error)
    } else {
      set.sources.push(one.value)
    }
  }
  return set
}

/**
 * A source by its id; null as the id means the main source.
 *
 * @param set the sources read
 * @param id the id a citation gives, or null for the main source
 * @returns the source, or null when it was not read
 */
export const sourceFind = (set: SourceSet, id: string | null): LoadedSource | null => {
  const want = id !== null ? id : set.main
  for (const s of set.sources) {
    if (s.id === want) {
      return s
    }
  }
  return null
}
