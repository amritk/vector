import { Suite } from "nish/testing"
import { joinPath, makeTempDir, mkdirAll, readTextOrNull } from "../../../src/core/fs"
import { runProcess } from "../../../src/core/process"
import { CheckContext } from "../../../src/spec/check"
import { contractParse } from "../../../src/spec/contract/read"
import { Clause, Contract, FnSig, VectorFile, VectorFilter } from "../../../src/spec/contract/types"
import { contractClauseText, contractLiteralText } from "../../../src/spec/contract/write"
import { gateVectorFiles } from "../../../src/spec/gates/vectorfile"
import { frozenContractProblems } from "../../../src/spec/pr/frozen"
import { reportVectorFiles } from "../../../src/spec/report/common"
import { LoadedSource, SourceSet } from "../../../src/spec/source/load"
import { RfcDocument } from "../../../src/spec/source/rfc"
import {
  VECTOR_FILE_MAX_CASES,
  vectorFileCounts,
  vectorFileExpand,
  vectorFileIsSource,
  vectorFilterText,
} from "../../../src/spec/source/vectorfile"

// Reading a Wycheproof file: the cases an entry takes, the vectors they give,
// and how what it leaves out is counted and named.

const VFS_ROOT: string = "tests/fixtures/wycheproof"

/** The one entry of `c`. */
const vfsEntry = (c: Contract): VectorFile => {
  for (const f of reportVectorFiles(c)) {
    return f
  }
  panic("the contract reads no vector file")
}

/** The one function of `c`. */
const vfsFn = (c: Contract): FnSig => {
  for (const f of c.functions) {
    return f
  }
  panic("the contract declares no function")
}

/** What the gate says of `c` when its file's text is `text`. */
const vfsGate = (c: Contract, text: string): string => {
  const ctx = new CheckContext("contracts/hkdf.json", ".")
  ctx.contract = c
  const set = new SourceSet()
  const file = new LoadedSource("wycheproof", "h.json", "h.json", new RfcDocument())
  file.vectors = text
  set.sources.push(file)
  const out: string[] = []
  gateVectorFiles(ctx, out, set)
  return out.join("\n")
}

/** Reads the fixture's file as its contract's entry maps it. */
const vfsExpand = (t: Suite, c: Contract, text: string): void => {
  const entry = vfsEntry(c)
  const read = vectorFileExpand(text, "h.json", entry, vfsFn(c)).expect("the file expands")
  t.eqStr("cases in the file, and taken", `${read.total} ${read.clauses.length} ${read.over}`, "16 13 2")
  t.eqStr("left out by each filter", read.left.map((n: i64): string => `${n}`).join(" "), "1")
  // Each vector the file gives is the contract's own, written the same.
  const own: string[] = []
  for (const x of c.clauses) {
    const source = x.source
    if (source !== null && source.file !== null) {
      own.push(contractClauseText(x))
    }
  }
  t.eqStr("the vectors", read.clauses.map((x: Clause): string => contractClauseText(x)).join("\n"), own.join("\n"))
  for (const x of read.clauses) {
    const expect = x.expect
    if (x.id === "WHKDF-TC1" && expect !== null) {
      t.contains("a value as a contract writes it", contractLiteralText(expect), '"hex": "3cb25f25')
    }
  }
}

/** `spec frozen` reads the vector file at its pin, as `check` does: an edit of the file alone is refused. */
const vfsFrozen = (t: Suite, json: string, text: string): void => {
  const d = makeTempDir("vfs").expect("a temp dir")
  mkdirAll(joinPath(d, "specs"), 0o755).expect("a directory")
  mkdirAll(joinPath(d, "contracts"), 0o755).expect("a directory")
  const contract = joinPath(d, "contracts/hkdf.json")
  const spec = readTextOrNull(`${VFS_ROOT}/specs/hkdf.xml`) ?? ""
  writeFileSync(joinPath(d, "specs/hkdf.xml"), spec).expect("a file")
  writeFileSync(contract, json).expect("a file")
  writeFileSync(joinPath(d, "specs/hkdf_sha256_test.json"), text).expect("a file")
  t.eqStr("frozen: the file as extracted", frozenContractProblems(contract, d).join("\n"), "")
  writeFileSync(joinPath(d, "specs/hkdf_sha256_test.json"), `${text} `).expect("a file")
  t.contains("frozen: the file edited", frozenContractProblems(contract, d).join("\n"), "wycheproof")
  t.ok("the temp dir is removed", runProcess(["rm", "-rf", d], "", 10000).isOk())
}

export const main = (): i32 => {
  const t = new Suite("spec/source vector files")
  const json = readTextOrNull(`${VFS_ROOT}/contracts/hkdf.json`)
  const text = readTextOrNull(`${VFS_ROOT}/specs/hkdf_sha256_test.json`)
  const plain = readTextOrNull("contracts/example-hex.json")
  if (json === null || text === null || plain === null) {
    t.ok("the fixtures are read", false)
    return t.done()
  }
  const c = contractParse(json, "hkdf.json").expect("the contract parses")
  const without = contractParse(plain, "example-hex.json").expect("the contract parses")
  t.eqI32("the cases a contract keeps readable", VECTOR_FILE_MAX_CASES, 256)
  t.eqI32("a contract with a file", reportVectorFiles(c).length, 1)
  t.eqI32("a contract without one", reportVectorFiles(without).length, 0)
  t.ok("the file's id is a vector file's", vectorFileIsSource(c, "wycheproof"))
  t.ok("another source's id is not", !vectorFileIsSource(c, "hkdf"))
  t.ok("nor is any in a contract without one", !vectorFileIsSource(without, "wycheproof"))
  vfsExpand(t, c, text)
  const counts = vectorFileCounts(vfsEntry(c))
  t.eqI32("a line for the file, each filter and the limit", counts.length, 3)
  t.contains("how many are taken", counts.join("\n"), "WHKDF: 13 of 16 cases of wycheproof")
  t.contains("how many a filter leaves out", counts.join("\n"), "left out 1 by Skip ")
  t.contains("how many the limit leaves out", counts.join("\n"), "left out 2 by Limit ")
  t.eqStr("a flag's filter", vectorFilterText(new VectorFilter(false, "flag", "X")), "Skip flag X")
  const size = new VectorFilter(true, "group", "128")
  size.name = "keySize"
  t.eqStr("a group's filter", vectorFilterText(size), "Take group keySize 128")
  t.eqStr("the gate passes the file", vfsGate(c, text), "")
  t.contains("and refuses another", vfsGate(c, "{}"), "WHKDF")
  vfsFrozen(t, json, text)
  return t.done()
}
