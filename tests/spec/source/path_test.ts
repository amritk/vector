import { Suite } from "nish/testing"
import { joinPath, makeTempDir, mkdirAll } from "../../../src/core/fs"
import { sha256Hex } from "../../../src/core/hex"
import { runProcess } from "../../../src/core/process"
import { charsFromCodePoint } from "../../../src/spec/contract/chars"
import { SourceDecl } from "../../../src/spec/contract/types"
import {
  SourceRead,
  sourceCandidate,
  sourceFetchHint,
  sourceLabel,
  sourceNameProblem,
  sourcePathProblem,
  sourceReadConfined,
  sourceRfcFile,
  sourceRfcPlaces,
  sourceRoots,
} from "../../../src/spec/source/path"

/** The extensions both readers would register. */
const pathTestBoth = (): string[] => [".xml", ".txt"]

/** A declaration with an id and the given file, path and RFC. */
const pathTestDecl = (file: string | null, path: string | null, rfc: i32): SourceDecl => {
  const d = new SourceDecl()
  d.id = "s1"
  d.file = file
  d.path = path
  d.rfc = rfc
  return d
}

/** The error of a result, or "" when it is Ok. */
const pathTestErr = (r: Result<string, string>): string => (r.isErr() ? r.error : "")

/** The error of a read, or "ok <real>" when it is Ok. */
const pathTestRead = (r: Result<SourceRead, string>): string => (r.isErr() ? r.error : `ok ${r.value.real}`)

/** Whether a command succeeded. */
const pathTestRun = (argv: string[]): boolean => {
  const r = runProcess(argv, "", 5000)
  return r.isOk() && r.value.status === 0
}

/** The refusal sourcePathProblem gives source s1 shown as `shown`. */
const pathTestNotSpec = (shown: string): string =>
  `source s1 is ${shown}, which is not spec text: a contract may read sources only beside it or under specs/ or rfcs/, and not in a hidden directory or through a symlinked specs/ or rfcs/`

/** The refusal of rfc1 both beside the contract (`b`) and in ../rfcs (`s`), under `root`. */
const pathTestShadow = (root: string, b: string, s: string): string =>
  `rfc1 is both beside the contract, ${root}/contracts/${b}, and in an rfcs/ directory, ${root}/contracts/../rfcs/${s}: the copy beside the contract would shadow the other, so keep one`

