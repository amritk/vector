/**
 * `spec/source/rfc` — an RFC's plain-text rendering (rfc-editor.org's
 * rfcNNNN.txt), read well enough to answer two questions deterministically:
 *
 *   1. does this quote appear in section S?      (requirement fidelity)
 *   2. are these bytes printed in section S?     (test-vector fidelity)
 *
 * Neither needs a model. Together they stop a contract from citing a
 * requirement the RFC does not state, or a test vector it does not print: the
 * extractor proposes, the RFC text disposes.
 *
 * A heading starts in column 0 ("2.3.  Step 2", "A.1.  Test Case 1",
 * "Appendix A.  Test Vectors"); the table of contents is indented, so it never
 * reads as one. Page furniture (the "[Page N]" footer, the running "RFC NNNN"
 * header, form feeds) is dropped before anything is read; xml2rfc v3's
 * unpaginated text has none.
 */

import { replaceAll, splitLines, splitWhitespace, trim, trimEnd } from "nish/text"
import { hiddenProblem, hiddenText } from "./hidden"

/** One numbered section of an RFC. */
export class RfcSection {
  /** "2.3", "A.1", or "A" for an appendix. */
  id: string
  /** The heading's text. */
  title: string
  /** The section's lines and its subsections', page furniture removed. */
  lines: string[]
  /** Only the section's own lines, up to its first subsection. */
  ownLines: string[]
  /**
   * Where page furniture (a footer, a form feed, a header) was removed: each is
   * the index in `lines` of the line that followed it, so a value printed
   * across a page break can be read as one.
   */
  pageBreaks: i32[]
  /**
   * Which of `lines` are a line of a code block or artwork (each an index),
   * as an XML source marks them; RFC text marks none.
   */
  codeLines: i32[]
  /**
   * Makes a section.
   *
   * @param id the section number
   * @param title the heading's text
   * @param lines the section's lines, its subsections' included
   * @param ownLines its lines up to its first subsection
   */
  constructor(id: string, title: string, lines: string[], ownLines: string[]) {
    this.id = id
    this.title = title
    this.lines = lines
    this.ownLines = ownLines
    this.pageBreaks = []
    this.codeLines = []
  }
}

/** An RFC read into its sections. */
export class RfcDocument {
  /** The number its "Request for Comments:" header gives; -1 when none. */
  number: i32 = -1
  /** Every section, in the order its heading appears. */
  sections: RfcSection[]
  /** Makes an empty document. */
  constructor() {
    this.sections = []
  }
}

/** One value printed in hex, and the name it is printed under, if any. */
export class HexValue {
  /** Lowercase hex, two digits a byte. */
  hex: string
  /** "Key" for "Key = 00:01:…", "IKM" for "IKM = 0x0b…"; null when nothing names it. */
  label: string | null
  /**
   * The index, in its section's lines, of the line that names the value, or
   * of its first line when nothing names it; -1 when it was not read from a
   * section.
   */
  line: i32 = -1
  /**
   * The index of the last line that name is printed on: the line a call
   * label wrapped over several lines closes on, `line` otherwise; -1 when it
   * was not read from a section.
   */
  end: i32 = -1
  /**
   * Makes a value.
   *
   * @param hex the value's lowercase hex
   * @param label the name it is printed under, or null
   */
  constructor(hex: string, label: string | null) {
    this.hex = hex
    this.label = label
  }
}

const rfcIsDigit = (c: i32): boolean => c >= 48 && c <= 57

const rfcIsHexDigit = (c: i32): boolean => rfcIsDigit(c) || (c >= 97 && c <= 102) || (c >= 65 && c <= 70)

const rfcIsAlnum = (c: i32): boolean => rfcIsDigit(c) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122)

const rfcIsBlank = (c: i32): boolean => c === 32 || c === 9

/** The last place `needle` starts in `s`, or -1. */
const rfcLastIndexOf = (s: string, needle: string): i32 => {
  for (let i = s.length - needle.length; i >= 0; i--) {
    if (s.substring(i, toI32(toU32(i) + toU32(needle.length))) === needle) {
      return i
    }
  }
  return -1
}

/** Whether all of `s` is hex digits, `even` asking for whole bytes too. */
const rfcAllHex = (s: string, even: boolean): boolean => {
  if (s.length === 0 || (even && s.length % 2 !== 0)) {
    return false
  }
  for (let i = 0; i < s.length; i++) {
    if (!rfcIsHexDigit(s.charCodeAt(i))) {
      return false
    }
  }
  return true
}

/** Whether all of `s` is decimal digits. */
const rfcAllDigits = (s: string): boolean => {
  for (let i = 0; i < s.length; i++) {
    if (!rfcIsDigit(s.charCodeAt(i))) {
      return false
    }
  }
  return s.length > 0
}

/** `s` with ASCII capitals lowered. */
const rfcLower = (s: string): string => {
  const out: string[] = []
  let from = 0
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    if (c >= 65 && c <= 90) {
      out.push(s.substring(from, i))
      out.push(String.fromCharCode(c + 32))
      from = i + 1
    }
  }
  out.push(s.substring(from, s.length))
  return out.join("")
}

/**
 * `s` with every run of whitespace one space and none at the ends, so a quote
 * matches across the RFC's line wrapping.
 *
 * @param s the text
 * @returns its words joined by single spaces
 */
export const rfcNormalize = (s: string): string => splitWhitespace(s).join(" ")

/** Whether a line is a page footer, ending "[Page N]". */
const rfcIsFooter = (line: string): boolean => {
  const t = trimEnd(line)
  if (!t.endsWith("]")) {
    return false
  }
  const open = rfcLastIndexOf(t, "[Page ")
  return open >= 0 && rfcAllDigits(t.substring(toI32(toU32(open) + 6), t.length - 1))
}

/** Whether a line is a running header: "RFC NNNN", a gap, a title, a gap, "Month YYYY". */
const rfcIsHeader = (line: string): boolean => {
  if (!line.startsWith("RFC ")) {
    return false
  }
  let i = 4
  while (i < line.length && rfcIsDigit(line.charCodeAt(i))) {
    i++
  }
  if (i === 4 || !line.substring(i, line.length).startsWith("  ")) {
    return false
  }
  const words = splitWhitespace(line)
  const last = words.length - 1
  return last >= 3 && last < words.length && words[last].length === 4 && rfcAllDigits(words[last])
}

