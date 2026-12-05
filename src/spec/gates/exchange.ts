/**
 * Example exchanges as RFC 5802 section 5 and RFC 7677 section 3 print them:
 * a paragraph whose last sentence introduces the example, then, after only
 * blank lines, a transcript of messages, each opening with its sender's
 * one-letter label (`C: n,,n=user`, `S: r=...`).
 */
import { RfcSection, rfcNormalize } from "../source/rfc"

/** An example exchange: the paragraph introducing it and the lines of its transcript. */
export class GateExchange {
  /** The introducing paragraph, each line trimmed and joined by one space. */
  intro: string
  /** The section line the transcript's first message opens on. */
  first: i32
  /** The section line the transcript's last message ends on. */
  last: i32
  /**
   * Makes an exchange.
   *
   * @param intro the introducing paragraph's text
   * @param first the section line of its first message
   * @param last the section line its last message ends on
   */
  constructor(intro: string, first: i32, last: i32) {
    this.intro = intro
    this.first = first
    this.last = last
  }
}

/** A run of non-blank section lines, `from` to `to` inclusive, and whether a page break is before it. */
class GateExchangeRun {
  from: i32
  to: i32
  broke: boolean
  constructor(from: i32, to: i32, broke: boolean) {
    this.from = from
    this.to = to
    this.broke = broke
  }
}

/** `i + 1` for an index below a length, so it fits. */
const gateExchangeNext = (i: i32): i32 => toI32(toU32(i) + toU32(1))

/** Line `i` of a section, or "" outside it. */
const gateExchangeLine = (sec: RfcSection, i: i32): string => (i >= 0 && i < sec.lines.length ? sec.lines[i] : "")

/** Run `i`, or null outside the runs. */
const gateExchangeRunAt = (runs: GateExchangeRun[], i: i32): GateExchangeRun | null =>
  i >= 0 && i < runs.length ? runs[i] : null

/** How many blanks a line opens with. */
const gateExchangeIndent = (line: string): i32 => {
  let n = 0
  for (let i = 0; i < line.length; i++) {
    if (line.charCodeAt(i) !== 32) {
      break
    }
    n = gateExchangeNext(n)
  }
  return n
}

/** Whether a line opens a message: a capital, `:`, a blank, then the message (`C: n,,n=user`). */
const gateExchangeOpens = (line: string): boolean => {
  const t = rfcNormalize(line)
  const c = gateExchangeByte(t, 0)
  return c >= 65 && c <= 90 && gateExchangeByte(t, 1) === 58 && gateExchangeByte(t, 2) === 32
}

/** Byte `i` of `s`, or -1 outside it. */
const gateExchangeByte = (s: string, i: i32): i32 => (i >= 0 && i < s.length ? s.charCodeAt(i) : -1)

/** Whether a line ends a sentence that may introduce an example: with `.` or `:`. */
const gateExchangeIntroduces = (line: string): boolean => {
  const t = rfcNormalize(line)
  return t.endsWith(".") || t.endsWith(":")
}

/** The section's runs of non-blank lines, each marked when a page break lies between it and the run before. */
const gateExchangeRuns = (sec: RfcSection): GateExchangeRun[] => {
  const out: GateExchangeRun[] = []
  let from = -1
  let broke = false
  let i = 0
  for (const line of sec.lines) {
    if (sec.pageBreaks.indexOf(i) >= 0) {
      broke = true
    }
    const blank = rfcNormalize(line).length === 0
    if (blank && from >= 0) {
      out.push(new GateExchangeRun(from, toI32(toI64(i) - toI64(1)), broke))
      from = -1
      broke = false
    } else if (!blank && from < 0) {
      from = i
    }
    i = gateExchangeNext(i)
  }
  if (from >= 0) {
    out.push(new GateExchangeRun(from, toI32(toI64(sec.lines.length) - toI64(1)), broke))
  }
  return out
}

/** The text of a run's lines, each trimmed and joined by one space. */
const gateExchangeText = (sec: RfcSection, r: GateExchangeRun): string => {
  const parts: string[] = []
  for (let i = r.from; i >= 0 && i <= r.to && i < sec.lines.length; i++) {
    parts.push(rfcNormalize(gateExchangeLine(sec, i)))
  }
  return parts.join(" ")
}

/**
 * A section's example exchanges. A transcript is a run of messages, each
 * opening with a capital and `:` (gateExchangeOpens), with only blank lines
 * between; a run after a page break that is indented deeper than the message
 * above it goes on that message. It is an exchange when the run of lines
 * directly before it, with only blank lines between, is a paragraph ending
 * a sentence (`.` or `:`); that paragraph goes on over a page break when the
 * line before the break ends no sentence.
 *
 * @param sec the section
 * @returns its exchanges, in order
 */
export const gateExchanges = (sec: RfcSection): GateExchange[] => {
  const out: GateExchange[] = []
  const runs = gateExchangeRuns(sec)
  let c = 0
  while (c >= 0 && c < runs.length) {
    const run = runs[c]
    const opener = gateExchangeLine(sec, run.from)
    if (!gateExchangeOpens(opener)) {
      c = gateExchangeNext(c)
      continue
    }
    let last = run.to
    let indent = gateExchangeIndent(opener)
    let e = gateExchangeNext(c)
    while (e >= 0 && e < runs.length) {
      const next = runs[e]
      const line = gateExchangeLine(sec, next.from)
      if (gateExchangeOpens(line)) {
        indent = gateExchangeIndent(line)
      } else if (!(next.broke && gateExchangeIndent(line) > indent)) {
        break
      }
      last = next.to
      e = gateExchangeNext(e)
    }
    const before = gateExchangeRunAt(runs, toI32(toI64(c) - toI64(1)))
    if (before !== null && gateExchangeIntroduces(gateExchangeLine(sec, before.to))) {
      let intro = gateExchangeText(sec, before)
      const above = gateExchangeRunAt(runs, toI32(toI64(c) - toI64(2)))
      if (
        before.broke &&
        above !== null &&
        !gateExchangeIntroduces(gateExchangeLine(sec, above.to)) &&
        !gateExchangeOpens(gateExchangeLine(sec, above.from))
      ) {
        intro = `${gateExchangeText(sec, above)} ${intro}`
      }
      out.push(new GateExchange(intro, run.from, last))
    }
    c = e
  }
  return out
}
