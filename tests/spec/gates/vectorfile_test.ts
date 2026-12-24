import { Suite } from "nish/testing"
import { joinPath, makeTempDir, mkdirAll, readTextOrNull, realpathOrNull } from "../../../src/core/fs"
import { sha256Hex } from "../../../src/core/hex"
import { runProcess } from "../../../src/core/process"

// `vector spec check` on a contract whose vectors come from a Wycheproof
// file: every value, title, count and place in the contract is checked against
// the pinned file, by tcId and group, and the entry's own shape is checked.
// Each row edits a contract that checks (tests/fixtures/wycheproof/) once and
// says what the check then prints. An edited value here is a tampered one,
// never Wycheproof's.

const VFG_ROOT: string = "tests/fixtures/wycheproof"

/** One edit of a contract and what the check then says. */
class VfgRow {
  /** What the row shows. */
  name: string
  /** The text replaced, at its first occurrence. */
  from: string
  /** Its replacement. */
  to: string
  /** What the output holds; "" when it checks. */
  want: string
  /** Makes a row. */
  constructor(name: string, from: string, to: string, want: string) {
    this.name = name
    this.from = from
    this.to = to
    this.want = want
  }
}

/** A row. */
const vfgRow = (name: string, from: string, to: string, want: string): VfgRow => new VfgRow(name, from, to, want)

/** `text` with the first `from` replaced; null when it holds none. */
const vfgEdit = (text: string, from: string, to: string): string | null => {
  const at = text.indexOf(from)
  return at < 0 ? null : `${text.substring(0, at)}${to}${text.substring(at + from.length)}`
}

const VFG_TC1: string = '"group": 0,\n          "tcId": 1\n'
const VFG_ARGS: string = '"args": ["ikm", "salt", "info", "size"]'
const VFG_OKM: string = '"hex": "3cb25f25faacd57a90434f64d0362f2a2d2d0a90cf1a5a4c5db02d56ecc4c5bf34007208d5b887185865"'
const VFG_IKM: string = '"hex": "0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b"'