/** A heading line's id and title. */
class RfcHeadingLine {
  id: string
  title: string
  constructor(id: string, title: string) {
    this.id = id
    this.title = title
  }
}

/** The id and title of a heading line, or null when it is not one. */
const rfcHeading = (line: string): RfcHeadingLine | null => {
  if (line.startsWith("Appendix ") && line.length > 11) {
    const c = line.charCodeAt(9)
    if (c >= 65 && c <= 90 && line.charCodeAt(10) === 46 && rfcIsBlank(line.charCodeAt(11))) {
      const title = trim(line.substring(12, line.length))
      return title.length > 0 ? new RfcHeadingLine(line.substring(9, 10), title) : null
    }
    return null
  }
  // \d+(\.\d+)* or [A-Z](\.\d+)+, then ".", whitespace and a title.
  let i = 0
  const first = line.length > 0 ? line.charCodeAt(0) : 0
  let parts: u32 = 0
  if (first >= 65 && first <= 90) {
    if (line.length < 2 || line.charCodeAt(1) !== 46) {
      return null
    }
    i = 2
    parts = 1
  }
  while (true) {
    const start = i
    while (i < line.length && rfcIsDigit(line.charCodeAt(i))) {
      i++
    }
    if (i === start) {
      if (parts === 0 || i < 1 || i >= line.length || line.charCodeAt(i - 1) !== 46) {
        return null
      }
      // The dot just read ends the id.
      break
    }
    parts++
    if (i >= line.length || line.charCodeAt(i) !== 46) {
      return null
    }
    i++
  }
  // `i` is just past the id's closing dot.
  const id = line.substring(0, i - 1)
  if (first >= 65 && first <= 90 && parts < 2) {
    return null
  }
  if (i >= line.length || !rfcIsBlank(line.charCodeAt(i))) {
    return null
  }
  const title = trim(line.substring(i, line.length))
  return title.length > 0 ? new RfcHeadingLine(id, title) : null
}

/** Whether the last of `breaks` is `n`. */
const rfcLastBreakIs = (breaks: i32[], n: i32): boolean => {
  const last = breaks.length - 1
  return last >= 0 && last < breaks.length && breaks[last] === n
}

/**
 * Reads an RFC's plain text into its sections, as it is: no check that it is
 * an RFC (rfcRead makes those).
 *
 * @param text the RFC's text
 * @returns its number and its sections; a section runs to the next heading
 *   that is not one of its subsections, so "2.3" holds "2.3.1"
 */
export const rfcParse = (text: string): RfcDocument => {
  const doc = new RfcDocument()
  const lines: string[] = []
  const breaks: i32[] = []
  for (const raw of splitLines(text)) {
    let l = raw.endsWith("\r") ? raw.substring(0, raw.length - 1) : raw
    const fed = l.indexOf("\f") >= 0
    if (fed) {
      l = replaceAll(l, "\f", "")
    }
    if (rfcIsFooter(l) || rfcIsHeader(l)) {
      if (!rfcLastBreakIs(breaks, lines.length)) {
        breaks.push(lines.length)
      }
    } else {
      if (fed && !rfcLastBreakIs(breaks, lines.length)) {
        breaks.push(lines.length)
      }
      lines.push(l)
    }
  }
  const marker = text.indexOf("Request for Comments:")
  // A marker that ends the text is followed by no number.
  if (marker >= 0 && marker < text.length - 21) {
    let i = marker + 21
    while (i < text.length && rfcIsBlank(text.charCodeAt(i))) {
      i++
    }
    // In u32: nine digits at most stay below 2^31.
    let n: u32 = 0
    let digits = 0
    while (i < text.length && rfcIsDigit(text.charCodeAt(i)) && digits < 9) {
      n = n * 10 + toU32(text.charCodeAt(i) - 48)
      i++
      digits++
    }
    if (digits > 0) {
      doc.number = toI32(n)
    }
  }
  const ids: string[] = []
  const titles: string[] = []
  const ats: i32[] = []
  for (let at = 0; at < lines.length; at++) {
    const h = rfcHeading(lines[at])
    if (h !== null) {
      ids.push(h.id)
      titles.push(h.title)
      ats.push(at)
    }
  }
  // ids, titles and ats are pushed together, so each bound is every one's.
  for (let k = 0; k < ids.length && k < titles.length && k < ats.length; k++) {
    if (rfcSection(doc, ids[k]) !== null) {
      continue
    }
    const id = ids[k]
    const title = titles[k]
    const from = ats[k]
    let end = lines.length
    for (let j = k + 1; j >= 0 && j < ids.length && j < ats.length; j++) {
      if (!ids[j].startsWith(`${id}.`)) {
        end = ats[j]
        break
      }
    }
    const ownEnd = k < ats.length - 1 ? ats[k + 1] : lines.length
    const all: string[] = []
    for (let x = from; x >= 0 && x < end && x < lines.length; x++) {
      all.push(lines[x])
    }
    const own: string[] = []
    for (let x = from; x >= 0 && x < ownEnd && x < lines.length; x++) {
      own.push(lines[x])
    }
    const sec = new RfcSection(id, title, all, own)
    for (const b of breaks) {
      if (b > from && b < end) {
        sec.pageBreaks.push(toI32(toI64(b) - toI64(from)))
      }
    }
    doc.sections.push(sec)
  }
  return doc
}

/** The `Request for Comments: N` header's N when `line` begins with one; -1 otherwise. */
const rfcHeaderNumber = (line: string): i32 => {
  const head = "Request for Comments:"
  if (!line.startsWith(head)) {
    return -1
  }
  let i = head.length
  while (i < line.length && rfcIsBlank(line.charCodeAt(i))) {
    i++
  }
  // In u32: nine digits at most stay below 2^31.
  let n: u32 = 0
  let digits = 0
  while (i < line.length && rfcIsDigit(line.charCodeAt(i)) && digits < 9) {
    n = n * 10 + toU32(line.charCodeAt(i) - 48)
    i++
    digits++
  }
  return digits > 0 ? toI32(n) : -1
}

/**
 * Why unpaginated text (no form feed) is not an RFC's: a line of page
 * furniture, whose page break could not be placed; no line beginning with the
 * `Request for Comments: N` header; or that header after the first section
 * heading, outside the front matter. Null when it is one; then `doc` takes
 * the header's number.
 */
