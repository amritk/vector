/**
 * `prove/ir/text` — reads LLVM's textual IR (`.ll`), as nish, clang and rustc
 * print it, into an `IrModule`. Everything outside the functions' bodies is
 * read at once; a body is found but not read, because a module has thousands
 * of them and a proof is about one: see `irBodyRead`.
 *
 * What vector does not know is refused by name and by line. It is never
 * skipped, because a flag or an attribute that is passed over can be the one
 * that makes an execution undefined.
 */

import { irMetaGroups, irMetaSource } from "./textmeta"
import { irParseAttrs, irParseStartsType, irParseType, irParseTyped, irParseValue } from "./textparse"
import {
  IrScan,
  IrWord,
  irScanCount,
  irScanEnded,
  irScanExpect,
  irScanExpectKey,
  irScanIs,
  irScanIsKey,
  irScanLineEnd,
  irScanName,
  irScanNext,
  irScanNumber,
  irScanRefuse,
  irScanShow,
} from "./textscan"
import { irVocabLinkage, irVocabPlacing } from "./textvocab"
import { IrAttr, IrFunction, IrGlobal, IrModule, IrParam, IrStruct } from "./types"

/** Moves past the words that only place a symbol in the program. */
const irTextPlacing = (s: IrScan): void => {
  while (s.kind === IrWord.Word && irVocabPlacing(s.word)) {
    irScanNext(s)
  }
}

/** Reads a symbol's linkage, or nothing, and what places it. */
const irTextLinkage = (s: IrScan): string => {
  const linkage = s.kind === IrWord.Word && irVocabLinkage(s.word) ? s.word : ""
  if (linkage !== "") {
    irScanNext(s)
  }
  irTextPlacing(s)
  return linkage
}

/** Reads `%name = type { … }`. */
const irTextStruct = (m: IrModule, s: IrScan): Result<boolean, string> => {
  const name = irScanName(s, IrWord.Local).orReturn()
  irScanExpect(s, "=").orReturn()
  irScanExpectKey(s, "type").orReturn()
  const struct = new IrStruct(name, null)
  if (irScanIsKey(s, "opaque")) {
    irScanNext(s)
  } else {
    struct.body = irParseType(s).orReturn()
  }
  m.structAt.set(name, m.structs.length)
  m.structs.push(struct)
  return Ok(true)
}

/** Reads `!name !4` and gives the node's number. */
const irTextNode = (s: IrScan): Result<i32, string> => {
  irScanNext(s)
  if (s.kind !== IrWord.Meta) {
    return Err(irScanRefuse(s, `${irScanShow(s)} where a node belongs`))
  }
  return irScanNumber(s, IrWord.Meta)
}

/** Whether a scan is on an attachment a symbol can have. */
const irTextAtAttach = (s: IrScan): boolean => s.kind === IrWord.Meta && (s.word === "dbg" || s.word === "guid")

/** Reads what follows a global's value: its alignment and its attachments. */
const irTextGlobalTail = (s: IrScan, global: IrGlobal): Result<boolean, string> => {
  while (irScanIs(s, ",")) {
    irScanNext(s)
    if (irScanIsKey(s, "align")) {
      irScanNext(s)
      global.align = irScanNumber(s, IrWord.Word).orReturn()
    } else if (irTextAtAttach(s)) {
      irTextNode(s).orReturn()
    } else {
      return Err(irScanRefuse(s, `${irScanShow(s)} on global \`@${global.name}\``))
    }
  }
  return Ok(true)
}

/** Reads `@name = private constant T v, align 8`. */
const irTextGlobal = (m: IrModule, s: IrScan): Result<boolean, string> => {
  const line = s.line
  const name = irScanName(s, IrWord.Global).orReturn()
  irScanExpect(s, "=").orReturn()
  const linkage = irTextLinkage(s)
  const constant = irScanIsKey(s, "constant")
  if (!constant && !irScanIsKey(s, "global")) {
    return Err(irScanRefuse(s, `${irScanShow(s)} on global \`@${name}\``))
  }
  irScanNext(s)
  const global = new IrGlobal(name, irParseType(s).orReturn(), line)
  global.linkage = linkage
  global.constant = constant
  if (linkage !== "external" && linkage !== "extern_weak") {
    global.init = irParseValue(s, global.type).orReturn()
  }
  irTextGlobalTail(s, global).orReturn()
  m.globalAt.set(name, m.globals.length)
  m.globals.push(global)
  return Ok(true)
}

