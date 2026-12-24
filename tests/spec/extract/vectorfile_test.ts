import { Suite } from "nish/testing"
import { replaceAll } from "nish/text"
import { joinPath, makeTempDir, mkdirAll, readTextOrNull, realpathOrNull } from "../../../src/core/fs"
import { runProcess } from "../../../src/core/process"

// `vector spec extract` on a spec whose vector table reads a file of
// Wycheproof test vectors: each way the row, its Cases:, Skip:, Take: and
// Limit: paragraphs, or the file itself can be wrong is refused, with exit 1,
// and its look-alike neighbours still extract. The file is a real extract
// (tests/fixtures/wycheproof/README.md), edited here to break it.

const VFX_SPEC: string = "tests/fixtures/wycheproof/specs/hkdf.xml"
const VFX_FILE: string = "tests/fixtures/wycheproof/specs/hkdf_sha256_test.json"
const VFX_CASES: string = "<t>Cases: WHKDF reads hkdf_sha256_test.json, invalid is null</t>"
const VFX_SKIP: string =
  "<t>Skip: WHKDF flag MaximalOutputSize, 8160 octets of output each is more than a test should print</t>"
const VFX_LIMIT: string = "<t>Limit: WHKDF 1 of a kind, one of each kind of case is enough for a fixture</t>"
const VFX_CALL: string = "<tt>hkdfSha256(ikm, salt, info, size)</tt>"
const VFX_EXPECT: string = "<tt>okm</tt>"
const VFX_SOURCE: string = '<xref target="WYCHEPROOF"/></td>'
const VFX_FORM: string = "Cases: W1 reads file_test.json, invalid is null, acceptable is <member, true, false or null>"
const VFX_FILTER: string =
  "W1 flag <flag>, <reason> (or group <member> <value>, result <result>, tcId <n> in place of flag <flag>)"
const VFX_ID_1: string = '"tcId": 1,'

/** One edit and what extraction then says. */
class VfxRow {
  /** What the row shows. */
  name: string
  /** Whether the edit is to the file of vectors, not the spec. */
  file: boolean
  /** The text replaced, at its first occurrence. */
  from: string
  /** Its replacement. */
  to: string
  /** What the output holds; "" when it extracts. */
  want: string
  /** Makes a row. */
  constructor(name: string, file: boolean, from: string, to: string, want: string) {
    this.name = name
    this.file = file
    this.from = from
    this.to = to
    this.want = want
  }
}

/** A row that edits the spec. */
const vfxSpec = (name: string, from: string, to: string, want: string): VfxRow =>
  new VfxRow(name, false, from, to, want)

/** A row that edits the file of vectors. */
const vfxFile = (name: string, from: string, to: string, want: string): VfxRow => new VfxRow(name, true, from, to, want)

/** `text` with the first `from` replaced; null when it holds none. */
const vfxEdit = (text: string, from: string, to: string): string | null => {
  const at = text.indexOf(from)
  if (at < 0) {
    return null
  }
  return `${text.substring(0, at)}${to}${text.substring(at + from.length)}`
}