const rfcUnpaginatedProblem = (text: string, doc: RfcDocument): string | null => {
  const lines = splitLines(text)
  let header = -1
  let number = -1
  let heading = -1
  for (let at = 0; at < lines.length; at++) {
    const raw = lines[at]
    const l = raw.endsWith("\r") ? raw.substring(0, raw.length - 1) : raw
    if (rfcIsFooter(l) || rfcIsHeader(l)) {
      return `line ${at + 1} is page furniture (a "[Page N]" footer or a running "RFC N" header), but the text has no form feeds, so its page breaks cannot be placed`
    }
    if (header < 0) {
      number = rfcHeaderNumber(l)
      header = number >= 0 ? at : -1
    }
    if (heading < 0 && rfcHeading(l) !== null) {
      heading = at
    }
  }
  if (header < 0) {
    return 'it has no "Request for Comments: N" header'
  }
  if (heading >= 0 && heading < header) {
    return `its "Request for Comments: N" header is on line ${toI64(header) + 1}, after its first section heading on line ${toI64(heading) + 1}: text without form feeds must give it in its front matter`
  }
  doc.number = number
  return null
}

/**
 * Reads an RFC's plain text, refusing a text that is not one and a text
 * hiding what it says from the gates (hiddenText). An RFC's plain text is
 * paginated, as xml2rfc v2 wrote it (form feeds, "[Page N]" footers and
 * running headers, and a "Request for Comments: N" header), or unpaginated,
 * as xml2rfc v3 writes it (no form feed, no line of page furniture, and a
 * line beginning "Request for Comments: N" before the first section heading).
 * Page furniture without form feeds is neither: its page breaks could not be
 * placed.
 *
 * @param text the file's text
 * @param file the file's name, for messages
 * @returns `Ok` with the document, or `Err` saying why it is refused
 */
export const rfcRead = (text: string, file: string): Result<RfcDocument, string> => {
  const doc = rfcParse(text)
  const refused = `${file}: not an RFC's plain text: `
  if (text.indexOf("\f") >= 0) {
    if (doc.number < 0) {
      return Err(`${refused}it has no "Request for Comments: N" header`)
    }
  } else {
    const problem = rfcUnpaginatedProblem(text, doc)
    if (problem !== null) {
      return Err(`${refused}${problem}`)
    }
  }
  const hidden = hiddenProblem(text, file)
  if (hidden !== null) {
    return Err(hidden)
  }
  return Ok(doc)
}

/**
 * A section by its number.
 *
 * @param doc the RFC
 * @param id the section number, like "2.3" or "A.1"
 * @returns the section, or null when the RFC has none by that number
 */
export const rfcSection = (doc: RfcDocument, id: string): RfcSection | null => {
  for (const s of doc.sections) {
    if (s.id === id) {
      return s
    }
  }
  return null
}

/**
 * The number a line heads a test case with: its first non-blank text is
 * `Test Vector #N:`, N from 1 with no leading zero, whether the heading
 * stands alone (above a `===` rule) or the case's description follows it on
 * the line.
 *
 * @param line the line
 * @returns N, or 0 when the line heads no test case
 */
const rfcCaseHeading = (line: string): i32 => {
  const head = "Test Vector #"
  const t = trim(line)
  const first = head.length
  if (!t.startsWith(head) || !(first >= 0 && first < t.length) || t.charCodeAt(first) === 0x30) {
    return 0
  }
  // In u32: six digits at most stay below 2^31.
  let n: u32 = 0
  let i = head.length
  const stop = toI32(toI64(head.length) + 6)
  for (; i < t.length && i < stop; i++) {
    const c = t.charCodeAt(i)
    if (c < 0x30 || c > 0x39) {
      break
    }
    n = n * 10 + (toU32(c) - 0x30)
  }
  return i > head.length && i < t.length && t.charCodeAt(i) === 0x3a ? toI32(n) : 0
}

/**
 * Whether a line is shaped like a test case's heading, `Test Vector #<digits>:`,
 * whether or not rfcCaseHeading takes its number: such a line ends the case
 * above it, so a case never runs on into a block it does not head.
 *
 * @param line the line
 * @returns true when its first non-blank text is `Test Vector #`, digits and a colon
 */
const rfcCaseShaped = (line: string): boolean => {
  const head = "Test Vector #"
  const t = trim(line)
  if (!t.startsWith(head)) {
    return false
  }
  let i = head.length
  while (i < t.length && t.charCodeAt(i) >= 0x30 && t.charCodeAt(i) <= 0x39) {
    i++
  }
  return i > head.length && i < t.length && t.charCodeAt(i) === 0x3a
}

/**
 * Whether a section is split into test cases by `Test Vector #N:` headings
 * (RFC 8439 §A.3's form).
 *
 * @param sec the section
 * @returns true when one of its own lines heads a test case
 */
export const rfcHasCases = (sec: RfcSection): boolean => {
  for (const l of sec.ownLines) {
    if (rfcCaseHeading(l) > 0) {
      return true
    }
  }
  return false
}

/**
 * The words a case heading of RFC 6979 §A.2's form names its case by:
 * `SHA-256` in `With SHA-256, message = "sample":`. The line, trimmed, is
 * `With `, words up to the first `, `, one name, ` = `, a double-quoted
 * string holding no quote, and a closing `:`, which ends it.
 *
 * @param line the line
 * @returns the words, or "" when the line heads no case
 */
export const rfcWithHeading = (line: string): string => {
  const t = trim(line)
  if (!t.startsWith("With ") || !t.endsWith('":')) {
    return ""
  }
  const comma = t.indexOf(", ")
  if (comma < 0) {
    return ""
  }
  const words = trim(t.substring(5, comma))
  const rest = t.substring(toI32(toU32(comma) + 2), t.length - 2)
  const eq = rest.indexOf(' = "')
  if (eq <= 0 || rest.substring(0, eq).indexOf(" ") >= 0) {
    return ""
  }
  return rest.substring(toI32(toU32(eq) + 4), rest.length).indexOf('"') >= 0 ? "" : words
}

/**
 * Where a section's case headings of RFC 6979 §A.2's form are
 * (rfcWithHeading): each heads the case below it, up to the next heading or
 * the section's end, and what is printed above the first belongs to every
 * case. A section with subsections has none: their headings are theirs,
 * so a case is read from the subsection that holds it.
 *
 * @param sec the section
 * @returns the index, in its lines, of each heading, in order
 */