/** Reads a function's parameters, from after the `(` to after the `)`. */
const irTextParams = (s: IrScan, fn: IrFunction): Result<boolean, string> => {
  // LLVM numbers the values that have no name, and does not count the others.
  let unnamed: u32 = 0
  while (!irScanIs(s, ")")) {
    if (fn.params.length > 0) {
      irScanExpect(s, ",").orReturn()
    }
    if (irScanIsKey(s, "...")) {
      fn.varargs = true
      irScanNext(s)
      break
    }
    const type = irParseType(s).orReturn()
    const attrs = irParseAttrs(s, false).orReturn()
    if (s.kind === IrWord.Word) {
      return Err(irScanRefuse(s, `attribute ${irScanShow(s)} on a parameter of \`@${fn.name}\``))
    }
    const named = s.kind === IrWord.Local
    fn.params.push(new IrParam(named ? s.word : `${unnamed}`, type, attrs))
    if (!named || irScanCount(s.word) >= 0) {
      unnamed++
    }
    if (named) {
      irScanNext(s)
    }
  }
  return irScanExpect(s, ")")
}

/** Reads what follows a function's parameters, up to its body or its line's end. */
const irTextFunctionTail = (s: IrScan, fn: IrFunction): Result<boolean, string> => {
  for (;;) {
    irTextPlacing(s)
    for (const attr of irParseAttrs(s, true).orReturn()) {
      fn.attrs.push(attr)
    }
    if (irScanIsKey(s, "align")) {
      irScanNext(s)
      fn.attrs.push(new IrAttr("align", [`${irScanNumber(s, IrWord.Word).orReturn()}`]))
    } else if (irScanIsKey(s, "personality")) {
      irScanNext(s)
      const routine = irParseTyped(s).orReturn()
      fn.attrs.push(new IrAttr("personality", [routine.text]))
    } else if (irTextAtAttach(s)) {
      const debug = s.word === "dbg"
      const node = irTextNode(s).orReturn()
      fn.subprogram = debug ? node : fn.subprogram
    } else if (irScanEnded(s) || irScanIs(s, "{")) {
      return Ok(true)
    } else if (s.kind !== IrWord.Word || !irVocabPlacing(s.word)) {
      return Err(irScanRefuse(s, `attribute ${irScanShow(s)} on function \`@${fn.name}\``))
    }
  }
}

/** Moves from a body's `{` to the line of its `}`, which starts that line. */
const irTextSkipBody = (s: IrScan, fn: IrFunction): Result<boolean, string> => {
  fn.defined = true
  fn.bodyAt = s.at
  const rest = new IrScan(s.path, s.text, s.at, s.line)
  irScanNext(rest)
  if (!irScanEnded(rest)) {
    return Err(irScanRefuse(rest, `${irScanShow(rest)} on the line that opens \`@${fn.name}\``))
  }
  let line = s.line
  let at = irScanLineEnd(s.text, s.at)
  while (at >= 0 && at < s.text.length && line < 2147483647) {
    at++
    line++
    if (at < s.text.length && s.text.charCodeAt(at) === 125) {
      s.at = at + 1
      s.line = line
      irScanNext(s)
      return Ok(true)
    }
    // No instruction starts a line with `define`, so the body before it is open.
    if (at < s.text.length - 7 && s.text.substring(at, at + 7) === "define ") {
      break
    }
    at = irScanLineEnd(s.text, at)
  }
  return Err(irScanRefuse(s, `function \`@${fn.name}\`, whose body has no end`))
}

/** Reads `define … {` and passes over the body, or reads `declare …`. */
const irTextFunction = (m: IrModule, s: IrScan): Result<boolean, string> => {
  const defines = irScanIsKey(s, "define")
  const line = s.line
  irScanNext(s)
  // `declare !dbg !4 …`: a declaration has it first, and a definition last.
  let subprogram = -1
  if (!defines && s.kind === IrWord.Meta && s.word === "dbg") {
    subprogram = irTextNode(s).orReturn()
  }
  const linkage = irTextLinkage(s)
  const resultAttrs = irParseAttrs(s, false).orReturn()
  if (!irParseStartsType(s)) {
    return Err(irScanRefuse(s, `${irScanShow(s)} on a function`))
  }
  const returns = irParseType(s).orReturn()
  const fn = new IrFunction(irScanName(s, IrWord.Global).orReturn(), line)
  fn.linkage = linkage
  fn.subprogram = subprogram
  fn.returns = returns
  fn.resultAttrs = resultAttrs
  irScanExpect(s, "(").orReturn()
  irTextParams(s, fn).orReturn()
  irTextFunctionTail(s, fn).orReturn()
  if (defines) {
    if (!irScanIs(s, "{")) {
      return Err(irScanRefuse(s, `function \`@${fn.name}\`, which has no body`))
    }
    irTextSkipBody(s, fn).orReturn()
  }
  m.functionAt.set(fn.name, m.functions.length)
  m.functions.push(fn)
  return Ok(true)
}