/** The rows about the spec's table row and its paragraphs. */
const vfxSpecRows = (): VfxRow[] => [
  vfxSpec("the fixture", VFX_EXPECT, VFX_EXPECT, ""),
  // The table row.
  vfxSpec(
    "a call that is no call",
    VFX_CALL,
    "<tt>hkdfSha256</tt>",
    `Call: "hkdfSha256" is not a function and the file's members, like f(key, msg)`,
  ),
  vfxSpec(
    "text after the call",
    VFX_CALL,
    "<tt>hkdfSha256(ikm, salt, info, size) + 1</tt>",
    `is not a function and the file's members, like f(key, msg)`,
  ),
  vfxSpec(
    "a value among the members",
    VFX_CALL,
    "<tt>hkdfSha256(ikm, salt, info, 42)</tt>",
    `Call: "42" is not the name of a member; a file row's arguments are all read from the file`,
  ),
  vfxSpec(
    "another function",
    VFX_CALL,
    "<tt>hkdfSha512(ikm, salt, info, size)</tt>",
    `"hkdfSha512" is not a function of the ts-interface block`,
  ),
  vfxSpec(
    "a member too few",
    VFX_CALL,
    "<tt>hkdfSha256(ikm, salt, info)</tt>",
    "Call: hkdfSha256 takes 4 argument(s), not 3",
  ),
  vfxSpec(
    "a member the file has not",
    VFX_CALL,
    "<tt>hkdfSha256(key, salt, info, size)</tt>",
    `tcId 1, "RFC 5869": neither the case nor its group has a member "key"`,
  ),
  vfxSpec(
    "a member of another type",
    VFX_CALL,
    "<tt>hkdfSha256(flags, salt, info, size)</tt>",
    `"flags" is an array, which cannot be read as bytes`,
  ),
  vfxSpec(
    "a number for bytes",
    VFX_CALL,
    "<tt>hkdfSha256(size, salt, info, size)</tt>",
    `"size" is a number, which cannot be read as bytes`,
  ),
  vfxSpec(
    "bytes for a number",
    VFX_CALL,
    "<tt>hkdfSha256(ikm, salt, info, okm)</tt>",
    `"okm" is a string, which cannot be read as i32`,
  ),
  vfxSpec(
    "an expected value, not a member",
    VFX_EXPECT,
    "<tt>[00 01]</tt>",
    `Expected: "[00 01]" is not the name of a member, or true, false or null`,
  ),
  vfxSpec("valid expects a bool", VFX_EXPECT, "<tt>true</tt>", `tcId 1, "RFC 5869": `),
  vfxSpec("the same expectation for both results", VFX_EXPECT, "<tt>null</tt>", "an invalid case expects null"),
  vfxSpec("no title", "Wycheproof HKDF-SHA-256</td>", "</td>", "vector WHKDF has no title"),
  vfxSpec("covers no requirement", "R-OKM, R-SIZE</td>", "R-OKM, R-NONE</td>", "R-NONE"),
  vfxSpec("a section of the reference", VFX_SOURCE, '<xref target="WYCHEPROOF" section="1"/></td>', "WHKDF"),
  // Cases:
  vfxSpec(
    "no Cases:",
    VFX_CASES,
    "",
    `WHKDF reads WYCHEPROOF, but no paragraph after the table names its file; write ${VFX_FORM}`,
  ),
  vfxSpec("two Cases:", VFX_CASES, `${VFX_CASES}${VFX_CASES}`, "WHKDF has a Cases: paragraph already"),
  vfxSpec(
    "Cases: that reads nothing",
    VFX_CASES,
    "<t>Cases: WHKDF from hkdf_sha256_test.json, invalid is null</t>",
    `Cases: "WHKDF from hkdf_sha256_test.json" does not name a file; write ${VFX_FORM}`,
  ),
  vfxSpec(
    "a result that is not Wycheproof's",
    VFX_CASES,
    "<t>Cases: WHKDF reads hkdf_sha256_test.json, wrong is null</t>",
    `Cases: "wrong is null" is not what one result expects, once; write ${VFX_FORM}`,
  ),
  vfxSpec(
    "invalid said twice",
    VFX_CASES,
    "<t>Cases: WHKDF reads hkdf_sha256_test.json, invalid is null, invalid is okm</t>",
    `Cases: "invalid is okm" is not what one result expects, once`,
  ),
  vfxSpec(
    "acceptable said twice",
    VFX_CASES,
    "<t>Cases: WHKDF reads hkdf_sha256_test.json, invalid is null, acceptable is null, acceptable is okm</t>",
    `Cases: "acceptable is okm" is not what one result expects, once`,
  ),
  vfxSpec(
    "an expectation that is no word",
    VFX_CASES,
    "<t>Cases: WHKDF reads hkdf_sha256_test.json, invalid is 0</t>",
    `Cases: "invalid is 0" is not what one result expects, once`,
  ),
  vfxSpec(
    "acceptable, which no case is",
    VFX_CASES,
    "<t>Cases: WHKDF reads hkdf_sha256_test.json, invalid is null, acceptable is okm</t>",
    "",
  ),
  vfxSpec(
    "a file above the spec",
    VFX_CASES,
    "<t>Cases: WHKDF reads ../hkdf_sha256_test.json, invalid is null</t>",
    `Cases: "../hkdf_sha256_test.json" is no file name: a path below the contract`,
  ),
  vfxSpec(
    "an absolute path",
    VFX_CASES,
    "<t>Cases: WHKDF reads /etc/hkdf.json, invalid is null</t>",
    `Cases: "/etc/hkdf.json" is no file name`,
  ),
  vfxSpec(
    "a file that is no JSON",
    VFX_CASES,
    "<t>Cases: WHKDF reads hkdf_sha256_test.txt, invalid is null</t>",
    `Cases: "hkdf_sha256_test.txt" is no file name`,
  ),
  vfxSpec(
    "a file that is not there",
    VFX_CASES,
    "<t>Cases: WHKDF reads hkdf_sha512_test.json, invalid is null</t>",
    "hkdf_sha512_test.json",
  ),
  vfxSpec(
    "no expectation for invalid",
    VFX_CASES,
    "<t>Cases: WHKDF reads hkdf_sha256_test.json</t>",
    `tcId 25, "invalid output size" [SizeTooLarge]: its result is invalid, and WHKDF does not say what that expects: give it an expectation ("invalid is null") or leave it out ("Skip: WHKDF result invalid, <reason>")`,
  ),
  vfxSpec(
    "invalid left out instead",
    `${VFX_CASES}`,
    "<t>Cases: WHKDF reads hkdf_sha256_test.json</t><t>Skip: WHKDF result invalid, tested elsewhere</t>",
    "",
  ),
  // Skip: and Take:
  vfxSpec("a filter with no reason", VFX_SKIP, "<t>Skip: WHKDF flag MaximalOutputSize</t>", `Skip: ${VFX_FILTER}`),
  vfxSpec("an empty reason", VFX_SKIP, "<t>Skip: WHKDF flag MaximalOutputSize, </t>", `Skip: ${VFX_FILTER}`),
  vfxSpec(
    "a filter on another thing",
    VFX_SKIP,
    "<t>Take: WHKDF comment MaximalOutputSize, why</t>",
    `this paragraph does not read as Take: ${VFX_FILTER}`,
  ),
  vfxSpec("a group with no value", VFX_SKIP, "<t>Take: WHKDF group keySize, why</t>", `Take: ${VFX_FILTER}`),
  vfxSpec("a flag with a value more", VFX_SKIP, "<t>Skip: WHKDF flag A B, why</t>", `Skip: ${VFX_FILTER}`),
  vfxSpec(
    "a flag no case has",
    VFX_SKIP,
    "<t>Skip: WHKDF flag MaximalOutputSizes, why</t>",
    `"Skip flag MaximalOutputSizes" leaves out no case: drop it, or correct what it names`,
  ),
  vfxSpec(
    "a filter no case is left by",
    VFX_SKIP,
    "<t>Take: WHKDF flag MaximalOutputSizes, why</t>",
    "every case is left out, so WHKDF tests nothing",
  ),
  vfxSpec(
    "a group member no group has",
    VFX_SKIP,
    "<t>Take: WHKDF group tagSize 128, why</t>",
    "testGroups[0] has no member tagSize that is a string, a number or a bool",
  ),
  vfxSpec(
    "a group member that is no scalar",
    VFX_SKIP,
    "<t>Take: WHKDF group source 128, why</t>",
    "testGroups[0] has no member source that is a string, a number or a bool",
  ),
  vfxSpec("a group", VFX_SKIP, "<t>Take: WHKDF group keySize 256, why</t>", ""),
  vfxSpec("a tcId", VFX_SKIP, "<t>Skip: WHKDF tcId 24, why</t>", ""),
  // Limit:
  vfxSpec("two limits", VFX_LIMIT, `${VFX_LIMIT}${VFX_LIMIT}`, "WHKDF has a limit already"),
  vfxSpec(
    "a limit of none",
    VFX_LIMIT,
    "<t>Limit: WHKDF 0 of a kind, why</t>",
    "this paragraph does not read as Limit: W1 2 of a kind, <reason>, from 1 to 999",
  ),
  vfxSpec("a limit past 999", VFX_LIMIT, "<t>Limit: WHKDF 1000 of a kind, why</t>", "does not read as Limit: "),
  vfxSpec("a limit with no reason", VFX_LIMIT, "<t>Limit: WHKDF 1 of a kind</t>", "does not read as Limit: "),
  vfxSpec("a limit of a flag", VFX_LIMIT, "<t>Limit: WHKDF 1 of a flag, why</t>", "does not read as Limit: "),
  vfxSpec(
    "a limit that leaves out nothing",
    VFX_LIMIT,
    "<t>Limit: WHKDF 999 of a kind, why</t>",
    "a limit of 999 of a kind leaves out no case: drop it",
  ),
  vfxSpec("no limit", VFX_LIMIT, "", ""),
  // Paragraphs about another row, or none.
  vfxSpec(
    "a filter of no row",
    VFX_SKIP,
    "<t>Skip: WHKDG flag MaximalOutputSize, why</t>",
    "this paragraph names WHKDG, which is no row of the table",
  ),
  vfxSpec(
    "a filter before the table",
    "<table>",
    `${VFX_SKIP}<table>`,
    "this Cases:, Skip:, Take: or Limit: paragraph follows no vector table",
  ),
  vfxSpec(
    "a tolerance of a file's row",
    VFX_LIMIT,
    `${VFX_LIMIT}<t>Tolerance: WHKDF abs 1 because of rounding</t>`,
    "WHKDF reads a file of test vectors; only Cases:, Skip:, Take: and Limit: apply to it",
  ),
  vfxSpec(
    "a truncate of a file's row",
    VFX_LIMIT,
    `${VFX_LIMIT}<t>Truncate: WHKDF to 16 octets</t>`,
    "WHKDF reads a file of test vectors; only Cases:, Skip:, Take: and Limit: apply to it",
  ),
]