export const rfcWithHeadings = (sec: RfcSection): i32[] => {
  const out: i32[] = []
  if (sec.lines.length > sec.ownLines.length) {
    return out
  }
  for (let i = 0; i < sec.lines.length; i++) {
    if (rfcWithHeading(sec.lines[i]).length > 0) {
      out.push(i)
    }
  }
  return out
}

/**
 * One test case of a section, as a section of its own: the lines from its
 * `Test Vector #N:` heading up to the next heading-shaped line
 * (rfcCaseShaped) or the section's end. It keeps the section's number and title, so a check of the case
 * reads as one of the section, narrowed, and the page breaks that fall in it,
 * counted from its first line.
 *
 * @param sec the section
 * @param n the test case's number, from 1
 * @returns the case, or why the section holds no one case by that number,
 *   worded to follow the section's name
 */
export const rfcCaseSection = (sec: RfcSection, n: i32): Result<RfcSection, string> => {
  const name = `Test Vector #${n}`
  if (n < 1) {
    return Err(`${name} is not a test case: they are numbered from 1`)
  }
  if (sec.lines.length > sec.ownLines.length) {
    return Err(`has subsections, so ${name} is not one test case of it: cite the subsection that holds it`)
  }
  let start = -1
  let count: u32 = 0
  for (let i = 0; i < sec.lines.length; i++) {
    if (rfcCaseHeading(sec.lines[i]) === n) {
      count++
      if (start < 0) {
        start = i
      }
    }
  }
  if (count === 0) {
    return Err(`has no "${name}:" heading, so it holds no ${name}`)
  }
  if (count > 1) {
    return Err(`heads ${count} test cases "${name}:", so which one is meant is unclear`)
  }
  let end = toI32(toU32(start) + 1)
  while (end >= 0 && end < sec.lines.length && !rfcCaseShaped(sec.lines[end])) {
    end++
  }
  const lines: string[] = []
  for (let x = start; x >= 0 && x < end && x < sec.lines.length; x++) {
    lines.push(sec.lines[x])
  }
  const one = new RfcSection(sec.id, sec.title, lines, lines)
  for (const b of sec.pageBreaks) {
    if (b >= start && b < end) {
      one.pageBreaks.push(toI32(toI64(b) - toI64(start)))
    }
  }
  for (const c of sec.codeLines) {
    if (c >= start && c < end) {
      one.codeLines.push(toI32(toI64(c) - toI64(start)))
    }
  }
  return Ok(one)
}

/**
 * A section's text, whitespace collapsed (rfcNormalize).
 *
 * @param sec the section
 * @returns its lines and its subsections' as one line
 */
export const rfcSectionText = (sec: RfcSection): string => rfcNormalize(sec.lines.join("\n"))

/**
 * Whether a quote appears in a section or its subsections, compared with
 * whitespace collapsed on both sides.
 *
 * @param sec the section
 * @param quote the quoted text
 * @returns true when the quote is non-empty and printed there
 */
export const rfcQuoteIn = (sec: RfcSection, quote: string): boolean => {
  const q = rfcNormalize(quote)
  return q.length > 0 && rfcSectionText(sec).indexOf(q) >= 0
}

/**
 * Where a quote appears in a section's own text (not its subsections'), as
 * [start, end) byte offsets into its collapsed own text.
 *
 * @param sec the section
 * @param quote the quoted text
 * @returns start and end offsets, two per appearance; empty when none
 */
export const rfcOwnSpans = (sec: RfcSection, quote: string): i32[] => {
  const text = rfcNormalize(sec.ownLines.join("\n"))
  const q = rfcNormalize(quote)
  const spans: i32[] = []
  if (q.length === 0) {
    return spans
  }
  let at = toI32(text.indexOf(q))
  while (at >= 0) {
    spans.push(at)
    spans.push(toI32(toU32(at) + toU32(q.length)))
    at = toI32(text.indexOf(q, toI32(toU32(at) + 1)))
  }
  return spans
}

/** The state of reading a section's hex values, line by line. */
class RfcHexReader {
  values: HexValue[]
  cur: string
  label: string | null = null
  /** Every line of the current value was bare digit pairs. */
  bareOnly: boolean
  /** The last text line, when it names what comes below it. */
  pending: string | null = null
  /** The previous line ended inside a colon run, which this line may continue. */
  colonOpen: boolean
  /** The names printed with no value below them, in order. */
  unvalued: string[]
  /** The line each of `unvalued` is printed on. */
  unvaluedLines: i32[]
  /** The index of the line being read. */
  at: i32 = 0
  /** The line `pending` is printed on. */
  pendingLine: i32 = -1
  /** The last line `pending` is printed on: where a wrapped call label closes. */
  pendingEnd: i32 = -1
  /** The line that names the current value, or its first line. */
  labelLine: i32 = -1
  /** The last line the current value's name is printed on. */
  labelEnd: i32 = -1
  /** The name of the statement a `= <hex>` line continues (`initial_secret = HKDF-Extract(…)`), or null. */
  stmt: string | null = null
  /** The line `stmt` is printed on. */
  stmtLine: i32 = -1
  /** A call label still open across lines (`PBKDF2-HMAC-SHA-256 (P="passwd",`), whitespace collapsed; "" when none is. */
  call: string
  /** The line `call` opens on. */
  callLine: i32 = -1
  /** How many lines `call` spans. */
  callSpan: i32 = 0
  /** The current value is a C string literal that ended its line, so a literal opening the next line goes on with it. */
  quoteOpen: boolean
  constructor() {
    this.quoteOpen = false
    this.values = []
    this.unvalued = []
    this.call = ""
    this.unvaluedLines = []
    this.cur = ""
    this.bareOnly = true
    this.colonOpen = false
  }
}

/** Whether the byte at `i` of `s` is an ASCII letter, digit or `_`; false outside `s`. */
const rfcWordByte = (s: string, i: i32): boolean => {
  if (i < 0 || i >= s.length) {
    return false
  }
  const c = s.charCodeAt(i)
  return c === 0x5f || (c >= 0x30 && c <= 0x39) || (c >= 0x61 && c <= 0x7a) || (c >= 0x41 && c <= 0x5a)
}

