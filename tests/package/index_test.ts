import { Suite } from "nish/testing"
import { splitLines, trim, trimEnd } from "nish/text"
import { joinPath, makeTempDir, mkdirAll, readTextOrNull, realpathOrNull } from "../../src/core/fs"
import { runProcess } from "../../src/core/process"
import { VECTOR_VERSION, vectorAgentsDoc, vectorRun } from "../../src/index"

/** Where docs/AI.md is named when a checkout does not hold it. */
const INDEX_AI_DOC_URL: string = "https://github.com/amritk/vector/blob/main/docs/AI.md"

/**
 * Checks vectorAgentsDoc over roots whose docs/AI.md is absent, a file, or a
 * directory: only a file is named by its path, and the rest by the URL.
 */
const indexAgentsDocCases = (t: Suite): void => {
  const made = makeTempDir("vector-agents-")
  if (made.isErr()) {
    t.fail("agents doc: temp dir", made.error)
    return
  }
  const tmp = made.value
  // name, the docs/AI.md to make under the root ("" none, "file", "dir"), and whether its path is named
  const cases: string[][] = [
    ["no docs/AI.md", "", "url"],
    ["docs/AI.md is a file", "file", "path"],
    ["docs/AI.md is a directory", "dir", "url"],
  ]
  for (let i = 0; i < cases.length; i++) {
    const c = cases[i]
    const root = joinPath(tmp, `root${i}`)
    const doc = joinPath(root, "docs/AI.md")
    if (c[1] === "file") {
      t.ok(`agents doc: ${c[0]}: make it`, mkdirAll(joinPath(root, "docs"), 0o755).isOk())
      writeFileSync(doc, "# rules\n").expect("the test cannot write its file")
    } else if (c[1] === "dir") {
      t.ok(`agents doc: ${c[0]}: make it`, mkdirAll(doc, 0o755).isOk())
    } else {
      t.ok(`agents doc: ${c[0]}: make it`, mkdirAll(root, 0o755).isOk())
    }
    t.eqStr(`agents doc: ${c[0]}`, vectorAgentsDoc(root), c[2] === "path" ? doc : INDEX_AI_DOC_URL)
  }
  t.eqStr("agents doc: a root that does not exist", vectorAgentsDoc(joinPath(tmp, "missing")), INDEX_AI_DOC_URL)
  const removed = runProcess(["rm", "-rf", tmp], "", 10000)
  t.ok("agents doc: clean up", removed.isOk() && removed.value.status === 0)
}

/**
 * Checks, through the built binary, that `--help` and `help` name a root's
 * docs/AI.md when it is a file there, and the URL when the root has none:
 * this checkout's dist/vector, and a copy of it under a root with a src/ but
 * no docs/.
 */
const indexAgentsDocBinary = (t: Suite): void => {
  const root = realpathOrNull(".")
  const made = makeTempDir("vector-agents-bin-")
  if (made.isErr()) {
    t.fail("agents doc: binary", made.error)
    return
  }
  const bare = realpathSync(made.value).unwrapOr(made.value)
  if (root === null) {
    const dropped = runProcess(["rm", "-rf", bare], "", 10000)
    t.ok("agents doc: binary: clean up without a checkout", dropped.isOk() && dropped.value.status === 0)
    t.fail("agents doc: binary", "cannot resolve the checkout")
    return
  }
  t.ok(
    "agents doc: a bare root: make it",
    mkdirAll(joinPath(bare, "src"), 0o755).isOk() && mkdirAll(joinPath(bare, "dist"), 0o755).isOk(),
  )
  const copied = runProcess(["cp", "dist/vector", joinPath(bare, "dist/vector")], "", 10000)
  t.ok("agents doc: a bare root: copy the binary", copied.isOk() && copied.value.status === 0)
  t.eqStr("agents doc: this checkout", vectorAgentsDoc(root), joinPath(root, "docs/AI.md"))
  // name, the binary, its arguments, and the last line it must print
  const cases: string[][] = [
    ["this checkout: --help", "dist/vector", "--help", joinPath(root, "docs/AI.md")],
    ["this checkout: help", "dist/vector", "help", joinPath(root, "docs/AI.md")],
    ["a root with no docs/: --help", joinPath(bare, "dist/vector"), "--help", INDEX_AI_DOC_URL],
    ["a root with no docs/: help", joinPath(bare, "dist/vector"), "help", INDEX_AI_DOC_URL],
  ]
  for (let i = 0; i < cases.length; i++) {
    const c = cases[i]
    const r = runProcess([c[1], c[2]], "", 10000)
    if (r.isErr()) {
      t.fail(`agents doc: ${c[0]}`, r.error)
      continue
    }
    t.eqI32(`agents doc: ${c[0]} exits 0`, r.value.status, 0)
    const lines = splitLines(trimEnd(r.value.stdout))
    const last = lines.length > 0 ? trim(lines[lines.length - 1]) : ""
    t.eqStr(`agents doc: ${c[0]} names it`, last, c[3])
    if (c[3].startsWith("/")) {
      t.ok(`agents doc: ${c[0]}: the file it names exists`, readTextOrNull(last) !== null)
    }
  }
  const removed = runProcess(["rm", "-rf", bare], "", 10000)
  t.ok("agents doc: binary: clean up", removed.isOk() && removed.value.status === 0)
}

/**
 * Checks that `verify` and `diff` are answered by name whatever follows them,
 * and that `verifi`, one letter away, is still an unknown command.
 */
const indexRemoved = (t: Suite): void => {
  const cases: string[][] = [
    ["verify"],
    ["verify", "spec.json", "program.json"],
    ["verify", "--help"],
    ["diff"],
    ["diff", "--json", "old.json", "new.json"],
    ["diff", "--help"],
  ]
  for (const args of cases) {
    const line = args.join(" ")
    // Parsed, `--help` would end this process with 0: the refusal comes first.
    t.eqI32(`removed: ${line} is exit 2`, vectorRun(args), 2)
    const argv: string[] = ["dist/vector"]
    for (const arg of args) {
      argv.push(arg)
    }
    const r = runProcess(argv, "", 10000)
    if (r.isErr()) {
      t.fail(`removed: ${line}`, r.error)
      continue
    }
    t.eqI32(`removed: the binary's ${line} is exit 2`, r.value.status, 2)
    t.eqStr(`removed: ${line} prints nothing on stdout`, r.value.stdout, "")
    t.eqStr(
      `removed: ${line} names what to use`,
      r.value.stderr,
      `vector ${args[0]} was removed; to prove nish code, use 'vector prove'\n`,
    )
  }
  const unknown = runProcess(["dist/vector", "verifi"], "", 10000)
  if (unknown.isErr()) {
    t.fail("removed: verifi", unknown.error)
    return
  }
  t.eqI32("removed: verifi is exit 2", unknown.value.status, 2)
  t.contains("removed: verifi is an unknown command", unknown.value.stderr, "unknown command 'verifi'")
}

export const main = (): i32 => {
  const t = new Suite("package/index")
  t.eqStr("version", VECTOR_VERSION, "0.10.0") // x-release-please-version

  t.eqI32("run: an unreadable file is exit 2", vectorRun(["spec", "check", "tests/fixtures/missing.json"]), 2)
  t.eqI32("run: a check that passes is exit 0", vectorRun(["spec", "check", "contracts/example-hex.json"]), 0)
  indexRemoved(t)
  indexAgentsDocCases(t)
  indexAgentsDocBinary(t)
  return t.done()
}