/** A second row of the table, `id`, whose Source is the reference `anchor`. */
const vfxRowOf = (id: string, anchor: string): string =>
  `<tr><td>${id}</td><td>${VFX_CALL}</td><td>${VFX_EXPECT}</td><td>R-OKM</td><td><xref target="${anchor}"/></td><td>More of the file</td></tr></tbody>`

const VFX_CASES_2: string = "<t>Cases: W2 reads hkdf_sha256_test.json, invalid is null</t>"

/** Edits of two places at once: the table, or a reference's anchor and its every use, and what else must follow. */
class VfxTwo {
  /** What the row shows. */
  name: string
  /** Each pair of a text and its replacement, applied to every occurrence in turn. */
  edits: string[][]
  /** What the output holds; "" when it extracts. */
  want: string
  /** Makes a row. */
  constructor(name: string, edits: string[][], want: string) {
    this.name = name
    this.edits = edits
    this.want = want
  }
}

/** The rows about a second row of the table and the reference's anchor, which is the source's id. */
const vfxTwoRows = (): VfxTwo[] => [
  new VfxTwo(
    "two rows of one file",
    [
      ["</tbody>", vfxRowOf("W2", "WYCHEPROOF")],
      [VFX_LIMIT, `${VFX_LIMIT}${VFX_CASES_2}`],
    ],
    "",
  ),
  new VfxTwo(
    "two rows of one id",
    [["</tbody>", vfxRowOf("WHKDF", "WYCHEPROOF")]],
    "WHKDF is the id of another row of the table",
  ),
  new VfxTwo(
    "one reference, two files",
    [
      ["</tbody>", vfxRowOf("W2", "WYCHEPROOF")],
      [VFX_LIMIT, `${VFX_LIMIT}<t>Cases: W2 reads other_test.json, invalid is null</t>`],
    ],
    "the reference is hkdf_sha256_test.json in another row; give other_test.json a reference of its own",
  ),
  new VfxTwo(
    "the reference named as the spec",
    [["WYCHEPROOF", "HKDF"]],
    'the reference to hkdf_sha256_test.json gives the source id "hkdf", which names another source; give it another anchor',
  ),
  new VfxTwo("the reference named near the spec", [["WYCHEPROOF", "HKDF2"]], ""),
  new VfxTwo("a reference named rfc1x", [["WYCHEPROOF", "RFC1X"]], ""),
  new VfxTwo(
    "an anchor that is no id",
    [["WYCHEPROOF", "_WY"]],
    `the reference's anchor gives the source id "_wy", which `,
  ),
  new VfxTwo(
    "a function of another module",
    [["// module: kdf/hkdf\n", "// module: kdf/hkdf\nexport const own = (x: u8[]): u8[]\n// module: kdf/ref\n"]],
    "Call: hkdfSha256 is a reference function of kdf/ref; a vector tests kdf/hkdf, the module under test, so call one of its functions",
  ),
]

