/**
 * `prove/ir/textmeta` — what a module's text says by number: its metadata
 * nodes, which are read where they are asked for, and its attribute groups.
 */

import { irParseBytes, irParseParts } from "./textparse"
import { IrScan, IrWord, irScanCount, irScanIs, irScanNext } from "./textscan"
import { IrAttr, IrFunction, IrModule } from "./types"

/** A scan on the `=` of a node, or at the end of the text for one not there. */
const irMetaScan = (m: IrModule, node: i32): IrScan => {
  const at = m.nodeAt.get(node)
  const line = m.nodeLine.get(node)
  const s = new IrScan(m.path, m.text, at !== undefined ? at : m.text.length, line !== undefined ? line : 0)
  irScanNext(s)
  if (s.kind === IrWord.Meta) {
    irScanNext(s)
  }
  return s
}

/**
 * Reads one field of a metadata node, such as the `name` of a
 * `!DISubprogram(name: "put", …)`.
 *
 * @param m the module
 * @param node the node's number
 * @param field the field's name
 * @returns a string without its quotes, a node's number, or a keyword or a
 *   number as written; empty when the node or the field is not there
 */
export const irMetaField = (m: IrModule, node: i32, field: string): string => {
  const s = irMetaScan(m, node)
  while (s.kind !== IrWord.Line && s.kind !== IrWord.End) {
    const found = s.kind === IrWord.Word && s.word === field
    irScanNext(s)
    if (found && irScanIs(s, ":")) {
      irScanNext(s)
      if (s.kind !== IrWord.Text) {
        return s.word
      }
      const bytes = irParseBytes(s.word)
      return String.fromBytes(bytes, 0, bytes.length)
    }
  }
  return ""
}

/**
 * Reads one field of a metadata node that is a number: a count, or another
 * node's.
 *
 * @param m the module
 * @param node the node's number
 * @param field the field's name
 * @returns the number, or -1 when the field is not there or is not one
 */
export const irMetaNumber = (m: IrModule, node: i32, field: string): i32 => {
  const n = irScanCount(irMetaField(m, node, field))
  return n >= 0 && n <= 2147483647 ? toI32(n) : -1
}

/**
 * Reads a metadata node that is a list, such as `!{i8 0, i8 2}`.
 *
 * @param m the module
 * @param node the node's number
 * @param line the line that names the node, for the message when it is missing
 * @returns `Ok` with each part as written, or `Err` for a node that is not
 *   there, is empty or is not a list
 */
export const irMetaTuple = (m: IrModule, node: i32, line: i32): Result<string[], string> => {
  if (m.nodeAt.get(node) === undefined) {
    return Err(`${m.path}:${line}: UNSUPPORTED metadata \`!${node}\`, which the module does not have`)
  }
  const s = irMetaScan(m, node)
  irScanNext(s)
  const list = s.kind === IrWord.Meta && s.word === ""
  irScanNext(s)
  if (!list || !irScanIs(s, "{")) {
    return Err(`${m.path}:${s.line}: UNSUPPORTED metadata \`!${node}\`, which is not a list of constants`)
  }
  irScanNext(s)
  const parts = irParseParts(s, "}").orReturn()
  if (parts.length === 0) {
    return Err(`${m.path}:${s.line}: UNSUPPORTED metadata \`!${node}\`, which is an empty list`)
  }
  return Ok(parts)
}

/**
 * Puts each attribute group's attributes in the place of its number.
 *
 * @param m the module, with every group read
 * @param attrs the attributes, where a group is one named `#` and its number
 * @param line the line they are on, for the message
 * @returns `Ok` with the attributes and no group, or `Err` naming a group the
 *   module does not have
 */
export const irMetaGroups = (m: IrModule, attrs: IrAttr[], line: i32): Result<IrAttr[], string> => {
  const all: IrAttr[] = []
  for (const attr of attrs) {
    if (!attr.name.startsWith("#")) {
      all.push(attr)
      continue
    }
    const group = m.groups.get(toI32(irScanCount(attr.name.substring(1))))
    if (group === undefined) {
      return Err(`${m.path}:${line}: UNSUPPORTED attribute group \`${attr.name}\`, which the module does not have`)
    }
    for (const inner of group) {
      all.push(inner)
    }
  }
  return Ok(all)
}

/**
 * Gives a function the name and the file its debug information has for it.
 *
 * @param m the module, with every node found
 * @param fn the function, whose `subprogram` is set when it has one
 */
export const irMetaSource = (m: IrModule, fn: IrFunction): void => {
  if (fn.subprogram < 0) {
    return
  }
  fn.sourceName = irMetaField(m, fn.subprogram, "name")
  const file = irMetaNumber(m, fn.subprogram, "file")
  const name = irMetaField(m, file, "filename")
  const directory = irMetaField(m, file, "directory")
  const whole = name === "" || name.startsWith("/") || directory === "" || directory === "."
  fn.file = whole ? name : `${directory}/${name}`
}