/** The HKDF contract's vectors and counts against the file. */
const vfgValues = (): VfgRow[] => [
  vfgRow("the fixture", VFG_TC1, VFG_TC1, ""),
  // The case a vector names.
  vfgRow(
    "a tcId the file has not",
    VFG_TC1,
    '"group": 0,\n          "tcId": 999\n',
    "specs/hkdf_sha256_test.json has no case with tcId 999",
  ),
  vfgRow(
    "the case its vector no longer names",
    VFG_TC1,
    '"group": 0,\n          "tcId": 999\n',
    'Wycheproof HKDF-SHA-256: tcId 1, "RFC 5869" is a case WHKDF takes from ',
  ),
  vfgRow("another group", VFG_TC1, '"group": 1,\n          "tcId": 1\n', "tcId 1 is in testGroups[0] of "),
  vfgRow("another group, named", VFG_TC1, '"group": 1,\n          "tcId": 1\n', ", not testGroups[1]"),
  vfgRow(
    "a case of another group, under its own group",
    VFG_TC1,
    '"group": 1,\n          "tcId": 3\n',
    "is already taken by another vector of WHKDF",
  ),
  vfgRow(
    "a case taken twice",
    VFG_TC1,
    '"group": 0,\n          "tcId": 2\n',
    "is already taken by another vector of WHKDF",
  ),
  vfgRow(
    "a case the limit leaves out",
    VFG_TC1,
    '"group": 2,\n          "tcId": 13\n',
    "is left out by what WHKDF skips, takes or limits",
  ),
  vfgRow(
    "a case a flag leaves out",
    VFG_TC1,
    '"group": 2,\n          "tcId": 24\n',
    "is left out by what WHKDF skips, takes or limits",
  ),
  // Its values.
  vfgRow(
    "a changed result",
    VFG_OKM,
    '"hex": "3cb25f25faacd57a90434f64d0362f2a2d2d0a90cf1a5a4c5db02d56ecc4c5bf34007208d5b887185866"',
    "the expected value is …",
  ),
  vfgRow(
    "a shortened result",
    VFG_OKM,
    '"hex": "3cb25f25faacd57a90434f64d0362f2a2d2d0a90cf1a5a4c5db02d56ecc4c5bf34007208d5b8871858"',
    "the expected value is …",
  ),
  vfgRow("a result that is null instead", VFG_OKM, '"null": true', "the expected value is "),
  vfgRow("a changed input", VFG_IKM, '"hex": "0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0c"', "WHKDF-TC1.args[0]"),
  vfgRow("a changed number", '"int": 42', '"int": 43', "the argument is "),
  vfgRow("an invalid case that expects a value", '"null": true', '"ascii": ""', "WHKDF-TC25.expect"),
  // What the vector says of itself.
  vfgRow("another title", 'tcId 1, \\"RFC 5869\\"', 'tcId 1, \\"RFC 5870\\"', "WHKDF-TC1.title"),
  vfgRow("a flag left out of the title", "[EmptySalt]", "[Salt]", "WHKDF-TC2.title"),
  vfgRow("another id", '"id": "WHKDF-TC1"', '"id": "WHKDF-FIRST"', "makes the vector WHKDF-TC1"),
  vfgRow(
    "fewer requirements",
    '"covers": ["R-OKM", "R-SIZE"],\n      "source": {\n        "file"',
    '"covers": ["R-OKM"],\n      "source": {\n        "file"',
    "covers R-OKM, but its entry covers R-OKM, R-SIZE",
  ),
  // The counts.
  vfgRow(
    "a wrong total",
    '"total": 16',
    '"total": 17',
    "the file's size is recorded as 17 case(s), but the file gives 16",
  ),
  vfgRow(
    "a wrong taken",
    '"taken": 13',
    '"taken": 12',
    "what the entry takes is recorded as 12 case(s), but the file gives 13",
  ),
  vfgRow(
    "a wrong filter count",
    '"count": 1\n        }',
    '"count": 2\n        }',
    'what "Skip flag MaximalOutputSize" leaves out is recorded as 2 case(s), but the file gives 1',
  ),
  vfgRow(
    "a wrong limit count",
    '"over": 2',
    '"over": 3',
    'what "Limit 1 of a kind" leaves out is recorded as 3 case(s), but the file gives 2',
  ),
  // The mapping: the vectors are what it gives, so an edit to it alone is seen.
  vfgRow(
    "another limit",
    '"count": 1,\n        "reason"',
    '"count": 2,\n        "reason"',
    "leaves out no case: drop it",
  ),
  vfgRow("another flag", '"value": "MaximalOutputSize"', '"value": "SizeTooLarge"', "is a case WHKDF takes from "),
  vfgRow(
    "a flag no case has",
    '"value": "MaximalOutputSize"',
    '"value": "MaximalOutput"',
    '"Skip flag MaximalOutput" leaves out no case',
  ),
  vfgRow("members in another order", VFG_ARGS, '"args": ["salt", "ikm", "info", "size"]', "WHKDF-TC1.args[0]"),
  vfgRow("no expectation for invalid", '"invalid": "null",\n', "", "WHKDF does not say what that expects"),
  vfgRow("a skip made a take", '"skip"', '"take"', "a limit of 1 of a kind leaves out no case: drop it"),
]