/** The file with `n` cases, all but one a renumbered copy of its first: a size, not test vectors. */
const vfxLarge = (n: i32): string => {
  let cases = ""
  for (let i = 1; i <= n; i++) {
    cases = `${cases}${i > 1 ? ", " : ""}{"tcId": ${i}, "comment": "", "flags": [], "ikm": "00", "salt": "", "info": "", "size": 1, "okm": "00", "result": "valid"}`
  }
  return `{"numberOfTests": ${n}, "testGroups": [{"tests": [${cases}]}]}`
}

/** The rows about the file. */
const vfxFileRows = (): VfxRow[] => [
  vfxFile("no JSON", "{", "", "hkdf_sha256_test.json"),
  vfxFile("another JSON file", '"testGroups"', '"groups"', "is not a Wycheproof test-vector file: "),
  vfxFile("a group with no tests", '"tests"', '"cases"', "testGroups[0]: "),
  vfxFile("a tcId twice", '"tcId": 2,', VFX_ID_1, "tcId 1 is given to two cases"),
  vfxFile("a tcId that is no number", VFX_ID_1, '"tcId": "1",', "testGroups[0].tests[0]: "),
  vfxFile("no tcId", VFX_ID_1, "", "testGroups[0].tests[0]: "),
  vfxFile(
    "a case more than it says",
    '"numberOfTests": 16',
    '"numberOfTests": 15',
    "numberOfTests is 15, but it holds 16 case(s)",
  ),
  vfxFile("a member twice", VFX_ID_1, `${VFX_ID_1} "size": 42,`, "hkdf_sha256_test.json: invalid JSON at byte 1867"),
  vfxFile(
    "a group's member twice",
    '"keySize": 176,',
    '"keySize": 176, "keySize": 176,',
    "hkdf_sha256_test.json: invalid JSON at byte 1586",
  ),
  vfxFile(
    "a result that is none of the three",
    '"result": "valid"',
    '"result": "Valid"',
    'tcId 1: its result is "Valid", not valid, invalid or acceptable',
  ),
  vfxFile(
    "an acceptable case nothing is said of",
    '"result": "valid"',
    '"result": "acceptable"',
    'tcId 1, "RFC 5869": its result is acceptable, and WHKDF does not say what that expects',
  ),
  vfxFile("flags that are one string", '"flags": []', '"flags": "Ktv"', "tcId 1: "),
  vfxFile("a flag that is a number", '"flags": []', '"flags": [1]', 'tcId 1: "flags" must be an array of strings'),
  vfxFile(
    "a line break in a comment",
    '"comment": "RFC 5869"',
    '"comment": "RFC\\n5869"',
    "tcId 1: its comment holds ",
  ),
  vfxFile("a hidden character in a comment", '"comment": "RFC 5869"', '"comment": "RFC \\u202e5869"', "its comment"),
  vfxFile("a line break in a flag", '"flags": []', '"flags": ["a\\nb"]', "tcId 1: a flag holds "),
  vfxFile("half a byte", '"salt": "0001', '"salt": "001', '"salt" is not whole bytes in lowercase hex'),
  vfxFile("upper-case hex", '"salt": "0001', '"salt": "0A01', '"salt" is not whole bytes in lowercase hex'),
  vfxFile("not hex", '"salt": "0001', '"salt": "0g01', '"salt" is not whole bytes in lowercase hex'),
  vfxFile("null for bytes", '"salt": "000102030405060708090a0b0c"', '"salt": null', 'tcId 1, "RFC 5869": '),
  vfxFile("a number past i32", '"size": 42', '"size": 4294967338', 'tcId 1, "RFC 5869": '),
  vfxFile("a fraction", '"size": 42', '"size": 42.5', '"size" is 42.5, which is not a whole number in decimal digits'),
  vfxFile("an exponent", '"size": 42', '"size": 42e0', '"size" is 42e0, which is not a whole number in decimal digits'),
  vfxFile(
    "a member of the case and its group",
    '"keySize": 176,',
    '"keySize": 176, "salt": "00",',
    '"salt" is a member of the case and of its group: which one is meant is not clear',
  ),
  // Text a reader cannot see is refused in the raw file; a letter past ASCII is not.
  vfxFile("a hidden character", '"comment": "', '"comment": "\u200b', "U+200B"),
  vfxFile("a visible one", '"comment": "', '"comment": "\u00e9', ""),
  vfxFile("a member of the case and another group", '"keySize": 640,', '"keySize": 640, "other": "00",', ""),
]