/** Reads `attributes #0 = { … }`. */
const irTextGroup = (m: IrModule, s: IrScan): Result<boolean, string> => {
  irScanNext(s)
  const number = irScanNumber(s, IrWord.Hash).orReturn()
  irScanExpect(s, "=").orReturn()
  irScanExpect(s, "{").orReturn()
  const attrs = irParseAttrs(s, true).orReturn()
  if (!irScanIs(s, "}")) {
    return Err(irScanRefuse(s, `attribute ${irScanShow(s)} in group \`#${number}\``))
  }
  irScanNext(s)
  m.groups.set(number, attrs)
  return Ok(true)
}

/** Reads `target datalayout = "…"` or `target triple = "…"`. */
const irTextTarget = (m: IrModule, s: IrScan): Result<boolean, string> => {
  irScanNext(s)
  const layout = irScanIsKey(s, "datalayout")
  if (!layout && !irScanIsKey(s, "triple")) {
    return Err(irScanRefuse(s, `target ${irScanShow(s)}`))
  }
  irScanNext(s)
  irScanExpect(s, "=").orReturn()
  const value = irScanName(s, IrWord.Text).orReturn()
  m.layout = layout ? value : m.layout
  m.triple = layout ? m.triple : value
  return Ok(true)
}

/** Notes where a numbered node is, and passes over its line or a named one's. */
const irTextMeta = (m: IrModule, s: IrScan): Result<boolean, string> => {
  const word = s.word
  if (word.length === 0) {
    return Err(irScanRefuse(s, `${irScanShow(s)} at the top of a module`))
  }
  const c = word.charCodeAt(0)
  if (c >= 48 && c <= 57) {
    const at = s.start
    const line = s.line
    const node = irScanNumber(s, IrWord.Meta).orReturn()
    m.nodeAt.set(node, at)
    m.nodeLine.set(node, line)
  }
  s.at = irScanLineEnd(s.text, s.start)
  irScanNext(s)
  return Ok(true)
}

/** Reads one thing at the top of a module. */
const irTextTop = (m: IrModule, s: IrScan): Result<boolean, string> => {
  if (s.kind === IrWord.Local) {
    return irTextStruct(m, s)
  }
  if (s.kind === IrWord.Global) {
    return irTextGlobal(m, s)
  }
  if (s.kind === IrWord.Meta) {
    return irTextMeta(m, s)
  }
  if (irScanIsKey(s, "define") || irScanIsKey(s, "declare")) {
    return irTextFunction(m, s)
  }
  if (irScanIsKey(s, "attributes")) {
    return irTextGroup(m, s)
  }
  if (irScanIsKey(s, "target")) {
    return irTextTarget(m, s)
  }
  if (!irScanIsKey(s, "source_filename")) {
    return Err(irScanRefuse(s, `${irScanShow(s)} at the top of a module`))
  }
  irScanNext(s)
  irScanExpect(s, "=").orReturn()
  irScanName(s, IrWord.Text).orReturn()
  return Ok(true)
}

/**
 * Reads a module's text: its types, its globals, and each function's
 * signature, attributes and place in the source. Read a body with
 * `irBodyRead`.
 *
 * @param path what to call the file in a message
 * @param text the file's text
 * @returns `Ok` with the module, or `Err` naming what vector does not know in
 *   it and the line that is on
 */
export const irTextRead = (path: string, text: string): Result<IrModule, string> => {
  const m = new IrModule(path, text)
  const s = new IrScan(path, text, 0, 1)
  irScanNext(s)
  while (s.kind !== IrWord.End) {
    if (s.kind !== IrWord.Line) {
      irTextTop(m, s).orReturn()
    }
    if (!irScanEnded(s)) {
      return Err(irScanRefuse(s, `${irScanShow(s)} where a line ends`))
    }
    irScanNext(s)
  }
  for (const fn of m.functions) {
    fn.attrs = irMetaGroups(m, fn.attrs, fn.line).orReturn()
    irMetaSource(m, fn)
  }
  return Ok(m)
}