/** The entry's and its vectors' own shape. */
const vfgShape = (): VfgRow[] => [
  vfgRow(
    "a vector of no entry",
    '"set": "WHKDF"',
    '"set": "WHKDG"',
    '"WHKDG" is not the id of an entry of contract.vectorFiles',
  ),
  vfgRow(
    "a vector with a section",
    '"file": {\n          "set": "WHKDF",\n          "group": 0,\n          "tcId": 1\n        }\n      },',
    '"file": {\n          "set": "WHKDF",\n          "group": 0,\n          "tcId": 1\n        }\n      },\n      "section": "3",',
    `a file vector's args are read from its case; drop "section"`,
  ),
  vfgRow(
    "a vector cut short",
    '"id": "WHKDF-TC1",',
    '"id": "WHKDF-TC1",\n      "truncate": {"bits": 128},',
    "a file vector is one call and the whole value its case gives: drop the tolerance, iterate or truncate",
  ),
  vfgRow(
    "two sources",
    '"file": {\n          "set"',
    '"spec": "3", "file": {\n          "set"',
    'exactly one of "cite", "command", "spec", "file"',
  ),
  vfgRow(
    "a source of no kind",
    '"file": {\n          "set"',
    '"files": {\n          "set"',
    'exactly one of "cite", "command", "spec", "file"',
  ),
  vfgRow("a tcId that is a string", '"tcId": 1\n', '"tcId": "1"\n', "tcId"),
  vfgRow("a group that is missing", '"group": 0,\n', "", "group"),
  vfgRow("a filter on another thing", '"on": "flag"', '"on": "comment"', "one of flag, group, result, tcId"),
  vfgRow(
    "a flag with a member's name",
    '"on": "flag"',
    '"on": "flag", "name": "keySize"',
    'the group member a "group" filter reads, and only for one',
  ),
  vfgRow(
    "a group with none",
    '"on": "flag"',
    '"on": "group"',
    'the group member a "group" filter reads, and only for one',
  ),
  vfgRow(
    "a filter that takes and skips",
    '"skip": {',
    '"take": {"on": "flag", "value": "Ktv"}, "skip": {',
    "vectorFiles[0].filters[0]",
  ),
  vfgRow("an empty value", '"value": "MaximalOutputSize"', '"value": ""', "vectorFiles[0].filters[0].skip.value"),
  vfgRow(
    "a filter with no reason",
    '"reason": "8160 octets of output each is more than a test should print"',
    '"reason": ""',
    "vectorFiles[0].filters[0].reason",
  ),
  vfgRow(
    "a limit with no reason",
    '"reason": "one of each kind of case is enough for a fixture"',
    '"reason": ""',
    "vectorFiles[0].limit.reason",
  ),
  vfgRow("no title", '"title": "Wycheproof HKDF-SHA-256",', '"title": "",', "vectorFiles[0].title"),
  vfgRow("an expectation that is no word", '"expect": "okm"', '"expect": "okm 1"', "or true, false or null"),
  vfgRow("an invalid that is no word", '"invalid": "null"', '"invalid": "0"', "vectorFiles[0].invalid"),
  vfgRow(
    "an acceptable that is no word",
    '"invalid": "null"',
    '"invalid": "null", "acceptable": "?"',
    "vectorFiles[0].acceptable",
  ),
  vfgRow("a member that is no name", VFG_ARGS, '"args": ["ikm", "salt", "info", "4"]', "vectorFiles[0].args[3]"),
  vfgRow(
    "a member too few",
    VFG_ARGS,
    '"args": ["ikm", "salt", "info"]',
    "4 member name(s), one per parameter of hkdfSha256",
  ),
  vfgRow(
    "no requirement",
    '"covers": ["R-OKM", "R-SIZE"],\n      "call": "hkdfSha256",\n      "args": ["ikm"',
    '"covers": [],\n      "call": "hkdfSha256",\n      "args": ["ikm"',
    "vectorFiles[0].covers",
  ),
  vfgRow(
    "another function",
    '"call": "hkdfSha256",\n      "args": ["ikm"',
    '"call": "hkdfSha512",\n      "args": ["ikm"',
    '"hkdfSha512" is not declared in contract.functions',
  ),
  vfgRow("an entry whose id is none", '"id": "WHKDF",', '"id": "9 W",', "vectorFiles[0].id"),
  vfgRow(
    "a source of no name",
    '"source": "wycheproof"',
    '"source": "wycheproofs"',
    '"wycheproofs" is not a vector file in contract.sources',
  ),
  vfgRow(
    "the spec as the file",
    '"source": "wycheproof"',
    '"source": "hkdf"',
    '"hkdf" is not a vector file in contract.sources',
  ),
  vfgRow(
    "a file with no pin",
    ',\n      "sha256": "a9bb2f8025e65ed17e5620adf31189878ee23324149b2000171e3ffa5a9b4dfc"',
    "",
    '"wycheproof" is not a vector file in contract.sources: one with a path and a sha256, and no rfc',
  ),
  vfgRow("a limit of none", '"limit": {\n        "count": 1', '"limit": {\n        "count": 0', "limit"),
  vfgRow("no counts", '"counts": {', '"count": {', "vectorFiles[0]"),
]