/** Whether lower-case `l` holds `word` as a whole word: no letter or digit on either side. */
const rfcHasWord = (l: string, word: string): boolean => {
  let from = 0
  while (from <= l.length) {
    const at = l.indexOf(word, from)
    if (at < 0) {
      return false
    }
    if (!rfcWordByte(l, toI32(toI64(at) - 1)) && !rfcWordByte(l, toI32(toU32(at) + toU32(word.length)))) {
      return true
    }
    from = toI32(toU32(at) + 1)
  }
  return false
}

/**
 * Whether a label calls its value a number printed in base 10: the whole word
 * decimal, number or integer, or base 10 (also base-10, base10). "Numbered"
 * and "integers" do not count, so a hex run they label is kept.
 */
const rfcDecimalLabel = (label: string): boolean => {
  const l = rfcLower(label)
  return (
    rfcHasWord(l, "decimal") ||
    rfcHasWord(l, "number") ||
    rfcHasWord(l, "integer") ||
    rfcHasWord(l, "base 10") ||
    rfcHasWord(l, "base-10") ||
    rfcHasWord(l, "base10")
  )
}

/** Ends the current value: kept unless it is an unnamed (or number-named) run of bare digits. */
const rfcHexFlush = (r: RfcHexReader): void => {
  const label = r.label
  const decimal = r.bareOnly && rfcAllDigits(r.cur) && (label === null || rfcDecimalLabel(label))
  if (r.cur.length > 0 && !decimal) {
    const v = new HexValue(r.cur, label)
    v.line = r.labelLine
    v.end = r.labelEnd
    r.values.push(v)
  }
  r.cur = ""
  r.label = null
  r.bareOnly = true
  r.colonOpen = false
}

/** Starts a value, or goes on with the current one. */
const rfcHexStart = (r: RfcHexReader, name: string | null, bare: boolean): void => {
  r.call = ""
  if (r.cur.length === 0) {
    const named = name !== null && name.length > 0
    if (named) {
      // A name on the value's own line: the name above it has no value.
      rfcHexUnvalued(r)
    }
    r.label = named ? name : r.pending
    r.labelLine = !named && r.pending !== null ? r.pendingLine : r.at
    r.labelEnd = !named && r.pending !== null ? r.pendingEnd : r.at
    r.bareOnly = bare
    r.pending = null
  } else if (!bare) {
    r.bareOnly = false
  }
}

/** "o  Key = (" → "Key"; null when nothing is left. */
const rfcLabelBefore = (text: string): string | null => {
  let t = trim(text)
  if (t.startsWith("o ")) {
    t = trim(t.substring(2, t.length))
  }
  let end = t.length
  while (end > 0) {
    const c = t.charCodeAt(end - 1)
    if (c !== 40 && c !== 61 && c !== 58 && !rfcIsBlank(c)) {
      break
    }
    end--
  }
  let start = 0
  while (start < end) {
    const c = t.charCodeAt(start)
    if (c !== 58 && c !== 59 && c !== 44 && c !== 46 && c !== 41 && !rfcIsBlank(c)) {
      break
    }
    start++
  }
  const out = rfcNormalize(t.substring(start, end))
  return out.length > 0 ? out : null
}

/** The name a line gives to the value below it ("Ciphertext:", "The Key"), or null. */
const rfcLabelLine = (line: string): string | null => {
  const t = trim(line)
  if (t.endsWith(":") || t.endsWith("=")) {
    return rfcLabelBefore(t)
  }
  if (t.length < 1 || t.length > 40) {
    return null
  }
  const first = t.charCodeAt(0)
  if (!((first >= 65 && first <= 90) || (first >= 97 && first <= 122))) {
    return null
  }
  const lastAt = t.length - 1
  for (let i = 0; i < t.length; i++) {
    const c = t.charCodeAt(i)
    // : = ( ) [ ] " ' `
    if (c === 58 || c === 61 || c === 40 || c === 41 || c === 91 || c === 93 || c === 34 || c === 39 || c === 96) {
      return null
    }
    // . , ; ! ? end a sentence, not a name.
    if (i === lastAt && (c === 46 || c === 44 || c === 59 || c === 33 || c === 63)) {
      return null
    }
  }
  return rfcNormalize(t)
}

/** A hexdump line's bytes ("016  65 6d 65 …  emen of"), or null. */
const rfcDump = (line: string): string | null => {
  let i = 0
  while (i < line.length && rfcIsBlank(line.charCodeAt(i))) {
    i++
  }
  const offStart = i
  while (i < line.length && rfcIsHexDigit(line.charCodeAt(i))) {
    i++
  }
  const offLen = toI64(i) - toI64(offStart)
  if (offLen < 3 || offLen > 4 || i >= line.length || !rfcIsBlank(line.charCodeAt(i))) {
    return null
  }
  while (i < line.length && rfcIsBlank(line.charCodeAt(i))) {
    i++
  }
  const out: string[] = []
  while (true) {
    if (i < 0 || i > line.length - 2 || !rfcIsHexDigit(line.charCodeAt(i)) || !rfcIsHexDigit(line.charCodeAt(i + 1))) {
      return null
    }
    out.push(line.substring(i, i + 2))
    i += 2
    if (i >= line.length) {
      break
    }
    if (line.charCodeAt(i) !== 32) {
      return null
    }
    if (i + 1 >= line.length || rfcIsBlank(line.charCodeAt(i + 1))) {
      // Two blanks: the ASCII column, or the end of the line.
      break
    }
    i++
  }
  return rfcLower(out.join(""))
}

/** Whether `c` may border a colon run or a 0x value without joining it. */
const rfcIsWordByte = (c: i32): boolean => rfcIsAlnum(c) || c === 95

/** Reads every `0x…` on a line as its own value; false when the line has none. */
const rfcHexPrefixed = (r: RfcHexReader, line: string): boolean => {
  let found = false
  let from = 0
  let i = 0
  while (i >= 0 && i < line.length - 2) {
    if (
      line.charCodeAt(i) === 48 &&
      line.charCodeAt(i + 1) === 120 &&
      rfcIsHexDigit(line.charCodeAt(i + 2)) &&
      (i === 0 || !rfcIsWordByte(line.charCodeAt(i - 1)))
    ) {
      let end = toI32(toU32(i) + 2)
      while (end >= 0 && end < line.length && rfcIsHexDigit(line.charCodeAt(end))) {
        end++
      }
      rfcHexFlush(r)
      rfcHexStart(r, rfcLabelBefore(line.substring(from, i)), false)
      r.cur = rfcLower(line.substring(i + 2, end))
      found = true
      from = end
      i = end
    } else {
      i++
    }
  }
  return found
}