/** Where a source is read from, and every refusal of a file that is not spec text. */
export const main = (): i32 => {
  const t = new Suite("spec/source path")
  t.eqStr("rfc file", sourceRfcFile(4648), "rfcs/rfc4648.txt")
  t.eqStr(
    "fetch hint",
    sourceFetchHint(4648),
    "curl -sSfL -o rfcs/rfc4648.txt https://www.rfc-editor.org/rfc/rfc4648.txt",
  )

  // Names refused from their text alone.
  t.eqStr("empty name", sourceNameProblem("") ?? "", "an empty path")
  t.eqStr("control character", sourceNameProblem("a\nb") ?? "", "U+000A in the path")
  t.eqStr("NUL", sourceNameProblem(`a${charsFromCodePoint(0)}b`) ?? "", "U+0000 in the path")
  t.eqStr("backslash", sourceNameProblem("..\\x") ?? "", "a backslash in the path: separate with /")
  t.eqStr(
    "absolute",
    sourceNameProblem("/etc/passwd") ?? "",
    "an absolute path, /etc/passwd: give it relative to the contract",
  )
  t.ok("a plain name passes", sourceNameProblem("rfcs/rfc1.txt") === null)
  t.eqStr(
    "the places, nearest first, XML first: beside, ../rfcs, the root's, the current directory's",
    sourceRfcPlaces(7, "/r/c/x.json", "/v").join(" "),
    "/r/c/rfc7.xml /r/c/rfc7.txt /r/c/../rfcs/rfc7.xml /r/c/../rfcs/rfc7.txt /v/rfcs/rfc7.xml /v/rfcs/rfc7.txt rfcs/rfc7.xml rfcs/rfc7.txt",
  )
  t.eqStr(
    "path is beside the contract",
    sourceCandidate(pathTestDecl(null, "a.txt", -1), "/r/c/x.json", "/r", pathTestBoth()).expect("ok"),
    "/r/c/a.txt",
  )
  t.eqStr(
    "absolute file refused",
    pathTestErr(sourceCandidate(pathTestDecl("/etc/passwd", null, 1), "/r/c.json", "/r", pathTestBoth())),
    "source s1: file: an absolute path, /etc/passwd: give it relative to the contract",
  )
  t.eqStr(
    "absolute path refused",
    pathTestErr(sourceCandidate(pathTestDecl(null, "/etc/passwd", -1), "/r/c.json", "/r", pathTestBoth())),
    "source s1: path: an absolute path, /etc/passwd: give it relative to the contract",
  )
  t.eqStr(
    "backslash path refused",
    pathTestErr(sourceCandidate(pathTestDecl(null, "..\\..\\x", -1), "/r/c.json", "/r", pathTestBoth())),
    "source s1: path: a backslash in the path: separate with /",
  )
  t.eqStr(
    "a file alone locates nothing",
    pathTestErr(sourceCandidate(pathTestDecl("rfcs/a.txt", null, -1), "/r/c.json", "/r", pathTestBoth())),
    "source s1: names no rfc or path",
  )

  // A real tree: <tmp>/repo is the root, holding contracts/c.json; <tmp>/secret.txt is outside it.
  const tmp = makeTempDir("vector-source-").expect("temp dir")
  const root = joinPath(tmp, "repo")
  const contract = joinPath(root, "contracts/c.json")
  mkdirAll(joinPath(root, "rfcs/sub"), 0o755).expect("mkdir")
  mkdirAll(joinPath(root, "rfcs/.git"), 0o755).expect("mkdir")
  mkdirAll(joinPath(root, "contracts"), 0o755).expect("mkdir")
  mkdirAll(joinPath(root, "other"), 0o755).expect("mkdir")
  mkdirAll(joinPath(tmp, "elsewhere"), 0o755).expect("mkdir")
  writeFileSync(joinPath(root, "rfcs/rfc1.txt"), "inside").expect("the test cannot write its file")
  writeFileSync(joinPath(root, "rfcs/.git/config"), "hidden").expect("the test cannot write its file")
  writeFileSync(joinPath(root, "contracts/notes.txt"), "beside").expect("the test cannot write its file")
  writeFileSync(joinPath(root, "other/x.txt"), "not spec text").expect("the test cannot write its file")
  writeFileSync(joinPath(tmp, "secret.txt"), "outside").expect("the test cannot write its file")
  writeFileSync(joinPath(tmp, "elsewhere/rfc2.txt"), "elsewhere").expect("the test cannot write its file")
  const real = realpathSync(root).unwrapOr(root)
  const realTmp = realpathSync(tmp).unwrapOr(tmp)
  // The tests run from the repository, whose rfcs/ is the fourth place.
  const cwd = realpathSync(".").unwrapOr(".")

  t.eqStr(
    "the roots",
    sourceRoots(contract, root).join(" "),
    `${real}/contracts ${real}/specs ${real}/rfcs ${realTmp}/specs ${realTmp}/rfcs ${cwd}/specs ${cwd}/rfcs`,
  )

  // An RFC at only the third place (the root), then at only the fourth (the current directory).
  const far = joinPath(tmp, "far/a/b")
  const farRoot = joinPath(tmp, "far/root")
  mkdirAll(far, 0o755).expect("mkdir")
  mkdirAll(joinPath(farRoot, "rfcs"), 0o755).expect("mkdir")
  writeFileSync(joinPath(farRoot, "rfcs/rfc77.txt"), "at the root").expect("the test cannot write its file")
  t.eqStr(
    "an RFC only at the root's rfcs/ is found there",
    sourceCandidate(pathTestDecl(null, null, 77), joinPath(far, "c.json"), farRoot, pathTestBoth()).expect("ok"),
    `${farRoot}/rfcs/rfc77.txt`,
  )
  t.eqStr(
    "an RFC only in the current directory's rfcs/ is found there",
    sourceCandidate(pathTestDecl(null, null, 4648), joinPath(far, "c.json"), farRoot, pathTestBoth()).expect("ok"),
    "rfcs/rfc4648.txt",
  )

  // A copy beside the contract shadows the root's rfcs/ as it does ../rfcs.
  writeFileSync(joinPath(far, "rfc77.txt"), "beside").expect("the test cannot write its file")
  t.eqStr(
    "an RFC beside the contract and at the root's rfcs/ is refused",
    pathTestErr(sourceCandidate(pathTestDecl(null, null, 77), joinPath(far, "c.json"), farRoot, pathTestBoth())),
    `rfc77 is both beside the contract, ${far}/rfc77.txt, and in an rfcs/ directory, ${farRoot}/rfcs/rfc77.txt: the copy beside the contract would shadow the other, so keep one`,
  )
  writeFileSync(joinPath(far, "rfc4648.txt"), "beside").expect("the test cannot write its file")
  t.eqStr(
    "an RFC beside the contract and only in the current directory's rfcs/ is refused",
    pathTestErr(sourceCandidate(pathTestDecl(null, null, 4648), joinPath(far, "c.json"), farRoot, pathTestBoth())),
    `rfc4648 is both beside the contract, ${far}/rfc4648.txt, and in an rfcs/ directory, rfcs/rfc4648.txt: the copy beside the contract would shadow the other, so keep one`,
  )
  t.ok("rm the copy beside", pathTestRun(["rm", joinPath(far, "rfc4648.txt")]))
  t.ok("rm the root's copy", pathTestRun(["rm", joinPath(farRoot, "rfcs/rfc77.txt")]))
  t.eqStr(
    "an RFC beside the contract alone is the one beside it",
    sourceCandidate(pathTestDecl(null, null, 77), joinPath(far, "c.json"), farRoot, pathTestBoth()).expect("ok"),
    `${far}/rfc77.txt`,
  )

  // The implicit lookup.
  t.eqStr(
    "an RFC in ../rfcs",
    sourceCandidate(pathTestDecl(null, null, 1), contract, root, pathTestBoth()).expect("ok"),
    `${root}/contracts/../rfcs/rfc1.txt`,
  )
  // A copy beside the contract would shadow the one in ../rfcs: refused, by either kind.
  const besideTxt = joinPath(root, "contracts/rfc1.txt")
  const besideXml = joinPath(root, "contracts/rfc1.xml")
  writeFileSync(besideTxt, "nearer").expect("the test cannot write its file")
  t.eqStr(
    "a .txt beside the contract and one in ../rfcs",
    pathTestErr(sourceCandidate(pathTestDecl(null, null, 1), contract, root, pathTestBoth())),
    pathTestShadow(root, "rfc1.txt", "rfc1.txt"),
  )
  t.eqStr(
    "whatever file the contract records: the one in ../rfcs",
    pathTestErr(sourceCandidate(pathTestDecl("rfcs/rfc1.txt", null, 1), contract, root, pathTestBoth())),
    pathTestShadow(root, "rfc1.txt", "rfc1.txt"),
  )
  t.eqStr(
    "or the one beside it",
    pathTestErr(sourceCandidate(pathTestDecl("contracts/rfc1.txt", null, 1), contract, root, pathTestBoth())),
    pathTestShadow(root, "rfc1.txt", "rfc1.txt"),
  )
  writeFileSync(besideTxt, "inside").expect("the test cannot write its file")
  t.eqStr(
    "the same bytes twice too",
    pathTestErr(sourceCandidate(pathTestDecl(null, null, 1), contract, root, pathTestBoth())),
    pathTestShadow(root, "rfc1.txt", "rfc1.txt"),
  )
  t.ok("rm the text beside", pathTestRun(["rm", besideTxt]))
  writeFileSync(besideXml, "<rfc/>").expect("the test cannot write its file")
  t.eqStr(
    "an .xml beside the contract shadows a .txt in ../rfcs",
    pathTestErr(sourceCandidate(pathTestDecl(null, null, 1), contract, root, pathTestBoth())),
    pathTestShadow(root, "rfc1.xml", "rfc1.txt"),
  )
  t.eqStr(
    "unless no reader reads it",
    sourceCandidate(pathTestDecl(null, null, 1), contract, root, [".txt"]).expect("ok"),
    `${root}/contracts/../rfcs/rfc1.txt`,
  )
  t.ok("rm the XML beside", pathTestRun(["rm", besideXml]))
  // A contract inside rfcs/ reaches the one directory twice: no shadow.
  const inRfcs = joinPath(root, "rfcs/c.json")
  t.eqStr(
    "a contract in rfcs/ itself",
    sourceCandidate(pathTestDecl(null, null, 1), inRfcs, root, pathTestBoth()).expect("ok"),
    `${root}/rfcs/rfc1.txt`,
  )

  // With ../rfcs holding none, the places beside the contract choose among themselves.
  t.ok("mv the RFC out of ../rfcs", pathTestRun(["mv", joinPath(root, "rfcs/rfc1.txt"), besideTxt]))
  t.eqStr(
    "beside the contract",
    sourceCandidate(pathTestDecl(null, null, 1), contract, root, pathTestBoth()).expect("ok"),
    `${root}/contracts/rfc1.txt`,
  )
  writeFileSync(besideXml, "<rfc/>").expect("the test cannot write its file")
  t.eqStr(
    "XML before text",
    sourceCandidate(pathTestDecl(null, null, 1), contract, root, pathTestBoth()).expect("ok"),
    `${root}/contracts/rfc1.xml`,
  )
  t.eqStr(
    "a recorded .txt is not displaced by a nearer .xml",
    sourceCandidate(pathTestDecl("contracts/rfc1.txt", null, 1), contract, root, pathTestBoth()).expect("ok"),
    `${root}/contracts/rfc1.txt`,
  )
  t.eqStr(
    "with no XML reader, the text beside it",
    sourceCandidate(pathTestDecl(null, null, 1), contract, root, [".txt"]).expect("ok"),
    `${root}/contracts/rfc1.txt`,
  )
  t.eqStr(
    "a recorded name no label matches falls back to its name",
    sourceCandidate(pathTestDecl("elsewhere/rfc1.txt", null, 1), contract, root, pathTestBoth()).expect("ok"),
    `${root}/contracts/rfc1.txt`,
  )
  t.eqStr(
    "no reader for any place",
    pathTestErr(sourceCandidate(pathTestDecl(null, null, 1), contract, root, [".pdf"])),
    `rfc1 not found; fetch it: ${sourceFetchHint(1)}`,
  )
  t.ok("mv the RFC back to ../rfcs", pathTestRun(["mv", besideTxt, joinPath(root, "rfcs/rfc1.txt")]))
  t.ok("mv the XML to ../rfcs", pathTestRun(["mv", besideXml, joinPath(root, "rfcs/rfc1.xml")]))
  t.eqStr(
    "the recorded name picks among them",
    sourceCandidate(pathTestDecl("rfcs/rfc1.txt", null, 1), contract, root, pathTestBoth()).expect("ok"),
    `${root}/contracts/../rfcs/rfc1.txt`,
  )
  // The reader is chosen by where a file leads, so the filter is too: a .txt
  // that is a symlink to an .xml is no text when only text is read, and no
  // shadow of the text in ../rfcs either.
  t.ok("ln .txt to .xml", pathTestRun(["ln", "-sf", "../rfcs/rfc1.xml", besideTxt]))
  t.eqStr(
    "a .txt symlink to an .xml falls over to the next text",
    sourceCandidate(pathTestDecl(null, null, 1), contract, root, [".txt"]).expect("ok"),
    `${root}/contracts/../rfcs/rfc1.txt`,
  )
  t.ok("rm the link", pathTestRun(["rm", besideTxt]))
  t.eqStr(
    "an RFC on disk nowhere says how to fetch it",
    pathTestErr(sourceCandidate(pathTestDecl(null, null, 1234), contract, root, pathTestBoth())),
    `rfc1234 not found; fetch it: ${sourceFetchHint(1234)}`,
  )

  // What may be read.
  const ok = sourceReadConfined(
    pathTestDecl(null, "../rfcs/rfc1.txt", -1),
    `${root}/contracts/../rfcs/rfc1.txt`,
    contract,
    root,
  )
  t.eqStr("a file under rfcs/ is read", pathTestRead(ok), `ok ${real}/rfcs/rfc1.txt`)
  t.ok("its text and hash", ok.isOk() && ok.value.text === "inside" && ok.value.sha256 === sha256Hex("inside"))
  t.eqStr(
    "a file beside the contract is read",
    pathTestRead(
      sourceReadConfined(pathTestDecl(null, "notes.txt", -1), `${root}/contracts/notes.txt`, contract, root),
    ),
    `ok ${real}/contracts/notes.txt`,
  )
  t.ok(
    "a .. that stays under rfcs/ is read",
    sourceReadConfined(pathTestDecl(null, null, 1), `${root}/rfcs/sub/../rfc1.txt`, contract, root).isOk(),
  )

  // Each refusal, with its reason.
  t.eqStr(
    "a .. escaping the repository",
    pathTestRead(
      sourceReadConfined(
        pathTestDecl(null, "../../secret.txt", -1),
        `${root}/contracts/../../secret.txt`,
        contract,
        root,
      ),
    ),
    pathTestNotSpec("../../secret.txt"),
  )
  t.eqStr(
    "a file in the repository but under no specs/ or rfcs/",
    pathTestRead(sourceReadConfined(pathTestDecl(null, "../other/x.txt", -1), `${root}/other/x.txt`, contract, root)),
    pathTestNotSpec("../other/x.txt"),
  )
  t.eqStr(
    "a hidden directory under rfcs/",
    pathTestRead(
      sourceReadConfined(pathTestDecl(null, "../rfcs/.git/config", -1), `${root}/rfcs/.git/config`, contract, root),
    ),
    pathTestNotSpec("../rfcs/.git/config"),
  )
  t.eqStr(
    "sourcePathProblem judges a resolved path",
    sourcePathProblem(pathTestDecl(null, null, 1), "x", `${real}/rfcs/a/.ssh/k`, contract, root) ?? "",
    pathTestNotSpec("x"),
  )
  t.ok(
    "a dot inside a name is not hidden",
    sourcePathProblem(pathTestDecl(null, null, 1), "x", `${real}/rfcs/a.b/c`, contract, root) === null,
  )
  t.eqStr(
    "the root itself is not under it",
    sourcePathProblem(pathTestDecl(null, null, 1), "x", `${real}/rfcs`, contract, root) ?? "",
    pathTestNotSpec("x"),
  )

  const outLink = joinPath(root, "rfcs/link.txt")
  t.ok("ln", pathTestRun(["ln", "-s", joinPath(tmp, "secret.txt"), outLink]))
  t.eqStr(
    "a symlink out of the repository",
    pathTestRead(sourceReadConfined(pathTestDecl(null, "../rfcs/link.txt", -1), outLink, contract, root)),
    pathTestNotSpec("../rfcs/link.txt"),
  )
  const zero = joinPath(root, "contracts/rfc9.txt")
  t.ok("ln /dev/zero", pathTestRun(["ln", "-s", "/dev/zero", zero]))
  t.eqStr(
    "a /dev/zero symlink is no candidate: no reader reads where it leads",
    pathTestErr(sourceCandidate(pathTestDecl(null, null, 9), contract, root, pathTestBoth())),
    `rfc9 not found; fetch it: ${sourceFetchHint(9)}`,
  )
  t.eqStr(
    "a /dev/zero symlink as an RFC",
    pathTestRead(sourceReadConfined(pathTestDecl(null, null, 9), zero, contract, root)),
    pathTestNotSpec(zero),
  )
  const fifo = joinPath(root, "rfcs/fifo.txt")
  t.ok("mkfifo", pathTestRun(["mkfifo", fifo]))
  t.eqStr(
    "a FIFO is refused at once",
    pathTestRead(sourceReadConfined(pathTestDecl(null, "../rfcs/fifo.txt", -1), fifo, contract, root)),
    "source s1: ../rfcs/fifo.txt: not a regular file",
  )
  t.eqStr(
    "a directory",
    pathTestRead(sourceReadConfined(pathTestDecl(null, "../rfcs/sub", -1), `${root}/rfcs/sub`, contract, root)),
    "source s1: ../rfcs/sub: a directory, not a file",
  )
  t.eqStr(
    "a missing file",
    pathTestRead(sourceReadConfined(pathTestDecl(null, "none.txt", -1), `${root}/contracts/none.txt`, contract, root)),
    "source s1: none.txt: no such file",
  )
  // The cap: one byte past 16 MiB is refused before it is read (a sparse file).
  t.ok("truncate big", pathTestRun(["truncate", "-s", "16777217", joinPath(root, "contracts/big.txt")]))
  t.eqStr(
    "a file past 16 MiB",
    pathTestRead(sourceReadConfined(pathTestDecl(null, "big.txt", -1), `${root}/contracts/big.txt`, contract, root)),
    "source s1: big.txt is 16777217 bytes, more than a source may be (16777216)",
  )
  t.ok("truncate at the cap", pathTestRun(["truncate", "-s", "16777216", joinPath(root, "contracts/big.txt")]))
  t.ok(
    "a file of exactly 16 MiB is read",
    sourceReadConfined(pathTestDecl(null, "big.txt", -1), `${root}/contracts/big.txt`, contract, root).isOk(),
  )
  t.ok("rm big", pathTestRun(["rm", joinPath(root, "contracts/big.txt")]))
  // A specs/ that is a symlink is no root, wherever it leads.
  t.ok("ln specs", pathTestRun(["ln", "-s", joinPath(tmp, "elsewhere"), joinPath(root, "specs")]))
  t.ok("specs/ left out of the roots", sourceRoots(contract, root).indexOf(`${real}/specs`) < 0)
  t.eqStr(
    "a file through a symlinked specs/",
    pathTestRead(
      sourceReadConfined(pathTestDecl(null, "../specs/rfc2.txt", -1), `${root}/specs/rfc2.txt`, contract, root),
    ),
    pathTestNotSpec("../specs/rfc2.txt"),
  )

  // Labels: how a source's `file` records what was read.
  t.eqStr("under rfcs/", sourceLabel(`${real}/rfcs/rfc1.txt`, contract, root) ?? "-", "rfcs/rfc1.txt")
  t.eqStr(
    "beside the contract",
    sourceLabel(`${real}/contracts/notes.txt`, contract, root) ?? "-",
    "contracts/notes.txt",
  )
  t.eqStr(
    "a nested rfcs/ is named from the root",
    sourceLabel(`${real}/rfcs/x/rfcs/y.txt`, contract, root) ?? "-",
    "rfcs/x/rfcs/y.txt",
  )
  t.eqStr("nothing can name it", sourceLabel(`${real}/other/x.txt`, contract, root) ?? "-", "-")
  t.eqStr("nor outside", sourceLabel(`${realTmp}/secret.txt`, contract, root) ?? "-", "-")
  const deep = joinPath(root, "contracts/a/b/c.json")
  t.eqStr(
    "a deeper contract names rfcs/ alike",
    sourceLabel(`${real}/rfcs/rfc1.txt`, deep, root) ?? "-",
    "rfcs/rfc1.txt",
  )

  t.ok("rm", pathTestRun(["rm", "-rf", tmp]))
  return t.done()
}