/** Extracts `text`, written to `spec`, and checks the contract: what failed printed, "" when both passed. */
const vfxExtract = (vector: string, spec: string, text: string, contract: string): string => {
  writeFileSync(spec, text).expect("the test cannot write its file")
  for (const argv of [
    [vector, "spec", "extract", spec, "-o", contract],
    [vector, "spec", "check", contract],
  ]) {
    const run = runProcess(argv, "", 60000).expect("the binary runs")
    if (run.status !== 0) {
      return `${run.stdout}${run.stderr}`
    }
  }
  return ""
}

/** What an extraction said against what it must hold, "" for nothing said. */
const vfxSay = (t: Suite, name: string, said: string, want: string): void => {
  if (want === "") {
    t.eqStr(name, said, "")
  } else {
    t.contains(name, said, want)
  }
}

/** A spec whose main source is an RFC takes a file too; its one case is made up, not Wycheproof's. */
const vfxMainRfc = (t: Suite, vector: string, d: string): void => {
  const xml = readFileSync("tests/fixtures/rfc-main/specs/mini-frame.xml").expect("the fixture is there")
  const rfc = readFileSync("tests/fixtures/rfc-main/rfcs/rfc9990.xml").expect("the RFC is there")
  const row =
    '<table><thead><tr><th>Id</th><th>Call</th><th>Expected</th><th>Covers</th><th>Source</th><th>Title</th></tr></thead><tbody><tr><td>W1</td><td><tt>frame(data)</tt></td><td><tt>out</tt></td><td>R-PREFIX</td><td><xref target="CASES"/></td><td>Made-up cases</td></tr></tbody></table><t>Cases: W1 reads cases_test.json</t></section></middle>'
  const ref = '<reference anchor="CASES"><front><title>Cases</title></front></reference></references>'
  const end = xml.indexOf("</section>\n  </middle>")
  t.ok("the RFC spec has the section the table goes in", end >= 0)
  const spec = joinPath(d, "specs/mini-frame.xml")
  const contract = joinPath(d, "contracts/mini-frame.json")
  const text = replaceAll(replaceAll(xml, "</section>\n  </middle>", row), "</references>", ref)
  mkdirAll(joinPath(d, "rfcs"), 0o755).expect("a directory")
  writeFileSync(joinPath(d, "rfcs/rfc9990.xml"), rfc).expect("the test cannot write its file")
  const file = joinPath(d, "specs/cases_test.json")
  const json =
    '{"numberOfTests":1,"testGroups":[{"tests":[{"tcId":1,"comment":"made up","flags":[],"data":"aabb","out":"02aabb","result":"valid"}]}]}'
  writeFileSync(file, json).expect("the test cannot write its file")
  vfxSay(t, "a spec whose main source is an RFC", vfxExtract(vector, spec, text, contract), "")
  const check = runProcess([vector, "spec", "check", contract], "", 60000).expect("vector runs")
  t.eqI32("its contract passes check", check.status, 0)
  t.contains("and reports the file's cases", check.stdout, "W1: 1 of 1 cases of cases")
  writeFileSync(file, replaceAll(json, "02aabb", "02aabc")).expect("the test cannot write its file")
  const edited = runProcess([vector, "spec", "check", contract], "", 60000).expect("vector runs")
  t.eqI32("an edit of the file is refused", edited.status, 1)
}