/** The end of a colon run starting at `i` (h{1,2}(:h{1,2})+:?), or -1. */
const rfcColonRunEnd = (line: string, i: number): i32 => {
  const at = toI32(i)
  if (at > 0 && at <= line.length && (rfcIsWordByte(line.charCodeAt(at - 1)) || line.charCodeAt(at - 1) === 58)) {
    return -1
  }
  let j = at
  let groups: u32 = 0
  while (true) {
    const start = j
    while (j >= 0 && j < line.length && toI64(j) - toI64(start) < 2 && rfcIsHexDigit(line.charCodeAt(j))) {
      j++
    }
    if (j === start) {
      break
    }
    groups++
    if (j >= 0 && j < line.length && line.charCodeAt(j) === 58) {
      j++
    } else {
      break
    }
  }
  if (
    groups < 2 &&
    !(groups === 1 && j > 0 && j <= line.length && line.charCodeAt(j - 1) === 58 && toI64(j) - toI64(at) > 1)
  ) {
    return -1
  }
  if (j >= 0 && j < line.length && rfcIsWordByte(line.charCodeAt(j))) {
    return -1
  }
  return groups >= 2 ? j : -1
}

/** Reads the colon runs on a line ("1a:e1:0b:"); false when it has none. */
const rfcHexColons = (r: RfcHexReader, line: string): boolean => {
  let found = false
  let from = 0
  let i = 0
  while (i < line.length) {
    const end = rfcColonRunEnd(line, i)
    if (end < 0) {
      i++
      continue
    }
    const before = line.substring(from, i)
    const continues = !found && r.colonOpen && trim(before).length === 0
    if (!continues) {
      rfcHexFlush(r)
      rfcHexStart(r, rfcLabelBefore(before), false)
    }
    found = true
    r.cur = `${r.cur}${rfcLower(replaceAll(line.substring(i, end), ":", ""))}`
    from = end
    i = end
    // A run reaching the end of the line may go on in the next one.
    r.colonOpen = trim(line.substring(from, line.length)).length === 0
    if (!r.colonOpen) {
      rfcHexFlush(r)
    }
  }
  return found
}

/** Whether every blank-separated token of `s` is whole hex bytes. */
const rfcTokensHex = (s: string): boolean => {
  const tokens = splitWhitespace(s)
  if (tokens.length === 0) {
    return false
  }
  for (const t of tokens) {
    if (!rfcAllHex(t, true)) {
      return false
    }
  }
  return true
}

/** Reads "Key = 0b0b…", "Data: 4869…" or "Key            aaaa…"; false when the line is not one. */
const rfcHexLabelled = (r: RfcHexReader, line: string): boolean => {
  let t = trim(line)
  if (t.startsWith("o ")) {
    t = trim(t.substring(2, t.length))
  }
  if (t.length < 1) {
    return false
  }
  const first = t.charCodeAt(0)
  if (!((first >= 65 && first <= 90) || (first >= 97 && first <= 122))) {
    return false
  }
  let split = -1
  let valueAt = -1
  for (let i = 0; i < t.length && i <= 80; i++) {
    const c = t.charCodeAt(i)
    if (c === 58 || c === 61) {
      split = i
      valueAt = i + 1
      break
    }
    if (rfcIsBlank(c) && i + 1 < t.length && rfcIsBlank(t.charCodeAt(i + 1))) {
      split = i
      valueAt = i
      break
    }
  }
  if (split <= 0) {
    return false
  }
  const value = t.substring(valueAt, t.length)
  if (!rfcTokensHex(value)) {
    return false
  }
  rfcHexFlush(r)
  // Named on its own line, all-digit hex is still hex.
  rfcHexStart(r, rfcLabelBefore(t.substring(0, split)), false)
  r.cur = rfcLower(splitWhitespace(value).join(""))
  return true
}

/** A line without a trailing aside such as "(32 octets)"; an aside of hex is kept. */
const rfcDropAside = (line: string): string => {
  const t = trimEnd(line)
  if (!t.endsWith(")")) {
    return line
  }
  const open = rfcLastIndexOf(t, "(")
  if (open <= 0 || open > t.length || !rfcIsBlank(t.charCodeAt(open - 1))) {
    return line
  }
  const inner = t.substring(toI32(toU32(open) + 1), t.length - 1)
  if (inner.indexOf("(") >= 0) {
    return line
  }
  for (let i = 0; i < inner.length; i++) {
    const c = inner.charCodeAt(i)
    if (!rfcIsHexDigit(c) && c !== 58 && !rfcIsBlank(c)) {
      return t.substring(0, open)
    }
  }
  return line
}

/**
 * The values a section prints in hex, each with the name it is printed under.
 * Five shapes are read: a hexdump ("016  65 6d …  emen of"), `0x…`, colon
 * runs ("1a:e1:0b:", continued on the next line, even mid-byte), a labelled
 * value ("Key = 0b0b…", "Key            aaaa…") and bare byte runs. A value is
 * consecutive hex-bearing lines (blank lines do not end one, so a dump
 * survives a page break); any other text line ends it, and a labelled value
 * starts a new one. Bare digits with no name, or under a name calling them a
 * number ("Input scalar as a number (base 10):"), are a decimal number and
 * left out.
 *
 * @param sec the section
 * @returns its values, in order
 */
export const rfcHexValues = (sec: RfcSection): HexValue[] => rfcHexRead(sec).values

/**
 * The names a section prints with no value below them: a line naming what
 * comes below it (`MESSAGE (length 0 bytes):`, as RFC 8032 prints an empty
 * message) followed by another such line, or by nothing, with no value read
 * between (rfcHexValues).
 *
 * @param sec the section
 * @returns the names, in order, whitespace collapsed
 */
export const rfcUnvaluedLabels = (sec: RfcSection): string[] => rfcHexRead(sec).unvalued

/**
 * The lines the names of rfcUnvaluedLabels are printed on, so a gate can tell
 * which test case an empty value belongs to.
 *
 * @param sec the section
 * @returns each name's index in the section's lines, in the same order
 */
export const rfcUnvaluedLines = (sec: RfcSection): i32[] => rfcHexRead(sec).unvaluedLines