/** Runs `vector spec check` on `text` written to `path`: what it printed, "" when it passed. */
const vfgCheck = (vector: string, path: string, text: string): string => {
  writeFileSync(path, text).expect("the test cannot write its file")
  const run = runProcess([vector, "spec", "check", path], "", 60000).expect("the binary runs")
  return run.status === 0 ? "" : `${run.stdout}${run.stderr}`
}

/** Runs the rows, each on a fresh edit of `text`. */
const vfgRun = (t: Suite, vector: string, path: string, text: string, rows: VfgRow[]): void => {
  for (const row of rows) {
    const edited = vfgEdit(text, row.from, row.to)
    if (edited === null) {
      t.fail(row.name, `the contract does not hold ${row.from}`)
      continue
    }
    const said = vfgCheck(vector, path, edited)
    if (row.want === "") {
      t.eqStr(row.name, said, "")
    } else {
      t.contains(row.name, said, row.want)
    }
  }
}

/** Each edit of a contract, then edits of the pinned file itself. */
export const main = (): i32 => {
  const t = new Suite("spec/gates vector files")
  const vector = realpathOrNull("dist/vector")
  const made = makeTempDir("vector-gate-vectorfile-")
  if (made.isErr() || vector === null) {
    t.fail("a temp dir and dist/vector", "missing: run npm run build")
    return t.done()
  }
  const d = made.value
  mkdirAll(joinPath(d, "specs"), 0o755).expect("specs")
  mkdirAll(joinPath(d, "contracts"), 0o755).expect("contracts")
  for (const f of [
    "hkdf.xml",
    "hmac.xml",
    "x25519.xml",
    "hkdf_sha256_test.json",
    "hmac_sha256_test.json",
    "x25519_test.json",
  ]) {
    writeFileSync(joinPath(d, `specs/${f}`), readTextOrNull(`${VFG_ROOT}/specs/${f}`) ?? "").expect(
      "a fixture is copied",
    )
  }
  const path = joinPath(d, "contracts/hkdf.json")
  const hkdf = readTextOrNull(`${VFG_ROOT}/contracts/hkdf.json`) ?? ""
  vfgRun(t, vector, path, hkdf, vfgValues())
  vfgRun(t, vector, path, hkdf, vfgShape())

  // A case dropped whole is reported with its comment, whatever the counts say.
  const from = hkdf.indexOf('    {\n      "kind": "vector",\n      "id": "WHKDF-TC25"')
  const to = hkdf.indexOf('    {\n      "kind": "vector",\n      "id": "WHKDF-TC27"')
  t.ok("the contract holds both cases", from > 0 && to > from)
  if (from > 0 && to > from) {
    t.contains(
      "a dropped case",
      vfgCheck(vector, path, `${hkdf.substring(0, from)}${hkdf.substring(to)}`),
      'tcId 25, "invalid output size" [SizeTooLarge] is a case WHKDF takes from ',
    )
  }

  // A second entry of the same id, and an entry list with none.
  const entry = hkdf.indexOf('    {\n      "id": "WHKDF",')
  const end = hkdf.indexOf('\n  ],\n  "target"')
  if (entry > 0 && end > entry) {
    const twice = `${hkdf.substring(0, end)},\n${hkdf.substring(entry, end)}${hkdf.substring(end)}`
    t.contains("an entry declared twice", vfgCheck(vector, path, twice), '"WHKDF" is declared twice')
    const none = `${hkdf.substring(0, entry)}${hkdf.substring(end)}`
    t.contains("no entry", vfgCheck(vector, path, none), "a non-empty array")
  } else {
    t.fail("the contract's entry", "not found")
  }

  // Booleans: a forged tag that must be refused, recorded as one to accept.
  const hmac = readTextOrNull(`${VFG_ROOT}/contracts/hmac.json`) ?? ""
  vfgRun(t, vector, joinPath(d, "contracts/hmac.json"), hmac, [
    vfgRow("hmac: the fixture", '"bool": false', '"bool": false', ""),
    vfgRow("hmac: an invalid case that expects true", '"bool": false', '"bool": true', "the expected value is "),
    vfgRow("hmac: a valid case that expects false", '"bool": true', '"bool": false', "WMAC-TC1.expect"),
    vfgRow("hmac: every result the same", '"invalid": "false"', '"invalid": "true"', "an invalid case expects true"),
    vfgRow("hmac: another key size", '"value": "256"', '"value": "128"', "is left out by what WMAC"),
    vfgRow(
      "hmac: a member no group has",
      '"name": "keySize"',
      '"name": "keySizes"',
      "testGroups[0] has no member keySizes that is a string, a number or a bool",
    ),
  ])
  // acceptable: stated, or refused.
  const x25519 = readTextOrNull(`${VFG_ROOT}/contracts/x25519.json`) ?? ""
  vfgRun(t, vector, joinPath(d, "contracts/x25519.json"), x25519, [
    vfgRow("x25519: the fixture", '"acceptable"', '"acceptable"', ""),
    vfgRow(
      "x25519: acceptable not stated",
      '"acceptable": "shared",\n',
      "",
      `its result is acceptable, and WX does not say what that expects: give it an expectation ("acceptable is null") or leave it out ("Skip: WX result acceptable, <reason>")`,
    ),
    vfgRow(
      "x25519: acceptable stated otherwise",
      '"acceptable": "shared"',
      '"acceptable": "null"',
      "x25519 returns bytes, not null",
    ),
  ])

  // The file itself: an edit after extraction is refused by the pin, a value
  // or not; with the pin moved to the edited file, the values no longer match.
  const file = joinPath(d, "specs/hkdf_sha256_test.json")
  const json = readTextOrNull(`${VFG_ROOT}/specs/hkdf_sha256_test.json`) ?? ""
  for (const e of [
    ["a value", '"okm": "3cb2', '"okm": "3cb3'],
    ["a space", '"numberOfTests": 16', '"numberOfTests":  16'],
  ]) {
    const edited = vfgEdit(json, e[1], e[2])
    if (edited === null) {
      t.fail(`the file's edit of ${e[0]}`, "not in the file")
      continue
    }
    writeFileSync(file, edited).expect("the test cannot write its file")
    const said = vfgCheck(vector, path, hkdf)
    t.contains(`${e[0]} edited in the file: refused`, said, "but the contract pins a9bb2f80")
    t.contains(`${e[0]} edited in the file: says so`, said, "the source changed")
    const pinned = vfgEdit(hkdf, "a9bb2f8025e65ed17e5620adf31189878ee23324149b2000171e3ffa5a9b4dfc", sha256Hex(edited))
    const again = vfgCheck(vector, path, pinned ?? "")
    if (e[0] === "a value") {
      t.contains("a value edited and pinned again: refused", again, "WHKDF-TC1.expect")
    } else {
      t.eqStr("a space edited and pinned again: the same cases", again, "")
    }
  }
  t.ok("the temp dir is removed", runProcess(["rm", "-rf", d], "", 10000).isOk())
  return t.done()
}