/** Each edit of the spec and of the file, extracted. */
export const main = (): i32 => {
  const t = new Suite("spec/extract vector files")
  const xml = readTextOrNull(VFX_SPEC) ?? ""
  const json = readTextOrNull(VFX_FILE) ?? ""
  const vector = realpathOrNull("dist/vector")
  const made = makeTempDir("vector-vectorfile-")
  if (made.isErr() || vector === null) {
    t.fail("a temp dir and dist/vector", "missing: run npm run build")
    return t.done()
  }
  const d = made.value
  mkdirAll(joinPath(d, "specs"), 0o755).expect("specs")
  mkdirAll(joinPath(d, "contracts"), 0o755).expect("contracts")
  const spec = joinPath(d, "specs/hkdf.xml")
  const contract = joinPath(d, "contracts/hkdf.json")
  for (const rows of [vfxSpecRows(), vfxFileRows()]) {
    for (const row of rows) {
      const edited = vfxEdit(row.file ? json : xml, row.from, row.to)
      if (edited === null) {
        t.fail(row.name, `the fixture does not hold ${row.from}`)
        continue
      }
      writeFileSync(joinPath(d, "specs/hkdf_sha256_test.json"), row.file ? edited : json).expect(
        "the test cannot write its file",
      )
      vfxSay(t, row.name, vfxExtract(vector, spec, row.file ? xml : edited, contract), row.want)
    }
  }
  const file = joinPath(d, "specs/hkdf_sha256_test.json")
  writeFileSync(file, json).expect("the test cannot write its file")
  writeFileSync(joinPath(d, "specs/other_test.json"), json).expect("the test cannot write its file")
  for (const row of vfxTwoRows()) {
    let edited = xml
    for (const e of row.edits) {
      t.ok(`${row.name}: the spec holds what is edited`, edited.indexOf(e[0]) >= 0)
      edited = replaceAll(edited, e[0], e[1])
    }
    vfxSay(t, row.name, vfxExtract(vector, spec, edited, contract), row.want)
  }
  // A file larger than a contract keeps readable: refused past the bound, with what to write, and taken at it.
  const whole = replaceAll(replaceAll(xml, VFX_SKIP, ""), VFX_LIMIT, "")
  writeFileSync(file, vfxLarge(256)).expect("the test cannot write its file")
  vfxSay(t, "256 cases", vfxExtract(vector, spec, whole, contract), "")
  writeFileSync(file, vfxLarge(257)).expect("the test cannot write its file")
  vfxSay(
    t,
    "257 cases",
    vfxExtract(vector, spec, whole, contract),
    'WHKDF takes 257 cases, more than the 256 a contract keeps readable: choose with "Take:" or "Skip:", or take a few of each kind with "Limit: WHKDF 2 of a kind, <reason>"',
  )
  const few = replaceAll(xml, VFX_SKIP, "")
  vfxSay(t, "257 cases, limited", vfxExtract(vector, spec, few, contract), "")
  vfxMainRfc(t, vector, d)
  t.ok("the temp dir is removed", runProcess(["rm", "-rf", d], "", 10000).isOk())
  return t.done()
}