/** Records the pending name as printed with no value, when it is one. */
const rfcHexUnvalued = (r: RfcHexReader): void => {
  const p = r.pending
  if (p !== null) {
    r.unvalued.push(p)
    r.unvaluedLines.push(r.pendingLine)
  }
}

/** How many more `(` than `)` a text holds. */
const rfcParenDepth = (t: string): i32 => {
  let opens: u32 = 0
  let closes: u32 = 0
  for (let i = 0; i < t.length; i++) {
    const c = t.charCodeAt(i)
    if (c === 40) {
      opens++
    } else if (c === 41) {
      closes++
    }
  }
  return toI32(toI64(opens) - toI64(closes))
}

/** The most lines a call label may wrap over. */
export const RFC_CALL_LINES: i32 = 4

/** The hex after the `=` a line starts with (`    = 7db5df06…`), its blanks dropped; null when the line is not one. */
const rfcContinuedHex = (line: string): string | null => {
  const t = trim(line)
  if (!t.startsWith("=")) {
    return null
  }
  const rest = t.substring(1, t.length)
  return rfcTokensHex(rest) ? splitWhitespace(rest).join("") : null
}

/**
 * The name a statement gives to the values its `= ` lines print: the text
 * before the first `=` (`initial_secret = HKDF-Extract(…)` names
 * initial_secret), or a line's whole text when it has no `=`
 * (`client_initial_secret`); null unless that is one word of letters, digits,
 * `_`, `-` and `.`, led by a letter.
 */
const rfcStatementName = (t: string): string | null => {
  const eq = t.indexOf("=")
  const name = trim(eq < 0 ? t : t.substring(0, eq))
  if (name.length < 1 || !rfcIsAlnum(name.charCodeAt(0)) || rfcIsDigit(name.charCodeAt(0))) {
    return null
  }
  for (let i = 0; i < name.length; i++) {
    const c = name.charCodeAt(i)
    if (!rfcIsWordByte(c) && c !== 45 && c !== 46) {
      return null
    }
  }
  return name
}

/**
 * Reads a text line as a label: the name of the value below it, a statement
 * a `= <hex>` line continues, or a line of a call label wrapped over several.
 */
const rfcHexText = (r: RfcHexReader, line: string): void => {
  rfcHexFlush(r)
  const t = rfcNormalize(line)
  if (t.startsWith("=")) {
    // `= f(…)` goes on with the statement above: its name still holds, even
    // where the call wraps.
    r.call = ""
    if (rfcParenDepth(t) > 0) {
      r.call = t
      r.callLine = r.at
      r.callSpan = 1
    }
    return
  }
  rfcHexUnvalued(r)
  r.pending = null
  if (r.call.length > 0) {
    const joined = `${r.call} ${t}`
    const depth = rfcParenDepth(joined)
    // A line that ends in `:` or `=` and leaves the call open is a label of
    // its own, not the next line of a parenthesis left open in prose.
    const own = t.endsWith(":") || t.endsWith("=")
    if (depth > 0 && !own && toI64(r.callSpan) + 1 < toI64(RFC_CALL_LINES)) {
      r.call = joined
      r.callSpan = toI32(toI64(r.callSpan) + 1)
      // Until the call closes, the line still labels a value printed under
      // it: a parenthesis left open in prose (`The tag (computed over`)
      // leaves `Ciphertext` the next value's name.
      r.pending = rfcLabelLine(line)
      r.pendingLine = r.at
      r.pendingEnd = r.at
      return
    }
    r.call = ""
    if (depth <= 0) {
      if (joined.endsWith("=") || joined.endsWith(":")) {
        r.pending = rfcLabelBefore(joined)
        r.pendingLine = r.callLine
        r.pendingEnd = r.at
        r.stmt = null
        return
      }
      // A closed call goes on with its statement: `name = f(a,` above `b)`
      // still names name, and `= f(a,` above `b)` the statement above it.
      return
    }
  }
  r.pending = rfcLabelLine(line)
  r.pendingLine = r.at
  r.pendingEnd = r.at
  r.stmt = rfcStatementName(t)
  r.stmtLine = r.at
  if (rfcParenDepth(t) > 0) {
    r.call = t
    r.callLine = r.at
    r.callSpan = 1
  }
}

/** The hex a line of C prints in double-quoted string literals (rfcQuotedHex). */
class RfcQuotedLine {
  /** Each run of adjacent hex literals, joined as C joins them, as printed. */
  groups: string[]
  /** The first run is the first thing on the line. */
  opens: boolean
  /** The last run is the last thing on the line. */
  closes: boolean
  constructor() {
    this.groups = []
    this.opens = false
    this.closes = false
  }
}

/** Whether every byte of `s` from `from` to `to` is a blank. */
const rfcBlankBetween = (s: string, from: i32, to: i32): boolean => {
  for (let i = from; i < to && i < s.length; i++) {
    if (i >= 0 && !rfcIsBlank(s.charCodeAt(i))) {
      return false
    }
  }
  return true
}

/**
 * The hex a line of C source prints in double-quoted string literals, as
 * RFC 6234 prints a digest (`0, 0, "CDC76E5C9914FB92"`): literals separated
 * by blanks alone are one value, as C joins them, and a run is read only
 * when each literal is hex digits alone and the run is whole bytes. A run
 * holding any other literal (`"abc"`, `"a"`), an unclosed literal, or a
 * line with no literal gives nothing, and so does a line where anything but
 * blanks and `,;})` follows a literal outside literals: that is prose
 * quoting a string (`returns "00ff". See [1].`), not C.
 *
 * @param line the line
 * @returns the runs and whether they open and close the line; null when there are none
 */
const rfcQuotedHex = (line: string): RfcQuotedLine | null => {
  const out = new RfcQuotedLine()
  const t = trimEnd(line)
  let first = 0
  while (first < t.length && rfcIsBlank(t.charCodeAt(first))) {
    first++
  }
  let run = ""
  let runHex = false
  let runStart = -1
  let runEnd = -1
  // The open literal's opening quote, or -1 outside one.
  let open = -1
  let escaped = false
  let skip = false
  for (let j = 0; j < t.length; j++) {
    const c = t.charCodeAt(j)
    if (open < 0) {
      if (c === 34) {
        open = j
        escaped = false
      } else if (runStart >= 0 && !rfcIsBlank(c) && !rfcQuotedPunct(c)) {
        // Prose after a literal (`returns "00ff". See [1].`): a quoted string, not C.
        return null
      }
      continue
    }
    if (skip) {
      skip = false
      continue
    }
    if (c === 92) {
      escaped = true
      skip = true
      continue
    }
    if (c !== 34) {
      continue
    }
    const lit = t.substring(toI32(toU32(open) + 1), j)
    const hex = !escaped && rfcAllHex(lit, false)
    if (runStart >= 0 && rfcBlankBetween(t, runEnd, open)) {
      run = `${run}${lit}`
      runHex = runHex && hex
    } else {
      rfcQuotedKeep(out, run, runHex, runStart === first)
      run = lit
      runHex = hex
      runStart = open
    }
    runEnd = j + 1
    open = -1
  }
  if (rfcQuotedKeep(out, run, runHex, runStart === first)) {
    out.closes = runEnd === t.length
  }
  return out.groups.length > 0 ? out : null
}

/** Whether a byte may follow a literal in a C line: `,`, `;`, `}` or `)`. */
const rfcQuotedPunct = (c: i32): boolean => c === 44 || c === 59 || c === 125 || c === 41

/** Keeps a run of rfcQuotedHex when it is whole bytes of hex; true when kept. */
const rfcQuotedKeep = (out: RfcQuotedLine, run: string, hex: boolean, opens: boolean): boolean => {
  if (!hex || run.length % 2 !== 0) {
    return false
  }
  if (out.groups.length === 0) {
    out.opens = opens
  }
  out.groups.push(run)
  return true
}

/**
 * Reads a line of C string literals (rfcQuotedHex): a run opening the line
 * goes on with a run that closed the line above, as C joins adjacent
 * literals across lines; any other run is a value of its own.
 */
const rfcHexQuoted = (r: RfcHexReader, q: RfcQuotedLine, open: boolean): void => {
  r.stmt = null
  r.call = ""
  for (let k = 0; k < q.groups.length; k++) {
    const g = rfcLower(q.groups[k])
    if (k === 0 && open && q.opens) {
      r.cur = `${r.cur}${g}`
      r.bareOnly = r.bareOnly && rfcAllDigits(g)
      continue
    }
    rfcHexFlush(r)
    r.pending = null
    rfcHexStart(r, null, rfcAllDigits(g))
    r.cur = g
  }
  if (!q.closes) {
    rfcHexFlush(r)
  }
  r.quoteOpen = q.closes
}

/** Reads a section's values and the names printed with none (rfcHexValues). */
const rfcHexRead = (sec: RfcSection): RfcHexReader => {
  const r = new RfcHexReader()
  for (let i = 0; i < sec.lines.length; i++) {
    r.at = i
    const line = rfcDropAside(sec.lines[i])
    if (trim(line).length === 0) {
      continue
    }
    const quoted = rfcQuotedHex(line)
    const open = r.quoteOpen
    r.quoteOpen = false
    if (open && quoted === null) {
      // A C literal ends where the next line does not open with one.
      rfcHexFlush(r)
    }
    if (quoted !== null) {
      rfcHexQuoted(r, quoted, open)
      continue
    }
    const dump = rfcDump(line)
    if (dump !== null) {
      if (r.colonOpen) {
        rfcHexFlush(r)
      }
      rfcHexStart(r, null, false)
      r.cur = `${r.cur}${dump}`
      r.stmt = null
      continue
    }
    const continued = rfcContinuedHex(line)
    if (continued !== null) {
      // `    = 7db5…` prints the value of the statement above it, and a
      // statement names one value: a second `= <hex>` under it is unnamed.
      rfcHexFlush(r)
      r.pending = r.stmt
      r.pendingLine = r.stmtLine
      r.pendingEnd = r.stmtLine
      r.stmt = null
      rfcHexStart(r, null, rfcAllDigits(continued))
      r.cur = rfcLower(continued)
      continue
    }
    if (rfcHexPrefixed(r, line) || rfcHexColons(r, line) || rfcHexLabelled(r, line)) {
      // A value printed under its own label ends the statement above it.
      r.stmt = null
      continue
    }
    if (rfcTokensHex(line)) {
      if (r.colonOpen) {
        rfcHexFlush(r)
      }
      // A value printed bare ends the statement above it too: a statement
      // names only the `= <hex>` line right under it.
      const joined = splitWhitespace(line).join("")
      rfcHexStart(r, null, rfcAllDigits(joined))
      r.cur = `${r.cur}${rfcLower(joined)}`
      r.stmt = null
      continue
    }
    rfcHexText(r, line)
  }
  rfcHexFlush(r)
  rfcHexUnvalued(r)
  return r
}

/**
 * Whether bytes are printed in a section: `hex` appears, byte-aligned, inside
 * one of its values (rfcHexValues).
 *
 * @param sec the section
 * @param hex the bytes as lowercase hex, two digits a byte
 * @returns true when printed; the empty value is printed everywhere
 */
export const rfcHexPrinted = (sec: RfcSection, hex: string): boolean => {
  if (hex.length === 0) {
    return true
  }
  const want = rfcLower(hex)
  for (const v of rfcHexValues(sec)) {
    let at = toI32(v.hex.indexOf(want))
    while (at >= 0) {
      if (at % 2 === 0) {
        return true
      }
      at = toI32(v.hex.indexOf(want, toI32(toU32(at) + 1)))
    }
  }
  return false
}

/**
 * Why a quote cannot be confirmed in a section of an RFC: the quote hides
 * text from the gates (hiddenText), the RFC has no such section, or the
 * section does not print the quote.
 *
 * @param doc the RFC
 * @param id the section the quote cites
 * @param quote the quoted text
 * @returns the problem, or null when the section prints the quote
 */
export const rfcQuoteProblem = (doc: RfcDocument, id: string, quote: string): string | null => {
  const hidden = hiddenText(quote)
  if (hidden.length > 0) {
    return `the quote holds text a reader cannot see as the gates read it: ${hidden[0]}`
  }
  const sec = rfcSection(doc, id)
  if (sec === null) {
    return `RFC ${doc.number} has no section ${id}`
  }
  if (rfcNormalize(quote).length === 0) {
    return "the quote is empty"
  }
  if (!rfcQuoteIn(sec, quote)) {
    return `RFC ${doc.number} section ${id} does not say "${rfcNormalize(quote)}"`
  }
  return null
}
